// Windows: RDT_LMP_WSL=1 node --test tools/test_lammps_stage_boundaries_wsl.mjs
// Set RDT_WORKFLOW_QA_ROOT to an existing Windows directory to place temporary jobs there.
// The main and resumed jobs each start in a fresh directory. Only the negative
// controls add old results, so a failed resume cannot silently truncate them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';
import {makeStage,newWorkflow} from '../web/structure/lammps-workflow.mjs';
import {batchArchive} from '../web/structure/batch.mjs';

const enabled=process.platform==='win32'&&process.env.RDT_LMP_WSL==='1';
const skip=!enabled&&'Set RDT_LMP_WSL=1 on Windows to run lmp-latest';

function argon(units,count=27){
    const atoms=Array.from({length:count},(_,i)=>({
        id:i+1,element:'Ar',mass:units==='lj'?1:39.948,
        position:[i%3,Math.floor(i/3)%3,Math.floor(i/9)].map(q=>.6+q*1.6)
    }));
    return {atoms,units:units==='lj'?'native':'angstrom',sourceUnits:units,
        cell:[[4.8,0,0],[0,4.8,0],[0,0,4.8]],pbc:[true,true,true],pbcKnown:[true,true,true]};
}

function project(units,{steps=3,count=27}={}){
    const frame=argon(units,count);
    const dt={lj:.001,metal:.00005,real:.05}[units];
    const stages=[
        {...makeStage('nvt',units),steps,dt,thermo:1,dump:0,checkpoint:true},
        {...makeStage('nve',units),steps:17,dt:2*dt,thermo:1,dump:1,dumpEnergy:true,
            sample:3,block:3,averages:true}
    ];
    const workflow={...newWorkflow(units),stages};
    return buildLammpsProject(frame,{version:'30Sep2026',units,workflow});
}

async function run(plan,donor,{nph=false}={}){
    const pack=async p=>Buffer.from(await batchArchive(p.files).arrayBuffer()).toString('base64');
    const root=process.env.RDT_WORKFLOW_QA_ROOT;
    const payload={project:await pack(plan),donor:donor?await pack(donor):null,nph,localRoot:!!root};
    const helper=String.raw`
import base64, io, json, os, subprocess, sys, tempfile, zipfile
from pathlib import Path
env={**os.environ,"OMP_NUM_THREADS":"1","OPENBLAS_NUM_THREADS":"1"}
inputs=json.load(sys.stdin)
dump="s02-nve.lammpstrj"
means="s02-nve-averages.dat"
checkpoint="s01-nve.restart" if inputs["nph"] else "s01-nvt.restart"
def unpack(here,archive):
    here.mkdir()
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(archive))) as z:
        assert set(z.namelist())=={"in.workbench","structure.data","in.after-s01","workflow.json","CHECKLIST.txt"}
        z.extractall(here)
def job(here,script,log):
    return subprocess.run(["/usr/local/bin/lmp-latest","-log",log,"-in",script],cwd=here,env=env,
        timeout=45,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
def output(here):
    return dict(dump=(here/dump).read_text(),means=(here/means).read_text())
def nph_output(here,proc):
    return dict(status=proc.returncode,log=proc.stdout,
        probe=(here/"s02-run0.lammpstrj").stat().st_size,
        files={p.name:p.read_text() for p in here.glob("s03-*")})
with tempfile.TemporaryDirectory(prefix="mathpc-stages-",dir=Path.cwd() if inputs["localRoot"] else None) as tmp:
    env.update(TMPDIR=tmp,TMP=tmp,TEMP=tmp)
    main=Path(tmp)/"main"
    resumed=Path(tmp)/"resume"
    unpack(main,inputs["donor"] or inputs["project"])
    first=job(main,"in.workbench","log.lammps")
    assert (main/checkpoint).is_file(),first.stdout[-1500:]
    if not inputs["nph"]:
        assert first.returncode==0,first.stdout[-1500:]
    unpack(resumed,inputs["project"])
    (resumed/checkpoint).write_bytes((main/checkpoint).read_bytes())
    previous={dump:b"previous trajectory\n",means:b"previous averages\n"}
    if inputs["donor"]:
        for name,data in previous.items():
            (resumed/name).write_bytes(data)
    second=job(resumed,"in.after-s01","log.after-s01")
    if inputs["nph"]:
        print(json.dumps(dict(main=nph_output(main,first),resume=nph_output(resumed,second))))
    elif inputs["donor"]:
        print(json.dumps(dict(status=second.returncode,log=second.stdout[-1500:],
            preserved={name:(resumed/name).read_bytes()==data for name,data in previous.items()})))
    else:
        assert second.returncode==0,second.stdout[-1500:]
        print(json.dumps(dict(version=first.stdout.splitlines()[0],main=output(main),resume=output(resumed))))
`;
    const command=join(process.env.SystemRoot||'C:\\Windows','System32','wsl.exe');
    const cd=root?['--cd',realpathSync(root)]:[];
    const child=promisify(execFile)(command,[...cd,'--exec','/usr/bin/python3','-I','-c',helper],
        {windowsHide:true,timeout:110000,maxBuffer:2*1024*1024});
    child.child.stdin.on('error',()=>{});
    child.child.stdin.end(JSON.stringify(payload));
    return JSON.parse((await child).stdout);
}

// Independently sum the per-atom energy columns. Using thermo PE and Etot as
// references would reproduce any error in the extensive-quantity normalization.
function perAtom(dump){
    const byStep=new Map();
    for(const frame of dump.split('ITEM: TIMESTEP').slice(1)){
        const [header,table]=frame.split('ITEM: ATOMS ');
        const step=Number(header.trim().split(/\s+/)[0]);
        const [columns,...lines]=table.trim().split(/\r?\n/);
        const names=columns.split(/\s+/);
        const pe=names.indexOf('c_wb_s02pe'),ke=names.indexOf('c_wb_s02ke');
        assert.ok(pe>=0&&ke>=0,columns);
        assert.equal(lines.length,27);
        let potential=0,kinetic=0;
        for(const line of lines){
            const row=line.trim().split(/\s+/).map(Number);
            potential+=row[pe];
            kinetic+=row[ke];
        }
        byStep.set(step,[potential/27,(potential+kinetic)/27]);
    }
    assert.deepEqual([...byStep.keys()],Array.from({length:18},(_,i)=>i+3));
    return byStep;
}

for(const units of ['lj','metal','real']){
    test('LAMMPS '+units+' · per-atom energy block means before and after restart',{skip},async t=>{
        const result=await run(project(units));
        t.diagnostic(result.version+' · '+units+' · 27 atoms');
        const failures=[];
        for(const job of ['main','resume']){
            const {dump,means}=result[job],frames=perAtom(dump);
            assert.match(means,/^# Step T_mobile Press PE_per_atom Etot_per_atom Volume$/m);
            const rows=means.trim().split(/\r?\n/).filter(s=>!s.startsWith('#')).map(s=>s.trim().split(/\s+/).map(Number));
            assert.deepEqual(rows.map(r=>r[0]),[9,18]);
            for(const [end,,,pe,total] of rows){
                const samples=[end-6,end-3,end].map(step=>frames.get(step));
                for(const [i,value] of [pe,total].entries()){
                    const reference=samples.reduce((sum,p)=>sum+p[i],0)/samples.length;
                    if(!Number.isFinite(value)||!Number.isFinite(reference)||Math.abs(value-reference)>1e-10)
                        failures.push({job,end,column:i?'Etot_per_atom':'PE_per_atom',value,reference});
                }
            }
        }
        assert.deepEqual(failures,[]);
    });
}

test('a valid checkpoint cannot overwrite existing later stage files',{skip},async()=>{
    const {status,log,preserved}=await run(project('lj'),project('lj'));
    assert.notEqual(status,0);
    assert.match(log,/MatHPC output exists/);
    assert.deepEqual(preserved,{'s02-nve.lammpstrj':true,'s02-nve-averages.dat':true});
});

for(const [field,change] of [['step',{steps:4}],['atom count',{count:26}]]){
    test('LAMMPS · a same-name checkpoint with the wrong '+field+' leaves later files intact',{skip},async()=>{
        const {status,log,preserved}=await run(project('lj'),project('lj',change));
        assert.notEqual(status,0,field+' mismatch accepted, files preserved '+JSON.stringify(preserved));
        assert.match(log,/checkpoint mismatch/i);
        assert.deepEqual(preserved,{'s02-nve.lammpstrj':true,'s02-nve-averages.dat':true});
    });
}

// The cutoff (1) is shorter than the nearest-neighbor separation (1.6).
// With no force a stationary NVE state stays cold.
function nphProject(units,{initialTemp,ptemp,start}){
    const frame=argon(units);
    if(!initialTemp)for(const atom of frame.atoms)atom.velocity=[0,0,0];
    const dt={lj:.001,metal:.00005,real:.05}[units];
    const stages=[
        {...makeStage('nve',units),steps:start,dt,thermo:1,dump:0,checkpoint:true},
        makeStage('run0',units),
        {...makeStage('nph',units),steps:20-start,dt,thermo:1,dump:4,dumpVelocity:true,
            sample:3,msd:true,averages:true,block:3,...(ptemp?{usePtemp:true,ptemp}:{})}
    ];
    const workflow={...newWorkflow(units),stages,
        ...(initialTemp?{velocity:'create',initialTemp}:{velocity:'keep'})};
    return buildLammpsProject(frame,{version:'30Sep2026',units,cutoff:1,workflow});
}

function checkSampling(files,timing,start,cold){
    const rows=name=>files['s03-nph-'+name+'.dat'].trim().split(/\r?\n/)
        .filter(s=>!s.startsWith('#')).map(s=>s.trim().split(/\s+/).map(Number));
    const msd=rows('msd'),means=rows('averages');
    const dump=files['s03-nph.lammpstrj'].split('ITEM: TIMESTEP').slice(1);
    // Step 3 can contribute to the block at 9. Starting at 4 misses that
    // sample, so the first complete block ends at 18. Step 20 is not sampled.
    for(const [key,steps,expected] of [
        ['samples',msd.map(r=>r[0]),start===3?[3,6,9,12,15,18]:[6,9,12,15,18]],
        ['averages',means.map(r=>r[0]),start===3?[9,18]:[18]],
        ['dump',dump.map(f=>Number(f.trim().split(/\s+/)[0])),start===3?[3,4,8,12,16,20]:[4,8,12,16,20]]
    ]){
        assert.deepEqual(steps,expected,key);
        assert.deepEqual(timing[key],{first:steps[0],last:steps.at(-1),count:steps.length},key);
    }
    for(const row of means){
        assert.ok(row.every(Number.isFinite));
        assert.equal(row[3],0,'pair energy');
        assert.ok(cold?row[1]===0:row[1]>0,'mean temperature');
    }
    for(const frame of dump){
        const [header,...atoms]=frame.split('ITEM: ATOMS ')[1].trim().split(/\r?\n/);
        assert.match(header,/ vx vy vz$/);
        assert.equal(atoms.length,27);
        const speeds=atoms.flatMap(s=>s.trim().split(/\s+/).slice(-3).map(Number));
        assert.ok(speeds.every(Number.isFinite));
        assert.equal(speeds.every(v=>v===0),cold,'particle velocities');
    }
}

for(const units of ['lj','metal','real']){
    for(const [label,initialTemp,ptemp,start,blocked] of [
        ['zero velocities',0,null,3,true],
        ['cold draw',5e-7,null,4,true],
        ['zero velocities with ptemp',0,units==='lj'?.8:273.15,3,false],
        ['above threshold',2e-6,null,4,false],
        ['warm draw',units==='lj'?1:300,null,3,false]
    ]){
        test('LAMMPS '+units+' · NVE → run 0 → NPH · '+label+' on main and restart',{skip},async()=>{
            const plan=nphProject(units,{initialTemp,ptemp,start});
            assert.equal(plan.script.match(/^velocity /gm)?.length||0,initialTemp?1:0);
            assert.doesNotMatch(plan.script.split('label wb_s02')[1],/^velocity /m);
            assert.doesNotMatch(plan.files.find(f=>f.name==='in.after-s01').text,/^velocity /m);
            if(ptemp)assert.ok(plan.script.includes(' ptemp '+ptemp+'\n'));
            const result=await run(plan,null,{nph:true});
            for(const job of ['main','resume']){
                const {status,log,probe,files}=result[job];
                const context=job+'\n'+log.slice(-1200);
                assert.ok(probe>0,context);
                assert.doesNotMatch(log,/ERROR:|Lost atoms/,context);
                const {segments}=parseLammpsThermo(log);
                const probeIndex=job==='main'?1:0;
                assert.equal(segments.length,probeIndex+(blocked?1:2),context);
                const single=segments[probeIndex];
                assert.deepEqual(single.rows.map(row=>row.step),[start],context);
                const temperature=single.rows[0].values[single.columns.findIndex(c=>c.name==='Temp')];
                assert.ok(Number.isFinite(temperature)&&Math.abs(temperature-initialTemp)<=initialTemp*1e-7,context);
                if(blocked){
                    assert.equal(status,1,context);
                    assert.match(log,/^MatHPC s03-nph: NPH starts too cold\./m,context);
                    assert.deepEqual(Object.keys(files),[],job);
                }else{
                    assert.equal(status,0,context);
                    assert.doesNotMatch(log,/NPH starts too cold/,context);
                    checkSampling(files,plan.outputSchedule.workflow.stages[2].timing,start,!initialTemp);
                }
            }
        });
    }
}
