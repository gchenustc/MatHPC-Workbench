import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasLammpsRunner,runLammps} from './lammps-test-runner.mjs';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildLammpsProject as build,lammpsDefaults} from '../web/structure/lammps-project.mjs';

const frame=(style='lj')=>({
    cell:[[20,0,0],[0,20,0],[0,0,20]],pbc:[true,true,true],sourceUnits:style,
    units:style==='lj'?'native':'angstrom',
    atoms:[
        {id:1,type:1,element:'Ar',mass:1,position:[19.8,2,3],velocity:[0.6,0.25,-0.1],imageFlags:[2,-1,0]},
        {id:2,type:2,element:'Ne',mass:3,position:[6,11,14],velocity:[0.2,-0.4,0.3],imageFlags:[-2,0,1]}
    ]
});
const dynamics={units:'lj',job:'nve',dt:0.2,steps:5,restart:2,velocity:'keep',thermo:1,
    packages:'none',version:'22Jul2025 Update 4'};
const active={msdEnabled:true,msdEvery:2,msdCom:false,vacfEnabled:true,vacfEvery:1};
const named=(p,name)=>p.files.find(f=>f.name===name)?.text;
const near=(v,x,tol=1e-10)=>assert.ok(Math.abs(v-x)<=tol,v+' != '+x);

test('MSD and VACF are independent opt-in and do not change disabled project bytes',()=>{
    const f=frame(),original=structuredClone(f),saved=build(f,dynamics),p=build(f,{...dynamics,...active});
    for(const [k,other] of [['msd','vacf'],['vacf','msd']]){
        assert.equal(lammpsDefaults('nve','lj')[k+'Enabled'],false);
        const off=build(f,{...dynamics,[k+'Enabled']:false,[k+'Every']:'1\nclear'});
        assert.deepEqual(off.files,saved.files);
        const alone=build(f,{...dynamics,[k+'Enabled']:true});
        assert.ok(alone.outputSchedule[k]);assert.equal(alone.outputSchedule[other],undefined);
        assert.equal(alone.requiredPackages.length,0);
    }
    for(const job of ['minimize','run0']){
        const stationary={...dynamics,job};
        assert.deepEqual(build(f,{...stationary,...active,msdEvery:0,vacfEvery:0}).files,build(f,stationary).files);
    }
    assert.deepEqual(f,original);
    assert.equal(p.data,saved.data);
    assert.deepEqual(p.files.map(x=>x.name),saved.files.map(x=>x.name));
});

test('per-segment compute IDs, references, scalar columns, time lag and independent cadence',()=>{
    const p=build(frame(),{...dynamics,...active,msdCom:true,rdfEnabled:true,rdfEvery:1,rdfFrequency:5,rdfRepeat:5,dump:1});
    const cont=named(p,'in.continue');
    assert.match(p.script,/^compute wbMSD all msd com yes average no$/m);
    assert.match(p.script,/^compute wbVACF all vacf$/m);
    assert.match(cont,/^compute wbMSDNext all msd com yes average no$/m);
    assert.match(cont,/^compute wbVACFNext all vacf$/m);
    assert.doesNotMatch(cont,/^reset_timestep|^compute (wbMSD|wbVACF) all/m);
    assert.match(p.script,/^variable wbMSDOrigin equal \$\(step:%\.0f\)$/m);
    assert.match(p.script,/^variable wbMSDLag equal \(step-v_wbMSDOrigin\)\*dt$/m);
    assert.match(p.script,/wbMSDReport all ave\/time 2 1 2 v_wbMSDOrigin v_wbMSDLag c_wbMSD\[1\] c_wbMSD\[2\] c_wbMSD\[3\] c_wbMSD\[4\] file msd\.dat mode scalar/);
    assert.match(cont,/wbVACFNextReport all ave\/time 1 1 1 v_wbVACFNextOrigin v_wbVACFNextLag .* file vacf\.continue\.dat mode scalar/);
    assert.match(p.script,/wbAverage all ave\/time/);
    assert.equal(p.outputSchedule.msd.valueUnit,'σ²');
    assert.deepEqual(p.outputSchedule.msd.segments,[
        {referenceStep:0,firstSampleStep:0,sampleCount:3,hasOrigin:true},
        {referenceStep:5,firstSampleStep:6,sampleCount:3,hasOrigin:false}
    ]);
    assert.deepEqual(p.outputSchedule.vacf.segments,[
        {referenceStep:0,firstSampleStep:0,sampleCount:6,hasOrigin:true},
        {referenceStep:5,firstSampleStep:5,sampleCount:6,hasOrigin:true}
    ]);
    assert.equal(p.outputSchedule.vacf.valueUnit,'(σ/τ)²');
    assert.equal(p.outputSchedule.vacf.integralUnit,'σ²/τ');
    assert.ok(!p.files.some(f=>/(msd|vacf)\..*dat/i.test(f.name)));
    assert.match(named(p,'CHECKLIST.txt'),/no diffusion coefficient is computed/);
    assert.ok(p.warnings.some(w=>w.code==='msdNoOriginSample'));
    assert.ok(!p.warnings.some(w=>w.code==='vacfNoOriginSample'));
});

test('bad active intervals and output collisions fail; recovery, short runs and optional units',()=>{
    for(const k of ['msd','vacf']){
        for(const v of [0,-1,1.5,2147483648,'','1\nclear',NaN]){
            assert.throws(()=>build(frame(),{...dynamics,...active,[k+'Every']:v}),e=>e.field===k+'Every'&&e.code==='number');
        }
        const short=build(frame(),{...dynamics,...active,[k+'Every']:50});
        assert.ok(short.warnings.some(w=>w.code===k+'MainShort'));
        assert.ok(short.warnings.some(w=>w.code===k+'ContinueShort'));
        assert.equal(short.outputSchedule[k].segments[1].sampleCount,0);
        const ext={...dynamics,units:'metal',pair:'eam/alloy',elements:'Ar Ne',packages:'MANYBODY',[k+'Enabled']:true};
        for(const potential of [k.toUpperCase()+'.DAT',k+'.continue.dat'])
            assert.throws(()=>build(frame('metal'),{...ext,potential}),e=>e.field==='potential'&&e.code===k+'Conflict');
        assert.doesNotThrow(()=>build(frame('metal'),{...ext,potential:k+'.continue.dat',restart:0}));
        assert.doesNotThrow(()=>build(frame('metal'),{...ext,potential:k+'.dat',[k+'Enabled']:false}));
    }
    for(const [units,time] of [['metal','ps'],['real','fs']]){
        const p=build(frame(units),{...dynamics,...active,units,job:'npt'});
        assert.equal(p.outputSchedule.msd.valueUnit,'Å²');
        assert.equal(p.outputSchedule.vacf.valueUnit,'(Å/'+time+')²');
        assert.equal(p.outputSchedule.vacf.integralUnit,'Å²/'+time);
        assert.equal(p.outputSchedule.vacf.columnNames[2],'Lag_'+time);
        assert.ok(p.warnings.some(w=>w.code==='msdChangingCell'));
        assert.ok(p.warnings.some(w=>w.code==='vacfEnsemble'));
    }
});

const solverEnabled=hasLammpsRunner();
function run(p,verify,t){
    const root=mkdtempSync(join(tmpdir(),'matHPC-wb09-lmp-'));
    for(const {name,text} of p.files)writeFileSync(join(root,name),text,'utf8');
    const outputs=[];
    for(const input of ['in.workbench','in.continue']){
        const log=input+'.log';
        const r=runLammps(['-log',log,'-in',input],{cwd:root,encoding:'utf8',timeout:60000});
        assert.equal(r.status,0,String(r.error??'')+'\n'+r.stdout+'\n'+r.stderr+'\nEvidence: '+root);
        outputs.push(r.stdout);
    }
    const read=file=>readFileSync(join(root,file),'utf8');
    const series=(file,ref,steps)=>{
        const s=read(file);
        assert.match(s,/units lj/);
        assert.doesNotMatch(s,/\$\(/);
        assert.match(s,/# Step ReferenceStep Lag_tau \S+ \S+ \S+ \S+/);
        const rows=s.trim().split(/\r?\n/).filter(line=>!line.startsWith('#')).map(line=>line.trim().split(/\s+/).map(Number));
        assert.deepEqual(rows.map(r=>r[0]),steps);
        for(const [step,reference,lag,...values] of rows){
            assert.equal(reference,ref);
            near(lag,(step-ref)*p.outputSchedule.vacf.dt);
            assert.equal(values.length,4);
            near(values[0]+values[1]+values[2],values[3]);
        }
        t.diagnostic(file+' · rows '+rows.length+' · first '+JSON.stringify(rows[0])+' · last '+JSON.stringify(rows.at(-1)));
        return rows;
    };
    t.diagnostic(outputs[0].split(/\r?\n/).find(line=>line.startsWith('LAMMPS ('))??'LAMMPS executable output did not show a version banner');
    verify({read,series});
    rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}

test('real LAMMPS: ballistic periodic crossing, optional mass-weighted COM removal and true segment lags',
    {skip:!solverEnabled&&'Set RDT_LMP_EXE or RDT_LMP_WSL=1 on Windows'},t=>{
    for(const com of [false,true]){
        const f=frame(),p=build(f,{...dynamics,...active,msdCom:com});
        run(p,({series})=>{
            const vr=f.atoms.map(({velocity})=>velocity);
            const vcom=vr[0].map((v,i)=>(v+3*vr[1][i])/4);
            for(const [suffix,ref,steps,vsteps] of [['',0,[0,2,4],[0,1,2,3,4,5]],
                ['.continue',5,[6,8,10],[5,6,7,8,9,10]]]){
                for(const [,,lag,...msd] of series('msd'+suffix+'.dat',ref,steps)){
                    for(let i=0;i<3;i++)near(msd[i],vr.reduce((sum,v)=>sum+((v[i]-(com?vcom[i]:0))*lag)**2,0)/2);
                }
                for(const [,,,...vacf] of series('vacf'+suffix+'.dat',ref,vsteps)){
                    for(let i=0;i<3;i++)near(vacf[i],(vr[0][i]**2+vr[1][i]**2)/2);
                }
            }
        },t);
    }
});

test('real LAMMPS: continuation VACF uses its own initial velocities, not the restart store from the main run',
    {skip:!solverEnabled&&'Set RDT_LMP_EXE or RDT_LMP_WSL=1 on Windows'},t=>{
    const f=frame();
    f.atoms[0].position=[4,2,3];f.atoms[1].position=[5.3,2,3];
    f.atoms[0].velocity=[.01,0,0];f.atoms[1].velocity=[-.02,0,0];
    const p=build(f,{...dynamics,...active,dt:.01,dump:1});
    const parseV=text=>new Map(text.trim().split(/ITEM: TIMESTEP\r?\n/).filter(Boolean).map(chunk=>{
        const lines=chunk.trim().split(/\r?\n/),head=lines.findIndex(l=>l.startsWith('ITEM: ATOMS '));
        const vx=lines[head].slice(12).split(/\s+/).indexOf('vx');
        assert.ok(vx>=0);
        return [Number(lines[0]),lines.slice(head+1).map(row=>Number(row.trim().split(/\s+/)[vx]))];
    }));
    run(p,({read,series})=>{
        const main=parseV(read('trajectory.lammpstrj')),next=parseV(read('trajectory.continue.lammpstrj'));
        const dot=(v,w)=>v.reduce((sum,x,i)=>sum+x*w[i],0)/2;
        assert.ok(Math.abs(dot(next.get(5),next.get(5))-dot(next.get(5),main.get(0)))>1e-6);
        for(const [t,,,x,y,z] of series('vacf.continue.dat',5,[5,6,7,8,9,10])){
            // Default dump has six significant digits; binary restart and VACF retain more.
            near(x,dot(next.get(t),next.get(5)),1e-7);near(y,0);near(z,0);
        }
    },t);
});
