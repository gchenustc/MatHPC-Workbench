import test from 'node:test';
import assert from 'node:assert/strict';
import {generateAdsorption,adsorptionFrame} from '../../web/structure/adsorption.mjs';
import {recipeAdsorptionStep,recipeText,validateModelRecipe,replayModelRecipe,retryModelVariant,packModelRecipes}
    from '../../web/structure/model-recipes.mjs';
import {parseStructure} from '../../web/structure/index.mjs';
import fixtures from './modeling-acceptance-fixtures.cjs';

const slab=()=>parseStructure(fixtures.slab,'poscar').getFrame(0);
const single=step=>({version:1,steps:[step]});
const pose={site:'top',adsorbate:'CHO',height:2.15,tilts:[15,35],azimuths:[60],counts:[2],layer:.22,cutoff:3.1,hostId:'4'};
const baseOptions={constraintBasis:'lattice',reservedIds:[5,'7',9]};
const selected=async source=>recipeAdsorptionStep(await generateAdsorption(source,{...pose,...baseOptions}),1,baseOptions);

test('transfer the selected filtered pose, every support and the exact atom allocation through a real recipe ZIP',async()=>{
    const source=slab(),before=structuredClone(source);
    const generated=await generateAdsorption(source,{...pose,...baseOptions});
    const step=recipeAdsorptionStep(generated,1,baseOptions), {binding}=step;
    assert.deepEqual([step.adsorbate,step.site,step.height,binding.tilt,binding.azimuth,binding.count,binding.layer,binding.cutoff],
        ['CHO','top',2.15,35,60,2,.22,3.1]);
    assert.equal(Object.hasOwn(step,'candidate'),false);
    assert.deepEqual(binding.sites.map(s=>s.support[0].id),[4,3]);
    const run=await replayModelRecipe(source,single(step),baseOptions);
    const added=adsorptionFrame(generated,1).atoms.slice(4);
    assert.deepEqual(run.variants[0].frame.atoms.slice(4),added);
    assert.deepEqual(added.map(a=>a.id),[6,8,10,11,12,13]);
    const files=fixtures.zipEntries((await packModelRecipes(run)).bytes);
    const saved=files.get('recipe.json');
    const repeated=await replayModelRecipe(source,saved,baseOptions);
    assert.deepEqual(run.variants,repeated.variants);
    const manifest=JSON.parse(files.get('manifest.json'));
    assert.deepEqual(manifest.models[0].steps[0].details.verifiedSites,JSON.parse(saved).steps[0].binding.sites);
    const frame=parseStructure(files.get('001/structure.extxyz'),'extxyz').getFrame(0);
    for(const [i,a] of frame.atoms.slice(4).entries())
        assert.ok(Math.hypot(...a.position.map((v,j)=>v-added[i].position[j]))<1e-8);
    assert.deepEqual(source,before);
    assert.throws(()=>recipeAdsorptionStep(generated,1),/预览已变化/);
    assert.throws(()=>recipeAdsorptionStep(generated,99));
    const blocked=await generateAdsorption(source,{site:'top',height:.1});
    assert.throws(()=>recipeAdsorptionStep(blocked,0),/短接触/);
    source.atoms[2].element='Ni'; // same object and position, changed support species
    assert.throws(()=>recipeAdsorptionStep(generated,1,baseOptions),/预览已变化/);
});

test('verify all support atoms, not only the seed, even after an explicit source rebind or a preceding operation',async()=>{
    const source=slab(),step=await selected(source);
    for(const mutate of [
        s=>s.atoms[2].id=13, s=>s.atoms[2].element='Ni', s=>s.atoms[2].position[0]+=.4,
        s=>s.atoms[2].id='3', s=>s.atoms[2].position[2]-=1, s=>s.cell[0][0]+=1
    ]) {
        const other=structuredClone(source);
        mutate(other);
        await assert.rejects(replayModelRecipe(other,single(step),baseOptions),/重新生成并带入/);
    }
    await assert.rejects(replayModelRecipe(source,{version:1,steps:[{op:'supercell',repeats:[2,1,1]},step]},baseOptions),/面内晶格/);
    const reordered=structuredClone(source);
    reordered.atoms.reverse();
    const replay=await replayModelRecipe(reordered,single(step),baseOptions);
    assert.deepEqual(replay.variants[0].steps[0].details.supportIds,[4,3]);
    const held=await replayModelRecipe(source,{version:1,steps:[{op:'fixBottom',count:1,tolerance:.15},step]},baseOptions);
    assert.deepEqual(held.variants[0].steps.at(-1).details.supportIds,[4,3]);
});

test('surface images disambiguate multiple sites of the same kind with identical IDs',async()=>{
    const source={units:'angstrom',pbc:[true,true,false],cell:[[2.6,0,0],[0,2.6,0],[0,0,20]],
        atoms:[{id:'9007199254740993',element:'Cu',position:[0,0,6]}]};
    const run=await generateAdsorption(source,{site:'bridge'});
    assert.equal(run.candidates.length,2);
    const step=recipeAdsorptionStep(run,1);
    step.binding.sites[0].support.reverse();
    const actual=await replayModelRecipe(source,single(step));
    assert.deepEqual(actual.variants[0].frame.atoms.slice(1),run.candidates[1].added);
    const wrong=structuredClone(step);
    wrong.binding.sites[0].support=recipeAdsorptionStep(run,0).binding.sites[0].support;
    await assert.rejects(replayModelRecipe(source,single(wrong)),/周期像/);
    const hollow=recipeAdsorptionStep(await generateAdsorption(source,{site:'hollow'}),0);
    assert.equal(hollow.binding.sites[0].support.length,4);
    await replayModelRecipe(source,single(hollow));
    hollow.binding.sites[0].support[1]=hollow.binding.sites[0].support[0];
    assert.throws(()=>validateModelRecipe(single(hollow)),/重复/);
});

test('closed v1 binding schema refuses mixed ordinals, repeated or missing sites, arbitrary coordinates and bad parameters',async()=>{
    const step=await selected(slab());
    for(const mutate of [
        (b,s)=>s.candidate=2,b=>b.count=1,b=>b.count=9,b=>b.sites[1]=b.sites[0],b=>b.sites[0].support=[],
        b=>b.sites[0].point=[1,2,3],b=>b.sites[0].support[0].id='../local',b=>b.sites[0].support[0].element='Qq',
        b=>b.sites[1].support[0].shift=[0,.1,0],b=>b.sites[1].support[0].shift=[0,0,1],
        b=>b.tilt=91,b=>b.azimuth=360,b=>b.layer=2,b=>b.cutoff=.1,b=>b.surface[0]=[0,0,0],b=>b.sites[0].uv=[1,NaN],
        b=>b.sites[0].support[0].command='test',b=>delete b.sites[0].support[0].id,
        b=>Object.defineProperty(b.sites[0],'uv',{get:()=>{throw Error('unexpected getter');}})
    ]) {
        const copy=structuredClone(step);
        mutate(copy.binding,copy);
        assert.throws(()=>validateModelRecipe(single(copy)),e=>e.message!=='unexpected getter');
    }
    const old=single({op:'adsorb',adsorbate:'CO',site:'top',height:1.85,candidate:2});
    assert.deepEqual(validateModelRecipe(recipeText(old)),old);
    const legacy=await replayModelRecipe(slab(),old);
    assert.equal(legacy.variants[0].frame.atoms.length,6);
    assert.deepEqual(legacy.variants[0].steps[0].details.supportIds,[4]);
});

test('bound height sweep isolates a collision; retry leaves the other selected molecules and models untouched',async()=>{
    const source=slab(),step=await selected(source);
    const run=await replayModelRecipe(source,{...single(step),sweep:{step:1,field:'height',values:[2.15,.1,2.4]}},
        {...baseOptions,allowPartial:true});
    assert.match(run.variants[1].failure.message,/短接触/);
    assert.equal(run.variants[1].frame,undefined);
    await assert.rejects(packModelRecipes(run),/排除/);
    const repaired=await retryModelVariant(run,1,2.3);
    for(const i of [0,2]) assert.equal(repaired.variants[i],run.variants[i]);
    for(const v of repaired.variants) assert.deepEqual(v.steps[0].details.supportIds,[4,3]);
    assert.ok(Math.abs(repaired.variants[1].frame.atoms[4].position[2]-7.3)<1e-8);
});

test('eight hollow sites with long string IDs can be saved and re-imported within the v1 file cap',async()=>{
    const source={units:'angstrom',pbc:[true,true,false],cell:[[12,0,0],[0,12,0],[0,0,20]],
        atoms:Array.from({length:16},(_,i)=>({id:i+'_'+('铜'.repeat(76)),element:'Cu',
            position:[i%4*3,Math.floor(i/4)*3,6]}))};
    const step=recipeAdsorptionStep(await generateAdsorption(source,{site:'hollow',counts:[8]}),0);
    const run=await replayModelRecipe(source,single(step));
    const files=fixtures.zipEntries((await packModelRecipes(run,{recipeOnly:true})).bytes);
    const json=files.get('recipe.json');
    assert.ok(Buffer.byteLength(json)<=16384);
    assert.deepEqual(validateModelRecipe(json),JSON.parse(JSON.stringify(run.recipe)));
    assert.equal((await replayModelRecipe(source,json)).variants[0].frame.atoms.length,32);
});
