import {test} from 'node:test';
import assert from 'node:assert/strict';
import fixtures from './modeling-acceptance-fixtures.cjs';
import {parseStructure} from '../../web/structure/index.mjs';
import {replayModelRecipe,retryModelVariant,packModelRecipes} from '../../web/structure/model-recipes.mjs';
import {reviewModelRecipes} from '../../web/structure/model-recipes-review.mjs';

const {bulk,recipe,zipEntries}=fixtures;
const fresh=()=>parseStructure(bulk,'poscar').getFrame(0);
const sweep=(values=[4,1,5])=>({...recipe,sweep:{...recipe.sweep,values}});
const isolated={allowPartial:true,constraintBasis:'lattice'};

test('a failed middle case preserves both neighbours; only the corrected case runs again',async()=>{
    const source=fresh(), original=structuredClone(source);
    const run=await replayModelRecipe(source,sweep(),isolated);
    assert.equal(run.variants[1].failure.step,2);
    assert.equal(run.variants[1].frame,undefined);
    assert.equal(run.variants[1].steps,undefined);
    const checks=reviewModelRecipes(run);
    assert.deepEqual(checks.map(c=>c.canExport),[true,false,true]);
    assert.deepEqual(checks.map(c=>c.cut?.planes),[4,undefined,5]);
    assert.equal(checks[0].fixed,8);
    assert.ok(checks[0].adsorbateDistance>0);
    assert.ok(checks[0].closest.distance>0);
    const steps=[];
    const next=await retryModelVariant(run,1,6,{onProgress:p=>steps.push(p.variant)});
    assert.deepEqual(steps,[2,2,2]);
    assert.equal(next.variants[0],run.variants[0]);
    assert.equal(next.variants[2],run.variants[2]);
    assert.deepEqual(run.recipe.sweep.values,[4,1,5]);
    assert.deepEqual(next.recipe.sweep.values,[4,6,5]);
    assert.deepEqual(next.variants,(await replayModelRecipe(source,next.recipe,isolated)).variants);
    assert.deepEqual(source,original);
});

test('partial ZIP is explicit, preserves numbering and accounts for excluded models',async()=>{
    const run=await replayModelRecipe(fresh(),sweep(),isolated);
    await assert.rejects(packModelRecipes(run));
    await assert.rejects(packModelRecipes(run,{format:'poscar',confirmExclusions:true}));
    await assert.rejects(packModelRecipes(run,{format:'poscar',confirmPeriodic:true}));
    const files=zipEntries((await packModelRecipes(run,{format:'poscar',confirmPeriodic:true,confirmExclusions:true})).bytes);
    assert.ok(files.has('001/POSCAR')&&files.has('003/POSCAR')&&!files.has('002/POSCAR'));
    const manifest=JSON.parse(files.get('manifest.json'));
    assert.deepEqual(manifest.models.map(m=>m.model),[1,3]);
    assert.equal(manifest.cases[1].status,'failed');
    assert.equal(manifest.cases[1].value,1);
    assert.equal(manifest.cases[1].failure.step,2);
    assert.equal(manifest.cases[0].preflight.precision,12);
    assert.ok(manifest.cases[0].preflight.skipped.includes('spec-missing'));
    assert.equal(manifest.cases[0].preflight.pbc[2],true);
    assert.equal(run.variants[0].frame.pbc[2],false);
    const none=await replayModelRecipe(fresh(),sweep([1,2]),isolated);
    await assert.rejects(packModelRecipes(none,{confirmExclusions:true}));
    assert.equal(zipEntries((await packModelRecipes(none,{recipeOnly:true})).bytes).size,1);
});

test('retry rejects duplicate values, stale outputs, changed source, wrong targets and cancellation',async()=>{
    const run=await replayModelRecipe(fresh(),sweep(),isolated);
    for(const [i,n] of [[1,4],[0,3],[1,100],[3,3]]) await assert.rejects(retryModelVariant(run,i,n));
    const controller=new AbortController();
    await assert.rejects(retryModelVariant(run,1,3,{signal:controller.signal,onProgress:()=>controller.abort()}),{name:'AbortError'});
    await assert.rejects(retryModelVariant(run,1,3,{reservedIds:['new']}));
    run.source.atoms[1].position[0]+=.01;
    await assert.rejects(retryModelVariant(run,1,3));
    const edited=await replayModelRecipe(fresh(),sweep(),isolated);
    edited.variants[0].frame.atoms[0].position[0]+=.01;
    await assert.rejects(retryModelVariant(edited,1,3));
    await assert.rejects(packModelRecipes(edited,{confirmExclusions:true}));
});

test('review uses actual termination composition and selected output PBC without changing previews',async()=>{
    const seed={units:'angstrom',pbc:[true,true,true],cell:[[3,0,0],[0,3,0],[0,0,4]],
        atoms:[{id:1,element:'Si',position:[0,0,0]},{id:2,element:'Ge',position:[1,1,2.2]}]};
    const steps=[{op:'slab',indices:[0,0,1],layers:2,placement:'bottom',vacuum:.2}];
    const run=await replayModelRecipe(seed,{version:1,steps,sweep:{step:1,field:'termination',values:[0,.25,.75]}},isolated);
    const snapshot=structuredClone(run), ext=reviewModelRecipes(run), pos=reviewModelRecipes(run,'poscar');
    assert.deepEqual(ext.map(c=>c.cut.offset),[0,.25,.75]);
    assert.deepEqual(ext.map(c=>c.cut.top[0][0]),['Ge','Si','Ge']);
    assert.deepEqual(ext.map(c=>c.cut.bottom[0][0]),['Si','Ge','Si']);
    assert.ok(ext.every(c=>c.status==='warning'&&c.preflight.issues.some(i=>i.code==='vacuum-small')));
    assert.ok(pos.every(c=>c.preflight.pbc[2]&&c.preflight.potentialOrder==='missing'));
    assert.ok(ext.every((c,i)=>c.closest.distance>pos[i].closest.distance));
    assert.deepEqual(run,snapshot);
});

test('incompatible partial masks cannot be exported even with exclusion consent',async()=>{
    const source=fresh();
    source.atoms[0].movable=[true,false,true];
    const run=await replayModelRecipe(source,{version:1,steps:[{op:'supercell',repeats:[2,1,1]}]},isolated);
    const [ext]=reviewModelRecipes(run),[pos]=reviewModelRecipes(run,'poscar');
    assert.equal(ext.status,'blocked');
    assert.ok(ext.preflight.issues.some(i=>i.code==='constraint-basis'));
    assert.equal(pos.canExport,true);
    await assert.rejects(packModelRecipes(run,{confirmExclusions:true}));
});
