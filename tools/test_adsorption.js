import test from 'node:test';
import assert from 'node:assert/strict';
import {adsorptionSites,generateAdsorption,adsorptionFrame,packAdsorptions} from '../web/structure/adsorption.mjs';
import {parseStructure} from '../web/structure/index.mjs';

const square=()=>({units:'angstrom',pbc:[true,true,true],cell:[[5,0,0],[0,5,0],[0,0,18]],
    atoms:Array.from({length:8},(_,i)=>({id:i+1,element:'Cu',position:[2.5*(i%2),2.5*(i>>1&1),i<4?7:5]}))});
const sites=(array,kind)=>array.filter(s=>s.kind===kind);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
function entries(bytes) {
    const zip=Buffer.from(bytes), result=new Map();
    let offset=0;
    while (zip.readUInt32LE(offset)===0x04034b50) {
        const size=zip.readUInt32LE(offset+18), start=offset+30, end=start+zip.readUInt16LE(offset+26);
        const data=end+zip.readUInt16LE(offset+28), name=zip.toString('utf8',start,end);
        assert.equal(result.has(name),false);
        result.set(name,zip.toString('utf8',data,data+size));
        offset=data+size;
    }
    assert.equal(zip.readUInt32LE(offset),0x02014b50);
    return result;
}

test('square layer: 4 atop, 8 bridge and 4 fourfold hollows; no diagonal duplicate',()=>{
    const {sites:all,surfaceAtoms}=adsorptionSites(square(),{cutoff:3.7});
    assert.equal(surfaceAtoms,4);
    assert.deepEqual(['top','bridge','hollow'].map(k=>sites(all,k).length),[4,8,4]);
    assert.ok(sites(all,'hollow').every(s=>s.support.length===4));
    assert.equal(new Set(all.map(s=>s.point.join(','))).size,16);
});

test('a single atom in a triangular cell uses periodic images and deduplicates both threefold sites',()=>{
    const base=square();
    base.cell=[[3,0,0],[1.5,Math.sqrt(6.75),0],[.4,.5,18]];
    base.atoms=base.atoms.slice(0,1);
    const {sites:all}=adsorptionSites(base);
    assert.deepEqual(['top','bridge','hollow'].map(k=>sites(all,k).length),[1,3,2]);
    for (const s of sites(all,'hollow')) {
        assert.equal(s.support.length,3);
        assert.equal(new Set(s.support.map(a=>a.shift.join(','))).size,3);
    }
});

test('bridge between atoms near opposite boundaries uses their nearest periodic images',()=>{
    const base=square();
    base.cell[0][0]=4;
    base.atoms=base.atoms.slice(0,2);
    base.atoms[0].position[0]=.2;
    base.atoms[1].position[0]=3.8;
    const bridges=sites(adsorptionSites(base).sites,'bridge');
    assert.equal(bridges.length,1);
    close(bridges[0].point[0],0);
    assert.deepEqual(bridges[0].support.map(s=>s.shift[0]),[0,-1]);
});

test('orientation follows the c-facing normal on a rotated left-handed cell with a nonzero origin',async()=>{
    const base=square();
    base.cell=[[0,3,0],[0,0,3],[-18,0,0]];
    base.origin=[2,3,-5];
    base.atoms=[{id:1,position:[-5,3,-5],element:'Cu'}];
    const run=await generateAdsorption(base,{site:'top',tilts:[60],azimuths:[90]});
    const [c,o]=run.candidates[0].added;
    close(c.position[0],-6.85);close(c.position[1],3);close(c.position[2],-5);
    close(o.position[0]-c.position[0],-.575);close(o.position[2]-c.position[2],-1.15*Math.sqrt(.75));
    close(Math.hypot(...diff(o.position,c.position)),1.15);
});

test('CHO template, host seed, ID reservation, fixed axes, source identity and cancellation',async()=>{
    const base=square();
    base.atoms[0].id='9007199254740993';
    base.atoms[0].movable=[false,true,false];
    const before=structuredClone(base);
    const run=await generateAdsorption(base,{site:'top',hostId:base.atoms[0].id,adsorbate:'CHO',
        azimuths:[0,90],tilts:[30],reservedIds:[9,'10',12]});
    assert.equal(run.candidates.length,2);
    const frame=adsorptionFrame(run,0), [c,o,h]=frame.atoms.slice(8);
    assert.deepEqual(frame.atoms.slice(0,8),before.atoms);
    assert.deepEqual([c.id,o.id,h.id],[11,13,14]);
    assert.deepEqual(c.movable,[true,true,true]);
    close(Math.hypot(...diff(o.position,c.position)),1.22);
    close(Math.hypot(...diff(h.position,c.position)),1.1);
    close(Math.hypot(...diff(h.position,o.position)),Math.sqrt(1.22**2+1.1**2+1.22*1.1));
    assert.deepEqual(base,before);
    const controller=new AbortController();controller.abort();
    await assert.rejects(generateAdsorption(base,{signal:controller.signal}),{name:'AbortError'});
    await assert.rejects(packAdsorptions(run,[0],{signal:controller.signal}),{name:'AbortError'});
});

test('coverage samples farthest sites once; vertical CO ignores redundant azimuths and bounded scans report truncation',async()=>{
    const base=square(),run=await generateAdsorption(base,{site:'top',counts:[2],azimuths:[0,60,90]});
    assert.equal(run.candidates.length,2);
    const first=run.candidates[0];
    assert.equal(first.coverage,.5);
    assert.equal(first.added.length,4);
    close(Math.hypot(...diff(first.sites[0].point,first.sites[1].point)),Math.sqrt(12.5));
    const few=await generateAdsorption(base,{limit:3,tilts:[30,45],azimuths:[0,180]});
    assert.equal(few.truncated,true);
    assert.deepEqual(few.candidates.map(c=>c.sites[0].kind),['top','bridge','hollow']);
});

test('contacts with the substrate, periodic replicas and insufficient headroom block application and export',async()=>{
    const base=square(), clash=await generateAdsorption(base,{height:.4,site:'top'});
    assert.ok(clash.candidates[0].clashes.length);
    assert.throws(()=>adsorptionFrame(clash,0));
    await assert.rejects(packAdsorptions(clash,[0]));
    const narrow=square();narrow.cell[0][0]=1;narrow.atoms=narrow.atoms.slice(0,1);
    const self=await generateAdsorption(narrow,{site:'top'});
    assert.ok(self.candidates[0].clashes.some(c=>c.ids[0]===c.ids[1] && c.shift.some(Boolean)));
    base.pbc[2]=false;
    base.cell[2][2]=9;
    const outside=await generateAdsorption(base);
    assert.equal(outside.candidates[0].blocked,true);
    assert.ok(outside.candidates[0].warnings.length);
});

test('rejects ambiguous or unsupported input, oversized scans and missing user-selected seeds',async()=>{
    const base=square();
    for (const bad of [{units:'unknown'},{pbc:[false,true,true]},{pbcKnown:[true,true,false]},
        {atoms:[base.atoms[0],base.atoms[0]]},{cell:[[5,0,0],[5,0,0],[0,0,18]]},
        {atoms:[{id:1,element:'X',position:[0,0,0]}]},{cell:[[5,0,0],[0,5,0],[0,0,5]]}])
        assert.throws(()=>adsorptionSites({...base,...bad}));
    for (const bad of [{adsorbate:'not-a-template'},{height:NaN},{counts:[1.1]},{counts:[9]},{counts:[5],site:'top'},
        {cutoff:Infinity},{azimuths:[]},{limit:101},{hostId:'999'}]) await assert.rejects(generateAdsorption(base,bad));
});

test('only selected models in POSCAR folders; output index map preserves IDs despite element regrouping',async()=>{
    const base=square();
    base.atoms[0].element='O';
    base.atoms[0].movable=[false,true,false];
    const run=await generateAdsorption(base);
    const {name,bytes}=await packAdsorptions(run,[0,2],{constraintBasis:'lattice'});
    assert.equal(name,'CO-adsorption.zip');
    const files=entries(bytes), manifest=JSON.parse(files.get('manifest.json'));
    assert.deepEqual([...files.keys()],['001-top/POSCAR','003-hollow/POSCAR','manifest.json']);
    assert.equal(manifest.models.length,2);
    const first=manifest.models[0], model=parseStructure(files.get(first.file),'poscar').getFrame(0);
    assert.equal(model.atoms.length,10);
    assert.deepEqual(first.outputAtomIds.slice(0,3),[1,10,2]);
    assert.deepEqual(model.atoms[0].movable,[false,true,false]);
    await assert.rejects(packAdsorptions(run,[0],{format:'extxyz',constraintBasis:'lattice'}));
    await assert.rejects(packAdsorptions(run,[0,0]));
});

test('nonperiodic slabs keep origin and PBC in ExtXYZ; POSCAR conversion requires explicit consent and affects only the export',async()=>{
    const base=square();base.pbc[2]=false;base.origin=[2,1,1];
    const before=structuredClone(base),run=await generateAdsorption(base);
    await assert.rejects(packAdsorptions(run,[0],{format:'poscar'}),/POSCAR/);
    const converted=entries((await packAdsorptions(run,[0],{format:'poscar',confirmPeriodic:true})).bytes);
    const model=parseStructure(converted.get('001-top/POSCAR'),'poscar').getFrame(0);
    const info=JSON.parse(converted.get('manifest.json'));
    assert.deepEqual(info.outputTranslation,[-2,-1,-1]);
    for (let i=0;i<3;i++) close(model.atoms[0].position[i],base.atoms[0].position[i]-base.origin[i]);
    const xyz=entries((await packAdsorptions(run,[0],{format:'extxyz'})).bytes);
    const frame=parseStructure(xyz.get('001-top/structure.extxyz'),'extxyz').getFrame(0);
    assert.deepEqual(frame.origin,base.origin);
    assert.deepEqual(frame.pbc,base.pbc);
    assert.deepEqual(base,before);
});

test('canvas seed selection filters on all support IDs and rejects excess IDs',async()=>{
    const run=await generateAdsorption(square(),{site:'bridge',hostId:'1, 2'});
    assert.equal(run.candidates.length,2);
    for (const item of run.candidates) assert.deepEqual(item.sites[0].support.map(a=>a.id).sort(),[1,2]);
    await assert.rejects(generateAdsorption(square(),{site:'top',hostId:'1,2'}));
    await assert.rejects(generateAdsorption(square(),{hostId:'1,2,3,4,5'}));
});
