import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWaterLayer as build,estimateWaterLayer} from '../../web/structure/water-layer.mjs';
import {dot,sub,norm,nearestImageSolver} from '../../web/structure/periodic-distance.mjs';
import {parseVasp,writePoscar} from '../../web/structure/vasp.mjs';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const opts={confirmSlab:true,seed:0,waterCount:12,saltPairs:2,tr:(zh,en)=>en};
function slab() {
    return {cell:[[10,0,0],[3,10,0],[0,0,25]],origin:[0,0,0],units:'angstrom',
        pbc:[true,true,true],pbcKnown:[true,true,true],slab:{indices:[1,1,1],vacuum:23},
        atoms:[{element:'Cu',id:1,position:[1,1,3],movable:[false,false,false]},
            {element:'Cu',id:3,position:[3.5,1,5],movable:[true,true,false]}]};
}

test('zero seed reproducibility, reserved IDs, salt stoichiometry and isolated editable arrays',()=>{
    const source={...slab(),energy:-7,symmetry:{number:225}}, before=structuredClone(source);
    const settings={...opts,reservedIds:[4,'5',7]}, first=build(source,settings);
    const {frame,report}=first;
    assert.deepEqual(first,build(source,settings));
    assert.notDeepEqual(first,build(source,{...settings,seed:1}));
    assert.equal(report.seed,0);
    assert.equal(frame.atoms.length,42);
    assert.equal(new Set(frame.atoms.map(a=>String(a.id))).size,42);
    for (const [element,count] of Object.entries({O:12,H:24,Na:2,Cl:2}))
        assert.equal(frame.atoms.filter(a=>a.element===element).length,count);
    assert.ok(frame.atoms.slice(2).every(a=>![4,5,7].includes(a.id) && a.charge==null && a.type==null));
    assert.equal(frame.energy,undefined);assert.equal(frame.symmetry,undefined);
    assert.deepEqual(frame.atoms.slice(0,2),source.atoms);
    const parsed=parseVasp(writePoscar(frame)).getFrame(0);
    assert.equal(parsed.atoms.length,42);
    assert.deepEqual(parsed.atoms[0].movable,[false,false,false]);
    frame.atoms[0].movable[0]=true;frame.atoms[0].position[0]=66;
    frame.cell[0][0]=12;frame.origin[0]=3;frame.pbc[0]=false;frame.slab.indices[0]=0;
    assert.deepEqual(source,before);
});

test('geometry, atom bounds, box and nominal densities are reproducible from the separate report',()=>{
    const source=slab();
    const {frame,report}=build(source,opts);
    const {areaA2,layerRangeA,volumeA3}=report.box;
    close(areaA2,100);close(volumeA3,600);close(layerRangeA[0],7.4);close(layerRangeA[1],13.4);
    assert.deepEqual(report.box.cellA,source.cell);
    const masses=12*18.015+2*58.44;
    close(report.massU,masses);close(report.massG*6.02214076e23,masses);
    close(report.densityGcm3,masses/(.602214076*600));
    close(report.waterDensityGcm3,12*18.015/(.602214076*600));
    close(report.saltMolPerL,2/(.000602214076*600));
    close(estimateWaterLayer(100,6,12,2).densityGcm3,report.densityGcm3);
    assert.match(report.model,/not equilibrated/);
    assert.deepEqual(report.placements.flatMap(m=>m.positionsA),frame.atoms.slice(2).map(a=>a.position));
    for (const m of report.placements) {
        for (const p of m.positionsA) assert.ok(p[2]>=layerRangeA[0] && p[2]<=layerRangeA[1]);
        if (m.species!=='H2O') continue;
        const [o,h1,h2]=m.positionsA,d1=sub(h1,o),d2=sub(h2,o);
        close(norm(d1),.9572);close(norm(d2),.9572);
        close(Math.acos(dot(d1,d2)/norm(d1)/norm(d2))*180/Math.PI,104.52);
    }
});

test('all contacts include hydrogen, salts and periodic neighbors of tilted a/b in a rotated frame',()=>{
    const source=slab();
    source.pbc[2]=false;
    const rotate=([x,y,z])=>[z,x,y];
    source.cell=source.cell.map(rotate);source.origin=[-12,1,4];
    for (const a of source.atoms) a.position=rotate(a.position).map((n,i)=>n+source.origin[i]);
    const {frame,report}=build(source,opts);
    assert.deepEqual(frame.pbc,[true,true,false]);
    assert.deepEqual(report.screen.pbc,[true,true,true]);
    const solve=nearestImageSolver(frame.cell,[true,true,true]);
    const lookup=new Map(frame.atoms.map(a=>[a.id,a]));
    const previous=frame.atoms.slice(0,source.atoms.length);
    let nearest=Infinity,wrapped=0;
    for (const m of report.placements) {
        const group=m.ids.map(id=>lookup.get(id));
        for (const a of group) {
            const level=a.position[0]-source.origin[0];
            assert.ok(level>=7.4 && level<=13.4);
            for (const b of previous) {
                const {length,shift}=solve(sub(b.position,a.position));
                if (shift.some(Boolean)) wrapped++;
                assert.ok(length>=report.screen.cutoffsA[a.element][b.element==='Cu'?'slab':b.element]);
                nearest=Math.min(nearest,length);
            }
        }
        previous.push(...group);
    }
    assert.ok(wrapped>0);close(nearest,report.screen.closest.distanceA);
    close(report.box.remainingGapA,frame.slab.vacuum);
});

test('refuses ambiguous slab orientation, skew repeats, missing vacuum, partial occupancy and incompatible metadata',()=>{
    const s=slab();
    for (const patch of [{units:'bohr'},{pbcKnown:[true,true]},{pbcKnown:[true,true,false]},
        {pbc:[false,true,false]},{lammpsBonds:[]},{pdbBonds:[[1,3]]},{fileBonds:[[1,3]]},{topology:{}},{charge:1},{pdb:{}},{waterLayer:{}},
        {cell:[[10,0,0],[3,10,0],[.5,0,25]]},{cell:[[10,0,0],[3,10,0],[0,0,-25]]},
        {cell:[[10,0,0],[3,10,0],[0,0,12]]},{cell:[[10,0,0],[9,1,0],[0,0,25]]}])
        assert.throws(()=>build({...s,...patch},opts));
    for (const patch of [{id:3},{element:'X'},{position:[0,0,24]},{position:[NaN,0,0]},
        {charge:0},{occupancy:.25},{imageFlags:[0,0,0]},{type:1},{movable:[true]}, {velocity:[1,0,0]}, {cp2kVelocity:[.001,0,0]}])
        assert.throws(()=>build({...s,atoms:[{...s.atoms[0],...patch},s.atoms[1]]},opts));
    assert.throws(()=>build(s),/确认/);
    for (const settings of [{confirmSlab:'yes'},{waterCount:0},{waterCount:1.5},{waterCount:129},
        {saltPairs:-1},{saltPairs:.1},{saltPairs:17},{seed:2**32},{seed:-1},{seed:NaN},
        {gap:1},{gap:Infinity},{thickness:0},{thickness:51}])
        assert.throws(()=>build(s,{...opts,...settings}));
});

test('fails closed on density cap and bounded packing exhaustion without a partial model',()=>{
    const source=slab();
    source.cell=[[7,0,0],[0,7,0],[0,0,25]];
    source.atoms=[{id:1,element:'Cu',position:[1,1,5]}];
    const before=structuredClone(source);
    const settings={...opts,seed:42,saltPairs:0,thickness:5};
    assert.throws(()=>build(source,{...settings,waterCount:128}),/density/);
    assert.throws(()=>build(source,{...settings,waterCount:13}),/Packing failed/);
    assert.deepEqual(source,before);
    const {report}=build(source,{...settings,waterCount:1,seed:4294967295});
    assert.equal(report.saltMolPerL,0);assert.equal(report.placements.length,1);
});
