import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewResults,cp2kScfEvidence} from '../web/structure/result-review.mjs';
import {createCp2kIndexer} from '../web/structure/cp2k-output.mjs';
import {cp2kDifferences} from '../web/structure/cp2k-diff.mjs';
import {indexCp2kSchema} from '../web/structure/cp2k-project.mjs';
import {cp2kInputSource,loadCp2kModelWithSource} from '../web/structure/cp2k-input.mjs';
import {parseOutcar,outcarBatch} from '../web/structure/vasp-output.mjs';
import {parseLammpsThermo,lammpsReviewEvidence,lammpsThermoRunKey,mappedLammpsThermoReport} from '../web/structure/lammps-thermo.mjs';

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

test('VASP distinguishes failed eigensolvers from EDIFF stops and error estimates across concatenated runs',async()=>{
    const buf=Buffer.from(['vasp.5.4.4','aborting loop because EDIFF is reached','error estimate: 1E-8',
        'vasp.5.4.4',' ERROR FEXCF: supplied table is too small','vasp.5.4.4',
        '| Error EDDDAV: Call to ZHEGV failed. Returncode = 1 |','FATAL ERROR',''].join('\r\n'));
    const {runs}=outcarBatch(await parseOutcar({size:buf.length,read:async(o,n)=>buf.subarray(o,o+n)}));
    assert.deepEqual(runs.map(r=>r.failureLine),[undefined,5,7]);
    const first=reviewResults('VASP',{run:runs[0],failedWithoutSteps:[2,3]},true);
    assert.equal(check(first,'Run status').status,'info');
    assert.match(check(first,'Other runs').note,/2, 3/);
    assert.match(check(reviewResults('VASP',{run:runs[2]},true),'Run status').note,/line 7/);
});

test('CP2K SCF messages are independent of accepted energies, with absolute failure lines across split CRLF',async()=>{
    const index=createCp2kIndexer();
    let text='';
    async function add(part) {
        text+=part;
        const bytes=Buffer.from(text);
        return (await index.scan({size:bytes.length,read:async(o,n)=>bytes.subarray(o,o+n)})).runs;
    }
    const [early]=await add('CP2K| version string: CP2K version 9.1\r\nGLOBAL| Run type GEO_OPT\r\nSCF run converged in 5 steps\r');
    assert.deepEqual(cp2kScfEvidence(early),{total:1,failed:0,unpaired:1,unreported:0});
    assert.equal(early.evaluations.length,0);
    const [done]=await add('\nENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -9.0\r\nSCF run NOT converged\r\n[AB');
    assert.deepEqual(cp2kScfEvidence(done),{total:2,failed:1,unpaired:1,unreported:0});
    assert.equal(done.failureLine,undefined);
    const [broken,next]=await add('ORT]\r\nCP2K| version string: CP2K version 9.1\nGLOBAL| Run type MD\n');
    assert.equal(broken.failureLine,6);
    assert.equal(check(reviewResults('CP2K',{run:broken},true),'SCF').status,'error');
    assert.equal(cp2kScfEvidence(next).total,0);
    assert.equal(next.failed,false);
});

test('CP2K review separates paired trajectory frames from the coverage of the main series',()=>{
    const run={rows:[{step:1},{step:2},{step:3},{step:4}]};
    const review=reviewResults('CP2K',{run,linked:{matched:2,unmatched:0,covered:2,seriesCount:4}},true);
    const coverage=check(review,'Records and frames');
    assert.match(coverage.note,/2 \/ 2.*2 \/ 4/);
    assert.equal(coverage.status,'info');
});

test('CP2K abort before the version banner belongs to the failed launch, not the next run',async()=>{
    const index=createCp2kIndexer();
    const readLog=async(text,reader=index)=>{
        const bytes=Buffer.from(text);
        return (await reader.scan({size:bytes.length,read:async(o,n)=>bytes.subarray(o,o+n)})).runs;
    };
    const header='CP2K| version string: CP2K version 9.1\n';
    const aborted=' **** PROGRAM STARTED AT 10:20\n [ABORT]\n';
    const text=header+'PROGRAM ENDED AT 10:01\n'+aborted;
    assert.equal((await readLog(text))[1].failureLine,4);
    const final=text+header+'GLOBAL| Run type MD\n';
    const runs=await readLog(final);
    assert.deepEqual(runs.map(r=>[r.failed,r.ended,r.failureLine]),[[false,true,undefined],[true,false,4],[false,false,undefined]]);
    assert.deepEqual(runs,await readLog(final,createCp2kIndexer()));
    await assert.rejects(readLog(aborted,createCp2kIndexer()),/可验证/);
});

test('English scientific labels preserve units, math symbols and force terminology',()=>{
    const raw=fs.readFileSync(new URL('../web/i18n/en.json',import.meta.url),'utf8');
    const {strings,templates}=JSON.parse(raw);
    assert.doesNotMatch(raw,/[�⁇]/u);
    for (const [source,target] of [...Object.entries(strings),...templates]) {
        for (const symbol of ['Å','μB','λ₂','±']) {
            if (!source.includes(symbol)) continue;
            if (symbol==='Å' && /angstrom/i.test(target)) continue;
            assert.ok(target.includes(symbol),source+' → '+target);
        }
    }
    assert.match(strings['主日志原子力'],/forces/i);
    assert.match(strings['力轨迹（eV/Å）'],/Force trajectory \(eV\/Å\)/);
});

test('LAMMPS errors between thermo tables remain visible without invalidating completed runs',()=>{
    const report=parseLammpsThermo(['LAMMPS (demo)','ERROR: bad setup','LAMMPS (demo)','run 20','Step Temp',
        '0 308','Loop time of 1','run 50','ERROR on proc 3: missing file','LAMMPS (demo)','Step Temp',
        '0 310','ERROR: interrupted thermo',''].join('\n'));
    const [done,aborted]=[0,1].map(i=>reviewResults('LAMMPS',lammpsReviewEvidence(report,i),true));
    assert.equal(check(done,'Run status').status,'ok');
    assert.match(check(aborted,'Run status').note,/line 13$/);
    for (const review of [done,aborted]) assert.match(check(review,'Errors outside tables').note,/lines 2, 9$/);
    const startup=parseLammpsThermo('LAMMPS (demo)\nERROR: setup\n');
    assert.match(check(reviewResults('LAMMPS',lammpsReviewEvidence(startup,0),true),'Run status').note,/line 2$/);
});

test('LAMMPS failure stays on the last run when column mapping reveals a step reset',()=>{
    const raw=parseLammpsThermo('units metal\nrun 100\nCycle Clock Temp\n10 .01 310\n0 0 320\nERROR: stopped\n');
    const mapping=new Map([[lammpsThermoRunKey(raw.segments[0]),{step:0,time:1}]]);
    const mapped=mappedLammpsThermoReport(raw,mapping);
    assert.deepEqual(mapped.segments.map(s=>s.failureLine),[undefined,6]);
    const reviews=mapped.segments.map((_,i)=>reviewResults('LAMMPS',lammpsReviewEvidence(mapped,i),true));
    assert.deepEqual(reviews.map(r=>check(r,'Run status').status),['info','error']);
    assert.ok(reviews.every(r=>!check(r,'Errors outside tables')));
});
