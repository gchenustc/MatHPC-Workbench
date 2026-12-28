import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kProbeTables,createCp2kIndexer,parseCp2k} from '../web/structure/cp2k-output.mjs';
import {readLogExcerpt} from '../web/structure/case-links.mjs';
import {trialOutcome} from '../web/structure/cp2k-lab-target.mjs';
import {cp2kScfEvidence,reviewResults,cp2kWavefunction,cp2kWavefunctionDat} from '../web/structure/result-review.mjs';

const start=[' **** PROGRAM STARTED AT 2026-10-09',' CP2K| version string: CP2K version 2026.2',
  ' GLOBAL| Run type    ENERGY',' GLOBAL| Project name    演示'];
const requested=' SCF PARAMETERS         Density guess:                                   RESTART';
const warning=[
  ' *** WARNING in qs_initial_guess.F:308 :: User requested to restart the    ***',
  ' *** wavefunction from the file named:                                     ***',
  ' ***      path/早期.wfn. This file does not exist. Please check             ***',
  ' *** the value of the keyword WFN_RESTART_FILE_NAME. Calculation continues ***',
  ' *** using ATOMIC GUESS.                                                   ***'
];
const atomic=' Atomic guess: The first density matrix is obtained in terms of atomic orbitals';
const timing=' SUBROUTINE                       CALLS  ASD         SELF TIME        TOTAL TIME';
const routine=' read_mo_set_from_restart             1  6.0    0.007    0.007    0.015    0.015';
const evalRows=[' *** SCF run converged in 4 steps ***',' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]:  -3D0'];
const stop=' **** PROGRAM ENDED AT 2026-10-09';
const text=lines=>lines.join('\r\n')+'\r\n';
function input(data){
  const bytes=new TextEncoder().encode(data),read=async(i,n)=>bytes.slice(i,i+n);
  return {size:bytes.length,read,readRecord:read,version:{size:bytes.length}};
}
const parse=async lines=>(await parseCp2k(input(text(lines)))).runs;

test('CP2K · a fallback warning is local to its run and distinct from SCF convergence',async()=>{
  const lines=[...start,requested,...warning,atomic,...evalRows,stop,
    ...start,requested,...evalRows,timing,routine,stop,
    ...start,requested,...evalRows,stop,
    ...start,requested.replace('RESTART','ATOMIC'),atomic,...evalRows,stop];
  const [fallback,called,attempt,plain]=await parse(lines);
  const item=input(text(lines)),ev=fallback.meta.wavefunction;
  assert.equal(ev.requested.line,5);
  assert.equal(ev.fallback.line,6);
  assert.equal(ev.fallback.lastLine,10);
  assert.equal(await readLogExcerpt(item,ev.fallback),warning.join('\r\n'));
  assert.equal(await readLogExcerpt(item,called.meta.wavefunction.read),routine);
  assert.equal(called.meta.wavefunction.read.calls,1);
  assert.equal(called.meta.wavefunction.fallback,undefined);
  assert.deepEqual(Object.keys(attempt.meta.wavefunction),['requested']);
  assert.equal(plain.meta.wavefunction,undefined);
  for(const run of [fallback,called,attempt,plain]){
    assert.equal(run.rows.length,1);
    assert.equal(run.evaluations[0].potential,-3);
    assert.deepEqual(cp2kScfEvidence(run),{total:1,failed:0,unpaired:0,unreported:0});
    assert.equal(run.failed,false);
  }
  assert.equal(JSON.stringify(ev).includes('早期'),false);
});

test('CP2K · no inference from the requested guess, ordinary atomic output, stray timings or interrupted warnings',async()=>{
  for(const rows of [
    [routine],[timing,routine.replace(' 1  ',' 0  ')],[timing,' ----',routine],[timing,routine+' other'],
    [timing,routine.replace('0.015','NaN')],[atomic],[' WARNING: using ATOMIC GUESS.'],
    [...warning.slice(0,3),atomic,warning.at(-1)],warning.slice(0,-1),
    [warning[0].replace('qs_initial_guess','other'),...warning.slice(1)],
    [warning[0],...Array(110).fill(' *** omitted ***'),...warning.slice(1)],
    [' *** WARNING in qs_initial_guess.F:309 :: unrelated warning ***',...warning.slice(1)],
    [warning[0],warning[1],warning[2],' *** WARNING in qs_initial_guess.F:310 :: new warning ***',...warning.slice(-2)]
  ]){
    const [part]=await parse([...start,...rows,...evalRows,stop]);
    assert.equal(part.meta.wavefunction,undefined,rows.join('\n').slice(0,150));
  }
  const [a,b]=await parse([...start,requested,...warning.slice(0,4),...start,warning.at(-1),atomic,...evalRows,stop]);
  assert.equal(a.meta.wavefunction.fallback,undefined);
  assert.equal(b.meta.wavefunction,undefined);
  const [partial]=await parse([...start,requested,...warning,stop]);
  assert.equal(partial.meta.wavefunction.fallback.line,6);
  assert.equal(partial.rows.length,0);
  assert.equal(partial.evaluations.length,0);
  assert.equal(cp2kScfEvidence(partial).total,0);
});

test('CP2K · append across an unfinished UTF-8 line and CRLF does not mutate earlier WFN snapshots',async()=>{
  const index=createCp2kIndexer();
  const first=text([...start,requested,...warning.slice(0,-1)])+warning.at(-1).slice(0,14);
  const a=await index.scan(input(first));
  const second=text([...start,requested,...warning]).slice(0,-1);
  const b=await index.scan(input(second));
  const third=text([...start,requested,...warning,...evalRows,timing,routine,stop]);
  const c=await index.scan(input(third));
  assert.equal(a.runs[0].meta.wavefunction.fallback,undefined);
  assert.equal(b.runs[0].meta.wavefunction.fallback.line,6);
  assert.equal(b.runs[0].meta.wavefunction.read,undefined);
  assert.equal(c.runs[0].meta.wavefunction.read.line,14);
  assert.equal(c.runs[0].meta.wavefunction.fallback.lastLine,10);
  assert.equal(await readLogExcerpt(input(third),c.runs[0].meta.wavefunction.read),routine);
  const fresh=await parseCp2k(input(third));
  for(const k of ['requested','read'])assert.deepEqual(c.runs[0].meta.wavefunction[k],fresh.runs[0].meta.wavefunction[k]);
});

test('CP2K · snapshot and trial expose first explicit warning, no fabricated failure or filename in export',async()=>{
  const lines=[...start,requested,...warning,...warning,...evalRows,timing,routine,stop],body=text(lines);
  const [run]=await parse(lines),ev=run.meta.wavefunction,probe=cp2kProbeTables(body);
  const trial=trialOutcome('ENERGY',{trial:{text:body,code:0}});
  assert.equal(trial.state,'success');
  assert.equal(probe.ok,true);
  assert.equal(probe.wavefunction.fallback.line,6);
  assert.deepEqual(probe.wavefunction,trial.wavefunction);
  assert.equal(probe.wavefunction.fallbacks,2);
  assert.equal(probe.wavefunction.read.calls,1);
  assert.equal(ev.fallbacks,2);
  assert.equal(cp2kProbeTables(body+body).wavefunction,undefined);
  assert.equal(cp2kWavefunction(ev,true).status,'warn');
  assert.match(cp2kWavefunction(ev).title,/原子初猜/);
  assert.match(cp2kWavefunction({read:ev.read},true).title,/call/i);
  assert.match(cp2kWavefunction({requested:ev.requested}).title,/请求/);
  assert.equal(cp2kWavefunction(undefined),undefined);
  const check=reviewResults('CP2K',{run},true).checks.find(c=>c.label==='Wavefunction restart');
  assert.equal(check.status,'warn');
  assert.match(check.note,/atomic/i);
  const fields=cp2kWavefunctionDat(ev).join('\n');
  assert.match(fields,/atomic_fallback.*6-10/);
  assert.match(fields,/read_mo_set_from_restart/);
  assert.doesNotMatch(fields,/早期|\.wfn|success/i);
  assert.deepEqual(cp2kWavefunctionDat(),[]);
});

test('CP2K · repeated banners do not combine one run’s restart request with another run’s completion',async()=>{
  const left=[...start.slice(1),requested,...warning];
  for (const right of [start,start.slice(1)]) {
    const two=[...left,...right,...evalRows,timing,routine,stop],body=text(two);
    const [first,last]=await parse(two);
    assert.equal(first.meta.wavefunction.fallbacks,1);
    assert.equal(last.meta.wavefunction.read.calls,1);
    assert.equal(last.meta.wavefunction.fallback,undefined);
    const probe=cp2kProbeTables(body);
    assert.equal(probe.wavefunction,undefined);
    assert.equal(probe.finished,false);
    assert.notEqual(trialOutcome('ENERGY',{trial:{text:body,code:0}}).state,'success');
  }
});

test('CP2K · timing evidence requires one intact table and nonnegative values',async()=>{
  const early=[...start,requested,...evalRows,timing];
  for(const tail of [[routine.replace('0.007','-0.007')],['other data',routine],['SCF WAVEFUNCTION OPTIMIZATION',routine]]){
    const lines=[...early,...tail,stop];
    assert.equal((await parse(lines))[0].meta.wavefunction.read,undefined);
    assert.equal(cp2kProbeTables(text(lines)).wavefunction.read,undefined);
  }
  const lines=[...early,' MAXIMUM AVERAGE MAXIMUM AVERAGE MAXIMUM',routine.trim().replaceAll(/ +/g,'\t'),stop];
  assert.equal((await parse(lines))[0].meta.wavefunction.read.calls,1);
  assert.equal(cp2kProbeTables(text(lines)).wavefunction.read.calls,1);
});
