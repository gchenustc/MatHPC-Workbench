import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {pressureFactor} from '../web/structure/energy-calculator.mjs';
import {vibrationSettings,runVibrations,waveModeFrame} from '../web/structure/potential-vibrations.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const THz=15.63330424,mSi=28.085;
const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const sc={units:'angstrom',pbc:[true,true,true],cell:[[4,0,0],[0,4,0],[0,0,4]],
  atoms:[{element:'Si',position:[0,0,0]}]};
const molecule={units:'angstrom',atoms:[
  {element:'H',position:[7,1,-1]},{element:'O',position:[8,3,1]}]};
const settings=(frame,task,values)=>vibrationSettings(frame,{task,model:'nep89',...values});
const run=(frame,task,values,evaluate)=>runVibrations(frame,settings(frame,task,values),{evaluate});

test('validate only active controls and refuse unsafe spectra, frozen sites or ambiguous boundaries',()=>{
  assert.throws(()=>settings(sc,'molecular'));
  assert.throws(()=>settings(molecule,'gamma'));
  assert.throws(()=>settings({...sc,pbc:[true,false,true]},'phonons'));
  assert.throws(()=>settings({...sc,atoms:[{...sc.atoms[0],movable:[false,true,true]}]},'qha'));
  for(const options of [{displacement:0},{tempPoints:2},{mesh:1},{supercell:2.5},{minTemp:600},{maxPercent:94},{points:4}])
    assert.throws(()=>settings(sc,'qha',options),e=>!!e.english);
  assert.throws(()=>settings(checkFrame('nep89'),'phonons',{model:'tuga',supercell:5,mesh:99}));
  assert.throws(()=>settings({...sc,atoms:Array(65).fill(sc.atoms[0])},'gamma'));
  assert.throws(()=>settings({...sc,atoms:Array(3).fill(sc.atoms[0])},'phonons',{model:'tuga',supercell:5}));
  assert.throws(()=>settings({...sc,atoms:[{...sc.atoms[0],element:'Tc'}]},'gamma'));
  const s=settings(molecule,'molecular',{supercell:NaN,mesh:NaN,points:NaN,maxPercent:NaN});
  for(const k of ['supercell','mesh','points','maxPercent'])assert.ok(!Object.hasOwn(s,k));
  assert.equal(settings(molecule,'molecular',{model:'orbmol',multiplicity:2}).multiplicity,2);
});

// Rank-one stretch Hessian for an arbitrarily oriented heteronuclear dimer.
function stretch(stiffness){
  const axis=[1/3,2/3,2/3];
  return f=>{
    const dx=axis.reduce((s,v,i)=>s+v*(f.atoms[1].position[i]-f.atoms[0].position[i]),-3);
    return {energy:.5*stiffness*dx*dx,forces:[1,-1].map(sign=>axis.map(x=>sign*stiffness*x*dx))};
  };
}
test('a linear molecule loses five rigid motions, keeps the imaginary internal direction and uses inverse square-root masses',async()=>{
  const before=structuredClone(molecule),expected=THz*Math.sqrt(2*(1/1.008+1/15.999));
  for(const sign of [1,-1]){
    const {tables:t,summaries}=await run(molecule,'molecular',{},stretch(2*sign));
    assert.equal(t.modes.rows.length,1);assert.equal(t.vibration_check.rows[0][5],5);
    const [,mode,freq,wavenumber,imaginary,rigid]=t.modes.rows[0];
    assert.equal(mode,1);near(freq,sign*expected);
    near(wavenumber,sign*expected*33.35640952,1e-6);
    assert.equal(imaginary,+(sign<0));assert.equal(rigid,0);
    const [h,o]=t.vectors.rows.map(row=>row.slice(3));
    near(Math.hypot(...h),1);
    h.forEach((v,k)=>near(v*1.008+o[k]*15.999,0));
    near(h[1],2*h[0]);near(h[2],2*h[0]);
    const row=t.vibrational_thermo.rows[0];
    if(sign===1){
      near(row[2],expected*4.135667696e-3/2);near(row[3],row[2]);
      assert.deepEqual(row.slice(4),[0,0,1,0,0]);
      const hot=t.vibrational_thermo.rows.at(-1);
      assert.ok(hot[3]<hot[2]&&hot[4]>0&&hot[5]>0);
    }else{
      assert.deepEqual(row.slice(2),[null,null,null,null,0,1,0]);
      assert.ok(summaries[0].points[0].warnings.includes('vibration_imaginary'));
    }
  }
  assert.deepEqual(molecule,before);
});
test('nonlinear molecules remove rotations as well as translations, even for a Hessian that penalizes both',async()=>{
  const f=checkFrame('orbmol'),mass=[15.999,1.008,1.008];
  const {tables:t}=await run(f,'molecular',{},trial=>({energy:0,forces:trial.atoms.map((a,i)=>
    a.position.map((x,k)=>mass[i]*(f.atoms[i].position[k]-x)))}));
  assert.equal(t.vibration_check.rows[0][5],6);
  assert.equal(t.modes.rows.length,3);
  for(const [,mode,frequency] of t.modes.rows){
    near(frequency,THz);
    const v=t.vectors.rows.filter(r=>r[1]===mode).map(r=>r.slice(3));
    for(let k=0;k<3;k++){
      const a=(k+1)%3,b=(k+2)%3;
      near(mass.reduce((p,m,i)=>p+m*v[i][k],0),0);
      near(mass.reduce((p,m,i)=>p+m*(f.atoms[i].position[a]*v[i][b]-f.atoms[i].position[b]*v[i][a]),0),0);
    }
  }
});

// Monatomic cubic lattice: each site has six isotropic springs. The sum
// contains both copies of a neighbor even when a two-cell repeat folds them
// onto one atom. U(V) is independently quadratic in the cell volume.
function cubic({spring=()=>1,force=0,bias=0,minimum=64}={}){
  return f=>{
    const n=Math.round(Math.cbrt(f.atoms.length)),a=f.cell[0][0]/n,V=a**3;
    const shifts=f.atoms.map(({position},i)=>position.map((x,k)=>x-a*(Math.floor(i/n**k)%n)));
    const forces=shifts.map((u,i)=>u.map((x,k)=>{
      let result=force-bias*x;
      for(let d=0;d<3;d++){
        const stride=n**d,id=Math.floor(i/stride)%n;
        for(const step of [-1,1]){
          const j=i+stride*((id+step+n)%n-id);
          result+=spring(V)*(shifts[j][k]-x);
        }
      }
      return result;
    }));
    return {frame:f,volume:V*n**3,energy:.005*(V-minimum)**2*n**3,forces};
  };
}
function area(rows,index){
  return rows.slice(1).reduce((sum,row,i)=>sum+(row[1]-rows[i][1])*(row[index]+rows[i][index])/2,0);
}
test('supercell Fourier interpolation matches a cubic spring lattice at mesh points and in between, including tied images',async()=>{
  for(const supercell of [2,3]){
    const {tables:t}=await run(sc,'phonons',{supercell,mesh:3,bandPoints:5},cubic());
    assert.equal(t.dispersion.rows.length,21*3);
    assert.equal(t.phonon_mesh.rows.length,27*3);
    for(const [, , ,freq,...q] of [...t.dispersion.rows,...t.phonon_mesh.rows]){
      const lambda=q.reduce((s,x)=>s+4*Math.sin(Math.PI*x)**2,0)/mSi;
      near(freq,THz*Math.sqrt(lambda));
    }
    near(t.dispersion.rows[15][1],Math.PI/4);
    near(area(t.phonon_dos.rows,2),3);
    near(area(t.phonon_dos.rows,3),3);
    near(t.vibrational_thermo.rows[0][6],3-3/27);
    near(t.vibrational_thermo.rows[0][8],3/27);
    assert.equal(t.vibration_check.rows[0][8],0);
  }
});
test('the acoustic sum rule corrects a Cartesian drift without discarding nonzero-q imaginary branches',async()=>{
  const {tables:t,summaries}=await run(sc,'phonons',{mesh:2},cubic({spring:()=>-1,bias:.1}));
  const diagnostic=t.vibration_check.rows[0];
  near(diagnostic[2],.1);near(diagnostic[3],0);
  assert.ok(diagnostic[6]<-1&&diagnostic[7]>0);
  assert.ok(summaries[0].points[0].warnings.includes('vibration_imaginary'));
  assert.deepEqual(t.modes.rows.map(r=>[r[2],r[5]]),[[0,1],[0,1],[0,1]]);
  assert.equal(t.vibrational_thermo.rows[0][2],null);
});
const chain={...sc,atoms:[...sc.atoms,{element:'C',position:[1,0,0]}]};
function alternatingSprings(sign){
  return trial=>{
    const n=trial.atoms.length/2;
    const u=trial.atoms.map(({position},i)=>position.map((x,k)=>x-(i>=n&&k===0?1:0)-
      4*(Math.floor(i/2**k)%2)));
    return {energy:0,forces:u.map((v,i)=>v.map((x,k)=>{
      const j=i<n?i+n:i-n;
      return sign*(2*(u[j][k]-x)+(u[j^1][k]-x));
    }))};
  };
}
test('complex diatomic dispersion and site projections agree with an alternating-spring chain',async()=>{
  const {tables:t}=await run(chain,'phonons',{supercell:2,mesh:4},alternatingSprings(1));
  for(const [, ,mode,freq,qx] of t.dispersion.rows){
    const a=3/mSi,b=3/12.011,c=(5+4*Math.cos(2*Math.PI*qx))/(mSi*12.011);
    const eigen=.5*(a+b+(mode<=3?-1:1)*Math.sqrt((a-b)**2+4*c));
    near(freq,THz*Math.sqrt(Math.max(0,eigen)),1e-6);
  }
  near(area(t.phonon_dos.rows,2),6);
  near(area(t.phonon_dos.rows,3),3);
  near(area(t.phonon_dos.rows,4),3);
  for(const [, ,total,si,c] of t.phonon_dos.rows)near(si+c,total);
});
test('a non-Γ instability uses the complex basis-site phase and an exactly commensurate repeat',async()=>{
  const {tables}=await run(chain,'phonons',{supercell:2,mesh:2,bandPoints:2},alternatingSprings(-1));
  const mode=tables.wave_modes.rows.find(r=>r[3]===.25&&!r[4]&&!r[5]);
  assert.ok(mode&&mode[2]<0);
  assert.deepEqual(mode.slice(6,9),[4,1,1]);
  const packet={tables,rows:[{frame:chain}]};
  const {frame,vectors:v}=waveModeFrame(packet,0,mode[1]);
  assert.equal(frame.atoms.length,8);assert.deepEqual(frame.cell[0],[16,0,0]);
  const lambda=-((mode[2]/THz)**2);
  for(let i=0;i<8;i++){
    assert.equal(frame.atoms[i].element,i%2?'C':'Si');
    assert.equal(frame.atoms[i].position[0],4*Math.floor(i/2)+i%2);
    const next=(i+(i%2?1:7))%8;
    for(let d=0;d<3;d++){
      const x=v[i][d],force=3*x-2*v[i^1][d]-v[next][d];
      near(force,-lambda*(i%2?12.011:mSi)*x);
      near(x,-v[(i+4)%8][d]);
    }
  }
});
test('real unstable Si exports bounded non-Γ preview data, validates archive records and leaves the primitive frame untouched',async()=>{
  const f={...sc,cell:[[3,0,0],[0,3,0],[0,0,3]]};
  const out=await run(f,'phonons'),archive=await resultArchive(resultFromRun(out,f));
  const p=await openResult(archive);
  assert.ok(archive.size<1024*1024);
  assert.equal(p.tables.wave_modes.rows.length,24);
  assert.ok(p.rows[0].warnings.includes('vibration_wave_limited'));
  assert.deepEqual(p.tables.wave_modes.rows[0].slice(3,9),[.5,.5,0,2,2,1]);
  const {frame,vectors}=waveModeFrame(p,0,1);
  assert.deepEqual(frame.cell,[[6,0,0],[0,6,0],[0,0,3]]);
  for(const [i,v] of vectors.entries())near(v[0],[1,-1,-1,1][i]);
  frame.atoms[0].position[0]=9;vectors[0][0]=9;
  assert.equal(p.rows[0].frame.atoms[0].position[0],0);
  near(waveModeFrame(p,0,1).vectors[0][0],1);
  assert.equal(waveModeFrame({tables:{}},0,1),null);
  assert.equal(waveModeFrame(p,1,1),null);
  p.tables.wave_modes.rows[0][6]=1e9;
  assert.equal(waveModeFrame(p,0,1),null);
  p.tables.wave_vectors.rows[0][3]=5;
  p.tables.wave_modes.rows[0][6]=2;
  assert.equal(waveModeFrame(p,0,1),null);
});

test('QHA minimizes U + F + PV under compression and estimates volumetric expansion from adjacent temperatures',async()=>{
  const {tables:t}=await run(sc,'qha',{mesh:2,pressureGPa:1},cubic());
  const v=64-1/(.01*pressureFactor);
  for(const [i,[temperature,volume,alpha,G,B,resolved]] of t.qha.rows.entries()){
    assert.equal(resolved,1);near(volume,v);
    near(B,.01*v*pressureFactor);
    near(G,.005*(v-64)**2+t.vibrational_thermo.rows[i][3]+v/pressureFactor);
    if(temperature===0||temperature===600)assert.equal(alpha,null);
    else near(alpha,0);
  }
  const {tables:u}=await run(sc,'qha',{mesh:2},cubic({spring:V=>Math.exp((64-V)/10)}));
  const [left,mid,right]=u.qha.rows.slice(2,5);
  assert.ok(mid[2]>0);
  near(mid[2],(right[1]-left[1])/(200*mid[1]),1e-12);
});
test('QHA keeps samples without fitting through unstable, soft, unrelaxed or unbracketed cells',async()=>{
  for(const cfg of [{minimum:60.16},{minimum:70},{force:.04},
    {spring:V=>Math.abs(V-64)<.01?-1:1},{spring:()=>1e-8}]){
    const out=await run(sc,'qha',{mesh:2},cubic(cfg));
    for(const row of out.tables.qha.rows)assert.deepEqual(row.slice(1),[null,null,null,null,0]);
    assert.equal(out.tables.qha_samples.rows.length,35);
    if(cfg.spring||cfg.force)assert.ok(out.tables.qha_samples.rows.some(row=>!row[7]&&row[6]===null));
    assert.ok(out.summaries[0].points.every(p=>p.warnings.includes('qha_unresolved')));
  }
});
test('progress counts only requested evaluations and cancellation is observed on the final displacement too',async()=>{
  const f=structuredClone(sc),s=settings(f,'phonons'),steps=[];
  let calls=0;
  const evaluate=frame=>{calls++;return cubic()(frame);};
  await runVibrations(f,s,{evaluate,progress:info=>steps.push(info.fraction)});
  assert.equal(calls,7);assert.equal(steps.at(-1),1);
  assert.ok(steps.every((x,i)=>i===0||x>=steps[i-1]));
  for(const at of [1,7]){
    const abort=new AbortController();calls=0;
    await assert.rejects(runVibrations(f,s,{evaluate,signal:abort.signal,progress:p=>{
      if(p.step===at)abort.abort();
    }}),{name:'AbortError'});
    assert.equal(calls,at);
  }
  assert.deepEqual(f,sc);
});
test('local NEP and MatterSim produce triply degenerate optical modes and self-contained round trips',async()=>{
  for(const [model,task] of [['nep89','molecular'],['nep89','gamma'],['nep89','phonons'],['nep89','qha'],['mattersim','gamma']]){
    const f=checkFrame(task==='molecular'?'orbmol':model);
    if(task!=='molecular')f.atoms[1].position=[1.1,1.1,1.1];
    const before=structuredClone(f);
    const result=await runVibrations(f,settings(f,task,{model}));
    const packet=resultFromRun(result,f),reopened=await openResult(await resultArchive(packet));
    assert.equal(reopened.models[0].id,model);
    assert.deepEqual(reopened.tables,JSON.parse(JSON.stringify(result.tables)));
    assert.deepEqual(f,before);
    if(task==='molecular')assert.equal(packet.tables.modes.rows.length,3);
    if(task==='qha')assert.ok(packet.tables.qha.rows.every(row=>row[1]>20&&row[1]<21));
    if(task==='gamma'){
      const frequencies=packet.tables.modes.rows.map(row=>row[2]);
      assert.deepEqual(frequencies.slice(0,3),[0,0,0]);
      for(const x of frequencies.slice(3))near(x,model==='nep89'?23.52671:22.96406,.002);
    }
  }
});
