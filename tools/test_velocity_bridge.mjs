import {transformCell,buildSupercell} from '../web/structure/geometry-edit.mjs';
import {matrixSupercell} from '../web/structure/surface-builder.mjs';
import {inputFields} from '../web/structure/input-start.mjs';
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {exportStructure,parseStructure} from '../web/structure/index.mjs';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';
import {discardVelocities,velocityFrame} from '../web/structure/potential-velocity.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {decodeWorkflow,encodeWorkflow,makeStage,newWorkflow} from '../web/structure/lammps-workflow.mjs';

const input=`&FORCE_EVAL
  &SUBSYS
    &CELL
      ABC 12 12 12
    &END CELL
    &COORD
      Si 1 2 3
      Si 4 5 6
    &END COORD
    &VELOCITY
      0.001 0 0
      -0.001 0 0
    &END VELOCITY
  &END SUBSYS
&END FORCE_EVAL
`;
const source=()=>parseStructure(input,'cp2k-input').getFrame(0);
const read=(name,text,options)=>potentialInputFrame(name,text,1,options).frame;
const omitted=result=>result.warnings.filter(s=>s.includes('不含原子速度')).length;

test('positions-only removes native and generic vectors, origin and conflict flags without touching the source frame',()=>{
    const raw=source(),before=structuredClone(raw);
    assert.deepEqual(raw.atoms[0].cp2kVelocity,[.001,0,0]);
    const both={...raw,unreadVelocity:true,velocityUnit:'angstrom/fs',velocityUnitSource:'conflict',
        velocitySource:'vasp',atoms:raw.atoms.map(a=>({...a,velocity:[1,2,3]}))};
    const prior=structuredClone(both);
    for(const f of [read('input.inp',input,{ignore:true}),discardVelocities(raw),discardVelocities(both)]){
        for(const key of ['cp2kVelocityUnit','velocityUnit','velocityUnitSource','velocitySource','unreadVelocity'])
            assert.ok(!Object.hasOwn(f,key),key);
        for(const [i,a] of f.atoms.entries()){
            assert.ok(!('velocity' in a || 'cp2kVelocity' in a));
            assert.deepEqual(a.position,raw.atoms[i].position);
        }
        assert.equal(velocityFrame(f),f);
        assert.equal(omitted(exportStructure(f,'xyz')),0);
    }
    assert.deepEqual(raw,before);
    assert.deepEqual(both,prior);
});

test('plain structure writers disclose omitted CP2K native velocities once, never relabel them',()=>{
    const f=source(),before=structuredClone(f);
    for(const format of ['xyz','extxyz','poscar','cif','pdb','cp2k','lammps-data']){
        const result=exportStructure(f,format,{precision:10});
        assert.equal(omitted(result),1,format);
        assert.doesNotMatch(result.text??'',/velocity:R:3|&VELOCITY\b|\bVelocities\b/);
    }
    assert.deepEqual(f,before);
    const original=read('input.inp',input);
    const exported=exportStructure(original,'extxyz');
    assert.equal(omitted(exported),0);
    assert.match(exported.text,/velocity:R:3/);
    const skipped={...discardVelocities(f),unreadVelocity:true};
    assert.equal(omitted(exportStructure(skipped,'xyz')),1);
});

const openCp2k=text=>parseStructure(text,'cp2k-input',{readVelocities:true}).getFrame(0);
const approx=(x,y)=>assert.ok(Math.abs(x-y)<=Math.max(1,Math.abs(y))*1e-12,x+' != '+y);

test('CP2K direct and workbench imports convert once, including explicit velocity units',()=>{
    for(const [line,scale] of [['',21.876912621569773],['UNIT bohr*au_t^-1',21.876912621569773],
        ['UNIT angstrom/fs',1],['PINT_UNIT angstrom/ps',.001],['UNIT nm/ps',.01],['UNIT [m/s]',1e-5]]){
        const text=input.replace('&VELOCITY\n','&VELOCITY\n'+line+'\n');
        const raw=openCp2k(text),before=structuredClone(raw);
        const a=read('input.inp',text),b=velocityFrame(raw);
        assert.ok(!raw.atoms[0].velocity);
        for(const f of [a,b,velocityFrame(a),velocityFrame(b)]){
            assert.equal(f.velocityUnit,'angstrom/fs',line);
            assert.equal(f.cp2kVelocityUnit,undefined);
            assert.equal(f.atoms[0].cp2kVelocity,undefined);
            approx(f.atoms[0].velocity[0],.001*scale);
            approx(f.atoms[1].velocity[0],-.001*scale);
            assert.deepEqual(f.atoms[1].position,[4,5,6]);
        }
        assert.deepEqual(raw,before);
    }
});

test('ambiguous and incomplete CP2K velocities never pass as fresh velocities or silent zeroes',()=>{
    for(const text of [
        input.replace('&VELOCITY\n','&VELOCITY\n  UNIT nm/ps\n  UNIT Å/fs\n'),
        input.replace('&VELOCITY\n','&VELOCITY\n  PINT_UNIT 1\n'),
        input.replace('&VELOCITY\n','&VELOCITY ON\n'),
        input.replace('-0.001 0 0','-0.001 0'),
        input.replace('-0.001 0 0','-0.001 0 1e309'),
        input+'\n&MOTION\n &PINT\n &END PINT\n&END MOTION\n',
        input+'\n&EXT_RESTART\n RESTART_FILE_NAME other.restart\n&END\n'
    ]){
        assert.throws(()=>read('input.inp',text),/速度|UNIT|重启/);
        assert.throws(()=>velocityFrame(openCp2k(text)),/速度/);
        assert.equal(read('input.inp',text,{ignore:true}).atoms[1].velocity,undefined);
    }
    const raw=source();
    assert.throws(()=>velocityFrame({...raw,atoms:raw.atoms.map(a=>({...a,velocity:[0,0,0]})),velocityUnit:'angstrom/fs'}),/速度/);
    assert.throws(()=>velocityFrame({...raw,velocityUnitSource:'conflict'}),/速度/);
    assert.throws(()=>read('input.inp',input,{sidecar:'2\n\nSi 0 0 0\nSi 0 0 0\n',sideUnit:'angstrom/fs'}),/重复/);
});

test('Direct velocities require a numeric source POTIM and cannot override missing data or conflicting units',()=>{
    const raw=discardVelocities(source());
    const frame={...raw,velocityUnit:'direct/step',atoms:raw.atoms.map(a=>({...a,velocity:[.1,0,0]}))};
    for(const potim of [true,'0x10',[1],0,'',NaN,-1]) assert.throws(()=>velocityFrame(frame,{potim}),/POTIM/);
    approx(velocityFrame(frame,{potim:'2.0e0'}).atoms[0].velocity[0],.6);
    for(const velocityCell of [[[1,0,0],[2,0,0],[0,0,1]],[[1,0,0],[1,1e-13,0],[0,0,1]],new Array(3)]){
        assert.throws(()=>velocityFrame({...frame,velocityCell},{potim:1}),e=>/晶胞/.test(e.message)&&/cell/.test(e.english));
    }
    for(const info of [{unreadVelocity:true},{velocityUnitSource:'conflict'},{lammps:true,sourceUnits:'metal',velocityUnit:'angstrom/fs'},
        {lammps:true,sourceUnits:'real',lammpsExportUnits:'metal',velocityUnit:undefined}]){
        assert.throws(()=>velocityFrame({...frame,...info},{potim:1}),/速度/);
    }
});

test('sidecar uses explicit velocity columns, respects IDs and does not use a force file as velocities',()=>{
    const header='2\nProperties=species:S:1:pos:R:3:id:I:1';
    const pos=header+'\nSi 1 2 3 72\nSi 4 5 6 18\n';
    const vel=header+':velocity:R:3 velocity_units="Angstrom/ps"\nSi 1 2 3 72 10 -2 3\nSi 4 5 6 18 11 -5 6\n';
    const pair=(sidecar,sideUnit='angstrom/ps')=>read('pos.xyz',pos,{sidecar,sideUnit});
    const good=pair(vel);
    assert.deepEqual(good.atoms[0].velocity,[.010,-.002,.003]);
    assert.deepEqual(good.atoms[1].position,[4,5,6]);
    assert.deepEqual(pair(vel.replace('velocity_units','units=angstrom velocity_units')).atoms[0].velocity,good.atoms[0].velocity);
    assert.throws(()=>pair(vel,'angstrom/fs'),/冲突/);
    assert.throws(()=>pair(vel.replace('72','35')),/ID/);
    assert.throws(()=>pair(vel.replace('velocity:R:3','force:R:3')),/力/);
    assert.throws(()=>pair(vel.replace('Angstrom/ps','???')),/单位/);
    assert.throws(()=>pair('2\nunit=angstrom/ps, unit=nm/ps\nSi 1 2 3\nSi 4 5 6\n'),/冲突/);
});

test('a malformed or duplicated time or step cannot pair by integer prefix, rounding or missing value',()=>{
    const lines='Si 1 2 3\nSi 4 5 6\n',pos='2\ni = 5, time = 2.5\n'+lines;
    const pair=title=>read('pos.xyz',pos,{sidecar:'2\n'+title+'\n'+lines,sideUnit:'angstrom/ps'});
    for(const title of ['i = 5.4, time = 2.5','i = 5, i = 6, time = 2.5','i = 5, time = 2.5, time = 3','i = 5e2, time = 2.5'])
        assert.throws(()=>pair(title),/步号|时间/);
    approx(pair('i = 5, time = 2.5D+00').atoms[1].velocity[0],.004);
});

const file=(p,name)=>p.files.find(f=>f.name===name).text;
const cp=(f,extra={})=>buildCp2kInput(f,{...defaultCp2kOptions(f,'pair'),run:'MD',steps:3,stride:1,initialVelocity:'frame',...extra});
const vp=(f,extra={})=>buildVaspProject(f,{job:'nve',mdVelocity:'frame',...extra});
const lm=(f,units='metal',extra={})=>buildLammpsProject(f,{job:'nve',units,masses:'28.085',velocity:'convert',...extra});

test('CP2K and VASP reuse only an opted-in, unambiguous CP2K source and honor its unit',()=>{
    for(const [line,first] of [['',.021876912621569773],['UNIT angstrom/ps',1e-6],['PINT_UNIT nm/ps',1e-5]]){
        const f=openCp2k(input.replace('&VELOCITY\n','&VELOCITY\n'+line+'\n'));
        const before=structuredClone(f);
        assert.doesNotMatch(cp(f,{initialVelocity:'default'}).text,/&VELOCITY\b/);
        const defaultVasp=vp(f,{mdVelocity:'temperature'});
        assert.ok(defaultVasp.warnings.includes('velocity'));
        assert.equal(read('POSCAR',file(defaultVasp,'POSCAR')).atoms[0].velocity,undefined);
        const v=vp(f),c=cp(f);
        assert.ok(!v.warnings.includes('velocity'));
        approx(read('POSCAR',file(v,'POSCAR')).atoms[0].velocity[0],first);
        approx(readCp2kInput(c.text).inlineVelocities[1][0],-first/21.876912621569773);
        assert.deepEqual(f,before);
        const multiple={...f,velocityUnit:'angstrom/fs',atoms:f.atoms.map(a=>({...a,velocity:[0,0,0]}))};
        assert.throws(()=>vp(multiple),e=>e.issue==='mdVelocityUnit');
        assert.throws(()=>cp(multiple),e=>e.cp2kField==='initialVelocity');
    }
});

const fromData=p=>parseStructure(p.data,'lammps-data').getFrame(0);
const baseVel=(u,v=.001)=>({...discardVelocities(source()),velocityUnit:u,atoms:source().atoms.map(({cp2kVelocity,...a},i)=>({...a,velocity:[i?-v:v,0,0]}))});
test('only explicit LAMMPS conversion changes units; defaults keep old semantics and restarts do not redraw',()=>{
    const native=source(),before=structuredClone(native);
    const fresh=lm(native,'metal',{velocity:'auto'});
    assert.doesNotMatch(fresh.data,/Velocities/);
    assert.match(fresh.script,/velocity all create/);
    assert.ok(fresh.warnings.some(w=>w.code==='cp2kVelocityOmitted'));
    const fs=baseVel('angstrom/fs'),ps=baseVel('angstrom/ps',1);
    assert.throws(()=>lm(fs,'metal',{velocity:'keep'}),e=>e.code==='velocityUnits');
    assert.throws(()=>lm(ps,'real',{velocity:'auto'}),e=>e.code==='velocityUnits');
    for(const [f,x] of [[native,.021876912621569773],[fs,.001],[ps,.001],
        [openCp2k(input.replace('&VELOCITY\n','&VELOCITY\n UNIT m/s\n')),1e-8]]){
        for(const [style,m] of [['metal',1000],['real',1]]){
            const built=lm(f,style,{restart:2,steps:4});
            const out=fromData(built);
            approx(out.atoms[0].velocity[0],x*m);
            approx(out.atoms[1].velocity[0],-x*m);
            assert.ok(built.warnings.some(w=>w.code==='velocityConverted'&&w.en.includes(style)));
            for(const file of built.files)assert.doesNotMatch(file.text,/^velocity \S+ create /m);
        }
    }
    const data=fromData(lm(fs,'metal'));
    approx(fromData(lm({...data,sourceUnits:'metal'},'real')).atoms[0].velocity[0],.001);
    assert.deepEqual(native,before);
});
test('LAMMPS Direct conversion uses source timestep only and rejects unsafe velocities, LJ and conflicting evidence',()=>{
    const direct={...baseVel('direct/step'),velocitySource:'vasp',cell:[[5,1,0],[0,5,1],[0,0,6]]};
    const style=e=>e.code==='velocityUnits';
    for(const potim of [undefined,0,'no',-1])assert.throws(()=>lm(direct,'metal',{dt:1,velocityPotim:potim}),e=>style(e)&&e.field==='velocityPotim');
    const row=fromData(lm(direct,'metal',{velocityPotim:2,dt:.005})).atoms[0].velocity;
    approx(row[0],2.5);approx(row[1],.5);
    assert.throws(()=>lm(source(),'lj'),style);
    const f=baseVel('angstrom/fs');
    for(const item of [{velocityUnit:'unknown'},{velocityUnit:undefined},{velocityUnitSource:'conflict'},
        {sourceUnits:'metal',lammps:true},{atoms:[f.atoms[0],{...f.atoms[1],velocity:null}]},
        {atoms:[{...f.atoms[0],velocity:[1e307,0,0]},f.atoms[1]]}])
        assert.throws(()=>lm({...f,...item}),style);
});
test('workflow records the conversion decision, never stores source-specific timing, handles a modifying minimizer',()=>{
    const workflow={...newWorkflow('metal'),velocity:'convert',stages:[makeStage('nve','metal')]};
    const text=encodeWorkflow(workflow,'metal');
    assert.doesNotMatch(text,/velocityPotim/);
    const restored=decodeWorkflow(text,'metal');
    const p=lm(source(),'metal',{velocity:'auto',workflow:restored});
    approx(fromData(p).atoms[0].velocity[0],21.876912621569773);
    assert.doesNotMatch(p.script,/^velocity \S+ create /m);
    restored.stages.unshift({...makeStage('minimize','metal'),minStyle:'fire'});
    assert.throws(()=>lm(source(),'metal',{workflow:restored}),e=>e.issues?.some(i=>i.code==='minVelocity'));
});

test('normalized LAMMPS frames can cross the workbenches without a second factor of 1000',()=>{
    const fs=baseVel('angstrom/fs');
    const raw=fromData(lm(fs,'metal'));
    const input={...raw,sourceUnits:'metal',lammps:true,pbc:[true,true,true],pbcKnown:[true,true,true],
        atoms:raw.atoms.map(a=>({...a,element:'Si'}))};
    const converted=velocityFrame(input);
    for(const f of [input,converted]){
        approx(read('POSCAR',file(vp(f),'POSCAR')).atoms[0].velocity[0],.001);
        approx(readCp2kInput(cp(f).text).inlineVelocities[0][0],.001/21.876912621569773);
        approx(fromData(lm(f,'metal')).atoms[0].velocity[0],1);
        approx(fromData(lm(f,'real')).atoms[0].velocity[0],.001);
    }
    for(const velocity of ['keep','auto','convert']){
        assert.throws(()=>lm({...input,velocityUnit:'angstrom/fs'},'real',{velocity}),e=>e.code==='velocityUnits');
        assert.throws(()=>lm({...fs,velocityUnit:'invalid'},'real',{velocity}),e=>e.code==='velocityUnits');
    }
});

test('quick NVE shows initial temperature whenever Auto will draw new velocities',()=>{
    const showsT=frame=>inputFields('lammps',{job:'nve'},{frame}).includes('temperature');
    const cp=source(),canonical=velocityFrame(cp);
    for(const frame of [cp,canonical,{...canonical,velocitySource:'vasp'},discardVelocities(cp)])
        assert.equal(showsT(frame),true);
    assert.equal(showsT(baseVel('angstrom/fs')),false);
});

test('the original VASP velocity basis survives a cell edit and diagonal or matrix replication',()=>{
    const p=['two sites','1','12 0 0','0 12 0','0 0 12','Si','2','Cartesian',
        '1 2 3','4 5 6','Direct','0.00025 0 0','-0.00025 0 0',''].join('\n');
    const f=parseStructure(p,'poscar',{readVelocities:true}).getFrame(0),orig=structuredClone(f);
    const edited=transformCell(f,{cell:[[24,0,0],[0,12,0],[0,0,12]],preserve:'fractional'}).frame;
    const frames=[f,edited,buildSupercell(f,[2,1,1]).frame,
        matrixSupercell(f,[[1,1,0],[0,1,0],[0,0,1]]).frame];
    for(const item of frames){
        const converted=velocityFrame(item,{potim:1.5});
        for(const [i,a] of item.atoms.entries()){
            const [x,y,z]=converted.atoms[i].velocity;
            approx(x,Math.sign(a.velocity[0])*.002);approx(y,0);approx(z,0);
        }
        approx(fromData(lm(item,'metal',{velocityPotim:1.5})).atoms[0].velocity[0],2);
        approx(read('POSCAR',file(vp(item,{mdSourceDt:1.5}),'POSCAR')).atoms[0].velocity[0],.002);
        approx(readCp2kInput(cp(item,{velocityPotim:1.5}).text).inlineVelocities[0][0],.002/21.876912621569773);
        assert.ok(!('velocityCell' in converted));
        assert.ok(!('velocityCell' in discardVelocities(item)));
    }
    assert.deepEqual(f,orig);
});

test('a normalized metal trajectory returns to native units on data export exactly once',()=>{
    const data=lm(baseVel('angstrom/fs',.002),'metal').data;
    const options={types:'1=Si',units:'metal',boundary:'ppp'};
    const f=read('initial.data',data,options),before=structuredClone(f);
    approx(f.atoms[0].velocity[0],.002);
    const result=exportStructure(f,'lammps-data',{precision:10});
    assert.match(result.text,/units: metal/);
    approx(parseStructure(result.text,'lammps-data').getFrame(0).atoms[0].velocity[0],2);
    approx(read('reopened.data',result.text,options).atoms[0].velocity[0],.002);
    approx(read('reopened.xyz',exportStructure(f,'extxyz',{precision:10}).text).atoms[0].velocity[0],.002);
    assert.deepEqual(f,before);
});

function sourceDump(units,columns='vx vy vz',first='2 0 0',last='-2 0 0',scale=1){
    return ['ITEM: UNITS',units,'ITEM: TIMESTEP','0','ITEM: NUMBER OF ATOMS','2','ITEM: BOX BOUNDS pp pp pp',
        ...Array(3).fill('0 '+12/scale),'ITEM: ATOMS id type element x y z '+columns,
        '1 1 Si '+1/scale+' 0 0 '+first,'2 1 Si '+2/scale+' 0 0 '+last,''].join('\n');
}

test('LAMMPS dump to workbench and native data: all seven dimensional unit styles retain length and velocity',()=>{
    // https://docs.lammps.org/units.html
    for(const [units,length,time] of [['real',1,1],['metal',1,1000],['electron',.529177210544,1],
        ['cgs',1e8,1e15],['si',1e10,1e15],['micro',1e4,1e9],['nano',10,1e6]]){
        const f=read('run.lammpstrj',sourceDump(units,undefined,undefined,undefined,length));
        approx(f.atoms[0].velocity[0],2*length/time);
        approx(f.atoms[0].position[0],1);
        const text=exportStructure(f,'lammps-data',{precision:16}).text;
        const raw=parseStructure(text,'lammps-data').getFrame(0);
        assert.equal(raw.sourceUnits,units);
        approx(raw.atoms[0].velocity[0],2);
        approx(raw.atoms[1].velocity[0],-2);
        assert.ok(Math.abs(raw.atoms[0].position[0]*length-1)<1e-9);
    }
});

test('partial, non-finite and conflicting velocity evidence never leaks into .data or ExtXYZ',()=>{
    for(const text of [sourceDump('metal','vx vy','2 0','-2 0'),sourceDump('metal','vx vy vz','NaN 0 0')]){
        const f=parseStructure(text,'lammps-dump').getFrame(0);
        assert.ok(f.unreadVelocity);
        assert.throws(()=>velocityFrame(f),/速度/);
        assert.throws(()=>read('run.lammpstrj',text),/速度/);
        assert.ok(read('run.lammpstrj',text,{ignore:true}).atoms.every(a=>a.velocity==null));
        for(const fmt of ['lammps-data','extxyz']){
            const result=exportStructure(f,fmt);
            assert.match(result.warnings.join(' '),/不含原子速度/);
            assert.doesNotMatch(result.text,/Velocities|velocity:R:3/);
        }
    }
    const sparse=baseVel('angstrom/fs');
    delete sparse.atoms[0].velocity[1];
    for(const fmt of ['lammps-data','extxyz']){
        const result=exportStructure(sparse,fmt);
        assert.match(result.warnings.join(' '),/速度/);
        assert.doesNotMatch(result.text,/Velocities|velocity:R:3/);
    }
    const conflict={...baseVel('angstrom/fs'),lammps:true,pbcKnown:[true,true,true],sourceUnits:'metal'};
    for(const fmt of ['lammps-data','extxyz']){
        const result=exportStructure(conflict,fmt);
        assert.match(result.warnings.join(' '),/不含原子速度/);
        assert.doesNotMatch(result.text,/Velocities|velocity:R:3/);
    }
});
