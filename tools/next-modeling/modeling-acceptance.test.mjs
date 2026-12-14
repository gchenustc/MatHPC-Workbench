// node --test tools/next-modeling/modeling-acceptance.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure,exportStructure} from '../../web/structure/index.mjs';
import fixtures from './modeling-acceptance-fixtures.cjs';

const {bulk,slab,contact,recipe,water,checkCopper,checkWater,zipEntries,privateData}=fixtures;
const read=(text,format='poscar')=>parseStructure(text,format).getFrame(0);
const recipes=()=>import('../../web/structure/model-recipes.mjs');
const hydration=()=>import('../../web/structure/water-layer.mjs');
const preflight=()=>import('../../web/structure/structure-preflight.mjs');
const periodic={format:'poscar',basis:'lattice',axis:2,minVacuum:10,cutoff:0.7};

test('replay Cu(111) sweep, fix two planes, adsorb CO, save and re-open both models',async()=>{
    const {replayModelRecipe,packModelRecipes}=await recipes();
    const source=read(bulk), before=structuredClone(source);
    const run=await replayModelRecipe(source,structuredClone(recipe),{constraintBasis:'lattice'});
    assert.equal(run.variants.length,2);
    for (const [i,variant] of run.variants.entries()) {
        const layers=4+i;
        assert.deepEqual(variant.steps.map(step=>step.frame.atoms.length),[4*layers,4*layers,4*layers+2]);
        assert.deepEqual(variant.frame.pbc,[true,true,false]);
        checkCopper(variant.frame,layers);
    }
    const saved=JSON.stringify(run.recipe);
    assert.doesNotMatch(saved,privateData);
    const replay=await replayModelRecipe(source,JSON.parse(saved),{constraintBasis:'lattice'});
    assert.deepEqual(replay.variants.map(v=>v.frame),run.variants.map(v=>v.frame));
    await assert.rejects(packModelRecipes(run,{format:'poscar'}));
    const bundle=await packModelRecipes(run,{format:'poscar',confirmPeriodic:true});
    const models=[...zipEntries(bundle.bytes)].filter(([name])=>/(^|\/)POSCAR$/.test(name))
        .map(([,text])=>read(text)).sort((a,b)=>a.atoms.length-b.atoms.length);
    assert.equal(models.length,2);
    models.forEach((frame,i)=>checkCopper(frame,4+i));
    assert.deepEqual(source,before);
});

test('invalid or mismatched recipes never mutate the source',async()=>{
    const {validateModelRecipe,replayModelRecipe}=await recipes();
    for (const bad of ['{}','not JSON',{version:1,steps:[{op:'not-a-step'}]}])
        assert.throws(()=>validateModelRecipe(bad));
    const source=read(bulk), before=structuredClone(source);
    const run=await replayModelRecipe(source,{version:1,steps:[{op:'supercell',repeats:[2,1,1]}]});
    assert.equal(run.variants[0].frame.atoms.length,8);
    assert.ok(run.recipe.sourceId);
    const other=structuredClone(source);
    other.atoms[0].position[0]+=0.1;
    await assert.rejects(replayModelRecipe(other,run.recipe));
    assert.deepEqual(source,before);
});

test('water and neutral salt are deterministic, honor reserved IDs and survive POSCAR export',async()=>{
    const {buildWaterLayer}=await hydration();
    const source=read(slab), before=structuredClone(source);
    const build=opts=>buildWaterLayer(source,{...water,reservedIds:[5,7],...opts}).frame;
    const wet=build();
    checkWater(wet);
    assert.deepEqual(wet.atoms.slice(0,4),before.atoms);
    const ids=wet.atoms.map(a=>String(a.id));
    assert.equal(new Set(ids).size,ids.length);
    assert.ok(!ids.includes('5') && !ids.includes('7'));
    assert.deepEqual(build().atoms,wet.atoms);
    assert.notDeepEqual(build({seed:43}).atoms.map(a=>a.position),wet.atoms.map(a=>a.position));
    const result=exportStructure(wet,'poscar',{constraintBasis:'lattice'});
    checkWater(read(result.text));
    assert.deepEqual(source,before);
});

test('unconfirmed slab and insufficient vacuum cannot produce a partial water layer',async()=>{
    const {buildWaterLayer}=await hydration();
    const source=read(slab), before=structuredClone(source);
    assert.throws(()=>buildWaterLayer(source,{...water,confirmSlab:false}));
    assert.throws(()=>buildWaterLayer(source,{...water,thickness:40}));
    assert.deepEqual(source,before);
});

test('preflight distinguishes a periodic contact, vacuum and reversed potential order',async()=>{
    const {structurePreflight,preflightDat}=await preflight();
    const source=read(contact), before=structuredClone(source);
    const result=structurePreflight(source,{...periodic,spec:'Cu_pv O'});
    assert.equal(result.contacts.length,1);
    assert.deepEqual([...result.contacts[0].indices].sort(),[0,1]);
    assert.ok(Math.abs(result.contacts[0].distance-0.3)<1e-7);
    assert.ok(result.issues.some(i=>i.indices?.includes(0) && i.indices.includes(1)));
    assert.ok(Math.abs(result.vacuum.gap-24)<1e-7);
    const dat=preflightDat(result);
    assert.doesNotMatch(dat,privateData);
    assert.match(dat,/0\.3/);
    const flipped=structurePreflight(source,{...periodic,spec:'O Cu_pv'});
    assert.ok(flipped.errors.length>result.errors.length,'mismatched potential order must not pass');
    const noSpec=structurePreflight(source,{...periodic,minVacuum:25});
    assert.ok(noSpec.warnings.some(i=>i.code==='spec-missing'));
    assert.ok(noSpec.warnings.some(i=>i.code==='vacuum-small'));
    const opened=structuredClone(source);
    opened.pbc[0]=false;
    assert.equal(structurePreflight(opened,{...periodic,format:'extxyz'}).contacts.length,0);
    assert.deepEqual(source,before);
});

test('preflight rejects bad IDs, coordinates, singular cells and malformed masks',async()=>{
    const {structurePreflight}=await preflight();
    for (const corrupt of [
        f=>{f.atoms[1].id=f.atoms[0].id;},
        f=>{f.pbcKnown=[true,false,true];},
        f=>{f.atoms[1].position[1]=NaN;},
        f=>{f.cell[1]=[0,0,0];},
        f=>{f.atoms[1].movable=[true,false];}
    ]) {
        const frame=read(slab);
        corrupt(frame);
        const before=structuredClone(frame);
        const check=structurePreflight(frame,{...periodic,spec:'Cu'});
        assert.ok(check.errors.length,corrupt.toString());
        assert.deepEqual(frame,before);
    }
});

test('a replayed wet Cu slab has unique IDs and no unexpected contacts before export',async()=>{
    const [{replayModelRecipe},{buildWaterLayer},{structurePreflight}]=await Promise.all([recipes(),hydration(),preflight()]);
    const source=read(slab), before=structuredClone(source);
    const run=await replayModelRecipe(source,{version:1,steps:[{op:'supercell',repeats:[2,1,1]}]},
        {constraintBasis:'lattice'});
    const dry=run.variants[0].frame, dryBefore=structuredClone(dry);
    const wet=buildWaterLayer(dry,water).frame;
    const check=structurePreflight(wet,{...periodic});
    assert.equal(wet.atoms.length,28);
    assert.deepEqual(check.contacts,[]);
    assert.deepEqual(check.errors,[]);
    assert.ok(check.complete);
    assert.deepEqual(dry,dryBefore);
    assert.deepEqual(source,before);
});
