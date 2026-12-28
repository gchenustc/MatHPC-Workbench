// Windows opt-in: RDT_CP2K_WSL=1. Only synthetic H2 inputs are executed.
// Each CP2K invocation gets an empty WSL directory, including its own HOME.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {generateInput,inputFrame,inputSource,startSettings} from '../web/structure/input-start.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';

// An independent companion for the control-only export. Never insert it
// into input.inp or supply it to an export with a selected structure.
const subsystem=[
  '&SUBSYS','  &CELL','    ABC 7 7 7','    PERIODIC XYZ','  &END CELL',
  '  &COORD','    H 3.1 3.5 3.5','    H 3.9 3.5 3.5','  &END COORD',
  '  &KIND H','    BASIS_SET DZVP-MOLOPT-SR-GTH-q1','    POTENTIAL GTH-PBE-q1',
  '  &END KIND','&END SUBSYS',''
].join('\n');

async function run(jobs) {
  const helper=String.raw`
import json, os, subprocess, sys, tempfile
from pathlib import Path
payload=json.load(sys.stdin)
base=Path.home()/"soft"/"cp2k-2026.2"
exe=base/"cp2k.ssmp"
env={**os.environ,"OMP_NUM_THREADS":"1","OMP_THREAD_LIMIT":"1","OPENBLAS_NUM_THREADS":"1",
     "MKL_NUM_THREADS":"1","BLIS_NUM_THREADS":"1","CP2K_DATA_DIR":str(base/"data")}
results=[]
for job in payload["jobs"]:
    with tempfile.TemporaryDirectory(dir="/tmp",prefix="mathpc-single-point-") as tmp:
        root=Path(tmp)
        env.update(HOME=tmp,TMPDIR=tmp,TMP=tmp,TEMP=tmp)
        if not results:
            version=subprocess.check_output([exe,"--version"],env=env,cwd=root,timeout=30).decode().splitlines()[0]
        (root/"input.inp").write_text(job["text"])
        (root/"out").mkdir()
        if job["external"]:
            (root/"subsystem.inc").write_text(payload["subsystem"])
        proc=subprocess.run([exe,"-i","input.inp","-o","run.out"],cwd=root,env=env,
                            timeout=90,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        log=root/"run.out"
        out=log.read_text(errors="replace") if log.is_file() else ""
        # DEBUG also produces unrelated diffraction data. Only collect
        # the requested exact name and all XYZ (prefix or MOTION) outputs.
        files={f.relative_to(root).as_posix():f.read_text(errors="replace") for f in root.rglob("*")
               if f.is_file() and (f.name=="force.dat" or f.suffix==".xyz")}
        results.append(dict(code=proc.returncode,out=out,files=files,
                            intact=(root/"input.inp").read_bytes()==job["text"].encode(),
                            console=proc.stdout.decode(errors="replace")[-1200:]))
        if proc.returncode: break
print(json.dumps(dict(version=version,runs=results)))
`;
  const command=join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe');
  const child=promisify(execFile)(command,['--exec','/usr/bin/python3','-I','-c',helper],
    {windowsHide:true,timeout:(jobs.length*90+60)*1000,maxBuffer:8*1024*1024});
  child.child.stdin.on('error',()=>{});
  child.child.stdin.end(JSON.stringify({subsystem,jobs:jobs.map(({text,external=false})=>({text,external}))}));
  return JSON.parse((await child).stdout);
}

function cases() {
  const selected=inputFrame(inputSource('POSCAR',
    'H2\n1\n7 0 0\n0 7 0\n0 0 7\nH\n2\nCartesian\n3.1 3.5 3.5\n3.9 3.5 3.5\n'),1);
  const settings={...startSettings('cp2k'),cutoff:90,relativeCutoff:30};
  const jobs=[];
  for (const run of ['ENERGY_FORCE','ENERGY']) for (const external of [false,true]) {
    const {files}=generateInput('cp2k',{...settings,run},external ? undefined : selected);
    assert.deepEqual(files.map(f=>f.name),['input.inp']);
    const text=files[0].text;
    assert.equal(/^\s*@INCLUDE "subsystem\.inc"$/m.test(text),external);
    assert.equal(/^\s*&SUBSYS\b/m.test(text),!external);
    jobs.push({label:run+(external ? ' + subsystem.inc' : ' + POSCAR'),text,run,external,
      table:run==='ENERGY_FORCE' ? 'STDOUT' : null});
  }

  // A legacy single point without any FORCE_EVAL/PRINT keys. Reopen it
  // through the same parser, frame and settings used by the full editor.
  const legacy=buildCp2kInput(selected.frame,{...defaultCp2kOptions(selected.frame,'h2'),...settings,printForce:false}).text;
  assert.doesNotMatch(legacy,/&FORCES\b/);
  const motion='\n&MOTION\n  &PRINT\n    &FORCES ON\n      FILENAME =motion.xyz\n    &END FORCES\n  &END PRINT\n&END MOTION\n';
  function reopen(label,{level='MEDIUM',force,filename,dormant=false,disable=false,resetName=false,run='ENERGY_FORCE',table=null,file}={}) {
    let input=legacy.replace('PRINT_LEVEL MEDIUM','PRINT_LEVEL '+level).replace('RUN_TYPE ENERGY_FORCE','RUN_TYPE '+run);
    if (force) input=input.replace('&END FORCE_EVAL','  &PRINT\n    &FORCES '+force+'\n'+
      (filename ? '      FILENAME '+filename+'\n' : '')+'    &END FORCES\n  &END PRINT\n&END FORCE_EVAL');
    if (dormant) input+=motion;
    const source=cp2kInitialSource(readCp2kInput(input)),frame=source.getFrame(0);
    const options=defaultCp2kOptions(frame,'reopened',structuredClone(source.cp2kSettings));
    assert.equal(options.print,level,label);
    assert.equal(options.run,run,label);
    if (disable) {
      assert.equal(options.printForce,true,label);
      options.printForce=false;
    }
    const target={constraintBasis:source.constraintBasis,runFiles:['input.inp','run.out']};
    if (resetName) {
      assert.throws(()=>buildCp2kInput(frame,options,target),{code:'cp2kOutputConflict'},label);
      options.defaultOutputNames=true;
    }
    const result=buildCp2kInput(frame,options,target);
    assert.equal(result.forceTable,table,label);
    assert.doesNotMatch(result.text,/&MOTION\b|motion\.xyz/,label);
    if (disable || force==='OFF') assert.match(result.text,/&FORCES OFF\b/,label);
    jobs.push({label,text:result.text,run,table,file});
  }
  reopen('inactive MOTION',{dormant:true});
  reopen('implicit HIGH',{level:'HIGH',table:'STDOUT'});
  reopen('implicit DEBUG',{level:'DEBUG',table:'STDOUT'});
  reopen('HIGH with inactive MOTION',{level:'HIGH',dormant:true,table:'STDOUT'});
  reopen('implicit HIGH switched off',{level:'HIGH',disable:true});
  reopen('explicit OFF beats HIGH',{level:'HIGH',force:'OFF',filename:'=force.dat',dormant:true});
  reopen('HIGH key below threshold',{force:'HIGH',filename:'=force.dat'});
  reopen('exact name',{force:'ON',filename:'=force.dat',dormant:true,table:'force.dat',file:'force.dat'});
  reopen('exact name via dot',{force:'ON',filename:'=./force.dat',table:'./force.dat',file:'force.dat'});
  reopen('relative prefix',{force:'ON',filename:'./force.dat',table:'FILENAME ./force.dat',file:'force.dat-1_0.xyz'});
  reopen('exact name in subdirectory',{force:'ON',filename:'=out/force.dat',table:'out/force.dat',file:'out/force.dat'});
  reopen('prefix in subdirectory',{force:'ON',filename:'./out/force',table:'FILENAME ./out/force',file:'out/force-1_0.xyz'});
  reopen('reset input collision',{force:'ON',filename:'=input.inp',resetName:true,table:'STDOUT'});
  reopen('reset quoted exact name',{force:'ON',filename:'"=force.dat"',resetName:true,table:'STDOUT'});
  reopen('exact name switched off',{force:'ON',filename:'=force.dat',disable:true});
  reopen('project prefix',{force:'ON',filename:'force',table:'FILENAME force',file:'h2-force-1_0.xyz'});
  reopen('explicit stdout',{force:'ON',filename:'__STD_OUT__',table:'STDOUT'});
  reopen('ENERGY with a print key',{run:'ENERGY',force:'ON',filename:'=force.dat',file:'force.dat'});
  return jobs;
}

test('CP2K single points in WSL · quick exports and reopened force tables',
  {skip:process.platform!=='win32' || process.env.RDT_CP2K_WSL!=='1' ? 'Windows with RDT_CP2K_WSL=1' : false},async t=>{
    const jobs=cases(),{version,runs}=await run(jobs);
    t.diagnostic(version);
    const energyByRun=new Map();
    let reference;
    for (const [i,job] of jobs.entries()) {
      const {label,run,table,file}=job,forces=run==='ENERGY_FORCE';
      const {code,out,files,console}=runs[i];
      assert.equal(code,0,label+'\n'+out.slice(-1600)+console);
      assert.equal(runs[i].intact,true,label+' · input.inp modified');
      assert.match(out,/PROGRAM ENDED AT/,label);
      assert.match(out,/OMP: Max number of threads\s+1\b/,label);
      assert.match(out,/SCF run converged in\s+\d+ steps/,label);
      assert.doesNotMatch(out,/SCF run NOT converged|SCF run failed/i,label);
      const energy=Number(out.match(/ENERGY\| Total FORCE_EVAL .*energy \[hartree\]\s+(\S+)/)?.[1]);
      assert.ok(Number.isFinite(energy) && energy<0,label);
      if (!energyByRun.has(run)) energyByRun.set(run,energy);
      assert.ok(Math.abs(energy-energyByRun.get(run))<1e-7,label);

      // The force evaluation is independent of both the table and its destination.
      const evaluations=Number(out.match(/^\s*qs_forces\s+(\d+)\b/m)?.[1] ?? 0);
      assert.equal(evaluations,forces ? 1 : 0,label);
      const logRows=[...out.matchAll(/^\s*FORCES\|\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+\S+\s*$/gm)];
      assert.equal(logRows.length,table==='STDOUT' ? 2 : 0,label);
      assert.deepEqual(Object.keys(files),file ? [file] : [],label);
      const text=files[file] ?? '';
      const fileRows=[...text.matchAll(/^\s*(\d+)\s+1\s+H\s+(\S+)\s+(\S+)\s+(\S+)\s*$/gm)];
      assert.equal(fileRows.length,file && forces ? 2 : 0,label);
      if (!forces && file) assert.equal(text,'',label);
      if (table) {
        if (file) assert.match(text,/ATOMIC FORCES in \[a\.u\.\]/,label);
        else assert.match(out,/FORCES\| Atomic forces \[hartree\/bohr\]/,label);
        const rows=(file ? fileRows : logRows).map(row=>row.slice(1).map(Number));
        assert.deepEqual(rows.map(r=>r[0]),[1,2],label);
        assert.ok(Math.abs(rows[0][1])>1e-4,label);
        reference??=rows;
        for (const k of [1,2,3]) {
          assert.ok(Math.abs(rows[0][k]+rows[1][k])<1e-6,label);
          for (const j of [0,1]) assert.ok(Math.abs(rows[j][k]-reference[j][k])<1e-6,label);
        }
      }
      t.diagnostic(label+' · qs_forces='+evaluations+' · log rows='+logRows.length+
        (file ? ' · '+file+' rows='+fileRows.length : ''));
    }
  });
