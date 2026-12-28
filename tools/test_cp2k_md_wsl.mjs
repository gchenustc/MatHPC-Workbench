// Opt in on Windows with RDT_CP2K_MD_WSL=1. Only these synthetic H2
// inputs run, in a fresh WSL directory containing no existing restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {batchArchive} from '../web/structure/batch.mjs';
import {defaultCp2kOptions,buildCp2kInput} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kMdStages} from '../web/structure/cp2k-md-stages.mjs';

async function run(plan,controls) {
  const archive=Buffer.from(await batchArchive(plan.files).arrayBuffer()).toString('base64');
  const helper=String.raw`
import base64, io, json, os, subprocess, tempfile, sys, zipfile
from pathlib import Path
payload=json.load(sys.stdin)
base=Path(payload.get("home") or Path.home()/"soft"/"cp2k-2026.2")
exe=base/"cp2k.ssmp"
env={**os.environ,"OMP_NUM_THREADS":"1","OPENBLAS_NUM_THREADS":"1","CP2K_DATA_DIR":str(base/"data")}
with tempfile.TemporaryDirectory(prefix="wb30-cp2k-md-") as tmp:
    root=Path(tmp)
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(payload["archive"]))) as zipped:
        assert zipped.testzip() is None
        stages=json.loads(zipped.read("stages.json"))["stages"]
        inputs=[s["input"] for s in stages]
        assert zipped.namelist()==inputs+["stages.json","README.txt"]
        assert all(Path(name).name==name for name in zipped.namelist())
        zipped.extractall(root)
    assert not list(root.glob("*.restart"))
    def invoke(*args):
        return subprocess.run([exe,*args],cwd=root,env=env,timeout=90,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    version=invoke("--version").stdout.decode().splitlines()[0]
    results=[]
    for job in stages+payload["controls"]:
        name=job["input"]
        if "text" in job:
            (root/name).write_text(job["text"])
        if "requires" in job:
            assert (root/job["requires"]).is_file()
        project=Path(name).stem
        log=root/(project+".out")
        p=invoke("-i",name,"-o",log.name)
        out=(log.read_text(errors="replace") if log.is_file() else "")+p.stdout.decode(errors="replace")
        def read(suffix,key):
            f=root/job.get(key,project+suffix)
            return f.read_text() if f.is_file() else ""
        results.append(dict(code=p.returncode,normal="PROGRAM ENDED AT" in out,
            summary=[line.strip() for line in out.splitlines() if "RESTART FILE NAME:" in line or "Step number" in line],
            tail=out.split("Program received signal")[0][-1800:]+str(sorted(f.name for f in root.iterdir())) if p.returncode else "",
            pos=read("-pos-1.xyz","positions"),vel=read("-vel-1.xyz","velocities"),
            checkpoint=read(".restart","restart")))
        if p.returncode: break
    print(json.dumps(dict(version=version,runs=results)))
`;
  const command=join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe');
  const child=promisify(execFile)(command,['--exec','/usr/bin/python3','-I','-c',helper],
    {windowsHide:true,timeout:480000,maxBuffer:8*1024*1024});
  child.child.stdin.on('error',()=>{});
  child.child.stdin.end(JSON.stringify({home:process.env.RDT_CP2K_MD_HOME,archive,controls}));
  return JSON.parse((await child).stdout);
}

function xyz(text) {
  const lines=text.trim().split(/\r?\n/),frames=[];
  while (lines.length) {
    assert.equal(+lines.shift(),2);
    const [,index,time]=lines.shift().match(/i\s*=\s*(\d+),\s*time\s*=\s*([\d.]+)/);
    const rows=lines.splice(0,2).map(line=>{
      const [symbol,...values]=line.trim().split(/\s+/);
      assert.equal(symbol,'H');
      assert.equal(values.length,3);
      return values.map(Number);
    });
    frames.push({step:+index,time:+time,rows});
  }
  return frames;
}

function hydrogen() {
  return {units:'angstrom',cell:[[7,0,0],[0,7,0],[0,0,7]],pbc:[true,true,true],velocityUnit:'angstrom/ps',
    atoms:[{element:'H',id:31,position:[3.1,3.5,3.5],velocity:[2,4,-6]},
      {element:'H',id:11,position:[3.9,3.5,3.5],velocity:[6,-4,2]}]};
}

test('CP2K MD in WSL · NVE starts and interruptions preserve the selected bath for both later NVT stages',
  {skip:process.env.RDT_CP2K_MD_WSL!=='1' && 'RDT_CP2K_MD_WSL=1'},async t=>{
    const f=hydrogen();
    const o={...defaultCp2kOptions(f,'chain'),run:'MD',initialVelocity:'frame',steps:2,
      cutoff:90,relativeCutoff:30,printVelocity:true,stride:1,timestep:.1,
      ensemble:'NVE',thermostatType:'NOSE',noseLength:4,noseMts:3,noseTime:123,thermostatTime:0};
    const plan=cp2kMdStages(f,o,[{ensemble:'NVT',steps:2,temperature:350},
      {ensemble:'NVE',steps:2},{ensemble:'NVT',steps:2,temperature:375}]);
    const {version,runs}=await run(plan,[]);
    t.diagnostic(version);
    assert.equal(runs.length,4,runs.at(-1)?.tail);
    for (const [i,r] of runs.entries()) {
      assert.equal(r.code,0,r.tail);
      assert.ok(r.normal);
      const {settings}=readCp2kInput(r.checkpoint);
      assert.equal(settings.ensemble,i%2 ? 'NVT' : 'NVE');
      assert.equal(settings.stepStart,2);
      if (i%2) {
        assert.equal(settings.thermostatType,'NOSE');
        assert.equal(+settings.tuning.noseLength,4);
        assert.equal(+settings.tuning.noseMts,3);
        assert.ok(Math.abs(+settings.tuning.noseTime-123)<1e-9);
      } else assert.doesNotMatch(r.checkpoint,/^\s*&THERMOSTAT\b/im);
      for (const key of ['pos','vel']) {
        const frames=xyz(r[key]);
        assert.deepEqual(frames.map(f=>f.step),[0,1,2]);
        if (i) assert.deepEqual(frames[0].rows,xyz(runs[i-1][key]).at(-1).rows);
      }
      t.diagnostic(plan.stages[i].input+' · '+settings.ensemble+' · '+(i%2?'NOSE':'no bath'));
    }
  });

test('CP2K MD in WSL · real checkpoints, step 0 velocities and independent NVT / NVE runs',
  {skip:process.env.RDT_CP2K_MD_WSL!=='1' && 'RDT_CP2K_MD_WSL=1'},async t=>{
    const f=hydrogen();
    const o={...defaultCp2kOptions(f,'hydrogen'),run:'MD',initialVelocity:'frame',steps:2,
      cutoff:90,relativeCutoff:30,printVelocity:true,stride:1,timestep:.1};
    // All stages finish before the first scheduled restart. The mandatory
    // last checkpoint must still hand the correct state to the next input.
    const plan=cp2kMdStages(f,{...o,printIntervals:{printRestart:17}},
      [{ensemble:'NVT',temperature:350,steps:3},{ensemble:'NVE',steps:2}]);
    for(const file of plan.files.filter(f=>f.name.endsWith('.inp'))) {
      assert.match(file.text,/&RESTART ON\s+FILENAME =\S+\.restart\s+ADD_LAST NUMERIC\s+&EACH\s+MD 17/);
    }
    const tilted={...f,velocityUnit:'bohr/au_t',cell:[[7,0,0],[1,7,0],[0,0,7]],
      atoms:f.atoms.map((a,i)=>({...a,movable:i ? undefined : [false,true,true],
        velocity:i ? [-.0001,-.0007,.0003] : [.0001,.0007,-.0003]}))};
    assert.throws(()=>buildCp2kInput(tilted,o,{constraintBasis:'lattice'}),/耦合/);
    // Deliberately bypass the new guard on a standalone synthetic control
    // to record why an exactly fractional-compatible velocity is unsafe.
    const control=buildCp2kInput(tilted,{...o,project:'control',initialVelocity:'default'},{constraintBasis:'lattice'})
      .text.replace('&END COORD','&END COORD\n    &VELOCITY\n      0.0001 0.0007 -0.0003\n      -0.0001 -0.0007 0.0003\n    &END VELOCITY');
    // Check exact filenames on disk after importing the PRINT keys.
    const named=buildCp2kInput(f,{...o,project:'exact'}).text
      .replace('&TRAJECTORY ON','&TRAJECTORY ON\n      FILENAME =pos.xyz')
      .replace('&VELOCITIES ON','&VELOCITIES ON\n      FILENAME =vel.xyz');
    const source=cp2kInitialSource(readCp2kInput(named)),geometry=source.getFrame(0);
    const reopened=buildCp2kInput(geometry,{...defaultCp2kOptions(geometry,'exact',source.cp2kSettings),initialVelocity:'frame'});
    const {version,runs}=await run(plan,[{input:'exact.inp',text:reopened.text,positions:'pos.xyz',velocities:'vel.xyz'},
      {input:'control.inp',text:control}]);
    t.diagnostic(version);
    t.diagnostic('Decoded project ZIP · CRC, five entries, clean directory, run order from stages.json');
    assert.equal(runs.length,5,runs.at(-1)?.tail);
    for (const r of runs) {
      assert.equal(r.code,0,r.tail);
      assert.ok(r.normal);
      r.positions=xyz(r.pos);r.velocities=xyz(r.vel);
    }
    let elapsed=0;
    for (const [i,s] of plan.stages.entries()) {
      const span=plan.timing.spans[i];
      assert.ok(Math.abs(span.startFs-elapsed)<1e-9);
      assert.equal(span.previousSteps,i ? runs[i-1].positions.at(-1).step : null);
      const r=runs[i],checkpoint=readCp2kInput(r.checkpoint);
      assert.equal(checkpoint.settings.project,s.project);
      assert.equal(checkpoint.settings.stepStart,s.steps);
      assert.ok(checkpoint.hasVelocities);
      for (const frames of [r.positions,r.velocities]) {
        assert.equal(frames.length,s.steps+1);
        assert.equal(frames[0].time,0);
        assert.equal(frames[0].step,0);
        assert.equal(frames.at(-1).step,s.steps);
        assert.ok(Math.abs(frames.at(-1).time-s.durationFs)<1e-9);
      }
      elapsed+=r.positions.at(-1).time;
      assert.ok(Math.abs(span.endFs-elapsed)<1e-9);
      if (!i) {
        assert.deepEqual(r.positions[0].rows,f.atoms.map(a=>a.position));
        r.velocities[0].rows.forEach((row,j)=>row.forEach((v,k)=>{
          assert.ok(Math.abs(v-f.atoms[j].velocity[k]/21876.9126)<6e-11);
        }));
      } else {
        assert.ok(r.summary.some(line=>line.includes(s.requires)));
        assert.deepEqual(r.positions[0].rows,runs[i-1].positions.at(-1).rows);
        assert.deepEqual(r.velocities[0].rows,runs[i-1].velocities.at(-1).rows);
      }
      t.diagnostic(s.input+' → '+s.checkpoint+' · '+s.steps+' steps');
    }
    assert.ok(Math.abs(plan.timing.durationFs-elapsed)<1e-9);
    t.diagnostic('Restart interval 17 · 2+3+2 local steps · cumulative '+elapsed+' fs');
    assert.deepEqual(runs[3].positions[0],runs[0].positions[0]);
    assert.deepEqual(runs[3].velocities[0],runs[0].velocities[0]);
    t.diagnostic('Reopened input · pos.xyz and vel.xyz read from disk');
    const masked=runs.at(-1).velocities[0].rows[0];
    t.diagnostic('Tilted X control · i=0 velocity '+masked);
    if (version.includes('2026.2')) assert.deepEqual(masked,[0,.0007,-.0003]);
  });
