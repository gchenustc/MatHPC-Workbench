import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectRecipeSource,adoptRecipeSource,replayModelRecipe,validateModelRecipe,recipeAdsorptionStep,
    packModelRecipes,retryModelVariant} from '../../web/structure/model-recipes.mjs';
import {generateAdsorption} from '../../web/structure/adsorption.mjs';
import {parseStructure} from '../../web/structure/index.mjs';
import fixtures from './modeling-acceptance-fixtures.cjs';

const lattice={constraintBasis:'lattice',reservedIds:[99,10,'99']};
const slab=()=>parseStructure(fixtures.slab,'poscar').getFrame(0);
const single=step=>({version:1,steps:[step]});
const expand=single({op:'supercell',repeats:[2,1,1]});
const bound=async source=>(await replayModelRecipe(source,expand,lattice)).recipe;
const accept=(source,input,review)=>adoptRecipeSource(source,input,review,{...lattice,confirm:true});

test('source proof is bounded and path-free; legacy v1 digest and replay stay compatible',async()=>{
    const source=slab();
    source.path='private-source.vasp';source.atoms[0].label='private-label';
    const run=await replayModelRecipe(source,expand,lattice);
    const data=[source.units,source.cell,source.origin??[0,0,0],source.pbc,'lattice',['10','99'],
        source.atoms.map(a=>[a.id,a.element,a.position,a.movable??null,a.mass??null,a.label??null,a.occupancy??1])];
    const id=createHash('sha256').update(JSON.stringify(data)).digest('hex');
    assert.equal(run.recipe.sourceId,id);
    assert.equal(run.recipe.sourceProof.atomCount,4);
    for(const recipeOnly of [true,false]) {
        const files=fixtures.zipEntries((await packModelRecipes(run,{recipeOnly})).bytes);
        const saved=files.get('recipe.json');
        assert.doesNotMatch(saved,/private-|12,0,0/);
        assert.deepEqual(validateModelRecipe(saved),run.recipe);
        assert.ok(Buffer.byteLength(saved)<16384);
    }
    const legacy={...expand,sourceId:id};
    assert.deepEqual(validateModelRecipe(legacy),legacy);
    assert.equal((await inspectRecipeSource(source,legacy,lattice)).mismatch,false);
    const upgraded=await replayModelRecipe(source,legacy,lattice);
    assert.deepEqual(upgraded.recipe,run.recipe);
    assert.deepEqual(upgraded.variants,run.variants);
    assert.deepEqual(validateModelRecipe(expand),expand);
});

test('all changed aspects are shown; an order-only change is not a movement or a constraint change',async()=>{
    const source=slab(), recipe=await bound(source);
    source.atoms.reverse();
    assert.deepEqual((await inspectRecipeSource(source,recipe,lattice)).differences,['order']);
    source.cell[0][0]+=1;source.pbc[0]=false;
    source.atoms[0].element='Ni';source.atoms[1].position[1]+=.125;
    source.atoms[2].movable=[true,true,true];source.atoms[0].label='updated';
    const options={constraintBasis:'cartesian',reservedIds:[42]};
    const review=await inspectRecipeSource(source,recipe,options);
    assert.deepEqual(review.differences,['cell','pbc','order','basis','reserved','species','positions','masks','properties']);
    assert.equal(review.byId,true);
    let steps=0;
    await assert.rejects(replayModelRecipe(source,recipe,{...options,onProgress:()=>steps++}),error=>{
        assert.deepEqual(error.sourceReview,review);
        return true;
    });
    assert.equal(steps,0);
    const confirmed=await adoptRecipeSource(source,recipe,review,{...options,confirm:true});
    await assert.rejects(replayModelRecipe(source,confirmed,options),/非周期/);
});

test('ID changes switch to multiset comparison without guessing correspondence, including multiplicity',async()=>{
    const source=slab(), recipe=await bound(source);
    source.atoms[1].id=String(source.atoms[1].id);
    source.atoms.reverse();
    const ids=await inspectRecipeSource(source,recipe,lattice);
    assert.deepEqual(ids.differences,['ids']);
    assert.equal(ids.byId,false);
    source.atoms[0].element='Al';source.atoms[2].position[2]+=1;
    assert.deepEqual((await inspectRecipeSource(source,recipe,lattice)).differences,['ids','species','positions']);
    source.atoms.pop();
    const changed=await inspectRecipeSource(source,recipe,lattice);
    assert.deepEqual([changed.originalCount,changed.currentCount],[4,3]);
    assert.ok(changed.differences.includes('masks'));
});

test('old total-only hash and inconsistent diagnostics never invent individual changes or override the binding',async()=>{
    const source=slab(),recipe=await bound(source);
    source.atoms[1].position[0]+=.2;
    const legacy={...expand,sourceId:recipe.sourceId};
    const unknown=await inspectRecipeSource(source,legacy,lattice);
    assert.equal(unknown.evidence,'legacy');
    assert.deepEqual(unknown.differences,[]);
    assert.equal(unknown.originalCount,null);
    assert.throws(()=>validateModelRecipe({...expand,sourceProof:recipe.sourceProof}));
    for(const field of [{extra:'data'},{schema:2},{cell:'not-a-digest'},{atomCount:0},{positions:undefined}])
        assert.throws(()=>validateModelRecipe({...recipe,sourceProof:{...recipe.sourceProof,...field}}));
    const mixed={...recipe,sourceProof:(await bound(source)).sourceProof};
    const review=await inspectRecipeSource(source,mixed,lattice);
    assert.equal(review.evidence,'inconsistent');
    assert.deepEqual(review.differences,[]);
    await assert.rejects(replayModelRecipe(source,mixed,lattice),/指纹不匹配/);
    assert.ok((await accept(source,legacy,unknown)).sourceProof);
});

test('explicit one-time consent is tied to the actual reviewed structure, recipe, basis and reserved IDs',async()=>{
    const source=slab(), recipe=await bound(source), original=structuredClone(recipe);
    source.atoms[0].position[0]+=.2;
    const review=await inspectRecipeSource(source,recipe,lattice);
    await assert.rejects(adoptRecipeSource(source,recipe,review,lattice),/确认/);
    await assert.rejects(accept(source,recipe,{...review}),/重新核对/);
    await assert.rejects(accept(structuredClone(source),recipe,review),/重新核对/);
    const other={...recipe,steps:[{op:'supercell',repeats:[3,1,1]}]};
    await assert.rejects(accept(source,other,review),/重新核对/);
    for(const differences of [{reservedIds:[20]},{constraintBasis:'cartesian'}])
        await assert.rejects(adoptRecipeSource(source,recipe,review,{...lattice,...differences,confirm:true}),/重新核对/);
    source.atoms[1].position[2]+=1;
    await assert.rejects(accept(source,recipe,review),/重新核对/);
    source.atoms[1].position[2]-=1;
    const adopted=await accept(source,recipe,review);
    assert.deepEqual(recipe,original);
    assert.equal(adopted.sourceId,review.currentId);
    assert.notEqual(adopted.sourceId,recipe.sourceId);
    assert.deepEqual(adopted.steps,recipe.steps);
    await assert.rejects(accept(source,recipe,review),/重新核对/);
    assert.equal((await replayModelRecipe(source,adopted,lattice)).variants.length,1);
    await assert.rejects(replayModelRecipe(source,recipe,lattice),/指纹不匹配/);
});

test('source adoption does not bypass adsorption identity, isolated errors, explicit ZIP exclusions or retry integrity',async()=>{
    const source=slab();
    const generated=await generateAdsorption(source,{site:'top',hostId:'4',...lattice});
    const step=recipeAdsorptionStep(generated,0,lattice);
    const {recipe}=await replayModelRecipe(source,single(step),lattice);
    source.atoms[3].element='Ni';
    const changed=await accept(source,recipe,await inspectRecipeSource(source,recipe,lattice));
    await assert.rejects(replayModelRecipe(source,changed,lattice),/支撑 ID/);
    source.atoms[3].element='Cu';source.atoms[1].position[0]+=.1;
    const sweep={...recipe,sweep:{step:1,field:'height',values:[1.9,.1]}};
    const adopted=await accept(source,sweep,await inspectRecipeSource(source,sweep,lattice));
    const run=await replayModelRecipe(source,adopted,{...lattice,allowPartial:true});
    assert.match(run.variants[1].failure.message,/冲突/);
    await assert.rejects(packModelRecipes(run),/排除/);
    const retry=await retryModelVariant(run,1,2.1);
    assert.equal(retry.variants[0],run.variants[0]);
    assert.deepEqual(retry.recipe.sourceProof,adopted.sourceProof);
    retry.recipe.sourceProof.positions='0'.repeat(64);
    await assert.rejects(packModelRecipes(retry),/变更/);
});
