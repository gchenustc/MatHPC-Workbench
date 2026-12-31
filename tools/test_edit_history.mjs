import assert from 'node:assert/strict';
import test from 'node:test';
import {describeEdit,editHistoryText} from '../web/structure/edit-history.mjs';
import {substituteSites} from '../web/structure/doping.mjs';

// Hand-countable synthetic positions. No measured material properties or real HPC run.
const base={atoms:Array.from({length:4},(_,i)=>({id:i+1,element:'Si',position:[i,0,0]}))};
const kind={kind:'substitution'};
const variant=sites=>substituteSites(base,'Si','Ge',sites);
test('switching two-site variants counts changed atoms, not the nominal dopant count',()=>{
    const first=variant([0,1]),next=variant([2,3]);
    const detail=describeEdit(kind,first,next);
    assert.deepEqual(detail,{kind:'substitution',changed:4});
    assert.equal(editHistoryText(detail,true,'undo'),'Undid substitution · 4 atoms');
    assert.equal(editHistoryText(detail,false,'redo'),'已重做替位 · 4 个原子');
    assert.equal(describeEdit(kind,first,variant([0,2])).changed,2);
    assert.equal(describeEdit(kind,first,variant([0,1])).changed,0);
});
test('one-site reversal switches element direction without mutating the timeline',()=>{
    const detail=describeEdit(kind,base,variant([1]));
    assert.equal(editHistoryText(detail,true,'undo'),'Undid substitution · Ge → Si · 1 atom');
    assert.equal(editHistoryText(detail,false),'替位 · Si → Ge · 1 个原子');
    assert.equal(editHistoryText(detail,true,'redo'),'Redid substitution · Si → Ge · 1 atom');
    assert.equal(describeEdit(kind,base,{atoms:base.atoms.slice().reverse()}),undefined);
    assert.equal(describeEdit(kind,base,{atoms:[]}),undefined);
});
test('range edits use actual counts after deletions and while shrinking',()=>{
    const expanded={atoms:Array(7)};
    const detail=describeEdit({kind:'range',size:'1 × 1 × 1'},expanded,base);
    assert.equal(editHistoryText(detail,true),'Supercell range 1 × 1 × 1 · 7 → 4 atoms');
    assert.equal(editHistoryText(detail,false,'undo'),'已撤销设定超胞范围 1 × 1 × 1 · 4 → 7 个原子');
    assert.equal(editHistoryText(detail,true,'redo'),'Redid supercell range 1 × 1 × 1 · 7 → 4 atoms');
});
test('deletion count and homogeneous element survive undo and redo',()=>{
    const detail=describeEdit({kind:'deletion',element:'Si'},base,{atoms:base.atoms.slice(1)});
    assert.equal(editHistoryText(detail,true,'undo'),'Undid deletion · Restored 1 atom · Si');
    assert.equal(editHistoryText(detail,false,'redo'),'已重做删除原子 · 1 个原子 · Si');
    assert.equal(describeEdit(undefined,base,base),undefined);
});

test('partial restores follow the original order across holes and repeated deletes',async()=>{
  const {recordRemovedAtoms,restoreRemovedAtoms}=await import('../web/structure/atom-table.mjs');
  const input=[7,2,9,4,8].map((id,i)=>({id,velocity:[(i+1)*10,0,0]}));
  const orders=items=>items.length?items.flatMap(x=>orders(items.filter(v=>v!==x)).map(row=>[x,...row])):[[]];
  for(const deletions of [[[2,9,4]],[[9],[2],[4]],[[2,4],[9]],[[4],[9],[2]],[[2],[4],[9]]]){
    for(const order of orders([2,9,4])){
      let live=input,removed=new Map();
      for(const ids of deletions){
        removed=recordRemovedAtoms(live,removed,live.filter(a=>ids.includes(a.id)));
        live=live.filter(a=>!ids.includes(a.id));
      }
      for(const id of order){
        const previous=removed;
        ({atoms:live,removed}=restoreRemovedAtoms(live,previous,[previous.get(id)]));
        assert.ok(previous.has(id));
        assert.deepEqual(live,input.filter(a=>!removed.has(a.id)));
      }
    }
  }
});

test('appending a new atom does not push a deleted tail behind it, including legacy anchors',async()=>{
  const {recordRemovedAtoms,restoreRemovedAtoms}=await import('../web/structure/atom-table.mjs');
  const [one,two,three,four]=base.atoms;
  const removed=recordRemovedAtoms([one,two,three],new Map(),[two,three]);
  for(const order of [[2,3],[3,2]]){
    const first=restoreRemovedAtoms([one,four],removed,[removed.get(order[0])]);
    assert.deepEqual(first.atoms.map(a=>a.id),[1,order[0],4]);
    const second=restoreRemovedAtoms(first.atoms,first.removed,[removed.get(order[1])]);
    assert.deepEqual(second.atoms,base.atoms);
  }
  const legacy=new Map([[2,{atom:two,index:1,nextId:3}],[1,{atom:one,index:0,nextId:3}]]);
  assert.deepEqual(restoreRemovedAtoms([three],legacy,[legacy.get(1),legacy.get(2)]).atoms,[one,two,three]);
  const initial=restoreRemovedAtoms([three],legacy,[legacy.get(2)]);
  assert.deepEqual(restoreRemovedAtoms(initial.atoms,initial.removed,[legacy.get(1)]).atoms,[one,two,three]);
});
test('an unresolved legacy ID collision refuses the whole delete without overwriting a saved site',async()=>{
  const {recordRemovedAtoms}=await import('../web/structure/atom-table.mjs');
  const old={...base.atoms[1],element:'Ge',velocity:[123,5,7]};
  const previous=new Map([[old.id,{atom:old,index:1}]]);
  assert.equal(recordRemovedAtoms(base.atoms,previous,base.atoms.slice(0,2)),null);
  assert.equal(previous.size,1);assert.equal(previous.get(2).atom,old);
});
test('substitution invalidates forces on deleted rows as well as live ones, without changing undo',async()=>{
  const {removedAfterCompositionChange,restoreRemovedAtoms}=await import('../web/structure/atom-table.mjs');
  const hidden={...base.atoms[1],force:[3,4,5],moment:0,velocity:[1,0,0]};
  const previous=new Map([[2,{atom:hidden,index:1,nextId:3}]]);
  const now=removedAfterCompositionChange(previous);
  assert.notEqual(now,previous);
  assert.deepEqual(previous.get(2).atom.force,[3,4,5]);assert.equal(previous.get(2).atom.moment,0);
  const after=restoreRemovedAtoms([base.atoms[0],base.atoms[2]],now,[now.get(2)]).atoms[1];
  assert.equal(after.force,undefined);assert.equal(after.moment,undefined);assert.deepEqual(after.velocity,[1,0,0]);
});
