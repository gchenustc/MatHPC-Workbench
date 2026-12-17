import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';

import {run,skip,thermoRows} from './wb10-lammps-native.mjs';

const fcc=()=>{
    const atoms=[];
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)
        for(const [x,y,z] of [[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]])
            atoms.push({id:atoms.length+1,type:1,element:'Ar',mass:1,position:[1.65*(i+x),1.65*(j+y),1.65*(k+z)],
                velocity:[(j-1)*.1,(k-1)*.1,(i-1)*.1]});
    return {sourceUnits:'lj',units:'native',pbc:[true,true,true],pbcKnown:[true,true,true],
        cell:[[4.95,0,0],[0,4.95,0],[0,0,4.95]],atoms};
};
const dimers=()=>{
    const atoms=[[2,2,2],[3.02,2,2],[7,7,7],[8.03,7,7]].map((position,i)=>({position,type:1,id:i+1,
        moleculeId:i<2?1:2,mass:1,element:'Ar',velocity:[i%2?.1:-.1,0,0]}));
    return {sourceUnits:'lj',units:'native',pbc:[true,true,true],pbcKnown:[true,true,true],atomStyle:'bond',
        lammpsBonds:[{id:1,type:1,a:1,b:2},{id:2,type:1,a:3,b:4}],lammpsBondTypes:1,
        cell:[[12,0,0],[0,12,0],[0,0,12]],atoms};
};
const base={job:'nve',units:'lj',velocity:'keep',version:'22Jul2025 Update 4',packages:'none',thermo:1,steps:8,dt:.001};
const shake={...base,bond:'harmonic',bondR0:1,shakeEnabled:true,packages:'MOLECULE RIGID',dump:1,shakeTolerance:1e-8,shakeIterations:100,shakeStats:2};
const sequence={...base,equilibrateEnabled:true,equilSteps:5,equilTemp:.5,equilDamp:.05};
const stress={...base,dump:1,dumpStress:true};
const adapt={...base,adaptiveEnabled:true,adaptSteps:5,adaptEvery:1,adaptMaxDt:.002,adaptDisplacement:.00001};
const rejects=(frame,inputs,code)=>assert.throws(()=>build(frame,inputs),e=>e.code===code);
export function wb10StageDecks(){
    return [
        ['25-shake',build(dimers(),shake)],
        ['27-sequence',build(fcc(),sequence)],
        ['28-stress',build(fcc(),stress)],
        ['30-adaptive',build(fcc(),adapt)]
    ];
}
test('#25 requires supported molecular clusters and preserves the actual type-1 topology',()=>{
    const f=dimers(),copy=structuredClone(f),p=build(f,shake);
    assert.deepEqual(p.requiredPackages,['MOLECULE','RIGID']);assert.deepEqual(f,copy);
    assert.deepEqual(p.outputSchedule.shake,{tolerance:1e-8,iterations:100,stats:2,clusters:2,length:1,lengthUnit:'σ'});
    assert.match(p.script,/^fix integrate all nve\nfix wbShake all shake 1e-8 100 2 b 1$/m);
    assert.doesNotMatch(p.script,/\bb 1 a\b|group .+ id|fix .+ rigid/);
    rejects(f,{...shake,packages:'MOLECULE'},'missingPackage');
    rejects(fcc(),{...base,shakeEnabled:true,packages:'RIGID'},'shakeTopology');
    rejects(f,{...shake,restart:2},'shakeCombination');
    rejects(f,{...shake,shakeTolerance:.1},'shakeTolerance');
    const chain=structuredClone(f);chain.lammpsBonds.push({id:3,type:1,a:2,b:3});
    rejects(chain,shake,'shakeCluster');
    const ring=structuredClone(f);ring.lammpsBonds.push({id:3,type:1,a:2,b:3},{id:4,type:1,a:3,b:1});
    rejects(ring,shake,'shakeCluster');
    assert.doesNotMatch(build(f,{...shake,shakeEnabled:false,packages:'MOLECULE'}).script,/wbShake/);
});
test('#27 runs one NVT integrator at a time, reuses positions/velocities, and retains step clock',()=>{
    const f=fcc(),p=build(f,sequence),off=build(f,base);
    assert.equal(p.data,off.data);
    assert.match(p.script,/^fix wbEquil all nvt temp 0.5 0.5 0.05\nrun 5\nunfix wbEquil\nfix integrate all nve\nrun 8$/m);
    assert.equal((p.script.match(/^read_data /gm)||[]).length,1);
    assert.doesNotMatch(p.script,/^velocity |^reset_timestep|^read_restart/m);
    assert.deepEqual(p.files.map(f=>f.name),off.files.map(f=>f.name));
    rejects(f,{...sequence,adaptiveEnabled:true},'equilibrateCombination');
    rejects(f,{...sequence,msdEnabled:true},'equilibrateCombination');
    rejects(f,{...sequence,langevin:true},'equilibrateJob');
    rejects(f,{...sequence,restart:2},'equilibrateCombination');
    assert.deepEqual(build(f,{...sequence,equilibrateEnabled:false,equilTemp:-1}).files,off.files);
});
test('#28 adds six typed columns only to an existing fixed-cell LJ dump',()=>{
    const f=fcc(),p=build(f,stress),off=build(f,{...stress,dumpStress:false});
    const names=[1,2,3,4,5,6].map(i=>'c_wbVirial['+i+']');
    assert.deepEqual(p.outputSchedule.dumpColumns,[...off.outputSchedule.dumpColumns,...names]);
    assert.deepEqual(p.outputSchedule.atomStress.files,['trajectory.lammpstrj']);
    assert.equal(p.outputSchedule.atomStress.valueUnit,'ε');
    assert.doesNotMatch(off.script,/wbVirial/);
    assert.match(p.script,/^compute wbVirial all stress\/atom NULL virial$/m);
    assert.deepEqual(p.outputSchedule.thermoColumns,off.outputSchedule.thermoColumns);
    assert.equal(p.data,off.data);
    rejects(f,{...stress,dump:0},'stressDump');
    rejects(f,{...stress,job:'npt'},'stressSystem');
    rejects(f,{...stress,boundary:'p p s'},'stressSystem');
    rejects(dimers(),{...stress,bond:'harmonic',packages:'MOLECULE'},'stressSystem');
});
test('#30 records actual time only during adaptive preprocessing and restores the fixed timestep',()=>{
    const f=fcc(),p=build(f,adapt);
    assert.match(p.script,/^fix wbAdaptIntegrate all nve\nfix wbAdaptStep all dt\/reset 1 NULL 0.002 0.00001 units box$/m);
    assert.match(p.script,/^variable wbAdaptTime equal time\nvariable wbAdaptDt equal dt\nfix wbAdaptRecord all ave\/time 1 1 1 v_wbAdaptTime v_wbAdaptDt file adaptive-time\.dat/m);
    assert.match(p.script,/^run 5\nunfix wbAdaptRecord\nunfix wbAdaptStep\nunfix wbAdaptIntegrate\ntimestep 0.001\nfix integrate all nve\nrun 8$/m);
    assert.ok(p.files.every(f=>f.name!=='adaptive-time.dat'));
    assert.equal(p.outputSchedule.adaptive.timeUnit,'τ');
    rejects(f,{...adapt,adaptEvery:6},'adaptiveCadence');
    rejects(f,{...adapt,steps:2147483647},'adaptiveTotal');
    rejects(f,{...adapt,adaptDisplacement:0},'number');
    rejects(f,{...adapt,vacfEnabled:true},'adaptiveCombination');
    rejects(f,{...adapt,densityEnabled:true,steps:100},'adaptiveCombination');
    rejects(f,{...adapt,restart:2},'adaptiveCombination');
    assert.deepEqual(build(f,{...adapt,adaptiveEnabled:false,adaptEvery:0}).files,build(f,base).files);
});

function readDump(read,n){
    const frames=read('trajectory.lammpstrj').trim().split('ITEM: TIMESTEP').slice(1);
    assert.equal(frames.length,9);
    return frames.map((chunk,step)=>{
        const lines=chunk.trim().split(/\r?\n/);
        assert.equal(+lines[0],step);
        const atoms=lines.slice(8).map(line=>line.trim().split(/\s+/).map(Number));
        assert.equal(atoms.length,n);
        assert.ok(atoms.every((a,i)=>a[0]===i+1&&a.every(Number.isFinite)));
        return atoms;
    });
}
test('#25 real SHAKE constrains both dimer lengths on every dumped step', {skip},()=>{
    const r=run(build(dimers(),shake),'25-shake');
    for(const atoms of readDump(r.read,4)){
        for(const i of [0,2]){
            const d=atoms[i].slice(2,5).map((v,k)=>atoms[i+1][2+k]-v);
            assert.ok(Math.abs(Math.hypot(...d)-1)<1e-5);
        }
    }
});

const continuous=log=>{
    const rows=thermoRows(log);
    assert.deepEqual(rows.map(r=>r[0]),[0,1,2,3,4,5,5,6,7,8,9,10,11,12,13]);
    assert.deepEqual(rows[5],rows[6]);
    assert.ok(Math.abs(rows.at(-1)[4]-rows[6][4])<1e-5);
    return rows;
};
test('#27 real NVT hands the warmed state to NVE at the same step', {skip},()=>{
    const rows=continuous(run(build(fcc(),sequence),'27-sequence').log);
    assert.ok(rows[5][1]>rows[0][1]);
});
test('#28 virial dump plus kinetic contribution reproduces the LJ pressure', {skip},()=>{
    const r=run(build(fcc(),stress),'28-stress');
    const rows=thermoRows(r.log);
    assert.equal(rows.length,9);
    for(const [step,atoms] of readDump(r.read,108).entries()){
        assert.ok(atoms.every(a=>a.length===17));
        // Unit masses. The last six columns omit kinetic stress and use the negative virial sign.
        const sum=atoms.reduce((acc,a)=>acc+a[8]**2+a[9]**2+a[10]**2-a[11]-a[12]-a[13],0);
        assert.equal(rows[step][0],step);
        assert.ok(Math.abs(sum/(3*rows[step][6])-rows[step][5])<2e-5);
    }
});
test('#30 variable step time is accumulated using each preceding dt', {skip},()=>{
    const r=run(build(fcc(),adapt),'30-adaptive');
    continuous(r.log);
    const times=r.read('adaptive-time.dat').trim().split(/\r?\n/).filter(l=>!l.startsWith('#'))
        .map(l=>l.trim().split(/\s+/).map(Number));
    assert.deepEqual(times.map(v=>v[0]),[0,1,2,3,4,5]);
    let elapsed=0;
    for(const [,time,dt] of times){
        assert.ok(dt>0&&dt<base.dt);
        assert.ok(Math.abs(time-elapsed)<1e-14);
        elapsed+=dt;
    }
});
