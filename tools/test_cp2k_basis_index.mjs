import test from 'node:test';
import assert from 'node:assert/strict';
import {indexCp2kBasis} from '../web/structure/cp2k-basis-index.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kLibraryPlan} from '../web/structure/cp2k-library.mjs';

const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
    atoms:[[1,1,1],[2,1,1]].map((position,i)=>({id:i+1,position,element:'H'}))};
test('multiple basis files retain order, dependencies and per-KIND punctuation on reimport',()=>{
    const opts=defaultCp2kOptions(frame);
    opts.extraBasisFiles=' BASIS_SET \r\nBASIS_MOLOPT\nlib/custom basis\nBASIS_SET\n';
    opts.overrides.H={basis:'6-31G(d,p)'};
    const {text,warnings}=buildCp2kInput(frame,opts);
    const refs=s=>s.match(/BASIS_SET_FILE_NAME .*/g);
    assert.deepEqual(refs(text),['BASIS_MOLOPT','BASIS_SET','lib/custom basis'].map(name=>'BASIS_SET_FILE_NAME "'+name+'"'));
    assert.match(text,/BASIS_SET 6-31G\(d,p\)/);
    assert.match(warnings.join('\n'),/目标机器/);
    assert.match(JSON.stringify(cp2kLibraryPlan(text)),/custom basis/);
    const restored=defaultCp2kOptions(frame,'second',readCp2kInput(text).settings);
    assert.equal(restored.overrides.H.basis,opts.overrides.H.basis);
    assert.equal(restored.extraBasisFiles,'BASIS_SET\nlib/custom basis');
    assert.deepEqual(refs(buildCp2kInput(frame,restored).text),refs(text));
});
test('additional basis files are validated and counted alongside the primary file',()=>{
    const opts=defaultCp2kOptions(frame);
    for(const bad of ['@INCLUDE nested','lib#bad','bad"file', 'a\rb','a\tb',Array.from({length:12},(_,i)=>'LIB_'+i).join('\n')]){
        assert.throws(()=>buildCp2kInput(frame,{...opts,extraBasisFiles:bad}),e=>e.cp2kField==='extraBasisFiles');
    }
    const plain=buildCp2kInput(frame,opts);
    assert.equal(buildCp2kInput(frame,{...opts,extraBasisFiles:'\nBASIS_MOLOPT\n'}).text,plain.text);
    opts.overrides.H={basis:'DZVP\n&END'};
    assert.throws(()=>buildCp2kInput(frame,opts));
});

const sample=`#! CP2K basis example
# comments and blank lines are ignored
H DZVP-MOLOPT-SR-GTH DZVP-MOLOPT-GTH
1
1 0 1 2 1 1
13.010000D+00 0.019685 0.013000
1.962000E+00 0.137977 0.097000

Si DZVP-MOLOPT-SR-GTH DZVP-MOLOPT-GTH
1
1 0 1 2 1 1
3.2e+1 .25 0.0
2.0D0 0.5 1.0
`;

test('indexes complete CP2K basis headers and aliases without retaining coefficients',()=>{
    const result=indexCp2kBasis(sample);
    assert.ok(result instanceof Map);
    assert.deepEqual(result.get('H'),['DZVP-MOLOPT-SR-GTH','DZVP-MOLOPT-GTH']);
    assert.deepEqual(result.get('Si'),['DZVP-MOLOPT-SR-GTH','DZVP-MOLOPT-GTH']);
    assert.equal(result.has('O'),false);
});

test('deduplicates aliases and names while preserving first-seen order',()=>{
    const result=indexCp2kBasis(sample+'\nH DZVP-MOLOPT-SR-GTH DZVP-MOLOPT-GTH\n1\n1 0 0 1 1\n1.0 1.0\n');
    assert.deepEqual(result.get('H'),['DZVP-MOLOPT-SR-GTH','DZVP-MOLOPT-GTH']);
});

test('rejects potential files, malformed text, truncated groups and arbitrary input',()=>{
    for(const input of ['', 'not a basis', '\0', 'H GTH-PBE-q1\n1\n1 0 0 1 1\n1 1\n',
        'H DZVP-MOLOPT-GTH\n1\n1 0 2 2 2\n1 1 1\n',
        'H DZVP-MOLOPT-GTH\n1\n1 0 2 2 2\n1.0 1.0\n',
        'H DZVP-MOLOPT-GTH\n1\n1 0 2 1 2\n1.0 1.0\n',
        'H DZVP-MOLOPT-GTH\n1\n1 0 2 1 1\n1.0 NaN\n']) {
        assert.throws(()=>indexCp2kBasis(input),e=>Boolean(e.message&&e.english));
    }
});

test('accepts punctuation in safe basis names and bounds very large input',()=>{
    const name='DZVP-MOLOPT-SR-GTH*(+),aux';
    const result=indexCp2kBasis(`H ${name}\n1\n1 0 0 1 1\n1.0 1.0\n`);
    assert.deepEqual(result.get('H'),[name]);
    assert.throws(()=>indexCp2kBasis('x'.repeat(8*1024*1024+1)),e=>Boolean(e.english));
});

test('uses every angular momentum count including d-only sets and custom names',()=>{
    const text='Si CUSTOM-4 cc-pVDZ\n2\n3 0 1 2 2 2\n1 1 0 .4 .2\n2 0 1 0 1\n3 2 2 1 1\n1.3 1\n';
    assert.deepEqual(indexCp2kBasis(text).get('Si'),['CUSTOM-4','cc-pVDZ']);
    assert.throws(()=>indexCp2kBasis(text.replace('1 1 0 .4 .2','1 1 0')));
});
