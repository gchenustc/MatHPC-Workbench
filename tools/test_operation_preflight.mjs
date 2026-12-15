import test from 'node:test';
import assert from 'node:assert/strict';
import {operationPreflight} from '../web/structure/operation-preflight.mjs';
import {exportWorkbenchStructure} from '../web/structure/index.mjs';

// Synthetic, hand-countable 8 Å cube: two distinct sites and XYZ periodicity.
const frame={atoms:[{element:'C',id:1,position:[1,1,1]},{element:'O',id:2,position:[5,5,5]}],
    cell:[[8,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],units:'angstrom'};
const codes=(f,target,opt={})=>Object.values(operationPreflight(f,{target,...opt})).map(rows=>rows.map(row=>row.code));

test('same checks collect all issues without rewriting source metadata',()=>{
    const f=structuredClone(frame);
    f.atoms[0].occupancy=null;
    f.atoms[1].occupancy=.25;
    f.atoms[1].movable=[false,true,true];
    f.units='unknown';f.pbc=[true,false,true];f.pbcKnown=[false,true,true];
    const before=structuredClone(f);
    for(const target of ['standard','vacancy','substitution','poscar','cp2k','vasp-input']){
        const {errors}=operationPreflight(f,{target});
        assert.deepEqual(errors.map(i=>i.code),['occupancy','units','axes']);
        assert.match(errors[0].en,/1 unknown, 1 partial/);
        assert.match(errors[0].zh,/1 个位点未知、1 个位点部分占位/);
        if(target!=='cp2k')assert.match(errors[2].en,/X, Y/);
    }
    assert.deepEqual(codes(f,'standard')[1],['constraints']);
    assert.deepEqual(f,before);
});

test('legacy units, declared vs absent occupancy, geometry and PDB semantics',()=>{
    for(const target of ['standard','vacancy','substitution','poscar','cp2k','pdb','xyz','extxyz'])
        assert.deepEqual(codes(frame,target),[[],[]]);
    const f=structuredClone(frame);
    f.atoms[0].occupancy=.25;
    for(const target of ['pdb','xyz','extxyz']){
        assert.deepEqual(codes(f,target),[[],['occupancy']]);
        assert.ok(exportWorkbenchStructure(f,target).text);
    }
    f.atoms[0].occupancy=null;
    assert.deepEqual(codes(f,'pdb'),[['occupancy'],[]]);
    assert.throws(()=>exportWorkbenchStructure(f,'pdb'));
    delete f.atoms[0].occupancy;delete f.units;
    assert.deepEqual(codes(f,'poscar'),[[],['units']]);
    assert.ok(exportWorkbenchStructure(f,'poscar').text);
    assert.deepEqual(codes(f,'standard'),[['units'],[]]);
});

test('boundary and cell rules depend on the selected target and overrides',()=>{
    const slab={...frame,pbc:[true,true,false]};
    assert.deepEqual(codes(slab,'cp2k'),[[],[]]);
    assert.deepEqual(codes(slab,'poscar'),[['axes'],[]]);
    assert.deepEqual(codes(slab,'vasp-input',{threeD:true}),[[],['axes']]);
    const unknown={...frame,pbcKnown:[true,false,true]};
    assert.deepEqual(codes(unknown,'cp2k'),[['axes'],[]]);
    assert.throws(()=>exportWorkbenchStructure(unknown,'cp2k',{precision:10}),/周期边界/);
    assert.deepEqual(codes(unknown,'cp2k',{includeCell:false}),[[],['axes']]);
    assert.ok(exportWorkbenchStructure(unknown,'cp2k',{precision:10,includeCell:false}).files);
    assert.deepEqual(codes(unknown,'cp2k-input',{periodic:''}),[['axes'],[]]);
    assert.deepEqual(codes(unknown,'cp2k-input',{periodic:'XY'}),[[],['axes']]);
    const one={atoms:[frame.atoms[0]],pbc:[false,false,false],units:'angstrom'};
    assert.deepEqual(codes(one,'vacancy'),[['cell','axes','vacancy'],[]]);
    assert.deepEqual(codes(one,'cp2k',{scaled:true}),[['cell'],[]]);
    const fixed={...one,atoms:[{...one.atoms[0],movable:[false,false,false]}]};
    assert.deepEqual(codes(fixed,'cp2k'),[['cell'],[]]);
    assert.deepEqual(codes(fixed,'cp2k',{includeFixed:false}),[[],['constraints']]);
    assert.deepEqual(codes(one,'cp2k-input',{periodic:'NONE'}),[[],['cell']]);
    assert.deepEqual(codes({...frame,lammps:true,units:'unknown'},'lammps-data'),[[],['units','axes']]);
});
