import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue,settings,run} from '../web/structure/potential-pimd.mjs';
import {normalModes} from '../web/structure/potential-pimd-ring.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';
import {resultArchive,resultFromRun,openResult} from '../web/structure/potential-results.mjs';

const model='nep89',p=potentials[model];
const f={atoms:[{id:1,element:'H',position:[0,0,0]}],pbc:[false,false,false],units:'angstrom'};
const kB=8.617333262145e-5,hbar=.65821195695,accel=.009648533212331,m=1.008;
const omega=.2,k=omega*omega*m/accel;
const near=(x,y,tol=2e-11)=>assert.ok(Math.abs(x-y)<tol,String(x)+' vs '+y+' ± '+tol);
function harmonic(g){
  const q=g.atoms[0].position;
  return {modelId:model,model:p.name,modelDigest:p.digest,frame:g,
    energy:.5*k*q.reduce((a,x)=>a+x*x,0),forces:[q.map(x=>-k*x)]};
}
const simulate=v=>run(f,settings(f,{model,...v}),{evaluate:harmonic});
const records=t=>t.rows.map(row=>Object.fromEntries(t.columns.map((c,i)=>[c,row[i]])));

test('ring modes diagonalize cyclic springs for even, odd and classical bead counts',()=>{
  for(const P of [1,2,3,4,5,8,17,64]){
    const {C,CT,omega}=normalModes(P,300);
    const scale=P*kB*300/hbar;
    for(let i=0;i<P;i++){
      for(let j=0;j<P;j++){
        near(C[i].reduce((s,x,k)=>s+x*CT[k][j],0),Number(i===j));
        const d=2*C[i][j]-C[i][(j+1)%P]-C[i][(j+P-1)%P];
        near(scale*scale*d,omega[i]**2*C[i][j],2e-10);
      }
    }
  }
});

test('settings validate, trajectory limits precede force calls, a bad bead or cancellation stops the run',async()=>{
  const defaults=Object.fromEntries(catalogue.pimd.fields.map(field=>[field.key,field.value]));
  assert.equal(settings(f,{...defaults,model}).beads,4);
  for(const o of [{steps:0},{dt:0},{temperature:0},{seed:-1},{beads:2.2},{beads:65},{beads:0},
      {equilibration:9,steps:9},{halfStep:1},{tauFs:NaN},{comparison:'bad'},{saveEvery:-1},
      {steps:100000,saveEvery:1},{blockSize:.2}]){
    assert.throws(()=>settings(f,{model,...o}));
  }
  assert.throws(()=>settings({...f,atoms:[{...f.atoms[0],movable:[false,true,true]}]},{model}));
  const s=settings(f,{model,comparison:'single',beads:4,steps:10});
  const ctl=new AbortController();
  let calls=0;
  await assert.rejects(run(f,s,{signal:ctl.signal,evaluate:g=>{
    if(++calls===3)ctl.abort();
    return harmonic(g);
  }}),{name:'AbortError'});
  assert.equal(calls,3);
  for(const bad of [{forces:[[NaN,0,0]]},{energy:Infinity},{forces:[]},{modelId:'wrong'}]){
    calls=0;
    await assert.rejects(run(f,s,{evaluate:g=>({...harmonic(g),...(++calls===6?bad:{})})}));
    assert.equal(calls,6);
  }
});

test('P=1 is classical, ring centroids are evaluated separately, replay and offline results preserve estimators',async()=>{
  const v={seed:17,steps:33,equilibration:4,blockSize:12,saveEvery:7,beads:5,comparison:'ladder',halfStep:true};
  const a=await simulate(v),b=await simulate({...v,saveEvery:2});
  const packet=await openResult(await resultArchive(resultFromRun(a,f)));
  assert.deepEqual(packet.tables,a.tables);
  assert.deepEqual(a.tables.pimd_stats,b.tables.pimd_stats);
  const stats=records(a.tables.pimd_stats),trace=records(a.tables.pimd_trace),path=records(a.tables.pimd_beads);
  assert.deepEqual(stats.map(r=>r.beads),[1,2,4,5,5]);
  assert.equal(stats[4].dt_fs,stats[3].dt_fs/2);
  assert.equal(stats[4].samples,58);
  for(const row of trace){
    const g=packet.rows[row.frame];
    assert.equal(g.step,row.step);
    assert.equal(g.timeFs,null);
    assert.equal(g.kineticEnergy,null);
    near(row.centroid_U_eV,harmonic(g.frame).energy);
    if(row.beads===1){
      near(row.mean_U_eV,row.centroid_U_eV);
      near(row.K_cv_eV,1.5*kB*300);
      near(row.K_primitive_eV,row.K_cv_eV);
      near(row.Rg_A,0);
    }
  }
  for(const stat of stats){
    const beads=path.filter(r=>r.segment===stat.segment);
    const end=trace[beads[0].frame],center=packet.rows[end.frame].frame.atoms[0].position;
    const P=stat.beads,q=beads.map(r=>[r.x_A,r.y_A,r.z_A]);
    assert.equal(stat.blocks,2);
    if(stat.segment>0)near(stat.delta_K_cv_eV,stat.mean_K_cv_eV-stats[stat.segment-1].mean_K_cv_eV);
    let spring=0,rg2=0;
    for(let d=0;d<3;d++){
      near(center[d],q.reduce((a,x)=>a+x[d]/P,0));
      for(let j=0;j<P;j++){
        spring+=(q[j][d]-q[(j+1)%P][d])**2;
        rg2+=(q[j][d]-center[d])**2/P;
      }
    }
    near(end.K_primitive_eV,1.5*P*kB*300-m*(P*kB*300/hbar)**2*spring/(2*P*accel));
    near(end.K_cv_eV,1.5*kB*300+.5*k*rg2);
    near(end.Rg_A,Math.sqrt(rg2));
    near(end.mean_U_eV,end.centroid_U_eV+.5*k*rg2);
  }
  const short=await simulate({steps:2,beads:1});
  assert.equal(records(short.tables.pimd_stats)[0].se_K_cv_eV,null);
});

test('isotropic harmonic oscillator agrees with finite-P equilibrium and approaches the quantum limit',async t=>{
  const T=300,z=hbar*omega/(2*kB*T),quantum=.75*hbar*omega/Math.tanh(z);
  let prior=Infinity;
  const r=await simulate({beads:16,comparison:'ladder',halfStep:true,steps:24000,equilibration:2000,
    dt:.5,tauFs:5,seed:1731,saveEvery:1000,blockSize:500,temperature:T});
  for(const row of records(r.tables.pimd_stats)){
    // Exact finite-P partition function [2 sinh(P asinh(z/P))]^(-3).
    const P=row.beads,exact=.75*hbar*omega/Math.hypot(1,z/P)/Math.tanh(P*Math.asinh(z/P));
    const {mean_K_cv_eV:K,se_K_cv_eV:se,mean_U_eV:U,mean_K_primitive_eV:Kp}=row;
    t.diagnostic(JSON.stringify({P,dt:row.dt_fs,exact,quantum,K,se,U,Kp}));
    near(K,exact,.025*exact);
    near(U,exact,.06*exact);
    near(Kp,exact,.10*exact);
    if(row.dt_fs===.5){
      assert.ok(Math.abs(exact-quantum)<prior);
      prior=Math.abs(exact-quantum);
    }
    if(P===16)near(K,quantum,.04*quantum);
  }
});

test('independent P=8 streams test the harmonic estimate outside a single block error bar',async t=>{
  const z=hbar*omega/(2*kB*300),P=8;
  const exact=.75*hbar*omega/Math.hypot(1,z/P)/Math.tanh(P*Math.asinh(z/P));
  const means=[];
  // Include the P=8 series from the ladder as well as independent starts.
  for(const seed of [(1731+Math.imul(0x9e3779b9,8))>>>0,1,2,3,4,5,6,7]){
    const r=await simulate({beads:P,comparison:'single',steps:24000,equilibration:2000,
      dt:.5,tauFs:5,seed,saveEvery:1000,blockSize:500,temperature:300});
    means.push(records(r.tables.pimd_stats)[0].mean_K_cv_eV);
  }
  const mean=means.reduce((a,x)=>a+x,0)/means.length;
  const se=Math.sqrt(means.reduce((a,x)=>a+(x-mean)**2,0)/(means.length*(means.length-1)));
  t.diagnostic(JSON.stringify({means,mean,se,exact}));
  near(mean,exact,.01*exact);
  near(mean,exact,4*se);
});
