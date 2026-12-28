import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLammpsThermo,createThermoParser,exportLammpsDat} from '../web/structure/lammps-thermo.mjs';
import {inspectStageTransitions,readBoundaryVelocity,compareBoundaryVelocity} from '../web/structure/lammps-wb11-stage.mjs';
import {readHeatCorrelation,heatContract,diagnoseHeatCorrelation} from '../web/structure/lammps-wb11-heat.mjs';

// Hand-computable output fixtures, not solver runs.
const log = ['LAMMPS (30 Sep 2026)','units metal','dimension 3','fix eq all nvt temp 300 300 0.1','run 2',
    'Setting up Verlet run ...','Step Time Temp TotEng Volume','0 0 300 -30 64','2 0.2 302 -25 64',
    'Loop time of 0.01 on 1 procs for 2 steps with 2 atoms','unfix eq','fix prod all nve','run 4',
    'Setting up Verlet run ...','Step Time Temp TotEng Volume','2 0.2 302 -10 64','4 0.4 303 -11 64','6 0.6 304 -9 64',
    'Loop time of 0.01 on 1 procs for 4 steps with 2 atoms',''].join('\n');
const frame=(rows,units='metal',step=2)=>['ITEM: UNITS',units,'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',
    rows.length,'ITEM: BOX BOUNDS pp pp pp','0 4','0 4','0 4','ITEM: ATOMS id type vx vy vz',...rows].join('\n');
const heat=['# Time-correlated data for fix wbHeatCorrelation','# TimeStep Number-of-time-windows',
    '# Index LagSteps Ncount JxJx JyJy JzJz','6 3','1 0 5 2 1 0','2 2 4 2 1 0','3 4 3 2 1 0',
    '12 3','1 0 5 3 2 1','2 2 4 3 2 1','3 4 0 3 2 1',''].join('\n');
const input=['units metal','timestep 0.1','compute wbHeatCurrent all heat/flux wbHeatKe wbHeatPe wbHeatVirial',
    'variable wbHeatX equal c_wbHeatCurrent[1]/vol','variable wbHeatY equal c_wbHeatCurrent[2]/vol',
    'variable wbHeatZ equal c_wbHeatCurrent[3]/vol',
    'fix wbHeatCorrelation all ave/correlate 2 3 6 v_wbHeatX v_wbHeatY v_wbHeatZ type auto ave one file heat.dat'].join('\n');

test('explicit completed NVT + adjacent NVE gives common boundary and only NVE arithmetic',()=>{
    const report=parseLammpsThermo(log);
    const [result]=inspectStageTransitions(report);
    assert.deepEqual(result.lines,[4,5,12,13]);
    assert.equal(result.boundaryStep,2);
    assert.deepEqual(result.temperature,{before:302,after:302,delta:0,unit:'K'});
    assert.equal(result.drift.delta,1);
    assert.equal(result.drift.maximum,1);
    assert.equal(result.drift.perStep,0.25);
    assert.ok(Math.abs(result.drift.perTime-2.5)<1e-12);
    assert.equal(result.productionComplete,true);
    assert.doesNotMatch(exportLammpsDat(report.segments[1]),/provenance|NVT/);
});

const transition=text=>inspectStageTransitions(parseLammpsThermo(text))[0];
const velocityAt=time=>readBoundaryVelocity(frame(['1 1 1 0 0','7 2 0 1 0']).replace('ITEM: TIMESTEP',
    time==null?'ITEM: TIMESTEP':'ITEM: TIME\n'+time+'\nITEM: TIMESTEP'));

test('same step with conflicting NVT and NVE times cannot certify a switch, but NVE drift survives',()=>{
    const pair=transition(log.replace('2 0.2 302 -10','2 0.35 420 -10'));
    assert.equal(pair.temperature,null);
    assert.equal(pair.boundaryStep,null);
    assert.equal(pair.steps,'same');
    assert.equal(pair.completeBefore,true);
    assert.equal(pair.timeStatus,'different');
    assert.deepEqual(pair.sampledTimes,[.2,.35]);
    assert.deepEqual(pair.timeUnits,['ps','ps']);
    assert.equal(pair.drift.delta,1);
    assert.equal(pair.drift.perTime,4);
    assert.equal(compareBoundaryVelocity(pair,velocityAt(.2),velocityAt(.35)).status,'time');
});

test('an ambiguous printed clock cannot fall back to a step-only switch',()=>{
    for (const text of [log.replaceAll('Volume','Time'),log.replace('dimension 3','dimension 3\nthermo_modify colname v_t Time')]){
        const pair=transition(text);
        assert.equal(pair.timeStatus,'ambiguous');
        assert.equal(pair.boundaryStep,null);
        assert.equal(pair.temperature,null);
        assert.equal(pair.drift.delta,1);
        assert.equal(pair.drift.perTime,null);
        assert.equal(compareBoundaryVelocity(pair,velocityAt(.2),velocityAt(.2)).status,'time');
    }
    const labels=transition(log.replace('dimension 3','dimension 3\nthermo_modify colname 3 Temp colname 4 TotEng'));
    assert.equal(labels.boundaryStep,2);
    assert.equal(labels.temperature,null);
    assert.equal(labels.drift,null);
});

test('agreeing velocity frames must also agree with the log, even with one clock missing',()=>{
    const pair=transition(log);
    const wrong=velocityAt(.31),missing=velocityAt(null),fine=velocityAt(.20000000000000004);
    assert.equal(compareBoundaryVelocity(pair,wrong,wrong).status,'time');
    assert.equal(pair.timeStatus,'same');
    assert.equal(compareBoundaryVelocity(pair,wrong,missing).status,'time');
    assert.equal(compareBoundaryVelocity(pair,missing,wrong).status,'time');
    assert.equal(compareBoundaryVelocity(pair,fine,velocityAt(.2)).status,'matched');
    const one=transition(log.replace('2 0.2 302 -25','2 NaN 302 -25'));
    assert.equal(one.timeStatus,'unreported');
    assert.deepEqual(one.sampledTimes,[null,.2]);
    assert.equal(one.temperature.delta,0);
    assert.equal(compareBoundaryVelocity(one,wrong,missing).status,'time');
    assert.equal(compareBoundaryVelocity(one,fine,missing).timeChecked,false);
    const neither=transition(log.replaceAll('Step Time','Step v_other').replace('run 2','timestep 0.1\nrun 2'));
    assert.equal(neither.timeStatus,'unreported');
    assert.deepEqual(neither.sampledTimes,[null,null]);
    assert.deepEqual(neither.timeUnits,[null,null]);
    assert.deepEqual(neither.timeTolerances,[0,0]);
    assert.equal(compareBoundaryVelocity(neither,wrong,wrong).status,'matched');
    assert.equal(compareBoundaryVelocity(neither,wrong,fine).status,'time');
});

test('every known clock must agree across both log endpoints and both dumps',()=>{
    const readings=[null,.2,.3];
    for(const a of readings)for(const b of readings){
        const pair=transition(log.replace('2 0.2 302 -25',`2 ${a??'NaN'} 302 -25`)
            .replace('2 0.2 302 -10',`2 ${b??'NaN'} 302 -10`));
        assert.deepEqual(pair.sampledTimes,[a,b]);
        assert.deepEqual(pair.timeUnits,['ps','ps']);
        assert.equal(pair.timeStatus,a===null||b===null?'unreported':a===b?'same':'different');
        for(const x of readings)for(const y of readings){
            const known=new Set([a,b,x,y].filter(Number.isFinite));
            const outcome=compareBoundaryVelocity(pair,velocityAt(x),velocityAt(y));
            assert.equal(outcome.status,known.size>1?'time':'matched',JSON.stringify([a,b,x,y]));
            if(outcome.status==='matched')assert.equal(outcome.timeChecked,x!==null&&y!==null);
        }
    }
});

test('boundary clock checks respect declared printing precision without assuming coarse integer accuracy',()=>{
    const rounded=log.replace('run 2','thermo_modify format 2 %.1f\nrun 2')
        .replace('run 4','thermo_modify format 2 %.3f\nrun 4')
        .replace('2 0.2 302 -10','2 0.249 302 -10');
    const pair=transition(rounded);
    assert.equal(pair.timeStatus,'same');
    assert.deepEqual(pair.timeTolerances,[.05,.0005]);
    assert.equal(compareBoundaryVelocity(pair,velocityAt(.2492),velocityAt(.2492)).status,'matched');
    assert.equal(compareBoundaryVelocity(pair,velocityAt(.24),velocityAt(.24)).status,'time');
    assert.equal(compareBoundaryVelocity(pair,velocityAt(.2492),velocityAt(.2493)).status,'time');
    assert.equal(transition(rounded.replace('0.249','0.251')).timeStatus,'different');
    assert.equal(transition(rounded.replace('%.3f','%.1f').replace('0.249','0.3')).timeStatus,'different');
    const integer=transition(log.replaceAll('2 0.2 302','2 0 302'));
    assert.equal(compareBoundaryVelocity(integer,velocityAt(.1),velocityAt(.1)).status,'time');
    assert.equal(compareBoundaryVelocity(integer,velocityAt(1e-20),velocityAt(null)).status,'time');
    const precise=transition(log.replace('2 0.2 302 -10','2 0.20000001 302 -10'));
    assert.equal(precise.timeStatus,'different');
});

test('incompatible or unknown log unit styles cannot establish a common clock',()=>{
    for(const changed of ['real','lj','si']){
        const pair=transition(log.replace('unfix eq','unfix eq\nunits '+changed));
        assert.equal(pair.temperature,null);
        assert.equal(pair.timeStatus,'units');
        assert.equal(pair.boundaryStep,null);
        assert.equal(compareBoundaryVelocity(pair,velocityAt(.2),velocityAt(.2)).status,'units');
    }
    const unknown=transition(log.replace('units metal',''));
    assert.equal(unknown.timeStatus,'units');
    assert.deepEqual(unknown.timeUnits,[null,null]);
    assert.equal(unknown.temperature,null);
    assert.equal(compareBoundaryVelocity(unknown,velocityAt(.2),velocityAt(.2)).status,'units');
    const sameLabel=transition(log.replace('units metal','units si').replace('unfix eq','unfix eq\nunits cgs'));
    assert.deepEqual(sameLabel.timeUnits,['s','s']);
    assert.equal(sameLabel.timeStatus,'units');
});

test('chunked compact logs preserve stage evidence; stale, controlled, or restarted work does not pair',()=>{
    const stream=createThermoParser('fixture',true);const lines=log.split('\n');
    stream.write(lines.slice(0,7));stream.write(lines.slice(7,12));stream.write(lines.slice(12));
    assert.deepEqual(inspectStageTransitions(stream.end()),inspectStageTransitions(parseLammpsThermo(log)));
    for(const invalid of [
        log.replace('unfix eq\n',''),
        log.replace('unfix eq','unfix eq\nreset_timestep 2'),
        log.replace('fix prod all nve','fix prod sample nve'),
        log.replace('fix prod all nve','fix prod all nve\nfix bath all langevin 300 300 1 12345'),
        log.replace('fix prod all nve','include setup.in\nfix prod all nve'),
        log.replace('units metal','include setup.in\nunits metal'),
        log.replace('units metal','include setup.in\nclear extra\nunits metal'),
        log.replace('unfix eq','clear\nunits metal'),
        log.replace('run 4','run 4 every 2 "print hello"')
    ]) assert.equal(inspectStageTransitions(parseLammpsThermo(invalid)).length,0);
    assert.equal(inspectStageTransitions(parseLammpsThermo(log.replace('units metal','include setup.in\nclear\nunits metal'))).length,1);
    const [poor]=inspectStageTransitions(parseLammpsThermo(log.replace('2 0.2 302 -10','3 0.3 302 -10')));
    assert.equal(poor.steps,'different');assert.equal(poor.temperature,null);assert.equal(poor.productionComplete,false);
    assert.equal(compareBoundaryVelocity(poor,velocityAt(.2),velocityAt(.3)).status,'step');
    assert.equal(inspectStageTransitions(parseLammpsThermo(log.replace('4 0.4 303 -11','4 0.4 303 NaN')))[0].drift,null);
});

test('explicit paired velocity frames match atom ID not row order and reject missing evidence',()=>{
    const pair=inspectStageTransitions(parseLammpsThermo(log))[0];
    const a=readBoundaryVelocity(frame(['1 1 1 0 0','7 2 0 1 0']));
    const good=readBoundaryVelocity(frame(['7 2 0 1 0','1 1 1 0 0']));
    const diff=readBoundaryVelocity(frame(['7 2 0 4 4','1 1 1 0 0']));
    assert.deepEqual(compareBoundaryVelocity(pair,a,good),{status:'matched',maximum:0,atom:null,count:2,unitStyle:'metal',timeChecked:false});
    assert.equal(compareBoundaryVelocity(pair,velocityAt('0.2'),velocityAt('0.200')).timeChecked,true);
    assert.equal(compareBoundaryVelocity(pair,velocityAt('0.2'),velocityAt('0.3')).status,'time');
    assert.equal(compareBoundaryVelocity(pair,velocityAt('0.2'),a).timeChecked,false);
    assert.equal(compareBoundaryVelocity(pair,a,diff).maximum,5);
    assert.equal(compareBoundaryVelocity(pair,a,diff).atom,7);
    assert.equal(compareBoundaryVelocity(pair,a,readBoundaryVelocity(frame(['1 2 1 0 0','7 2 0 1 0']))).status,'atoms');
    assert.equal(compareBoundaryVelocity(pair,a,readBoundaryVelocity(frame(['1 1 1 0 0','7 2 0 1 0'],'lj'))).status,'units');
    assert.equal(compareBoundaryVelocity(pair,a,readBoundaryVelocity(frame(['1 1 1 0 0','7 2 0 1 0'],'metal',3))).status,'step');
    assert.throws(()=>readBoundaryVelocity(frame(['1 1 1 0 0','1 2 0 1 0'])),/velocityFrame/);
    assert.throws(()=>readBoundaryVelocity(frame(['1 1 NaN 0 0'])),/velocityFrame/);
    assert.throws(()=>readBoundaryVelocity(frame(['1 1 1 0 0']).replace('ITEM: UNITS\nmetal\n','')),/velocityFrame/);
});

test('heat lag counts, per-block integral sensitivity and independent normalization evidence',()=>{
    const contract=heatContract(input,parseLammpsThermo(log).segments.at(-1));
    assert.equal(contract.volume,64);
    assert.equal(contract.dt,0.1);
    assert.equal(contract.inputEvidence,true);
    assert.equal(contract.sameRunVerified,false);
    const result=diagnoseHeatCorrelation(readHeatCorrelation(heat),contract);
    assert.deepEqual(result.stats.map(({count,contributingBlocks})=>[count,contributingBlocks]),[[10,2],[8,2],[3,1]]);
    assert.deepEqual(result.integration[0].windows.map(w=>w.byAxis),[[4,2,0],[8,4,0]]);
    assert.deepEqual(result.integration[1].windows.map(w=>w.byAxis),[[6,4,2],[null,null,null]]);
    assert.equal(result.conductivity,null);
    assert.equal(heatContract(input.replace('ave one','ave running')).inputEvidence,false);
    assert.equal(heatContract(input.replace('/vol','/vol/vol')).inputEvidence,false);
    assert.equal(heatContract(input.replace('units metal','include unknown.in\nunits metal')).inputEvidence,false);
});

test('heat rejects wrong headers and lag grids, keeps prior complete blocks before incomplete tail',()=>{
    assert.throws(()=>readHeatCorrelation(heat.replace('Ncount','NoCount')),/heatHeader/);
    assert.throws(()=>readHeatCorrelation(heat.replace('3 4 0 3 2 1','3 5 0 3 2 1')),/heatCadence/);
    assert.throws(()=>readHeatCorrelation(heat.replace('3 4 0 3 2 1','3 4 5 3 2 1')),/heatCadence/);
    assert.equal(readHeatCorrelation(heat+'18 3\n1 0 5 3 2 1\n').incomplete,true);
    assert.equal(readHeatCorrelation(heat+'18 3\n1 0 5 3 2 1\n').blocks.length,2);
});
