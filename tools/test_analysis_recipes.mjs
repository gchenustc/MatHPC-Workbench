import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisRecipeSize,analysisRecipeState,analysisRecipeUnitCheck,parseAnalysisRecipes,portableAnalysisRecipes} from '../web/structure/analysis-presets.mjs';

test('portable analysis settings omit the source, stale results and arbitrary keys',()=>{
    const preset={name:'Neighbors',state:{lengthUnit:'angstrom',source:'private path',selected:['old channel'],graph:'rdf',
        fields:{start:'1',end:'24',stride:'3',pairs:'Li-O',cutoff:'2.8',source:'private path',outputName:'stale.tsv',bins:'100'}}};
    const data=portableAnalysisRecipes('rdf',[preset]),json=JSON.stringify(data);
    assert.equal(data.recipes[0].state.fields.cutoff,'2.8');
    assert.equal(data.recipes[0].state.lengthUnit,'angstrom');
    assert.doesNotMatch(json,/private path|stale.tsv|old channel/);
    assert.deepEqual(parseAnalysisRecipes(json,'rdf'),data);
    assert.equal(parseAnalysisRecipes(json,'msd'),null);
});
test('unit checks reject different or unknown units when the recipe has a confirmed unit',()=>{
    const r={lengthUnit:'angstrom'};
    assert.equal(analysisRecipeUnitCheck(r,'\u00c5'),'match');
    assert.equal(analysisRecipeUnitCheck(r,'nm'),'mismatch');
    assert.equal(analysisRecipeUnitCheck(r,''),'mismatch');
    assert.equal(analysisRecipeUnitCheck({},'nm'),'unchecked');
});
test('small, compatible recipe libraries only: no duplicate names or arbitrary version',()=>{
    const r={name:'XRD',state:{fields:{wavelength:'1.5406',lower:'10',upper:'90',step:'.02',fwhm:'.15'}}};
    assert.equal(portableAnalysisRecipes('xrd',[r,r]),null);
    assert.equal(portableAnalysisRecipes('electronic-style',[r]),null);
    assert.equal(portableAnalysisRecipes('xrd',Array.from({length:25},(_,i)=>({...r,name:'P'+i}))),null);
    const pack=portableAnalysisRecipes('xrd',[r]);
    assert.equal(parseAnalysisRecipes(' '.repeat(analysisRecipeSize+1),'xrd'),null);
    assert.equal(parseAnalysisRecipes(JSON.stringify({...pack,version:2}),'xrd'),null);
    assert.equal(analysisRecipeState('xrd',{fields:{wavelength:'NaN'}}),null);
    assert.deepEqual(parseAnalysisRecipes(JSON.stringify(pack),'xrd'),pack);
});
test('MSD supported options retain finite fit inputs and explicit checkbox values',()=>{
    const state=analysisRecipeState('msd',{fields:{dt:'0.1',timeBasis:'steps','option-xyz':true,
        'option-path':'secret',averageOrigins:false},lower:'0',upper:'0.3'});
    assert.deepEqual(state,{fields:{dt:'0.1',timeBasis:'steps','option-xyz':true,averageOrigins:false},lower:'0',upper:'0.3'});
});
