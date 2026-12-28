import {test} from 'node:test';
import assert from 'node:assert/strict';
import {traceNavigation} from '../web/structure/potential-trace-navigation.mjs';

function line(member,x,offset=0){
  return {member,x,y:x.map((_,j)=>100*member+offset+j),refs:x.map((_,j)=>j+offset)};
}
const result=p=>[p.c.member,p.c.refs[p.j],p.x];
const cursor=(c,i,j)=>({i,j,c,x:c.x[j],y:c.y[j]});
test('left and right select only stored samples of the same model, even across breaks',()=>{
  const all=[line(4,[0,.1]),line(4,[.6,.7],8),line(6,[.5]),line(6,[1,3],5)];
  const original=structuredClone(all),go=traceNavigation(all);
  let p=go('Enter');
  assert.deepEqual(result(p),[4,0,0]);
  assert.equal(go('ArrowLeft',p),p);
  p=go('ArrowRight',p);assert.deepEqual(result(p),[4,1,.1]);
  p=go('ArrowRight',p);assert.deepEqual(result(p),[4,8,.6]);assert.equal(p.crossed,true);
  p=go('ArrowRight',p);assert.equal(p.crossed,false);
  assert.equal(go('ArrowRight',p),p);
  p=go('ArrowDown',p);assert.deepEqual(result(p),[6,0,.5]);
  p=go('ArrowRight',p);assert.deepEqual(result(p),[6,5,1]);assert.equal(p.anchor,undefined);
  p=go('ArrowLeft',p);assert.deepEqual(result(p),[6,0,.5]);assert.equal(p.crossed,true);
  assert.deepEqual(all,original);
});
test('vertical navigation preserves a physical x across a cycle instead of drifting by sequential snapping',()=>{
  const all=[line(1,[0,2,3,8,10]),line(3,[0,1,5]),line(8,[0,1.5,3.1]),line(12,[2]),line(12,[3],1)];
  const go=traceNavigation(all);
  let p=cursor(all[0],0,2);
  for(const tuple of [[3,1,1],[8,2,3.1],[12,1,3],[1,2,3]]){
    p=go('ArrowDown',p);assert.deepEqual(result(p),tuple);assert.equal(p.anchor.x,3);
  }
  p=go('ArrowUp',p);assert.deepEqual(result(p),[12,1,3]);
  p=go('ArrowLeft',p);assert.equal(p.x,2);
  p=go('ArrowDown',p);assert.deepEqual(result(p),[1,1,2]);
});
test('restoring an original frame is unambiguous at clock resets, and empty series have no selection',()=>{
  const all=[line(0,[0,2]),line(0,[0,2],2),line(3,[0,3])],go=traceNavigation(all);
  const b=go('ArrowDown',cursor(all[1],1,1));
  assert.deepEqual(result(b),[3,1,3]);
  assert.deepEqual(result(go('ArrowUp',b)),[0,3,2]);
  assert.equal(traceNavigation([])('Enter'),undefined);
  assert.equal(traceNavigation([line(0,[])])('ArrowRight'),undefined);
  assert.equal(traceNavigation([line(2,[4])])('ArrowUp').x,4);
});
test('comparison keyboard search agrees with exhaustive nearest time for every pair of recording schedules',()=>{
  const series=Array.from({length:63},(_,i)=>[0,1,2,3,4,5].filter(k=>(1+i)&(1<<k)));
  for(const a of series)for(const b of series){
    const items=[line(0,a),line(3,b)],go=traceNavigation(items);
    for(const [j,x] of a.entries()){
      const expected=b.reduce((s,t)=>Math.abs(t-x)<Math.abs(s-x)?t:s);
      const p=go('ArrowDown',cursor(items[0],0,j));
      assert.equal(p.x,expected);assert.equal(p.y,300+b.indexOf(expected));
      assert.deepEqual(result(go('ArrowUp',p)),[0,j,x]);
    }
  }
});
