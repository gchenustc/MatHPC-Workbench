import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,statSync,realpathSync,renameSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {computeMsd} from '../web/structure/msd.mjs';
import {computeRdf} from '../web/structure/rdf.mjs';
import {parseLammps} from '../web/structure/md.mjs';
import {parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';
import assert from 'node:assert/strict';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';
import {sampledSteps} from '../web/structure/lammps-sampling.mjs';
import {parseBuildHelp} from '../web/structure/lammps-build-profile.mjs';
import {newWorkflow,makeStage,nextStage,presets,kinds,stageLimit,encodeWorkflow,decodeWorkflow,planWorkflowRepairs,repairedWorkflow} from '../web/structure/lammps-workflow.mjs';

const sample=(element='Si',units='metal')=>({
    units:units==='lj'?'native':'angstrom',sourceUnits:units,pbc:[true,true,true],cell:[[16,0,0],[0,16,0],[0,0,16]],
    atoms:[3,6,7,8,12,13].map((id,i)=>({id,element,mass:28.085,position:[1+i,1+i%2,1+2*i]}))
});
const one=(kind,options={})=>({...makeStage(kind),...options});
const flow=(stages,options={})=>({...newWorkflow(),stages:stages.map(s=>typeof s==='string'?one(s):s),...options});
const run=(workflow,c={},frame=sample())=>build(frame,{version:'30Sep2026',workflow,...c});
const fail=(code,fn)=>{
    let error;
    assert.throws(fn,e=>{error=e;return e.code===code&&!!e.zh&&!!e.en;});
    return error;
};
const coefficients={pair:'morse',pairTable:'1 1 1 2 3'};
const molecule={pair:'meam',potential:'SiC.meam',libraryOrder:'Si C',elements:'Si'};
const findText=(p,name)=>p.files.find(f=>f.name===name).text;

test('All presets compile in each unit style. Only input files are bundled. Every control scope is closed.',()=>{
    const covered=new Set();
    for(const units of ['lj','real','metal'])for(const key of Object.keys(presets)){
        const w=newWorkflow(units,key),f=sample('Si',units),original=structuredClone({w,f});
        const p=run(w,{units},f),schedule=p.outputSchedule.workflow;
        assert.deepEqual({w,f},original);
        assert.deepEqual(decodeWorkflow(findText(p,'workflow.json'),units),w);
        assert.equal(findText(p,'in.workbench'),p.script);
        assert.equal(findText(p,'structure.data'),p.data);
        assert.equal(new Set(p.files.map(f=>f.name)).size,p.files.length);
        assert.equal(new Set(schedule.outputs).size,schedule.outputs.length);
        assert.equal(p.files.length,4+schedule.stages.filter(s=>s.resume).length);
        assert.ok(p.files.every(f=>!schedule.outputs.includes(f.name)));
        assert.equal(p.script.match(/^read_data structure\.data$/gm)?.length,1);
        for(const stage of schedule.stages){
            covered.add(stage.kind);
            assert.equal(p.script.split('\n')[stage.line-1],'# '+stage.prefix);
            for(const name of stage.outputs)assert.ok(p.script.includes(' '+name));
        }
        const commands=p.script.split('\n');
        for(const action of ['compute','dump','fix']){
            const ids=cmd=>commands.filter(l=>l.startsWith(cmd+' ')).map(l=>l.split(' ')[1]).sort();
            assert.deepEqual(ids(action),ids('un'+action));
        }
    }
    assert.deepEqual(covered,new Set(Object.keys(kinds)));
});

test('Annealing, production and restart keep one clock and initialize exactly once',()=>{
    const w=flow(['minimize',one('nvt',{steps:500,t1:600,checkpoint:true}),one('nve',{dt:.002,checkpoint:true,msd:true,vacf:true,structure:true})]);
    const p=run(w),s=p.outputSchedule.workflow;
    assert.equal(s.duration,2.5);
    assert.equal(s.steps,1500);
    assert.equal(s.stages[2].start,500);
    assert.equal(p.script.match(/^velocity .* create /gm).length,1);
    assert.match(p.script,/minimize .*[\s\S]+reset_timestep 0[\s\S]+velocity all create 300 .*loop geom/);
    assert.match(p.script,/unfix wb_s02int\nwrite_restart s02-nvt\.restart/);
    assert.deepEqual(p.logFiles,['log.lammps','log.after-s02']);
    const resume=findText(p,'in.after-s02');
    assert.match(resume,/read_restart s02-nvt\.restart[\s\S]*jump in\.workbench wb_s03/);
    assert.doesNotMatch(resume,/velocity|reset_timestep|read_data/);
    assert.ok(!p.files.some(f=>f.name==='in.after-s03'));
    const f=sample();f.atoms.forEach((a,i)=>a.velocity=[i,-i,0]);
    const kept=run(w,{},f);
    assert.match(kept.data,/Velocities/);
    assert.doesNotMatch(kept.script,/velocity .* create/);
    assert.doesNotMatch(run(flow(['run0','minimize'])).script,/velocity .* create/);
});

test('Zero input velocity is only decisive before the first actual integration',()=>{
    const f=sample();
    for(const atom of f.atoms)atom.velocity=[0,0,0];
    for(const velocity of ['keep','auto','convert']){
        const w=flow(['run0','minimize','run0','nph'],{velocity});
        const e=fail('zeroNphVelocity',()=>run(w,{},f));
        assert.equal(e.key,'velocity');
        const repaired=repairedWorkflow(w,e.issues[0]);
        assert.equal(w.velocity,velocity);
        assert.equal(repaired.velocity,'create');
        assert.equal(run(repaired,{},f).script.match(/^velocity .* create /gm).length,1);
    }
    const p=run(flow(['nvt','nph']),{},f);
    assert.ok(p.warnings.some(w=>w.code==='zeroBathVelocity'));
    assert.doesNotMatch(p.script,/^velocity .* create /m);
    assert.ok(!run(flow(['nve','nph']),{},f).warnings.some(w=>/zeroBath|zeroNph/.test(w.code)));
    f.atoms[0].velocity=[0,.1,0];
    assert.ok(!run(flow(['nph']),{},f).warnings.some(w=>w.code==='zeroNphVelocity'));
    const w=flow(['nvt'],{target:'selection',freeze:true});
    assert.ok(run(w,{selectedIndices:[0]},f).warnings.some(w=>w.code==='zeroBathVelocity'));
    assert.ok(!run(w,{selectedIndices:[1]},f).warnings.some(w=>w.code==='zeroBathVelocity'));
});

test('NPH pressure reference is opt-in, local to that stage and independent of particle velocities',()=>{
    const f=sample();
    for(const atom of f.atoms)atom.velocity=[0,0,0];
    const manual=one('nph',{usePtemp:true,ptemp:'273.15',checkpoint:true});
    const w=flow([manual,'nve','nph'],{velocity:'keep'});
    const p=run(w,{},f);
    assert.match(p.script,/^fix wb_s01int all nph iso 0 0 1 ptemp 273\.15$/m);
    assert.doesNotMatch(p.script,/^velocity /m);
    assert.equal(p.script.match(/ ptemp /gm)?.length,1);
    assert.deepEqual(decodeWorkflow(findText(p,'workflow.json'),'metal'),w);
    assert.doesNotMatch(encodeWorkflow(flow(['nph']),'metal'),/ptemp/i);
    assert.match(findText(p,'CHECKLIST.txt'),/ptemp.*273\.15/);
    fail('number',()=>run(flow([{...manual,ptemp:0}])));
    fail('nphOnly',()=>run(flow([{...manual,kind:'npt'}])));
    fail('ptempVersion',()=>run(w,{version:'3Mar2020'},f));
    assert.ok(run(w,{version:''},f).warnings.some(x=>x.code==='ptempUnverified'));
    assert.doesNotThrow(()=>run(w,{version:'29Oct2020'},f));
});

test('NPH checks the temperature at the real stage entrance, including after jump, without extra runs',()=>{
    const w=flow(['run0','nph'],{initialTemp:9.999e-7});
    const err=fail('coldNphDraw',()=>run(w));
    assert.equal(err.key,'initialTemp');
    assert.doesNotThrow(()=>run({...w,initialTemp:1e-6}));
    const project=run(flow([one('nve',{checkpoint:true}),'run0','nph','nph'],{initialTemp:2e-7}));
    assert.equal(project.script.match(/ke\(all\)/g).length,2);
    assert.equal(project.script.match(/^run 0$/gm).length,1);
    assert.match(findText(project,'in.after-s01'),/jump in.workbench wb_s02/);
    const nph=project.script.split('label wb_s03')[1].split('label wb_s04')[0];
    assert.ok(nph.indexOf('ke(all)')>=0&&nph.indexOf('ke(all)')<nph.indexOf('fix wb_s03int'));
    assert.doesNotMatch(nph,/^velocity /m);
});

test('Stage-specific output advice stays with fractional dumps, nonperiodic RDF and relaxed data',()=>{
    const f=sample();f.pbc[2]=false;
    const p=run(flow([one('nve',{rdf:true,coords:'scaled',dumpVelocity:true}),one('nvt')]),{boundary:'p p f'},f);
    for(const code of ['scaledDump','rdfVolume']){
        assert.deepEqual(p.warnings.filter(x=>x.code===code).map(x=>x.stage),[0]);
    }
    assert.match(findText(p,'CHECKLIST.txt'),/xs\/ys\/zs.*metal/);
    const box=run(flow([one('minimize',{boxRelax:true,structure:true})]));
    assert.ok(box.warnings.some(x=>x.code==='boxRuntimeData'&&x.stage===0));
    assert.match(findText(box,'CHECKLIST.txt'),/s01-minimize\.data.*coefficients/);
});

test('Checkpoint checks precede all future output and keep older builds compatible',()=>{
    const w=flow(['minimize','run0',one('nvt',{steps:51,dump:5,checkpoint:true}),'run0',one('nve',{steps:23,dump:5,checkpoint:true}),one('nve',{structure:true})]);
    for(const version of ['','10Mar2021','8Apr2021','22Jun2022','23Jun2022','30Sep2026']){
        const result=run(w,{version}),stages=result.outputSchedule.workflow.stages;
        for(const [index,step] of [[2,51],[4,74]]){
            const resume=findText(result,stages[index].resume);
            assert.ok(resume.indexOf('read_restart')<resume.indexOf('checkpoint mismatch'));
            assert.ok(resume.indexOf('checkpoint mismatch')<resume.indexOf('jump in.workbench'));
            assert.ok(resume.includes('$(step) != '+step+' || $(atoms) != 6'));
            assert.match(resume,/"quit 1"/);
            const files=[...resume.matchAll(/\bis_file\(([^)]+)\)/g)].map(m=>m[1]);
            const supported=!['','10Mar2021'].includes(version);
            assert.deepEqual(files,supported?stages.slice(index+1).flatMap(s=>s.outputs):[]);
            assert.equal(stages[index].resumeFileProbe,supported);
            const clock=['23Jun2022','30Sep2026'].includes(version);
            assert.equal(stages[index].resumeClock,clock);
            assert.equal(resume.includes('checkpoint clock mismatch'),clock);
            assert.equal(findText(result,'CHECKLIST.txt').includes('elapsed time and dt'),clock);
            if(clock){
                assert.ok(resume.indexOf('checkpoint mismatch')<resume.indexOf('checkpoint clock mismatch'));
                assert.ok(resume.indexOf('checkpoint clock mismatch')<resume.indexOf('is_file('));
            }else assert.doesNotMatch(resume,/\$\((?:abs\()?(?:time|dt)\b/);
        }
    }
});

test('Restart checks use cumulative MD time and the last dt before moving to the next stage',()=>{
    for(const [units,dt] of [['metal',.001],['real',1],['lj',.005],['metal',1e-12]]){
        const phase=(steps,dt,checkpoint=false)=>({...makeStage('nve',units),steps,thermo:1,dump:0,dt,checkpoint});
        const stages=[makeStage('minimize',units),phase(3,dt),phase(5,1.5*dt,true),phase(2,3*dt)];
        const p=run({...newWorkflow(units),stages},{units},sample('Si',units));
        const resume=findText(p,'in.after-s03'),time=3*dt+5*(1.5*dt);
        assert.match(p.script,/reset_timestep 0/);
        assert.ok(resume.includes('$(step) != 8 || $(atoms) != 6'));
        const checks=[...resume.matchAll(/\$\(abs\((time|dt)-([\d.e+-]+)\)\) > ([\d.e+-]+)/g)];
        assert.deepEqual(checks.map(m=>[m[1],Number(m[2])]),[['time',time],['dt',1.5*dt]]);
        for(const [,key,value,tolerance] of checks){
            const rel=Number(tolerance)/Number(value);
            assert.ok(rel>=8*Number.EPSILON&&rel<=64*Number.EPSILON,key+' relative tolerance '+rel);
        }
        assert.match(resume,/checkpoint clock mismatch.*"quit 1"/);
        assert.ok(resume.indexOf('checkpoint clock mismatch')<resume.indexOf('info system'));
        assert.doesNotMatch(resume,/^(?:run|fix|reset_timestep|timestep) /m);
    }
});

test('Diagnostics apply only a requested correction. Recompile after each change and retain the draft.',()=>{
    let w=flow([one('npt',{dump:0,dumpForce:true}),'minimize',one('gradient',{cold:600,hot:300})]);
    const c={boundary:'p p f'};
    const original=structuredClone(w);
    for(const [i,code] of ['pressureBoundary','dumpOff','minOrder','bathOrder'].entries()){
        const error=fail(code,()=>run(w,c));
        assert.equal(error.issues.length,4-i);
        assert.ok(error.issues.every(e=>e.key&&Number.isInteger(e.stage)&&e.zh&&e.en));
        const before=structuredClone(w),repaired=repairedWorkflow(w,error);
        assert.deepEqual(w,before);
        assert.notDeepEqual(repaired,w);
        w=repaired;
    }
    assert.equal(original.stages[0].dump,0);
    assert.equal(w.stages[0].kind,'minimize');
    assert.equal(w.stages[1].pressureMode,'xy');
    assert.equal(w.stages[1].dump,100);
    assert.equal(w.stages[2].hot,600);
    assert.equal(w.stages[2].cold,300);
    assert.match(run(w,c).script,/ npt temp .* x 0 0 1 y 0 0 1/);
});

test('Repair plans expose exact deltas, exclude conflicts and never silently reorder or change a draft',()=>{
    const w=flow([one('npt',{dump:0,dumpForce:true}),'minimize','nph']);
    const before=structuredClone(w),c={boundary:'p p f'};
    const e=fail('pressureBoundary',()=>run(w,c));
    const {value,changes}=planWorkflowRepairs(w,e.issues);
    assert.deepEqual(w,before);
    assert.deepEqual(changes.map(row=>row.fields.map(({key,before,after})=>[key,before,after])),
        [[['pressureMode','iso','xy']],[['dump',0,100]],[['pressureMode','iso','xy']]]);
    assert.equal(value.stages[1].kind,'minimize');
    const conflict={stage:0,repair:{values:{pressureMode:'x',dump:50}}};
    const partly=planWorkflowRepairs(w,[...e.issues,conflict,e.issues[0]]);
    assert.equal(partly.changes.length,1);
    assert.deepEqual(partly.value.stages[0],w.stages[0]);
    assert.equal(partly.value.stages[2].pressureMode,'xy');
    assert.ok(run(repairedWorkflow(value,fail('minOrder',()=>run(value,c))),c).script);
    const clamp=flow(['npt','nph'],{target:'layer',freeze:true});
    const unfreeze=planWorkflowRepairs(clamp,fail('moveFrozen',()=>run(clamp)).issues);
    assert.equal(unfreeze.changes.length,1);
    assert.equal(unfreeze.value.freeze,false);
    assert.ok(unfreeze.value.stages.every(s=>!Object.hasOwn(s,'freeze')));
    assert.equal(clamp.freeze,true);
    assert.ok(run(unfreeze.value).script);
});

test('Stage recipe export respects its own import size limit',()=>{
    const w=flow(Array.from({length:stageLimit},()=>one('nve')),{types:'1 '.repeat(2048),loadTypes:'2 '.repeat(2048)});
    const json=encodeWorkflow(w,'metal');
    assert.ok(json.length<=65536);
    assert.deepEqual(decodeWorkflow(json,'metal'),w);
    for(const s of w.stages)for(const key of Object.keys(s))if(typeof s[key]==='number')s[key]='0'.repeat(63)+'1';
    const compact=encodeWorkflow(w,'metal');
    assert.ok(compact.length<=65536);
    assert.deepEqual(decodeWorkflow(compact,'metal'),w);
    w.types=w.loadTypes='\t'.repeat(4096);
    assert.throws(()=>encodeWorkflow(w,'metal'),/64 KiB/);
});

test('Ordering, boundary, driving, sampling and count conflicts block invalid scripts',()=>{
    for(const [code,stages,options,c] of [
        ['twice',['minimize','minimize']],['minTolerance',[one('minimize',{etol:0,ftol:0})]],
        ['onlyDynamics',[one('run0',{rdf:true})]],['stepLimit',[one('nve',{steps:2147483647}),'nve']],
        ['moveFrozen',['npt'],{target:'layer',freeze:true}],['freezeAll',['nve'],{freeze:true}],
        ['selection',['nve'],{target:'selection'}],['targetType',['nve'],{target:'types',types:'1 1'}],
        ['emptyGroup',['nve'],{target:'layer',lower:.951,upper:.991}],
        ['frozenForce',[one('nve',{pull:true,force:1})],{target:'layer',freeze:true}],
        ['springBox',[one('npt',{restrain:true})]],['electricCharge',[one('nve',{field:true,electric:1})]],
        ['momentumDrive',[one('nve',{pull:true,force:-1,momentum:true})]],
        ['wallBoundary',[one('nve',{wall:true})]],['strain',[one('deform',{strain:-100})]],
        ['shearBoundary',['shear'],{},{boundary:'p p f'}],['shearPlane',['shear',one('shear',{plane:'xz'})]],
        ['shearedBath',['shear','gradient']],['bathOverlap',[one('gradient',{slab:.5})]],
        ['dumpShort',[one('nvt',{steps:25})]],['coordCut',[one('nvt',{dumpCoord:true,coordCut:3})]],
        ['sampleShort',[one('nve',{msd:true,sample:1001})]],['number',[one('nve',{dt:'1e-999'})]],
        ['legacyModule',['nve'],{},{rdfEnabled:true}],['minNeighbors',['minimize','nve'],{},{neighborEnabled:true,neighborEvery:2}]
    ])fail(code,()=>run(flow(stages,options),c));
});

test('Selected, typed and fractional groups freeze or load the exported IDs, never frame indices',()=>{
    const f=sample(),w=flow([one('nve',{checkpoint:true}),'nvt'],{target:'selection',freeze:true});
    const p=run(w,{selectedIndices:[3,1,2,3]},f);
    assert.equal(p.outputSchedule.workflow.groupSize,3);
    assert.equal(p.outputSchedule.workflow.mobile,3);
    assert.match(p.script,/group wbTarget id 6:8\n/);
    assert.match(p.script,/velocity wbMobile create .*loop geom/);
    assert.match(p.script,/fix wb_s01int wbMobile nve/);
    assert.match(findText(p,'in.after-s01'),/fix wbHold wbTarget setforce/);
    assert.doesNotMatch(findText(p,'workflow.json'),/selectedIndices|wbTarget|atoms|position/);
    fail('selection',()=>run(w,{selectedIndices:[-1,1]},f));
    f.atoms[1].element='Al';f.atoms[1].mass=26.98;
    const byType=run(flow([one('nvt',{pull:true,pullAxis:'x',force:-1})],{target:'types',types:'2'}),{},f);
    assert.match(byType.script,/group wbTarget id 6\n/);
    assert.match(byType.script,/wbTarget addforce -1 0 0/);
    const byLayer=run(flow(['nvt'],{target:'layer',lower:0,upper:3/16,freeze:true}),{},f);
    assert.match(byLayer.script,/group wbTarget id 3\n/);
    assert.equal(byLayer.outputSchedule.workflow.mobile,5);
});

test('Recipes are bounded data, not command sources. No implicit unit or group reuse.',()=>{
    const w=flow(['nve']);
    const copy=()=>JSON.parse(encodeWorkflow(w,'metal'));
    const read=fn=>{const data=copy();fn(data);return decodeWorkflow(JSON.stringify(data),'metal');};
    for(const mutate of [
        a=>a.schema='other',a=>a.settings={},a=>a.workflow.stages=[],a=>a.workflow.stages=Array(stageLimit+1).fill({kind:'nvt'}),
        a=>a.workflow.stages[0].kind='constructor',a=>a.workflow.stages[0].checkpoint=1,
        a=>a.workflow.stages[0].dt='1\nshell test',a=>a.workflow.stages[0].force='${input}',
        a=>a.workflow.stages[0].axis='x;run',a=>a.workflow.stages[0].steps='1e3 '.repeat(30),
        a=>a.workflow.types='../x',a=>a.workflow.selectedIndices=[0,1],
        a=>Object.defineProperty(a.workflow,'__proto__',{enumerable:true,value:{test:true}})
    ])fail('workflowShape',()=>read(mutate));
    fail('workflowShape',()=>decodeWorkflow(encodeWorkflow(w,'metal'),'real'));
    fail('workflowShape',()=>decodeWorkflow(' '.repeat(65537)+encodeWorkflow(w,'metal'),'metal'));
    assert.equal(read(a=>a.workflow.stages=Array(stageLimit).fill({kind:'nvt'})).stages.length,stageLimit);
    assert.equal(run(flow(Array(stageLimit).fill('nve'))).outputSchedule.workflow.steps,12000);
});

test('Outputs and caveats follow selected modules. No leftover fixes, dumps, or privileged commands.',()=>{
    const s=one('nve',{coords:'scaled',dumpForce:true,dumpVelocity:true,dumpCoord:true,dumpStress:true,dumpCentro:true,dumpEnergy:true,
        msd:true,vacf:true,profile:true,rdf:true,sample:3});
    const p=run(flow(['nvt',s,one('nve',{dump:0})]));
    const stages=p.outputSchedule.workflow.stages;
    assert.deepEqual(stages[2].outputs,[]);
    assert.ok(stages[1].outputs.includes('s02-nve-msd.dat'));
    assert.match(p.script,/id type xs ys zs ix iy iz vx vy vz fx fy fz c_wb_s02pe c_wb_s02ke/);
    assert.equal(stages[1].dumpColumns.filter(x=>x.includes('virial')).length,6);
    assert.deepEqual(p.warnings.filter(w=>w.code==='sampleOrigin').map(e=>e.stage),[1]);
    assert.doesNotMatch(p.script,/^(shell|plugin|python|include) /m);
    const q=run(flow(['run0','minimize',one('nve',{dump:0})]));
    assert.equal(q.script.match(/^write_dump all custom .* fx fy fz /gm).length,2);
    assert.doesNotMatch(q.script,/^(dump |dump_modify )/m);
    const r=run(flow([one('nvt',{t1:500}),one('npt',{msd:true,tdamp:.002,pdamp:.01})]));
    for(const key of ['shortBath','shortPressure','temperatureJump','transport'])assert.ok(r.warnings.some(w=>w.code===key));
});

test('Stage targets cross read-only checks, but never cross a free dynamics stage',()=>{
    const w=flow([one('npt',{t1:'470',p1:'-1.25',pressureMode:'x'}),'run0','run0',
        one('npt',{t0:500,t1:580,p0:10,p1:15,pressureMode:'xy'})]);
    const original=structuredClone(w),project=run(w);
    const jumps=project.warnings.filter(x=>x.code.endsWith('Jump'));
    assert.deepEqual(jumps.map(x=>[x.code,x.stage,x.repair.values]),[
        ['temperatureJump',3,{t0:470}],['pressureJump',3,{p0:-1.25}]]);
    assert.match(jumps[1].zh,/X.*XY/);
    assert.match(jumps[1].en,/X.*XY/);
    assert.deepEqual(w,original);
    assert.match(project.script,/temp 500 580 .* x 10 15 /);
    const fixed=planWorkflowRepairs(w,jumps).value;
    assert.deepEqual(fixed.stages[3],{...w.stages[3],t0:470,p0:-1.25});
    assert.equal(run(fixed).warnings.filter(x=>x.code.endsWith('Jump')).length,0);
    for(const kind of ['nve','limit','gradient']){
        const g=flow([w.stages[0],kind,'run0',w.stages[3]]);
        assert.equal(run(g).warnings.some(x=>x.code.endsWith('Jump')),false);
    }
});

test('New stages use valid targets across checks without broadening pressure axes',()=>{
    const stage=one('npt',{t1:'460',p1:'-2.75'});
    const insert=(s,kind='npt')=>nextStage([s,one('run0'),one('nvt')],2,kind,'metal');
    const joined=insert(stage);
    assert.deepEqual([joined.t0,joined.t1,joined.p0,joined.p1],[460,460,-2.75,-2.75]);
    assert.equal(insert(stage,'nph').p0,-2.75);
    assert.equal(insert({...stage,pressureMode:'xy'}).p0,0);
    assert.equal(insert({...stage,pressureMode:'xy'}).t0,460);
    assert.equal(insert(one('nve')).t0,300);
    for(const invalid of ['',0,'1e-999','-42'])assert.equal(insert({...stage,t1:invalid}).t0,300);
    assert.equal(insert({...stage,p1:''}).p0,0);
    assert.equal(insert({...stage,p1:''}).t0,460);
    assert.equal(stage.t1,'460');
    assert.equal(stage.p1,'-2.75');
});

test('Only the intersection of actually barostatted axes can have a pressure jump',()=>{
    const controls={iso:'xyz',aniso:'xyz',x:'x',y:'y',z:'z',xy:'xy',xz:'xz',yz:'yz',
        loadX:'yz',loadY:'xz',loadZ:'xy',fixed:''};
    function stage(mode,opt){
        return mode.startsWith('load')||mode==='fixed'
            ?one('deform',{lateral:mode!=='fixed',axis:mode==='fixed'?'x':mode.at(-1).toLowerCase(),...opt})
            :one('nph',{pressureMode:mode,...opt});
    }
    for(const [a,axes] of Object.entries(controls))for(const [b,next] of Object.entries(controls)){
        const w=flow([stage(a,{p1:14}),'run0',stage(b,{p0:5})]);
        const jump=run(w).warnings.find(x=>x.code==='pressureJump');
        const shared=[...axes].filter(axis=>next.includes(axis)).join('');
        assert.equal(!!jump,!!shared,a+' to '+b);
        if(jump){
            assert.deepEqual(jump.repair.values,{p0:14});
            assert.ok(jump.en.includes(shared.toUpperCase()));
            assert.equal(jump.stage,2);
        }
    }
});

test('A regular statistic may miss the last step even when the run includes it',()=>{
    const w=flow([one('nve',{steps:1,dump:0}),one('deform',{steps:9,dump:0,sample:9})]);
    const timing=run(w).outputSchedule.workflow.stages[1].timing;
    assert.deepEqual(timing.samples,{first:9,last:9,count:1});
    assert.equal(timing.thermo.last,10);
    const block=run(flow([one('nve',{averages:true,steps:109,sample:5,block:10})])).outputSchedule.workflow.stages[0].timing;
    assert.equal(block.samples,undefined);
    assert.deepEqual(block.averages,{first:50,last:100,count:2});
});

test('Morse and Buckingham explicitly cover every self and cross pair',()=>{
    const f=sample();f.atoms[1].element='Al';f.atoms[1].mass=26.98;
    const w=flow(['nvt']),t='1 1 1 2 3\n2 1 0.1 0.2 0.3\n2 2 1 2 2';
    for(const pair of ['morse','buck']){
        const p=run(w,{pair,pairTable:t},f);
        assert.match(p.script,/pair_coeff 1 1 1 2 3\npair_coeff 1 2 0.1 0.2 0.3\npair_coeff 2 2 1 2 2/);
        assert.deepEqual(p.external,[]);
        for(const [value,code] of [[t+'\n1 2 1 2 3','pairTableDuplicate'],['1 1 1 2 3','pairTableMissing'],
            [t+'\nwrite_data bad','pairTableShape'],['1 1 3 0 2','pairTableValue'],['1 1 3 1 b','pairTableValue']])
            fail(code,()=>run(w,{pair,pairTable:value},f));
    }
    fail('morseOverflow',()=>run(w,{pair:'morse',pairTable:'1 1 3 100 4'}));
    assert.match(run(w,coefficients).script,/pair_style morse/);
    f.atoms.forEach((a,i)=>a.charge=i%2?1:-1);
    const q=run(w,{pair:'buck/coul/long',pairTable:t,packages:'KSPACE'},f);
    assert.match(q.script,/kspace_style pppm /);
    assert.deepEqual(q.requiredPackages,['KSPACE']);
});

test('External many-body references respect package, mapping, unit and runtime filename boundaries',()=>{
    const w=flow([one('nvt',{checkpoint:true}),'nve']);
    const p=run(w,molecule);
    assert.deepEqual(p.external,['library.meam','SiC.meam']);
    assert.deepEqual(p.requiredPackages,['MEAM']);
    assert.match(findText(p,'in.after-s01'),/pair_coeff \* \* library.meam Si C SiC.meam Si/);
    for(const external of p.external)assert.equal(p.files.some(f=>f.name===external),false);
    fail('missingPackage',()=>run(w,{...molecule,packages:'MANYBODY'}));
    fail('mapping',()=>run(w,{...molecule,elements:'O'}));
    fail('meamOrder',()=>run(w,{...molecule,libraryOrder:'C'}));
    fail('meamFiles',()=>run(w,{...molecule,potential:'LIBRARY.meam'}));
    for(const name of ['../a.meam','a.meam\nrun 1','C:\\a','con.txt','a#b','$.meam',' a b','log.lammps'])
        fail('potential',()=>run(w,{...molecule,library:name}));
    for(const name of ['s02-nve.lammpstrj','S01-NVT.RESTART','workflow.json','in.after-s01','log.after-s01'])
        fail('workflowConflict',()=>run(w,{...molecule,potential:name}));
    fail('aireboMapping',()=>run(w,{pair:'airebo',potential:'CH.airebo',elements:'Si'}));
    const dp={pair:'deepmd',potential:'model.pb',elements:'Si',packages:'PLUGIN'};
    fail('modelReady',()=>run(w,dp));
    const d=run(w,{...dp,modelReady:true});
    assert.match(d.script,/pair_style deepmd model.pb[\s\S]+pair_coeff \* \* Si/);
    assert.ok(!d.requiredPackages.includes('PLUGIN'));
    assert.ok(d.warnings.some(e=>e.code==='restartModel'));
    assert.match(run(w,{pair:'eam/fs',elements:'Si',potential:'alloy.fs'}).script,/pair_style eam\/fs/);
});

test('QEq needs explicit initial charges and neutral input. It is also initialized after restart.',()=>{
    const c={units:'real',pair:'reaxff',elements:'C',potential:'ffield.reax',packages:'REAXFF'};
    const f=sample('C','real'),w={...newWorkflow('real'),stages:[{kind:'nvt',checkpoint:true},{kind:'nve'}]};
    fail('reaxCharge',()=>run(w,c,f));
    const p=run(w,{...c,zeroCharge:true},f);
    assert.equal(f.atoms.some(a=>Object.hasOwn(a,'charge')),false);
    assert.equal(p.style,'charge');
    for(const s of [p.script,findText(p,'in.after-s01')])assert.match(s,/fix .* qeq\/reaxff/);
    fail('qeqBox',()=>run(w,{...c,zeroCharge:true,qeqCutoff:16},f));
    f.atoms.forEach(a=>a.charge=1);
    fail('existingCharge',()=>run(w,{...c,zeroCharge:true},f));
    fail('qeqNeutral',()=>run(w,c,f));
});

const bonded=()=>{
    const frame=sample('Ar','lj');
    frame.atoms=[[2,2,2],[3.02,2,2],[7,7,7],[8.01,7,7]].map((position,i)=>({
        id:i+1,type:1,element:'Ar',position,mass:1,moleculeId:1+Math.floor(i/2)
    }));
    return {...frame,atomStyle:'bond',lammpsBonds:[{id:1,type:1,a:1,b:2},{id:2,type:1,a:3,b:4}],lammpsBondTypes:1};
};
test('Constraints require a supported bond topology and the RIGID package',()=>{
    const c={units:'lj',packages:'RIGID MOLECULE',bond:'harmonic'};
    const w=flow([one('nvt',{shake:true,checkpoint:true}),one('nve',{shake:true})]);
    assert.equal(run(w,c,bonded()).script.match(/ all shake /g).length,2);
    fail('missingPackage',()=>run(w,{...c,packages:'MOLECULE'},bonded()));
    fail('shakeTopology',()=>run(w));
    fail('shakeConflict',()=>run(flow([one('nvt',{shake:true,pull:true,force:.1})]),c,bonded()));
    fail('shakeConflict',()=>run(flow([one('limit',{shake:true})]),c,bonded()));
    const min=flow([one('minimize',{boxRelax:true,boxMode:'axes',boxTargetY:-2}),'nve']);
    assert.match(run(min).script,/box\/relax x 0 y -2 z 0 couple none[\s\S]+unfix wb_s01relax[\s\S]+run 1000/);
    fail('boxBoundary',()=>run(min,{boundary:'p p f'}));
    fail('boxMinStyle',()=>run(flow([one('minimize',{boxRelax:true,minStyle:'fire'})])));
    fail('boxFreeze',()=>run({...min,target:'layer',freeze:true}));
});

test('Velocity and reserved parameter checks include import and inactive options',()=>{
    const f=sample();f.atoms[0].velocity=[0,1,2];
    const w=flow(['nvt']),error=fail('velocity',()=>run(w,{},f));
    const p=run(repairedWorkflow(w,error.issues[0]),{},f);
    assert.match(p.script,/velocity all create/);assert.doesNotMatch(p.data,/Velocities/);
    assert.equal(w.velocity,'auto');
    for(const [key,value] of [['wallAxis','w'],['pressureMode','constructor'],['coords','zip'],['centro','custom']])
        fail('workflowShape',()=>encodeWorkflow(flow([one('nve',{[key]:value})]),'metal'));
    fail('snapshotStage',()=>run(flow([one('nve',{snapshot:true})])));
    fail('lateralStage',()=>run(flow([one('nvt',{lateral:true})])));
    fail('minVelocity',()=>run(flow([one('minimize',{minStyle:'fire'}),'nve']),{},
        {...f,atoms:f.atoms.map(a=>({...a,velocity:[1,2,3]}))}));
});

test('Heat, block statistics and partial RDF check the actual production window and mobile population',()=>{
    const heat=one('nve',{heat:true,dumpEnergy:true,dumpStress:true,averages:true});
    const p=run(flow(['nvt',heat]));
    for(const key of ['stress/atom','pe/atom','ke/atom'])assert.equal(p.script.split('\n').filter(x=>x.startsWith('compute ')&&x.includes(key)).length,1);
    assert.match(p.script,/variable wb_s02Jx equal c_wb_s02heat\[1\]\/vol/);
    assert.match(p.script,/ave\/correlate 5 20 100 .* type auto ave one file s02-nve-heat-correlation\.dat/);
    assert.match(p.script,/ave\/time 10 10 100 .* ave one file s02-nve-averages.dat/);
    fail('heatWindow',()=>run(flow([one('nvt',{steps:50,dump:0}),{...heat,steps:100}])));
    fail('heatConflict',()=>run(flow([{...heat,momentum:true}])));
    fail('heatSystem',()=>run(flow([heat]),coefficients));
    fail('averageWindow',()=>run(flow([one('nvt',{steps:50,dump:0}),one('nve',{averages:true,steps:100})])));
    const f=sample();f.atoms[1].element='Al';f.atoms[1].mass=26.98;
    const partial=one('nve',{rdf:true,rdfPartial:true,rdfTypeJ:2,msd:true,msdCom:true});
    const q=run(flow([partial]),{},f);
    assert.match(q.script,/compute wb_s01rdf all rdf 100 1 2/);
    assert.match(q.script,/compute wb_s01msd all msd com yes/);
    fail('rdfGroup',()=>run(flow([partial],{target:'types',types:'2',freeze:true}),{},f));
    fail('rdfGroup',()=>run(flow([{...partial,rdfTypeI:2}]),{},f));
});

// Opt in with a new RDT_WORKFLOW_QA_ROOT and RDT_LMP_EXE, or on Windows
// RDT_LMP_WSL=1 for the lmp-latest WSL binary. Evidence stays in the QA root.
const qa=process.env.RDT_WORKFLOW_QA_ROOT,exe=process.env.RDT_LMP_EXE;
const inWSL=process.platform==='win32'&&process.env.RDT_LMP_WSL==='1';
const skip=!(qa&&(inWSL||exe))&&'Optional LAMMPS workflow runs require a QA root and a local engine';
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const fcc=()=>{
    const atoms=[],a=1.65;
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)for(let k=0;k<4;k++){
        for(const offset of [[.25,.25,.25],[.75,.75,.25],[.25,.75,.75],[.75,.25,.75]]){
            const position=offset.map((d,n)=>a*(d+[i,j,k][n]));
            atoms.push({id:atoms.length+1,element:'Ar',position,mass:1});
        }
    }
    return {...sample('Ar','lj'),cell:[[4*a,0,0],[0,4*a,0],[0,0,4*a]],pbcKnown:[true,true,true],atoms};
};
const md=(kind,params={})=>({...makeStage(kind,'lj'),steps:20,thermo:2,dt:.001,sample:2,
    ...(kind==='minimize'?{maxiter:100,maxeval:150}:{dump:2,dumpForce:true,dumpVelocity:true}),...params});
let checkedProfile;
function native(name,stages,{frame=fcc(),settings={},...workflow}={}){
    assert.ok(isAbsolute(qa)&&(inWSL||isAbsolute(exe)));
    const dir=mkdtempSync(join(realpathSync(qa),name+'-'));
    const read=file=>readFileSync(join(dir,file),'utf8');
    if(!checkedProfile){
        const help=spawnSync(inWSL?'wsl.exe':exe,inWSL?['--cd',dir,'-e','env','OMP_NUM_THREADS=1','lmp-latest','-help']:['-help'],
            {cwd:dir,windowsHide:true,encoding:'utf8',timeout:30000});
        assert.equal(help.status,0);
        checkedProfile=parseBuildHelp(help.stdout);
    }
    const plan=build(frame,{units:'lj',buildProfile:checkedProfile,...settings,
        workflow:{...newWorkflow('lj'),stages,...workflow}});
    for(const f of plan.files)writeFileSync(join(dir,f.name),f.text,{flag:'wx'});
    const execute=(input,log)=>{
        const args=['-log',log,'-in',input];
        const proc=spawnSync(inWSL?'wsl.exe':exe,inWSL?['--cd',dir,'-e','env','OMP_NUM_THREADS=1','lmp-latest',...args]:args,
            {cwd:dir,windowsHide:true,env:{...process.env,OMP_NUM_THREADS:'1'},encoding:'utf8',timeout:60000});
        writeFileSync(join(dir,input+'.txt'),(proc.stdout||'')+'\n'+(proc.stderr||''),{flag:'wx'});
        assert.equal(proc.status,0,proc.error?.message||dir+'\n'+proc.stdout?.slice(-600)+'\n'+proc.stderr?.slice(-220));
        assert.match(proc.stdout,/^LAMMPS \(/m);
        assert.doesNotMatch(proc.stdout,/ERROR:|[Mm]ultiple time int|time integrated more than once|[Ll]ost atoms|not for group all|expects unit cell deformation|comes before fix ave\/chunk/);
        const {segments}=parseLammpsThermo(read(log));
        assert.ok(segments.length);
        for(const segment of segments)for(const r of segment.rows)assert.ok(r.values.every(Number.isFinite));
        return segments;
    };
    const segments=execute('in.workbench','log.lammps');
    const s=plan.outputSchedule.workflow;
    assert.equal(segments.length,stages.length);
    assert.equal(segments.at(-1).rows.at(-1).step,s.steps);
    for(const file of s.outputs)assert.ok(statSync(join(dir,file)).size>0,file);
    function resume(index){
        // Retain the previous results in this run's new, isolated QA folder.
        const archive=mkdtempSync(join(dir,'before-resume-'));
        for(const file of s.stages.slice(index+1).flatMap(stage=>stage.outputs))
            renameSync(join(dir,file),join(archive,file));
        const stage=s.stages[index],r=execute(stage.resume,'log.after-'+stage.prefix.split('-')[0]);
        assert.equal(r.length,stages.length-index-1);
        assert.equal(r[0].rows.at(0).step,stage.end);
        assert.equal(r.at(-1).rows.at(-1).step,s.steps);
        return r;
    }
    const rows=file=>read(file+'.dat').split(/\r?\n/).filter(s=>s.trim()&&!s.startsWith('#')).map(line=>{
        const data=line.trim().split(/\s+/).map(Number);
        assert.ok(data.every(Number.isFinite),line);
        return data;
    });
    const dump=file=>parseLammps(read(file+'.lammpstrj'),'lammps-dump');
    return {rows,dump,read,segments,resume};
}
test('Engine round-trip: final frames preserve the global dump grid on main and resume',{skip},()=>{
    const q=native('dump-final',[
        md('nvt',{steps:5,dump:2,checkpoint:true}),
        md('nve',{steps:4,dump:2,dumpLast:true}),
        md('nve',{steps:1,dump:100,dumpLast:true}),
        md('nve',{steps:6,dump:4,dumpLast:true}),
        md('nve',{steps:2,dump:0,dumpLast:true,dumpForce:false,dumpVelocity:false})
    ]);
    function frames(file,steps){
        const dump=q.dump(file);
        assert.equal(dump.count,steps.length,file);
        const records=steps.map((step,i)=>{
            const f=dump.getFrame(i);
            assert.equal(f.step,step,file);
            assert.equal(f.atoms.length,256);
            assert.ok(f.atoms.every(a=>a.velocity.every(Number.isFinite)));
            return f.atoms.flatMap(a=>[a.id,...a.position,...a.velocity]);
        });
        return records;
    }
    frames('s01-nvt',[0,2,4]);
    const later=()=>[frames('s02-nve',[5,6,8,9]),frames('s03-nve',[9,10]),frames('s04-nve',[10,12,16])];
    const main=later();
    assert.deepEqual(main[0].at(-1),main[1][0]);
    assert.deepEqual(main[1].at(-1),main[2][0]);
    assert.equal(q.segments.at(-1).rows.at(-1).step,18);
    q.resume(0);
    const resumed=later().flat(2);
    main.flat(2).forEach((v,i)=>near(v,resumed[i],1e-9));
});

for(const [axis,plane] of [['x','xy'],['y','yz'],['z','xz']]){
    test('Engine round-trip: '+axis+' load, '+plane+' shear and restart',{skip},()=>{
        const q=native('mechanics-'+axis,[md('nvt'),md('deform',{axis,lateral:true,dumpStress:true,checkpoint:true}),
            md('shear',{plane,checkpoint:true}),md('shear',{plane,strain:-5})]);
        for(const [file,expected,segment,component] of [['s02-deform-loadcurve',.05,1,'p'+axis+axis],['s03-shear-shearcurve',.05,2,'p'+plane],['s04-shear-shearcurve',-.05,3,'p'+plane]]){
            const rows=q.rows(file),log=q.segments[segment];
            assert.equal(rows.length,11);near(rows[0][1],0);near(rows.at(-1)[1],expected);
            const col=log.columns.findIndex(c=>c.key===component);assert.ok(col>0);
            near(rows.at(-1)[2],-log.rows.at(-1).values[col],1e-5);
        }
        const d=q.dump('s02-deform'),n='xyz'.indexOf(axis);
        near(d.getFrame(d.count-1).cell[n][n]/d.getFrame(0).cell[n][n],1.05);
        q.resume(1);q.resume(2);
        near(q.rows('s04-shear-shearcurve').at(-1)[1],-.05);
    });
}
test('Engine round-trip: an explicit redraw repairs NPH starting from an all-zero velocity frame',{skip},()=>{
    const frame=fcc();
    for(const atom of frame.atoms)atom.velocity=[0,0,0];
    const w={...newWorkflow('lj'),velocity:'keep',initialTemp:.72,
        stages:[makeStage('run0','lj'),md('nph',{checkpoint:true}),md('nve')]};
    const e=fail('zeroNphVelocity',()=>build(frame,{units:'lj',workflow:w}));
    const {stages,...settings}=repairedWorkflow(w,e.issues.find(issue=>issue.code==='zeroNphVelocity'));
    assert.equal(w.velocity,'keep');
    const q=native('nph-draw',stages,{...settings,frame});
    const temp=segment=>segment.rows[0].values[segment.columns.findIndex(c=>c.key==='temp')];
    near(temp(q.segments[0]),0);
    near(temp(q.segments[1]),w.initialTemp,1e-5);
    assert.ok(temp(q.segments[2])>0);
    near(temp(q.resume(1)[0]),temp(q.segments[2]),1e-5);
    assert.ok(frame.atoms.every(a=>a.velocity.every(v=>v===0)));
});
test('Engine round-trip: heat flux, block averages, relaxed cell and measured displacements',{skip},()=>{
    const q=native('transport',[md('minimize',{boxRelax:true,snapshot:true}),md('nvt',{checkpoint:true}),
        md('nve',{msd:true,vacf:true,rdf:true,rdfPartial:true,averages:true,block:5,heat:true,heatEvery:2,heatLagCount:4,
            heatFrequency:10,dumpStress:true,dumpEnergy:true,dumpCoord:true,dumpCentro:true})]);
    const dump=q.dump('s03-nve'),start=dump.getFrame(0),end=dump.getFrame(dump.count-1);
    const msd=end.atoms.reduce((sum,a,i)=>sum+a.unwrappedPosition.reduce((r,x,j)=>r+(x-start.atoms[i].unwrappedPosition[j])**2,0),0)/end.atoms.length;
    near(q.rows('s03-nve-msd').at(-1)[4],msd);
    const temp=q.segments[2].rows.slice(-5).map(row=>row.values[3]);
    near(q.rows('s03-nve-averages').at(-1)[1],temp.reduce((a,b)=>a+b)/5);
    assert.equal(q.rows('s03-nve-heat-flux').length,11);
    assert.equal(q.rows('s03-nve-heat-correlation').at(-1)[1],6);
    assert.ok(q.rows('s03-nve-heat-correlation').at(-1)[2]>0);
    assert.equal(q.rows('s03-nve-rdf')[0][1],100);
    assert.equal(q.dump('s01-minimize').getFrame(0).atoms.length,256);
    q.resume(1);
    near(q.rows('s03-nve-msd').at(-1)[4],msd);
});
test('Diffusion round-trip: compare unwrapped MSD, velocities, RDF and coordination at matching radii',{skip},async()=>{
    const q=native('diffusion',[md('nvt',{steps:200,checkpoint:true}),
        md('nve',{steps:200,sample:20,dump:20,coords:'unwrapped',msd:true,vacf:true,rdf:true})]);
    const run='s02-nve',dump=q.dump(run),start=dump.getFrame(0);
    const settings={start:0,end:dump.count-1};
    const msd=await computeMsd(dump,{...settings,dt:.001,stepsPerFrame:20,coordinates:'auto',timeBasis:'steps',
        groups:['all'],directions:['total'],elements:[],ids:[]});
    const bins=100,range=2.5,cutoff=1.5;
    const rdf=await computeRdf(dump,{...settings,stride:1,bins,range,cutoff,mode:'bulk',basis:'type',pairs:[['1','1']]});
    const m=q.rows(run+'-msd'),v=q.rows(run+'-vacf'),g=q.rows(run+'-rdf');
    assert.equal(dump.count,11);
    assert.equal(g.length,dump.count*(bins+1));
    const histogram=Array(bins).fill(0),cumulative=Array(bins).fill(0);
    for(let i=0;i<dump.count;i++){
        const f=dump.getFrame(i),off=i*(bins+1);
        assert.equal(f.step,m[i][0]);assert.equal(f.step,v[i][0]);
        assert.deepEqual(g[off],[f.step,bins]);
        near(msd.channels[0].values[i],m[i][4],1e-11);
        let dot=0;
        for(let j=0;j<f.atoms.length;j++){
            const a=f.atoms[j],ref=start.atoms[j];
            assert.equal(a.id,ref.id);
            for(let k=0;k<3;k++)dot+=a.velocity[k]*ref.velocity[k];
        }
        near(dot/f.atoms.length,v[i][4],1e-11);
        for(let k=0;k<bins;k++){
            const [index,r,value,count]=g[off+1+k];
            assert.equal(index,k+1);near(r,rdf.radii[k]);
            histogram[k]+=value/dump.count;
            cumulative[k]+=count/dump.count;
        }
    }
    // LAMMPS writes g(r) at the bin center but accumulates neighbors to the upper edge.
    // Workbench counts to each exact radius. Compare common edges away from ties.
    const {values,integral}=rdf.series[0];
    for(let k=0;k<bins;k++)near(values[k],histogram[k],5e-5);
    for(const r of [cutoff,range]){
        const index=rdf.coordinationRadii.indexOf(r);
        assert.ok(index>=0);
        near(integral[index],cumulative[Math.round(bins*r/range)-1],5e-5);
    }
    const original=['.lammpstrj','-msd.dat','-vacf.dat','-rdf.dat'].map(suffix=>[run+suffix,q.read(run+suffix)]);
    q.resume(0);
    for(const [file,bytes] of original)assert.ok(q.read(file)===bytes,file+' changed after same-engine restart');
});
test('Engine round-trip: cold and hot slab occupancy, dynamic profiles and restart',{skip},()=>{
    const q=native('gradient',[md('nvt',{checkpoint:true}),md('gradient',{axis:'z',profileAxis:'z'})]);
    const baths=q.rows('s02-gradient-baths');
    assert.deepEqual(baths[0].slice(3,5),[64,64]);
    assert.ok(baths.at(-1).slice(-2).every(x=>x!==0));
    const bins=q.rows('s02-gradient-profile');
    assert.equal(bins[0][1],16);assert.equal(bins[0][2],256);
    assert.equal(bins.slice(1,17).reduce((s,row)=>s+row[2],0),256);
    q.resume(0);
});
test('Engine round-trip: clamped atoms, mobile temperature, constrained bonds and restart',{skip},()=>{
    const q=native('clamps',[md('nvt',{checkpoint:true}),md('nve',{averages:true})],{freeze:true,target:'layer'});
    const stream=q.dump('s02-nve');
    const first=stream.getFrame(0),last=stream.getFrame(stream.count-1);
    let clamped=0;
    for(const [i,a] of first.atoms.entries())if(a.position[2]<1.32){
        clamped++;
        assert.deepEqual(a.position,last.atoms[i].position);
        assert.deepEqual(last.atoms[i].velocity,[0,0,0]);
    }
    assert.equal(clamped,64);
    const temp=q.segments[1].rows.at(-1).values;
    near(temp.at(-1),temp[3]*255/191,1e-6);
    q.resume(0);
    const r=native('shake',[md('nvt',{shake:true,shakeTolerance:1e-8,checkpoint:true}),md('nve',{shake:true,shakeTolerance:1e-8})],
        {frame:bonded(),settings:{bond:'harmonic',packages:'MOLECULE RIGID'}});
    r.resume(0);
    const pairs=r.dump('s02-nve');
    for(let i=1;i<pairs.count;i++){
        const [a,b]=pairs.getFrame(i).atoms;
        near(Math.hypot(...a.position.map((x,j)=>x-b.position[j])),1,1e-6);
    }
});

test('Two groups are checked for overlap by exported ID, across different selectors',()=>{
    const f=sample();
    f.atoms[0].element='Al';f.atoms[0].mass=26.98;
    const force=one('nvt',{pull:true,force:.3,restrain:true});
    const options={target:'selection',freeze:true,loadTarget:'layer',loadLower:0,loadUpper:.2};
    const e=fail('groupOverlap',()=>run(flow([force],options),{selectedIndices:[1,0]},f));
    assert.match(e.en,/2 atoms/);
    const p=run(flow([force],options),{selectedIndices:[3,4]},f);
    assert.match(p.script,/group wbLoad id 3 6\n/);
    assert.match(p.script,/wbLoad spring\/self/);
    assert.match(p.script,/wbLoad addforce/);
    assert.equal(p.outputSchedule.workflow.loadSize,2);
    fail('targetType',()=>run(flow([force],{...options,loadTarget:'types',loadTypes:'0'}),{selectedIndices:[0]},f));
    fail('groupOverlap',()=>run(flow([force],{...options,loadTarget:'types',loadTypes:'1'}),{selectedIndices:[0]},f));
    const unused=run(flow(['nve'],options),{selectedIndices:[1,0]},f);
    assert.doesNotMatch(unused.script,/wbLoad/);
});
test('Engine round-trip: loaded and fixed layers keep their members across a checkpoint',{skip},()=>{
    const q=native('two',[md('nvt',{pull:true,force:.01,checkpoint:true}),md('nve',{pull:true,force:.02})],
        {target:'layer',freeze:true,loadTarget:'layer',loadLower:.8,loadUpper:1});
    const points=q.rows('s02-nve-pullcurve');
    assert.ok(points.length>=10);
    const stream=q.dump('s02-nve'),f=stream.getFrame(stream.count-1);
    const ids=fcc().atoms.map((a,i)=>a.position[2]>=fcc().cell[2][2]*.8?a.id??i+1:0).filter(Boolean);
    const group=f.atoms.filter(a=>ids.includes(+a.id));
    assert.ok(ids.length>0);assert.equal(group.length,ids.length);
    near(points.at(-1)[1],group.reduce((v,a)=>v+a.position[2],0)/ids.length,1e-5);
    near(points.at(-1)[2],group.reduce((v,a)=>v+a.force[2]-.02,0),1e-4);
    q.resume(0);
});

test('Cyclic loads reject invalid amplitudes and undersampling',()=>{
    for(const strain of [0,-3,100,101])fail('amplitude',()=>run(flow([one('cycle',{strain})])));
    fail('cycleSteps',()=>run(flow([one('cycle',{cycles:200})])));
    fail('cycleSample',()=>run(flow([one('cycle',{cycles:60,sample:100})])));
});
test('Engine round-trip: full strain history and restarted cycle use the actual initial length',{skip},()=>{
    const q=native('cyclic',[md('npt',{checkpoint:true}),md('cycle',{steps:40,cycles:2,axis:'y',strain:2})]);
    const check=()=>{
        const rows=q.rows('s02-cycle-loadcurve');
        assert.equal(rows.length,21);
        for(const [step,eps] of rows)near(eps,.02*Math.sin(Math.PI*(step-20)/10),1e-8);
    };
    check();q.resume(0);check();
});

const listing=[
    'Large-scale Atomic/Molecular Massively Parallel Simulator - 30 Sep 2026 - Update 2','Path: PRIVATE_PROFILE_SENTINEL',
    'sizeof(imageint): 32-bit','Installed packages:','','MOLECULE','PLUGIN RIGID','','Lists of individual styles included in this LAMMPS executable',
    '* Atom styles:','atomic full','* Pair styles:','lj/cut deepmd*','* Fix styles:','nvt nve npt','* Compute styles:','temp pressure',
    '* Dump styles:','custom','* Command styles','run',''
].join('\r\n');
test('Build listing checks the generated commands, not similarly named packages or paths',()=>{
    const buildProfile=parseBuildHelp(listing);
    assert.deepEqual([buildProfile.version,buildProfile.packages,buildProfile.imageBits],['30Sep2026 Update 2','MOLECULE PLUGIN RIGID',32]);
    assert.ok(buildProfile.styles.get('Pair').has('deepmd'));
    const legacy=listing.replace('30 Sep 2026 - Update 2','22 Jul 2025 - Update 4')
        .replace('Lists of individual styles','List of individual style options')
        .replace('* Fix styles:','* Fix styles');
    assert.deepEqual(parseBuildHelp(legacy),{...buildProfile,version:'22Jul2025 Update 4'});
    assert.equal(parseBuildHelp(legacy.replace('22 Jul 2025 - Update 4','2 Aug 2023')).version,'2Aug2023');
    fail('buildHelp',()=>parseBuildHelp(legacy.replace('style options','arbitrary text')));
    const p=run(flow(['nvt']),{buildProfile});
    assert.ok(p.checkedStyles.includes('fix nvt'));
    assert.doesNotMatch(JSON.stringify(p),/PRIVATE_PROFILE_SENTINEL/);
    assert.match(fail('missingStyle',()=>run(flow([one('nvt',{rdf:true})]),{buildProfile})).en,/compute rdf, fix ave\/time/);
    assert.match(fail('missingStyle',()=>run(flow([one('nvt',{rdf:true})]),{buildProfile})).en,/compute rdf/);
    fail('missingStyle',()=>build(sample(),{job:'nve',buildProfile:parseBuildHelp(listing.replace('nve','nve/omp'))}));
    fail('buildHelp',()=>parseBuildHelp(listing+listing));
    fail('buildHelp',()=>parseBuildHelp(listing.split('* Command')[0]));
    fail('buildHelp',()=>parseBuildHelp(listing.replace('MOLECULE','MOLECULE\nshell pwd')));
    const f=sample();
    f.atoms.forEach(a=>a.imageFlags=[0,0,512]);
    fail('buildImages',()=>run(flow(['nve']),{buildProfile},f));
});

test('Hybrid interface partitions a pair once, checks both substyles and restores coefficients',()=>{
    const f=sample();f.atoms[1].element='Ar';f.atoms[1].mass=39.95;
    const w=flow([one('nvt',{checkpoint:true}),'nve']);
    const c={pair:'hybrid',potential:'Si.sw',solidStyle:'sw',elements:'Si Ar',hybridTypes:'1',
        hybridPairs:'2 2 0.02 3.1\n2 1 0.01 3',hybridReady:true,cutoff:6};
    const p=run(w,c,f);
    for(const file of p.files.filter(f=>f.name.startsWith('in.'))){
        assert.match(file.text,/pair_style hybrid sw lj\/cut 6/);
        assert.match(file.text,/pair_coeff \* \* sw Si.sw Si NULL\npair_coeff 1 2 lj\/cut 0.01 3\npair_coeff 2 2 lj\/cut 0.02 3.1/);
        assert.doesNotMatch(file.text,/pair_coeff 1 1|pair_modify mix/);
    }
    assert.deepEqual(p.external,['Si.sw']);
    assert.deepEqual(p.requiredPackages,['MANYBODY']);
    for(const [code,patch] of [
        ['hybridShape',{hybridPairs:'1 3 .2 3'}],['hybridDuplicate',{hybridPairs:c.hybridPairs+'\n1 2 1 1'}],
        ['hybridOverlap',{hybridPairs:'1 1 .1 1'}],['hybridTypes',{hybridTypes:'1 2'}],['hybridTypes',{hybridTypes:'1 1'}],
        ['hybridValue',{hybridPairs:'1 2 NaN 1'}],['hybridMissing',{hybridPairs:'1 2 1 1'}],['hybridReady',{hybridReady:false}],
        ['potentialUnits',{units:'real'}],['invalidOption',{solidStyle:'tersoff; run 10'}],['mapping',{elements:'Si NULL'}]
    ])fail(code,()=>run(w,{...c,...patch},f));
    const profile=parseBuildHelp(listing.replace('MOLECULE','MOLECULE MANYBODY').replace('lj/cut deepmd*','hybrid lj/cut'));
    assert.match(fail('missingStyle',()=>run(w,{...c,buildProfile:profile},f)).en,/pair_style sw/);
    profile.styles.get('Pair').add('sw');
    const hybrid=run(w,{...c,buildProfile:profile},f);
    for(const k of ['hybrid','sw','lj/cut'])assert.ok(hybrid.checkedStyles.includes('pair_style '+k));
    f.atoms[3].element='Al';f.atoms[3].mass=26.98;
    const alloy=run(w,{...c,solidStyle:'eam/alloy',elements:'Si Ar Al',potential:'trial.alloy',hybridTypes:'3 1',
        hybridPairs:c.hybridPairs+'\n2 3 1 2'},f);
    assert.match(alloy.script,/pair_coeff \* \* eam\/alloy trial.alloy Si NULL Al/);
    assert.doesNotMatch(alloy.script,/pair_coeff 1 3/);
    assert.match(alloy.script,/mass 2 39.95/);
});

test('Indenter constraints check travel, boundaries, diameter, drives and turnaround',()=>{
    const free={boundary:'p p f'};
    const tip=extra=>one('nve',{indent:true,...extra});
    fail('tipBoundary',()=>run(flow([tip()])));
    fail('tipRadius',()=>run(flow([tip({tipRadius:8})]),free));
    fail('tipDepth',()=>run(flow([tip({tipDepth:16})]),free));
    fail('tipStage',()=>run(flow([tip({wall:true})]),free));
    fail('tipReversal',()=>run(flow([tip({steps:99})]),free));
});
test('Engine round-trip: spherical tool loads and retracts, contact disappears at both ends',{skip},()=>{
    const frame=fcc();frame.pbc[2]=false;
    const q=native('indent',[md('nve',{checkpoint:true}),md('nve',{indent:true,tipRadius:1.5,tipDepth:1,tipK:5,retract:true})],
        {frame,target:'layer',freeze:true,settings:{boundary:'p p f'}});
    const check=()=>{
        const rows=q.rows('s02-nve-indentation');
        assert.equal(rows.length,11);
        for(const [step,travel,force,energy] of rows){
            near(travel,1-Math.abs(step-30)/10);
            if(step===30){assert.ok(force>0);assert.ok(energy>0);}
            if(step===20||step===40){near(force,0);near(energy,0);}
        }
    };
    check();q.resume(0);check();
});

test('SLLOD separates stream-corrected stress from solid shear and offers reversible corrections',()=>{
    const bad=flow([one('flow',{plane:'yz',msd:true,momentum:true,averages:true}),'nve']);
    const e=fail('flowLast',()=>run(bad));
    const reordered=repairedWorkflow(bad,e.issues[0]);
    assert.equal(bad.stages[0].kind,'flow');
    const conflict=fail('flowBias',()=>run(reordered));
    const p=run(repairedWorkflow(reordered,conflict.issues[0]));
    assert.match(p.script,/nvt\/sllod temp/);
    const legacy=run(flow(['flow']),{version:'22Jul2025 Update 4'});
    assert.match(legacy.script,/deform 1 xy erate .* remap v /);
    assert.ok(legacy.warnings.some(w=>w.code==='legacyFlow'));
    assert.match(run(flow(['flow']),{version:'11Feb2026'}).script,/deform 0 xy/);
    assert.match(p.script,/deform 0 yz erate .* remap v /);
    assert.match(p.script,/equal -c_\w+pflow\[6\]/);
    assert.doesNotMatch(p.script,/remap x| msd | momentum |averages\.dat/);
    assert.equal(p.warnings.find(w=>w.code==='velocityAxis').repair.values.profileAxis,'z');
    fail('flowHistory',()=>run(flow(['shear','flow'])));
    fail('shearBoundary',()=>run(flow(['flow']),{boundary:'p p f'}));
});
test('Type swaps require constant T, populated atomic types and an MC build',()=>{
    const f=sample(),w=flow([one('nvt',{swap:true})]);
    fail('swapTypes',()=>run(w));
    f.atoms[0].element='Al';f.atoms[0].mass=26.98;
    const check=opts=>run(flow([one('nvt',{swap:true,...opts})]),{packages:'MC'},f);
    fail('swapRamp',()=>check({t1:600}));
    fail('swapTypes',()=>check({swapJ:1}));
    fail('swapSpan',()=>check({swapEvery:1001}));
    fail('swapTransport',()=>check({vacf:true}));
    fail('swapStage',()=>run(flow([one('nve',{swap:true})]),{packages:'MC'},f));
    fail('missingPackage',()=>run(w,{packages:'KSPACE'},f));
    const p=check({swapEvery:2});
    assert.deepEqual(p.requiredPackages,['MC']);
    assert.match(p.script,/atom\/swap 2 2 \d+ 300 ke yes semi-grand no types 1 2/);
});
for(const plane of ['xy','xz','yz']){
    test('Engine round-trip: SLLOD '+plane+' thermal temperature, tilt and velocity profiles',{skip},()=>{
        const q=native('flow-'+plane,[md('nvt',{checkpoint:true}),md('flow',{plane,strain:-2,profileAxis:plane[1]})]);
        const check=()=>{
            const rows=q.rows('s02-flow-flowcurve');
            assert.equal(rows.length,11);
            for(const [step,strain,T] of rows){near(strain,-.02*(step-20)/20);assert.ok(T>0);}
            const bins=q.rows('s02-flow-profile').filter(a=>a.length===9);
            assert.equal(bins.length,11*16);
            assert.equal(bins.slice(-16).reduce((n,r)=>n+r[2],0),256);
            const d=q.dump('s02-flow'),a='xyz'.indexOf(plane[0]),b='xyz'.indexOf(plane[1]);
            const {cell}=d.getFrame(d.count-1);
            near(cell[b][a]/cell[b][b],-.02);
        };
        check();q.resume(0);check();
    });
}
test('Engine round-trip: MC swaps conserve composition and count accepted identical interactions',{skip},()=>{
    const frame=fcc();
    for(const a of frame.atoms)if(a.id%2)a.element='Ne';
    const q=native('swaps',[md('nvt',{checkpoint:true}),md('nvt',{swap:true,swapEvery:4,swapAttempts:2,sample:1})],{frame});
    const check=()=>{
        const rows=q.rows('s02-nvt-swaps');
        assert.equal(rows.length,21);
        const [step,attempts,accepted]=rows.at(-1);
        assert.equal(step,40);assert.equal(attempts,10);assert.equal(accepted,attempts);
        const d=q.dump('s02-nvt');
        const types=i=>d.getFrame(i).atoms.map(a=>a.type);
        assert.notDeepEqual(types(d.count-1),types(0));
        for(let i=0;i<d.count;i++)assert.equal(types(i).filter(x=>Number(x)===2).length,128);
    };
    check();q.resume(0);check();
});

test('Reverse transport combines a fixed-cell integrator, exchanges and synchronized bin profiles',()=>{
    const bad=flow([one('viscosity',{velocityAxis:'z',bins:2,exchangeEvery:4,exchangeCount:4,msd:true})]);
    const e=fail('exchangeBias',()=>run(bad));
    assert.deepEqual(e.issues.map(i=>i.code),['exchangeBias','exchangeAxes','exchangeCount','exchangeSample','exchangeBins']);
    const fixed=planWorkflowRepairs(bad,e.issues).value;
    const p=run(fixed,{packages:'EXTRA-FIX'});
    assert.deepEqual(p.requiredPackages,['EXTRA-FIX']);
    assert.match(findText(p,'in.workbench'),/ all viscosity 4 x z 8 swap 1/);
    assert.equal(bad.stages[0].velocityAxis,'z');
    fail('missingPackage',()=>run(fixed,{packages:'MC'}));
    fail('exchangeLast',()=>run(flow(['thermal','nve'])));
    fail('exchangeCell',()=>run(flow(['thermal']),{boundary:'p p f'}));
    fail('exchangeSpan',()=>run(flow([one('thermal',{exchangeEvery:1001})])));
    fail('exchangeProfile',()=>run(flow([one('thermal',{profile:false})])));
    const heat=run(flow(['thermal']));
    assert.deepEqual(heat.requiredPackages,[]);
    assert.match(findText(heat,'in.workbench'),/ all thermal\/conductivity 10 z 8 swap 1/);
});
for(const k of ['thermal','viscosity']){
    test('Engine round-trip: '+k+' cumulative transfer and density profiles after a checkpoint',{skip},()=>{
        const q=native('rnemd-'+k,[md('nvt',{checkpoint:true}),md(k,{exchangeEvery:2,profileAxis:'z',velocityAxis:'x',bins:8})]);
        const prefix='s02-'+k;
        const check=()=>{
            const rows=q.rows(prefix+'-transfer');
            assert.notEqual(rows.at(-1)[1],0);
            assert.equal(rows.at(-1)[0],40);
            near(rows.at(-1)[2],6.6**2);
            const profile=q.rows(prefix+'-profile');
            assert.equal(profile[0][1],8);
            assert.equal(profile[1].length,k==='viscosity'?9:6);
            assert.equal(profile.slice(1,9).reduce((n,row)=>n+row[2],0),256);
        };
        check();
        // At the first exchange the binned temperatures still match unforced
        // motion. Transfer on that step already includes the exchange.
        const reference=native('pre-swap-'+k,[md('nvt'),md('nve',{profile:true,bins:8,profileAxis:'z'})]);
        assert.notEqual(q.rows(prefix+'-transfer')[1][1],0);
        const undriven=reference.rows('s02-nve-profile').slice(10,18);
        assert.equal(undriven.length,8);
        assert.deepEqual(q.rows(prefix+'-profile').slice(10,18).map(row=>row.slice(0,6)),undriven);
        q.resume(0);check();
    });
}

test('An independent NVE observation preserves a bath or an exchange stage without changing the original recipe',()=>{
    const heat=flow([one('npt',{heat:true,steps:50,dump:0,checkpoint:true,dt:.002}),'nvt']);
    const snapshot=structuredClone(heat);
    const e=fail('heatConflict',()=>run(heat));
    const split=e.issues[0].alternative;
    assert.deepEqual(split.clear,{heat:false});
    assert.equal(split.index,1);
    assert.equal(split.insert.steps,150);
    const proposal=repairedWorkflow(heat,{stage:0,repair:split});
    assert.deepEqual(heat,snapshot);
    assert.deepEqual(proposal.stages.map(s=>s.kind),['npt','nve','nvt']);
    assert.deepEqual(proposal.stages[0],{...heat.stages[0],heat:false});
    const p=run(proposal);
    assert.equal((p.script.match(/^velocity .*create/gm)||[]).length,1);
    assert.match(p.script,/timestep 0\.002\nfix wb_s02int all nve/);
    assert.match(p.script,/s02-nve-heat-correlation\.dat/);
    assert.match(findText(p,'in.after-s01'),/jump in.workbench wb_s02/);
    assert.deepEqual(decodeWorkflow(findText(p,'workflow.json'),'metal'),proposal);
    for(const kind of ['thermal','viscosity','flow']){
        const source=flow(['nvt',one(kind,{vacf:true,msd:true,msdCom:true,sample:20})]);
        const err=fail(kind==='flow'?'flowBias':'exchangeBias',()=>run(source));
        const alt=err.issues[0].alternative;
        assert.equal(alt.index,1);
        const fixed=repairedWorkflow(source,{stage:1,repair:alt});
        const plan=run(fixed);
        assert.deepEqual(fixed.stages.map(s=>s.kind),['nvt','nve',kind]);
        assert.match(plan.script,/compute wb_s02msd all msd com yes/);
        assert.match(plan.script,/wb_s02vacf all ave\/time 20 1 20/);
        assert.doesNotMatch(plan.script,/wb_s03(?:vacf|msd)/);
    }
    const f=sample();f.atoms[0].element='Al';f.atoms[0].mass=26.98;
    const source=flow([one('nvt',{swap:true,msd:true,vacf:true,heat:true})]);
    const err=fail('swapTransport',()=>run(source,{packages:'MC'},f));
    const fix=err.issues[0].alternative;
    assert.deepEqual(fix.clear,{msd:false,vacf:false,heat:false});
    const plan=run(repairedWorkflow(source,{stage:0,repair:fix}),{packages:'MC'},f);
    assert.match(plan.script,/fix wb_s01swap all atom\/swap/);
    assert.match(plan.script,/compute wb_s02heat all heat\/flux/);
    assert.match(plan.script,/compute wb_s02vacf all vacf/);
});
test('No split proposed when the new sequence still conflicts or exceeds a planning limit',()=>{
    const s=one('nvt',{heat:true});
    for(const w of [flow([s,...Array(stageLimit-1).fill('nve')]),flow([s],{freeze:true,target:'types',types:'1'}),flow([one('nvt',{heat:true,steps:1300000000})]),flow([s,'shear','flow']),flow([one('nvt',{heat:true,heatFrequency:1})])]){
        assert.throws(()=>run(w),e=>e.issues.some(i=>i.code==='heatConflict')&&e.issues.every(i=>!i.alternative));
    }
    assert.equal(fail('heatConflict',()=>run(flow([s]),{boundary:'p p f'})).alternative,undefined);
    assert.equal(fail('heatConflict',()=>run(flow([s]),coefficients)).alternative,undefined);
});
test('Engine round-trip: repaired equilibrium sampling uses a new origin and a complete ACF window',{skip},()=>{
    const w=flow([md('nvt',{checkpoint:true,heat:true,steps:13,heatEvery:2,heatLagCount:5,heatFrequency:10})]);
    const error=fail('heatConflict',()=>build(fcc(),{workflow:w,units:'lj'}));
    const fixed=repairedWorkflow(w,{stage:0,repair:error.alternative});
    const q=native('repair-split',fixed.stages);
    const check=()=>{
        const rows=q.rows('s02-nve-heat-correlation');
        assert.ok(rows.some(r=>r[0]===5&&r[1]===8&&r[2]>0));
        assert.equal(q.rows('s02-nve-heat-flux')[0][0],14);
    };
    check();q.resume(0);check();
});

test('Pressure ACF uses global off-diagonals, absolute windows and independent units',()=>{
    const nve=one('nve',{stressAcf:true,stressEvery:2,stressLagCount:5,stressFrequency:10});
    const w=flow([one('nvt',{steps:13,dump:0}),{...nve,steps:16,dump:0}]);
    const blocked=fail('stressWindow',()=>run(w));
    assert.equal(blocked.repair.values.steps,17);
    for(const units of ['metal','real','lj']){
        const job=run(repairedWorkflow(w,blocked),{units},sample('Si',units));
        assert.match(job.script,/all ave\/correlate 2 5 10 v_wb_s02pxy v_wb_s02pxz v_wb_s02pyz type auto ave one/);
        assert.match(job.script,/variable wb_s02pxy equal pxy/);
        const corr=job.outputSchedule.workflow.stages[1].stressCorrelation;
        assert.equal(corr.unit,({metal:'bar',real:'atm',lj:'ε/σ³'})[units]);
        assert.equal(corr.lag,.008);assert.equal(corr.first,30);
    }
    fail('stressLags',()=>run(flow([{...nve,stressLagCount:4097}])));
    fail('stressConflict',()=>run(flow([nve]),{boundary:'p p f'}));
    assert.equal(fail('stressConflict',()=>run(flow([one('nvt',{stressAcf:true})]),{boundary:'p p f'})).alternative,undefined);
    const bad=flow([{...nve,stressFrequency:9}]);
    const fixed=repairedWorkflow(bad,fail('stressCadence',()=>run(bad)));
    assert.equal(fixed.stages[0].stressFrequency,10);run(fixed);
    const both=flow([one('nvt',{heat:true,stressAcf:true,steps:13,dump:0})]);
    const repair=fail('heatConflict',()=>run(both)).alternative;
    const combined=run(repairedWorkflow(both,{stage:0,repair}));
    assert.deepEqual(repair.labels,['J·J','P·P']);
    assert.match(combined.script,/s02-nve-pressure-correlation/);
    assert.match(combined.script,/s02-nve-heat-correlation/);
});

test('Incompatible terminal drives can branch from common preparation only when the result validates',()=>{
    const w=flow(['minimize','nvt','flow','thermal','viscosity']);
    const initial=structuredClone(w),e=fail('flowLast',()=>run(w));
    assert.equal(e.repair,null);
    assert.deepEqual(e.related,[2,3,4]);assert.equal(e.choices.length,3);
    for(const choice of e.choices){
        const draft=repairedWorkflow(w,{...e,repair:choice});
        assert.deepEqual(draft.stages,[...initial.stages.slice(0,2),initial.stages[choice.keepTerminal]]);
        assert.equal(choice.omit.length,2);
        run(draft);assert.deepEqual(w,initial);
    }
    const bad=flow(['thermal',one('flow',{strain:0})]);
    assert.deepEqual(fail('exchangeLast',()=>run(bad)).choices.map(x=>x.keepTerminal),[0]);
    assert.equal(fail('flowLast',()=>run(flow(['flow','shear']))).repair,null);
});

test('Engine round-trip: reconstruct each pressure ACF lag from its series before and after restart',{skip},()=>{
    const q=native('pressure-acf',[md('nvt',{checkpoint:true}),
        md('nve',{stressAcf:true,stressEvery:2,stressLagCount:4,stressFrequency:10,
            heat:true,heatEvery:1,heatLagCount:5,heatFrequency:10,dumpStress:true})]);
    const check=log=>{
        const series=q.rows('s02-nve-offdiag-pressure');
        const acf=q.rows('s02-nve-pressure-correlation');
        const block=acf.findIndex(r=>r.length===2&&r[0]===30);
        assert.ok(block>=0);assert.equal(series.length,11);
        const samples=series.filter(r=>r[0]<=30);
        assert.equal(samples.length,6);assert.equal(samples[0][0],20);
        for(const [i,col] of ['pxy','pxz','pyz'].entries()){
            const colIndex=log.columns.findIndex(c=>c.key===col);assert.ok(colIndex>0);
            for(const row of series)near(row[i+1],log.rows.find(r=>r.step===row[0]).values[colIndex],1e-6);
            for(let lag=0;lag<4;lag++){
                const pairs=samples.slice(lag),row=acf[block+lag+1];
                assert.equal(row[1],lag*2);assert.equal(row[2],pairs.length);
                const expected=pairs.reduce((sum,r,n)=>sum+r[i+1]*samples[n][i+1],0)/pairs.length;
                near(row[i+3],expected,Math.max(1e-12,Math.abs(expected)*1e-5));
            }
        }
    };
    check(q.segments[1]);check(q.resume(0)[0]);
});

test('Absolute sampling windows include requested off-grid endpoints at most once',()=>{
    for(let start=0;start<12;start++)for(let end=start;end<18;end++)for(let stride=1;stride<=9;stride++){
        for(const first of [false,true])for(const last of [false,true]){
            const rows=[];
            for(let i=start;i<=end;i++)if(i%stride===0||first&&i===start||last&&i===end)rows.push(i);
            const actual=sampledSteps(start,end,stride,{first,last});
            assert.deepEqual(actual,rows.length?{count:rows.length,first:rows[0],last:rows.at(-1)}:null);
        }
    }
    assert.deepEqual(sampledSteps(1,2147483647,3,{first:true,last:true}),
        {count:715827884,first:1,last:2147483647});
    assert.equal(sampledSteps(0,15,0,{first:true}),null);
});

test('Validated workflow timing separates preparation, shared endpoints and changing dt from the recipe',()=>{
    const w=flow(['minimize',one('nvt',{steps:5,dt:.001,thermo:2,dump:2,checkpoint:true}),
        one('nve',{steps:4,dt:.002,thermo:2,dump:2}),'run0',one('nve',{steps:3,dt:.001,dump:0,thermo:4})]);
    const project=run(w),{stages,duration}=project.outputSchedule.workflow;
    assert.equal(stages[0].timing,undefined);
    assert.deepEqual(stages[1].timing,{startTime:0,endTime:.005,
        thermo:{count:4,first:0,last:5},dump:{count:3,first:0,last:4}});
    assert.equal(stages[1].resume,'in.after-s02');
    assert.equal(stages[2].timing.startTime,.005);
    near(stages[2].timing.endTime,.013,1e-12);
    assert.deepEqual(stages[2].timing.thermo,{count:4,first:5,last:9});
    assert.deepEqual(stages[2].timing.dump,{count:3,first:5,last:8});
    assert.equal(stages[3].timing,undefined);
    assert.equal(stages[4].timing.startTime,stages[2].timing.endTime);
    assert.equal(stages[4].timing.dump,null);
    assert.deepEqual(stages[4].timing.thermo,{count:2,first:9,last:12});
    near(duration,.016,1e-12);
    assert.equal(duration,stages[4].timing.endTime);
    assert.equal((project.script.match(/^dump_modify .* first yes/gm)||[]).length,2);
    assert.deepEqual(decodeWorkflow(findText(project,'workflow.json'),'metal'),w);
    assert.doesNotMatch(findText(project,'workflow.json'),/"timing"/);
    assert.deepEqual(run(decodeWorkflow(findText(project,'workflow.json'),'metal')).files,project.files);
});

test('The optional last frame extends only an off-grid stage, including after restart',()=>{
    for(const units of ['metal','real','lj']){
        const stages=[{kind:'nvt',steps:5,dump:2,checkpoint:true},{kind:'nve',steps:4,dump:2,dumpVelocity:true}]
            .map(o=>({...makeStage(o.kind,units),...o}));
        const w={...newWorkflow(units),stages},compile=()=>run(w,{units},sample('Si',units));
        const before=compile(),legacy=findText(before,'workflow.json');
        assert.doesNotMatch(legacy,/dumpLast/);
        assert.equal(decodeWorkflow(legacy,units).stages[1].dumpLast,false);
        stages[1].dumpLast=true;
        const p=compile(),[first,last]=p.outputSchedule.workflow.stages;
        assert.deepEqual(first.timing.dump,{count:3,first:0,last:4});
        assert.deepEqual(last.timing.dump,{count:4,first:5,last:9});
        assert.deepEqual(last.timing.thermo,before.outputSchedule.workflow.stages[1].timing.thermo);
        assert.deepEqual(p.outputSchedule.workflow.outputs,before.outputSchedule.workflow.outputs);
        assert.deepEqual(p.script.match(/^run .*/gm),['run 5','run 4']);
        assert.match(p.script,/^dump_modify wb_s02 .* every v_wb_s02nextDump\b/m);
        assert.match(p.script,/^undump wb_s02\nvariable wb_s02nextDump delete$/m);
        assert.doesNotMatch(p.script,/wb_s01nextDump/);
        assert.match(findText(p,'CHECKLIST.txt'),/s02-nve.*step 9.*shorter/);
        assert.deepEqual(findText(p,'in.after-s01'),findText(before,'in.after-s01'));
        assert.deepEqual(decodeWorkflow(findText(p,'workflow.json'),units),w);
        stages[1].dumpLast=false;
        assert.deepEqual(compile().files,before.files);
    }
});

test('Final frame scheduling covers short runs without duplicate frames or other samples',()=>{
    const w=flow([one('nve',{steps:1,dump:100,dumpLast:true})]);
    const stage=()=>run(w).outputSchedule.workflow.stages[0];
    assert.deepEqual(stage().timing.dump,{count:2,first:0,last:1});
    Object.assign(w.stages[0],{msd:true,sample:100});
    fail('sampleShort',stage);
    Object.assign(w.stages[0],{msd:false,steps:100});
    assert.deepEqual(stage().timing.dump,{count:2,first:0,last:100});
    assert.doesNotMatch(run(w).script,/nextDump/);
    w.stages[0].dump=0;
    assert.equal(stage().timing.dump,null);
    assert.doesNotMatch(run(w).script,/nextDump|^dump /m);
    assert.doesNotMatch(findText(run(w),'CHECKLIST.txt'),/shorter/);
    assert.equal(decodeWorkflow(encodeWorkflow(w,'metal'),'metal').stages[0].dumpLast,true);
    assert.throws(()=>decodeWorkflow(encodeWorkflow(w,'metal').replace('"dumpLast": true','"dumpLast": "true"'),'metal'));
    assert.throws(()=>run(flow([one('run0',{dumpLast:true})])));
});

test('Short stages validate output windows against absolute run steps',()=>{
    const prefix=steps=>one('nvt',{steps,dump:0});
    const cases=[
        ['dump and MSD/VACF',steps=>one('nve',{steps,dump:10,msd:true,vacf:true,sample:10}),
            ['dumpShort','sampleShort']],
        ['heat and stress windows',steps=>one('nve',{steps,dump:0,heat:true,heatEvery:2,heatLagCount:2,heatFrequency:10,
            stressAcf:true,stressEvery:2,stressLagCount:2,stressFrequency:10}),['heatWindow','stressWindow']],
        ['thermal exchange',steps=>one('thermal',{steps,dump:0,exchangeEvery:10,sample:10}),['exchangeSpan','sampleShort']],
        ['viscosity exchange',steps=>one('viscosity',{steps,dump:0,exchangeEvery:10,sample:10}),['exchangeSpan','sampleShort']]
    ];
    for(const [label,makeStage,blockedCodes] of cases){
        const accepted=run(flow([prefix(8),makeStage(2)]));
        const stage=accepted.outputSchedule.workflow.stages[1];
        assert.equal(stage.start,8,label);
        assert.equal(stage.end,10,label);
        if(label==='dump and MSD/VACF'){
            assert.deepEqual(stage.timing.dump,{count:2,first:8,last:10});
            assert.deepEqual(stage.timing.samples,{count:1,first:10,last:10});
        }
        for(const [start,end] of [[8,9],[10,12]]){
            const workflow=flow([prefix(start),makeStage(end-start)]);
            assert.throws(()=>run(workflow),error=>blockedCodes.every(code=>error.issues?.some(issue=>issue.code===code)),
                `${label} must reject absolute interval ${start}→${end}`);
        }
    }
    const cyclic=flow([prefix(8),one('cycle',{steps:8,cycles:1,sample:10})]);
    assert.throws(()=>run(cyclic),error=>error.issues?.some(issue=>issue.code==='cycleSample'));

    const reverse=flow([prefix(8),one('thermal',{steps:2,dump:0,exchangeEvery:10,sample:9})]);
    const exchange=fail('exchangeSample',()=>run(reverse));
    assert.equal(exchange.repair.values.sample,10);
    const repaired=run(planWorkflowRepairs(reverse,exchange.issues).value);
    assert.equal(repaired.outputSchedule.workflow.stages[1].end,10);
    assert.equal(repaired.outputSchedule.workflow.stages[1].timing.samples.first,10);
});

test('Aligned boundaries supply one point of an average and heat repairs fit the next window',()=>{
    const prefix=steps=>one('nvt',{steps,dump:0});
    const average=one('nve',{steps:2,dump:0,averages:true,sample:2,block:3});
    const w=flow([prefix(10),average]);
    const issue=fail('averageWindow',()=>run(w));
    assert.deepEqual(issue.repair.values,{block:2});
    const stage=run(repairedWorkflow(w,issue)).outputSchedule.workflow.stages[1];
    assert.deepEqual(stage.timing.averages,{count:1,first:12,last:12});
    const tooEarly=flow([prefix(8),{...average,block:2}]);
    assert.deepEqual(fail('averageWindow',()=>run(tooEarly)).repair.values,{averages:false});
    const heat=flow([prefix(8),one('nve',{steps:1,dump:0,heat:true,heatEvery:2,heatLagCount:2,heatFrequency:10})]);
    const extend=fail('heatWindow',()=>run(heat));
    assert.deepEqual(extend.repair.values,{steps:2});
    assert.equal(run(repairedWorkflow(heat,extend)).outputSchedule.workflow.stages[1].end,10);
    const shifted=flow([prefix(9),{...heat.stages[1],steps:21,stressAcf:true,stressEvery:2,stressLagCount:2,stressFrequency:10}]);
    const runWithBlocks=run(shifted),{timing}=runWithBlocks.outputSchedule.workflow.stages[1];
    for(const field of ['heatWindows','stressWindows'])assert.deepEqual(timing[field],{first:20,last:30,count:2});
    assert.equal(findText(runWithBlocks,'CHECKLIST.txt').match(/First full block at absolute step 20/g).length,2);
    assert.doesNotMatch(findText(runWithBlocks,'workflow.json'),/heatWindows|stressWindows/);
});

test('Temperature jump repair keeps swap temperatures matched and only moves the start of a ramp',()=>{
    const prefix=one('nvt',{t0:300,t1:300,dump:0});
    const frame=sample();frame.atoms[1].element='Al';frame.atoms[1].mass=26.98;
    const swapFlow=flow([prefix,'run0',one('nvt',{t0:500,t1:500,swap:true})]);
    const swapped=run(swapFlow,{},frame);
    const swapJump=swapped.warnings.find(w=>w.code==='temperatureJump');
    assert.deepEqual(swapJump.repair.values,{t0:300,t1:300});
    assert.equal(run(planWorkflowRepairs(swapFlow,[swapJump]).value,{},frame).warnings.some(w=>w.code==='temperatureJump'),false);

    const ramp=flow([prefix,'run0',one('nvt',{t0:500,t1:700})]);
    const rampJump=run(ramp).warnings.find(w=>w.code==='temperatureJump');
    assert.deepEqual(rampJump.repair.values,{t0:300});
    const fixed=run(planWorkflowRepairs(ramp,[rampJump]).value);
    assert.equal(fixed.outputSchedule.workflow.stages[2].t0,300);
    assert.equal(fixed.outputSchedule.workflow.stages[2].t1,700);
    assert.equal(fixed.warnings.some(w=>w.code==='temperatureJump'),false);
});
