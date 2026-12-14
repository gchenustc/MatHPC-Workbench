'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');

test('restarted event clocks keep plot picks, XYZ samples and DAT in the same source segment', async () => {
    const {trajectoryEvents,trajectorySegments,nearestEventRow,eventStructureRows,trajectoryEventDat} =
        await import('../web/structure/trajectory-events.mjs');
    const read = async i => ({time:i%3,step:i%3,units:'angstrom',explicitIds:true,atoms:[
        {id:1,element:'Li',position:[0,0,0]}, {id:2,element:'O',position:[i%3===0 ? .8 : 2,0,0]}
    ]});
    const options = {kind:'distance',ids:['1','2'],start:0,end:5,clock:'cp2k',near:1.2,far:1.8,dwell:0};
    const result = await trajectoryEvents(read,options);
    const [a,b] = trajectorySegments(result);
    assert.deepEqual(result.events.map(e=>e.start.index),[1,4]);
    assert.equal(nearestEventRow(a.rows,1).index,1);
    assert.equal(nearestEventRow(b.rows,1).index,4);
    assert.equal(nearestEventRow(b.rows,-10).index,3);
    assert.equal(nearestEventRow(b.rows,10).index,5);
    assert.deepEqual(eventStructureRows(b,b.events[0]).map(r=>r.index),[3,4,5]);
    const lines = trajectoryEventDat({...result,...b}).trim().split('\n').slice(2).map(s=>s.split('\t'));
    assert.deepEqual(lines.map(row=>[row[0],row[1],row[2],row.at(-1)]),
        [['4','0','0','2'],['5','1','1','2'],['6','2','2','2']]);
    assert.equal(lines[1][7],'5');
    assert.equal(trajectorySegments(await trajectoryEvents(read,{...options,clock:'frame'})).length,2);
    const equalTimes = await trajectoryEvents(async i=>({...await read(i),step:i,time:Math.min(i,2)}),{...options,end:3});
    assert.deepEqual(trajectorySegments(equalTimes).map(s=>s.rows.length),[3,1]);
    assert.deepEqual(eventStructureRows(trajectorySegments(equalTimes)[0],equalTimes.events[0]).map(r=>r.index),[0,1,2]);
});

test('MSD recommendation does not borrow a linear window from another curve', async () => {
    const {fitDiffusion,suggestDiffusionRange,fitRecommendedDiffusion,msdData} = await import('../web/structure/msd.mjs');
    const times = Array.from({length:51},(_,i)=>i);
    const channel = (key,fn) => ({key,label:key,direction:'total',values:times.map(fn)});
    const straight = channel('Li:total',i=>6*i);
    const plateau = channel('O:total',i=>Math.min(i,3));
    const ballistic = channel('H:total',i=>i*i);
    const result = {times,channels:[straight,plateau,ballistic],unit:'Å²',timeUnit:'fs',dt:1,withSteps:true,
        start:0,end:50,positions:'raw',averageOrigins:true};
    const selected = new Set(result.channels.map(c=>c.key));
    assert.equal(suggestDiffusionRange(result,selected),null);
    assert.equal(suggestDiffusionRange({...result,channels:result.channels.slice().reverse()},selected),null);
    const auto = fitRecommendedDiffusion(result,selected);
    assert.deepEqual(auto.fits.map(r=>[r.key,r.review]),[['Li:total',false]]);
    assert.ok(Math.abs(auto.fits[0].diffusion-1)<1e-12);
    assert.deepEqual(auto.skipped.map(r=>r.key),['O:total','H:total']);
    assert.deepEqual(auto.fits[0].origins,[51-auto.fits[0].end,51-auto.fits[0].start]);
    const dat = msdData(result,selected,auto);
    assert.match(dat,/# Li:total D=.+window=.* fs; .*points; origins=/);
    assert.match(dat,/# O:total not fitted: no-linear-window/);
    assert.doesNotMatch(dat,/# (O|H):total D=/);
    const manual = fitDiffusion(result,selected,10,30);
    assert.deepEqual(manual.fits.map(r=>r.review),[false,true,true]);
    assert.deepEqual(fitDiffusion(result,selected,0,50).fits.map(r=>r.review),[false,true,true]);
    assert.match(msdData(result,selected,manual),/review: weak or non-diffusive fit/);
    const short=fitRecommendedDiffusion({...result,times:times.slice(0,8)},selected);
    assert.equal(short.fits.length,0);
    assert.ok(short.skipped.every(row=>row.reason==='short'));
    const piecewise=channel('O:total',i=>Math.min(i,24));
    const separate=fitRecommendedDiffusion({...result,channels:[straight,piecewise]},selected);
    assert.equal(separate.fits.length,2);
    assert.ok(separate.fits[1].end<separate.fits[0].end);
});

test('preview of the near-degenerate runner-up preserves the tracked branch and DAT', async () => {
    const {traceBranch,branchAlternative,branchDat} = await import('../web/structure/phonon-branch.mjs');
    const mode = (frequency,x,y,z) => ({frequency,vector:[x,0,y,0,z,0]});
    const data={source:'phonopy',kind:'band',natom:1,vectors:true,structure:{points:[{mass:12,element:'C'}]},
        gaps:[],qs:[{x:0,q:[0,0,0],segment:1,modes:[mode(1,1,0,0),mode(2,0,1,0),mode(3,0,0,1)]},
            {x:.1,q:[.1,0,0],segment:1,modes:[mode(2,1,1,0),mode(2.00001,-1,1,0),mode(3,0,0,1)]}]};
    const result = await traceBranch(data,0,0,{scale:2});
    const original = branchDat(result,'test.yaml');
    assert.equal(branchAlternative(data,result,result.seed),null);
    assert.ok(result.rows[1].flags.includes('tie'));
    assert.ok(result.rows[1].flags.includes('degenerate'));
    const other = branchAlternative(data,result,result.rows[1]);
    assert.deepEqual([other.qi,other.mi,other.thz,other.score,other.pr],[1,1,4.00002,.5,1]);
    assert.equal(result.rows[1].mi,0);
    assert.equal(branchDat(result,'test.yaml'),original);
});
