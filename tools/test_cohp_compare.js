'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const fx=require('./spectra-fixtures.cjs'),m={};
before(async()=>{
    for(const name of ['cohp-data','cohp-group','cohp-compare','lattice-math'])Object.assign(m,await import('../web/structure/'+name+'.mjs'));
});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b);
const bounds={low:-2,high:0};
const fixture=async()=>{
    const data=await m.parseCohp(fx.cohp);
    const rows=m.combineCohp(m.parseIcohp(fx.list),data).items;
    return {data,rows};
};

const sets=[{ids:'11,20'},{ids:'17,20'}];
const lines=s=>s.trim().split('\n').filter(r=>!r.startsWith('#')).map(r=>r.split('\t'));
const reduce=(data,s,extra={})=>m.groupedBonds(data,s.rows,{...bounds,...extra,count:s.count,membership:s.membership});
const ids=rows=>rows.map(b=>b.id);
const index=rows=>new Map(rows.map(r=>[r.id,r]));

test('A/B filters intersect endpoint, pair, ID and half-open distance conditions',async()=>{
    const {rows}=await fixture(),filter=f=>ids(m.bondFilter(rows,f));
    assert.deepEqual(filter({max:3,atoms:'2',pair:rows[0].kind}),[11,17]);
    assert.deepEqual(filter({min:3,atoms:'1',rule:'both'}),[20]);
    assert.deepEqual(filter({atoms:'1',ids:'11,20',rule:'cross'}),[11]);
    assert.deepEqual(filter({atoms:'1-2',rule:'cross'}),[]);
    assert.deepEqual(filter({atoms:'1-2',rule:'both'}),[11,17,20]);
    assert.deepEqual(filter({pair:'unknown'}),[]);
    assert.throws(()=>filter({ids:'12'}),{problem:'cohpIds'});
    assert.throws(()=>filter({rule:'both'}),{problem:'cohpSiteRule'});
    assert.throws(()=>filter({max:1,min:1}),{problem:'limits'});
    assert.throws(()=>m.compareSelection(rows,[{atoms:'2'},{max:1}]),{problem:'cohpEmpty'});
    assert.throws(()=>m.compareSelection(rows.map(b=>({...b,shift:null})),sets),{problem:'noTranslation'});
});

test('Shared records are included in each group or explicitly excluded from both',async()=>{
    const {data,rows}=await fixture(),s=m.compareSelection(rows,sets);
    assert.equal(s.shared,1);assert.deepEqual(s.sizes,[2,2]);
    const r=await reduce(data,s);
    assert.deepEqual(r.entries.map(e=>e.mask),[1,2,3]);
    const [a,b,d]=m.compareValues(r);
    close(a.net,-1.071);close(b.net,-1.449);close(d.net,.378);close(a.positive,0);
    const perBond=m.compareValues(r,true,'independent');
    close(perBond[0].positive,.189/2);close(perBond[2].net,.189);
    close(perBond[2].anti,perBond[0].anti-perBond[1].anti);
    const exclusive=m.compareSelection(rows,sets,{exclusive:true});
    assert.deepEqual(exclusive.sizes,[1,1]);assert.deepEqual(ids(exclusive.rows),[11,17]);
    close(m.compareValues(await reduce(data,exclusive))[2].net,.378);
    assert.throws(()=>m.compareSelection(rows,[{},{ids:'20'}],{exclusive:true}),{problem:'cohpExclusive'});
    const all=await reduce(data,m.compareSelection(rows,[{},{}]));
    for(const key of ['raw','minus','integral'])assert.ok(m.contrastCurves(all,key)[2].every(x=>x===0));
    assert.equal(m.compareValues(all)[2].net,0);
});

test('Reverse aliases match across groups, with a single validated leader and auditable source matches',async()=>{
    const {data,rows}=await fixture(),last=rows.at(-1);
    rows.push({...last,shift:[-1,0,0],id:21,index:6});
    data.arrays.push({...structuredClone(data.arrays.find(a=>a.index===last.index)),index:6});
    const filters=[{ids:'11,20'},{ids:'17,21'}];
    const s=m.compareSelection(rows,filters),r=await reduce(data,s);
    assert.equal(s.shared,1);assert.equal(s.membership.get(21),3);
    assert.equal(r.size,3);assert.deepEqual(r.entries.at(-1).ids,[20,21]);
    assert.equal(m.compareSelection(rows,filters,{count:'records'}).shared,0);
    assert.deepEqual(ids(m.compareSelection(rows,filters,{exclusive:true}).rows),[11,17]);
    assert.deepEqual(lines(m.comparisonDat('members',r,s,data,[],false)).at(-1).slice(0,5),['21','B','A+B','20','0']);
    assert.throws(()=>m.bondPlan(s.rows,{...bounds,membership:s.original}),{problem:'cohpGroup'});
    data.arrays.at(-1).channels[1].y[0]+=.01;
    await assert.rejects(reduce(data,s,{spin:'up'}),{problem:'cohpRepeat'});
});

test('Streaming A/B use one pass and agree with independent reductions on every spin and normalization',async()=>{
    const {data,rows}=await fixture();
    const s=m.compareSelection(rows,[{max:2},{ids:'20'}]);
    const lazy=await m.parseCohp(fx.cohp,{only:[0]});let calls=0;
    lazy.groupColumns=batch=>{calls++;return m.parseCohp(gzipSync(fx.cohp),{batch});};
    for(const spin of ['up','down','sum']){
        const opt={spin,low:-1.28,high:1.33},r=await reduce(data,s,opt);
        assert.deepEqual(await reduce(lazy,s,opt),r);
        for(const [j,f] of s.filters.entries()){
            const solo=await m.groupedBonds(data,m.bondFilter(rows,f),opt);
            assert.deepEqual(r.pair[j].raw,solo.raw);assert.deepEqual(r.pair[j].integral,solo.integral);
            for(const key of ['total','independent'])for(const mean of [true,false])
                assert.deepEqual(m.compareValues(r,mean,key)[j],m.scaledAreas(solo[key],mean?solo.size:1));
            for(const key of ['raw','minus','integral'])for(const mean of [true,false]){
                const curves=m.contrastCurves(r,key,mean);
                for(let i=0;i<data.x.length;i++){
                    close(curves[j][i],(key==='integral'?solo.integral:solo.raw)[i]*(key==='minus'?-1:1)/(mean?solo.size:1));
                    close(curves[2][i],curves[0][i]-curves[1][i]);
                }
            }
        }
    }
    assert.equal(calls,3);
    rows[2].values[1]=-.9;
    await assert.rejects(reduce(lazy,s,{spin:'up'}),{problem:'fermiMismatch'});
});

test('Binning is based on individual signed areas and handles floating boundaries and singletons',async()=>{
    const {data,rows}=await fixture(),r=await m.groupedBonds(data,rows,bounds),byId=index(rows);
    const bins=m.bondBins(r,byId,{by:'length',width:1.5});
    assert.equal(bins.length,2);
    const [a,b]=bins;
    assert.equal(a.lo,1.5);assert.equal(b.lo,3);assert.equal(a.n,2);
    close(a.mean,-1.449);close(a.sd,.378/Math.sqrt(2));assert.equal(a.top.id,17);
    assert.equal(b.sd,null);assert.equal(b.anti,100);
    const [all]=m.bondBins(r,byId,{by:'element'});
    assert.equal(all.n,3);assert.equal(all.lo,null);close(all.length,2);close(all.positive,.189);
    close(all.anti,r.independent.anti);close(all.net,r.total.net);
    rows[0].length=.3;rows[1].length=.29999;rows[2].length=.310001;
    assert.deepEqual(m.bondBins(r,byId,{by:'both',width:.1}).map(x=>x.n),[1,2]);
    assert.throws(()=>m.bondBins(r,byId,{width:0}),{problem:'cohpBin'});
    assert.throws(()=>m.bondBins(r,new Map()),{problem:'cohpGroup'});
});

test('DAT distinguishes group sum, per-bond mean, difference, source cumulative and bin statistics',async()=>{
    const {data,rows}=await fixture(),s=m.compareSelection(rows,sets,{count:'records'}),r=await reduce(data,s);
    const dat=type=>m.comparisonDat(type,r,s,data,['synthetic'],true);
    const full=dat('summary'),summary=lines(full);
    assert.equal(summary.length,12);assert.match(full,/A = 2, B = 2/);assert.match(full,/Shared before exclusion = 1/);
    assert.ok(summary.every(a=>a.length===8));close(+summary[2][6],.378);close(+summary[5][6],.189);
    const spectra=lines(dat('curves'));
    assert.equal(spectra.length,data.x.length);assert.ok(spectra.every(a=>a.length===7));
    close(+spectra[2][4],(-2+.3)/2);close(+spectra[2][6],.3);
    assert.deepEqual(lines(dat('members')).map(v=>v[2]),['A','B','A+B']);
    const settings={by:'both',width:.25},bins=m.bondBins(r,index(rows),settings);
    assert.equal(bins.length,4);
    const out=lines(m.binsDat(bins,r,settings,[],s));
    assert.ok(out.every(a=>a.length===13&&a[10]==='NaN'));
    assert.deepEqual(out.map(v=>v[0]),['A','B','A','B']);
});

test('Zero raw areas have no antibonding share or share difference',async()=>{
    const {data,rows}=await fixture();
    for(const c of data.arrays[rows[2].index].channels)c.y.fill(0);
    const s=m.compareSelection(rows,[{max:3},{min:3}]),r=await reduce(data,s);
    const [a,b,d]=m.compareValues(r);
    assert.equal(a.anti,0);assert.equal(b.anti,null);assert.equal(d.anti,null);
    assert.equal(m.bondBins(r,index(rows),{by:'element'})[1].anti,null);
});

test('Pair-aligned bins preserve missing sides, distinguish unobserved and zero, and subtract the per-bond means',async()=>{
    const {data,rows}=await fixture();
    const s=m.compareSelection(rows,[{},{ids:'11'}]),r=await reduce(data,s);
    const opt={by:'length',width:1.5};
    const aligned=m.alignedBins(m.bondBins(r,index(rows),opt));
    assert.equal(aligned.length,2);
    const [a,b]=aligned;
    close(a.mean,-.189);close(a.net,-1.638);close(a.anti,0);
    assert.equal(b.lo,3);assert.equal(b.B,undefined);assert.equal(b.mean,null);assert.equal(b.anti,null);
    const dat=lines(m.alignedDat(aligned,r,opt,[],s));
    assert.ok(dat.every(c=>c.length===16));assert.equal(dat[0][13],'0');assert.equal(dat[1][13],'NaN');
    assert.equal(dat[1][4],'NaN');assert.equal(dat[1][15],'NaN');close(+dat[0][10],-.189);
    const solo=await m.groupedBonds(data,rows,bounds);
    assert.throws(()=>m.alignedBins(m.bondBins(solo,index(rows),opt)),{problem:'cohpGroup'});
});

test('Picking sites toggles a canonical range without altering invalid input or exceeding the editor limit',()=>{
    assert.equal(m.toggleSite('4,1-2,4',2,4),'1-4');
    assert.equal(m.toggleSite('1-4',1,4),'1,3-4');
    assert.equal(m.toggleSite('2',1,4),'');
    assert.equal(m.toggleSite('',0,4),'1');
    assert.throws(()=>m.toggleSite('1,3',4,6,4),{problem:'cohpSiteLimit'});
    assert.throws(()=>m.toggleSite('1-',1,3),{problem:'sites'});
    assert.throws(()=>m.toggleSite('1',3,3),{problem:'sites'});
});
