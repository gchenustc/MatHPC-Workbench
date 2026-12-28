import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {run,skip} from './wb10-lammps-native.mjs';
import {beforeRestartChecks} from './lammps-restart-baseline.mjs';
import {parseXyz} from '../web/structure/md.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';

const simple=(units='lj')=>({cell:[[8,0,0],[0,8,0],[0,0,8]],origin:[-2,-2,-2],
    pbc:[true,true,true],pbcKnown:[true,true,true],sourceUnits:units,units:units==='lj'?'native':'angstrom',
    atoms:[
        {id:1,type:1,element:'Ar',mass:1,position:[-1,-1,0],velocity:[0,0,0]},
        {id:2,type:2,element:'Ne',mass:3,position:[3,3,4],velocity:[0,0,0]}
    ]});
const setting=(job='nve',units='lj')=>({job,units,velocity:'keep',version:'22Jul2025 Update 4',
    packages:'none',thermo:1,dt:0.001,steps:4});
const density={densityEnabled:true,densityAxis:'x',densityBins:4,densityEvery:1,densityRepeat:2,densityFrequency:2};
const cell={boxRelax:true,boxMode:'iso',boxVmax:.001};
const hash=text=>createHash('sha256').update(text).digest('hex');

const baseline={
    "minimize": "e9943453d2233c49b5b180b4096baa23b58d49037c9b29c5b50d84c206b2abd1",
    "nve": "f6d162401d63c772d270e0c7aeaa874cffb25e659608d7b0b8cf4d4758a9c3f8",
    "nvt": "e6a3b44d330c82e723e58e05827148ba3c81cce0c22d893f56679c0ac6dc6bb2",
    "npt": "b654f363336a698dd9e259f2a13ef0c47e33a75ee59a52f60a80bfb331971a30",
    "run0": "0891b07e308ed494afd51e9d21b6a818fbd46bc84f09960add2d3ecfc7676775",
    "motions": "7dfedbf2d0a9f25b86468ecdd9066eb89c865555913d30364aacd65c323c694d"
};

const reject=(frame,settings,code,field)=>assert.throws(()=>build(frame,settings),e=>e.code===code&&(!field||e.field===field));
const near=(v,target,tol=1e-10)=>assert.ok(Number.isFinite(v)&&Math.abs(v-target)<tol,v+' vs '+target);

test('WB10 defaults and motion files match the pinned baseline apart from checked continuation additions',()=>{
    const f=simple(),copy=structuredClone(f);
    for(const job of ['minimize','nve','nvt','npt','run0']){
        const p=build(f,{...setting(job),boxRelax:false,boxVmax:'0; invalid',
            densityEnabled:false,densityAxis:'incorrect',densityEvery:-1});
        assert.equal(hash(JSON.stringify(p.files)),baseline[job]);
        assert.equal(p.outputSchedule.boxRelax,undefined);
        assert.equal(p.outputSchedule.density,undefined);
    }
    const p=build(f,{...setting(),steps:4,restart:2,rdfEnabled:true,rdfEvery:1,rdfRepeat:2,rdfFrequency:2,rdfBins:8,
        msdEnabled:true,msdEvery:1,msdCom:true,vacfEnabled:true,vacfEvery:1});
    // Step 4, two atoms, final checkpoint, RDF, MSD and VACF.
    const files=beforeRestartChecks(p.files,'d5a8891ecbe5df1accf3d5fb18cdb4983be89983fa164f78594fc424ff9de7d9');
    assert.equal(hash(JSON.stringify(files)),baseline.motions);
    assert.deepEqual(f,copy);
});

test('#23 isolated cell modes, pressure units, virial and runtime-only output',()=>{
    const f=simple(),before=build(f,setting('minimize'));
    const p=build(f,{...setting('minimize'),...cell,boxTarget:-0.4,boxTargetY:'unused',boxWriteData:true});
    assert.equal(p.data,before.data);
    assert.equal(p.requiredPackages.length,0);
    assert.deepEqual(p.files.map(x=>x.name),before.files.map(x=>x.name));
    assert.match(p.script,/^fix wbCellRelax all box\/relax iso -0.4 vmax 0.001\nthermo_modify press wbCellRelax_press\nminimize [^\n]+\nthermo_modify press thermo_press\nunfix wbCellRelax\nwrite_data relaxed-cell\.data nocoeff$/m);
    assert.match(p.script,/thermo_style custom .+ lx ly lz pxx pyy pzz/);
    assert.doesNotMatch(p.script,/\b(?:velocity|timestep|run)\s|\bfix .+ npt/);
    assert.equal(p.outputSchedule.boxRelax.pressureUnit,'ε/σ³');
    for(const [units,unit] of [['metal','bar'],['real','atm']]){
        const axes=build(simple(units),{...setting('minimize',units),...cell,minStyle:'sd',boxMode:'axes',
            boxTarget:1.4,boxTargetY:-2,boxTargetZ:3.5});
        assert.match(axes.script,/^fix wbCellRelax all box\/relax x 1.4 y -2 z 3.5 couple none vmax 0.001$/m);
        assert.doesNotMatch(axes.script,/write_data/);
        assert.equal(axes.outputSchedule.boxRelax.pressureUnit,unit);
    }
});

test('#23 rejects unsupported minimizers, cell, bounds and aliases without changing the frame',()=>{
    const f=simple(),active={...setting('minimize'),...cell};
    for(const minStyle of ['fire','quickmin'])reject(f,{...active,minStyle},'boxMinStyle','minStyle');
    reject(f,{...active,job:'nve'},'boxJob','job');
    reject(f,{...active,boundary:'p p f'},'boxBoundary','boundary');
    reject({...f,pbcKnown:[true,false,true]},active,'boxSourcePbc','boxRelax');
    reject({...f,pbc:[true,true,false]},active,'boxSourcePbc','boxRelax');
    reject({...f,pbcKnown:undefined,warnings:['ExtXYZ pbc is absent; a supplied Lattice defaults to periodic on all axes.']},
        active,'boxSourcePbc','boxRelax');
    reject({...f,pbcKnown:undefined,lammps:true},active,'boxSourcePbc','boxRelax');
    reject({...f,cell:[[8,0.5,0],[0,8,0],[0,0,8]]},active,'boxGeometry','boxRelax');
    for(const boxVmax of [1e-9,.010001])reject(f,{...active,boxVmax},'boxVmax','boxVmax');
    reject(f,{...active,boxVmax:0},'number','boxVmax');
    reject(f,{...active,boxMode:'axes',boxTargetY:'0\nclear'},'number','boxTargetY');
    const external={...active,units:'metal',pair:'eam/alloy',potential:'rELAXED-CELL.DATA',elements:'Ar Ne',packages:'MANYBODY'};
    reject(simple('metal'),{...external,boxWriteData:true},'boxFileConflict','potential');
    assert.ok(build(simple('metal'),{...external,boxWriteData:false}).outputSchedule.boxRelax);
    assert.ok(build(f,active).outputSchedule.boxRelax);
});

test('#23 uses actual source provenance: implicit ExtXYZ, explicit slab, and POSCAR',()=>{
    const f=(pbc='')=>parseXyz('2\nLattice="8 0 0 0 8 0 0 0 8" '+pbc+'\nAr 1 1 1\nAr 2 2 2\n').getFrame(0);
    const active={job:'minimize',units:'metal',masses:'39.948',...cell};
    assert.deepEqual(f().pbc,[true,true,true]);
    reject(f(),active,'boxSourcePbc','boxRelax');
    const slab=f('pbc="T T F"');
    assert.deepEqual(slab.pbc,[true,true,false]);
    reject(slab,active,'boxSourcePbc','boxRelax');
    assert.ok(build(f('pbc="T T T"'),active).outputSchedule.boxRelax);
    const poscar=parseVasp('synthetic Ar frame\n1\n8 0 0\n0 8 0\n0 0 8\nAr\n2\nDirect\n0.125 0.125 0.125\n0.25 0.25 0.25\n').getFrame(0);
    assert.ok(build(poscar,active).outputSchedule.boxRelax);
});

test('#24 fixed physical bin volume, independent time blocks and two density meanings',()=>{
    const f=simple(),a=build(f,{...setting(),...density,boundary:'p p f'});
    assert.equal(a.data,build(f,{...setting(),boundary:'p p f'}).data);
    assert.deepEqual(a.outputSchedule.thermoColumns,build(f,setting()).outputSchedule.thermoColumns);
    assert.match(a.script,/^compute wbDensityBins all chunk\/atom bin\/1d x lower 0.25 units reduced nchunk once ids every compress no discard yes$/m);
    assert.match(a.script,/^fix wbDensity all ave\/chunk 1 2 2 wbDensityBins density\/number norm sample ave one file density-profile\.dat/m);
    assert.equal(a.outputSchedule.density.densityUnit,'σ⁻³');
    assert.equal(a.outputSchedule.density.coordinateUnit,'fractional');
    assert.equal(a.outputSchedule.density.firstCompleteStep,2);
    assert.equal(a.outputSchedule.density.blockCount,2);
    assert.ok(a.files.every(f=>f.name!=='density-profile.dat'));
    const stepZero=build(f,{...setting(),...density,densityRepeat:1});
    assert.equal(stepZero.outputSchedule.density.firstCompleteStep,0);
    assert.equal(stepZero.outputSchedule.density.blockCount,3);
    for(const units of ['lj','metal','real']){
        const p=build(simple(units),{...setting('nvt',units),...density,densityKind:'mass',densityAxis:'z'});
        assert.match(p.script,/density\/mass/);
        assert.equal(p.outputSchedule.density.densityUnit,units==='lj'?'m/σ³':'g/cm³');
    }
});

test('#24 rejects changing cells, unsupported continuation, short windows and aliases; settings recover',()=>{
    const f=simple(),active={...setting(),...density};
    for(const job of ['npt','minimize','run0'])reject(f,{...active,job},'densityJob','job');
    reject(f,{...active,restart:2},'densityRestart','restart');
    reject(f,{...active,boundary:'p p s'},'densityBoundary','boundary');
    reject({...f,cell:[[8,1,0],[0,8,0],[0,0,8]]},active,'densityGeometry','densityEnabled');
    for(const bins of [1,3,257])reject(f,{...active,densityBins:bins},'densityBins','densityBins');
    reject(f,{...active,densityAxis:'z\nclear'},'invalidOption','densityAxis');
    reject(f,{...active,densityRepeat:3},'densitySchedule','densityFrequency');
    reject(f,{...active,densityEvery:2,densityRepeat:1,densityFrequency:3},'densitySchedule','densityFrequency');
    reject(f,{...active,densityRepeat:1,steps:1},'densityShort','densityFrequency');
    const external={...active,units:'metal',pair:'eam/alloy',potential:'Density-Profile.DAT',elements:'Ar Ne',packages:'MANYBODY'};
    reject(simple('metal'),external,'densityFileConflict','potential');
    assert.ok(build(simple('metal'),{...external,densityEnabled:false}));
    assert.ok(build(f,active).outputSchedule.density);
});

test('#23 LAMMPS on a synthetic FCC lattice changes equal box lengths and writes final data', {skip},()=>{
    const f=simple();f.cell=[[8,0,0],[0,8,0],[0,0,8]];f.origin=[0,0,0];f.atoms=[];
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)for(let k=0;k<4;k++)
        for(const [x,y,z] of [[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]])
            f.atoms.push({id:f.atoms.length+1,type:1,element:'Ar',mass:1,position:[2*(i+x),2*(j+y),2*(k+z)]});
    const p=build(f,{...setting('minimize'),...cell,boxWriteData:true,boxTarget:.3,maxiter:100,maxeval:2000});
    const r=run(p,'23-cell');const data=r.read('relaxed-cell.data');
    const lengths=[...data.matchAll(/^([-+.\deE]+) ([-+.\deE]+) [xyz]lo [xyz]hi$/gm)].map(m=>Number(m[2])-Number(m[1]));
    assert.equal(lengths.length,3);
    assert.ok(Math.abs(lengths[0]-8)>1e-5);
    near(lengths[0],lengths[1]);near(lengths[0],lengths[2]);
    assert.match(data,/^256 atoms$/m);assert.doesNotMatch(data,/^\w+ Coeffs$/m);
    assert.match(r.log,/Lx\s+Ly\s+Lz\s+Pxx\s+Pyy\s+Pzz/);
    console.log('LAMMPS #23 initial 8, final '+lengths.join('/')+'; '+r.evidence);
});

function blocks(profile,bins){
    const lines=profile.trim().split(/\r?\n/).filter(line=>!line.startsWith('#'));
    const counts=[];
    for(let i=0;i<lines.length;i+=bins+1){
        const [step,n,total]=lines[i].trim().split(/\s+/).map(Number);
        assert.equal(n,bins);
        counts.push({step,total,rows:lines.slice(i+1,i+1+bins).map(line=>line.trim().split(/\s+/).map(Number))});
    }
    return counts;
}
test('#24 LAMMPS number and mass density integrate to counts and mass, including the t=0 case', {skip},()=>{
    for(const [kind,repeat] of [['number',2],['mass',1]]){
        const p=build(simple(),{...setting(),...density,densityKind:kind,densityRepeat:repeat});
        const out=run(p,'24-'+kind);
        const content=out.read('density-profile.dat');
        assert.match(content,/^# Chunk Center_x_fraction Ncount density_/m);
        const windows=blocks(content,4),vol=8**3/4,integrals=[];
        assert.deepEqual(windows.map(r=>r.step),repeat===1?[0,2,4]:[2,4]);
        for(const w of windows){
            near(w.total,2);
            assert.deepEqual(w.rows.map(r=>r.slice(0,3)),[[1,.125,1],[2,.375,0],[3,.625,1],[4,.875,0]]);
            const integrated=w.rows.reduce((sum,row)=>sum+row[3]*vol,0);
            near(integrated,kind==='number'?2:4);integrals.push(integrated);
        }
        console.log('LAMMPS #24 '+kind+' integrated '+integrals.join('/')+'; '+out.evidence);
    }
});
