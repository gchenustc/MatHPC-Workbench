'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

let enumerateDefects,defectFrame,packDefects,run,parseStructure;
test.before(async()=>{
    ({enumerateDefects,defectFrame,packDefects}=await import('../web/structure/defect-enumeration.mjs'));
    ({standardizeCrystal:run}=await import('../web/structure/standardize.mjs'));
    ({parseStructure}=await import('../web/structure/index.mjs'));
});
const sample=()=>parseStructure([
    'cubic test crystal','1','4 0 0','0 4 0','0 0 4','Sr Ti O','1 1 3',
    'Direct','0 0 0','.5 .5 .5','.5 .5 0','.5 0 .5','0 .5 .5',''
].join('\n'),'poscar').getFrame(0);
const vacancy={kind:'vacancy',host:'O',tolerance:.001};
const substitution={kind:'substitution',host:'O',dopant:'N',tolerance:.001};

function inspect(bytes) {
    const zip=Buffer.from(bytes), files=new Map();
    let i=0;
    while (zip.readUInt32LE(i)===0x04034b50) {
        const nameStart=i+30,nameEnd=nameStart+zip.readUInt16LE(i+26);
        const data=nameEnd+zip.readUInt16LE(i+28),end=data+zip.readUInt32LE(i+18);
        files.set(zip.toString('utf8',nameStart,nameEnd),zip.toString('utf8',data,end));
        i=end;
    }
    assert.equal(zip.readUInt32LE(i),0x02014b50);
    return {files,manifest:JSON.parse(files.get('manifest.json'))};
}

test('real symmetry in the original cubic cell: one oxygen vacancy orbit, retained IDs, no mutation',async()=>{
    const source=sample();
    source.atoms[0].movable=[false,false,false];
    source.atoms[2].id=31;
    const snapshot=structuredClone(source);
    const result=await enumerateDefects(source,vacancy,{run});
    assert.equal(result.symmetry.number,221);
    assert.equal(result.hostCount,3);
    assert.equal(result.candidates.length,1);
    assert.deepEqual(result.candidates[0].indices,[2,3,4]);
    const model=defectFrame(result,0);
    assert.deepEqual(model.atoms.map(a=>a.id),[1,2,4,5]);
    assert.deepEqual(model.atoms[0].movable,[false,false,false]);
    model.atoms[0].movable[0]=true;
    model.atoms[0].position[1]=3.1;
    assert.deepEqual(source,snapshot);
    const {name,bytes}=await packDefects(result,[0],{format:'poscar',constraintBasis:'lattice'});
    assert.equal(name,'O-vacancy-defects.zip');
    const {files,manifest}=inspect(bytes);
    assert.deepEqual([...files.keys()],['00001/POSCAR','manifest.json']);
    assert.deepEqual(manifest.models[0].equivalentIds,[31,4,5]);
    assert.deepEqual(manifest.models[0].outputAtomIds,[1,2,4,5]);
    const roundTrip=parseStructure(files.get('00001/POSCAR'),'poscar').getFrame(0);
    assert.deepEqual(roundTrip.atoms.map(a=>a.element),['Sr','Ti','O','O']);
    assert.deepEqual(roundTrip.atoms[0].movable,[false,false,false]);

    const distorted=sample();
    distorted.atoms[4].position[0]=.4;
    const split=await enumerateDefects(distorted,vacancy,{run});
    assert.equal(split.conservative,false);
    assert.deepEqual(split.candidates.map(c=>c.indices),[[2,3],[4]]);
    const batch=inspect((await packDefects(split,[0,1],{format:'poscar'})).bytes);
    assert.deepEqual(batch.manifest.models.map(m=>m.multiplicity),[2,1]);
    assert.deepEqual(batch.manifest.models.map(m=>m.outputAtomIds),[[1,2,4,5],[1,2,3,4]]);
});

test('replacement preserves ID and mask but not stale site chemistry, force or calculation metadata',async()=>{
    const source=sample();
    Object.assign(source,{energy:3,step:812,forceUnit:'eV/Å',symmetry:{number:221}});
    for (const a of source.atoms) Object.assign(a,{mass:1,type:1,charge:0,moment:.5,force:[0,0,0],movable:[true,true,true]});
    source.atoms[2].id='9007199254740993';
    const result=await enumerateDefects(source,substitution,{run});
    const model=defectFrame(result,0);
    assert.equal(model.atoms[2].id,'9007199254740993');
    assert.equal(model.atoms[2].element,'N');
    assert.deepEqual(model.atoms[2].movable,[true,true,true]);
    for (const key of ['charge','mass','type','moment','force']) assert.equal(model.atoms[2][key],undefined);
    for (const key of ['energy','step','forceUnit','symmetry']) assert.equal(model[key],undefined);
    assert.equal(model.atoms[0].mass,1);
    assert.equal(source.atoms[2].element,'O');
    const {bytes}=await packDefects(result,[0],{format:'extxyz',constraintBasis:'cartesian'});
    const {files,manifest}=inspect(bytes);
    const frame=parseStructure(files.get(manifest.models[0].file),'extxyz').getFrame(0);
    assert.deepEqual(frame.atoms.map(a=>a.id),source.atoms.map(a=>a.id));
    assert.equal(frame.atoms[2].element,'N');
    assert.equal(manifest.dopant,'N');
});

test('directional masks, mixed decoration and site chemistry preclude unproven equivalence',async()=>{
    for (const changed of [{movable:[false,false,false]},{label:'different'},{charge:1},{type:2},{moment:1},{cp2kVelocity:[.001,0,0]}]) {
        const source=sample();Object.assign(source.atoms[3],changed);
        const result=await enumerateDefects(source,vacancy,{run});
        assert.equal(result.conservative,true);
        assert.deepEqual(result.candidates.map(c=>c.id),[3,4,5]);
    }
    const source=sample();
    source.atoms[0].movable=[true,false,true];
    const result=await enumerateDefects(source,substitution,{run});
    assert.equal(result.candidates.length,3);
    await assert.rejects(packDefects(result,[0],{format:'poscar',constraintBasis:'cartesian'}));
    await assert.rejects(packDefects(result,[0],{format:'poscar'}));
    const {files,manifest}=inspect((await packDefects(result,[1],{format:'poscar',constraintBasis:'lattice'})).bytes);
    const item=manifest.models[0];
    assert.equal(item.file,'00002/POSCAR');
    assert.deepEqual(item.outputAtomIds,[1,2,3,5,4]);
    assert.deepEqual(parseStructure(files.get(item.file),'poscar').getFrame(0).atoms[0].movable,[true,false,true]);
});

test('reject malformed, stale, mixed-species orbits, partial occupancies and unsupported boundaries',async()=>{
    for (const siteOrbits of [[0,1,2],[0,1,0,2,2],[0,1,3,4,2],[0,1,2,2,-1]]) {
        await assert.rejects(enumerateDefects(sample(),vacancy,{run:async()=>({siteOrbits})}));
    }
    for (const change of [{pbc:[true,true,false]},{units:'bohr'},{pdbBonds:[[1,2]]},{lammps:true}]) {
        await assert.rejects(enumerateDefects({...sample(),...change},vacancy,{run}));
    }
    for (const bad of [{id:'1'},{element:'X'},{occupancy:.5},{movable:[true,false]},{position:[0,NaN,0]}]) {
        const source=sample();Object.assign(source.atoms[2],bad);
        await assert.rejects(enumerateDefects(source,vacancy,{run}));
    }
    await assert.rejects(enumerateDefects(sample(),{...substitution,dopant:'O'},{run}));
    await assert.rejects(enumerateDefects(sample(),{...vacancy,host:'Na'},{run}));
    await assert.rejects(enumerateDefects({...sample(),atoms:[sample().atoms[2]]},vacancy,{run}));
});

test('selection bounds and cancellation stop export; an aborted analysis cannot return a new result',async()=>{
    const result=await enumerateDefects(sample(),vacancy,{run});
    for (const invalid of [[],[0,0],[1],[-1],[.1]]) await assert.rejects(packDefects(result,invalid));
    const controller=new AbortController(),signal=controller.signal;
    await assert.rejects(enumerateDefects(sample(),vacancy,{run:async()=>{controller.abort();return {};},signal}),{name:'AbortError'});
    await assert.rejects(packDefects(result,[0],{signal}),{name:'AbortError'});
});

test('restoring a vacancy and an earlier deletion cannot reattach stale forces or moments',async()=>{
    const {recordRemovedAtoms,restoreRemovedAtoms}=await import('../web/structure/atom-table.mjs');
    const source=sample();
    Object.assign(source,{forceUnit:'eV/Å',momentUnit:'μB',energy:-123,stress:[1,2,3]});
    for(const atom of source.atoms)Object.assign(atom,{force:[1,2,3],moment:0,velocity:[atom.id,2,3]});
    const old=recordRemovedAtoms(source.atoms,new Map(),source.atoms.slice(-1));
    const live=source.atoms.slice(0,-1);
    const next=defectFrame(await enumerateDefects({...source,atoms:live},vacancy,{run}),0);
    const deleted=live.filter(atom=>!next.atoms.some(other=>other.id===atom.id));
    const removed=recordRemovedAtoms(live,old,deleted,{invalidateResults:true});
    const after=restoreRemovedAtoms(next.atoms,removed,[...removed.values()]);
    assert.ok(after.atoms.every(a=>a.force===undefined&&a.moment===undefined));
    assert.deepEqual(after.atoms.map(a=>a.velocity),source.atoms.map(a=>a.velocity));
    assert.deepEqual([...old.values()][0].atom.force,[1,2,3]);
    assert.equal(deleted[0].moment,0);
});
