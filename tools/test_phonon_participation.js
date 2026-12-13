'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const f=require('./phonon-fixtures.cjs'),m={};
const close=(a,b,eps=1e-11)=>assert.ok(Math.abs(a-b)<eps,a+' ≠ '+b);
before(async()=>{
    for(const file of ['phonon-data','phonon-participation'])Object.assign(m,await import('../web/structure/'+file+'.mjs'));
});
test('Motion and dynamical PR use mass exactly once for both VASP tables and Phonopy',()=>{
    const d=m.parsePhonopy(f.data());
    for(const data of [d,m.parseVaspPhonon(f.outcar()),m.parseVaspPhonon(f.outcar(true))]){
        const x=m.modeParticipation(data,0,0);
        close(x.pr,1/(2*.68));close(x.ipr,.68);close(x.effective,1/.68);close(x.peak,.8);
        close(x.sites.reduce((s,v)=>s+v.iprShare,0),x.ipr);
        close(x.elements[0].weight,.8);close(x.elements[1].weight,.2);
        close(m.modeParticipation(data,0,0,{basis:'eigen'}).pr,1);
        const power=m.qParticipation(data,0,'motion');
        for(const a of power)close(a.pr,x.pr);
    }
    const x=m.modeParticipation(d,2,4);
    close(x.axes[1],1);close(x.peak,.8);close(x.pr,1/(2*.68));
    d.structure.points[1].element='H';
    const a=m.modeParticipation(d,2,4);assert.equal(a.elements.length,1);close(a.elements[0].weight,1);
});
test('Collapsed subspaces do not depend on complex unitary rotation of equal-frequency modes',()=>{
    const d=m.parsePhonopy(f.data()),modes=d.qs[0].modes;
    const a=modes[1],b=modes[2];a.frequency=b.frequency=1;
    for(const theta of [0,.2,1.7,Math.PI/4]){
        a.vector.fill(0);b.vector.fill(0);
        a.vector[0]=b.vector[8]=Math.cos(theta);
        a.vector[9]=b.vector[1]=Math.sin(theta);
        const result=m.modeParticipation(d,0,1,{tolerance:1e-6});
        assert.deepEqual(result.indices,[1,2]);
        close(result.sites[0].weight,.8);close(result.axes[1],.2);
        close(m.modeParticipation(d,0,2,{tolerance:0,basis:'eigen'}).pr,1);
        const single=m.modeParticipation(d,0,1,{basis:'eigen'});
        close(single.sites[0].weight,Math.cos(theta)**2);
    }
    b.vector.set(a.vector);
    assert.throws(()=>m.modeParticipation(d,0,1,{tolerance:0}),{issue:'nonorthogonal'});
});
test('Grouped VASP motion undoes SQRT(mass) normalization before forming a projector',()=>{
    const d=m.parseVaspPhonon(f.outcar(true));
    d.qs[0].modes[1].frequency=d.qs[0].modes[0].frequency;
    d.qs[0].modes[1].vector[6]=-.5;
    const x=m.modeParticipation(d,0,0,{tolerance:1e-4});
    close(x.peak,.8);close(x.pr,1/1.36);
    delete d.structure;
    assert.throws(()=>m.modeParticipation(d,0,0,{tolerance:1e-4}),{issue:'mass'});
    close(m.modeParticipation(d,0,0).peak,.8);
});
test('Frequency groups cannot chain adjacent close values, cross q, or ignore source scaling',()=>{
    const q={modes:[100.18,100,100.09].map(frequency=>({frequency}))};
    assert.deepEqual(m.modeGroup(q,1,.1),[1,2]);
    assert.deepEqual(m.modeGroup(q,2,.1),[1,2]);assert.deepEqual(m.modeGroup(q,0,.1),[0]);
    assert.deepEqual(m.modeGroup(q,0,.1,.5),[0,1,2]);
    assert.throws(()=>m.modeGroup(q,0,NaN),{issue:'degenerate'});
});
test('No invented masses or elements, and no participation without an eigenvector',()=>{
    const d=m.parsePhonopy(f.data({points:false}));
    assert.throws(()=>m.modeParticipation(d,0,0),{issue:'noGeometry'});
    const lone=m.modeParticipation(d,0,0,{basis:'eigen'});
    assert.deepEqual(lone.elements,[]);
    assert.throws(()=>m.contributionsDat(d,lone,true),{issue:'noGeometry'});
    d.qs[0].modes[0].vector.fill(0);
    assert.throws(()=>m.modeParticipation(d,0,0,{basis:'eigen'}),{issue:'vector'});
    assert.throws(()=>m.modeParticipation(m.parsePhonopy(f.data({vectors:false})),0,0),{issue:'noVectors'});
});
test('Individual, grouped, site and element exports retain provenance and never count replicas',async()=>{
    const d=m.parsePhonopy(f.data()),x=m.modeParticipation(d,0,1,{tolerance:.0001});
    const before=m.contributionsDat(d,x);m.makePhononMode(d,0,1,[2,2,2]);
    assert.equal(m.contributionsDat(d,x),before);assert.match(before,/Subspace weights/);
    assert.match(m.contributionsDat(d,x,true),/He\t1\t0\.2/);
    const rows=(await m.participationDat(d,'eigen',.5)).split('\n').filter(r=>/^\d/.test(r));
    assert.equal(rows.length,306);
    close(+rows[0].split('\t')[8],d.qs[0].modes[0].frequency/2);
    const stop=new AbortController();stop.abort();
    await assert.rejects(m.participationDat(d,'motion',1,stop.signal),{name:'AbortError'});
});
test('Large subspaces keep every frequency and index in the DAT header',()=>{
    const n=16,modes=Array.from({length:3*n},(_,i)=>{
        const vector=new Float64Array(6*n);vector[2*i]=1;
        return {frequency:1.234567891234567+i*1e-8,vector};
    });
    const data={natom:n,vectors:true,source:'phonopy',kind:'mesh',qs:[{q:[0,0,0],modes}]};
    const result=m.modeParticipation(data,0,1,{basis:'eigen',tolerance:.001});
    const content=m.contributionsDat(data,result).split('\n');
    const header=prefix=>content.filter(s=>s.startsWith(prefix)).flatMap(s=>s.slice(prefix.length).split(',').map(Number));
    assert.deepEqual(header('# Group modes '),modes.map((_,i)=>i+1));
    assert.deepEqual(header('# Frequencies (THz) '),modes.map(m=>m.frequency));
    close(result.pr,1);
});
