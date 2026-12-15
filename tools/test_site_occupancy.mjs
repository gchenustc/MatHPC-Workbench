import assert from 'node:assert/strict';
import test from 'node:test';
import {parseStructure,exportWorkbenchStructure} from '../web/structure/index.mjs';
import {exportCp2kPair} from '../web/structure/cp2k-input.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kEditableProject} from '../web/structure/cp2k-workflows.mjs';
import {indexCp2kProject,stageCp2kGeometry} from '../web/structure/cp2k-project.mjs';
import {structurePreflight} from '../web/structure/structure-preflight.mjs';
import {standardizeCrystal} from '../web/structure/standardize.mjs';
import {enumerateDefects} from '../web/structure/defect-enumeration.mjs';
import {generateDoping} from '../web/structure/doping.mjs';
import {waterLayerCandidates,buildWaterLayer} from '../web/structure/water-layer.mjs';

// Synthetic 8 Å cube: C occupancy 1/4 + O occupancy 1 = 1.25, not two full atoms.
// Fields 55–60: https://www.wwpdb.org/documentation/file-format-content/format33/sect9.html
const pdb="CRYST1    8.000    8.000    8.000  90.00  90.00  90.00 P 1           1\nHETATM    1  C   MOL     1       1.000   2.000   1.000  0.25  0.00           C  \nHETATM    2  O   MOL     1       4.000   3.000   4.000  1.00  0.00           O  \nEND\n";
const get=text=>parseStructure(text,'pdb').getFrame(0);
const weights=frame=>frame.atoms.map(a=>a.occupancy);
const partial=get(pdb),full=get(pdb.replace('  0.25','  1.00'));

test('PDB retains the occupancy; XYZ formats report loss, and CP2K writers reject partial sites',()=>{
    const before=structuredClone(partial);
    assert.deepEqual(weights(partial),[.25,1]);
    assert.equal(weights(partial).reduce((sum,v)=>sum+v,0),1.25);
    assert.deepEqual(weights(get(exportWorkbenchStructure(partial,'pdb').text)),[.25,1]);
    for(const format of ['xyz','extxyz']){
        const {warnings}=exportWorkbenchStructure(partial,format);
        assert.ok(warnings.some(note=>note.includes('丢失占有率')));
        const issue=structurePreflight(partial,{format}).warnings.find(x=>x.code==='occupancy-loss');
        assert.deepEqual(issue.indices,[0]);
    }
    assert.deepEqual(structurePreflight(partial,{format:'cp2k'}).errors.find(x=>x.code==='occupancy').indices,[0]);
    for(const scaled of [true,false]){
        assert.throws(()=>exportWorkbenchStructure(partial,'cp2k',{scaled,precision:10}),/完整占位/);
        assert.throws(()=>exportCp2kPair(partial,{scaled,precision:10,includeFixed:false,includeCell:false}),/完整占位/);
    }
    assert.throws(()=>buildCp2kInput(partial,defaultCp2kOptions(partial)),/完整占位/);
    assert.deepEqual(partial,before);
});

test('full and implicit occupancy still support CP2K; a separately recorded charge is not a site weight',()=>{
    const absent=get(pdb.replace('  0.25','      '));
    absent.atoms[0].pdb.chargeOccupancy=-.7;
    for(const frame of [full,absent]){
        assert.match(exportCp2kPair(frame,{precision:10}).files[0].text,/&COORD/);
        assert.match(buildCp2kInput(frame,defaultCp2kOptions(frame)).text,/&COORD/);
        assert.ok(!exportWorkbenchStructure(frame,'extxyz').warnings.some(note=>note.includes('占有率')));
        assert.ok(!structurePreflight(frame,{format:'cp2k'}).issues.some(x=>x.code==='occupancy'));
    }
    for(const occupancy of [0,.5,1.01,NaN,Infinity,null]){
        const frame=structuredClone(full);frame.atoms[0].occupancy=occupancy;
        assert.throws(()=>exportCp2kPair(frame,{precision:10}),/完整占位/);
    }
});

test('CP2K project coordinate sync cannot bypass occupancy guard by omitting fixed groups',async()=>{
    const input=buildCp2kInput(full,defaultCp2kOptions(full)).text;
    const read=async()=>input;
    const project=await readCp2kEditableProject('/fixture/occ.inp',read);
    const index=indexCp2kProject(project);
    const stage=(frame,options)=>stageCp2kGeometry({project,index,system:index.systems[0],baseline:full,frame,read,options});
    await assert.rejects(stage(partial,{coordinates:true}),/完整占位/);
    assert.equal((await stage(full,{coordinates:true})).atomCount,2);
    assert.equal((await stage(partial,{projectName:'Renamed'})).atomCount,2);
});

// Synthetic P1 slab: the two rows alone do not imply two fully occupied sites.
const slab=marker=>parseStructure(['data_test','_cell_length_a 6','_cell_length_b 6','_cell_length_c 22',
    '_cell_angle_alpha 90','_cell_angle_beta 90','_cell_angle_gamma 90',"_space_group_name_H-M_alt 'P 1'",
    'loop_','_atom_site_type_symbol','_atom_site_fract_x','_atom_site_fract_y','_atom_site_fract_z',
    ...(marker ? ['_atom_site_occupancy','Si 0 0 .25 '+marker,'O .5 .5 .25 1'] : ['Si 0 0 .25','O .5 .5 .25'])
].join('\n'),'cif').getFrame(0);

test('standard cells cannot silently turn unknown CIF or partial PDB sites into full atoms',async()=>{
    for(const frame of [slab('?'),slab('.'),partial]){
        const before=structuredClone(frame);
        assert.throws(()=>exportWorkbenchStructure(frame,'poscar'));
        await assert.rejects(standardizeCrystal(frame,.001),/占位/);
        assert.deepEqual(frame,before);
    }
    for(const frame of [slab('1'),slab(),full]){
        const result=await standardizeCrystal(frame,.001);
        for(const cell of [result.primitive,result.conventional]){
            const saved=exportWorkbenchStructure(cell,'poscar');
            const reread=parseStructure(saved.text,'poscar').getFrame(0);
            assert.equal(reread.atoms.length,cell.atoms.length);
            // A centered conventional cell may have more atoms; compare each species per unit volume.
            for(const {element} of frame.atoms){
                const count=reread.atoms.filter(a=>a.element===element).length;
                assert.ok(Math.abs(count*result.original.volume/cell.standardization.volume-1)<1e-9);
            }
        }
    }
});

test('unknown CIF sites block ordered previews before symmetry or water placement',async()=>{
    const defects={kind:'vacancy',host:'Si',tolerance:.001};
    const dopant={from:'Si',to:'Ge',mode:'auto',count:1,requested:1,seed:47,symmetry:false,tolerance:.001,basis:'lattice'};
    const layer={confirmSlab:true,waterCount:1,thickness:6,targetDensity:1,targetSalt:0};
    for(const frame of [slab('?'),slab('.')]){
        assert.equal(frame.atoms[0].occupancy,null);
        const before=structuredClone(frame);
        await assert.rejects(enumerateDefects(frame,defects,{run:()=>assert.fail('unexpected symmetry run')}),/占位/);
        await assert.rejects(generateDoping(frame,dopant),/占位/);
        assert.throws(()=>waterLayerCandidates(frame,layer),/占位/);
        assert.throws(()=>buildWaterLayer(frame,{...layer,tr:(_,en)=>en}),/occupanc/i);
        assert.deepEqual(frame,before);
    }
    for(const frame of [slab('1'),slab()]){
        assert.equal((await enumerateDefects(frame,defects,{run:standardizeCrystal})).candidates.length,1);
        assert.equal((await generateDoping(frame,dopant)).variants.length,1);
        assert.ok(waterLayerCandidates(frame,layer).candidates.length);
        assert.equal(buildWaterLayer(frame,layer).frame.atoms.length,5);
    }
});
