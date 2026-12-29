import test from 'node:test';
import assert from 'node:assert/strict';
import {blankBoard,boardRangeEdits,plotPanel,composeBoard} from '../web/structure/figure-board.mjs';

const left={label:'Energy',unit:'eV',legendLabel:'E',x:[0,1,2,3],y:[-2,0,1,2]};
const right={label:'Temperature',unit:'K',yAxis:'right',x:[0,1,2,3],y:[100,140,180,200],
    errors:{y:{minus:[0,0,0,0],plus:[0,0,0,75]}}};
const make=(config={},extra={})=>plotPanel({
    title:'Run',xLabel:'Time (fs)',yLabel:'Energy (eV)',rLabel:'Temperature (K)',curves:[left,right],...extra
},config).panel;
const layout=(panels,settings={})=>({panels,settings:{...blankBoard().settings,...settings}});

test('fit selected panel by axis, preserve original samples and undo after reordering',()=>{
    const a=make({xmax:2,xstep:1,ymin:0,rmax:220,rReverse:true,rScale:'log10'});
    const b=make({xmax:1});
    const source=structuredClone([a,b]);
    const board=layout([a,b]),edits=boardRangeEdits(board);
    const original=composeBoard(board);
    assert.equal(edits.canUndo(),false);
    assert.deepEqual(original.positions[0].plot.clipping.axes,['x','y','r']);
    const x=edits.fit(0,['x']);
    assert.deepEqual(x.positions[0].plot.clipping.axes,['y','r']);
    assert.equal(x.positions[0].plot.clipping.bars,1);
    assert.equal(a.config.xstep,'');assert.equal(a.config.xmax,'');
    assert.equal(a.config.ymin,0);assert.equal(a.config.rmax,220);
    assert.deepEqual(b,source[1]);
    const rest=edits.fit(0,['r','y']);
    assert.equal(rest.positions[0].plot.clipping,undefined);
    assert.equal(rest.positions[1].plot.clipping.samples,4);
    assert.equal(a.config.rReverse,true);assert.equal(a.config.rScale,'log10');
    assert.deepEqual(a.model,source[0].model);
    board.panels.reverse();a.model.title='Keep this edit';
    assert.deepEqual(edits.undo().positions[1].plot.clipping,x.positions[0].plot.clipping);
    assert.equal(a.model.title,'Keep this edit');
    board.panels.reverse();a.model.title='Run';
    assert.equal(edits.undo().svg,original.svg);
    assert.equal(edits.canUndo(),false);assert.deepEqual(board.panels,source);
});

test('fit shared axes as a group, preserving independent axes and the other side of Y',()=>{
    const a=make({xmax:1,ymin:0,rmax:220});
    const b=make({xmax:2,ymax:1,rmax:240});
    const board=layout([a,b],{shareX:true,shareY:true});
    const before=composeBoard(board),edits=boardRangeEdits(board);
    assert.deepEqual(edits.sharedAxes(['x','r']),['x','r']);
    for(const {plot} of before.positions){
        assert.equal(plot.xmax,2);assert.equal(plot.clipping.samples,2);
        // The clipped point already counts once. Its error extends past
        // Right Y too, so fitting all affected axes must include both.
        assert.equal(plot.clipping.bars,0);
        assert.deepEqual(plot.clipping.axes,['x','r']);
    }
    const x=edits.fit(1,['x']);
    assert.equal(a.config.xmax,'');assert.equal(b.config.xmax,'');
    for(const {plot} of x.positions){
        assert.ok(plot.xmax>3);assert.equal(plot.clipping.bars,1);
        assert.deepEqual(plot.clipping.axes,['r']);
    }
    const all=edits.fit(0,['r']);
    assert.deepEqual(all.preflight,[]);
    assert.equal(a.config.rmax,'');assert.equal(b.config.rmax,'');
    assert.equal(a.config.ymin,0);assert.equal(b.config.ymax,1);
    assert.equal(all.positions[0].plot.rmax,all.positions[1].plot.rmax);
    assert.equal(all.svg,composeBoard(board).svg);
    assert.equal(edits.undo().svg,x.svg);
    assert.equal(edits.undo().svg,before.svg);
    board.settings.shareX=false;
    assert.deepEqual(edits.sharedAxes(['x','y']),['y']);
    edits.fit(0,['x']);assert.equal(b.config.xmax,2);
    assert.equal(board.settings.shareX,false);
});

test('fit recomputes path annotations and preflight after a common range has masked clipping',()=>{
    const path={axisAnnotations:{xTicks:[{value:0,label:'G'},{value:1,label:'K'},{value:3,label:'M'}]}};
    const a=make({xmax:1},path),b=make({xmax:4});
    const board=layout([a,b],{shareX:true}),edits=boardRangeEdits(board);
    assert.deepEqual(composeBoard(board).preflight,[]);
    assert.match(composeBoard(board).svg,/>M<\/text>/);
    board.settings.shareX=false;
    const narrow=composeBoard(board);
    assert.doesNotMatch(narrow.svg,/>M<\/text>/);
    assert.equal(narrow.positions[0].plot.clipping.samples,4);
    assert.match(edits.fit(0,['x']).svg,/>M<\/text>/);
    assert.equal(edits.undo().svg,narrow.svg);
});

test('invalid fits and invalid undo leave the last good configuration and undo state intact',()=>{
    const a=make({xmax:1},{axisAnnotations:{xTicks:[{value:0,label:'G'},{value:2.9999999,label:'L'},{value:3,label:'X'}]}});
    const board=layout([a]),edits=boardRangeEdits(board);
    const original=composeBoard(board);
    assert.throws(()=>edits.fit(0,['x']),/ticks/);
    assert.equal(composeBoard(board).svg,original.svg);
    assert.equal(edits.canUndo(),false);
    assert.throws(()=>edits.fit(0,['z']),/range/);
    assert.throws(()=>edits.fit(9,['x']),/range/);
    delete a.model.axisAnnotations;
    edits.fit(0,['x']);
    board.settings.width=9000;
    assert.throws(()=>edits.undo(),/dimensions/);
    assert.equal(edits.canUndo(),true);assert.equal(a.config.xmax,'');
    board.settings.width=1024;edits.undo();
    assert.equal(a.config.xmax,1);assert.equal(edits.canUndo(),false);
});

test('removing a fitted panel does not restore an unrelated replacement or lose older undo',()=>{
    const a=make({xmax:1}),b=make({xmax:2});
    const board=layout([a,b]),edits=boardRangeEdits(board);
    edits.fit(0,['x']);edits.fit(1,['x']);
    board.panels[1]=make();
    edits.undo();
    assert.equal(a.config.xmax,1);
    assert.equal(board.panels[1].config.xmax,'');
    assert.equal(edits.canUndo(),false);
    assert.equal(edits.undo(),undefined);
});
