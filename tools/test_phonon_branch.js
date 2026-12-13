'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const fx=require('./phonon-fixtures.cjs'),m={};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b);
before(async()=>{
    for(const file of ['phonon-branch','phonon-data','phonon-participation'])Object.assign(m,await import('../web/structure/'+file+'.mjs'));
});
function crossing(){
    const qs=[];
    for(let i=0;i<7;i++){
        const modes=Array.from({length:3},(_,j)=>{
            const vector=new Float64Array(6);
            const phase=i*(j+7),k=i>=4&&j<2?1-j:j;
            vector[2*k]=(i+1)*Math.cos(phase);vector[2*k+1]=(i+1)*Math.sin(phase);
            return {frequency:j===2?10:j===1?6.6-i:i,vector};
        });
        qs.push({x:i*.1,segment:1,q:[i/20,0,0],modes});
    }
    return {source:'phonopy',kind:'band',natom:1,vectors:true,qs,gaps:[],structure:{points:[{mass:12,element:'C'}]}};
}
test('Complex inner products are phase and norm invariant without taking real parts or plain dot products',()=>{
    close(m.overlapPower([1,0,0,1],[0,3,-3,0]),1);
    close(m.overlapPower([1,0,0,1],[0,1,1,0]),0);
    close(m.overlapPower([1,0,0,1],[0,1,0,0]),.5);
    for(const b of [[],[0,0],[1,NaN],[Infinity,1]])assert.throws(()=>m.overlapPower([1,0],b),{issue:'vector'});
});
test('An interior seed tracks eigenvector character through reordered modes in both directions',async()=>{
    const d=crossing(),a=await m.traceBranch(d,5,1),b=await m.traceBranch(d,1,0);
    assert.deepEqual(a.rows.map(r=>r.mi),[0,0,0,0,1,1,1]);
    assert.deepEqual(a.rows.map(r=>r.mi),b.rows.map(r=>r.mi));
    assert.equal(a.rows[1].edge.qi,2);assert.equal(a.rows[6].edge.qi,5);
    assert.equal(a.seed.edge,undefined);assert.equal(a.flagged,0);
    for(const r of a.rows){close(r.pr,1);close(r.axes[0],1);if(r.edge)close(r.edge.score,1);}
});
test('A degenerate crossing and a tied match give explicit and inherited flags without bridging segments',async()=>{
    const d=crossing(),tied=d.qs[3].modes;
    tied[0].vector=Float64Array.of(1,0,1,0,0,0);tied[1].vector=Float64Array.of(-1,0,1,0,0,0);
    tied[1].frequency=tied[0].frequency+.00011;
    const r=await m.traceBranch(d,0,0,{scale:.5});
    assert.deepEqual(r.rows[3].flags,['degenerate','low','tie','reverse']);
    close(r.rows[3].edge.score,.5);close(r.rows[3].edge.runner,.5);
    assert.ok(r.rows[4].flags.includes('from_degenerate'));assert.ok(r.rows[4].flags.includes('reverse'));
    assert.equal(r.rows[6].uncertain,true);assert.deepEqual(r.rows[6].flags,[]);
    const changed=await m.traceBranch(d,0,0,{cutoff:0,tolerance:0,margin:0});
    assert.deepEqual(changed.rows.map(v=>v.mi),r.rows.map(v=>v.mi));
    assert.deepEqual(changed.rows[3].flags,['tie','reverse']);
    d.gaps=[3];assert.deepEqual(m.segmentBounds(d,1),{first:0,last:2,segment:1});
    d.qs[5].x=d.qs[4].x;
    assert.deepEqual(m.segmentBounds(d,3),{first:3,last:4,segment:1});
    d.qs[6].segment=2;assert.throws(()=>m.segmentBounds(d,6),{issue:'branchShort'});
});
test('PR uses the primitive sites while a chosen group and its XYZ fractions are normalized to the whole cell',async()=>{
    const d=m.parsePhonopy(fx.data({turn:true}));
    const a=await m.traceBranch(d,25,0,{filter:'sites',atoms:'2,2'}),b=await m.traceBranch(d,25,0,{filter:'element',element:'He'});
    assert.equal(a.first,17);assert.equal(a.last,33);assert.equal(a.peak.qi,33);assert.equal(a.flagged,0);
    const c=await m.traceBranch(d,25,0,{basis:'eigen',filter:'sites',atoms:'1-2'});
    for(const [i,r] of a.rows.entries()){
        const exact=m.modeParticipation(d,r.qi,r.mi);
        close(r.share,exact.sites[1].weight);close(r.share,b.rows[i].share);close(r.pr,exact.pr);
        close(r.selectedAxes.reduce((x,y)=>x+y),r.share);close(r.axes.reduce((x,y)=>x+y),1);
        close(c.rows[i].share,1);
    }
    assert.notEqual(c.rows[0].pr,a.rows[0].pr);assert.deepEqual(c.rows.map(r=>r.mi),a.rows.map(r=>r.mi));
});
test('Unknown geometry still allows eigenvector power, while malformed paths and invalid filters fail',async()=>{
    const d=m.parsePhonopy(fx.data({points:false}));
    await assert.rejects(m.traceBranch(d,0,0),{issue:'noGeometry'});
    const a=await m.traceBranch(d,3,1,{basis:'eigen'});assert.ok(a.rows.some(r=>r.flags.includes('basis')));
    for(const opts of [{filter:'sites',atoms:'0,2'},{filter:'sites',atoms:'3'},{filter:'element',element:'C'}])
        await assert.rejects(m.traceBranch(d,0,0,{basis:'eigen',...opts}),{issue:'branchGroup'});
    for(const opts of [{cutoff:1.2},{tolerance:-1},{scale:0},{margin:NaN}])
        await assert.rejects(m.traceBranch(d,0,0,opts),{issue:'branchOptions'});
    for(const kind of ['mesh','qpoints','gamma'])await assert.rejects(m.traceBranch({...d,kind},1,0),{issue:'branchPath'});
    await assert.rejects(m.traceBranch({...d,vectors:false},1,0),{issue:'noVectors'});
    await assert.rejects(m.traceBranch(d,0,0,{},AbortSignal.abort()),{name:'AbortError'});
});
test('Branch export keeps the seed, search direction, reviewed candidate, gap units and one-based atom indices',async()=>{
    const d=m.parsePhonopy(fx.data({turn:true})),t=await m.traceBranch(d,22,1,{filter:'sites',atoms:'1,2',scale:2});
    const dat=m.branchDat(t,'sample\n#escaped');
    assert.match(dat,/Seed q 23 mode 2/);assert.match(dat,/# Sites 1,2/);assert.match(dat,/THz factor 2/);
    const rows=dat.trim().split('\n').filter(s=>!s.startsWith('#')).map(s=>s.split('\t'));
    assert.equal(rows.length,17);assert.ok(rows.every(r=>r.length===33));
    assert.ok(rows[5].slice(-5).every(v=>v==='NaN'));
    close(+rows[0][28],+rows[0][22]-rows[0][24]);
    assert.equal(+rows[0][29],+rows[0][21]);
    close(+rows[0][31],1);close(+rows[0][32],1);
    assert.equal(rows[0][20],'19');assert.equal(rows[5][22],'NaN');assert.equal(rows[5][27],'seed');
    close(+rows[5][7],2*d.qs[22].modes[1].frequency);
});
