// Fixed-cell force matching. H is a Cartesian Hessian in eV/Å². The
// constrained symmetric least squares problem has a Sylvester equation
// H A + A H = B + Bᵀ with A=Σu uᵀ, B=-ΣF uᵀ. Symmetry-averaging the
// sufficient statistics before solving is equivalent to augmenting the data.
import {symmetricEigen,hermitianEigen} from './potential-spectrum.mjs';
import {finiteDisplacements,validateForces} from './potential-phonons.mjs';
import {latticeOf,latticeMapping,symmetryMaps,times,wrap} from './lattice-geometry.mjs';
import {dynamicalModel,phononAt} from './harmonic-native.mjs';
import {reciprocal} from './material-kpath.mjs';
import {nearestImageSolver,sub,dot,norm} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';

export const factor=Math.sqrt(.009648533212331001)*1000/(2*Math.PI);
export const matrix=n=>Array.from({length:n},()=>new Float64Array(n));
export const matVec=(A,v)=>A.map(row=>dot(row,v));
const zeros=n=>new Float64Array(n);
const product=(A,B)=>A.map(row=>{
  const v=zeros(B[0].length);
  for(let i=0;i<row.length;i++)for(let j=0;j<v.length;j++)v[j]+=row[i]*B[i][j];
  return v;
});
const transpose=A=>Array.from(A[0],(_,i)=>A.map(row=>row[i]));
export function modeVector(mode,masses){
  return mode.real.map((v,j)=>v/Math.sqrt(masses[Math.floor(j/3)]));
}
export function eigenHessian(modes,masses){
  const d=3*masses.length,H=matrix(d);
  for(const {frequency,real} of modes){
    const lambda=frequency*Math.abs(frequency)/factor**2;
    const v=real.map((x,j)=>x*Math.sqrt(masses[Math.floor(j/3)]));
    for(let i=0;i<d;i++)for(let j=0;j<d;j++)H[i][j]+=lambda*v[i]*v[j];
  }
  return H;
}

export async function harmonic(ctx){
  const {f,s,api,warnings,packet}=ctx;
  const anchor=await api.predict(f);
  validateForces(anchor,f.atoms.length);
  if(packet&&anchor.modelDigest!==packet.models.find(m=>m.id===s.model)?.sha256)
    fail('当前势权重与轨迹不一致，请恢复原模型。','Restore the exact weights used to produce the trajectory.');
  for(const warning of anchor.warnings??[])warnings.add(warning);
  const force=Math.max(...anchor.forces.map(v=>norm(v)));
  if(force>.03)warnings.add('vibration_forces');
  const r=await finiteDisplacements(f,s,api.predict,warnings);
  api.table('harmonic_reference',['max_force_eV_A','asr_before_eV_A2','asr_after_eV_A2','asymmetry_eV_A2'])
    .push([force,r.before,r.after,r.mismatch]);
  const table=api.table('harmonic_modes',['mode','frequency_THz','translation']);
  for(const [i,m] of r.modes.entries())table.push([i+1,m.frequency,+m.rigid]);
  if(r.modes.some(m=>m.frequency<0))warnings.add('vibration_imaginary');
  return {anchor,modes:r.modes};
}

function center(v){
  const mean=[0,0,0];
  for(let j=0;j<v.length;j++)mean[j%3]+=v[j]*3/v.length;
  return v.map((x,j)=>x-mean[j%3]);
}
function imageSolver(f){
  const image=nearestImageSolver(f.cell,f.pbc);
  return delta=>{
    const result=image(delta);
    if(!result)fail('晶胞过度倾斜，无法核对位点映射。','Cell is too skew for site mapping.');
    return result;
  };
}
export function displacements({api,f,rows,signal,warnings,external}){
  const image=imageSolver(f),n=f.atoms.length;
  let nearest=Infinity;
  for(let i=0;i<n;i++)for(let j=0;j<i;j++)
    nearest=Math.min(nearest,image(sub(f.atoms[i].position,f.atoms[j].position)).length);
  if(!(nearest>.1))fail('参考位点过近。','Reference sites are too close.');
  let invalid=false;
  const t=api.table('site_mapping',[external?'sample':'frame','max_displacement_A','nearest_reference_A','valid']);
  const samples=rows.map(({frame,forces},k)=>{
    if(!(k%32))signal?.throwIfAborted();
    // A conservative half-nearest-neighbour sphere prevents a site hop
    // or a permutation from masquerading as anharmonic force residuals.
    const shifts=frame.atoms.map((a,i)=>image(sub(a.position,f.atoms[i].position)).delta);
    const largest=Math.max(...shifts.map(v=>norm(v)));
    const ok=largest<nearest/2;
    invalid||=!ok;
    t.push([k,largest,nearest,+ok]);
    return {u:center(shifts.flat()),force:forces.flat()};
  });
  if(invalid){warnings.add('phonon_mapping');return null;}
  return samples;
}

export function sigma(ctx,samples,modes){
  const {f,api,masses,warnings}=ctx,H=eigenHessian(modes,masses);
  const site=f.atoms.map(()=>[0,0]),species=new Map();
  const t=api.table('sigma_frames',['frame','force_sq_eV2_A2','residual_sq_eV2_A2','sigma_A']);
  const ratio=(a,b)=>a>0?Math.sqrt(b/a):null;
  let all=0,diff=0;
  for(const [i,{u,force}] of samples.entries()){
    const restoring=matVec(H,u);
    let a=0,b=0;
    for(const [j,F] of force.entries()){
      const row=site[Math.floor(j/3)],x=F**2,y=(F+restoring[j])**2;
      a+=x;b+=y;row[0]+=x;row[1]+=y;
    }
    t.push([i,a,b,ratio(a,b)]);
    all+=a;diff+=b;
  }
  const el=api.table('sigma_elements',['atomic_mass_u','atoms','force_sq_eV2_A2','residual_sq_eV2_A2','sigma_A','fraction']);
  const atom=api.table('sigma_sites',['atom','atomic_mass_u','force_sq_eV2_A2','residual_sq_eV2_A2','sigma_A','fraction']);
  for(const [i,[a,b]] of site.entries()){
    const key=f.atoms[i].element,row=species.get(key)??[masses[i],0,0,0];
    row[1]++;row[2]+=a;row[3]+=b;species.set(key,row);
    atom.push([i+1,masses[i],a,b,ratio(a,b),diff>0?b/diff:null]);
  }
  for(const [m,n,a,b] of species.values())el.push([m,n,a,b,ratio(a,b),diff>0?b/diff:null]);
  api.table('anharmonicity',['samples','force_sq_eV2_A2','residual_sq_eV2_A2','sigma_A'])
    .push([samples.length,all,diff,ratio(all,diff)]);
  if(!all)warnings.add('phonon_zero_force');
}

// Each site needs only the operations mapping its orbit representative
// to that site. Avoid materializing an augmented trajectory.
function symmetrize(A,maps,n,signal){
  const out=matrix(3*n),seen=new Set();
  let operations=0;
  for(let a=0;a<n;a++){
    if(seen.has(a))continue;
    signal?.throwIfAborted();
    const orbit=[];
    for(let b=0;b<n;b++)for(const op of maps(a,b))orbit.push(op);
    if(!orbit.length)fail('参考结构的对称映射不完整。','Incomplete reference symmetry mapping.');
    operations=orbit.length;
    const row=[zeros(3*n),zeros(3*n),zeros(3*n)];
    for(const {map,cart} of orbit)for(let j=0;j<n;j++){
      for(let l=0;l<3;l++)for(let r=0;r<3;r++){
        const v=A[3*map[a]+l][3*map[j]+r]/operations;
        for(let x=0;x<3;x++)if(cart[x][l])for(let y=0;y<3;y++)
          row[x][3*j+y]+=cart[x][l]*v*cart[y][r];
      }
    }
    for(const {map,cart} of orbit){
      const b=map[a];
      if(seen.has(b))continue;
      seen.add(b);
      for(let j=0;j<n;j++)for(let x=0;x<3;x++)for(let y=0;y<3;y++){
        const v=row[x][3*j+y];
        for(let l=0;l<3;l++)if(cart[x][l])for(let r=0;r<3;r++)
          out[3*b+l][3*map[j]+r]+=cart[x][l]*v*cart[y][r];
      }
    }
  }
  return {out,operations};
}

function asr(H){
  let worst=0;
  for(const row of H)for(let k=0;k<3;k++){
    let v=0;
    for(let j=k;j<row.length;j+=3)v+=row[j];
    worst=Math.max(worst,Math.abs(v));
  }
  return worst;
}
function solveFit(samples,ctx){
  const {f,s,signal,warnings,api}=ctx,n=f.atoms.length,d=3*n;
  const U=matrix(d),V=matrix(d);
  for(const {u,force} of samples){
    const v=center(force);
    for(let i=0;i<d;i++)for(let j=0;j<d;j++){
      U[i][j]+=u[i]*u[j];
      V[i][j]-=v[i]*u[j]+u[i]*v[j];
    }
  }
  const maps=symmetryMaps(latticeOf(f)),{out:A,operations}=symmetrize(U,maps,n,signal);
  const {out:B}=symmetrize(V,maps,n,signal);
  for(const M of [A,B])for(let i=0;i<d;i++)for(let j=0;j<i;j++)M[i][j]=M[j][i]=(M[i][j]+M[j][i])/2;
  const {values:l,vectors:P}=symmetricEigen(A);
  const max=l.at(-1),rank=l.filter(x=>x>max*1e-10).length;
  const ridge=s.ridge*Math.max(0,sumDiagonal(A)/(d-3));
  api.table('force_rank',['symmetries','rank','degrees','largest_A2','smallest_internal_A2','ridge_A2'])
    .push([operations,rank,d-3,max,l[3],ridge]);
  if(!(max>1e-16)||rank!==d-3){warnings.add('phonon_rank');return null;}
  if(l[3]/max<1e-6)warnings.add('phonon_condition');
  const Pt=transpose(P),Y=product(product(P,B),Pt);
  for(let i=0;i<d;i++)for(let j=0;j<d;j++)Y[i][j]=i>=3&&j>=3?Y[i][j]/(l[i]+l[j]+2*ridge):0;
  const H=product(product(Pt,Y),P);
  return transpose(transpose(H.map(center)).map(center));
}
function sumDiagonal(A){return A.reduce((v,row,i)=>v+row[i],0);}

export function writeBands(ctx,model){
  const {api,s,signal,warnings}=ctx,basis=reciprocal(model.geometry.primitive.cell);
  const table=api.table('thermal_dispersion',['distance_A_1','q_index','qx','qy','qz','mode','frequency_THz']);
  let distance=0,index=0;
  for(let i=1;i<s.qNodes.length;i++){
    const a=s.qNodes[i-1],b=s.qNodes[i],len=norm(times(sub(a,b),basis));
    for(let m=i===1?0:1;m<=s.intervals;m++){
      signal?.throwIfAborted();
      const q=a.map((x,j)=>x+(b[j]-x)*m/s.intervals);
      const {modes,worst}=phononAt(model,q,{vectors:false,solve:({re,im})=>hermitianEigen(re,im)});
      if(worst>1e-6)warnings.add('phonon_asymmetry');
      index++;
      modes.forEach(({frequency},j)=>{
        if(frequency<-.001)warnings.add('vibration_imaginary');
        table.push([distance+len*m/s.intervals,index,...q,j+1,frequency]);
      });
    }
    distance+=len;
  }
}

// Only translations proved by the reference structure can be unfolded.
// Each folded pair is shared between all shortest tied images.
export function compactModel(ctx,H){
  const {f,s}=ctx;
  const supercell=latticeOf(f),dim=s.repeats;
  const cell=supercell.cell.map((row,i)=>row.map(x=>x/dim[i]));
  const points=[];
  for(const p of supercell.points){
    const frac=p.frac.map((x,i)=>wrap(x*dim[i]));
    if(!points.some(q=>q.element===p.element&&norm(times(sub(q.frac,frac).map(x=>x-Math.round(x)),cell))<1e-5))
      points.push({...p,frac});
  }
  const geometry={supercell,primitive:{cell,points},factor};
  const {reps}=latticeMapping(geometry);
  const fc=reps.map(i=>{
    const row=zeros(9*supercell.points.length);
    for(let k=0;k<row.length;k++)row[k]=H[3*i+Math.floor((k%9)/3)][3*Math.floor(k/9)+k%3];
    return row;
  });
  return dynamicalModel(geometry,fc);
}

export function effective(ctx,samples){
  const {api,s,warnings,f}=ctx,n=f.atoms.length;
  const train=Math.floor(samples.length*(1-s.holdout/100));
  const H=solveFit(samples.slice(0,train),ctx);
  if(!H)return;
  const t=api.table('force_errors',[ctx.external?'sample':'frame','held_out','rms_eV_A','force_rms_eV_A']);
  let trainErr=0,testErr=0,testForce=0;
  for(const [k,{force,u}] of samples.entries()){
    const Hu=matVec(H,u),err=force.reduce((v,x,j)=>v+(x+Hu[j])**2,0)/force.length;
    const p=dot(force,force)/force.length;
    if(k<train)trainErr+=err;
    else{testErr+=err;testForce+=p;}
    t.push([k,+(k>=train),Math.sqrt(err),Math.sqrt(p)]);
  }
  const held=samples.length-train,ratio=testForce>0?Math.sqrt(testErr/testForce):null;
  if(ratio==null||ratio>.3)warnings.add('phonon_holdout');
  const image=imageSolver(f);
  const table=api.table('effective_fc2',['atom_i','atom_j','distance_A','xx_eV_A2','xy_eV_A2','xz_eV_A2',
    'yx_eV_A2','yy_eV_A2','yz_eV_A2','zx_eV_A2','zy_eV_A2','zz_eV_A2']);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const distance=image(sub(f.atoms[i].position,f.atoms[j].position)).length;
    table.push([i+1,j+1,distance,...Array.from({length:9},(_,k)=>H[3*i+Math.floor(k/3)][3*j+k%3])]);
  }
  api.table('force_match',['training','holdout','train_RMSE_eV_A','test_RMSE_eV_A','test_relative','asr_eV_A2'])
    .push([train,held,Math.sqrt(trainErr/train),Math.sqrt(testErr/held),ratio,asr(H)]);
  writeBands(ctx,compactModel(ctx,H));
}
