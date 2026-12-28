import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue,run,settings,sampleEnsemble} from '../web/structure/potential-ensemble.mjs';
import {openResult,resultArchive,resultFromRun} from '../web/structure/potential-results.mjs';
import {potentials,pressureFactor as GPa} from '../web/structure/energy-calculator.mjs';
import {barostat,loading,pressureTensor,strain,cellMetrics} from '../web/structure/potential-ensemble-cell.mjs';
import {settings as transport} from '../web/structure/potential-transport.mjs';

const model='nep89',m=potentials[model],kT=300*8.617333262145e-5;
const base={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell:[[6,0,0],[0,6,0],[0,0,6]],
  atoms:[{element:'Si',position:[2,3,3]},{element:'Si',position:[4,3,3]}]};
const zero=()=>[0,0,0];
const blank=frame=>({frame,modelId:model,model:m.name,modelDigest:m.digest,energy:0,forces:frame.atoms.map(zero),
  stress:frame.pbc.every(Boolean)?[zero(),zero(),zero()]:null,maxForce:0,warnings:[]});
const energy=(frame,fields)=>({...blank(frame),...fields});
const near=(x,y,tol=1e-10)=>assert.ok(Math.abs(x-y)<tol,'Expected '+y+' ± '+tol+', got '+x);
const pair={...base,pbc:[false,false,false],cell:null};
const stiffness=[3,7,13];
function harmonic(f){
  const d=f.atoms[1].position.map((v,j)=>v-f.atoms[0].position[j]-(j===0?2:0));
  const force=d.map((x,j)=>x*stiffness[j]);
  return energy(f,{energy:d.reduce((sum,x,j)=>sum+.5*x*force[j],0),forces:[force,force.map(x=>-x)]});
}

const inputs=(extra={})=>({model,ensemble:'nvt',steps:19,dt:.5,saveEvery:4,seed:145,...extra});
test('initial T changes only the velocity draw and is preserved across two exact restarts',async()=>{
  const opts=inputs({initialK:100,temperature:400,steps:9,saveEvery:1});
  const whole=await packet(base,opts),warm=await packet(base,{...opts,initialK:400});
  near(whole.rows[0].temperature*4,warm.rows[0].temperature);
  assert.equal(whole.rows[0].targetTemperature,400);
  const left=await packet(base,{...opts,steps:3});
  const resume=p=>packet(base,{model,start:'resume',steps:3,saveEvery:1},{packet:p});
  const end=await resume(await resume(left));
  assert.equal(end.settings.initialK,100);
  assert.deepEqual(end.rows.map(x=>x.frame),whole.rows.slice(6).map(x=>x.frame));
  assert.deepEqual(end.settings.checkpoint,whole.settings.checkpoint);
  assert.throws(()=>settings(base,{...opts,initialK:NaN}));
});
async function packet(frame,v,extra={},evaluate=blank){
  const s=settings(frame,v,extra);
  const r=await run(frame,s,{evaluate});
  return openResult(await resultArchive(resultFromRun(r,s.payload?.frame??frame)));
}

test('transport excludes a repeated checkpoint before discarding and striding production samples',async()=>{
  const resume=(p,steps)=>packet(base,{model,start:'resume',steps,saveEvery:2},{packet:p});
  for(const n of [3,4]){
    const first=await packet(base,inputs({ensemble:'nve',steps:n,saveEvery:2}));
    const next=await resume(first,10),longer=await resume(first,20);
    const before=structuredClone(next.rows);
    assert.equal(next.rows[0].step,n);
    assert.equal(next.rows[0].stage,2);
    for(const task of ['diffusionTensor','ionConduction','shearViscosity']){
      const data=transport(base,{task},{packet:next});
      assert.deepEqual(data.payload.rows.map(r=>r.step),n===3?[4,6,8,10,12]:[6,8,10,12,14]);
      assert.equal(data.intervalFs,1);
      assert.equal(!!data.trimmedLast,n===3);
      const selected=transport(base,{task,discard:1,stride:2},{packet:longer});
      assert.deepEqual(selected.payload.rows.map(r=>r.step),n===3?[6,10,14,18,22]:[8,12,16,20,24]);
      assert.equal(selected.intervalFs,2);
    }
    assert.deepEqual(next.rows,before);
    next.settings.checkpoint.step++;
    assert.throws(()=>transport(base,{task:'diffusionTensor'},{packet:next}),e=>/Restart frame/.test(e.english));
  }
});

test('a new ensemble production stage keeps its first post-warm-up sample',async()=>{
  const p=await packet(base,inputs({ensemble:'nve',steps:12,equilibration:3,saveEvery:2}));
  const data=transport(base,{task:'diffusionTensor'},{packet:p});
  assert.deepEqual(data.payload.rows.map(r=>r.step),[4,6,8,10,12]);
});

test('every visible default validates, inactive fields are ignored and the output budget is checked before work',()=>{
  const visible={model};
  for(const field of catalogue.ensembleRun.fields)if(!field.when||field.when(visible))visible[field.key]=field.value;
  assert.deepEqual(settings(base,visible),settings(base,{model}));
  assert.equal(settings(base,inputs({ensemble:'nve',pressureGPa:NaN,tauFs:NaN})).thermostat,undefined);
  for(const v of [{ensemble:'bad'},{steps:0},{equilibration:20},{dt:NaN},{temperature:0},{tauFs:.1},
    {thermostat:'nhc',chainLength:0},{ensemble:'npt',barostat:'stress',sigmaXZ:NaN},
    {ensemble:'npt',barostat:'normal',tauPFs:1},{ensemble:'npt',barostat:'scr',compressibility:0},
    {start:'previous'},{start:'velocities'},{steps:100000,saveEvery:1}])assert.throws(()=>settings(base,inputs(v)));
  for(const f of [pair,{...base,cell:[[6,0,0],[0,6,0],[1,0,6]]}])
    assert.throws(()=>settings(f,inputs({ensemble:'npt',barostat:'plane'})));
  assert.throws(()=>settings({...base,atoms:base.atoms.map(a=>({...a,movable:[true,false,true]}))},inputs()));
  assert.throws(()=>settings({...base,atoms:base.atoms.map(a=>({...a,velocity:[1,0,0]}))},inputs({start:'velocities'})));
  assert.equal(settings(base,inputs({steps:100000,saveEvery:100})).steps,100000);
});

test('cancel, non-finite forces, broken stress and unstable cell steps fail closed',async()=>{
  const stopped=new AbortController();
  let samples=0;
  await assert.rejects(sampleEnsemble(pair,inputs(),{evaluate:harmonic,signal:stopped.signal,onStep:()=>{
    if(++samples===3)stopped.abort();
  }}),{name:'AbortError'});
  assert.equal(samples,3);
  for(const extra of [{forces:[zero(),[0,NaN,0]]},{stress:null},{stress:[[0,1,0],zero(),zero()]},{energy:NaN},{volume:0}])
    await assert.rejects(sampleEnsemble(base,inputs({ensemble:'nph'}),{evaluate:f=>energy(f,extra)}));
  await assert.rejects(sampleEnsemble(base,inputs({ensemble:'npt',pressureGPa:100,barostat:'scr',barostatInterval:1,
    compressibility:1,tauPFs:1}),{evaluate:blank}),/晶胞/);
});

test('all propagators restart identically after export, even between volume moves and at odd Gaussian counts',async()=>{
  const configurations=[
    {ensemble:'nve'},{ensemble:'nph',pressureGPa:.8},
    ...['langevin','csvr','nhc'].map(thermostat=>({thermostat})),
    ...['mc','scr','semi','plane','normal','flex','stress'].map(barostat=>({ensemble:'npt',barostat,thermostat:'nhc',
      sigmaXY:.05,pressureGPa:.2,barostatInterval:3}))
  ];
  for(const v of configurations){
    const all=inputs({...v,equilibration:5,steps:26,saveEvery:1});
    const one=await packet(base,all),left=await packet(base,{...all,steps:11,saveEvery:7});
    assert.deepEqual(left.rows.map(x=>x.step),[0,5,7,11]);
    const right=await packet(base,{model,start:'resume',steps:15,saveEvery:1},{packet:left});
    assert.deepEqual(right.settings.checkpoint,one.settings.checkpoint);
    assert.deepEqual(right.tables.ensemble_stats.rows,one.tables.ensemble_stats.rows);
    assert.deepEqual(right.rows.map(x=>x.frame),one.rows.slice(11).map(x=>x.frame));
    assert.deepEqual(right.rows.map(x=>x.step),one.rows.slice(11).map(x=>x.step));
    assert.equal(right.tables.ensemble_blocks.rows.reduce((sum,r)=>sum+r[2],0),15);
  }
});

test('legacy imported velocities resume across multiple segments after one center-of-mass correction',async()=>{
  const start={...base,velocityUnit:'angstrom/fs',atoms:base.atoms.map((a,i)=>({...a,velocity:[i*.004,.006,-.002]}))};
  for(const ensemble of ['nve','nvt','npt']){
    const options=inputs({ensemble,thermostat:'langevin',start:'velocities',removeDrift:true,saveEvery:1,steps:12});
    const full=await packet(start,options);
    // This helper stores only the geometry that reached the integrator, as
    // did existing v1 archives before raw input velocities were recorded.
    const old=await packet(start,{...options,steps:5,saveEvery:3});
    assert.equal(old.tables.input_velocities,undefined);
    assert.equal(old.settings.removeDrift,true);
    const resume=(p,steps)=>packet(base,{model,start:'resume',steps,saveEvery:1},{packet:p});
    const middle=await resume(old,3),right=await resume(middle,4);
    assert.deepEqual(middle.rows.map(r=>r.frame),full.rows.slice(5,9).map(r=>r.frame));
    assert.deepEqual(right.rows.map(r=>r.frame),full.rows.slice(8).map(r=>r.frame));
    assert.deepEqual(right.settings.checkpoint,full.settings.checkpoint);
    const mismatch=structuredClone(old);
    delete mismatch.settings.removeDrift;
    await assert.rejects(resume(mismatch,2),/断点/);
  }
});

test('changed controls, mismatched fields and corrupted checkpoints cannot silently continue',async()=>{
  const original=await packet(base,inputs({thermostat:'nhc'}));
  for(const v of [{dt:1},{temperature:550},{thermostat:'csvr'},{model:'chgnet'}])
    assert.throws(()=>settings(base,{model,start:'resume',...v},{packet:original}));
  for(const change of [p=>p.models[0].sha256='0'.repeat(64),p=>p.settings.checkpoint.step++,
    p=>p.settings.checkpoint.rng.words[1]++,p=>p.settings.checkpoint.heat+=.01,p=>p.settings.checkpoint.chain.eta[1]+=.5,
    p=>p.rows.at(-1).frame.atoms[0].position[0]+=.1,p=>p.settings.checkpoint.stats.count++])
  {
    const broken=structuredClone(original);
    change(broken);
    await assert.rejects(packet(base,{model,start:'resume',steps:1},{packet:broken}));
  }
  const nve=await packet(base,inputs({start:'previous',ensemble:'nve'}),{packet:original});
  assert.deepEqual(nve.rows[0].frame,original.rows.at(-1).frame);
  assert.equal(nve.rows[0].step,0);
  assert.equal(nve.settings.checkpoint.chain,null);
});

test('CSVR preserves the exact integrated checkpoint even if a small initial center-of-mass velocity has grown',async()=>{
  const source={...base,velocityUnit:'angstrom/fs',atoms:base.atoms.map((a,i)=>({...a,velocity:[(i?1:-1)*1e-4+9e-10,0,0]}))};
  const opts={model,start:'velocities',ensemble:'nvt',thermostat:'csvr',dt:.5,saveEvery:1,seed:1,tauFs:1};
  const left=await packet(source,{...opts,steps:5}),whole=await packet(source,{...opts,steps:6});
  const end=left.rows.at(-1).frame;
  assert.deepEqual(end,whole.rows[5].frame);
  assert.ok(Math.abs(end.atoms.reduce((sum,a)=>sum+a.velocity[0]/2,0))>1e-9);
  assert.throws(()=>settings(end,opts),/质心/);
  assert.throws(()=>settings(source,{model,start:'previous'},{packet:left}),/质心/);
  const v={model,start:'resume',steps:1,saveEvery:1};
  const right=await packet(source,v,{packet:left});
  assert.deepEqual(right.rows[0].frame,end);
  assert.deepEqual(right.settings.checkpoint,whole.settings.checkpoint);
  assert.deepEqual(right.rows.at(-1).frame,whole.rows.at(-1).frame);
  const tampered=structuredClone(left);
  tampered.rows.at(-1).frame.atoms[0].velocity[0]+=1e-5;
  await assert.rejects(packet(source,v,{packet:tampered}),/断点/);
  delete tampered.rows.at(-1).frame.atoms[0].velocity;
  assert.throws(()=>settings(source,v,{packet:tampered}),/速度/);
});

test('NPT compressibility requires production volume fluctuations in each reported interval',async()=>{
  const options={model,ensemble:'npt',barostatInterval:5,saveEvery:1};
  const collect=(steps,equilibration=0,evaluate)=>packet(base,{...options,steps,equilibration},{},evaluate);
  const stats=p=>p.tables.ensemble_stats.rows[0].slice(-5);
  const warnings=p=>p.rows.at(-1).warnings;
  const early=await collect(4),warm=await collect(8,5);
  assert.equal(warm.settings.checkpoint.accepted,1);
  for(const p of [early,warm]){
    assert.deepEqual(stats(p),[0,null,0,0,null]);
    assert.ok(warnings(p).includes('ensembleNoCellTrial'));
    assert.ok(!warnings(p).includes('ensembleNoAcceptedCell'));
  }
  const rejected=await collect(10,0,f=>energy(f,{energy:f.cell[0][0]===6?0:1000}));
  assert.deepEqual(stats(rejected),[0,null,2,0,0]);
  assert.ok(warnings(rejected).includes('ensembleNoAcceptedCell'));
  const constant=await collect(13,9);
  assert.deepEqual(stats(constant),[0,null,1,1,1]);
  assert.ok(warnings(constant).includes('ensembleNoVolumeSpread'));
  const empty=await collect(5,5);
  assert.deepEqual(empty.tables.ensemble_stats.rows,[]);
  assert.deepEqual(warnings(empty),['ensembleNoProduction']);
  const one=await collect(11,5);
  const continued=await packet(base,{model,start:'resume',steps:3},{packet:warm});
  assert.deepEqual(continued.tables.ensemble_stats,one.tables.ensemble_stats);
  assert.ok(stats(one)[1]>0);assert.deepEqual(warnings(one),[]);
  const next=await packet(base,{model,start:'resume',steps:2},{packet:continued});
  assert.ok(stats(next)[1]>0);assert.deepEqual(warnings(next),[]);
  const blocks=(await collect(67)).tables.ensemble_blocks;
  assert.ok(blocks.rows.some(row=>row.at(-4)>0));
  for(const row of blocks.rows)if(!row.at(-2)||!row.at(-5))assert.equal(row.at(-4),null);
});

test('NVE exact half-step reference, second-order energy envelope and reversibility',async t=>{
  const start=structuredClone(pair);
  start.atoms[0].position[0]-=.1;
  const evolve=(frame,dt,start='fresh')=>sampleEnsemble(frame,inputs({ensemble:'nve',dt,steps:60/dt,start}),
    {evaluate:harmonic,onStep:p=>{
      if(p.step===1&&start==='fresh'){
        const acc=.009648533212331001/28.085;
        const x=frame.atoms[0].position[0],v=p.frame.atoms[0].velocity[0];
        near(p.frame.atoms[0].position[0],x+dt*(v-acc*dt*p.prediction.forces[0][0]/2));
      }
    }});
  const p=await evolve(start,1),q=await evolve(start,.5);
  const ratio=q.invariantDrift/p.invariantDrift;
  t.diagnostic(JSON.stringify({ratio}));
  near(ratio,.25,.01);
  const rev=structuredClone(p.frame);
  for(const a of rev.atoms)a.velocity=a.velocity.map(x=>-x);
  const back=await evolve(rev,1,'velocities');
  back.frame.atoms.forEach((a,i)=>a.position.forEach((x,j)=>near(x,start.atoms[i].position[j],1e-12)));
});

test('a harmonic canonical ensemble retains the analytic kinetic and configuration laws under all thermostats',async t=>{
  // Independent equilibrium positions from Box–Muller with a separate RNG.
  // This tests stationarity, not ergodicity of any one oscillator trajectory.
  let stream=5;
  const u=()=>((stream=Math.imul(1664525,stream)+1013904223>>>0)+.5)/4294967296;
  const normal=()=>Math.sqrt(-2*Math.log(u()))*Math.sin(2*Math.PI*u());
  const ensemble=Array.from({length:1000},()=>{
    const f=structuredClone(pair);
    stiffness.forEach((k,j)=>{
      const d=normal()*Math.sqrt(kT/k)/2;
      f.atoms[0].position[j]-=d;
      f.atoms[1].position[j]+=d;
    });
    return f;
  });
  for(const thermostat of ['langevin','csvr','nhc']){
    const stats=[[],[]];
    for(let i=0;i<ensemble.length;i++){
      const p=await sampleEnsemble(ensemble[i],inputs({thermostat,steps:43,tauFs:10,seed:1000+i}),{evaluate:harmonic});
      stats[0].push(p.kineticEnergy/kT);
      stats[1].push(p.potentialEnergy/kT);
      assert.ok(Math.abs(p.invariantDrift)<.001);
    }
    for(const [kind,x] of stats.entries()){
      const avg=x.reduce((a,b)=>a+b,0)/x.length,variance=x.reduce((a,b)=>a+(b-avg)**2,0)/(x.length-1);
      const below=x.filter(v=>v<=1.5).length/x.length;
      t.diagnostic(JSON.stringify({thermostat,kind,avg,variance,below}));
      near(avg,1.5,.14);
      near(variance,1.5,.45);
      near(below,.60837482,.05);
    }
  }
});

test('kinetic tensor includes off-diagonal entries, and the static pressure sign is reversed',()=>{
  const P=pressureTensor({volume:10,stress:[[1,.3,.2],[.3,2,.1],[.2,.1,3]]},[[1,2,3],[-1,-2,-3]],[.009648533212331001,.009648533212331001]);
  near(P[0][0],-.8*GPa);
  near(P[0][1],.1*GPa);
  near(P[2][1],1.1*GPa);
});

test('MC counts N−1 scaled positions and uses a fixed proposal width in V',async()=>{
  const s=settings(base,inputs({ensemble:'npt',volumeStep:5,pressureGPa:.2}));
  const state={reference:base.cell,initialVolume:270,trials:0,accepted:0};
  const r={...blank(base),volume:216};
  const proposal=await barostat(r,s,state,{uniform:()=>.75},async f=>({...blank(f),volume:f.cell[0][0]**3}));
  near(proposal.logAcceptance,Math.log(1+6.75/216)-.2*6.75/(GPa*kT));
  assert.equal(state.trials,1);
});

test('normal and planar SCR target dA dL with zero shear and exact fixed-axis constraints',async t=>{
  // U/kT=50 (log²(A/A0)+log²(L/L0)). dA dL and V^(N−1) imply
  // independent Gaussians with mean N/100 and variance 1/100.
  const evaluate=f=>{
    const [[a],[,b],[,,c]]=f.cell,V=a*b*c;
    const x=Math.log(a*b/36),y=Math.log(c/6),k=100*kT;
    return energy(f,{energy:k*(x*x+y*y)/2,stress:[[k*x/V,0,0],[0,k*x/V,0],[0,0,k*y/V]]});
  };
  for(const barostat of ['semi','normal','plane']){
    const sums=[0,0],sq=[0,0];
    let n=0;
    const p=await sampleEnsemble(base,inputs({ensemble:'npt',barostat,barostatInterval:1,steps:35000,
      equilibration:5000,tauPFs:25,compressibility:1}),{evaluate,onStep:p=>{
        if(p.stage!==2)return;
        const [[a],[,b],[,,c]]=p.frame.cell;
        if(barostat==='plane')assert.equal(c,6);
        if(barostat==='normal')assert.equal(a,6);
        n++;
        for(const [i,x] of [Math.log(a*b/36),Math.log(c/6)].entries()){sums[i]+=x;sq[i]+=x*x;}
      }});
    for(const j of barostat==='semi'?[0,1]:barostat==='normal'?[1]:[0]){
      const mean=sums[j]/n,variance=sq[j]/n-mean**2;
      t.diagnostic(JSON.stringify({barostat,j,mean,variance,accepted:p.checkpoint.accepted}));
      near(mean,.02,.014);
      near(variance,.01,.002);
    }
  }
});

test('reference stress pushes forward with finite strain, hydrostatic work cancels and shear has the right sign',()=>{
  const s=settings(base,inputs({ensemble:'npt',barostat:'stress',sigmaXX:-2,sigmaYY:-2,sigmaZZ:-2,sigmaXY:.4}));
  const frame={...base,cell:[[6,0,0],[.6,6,0],[0,0,6]]};
  const {work,pressure}=loading({frame,volume:216},s,base.cell);
  near(work,(2-.04)*216/GPa);
  near(pressure[0][0],2-.08);
  near(pressure[1][0],-.4);
  near(strain(frame.cell,base.cell)[0][1],.05);
  const metrics=cellMetrics(frame.cell);
  near(metrics[7],Math.atan2(6,.6)*180/Math.PI);
});

test('MTK enthalpy plus piston kinetic energy converges quadratically, without a bath',async t=>{
  const errors=[];
  for(const dt of [1,.5,.25]){
    let max=0;
    const p=await sampleEnsemble(base,inputs({ensemble:'nph',dt,steps:100/dt,tauPFs:80,pressureGPa:.2}),{
      evaluate:blank,onStep:p=>{
        assert.equal(p.heat,null);
        assert.equal(p.targetTemperature,null);
        near(p.invariant,p.totalEnergy+.2*p.volume/GPa+p.pistonEnergy);
        max=Math.max(max,Math.abs(p.invariantDrift));
      }});
    assert.ok(p.pistonEnergy>0);
    errors.push(max);
  }
  t.diagnostic(JSON.stringify({errors}));
  near(errors[1]/errors[0],.25,.01);
  near(errors[2]/errors[1],.25,.01);
});
