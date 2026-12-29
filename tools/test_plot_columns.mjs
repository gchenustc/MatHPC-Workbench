import test from 'node:test';
import assert from 'node:assert/strict';
import {projectColumnChoices} from '../web/structure/plot-column-controls.mjs';
import {plotTableCurves,readPlotTable} from '../web/structure/plot-data.mjs';

const table=readPlotTable('Time,A,B,C\n1,10,20,30\n2,11,21,31\n3,12,22,32','series.csv');
function state(indices,selected=indices){
    return indices.map(sourceIndex=>({sourceIndex,visible:selected.includes(sourceIndex)}));
}
function step(curves,from,to,previous){
    const {requested,visible,swap,replaced}=projectColumnChoices(curves,from,to,previous);
    const projected=plotTableCurves(table,{xIndex:to}).map(c=>({...c,visible:!!visible.get(c.sourceIndex)}));
    const shown=projected.map(c=>[c.sourceIndex,c.visible]);
    const drawn=projected.filter(c=>c.visible);
    return {curves:projected,saved:JSON.parse(JSON.stringify({requested,shown})),swap,replaced,
        ids:drawn.map(c=>c.sourceIndex),values:drawn.map(c=>c.y[0])};
}

test('single Y parks while it is X and returns with its own samples after an unrelated X',()=>{
    const first=step(state([1,2,3],[1]),0,1);
    assert.equal(first.swap,true);assert.equal(first.replaced,true);assert.deepEqual(first.ids,[0]);
    const rows=step(first.curves,1,1,first.saved);
    assert.equal(rows.swap,false);assert.equal(rows.replaced,false);assert.deepEqual(rows.ids,[0]);
    const second=step(rows.curves,1,2,rows.saved);
    assert.deepEqual(second.ids,[1]);assert.equal(second.replaced,true);assert.deepEqual(second.values,[10]);
    assert.deepEqual(step(second.curves,2,0,second.saved).ids,[1]);
});

test('all nonempty Y subsets survive chained X changes, preserving blanks and source order',()=>{
    for(let mask=1;mask<8;mask++){
        const wanted=[1,2,3].filter(id=>mask&(1<<(id-1)));
        for(let a=1;a<=3;a++)for(let b=1;b<=3;b++){
            const first=step(state([1,2,3],wanted),0,a);
            const second=step(first.curves,a,b,first.saved);
            const back=step(second.curves,b,0,second.saved);
            assert.deepEqual(back.ids,wanted);
            assert.deepEqual(back.values,wanted.map(id=>id*10));
            assert.deepEqual(second.ids,wanted.length===1&&wanted[0]===b?[a===b?0:a]:wanted.filter(i=>i!==b));
        }
    }
});

test('manual edits to the displayed Y selection take priority over parked choices',()=>{
    const first=step(state([1,2,3],[1,2]),0,1);
    first.curves[1].visible=false;
    first.curves[2].visible=true;
    const back=step(first.curves,1,0,first.saved);
    assert.deepEqual(back.ids,[3]);assert.deepEqual(back.values,[30]);
    assert.deepEqual(step(state([0,2,3],[]),1,0,first.saved).ids,[]);
});

test('wide tables do not gain a hidden extra column or lose the last editable row',()=>{
    const desired=Array.from({length:24},(_,i)=>i*2+3);
    const first=projectColumnChoices(state(desired),4,7);
    assert.equal(first.visible.size,23);assert.equal(first.visible.has(4),false);
    const back=projectColumnChoices(state([...first.visible.keys()]),7,4,
        {requested:first.requested,shown:[...first.visible]});
    assert.deepEqual([...back.visible.keys()],desired);
    const hidden=projectColumnChoices(state([7],[]),4,7);
    assert.deepEqual([...hidden.visible],[[4,false]]);
    assert.equal(hidden.swap,false);
    assert.deepEqual([...projectColumnChoices(state([7]),4,7).visible],[[4,true]]);
});
