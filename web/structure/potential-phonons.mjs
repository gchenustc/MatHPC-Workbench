// Compact force constants in the convention of harmonic-native.mjs and
// https://phonopy.github.io/phonopy/formulation.html. One displaced reference
// site probes *all* response sites, including every translated copy.
import {atomicWeight} from './atomic-weights.mjs';
import {dot,cross,norm,sub} from './periodic-distance.mjs';
import {latticeOf,superLattice,latticeFrame,latticeMapping,times} from './lattice-geometry.mjs';
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {forceSymmetry} from './harmonic-forces.mjs';
import {dynamicalModel,phononAt} from './harmonic-native.mjs';
import {symmetricEigen,hermitianEigen} from './potential-spectrum.mjs';
import {fail} from './potential-study.mjs';

// sqrt(eV / (Å² u)) is an angular frequency. Convert to cycles / ps.
const THZ=Math.sqrt(1.602176634e-19/(1e-20*1.66053906660e-27))/(2*Math.PI*1e12);
const axes=[[1,0,0],[0,1,0],[0,0,1]];
const zeros=n=>Array(n).fill(0);

function geometryFor(f,size){
  const primitive=latticeOf(f);
  const supercell=size===1?primitive:superLattice(primitive,[size,size,size]);
  return {primitive,supercell,factor:THZ};
}
function plusStep(f,atom,axis,step){
  const atoms=f.atoms.slice(),position=atoms[atom].position.slice();
  position[axis]+=step;
  atoms[atom]={...atoms[atom],position};
  return {...f,atoms};
}
export function validateForces(r,n){
  if(!Number.isFinite(r.energy)||r.forces?.length!==n||
    !r.forces.every(row=>row.length===3&&row.every(Number.isFinite)))
    fail('请检查势函数返回的能量、力和原子数。','Check the energy, forces and site count from the calculator.');
}
async function forceConstants(f,reps,h,predict,warnings){
  const N=f.atoms.length,fc=[];
  for(const i of reps){
    const row=new Float64Array(9*N);
    for(let a=0;a<3;a++){
      const low=await predict(plusStep(f,i,a,-h)),high=await predict(plusStep(f,i,a,h));
      for(const r of [low,high]){
        validateForces(r,N);
        for(const w of r.warnings??[])warnings.add(w);
      }
      for(let j=0;j<N;j++)for(let b=0;b<3;b++)
        row[9*j+3*a+b]=(low.forces[j][b]-high.forces[j][b])/(2*h);
    }
    fc.push(row);
  }
  return fc;
}

// Orthonormal basis in mass-weighted Cartesian space. A linear molecule
// generates only two independent rotations, irrespective of its orientation.
function vibrationalBasis(f,roots,isolated){
  const d=3*roots.length,basis=[];
  function append(v,tol){
    for(let pass=0;pass<2;pass++)for(const u of basis){
      const projection=dot(u,v);
      for(let i=0;i<d;i++)v[i]-=projection*u[i];
    }
    const length=norm(v);
    if(length>tol)basis.push(v.map(x=>x/length));
  }
  for(const axis of axes)append(roots.flatMap(m=>axis.map(x=>m*x)),0);
  if(isolated){
    // Rotations about any origin span the same subspace once projected
    // against translations. A nearby origin avoids cancellation.
    const positions=f.atoms.map(a=>sub(a.position,f.atoms[0].position));
    const turns=axes.map(axis=>positions.flatMap((r,i)=>cross(axis,r).map(x=>roots[i]*x)));
    turns.sort((a,b)=>norm(b)-norm(a));
    const tol=norm(turns[0])*1e-10;
    for(const v of turns)append(v,tol);
    if(basis.length<5)fail('分子位点重合，请检查坐标。','Coincident molecular sites. Check the coordinates.');
  }
  const rigid=basis.length;
  for(let i=0;i<d&&basis.length<d;i++){
    const e=zeros(d);e[i]=1;append(e,1e-10);
  }
  if(basis.length!==d)fail('无法分离刚体运动。','Cannot separate rigid motions.');
  return {rigid:basis.slice(0,rigid),internal:basis.slice(rigid)};
}
function zoneCenter(f,fc,mapped,isolated){
  const roots=f.atoms.map(a=>Math.sqrt(atomicWeight.get(a.element))),d=3*roots.length;
  const D=Array.from({length:d},()=>zeros(d));
  for(let i=0;i<fc.length;i++)for(let b=0;b<mapped.length;b++){
    const j=mapped[b],weight=1/(roots[i]*roots[j]);
    for(let a=0;a<3;a++)for(let k=0;k<3;k++)D[3*i+a][3*j+k]+=fc[i][9*b+3*a+k]*weight;
  }
  let mismatch=0;
  for(let i=0;i<d;i++)for(let j=0;j<i;j++){
    mismatch=Math.max(mismatch,Math.abs(D[i][j]-D[j][i])*roots[Math.floor(i/3)]*roots[Math.floor(j/3)]);
    D[i][j]=D[j][i]=(D[i][j]+D[j][i])/2;
  }
  const {rigid,internal:B}=vibrationalBasis(f,roots,isolated);
  // Diagonalize BᵀDB, not a matrix with a cluster of approximate zeros.
  // Reinsert exact translations for a crystal only. Genuine zero internal
  // modes and imaginary modes therefore cannot displace a rigid mode.
  const modes=isolated?[]:rigid.map(real=>({frequency:0,real,rigid:true}));
  if(B.length){
    const DB=B.map(v=>D.map(row=>dot(row,v)));
    const small=B.map((u,i)=>B.map((v,j)=>.5*(dot(u,DB[j])+dot(v,DB[i]))));
    const {values,vectors}=symmetricEigen(small);
    for(let k=0;k<values.length;k++){
      const real=zeros(d);
      for(let j=0;j<B.length;j++)for(let a=0;a<d;a++)real[a]+=vectors[k][j]*B[j][a];
      const v=values[k];
      modes.push({frequency:Math.sign(v)*Math.sqrt(Math.abs(v))*THZ,real,rigid:false});
    }
  }
  modes.sort((a,b)=>a.frequency-b.frequency);
  return {modes,rigid:rigid.length,mismatch};
}

// phononAt handles the Fourier sum over tied shortest supercell images.
// Keep the checked solver's separate real and imaginary components.
function solve({re,im},vectors){
  const eig=hermitianEigen(re,im);
  return {values:eig.values,eigen:vectors?eig.vectors:null};
}
function projection(real,imag,elements,groups){
  const weights=zeros(elements.length);
  for(let i=0;i<real.length;i++)weights[groups[Math.floor(i/3)]]+=real[i]**2+(imag?.[i]??0)**2;
  return weights;
}
function sampleFunctions(frame,modes,model){
  const symbols=frame.atoms.map(a=>a.element),elements=[...new Set(symbols)];
  const groups=symbols.map(x=>elements.indexOf(x));
  function sample(q,project=false,vectors=false){
    if(q.every(x=>x===0))return modes.map(({frequency,real,rigid})=>({frequency,rigid,
      weights:project?projection(real,null,elements,groups):null}));
    const result=phononAt(model,q,{vectors:project||vectors,solve});
    return result.modes.map(({frequency,vector})=>{
      if(!project)return {frequency,vector};
      return {frequency,weights:projection(vector.real,vector.imag,elements,groups)};
    });
  }
  return {sample,elements};
}

// A non-Γ animation must be periodic over the displayed cell. Never round
// the selected q to an easier one. A commensurate diagonal repeat along
// each axis suffices for both mesh and line samples.
function repeatsFor(q,n,model){
  const dim=[];
  for(const x of q){
    if(!Number.isFinite(x)||Math.abs(x)>.5)return null;
    let d=1;
    while(d<=100&&Math.abs(x*d-Math.round(x*d))>1e-9)d++;
    if(d>100)return null;
    dim.push(d);
  }
  const copies=dim[0]*dim[1]*dim[2];
  if(copies<2||copies*n>Math.min(512,potentials[model]?.maxAtoms??512))return null;
  return dim;
}
function* replicas([a,b,c]){
  for(let k=0;k<c;k++)for(let j=0;j<b;j++)for(let i=0;i<a;i++)yield [i,j,k];
}
function waveDisplacements(f,dim,q,{real,imag}){
  const {points}=latticeOf(f),vectors=[];
  let anchor=0,maximum=0;
  for(let i=0;i<real.length;i++){
    const magnitude=Math.hypot(real[i],imag[i])/Math.sqrt(points[Math.floor(i/3)].mass);
    if(magnitude>maximum){maximum=magnitude;anchor=i;}
  }
  // The dynamical matrix contains basis-site phases. Multiply by exp(i q·r)
  // including the fractional site position and fix one large component to
  // be real. Taking Re then gives a standing wave from the ±q pair.
  const origin=points[Math.floor(anchor/3)].frac,phase=Math.atan2(imag[anchor],real[anchor]);
  for(const shift of replicas(dim))for(const [j,p] of points.entries()){
    const r=p.frac.map((x,k)=>x-origin[k]+shift[k]),theta=2*Math.PI*dot(q,r)-phase;
    const c=Math.cos(theta)/Math.sqrt(p.mass),s=Math.sin(theta)/Math.sqrt(p.mass);
    vectors.push([0,1,2].map(k=>c*real[3*j+k]-s*imag[3*j+k]));
  }
  const peak=Math.max(...vectors.map(norm));
  return vectors.map(v=>v.map(x=>x/peak));
}
export function recordWaves(api,index,f,data,candidates,signal){
  let limited=false;
  const first=[],other=[],pairs=new Set();
  for(const {q,modes} of candidates){
    const key=sign=>q.map(x=>((Math.round(sign*x*1e10)%1e10)+1e10)%1e10).join(',');
    if(pairs.has(key(1)))continue;
    pairs.add(key(1));pairs.add(key(-1));
    const dim=repeatsFor(q,f.atoms.length,api.run.settings.model);
    if(!dim){limited=true;continue;}
    for(let i=0;i<modes.length&&modes[i].frequency<0;i++){
      (i?other:first).push({q,dim,mode:i,frequency:modes[i].frequency});
    }
  }
  if(!first.length)return limited;
  const modes=api.table('wave_modes',['frame','id','frequency_THz','qx','qy','qz','na','nb','nc','mode']);
  const vectors=api.table('wave_vectors',['frame','id','atom','dx','dy','dz']);
  const byFrequency=(a,b)=>a.frequency-b.frequency;
  const selected=first.sort(byFrequency).concat(other.sort(byFrequency)).slice(0,24).sort(byFrequency);
  const cache=new Map();
  for(const [i,{q,dim,mode,frequency}] of selected.entries()){
    signal?.throwIfAborted();
    if(!cache.has(q))cache.set(q,data.sample(q,false,true));
    const wave=waveDisplacements(f,dim,q,cache.get(q)[mode].vector);
    modes.push([index,i+1,frequency,...q,...dim,mode+1]);
    wave.forEach((v,j)=>vectors.push([index,i+1,j+1,...v]));
  }
  return limited||first.length+other.length>selected.length;
}

// Also used for offline packages. Validate stored repeats and vectors before
// expanding the cell. No inference, files or model weights are required.
export function waveModeFrame(packet,index,id){
  if(!Number.isInteger(index)||index<0||!Number.isInteger(id)||id<1||id>24)return null;
  const mode=packet?.tables?.wave_modes?.rows?.find(r=>r[0]===index&&r[1]===id);
  const rows=packet?.tables?.wave_vectors?.rows,raw=packet?.rows?.[index]?.frame;
  if(!mode||mode.length!==10||!(mode[2]<0)||!Array.isArray(rows)||!raw?.cell)return null;
  const dim=repeatsFor(mode.slice(3,6),raw.atoms.length,packet.settings?.model);
  if(!dim||dim.some((x,i)=>x!==mode[6+i]))return null;
  const f=calculatorFrame(raw),atoms=[],vectors=[];
  if(!f.pbc.every(Boolean))return null;
  for(const shift of replicas(dim)){
    const delta=times(shift,f.cell);
    for(const a of f.atoms)atoms.push({id:atoms.length+1,element:a.element,position:a.position.map((x,k)=>x+delta[k])});
  }
  for(const row of rows){
    if(row[0]!==index||row[1]!==id)continue;
    if(row.length!==6||row[2]!==vectors.length+1||vectors.length>=atoms.length||!row.every(Number.isFinite))return null;
    vectors.push(row.slice(3));
  }
  if(vectors.length!==atoms.length||Math.abs(Math.max(...vectors.map(norm))-1)>1e-8)return null;
  return {frame:{...f,atoms,cell:f.cell.map((row,i)=>row.map(x=>x*dim[i]))},vectors};
}

export async function finiteDisplacements(frame,s,predict,warnings){
  const isolated=s.mode==='molecular';
  const geometry=isolated?null:geometryFor(frame,s.supercell??1);
  const f=s.supercell?latticeFrame(geometry.supercell):frame;
  const sites=frame.atoms.map((_,i)=>i);
  const {reps,mapped}=isolated?{reps:sites,mapped:sites}:latticeMapping(geometry);
  const raw=await forceConstants(f,reps,s.displacement,predict,warnings);
  const {fc,diagnostics}=isolated?{fc:raw,diagnostics:{before:null,after:null}}:forceSymmetry(geometry,raw,true);
  const {modes,rigid,mismatch}=zoneCenter(frame,fc,mapped,isolated);
  const model=s.supercell?dynamicalModel(geometry,fc):null;
  return {modes,rigid,mismatch,...diagnostics,...sampleFunctions(frame,modes,model)};
}
