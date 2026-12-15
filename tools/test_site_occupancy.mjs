import assert from 'node:assert/strict';
import test from 'node:test';
import {parseStructure,exportWorkbenchStructure} from '../web/structure/index.mjs';
import {exportCp2kPair} from '../web/structure/cp2k-input.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kEditableProject} from '../web/structure/cp2k-workflows.mjs';
import {indexCp2kProject,stageCp2kGeometry} from '../web/structure/cp2k-project.mjs';
import {structurePreflight} from '../web/structure/structure-preflight.mjs';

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
