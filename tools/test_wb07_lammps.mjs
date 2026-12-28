// Synthetic, deterministic validation. Set RDT_LMP_EXE or RDT_LMP_WSL=1 (Windows) for
// single-process solver runs. No potential files, network or working data.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hasLammpsRunner,runLammps} from './lammps-test-runner.mjs';
import {beforeRestartChecks} from './lammps-restart-baseline.mjs';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';

function binary(charged=false){
    return {sourceUnits:'lj',units:'native',pbc:[true,true,true],cell:[[8,0,0],[0,8,0],[0,0,8]],
        atoms:Array.from({length:8},(_,i)=>({id:i+1,type:i%2?1:2,element:i%2?'Ar':'Ne',mass:i%2?1:.5,
            ...(charged?{charge:i%2 ? .5 : -.5}:{}),position:[1,2,4].map(k=>2+((i&k)?1.3:0))}))};
}
const lj={units:'lj',version:'22Jul2025'};
const mix={ljMode:'byType',epsilonByType:'1 0.25',sigmaByType:'1 1.2',mix:'arithmetic'};
const long={pair:'lj/cut/coul/long',packages:'KSPACE',pppmAccuracy:'1e-4'};
const run={job:'nve',steps:10,restart:5,dump:2};
const rdf={rdfEnabled:true,rdfBins:24,rdfEvery:1,rdfRepeat:5,rdfFrequency:5};
const make=(settings,f=binary())=>build(f,{...lj,...settings});
const scripts=p=>p.files.filter(f=>f.name.startsWith('in.')).map(f=>f.text);
function blocked(settings,field,f=binary(),code){
    assert.throws(()=>make(settings,f),err=>err.field===field&&!!err.zh&&!!err.en&&(!code||code===err.code));
}

test('all five legacy jobs: only the resume checks, instructions and log command change among 18 files',()=>{
    const hash=createHash('sha256');
    for(const job of ['minimize','nve','nvt','npt','run0']){
        const p=make({...run,job});
        const md=['nve','nvt','npt'].includes(job);
        // Step 10, eight atoms, final checkpoint and trajectory.
        const files=md?beforeRestartChecks(p.files,'74082a854aae942708d043ba989bc9ec79d204dde1aecc0069150e351c0523d5'):p.files;
        for(const file of files){
            const continuing=file.name==='CHECKLIST.txt'&&md;
            if(continuing)assert.match(file.text,/\blmp -log log\.continue\.lammps -in in\.continue\./);
            const compared=continuing?file.text.replace('lmp -log log.continue.lammps -in in.continue.',
                'lmp -in in.continue.'):file.text;
            hash.update(file.name+'\0'+compared+'\0');
        }
    }
    // Obtained with the same synthetic frame at release 3c7464b.
    assert.equal(hash.digest('hex'),'fafe67a644c21ab99d99864500698bf94ebffddb2b32ce6caabe22907a49d9ce');
});

test('mixing uses self coefficients in data type order, never atom order or wildcard pairs',()=>{
    const frame=binary(),before=structuredClone(frame);
    for(const rule of ['geometric','arithmetic','sixthpower']){
        const p=make({...run,...mix,mix:rule,epsilon:'',sigma:''},frame);
        assert.ok(p.script.includes('pair_modify mix '+rule+'\npair_coeff 1 1 1 1\npair_coeff 2 2 0.25 1.2\n'));
        assert.doesNotMatch(p.script,/pair_coeff \*/);
        assert.doesNotMatch(scripts(p)[1],/^pair_(?:style|coeff|modify)/m);
        assert.match(p.data,/1 1 # Ar\n2 0.5 # Ne/);
    }
    assert.deepEqual(frame,before);
    blocked({...mix,epsilonByType:'1'},'epsilonByType');
    blocked({...mix,sigmaByType:'1 -2'},'sigmaByType');
    blocked({...mix,sigmaByType:'1 2\nrun 0'},'sigmaByType');
    blocked({...mix,mix:'arithmetic\nclear'},'mix');
});

test('PPPM checks charge units, neutrality, periodicity, accuracy and compiled KSPACE',()=>{
    const frame=binary(true),opt={...run,...long,...mix};
    const p=make(opt,frame);
    assert.deepEqual(p.requiredPackages,['KSPACE']);assert.equal(p.style,'charge');
    assert.match(p.script,/pair_style lj\/cut\/coul\/long 2\.5/);
    for(const s of scripts(p))assert.match(s,/^kspace_style pppm 0\.0001$/m);
    assert.ok(!p.warnings.some(w=>w.code==='unusedCharge'));
    assert.ok(make({...opt,packages:''},frame).warnings.some(w=>w.code==='unknownPackages'));
    blocked({...opt,packages:'MOLECULE'},'packages',frame,'missingPackage');
    blocked({...opt,pppmAccuracy:1},'pppmAccuracy',frame);
    blocked({...opt,pppmAccuracy:0},'pppmAccuracy',frame);
    blocked({...opt,boundary:'p f p'},'boundary',frame,'pppmBoundary');
    blocked(opt,'pair',binary(),'charge');
    blocked({...opt,units:'metal',masses:'1 1'},'units',{...frame,units:'angstrom'},'chargeUnits');
    frame.atoms[0].charge+=.0001;blocked(opt,'pair',frame,'netCharge');
    for(const a of frame.atoms)a.charge=0;
    blocked(opt,'pair',frame,'noCharges');
    delete frame.atoms[0].charge;blocked(opt,'structure',frame,'atomData');
});

test('neighbor rebuild policy is replayed after restart and limited for minimization',()=>{
    const n={neighborEnabled:true,neighborSkin:.5,neighborEvery:2,neighborDelay:4,neighborCheck:false,neighborStyle:'nsq'};
    for(const s of scripts(make({...run,...n})))
        assert.match(s,/neighbor 0\.5 nsq\nneigh_modify every 2 delay 4 check no/);
    blocked({...run,...n,neighborDelay:3},'neighborDelay');
    blocked({...run,...n,neighborSkin:0},'neighborSkin');
    blocked({...run,...n,neighborStyle:'bin\nrun 0'},'neighborStyle');
    blocked(n,'neighborEvery',binary(),'minNeighbors');
    blocked({...n,neighborEvery:1},'neighborDelay',binary(),'minNeighbors');
    assert.match(make({neighborEnabled:true}).script,/neigh_modify every 1 delay 0 check yes/);
});

test('minimizers emit a move cap only on request and a timestep only where relevant',()=>{
    for(const minStyle of ['cg','sd','fire','quickmin']){
        const p=make({minStyle,minDt:.001,limitMove:true,minDmax:.04});
        assert.ok(p.script.includes('min_style '+minStyle+'\nmin_modify dmax 0.04\nminimize '));
        assert.equal(p.script.includes('timestep 0.001'),['fire','quickmin'].includes(minStyle));
    }
    blocked({minStyle:'fire',minDt:0},'minDt');
    blocked({minStyle:'quickmin',limitMove:true,minDmax:-1},'minDmax');
    blocked({minStyle:'cg\nclear'},'minStyle');
    assert.doesNotMatch(make({...run,minStyle:'fire',limitMove:true}).script,/min_style|min_modify/);
});

test('Langevin is a force-only bath, with statistical continuation and distinct seeds',()=>{
    const o={...run,langevin:true,langevinDamp:.25,langevinSeed:6248,langevinContinueSeed:9312,endTemperature:1.2};
    const p=make(o),[first,next]=scripts(p);
    assert.match(first,/fix integrate all nve\nfix wbBath all langevin 1 1.2 0.25 6248/);
    assert.match(next,/fix integrate all nve\nfix wbBath all langevin 1.2 1.2 0.25 9312/);
    assert.doesNotMatch(next,/^velocity /m);assert.match(p.files.at(-1).text,/statistical/);
    blocked({...o,langevinDamp:0},'langevinDamp');
    blocked({...o,langevinSeed:1.5},'langevinSeed');
    blocked({...o,langevinContinueSeed:6248},'langevinContinueSeed');
    for(const job of ['minimize','run0','nvt','npt'])assert.doesNotMatch(make({...o,job}).script,/langevin/);
});

test('anisotropic normal pressure ramps use independent targets and hold their endpoints',()=>{
    const o={...run,job:'npt',pressureMode:'xyz',pressureRamp:true,pressure:-1,pressureY:2,pressureZ:3,
        endPressure:4,endPressureY:5,endPressureZ:6};
    const [first,next]=scripts(make(o));
    assert.match(first,/x -1 4 5 y 2 5 5 z 3 6 5/);
    assert.match(next,/x 4 4 5 y 5 5 5 z 6 6 5/);
    assert.match(make({...o,pressureMode:'aniso'}).script,/aniso -1 4 5/);
    assert.match(make({...o,pressureRamp:false}).script,/x -1 -1 5 y 2 2 5 z 3 3 5/);
    blocked({...o,boundary:'p p s'},'boundary');
    blocked({...o,endPressureY:'1; clear'},'endPressureY');
    blocked({...o,pressureMode:'tri'},'pressureMode');
});

test('RDF checks selection and cadence, distinguishes generated inputs and runtime files',()=>{
    const o={...run,...rdf,rdfTypeI:1,rdfTypeJ:2};
    const p=make(o);
    assert.deepEqual(p.outputSchedule.rdf.files,['rdf.dat','rdf.continue.dat']);
    for(const [i,s] of scripts(p).entries()){
        assert.match(s,/compute wbRDF all rdf 24 1 2/);
        assert.ok(s.includes('fix wbAverage all ave/time 1 5 5 c_wbRDF[*] file '+p.outputSchedule.rdf.files[i]+' mode vector'));
    }
    assert.ok(p.files.every(f=>!f.name.startsWith('rdf.')));
    for(const key of ['rdfEvery','rdfBins','rdfRepeat','rdfFrequency'])blocked({...o,[key]:0},key);
    blocked({...o,rdfFrequency:9,rdfEvery:2,rdfRepeat:1},'rdfFrequency');
    blocked({...o,rdfFrequency:4},'rdfFrequency');
    blocked({...o,rdfBins:100001},'rdfBins');
    blocked({...o,rdfTypeI:''},'rdfTypeI');blocked({...o,rdfTypeJ:3},'rdfTypeJ');
    const short=make({...o,steps:2,restart:0});
    assert.deepEqual(short.outputSchedule.rdf.files,['rdf.dat']);
    assert.ok(short.warnings.some(x=>x.code==='rdfShort'));
    for(const potential of ['RDF.dat','Rdf.Continue.dat']){
        const f={...binary(),units:'angstrom',sourceUnits:'metal'};
        blocked({...o,units:'metal',pair:'eam/alloy',potential,elements:'Ar Ne'},'potential',f,'rdfConflict');
    }
    for(const job of ['run0','minimize'])assert.deepEqual(make({...o,job}).files,make({job}).files);
});

const solverEnabled=hasLammpsRunner();
function simulate(p){
    const cwd=mkdtempSync(join(tmpdir(),'wb07-lmp-'));
    try{
        for(const {name,text} of p.files)writeFileSync(join(cwd,name),text);
        return p.files.filter(f=>f.name.startsWith('in.')).map(({name},i)=>{
            const r=runLammps(['-in',name,'-log','none'],{cwd,encoding:'utf8',timeout:30000});
            assert.equal(r.status,0,[name,r.error,r.stdout,r.stderr].join('\n'));
            assert.match(r.stdout,/Loop time|Minimization stats/);
            const schedule=p.outputSchedule.rdf;
            if(schedule){
                const table=readFileSync(join(cwd,schedule.files[i]),'utf8').trim().split('\n').filter(l=>!l.startsWith('#'));
                assert.equal(table.length,2*(schedule.bins+1));
                for(let j=0;j<2;j++){
                    const offset=j*(schedule.bins+1);
                    assert.deepEqual(table[offset].trim().split(/\s+/).map(Number),[(i*2+j+1)*5,schedule.bins]);
                    const row=table[offset+1].trim().split(/\s+/).map(Number);
                    assert.equal(row.length,4);assert.ok(row.every(Number.isFinite));
                }
            }
            return r.stdout;
        });
    }finally{rmSync(cwd,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}

test('optional LAMMPS: unlike LJ pair energy from an independent formula, with LJ per-atom normalization',{skip:!solverEnabled},()=>{
    const f=binary();f.atoms.length=2;
    const [log]=simulate(make({...mix,job:'run0'},f));
    const row=log.match(/Step\s+Temp\s+PotEng[^\n]*\n\s*0\s+\S+\s+(\S+)/);
    const q=(1.1/1.3)**6;
    assert.ok(row&&Math.abs(Number(row[1])-4*.5*(q*q-q)/2)<1e-7,log);
});

test('optional LAMMPS: synthetic mixed/charged restart runs, RDF block reads, NPT, and minimizers',{skip:!solverEnabled},()=>{
    for(const minStyle of ['cg','sd','fire','quickmin'])
        simulate(make({...mix,minStyle,limitMove:true,minDmax:.05,minDt:.001,maxiter:5,maxeval:12,neighborEnabled:true}));
    const base={...run,...mix,...rdf,neighborEnabled:true,dt:.001,thermo:2};
    simulate(make({...base,...long,langevin:true,rdfTypeI:1,rdfTypeJ:2},binary(true)));
    for(const pressureMode of ['iso','aniso','xyz'])
        simulate(make({...base,job:'npt',pressureMode,pressureRamp:true,endPressure:1.1,endPressureY:.9,endPressureZ:1.2}));
});
