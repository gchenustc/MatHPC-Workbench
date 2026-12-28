import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVaspProject,buildVaspControls,vaspVersions} from '../web/structure/vasp-project.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
import {parseXyz} from '../web/structure/md.mjs';
import {vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';
import {vaspGeneratedInventory} from '../web/structure/vasp-project-inventory.mjs';

const cell=[[4,0,0],[1,5,0],[0,0,6]];
const src={units:'angstrom',cell,pbc:[true,true,true],pbcKnown:[true,true,true],velocityUnit:'angstrom/ps',
    origin:[2,5,1],atoms:[
        {element:'Si',position:[2,5,1],velocity:[1,5,0],movable:[false,true,true]},
        {element:'O',position:[3,8,3],velocity:[0,0,0],movable:[false,false,false]},
        {element:'Si',position:[4,9,4],velocity:[0,-1,2]}]};
const md={job:'nve',mdVelocity:'frame'};
const ramp={job:'nvt',mdThermal:'rescale',nsw:4,temperature:300,mdEnd:600,dt:.1};
const staged={...ramp,mdStages:true,mdEquilibrate:3,mdSample:3,mdSampleMode:'nve'};
const make=(c=md,f=src,basis)=>buildVaspProject(f,c,basis);
const file=(p,name)=>p.files.find(f=>f.name===name)?.text;
const tags=incar=>Object.fromEntries(Array.from(incar.matchAll(/^(\w+)\s*=\s*(.+)$/gm),m=>[m[1],m[2].trim()]));
const read=text=>parseVasp(text,'poscar',{readVelocities:true}).getFrame(0);
const expect=(c,f,issue,field)=>assert.throws(()=>make(c,f),e=>e.issue===issue&&e.field===field);
const xyz=units=>parseXyz(['2','Lattice="8 0 0 0 8 0 0 0 8" pbc="T T T" Properties=species:S:1:pos:R:3:velocity:R:3 '+units,
    'Si 2.8 4 4 0 1 0','Si 5.2 4 4 0 -1 0',''].join('\n')).getFrame(0);

test('Thermal initialization remains geometry-only. Explicit velocity rows follow the POSCAR species map.',()=>{
    const original=structuredClone(src);
    for(const job of ['nvt','nve']){
        const p=make({job});
        assert.deepEqual(p.files,make({job,mdVelocity:'temperature'}).files);
        assert.equal(read(p.poscar).velocityUnit,undefined);
        assert.ok(p.warnings.includes('velocity'));
        assert.equal(p.md.velocity,'temperature');
    }
    const p=make(),f=read(p.poscar);
    assert.ok(!p.warnings.includes('velocity'));
    assert.ok(p.warnings.includes('grouped'));
    assert.deepEqual(f.atoms.map(a=>a.element),['Si','Si','O']);
    assert.equal(f.velocityUnit,'angstrom/fs');
    assert.deepEqual(f.atoms.map(a=>a.velocity),[[.001,.005,0],[0,-.001,.002],[0,0,0]]);
    assert.deepEqual(f.atoms[0].position,[0,0,0]);
    assert.deepEqual(f.atoms[0].movable,[false,true,true]);
    assert.match(file(p,'CHECKLIST.txt'),/Cartesian ion velocities.*Å\/fs.*angstrom\/ps/);
    assert.match(file(p,'CHECKLIST.txt'),/1\t1\tSi\n2\t3\tSi\n3\t2\tO/);
    assert.doesNotMatch(file(p,'CHECKLIST.txt'),/No ionic velocities/);
    assert.equal(tags(p.incar).SMASS,'-3');
    assert.deepEqual(src,original);
    expect({...md,job:'static'},src,'mdOnly','job');
    assert.throws(()=>buildVaspControls({...md,mesh:[1,1,1]}),e=>e.subject==='mdVelocity');
});

test('Only explicit, compatible units convert. Direct per step uses the original cell and original POTIM.',()=>{
    const parsed=xyz('velocity_units="Angstrom/ps"');
    assert.deepEqual(read(make(md,parsed).poscar).atoms[0].velocity,[0,.001,0]);
    expect(md,xyz(''),'mdVelocityMissing','mdVelocity');
    for(const style of ['real','metal']){
        const lmp={...parsed,velocityUnit:undefined,lammps:true,sourceUnits:style};
        assert.equal(read(make(md,lmp).poscar).atoms[0].velocity[1],style==='metal'?.001:1);
    }
    for(const fields of [{velocityUnit:''},{velocityUnit:'km/h'},{velocityUnit:'unknown'},{velocityUnit:'Å/\nfs'},
        {velocityUnitSource:'conflict'},{lammps:true,sourceUnits:'real'},
        {lammps:true,sourceUnits:'real',velocityUnit:undefined,lammpsExportUnits:'metal'}])
        expect(md,{...parsed,...fields},'mdVelocityUnit','mdVelocity');
    const input=['Synthetic Direct velocity','2','2 0 0','.5 2.5 0','0 0 -3','Si','2','Direct','0 0 0','.25 .25 .25',
        'Direct','0 .002 0','0 0 .001',''].join('\n');
    const source=read(input),original=structuredClone(source);
    assert.equal(source.velocityUnit,'direct/step');
    for(const mdSourceDt of ['',0,'1/2',NaN,Infinity,[-1]])expect({...md,mdSourceDt},source,'number','mdSourceDt');
    for(const dt of [.1,3]){
        const p=make({...md,mdSourceDt:2,dt},source);
        assert.deepEqual(read(p.poscar).atoms.map(a=>a.velocity),[[.001,.005,0],[0,0,-.003]]);
        assert.match(file(p,'CHECKLIST.txt'),/Direct\/step · POTIM = 2 fs/);
        assert.equal(+tags(p.incar).POTIM,dt);
        assert.ok(p.warnings.includes('handedness'));
    }
    assert.deepEqual(source,original);
});

test('Malformed and fixed-axis velocities are rejected before grouping. A zero vector is not missing.',()=>{
    for(const velocity of [null,undefined,[NaN,0,0],[0,Infinity,0],['1',0,0],[1,2],new Array(3)]){
        const f=structuredClone(src);f.atoms[1].velocity=velocity;
        expect(md,f,'mdVelocityMissing','mdVelocity');
        assert.doesNotThrow(()=>make({job:'nvt'},f));
    }
    // In this oblique cell y velocity alone has a nonzero fractional a component.
    const f=structuredClone(src);f.atoms[0].velocity=[0,5,0];
    assert.throws(()=>make(md,f),e=>e.issue==='mdVelocityFixed'&&e.subject==='1 · a'&&e.field==='mdVelocity');
    const g=structuredClone(src);g.atoms[1].velocity=[0,0,1e-12];
    assert.throws(()=>make(md,g),e=>e.issue==='mdVelocityFixed'&&e.subject==='2 · c');
    for(const a of g.atoms)a.velocity=[0,0,0];
    assert.ok(make(md,g).warnings.includes('mdZeroVelocity'));
    const cart=structuredClone(src);
    cart.atoms[0].movable=[true,false,false];cart.atoms[0].velocity=[1,0,0];
    assert.deepEqual(read(make(md,cart,'cartesian').poscar).atoms[0].movable,[true,false,false]);
});

test('No MD without movable axes. Allow only bounded cancellation from rounded oblique CONTCAR velocities.',()=>{
    const frozen=structuredClone(src);
    for(const atom of frozen.atoms){atom.movable=[false,false,false];atom.velocity=[0,0,0];}
    for(const c of [md,ramp,{job:'nve'},{job:'nvt'}])expect(c,frozen,'mdFrozen','job');
    assert.doesNotThrow(()=>make({job:'static'},frozen));
    // Synthetic Si2, VASP 5.4.4, a fixed and b free. vx - vy/4 ≈ 5e-12 Å/fs.
    const input=['Synthetic Si2','1','8 0 0','2 8 0','0 0 8','Si','2','Selective dynamics','Direct',
        '.225 .5 .5 F T T','.525 .5 .5 F T T','','0.25014953E-03 0.10005981E-02 0.22128525E-10',
        '-0.25014947E-03 -0.10005979E-02 0.16884434E-10',''].join('\n');
    const frame=parseVasp(input,'contcar',{readVelocities:true}).getFrame(0);
    const p=make(md,frame);
    assert.ok(p.warnings.includes('mdVelocityRounded'));
    assert.match(file(p,'CHECKLIST.txt'),/rounding bound/);
    assert.deepEqual(read(p.poscar).atoms.map(a=>a.velocity),frame.atoms.map(a=>a.velocity));
    expect(md,{...frame,velocitySource:'extxyz'},'mdVelocityFixed','mdVelocity');
    const aligned={...frame,cell:[[8,0,0],[0,8,0],[0,0,8]]};
    aligned.atoms[0].velocity[0]=1e-16;
    expect(md,aligned,'mdVelocityFixed','mdVelocity');
    frame.atoms[0].velocity[0]=.25014956e-3;
    expect(md,frame,'mdVelocityFixed','mdVelocity');
    const seeded=make({...md,additional:'ISTART=1'});
    assert.match(vaspOutputGuide(seeded,(_,en)=>en).needs.join(' '),/WAVECAR cannot restore ionic velocities/);
});

test('Rescaling is a separate fixed-cell method. Last scheduled step can differ from NSW.',()=>{
    for(const version of vaspVersions){
        const p=make({...ramp,version,mdInterval:2});
        assert.equal(p.workflow.kind,'rescale');
        assert.deepEqual(p.md.rescale,{interval:2,firstTarget:375,last:3,lastTarget:525});
        assert.ok(p.warnings.includes('mdMissEnd'));
        assert.match(file(p,'CHECKLIST.txt'),/step 3 targets 525 K/);
        assert.equal(tags(p.incar).SMASS,'-1');
        assert.equal(tags(p.incar).NBLOCK,'2');
        assert.equal(tags(p.incar).ISIF,'2');
        assert.equal(tags(p.incar).MDALGO,undefined);
        assert.equal(p.files.length,5);
        assert.ok(p.compatibility.sources.includes('https://vasp.at/wiki/NBLOCK'));
    }
    const down=make({...ramp,temperature:600,mdEnd:300,mdInterval:3});
    assert.deepEqual(down.md.rescale,{interval:3,firstTarget:500,last:1,lastTarget:500});
    assert.ok(down.warnings.includes('mdIncompleteBlock'));
    assert.ok(down.warnings.includes('mdMissEnd'));
    assert.equal(down.md.sampling.steps,3);
    assert.equal(tags(down.incar).NSW,'4');
    assert.equal(make({...ramp,nsw:1}).md.rescale.firstTarget,600);
    for(const nsw of [3,4,7,12,30])for(let interval=1;interval<=nsw;interval++){
        const complete=nsw-nsw%interval;
        const steps=Array.from({length:complete},(_,i)=>i+1).filter(n=>(n-1)%interval===0);
        const {last,lastTarget}=make({...ramp,nsw,mdInterval:interval}).md.rescale;
        assert.equal(last,steps.at(-1));assert.ok(Math.abs(lastTarget-(300+last*300/complete))<1e-8);
    }
    assert.equal(tags(make({job:'nvt',additional:'NBLOCK = 2'}).incar).SMASS,'0');
    assert.equal(tags(make({job:'nvt',additional:'NBLOCK = 2'}).incar).NBLOCK,'2');
});

test('Ramp and manual plan validate independent fields, conflicts and NpT isolation.',()=>{
    for(const key of ['mdEnd','mdInterval','mdEquilibrate','mdSample','temperature','dt','nsw']){
        for(const value of [0,-1,'','1e500',[1]]){
            expect({...staged,[key]:value},src,['mdEnd','dt','temperature'].includes(key)?'number':'integer',key);
        }
    }
    expect({...staged,mdInterval:5},src,'mdInterval','mdInterval');
    expect({...staged,mdSampleMode:'npt'},src,'invalidOption','mdSampleMode');
    expect({...staged,mdStages:'false'},src,'boolean','mdStages');
    expect({...staged,mdThermal:'nose'},src,'mdFixedCell','mdThermal');
    expect({...staged,job:'nve'},src,'mdFixedCell','job');
    for(const additional of ['ML_MODE=run','KBLOCK=1','LANGEVIN_GAMMA=1 2'])
        expect({...staged,additional},src,'workflowConflict','extra');
    for(const additional of ['SMASS=0','TEEND=0','TEBEG=0','NBLOCK=1','ISTART=1'])
        assert.throws(()=>make({...staged,additional}),e=>e.issue==='duplicate');
    const npt={job:'nvt',mdVelocity:'frame',npt:true,nptBuild:true,nptBulk:true,nptGamma:'2'};
    const bulk=xyz('velocity_units="Angstrom/ps"');
    expect({...npt,mdThermal:'rescale'},bulk,'mdFixedCell','npt');
    const p=make(npt,bulk);
    assert.equal(p.md.mode,'npt');assert.equal(p.workflow.kind,'npt');
    assert.equal(tags(p.incar).MDALGO,'3');assert.equal(tags(p.incar).TEEND,'300');
    assert.equal(tags(p.incar).SMASS,undefined);
    assert.equal(read(p.poscar).velocityUnit,'angstrom/fs');
});

test('Manual plan produces controls only for later runs. No invented final structures or electronic seeds.',()=>{
    for(const mdSampleMode of ['nvt','nve']){
        const p=make({...staged,mdSampleMode,mdVelocity:'frame',additional:'NELMIN = 4'});
        assert.deepEqual(p.files.map(f=>f.name),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt',
            'INCAR.02-equilibrate','INCAR.03-sample','MD-PLAN.txt']);
        assert.equal(p.workflow.kind,'md-plan');
        assert.equal(p.md.totalSteps,10);
        const smass=['-1','0',mdSampleMode==='nve'?'-3':'0'];
        for(const [i,stage] of p.md.stages.entries()){
            const t=tags(file(p,stage.name));
            assert.equal(t.SMASS,smass[i]);assert.equal(+t.NSW,stage.steps);
            assert.equal(+t.TEBEG,i===0?300:600);assert.equal(+t.TEEND,600);
            assert.equal(t.NELMIN,'4');assert.equal(t.ISTART,'0');assert.equal(t.ICHARG,'2');
            assert.equal(t.NBLOCK,'1');assert.equal(t.POTIM,'0.1');
        }
        assert.match(file(p,'MD-PLAN.txt'),/Nominal duration: 1 fs/);
        assert.match(file(p,'MD-PLAN.txt'),/CONTCAR.*POSCAR.*predictor-corrector/);
        const inventory=vaspGeneratedInventory(p);
        assert.deepEqual(inventory.required.map(f=>f.name),['POTCAR','POSCAR · 02 / 03']);
        assert.ok(inventory.expected.find(f=>f.name==='CONTCAR'));
        const guide=vaspOutputGuide(p,(_,en)=>en);
        assert.match(guide.needs.join(' '),/MD-PLAN.txt/);
        assert.ok(guide.outputs.some(([f])=>f==='CONTCAR'));
    }
});

test('Incomplete 5.4.4 blocks change the estimate, never the requested INCAR or subsequent stages',()=>{
    for(const version of ['5.4.4','6.6.0']){
        const p=make({...staged,version,nsw:5,mdInterval:2});
        assert.equal(p.md.sampling.steps,4);
        assert.equal(p.md.sampling.frames,2);
        assert.equal(p.md.nsw,5);assert.equal(p.md.totalSteps,11);
        assert.deepEqual(p.md.rescale,{interval:2,firstTarget:375,last:3,lastTarget:525});
        assert.ok(p.warnings.includes('mdIncompleteBlock')&&p.warnings.includes('mdMissEnd'));
        assert.equal(tags(p.incar).NSW,'5');
        assert.equal(tags(p.incar).NBLOCK,'2');
        assert.match(file(p,'CHECKLIST.txt'),/5\.4\.4 .*Requested NSW = 5.*4 steps/);
        if(version!=='5.4.4')assert.match(file(p,'CHECKLIST.txt'),/reference only for target 6\.6\.0/);
        assert.match(file(p,'MD-PLAN.txt'),/4 of 5 steps/);
        assert.equal(tags(file(p,'INCAR.02-equilibrate')).NSW,'3');
    }
    for(const key of ['NBLOCK','KBLOCK'])for(const raw of ['0','-1','2.5','1e1','NaN','2147483648']){
        expect({job:'nve',additional:key+' = '+raw},src,'integer','extra');
    }
    assert.throws(()=>make({...ramp,additional:'KBLOCK = 2'}),e=>e.issue==='workflowConflict');
    const plain=make({job:'nve',nsw:7,additional:'NBLOCK = 2\nKBLOCK = 2'});
    assert.equal(plain.md.sampling.steps,4);assert.equal(plain.md.sampling.frames,2);
    assert.match(file(plain,'CHECKLIST.txt'),/NBLOCK = 2, KBLOCK = 2/);
    assert.ok(make({job:'nve',nsw:7,additional:'NBLOCK=2\nKBLOCK=4'}).md.sampling.outerReset);
    assert.equal(make({job:'nvt',nsw:7,additional:'NBLOCK=11'}).md.sampling.stride,7);
});
