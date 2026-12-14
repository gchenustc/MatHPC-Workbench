import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateModelRecipe,replayModelRecipe,packModelRecipes} from '../../web/structure/model-recipes.mjs';

const recipe=(...steps)=>({version:1,steps});
const slab={op:'slab',indices:[1,-1,1],layers:4,vacuum:15};
const fixed={op:'fixBottom',count:1,tolerance:.15};
const allFixed=[false,false,false];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
function copper() {
    const a=3.61, origin=[2,-2,5];
    return {units:'angstrom',origin,pbc:[true,true,true],cell:[[a,0,0],[0,a,0],[0,0,a]],
        atoms:[[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]].map((v,i)=>({
            id:i+1,element:'Cu',position:v.map((x,j)=>x*a+origin[j])}))};
}
// Left-handed tilted cell: +c faces -X. Input order, IDs and world Z are
// deliberately unrelated to the ordering of the projected layers.
function silicon(levels) {
    return {units:'angstrom',pbc:[true,true,false],origin:[9,3,-5],cell:[[0,4,0],[0,0,5],[-40,.7,-.3]],
        atoms:levels.map((h,i)=>({id:'Si'+(levels.length-i),element:'Si',position:[9-h,3+(i%4),-5+i%5]}))};
}
async function select(source,options) {
    const run=await replayModelRecipe(source,recipe({...fixed,...options}),{constraintBasis:'lattice'});
    return run.variants[0].steps[0];
}

test('v1 defaults keep the legacy encoding; reject malformed options and mode-specific bounds',()=>{
    const legacy=recipe(slab,fixed);
    assert.equal(JSON.stringify(validateModelRecipe(recipe({...slab,placement:'center'},
        {...fixed,region:'bottom',mode:'layers'}))),JSON.stringify(legacy));
    const extended=recipe({...slab,placement:'bottom'},{...fixed,count:12.5,region:'middle',mode:'percent'});
    assert.deepEqual(validateModelRecipe(JSON.stringify(extended)),extended);
    for(const placement of [null,undefined,0,'upper','split','middle',{}])
        assert.throws(()=>validateModelRecipe(recipe({...slab,placement})));
    for(const bad of [{region:null},{region:'center'},{mode:'atom'},{mode:undefined},{mode:'percent',count:0},
        {mode:'percent',count:'10'},{mode:'percent',count:Infinity},{mode:'percent',count:100.01},
        {mode:'atoms',count:1.2},{mode:'atoms',count:4097},{mode:'atoms',count:0},{mode:'layers',count:65},
        {mode:'atoms',tolerance:NaN},{mode:'percent',tolerance:-1},{mode:'layers',tolerance:2.01},{placement:'bottom'}])
        assert.throws(()=>validateModelRecipe(recipe({...fixed,...bad})));
    for(const [mode,count] of [['layers',64],['percent',.01],['percent',100],['atoms',4096]])
        assert.equal(validateModelRecipe(recipe({...fixed,mode,count})).steps[0].count,count);
});

test('Cu (1 -1 1): measure the actual vacuum across placements, sweeps and supercells; middle is translation invariant',async()=>{
    const source=copper(), before=structuredClone(source);
    let baseline;
    for(const placement of ['center','bottom']) {
        const input=recipe({...slab,placement},{op:'supercell',repeats:[2,1,1]},
            {...fixed,region:'middle',mode:'atoms',count:3});
        input.sweep={step:1,field:'vacuum',values:[12,17]};
        const run=await replayModelRecipe(source,input);
        assert.deepEqual((await replayModelRecipe(source,JSON.stringify(run.recipe))).variants,run.variants);
        for(const [k,variant] of run.variants.entries()) {
            const [cut,,locked]=variant.steps, vacuum=input.sweep.values[k], lower=placement==='bottom'?0:vacuum/2;
            const project=([x,y,z])=>(x-y+z)/Math.sqrt(3); // independent of the engine normal
            for(const {frame} of [cut,locked]) {
                const z=frame.atoms.map(a=>project(a.position)-project(frame.origin));
                near(Math.min(...z),lower);
                near(project(frame.cell[2])-Math.max(...z),vacuum-lower);
                near(locked.details.midpoint,(Math.max(...z)+Math.min(...z))/2);
            }
            assert.equal(cut.details.placement,placement);
            near(cut.details.lowerGap,lower);near(cut.details.upperGap,vacuum-lower);
            assert.equal(locked.details.held.length,3);
            baseline??=locked.details.held;
            assert.deepEqual(locked.details.held,baseline);
        }
        assert.ok((await packModelRecipes(run)).bytes.byteLength>0);
        run.variants[0].steps[0].details.placement='altered';
        await assert.rejects(packModelRecipes(run));
    }
    assert.deepEqual(source,before);
});

test('middle fixes whole planes by their mean, not by world Z, atom index or vacuum center',async()=>{
    const source=silicon([6,2,0,4,2,4,0,6]);
    const one=await select(source,{region:'middle'});
    near(one.details.midpoint,3);
    assert.deepEqual(one.details.heights,[0,2,4,6]);
    assert.deepEqual(one.details.held,['Si7','Si4']); // equal distance, prefer lower
    assert.deepEqual((await select(source,{region:'middle',count:2})).details.held,['Si7','Si4','Si5','Si3']);
    assert.deepEqual((await select(source,{})).details.held,['Si6','Si2']);
    const rumpled=silicon([0,2.90,3.04,5,6]);
    assert.deepEqual((await select(rumpled,{region:'middle'})).details.held,['Si4','Si3']);
    const skewed=silicon([0,2.8,2.94,3.17,6]);
    assert.deepEqual((await select(skewed,{region:'middle'})).details.held,['Si4','Si3']);
});

test('atom counts and percentages can split planes; ties use input order without losing earlier masks',async()=>{
    const source=silicon([6,2,0,4,2,4,0,6]);
    source.atoms[0].movable=[true,false,true];
    for(const i of [4,6]) source.atoms[i].movable=[...allFixed];
    const before=structuredClone(source);
    for(const region of ['bottom','middle']) {
        const expected=region==='bottom'?['Si6','Si2','Si7']:['Si7','Si4','Si5'];
        for(const [mode,count,tolerance] of [['atoms',3,0],['percent',25.01,2]]) {
            const step=await select(source,{mode,count,region,tolerance});
            assert.deepEqual(step.details.held,expected);
            assert.equal(step.details.newlyFixed,2);
            assert.equal(step.details.totalFixed,4);
            assert.equal(step.changedIds.length,2);
            for(const [i,a] of step.frame.atoms.entries())
                assert.deepEqual(a.movable,expected.includes(a.id)?allFixed:source.atoms[i].movable??[true,true,true]);
        }
    }
    assert.deepEqual(source,before);
});

test('fractional percentages round up once, including exact decimal thresholds on a single plane',async()=>{
    const source=silicon(Array(250).fill(2));
    source.cell[0][1]=50;
    source.cell[1][2]=50;
    source.atoms.forEach((a,i)=>{a.position=[7,3+3*(i%16),-5+3*Math.floor(i/16)];});
    for(const [count,quota] of [[.001,1],[64.4,161],[64.40001,162]]) {
        const {details}=await select(source,{mode:'percent',count});
        assert.deepEqual(details.held,source.atoms.slice(0,quota).map(a=>a.id));
    }
    await assert.rejects(select(source,{mode:'layers'}));
});

test('reject all-frozen models, insufficient periodic gap, degenerate cells and nonfinite projections',async()=>{
    const source=silicon([0,2,4,6]);
    for(const [mode,count] of [['layers',4],['atoms',4],['atoms',5],['percent',75.1],['percent',100]])
        await assert.rejects(select(source,{region:'middle',mode,count}));
    source.atoms[3].movable=[...allFixed];
    await assert.rejects(select(source,{mode:'atoms',count:3}));
    for(const change of [
        f=>{f.pbc[2]=true;f.cell[2][0]=-9;},f=>f.cell[0]=[0,0,0],f=>f.cell[2][2]=NaN,
        f=>f.atoms[1].position[0]=Infinity,f=>f.cell=f.cell.map(row=>row.map(x=>x*1e200)),
        f=>{f.origin[0]=-1e308;f.atoms[0].position[0]=1e308;}
    ]) {
        const bad=silicon([0,2,4,6]);change(bad);
        await assert.rejects(select(bad,{region:'middle',mode:'percent',count:25}));
    }
});


test('offset batch replays both actual terminations, includes zero and preserves the legacy encoding',async()=>{
    const source={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell:[[3,0,0],[0,3,0],[0,0,4]],
        atoms:[{id:1,element:'Si',position:[0,0,0]},{id:2,element:'Ge',position:[1,1,2.2]}]};
    const base={...slab,indices:[0,0,1],layers:2,placement:'bottom'};
    assert.deepEqual(validateModelRecipe(recipe({...base,termination:0})),recipe(base));
    for(const n of [1,-.01,'0.25',null,NaN,Infinity]) assert.throws(()=>validateModelRecipe(recipe({...base,termination:n})));
    const sweep={...recipe(base),sweep:{step:1,field:'termination',values:[0,.25,.75]}};
    assert.deepEqual(validateModelRecipe(sweep),sweep);
    assert.throws(()=>validateModelRecipe({...sweep,sweep:{...sweep.sweep,values:[0,0]}}));
    assert.throws(()=>validateModelRecipe({...sweep,steps:[fixed]}));
    const run=await replayModelRecipe(source,sweep);
    assert.deepEqual(run.variants.map(v=>v.steps[0].details.termination),[0,.25,.75]);
    assert.deepEqual(run.variants.map(v=>v.steps[0].details.bottom),[[['Si',1]],[['Ge',1]],[['Si',1]]]);
    assert.deepEqual(run.variants.map(v=>v.steps[0].details.top),[[['Ge',1]],[['Si',1]],[['Ge',1]]]);
    for(const {steps:[{details:d}]} of run.variants){near(d.lowerGap,0);near(d.upperGap,15);}
    const single=await replayModelRecipe(source,recipe({...base,termination:.25}));
    const replay=await replayModelRecipe(source,JSON.stringify(single.recipe));
    assert.deepEqual(single.variants[0].frame,replay.variants[0].frame);
    assert.equal(replay.recipe.steps[0].termination,.25);
});
