import assert from 'node:assert/strict';
import test from 'node:test';
import {catalogue,settings,run} from '../web/structure/potential-transport.mjs';
import {det,times} from '../web/structure/potential-transport-common.mjs';
import {decayFit} from '../web/structure/potential-transport-heat.mjs';
import {bandTangent,generalizedForce} from '../web/structure/potential-transport-path.mjs';
import {potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {resultFromRun,openResult,resultArchive} from '../web/structure/potential-results.mjs';
import {noteLabels} from '../web/structure/potential-curves.mjs';
import {rand} from '../web/structure/potential-study.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';

const model='nep89',p=potentials[model],all=[true,true,true];
const diag=a=>[[a,0,0],[0,a,0],[0,0,a]],zero=()=>[0,0,0];
const atom=(element,position)=>({element,position,velocity:zero()});
const box=(atoms,cell=diag(10))=>({atoms,cell,pbc:all,units:'angstrom'});
const x=box([atom('Si',zero())]);
const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,String(a)+' != '+b);
const fake=frame=>({frame,modelId:model,model:p.name,modelDigest:p.digest,volume:frame.pbc.every(Boolean)?det(frame.cell):null,
  energy:0,forces:frame.atoms.map(zero),stress:frame.pbc.every(Boolean)?diag(0):null,pressure:frame.pbc.every(Boolean)?0:null});
function packet(frames,mode='nve'){
  return resultFromRun({settings:{mode,model,dt:1},series:[frames.map(fake)],summaries:[{points:frames.map((_,step)=>({step,timeFs:step}))}]},frames[0]);
}
const records=t=>t.rows.map(r=>Object.fromEntries(t.columns.map((x,i)=>[x,r[i]])));
async function compute(task,v={},extra={},frame=x){
  const s=settings(frame,{model,task,...v},extra);
  const r=await run(frame,structuredClone(s),{evaluate:catalogue[task].requiresModel?fake:()=>assert.fail('offline task requested a model')});
  assert.ok(!r.settings.payload);
  const q=resultFromRun(r,frame),a=await openResult(await resultArchive(q));
  assert.deepEqual(a.tables,JSON.parse(JSON.stringify(r.tables)));
  return Object.fromEntries(Object.entries(a.tables).map(([k,t])=>[k,records(t)]));
}
test('six offline methods and four requiring real reference frames',()=>{
  assert.equal(Object.keys(catalogue).length,10);
  assert.equal(Object.values(catalogue).filter(t=>!t.requiresModel&&t.extra==='packet').length,6);
  for(const t of Object.values(catalogue))assert.equal(t.title.length,2);
});
function walk(rotated=false){
  const random=rand(1183);
  let u=0;
  return packet(times(1200,i=>{
    u+=random()>.5?.2:-.2;
    const loc=s=>rotated?[s*u*Math.SQRT1_2,s*u*Math.SQRT1_2,0]:[s*u,0,0];
    return box([atom('Li',loc(1)),atom('Li',loc(-1)),atom('S',[2,2,2])]);
  }));
}
test('Einstein tensor rotates with a random walk. Opposite equal-charge jumps cancel',async()=>{
  const v={species:'Li',chargeE:'1',jumpA:.1,firstLag:1,lastLag:10};
  for(const rotated of [false,true]){
    const a=await compute('ionConduction',v,{packet:walk(rotated)}),axis=a.diffusion_axes[0],t=a.ion_transport[0];
    assert.equal(a.diffusion_tensor.length,6);
    near(axis.D_cm2_s,3*t.self_cm2_s);
    near(Math.abs(axis.x),rotated?Math.SQRT1_2:1);
    near(axis.D_cm2_s,.002,.0006);
    near(t.collective_S_m,0);near(t.collective_over_NE,0);assert.ok(t.nernst_einstein_S_m>0);
    near(a.ion_van_hove.filter(r=>r.lag_fs===1).reduce((n,r)=>n+r.radial_self_per_A*.15,0),1);
  }
  const b=await compute('ionConduction',{...v,chargeE:''},{packet:walk()});
  assert.equal(b.ion_transport[0].nernst_einstein_S_m,null);
  assert.throws(()=>settings(x,{task:'ionConduction',...v,drift:'none'},{packet:walk()}));
});
test('a linear MSD under heating or cooling retains motion but yields no diffusion or conductivity estimates',async()=>{
  const p=walk(),v={species:'Li',chargeE:'1',jumpA:.1,firstLag:1,lastLag:10};
  p.settings.mode='nvt';
  p.rows.forEach(r=>{r.targetTemperature=300;r.temperature=300+Math.sin(r.step);});
  const control=await compute('ionConduction',v,{packet:p});
  assert.ok(control.diffusion_fit[0].D_cm2_s>0);
  for(const [task,sign] of [['diffusionTensor',1],['ionConduction',-1]]){
    p.rows.forEach(r=>{r.targetTemperature=300+sign*r.step/10;});
    const s=settings(x,{model,task,...v},{packet:p});
    const q=await openResult(await resultArchive(resultFromRun(await run(x,s,{}),x)));
    assert.ok(q.rows.every(r=>r.warnings.includes('diffusionDriven')));
    assert.ok(p.rows.every(r=>!r.warnings.includes('diffusionDriven')));
    assert.match(noteLabels(zh=>zh).diffusionDriven,/扩散系数/);
    assert.match(noteLabels((_,en)=>en).diffusionDriven,/diffusion/i);
    const a=q.tables,[fit]=records(a.diffusion_fit);
    assert.equal(fit.is_linear,1);
    for(const k of ['D_cm2_s','se_cm2_s','p025_cm2_s','p975_cm2_s','tensor_PSD'])assert.equal(fit[k],null);
    assert.equal(a.diffusion_axes.rows.length,0);assert.equal(a.diffusion_tensor.rows.length,0);
    for(const k of ['diffusion_msd','diffusion_sites'])assert.deepEqual(records(a[k]),control[k]);
    if(task==='ionConduction'){
      assert.deepEqual(a.ion_transport.rows[0].slice(4),Array(5).fill(null));
      for(const k of ['ion_van_hove','ion_residence','ion_jumps'])assert.deepEqual(records(a[k]),control[k]);
    }
  }
});
test('setpoint changes are checked within the selected production window before subsampling',async()=>{
  const p=walk(),v={species:'Li',jumpA:.1,firstLag:1,lastLag:10,stride:2};
  Object.assign(p.settings,{mode:'ensembleRun',ensemble:'nvt',temperature:300,initialK:50});
  p.rows.forEach(r=>{r.stage=r.index<10?1:2;r.targetTemperature=r.stage===1?100:300;});
  const fit=async(discard=0)=>(await compute('diffusionTensor',{...v,discard},{packet:p})).diffusion_fit[0];
  assert.ok((await fit()).D_cm2_s>0);
  p.rows[11].targetTemperature=600;
  assert.equal((await fit()).D_cm2_s,null);
  assert.ok((await fit(2)).D_cm2_s>0);
  p.rows[11].targetTemperature=300;p.rows[19].targetPressure=1;
  assert.equal((await fit()).D_cm2_s,null);
  p.rows[19].targetPressure=null;p.rows.at(-1).targetTemperature=600;
  assert.ok((await fit()).D_cm2_s>0); // last row is beyond the sampled interval
});
test('missing setpoints in an NVE segment do not inherit a ramp from another segment',async()=>{
  const p=walk(),v={species:'Li',jumpA:.1,firstLag:1,lastLag:10};
  assert.ok(p.rows.every(r=>r.targetTemperature===null&&r.temperature===null));
  const start=p.rows.length;
  p.segments.push({...p.segments[0],segment:1,start});
  p.rows.push(...p.rows.map(r=>({...r,index:r.index+start,segment:1,targetTemperature:r.step+1})));
  const fit=async segment=>(await compute('diffusionTensor',{...v,segment},{packet:p})).diffusion_fit[0];
  assert.equal((await fit(2)).D_cm2_s,null);
  assert.ok((await fit(1)).D_cm2_s>0);
  Object.assign(p.settings,{mode:'nvt',temperature:300,endTemperature:800});
  assert.equal((await fit(1)).D_cm2_s,null);
});
test('ballistic, irregular and variable-cell histories cannot produce a diffusion coefficient',async()=>{
  const frames=times(80,i=>box([atom('Li',[i,0,0]),atom('S',[0,1,0])]));
  const a=await compute('diffusionTensor',{species:'Li'},{packet:packet(frames)});
  near(a.diffusion_fit[0].power,2);
  assert.equal(a.diffusion_fit[0].D_cm2_s,null);
  const bad=packet(frames);bad.rows[3].timeFs+=.1;
  assert.throws(()=>settings(x,{task:'diffusionTensor'},{packet:bad}));
  frames[2].cell=diag(11);
  assert.throws(()=>settings(x,{task:'diffusionTensor'},{packet:packet(frames)}));
});
test('fundamental heat mode in a periodic diffusion equation',()=>{
  const L=140,D=.3,T=times(200,i=>5*i),amp=T.map(t=>64*Math.exp(-D*(2*Math.PI/L)**2*t));
  const fit=decayFit(T,amp,L);
  near(fit.r2,1);near(fit.alpha,3e-6,1e-15);
  assert.equal(decayFit(T,amp.map(x=>-x),L),null);
});
const header='t_fs F_invA Jx_eVA_fs Jy_eVA_fs Jz_eVA_fs\n';
test('signed fields, SI conversion, malformed imports and even response',async()=>{
  const v={method:'hnemd',verified:true},task='thermalCurrent';
  const supplied=(bias=0)=>header+[.01,-.01,.02,-.02].flatMap(F=>times(25,i=>[i,F,3*F+bias,F,0].join(' '))).join('\n');
  const a=await compute(task,v,{data:supplied()});
  near(a.heat_linearity[0].xx_W_mK,3*1.602176634e6/300000);
  const b=await compute(task,v,{data:supplied(.1)});
  assert.equal(b.heat_linearity[0].xx_W_mK,null);
  for(const data of [supplied().replace('0.03','3extra'),supplied().replace('1 0.01','2 0.01'),supplied().split('0 -0.02')[0],header]){
    assert.throws(()=>settings(x,{task,...v,model},{data}));
  }
  assert.throws(()=>settings(x,{task,model},{data:supplied()}));
});
test('GK extensive heat currents agree with direct integration but oscillation fails plateau gate',async()=>{
  const data=header+times(120,i=>[i*.5,0,(-1)**i,i%3,1].join(' ')).join('\n');
  const a=await compute('thermalCurrent',{lags:8,verified:true},{data});
  near(a.heat_correlation[1].C_xx_eV2A2_fs2,-1);
  near(a.heat_correlation[1].xx_W_mK,0);
  near(a.heat_correlation[0].C_yy_eV2A2_fs2,2/3);
  near(a.heat_correlation[1].yy_W_mK,.25*(2/3-39/119)*1.602176634e6/(1000*8.617333262145e-5*300**2));
  assert.equal(a.heat_plateau[0].k_W_mK,null);
});
test('RTA vs Hermitian pair in Wigner channel, reject omitted operators',async()=>{
  const h=['PHONON_radps_mps','Q 1','M 10 2 1000 0 0','M 12 2 0 1000 0','M 20 3 0 0 1000'].join('\n');
  const v={method:'wigner',verified:true};
  const data=h+'\nV 1 2 100 0 0 0 0 200\nV 2 3 0 0 0 0 0 0\nV 1 3 0 0 0 0 0 0';
  const a=await compute('phononTransport',v,{data});
  const [r,c,t]=a.phonon_transport;
  const [C,D]=a.phonon_channels.map(q=>q.capacity_eV_K);
  near(r.xx_W_mK,C*1e6/2*.1602176634/1000);
  near(c.xx_W_mK,.1602176634/1000*10000*11*(C/10+D/12)*2/8);
  near(c.zz_W_mK,4*c.xx_W_mK);near(t.xx_W_mK,c.xx_W_mK+r.xx_W_mK);
  const b=await compute('phononTransport',{verified:true},{data:h});
  near(b.phonon_transport[0].xx_W_mK,r.xx_W_mK);
  for(const raw of [h,data.replace('2 3','1 3'),data.replace('10 2','10 0'),data.replace('Q 1','Q 0.9')])
    assert.throws(()=>settings(x,{model,task:'phononTransport',...v},{data:raw}));
});
test('viscosity rejects static positions even with nonzero oscillating shear stress',async()=>{
  const f=box([atom('Al',[0,0,0]),atom('Al',[3,0,0])]);
  f.atoms[0].velocity=[.002,.003,0];f.atoms[1].velocity=[-.002,-.003,0];
  const h=packet(times(120,()=>f));
  h.rows.forEach((r,i)=>r.stress[0][1]=r.stress[1][0]=.01*(-1)**i);
  const a=await compute('shearViscosity',{lags:10},{packet:h});
  near(a.liquid_correlation[0].xy_GPa2,(.01*pressureFactor)**2);
  near(a.liquid_correlation[9].Fs,1);
  assert.ok(a.liquid_shear[1].xy_GPa>.01*pressureFactor);
  assert.equal(a.liquid_summary[0].eta_Pa_s,null);
  h.settings.mode='nvt';
  assert.throws(()=>settings(x,{task:'shearViscosity'},{packet:h}));
});
test('Debye dimer with opposite coherent weights, no bulk normalization',async()=>{
  const f={...box([atom('H',[0,0,0]),atom('Li',[2,0,0])]),pbc:all.map(()=>false),cell:null};
  const a=await compute('scattering',{lengths:'Li=-1 H=1'},{packet:packet([f])},f);
  for(const {q_inv_A:q,S_Debye:y} of a.scattering)near(y,1-Math.sin(2*q)/(2*q));
  assert.equal(a.pair_pdf[0].g_number,null);
  assert.equal(a.pair_pdf.reduce((n,r)=>n+r.ordered_pairs,0),2);
  assert.throws(()=>settings(f,{task:'scattering',lengths:'Li=2'},{packet:packet([f])}));
});
test('generalized cell and site forces via independent central differences for a skew cell',()=>{
  const C=[[2,.4,0],[.3,3,.2],[.1,0,4]],Q=[[3,.4,.2],[0,4,.3],[.1,.1,5]];
  const f=box([atom('Si',[1,1,1])],C),w=1.4,p=5;
  const z=[1,1,1,...Q.flat().map(a=>a*w)];
  const target=z=>{
    const cell=times(3,i=>z.slice(3+i*3,6+i*3).map(x=>x/w)),V=det(cell);
    const pos=coordinateTransform(cell).toCartesian(coordinateTransform(C).toFractional(z.slice(0,3)));
    const stress=pos.map(x=>pos.map(y=>x*y/V));
    return {frame:box([atom('Si',pos)],cell),volume:V,stress,forces:[pos.map(x=>-x)],H:pos.reduce((n,x)=>n+x*x/2,0)+p*V/pressureFactor};
  };
  const F=generalizedForce(f,target(z),w,p);
  F.forEach((x,i)=>{
    const h=1e-5,u=target(z.map((v,j)=>j===i?v+h:v)),d=target(z.map((v,j)=>j===i?v-h:v));
    near(x,(d.H-u.H)/(2*h),1e-8);
  });
  assert.deepEqual(bandTangent([0,1],[1,0],0,1,2),[1,0]);
});
test('cell path rejects literal site crossing between sampled images and left-handed cells',async()=>{
  const f=box([atom('Si',[1,0,0]),atom('Si',[4,0,0])]);
  const g=box([atom('Si',[5,0,0]),atom('Si',[1,0,0])]);
  const v={images:4,steps:1,branch:'literal'};
  await assert.rejects(compute('variableCellPath',v,{frames:[f,g]},f),/路径过近/);
  g.cell[0][0]*=-1;
  await assert.rejects(compute('variableCellPath',v,{frames:[f,g]},f),/右手/);
});
