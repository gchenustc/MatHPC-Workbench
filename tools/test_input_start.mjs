import test from 'node:test';
import assert from 'node:assert/strict';
import {inputEngines,inputSource,inputFrame,startSettings,generateInput,inputFields,fullSettings,
    inputRequiresStructure,inputSourceDetail,lammpsTypeHints} from '../web/structure/input-start.mjs';
import {buildLammpsControls} from '../web/structure/lammps-project.mjs';
import {buildVaspControls,buildVaspProject} from '../web/structure/vasp-project.mjs';
import {buildCp2kControls} from '../web/structure/cp2k-builder.mjs';
import {unitGuide,unitSummary,unitEquivalent,potentialUnitGuide} from '../web/structure/lammps-input-units.mjs';
import {calculatorFrame} from '../web/structure/energy-calculator.mjs';

const cells='Synthetic\n1\n5.43 0 0\n0 5.43 0\n0 0 5.43\nSi\n2\n';
const one='0 0 0\n.25 .25 .25\n';
const Si=inputFrame(inputSource('POSCAR',cells+'Direct\n'+one),1);
const build=(engine,settings,selected)=>generateInput(engine,{...startSettings(engine),...settings},selected);
const files=result=>Object.fromEntries(result.files.map(f=>[f.name,f.text]));
const zh=(a,b)=>a,en=(a,b)=>b;
test('the quick preview and control-only generation agree on structure requirements',()=>{
    for(const [engine,option,required] of [
        ['cp2k',{run:'MD'},true],['cp2k',{run:'GEO_OPT'},true],['cp2k',{run:'CELL_OPT'},true],
        ['cp2k',{run:'ENERGY'},false],['cp2k',{run:'ENERGY_FORCE'},false],
        ['vasp',{job:'nvt'},false],['lammps',{job:'npt',masses:'28.085'},false]
    ]){
        const values={...startSettings(engine),...option};
        assert.equal(inputRequiresStructure(engine,values),required);
        if(required)assert.throws(()=>generateInput(engine,values,null),e=>/选择结构/.test(e.zh)&&/Select a structure/.test(e.en));
        else assert.ok(generateInput(engine,values,null).files.length);
        assert.ok(generateInput(engine,values,Si).files.length);
    }
});
test('structure recovery explains bad files in both languages and keeps the parser location',()=>{
    for(const [name,body,cn,us] of [
        ['bad.xyz','not xyz',/第 1 行的原子数/,/atom count at line 1/],
        ['bad.xyz','1\ncomment\nSi n 0 1\n',/第 3 行的原子坐标/,/coordinates at line 3/],
        ['bad.xyz','2\ncomment\nSi 0 0 1\n',/第 1 行.*2 行原子坐标/,/line 1.*2 rows/],
        ['bad.cif','hello',/数据块/,/data_ block/],['bad.pdb','hello',/坐标记录/,/coordinate records/],
        ['POSCAR',cells+'Direct\n0 0 0\n',/第 2 个原子/,/atom position 2 of 2/]
    ]){
        assert.throws(()=>inputFrame(inputSource(name,body),1),e=>{
            assert.match(inputSourceDetail(e.message,zh),cn);
            assert.match(inputSourceDetail(e.message,en),us);
            return true;
        },name);
    }
    assert.equal(inputSourceDetail('Specific failure',zh),'Specific failure');
});
test('CP2K quick motion tasks expose relevant controls and preserve explicit values',()=>{
    const draft={...startSettings('cp2k'),run:'MD'};
    assert.throws(()=>build('cp2k',draft),e=>/选择结构/.test(e.zh));
    assert.deepEqual(inputFields('cp2k',draft,Si).slice(0,5),['run','ensemble','steps','timestep','temperature']);
    const md=files(build('cp2k',draft,Si))['input.inp'];
    assert.match(md,/ENSEMBLE NVT\s+STEPS 1000\s+TIMESTEP \[fs\] 0.5\s+TEMPERATURE \[K\] 300/);
    Object.assign(draft,{steps:77,ensemble:'NPT_I',pressure:80});
    const npt=files(build('cp2k',draft,Si))['input.inp'];
    assert.match(npt,/PRESSURE \[bar\] 80\b/);assert.match(npt,/STEPS 77\b/);
    draft.run='GEO_OPT';draft.steps='invalid';
    assert.equal('pressure' in fullSettings('cp2k',draft,Si),false);
    assert.doesNotMatch(files(build('cp2k',draft,Si))['input.inp'],/&MD\b|EXTERNAL_PRESSURE/);
    draft.run='CELL_OPT';
    assert.match(files(build('cp2k',draft,Si))['input.inp'],/EXTERNAL_PRESSURE \[bar\] 80\b/);
    draft.run='ENERGY_FORCE';
    assert.equal(files(build('cp2k',draft))['input.inp'],files(build('cp2k',{}))['input.inp']);
});
test('control exports never supply an implicit structure or include PAW data',()=>{
    const names=[['input.inp'],['INCAR','KPOINTS'],['in.workbench']];
    for(const [i,engine] of inputEngines.entries()){
        const controls=files(build(engine));
        assert.deepEqual(Object.keys(controls),names[i]);
        for(const text of Object.values(controls)){
            assert.ok(text.endsWith('\n'));
            assert.doesNotMatch(text,/\b(?:undefined|NaN|Infinity|TITEL|PAW_PBE|VRHFIN)\b/);
        }
    }
    assert.throws(()=>startSettings('x'));
    assert.throws(()=>buildVaspProject(null));
    assert.throws(()=>buildVaspControls({mesh:[1,1,1],job:'bands'}));
    assert.throws(()=>buildVaspControls({mesh:[1,1,1],kspacing:.1}));
    assert.throws(()=>buildCp2kControls({run:'MD'}));
    assert.throws(()=>buildCp2kControls({project:'other'}));
    assert.throws(()=>buildLammpsControls({pair:'reaxff'}));
    assert.throws(()=>buildLammpsControls({units:'si'}));
});
test('two CP2K runners and both solvers share explicit MGRID and SCF settings with the full writer',()=>{
    for(const run of ['ENERGY','ENERGY_FORCE'])for(const solver of ['diagonalization','ot']){
        const options={run,solver,cutoff:420,relativeCutoff:63,epsScf:1e-7,maxScf:131};
        const a=files(build('cp2k',options))['input.inp'],b=files(build('cp2k',options,Si))['input.inp'];
        assert.match(a,/^\s*@INCLUDE "subsystem.inc"$/m);
        assert.doesNotMatch(a,/^\s*&(?:SUBSYS|COORD|CELL|KIND)\b/m);
        assert.match(b,/^\s*&SUBSYS\b/m);
        for(const text of [a,b])assert.equal(/&FORCES ON\b/.test(text),run==='ENERGY_FORCE');
        assert.doesNotMatch(b,/@INCLUDE/);
        for(const field of ['RUN_TYPE '+run,'CUTOFF [Ry] 420','REL_CUTOFF [Ry] 63','MAX_SCF 131',
            solver==='ot'?'&OT':'&DIAGONALIZATION']){
            assert.ok(a.includes(field)&&b.includes(field),field);
        }
    }
    assert.match(files(build('cp2k',{multiplicity:2}))['input.inp'],/UKS TRUE/);
    for(const k of ['multiplicity','charge','epsScf','maxScf','cutoff','relativeCutoff'])
        assert.throws(()=>build('cp2k',{[k]:''}),k);
});
test('VASP manual mesh and settings survive attachment for all six control tasks',()=>{
    for(const job of ['static','relax','cell','nve','nvt','dos']){
        const v={job,mesh:[2,3,5],encut:572,pressure:25,style:'Monkhorst-Pack'};
        const a=files(build('vasp',v)),b=files(build('vasp',v,Si));
        assert.deepEqual(Object.keys(b),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.equal(a.INCAR,b.INCAR);
        assert.equal(a.KPOINTS,b.KPOINTS);
        assert.match(a.INCAR,/ENCUT\s*=\s*572/);
        assert.match(a.KPOINTS,/Monkhorst-Pack\s+2 3 5/);
        if(job==='cell')assert.match(a.INCAR,/PSTRESS\s*=\s*250/);
        else assert.doesNotMatch(a.INCAR,/PSTRESS/);
    }
    for(const mesh of [[],['',2,1],[2.8,3,2],[0,3,3],[1,2,3,4]])assert.throws(()=>build('vasp',{mesh}));
    assert.throws(()=>build('vasp',{encut:''}));
    assert.doesNotThrow(()=>build('vasp',{job:'static',nsw:''}));
});
test('LAMMPS standalone contracts use external data and preserve native unit values',()=>{
    for(const units of ['metal','real','lj'])for(const job of ['minimize','run0','nve','nvt','npt']){
        const dt={metal:.001,real:1,lj:.005}[units],v={units,job,dt,pressure:125,steps:40,thermo:10,temperature:285};
        const script=files(build('lammps',v))['in.workbench'];
        assert.ok(script.includes('units '+units+'\n'));
        assert.match(script,/boundary p p p\s+atom_style atomic/);
        assert.equal(script.match(/^read_data structure.data$/gm).length,1);
        assert.doesNotMatch(script,/^(?:velocity |create_|mass |read_restart|Atoms)|≈/m);
        if(job.startsWith('n')){
            assert.match(script,/Supply initial Velocities/);
            assert.ok(script.includes('timestep '+dt+'\n'));
            assert.match(script,/run 40/);
        }
        if(job==='npt')assert.match(script,/iso 125 125 /);
        if(units==='lj')continue;
        const masses=lammpsTypeHints(Si.frame,units).masses;
        const complete=files(build('lammps',{...v,masses},Si));
        assert.deepEqual(Object.keys(complete),['in.workbench','structure.data','CHECKLIST.txt']);
        assert.match(complete['structure.data'],/2 atoms/);
        if(job.startsWith('n'))assert.match(complete['in.workbench'],/^velocity all create 285 /m);
        assert.ok(script.endsWith(complete['in.workbench'].replace(/^velocity .*\n/m,'')));
    }
    assert.throws(()=>build('lammps',{job:'npt',dt:''}));
    assert.throws(()=>build('lammps',{job:'run0'},Si),e=>e.field==='masses');
    assert.throws(()=>build('lammps',{job:'run0'},{...Si,frame:{...Si.frame,pbcKnown:[true,false,true]}}));
    const v={...startSettings('lammps'),job:'nve',temperature:310};
    assert.equal(inputFields('lammps',v).includes('temperature'),false);
    assert.equal(fullSettings('lammps',v,Si).temperature,310);
    const moving=structuredClone(Si);
    for(const a of moving.frame.atoms)a.velocity=[1,0,0];
    assert.equal(fullSettings('lammps',v,moving).temperature,undefined);
    const saved=files(build('lammps',{...v,masses:'28.085'},moving));
    assert.doesNotMatch(saved['in.workbench'],/^velocity /m);
    assert.match(saved['structure.data'],/Velocities/);
});
test('style equivalents are read-only, use pressure not energy density, never invent a reduced conversion',()=>{
    assert.equal(unitEquivalent('metal','time','.001'),'≈ 1 fs');
    assert.equal(unitEquivalent('real','time',1),'≈ 0.001 ps');
    assert.equal(unitEquivalent('metal','pressure',10000),'≈ 1 GPa');
    assert.equal(unitEquivalent('real','pressure',10000),'≈ 1.01325 GPa');
    assert.equal(unitEquivalent('real','pressure',-10000),'≈ -1.01325 GPa');
    assert.equal(unitEquivalent('metal','pressure',0),'≈ 0 GPa');
    for(const x of [null,Infinity,'',NaN,'oops',' '])assert.equal(unitEquivalent('metal','pressure',x),'');
    assert.equal(unitEquivalent('lj','pressure',10),'');
    assert.equal(unitEquivalent('lj','time',1),'');
    assert.match(unitGuide('lj',zh),/约化/);
    assert.match(unitSummary('metal',en),/eV\/Å.*bar.*Å\/ps/);
    assert.match(unitSummary('real',en),/kcal\/mol.*atm.*Å\/fs/);
    const r={meanEnergy:-1,maxForce:1,pressure:1.01325};
    assert.match(potentialUnitGuide('real',r,en),/-23.0605 kcal\/mol.*23.0605 .*10000 atm/);
    assert.match(potentialUnitGuide('metal',r,zh),/10132.5 bar/);
    assert.doesNotMatch(potentialUnitGuide('lj',r,zh),/≈/);
    assert.equal(potentialUnitGuide(undefined,r,en),'');
    assert.equal(potentialUnitGuide('metal',{...r,pressure:null},en),'');
    assert.throws(()=>calculatorFrame({...Si.frame,lammps:true,units:'native',sourceUnits:'lj'}));
});
test('selection is one-based, never silently wraps or reuses the previous geometry',()=>{
    const src=inputSource('XDATCAR',cells+'Direct configuration= 1\n'+one+'Direct configuration= 2\n.5 0 0\n.25 .25 .25\n');
    assert.equal(src.count,2);
    for(const n of [NaN,0,1.5,-1,3])assert.throws(()=>inputFrame(src,n));
    const a=inputFrame(src,1),b=inputFrame(src,2);
    assert.equal(b.basis,'lattice');
    assert.equal(a.frame.atoms[0].position[0],0);
    assert.equal(b.frame.atoms[0].position[0],2.715);
    assert.notEqual(files(build('vasp',{},a)).POSCAR,files(build('vasp',{},b)).POSCAR);
    assert.throws(()=>inputSource('sample.data',''));
    assert.throws(()=>inputSource('draft.inp','&GLOBAL'));
    assert.throws(()=>inputFrame({count:1,getFrame:()=>({atoms:[]})},1));
    assert.equal(inputFrame(inputSource('mol.xyz','2\nSi\nSi 0 0 0\nSi 0 0 2\n'),1).basis,'cartesian');
    assert.equal(Si.frame.atoms[0].velocity,undefined);
});
