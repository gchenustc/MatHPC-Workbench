import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp2kProbeTables} from '../web/structure/cp2k-output.mjs';
import {gridDesign} from '../web/structure/cp2k-lab-convergence.mjs';
import {gridRecord,scanCheckpoint,mergeScans,restoreCheckpoint,volumes} from '../web/structure/cp2k-lab-scans.mjs';
import {input,water} from './cp2k-lab-cases.mjs';

import {log} from './cp2k-research-cases.mjs';
const run=(...args)=>cp2kProbeTables(log(...args));
const maps=()=>new Map([['C260_R45',run()],['C180_R45',run(180)]]);
const design=runs=>gridDesign([180,260],[45],runs);
test('01 · lacking either printed cutoff is preview only, including anchor',()=>{
  const runs=maps();
  assert.equal(design(runs).recommend.id,'C180_R45');
  for(const v of ['cutoff','relative']){
    const sample=maps();
    delete sample.get('C180_R45').grid[v];
    const q=design(sample);
    assert.equal(q.points[0].state,'unverified');
    assert.equal(q.points[0].diff.energy,0);
    assert.equal(q.recommend,undefined);
    delete runs.get('C260_R45').grid[v];
    assert.equal(design(runs).recommend,undefined);
  }
});
test('02 · renamed copies and independently printed rounded ties are excluded',()=>{
  const sample=new Map([['C260_R45',run()],['C259.99_R45',run()]]);
  const check=()=>gridDesign([259.99,260],[45],sample);
  assert.ok(check().points.every(q=>q.state==='duplicate'&&q.rounded));
  sample.set('C259.99_R45',run(259.99,45,-1.000001));
  assert.ok(check().points.every(q=>q.state==='rounded'));
  assert.equal(check().recommend,undefined);
  sample.set('C259.99_R45',run(180));assert.equal(check().points[0].state,'grid-mismatch');
});
test('03 · key condition changes, even on identical geometry, invalidate comparisons',()=>{
  for(const key of ['basis','potential','xc','charge','multiplicity','spin','scf','kpoints','poisson']){
    const runs=maps();runs.get('C180_R45').conditions[key]=['other'];
    const q=design(runs);
    assert.deepEqual(q.points[0].evidence.changed,[key]);assert.equal(q.recommend,undefined);
  }
  const runs=maps();for(const q of runs.values())delete q.conditions.basis;
  assert.equal(design(runs).anchor.state,'method-unknown');
});
test('04 · 576 logs, append, dedup, conflicting versions, restore, project binding and whole-case ZIP volumes',async()=>{
  const xs=Array.from({length:24},(_,i)=>180+10*i),ys=xs.map(v=>v/10);
  const records=await Promise.all(xs.flatMap(x=>ys.map(y=>gridRecord({name:'C'+x+'_R'+y+'.out',text:log(x,y)}))));
  const {runs}=mergeScans(records.slice(0,250),records.slice(200));assert.equal(runs.size,576);
  assert.equal(gridDesign(xs,ys,runs).points.filter(q=>q.state==='pass').length,575);
  const extra=await gridRecord({name:records[0].name,text:log(180,18,2)});
  const combined=mergeScans(records,[extra]);
  assert.equal(combined.conflicts.size,1);
  assert.equal(gridDesign(xs,ys,combined.runs).points[0].state,'conflict');
  const p=await input(water);
  const text=await scanCheckpoint(p,{xs:xs.join(' '),ys:ys.join(' '),energy:'0.00001',factor:'1.2'},records);
  assert.equal((await restoreCheckpoint(p,text)).records.length,576);
  await assert.rejects(restoreCheckpoint(await input(water+'\n'),text));
  await assert.rejects(restoreCheckpoint(p,text.replace('180','185')));
  const sets=records.map(r=>[r.id,new Map([['a.inp','main'],['b.inc','shared']])]);
  const parts=volumes(sets);assert.equal(parts.length,5);assert.equal(parts.reduce((n,m)=>n+m.size,0),1152);
  for(const part of parts)for(const path of part.keys())assert.ok(part.has(path.split('/')[0]+'/b.inc'));
  assert.throws(()=>volumes(sets,{limit:1}));
});
test('05 · raise one axis at a time and together, suspend advice on a drifting reference',()=>{
  const runs=maps(),checks=design(runs).checks;
  assert.equal(design(runs).reliability,'unchecked');
  runs.set(checks[0].id,run(checks[0].x,checks[0].y,-2));
  assert.equal(design(runs).reliability,'unstable');
  assert.equal(design(runs).recommend,undefined);
  for(const q of checks)runs.set(q.id,run(q.x,q.y));
  assert.equal(design(runs).reliability,'verified');
  assert.equal(design(runs).recommend.id,'C180_R45');
});
