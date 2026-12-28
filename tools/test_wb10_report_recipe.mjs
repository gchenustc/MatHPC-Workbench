import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inspectInputParameterRecipe,serializeInputParameterRecipe} from '../web/structure/input-parameter-recipe.mjs';
const recipe=(engine,target,values,extra={})=>JSON.stringify({format:'mathpc-input-recipe',schema:1,engine,target,values,...extra});

test('recipe export uses only fixed scalar fields and ignores metadata and getters',()=>{
    const touch=()=>{throw Error('data must not be accessed');};
    const exported=serializeInputParameterRecipe({engine:'vasp',target:'5.4.4',values:{
        ediff:'1e-6',nelm:'120',get host(){return touch();},get cwd(){return touch();},get WAVECAR(){return touch();}
    }});
    assert.deepEqual(JSON.parse(exported),{format:'mathpc-input-recipe',schema:1,engine:'vasp',target:'5.4.4',
        values:{ediff:1e-6,nelm:120}});
    assert.equal(serializeInputParameterRecipe({engine:'cp2k',target:'9.1',values:{epsScf:'1e-1000',maxScf:'ten'}}),null);
    assert.equal(serializeInputParameterRecipe({engine:'lammps',target:'29Aug2024',values:{thermo:100}}),null);
    assert.equal(serializeInputParameterRecipe({engine:'vasp',target:'C:/Users/private',values:{ediff:.1}}),null);
    assert.deepEqual(JSON.parse(serializeInputParameterRecipe({engine:'lammps',target:'22jul2025-u4',values:{thermoPressureTensor:false}})),
        {format:'mathpc-input-recipe',schema:1,engine:'lammps',target:'22Jul2025 Update 4',values:{thermoPressureTensor:false}});
});

test('recipe import only previews actual differences, preserves types, and allows validated VASP version pairs',()=>{
    const editor={engine:'vasp',target:'5.4.4',values:{ediff:'1e-6',nelm:120}};
    const before=structuredClone(editor);
    const result=inspectInputParameterRecipe(recipe('vasp','6.4.3',{ediff:5e-7,nelm:120}),editor);
    assert.deepEqual(result.issues,[]);
    assert.equal(result.sourceTarget,'6.4.3');assert.equal(result.target,'5.4.4');
    assert.deepEqual(result.changes.map(({key,before,value})=>({key,before,value})),[{key:'ediff',before:1e-6,value:5e-7}]);
    assert.deepEqual(editor,before);
    assert.deepEqual(inspectInputParameterRecipe(recipe('vasp','5.4.4',{ediff:1e-6,nelm:120}),editor).changes,[]);
    const cp2k={engine:'cp2k',target:'9.1',values:{epsScf:1e-6,maxScf:100}};
    assert.equal(inspectInputParameterRecipe(recipe('cp2k','9.1',{epsScf:1e-7,maxScf:160}),cp2k).changes.length,2);
    const lammps={engine:'lammps',target:'22Jul2025',values:{thermo:100,thermoCell:false,thermoPressureTensor:false}};
    assert.equal(inspectInputParameterRecipe(recipe('lammps','22Jul2025',{thermoCell:true}),lammps).changes[0].value,true);
    assert.equal(inspectInputParameterRecipe(recipe('lammps','22Jul2025 Update 4',{thermoCell:true}),lammps).issues[0].code,'mismatch');
});

test('6.6.1 VASP recipe round-trips while unlisted targets remain rejected',()=>{
    const encoded=serializeInputParameterRecipe({engine:'vasp',target:'6.6.1',values:{ediff:'1e-6',nelm:'120'}});
    assert.ok(encoded);
    assert.deepEqual(JSON.parse(encoded),{format:'mathpc-input-recipe',schema:1,engine:'vasp',target:'6.6.1',
        values:{ediff:1e-6,nelm:120}});
    const imported=inspectInputParameterRecipe(encoded,{engine:'vasp',target:'6.6.1',values:{ediff:1e-5,nelm:60}});
    assert.deepEqual(imported.issues,[]);
    assert.deepEqual(imported.changes.map(({key,value})=>[key,value]),[['ediff',1e-6],['nelm',120]]);
    const unsupported=inspectInputParameterRecipe(recipe('vasp','6.6.2',{ediff:1e-6}),
        {engine:'vasp',target:'6.6.1',values:{ediff:1e-5}});
    assert.ok(unsupported.issues.some(issue=>issue.code==='target'));
    assert.deepEqual(unsupported.changes,[]);
});

test('recipe rejects stale engine/schema/version, duplicate keys, invalid values and unknown input without disclosure',()=>{
    const editor={engine:'vasp',target:'5.4.4',values:{ediff:'1e-6',nelm:120}};
    for(const [source,reason] of [
        ['X'.repeat(12289),'size'],
        [{},'size'],
        ['[0,false]','json'],
        [recipe('lammps','22Jul2025',{thermo:1}),'engine'],
        [recipe('vasp','5.4.4',{ediff:1e-6},{schema:2}),'schema'],
        [recipe('vasp','6.98.4',{ediff:1e-6}),'target'],
        [recipe('vasp','6.4.3',{ediff:0,nelm:'5'}),'invalid'],
        [recipe('vasp','6.4.3',{}),'values'],
        [recipe('vasp','6.4.3',{ediff:1e-5,encut:600}),'unknown'],
        [recipe('vasp','6.4.3',{ediff:1e-5},{password:'sample-secret-never-render',homePath:'C:/Users/synthetic-customer'}),'unknown'],
        [recipe('vasp','6.4.3',{ediff:1e-5}).replace('"ediff":0.00001','"ediff":0.00001,"e\\u0064iff":1e-4'),'duplicate'],
        [recipe('vasp','6.4.3',{ediff:1e-5}).replace('"values":','"values":{},"values":'),'duplicate']
    ]){
        const result=inspectInputParameterRecipe(source,editor);
        assert.ok(result.issues.some(issue=>issue.code===reason),JSON.stringify(result));
        assert.deepEqual(result.changes,[]);
        assert.doesNotMatch(JSON.stringify(result),/sample-secret-never-render|synthetic-customer|password|homePath/);
    }
    const missing=inspectInputParameterRecipe(recipe('vasp','5.4.4',{nelm:90}),{...editor,values:{ediff:1e-6}});
    assert.equal(missing.issues[0].code,'unavailable');
    assert.deepEqual(missing.changes,[]);
});
