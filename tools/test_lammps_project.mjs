import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {runLammps} from './lammps-test-runner.mjs';
import {buildLammpsProject as build,lammpsDefaults,lammpsJobs,lammpsTypeHints} from '../web/structure/lammps-project.mjs';
import {createThermoParser,parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';
import {parseLammps} from '../web/structure/md.mjs';
import {lammpsCompanionEvidence} from '../web/structure/lammps-context.mjs';

function sample(units='lj',element='Ar',mass=1){
    const f={sourceUnits:units,units:units==='lj'?'native':'angstrom',pbc:[true,true,true],
        cell:[[10,0,0],[0,10,0],[0,0,10]],atoms:[]};
    for(let i=0;i<8;i++)f.atoms.push({id:i+1,element,mass,position:[1,2,4].map(mask=>2+(i&mask?1.35:0))});
    return f;
}
function molecule(){
    const f=sample('real','C',12.011);
    f.lammpsBonds=[{id:1,type:1,a:1,b:2}];f.lammpsBondTypes=1;
    f.atoms.forEach((a,i)=>{a.moleculeId=i<2?1:i+1;a.charge=i<2?i-.5:0;});
    return f;
}
const target={version:'22 Jul 2025 - Update 4',packages:'MANYBODY, MOLECULE'};
const lj={units:'lj',...target};
const harmonic={...target,units:'real',pair:'lj/cut/coul/cut',bond:'harmonic',epsilon:.02,sigma:1};
const potentials=[
    ['eam/alloy','Cu_zhou.eam.alloy','Cu',63.546],
    ['tersoff','Si.tersoff','Si',28.085],
    ['sw','Si.sw','Si',28.085],
];
function manyBodyCase([pair,potential,element,mass]){
    const f=sample('metal',element,mass);
    f.atoms.forEach(a=>a.position=a.position.map(x=>x*1.7));
    return [f,{...target,pair,potential,elements:element}];
}
const issue=key=>e=>e.code===key&&e.issue===key&&!!e.zh&&!!e.en&&!!e.subject;
const read=text=>parseLammps(text,'lammps-data').getFrame(0);

test('model defaults have correct units; the renderer is deterministic and never mutates the frame',()=>{
    for(const [units,dt] of [['metal',.001],['real',1],['lj',.005]]){
        const c=lammpsDefaults('npt',units);
        assert.equal(c.dt,dt);assert.equal(c.tdamp,100*dt);assert.equal(c.pdamp,1000*dt);
    }
    const frame=sample(),original=structuredClone(frame);
    const p=build(frame,lj);
    assert.deepEqual(build(frame,lj),p);
    assert.deepEqual(frame,original);
    assert.deepEqual(p.files.map(x=>x.name),['in.workbench','structure.data','CHECKLIST.txt']);
    assert.equal(p.minimumVersion,'');
    assert.equal(p.files[0].text,p.script);assert.equal(p.files[1].text,p.data);
    assert.match(p.script,/units lj\nboundary p p p\natom_style atomic\npair_style lj\/cut 2.5\nread_data structure\.data\npair_coeff \* \* 1 1/);
    assert.doesNotMatch(p.script,/Atoms #|Masses|create_atoms|create_box|lattice|^velocity /m);
    assert.match(p.script,/minimize 0.000001 1e-8 1000 10000/);
    assert.deepEqual(read(p.data).atoms,original.atoms.map(a=>({...a,type:1})));
    assert.deepEqual(lammpsCompanionEvidence(p.script,'structure.data','lammps-data').units,['lj']);
});

test('run 0 uses no integrator; dynamics use one fix, one initialization and the correct thermostat',()=>{
    const frame=sample();
    assert.deepEqual(lammpsJobs,['minimize','nve','nvt','npt','run0']);
    const probe=build(frame,{...lj,job:'run0'}).script;
    assert.match(probe,/\nrun 0\n$/);assert.doesNotMatch(probe,/^fix |^velocity /m);
    for(const job of ['nve','nvt','npt']){
        const s=build(frame,{...lj,job,dump:50,steps:500,pressure:-.25,endTemperature:1.25}).script;
        assert.equal(s.match(/^fix /gm)?.length,1);
        assert.equal(s.match(/^velocity /gm)?.length,1);
        assert.ok(s.includes('fix integrate all '+job));
        assert.match(s,/^dump traj all custom 50 trajectory\.lammpstrj/m);
        assert.match(s,/run 500\n$/);
        if(job!=='nve')assert.match(s,/temp 1 1.25 0.5/);
        if(job==='npt')assert.match(s,/iso -0.25 -0.25 5/);
    }
});

test('checkpoint workflow restores state, never embeds a binary or reinitializes temperatures',()=>{
    const p=build(sample(),{...lj,job:'npt',restart:100,dump:20,endTemperature:1.2});
    assert.match(p.script,/restart 100 restart.step\.\*\nrun 1000\nwrite_restart restart.final/);
    const next=p.files.find(f=>f.name==='in.continue').text;
    assert.match(next,/read_restart restart\.final/);
    assert.doesNotMatch(next,/velocity |read_data |^units |^atom_style /m);
    assert.match(next,/fix integrate all npt temp 1.2 1.2 0.5 iso 1 1 5/);
    assert.match(next,/trajectory\.continue\.lammpstrj/);
    assert.equal(p.files.some(f=>f.name.startsWith('restart.')),false);
});

const sampling={dump:1,rdfEnabled:true,rdfEvery:1,rdfRepeat:2,rdfFrequency:2,
    msdEnabled:true,msdEvery:1,vacfEnabled:true,vacfEvery:1};
const continuationOutputs=['restart.continued','trajectory.continue.lammpstrj',
    'rdf.continue.dat','msd.continue.dat','vacf.continue.dat'];

test('single-job continuation checks the original checkpoint before reconfiguration or output',()=>{
    for(const [version,probe,clock] of [['',false,false],['7Apr2021',false,false],['8Apr2021',true,false],
        ['22Jun2022',true,false],['23Jun2022',true,true],['30Sep2026',true,true]]){
        for(const [units,job,dt] of [['lj','nve',.002],['metal','nvt',.0001],['real','npt',.1]]){
            const settings={units,job,version,dt:String(dt),steps:'7',restart:3,...sampling};
            const {files,outputSchedule:s,script}=build(sample(units),settings);
            assert.match(script,new RegExp('^units '+units+'$','m'));
            assert.deepEqual(script.match(/^(?:run|timestep|reset_timestep) .*$/gm),['timestep '+dt,'run 7']);
            assert.deepEqual([s.resumeStep,s.resumeDt,s.resumeTime,s.resumeFileProbe,s.resumeClock],[7,dt,7*dt,probe,clock]);
            assert.deepEqual(s.resumeFiles,continuationOutputs);
            const next=files.find(f=>f.name==='in.continue').text;
            const lines=next.split('\n');
            assert.equal(lines[1],'read_restart restart.final');
            assert.ok(lines[2].startsWith('if "$(step) != 7 || $(atoms) != 8"'));
            if(clock){
                assert.ok(lines[3].includes('$(abs(time-'+7*dt+'))'));
                assert.ok(lines[3].includes('$(abs(dt-'+dt+'))'));
            }else assert.doesNotMatch(next,/clock mismatch|\$\((abs\()?(time|dt)\b/);
            const probes=[...next.matchAll(/is_file\(([^)]+)\)/g)].map(m=>m[1]);
            assert.deepEqual(probes,probe?continuationOutputs:[]);
            for(const line of lines.slice(2,3+Number(clock)+probes.length))assert.match(line,/^if .*"quit 1"$/);
            const checklist=files.at(-1).text;
            assert.equal(checklist.includes('dt in native units'),clock);
            assert.equal(checklist.includes('readable files: '+continuationOutputs.join(', ')),probe);
            assert.match(checklist,/Back up restart\.step\.\*/);
        }
    }
});

test('only active continuation outputs are guarded and unrelated jobs stay unchanged',()=>{
    for(const job of ['run0','minimize']){
        const settings={...lj,job};
        assert.deepEqual(build(sample(),{...settings,...sampling,restart:4}),build(sample(),settings));
    }
    const options={...lj,job:'nve'};
    const plain=build(sample(),options);
    assert.equal(plain.outputSchedule.resumeFiles,undefined);
    assert.doesNotMatch(plain.files.at(-1).text,/Continuation checks/);
    for(const [i,key] of ['dump','rdfEnabled','msdEnabled','vacfEnabled'].entries()){
        const p=build(sample(),{...options,restart:4,[key]:sampling[key]});
        assert.equal(p.data,plain.data);
        assert.deepEqual(p.outputSchedule.resumeFiles,[continuationOutputs[0],continuationOutputs[i+1]]);
    }
});

test('complete Velocities are kept, explicit creation omits the old section, partial sets block',()=>{
    const f=sample();
    f.atoms[0].velocity=[1,0,0];
    const md={...lj,job:'nvt'};
    assert.throws(()=>build(f,md),issue('velocity'));
    assert.throws(()=>build(sample(),{...md,velocity:'keep'}),issue('velocity'));
    f.atoms.forEach((a,i)=>a.velocity=[i-.5,0,0]);
    const keep=build(f,md);
    assert.match(keep.data,/Velocities/);assert.doesNotMatch(keep.script,/^velocity /m);
    const fresh=build(f,{...md,velocity:'create'});
    assert.doesNotMatch(fresh.data,/Velocities/);assert.match(fresh.script,/^velocity /m);
    const physical=sample('metal');physical.atoms.forEach(a=>a.velocity=[1,2,3]);
    assert.throws(()=>build(physical,{job:'nve',units:'real'}),issue('velocityUnits'));
    f.atoms[0].id=100;
    assert.match(build(f,{...md,velocity:'create'}).script,/loop geom/);
    f.atoms.length=1;
    assert.throws(()=>build(f,{...md,velocity:'create'}),issue('velocityAtoms'));
});

test('missing and inconsistent masses block; suggestions are explicit and ordered by numeric type',()=>{
    const f=sample('metal','Si',28.085);
    f.atoms.forEach((a,i)=>{a.type=i%2?1:2;a.element=i%2?'O':'Si';delete a.mass;});
    assert.throws(()=>build(f),issue('masses'));
    const hints=lammpsTypeHints(f);
    assert.equal(hints.elements,'O Si');assert.equal(hints.masses,'15.999 28.085');
    assert.match(build(f,{masses:hints.masses}).data,/1 15.999 # O\n2 28.085 # Si/);
    assert.throws(()=>build(f,{masses:'1'}),issue('massCount'));
    assert.throws(()=>build(f,{masses:'1 0'}),issue('number'));
    f.atoms[0].mass=20;f.atoms[2].mass=22;
    assert.throws(()=>build(f),issue('atomData'));
    assert.throws(()=>build({...f,atoms:[{...f.atoms[0],type:2}]}),issue('typeGap'));
    assert.equal(lammpsTypeHints(sample('metal'),'lj').masses,'1');
});

test('preserve physical coordinates, restore native LJ scale, do not silently relabel native units',()=>{
    const f=sample('lj'); f.units='angstrom'; f.lammpsLengthScale=2; f.lammpsExportScale=1;
    assert.equal(read(build(f,lj).data).cell[0][0],5);
    assert.throws(()=>build(f),issue('masses'));
    assert.notEqual(lammpsTypeHints(f,'metal').masses,'1');
    f.atoms.forEach(a=>a.charge=.1);
    assert.throws(()=>build(f,{pair:'lj/cut/coul/cut',masses:39.948}),issue('chargeUnits'));
    const m=sample('metal');m.lammpsLengthScale=10;m.lammpsExportScale=10;
    assert.equal(read(build(m).data).cell[0][0],10);
    assert.throws(()=>build(sample('lj'),{units:'metal'}),issue('units'));
    assert.ok(build(m,{units:'lj',masses:1}).warnings.some(w=>w.code==='reduced'));
});

test('handle labels and general triclinic builds by release date, not lexicographic or floating version',()=>{
    const f=sample();f.atoms.forEach(a=>a.type='argon');
    assert.throws(()=>build(f,{...lj,version:'2022-09-14'}),issue('versionGate'));
    assert.match(build(f,{...lj,version:'15Sep2022'}).data,/Atom Type Labels/);
    assert.equal(build(f,lj).minimumVersion,'15Sep2022');
    f.cell=[[0,10,0],[-10,0,0],[0,0,10]];
    assert.throws(()=>build(f,{...lj,version:'16 Apr 2024'}),issue('versionGate'));
    assert.match(build(f,{...lj,version:'17Apr2024'}).data,/abc origin/);
    assert.equal(build(f,lj).minimumVersion,'17Apr2024');
    assert.ok(build(f,{...lj,version:''}).warnings.find(w=>w.code==='unknownVersion').en.includes('17Apr2024'));
    for(const version of ['31Feb2025','32Jan2020','2025-13-01','1May2025; run 10','2025-00-11','1Xxx2020'])
        assert.throws(()=>build(f,{...lj,version}),issue('version'));
});

// Hand-checkable synthetic data: side length 10, all sites strictly inside
// unless a test explicitly puts one on or beyond a periodic face.
function flagged(){
    const f=sample();
    for(const atom of f.atoms)atom.imageFlags=[0,0,0];
    return f;
}
test('image flags: both signed limits on every axis, a single build warning, no clipping or mutation',()=>{
    for(const axis of [0,1,2]){
        for(const value of [-1048577,-1048576,-513,-512,511,512,1048575,1048576]){
            const f=flagged(),atom=f.atoms.at(-1);
            atom.imageFlags[axis]=value;
            const before=structuredClone(f);
            if(value===-1048577||value===1048576){
                assert.throws(()=>build(f,lj),e=>issue('imageRange')(e)&&
                    [e.zh,e.en].every(text=>/BIGBIG.*-1048576.*1048575/.test(text)));
            }else{
                const p=build(f,lj),big=value!==-512&&value!==511;
                assert.equal(p.warnings.some(w=>w.code==='imageBigBig'),big);
                assert.deepEqual(read(p.data).atoms.at(-1).imageFlags,atom.imageFlags);
            }
            assert.deepEqual(f,before);
        }
    }
    const f=flagged();
    f.atoms[0].imageFlags=[-1048576,512,-513];f.atoms[1].imageFlags=[0,0,1048575];
    const p=build(f,lj),warnings=p.warnings.filter(w=>w.code==='imageBigBig');
    assert.equal(warnings.length,1);
    for(const text of [warnings[0].zh,warnings[0].en])assert.match(text,/SMALLBIG.*-512.*511.*BIGBIG/);
    assert.ok(p.files.find(f=>f.name==='CHECKLIST.txt').text.includes(warnings[0].en));
    assert.deepEqual(p.requiredPackages,[]); // BIGBIG is a build option, not a package.
    assert.throws(()=>build(f,{...lj,boundary:'p f p'}),issue('imageBoundary'));
    delete f.atoms[0].imageFlags;
    assert.throws(()=>build(f,lj),issue('images'));
});

test('read_data remapping can overflow even when the literal image flag fits',()=>{
    for(const [x,flag] of [[10,511],[-1,-512],[10,1048575],[-1,-1048576],[10,-1048577],[-1,1048576]]){
        const f=flagged();
        f.atoms[0].position[0]=x;f.atoms[0].imageFlags[0]=flag;
        if(flag===511||flag===-512)assert.ok(build(f,lj).warnings.some(w=>w.code==='imageBigBig'));
        else assert.throws(()=>build(f,lj),issue('imageRange'));
    }
    const f=sample();
    f.atoms[0].position[2]=10485760; // omitted image flags start at zero
    assert.throws(()=>build(f,lj),issue('imageRange'));
    const g=flagged();
    g.origin=[-10,0,0];g.cell[1][0]=2;
    g.atoms[0].position=[.5,5,2];g.atoms[0].imageFlags=[1048575,0,0];
    assert.ok(build(g,lj)); // fractional x = 0.95
    g.atoms[0].position[0]=1.5; // fractional x = 1.05
    assert.throws(()=>build(g,lj),issue('imageRange'));
});

test('NPT requires three periodic axes; validate coordinates, cell and partial occupancies',()=>{
    const f=sample();
    for(const boundary of ['p p f','m p p','s p p'])assert.throws(()=>build(f,{...lj,job:'npt',boundary}),issue('nptBoundary'));
    assert.throws(()=>build(f,{...lj,boundary:'p x p'}),issue('boundary'));
    f.atoms[0].position[2]=-1;
    assert.throws(()=>build(f,{...lj,boundary:'p p f'}),issue('outside'));
    f.atoms[0].occupancy=.5;assert.throws(()=>build(f,lj),issue('data'));
    delete f.atoms[0].occupancy;
    f.cell[2]=[0,0,0];assert.throws(()=>build(f,lj),issue('data'));
    f.cell=null;assert.throws(()=>build(f,lj),issue('cell'));
});

test('bonded charged topology is distinct from a truncated Coulomb pair model; neither is inferred',()=>{
    const empty=build({...sample(),lammpsBonds:[],pdbBonds:[[1,2]]},lj);
    assert.doesNotMatch(empty.data,/bond types/);
    assert.ok(empty.warnings.some(w=>w.code==='pdbBonds'));
    const f=molecule();
    assert.throws(()=>build(f),issue('bondModel'));
    const p=build(f,harmonic);
    assert.deepEqual(p.requiredPackages,['MOLECULE']);assert.equal(p.style,'full');
    assert.match(p.script,/bond_style harmonic\npair_style lj\/cut\/coul\/cut 2.5\nread_data structure.data\nbond_coeff 1 100 1/);
    assert.deepEqual(read(p.data).lammpsBonds,f.lammpsBonds);
    assert.throws(()=>build(f,{...harmonic,packages:'none'}),issue('missingPackage'));
    assert.throws(()=>build(sample('real'),{...harmonic,bond:'none'}),issue('charge'));
    assert.throws(()=>build(sample('real'),harmonic),issue('missingBonds'));
    assert.throws(()=>build(f,{...harmonic,pair:'tersoff'}),issue('bondModel'));
    assert.throws(()=>build({...f,lammpsBondTypes:2},harmonic),issue('bondModel'));
    assert.throws(()=>build({...f,losses:['LAMMPS data sections not modeled: Angles.']},harmonic),issue('topology'));
    f.atoms.shift();assert.throws(()=>build(f,harmonic),issue('topology'));
});

test('many-body references are allow-listed basenames, verified type order and independently checked packages',()=>{
    for(const args of potentials){
        const [f,c]=manyBodyCase(args);
        const p=build(f,{...c,job:'nve',restart:10});
        assert.deepEqual(p.external,[c.potential]);assert.deepEqual(p.requiredPackages,['MANYBODY']);
        assert.equal(p.files.some(x=>x.name===c.potential),false);
        for(const script of [p.script,p.files.find(x=>x.name==='in.continue').text]){
            assert.ok(script.includes('pair_style '+c.pair));
            assert.ok(script.includes('pair_coeff * * '+c.potential+' '+c.elements));
        }
        assert.throws(()=>build(f,{...c,elements:'O'}),issue('mapping'));
        assert.throws(()=>build(f,{...c,units:'real'}),issue('potentialUnits'));
        assert.throws(()=>build(f,{...c,packages:'MOLECULE'}),issue('missingPackage'));
        assert.ok(build(f,{...c,packages:''}).warnings.some(w=>w.code==='unknownPackages'));
        const help='Build: private\\path\nInstalled packages:\n\nMOLECULE MANYBODY\nKSPACE\n\nOther settings not for export';
        assert.equal(build(f,{...c,packages:help}).files.some(x=>x.text.includes('private')),false);
        assert.throws(()=>build(f,{...c,packages:'Installed packages:\n\nMOLECULE\n\nMANYBODY'}),issue('missingPackage'));
    }
});

test('no executable interpolation or user-controlled secondary commands',()=>{
    const [f,c]=manyBodyCase(potentials[0]);
    for(const potential of ['../secret','C:\\a','./xx','p#x','a;b','file\nrun 5','x$(1)','x*','a.gz','NUL.dat','STRUCTURE.data','restart.final'])
        assert.throws(()=>build(f,{...c,potential}),issue('potential'));
    for(const key of ['cutoff','sigma','epsilon','steps','dump','dt','seed','thermo','temperature','endTemperature','tdamp','pressure','pdamp'])
        for(const value of ['1; run 0','1\nrun 0','NaN',true,[],Infinity,'1e-900'])
            assert.throws(()=>build(sample(),{...lj,job:'npt',[key]:value}),issue('number'));
    assert.throws(()=>build(sample(),{...lj,job:'npt',seed:900000001}),issue('seed'));
    assert.throws(()=>build(sample(),{...lj,job:'nve',steps:1.25}),issue('number'));
    assert.throws(()=>build(sample(),{...lj,pair:'lj/cut\nrun 0'}),issue('invalidOption'));
    assert.throws(()=>build(sample(),{...lj,ftol:0,etol:0}),issue('minTolerance'));
});

test('legacy fields, runtime files and opt-in columns stay synchronized across a restart',()=>{
    const opts={...lj,job:'nvt',dump:'7',restart:13,steps:11,thermo:3};
    const frame=sample(),base=build(frame,opts);
    const legacyDump='id type x y z ix iy iz vx vy vz',legacyThermo='step temp pe ke etotal press vol';
    assert.deepEqual(base.outputSchedule,{
        thermo:3,dump:7,restart:13,thermoColumns:legacyThermo.split(' '),dumpColumns:legacyDump.split(' '),
        dumpFiles:['trajectory.lammpstrj','trajectory.continue.lammpstrj'],
        restartFiles:['restart.step.*','restart.final','restart.continued'],
        resumeStep:11,resumeDt:.005,resumeTime:.055,resumeClock:true,resumeFileProbe:true,
        resumeFiles:['restart.continued','trajectory.continue.lammpstrj']
    });
    assert.ok(base.script.includes('trajectory.lammpstrj '+legacyDump+'\n'));
    assert.ok(base.script.includes('thermo_style custom '+legacyThermo+'\n'));
    assert.deepEqual(base.files,build(frame,{...opts,dumpCoords:'wrapped',dumpVelocity:true,dumpForce:false,
        thermoCell:false,thermoPressureTensor:false}).files);
    for(const job of ['nve','nvt','npt'])for(const dumpCoords of ['wrapped','unwrapped'])for(let k=0;k<16;k++){
        const p=build(frame,{...opts,job,dumpCoords,dumpVelocity:!!(k&1),dumpForce:!!(k&2),
            thermoCell:!!(k&4),thermoPressureTensor:!!(k&8)});
        const dump='id type '+(dumpCoords==='wrapped'?'x y z ix iy iz':'xu yu zu')+
            (k&1?' vx vy vz':'')+(k&2?' fx fy fz':'');
        const thermo=legacyThermo+(k&4?' lx ly lz xy xz yz':'')+(k&8?' pxx pyy pzz pxy pxz pyz':'');
        assert.equal(p.outputSchedule.dumpColumns.join(' '),dump);
        assert.equal(p.outputSchedule.thermoColumns.join(' '),thermo);
        assert.deepEqual(p.files.map(x=>x.name),['in.workbench','structure.data','in.continue','CHECKLIST.txt']);
        assert.equal(p.data,base.data);
        for(const [idx,{text}] of p.files.filter(f=>f.name.startsWith('in.')).entries()){
            assert.deepEqual(text.match(/^(?:thermo|dump|restart|run|write_restart).*$/gm),[
                'thermo 3','thermo_style custom '+thermo,
                'dump traj all custom 7 '+p.outputSchedule.dumpFiles[idx]+' '+dump,'dump_modify traj sort id',
                'restart 13 restart.step.*','run 11','write_restart '+(idx?'restart.continued':'restart.final')
            ]);
            assert.equal(text.match(/^velocity /gm)?.length??0,idx?0:1);
        }
    }
});

test('inactive dump settings cannot leak into either script; intervals and active options are validated',()=>{
    const opts={...lj,job:'nve',dump:0,restart:5,dumpCoords:'stale',dumpVelocity:'stale',dumpForce:true,
        thermoCell:true,thermoPressureTensor:true};
    for(const job of ['nve','run0','minimize']){
        const md=job==='nve',p=build(sample(),{...opts,job,dump:md?'0':7});
        assert.deepEqual(p.outputSchedule.dumpFiles,[]);
        assert.deepEqual(p.outputSchedule.dumpColumns,[]);
        assert.equal(p.outputSchedule.dump,0);
        assert.equal(p.outputSchedule.restart,md?5:0);
        assert.equal(p.files.some(f=>f.name==='in.continue'),md);
        for(const {text} of p.files.filter(f=>f.name.startsWith('in.'))){
            assert.doesNotMatch(text,/^dump|trajectory\./m);
            assert.match(text,/vol lx ly lz xy xz yz pxx pyy pzz pxy pxz pyz\n/);
        }
    }
    const active={...lj,job:'nve',dump:1};
    const p=build(sample(),active);
    assert.deepEqual(p.outputSchedule.dumpFiles,['trajectory.lammpstrj']);
    assert.deepEqual(p.outputSchedule.restartFiles,[]);
    assert.doesNotMatch(p.script,/restart/);
    for(const key of ['dumpCoords','dumpVelocity','dumpForce','thermoCell','thermoPressureTensor'])
        for(const value of [null,1,'false','xu yu zu'])
            assert.throws(()=>build(sample(),{...active,[key]:value}),e=>e.field===key&&issue('invalidOption')(e));
    for(const key of ['thermo','dump','restart'])
        for(const value of [-1,1.5,2147483648,'',...(key==='thermo'?[0]:[])])
            assert.throws(()=>build(sample(),{...active,[key]:value}),e=>e.field===key&&issue('number')(e));
});

// Synthetic hand checks only. No trajectory or log is claimed to be an engine run.
test('skew box and signed images: generated dump headers round-trip through the existing trajectory reader',()=>{
    for(const dumpCoords of ['wrapped','unwrapped']){
        const f=flagged(),wrapped=dumpCoords==='wrapped';
        f.pbc[2]=false;f.cell[1][0]=2;f.atoms[0].imageFlags=[1,-1,0];
        const opts={...lj,job:'nve',boundary:'p p f',dump:7,dumpCoords,dumpForce:true};
        const p=build(f,opts),columns=p.script.match(/^dump .*?\.lammpstrj (.*)$/m)[1];
        assert.deepEqual(read(p.data).atoms[0].imageFlags,[1,-1,0]);
        // Change Lx from 10 to 12. Cart. unwrapping: [2,3,4] + [Lx,0,0] - [2,10,0].
        const lines=[10,12].flatMap((lx,i)=>['ITEM: TIMESTEP',i*7,'ITEM: NUMBER OF ATOMS',1,
            'ITEM: BOX BOUNDS xy xz yz pp pp ff','0 '+(lx+2)+' 2','0 10 0','0 10 0',
            'ITEM: ATOMS '+columns,'1 1 '+(wrapped?'2 3 4 1 -1 0':lx+' -7 4')+' 0.5 0 0 -1 2 3']);
        const stream=parseLammps(lines.join('\n')+'\n','lammps-dump');
        for(const i of [0,1]){
            const frame=stream.getFrame(i),a=frame.atoms[0];
            assert.deepEqual(frame.pbc,[true,true,false]);
            assert.equal(frame.coordinateKind,wrapped?'image':'unwrapped');
            assert.deepEqual(wrapped?a.unwrappedPosition:a.position,[10+2*i,-7,4]);
            assert.deepEqual(a.velocity,[.5,0,0]);assert.deepEqual(a.force,[-1,2,3]);
        }
        f.atoms[0].imageFlags[2]=1;
        assert.throws(()=>build(f,opts),issue('imageBoundary'));
    }
});

test('synthetic variable-cell and pressure-tensor log columns map to existing analysis keys',()=>{
    const p=build(sample(),{...lj,job:'npt',steps:23,thermo:25,thermoCell:true,thermoPressureTensor:true});
    const log=[p.script,'Step Temp PotEng KinEng TotEng Press Volume Lx Ly Lz Xy Xz Yz Pxx Pyy Pzz Pxy Pxz Pyz',
        '0 1 -2 1 -1 2 1000 10 10 10 0 0 0 1 2 3 0 0 0','23 1 -2 1 -1 3 1331 11 11 11 0 0 0 2 3 4 -1 0 1',
        'Loop time of 1 on 1 procs',''].join('\n');
    const {segments:[run]}=parseLammpsThermo(log);
    assert.deepEqual(run.columns.map(c=>c.key),p.outputSchedule.thermoColumns);
    assert.deepEqual(run.rows.map(r=>r.values[6]),[1000,1331]);
    assert.deepEqual(run.rows[1].values.slice(-6),[2,3,4,-1,0,1]);
});

test('verified target writes system evidence after loading both data and restart, with units on each dump',()=>{
    for(const dumpCoords of ['wrapped','unwrapped','scaled']){
        const o={...lj,job:'nve',version:'30 Sep 2026 - Update 2',restart:4,thermo:1,dump:2,dumpCoords};
        const p=build(sample(),o);
        const scripts=p.files.filter(f=>f.name.startsWith('in.'));
        assert.equal(scripts.length,2);
        for(const {text} of scripts){
            assert.match(text,/read_(?:data|restart) .+\n[\s\S]*?^info system out log\n[\s\S]*?^run /m);
            assert.match(text,/^dump_modify traj sort id(?: pbc yes)? units yes format float %\.16g$/m);
            assert.equal(text.includes('pbc yes'),dumpCoords!=='unwrapped');
        }
        for(const version of ['',target.version])assert.doesNotMatch(build(sample(),{...o,version}).script,/info system/);
        assert.doesNotMatch(build(sample(),{...o,dump:0}).script,/dump_modify/);
    }
});

test('only a complete system block gives a standalone restart log units and dimensionality, including across refreshes',()=>{
    const edge=Array(11).fill('Info').join('-');
    const start=['units real','dimension 2','read_restart restart.final','info system out log'];
    const block=[edge,'Printed on Friday','','System information:','Units         = metal','Atom style = atomic',
        'Atoms with atom IDs','','Dimensions = 3','Triclinic box = 8 x 8 x 8','Boundaries = p,p p,p p,p',
        'xlo, xhi = 0, 8','ylo, yhi = 0, 8','zlo, zhi = 0, 8','Xy, xz, yz = 1, 0, 0','Current timestep number = 12','',edge];
    const end=['run 1','Step Temp PotEng Press','12 1 -1 2','13 2 -2 3','Loop time of 1 on 1 procs'];
    const read=lines=>parseLammpsThermo([...start,...lines,...end].join('\r\n')).segments[0];
    const run=read(block);
    assert.deepEqual([run.units,run.dimension,run.normalization,run.columns[3].unit],['metal',3,'total','bar']);
    assert.equal(run.rows[0].line,start.length+block.length+3);
    for(const lines of [block.slice(0,-1),block.slice(1),block.filter(s=>!s.startsWith('Units')),
        [...block.slice(0,-1),'Units = real',edge],['Units = lj','Dimensions = 3'],[...block,'read_restart again']]){
        assert.deepEqual([read(lines).units,read(lines).dimension],[null,null]);
    }
    const parser=createThermoParser();
    parser.write([...start,...block.slice(0,7)]);
    const refresh=parser.fork();
    parser.write(end,true);
    assert.equal(parser.end().segments[0].units,null);
    refresh.write([...block.slice(7),...end],true);
    assert.deepEqual(refresh.end().segments[0],run);
});

// Optional real engine checks. Supply an absolute path to a trusted local
// executable or use RDT_LMP_WSL=1 for lmp-latest on Windows. For the optional
// many-body cases set LAMMPS_POTENTIALS to the engine's own potentials directory
// (a Linux path under WSL). No potential files are bundled.
// No GUI, MPI launcher, scheduler, network or private production data required.
const executable=process.env.RDT_LMP_EXE;
const wsl=!executable&&process.platform==='win32'&&process.env.RDT_LMP_WSL==='1';
const potentialDir=process.env.LAMMPS_POTENTIALS;

// This fixture needs a recent lmp-latest for "reset_timestep ... time".
// Make genuine variant binaries, changing a single checkpoint property at a time.
test('WSL LAMMPS: in.continue accepts its checkpoint once and preserves earlier results on refusal',{skip:!wsl},t=>{
    const root=mkdtempSync(join(tmpdir(),'mathpc-single-'));
    t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
    const {files}=build(sample(),{...lj,version:'30Sep2026',job:'nve',steps:7,dt:.002,restart:3,thermo:1,...sampling});
    const run=(cwd,name,reason)=>{
        const {status,stdout,stderr,error}=runLammps(['-in',name,'-log','none'],{cwd,encoding:'utf8',timeout:30000});
        const context=[name,error,stderr,stdout].join('\n');
        assert.equal(status,reason?1:0,context);
        if(reason){
            assert.ok(stdout.includes(reason),context);
            assert.doesNotMatch(stdout,/Loop time|ERROR:/);
            t.diagnostic(stdout.split('\n').find(line=>line.includes(reason)));
        }
        return stdout;
    };
    const main=mkdtempSync(join(root,'main-'));
    for(const {name,text} of files)writeFileSync(join(main,name),text);
    const log=run(main,'in.workbench');
    t.diagnostic(log.split('\n')[0]);
    const steps=text=>parseLammpsThermo(text).segments[0].rows.map(r=>r.step);
    assert.deepEqual(steps(log),[0,1,2,3,4,5,6,7]);
    const variant=['read_restart restart.final','timestep 0.004','write_restart changed-dt',
        'timestep 0.002','reset_timestep 7 time 0.4','write_restart changed-time',
        'reset_timestep 6 time 0.014','write_restart changed-step',
        'reset_timestep 7 time 0.014','group drop id 8','delete_atoms group drop','write_restart changed-atoms'];
    writeFileSync(join(main,'in.variants'),variant.join('\n')+'\n');
    run(main,'in.variants');
    const snapshot=cwd=>Object.fromEntries(readdirSync(cwd).map(name=>[name,readFileSync(join(cwd,name))]));
    const refuse=(checkpoint,prior,reason)=>{
        const cwd=mkdtempSync(join(root,'negative-'));
        writeFileSync(join(cwd,'restart.final'),readFileSync(join(main,checkpoint)));
        writeFileSync(join(cwd,'in.continue'),readFileSync(join(main,'in.continue')));
        for(const name of prior)writeFileSync(join(cwd,name),'existing '+name+'\n');
        const before=snapshot(cwd);
        const output=run(cwd,'in.continue',reason);
        assert.deepEqual(snapshot(cwd),before);
        return output;
    };
    for(const key of ['step','atoms','time','dt']){
        const clock=key==='time'||key==='dt';
        const log=refuse('changed-'+key,continuationOutputs,'MatHPC checkpoint '+(clock?'clock ':'')+'mismatch');
        if(clock){
            const observed=/found time (\S+) and dt (\S+)\./.exec(log);
            assert.deepEqual(observed?.slice(1).map(Number),key==='dt'?[.014,.004]:[.4,.002]);
        }else assert.ok(log.includes(key==='step'?'found step 6 and 8 atoms':'found step 7 and 7 atoms'));
    }
    for(const name of continuationOutputs)refuse('restart.final',[name],'MatHPC output exists. Move '+name);
    assert.deepEqual(steps(run(main,'in.continue')),[7,8,9,10,11,12,13,14]);
    const saved=snapshot(main);
    for(const name of continuationOutputs)assert.ok(saved[name]?.length,name);
    run(main,'in.continue','MatHPC output exists. Move restart.continued');
    assert.deepEqual(snapshot(main),saved);
});

function smoke(p){
    const cwd=mkdtempSync(join(tmpdir(),'mathpc-lmp-'));
    try{
        for(const {name,text} of p.files)writeFileSync(join(cwd,name),text);
        for(const {name} of p.files.filter(f=>f.name.startsWith('in.'))){
            const args=['-in',name,'-log','none'];
            if(wsl)args.unshift('--cd',cwd,'-e','env','OMP_NUM_THREADS=1',
                ...(potentialDir?['LAMMPS_POTENTIALS='+potentialDir]:[]),'lmp-latest');
            const result=spawnSync(wsl?'wsl.exe':executable,args,{cwd,encoding:'utf8',timeout:30000,windowsHide:true});
            assert.equal(result.status,0,[name,result.error,result.stdout,result.stderr].filter(Boolean).join('\n'));
            assert.match(result.stdout,/Loop time|Minimization stats/);
        }
    }finally{
        // On Windows the WSL process can briefly retain the working directory after exit.
        rmSync(cwd,{recursive:true,force:true,maxRetries:5,retryDelay:100});
    }
}

test('optional LAMMPS: run synthetic jobs, checkpoints, sparse IDs, labels, and charged bonds',{skip:!(executable||wsl)},()=>{
    for(const job of lammpsJobs)smoke(build(sample(),{...lj,job,steps:6,dump:3,restart:3}));
    smoke(build(sample(),{...lj,job:'npt',steps:7,thermo:3,dump:2,restart:4,dumpCoords:'unwrapped',
        dumpVelocity:false,dumpForce:true,thermoCell:true,thermoPressureTensor:true}));
    const sparse=sample();
    sparse.atoms[0].id=14;
    sparse.atoms.forEach(a=>a.type='argon');
    smoke(build(sparse,{...lj,job:'nve',steps:3}));
    const rotated=sample();
    rotated.cell=[[0,10,0],[-10,0,0],[0,0,10]];
    rotated.origin=[10,0,0];
    smoke(build(rotated,{...lj,job:'run0'}));
    smoke(build(molecule(),{...harmonic,job:'nvt',dt:.01,steps:4,restart:2}));
});
test('optional LAMMPS: stock EAM, Tersoff and SW files, including binary continuation',
    {skip:!((executable||wsl)&&potentialDir)},()=>{
        for(const args of potentials){
            const [f,c]=manyBodyCase(args);
            smoke(build(f,{...c,job:'nve',steps:4,restart:2}));
        }
    });
