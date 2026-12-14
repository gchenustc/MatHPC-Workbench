import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateModelRecipe,replayModelRecipe,packModelRecipes} from '../../web/structure/model-recipes.mjs';
import {parseStructure} from '../../web/structure/index.mjs';

const lattice={constraintBasis:'lattice'};
const slab={op:'slab',indices:[1,1,1],layers:4,vacuum:15};
const fix={op:'fixBottom',count:2,tolerance:.15};
const co={op:'adsorb',adsorbate:'CO',site:'top',height:1.85};
const expand={op:'supercell',repeats:[2,1,1]};
const batch={version:1,steps:[slab,fix,co],sweep:{step:1,field:'layers',values:[4,5]}};
const single=(...steps)=>({version:1,steps});
const fcc=()=>{
    const a=3.61;
    return {units:'angstrom',pbc:[true,true,true],cell:[[a,0,0],[0,a,0],[0,0,a]],
        atoms:[[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]].map((v,i)=>({position:v.map(x=>x*a),id:i+1,element:'Cu'}))};
};
const readFiles=bytes=>{
    const data=Buffer.from(bytes), files=new Map();
    let pos=0;
    while(data.readUInt32LE(pos)===0x04034b50) {
        const size=data.readUInt32LE(pos+18), start=pos+30, end=start+data.readUInt16LE(pos+26);
        const name=data.toString('utf8',start,end), offset=end+data.readUInt16LE(pos+28);
        assert.ok(!files.has(name));
        files.set(name,data.toString('utf8',offset,offset+size));
        pos=offset+size;
    }
    assert.equal(data.readUInt32LE(pos),0x02014b50);
    return files;
};
test('recipe schema rejects unknown operations, fields, invalid numbers, order, variants and prototype keys',()=>{
    for(const bad of [
        {version:2,steps:[slab]},single(),single({op:'shell'}),single(slab,slab),single(co,expand),single({...fix,count:1.5}),
        single({...slab,layers:'3'}),single({...slab,indices:[0,0,0]}),single({...slab,indices:[1,2,1.25]}),
        single({...slab,vacuum:Infinity}),single({...slab,indices:[1,,2]}),single({...expand,repeats:[1,2,0]}),
        single({...co,adsorbate:'Other'}),single({...co,site:'all'}),single({...co,script:'x'}),
        {...batch,sourceId:'bad'}, {...batch,sweep:{step:2,field:'layers',values:[4,5]}},
        {...batch,sweep:{step:1,field:'layers',values:[1,1]}},
        {...batch,sweep:{step:1,field:'layers',values:[1,2,3,4,5,6,7,8,9]}},
        {...batch,sweep:{step:1,field:'indices',values:[[1,1,1],[0,0,0]]}},
        '{"version":1,"steps":[{"op":"fixBottom","count":1,"tolerance":0.1,"__proto__":{}}]}',
        '{"version":1,"steps":[{"op":"supercell","repeats":[2,1,1]}],"path":"../x"}',
        ' '.repeat(16385),'{broken json'
    ]) assert.throws(()=>validateModelRecipe(bad));
    assert.deepEqual(validateModelRecipe(JSON.stringify(single(slab))),single(slab));
});
test('Cu (111) sweep: reproducible counts, binding, constraints and isolated snapshots',async()=>{
    const source=fcc(), before=structuredClone(source);
    const run=await replayModelRecipe(source,batch,{...lattice,reservedIds:[5,'6',17]});
    assert.match(run.recipe.sourceId,/^[a-f0-9]{64}$/);
    assert.deepEqual(source,before);
    assert.deepEqual(run.variants.map(v=>v.frame.atoms.length),[18,22]);
    for(const [i,v] of run.variants.entries()) {
        assert.deepEqual(v.frame.pbc,[true,true,false]);
        const [cut,held,added]=v.steps;
        assert.equal(cut.details.planes,4+i);
        assert.equal(held.changedIds.length,8);
        assert.equal(held.details.held.length,8);
        assert.equal(added.addedIds.length,2);
        assert.equal(added.details.supportIds.length,1);
        assert.ok(cut.frame.atoms.every(a=>a.movable==null));
        assert.equal(added.frame.atoms.filter(a=>a.movable.every(flag=>!flag)).length,8);
        assert.deepEqual(v.frame.atoms.slice(-2).map(a=>a.element),['C','O']);
        assert.ok(v.frame.atoms.every(a=>![5,6,17].includes(a.id)));
    }
    const repeated=await replayModelRecipe(source,JSON.stringify(run.recipe),{...lattice,reservedIds:['6',17,5]});
    assert.deepEqual(run.variants,repeated.variants);
});
test('rejects mismatched source, stale output, unknown elements, occupancy and topology',async()=>{
    const source=fcc(), run=await replayModelRecipe(source,single(expand),lattice);
    for(const change of [
        f=>f.atoms.reverse(),f=>f.atoms[0].element='Ni',f=>f.atoms[0].element='Qq',
        f=>f.atoms[0].occupancy=.5,f=>f.atoms[0].position[0]=.2,f=>f.cell[0][0]=4.0,
        f=>f.atoms[0].movable=[true,false,true],f=>f.lammps=true,f=>f.pdbBonds=[[1,2]],f=>f.pbcKnown=[true,false,true]
    ]) {
        const other=fcc();change(other);
        await assert.rejects(replayModelRecipe(other,run.recipe,lattice));
    }
    run.variants[0].frame.atoms[0].position[0]=2;
    await assert.rejects(packModelRecipes(run));
    assert.deepEqual(source,fcc());
});
test('no stale calculation properties or masks aliased across atoms, variants or source',async()=>{
    const source=fcc();
    Object.assign(source,{energy:-20,step:50,symmetry:'Fm-3m',forceUnit:'eV/angstrom'});
    Object.assign(source.atoms[0],{movable:[true,true,true],force:[1,0,0],charge:.2});
    const run=await replayModelRecipe(source,{...batch,steps:[slab]},lattice);
    const [first,second]=run.variants.map(v=>v.frame);
    for(const key of ['energy','step','symmetry','forceUnit']) assert.equal(first[key],undefined);
    assert.equal(first.atoms[0].charge,undefined);
    assert.equal(first.atoms[0].force,undefined);
    first.atoms[0].movable[0]=false;
    for(const atom of [source.atoms[0],first.atoms[4],second.atoms[0]]) assert.equal(atom.movable[0],true);
});
test('rotated slab: group bottom planes by normal and full tolerance, preserve other partial masks',async()=>{
    const source={cell:[[0,3,0],[0,0,4],[16,0,0]],units:'angstrom',pbc:[true,true,false],origin:[2,0,0],
        atoms:[4,4.09,4.18,6].map((x,i)=>({id:i+1,element:'Cu',position:[x,i*.7,2],movable:[true,false,true]}))};
    const run=await replayModelRecipe(source,single({...fix,count:1,tolerance:.1}),lattice);
    assert.deepEqual(run.variants[0].steps[0].details.held,[1,2]);
    assert.deepEqual(run.variants[0].frame.atoms[2].movable,[true,false,true]);
    await assert.rejects(packModelRecipes(run,{format:'extxyz'}));
    await assert.rejects(replayModelRecipe(source,single({...fix,count:6}),lattice));
    await assert.rejects(replayModelRecipe(source,single({...expand,repeats:[1,1,2]}),lattice));
    await assert.rejects(replayModelRecipe(source,single(slab),lattice));
});
test('check complete budget before first step; abort, blocked contact and failed variant produce no partial result',async()=>{
    const source=fcc(), before=structuredClone(source);
    let progress=0;
    await assert.rejects(replayModelRecipe(source,{...batch,steps:[slab,{...expand,repeats:[8,8,1]}],
        sweep:{step:1,field:'layers',values:[1,64]}},{onProgress:()=>progress++}));
    assert.equal(progress,0);
    const controller=new AbortController();
    await assert.rejects(replayModelRecipe(source,batch,{signal:controller.signal,onProgress:()=>controller.abort()}),{name:'AbortError'});
    await assert.rejects(replayModelRecipe(source,single(slab,{...co,height:.1})));
    await assert.rejects(replayModelRecipe(source,{...batch,sweep:{step:1,field:'layers',values:[4,1]}}));
    assert.deepEqual(source,before);
});
test('recipe-only and batch archives: constrained ExtXYZ, confirmed POSCAR, documented grouping and order',async()=>{
    const run=await replayModelRecipe(fcc(),batch,lattice);
    const raw=readFiles((await packModelRecipes(run,{recipeOnly:true})).bytes);
    assert.deepEqual([...raw.keys()],['recipe.json']);
    assert.deepEqual(JSON.parse(raw.get('recipe.json')),run.recipe);
    await assert.rejects(packModelRecipes(run,{format:'poscar'}));
    for(const format of ['extxyz','poscar']) {
        const files=readFiles((await packModelRecipes(run,{format,confirmPeriodic:true})).bytes);
        assert.equal(files.size,4);
        const manifest=JSON.parse(files.get('manifest.json'));
        assert.equal(manifest.models.length,2);
        for(const [i,model] of manifest.models.entries()) {
            const output=parseStructure(files.get(model.file),format).getFrame(0);
            assert.deepEqual(output.pbc,[true,true,format==='poscar']);
            assert.deepEqual(output.atoms.map(a=>a.element),model.outputElements);
            assert.equal(output.atoms.filter(a=>a.movable.every(v=>!v)).length,8);
            assert.equal(output.atoms.length,18+i*4);
            assert.equal(model.steps.length,3);
            assert.ok(model.steps.every(s=>!('frame' in s)));
        }
    }
    assert.deepEqual(run.variants[0].frame.pbc,[true,true,false]);
});
