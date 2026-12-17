import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kDependencies} from '../web/structure/cp2k-workflows.mjs';

const water={units:'angstrom',atoms:[
  {element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
function make(override={},frame=water) {
  return buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb10-gapw'),...override});
}
function reopen(text) {
  const source=cp2kInitialSource(readCp2kInput(text)),frame=source.getFrame(0);
  return {frame,opts:defaultCp2kOptions(frame,'wb10-gapw',source.cp2kSettings)};
}
test('WB10 #6 uses complete, explicit GAPW all-electron kind libraries and counts electrons',()=>{
  const result=make({gapw:true});
  assert.equal(result.method,'GAPW');
  assert.equal(result.electrons,10);
  assert.match(result.text,/METHOD GAPW/);
  assert.match(result.text,/BASIS_SET_FILE_NAME "ALL_BASIS_SETS"/);
  assert.match(result.text,/POTENTIAL_FILE_NAME "POTENTIAL"/);
  assert.equal((result.text.match(/BASIS_SET DZVP-ALL-PADE/g)||[]).length,2);
  assert.equal((result.text.match(/POTENTIAL ALL/g)||[]).length,2);
  assert.doesNotMatch(result.text,/GTH|BASIS_MOLOPT/);
  assert.deepEqual(cp2kDependencies(result.text).map(row=>row.value),['ALL_BASIS_SETS','POTENTIAL']);
  assert.equal(make().method,'GPW');
  assert.equal(make().electrons,8);
  assert.equal(make({run:'GEO_OPT',gapw:true}).text,make({run:'GEO_OPT'}).text);
});

test('WB10 #6 does not replace actual custom libraries or unsupported kinds, or discard A switches',()=>{
  for(const opts of [{basisFile:'own.dat'},{potentialFile:'own-potential.dat'},{overrides:{H:{basis:'CUSTOM'}}},
    {solver:'ot'},{multipoles:true},{moMolden:true},{elfCube:true},{cube:true},{pdos:true},{hirshfeld:true},
    {charge:1,multiplicity:2},{periodic:'XYZ'},{kpoints:[2,1,1],periodic:'X'},{wavefunction:'prior.wfn'}])
    assert.throws(()=>make({...opts,gapw:true}),e=>e.cp2kField==='gapw');
  const unsupported={units:'angstrom',atoms:[{element:'Cl',position:[0,0,0]}]};
  assert.throws(()=>make({gapw:true},unsupported),e=>e.cp2kField==='gapw' && /H\/C\/N\/O/.test(e.english));
});

test('WB10 #6 canonical GAPW input restores the opt-in; custom GAPW must stay in original project',()=>{
  const input=make({gapw:true}).text;
  const good=reopen(input);
  assert.equal(good.opts.gapw,true);
  assert.equal(good.opts.basisFile,'BASIS_MOLOPT','parked GPW settings are not contaminated by GAPW');
  assert.deepEqual(buildCp2kInput(good.frame,good.opts).kinds,make({gapw:true}).kinds);
  const fallback=buildCp2kInput(good.frame,{...good.opts,gapw:false});
  assert.equal(fallback.method,'GPW');
  assert.doesNotMatch(fallback.text,/BASIS_SET_FILE_NAME "ALL_BASIS_SETS"|POTENTIAL ALL/);
  for(const custom of [input.replace('BASIS_SET DZVP-ALL-PADE','BASIS_SET TZVP-ALL-PADE'),
    input.replace('ALL_BASIS_SETS','OTHER'),input.replace('PSOLVER MT','PSOLVER ANALYTIC')]){
    const restored=reopen(custom);
    assert.equal(restored.opts.gapw,false);
    assert.equal(restored.opts.reviewGapw,true);
    assert.throws(()=>buildCp2kInput(restored.frame,restored.opts),e=>e.cp2kField==='gapw');
  }
});
