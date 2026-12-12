import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewResults} from '../web/structure/result-review.mjs';
import {cp2kDifferences} from '../web/structure/cp2k-diff.mjs';
import {indexCp2kSchema} from '../web/structure/cp2k-project.mjs';
import {cp2kInputSource,loadCp2kModelWithSource} from '../web/structure/cp2k-input.mjs';
import {parseOutcar,outcarBatch} from '../web/structure/vasp-output.mjs';
import {parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';

const schema=indexCp2kSchema(JSON.parse(fs.readFileSync(new URL('../web/structure/cp2k-91-schema.json',import.meta.url))));
const input=grid=>'&FORCE_EVAL\n &DFT\n  &MGRID\n'+grid+'\n  &END\n &END\n&END';
test('Input diff normalizes unit changes, tracks source lines and distinguishes deletion from reset',()=>{
    const before=input(' CUTOFF [Ha] 300\n REL_CUTOFF 60\n EXTRA 123');
    const after=input(' CUTOFF [Ry] 600\n NEW_KEY 4');
    const {counts,rows}=cp2kDifferences(before,after,schema);
    assert.deepEqual(counts,{changed:0,reset:1,removed:1,added:1});
    assert.equal(rows[0].name,'REL_CUTOFF');
    assert.equal(rows[0].leftLine,4);
    assert.match(rows[0].fallback,/Ry/);
    assert.equal(cp2kDifferences(before,input(' CUTOFF 550'),schema).counts.changed,1);
    assert.equal(cp2kDifferences(before,'&FORCE_EVAL\n&END',schema).counts.reset,0);
    assert.throws(()=>cp2kDifferences(before,'@INCLUDE input.inc',schema));
    assert.throws(()=>cp2kDifferences(before,'&DFT\n',schema));
    assert.throws(()=>cp2kDifferences(before,'X'.repeat(65537),schema),/limit/);
});
test('Input diff matches reordered KIND labels and repeated coordinates without flattening either',()=>{
    const a='&KIND Si\n ELEMENT Si\n&END\n',b='&KIND O\n ELEMENT O\n&END\n';
    const coord='&COORD\nSi 0 0 0\nO 1 0 1\n&END';
    const {rows}=cp2kDifferences(a+b+coord,b+a+coord.replace('O 1','O 2'),schema);
    assert.equal(rows.length,1);
    assert.equal(rows[0].name,'COORD #2');assert.equal(rows[0].type,'changed');
});
test('Expanded CP2K comparison is scoped to live settings and never serialized with them',async()=>{
    const files={'/run.inp':'@SET SITE Si\n@INCLUDE coords.inc','/coords.inc':'&COORD\n$SITE 0 0 0\n&END'};
    const model=await loadCp2kModelWithSource('/run.inp',async name=>files[name]);
    assert.equal(cp2kInputSource(model.settings).processed,true);
    assert.match(cp2kInputSource(model.settings).text,/Si 0 0 0/);
    assert.equal(cp2kInputSource(structuredClone(model.settings)),undefined);
    assert.doesNotMatch(JSON.stringify(model.settings),/&COORD/);
});
const check=(report,key)=>report.checks.find(c=>c.label===key);
test('VASP checks separate missing convergence evidence, iteration limits, failed termination and changed parameters',async()=>{
    const text='vasp.5.4.4\n NSW = 10 IBRION = 2 NELM = 4\n VERY BAD NEWS! internal error\n';
    const buf=Buffer.from(text);
    const output=await parseOutcar({size:buf.length,read:async(o,n)=>buf.subarray(o,o+n)});
    const run=outcarBatch(output).runs[0];
    assert.equal(run.failed,true);
    const review=reviewResults('VASP',{run:{...run,kind:'relaxation'},previous:{settings:{NELM:3}},
        rows:[{step:1,data:{scfCount:4}},{step:3,scfConverged:true,tables:['force']}]},true);
    assert.equal(check(review,'Run status').status,'error');
    assert.equal(check(review,'SCF').status,'warn');
    assert.equal(check(review,'Optimization').status,'info');
    assert.match(check(review,'Compared with previous run').note,/NELM 3 → 4/);
    assert.equal(check(review,'Records and frames').status,'warn');
});
test('CP2K checks use reported SCF evidence and keep unmatched trajectory frames separate',()=>{
    const run={meta:{type:'GEO_OPT'},rows:[{step:1},{step:1},{step:2}],ended:true,optimization:'limit',
        evaluations:[{scfOK:true},{scfOK:false},{}]};
    const review=reviewResults('CP2K',{run,linked:{matched:2,unmatched:1}},true);
    assert.equal(check(review,'SCF').status,'error');assert.match(check(review,'SCF').note,/1 \/ 2/);
    assert.equal(check(review,'Optimization').status,'warn');
    assert.match(check(review,'Step sequence').note,/Repeated 1/);
    assert.equal(check(review,'Records and frames').status,'warn');
    assert.equal(check(reviewResults('CP2K',{run:{scfFailures:1}},true),'SCF').status,'error');
    assert.equal(check(reviewResults('CP2K',{run:{},mainLog:false},true),'SCF'),undefined);
});
test('Sparse thermo output is valid, restart overlaps and fatal diagnostics are distinguished',()=>{
    const {segments,diagnostics}=parseLammpsThermo('units metal\nrun 100\nStep Temp\n0 300\n50 301\n100 302\nLoop time of 1\nunits real\nrun 100\nStep Temp\n0 288\nERROR: missing data\n');
    const partial=reviewResults('LAMMPS',{run:segments[0]},true);
    assert.equal(check(partial,'Step sequence').status,'info');
    assert.equal(check(partial,'Run status').status,'ok');
    const next=reviewResults('LAMMPS',{run:segments[1],previous:segments[0],diagnostics},true);
    assert.equal(check(next,'Run status').status,'error');assert.equal(check(next,'Step sequence').status,'warn');
    assert.match(check(next,'Compared with previous run').note,/units metal → real/);
});
