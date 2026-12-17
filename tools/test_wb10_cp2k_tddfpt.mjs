import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
const w={units:'angstrom',atoms:[{element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const make=opts=>buildCp2kInput(w,{...defaultCp2kOptions(w,'wb10-td'),run:'ENERGY',...opts});
test('WB10 #10 creates an explicit 9.1 PROPERTIES/TDDFPT response without adding empty SCF bands',()=>{
  const result=make({tddfpt:true,tddfptStates:4});
  assert.deepEqual(result.tddfpt,{states:4});
  assert.match(result.text,/&PROPERTIES\s+&TDDFPT\s+NSTATES 4\s+MAX_ITER 100\s+CONVERGENCE \[eV\] 0.00001\s+RKS_TRIPLETS FALSE/);
  assert.match(result.text,/2ND_DERIV_ANALYTICAL TRUE\s+&XC_FUNCTIONAL PBE/);
  assert.doesNotMatch(result.text,/EXCITATIONS|ADDED_MOS/);
  assert.equal(result.text.replace(/^  &PROPERTIES\n[\s\S]+?^  &END PROPERTIES\n/m,''),make({}).text);
  assert.equal(make({tddfpt:true,run:'ENERGY_FORCE'}).text,make({run:'ENERGY_FORCE'}).text);
  const src=cp2kInitialSource(readCp2kInput(result.text)),f=src.getFrame(0);
  assert.equal(buildCp2kInput(f,defaultCp2kOptions(f,'fallback',src.cp2kSettings)).tddfpt.states,4);
});
test('WB10 #10 rejects unsupported calculation, response or pasted state settings',()=>{
  for(const change of [{gapw:true},{sccs:true},{moMolden:true},{moCubes:true},{smearing:true},
    {periodic:'XYZ'},{solver:'ot'},{functional:'BLYP'},{basisFile:'custom'},{potentialFile:'other'}])
    assert.throws(()=>make({tddfpt:true,...change}),e=>e.cp2kField==='tddfpt' || e.cp2kField==='sccs' || e.cp2kField==='gapw');
  for(const tddfptStates of [0,7,1.2,'','1\n&END TDDFPT'])
    assert.throws(()=>make({tddfpt:true,tddfptStates}),e=>e.cp2kField==='tddfptStates');
  const custom=make({tddfpt:true}).text.replace('RKS_TRIPLETS FALSE','RKS_TRIPLETS TRUE');
  const src=cp2kInitialSource(readCp2kInput(custom)),f=src.getFrame(0),result=buildCp2kInput(f,defaultCp2kOptions(f,'fallback',src.cp2kSettings));
  assert.equal(result.tddfpt,undefined);
  assert.ok(result.warnings.some(line=>/TDDFPT/.test(cp2kTuningEnglish(line))));
});
