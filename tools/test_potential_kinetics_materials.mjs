// These are small numerical smoke tests, not material reference data.
// Set RDT_MODEL_FIXTURES to the directory containing the verified NEP89 weights.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {calculate} from '../web/structure/energy-calculator.mjs';
import {KB} from '../web/structure/potential-ensemble-bath.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {resultFromRun,resultArchive,openResult,resultTables} from '../web/structure/potential-results.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
import {runPath,pathSettings} from '../web/structure/potential-paths.mjs';
import {runVibrations,vibrationSettings} from '../web/structure/potential-vibrations.mjs';
import {runEvolution} from '../web/structure/energy-evolution.mjs';
import {runProtocol,protocolSettings} from '../web/structure/potential-dynamics.mjs';
import {run as ensembleRun,settings as ensembleSettings} from '../web/structure/potential-ensemble.mjs';

const options={skip:!process.env.RDT_MODEL_FIXTURES&&'requires local NEP89 weights'};
const model='nep89';
const P=async(input,frame)=>openResult(await resultArchive(resultFromRun(await input,frame)));
const K=(f,task,v={},packet,extra={})=>P(runStudy(f,methodSettings(f,{model,task,...v},{packet}),extra),f);
const close=(a,b,tol)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,a+' vs '+b);
const offline={evaluate:()=>{throw Error('Model called during offline replay')}};

// Two symmetry-related wells in a constrained, anisotropic *fixed* cell.
// The displacement was found by bracketing the sign change of F_x at x>0.
const F=x=>({units:'angstrom',cell:[[6,0,0],[0,3.4,0],[0,0,3.4]],pbc:[true,true,true],
  atoms:[{element:'Si',position:[-x/2,0,0]},{element:'Si',position:[x/2,1.7,1.7]}]});
const x=5.43/2,D={units:'angstrom',cell:[[0,x,x],[x,0,x],[x,x,0]],pbc:[true,true,true],
  atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[x/2,x/2,x/2]}]};

test('T15 → T17 • NEP89 Si₂ climbing-image path, finite-difference Vineyard rates and symmetric chain',options,async()=>{
  const lo=.582039177417755,a=F(-lo),b=F(lo),frames=[a,b];
  const path=await P(runPath(a,pathSettings(a,{task:'cineb',model,images:5,steps:2},frames),{frames}),a);
  assert.equal(path.segments[0].status,'converged');
  const rates=await K(a,'harmonicRate',{},path);
  const {htst_rates,htst_stationary,htst_modes}=rates.tables;
  const r=htst_rates.rows[0];
  assert.deepEqual(htst_stationary.rows.map(x=>x[8]),[0,1,0]);
  assert.deepEqual(htst_stationary.rows.map(x=>x[1]),[0,2,4]);
  assert.ok(htst_stationary.rows.every(x=>x[4]<1e-6));
  assert.ok(htst_stationary.rows[1][10]>.999);
  close(htst_modes.rows.find(x=>x[3]<0)[3],-3.25265,.001);
  close(r[1],.0483142758,1e-7);close(r[1],r[2],1e-8);
  close(r[3]/1e12,2.03839,.0001);
  close(r[5]/1e11,3.14517,.001);close(r[5]/r[6],1,1e-6);
  const half=await K(a,'harmonicRate',{displacement:.005},path);
  close(half.tables.htst_rates.rows[0][5]/r[5],1,.005);
  const kmc=await K(a,'jumpNetwork',{networkMode:'chain',walkers:4096},rates,offline);
  close(kmc.tables.kmc_diffusion.rows.at(-1)[4]/(r[5]*4e-16),1,.06);
  assert.equal(kmc.settings.packetId,rates.id);
  for(const edit of [
    p=>p.segments[0].status='stopped',p=>p.tables.barrier.rows[0][1]=0,
    p=>p.models[0].sha256='f'.repeat(64),p=>p.rows[2].frame.atoms.reverse(),
    p=>p.initial.atoms[1].position[0]+=.1,p=>p.rows[1].frame.atoms[0].position[2]+=.01,
    p=>p.tables.path.rows[2][5]=0,p=>p.tables.path.rows[2][4]=p.rows[2].residual=.06,
    p=>p.rows[1].energy-=1,p=>p.rows[1].energy=p.rows[2].energy
  ]){
    const copy=structuredClone(path);edit(copy);
    assert.throws(()=>methodSettings(a,{model,task:'harmonicRate'},{packet:copy}));
  }
  const mismatch=structuredClone(path);
  mismatch.rows[2].forces[0][2]+=.01;
  await assert.rejects(K(a,'harmonicRate',{},mismatch),e=>e.english?.includes('Recomputed'));
});

test('T15 • a converged NEP89 band alone does not certify the fixed endpoints',options,async()=>{
  const d=.582039177417755+.03,a=F(-d),b=F(d),frames=[a,b];
  const band=await P(runPath(a,pathSettings(a,{task:'cineb',model,images:5,steps:2},frames),{frames}),a);
  assert.equal(band.segments[0].status,'converged');
  const r=await K(a,'harmonicRate',{},band);
  const checks=r.tables.htst_stationary.rows;
  assert.deepEqual(checks.map(row=>row[8]),[0,1,0]);
  assert.deepEqual(checks.map(row=>row[12]),[0,1,0]);
  close(checks[0][4],.0321192,1e-5);
  assert.ok(r.rows[0].warnings.includes('htst_forces'));
  assert.deepEqual(r.tables.htst_rates.rows[0].slice(3),[null,null,null,null,null,null,0]);
  assert.throws(()=>methodSettings(a,{model,task:'jumpNetwork',networkMode:'chain'},{packet:r}));
});

test('T16 • 64 NEP89 shots from one symmetric Si₂ saddle include unresolved trajectories',options,async()=>{
  const p=await K(F(0),'committor',{shots:64,steps:60,coordinate:'x',lowerA:-.1,upperB:.1,dt:1,saveEvery:30});
  const [a,b,u,,,,fraction,low,high]=p.tables.shooting_summary.rows[0];
  assert.deepEqual([a,b,u],[22,26,16]);close(fraction,26/48,1e-12);
  assert.ok(low<.5&&high>.5);
  for(const [i,seg] of p.segments.entries()){
    const start=p.rows[seg.start],last=p.rows[seg.start+seg.count-1];
    const hit=p.tables.shooting_hits.rows[i];
    assert.equal(start.step,0);assert.equal(last.index,hit[0]);
    assert.deepEqual(start.frame.atoms.map(a=>a.position),[[0,0,0],[0,1.7,1.7]]);
    assert.equal(last.step,hit[5]);assert.equal(hit[2]+hit[3]+hit[4],1);
    assert.ok(hit[2]?hit[7]<=-.1:hit[3]?hit[7]>=.1:last.step===60&&Math.abs(hit[7])<.1);
  }
});

test('T18 • silicon Γ triplet agrees between direct and offline QHA, nonzero q resolves softening',options,async()=>{
  const qha=await P(runVibrations(D,vibrationSettings(D,{task:'qha',model,points:5,minPercent:98,maxPercent:102,mesh:2})),D);
  const replay=await K(D,'modeSoftening',{volumeInput:'qha'},qha,offline);
  const scan=await K(D,'modeSoftening');
  for(const p of [replay,scan]){
    const t=p.tables;
    assert.equal(t.mode_clusters.rows.length,5);
    assert.ok(t.mode_tracks.rows.every(row=>row[11]===null&&row[1]===null));
    assert.ok(t.mode_clusters.rows.every(row=>row[3]===3&&row[7]>0));
    close(t.mode_clusters.rows[2][7],1.45734,.0001);
    assert.ok(t.mode_checks.rows.at(-1)[2]<t.mode_checks.rows[0][2]);
    const ui={tr:(zh,en)=>en},tables=resultTables(p);
    const frequencies=chartOptions(ui,p,tables).find(o=>o.metric==='mode_tracks.frequency_THz');
    const raw=makeCurve(ui,p,tables,frequencies,0);
    assert.equal(raw.curves.length,3);
    assert.ok(raw.curves.every(c=>c.x.length===5&&new Set(c.x).size===5));
  }
  const q=await K(D,'modeSoftening',{qPoint:'0.25 0.125 0'});
  const center=q.tables.mode_tracks.rows.filter(r=>r[0]===2);
  assert.equal(center.length,6);
  assert.equal(center.filter(r=>r[12]===1).length,2);
  close(center[0][11],-.54446,.001);close(center[1][11],-.48301,.001);
  for(const edit of [
    p=>p.tables.vectors.rows.pop(),p=>p.tables.vectors.rows[0][3]+=.5,
    p=>p.rows[2].frame.atoms[1].position[1]+=.1,p=>p.rows[2].percent=101,
    p=>p.initial.cell[0][1]*=2,p=>p.initial.atoms[1].position[1]+=.1,
    p=>p.settings.minPercent=95,p=>p.rows.forEach(r=>r.percent*=1.2),
    p=>p.tables.vectors.rows.forEach(r=>{for(let k=3;k<6;k++)r[k]*=2;}),
    p=>p.tables.modes.rows[0][2]=1,p=>p.tables.modes.rows[0][1]=8,
    p=>p.tables.phonon_mesh.rows[4][3]+=1,p=>p.tables.phonon_mesh.rows[4][4]=.5,
    p=>{p.tables.modes.rows[4][2]*=1.1;p.tables.modes.rows[4][3]*=1.1;}
  ]){
    const bad=structuredClone(qha);edit(bad);
    const reopened=await openResult(await resultArchive(bad));
    await assert.rejects(async()=>K(D,'modeSoftening',{volumeInput:'qha'},reopened,offline),e=>e.english?.includes('QHA'));
  }
});

test('T20 • NEP89 NVT, synthetic target energies at a known +0.35 eV offset (no DFT claim)',options,async()=>{
  const md=await runEvolution(D,{mode:'nvt',model,steps:32,dt:.5,temperature:300});
  const p=await P({settings:md.settings,series:[md.predictions],summaries:[{points:md.series}]},D);
  const targetRows=p.rows.slice(1).map(o=>[o.index,o.step,o.energy,o.energy+.35].join(' ')).join('\n');
  const fe=await K(D,'freeEnergyCorrection',{targetRows,verified:true},p,offline);
  const r=fe.tables.fep_summary.rows[0];
  assert.equal(r[1],32);close(r[2],32,1e-10);close(r[7],.35,1e-12);
  assert.deepEqual(fe.rows.map(r=>r.frame),p.rows.slice(1).map(r=>r.frame));
  assert.equal(fe.settings.packetId,p.id);
});

test('T20 • only the NVT production or constant-temperature hold in a segmented NEP89 run is selected',options,async()=>{
  const runs=[
    [runProtocol,protocolSettings(D,{task:'anneal',model,steps:2,holdSteps:12,coolSteps:2}),1500],
    [ensembleRun,ensembleSettings(D,{task:'ensembleRun',model,steps:28,equilibration:4,saveEvery:2}),300]
  ];
  for(const [execute,settings,temperature] of runs){
    const p=await P(execute(D,settings),D);
    const rows=stage=>p.rows.filter(r=>stage===r.stage||!stage).map(r=>[r.index,r.step,r.energy,r.energy+.35].join(' ')).join('\n');
    const result=await K(D,'freeEnergyCorrection',{targetRows:rows(2),verified:true},p,offline);
    const summary=result.tables.fep_summary.rows[0];
    assert.deepEqual(summary.slice(0,2),[temperature,12]);
    close(summary[7],.35,1e-12);
    assert.ok(result.rows.every(r=>r.stage===2));
    for(const stage of [null,1]){
      assert.throws(()=>methodSettings(D,{model,task:'freeEnergyCorrection',verified:true,targetRows:rows(stage)},{packet:p}));
    }
  }
});

test('T20 • NEP89 → MatterSim on 32 identical Si₂ frames agrees with a direct exponential sum',{
  skip:options.skip||!existsSync(join(process.env.RDT_MODEL_FIXTURES,'mattersim-weights.mjs'))&&'requires local MatterSim weights'
},async()=>{
  // Cross-model numerical test only. Neither the reference nor the target
  // is an ab initio solver. This short run does not establish equilibration.
  const md=await runEvolution(D,{mode:'nvt',model,steps:480,dt:1,temperature:300});
  const p=await P({settings:md.settings,series:[md.predictions],summaries:[{points:md.series}]},D);
  const target=[],weights=[],kt=KB*300;
  for(const o of p.rows.filter(r=>r.step>121&&r.step%11===0)){
    const r=await calculate(o.frame,{model:'mattersim'});
    assert.deepEqual(r.frame.atoms.map(a=>a.position),o.frame.atoms.map(a=>a.position));
    target.push([o.index,o.step,o.energy,r.energy].join(' '));
    weights.push(Math.exp(-(r.energy-o.energy)/kt));
  }
  assert.equal(weights.length,32);
  const fe=await K(D,'freeEnergyCorrection',{targetRows:target.join('\n'),verified:true},p,offline);
  const row=fe.tables.fep_summary.rows[0],sum=weights.reduce((a,b)=>a+b,0);
  close(row[7],-kt*Math.log(sum/32),1e-12);
  close(row[2],sum*sum/weights.reduce((a,b)=>a+b*b,0),1e-10);
  close(row[7],.10783526,.0001);close(row[2],30.786,.02);
  assert.ok(row[9]>0&&row[9]<.002);
});

// Synthetic two-site Si, NEP89 snapshots. Target values are final TOTEN (eV)
// from local VASP 5.4.4 single points, 2x2x2, 400 eV, Gaussian σ = 0.1 eV,
// EDIFF = 1e-7 eV. Last total and eigenvalue changes were checked separately.
// This validates the estimator, not equilibration or absolute energy alignment.
test('T20 • 32 fixed-cell NVT snapshots reweighted to independent VASP energies',options,async()=>{
  const md=await runEvolution(D,{mode:'nvt',model,steps:480,dt:1,temperature:300});
  const p=await P({settings:md.settings,series:[md.predictions],summaries:[{points:md.series}]},D);
  const targetRows=readFileSync(new URL('./fixtures/wb30-fep-si.dat',import.meta.url),'utf8').trim();
  const rows=targetRows.split(/\r?\n/).map(l=>l.split(/\s+/).map(Number));
  assert.equal(rows.length,32);
  const kt=KB*300,weights=rows.map(([i,step,e,ref],j)=>{
    assert.equal(step,132+11*j);assert.equal(p.rows[i].step,step);
    close(p.rows[i].energy,e,1e-7);
    return Math.exp(-(ref-e)/kt);
  });
  const fe=await K(D,'freeEnergyCorrection',{targetRows,verified:true},p,offline);
  const row=fe.tables.fep_summary.rows[0],sum=weights.reduce((a,b)=>a+b,0);
  close(row[7],-kt*Math.log(sum/32),1e-7);
  close(row[2],sum*sum/weights.reduce((a,b)=>a+b*b,0),1e-4);
  close(row[7],2.64666461,1e-7);close(row[2],30.51336,1e-4);
  assert.equal(row[1],32);
  const displaced=rows.map(([i,step,e,ref])=>[i,step,e,ref+1000].join(' ')).join('\n');
  const shifted=await K(D,'freeEnergyCorrection',{targetRows:displaced,verified:true},p,offline);
  const second=shifted.tables.fep_summary.rows[0];
  close(second[7]-row[7],1000,1e-10);close(second[2],row[2],1e-8);
});
