import test from 'node:test';
import assert from 'node:assert/strict';
import {evolutionSettings,runEvolution} from '../web/structure/energy-evolution.mjs';
import {runCalculator,saveSettings,readSettings,pointTable} from '../web/structure/energy-plan.mjs';
import {parseXyz,writeXyz} from '../web/structure/md.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';

const frame=(positions=[[1,0,0],[-1,0,0]])=>({units:'angstrom',origin:[0,0,0],cell:[[8,0,0],[1,7,0],[0,0,9]],
    pbc:[true,true,true],atoms:positions.map((position,i)=>({id:i+1,element:'H',position,velocity:[99,0,0]}))});
const harmonic=async f=>{
    const forces=f.atoms.map(a=>a.position.map(x=>-x)),energies=f.atoms.map(a=>.5*a.position.reduce((s,x)=>s+x*x,0));
    const energy=energies.reduce((s,x)=>s+x,0),magnitudes=forces.map(v=>Math.hypot(...v));
    return {frame:{...f,atoms:f.atoms.map(a=>({...a,position:a.position.slice()}))},energy,energies,forces,
        maxForce:Math.max(...magnitudes),rmsForce:Math.sqrt(magnitudes.reduce((s,x)=>s+x*x,0)/magnitudes.length),
        modelId:'nep89',stress:null};
};
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);

test('evolution settings allow only built-in model IDs and enforce finite work bounds',()=>{
    assert.equal(evolutionSettings({model:'mattersim'}).model,'mattersim');
    for(const patch of [{mode:'md'},{model:'matter'},{steps:501},{steps:1.5},{dt:Infinity},{seed:-1},{temperature:5001}])
        assert.throws(()=>evolutionSettings(patch),e=>Boolean(typeof e.english==='string'&&e.code));
});

test('relax follows forces with bounded displacement, backtracks downhill, preserves input and emits samples',async()=>{
    const src=frame(),before=structuredClone(src),progress=[];
    const result=await runEvolution(src,{mode:'relax',steps:20,tolerance:.04,maxStep:.2},
        {evaluate:harmonic,progress:x=>progress.push(x)});
    assert.deepEqual(src,before);assert.equal(result.status,'converged');assert.ok(result.stepsCompleted>0);
    assert.ok(result.series.every((s,i)=>i===0||s.potentialEnergy<result.series[i-1].potentialEnergy));
    assert.ok(result.final.maxForce<=.04);assert.equal(result.trajectory.length,result.series.length);
    assert.ok(result.trajectory[1].atoms[0].position[0]-src.atoms[0].position[0]<=.2+1e-12);
    assert.match(result.extxyz,/forces:R:3:energies:R:1/);assert.match(result.dat,/max_force_eV_per_A/);
    assert.ok(progress.every(p=>Number.isFinite(p.fraction)&&p.fraction>=0&&p.fraction<=1));
    assert.equal(progress.at(-1).phase,'complete');
});

test('relax reports a stalled line search and step limit distinctly',async()=>{
    const stuck=async f=>({...await harmonic(f),energy:1});
    const stalled=await runEvolution(frame(),{mode:'relax',steps:5},{evaluate:stuck});
    assert.equal(stalled.status,'stalled');assert.equal(stalled.stepsCompleted,0);assert.equal(stalled.trajectory.length,1);
    const limited=await runEvolution(frame(),{mode:'relax',steps:1,tolerance:.00001},{evaluate:harmonic});
    assert.equal(limited.status,'step-limit');assert.equal(limited.stepsCompleted,1);
});

test('NVE uses seeded mass-weighted velocities, removes COM motion, and reports signed energy drift in eV',async()=>{
    const src=frame(),before=structuredClone(src);
    const result=await runEvolution(src,{mode:'nve',steps:4,dt:.1,temperature:300,seed:7},{evaluate:harmonic});
    assert.deepEqual(src,before);assert.equal(result.status,'completed');assert.equal(result.trajectory.length,5);
    const v=result.trajectory[0].atoms.map(a=>a.velocity);
    assert.ok(v.flat().some(x=>x!==0));assert.ok(v.flat().every(Number.isFinite));
    const mass=1.008;for(let k=0;k<3;k++)near(v.reduce((sum,x)=>sum+x[k]*mass,0),0,1e-12);
    near(result.series[0].kineticEnergy,0.5*(3*2-3)*8.617333262145e-5*300,1e-12);
    assert.equal(result.series[0].energyDrift,0);assert.ok(result.series.every(x=>Number.isFinite(x.energyDrift)));
    assert.match(result.extxyz,/velocity:R:3/);assert.match(result.extxyz,/velocity_units="Angstrom\/fs"/);
    assert.match(result.dat,/energy_drift_eV/);
    const repeat=await runEvolution(src,{mode:'nve',steps:4,dt:.1,temperature:300,seed:7},{evaluate:harmonic});
    assert.deepEqual(repeat.trajectory,result.trajectory);
});

test('NVE rejects fixed-axis constraints, overlarge trajectories and cancellation',async()=>{
    const fixed=frame();fixed.atoms[0].movable=[true,false,true];
    await assert.rejects(runEvolution(fixed,{mode:'nve'},{evaluate:harmonic}),e=>Boolean(e.code==='constraints'&&e.english));
    await assert.rejects(runEvolution(frame(Array.from({length:128},()=>[0,0,0])),{mode:'nve',steps:500},{evaluate:harmonic}),
        e=>Boolean(e.code==='size'&&e.english));
    const controller=new AbortController();controller.abort();
    await assert.rejects(runEvolution(frame(),{mode:'relax'},{evaluate:harmonic,signal:controller.signal}),e=>e.code==='aborted');
});

test('settings are strict and contain no structure or external data',()=>{
    const pbc=[true,true,false],s=evolutionSettings({mode:'nve',model:'mattersim',dt:.1,seed:0});
    const text=saveSettings({...s,path:'private',data:['private']},pbc);
    assert.doesNotMatch(text,/private/);
    assert.deepEqual(readSettings(text),{...s,pbc});
    for(const extra of [{format:'MatHPC-Energy-1'},{pbc:[true,1,false]},{steps:undefined},{seed:1.9},
        {dt:null},{model:'both'},{temperature:'300'},{path:'external'}])
        assert.throws(()=>readSettings(JSON.stringify({...JSON.parse(text),...extra})));
});

test('velocity Verlet has the expected first displacement, bounded drift and an explicit time base',async()=>{
    const src=frame(),s={mode:'nve',steps:60,temperature:0,dt:.25};
    const r=await runEvolution(src,s,{evaluate:harmonic});
    const k=0.009648533212331001/1.008;
    near(r.trajectory[1].atoms[0].position[0],1-.5*k*s.dt**2);
    near(r.trajectory[1].atoms[0].velocity[0],-k*s.dt*(1-.25*k*s.dt**2));
    assert.ok(Math.max(...r.series.map(x=>Math.abs(x.energyDrift)))<.00016);
    assert.equal(r.series.at(-1).timeFs,15);
    const track=parseXyz(r.extxyz),last=track.getFrame(60);
    assert.equal(track.count,61);assert.equal(last.timeFs,15);assert.equal(last.step,60);
    const msd=await computeMsd(track,{start:0,end:60,dt:1,defaultDt:true,stepsPerFrame:1,timeBasis:'auto',
        groups:['all'],directions:['total'],elements:[],ids:[],coordinates:'raw',averageOrigins:true});
    assert.deepEqual([...msd.times],r.series.map(point=>point.timeFs));
    near(msd.channels[0].values[60],(last.atoms[0].position[0]-1)**2);
    assert.equal(last.velocityUnit,'angstrom/fs');
    assert.deepEqual(last.atoms[0].velocity,r.trajectory[60].atoms[0].velocity);
    const restored=parseXyz(writeXyz(last,'extxyz')).getFrame(0);
    assert.deepEqual(restored.atoms[0].velocity,last.atoms[0].velocity);
    assert.deepEqual(restored.atoms[0].force,last.atoms[0].force);
    assert.equal(restored.timeFs,15);
    const settings={job:'nve',masses:'1.008',velocity:'keep'};
    assert.throws(()=>buildLammpsProject(last,{...settings,units:'metal'}),e=>e.code==='velocityUnits');
    assert.match(buildLammpsProject(last,{...settings,units:'real'}).data,/Velocities/);
    const ambiguous=parseXyz(r.extxyz.replace('Angstrom/fs','unknown')).getFrame(0);
    assert.equal(ambiguous.atoms[0].velocity,undefined);
});

test('zero steps accepted, illegal forces, single-site NVE and mid-run cancellation are handled explicitly',async()=>{
    const r=await runEvolution(frame([[0,0,0]]),{mode:'relax'},{evaluate:harmonic});
    assert.equal(r.status,'converged');assert.equal(r.stepsCompleted,0);
    await assert.rejects(runEvolution(frame([[0,0,0]]),{mode:'nve'},{evaluate:harmonic}),e=>e.code==='temperature');
    await assert.rejects(runEvolution(frame(),{mode:'relax'},{evaluate:async f=>({...await harmonic(f),maxForce:NaN})}),e=>e.code==='result');
    const ac=new AbortController();
    await assert.rejects(runEvolution(frame(),{mode:'nve'},{evaluate:harmonic,signal:ac.signal,
        progress:p=>{if(p.step===2)ac.abort();}}),e=>e.code==='aborted');
});

test('both packaged potentials retain accepted coordinates, forces, stress and export only the selected task',async()=>{
    const f=frame([[1,1,1],[3.25,1.08,1]]);f.atoms.forEach(a=>a.element='Si');
    const before=structuredClone(f);
    for(const model of ['nep89','mattersim'])for(const mode of ['relax','nve']){
        const run=await runCalculator(f,{mode,model,steps:2,dt:.2,tolerance:.00001});
        const points=run.summaries[0].points;
        assert.equal(points.length,run.series[0].length);
        assert.ok(points.length>=2);
        if(mode==='relax')assert.ok(points.at(-1).potentialEnergy<points[0].potentialEnergy);
        else assert.ok(Math.abs(points.at(-1).energyDrift)<.001);
        const xyz=parseXyz(run.evolution.extxyz);
        assert.equal(xyz.count,points.length);
        for(const [i,prediction] of run.series[0].entries()){
            const snap=xyz.getFrame(i);
            assert.deepEqual(snap.atoms[1].position,prediction.frame.atoms[1].position);
            assert.deepEqual(snap.atoms[1].force,prediction.forces[1]);
            assert.deepEqual(snap.cell,f.cell);
            assert.equal(snap.atoms[0].velocity!=null,mode==='nve');
            const text=pointTable(run,0,i);
            assert.ok(text.includes('# step '+i+'\n'));
            assert.doesNotMatch(text,/V_over_V0|external_pressure|undefined|NaN/);
        }
        assert.equal(run.evolution.extxyz.match(/stress="/g).length,points.length);
        assert.deepEqual(f,before);
    }
});

test('Langevin dynamics is reproducible, free of center-of-mass drift, and uses thermostat controls',async()=>{
    const cfg={mode:'nvt',steps:12,seed:921,temperature:440,dt:.15,tauFs:3};
    const f=frame(),run=patch=>runEvolution(f,{...cfg,...patch},{evaluate:harmonic});
    const a=await run(),b=await run(),c=await run({seed:1});
    assert.deepEqual(a.series,b.series);assert.notDeepEqual(a.series,c.series);
    near(a.series[0].temperature,440);
    for(const step of a.trajectory)for(let k=0;k<3;k++)near(step.atoms[0].velocity[k]+step.atoms[1].velocity[k],0);
    assert.match(a.dat,/Langevin_BAOAB/);assert.match(a.dat,/energy_change_eV/);assert.doesNotMatch(a.dat,/drift/);
    assert.deepEqual(readSettings(saveSettings(cfg,f.pbc)),{...evolutionSettings(cfg),pbc:f.pbc});
    assert.throws(()=>evolutionSettings({...cfg,temperature:0}));
    assert.throws(()=>evolutionSettings({...cfg,tauFs:.1}));
});

test('NPT trials accept compression and reject expansion under high pressure, retaining only accepted cells',async()=>{
    const cfg={mode:'npt',steps:12,seed:1,dt:.02,temperature:10,pressureGPa:1000,volumeStep:1,barostatInterval:2};
    const f=frame(),before=structuredClone(f),evaluate=async g=>{
        const r=await harmonic(g);
        return {...r,volume:g.cell[0][0]*g.cell[1][1]*g.cell[2][2],pressure:0};
    };
    const r=await runEvolution(f,cfg,{evaluate});
    assert.deepEqual(f,before);
    assert.deepEqual(readSettings(saveSettings(cfg,f.pbc)),{...evolutionSettings(cfg),pbc:f.pbc});
    const moves=r.series.map(s=>s.volumeMove);
    assert.equal(moves.filter(Boolean).length,6);assert.ok(moves.includes(1)&&moves.includes(-1));
    const xyz=parseXyz(r.extxyz);
    for(const [i,m] of r.series.entries()){
        assert.ok(m.instantPressure>0);
        if(i>0){
            const prev=r.series[i-1];
            if(m.volumeMove===1)assert.ok(m.volume<prev.volume);
            else near(m.volume,prev.volume);
        }
        const cell=r.trajectory[i].cell;
        near(cell[0][0]/8,cell[1][0]);near(cell[0][0]/8,cell[2][2]/9);
        assert.deepEqual(xyz.getFrame(i).cell,cell);
    }
    assert.match(r.dat,/isotropic_MC/);
    await assert.rejects(runEvolution({...f,pbc:[true,false,true]},cfg,{evaluate}),/三轴/);
    for(const values of [{volumeStep:6},{barostatInterval:13},{barostatInterval:0},{pressureGPa:Infinity}])
        assert.throws(()=>evolutionSettings({...cfg,...values}));
});

test('molecular conditions are validated before execution and total-energy-only dynamics has no site column',async()=>{
    const f={...frame(),pbc:[false,false,false]},cfg={mode:'nvt',model:'orbmol',steps:3,charge:1,multiplicity:2};
    assert.deepEqual(readSettings(saveSettings(cfg,f.pbc)),{...evolutionSettings(cfg),pbc:f.pbc});
    await assert.rejects(runEvolution(f,{...cfg,multiplicity:1}),/多重度/);
    await assert.rejects(runEvolution(frame(),cfg),/非周期/);
    const r=await runEvolution(f,cfg,{evaluate:async(g,o)=>{
        assert.equal(o.charge,1);assert.equal(o.multiplicity,2);
        return {...await harmonic(g),modelId:o.model,energies:null,charge:1,multiplicity:2};
    }});
    assert.doesNotMatch(r.extxyz,/energies:R|undefined/);
    assert.match(r.extxyz,/charge=1 multiplicity=2/);
    assert.ok(!Object.hasOwn(r.trajectory[0].atoms[0],'siteEnergy'));
});
