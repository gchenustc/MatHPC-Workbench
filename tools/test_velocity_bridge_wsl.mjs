// Opt-in. Use a local, licensed H PAW potential in WSL for the separate VASP test.
// No external archive, production structures or network access is required.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {estimateInputOutput} from '../web/structure/input-output-estimate.mjs';
import {buildVaspMdHandoff} from '../web/structure/vasp-md-handoff.mjs';
import {batchArchive} from '../web/structure/batch.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {parseStructure} from '../web/structure/index.mjs';
import {parseOutcar,matchOszicar,readIndexedForceOrMoment,readIndexedCell} from '../web/structure/vasp-output.mjs';
import {indexedXdatcarSampling,rescaleSchedule,rescaleEvent} from '../web/structure/vasp-md-evidence.mjs';
import {trajectoryStepCandidates,ionicStepCandidates,findVerifiedLink} from '../web/structure/vasp-frame-link.mjs';

function makeCases(sign,vaspOverrides={}){
    const source=`&FORCE_EVAL
  &SUBSYS
    &CELL
      ABC 7 7 7
    &END CELL
    &COORD
      H 3.125 3.5 3.5
      H 3.875 3.5 3.5
    &END COORD
    &VELOCITY
      UNIT angstrom/ps
      ${sign} ${sign*2} ${-sign*3}
      ${-sign} ${-sign*2} ${sign*3}
    &END VELOCITY
  &END SUBSYS
&END FORCE_EVAL`;
    const f=parseStructure(source,'cp2k-input',{readVelocities:true}).getFrame(0);
    const lmp=units=>buildLammpsProject(f,{job:'nve',velocity:'convert',units,masses:'1.008',
        dt:units==='real'?0.1:0.0001,thermo:1,dump:1,dumpVelocity:true,steps:2,cutoff:.5,epsilon:.01,sigma:.3});
    const cp=buildCp2kInput(f,{...defaultCp2kOptions(f,'pair'),run:'MD',ensemble:'NVE',initialVelocity:'frame',
        steps:2,cutoff:90,relativeCutoff:30,printVelocity:true,stride:1,timestep:.1});
    const vp=buildVaspProject(f,{job:'nve',mdVelocity:'frame',dt:.1,nsw:2,encut:270,ediff:1e-6,style:'Gamma',mesh:[1,1,1],...vaspOverrides});
    return {vp,cp,real:lmp('real'),metal:lmp('metal')};
}

function runWSL(jobs){
    const env=process.env;
    const payload={jobs,lmp:env.RDT_BRIDGE_LMP||'',cpHome:env.RDT_BRIDGE_CP2K_HOME||'',hPot:env.RDT_BRIDGE_VASP_POTCAR_H||'',vasp:env.RDT_BRIDGE_VASP_RUN||''};
    const helper=String.raw`
import base64, io, json, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path
payload=json.load(sys.stdin)
cp=Path(payload['cpHome']) if payload['cpHome'] else Path.home()/'soft/cp2k-2026.2'
env={**os.environ, 'OPENBLAS_NUM_THREADS':'1','MKL_NUM_THREADS':'1','OMP_NUM_THREADS':'1','CP2K_DATA_DIR':str(cp/'data')}
def read(path):
    return path.read_text(errors='replace')
def run(name,args,wd):
    p=subprocess.run(args,cwd=wd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,timeout=140)
    if p.returncode:
        raise RuntimeError(name+' failed with exit '+str(p.returncode))
    return p.stdout.decode(errors='replace')
with tempfile.TemporaryDirectory(prefix='wb-velocity-') as tmp:
    result=[]
    for i,job in enumerate(payload['jobs']):
        wd=Path(tmp)/str(i)
        wd.mkdir()
        kind=job['kind']
        if 'zip' in job:
            assert kind=='vasp'
            with zipfile.ZipFile(io.BytesIO(base64.b64decode(job['zip'],validate=True))) as z:
                expected=['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']
                if job['stage']==1:
                    expected.extend(['INCAR.02-equilibrate','INCAR.03-sample','MD-PLAN.txt'])
                assert sorted(z.namelist())==sorted(expected) and z.testzip() is None
                for name in expected:
                    (wd/name).write_bytes(z.read(name))
        else:
            for f in job['files']:
                assert Path(f['name']).name==f['name'] and f['name']!='POTCAR'
                (wd/f['name']).write_text(f['text'])
        if kind=='vasp':
            pot=Path(payload['hPot'])
            assert pot.is_absolute() and pot.is_file()
            (wd/'POTCAR').symlink_to(pot)
            run(kind,[payload['vasp'] or str(Path.home()/'soft/VASP/bin/vasp-run'),'1','std'],wd)
            out=read(wd/'OUTCAR')
            assert 'General timing and accounting' in out and 'VERY BAD NEWS' not in out
            lines=out.splitlines()
            blocks=[[[float(v) for v in row.split()[:3]] for row in lines[n+2:n+4]]
                     for n,line in enumerate(lines) if 'POSITION' in line and 'TOTAL-FORCE' in line]
            version=re.search(r'vasp\.(\d+\.\d+\.\d+)',out[:512],re.I)
            count=re.search(r'^\s*NSW\s*=\s*(\d+)',out,re.M)
            temps=[float(v) for v in re.findall(r'^\s*\d+\s+T=\s*([.0-9+Ee-]+)',read(wd/'OSZICAR'),re.M)]
            result.append(dict(kind=kind,positions=blocks,xd=read(wd/'XDATCAR'),cc=read(wd/'CONTCAR'),
                               version=version.group(1) if version else None,steps=int(count[1]) if count else None,temperatures=temps))
            if job.get('inspect'):
                result[-1].update(out=out,osz=read(wd/'OSZICAR'))
        elif kind=='cp2k':
            out=run(kind,[cp/'cp2k.ssmp','-i','pair.inp'],wd)
            assert 'PROGRAM ENDED AT' in out
            result.append(dict(kind=kind,pos=read(wd/'pair-pos-1.xyz'),vel=read(wd/'pair-vel-1.xyz')))
        else:
            out=run(kind,[payload['lmp'] or '/usr/local/bin/lmp-latest','-in','in.workbench'],wd)
            assert 'Loop time' in out
            result.append(dict(kind=kind,dump=read(wd/'trajectory.lammpstrj')))
    print(json.dumps(result))
`;
    const runner=join(env.SystemRoot||'C:\\Windows','System32','wsl.exe');
    const result=spawnSync(runner,['--exec','python3','-c',helper],{input:JSON.stringify(payload),encoding:'utf8',timeout:360000,maxBuffer:8*1024*1024});
    if(result.error)throw result.error;
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
}

const step=.1;
const velocities=[[.001,.002,-.003],[-.001,-.002,.003]];
const origins=[[3.125,3.5,3.5],[3.875,3.5,3.5]];
const rows=(frame,key)=>frame.atoms.map(a=>a[key]);

function close(actual,expected,tol,label){
    assert.equal(actual.length,2,label);
    actual.forEach((v,i)=>{
        assert.equal(v.length,3,label);
        v.forEach((x,j)=>assert.ok(Math.abs(x-expected[i][j])<=tol,
            label+' atom '+(i+1)+' component '+j+' got '+x+' expected '+expected[i][j]));
    });
}

// Changing only v -> -v cancels the common force at step zero. This test
// compares directed motion, independent of the Hamiltonian or absolute energy.
function checkMotion(series,tol,label){
    const [plus,minus]=series;
    for(const [zero] of series)close(zero,origins,tol,label+' initial positions');
    const response=plus[1].map((r,i)=>r.map((x,j)=>
        ((x-plus[0][i][j])-(minus[1][i][j]-minus[0][i][j]))/(2*step)));
    close(response,velocities,tol,label+' odd first-step response');
    return response[0];
}
const enabled=process.env.RDT_BRIDGE_MD_WSL==='1';
test('CP2K and LAMMPS real/metal read the same directed H2 NVE velocities',
    {skip:!enabled&&'RDT_BRIDGE_MD_WSL=1'},t=>{
    const jobs=[1,-1].flatMap(sign=>{
        const {cp,real,metal}=makeCases(sign);
        return [{kind:'cp2k',files:[{name:'pair.inp',text:cp.text}]},
            {kind:'real',files:real.files},{kind:'metal',files:metal.files}];
    });
    const results=runWSL(jobs);
    for(const kind of ['cp2k','real','metal']){
        const samples=results.filter(r=>r.kind===kind);
        assert.equal(samples.length,2);
        const frames=samples.map((r,i)=>{
            const get=n=>kind==='cp2k'?
                potentialInputFrame('pair-pos-1.xyz',r.pos,n,{sidecar:r.vel,sideUnit:'bohr/au_t'}):
                potentialInputFrame('trajectory.lammpstrj',r.dump,n,{types:'1=H',units:kind});
            const initial=get(1);
            assert.equal(initial.count,3);
            assert.equal(initial.frame.velocityUnit,'angstrom/fs');
            close(rows(initial.frame,'velocity'),velocities.map(v=>v.map(x=>i?-x:x)),2e-9,kind+' initial velocities');
            return [initial.frame,get(2).frame].map(frame=>rows(frame,'position'));
        });
        t.diagnostic(kind+' Δx/(2Δt) in Å/fs '+checkMotion(frames,2e-8,kind));
    }
});
test('VASP reads CP2K source velocities through generated POSCAR, XDATCAR and CONTCAR agree',
    {skip:(!enabled||!process.env.RDT_BRIDGE_VASP_POTCAR_H)&&'RDT_BRIDGE_MD_WSL=1 and RDT_BRIDGE_VASP_POTCAR_H'},t=>{
    const data=runWSL([1,-1].map(sign=>({kind:'vasp',files:makeCases(sign).vp.files})));
    assert.equal(data.length,2);
    const positions=data.map(r=>{
        const traj=parseStructure(r.xd,'xdatcar');
        assert.equal(traj.count,2);
        const last=potentialInputFrame('CONTCAR',r.cc);
        assert.equal(last.frame.velocityUnit,'angstrom/fs');
        const points=[0,1].map(index=>rows(traj.getFrame(index),'position'));
        close(rows(last.frame,'position'),points[1],5e-8,'CONTCAR final positions');
        // OUTCAR coordinates have only five decimal places.
        for(let i=0;i<2;i++)close(r.positions[i],points[i],6e-6,'OUTCAR positions');
        return [points[0],rows(last.frame,'position')];
    });
    t.diagnostic('VASP Δx/(2Δt) in Å/fs '+checkMotion(positions,1e-7,'VASP'));
});

test('VASP 5.4.4 fixed-cell ramp uses complete blocks for propagation, rescaling and XDATCAR',
    {skip:(!enabled||!process.env.RDT_BRIDGE_VASP_POTCAR_H)&&'RDT_BRIDGE_MD_WSL=1 and RDT_BRIDGE_VASP_POTCAR_H'},t=>{
    const cases=[
        {nsw:5,interval:2,written:[2,4],targets:[[1,375],[3,525]]},
        {nsw:6,interval:3,written:[3,6],targets:[[1,350],[4,500]]},
        {nsw:5,interval:1,written:[1,2,3,4,5],targets:[[1,360],[2,420],[3,480],[4,540],[5,600]]}
    ];
    const projects=cases.map(({nsw,interval})=>makeCases(1,{job:'nvt',temperature:300,mdThermal:'rescale',
        mdEnd:600,nsw,mdInterval:interval,mdStages:true,mdEquilibrate:3,mdSample:3,mdSampleMode:'nve'}).vp);
    const runs=runWSL(projects.map(p=>({kind:'vasp',files:p.files})));
    if(!runs.every(r=>r.version==='5.4.4'))return t.skip('This reference checks the recorded 5.4.4 block behavior');
    for(const [i,{nsw,interval,written,targets}] of cases.entries()){
        const r=runs[i],p=projects[i],label='NSW '+nsw+' NBLOCK '+interval;
        const traj=parseStructure(r.xd,'xdatcar');
        assert.equal(r.positions.length,written.at(-1),label+' OUTCAR');
        assert.equal(p.md.timing.stages[0].steps,r.steps,label+' effective NSW');
        assert.equal(estimateInputOutput('vasp',p,2).rows[0].n,traj.count,label+' file estimate');
        assert.deepEqual([...r.xd.matchAll(/configuration\s*=\s*(\d+)/ig)].map(m=>+m[1]),written,label);
        assert.equal(r.temperatures.length,r.positions.length,label+' OSZICAR');
        for(const [n,k] of targets)assert.ok(Math.abs(r.temperatures[n-1]-k)<=1,label+' step '+n+' target '+k);
        for(const [j,n] of written.entries())close(rows(traj.getFrame(j),'position'),r.positions[n-1],6e-6,label+' step '+n);
        const last=potentialInputFrame('CONTCAR',r.cc);
        assert.equal(last.frame.velocityUnit,'angstrom/fs');
        close(rows(last.frame,'position'),rows(traj.getFrame(traj.count-1),'position'),5e-8,label+' last positions');
        assert.equal(p.md.rescale.firstTarget,targets[0][1],label+' first target');
        assert.equal(p.md.rescale.lastTarget,targets.at(-1)[1],label+' last target');
        assert.equal(p.md.rescale.last,targets.at(-1)[0],label+' last rescaling');
        t.diagnostic(label+' · '+r.positions.length+' ionic steps · XDATCAR '+written.join(', '));
    }
});

test('VASP 5.4.4 NVE with explicit KBLOCK, including outer and inner reset',
    {skip:(!enabled||!process.env.RDT_BRIDGE_VASP_POTCAR_H)&&'RDT_BRIDGE_MD_WSL=1 and RDT_BRIDGE_VASP_POTCAR_H'},t=>{
    const cases=[[7,2,2,[2,4]],[7,2,4,[2,4,6]],[5,9,2,[5]]];
    const projects=cases.map(([nsw,n,k])=>makeCases(1,{nsw,additional:'NBLOCK='+n+'\nKBLOCK='+k}).vp);
    const runs=runWSL(projects.map(p=>({kind:'vasp',files:p.files})));
    if(!runs.every(r=>r.version==='5.4.4'))return t.skip('This reference checks the recorded 5.4.4 block behavior');
    runs.forEach((r,i)=>{
        const [nsw,n,k,expected]=cases[i];
        const label=[nsw,n,k].join('/');
        const p=projects[i],budget=estimateInputOutput('vasp',p,2);
        assert.deepEqual([...r.xd.matchAll(/configuration\s*=\s*(\d+)/ig)].map(m=>+m[1]),expected,label);
        assert.equal(r.steps,r.positions.length,label+' actual steps');
        assert.equal(p.md.timing.steps,r.steps,label+' effective NSW');
        assert.equal(p.md.timing.frames,expected.length,label+' scheduled frames');
        assert.equal(budget.rows[0].n,expected.length,label+' budget');
        t.diagnostic('NSW/NBLOCK/KBLOCK '+label+' · '+r.steps+' steps · XDATCAR '+expected.join(', '));
    });
});


test('VASP staged ZIP handoff · ramp → equilibration → NVE with no other restart files',
    {skip:(!enabled||!process.env.RDT_BRIDGE_VASP_POTCAR_H)&&'RDT_BRIDGE_MD_WSL=1 and RDT_BRIDGE_VASP_POTCAR_H'},async t=>{
    const {vp}=makeCases(1,{job:'nvt',mdThermal:'rescale',nsw:5,temperature:300,mdEnd:600,mdInterval:2,
        mdStages:true,mdEquilibrate:3,mdSample:3,mdSampleMode:'nve'});
    let prior;
    const stats=[];
    for(const stage of [1,2,3]){
        const {files}=stage===1?vp:buildVaspMdHandoff(vp,prior.cc,stage);
        const input=potentialInputFrame('POSCAR',files.find(f=>f.name==='POSCAR').text).frame;
        if(prior){
            const previous=potentialInputFrame('CONTCAR',prior.cc).frame;
            close(rows(input,'position'),rows(previous,'position'),1e-12,'new coordinates');
            close(rows(input,'velocity'),rows(previous,'velocity'),1e-13,'new velocities');
        }
        const zip=Buffer.from(await batchArchive(files).arrayBuffer()).toString('base64');
        const [out]=runWSL([{kind:'vasp',zip,stage}]);
        const expected=vp.md.timing.stages[stage-1];
        const trajectory=parseStructure(out.xd,'xdatcar');
        if(out.version==='5.4.4'){
            assert.equal(out.steps,expected.steps);
            assert.equal(trajectory.count,expected.frames);
        }
        assert.equal(out.positions.length,out.steps);
        assert.equal(out.temperatures.length,out.steps);
        close(out.positions[0],rows(input,'position'),6e-6,'first OUTCAR step');
        if(stage>1)close(rows(trajectory.getFrame(0),'position'),rows(input,'position'),5e-8,'first XDATCAR frame');
        const last=potentialInputFrame('CONTCAR',out.cc).frame;
        close(rows(last,'position'),out.positions.at(-1),6e-6,'completed stage');
        assert.equal(last.velocityUnit,'angstrom/fs');
        assert.ok(last.atoms.every(a=>a.velocity.every(Number.isFinite)));
        stats.push([files.length,out.steps,trajectory.count].join('/'));prior=out;
    }
    t.diagnostic('VASP '+prior.version+' · ZIP entries / steps / XDATCAR frames · '+stats.join(' → '));
});

test('VASP 5.4.4 slow MD · independent OUTCAR/OSZICAR temperature and two-way XDATCAR checks',
    {skip:(!enabled||!process.env.RDT_BRIDGE_VASP_POTCAR_H)&&'RDT_BRIDGE_MD_WSL=1 and RDT_BRIDGE_VASP_POTCAR_H'},async t=>{
    const {vp}=makeCases(1,{job:'nvt',temperature:300,mdEnd:600,mdThermal:'rescale',nsw:5,mdInterval:2,dt:.01,mdStages:true});
    const [r]=runWSL([{kind:'vasp',inspect:true,files:vp.files}]);
    if(r.version!=='5.4.4')return t.skip('This reference checks VASP 5.4.4 only');
    const bytes=Buffer.from(r.out),read=async(start,length)=>bytes.subarray(start,start+length);
    const output=await parseOutcar({size:bytes.length,read}),run=output.runs[0];
    const paired=matchOszicar(output,r.osz),trajectory=parseStructure(r.xd,'xdatcar');
    assert.equal(output.runs.length,1);
    assert.equal(paired.verified,4);assert.equal(paired.conflicts,0);
    assert.equal(run.settings.KBLOCK,1);assert.equal(run.settings.NBLOCK,2);
    const plan=rescaleSchedule(run),sampling=indexedXdatcarSampling(trajectory);
    assert.deepEqual(sampling,{count:2,stride:2});
    assert.equal(plan.count,2);assert.equal(plan.steps,4);
    for(const [i,step,target] of [[0,1,375],[1,3,525]]){
        const event=rescaleEvent(plan,output.records,i);
        assert.equal(event.step,step);assert.equal(event.target,target);
        assert.equal(event.source,'OUTCAR');assert.ok(Math.abs(event.actual-target)<=.02);
        assert.equal(event.planned,trajectory.stepAt(i));assert.equal(plan.target(event.planned),undefined);
    }
    const geometry=async step=>{
        const row=output.records[step-1],cell=await readIndexedCell(read,row.geometryCell);
        const coords=await readIndexedForceOrMoment(read,row.tables.force,'positions');
        return {cell,atoms:coords.map(({position},i)=>({id:i+1,element:run.species[0].element,position}))};
    };
    const frame=n=>trajectory.getFrame(trajectory.findStep(n));
    for(const step of [2,4]){
        const candidates=trajectoryStepCandidates(step,2,run,sampling);
        assert.equal(await findVerifiedLink(candidates,await geometry(step),frame),step);
        const reverse=ionicStepCandidates(step,2,run,sampling);
        assert.equal(await findVerifiedLink(reverse,frame(step),geometry),step);
    }
    t.diagnostic('0.01 fs · rescale steps 1/3 at 375/525 K · XDATCAR 2/4 · 4 OSZICAR records verified');
});
