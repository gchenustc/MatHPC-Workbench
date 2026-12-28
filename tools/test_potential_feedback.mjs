import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFeedback} from '../web/structure/potential-feedback.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';

const clone=x=>structuredClone(x);
const base=()=>checkFrame('nep89');
const prediction=(frame,overrides={})=>({
  modelId:'nep89',modelDigest:potentials.nep89.digest,
  energy:-12.5,maxForce:0.25,maxIndex:0,frame:clone(frame),warnings:[],...overrides
});
const result=frame=>({series:[[prediction(frame)]]});

function controlledRun({ignoreAbort=false}={}){
  const calls=[];
  const run=(input,{signal})=>new Promise((resolve,reject)=>{
    const call={input,signal,resolve:()=>resolve(result(input.frame)),reject};
    calls.push(call);
    if(!ignoreAbort)signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});
  });
  return {run,calls};
}

async function until(fn,label='condition'){
  const end=Date.now()+1500;
  while(Date.now()<end){if(fn())return;await new Promise(resolve=>setTimeout(resolve,2));}
  assert.fail(`Timed out waiting for ${label}`);
}

test('short bursts of applied edits debounce to one detached worker input',async()=>{
  const {run,calls}=controlledRun(),shown=[];
  const feedback=createFeedback({run,show:s=>shown.push(s),delay:50});
  const source=base();
  source.path='C:/private-account/hidden.vasp';
  source.title='private title';
  source.selection=[1];
  source.editorState={note:'private editor state'};
  source.atoms[0].label='private-label';
  source.atoms[0].velocity=[9,8,7];
  for(let i=0;i<5;i++){
    source.atoms[0].position[0]=i*0.01;
    feedback.update(source,'nep89');
  }
  await until(()=>calls.length===1,'one debounced run');
  assert.deepEqual(calls[0].input.frame.atoms[0].position,source.atoms[0].position);
  assert.deepEqual(Object.keys(calls[0].input.frame.atoms[0]).sort(),['element','id','position']);
  assert.doesNotMatch(JSON.stringify(calls[0].input),/private-account|private title|private editor state|private-label|velocity|selection|\.vasp/);
  calls[0].resolve();
  await until(()=>shown.some(s=>s.phase==='ready'),'ready feedback');
  feedback.dispose();
});

test('a late result from a cancelled generation cannot replace the newer result',async()=>{
  const {run,calls}=controlledRun({ignoreAbort:true}),shown=[];
  const feedback=createFeedback({run,show:s=>shown.push(s),delay:15});
  const first=base();
  feedback.update(first,'nep89');
  await until(()=>calls.length===1,'first run');
  const second=clone(first);second.atoms[0].position[0]=0.2;
  feedback.update(second,'nep89');
  await until(()=>calls.length===2,'replacement run');
  assert.equal(calls[0].signal.aborted,true);
  calls[0].resolve();
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(shown.some(s=>s.phase==='ready'),false,'late cancelled result must not be shown');
  calls[1].resolve();
  await until(()=>shown.some(s=>s.phase==='ready'),'new ready result');
  const ready=shown.find(s=>s.phase==='ready');
  assert.deepEqual(ready.prediction.frame.atoms[0].position,second.atoms[0].position);
  feedback.dispose();
});

test('empty and invalid structures invalidate pending work and report their state',async()=>{
  const {run,calls}=controlledRun(),shown=[];
  const feedback=createFeedback({run,show:s=>shown.push(s),delay:40});
  feedback.update(base(),'nep89');
  feedback.update(null,'nep89');
  assert.equal(shown.at(-1).phase,'paused');
  await new Promise(resolve=>setTimeout(resolve,55));
  assert.equal(calls.length,0,'paused debounce must not run');

  const empty=base();
  feedback.update(empty,'');
  assert.equal(shown.at(-1).phase,'empty');
  const invalid=base();invalid.atoms[0].position[0]=NaN;
  feedback.update(invalid,'nep89');
  assert.equal(shown.at(-1).phase,'error');
  await new Promise(resolve=>setTimeout(resolve,55));
  assert.equal(calls.length,0,'invalid input must not reach the worker');
  feedback.dispose();
});

test('identical structure is deduplicated; explicit refresh recalculates it',async()=>{
  const {run,calls}=controlledRun(),shown=[];
  const feedback=createFeedback({run,show:s=>shown.push(s),delay:15});
  const frame=base();
  feedback.update(frame,'nep89');
  await until(()=>calls.length===1,'initial run');
  calls[0].resolve();
  await until(()=>shown.some(s=>s.phase==='ready'),'initial result');
  feedback.update(clone(frame),'nep89');
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(calls.length,1,'same geometry and model should be deduplicated');
  feedback.update(clone(frame),'nep89',{},true);
  await until(()=>calls.length===2,'forced refresh');
  calls[1].resolve();
  await until(()=>shown.filter(s=>s.phase==='ready').length===2,'refreshed result');
  feedback.dispose();
});

test('disposing while a worker is active prevents all late UI updates',async()=>{
  const {run,calls}=controlledRun({ignoreAbort:true}),shown=[];
  const feedback=createFeedback({run,show:s=>shown.push(s),delay:15});
  feedback.update(base(),'nep89');
  await until(()=>calls.length===1,'active run');
  const before=shown.length;
  feedback.dispose();
  assert.equal(calls[0].signal.aborted,true);
  calls[0].resolve();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(shown.length,before,'disposed feedback must receive no more updates');
});
