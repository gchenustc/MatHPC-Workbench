// Windows: RDT_LMP_WSL=1 node --test tools/test_lammps_workflow_zip_wsl.mjs
// The workbench generates every input. Python independently opens the ZIP in
// an empty temporary WSL directory. The second run sees only original inputs
// and the chosen binary checkpoint, never output left by the first run.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {decodeWorkflow,makeStage,newWorkflow} from '../web/structure/lammps-workflow.mjs';
import {estimateInputOutput} from '../web/structure/input-output-estimate.mjs';
import {batchArchive} from '../web/structure/batch.mjs';
import {parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';
import {parseLammps} from '../web/structure/md.mjs';

const enabled=process.platform==='win32'&&process.env.RDT_LMP_WSL==='1';
function synthetic(units) {
    const atoms=[],a=1.65;
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)for(let k=0;k<4;k++){
        for(const offset of [[.25,.25,.25],[.75,.75,.25],[.25,.75,.75],[.75,.25,.75]]){
            const position=offset.map((d,n)=>a*(d+[i,j,k][n]));
            atoms.push({id:atoms.length+1,element:'Ar',position,mass:units==='lj'?1:39.95});
        }
    }
    const frame={atoms,units:units==='lj'?'native':'angstrom',sourceUnits:units,
        cell:[[4*a,0,0],[0,4*a,0],[0,0,4*a]],pbc:[true,true,true],pbcKnown:[true,true,true]};
    const dt={real:.1,metal:.0001,lj:.001}[units];
    const md=(kind,steps,factor,dump,checkpoint)=>({...makeStage(kind,units),
        steps,dt:dt*factor,dump,thermo:2,checkpoint,dumpVelocity:true,dumpForce:true});
    const stages=[makeStage('minimize',units),md('nvt',5,1,2,true),md('nve',4,2,2,true),md('nve',3,1,3,false)];
    const workflow={...newWorkflow(units),stages};
    const build=workflow=>buildLammpsProject(frame,{version:'30Sep2026',units,workflow});
    const plan=build(workflow);
    const decoded=decodeWorkflow(plan.files.find(f=>f.name==='workflow.json').text,units);
    assert.deepEqual(decoded,workflow);
    assert.deepEqual(build(decoded).files,plan.files);
    return {plan,dt,frame};
}

async function run(files) {
    const archive=Buffer.from(await batchArchive(files).arrayBuffer()).toString('base64');
    const helper=String.raw`
import base64, io, json, os, subprocess, sys, tempfile, zipfile
from pathlib import Path
env={**os.environ,"OMP_NUM_THREADS":"1","OPENBLAS_NUM_THREADS":"1"}
with tempfile.TemporaryDirectory(prefix="mathpc-lmp-") as tmp:
    root=Path(tmp)
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(sys.stdin.read()))) as z:
        assert z.testzip() is None
        assert z.namelist()==["in.workbench","structure.data","in.after-s02","in.after-s03","workflow.json","CHECKLIST.txt"]
        def job(name,source=None):
            here=root/name
            here.mkdir()
            z.extractall(here)
            assert not list(here.glob("*.restart"))
            if source:
                (here/source).write_bytes((root/"in.workbench"/source).read_bytes())
            p=subprocess.run(["/usr/local/bin/lmp-latest","-in",name],env=env,cwd=here,timeout=45,
                stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            assert not p.returncode,p.stdout[-1500:]
            return dict(output=(here/"log.lammps").read_text(),dumps={f.name:f.read_text() for f in here.glob("*.lammpstrj")})
        print(json.dumps([job("in.workbench"),job("in.after-s02","s02-nvt.restart"),job("in.after-s03","s03-nve.restart")]))
`;
    const command=join(process.env.SystemRoot||'C:\\Windows','System32','wsl.exe');
    const child=promisify(execFile)(command,['--exec','/usr/bin/python3','-I','-c',helper],
        {windowsHide:true,timeout:160000,maxBuffer:12*1024*1024});
    child.child.stdin.on('error',()=>{});
    child.child.stdin.end(archive);
    return JSON.parse((await child).stdout);
}
const near=(a,b,e=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' vs '+b);

for(const units of ['metal','lj','real']){
    test('LAMMPS '+units+' · ZIP, absolute sample steps and elapsed time after two checkpoints',
        {skip:!enabled&&'Set RDT_LMP_WSL=1 on Windows to run lmp-latest'},async t=>{
        const {plan,dt,frame}=synthetic(units);
        const {stages,duration}=plan.outputSchedule.workflow;
        near(duration,16*dt);
        const estimate=estimateInputOutput('lammps',plan,frame.atoms.length);
        assert.deepEqual(estimate.rows.filter(r=>!r.records).map(r=>r.n),[1,3,3,2]);
        const runs=await run(plan.files);
        const expectedSteps=[null,[0,2,4,5],[5,6,8,9],[9,10,12]];
        const expectedTimes=[null,[0,2,4,5],[5,7,11,13],[13,14,16]];
        const dumpSteps=[null,[0,2,4],[5,6,8],[9,12]];
        const reference=new Map();
        for(const [j,{output,dumps}] of runs.entries()){
            assert.match(output,/^LAMMPS \(/m);
            assert.doesNotMatch(output,/ERROR:|[Ll]ost atoms|time integrated more than once/);
            const {segments}=parseLammpsThermo(output),start=[0,2,3][j];
            assert.equal(segments.length,stages.length-start);
            const wanted=stages.slice(start).map(s=>s.prefix+'.lammpstrj');
            assert.deepEqual(Object.keys(dumps).sort(),wanted);
            if(!j)t.diagnostic(output.split('\n')[0]+' · '+units+' · '+frame.atoms.length+' atoms');
            const summary=[];
            for(let i=Math.max(1,start);i<stages.length;i++){
                const stage=stages[i],timing=stage.timing,segment=segments[i-start],rows=Array.from(segment.rows);
                assert.deepEqual(rows.map(r=>r.step),expectedSteps[i]);
                assert.equal(rows.length,timing.thermo.count);
                const index=segment.columns.findIndex(c=>c.key==='dt');
                assert.ok(index>=0);
                for(const [k,r] of rows.entries()){
                    near(r.time,dt*expectedTimes[i][k]);
                    near(r.values[index],stage.dt);
                    assert.ok(r.values.every(Number.isFinite));
                }
                near(rows[0].time,timing.startTime);
                near(rows.at(-1).time,timing.endTime);
                const data=parseLammps(dumps[stage.prefix+'.lammpstrj'],'lammps-dump');
                const frames=Array.from({length:data.count},(_,k)=>data.getFrame(k));
                assert.deepEqual(frames.map(f=>f.step),dumpSteps[i]);
                assert.equal(frames.length,timing.dump.count);
                assert.equal(frames.at(-1).step,timing.dump.last);
                for(const f of frames){
                    assert.equal(f.atoms.length,frame.atoms.length);
                    const values=f.atoms.flatMap(a=>[a.id,...a.position,...a.velocity,...a.force]);
                    assert.ok(values.every(Number.isFinite));
                    const key=stage.prefix+'@'+f.step;
                    if(!j)reference.set(key,values);
                    else values.forEach((x,k)=>near(x,reference.get(key)[k],1e-8));
                }
                summary.push(stage.prefix+' '+frames.map(f=>f.step).join('/')+' → '+rows.at(-1).time);
            }
            t.diagnostic((j?stages[start-1].resume:'in.workbench')+' · '+summary.join(' · '));
        }
    });
}
