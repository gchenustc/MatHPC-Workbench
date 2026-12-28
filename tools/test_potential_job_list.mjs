import test from 'node:test';
import assert from 'node:assert/strict';
import {selectJobRows,jobTitle,jobTime,jobWindow} from '../web/structure/potential-job-list.mjs';

const item=(mode,model,state,group)=>({mode,model,state,composition:'SiC',group});
const slot=index=>({id:'models',index,models:[{name:'Primary archived'},{name:'Other archived'}]});
const left=item('npt','nep89','cancelled',slot(0));
const right=item('npt','mattersim','done',slot(1));
const run=item('relax','nep89','running');
const queued=item('single','nep89','queued');
const error=item('scan','nep89','failed');
const prior=item('single','both','interrupted');
const entries=[run,right,queued,error,left,prior];

test('preserves newest group position and slot order, including when a sibling did not match',()=>{
  const before=structuredClone(entries);
  assert.deepEqual(selectJobRows(entries).rows,[run,left,right,queued,error,prior]);
  for(const phrase of ['MAtterSIm','ＭＤ  Npt','SiC 分子动力学','dynamics','Other archived']){
    const r=selectJobRows(entries,phrase,'done');
    assert.deepEqual(r.rows,[left,right]);
    assert.deepEqual([...r.matches],[right]);
    assert.deepEqual(r.groups.get('models'),[left,right]);
  }
  assert.equal(selectJobRows(entries,'NEP89','done').rows.length,0);
  const ordered={...run,composition:'CSi'};
  assert.deepEqual(selectJobRows([ordered],'SiC NEP89').rows,[ordered]);
  assert.equal(selectJobRows([ordered],'SiC2').rows.length,0);
  assert.equal(jobTitle({},true),'Saved job');
  assert.deepEqual(entries,before);
});
test('state tabs, archived model labels and precise small durations',()=>{
  assert.deepEqual(selectJobRows(entries,'','active').rows,[run,queued]);
  assert.deepEqual(selectJobRows(entries,'','retry').rows,[left,right,error,prior]);
  assert.deepEqual(selectJobRows(entries,'双势','retry').rows,[prior]);
  assert.match(jobTitle(left,true),/NPT.*Primary archived/);
  assert.equal(jobTime(1),'<0.01 s');assert.equal(jobTime(22),'0.02 s');assert.equal(jobTime(NaN),'');
});
test('long queue filtering only needs job headers',()=>{
  const many=Array.from({length:1500},(_,i)=>({...run,composition:'X'+i,
    get packet(){throw Error('must not read packet');},get input(){throw Error('must not read source');}}));
  assert.deepEqual(selectJobRows(many,'X1401 NEP89','active').rows,[many[1401]]);
  assert.equal(selectJobRows(many,'no match').rows.length,0);
  assert.equal(jobWindow(many,40).length,40);
  assert.equal(jobWindow(many,40,many[1401]).length,1402);
});
test('page boundaries and deep links never split a group',()=>{
  const {rows}=selectJobRows(entries);
  assert.deepEqual(jobWindow(rows,2),[run,left,right]);
  assert.deepEqual(jobWindow(rows,1,left),[run,left,right]);
  assert.deepEqual(jobWindow(rows,3,prior),rows);
  assert.deepEqual(jobWindow(rows,10),rows);
  assert.deepEqual(jobWindow([],40,left),[]);
});
