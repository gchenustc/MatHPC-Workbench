import test from 'node:test';
import assert from 'node:assert/strict';
import {firstMismatch,modelReason,modelSlots,slotReason} from '../web/structure/potential-model-match.mjs';
import {taskModelReview,readTask} from '../web/structure/potential-tasks.mjs';
import {referencePreflight,selection} from '../web/structure/potential-reference-data.mjs';

const frame=(element='Si',n=1)=>({units:'angstrom',cell:[[12,0,0],[0,12,0],[0,0,12]],pbc:[true,true,true],
  atoms:Array.from({length:n},(_,i)=>({id:i+1,element,position:[i%9,Math.floor(i/9)%9,Math.floor(i/81)]}))});
const f=frame(),single={model:'nep89',task:'single'};
test('model IDs, capabilities, defect guest and local site limits are checked before loading any weights',()=>{
  for(const id of ['__proto__','constructor','nep','nep89@unknown',null])assert.match(modelReason(id,f).english,/runtime/);
  assert.match(modelReason('nep89',f,{task:'magnetic'}).english,/CHGNet/);
  assert.equal(modelReason('chgnet',f,{task:'magnetic'}),null);
  assert.match(modelReason('csp6',f,{task:'substitution',element:'Ac'}).english,/Ac/);
  assert.match(modelReason('csp6',frame('Si',128),{task:'interstitial',element:'N'}).english,/extra atom/);
  assert.equal(modelReason('csp6',frame('Si',128),{task:'substitution',element:'N'}),null);
  assert.match(modelReason('orbmol',f).english,/nonperiodic/);
});
test('the second structure is never silently ignored and a new picker has fresh inputs',()=>{
  const v={task:'screen',model:'csp6',pressureGPa:0};
  for(const other of [frame('Ac'),frame('Si',129)]){
    const frames=[f,other],issue=firstMismatch(v,frames);
    assert.equal(issue.ordinal,2);assert.match(issue.english,/Structure 2/);
    assert.throws(()=>readTask(v,f,{frames}),e=>e.ordinal===2&&e.modelKey==='model');
    const review=taskModelReview(v,{frames});
    assert.equal(review('nep89'),null);
    assert.ok(review('csp6',true));assert.equal(review('csp6'),review('csp6',true));
  }
  assert.equal(taskModelReview(v,{frames:[f]})('csp6'),null);
});
test('changing exactly one model keeps the partner, charge, spin, and inputs intact',()=>{
  const pair=Object.freeze({...single,compare:true,secondModel:'nep89'});
  assert.deepEqual(modelSlots(pair),['model','secondModel']);
  const problem=firstMismatch(pair,[f]);
  assert.equal(problem.modelKey,'secondModel');assert.match(problem.english,/Comparison model/);
  const choose=taskModelReview(pair,{frames:[f]},'secondModel');
  assert.equal(choose('chgnet',true),null);
  assert.ok(choose('orbmol',true));assert.ok(choose('nep89',true));
  const third={task:'modelSpread',model:'nep89',partner:'ms5',third:'ms5'};
  assert.equal(firstMismatch(third,[f]).modelKey,'third');
  assert.equal(slotReason(third,[f],'third','chgnet'),null);
  const v={...single,model:'orbmol',charge:1,multiplicity:2};
  const open={...f,pbc:[false,false,false]};
  const review=taskModelReview(v,{frames:[open]});
  assert.equal(review('orbmol',true),null);assert.match(review('nep89').english,/charge/);
  assert.throws(()=>readTask({...v,model:'nep89'},open),/电荷/);
});
test('strict matches include task settings and distinguish a missing periodic cell from a missing model',()=>{
  const values={task:'md',ensemble:'npt',model:'orbmol',temperature:246,pressureGPa:2,steps:8,dt:1};
  const f=frame('Si',2),copy=structuredClone(values),review=taskModelReview(values,{frames:[f]});
  assert.equal(review('nep89',true),null);
  assert.ok(review('orbmol',true));
  assert.deepEqual(values,copy);
  const open={...f,pbc:[false,false,false]};
  assert.equal(taskModelReview(values,{frames:[open]})('nep89').code,'boundary');
  const incomplete=taskModelReview({...values,steps:-1},{frames:[f]});
  assert.equal(incomplete('nep89'),null);assert.ok(incomplete('nep89',true));
});
test('preflight and worker report the original ordinal of a sampled failure, invalidate on stride and source changes',()=>{
  const packet=(guest='Ac')=>({segments:[{start:0,count:4}],rows:[f,f,f,frame(guest)].map(frame=>({frame}))});
  const v={task:'modelSpread',model:'nep89',partner:'mattersim',third:'csp6',skip:1,stride:2,segment:1};
  const referenceCheck=referencePreflight(),extra={frames:[f],packet:packet(),referenceCheck};
  const bad=e=>e.modelKey==='third'&&e.ordinal===4&&/Structure 4/.test(e.english);
  assert.throws(()=>readTask(v,f,extra),bad);
  const s=readTask({...v,third:'ms5'},f,extra);
  assert.throws(()=>selection({...s,third:v.third}),bad);
  const choose=taskModelReview(v,extra,'third');
  assert.equal(choose('csp6'),null);assert.ok(bad(choose('csp6',true)));
  assert.equal(choose('chgnet',true),null);
  assert.doesNotThrow(()=>readTask({...v,stride:3},f,extra));
  assert.throws(()=>readTask(v,f,extra),bad);
  assert.doesNotThrow(()=>readTask(v,f,{...extra,packet:packet('Si')}));
});
