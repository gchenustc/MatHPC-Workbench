// Node tests for explicitly supplied per-workbench LAMMPS metadata.
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLammpsSettings, lammpsConversionIssue, lammpsWarnings} from '../web/structure/lammps-settings.mjs';

function raw(){return {lammps:true,units:'native',sourceUnits:'lj',cell:[[2,0,0],[0,2,0],[0,0,2]],origin:[1,0,0],pbc:[false,false,false],pbcKnown:[false,false,false],atoms:[{id:1,type:1,element:'X',position:[1,2,3]}]};}
test('LAMMPS unit / boundary / type mapping are explicit, reversible and apply from raw frame',()=>{
 const f=raw(); const setting={lengthUnit:'custom',angstromPerUnit:2,pbc:[true,false,true],typeMap:{1:'Si'}};
 const scaled=applyLammpsSettings(f,setting);
 assert.equal(scaled.units,'angstrom'); assert.deepEqual(scaled.atoms[0].position,[2,4,6]); assert.deepEqual(scaled.cell[0],[4,0,0]);
 assert.deepEqual(scaled.origin,[2,0,0]);assert.deepEqual(scaled.pbc,[true,false,true]);assert.deepEqual(scaled.pbcKnown,[true,true,true]);assert.equal(scaled.atoms[0].element,'Si');
 assert.deepEqual(f.atoms[0].position,[1,2,3]); assert.deepEqual(f.pbcKnown,[false,false,false]);
 assert.throws(()=>applyLammpsSettings(scaled,setting),/原始帧/);
 assert.equal(lammpsConversionIssue(scaled,'poscar'),'此格式需要晶胞且三个方向均为周期边界。');
 assert.equal(lammpsConversionIssue(scaled,'xyz'),null);
});
test('unknown units/PBC/types block unsafe exports and errors are actionable',()=>{
 const f=applyLammpsSettings(raw());
 assert.equal(f.units,'native');assert.match(lammpsConversionIssue(f,'xyz'),/长度单位/);
 assert.match(lammpsConversionIssue({...f,units:'angstrom',atoms:f.atoms.map(a=>({...a,element:'Si'}))},'cif'),/周期边界条件/);
 assert.match(lammpsWarnings(f).join(' '),/长度单位|PBC|元素/);
 assert.throws(()=>applyLammpsSettings(raw(),{lengthUnit:'custom',angstromPerUnit:0}),/有限正数/);
 assert.throws(()=>applyLammpsSettings(raw(),{typeMap:{1:'Mystery'}}),/有效的化学元素/);
});
test('known LAMMPS units are scaled once, LJ requires custom physical scale',()=>{
 const f=raw();f.sourceUnits='nano';
 assert.deepEqual(applyLammpsSettings(f).atoms[0].position,[10,20,30]);
 f.sourceUnits='lj'; assert.equal(applyLammpsSettings(f).units,'native');
 assert.deepEqual(applyLammpsSettings(f,{lengthUnit:'custom',angstromPerUnit:.5}).atoms[0].position,[.5,1,1.5]);
});
