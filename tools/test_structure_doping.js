import test from 'node:test';
import assert from 'node:assert/strict';
import {generateDoping,substituteSites} from '../web/structure/doping.mjs';
import {exportStructure,parseStructure} from '../web/structure/index.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';

const frameOf=(cell,positions,origin=[0,0,0])=>({cell,origin,units:'angstrom',pbc:[true,true,true],
    atoms:positions.map((site,i)=>({id:i+1,element:'Si',position:coordinateTransform(cell,origin).toCartesian(site)}))});
const fcc=origin=>frameOf([[4,0,0],[0,4,0],[0,0,4]],[[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]],origin);
const settings={from:'Si',to:'Ge',mode:'auto',count:1,requested:10,seed:47,symmetry:false,tolerance:.001,basis:'lattice'};

test('site substitution keeps coordinates, IDs and constraint axes, and removes stale calculation results',()=>{
    const source=fcc();
    Object.assign(source.atoms[0],{movable:[false,true,false],type:1,mass:28,charge:2,force:[1,1,1],moment:2});
    source.atoms[1].force=[3,3,3];
    const changed=substituteSites(source,'si','ge',[0]);
    assert.equal(source.atoms[0].element,'Si');
    assert.equal(changed.atoms[0].element,'Ge');
    assert.deepEqual(changed.atoms[0].position,source.atoms[0].position);
    assert.deepEqual(changed.atoms[0].movable,[false,true,false]);
    assert.equal(changed.atoms[0].id,1);
    assert.ok(changed.atoms.every(atom=>!Object.hasOwn(atom,'force')));
    assert.equal(changed.atoms[0].type,undefined);
    const output=exportStructure(changed,'poscar',{constraintBasis:'lattice'});
    assert.match(output.text,/F T F/);
    assert.ok(output.warnings.some(warning=>warning.includes('POTCAR')));
    assert.equal(parseStructure(output.text,'poscar').getFrame(0).atoms.filter(atom=>atom.element==='Ge').length,1);
    assert.throws(()=>substituteSites(source,'Si','Si',[0]),/不同/);
});

test('small spaces terminate exactly and seeded sampling is reproducible without duplicate site sets',async()=>{
    const frame=fcc();
    const all=await generateDoping(frame,{...settings,count:2});
    assert.equal(all.variants.length,6);
    assert.equal(all.exhausted,true);
    assert.equal(new Set(all.variants.map(sites=>sites.join(','))).size,6);
    const selected=await generateDoping(frame,{...settings,mode:'manual',selected:[3,1],requested:1});
    assert.deepEqual(selected.variants,[[1,3]]);
    const large=frameOf([[200,0,0],[0,10,0],[0,0,10]],Array.from({length:100},(_,i)=>[i/100,0,0]));
    const config={...settings,count:8,requested:12};
    const first=await generateDoping(large,config), second=await generateDoping(large,config);
    assert.deepEqual(first.variants,second.variants);
    assert.equal(first.variants.length,12);
    const controller=new AbortController();
    await assert.rejects(generateDoping(large,config,{signal:controller.signal,progress:()=>controller.abort()}),{name:'AbortError'});
});

test('symmetry merges equivalent site combinations and respects anisotropic fixed axes',async()=>{
    const frame=fcc([.3,-1,1]);
    const result=await generateDoping(frame,{...settings,symmetry:true,count:2});
    assert.equal(result.variants.length,1);
    for (const atom of frame.atoms) atom.movable=[false,true,true];
    const constrained=await generateDoping(frame,{...settings,symmetry:true,count:2});
    assert.equal(constrained.variants.length,2);
    const hex=frameOf([[4,0,0],[-2,2*Math.sqrt(3),0],[0,0,7]],[[.3,.1,.18],[-.1,.2,.18],[-.2,-.3,.18],[0,0,0]]);
    hex.atoms[3].element='O';
    const skew=await generateDoping(hex,{...settings,symmetry:true});
    assert.equal(skew.variants.length,1);
});

test('existing POSCAR variants match sites despite species reordering and exclude symmetry equivalents',async()=>{
    const frame=fcc();
    const old=exportStructure(substituteSites(frame,'Si','Ge',[1]),'poscar',{constraintBasis:'lattice'}).text;
    const references=[{name:'reference.vasp',text:old}];
    const exact=await generateDoping(frame,{...settings,references});
    assert.equal(exact.variants.length,3);
    assert.equal(exact.variants.some(sites=>sites[0]===1),false);
    const equivalent=await generateDoping(frame,{...settings,symmetry:true,references});
    assert.equal(equivalent.variants.length,0);
    assert.equal(equivalent.exhausted,true);
    await assert.rejects(generateDoping(frame,{...settings,count:2,references}),/reference.vasp.*替换数量/);
    const invalid=fcc();invalid.atoms[0].occupancy=.5;
    await assert.rejects(generateDoping(invalid,settings),/部分占位/);
});
