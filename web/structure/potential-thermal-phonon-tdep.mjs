// Explicit TDEP text import in eV, Å and lattice translations. Avoid
// refolding already image-resolved pairs into a shortest-image supercell.
import {numberToken as token} from './potential-phonon-input.mjs';
import {latticeOf,times} from './lattice-geometry.mjs';
import {norm,dot,sub} from './periodic-distance.mjs';
import {fail,number} from './potential-study.mjs';
import {hermitianEigen} from './potential-spectrum.mjs';
import {phononAt} from './harmonic-native.mjs';
import {factor,writeBands,displacements,effective} from './potential-thermal-phonon-harmonic.mjs';
import {scattering} from './potential-thermal-phonon-scattering.mjs';

const format=()=>fail('请核对 TDEP 文件顺序、原子顺序、单位、晶胞及条目数。仅接受无极性修正的力常数。',
  'Check TDEP order, sites, units, cell and counts. Only force constants without a polar correction are supported.');
export function numeric(v){
  if(!token.test(v))format();
  const x=Number(v.replace(/[dD]/,'e'));
  if(!Number.isFinite(x)||Math.abs(x)>1e12)format();
  return x;
}
function reader(text){
  let pos=0;
  function line(){
    while(pos<text.length){
      const end=text.indexOf('\n',pos),raw=text.slice(pos,end<0?undefined:end);
      pos=end<0?text.length:end+1;
      if(raw.length>1024)format();
      const row=raw.split('#')[0].trim();
      if(row)return row.split(/\s+/);
    }
    return null;
  }
  function take(n,description=false){
    const a=line();
    if(!a||a.length<n||a.length>n&&(!description||token.test(a[n])))format();
    return a.slice(0,n).map(numeric);
  }
  function count(max,min=1){
    const [v]=take(1,true);
    if(v<min||v>max||!Number.isInteger(v))format();
    return v;
  }
  function translation(){
    const r=take(3);
    if(r.some(x=>Math.abs(x-Math.round(x))>1e-6||Math.abs(x)>1000))format();
    return r.map(Math.round);
  }
  return {take,count,translation,end(){if(line())format();}};
}

export function tdepFit(ctx,text){
  const {api,f,s,signal}=ctx,n=f.atoms.length;
  const {count,take,end}=reader(text);
  if(count(64)!==n)format();
  const frames=count(Math.min(40000,Math.floor(500000/n)),8);
  const dt=number(take(1,true)[0],.00001,1e5,'采样间距','Time spacing');
  const T=number(take(1,true)[0],.001,1e5,'温度','Temperature');
  const rows=Array.from({length:frames},(_,i)=>{
    if(!(i%64))signal?.throwIfAborted();
    const atoms=f.atoms.map(a=>{
      const v=take(3);
      if(v.some(x=>Math.abs(x)>1e4))format();
      return {position:times(v,f.cell).map((x,k)=>x+f.origin[k])};
    });
    return {frame:{atoms}};
  });
  for(const r of rows)r.forces=f.atoms.map(()=>take(3));
  end();
  api.table('tdep_samples',['sites','samples','dt_fs','temperature_K']).push([n,frames,dt,T]);
  const external={...ctx,rows,external:true};
  const samples=displacements(external);
  if(samples)effective(external,samples);
}

export function readTdep(ctx,text){
  const {f,s,api,masses}=ctx,primitive=latticeOf(f),n=masses.length;
  const {count,take,translation,end}=reader(text);
  if(count(n)!==n)format();
  const cutoff=take(1,true)[0],entries=[],pairs=new Map();
  const displacement=(i,j,r)=>r.map((x,m)=>x+primitive.points[j].frac[m]-primitive.points[i].frac[m]);
  const asr=Array.from({length:n},()=>new Float64Array(9));
  for(let i=0;i<n;i++){
    const size=count(50000);
    if(size+entries.length>60000)format();
    for(let m=0;m<size;m++){
      const j=count(n)-1,r=translation(),d=displacement(i,j,r);
      if(norm(times(d,f.cell))>cutoff+.005)format();
      const values=[...take(3),...take(3),...take(3)],key=[i,j,...r].join(',');
      if(pairs.has(key))format();
      pairs.set(key,values);
      entries.push({i:3*i,j:3*j,v:[d],values,w:1/Math.sqrt(masses[i]*masses[j])});
      values.forEach((x,k)=>asr[i][k]+=x);
    }
  }
  if(count(0,0)!==0)format();
  let mismatch=0;
  for(const [key,values] of pairs){
    const [i,j,...r]=key.split(',').map(Number);
    const reverse=pairs.get([j,i,...r.map(x=>-x)].join(','));
    if(!reverse)format();
    values.forEach((x,k)=>mismatch=Math.max(mismatch,Math.abs(x-reverse[3*(k%3)+Math.floor(k/3)])));
  }
  const residual=Math.max(...asr.flatMap(v=>Array.from(v,Math.abs)));
  if(mismatch>1e-5||residual>.001)
    fail('导入的二阶力常数不满足置换对称性或声学和则。','Imported tensor fails pair symmetry or the acoustic sum rule.');
  api.table('tdep_pairs',['pairs','cutoff_A','asr_eV_A2','asymmetry_eV_A2','temperature_K'])
    .push([pairs.size,cutoff,residual,mismatch,s.temperature]);
  const model={entries,geometry:{primitive},n:3*n,factor};
  if(s.mode==='tdepBands'){end();return {model};}
  if(count(n)!==n)format();
  const r3=take(1,true)[0],triples=[],seen=new Map();
  for(let i=0;i<n;i++){
    const size=count(40000);
    if(size+triples.length>40000)format();
    for(let m=0;m<size;m++){
      if(count(n)-1!==i)format();
      const j=count(n)-1,k=count(n)-1;
      const a=translation(),b=sub(translation(),a),c=sub(translation(),a);
      const u=displacement(i,j,b),v=displacement(i,k,c);
      const length=Math.max(...[u,v,sub(u,v)].map(x=>norm(times(x,f.cell))));
      if(length>r3+.005)format();
      const values=Array.from({length:9},()=>take(3)).flat(),key=[i,j,k,...b,...c].join(',');
      if(seen.has(key))format();
      seen.set(key,values);
      triples.push({i,j,k,b,c,u,v,values,length,w:1/Math.sqrt(masses[i]*masses[j]*masses[k])});
    }
  }
  end();
  let mismatch3=0;
  for(const {i,j,k,b,c,values} of triples){
    const swapped=seen.get([i,k,j,...c,...b].join(','));
    const flipped=seen.get([j,i,k,...b.map(x=>-x),...sub(c,b)].join(','));
    if(!swapped||!flipped)format();
    for(let x=0;x<3;x++)for(let y=0;y<3;y++)for(let z=0;z<3;z++){
      const value=values[x*9+y*3+z];
      mismatch3=Math.max(mismatch3,Math.abs(value-swapped[x*9+z*3+y]),Math.abs(value-flipped[y*9+x*3+z]));
    }
  }
  if(mismatch3>1e-5)format();
  const active=s.tripletCutoff?triples.filter(t=>t.length<=s.tripletCutoff):triples;
  if(!active.length)format();
  if(active.length!==triples.length)ctx.warnings.add('phonon_truncation');
  api.table('tdep_triples',['triples','used','cutoff_A','asymmetry_eV_A3'])
    .push([triples.length,active.length,r3,mismatch3]);
  return {model,triples:active};
}

function eigen(model,q){
  const solve=({re,im})=>{
    const {values,vectors}=hermitianEigen(re,im);
    return {values,eigen:vectors};
  };
  return phononAt(model,q,{solve}).modes;
}
// Evaluate −q₀ + q₁ + q₂ = 0 without wrapping q₂ independently: eigenvectors
// and r-dependent phases must have the same reciprocal-lattice gauge.
function projectTarget(n,triples,vector,q1,q2){
  const re=new Float64Array(n*n),im=new Float64Array(n*n);
  for(const {i,j,k,u,v,w,values} of triples){
    const a=2*Math.PI*(dot(u,q1)+dot(v,q2)),c=Math.cos(a)*w,s=Math.sin(a)*w;
    for(let x=0;x<3;x++){
      const r=vector.real[3*i+x],b=vector.imag[3*i+x];
      const p=r*c+b*s,t=r*s-b*c;
      for(let y=0;y<3;y++)for(let z=0;z<3;z++){
        const m=(3*j+y)*n+3*k+z,phi=values[x*9+y*3+z];
        re[m]+=p*phi;im[m]+=t*phi;
      }
    }
  }
  return {re,im};
}

export function tdep(ctx,text){
  const {model,triples}=readTdep(ctx,text);
  if(!triples){writeBands(ctx,model);return;}
  const {s,signal,api}=ctx,m=s.mesh,n=model.n;
  if(m**3*(n*n+triples.length)>3e6||m**3*n**2>50000)
    fail('三声子网格太密，请减少网格或原胞原子数。','Reduce the three-phonon mesh or primitive cell size.');
  const q0=s.qTarget,modes=eigen(model,q0),branch=s.branch||n;
  const {frequency,vector}=modes[branch-1];
  const near=modes.some((p,i)=>i!==branch-1&&Math.abs(frequency-p.frequency)<.001);
  const calc=scattering(ctx,frequency,m,near);
  api.table('scattering_target',['qx','qy','qz','mode','frequency_THz']).push([...q0,branch,frequency]);
  for(let z=0;z<m;z++)for(let y=0;y<m;y++)for(let x=0;x<m;x++){
    signal?.throwIfAborted();
    const q1=[x/m,y/m,z/m],q2=sub(q0,q1),a=eigen(model,q1),b=eigen(model,q2);
    const {re,im}=projectTarget(n,triples,vector,q1,q2);
    for(const [j,left] of a.entries()){
      const r=new Float64Array(n),v=new Float64Array(n);
      for(let i=0;i<n;i++)for(let k=0;k<n;k++){
        const u=re[i*n+k],w=im[i*n+k],c=left.vector.real[i],d=left.vector.imag[i];
        r[k]+=u*c-w*d;v[k]+=u*d+w*c;
      }
      for(const [k,right] of b.entries()){
        const p=dot(r,right.vector.real)-dot(v,right.vector.imag);
        const t=dot(r,right.vector.imag)+dot(v,right.vector.real);
        calc.accumulate(q1,j+1,k+1,left.frequency,right.frequency,p*p+t*t);
      }
    }
  }
  calc.finish();
}
