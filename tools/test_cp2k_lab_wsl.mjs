// Opt in with RDT_CP2K_LAB_WSL=1 on the Windows machine with a WSL CP2K build.
// Inputs are synthetic. Use an empty dedicated work directory when overriding /tmp.
import test from 'node:test';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {cp2kRunner} from '../web/structure/cp2k-lab-runner.mjs';
import assert from 'node:assert/strict';
import {checkCp2kInWsl as run,processText} from '../electron/cp2k-check.js';
import {cp2kProbeTables} from '../web/structure/cp2k-output.mjs';
import {input,water,md,noType,stringOf} from './cp2k-lab-cases.mjs';
import {PAIR,lookup} from '../web/structure/cp2k-lab-source.mjs';
import {omittedFields,pinDefault} from '../web/structure/cp2k-lab-language.mjs';
import {runTarget,trialDraft,trialOutcome,electrons,layeredCheck,fingerprintRows} from '../web/structure/cp2k-lab-target.mjs';

test('WSL diagnostics · localized launcher output without a BOM and UTF-8 engine text',()=>{
  const ch='系统找不到指定的路径。\r\r\n';
  for(const msg of [ch,'\ufeff'+ch,'WSL Error\r\n','另一个程序正在使用此文件，进程无法访问。\r\n'])
    assert.equal(processText(Buffer.from(msg,'utf16le')),msg.replace(/^\ufeff/,''));
  for(const msg of ['中文目录/基组.dat\n','µ · 0.5 fs','{"version":"2026.2"}\n'])
    assert.equal(processText(Buffer.from(msg)),msg);
  assert.equal(processText(null),'');
});

// Run the same JSON-file entry point as the SSH helper in a local WSL
// temporary directory. This exercises the bridge format without SSH access.
async function isolatedRemote(payload,basis) {
  const helper=String.raw`
import json, subprocess, tempfile, sys
from pathlib import Path
request=json.load(sys.stdin)
with tempfile.TemporaryDirectory(prefix="wb17-") as temp:
    config=request["payload"]
    config["directory"]=temp
    file=Path(temp)/"task.json"
    file.write_text(json.dumps(config))
    (Path(temp)/"SYNTHETIC-BASIS").write_text(request["basis"])
    r=subprocess.run([sys.executable,"-I","-c",request["runner"],str(file)],check=True,timeout=50,stdout=subprocess.PIPE)
    sys.stdout.buffer.write(r.stdout)
`;
  const cmd=join(process.env.SystemRoot||'C:\\Windows','System32','wsl.exe');
  const proc=promisify(execFile)(cmd,['--exec','/usr/bin/python3','-I','-c',helper],{
    windowsHide:true,timeout:60000,maxBuffer:4*1024*1024
  });
  proc.child.stdin?.on('error',()=>{});
  proc.child.stdin.end(JSON.stringify({runner:cp2kRunner,payload,basis}));
  return JSON.parse((await proc).stdout);
}

const config={mode:'wsl',directory:process.env.RDT_CP2K_LAB_WORK || '/tmp',executable:process.env.RDT_CP2K_LAB_EXE || 'auto',
  dataDirectory:process.env.RDT_CP2K_LAB_DATA || ''};
test('CP2K input lab · WSL, real isolated engine', {skip:process.env.RDT_CP2K_LAB_WSL!=='1' && 'RDT_CP2K_LAB_WSL=1'},async t=>{
  const profile=await runTarget(run,config,'profile');
  const draft=text=>input(text,{},profile.schema);
  const probe=(task,p,extra)=>runTarget(run,config,task,p,{profile,...extra});
  const type=lookup(profile.schema,PAIR,'TYPE');
  assert.ok(profile.verified && type?.choices?.includes('DFTD3(BJ)'));
  t.diagnostic('CP2K '+profile.version+' · TYPE '+type.defaultValue);
  const p=await draft(water);
  await t.test('01–03, 07 · both @IF branches and a pinned omission compared with --echo',async()=>{
    const conditional=mode=>'@SET SELECT '+mode+'\n'+water.replace('TYPE DFTD3(BJ)',
      '@IF $SELECT == 1\n          TYPE DFTD3(BJ)\n          @ENDIF\n          @IF $SELECT == 2\n          TYPE DFTD3\n          @ENDIF');
    for (const [mode,original] of [[1,p],[2,await draft(water.replace('TYPE DFTD3(BJ)','TYPE DFTD3'))]]) {
      const project=await draft(conditional(mode));
      assert.equal(project.error?.message,undefined);
      const a=await probe('compare',project,{original});
      assert.deepEqual(a.changes.filter(d=>d.important),[]);
      assert.match(a.currentText,mode===1?/\bTYPE\s+DFTD3\(BJ\)/i:/\bTYPE\s+DFTD3\s/i);
    }
    const equivalent=await draft(md.replace('[fs] 0.5','[ps] 0.0005'));
    assert.notEqual(stringOf(equivalent.files),md);
    const timing=await probe('compare',equivalent,{original:await draft(md)});
    assert.deepEqual(timing.changes.filter(c=>c.important),[]);
    const mislabeled=await probe('compare',await draft(md.replace('[fs] 0.5','[ps] 0.5')),{original:await draft(md)});
    assert.ok(mislabeled.changes.some(c=>c.key==='TIMESTEP' && c.important));
    const omitted=await draft(noType),ref=await probe('compare',omitted,{original:omitted});
    const field=omittedFields(omitted).find(f=>f.node.path===PAIR && f.key==='TYPE');
    const pinned=await draft(stringOf(pinDefault(omitted,field,ref.after)));
    assert.deepEqual((await probe('compare',pinned,{original:omitted})).changes.filter(d=>d.important),[]);
    const change=await probe('compare',await draft(water.replace('TYPE DFTD3(BJ)','TYPE '+(type.defaultValue==='DFTD3'?'DFTD3(BJ)':'DFTD3'))),{original:omitted});
    assert.ok(change.changes.some(d=>d.path===PAIR && d.key==='TYPE' && d.wasOmitted && d.important));
    const comment=await draft(water.replace('TYPE DFTD3(BJ)','TYPE DFTD3(BJ) ! second'));
    assert.deepEqual((await probe('compare',comment,{original:p})).changes.filter(d=>d.important),[]);
  });
  await t.test('05, 13, 14 · --check, missing basis file and valence evidence are distinct',async()=>{
    const a=await probe('preflight',p),hits=fingerprintRows(p,a);
    assert.equal(a.check.code,0);
    assert.equal(hits.length,4);
    assert.ok(hits.every(r=>r.state==='ok' && /^[\da-f]{64}$/.test(r.hit.coefficients)));
    assert.deepEqual(electrons(p,hits).rows.map(r=>[r.label,r.n,r.q]),[['O',1,6],['H',2,1]]);
    const cation=await draft(water.replace('CHARGE 0','CHARGE 1'));
    const b=await probe('preflight',cation),check=layeredCheck(cation,profile,b);
    assert.equal(check[1].verified,true);
    assert.equal(electrons(cation,fingerprintRows(cation,b)).count,7);
    assert.ok(check[2].items.some(r=>r.code==='restricted' && r.row.key==='CHARGE'));
    const missing=await draft(water.replace('BASIS_MOLOPT','MISSING_WB_LAB_BASIS'));
    const c=await probe('preflight',missing);
    assert.equal(layeredCheck(missing,profile,c)[1].verified,false);
    assert.ok(c.dependencies.some(d=>d.name==='MISSING_WB_LAB_BASIS' && d.state!=='ok'));
    const typo=await draft(water.replace('EPS_SCF','EPS_SFC'));
    assert.notEqual((await probe('preflight',typo)).check.code,0);
  });
  await t.test('02, 14 · remote file protocol in WSL, isolate same-name library changes per KIND',async()=>{
    const remote={...config,mode:'remote',executable:profile.executable,dataDirectory:profile.dataDirectory};
    const a=await runTarget(data=>isolatedRemote(data,''),remote,'profile');
    assert.equal(a.version,profile.version);
    const q=await draft(water.replace('"BASIS_MOLOPT"','"SYNTHETIC-BASIS" ! local test'));
    const read=async(basis,base)=>{
      const result=await runTarget(data=>isolatedRemote(data,basis),remote,'preflight',q,{profile:a});
      return fingerprintRows(q,result,base).filter(r=>r.role==='orbital');
    };
    const o='O DZVP-MOLOPT-SR-GTH-q6\n 1\n 2 0 1 1 1 1\n 2.0 1.0 1.0\n';
    const h='H DZVP-MOLOPT-SR-GTH-q1\n 1\n 1 0 0 1 1\n 3.0 1.0\n';
    const original=await read(o+h);
    assert.deepEqual(original.map(r=>r.state),['ok','ok']);
    for(const [change,state,diff] of [[o+'# remark\n','ok','annotations'],[o.replace('2.0','2D0'),'ok','annotations'],
      [o.replace('2.0','2.1'),'ok','coefficients'],[o+o,'ambiguous','unknown'],[o.split(' 2 0')[0],'malformed','unknown']]){
      const [oxygen,hydrogen]=await read(change+h,original);
      assert.deepEqual([oxygen.name,oxygen.state,oxygen.diff],['O',state,diff]);
      assert.equal(hydrogen.diff,'path'); // separate work dirs, identical coefficients
    }
    const disabled=await isolatedRemote({...remote,labTask:'trial',text:water},'');
    assert.match(disabled.error,/Unsupported/);
  });
  for (const [task,text,expected,seconds=120] of [
    ['ENERGY',water.replace('BASIS_MOLOPT','MISSING_WB_LAB_BASIS'),'initialization'],
    ['ENERGY',water.replace('MAX_SCF 100','MAX_SCF 1'),'scf-failed'],
    ['ENERGY_FORCE',water,'success'],['MD',md,'success'],
    ['MD',md.replace('CUTOFF [Ry] 90','CUTOFF [Ry] 500'),'timeout',1]
  ]) await t.test('06 · '+task+' '+expected,async()=>{
    const source=await draft(text),copy=await trialDraft(source,task,task==='MD' && expected==='success'?2:1);
    const returned=await probe('trial',copy,{seconds}),a=trialOutcome(task,returned);
    assert.equal(returned.expected.task,task);
    assert.equal(returned.expected.project,'WBPROBE');
    assert.equal(stringOf(source.files),text);
    assert.equal(a.state,expected,JSON.stringify(a.issue)+'\n'+a.context);
    if (a.state!=='success') return;
    assert.ok(a.energies.length && a.energies.every(Number.isFinite));
    assert.deepEqual(a.identity,{task:true,project:true});
    const other=task==='MD'?'ENERGY_FORCE':'MD';
    const swapped=trialOutcome(other,{...returned,expected:{...returned.expected,task:other}});
    assert.equal(swapped.state,'mismatch');
    assert.equal(swapped.issue.reason,'task');
    assert.ok(swapped.issue.line>0);
    if (task==='ENERGY_FORCE') assert.equal(a.forces.length,3);
    if (task==='MD') {
      assert.equal(returned.expected.dt,.5);
      assert.equal(returned.expected.steps,2);
      const wrongDt=trialOutcome(task,{...returned,expected:{...returned.expected,dt:.75}});
      assert.equal(wrongDt.state,'mismatch');
      assert.ok(['timestep','time'].includes(wrongDt.issue.reason));
      for (const frames of [a.position,a.velocity]) {
        assert.deepEqual(frames.slice(-2).map(f=>[f.time,f.step]),[[0.5,1],[1,2]]);
        assert.deepEqual(frames.at(-1).atoms.map(a=>a.element),['O','H','H']);
      }
    }
    t.diagnostic(task+' final energy (Ha) '+a.energies.at(-1));
  });
});

// Developer-only, fixed synthetic cases. No user projects are passed to this
// helper. The interactive trial keeps its narrower allowed task list.
async function runFixture(profile,files,capture=[]){
  const helper=String.raw`
import json, os, resource, subprocess, sys, tempfile
from pathlib import Path
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
p=json.load(sys.stdin)
env=dict(os.environ,OMP_NUM_THREADS="1",OPENBLAS_NUM_THREADS="1")
if p["data"]: env["CP2K_DATA_DIR"]=p["data"]
with tempfile.TemporaryDirectory(prefix="wb17-probe-") as tmp:
    for name,text in p["files"]:
        assert name==Path(name).name and name not in (".","..")
        (Path(tmp)/name).write_text(text,encoding="utf8")
    r=subprocess.run([p["exe"],"-i","demo.inp"],env=env,cwd=tmp,timeout=150,
        stdin=subprocess.DEVNULL,stderr=subprocess.STDOUT,stdout=subprocess.PIPE)
    if p["capture"] and r.returncode==0:
        outputs=[]
        for name in p["capture"]:
            f=Path(tmp)/name
            assert name==Path(name).name and f.is_file() and f.stat().st_size<512*1024
            outputs.append([name,f.read_text(encoding="utf8")])
        print(json.dumps({"text":r.stdout.decode(),"files":outputs}))
    else:
        sys.stdout.buffer.write(r.stdout)
    sys.exit(r.returncode)
`;
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','wsl.exe');
  const proc=promisify(execFile)(exe,['--exec','/usr/bin/python3','-I','-c',helper],{windowsHide:true,timeout:165000,maxBuffer:4*1024*1024});
  proc.child.stdin?.on('error',()=>{});
  proc.child.stdin.end(JSON.stringify({files:[...files],capture,exe:profile.executable,data:profile.dataDirectory}));
  const result=await proc.catch(error=>{throw new Error(error.stdout?.slice(-2300)||error.message);});
  assert.match(result.stdout,/PROGRAM ENDED/);
  if (!capture.length) return result.stdout;
  const out=JSON.parse(result.stdout);
  return {text:out.text,files:new Map(out.files)};
}
test('CP2K generated project smoke tests', {skip:process.env.RDT_CP2K_LAB_WSL!=='1' && 'RDT_CP2K_LAB_WSL=1'},async t=>{
  const profile=await runTarget(run,config,'profile');
  const {psf,prm,periodic}=await import('./cp2k-lab-cases.mjs');
  const {frameOf}=await import('../web/structure/cp2k-lab-source.mjs');
  const {pathDraft,inspectPath,regionReview,topologyFromPsf}=await import('../web/structure/cp2k-lab-paths.mjs');
  const {aimdPlan,aimdDraft,printPlan,checkPrinted}=await import('../web/structure/cp2k-lab-dynamics.mjs');
  await t.test('25/26 · H2, GEO_OPT → heat → NVT → NVE, each in a clean directory',async()=>{
    const source=water.replace(/&KIND O[^]*?&END KIND/,'').replace(/O 7\.0[^]*?&END COORD/,'H 4 4 3.629\nH 4 4 4.371\n&END COORD')
      .replace(/1[234]\.0\b/g,'8.0').replace('[Ry] 90','[Ry] 280').replace('[Ry] 25','[Ry] 40');
    const p=await input(source),series=aimdPlan({geo:30,heat:2,nvt:2,nve:2,start:280,end:300});
    let previous;
    for (const [i,stage] of series.entries()) {
      const r=aimdDraft(p,series,i,previous);
      assert.equal(r.gate.state,'ready',stage.dir);
      const name=r.manifest[i].expected;
      const {text,files}=await runFixture(profile,r.files,[name]);
      const result=cp2kProbeTables(text);
      assert.ok(result.ok);
      if(i) {
        assert.deepEqual(result.steps,[1,2]);
        assert.equal(result.md.ensemble,stage.ensemble);
        assert.equal(result.md.time,1);
      } else assert.ok(result.optimized);
      previous={log:text,restart:{name,text:files.get(name)}};
      t.diagnostic(stage.dir+' · '+name+' · E (Ha) '+result.energies.at(-1));
    }
  });
  await t.test('27 · three periodic MD steps, read all six streams and intersect the actual sample steps',async()=>{
    const p=await input(md.replaceAll('PERIODIC NONE','PERIODIC XYZ').replace('PSOLVER MT','PSOLVER PERIODIC').replace('STEPS 100','STEPS 3'));
    const report=printPlan(p,['pressure','kinetic','forces'],{TRAJECTORY:{interval:2,last:'NUMERIC'}});
    const names=report.rows.map(r=>r.filename.slice(1));
    assert.equal(new Set(names).size,6);
    const {files}=await runFixture(profile,report.draft,names);
    const actual=checkPrinted(report,new Map([...files].map(([name,text])=>[name,{text,size:Buffer.byteLength(text)}])));
    assert.ok(actual.rows.every(r=>r.state==='read' && r.bytes>0),JSON.stringify(actual.rows));
    assert.equal(actual.common,3);
    t.diagnostic(actual.rows.map(r=>r.name+' × '+r.count).join(', '));
  });
  for(const [axes,source] of [['NONE',water],['XYZ',periodic]])await t.test('30 · '+axes+' QM/MM · energy and three forces',async()=>{
    const sourceWithForces=source.replace('&END FORCE_EVAL','  &PRINT\n    &FORCES ON\n      FILENAME __STD_OUT__\n    &END FORCES\n  &END PRINT\n&END FORCE_EVAL');
    const r=regionReview(await input(sourceWithForces),{sites:'1 2',topology:topologyFromPsf(psf),psf:'water.psf',parameter:'water.prm',
      qmCharge:0,linkKind:'H',confirm:true});
    assert.deepEqual(r.issues,[]);
    assert.deepEqual(r.links,[[1,3]]);
    const out=await runFixture(profile,new Map([...r.files,['water.psf',psf],['water.prm',prm]]));
    const energy=out.match(/^[ \t]*ENERGY\| Total FORCE_EVAL \(\s*QMMM\s*\) energy (?:\[hartree\]|\[a\.u\.\]:)[ \t]+([-+\d.Ee]+)[ \t]*$/m);
    assert.ok(energy && Number.isFinite(+energy[1]));
    assert.match(out,/SCF run converged/);
    assert.match(out,/MM ATOM:\s+3.*CHARGE:\s+0\.4000/);
    const current=/^[ \t]*FORCES\|\s+(\d+)[ \t]+([-+\d.Ee]+)[ \t]+([-+\d.Ee]+)[ \t]+([-+\d.Ee]+)/gm;
    const legacy=/^[ \t]*(\d+)[ \t]+\d+[ \t]+[A-Za-z]\w*[ \t]+([-+\d.Ee]+)[ \t]+([-+\d.Ee]+)[ \t]+([-+\d.Ee]+)[ \t]*$/gm;
    const forceBlock=out.match(/ATOMIC FORCES in \[a\.u\.\]([\s\S]*?)SUM OF ATOMIC FORCES/i);
    const forces=forceBlock?[...forceBlock[1].matchAll(legacy)]:[...out.matchAll(current)];
    assert.deepEqual(forces.map(x=>+x[1]),[1,2,3]);
    assert.ok(forces.every(x=>x.slice(2).every(v=>Number.isFinite(+v))));
    const observed=cp2kProbeTables(out);
    assert.deepEqual(observed.energies,[+energy[1]]);
    assert.deepEqual(observed.forces.map(f=>[f.id,...f.vector]),forces.map(f=>f.slice(1).map(Number)));
    t.diagnostic(axes+' QM/MM energy (Ha) '+energy[1]+'. Synthetic parameters for execution checks only.');
  });
  await t.test('28 · a single DIIS step through all replicas, not a convergence test',async()=>{
    const p=await input(water),end=frameOf(p);
    end.atoms[2].position[1]+=.2;
    const band=pathDraft(p,inspectPath(p,end,{images:3,confirmOrder:true}),.02,1,1);
    const out=await runFixture(profile,band);
    assert.deepEqual([...new Set([...out.matchAll(/NEB\| REPLICA Nr\.\s+(\d+)/g)].map(m=>+m[1]))],[1,2,3]);
    assert.deepEqual([...out.matchAll(/STEP NUMBER\s+=\s+(\d+)/g)].map(m=>+m[1]),[0,1]);
    const energies=[...out.matchAll(/BAND TOTAL ENERGY \[au\]\s+=\s+([-+\d.Ee]+)/g)].map(m=>+m[1]);
    assert.ok(energies.length===2 && energies.every(Number.isFinite));
    t.diagnostic('Band energies (Ha) '+energies.join(', '));
  });
});
