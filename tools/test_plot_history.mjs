import test from 'node:test';
import assert from 'node:assert/strict';
import {plotHistory} from '../web/structure/plot-history.mjs';

const step=(title,curves=[],cached=[])=>({state:{title},curves,cached});

test('save tokens distinguish coalesced typing and branches at the same cursor',()=>{
    const log=plotHistory();
    log.record(step('before'));
    const start=log.revision;
    log.record(step('b'),'title',0);
    const draft=log.revision;
    log.record(step('bc'),'title',10);
    const merged=log.revision;
    assert.notEqual(merged,draft);
    assert.equal(log.record(step('bc')),false);
    assert.equal(log.revision,merged);
    log.undo();assert.equal(log.revision,start);
    log.redo();assert.equal(log.revision,merged);
    log.undo();log.record(step('other'));
    assert.notEqual(log.revision,merged);
    log.clear();assert.equal(log.revision,undefined);
});

test('copies editable drafts but never traverses, serializes or rounds raw samples',()=>{
    const log=plotHistory();
    const x=new Proxy([1,2],{get(a,k){
        if(k!=='length')throw Error('read sample '+String(k));
        return a.length;
    }});
    const y=new Float64Array([NaN,1e-240]),gaps=new Uint8Array([0,1]);
    const c={label:'old',x,y,gaps,strokeWidth:NaN},cache={...c,sourceIndex:4};
    const state={refs:[{lo:'1.000',hi:'',enabled:false}],axes:{x:{pending:{linear:'0.25'}}}};
    log.record({state,curves:[c],cached:[cache]});
    assert.equal(log.record({state,curves:[{...c}],cached:[{...cache}]}),false);
    state.refs[0].lo='2';c.label='new';cache.label='edited';state.axes.x.pending.linear='';
    log.record({state,curves:[c],cached:[cache]});
    const before=log.undo();
    assert.deepEqual(before.state.refs,[{lo:'1.000',hi:'',enabled:false}]);
    assert.equal(before.state.axes.x.pending.linear,'0.25');
    assert.equal(before.curves[0].x,x);
    assert.equal(before.curves[0].y,y);
    assert.equal(before.curves[0].gaps,gaps);
    assert.equal(before.cached[0].label,'old');
    assert.ok(Number.isNaN(before.curves[0].strokeWidth));
    before.curves[0].label='changed';before.state.refs.length=0;
    assert.equal(log.redo().curves[0].label,'new');
    const original=log.undo();
    assert.equal(original.curves[0].label,'old');
    assert.equal(original.state.refs.length,1);
});

test('coalesces typing only in the same focused field and leaves redo intact across redraws',()=>{
    const log=plotHistory();
    assert.equal(log.undo(),undefined);
    log.record(step(''));
    log.record(step('a'),'title',0);
    log.record(step('ab'),'title',650);
    log.record(step('ab'),'title',660);
    log.record(step('abc'),'title',900);
    log.record(step('abcd'),'title',1900);
    log.endGroup();
    log.record(step('abcde'),'title',1901);
    log.record(step('other'),'color',1902);
    for(const value of ['abcde','abcd','abc',''])assert.equal(log.undo().state.title,value);
    assert.equal(log.canUndo,false);
    assert.equal(log.canRedo,true);
    assert.equal(log.record(step('')),false);
    assert.equal(log.redo().state.title,'abc');
    log.record(step('branch'),'title',1903);
    assert.equal(log.redo(),undefined);
    assert.equal(log.undo().state.title,'abc');
    log.clear();
    assert.equal(log.canUndo||log.canRedo,false);
});

test('restores error-source identities for equal labels and cached columns',()=>{
    const id=new WeakMap(),y=new Float64Array([1,2]);
    const a={label:'same',y,errors:{y:{minus:y,plus:y}}},b={label:'same',y:y.slice()};
    id.set(a,1);id.set(b,2);
    const log=plotHistory({copyCurve:c=>{const d={...c};id.set(d,id.get(c));return d;}});
    log.record(step('t',[a,b],[b]));
    log.record(step('t',[{...a,errors:undefined}]));
    const restored=log.undo();
    assert.deepEqual(restored.curves.map(c=>id.get(c)),[1,2]);
    assert.equal(id.get(restored.cached[0]),2);
    assert.equal(restored.curves[0].errors.y.minus,y);
});

test('evicts old edits by count and by extra storage in both directions, counting shared views once',()=>{
    const log=plotHistory({limit:2,maxBytes:16});
    const data=new Float64Array([1,2]),c={x:data,y:data.subarray(1),radii:data};
    log.record(step('new'));
    log.record(step('import',[c],[c]));
    assert.equal(log.canUndo,true);
    log.record(step('edit',[c]));
    assert.equal(log.undo().state.title,'import');
    assert.equal(log.undo().state.title,'new');
    log.redo();log.redo();
    log.record(step('edit2',[c]));
    assert.equal(log.undo().state.title,'edit');
    assert.equal(log.undo().state.title,'import');
    assert.equal(log.canUndo,false);
    log.record(step('new bars',[{...c,errors:{x:{minus:[1,2],plus:[3,4]}}}]));
    assert.equal(log.canUndo,false);
    log.record(step('empty'));
    assert.equal(log.canUndo,false);
    log.record(step('still usable'));
    assert.equal(log.undo().state.title,'empty');
});
