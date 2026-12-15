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
