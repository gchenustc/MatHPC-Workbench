import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workflowFromSingle} from '../web/structure/lammps-workflow-import.mjs';
import {buildLammpsProject as build,lammpsDefaults,lammpsJobs,singleJobModules} from '../web/structure/lammps-project.mjs';
import {decodeWorkflow} from '../web/structure/lammps-workflow.mjs';
import {parseLammps} from '../web/structure/md.mjs';

function sample(units='metal'){
    return {units:units==='lj'?'native':'angstrom',sourceUnits:units,pbc:[true,true,true],
        cell:[[24,0,0],[0,24,0],[0,0,24]],
        atoms:[1,2,3,4].map(id=>({id,element:'C',mass:12,position:[id+4,6,6]}))};
}
const bilingual=e=>e instanceof Error&&!!e.code&&!!e.field&&!!e.zh&&!!e.en;
const failure=(code,field)=>e=>bilingual(e)&&e.code===code&&(!field||e.field===field);
function transfer(config,frame=sample(config.units)){
    const original=structuredClone({config,frame});
    const {workflow,notices}=workflowFromSingle(config,frame);
    assert.deepEqual({config,frame},original);
    assert.equal(workflow.stages.length,1);
    assert.ok(notices.every(n=>n.zh&&n.en));
    const c={...config,workflow};
    for(const key of singleJobModules)c[key]=false;
    const a=build(frame,config),b=build(frame,c);
    assert.equal(b.data,a.data);
    assert.deepEqual(b.external,a.external);
    assert.deepEqual(b.requiredPackages,a.requiredPackages);
    const json=b.files.find(f=>f.name==='workflow.json').text;
    assert.deepEqual(decodeWorkflow(json,config.units??'metal'),workflow);
    return {a,b,workflow,s:workflow.stages[0],messages:notices.map(n=>n.en).join('\n')};
}

test('single editor defaults in each unit style keep exactly one stage and do not enable extra outputs',()=>{
    for(const units of ['metal','real','lj'])for(const job of lammpsJobs){
        // Form values are text except for checkboxes.
        const c=Object.fromEntries(Object.entries(lammpsDefaults(job,units)).map(([k,v])=>[k,typeof v==='number'?String(v):v]));
        const {a,b,s,messages}=transfer(c);
        assert.equal(s.kind,job);
        assert.equal(s.thermo,100);
        assert.equal(s.dump,0);
        assert.equal(s.dumpVelocity,false);
        assert.equal(s.snapshot,false);
        assert.deepEqual(b.outputSchedule.workflow.outputs,[]);
        const commands=script=>script.split('\n').filter(line=>/^(units |boundary |pair_|timestep |velocity |thermo |run |min_|minimize |fix )/.test(line))
            .map(line=>line.replace(/^fix \S+ /,'fix '));
        assert.deepEqual(commands(a.script),commands(b.script));
        assert.match(messages,/time dt .*lx .*pxx/);
    }
});

test('NPT ramps preserve explicit damping, signed pressure, time, draw settings and shared pair settings',()=>{
    const c={job:'npt',units:'real',temperature:'215',endTemperature:'900',tdamp:'6.5',pressureMode:'aniso',
        pressureRamp:true,pressure:'-4',endPressure:'0',pdamp:'60.5',steps:'503',dt:'0.25',thermo:'7',
        velocity:'create',seed:'128',velocityLoop:'geom',velocityDist:'uniform',velocityZeroLinear:false,velocityZeroAngular:true,
        pair:'lj/cut',epsilon:0.053,sigma:2.7,cutoff:8.5,neighborEnabled:true,neighborSkin:1.59};
    const {b,workflow}=transfer(c);
    assert.equal(workflow.initialTemp,215);
    assert.equal(b.outputSchedule.workflow.duration,125.75);
    assert.match(b.script,/timestep 0\.25\nvelocity all create 215 128 mom no rot yes dist uniform loop geom/);
    assert.match(b.script,/all npt temp 215 900 6\.5 aniso -4 0 60\.5/);
    assert.match(b.script,/pair_coeff \* \* 0\.053 2\.7/);
    assert.match(b.script,/neighbor 1\.59 bin/);
    assert.match(b.script,/thermo 7\n/);
    assert.ok(!Object.hasOwn(workflow,'pair'));
});

test('only equal XYZ setpoints transfer to anisotropic pressure control, respecting the ramp switch',()=>{
    const c={job:'npt',pressureMode:'xyz',pressure:'3',pressureY:3,pressureZ:'3.0',endPressure:-4,endPressureY:8,endPressureZ:2};
    const {s,messages}=transfer(c);
    assert.deepEqual([s.pressureMode,s.p0,s.p1],['aniso',3,3]);
    assert.match(messages,/aniso/);
    const ramp={...c,pressureRamp:true,endPressureY:-4,endPressureZ:-4};
    assert.equal(transfer(ramp).s.p1,-4);
    for(const v of [{...c,pressureY:4},{...ramp,endPressureZ:5}])
        assert.throws(()=>workflowFromSingle(v,sample()),failure('singleTransfer','pressureMode'));
});

test('sparse IDs use geom automatically, existing velocities can be retained or converted once',()=>{
    const f=sample();
    for(const atom of f.atoms)atom.id*=2;
    const c={job:'nve',seed:'813',temperature:410};
    assert.match(transfer(c,f).b.script,/velocity all create 410 813 .*loop geom/);
    assert.throws(()=>workflowFromSingle({...c,velocityLoop:'all'},f),failure('velocitySparse'));
    for(const atom of f.atoms)atom.velocity=[.001,0,0];
    for(const velocity of ['keep','auto','convert']){
        const frame={...f,velocityUnit:velocity==='convert'?'angstrom/fs':'angstrom/ps'};
        const {b,workflow}=transfer({...c,velocity,seed:'',temperature:''},frame);
        assert.equal(workflow.velocity,velocity);
        assert.doesNotMatch(b.script,/^velocity /m);
        assert.match(b.data,/Velocities/);
    }
    assert.doesNotMatch(transfer({...c,velocity:'create'},f).b.data,/Velocities/);
});

test('source POTIM stays with the shared frame, independent of the target integrator timestep',()=>{
    const f={...sample(),velocityUnit:'direct/step',velocitySource:'vasp'};
    for(const atom of f.atoms)atom.velocity=[.001,0,0];
    const c={job:'nve',velocity:'convert',dt:.005};
    assert.throws(()=>workflowFromSingle(c,f),failure('velocityUnits','velocityPotim'));
    const {b,workflow}=transfer({...c,velocityPotim:'2'},f);
    assert.ok(!Object.hasOwn(workflow,'velocityPotim'));
    assert.equal(parseLammps(b.data,'lammps-data').getFrame(0).atoms[0].velocity[0],12);
    assert.doesNotMatch(b.script,/^velocity /m);
    assert.match(b.script,/timestep 0\.005/);
});

test('trajectory columns, thermo cadence and alerts reflect actual single-job options',()=>{
    for(const dumpCoords of ['wrapped','unwrapped','scaled'])for(const dumpVelocity of [false,true])for(const dumpForce of [false,true]){
        const {a,b,s,messages}=transfer({job:'nvt',thermo:8,thermoPressureTensor:true,thermoCell:true,
            dump:'13',dumpVelocity,dumpForce,dumpCoords,langevin:true,limitMove:true});
        assert.equal(s.dump,13);
        assert.deepEqual(b.outputSchedule.workflow.stages[0].dumpColumns,a.outputSchedule.dumpColumns);
        assert.equal(s.thermo,8);
        assert.match(messages,/Thermo adds time dt\./);
        assert.match(messages,/s01-nvt\.lammpstrj/);
        assert.equal(messages.includes('wrapped'),dumpCoords==='wrapped');
        assert.doesNotMatch(b.script,/langevin/);
    }
    const {b,messages}=transfer({job:'nve',units:'real',pair:'reaxff',potential:'ffield.reax',elements:'C',zeroCharge:true,dump:1});
    assert.match(messages,/charge column q/);
    assert.match(b.script,/^dump .* q$/m);
});

test('static tasks ignore inactive sampling, keep the minimizer and transfer all cell targets',()=>{
    const unused={dump:3,restart:2,msdEnabled:true,rdfEnabled:true,vacfEnabled:true,langevin:true};
    assert.deepEqual(transfer({...unused,job:'run0'}).b.outputSchedule.workflow.outputs,[]);
    for(const minStyle of ['fire','quickmin','cg','sd']){
        const {b}=transfer({...unused,job:'minimize',minStyle,minDt:0.007,etol:0,ftol:0.003,maxiter:15,maxeval:45});
        assert.match(b.script,/minimize 0 0\.003 15 45/);
        assert.equal(b.script.includes('timestep 0.007'),['quickmin','fire'].includes(minStyle));
    }
    const {b,messages}=transfer({job:'minimize',boxRelax:true,boxWriteData:true,boxMode:'axes',
        boxTarget:2,boxTargetY:1,boxTargetZ:-2,boxVmax:0.003});
    assert.match(b.script,/box\/relax x 2 y 1 z -2 couple none vmax 0\.003/);
    assert.match(b.script,/write_data s01-minimize\.data nocoeff/);
    assert.match(messages,/s01-minimize\.data/);
});

test('compatible sampling and constraints carry their actual schedules into commands',()=>{
    const {b,messages}=transfer({job:'nve',units:'lj',dump:7,dumpStress:true,heatEnabled:true,heatEvery:2,heatLagCount:5,
        heatFrequency:20,rdfEnabled:true,rdfBins:25,rdfEvery:7,rdfRepeat:1,rdfFrequency:7,rdfTypeI:'1',rdfTypeJ:'1'});
    assert.match(b.script,/all rdf 25 1 1/);
    assert.match(b.script,/ave\/time 7 1 7 .*s01-nve-rdf\.dat/);
    assert.match(b.script,/ave\/correlate 2 5 20 .*s01-nve-heat-correlation\.dat/);
    assert.match(b.script,/^dump .*c_wb_s01virial\[6\]$/m);
    assert.match(messages,/Virial stress/);
    const f=sample('real');
    f.lammpsBonds=[{id:1,type:1,a:1,b:2}];
    f.lammpsBondTypes=1;
    const shake=transfer({job:'nvt',units:'real',bond:'harmonic',shakeEnabled:true,shakeTolerance:1e-7,shakeIterations:45,shakeStats:5},f);
    assert.match(shake.b.script,/shake 1e-7 45 5 b 1/);
});

test('unsupported active settings stop before replacement, with a bilingual reason and source field',()=>{
    for(const [field,value,extra] of [
        ['restart',5],['langevin',true],['limitMove',true,{job:'minimize'}],['densityEnabled',true],
        ['equilibrateEnabled',true],['adaptiveEnabled',true],['rdfEnabled',true],['msdEnabled',true],['vacfEnabled',true],
        ['slabEnabled',true,{job:'run0',pair:'lj/cut/coul/long',boundary:'p p f'}]
    ]){
        const f=sample();
        if(field==='slabEnabled')f.atoms.forEach((a,i)=>a.charge=i%2?1:-1);
        const c={job:'nve',[field]:value,...extra};
        const original=structuredClone({f,c});
        assert.throws(()=>workflowFromSingle(c,f),failure('singleTransfer',field));
        assert.deepEqual({f,c},original);
    }
});

test('source validation comes first, then target-only errors are reported without auto-repair',()=>{
    const f=sample();
    assert.throws(()=>workflowFromSingle({job:'nve',steps:'',restart:2},f),failure('number','steps'));
    assert.throws(()=>workflowFromSingle({workflow:{stages:[]}},f),failure('singleTransfer','job'));
    assert.throws(()=>workflowFromSingle({job:'nve',dump:4,steps:3},f),failure('dumpShort'));
    assert.throws(()=>workflowFromSingle({job:'nvt',pair:'eam/alloy',potential:'s01-nvt.lammpstrj',elements:'C',dump:10},f),
        failure('workflowConflict','potential'));
});
