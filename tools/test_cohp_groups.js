'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const fx=require('./spectra-fixtures.cjs'),m={};
before(async()=>{
    for(const name of ['cohp-data','cohp-group','lattice-math'])Object.assign(m,await import('../web/structure/'+name+'.mjs'));
});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b);
const bounds={low:-2,high:0};
const fixture=async()=>{
    const data=await m.parseCohp(fx.cohp);
    const rows=m.combineCohp(m.parseIcohp(fx.list),data).items;
    return {data,rows};
};

test('per-bond and combined areas retain tiny opposite lobes and the original aggregation order',()=>{
    for(const magnitude of [1e-210,1e-18,1,1e200]){
        const members=[1,2].map(id=>({id,index:id,first:id}));
        const reduce=m.bondReducer({members,spin:'up',low:-.5,high:.5,count:'all'},1,2);
        for(const [index,x] of [-1,1].entries()){
            reduce.buffer.set([x*magnitude,0,-x*magnitude,0]);
            reduce.push(index,x);
        }
        const pair=reduce.finish([-1,1]);
        for(const c of pair.entries){
            close(c.positive/magnitude,.125);close(c.negative/magnitude,-.125);
        }
        close(pair.independent.positive/magnitude,.25);close(pair.independent.negative/magnitude,-.25);
        assert.equal(pair.total.positive,0);assert.equal(pair.total.negative,0);
        const single=m.windowIntegral([-1,1],[-magnitude,magnitude],-.5,.5);
        close(single.positive/magnitude,.125);close(single.negative/magnitude,-.125);
        close(single.m1/magnitude,1/12);assert.equal(single.center,null);
    }
    const narrow=m.windowIntegral([0,1],[1e20,-1],0,1);
    close(narrow.negative/1e-20,-.5);
    const reverse=m.windowIntegral([0,1],[-1,1e20],0,1);
    close(reverse.negative/1e-20,-.5);
});
test('Group statistics cover all total columns without including orbitals, the average, or zero-energy tails',async()=>{
    const {data,rows}=await fixture(),a=await m.groupedBonds(data,rows,bounds);
    close(a.total.net,-2.709);close(a.total.positive,0);close(a.total.anti,0);
    close(a.independent.net,a.total.net);close(a.independent.positive,.189);
    close(a.independent.anti,100*.189/(2.898+.189));
    assert.equal(a.size,3);close(a.integral[2],-4.3);
    assert.equal(m.groupOrder(a.entries,'positive')[0].id,20);
    assert.equal(m.groupOrder(a.entries,'net')[0].id,17);
    const pair=await m.groupedBonds(data,m.filterCohp(rows,{max:2}),bounds);
    assert.equal(pair.size,2);close(pair.independent.positive,0);close(pair.integral[2],-4.6);
});
test('Spin choices, interior sign crossings and partial intervals agree with independent integration on irregular grids',async()=>{
    const {data,rows}=await fixture();
    data.x=Float64Array.of(-4,-1,-.8,.22,2);
    const settings={low:-1.97,high:.125};
    for(const spin of ['up','down','sum']){
        const a=await m.groupedBonds(data,rows,{...settings,spin});
        for(const [j,b] of rows.entries()){
            const [{y}]=m.cohpSeries(data,b.index,{spin,quantity:'raw'});
            const part=m.windowIntegral(data.x,y,settings.low,settings.high);
            close(a.entries[j].negative,part.negative);close(a.entries[j].positive,part.positive);
        }
        close(a.independent.net,a.total.net);
    }
});
test('Reverse translations must match in each spin and in both COHP and ICOHP before counting as one',async()=>{
    const {data,rows}=await fixture();
    const a=rows.at(-1);
    rows.push({...a,shift:[-1,0,0],id:21,index:6});
    const original=data.arrays.find(o=>o.index===a.index);
    data.arrays.push({...structuredClone(original),index:6});
    const r=await m.groupedBonds(data,rows,bounds);
    assert.deepEqual(r.entries.at(-1).ids,[20,21]);assert.equal(r.size,3);assert.equal(r.records,4);
    close(r.integral[2],-4.3);
    const explicit=await m.groupedBonds(data,rows,{...bounds,count:'records'});
    close(explicit.integral[2],-4);assert.equal(explicit.size,4);
    data.arrays.at(-1).channels[1].integral[4]+=.01;
    await assert.rejects(m.groupedBonds(data,rows,{...bounds,spin:'up'}),{problem:'cohpRepeat'});
    data.arrays.at(-1).channels[1].integral[4]-=.01;
    data.arrays.at(-1).channels[0].y[0]+=.01;data.arrays.at(-1).channels[1].y[0]-=.01;
    await assert.rejects(m.groupedBonds(data,rows,bounds),{problem:'cohpRepeat'});
});
test('Immutable compressed snapshots can be reduced in one streaming pass, identical to dense data',async()=>{
    const {data,rows}=await fixture();
    const lite=await m.parseCohp(fx.cohp,{only:[0]});let calls=0;
    lite.groupColumns=batch=>{calls++;return m.parseCohp(gzipSync(fx.cohp),{batch});};
    for(const spin of ['up','down','sum']){
        const options={low:-1.2,high:1.3,spin};
        const expected=await m.groupedBonds(data,rows,options);
        assert.deepEqual(await m.groupedBonds(lite,rows,options),expected);
    }
    assert.equal(calls,3);assert.equal(lite.arrays.length,1);
    rows[2].values[0]=-.9;
    await assert.rejects(m.groupedBonds(lite,rows,bounds),{problem:'fermiMismatch'});
});
test('No percentages from a flat zero curve, no shift guessing, no invented endpoint at EF',async()=>{
    const {data,rows}=await fixture();
    for(const c of data.arrays[1].channels)c.y.fill(0);
    const r=await m.groupedBonds(data,rows,bounds);
    assert.equal(r.entries[0].anti,null);
    assert.equal(m.groupOrder(r.entries,'share').at(-1).id,11);
    const unmapped=rows.map(b=>({...b,shift:null,multiplicity:8}));
    await assert.rejects(m.groupedBonds(data,unmapped,bounds),{problem:'noTranslation'});
    assert.equal((await m.groupedBonds(data,unmapped,{...bounds,count:'records'})).size,3);
    for(const options of [{low:0,high:0},{low:-8,high:-1},{low:NaN,high:0}])
        await assert.rejects(m.groupedBonds(data,rows,options),{problem:'limits'});
    await assert.rejects(m.groupedBonds(data,[rows[0],rows[0]],bounds),{problem:'cohpGroup'});
    await assert.rejects(m.groupedBonds(data,rows,bounds,{signal:AbortSignal.abort()}),{name:'AbortError'});
});
test('Cumulative integrals and window integrals have distinct, reproducible DAT formats',async()=>{
    const {data,rows}=await fixture(),a=await m.groupedBonds(data,rows,bounds);
    const rank=m.groupDat('ranking',a,data,rows,[],true,'positive');
    assert.match(rank,/\n1\t20\t1\t1\tN\tN\t1\t0\t0\t3/);
    const lines=s=>s.trim().split('\n').filter(r=>!r.startsWith('#')).map(r=>r.split('\t'));
    const summary=lines(m.groupDat('summary',a,data,rows,[]));
    assert.equal(summary.length,4);close(+summary[0][4],-2.709);close(+summary[1][4],-2.709/3);
    const curve=lines(m.groupDat('spectra',a,data,rows,[],true));
    close(+curve[2][3],-4.3/3);
    assert.equal(+curve[2][2],-curve[2][1]);
});
test('Deferred total columns still check both ICOHP channels at EF even when projecting an orbital',async()=>{
    const lazy=await m.parseCohp(fx.cohp,{only:[2]});
    assert.deepEqual(lazy.arrays.map(a=>a.index),[2]);
    const paired=m.combineCohp(m.parseIcohp(fx.list),lazy);
    assert.equal(paired.compared,6);
    const extracted=m.combineCohp(undefined,lazy);
    assert.deepEqual(extracted.items.map(b=>b.values),[[-1.1,-.9],[-1.4,-1.2],[.1,.2]]);
    assert.throws(()=>m.combineCohp(m.parseIcohp(fx.list.replace('-1.4 -1.2','-1.4 -1.3')),lazy),{problem:'fermiMismatch'});
    const noZero=await m.parseCohp(fx.cohp.replace('\n0 ','\n0.01 '),{only:[2]});
    assert.ok(m.combineCohp(undefined,noZero).items.every(b=>b.ico===undefined));
});
test('A vanishing combined signal does not produce percentages from roundoff',async()=>{
    const {data,rows}=await fixture();
    for(const [i,row] of rows.entries()){
        const [up,down]=data.arrays[row.index].channels;
        up.y.fill([.1,.2,-.3][i]);down.y.fill(0);
    }
    const stats=await m.groupedBonds(data,rows,bounds);
    assert.equal(stats.total.anti,null);close(stats.total.net,0);
    close(stats.independent.anti,50);
    assert.match(m.groupDat('spectra',stats,data,rows,[]),/# Record IDs 11,17,20/);
});
