import test from 'node:test';
import assert from 'node:assert/strict';
import {generateDoping,packDopingVariants,substituteSites} from '../web/structure/doping.mjs';
import {exportStructure,parseStructure} from '../web/structure/index.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {hasFrameVelocities,velocityFrame} from '../web/structure/potential-velocity.mjs';

const frameOf=(cell,positions,origin=[0,0,0])=>({cell,origin,units:'angstrom',pbc:[true,true,true],
    atoms:positions.map((site,i)=>({id:i+1,element:'Si',position:coordinateTransform(cell,origin).toCartesian(site)}))});
const fcc=origin=>frameOf([[4,0,0],[0,4,0],[0,0,4]],[[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]],origin);
const settings={from:'Si',to:'Ge',mode:'auto',count:1,requested:10,seed:47,symmetry:false,tolerance:.001,basis:'lattice'};

test('site substitution keeps coordinates, IDs and constraint axes, and removes stale calculation results',()=>{
    const source=fcc();
    Object.assign(source.atoms[0],{movable:[false,true,false],type:1,mass:28,charge:2,force:[1,1,1],moment:2});
    source.atoms[1].force=[3,3,3];
    const changed=substituteSites(source,'si','ge',[0]);
    assert.equal(source.atoms[0].element,'Si');
    assert.equal(changed.atoms[0].element,'Ge');
    assert.deepEqual(changed.atoms[0].position,source.atoms[0].position);
    assert.deepEqual(changed.atoms[0].movable,[false,true,false]);
    assert.equal(changed.atoms[0].id,1);
    assert.ok(changed.atoms.every(atom=>!Object.hasOwn(atom,'force')));
    assert.equal(changed.atoms[0].type,undefined);
    const output=exportStructure(changed,'poscar',{constraintBasis:'lattice'});
    assert.match(output.text,/F T F/);
    assert.ok(output.warnings.some(warning=>warning.includes('POTCAR')));
    assert.equal(parseStructure(output.text,'poscar').getFrame(0).atoms.filter(atom=>atom.element==='Ge').length,1);
    assert.throws(()=>substituteSites(source,'Si','Si',[0]),/不同/);
});

test('substitution drops only replaced CP2K velocities before any MD export',()=>{
    const frame=parseStructure('&FORCE_EVAL\n&SUBSYS\n&CELL\nABC 12 12 12\n&END CELL\n&COORD\nSi 1 2 3\nSi 4 5 6\n&END COORD\n&VELOCITY\n0.001 0 0\n-0.001 0 0\n&END VELOCITY\n&END SUBSYS\n&END FORCE_EVAL\n','cp2k-input').getFrame(0);
    const cp2k=(f,initialVelocity='frame')=>buildCp2kInput(f,{...defaultCp2kOptions(f,'pair'),run:'MD',steps:3,stride:1,initialVelocity});
    const vasp=f=>buildVaspProject(f,{job:'nve',mdVelocity:'frame'});
    const lammps=f=>buildLammpsProject(f,{job:'nve',units:'metal',masses:f.atoms[0].element===f.atoms[1].element?'28.085':'72.63 28.085',velocity:'convert'});
    assert.match(cp2k(frame).text,/&VELOCITY/);
    assert.doesNotThrow(()=>vasp(frame));
    assert.match(lammps(frame).data,/Velocities/);
    for(const source of [frame,velocityFrame(frame)]){
        const before=structuredClone(source);
        const edited=substituteSites(source,'Si','Ge',[0]);
        assert.equal(edited.atoms[0].cp2kVelocity,undefined);
        assert.equal(edited.atoms[0].velocity,undefined);
        assert.deepEqual(edited.atoms[1],source.atoms[1]);
        assert.ok(edited.losses.some(x=>x.includes('速度')));
        assert.throws(()=>cp2k(edited),/速度/);
        assert.throws(()=>vasp(edited),/mdVelocityMissing/);
        assert.throws(()=>lammps(edited),/velocities are missing/i);
        assert.doesNotMatch(cp2k(edited,'default').text,/&VELOCITY/);
        const all=substituteSites(source,'Si','Ge',[0,1]);
        assert.equal(hasFrameVelocities(all),false);
        assert.deepEqual(source,before);
    }
});

test('small spaces terminate exactly and seeded sampling is reproducible without duplicate site sets',async()=>{
    const frame=fcc();
    const all=await generateDoping(frame,{...settings,count:2});
    assert.equal(all.variants.length,6);
    assert.equal(all.exhausted,true);
    assert.equal(new Set(all.variants.map(sites=>sites.join(','))).size,6);
    const selected=await generateDoping(frame,{...settings,mode:'manual',selected:[3,1],requested:1});
    assert.deepEqual(selected.variants,[[1,3]]);
    const large=frameOf([[200,0,0],[0,10,0],[0,0,10]],Array.from({length:100},(_,i)=>[i/100,0,0]));
    const config={...settings,count:8,requested:12};
    const first=await generateDoping(large,config), second=await generateDoping(large,config);
    assert.deepEqual(first.variants,second.variants);
    assert.equal(first.variants.length,12);
    const controller=new AbortController();
    await assert.rejects(generateDoping(large,config,{signal:controller.signal,progress:()=>controller.abort()}),{name:'AbortError'});
});

test('symmetry merges equivalent site combinations and respects anisotropic fixed axes',async()=>{
    const frame=fcc([.3,-1,1]);
    const result=await generateDoping(frame,{...settings,symmetry:true,count:2});
    assert.equal(result.variants.length,1);
    for (const atom of frame.atoms) atom.movable=[false,true,true];
    const constrained=await generateDoping(frame,{...settings,symmetry:true,count:2});
    assert.equal(constrained.variants.length,2);
    const hex=frameOf([[4,0,0],[-2,2*Math.sqrt(3),0],[0,0,7]],[[.3,.1,.18],[-.1,.2,.18],[-.2,-.3,.18],[0,0,0]]);
    hex.atoms[3].element='O';
    const skew=await generateDoping(hex,{...settings,symmetry:true});
    assert.equal(skew.variants.length,1);
});

test('existing POSCAR variants match sites despite species reordering and exclude symmetry equivalents',async()=>{
    const frame=fcc();
    const old=exportStructure(substituteSites(frame,'Si','Ge',[1]),'poscar',{constraintBasis:'lattice'}).text;
    const references=[{name:'reference.vasp',text:old}];
    const exact=await generateDoping(frame,{...settings,references});
    assert.equal(exact.variants.length,3);
    assert.equal(exact.variants.some(sites=>sites[0]===1),false);
    const equivalent=await generateDoping(frame,{...settings,symmetry:true,references});
    assert.equal(equivalent.variants.length,0);
    assert.equal(equivalent.exhausted,true);
    await assert.rejects(generateDoping(frame,{...settings,count:2,references}),/reference.vasp.*替换数量/);
    const invalid=fcc();invalid.atoms[0].occupancy=.5;
    await assert.rejects(generateDoping(invalid,settings),/部分占位/);
});

test('PDB substitution clears its old formal or embedded charge and keeps the residue site',()=>{
    const source=fcc();
    source.atoms[0].pdb={name:' SI ',record:'HETATM',charge:'2+',chargeOccupancy:-.12,residue:'ION',sequence:5};
    source.atoms[1].pdb={name:' SI2',record:'HETATM',charge:'1-',residue:'ION',sequence:6};
    const frame=substituteSites(source,'Si','Ge',[0]);
    assert.equal(source.atoms[0].pdb.charge,'2+');
    assert.deepEqual(frame.atoms[0].pdb,{record:'HETATM',residue:'ION',sequence:5});
    const roundTrip=parseStructure(exportStructure(frame,'pdb').text,'pdb').getFrame(0);
    assert.equal(roundTrip.atoms[0].pdb.charge,'');
    assert.equal(roundTrip.atoms[1].pdb.charge,'1-');
    assert.equal(roundTrip.atoms[0].pdb.sequence,5);
});

test('doping ZIP preserves precision, constraints and exact parent IDs, with cancellable packing',async()=>{
    const source=fcc();
    source.atoms[0].id='9007199254740993';
    for (const atom of source.atoms) atom.movable=[false,true,true];
    const result=await generateDoping(source,{...settings,mode:'manual',selected:[0,1],requested:1});
    const options={prefix:'SiGe',start:12,format:'poscar',precision:6,constraintBasis:'lattice'};
    const progress=[];
    const {name,bytes}=await packDopingVariants(source,result,options,{progress:(done,total)=>progress.push([done,total])});
    assert.equal(name,'SiGe-doping.zip');
    assert.deepEqual(progress,[[1,2],[2,2]]);
    const zip=Buffer.from(bytes), entries=new Map();
    for (let offset=0;zip.readUInt32LE(offset)===0x04034b50;) {
        const size=zip.readUInt32LE(offset+18), nameLength=zip.readUInt16LE(offset+26);
        const start=offset+30, end=start+nameLength, data=end+zip.readUInt16LE(offset+28);
        entries.set(zip.toString('utf8',start,end),zip.toString('utf8',data,data+size));
        offset=data+size;
    }
    const poscar=entries.get('SiGe-12.vasp');
    assert.match(poscar,/0\.500000\s+0\.500000\s+0\.000000\s+F T T/);
    assert.equal(parseStructure(poscar,'poscar').getFrame(0).atoms.filter(atom=>atom.element==='Ge').length,2);
    assert.match(entries.get('manifest.tsv'),/SiGe-12\.vasp\t\["9007199254740993",2\]/);
    const controller=new AbortController();
    await assert.rejects(packDopingVariants(source,result,options,{signal:controller.signal,progress:()=>controller.abort()}),{name:'AbortError'});
    await assert.rejects(packDopingVariants(source,result,{...options,format:'extxyz'}),/不同的坐标基/);
});

test('clearing a known element clears site chemistry even before a placeholder is reassigned',async()=>{
    const {editSiteElement}=await import('../web/structure/doping.mjs');
    const atom={id:7,element:'Si',position:[1,0,0],velocity:[1,2,3],type:5,mass:28,label:'Si1',charge:1};
    const source={atoms:[atom,{id:2,element:'O',position:[0,0,0],force:[1,1,1]}]};
    const empty=editSiteElement(source,0,'X');
    const ge=editSiteElement(empty,0,'Ge');
    assert.deepEqual(ge.atoms[0],{id:7,element:'Ge',position:[1,0,0]});
    assert.equal(ge.atoms[1].force,undefined);
    assert.equal(empty.atoms[0].element,'X');
    assert.deepEqual(source.atoms[0].velocity,[1,2,3]);
    assert.equal(editSiteElement(source,0,'Si'),source);
    const unidentified={atoms:[{...atom,element:'X'}]};
    const identified=editSiteElement(unidentified,0,'Si');
    assert.deepEqual(identified.atoms[0],atom);
    assert.equal(unidentified.atoms[0].element,'X');
    assert.throws(()=>substituteSites(source,'Si','X',[0]));
});
