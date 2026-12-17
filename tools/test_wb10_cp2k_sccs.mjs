import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput,cp2kInitialSource} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
const water={units:'angstrom',cell:[[12,0,0],[0,12,0],[0,0,12]],pbc:[true,true,true],atoms:[
  {element:'O',position:[6,6,6]},{element:'H',position:[6.757,6.586,6]},{element:'H',position:[5.243,6.586,6]}]};
const make=changes=>buildCp2kInput(water,{...defaultCp2kOptions(water,'wb10-sccs'),run:'ENERGY',...changes});
test('WB10 #7 emits only a self-consistent dielectric cavity, leaving coordinates, SCF and ZIP sources intact',()=>{
  const result=make({sccs:true});
  assert.deepEqual(result.sccs,{permittivity:78.36});
  assert.match(result.text,/&SCCS ON\s+METHOD ANDREUSSI\s+DERIVATIVE_METHOD FFT\s+RELATIVE_PERMITTIVITY 78.36/);
  assert.match(result.text,/&ANDREUSSI\s+RHO_MIN 0.0001\s+RHO_MAX 0.001/);
  assert.equal(result.text.replace(/^    &SCCS ON\n[\s\S]+?^    &END SCCS\n/m,''),make({}).text);
  assert.equal(result.frame.atoms.length,3);
  assert.ok(!cp2kPackageFiles(cp2kPackagePlan(result,'wb10-sccs')).some(f=>/\.out$|\.cube$/i.test(f.name)));
  assert.equal(make({sccs:true,run:'GEO_OPT'}).text,make({run:'GEO_OPT'}).text);
});
test('WB10 #7 keeps native method, private density data and mutually exclusive A/B settings intact',()=>{
  for(const values of [{periodic:'NONE'},{kpoints:[2,2,2]},{solver:'ot'},{functional:'BLYP'},
    {multipoles:true},{moMolden:true},{elfCube:true},{smearing:true},{charge:1,multiplicity:2},{wavefunction:'restart.wfn'}])
    assert.throws(()=>make({sccs:true,...values}),e=>e.cp2kField==='sccs');
  for(const sccsPermittivity of [0,101,'','1\n&END SCCS'])
    assert.throws(()=>make({sccs:true,sccsPermittivity}),e=>e.cp2kField==='sccsPermittivity');
  assert.equal(make({sccs:true,sccsPermittivity:1}).sccs.permittivity,1);
});
test('WB10 #7 opt-in reference can use direct density mixing; defaults stay Broyden',()=>{
  const opts={sccs:true,cutoff:240,relativeCutoff:40,epsScf:1e-3,mixingMethod:'DIRECT_P_MIXING',mixingAlpha:.2};
  const result=make(opts);
  assert.match(result.text,/METHOD DIRECT_P_MIXING\s+ALPHA 0.2\s+&END MIXING/);
  assert.match(result.text,/CUTOFF \[Ry\] 240\s+REL_CUTOFF \[Ry\] 40/);
  assert.doesNotMatch(result.text,/NBROYDEN|NPULAY/);
  assert.match(make({}).text,/METHOD BROYDEN_MIXING/);
  const src=cp2kInitialSource(readCp2kInput(result.text)),f=src.getFrame(0),o=defaultCp2kOptions(f,'fallback',src.cp2kSettings);
  assert.equal(o.mixingMethod,'DIRECT_P_MIXING');
  assert.equal(o.mixingAlpha,.2);
});
test('WB10 #7 reads its explicit Andreussi/FFT variant only',()=>{
  const input=make({sccs:true,sccsPermittivity:50}).text;
  const rebuild=text=>{
    const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0),o=defaultCp2kOptions(frame,'wb10-sccs',src.cp2kSettings);
    return {opts:o,result:buildCp2kInput(frame,o)};
  };
  assert.deepEqual(rebuild(input).result.sccs,{permittivity:50});
  const unsupported=rebuild(input.replace('RHO_MIN 0.0001','RHO_MIN 0.0002'));
  assert.equal(unsupported.opts.sccs,false);
  assert.ok(unsupported.result.warnings.some(w=>/SCCS/.test(cp2kTuningEnglish(w))));
});
