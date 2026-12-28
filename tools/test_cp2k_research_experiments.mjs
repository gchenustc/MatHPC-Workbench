import test from 'node:test';
import assert from 'node:assert/strict';
import {water,periodic,input,md,stringOf,fromMap,main} from './cp2k-lab-cases.mjs';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {analyzeSyntax} from '../web/structure/cp2k-lab-language.mjs';
import * as e from '../web/structure/cp2k-lab-experiments.mjs';
const options={cutoff:'90 150',relative:'25',eps:'1e-6',mesh:'keep',basis:'keep'};
test('11 · constrained trials respect incompatible sampling, reuse successes and stop the queue',async()=>{
  const p=await input(water),{candidates}=await e.solverSeries(p);
  assert.equal(candidates.length,5);
  for(const {q} of candidates)assert.deepEqual(analyzeSyntax(q).issues.map(x=>x.key),[]);
  const k=await input(periodic.replace('&SCF','&KPOINTS\n SCHEME MONKHORST-PACK 2 1 1\n&END KPOINTS\n&SCF'));
  assert.ok((await e.solverSeries(k)).candidates.every(x=>!x.q.expanded.includes('&OT')));
  let calls=0;
  const env={profile:{verified:true},config:{mode:'wsl'},preflight:{check:async o=>{
    calls++;assert.equal(o.threads,2);assert.equal(o.disk,32);
    return {target:'wsl',trial:{text:'SCF run NOT converged\n',code:1}};
  }}};
  const result=await e.seriesRun(env,candidates,{threads:2,disk:32},{stop:()=>calls===2});
  assert.equal(calls,2);assert.equal(result[0].result.state,'scf-failed');
  result[0].result.state='success';
  await e.seriesRun(env,candidates,{threads:2,disk:32},{previous:result});
  assert.equal(calls,6);
  for(const o of [{disk:3},{threads:0},{memory:8192},{total:0},{seconds:181}])assert.throws(()=>e.budget(o));
  await assert.rejects(e.seriesRun({...env,config:{mode:'remote'}},candidates,{}));
});
test('solver trial ranking separates missing evidence from an actual threshold violation',async()=>{
  const {cp2kRecord}=await import('./cp2k-research-cases.mjs');
  const f=frameOf(await input(water)),log=cp2kRecord(f,{id:'WBPROBE'});
  const row=(id,seconds,body=log,state='success')=>({id,result:{state,seconds,log:body,energies:[-1],iterations:[7]}});
  const first=row('first',2),second=row('second',1);
  const good=e.benchmark([first,second]);
  assert.ok(good.allAgree);assert.equal(good.best.id,'second');assert.equal(good.status,'agree');
  const bad=row('unrelated',.5,log,'mismatch');
  for(const list of [[],[first],[bad],[first,bad]]){
    const r=e.benchmark(list);
    assert.equal(r.status,'insufficient');assert.equal(r.allAgree,false);assert.equal(r.best,null);
  }
  for(const [body,status] of [
    [log.replace('MODULE QUICKSTEP','MISSING'),'structure'],
    [log.replace('FORCES| Sum','MISSING'),'forces'],
    [log.replace('E [hartree] -1','E [hartree] -1.01'),'over'],
    [log.replace('FORCES| 1 1 0 0 1','FORCES| 1 2 0 0 2'),'over']
  ]){
    const r=e.benchmark([first,second,row('other',.5,body)]);
    assert.equal(r.status,status);assert.equal(r.best,null);assert.equal(r.allAgree,false);
  }
  assert.equal(e.benchmark([first,second,bad]).best.id,'second');
  const missingTime=e.benchmark([first,row('time',NaN)]);
  assert.equal(missingTime.status,'timing');assert.equal(missingTime.allAgree,true);assert.equal(missingTime.best,null);
});

test('12 · five axes, explicit diagonalization, per-KIND basis and fixed reference',async()=>{
  const p=await input(periodic);
  const d=e.jointDesign(p,{...options,mesh:'1x1x1 3x3x3',relative:'20 40',eps:'1e-6 1e-5',basis:'keep;O:DZVP-MOLOPT-GTH,H:DZVP-MOLOPT-GTH'});
  assert.equal(d.cases.length,32);assert.equal(d.reference.eps,1e-6);
  const files=await e.experimentFiles(p,[d.reference],true),s=stringOf(files[0][1]);
  assert.match(s,/PROJECT WBJ0032/);assert.match(s,/3 3 3/);assert.equal(s.match(/BASIS_SET DZVP-MOLOPT-GTH/g).length,2);
  assert.doesNotMatch(s,/&OT/);assert.deepEqual(analyzeSyntax(await fromMap(files[0][1])).issues.map(r=>r.key),[]);
  const mol=await input(water);assert.throws(()=>e.jointDesign(mol,{...options,mesh:'2x2x2'}));
  assert.throws(()=>e.jointDesign(p,{...options,basis:'H:unknown'}));
});
function sample(d){
  const conditions={xc:['PBE'],basis:d.cases[0].names.map(x=>'Orbital Basis Set '+x),spin:['RKS'],charge:['0'],multiplicity:['1'],
      kind:['O','H'],method:['GPW'],potential:['O','H'],scf:['eps_scf: 1.00E-06']};
  const atoms=d.frame.atoms,geometry=atoms.map((a,i)=>({...a,id:i+1,kind:i===0?1:2}));
  return d.cases.map(q=>({name:q.id+'.out',run:{project:q.id,single:true,conditions,geometry,cell:d.frame.cell,energy:1/q.cutoff,
      grid:{cutoff:q.cutoff,relative:q.relative},forces:geometry.map(a=>({...a,vector:[0,0,0]}))}}));
}
test('13 · only rank measured changes and reject duplicated, mismatched or unresolved evidence',async()=>{
  const p=await input(water),d=e.jointDesign(p,options),files=sample(d);
  let review=e.experimentReview(d,files),more=e.refineExperiments(review);
  assert.deepEqual(review.records.map(x=>x.state),['over','anchor']);assert.equal(more[0].cutoff,120);
  assert.equal(e.extendDesign(d,more).reference.id,'WBJ0002');
  assert.equal(e.refineExperiments(e.experimentReview(d,files,{energy:1})).length,0);
  const a=sample(d);a[0].run.conditions={...a[0].run.conditions,charge:['1']};
  assert.equal(e.experimentReview(d,a).records[0].state,'method-mismatch');
  const b=sample(d);b[0].run.conditions={...b[0].run.conditions,scf:[]};
  assert.equal(e.experimentReview(d,b).records[0].state,'settings');
  const c=sample(d);c[0].run=c[1].run;
  assert.equal(e.experimentReview(d,c).valid.length,0);
  assert.equal(e.experimentReview(d,[...files,files[0]]).records[0].state,'conflict');
});
test('14 · resource estimates use measured core counts, concurrency, spread and retained files',()=>{
  const samples=[1,2,2].map((threads,i)=>({threads,seconds:[20,10,14][i],steps:2,memory:512,disk:10}));
  const x=e.forecast(samples,{threads:2,steps:10,margin:0,repeat:3,concurrent:2,perStep:1});
  assert.deepEqual([x.low,x.s,x.high,x.disk,x.ram],[100,120,140,50,1024]);
  assert.equal(x.scale.at(-1).efficiency,10/12);
  assert.throws(()=>e.forecast(samples,{threads:4}));
});
test('15 · do not resubmit successful or unproven runs and gate WFN / restart reuse',async()=>{
  const p=await input(water);
  const list=['good','bad','other','no-data'],inputs=list.map(id=>({name:id+'.inp',text:water.replace('PROJECT demo','PROJECT '+id)}));
  const logs=list.slice(0,3).map((id,i)=>({name:id+'.out',text:'GLOBAL| Project name '+id+'\nGLOBAL| Run type ENERGY_FORCE\n'+
    ['SCF run converged in 5 steps\nENERGY| E [hartree] -12\nPROGRAM ENDED AT 10:00','ABORT',''][i]}));
  const jobs=await e.failedOnly(p,inputs,logs);
  assert.deepEqual(jobs.filter(x=>x.retry).map(x=>x.project),['bad']);
  assert.equal(jobs[1].q.files.size,1);
  assert.match(stringOf((await e.recovery(p,{wfn:{name:'a.wfn',size:90},origin:p})).files),/SCF_GUESS RESTART/);
  for(const [key,val] of [['XC_FUNCTIONAL PBE','XC_FUNCTIONAL BLYP'],['[Ry] 90','[Ry] 200'],['METHOD GPW','METHOD GAPW']]){
    const origin=await input(water.replace(key,val));
    await assert.rejects(async()=>e.recovery(p,{wfn:{name:'a.wfn',size:90},origin}),/WFN/);
  }
  await assert.rejects(async()=>e.recovery(p,{wfn:{name:'DEMO.INP',size:90},origin:p}));
  const old=await input(water.replace('CHARGE 0','CHARGE 2'));
  await assert.rejects(async()=>e.recovery(p,{wfn:{name:'a.wfn',size:90},origin:old}));
  const restart={name:'demo.restart',text:md.replace('ENSEMBLE NVE','ENSEMBLE NVE\n STEP_START_VAL 1\n TIME_START_VAL 0.5')
    .replace('&END COORD','&END COORD\n    &VELOCITY\n 0 0 0\n 0 0 0\n 0 0 0\n &END VELOCITY')};
  const result=await e.recovery(await input(md),{restart});
  assert.deepEqual(result.steps,{last:1,goal:100,remaining:99});
  assert.match(stringOf(result.files),/STEPS 99\b/);
  for(const [key,val] of [['PROJECT demo','PROJECT other'],['ENSEMBLE NVE','ENSEMBLE NVT'],['TIMESTEP [fs]','TIMESTEP [ps]'],['RUN_TYPE MD','RUN_TYPE GEO_OPT']]){
    await assert.rejects(async()=>e.recovery(await input(md),{restart:{...restart,text:restart.text.replace(key,val)}}));
  }
  assert.equal(result.use.length,4);assert.match(stringOf(result.files),/RESTART_COUNTERS T/);
  await assert.rejects(async()=>e.recovery(await input(md),{restart:{...restart,text:restart.text.replace('STEP_START_VAL 1','STEP_START_VAL 9999')}}));
});
