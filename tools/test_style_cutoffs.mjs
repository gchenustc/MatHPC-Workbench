import test from 'node:test';
import {parseXyz} from '../web/structure/md.mjs';
import assert from 'node:assert/strict';
import {readStyleCutoffs,styleCutoffUnits,styleFamily} from '../web/structure/style-presets.mjs';

test('basic cutoff profile retains automatic uniform and zero-valued pair override',()=>{
    const profile={units:'angstrom',uniform:0,pairs:[['O–Si',0],['H–O',2.4]]};
    const restored=readStyleCutoffs(profile,{units:'angstrom'});
    assert.deepEqual(restored,{uniform:0,pairs:new Map(profile.pairs)});
    restored.pairs.delete('O–Si');
    assert.equal(profile.pairs.length,2,'applying a style must not mutate the stored preset');
});
test('legacy, incompatible units and invalid values do not alter current cutoffs',()=>{
    const a={units:'angstrom'},native={units:'native',sourceUnits:'nm'};
    const profile={units:styleCutoffUnits(native),uniform:3,pairs:[['O–Si',1.8]]};
    assert.equal(readStyleCutoffs(undefined,a),undefined);
    assert.equal(readStyleCutoffs(profile,a),undefined);
    assert.equal(readStyleCutoffs(profile,{units:'bohr'}),undefined);
    assert.equal(readStyleCutoffs({...profile,uniform:-1},native),undefined);
    assert.equal(readStyleCutoffs({...profile,pairs:[['O–Si','3']]},native),undefined);
    assert.equal(readStyleCutoffs(profile,native).uniform,3);
});
test('parsed XYZ length tags distinguish native scales, but spelling aliases match',()=>{
    const frame=unit=>parseXyz('2\nunits='+unit+'\nO 0 0 0\nSi 0.19 0 0\n').getFrame(0);
    const nm=frame('nm'),bohr=frame('bohr');
    assert.deepEqual([nm.units,bohr.units],['native','native']);
    assert.notEqual(styleFamily(nm),styleFamily(bohr));
    assert.equal(styleFamily(nm),styleFamily(frame('nanometres')));
    assert.notEqual(styleFamily(nm),'["native",[false,false,false],["O","Si"]]');
    assert.equal(styleFamily(frame('angstrom')),'["angstrom",[false,false,false],["O","Si"]]');
    const saved={units:styleCutoffUnits(nm),uniform:.21,pairs:[['O–Si',0]]};
    assert.equal(readStyleCutoffs(saved,bohr),undefined);
    assert.equal(readStyleCutoffs(saved,frame('nanometres')).uniform,.21);
    assert.equal(readStyleCutoffs(saved,{...nm,sourceUnits:'  NM  '}).pairs.get('O–Si'),0);
    assert.equal(styleCutoffUnits(bohr),styleCutoffUnits({units:'Bohrs'}));
    assert.equal(styleCutoffUnits({...nm,units:'angstrom'}),'angstrom','converted values use active units');
    assert.equal(readStyleCutoffs(saved,{...nm,units:'angstrom'}),undefined);
});
test('two absent, unrecognized or reduced scales do not imply a match',()=>{
    for (const frame of [{},{units:'native'},{units:'native',sourceUnits:'lj'},{units:'native',sourceUnits:'custom'}]) {
        assert.equal(styleFamily({...frame,atoms:[]}),null);
        const saved={units:styleCutoffUnits(frame),uniform:3,pairs:[]};
        assert.equal(readStyleCutoffs(saved,frame),undefined);
        assert.equal(readStyleCutoffs({...saved,units:'native:native'},frame),undefined);
    }
});
