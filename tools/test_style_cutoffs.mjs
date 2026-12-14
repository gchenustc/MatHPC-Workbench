import test from 'node:test';
import assert from 'node:assert/strict';
import {readStyleCutoffs,styleCutoffUnits} from '../web/structure/style-presets.mjs';

test('basic cutoff profile retains automatic uniform and zero-valued pair override',()=>{
    const profile={units:'angstrom',uniform:0,pairs:[['O–Si',0],['H–O',2.4]]};
    const restored=readStyleCutoffs(profile,{units:'angstrom'});
    assert.deepEqual(restored,{uniform:0,pairs:new Map(profile.pairs)});
    restored.pairs.delete('O–Si');
    assert.equal(profile.pairs.length,2,'applying a style must not mutate the stored preset');
});
test('legacy, incompatible units and invalid values do not alter current cutoffs',()=>{
    const a={units:'angstrom'},native={units:'native'};
    const profile={units:styleCutoffUnits(native),uniform:3,pairs:[['O–Si',1.8]]};
    assert.equal(readStyleCutoffs(undefined,a),undefined);
    assert.equal(readStyleCutoffs(profile,a),undefined);
    assert.equal(readStyleCutoffs(profile,{units:'bohr'}),undefined);
    assert.equal(readStyleCutoffs({...profile,uniform:-1},native),undefined);
    assert.equal(readStyleCutoffs({...profile,pairs:[['O–Si','3']]},native),undefined);
    assert.equal(readStyleCutoffs(profile,native).uniform,3);
});
