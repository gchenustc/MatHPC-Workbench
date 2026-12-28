import test from 'node:test';
import assert from 'node:assert/strict';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {reviewXyz} from '../web/structure/potential-review-picks.mjs';
import {validReview} from '../web/structure/potential-review-view.mjs';
import {parseXyz} from '../web/structure/md.mjs';

const cell=[[8,0,0],[1,8,0],[0,0,8]];
const structure=x=>({units:'angstrom',cell,pbc:[true,true,true],origin:[-1,0,0],
  atoms:[{id:11,element:'Si',position:[0,0,0]},{id:21,element:'Si',position:[x,0,0]},
    {id:31,element:'C',position:[1,2,1]}]});
const base=structure(2);
async function calculate(frames,opts={},values){
  const packet={id:'session-from-trajectory',segments:[{start:0,count:2},{start:2,count:frames.length}],
    rows:[base,base,...frames].map((frame,i)=>({frame,step:10*i,timeFs:5*i,energy:45678}))};
  let calls=0;
  const evaluate=async(f,{model:id})=>{
    const v=values?.[calls%frames.length]??f.atoms[1].position[0];calls++;
    return {frame:f,modelId:id,model:potentials[id].name,modelDigest:potentials[id].digest,
      forces:f.atoms.map((_,k)=>[0,id==='nep89'||k!==1?0:v,0]),energy:47,volume:f.pbc.every(Boolean)?64*f.cell[0][0]:null,warnings:[]};
  };
  const s=methodSettings(base,{task:'modelSpread',model:'nep89',segment:2,...opts},{packet});
  const p=resultFromRun(await runStudy(base,s,{evaluate}),base);
  assert.equal(validReview(p),true);
  const r=await openResult(await resultArchive(p));
  assert.equal(validReview(r),true);assert.equal('payload' in r.settings,false);
  return {p:r,calls,picks:r.tables.review_pick.rows,audit:r.tables.review_audit.rows};
}
test('five slots take four different high-spread structures and one check even when the first geometry is repeated',async()=>{
  const frames=[3,3,3,3,3,3,2.9,2.8,2.7,2.6,1].map(structure);
  const {p,calls,picks,audit}=await calculate(frames);
  assert.equal(calls,22);
  assert.deepEqual(picks.map(r=>r[0]),[0,6,7,8,10]);
  assert.deepEqual(picks.map(r=>r[8]),[0,0,0,0,1]);
  assert.deepEqual(picks[0],[0,1,3,20,10,1,2,3,0,1]);
  assert.deepEqual(picks[4],[10,11,13,120,60,11,2,1,1,5]);
  assert.deepEqual(audit.filter(r=>r[4]===3).map(r=>r[1]),[2,3,4,5,6]);
  assert.equal(audit[9][6],1);
  const xyz=reviewXyz(p);
  assert.doesNotMatch(xyz,/energy=|stress=|:forces:|model=|velocity|45678/);
  assert.match(xyz,/source_segment=2 input_index=11 source_frame=13 .*spot_check=1 source_step=120 source_time_fs=60/);
  const parsed=parseXyz(xyz);
  for(const [i,[k]] of picks.entries()){
    const f=parsed.getFrame(i);
    assert.deepEqual(f.atoms.map(a=>a.position),frames[k].atoms.map(a=>a.position));
    assert.deepEqual(f.atoms.map(a=>Number(a.id)),[11,21,31]);
    assert.deepEqual(f.cell,cell);
  }
  p.tables.review_pick.rows[1][0]=0;assert.equal(validReview(p),false);
});
test('skew cell wrapping, translation and reordered sites deduplicate but mirrors, different cells and nonperiodic shifts do not',async()=>{
  const wrapped=structure(3),translated=structure(3),mirror=structure(3),strain=structure(3);
  wrapped.atoms[2].position=[2,10,1];wrapped.atoms.reverse();
  for(const a of translated.atoms)a.position=a.position.map(n=>n+1.12);
  mirror.atoms[2].position[2]=-1;
  strain.cell=[[8.01,0,0],...cell.slice(1)];
  const nonperiodic=structure(3);nonperiodic.pbc=[true,false,true];
  const shifted=structuredClone(nonperiodic);shifted.atoms[2].position=[2,10,1];
  const {p,picks,audit}=await calculate([structure(3),wrapped,translated,mirror,strain,shifted,nonperiodic],
    {reviewBudget:10},[9,8,7,6,5,4,3]);
  assert.deepEqual(picks.map(r=>r[0]),[0,3,4,5,6]);
  assert.equal(audit[1][4],3);assert.equal(audit[2][4],3);
  assert.ok(p.rows[0].warnings.includes('review_short'));
});
test('gap uses original segment indices after skip and stride, and the highest rank always wins one slot',async()=>{
  const frames=[1,3,1,2.9,1,2.8,1,2.7,1,1].map(structure);
  const {picks,audit}=await calculate(frames,{skip:1,stride:2,frameGap:3,reviewBudget:3});
  assert.deepEqual(picks.map(r=>r[1]),[2,6,10]);
  assert.equal(audit[1][5],4);
  assert.deepEqual((await calculate(frames,{reviewBudget:1})).picks.map(r=>r[1]),[2]);
  assert.deepEqual((await calculate(frames,{reviewBudget:2,spotCheck:'none'})).picks.map(r=>r[1]),[2,4]);
  const tie=await calculate(frames,{},frames.map(()=>0));
  assert.ok(tie.p.rows[0].warnings.includes('review_no_spot'));
  assert.ok(tie.picks.every(r=>r[8]===0));
  assert.deepEqual(tie.picks.map(r=>r[1]),[1,2,4,6,8]);
});
test('reject zero, fractional or oversized budgets and invalid gaps before inference',async()=>{
  for(const opt of [{reviewBudget:0},{reviewBudget:2.5},{reviewBudget:101},{frameGap:0},{frameGap:3.1},{spotCheck:'yes'}])
    await assert.rejects(calculate([base],opt));
});
