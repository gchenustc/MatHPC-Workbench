import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculate} from '../web/structure/energy-calculator.mjs';

const reference=JSON.parse(readFileSync(new URL('./fixtures/potentials/reference.json',import.meta.url),'utf8'));
const allModels=Object.keys(reference.models);
const selected=process.env.RDT_MODEL_FIXTURES ? allModels : ['nep89','mattersim'];

function close(actual,expected,tolerance,label){
  if(Array.isArray(expected)){
    assert.ok(Array.isArray(actual),`${label}: expected an array`);
    assert.equal(actual.length,expected.length,`${label}: length`);
    expected.forEach((value,index)=>close(actual[index],value,tolerance,`${label}[${index}]`));
    return;
  }
  assert.equal(typeof actual,'number',`${label}: expected a number`);
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance,
    `${label}: ${actual} differs from ${expected} by more than ${tolerance}`);
}

for(const id of selected){
  const model=reference.models[id];
  const c=reference.cases[model.case];
  test(`${id} ${model.source} synthetic reference`,async()=>{
    const frame={units:c.units,pbc:c.pbc.slice(),cell:c.cell.map(row=>row.slice()),
      atoms:c.elements.map((element,index)=>({element,position:c.positions[index].slice(),id:index+1}))};
    const result=await calculate(frame,{model:id,charge:c.charge??0,multiplicity:c.multiplicity??1});
    const tol=model.tolerance;
    close(result.energy,model.expected.energy,tol.energy,`${id} energy eV`);
    close(result.forces,model.expected.forces,tol.force,`${id} forces eV/angstrom`);
    if(Object.hasOwn(model.expected,'stress')) close(result.stress,model.expected.stress,tol.stress,`${id} stress eV/angstrom^3`);
    if(Object.hasOwn(model.expected,'pressure')) close(result.pressure,model.expected.pressure,tol.pressure,`${id} pressure GPa`);
    if(!c.pbc.every(Boolean)){
      assert.equal(result.stress,null,`${id} nonperiodic stress`);
      assert.equal(result.pressure,null,`${id} nonperiodic pressure`);
    }
  });
}

test('potential fixture declares units, pressure convention, and nine versioned models',()=>{
  assert.equal(reference.schema,'mat-hpc-potential-reference-v1');
  assert.deepEqual(reference.units,{energy:'eV',forces:'eV/angstrom',stress:'eV/angstrom^3',pressure:'GPa'});
  assert.match(reference.pressureConvention,/compression-positive.*-trace\(stress\)/);
  assert.equal(allModels.length,9);
});
