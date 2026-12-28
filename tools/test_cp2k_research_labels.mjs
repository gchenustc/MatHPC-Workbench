import {test} from 'node:test';
import assert from 'node:assert/strict';
import {input,periodic,main} from './cp2k-lab-cases.mjs';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {poolFrames,diverseFrames,closeContact} from '../web/structure/cp2k-lab-sampling.mjs';
import {labelBatch,readJobs,jobFile} from '../web/structure/cp2k-lab-labels.mjs';
import {referenceLabel,predictedLabel,forceErrors,localError,hartree,bohr} from '../web/structure/cp2k-lab-validation.mjs';
import {matchLabels,inspectDataset,rawDataset} from '../web/structure/cp2k-lab-dataset.mjs';

const p=await input(periodic),f=frameOf(p);
const box=[[8,0,0],[0,8,0],[0,0,8]],sites=[[.1,1,1],[7.1,1,1],[4,4,1]];
const periodicFrame=(offset=0)=>({...f,cell:box,atoms:sites.map((v,i)=>({id:10+i,element:['H','O','H'][i],
  position:v.map((x,k)=>x+(i===2&&!k?offset:0))}))});
const xyz=f=>[f.atoms.length,'test',...f.atoms.map(a=>[a.element,...a.position].join(' '))].join('\n')+'\n';
const numbers=s=>s.trim().split(/\s+/).map(Number);
const approx=(v,target,tol=1e-10)=>assert.ok(Math.abs(v-target)<=tol,v+' ≠ '+target);
const batch=async(offset=0,start=1,group='A')=>
  (await labelBatch(p,[periodicFrame(offset)],{engine:'vasp',model:'lj',group,start})).jobs[0];
import {dump,pressure,outcar,cp2kRecord} from './cp2k-research-cases.mjs';
const labeled=job=>referenceLabel(job,outcar(job));
const cp2k=job=>cp2kRecord(f,job);

test('26 · PBC contacts, reproducible selection and unit provenance',()=>{
  const frame=periodicFrame(),alert=periodicFrame(),far=periodicFrame(-2);
  alert.atoms[1].position[0]=7.95;
  const frames=poolFrames(frame,[frame,frame,far,alert].map(xyz).join(''));
  const r=diverseFrames(frames,{count:4});
  assert.equal(r.checked,4);
  assert.equal(r.alerts.length,1);approx(r.alerts[0].distance,.15);
  assert.equal(r.selected.length,3);
  assert.deepEqual(diverseFrames(frames,{mode:'alerts'}).selected.map(x=>x.frame.index),[3]);
  assert.ok(!closeContact(frame,.45));
  assert.ok(closeContact({...alert,cell:[[8,0,0],[7,8,0],[-2,1,8]]},.45));
  assert.throws(()=>poolFrames(f,xyz(frame)));
  const pool=poolFrames(f,dump,{types:'H O'});
  assert.deepEqual(pool[0].atoms.map(a=>String(a.id)),['1','2','3']);
  assert.throws(()=>poolFrames(f,dump.replace('metal','lj'),{types:'H O'}));
  assert.throws(()=>poolFrames(f,dump.replace('ITEM: UNITS\nmetal\n',''),{types:'H O'}));
  assert.throws(()=>poolFrames(f,dump,{types:'H O',units:'real'}));
  assert.throws(()=>poolFrames(f,dump,{types:'H'}));
});
test('27 · reference, prediction and signed per-frame identity do not depend on archive order',async()=>{
  const {jobs,sets}=await labelBatch(p,[periodicFrame(),periodicFrame(.1)],{engine:'vasp',model:'deepmd',modelFile:'model.pb'});
  assert.deepEqual(jobs[0].order,[0,2,1]);
  for(const [id,m] of sets){
    assert.ok(m.has('POTCAR.spec')&&!m.has('POTCAR'));
    assert.match(m.get('INCAR'),/ISIF\s*=\s*2/);
    assert.match(m.get('predict/in.validate'),/pressure NULL virial/);
    assert.match(m.get('predict/in.validate'),/pair_style deepmd model.pb/);
    assert.equal(JSON.parse(m.get(id+'.json')).jobs[0].id,id);
  }
  const record={text:jobFile(jobs)};
  assert.deepEqual(await readJobs([record]),jobs);
  await assert.rejects(readJobs([record,record]));
  await assert.rejects(readJobs([{text:record.text.replace('WBL0001','WBL0099')}]));
  await assert.rejects(labelBatch(p,[f],{model:'tersoff',modelFile:'../bad'}));
  await assert.rejects(labelBatch(p,[periodicFrame()]));
  await assert.rejects(labelBatch(p,[{...f,pbc:[true,true,false]}],{engine:'vasp'}));
  assert.equal(matchLabels(jobs,jobs.map(j=>({text:outcar(j)})).reverse()).complete,true);
});
test('27–28 · CP2K evidence, force units, grid and stress are verified before matching',async()=>{
  const {jobs:[j],sets}=await labelBatch(p,[f]);
  const text=cp2k(j),a=referenceLabel(j,text);
  approx(a.energy,-hartree);approx(a.forces[0][0],hartree/bohr);approx(a.stress[0][0],1);
  assert.match(sets[0][1].get(main),/STRESS_TENSOR ANALYTICAL/);
  for(const [src,bad] of [['Charge 0','Charge 2'],['45.0','41.0'],['q6','q4'],['hartree/bohr','eV/angstrom'],['SCF run converged','SCF run NOT converged'],
    ['[bar]','[psi]'],['FUNCTIONAL| PBE','FUNCTIONAL| HF'],['1.00E-06','1.00E-05'],['WBL0001','WBL0002']])
    assert.throws(()=>referenceLabel(j,text.replace(src,bad)),src);
});
test('28–29 · shuffled dump rows, POSCAR order, pressure tensor permutations and 3D glyphs',async()=>{
  const job=await batch(),ref=labeled(job),pred=predictedLabel(job,dump,pressure);
  assert.deepEqual(ref.forces,[[1,0,0],[0,2,0],[0,0,1]]);
  const r=forceErrors(ref,pred);
  approx(r.force.rmse,1);approx(r.force.mae,1/3);approx(r.atom.rmse,Math.sqrt(3));approx(r.stress.rmse,0);
  assert.equal(r.worst.id,12);approx(r.pred.stress[0][2],.6);
  const v=localError(r,{index:0,threshold:1,radius:1.1,factor:2});
  assert.equal(v.neighbors.length,1);assert.equal(v.neighbors[0].id,11);
  assert.equal(v.exceed,1);assert.deepEqual(v.vectors[0].to,[4,4,7]);
  const rot=periodicFrame(),turn=([x,y,z])=>[-y,x,z];
  rot.cell=rot.cell.map(turn);rot.atoms.forEach(a=>a.position=turn(a.position));
  const turned=(await labelBatch(p,[rot],{engine:'vasp',model:'lj'})).jobs[0];
  const b=predictedLabel(turned,dump,pressure);
  approx(b.stress[0][0],.2);approx(b.stress[0][1],-.4);approx(b.forces[0][1],1);
  assert.throws(()=>forceErrors(ref,b));
  assert.equal(forceErrors(ref,predictedLabel(job,dump)).stress,null);
});

test('28 · mismatched settings, IDs, incomplete labels and ambiguous files fail closed',async()=>{
  const j=await batch(),text=outcar(j);
  const atLimit=text.replace('aborting loop','NELM = 1\n---- Iteration 1(1) ----\ntotal energy-change (2. order) : 1e-8 (-2e-7)\naborting loop');
  assert.doesNotThrow(()=>referenceLabel(j,atLimit));
  assert.throws(()=>referenceLabel(j,atLimit.replace('(-2e-7)','(-277.2145)')),/EDIFF/);
  for(const [src,bad] of [['520.0','600.0'],['ISPIN = 1','ISPIN = 2'],['ISMEAR = 0','ISMEAR = -5'],['GGA = --',''],
    ['0 0 0 1\n','0.5 0 0 1\n'],['EDIFF is reached','limit reached'],['VRHFIN =H','VRHFIN =B'],['0.1 1 1','0.7 1 1'],
    ['1 2 3 4 5 6','1 2 3 4 5'],['Elapsed time','CPU time']]){
    assert.ok(text.includes(src));assert.throws(()=>referenceLabel(j,text.replace(src,bad)),src);
  }
  for(const s of [dump.replace('metal','real'),dump.replace('ITEM: UNITS\nmetal\n',''),dump.replace('3 1 4 4','3 2 4 4'),dump+dump])
    assert.throws(()=>predictedLabel(j,s,pressure));
  assert.throws(()=>predictedLabel(j,dump,pressure.replace('virial','total')));
  const rec={text,name:'OUTCAR'};
  assert.equal(matchLabels([j],[]).rows[0].state,'missing');
  assert.equal(matchLabels([j],[rec,rec]).rows[0].state,'invalid');
  assert.equal(matchLabels([j],[rec],{evaluate:true}).rows[0].state,'prediction');
  assert.equal(matchLabels([j],[rec,{text:'',name:'unknown'}]).complete,false);
});
test('30 · split trajectories as groups, deduplicate periodic copies and verify DeepMD raw virials',async()=>{
  const a=labeled(await batch()),b=labeled(await batch(.1,2)),c=labeled(await batch(.2,3,'B')),d=labeled(await batch(.3,4,'C'));
  const e=labeled(await batch(0,5,'D'));
  e.job.frame.atoms[2].position[1]+=8;
  const r=inspectDataset([a,c,b,d,e],{virial:true});
  assert.deepEqual(r.counts,{train:1,validation:1,test:2});
  assert.equal(r.rows[4].state,'duplicate');assert.equal(r.rows[4].split,undefined);
  const files=rawDataset(r);
  assert.equal(files.get('test/type.raw'),'0 1 0\n');
  assert.equal(files.get('test/type_map.raw'),'H O\n');
  assert.deepEqual(numbers(files.get('train/force.raw')),[1,0,0,0,2,0,0,0,1]);
  assert.deepEqual(numbers(files.get('train/coord.raw')),d.job.frame.atoms.flatMap(a=>a.position));
  approx(numbers(files.get('train/virial.raw'))[2],.6*512/160.2176634);
  assert.deepEqual(JSON.parse(files.get('samples.json')).siteIds,[10,11,12]);
  assert.throws(()=>inspectDataset([a,{...e,energy:-8}]));
  assert.throws(()=>inspectDataset([a,{...b,conditions:{other:true}}]));
  b.job.frame.atoms[0].id=100;
  assert.throws(()=>inspectDataset([a,b]));
  assert.equal(inspectDataset([a],{maxForce:1}).rows[0].state,'force');
  assert.equal(inspectDataset([a],{minDistance:1.2}).rows[0].state,'contact');
  assert.throws(()=>rawDataset(inspectDataset([a],{minDistance:1.2})));
  assert.throws(()=>inspectDataset([a],{test:60,val:40}));
  assert.throws(()=>inspectDataset([{...a,stress:null}],{virial:true}));
});
