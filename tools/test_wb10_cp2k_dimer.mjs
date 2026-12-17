import assert from 'node:assert/strict';
import test from 'node:test';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput,cp2kInitialSource} from '../web/structure/cp2k-input.mjs';
const frame={units:'angstrom',atoms:[{element:'O',position:[0,0,0]},
 {element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const defaults={run:'GEO_OPT',optimizer:'CG',dimer:true,dimerVector:'0 0 0; .2 0 0; -.2 0 0'};
const build=(opts={},geometry=frame)=>buildCp2kInput(geometry,{...defaultCp2kOptions(geometry,'wb10-dimer'),...defaults,...opts});
test('WB10 #9 Dimer emits an independent transition-state GEO_OPT with explicit Cartesian direction',()=>{
  const got=build();
  assert.match(got.text,/RUN_TYPE GEO_OPT/);
  assert.match(got.text,/TYPE TRANSITION_STATE\s+&TRANSITION_STATE\s+METHOD DIMER\s+&DIMER\s+DR \[angstrom\] 0.01/);
  assert.match(got.text,/&DIMER_VECTOR\s+0 0 0\s+0\.707106781187 0 0\s+-0\.707106781187 0 0/);
  assert.equal(got.text.match(/&CG\s+&LINE_SEARCH\s+TYPE 2PNT\s+&END LINE_SEARCH\s+&END CG/g)?.length,2);
  assert.ok(readCp2kInput(got.text.replace('TYPE 2PNT','TYPE GOLD')).settings.reviewDimer);
  assert.ok(readCp2kInput(got.text.replace(/&ROT_OPT\s+OPTIMIZER CG/,'&ROT_OPT\n          OPTIMIZER BFGS')).settings.reviewDimer);
  assert.doesNotMatch(got.text,/&BAND|NREPLICA/);
  assert.deepEqual(got.frame,build({dimer:false}).frame);
  assert.equal(build({run:'ENERGY'}).text,build({run:'ENERGY',dimer:false}).text);
  const src=cp2kInitialSource(readCp2kInput(got.text)),prev=defaultCp2kOptions(src.getFrame(0),'fallback',src.cp2kSettings);
  assert.equal(prev.dimer,true);
  assert.deepEqual(buildCp2kInput(src.getFrame(0),prev).dimer,got.dimer);
});
test('WB10 #9 never substitutes a direction, ignores a frozen atom, or uses an unrelated task',()=>{
  for(const dimerVector of ['', '1 0 0; 1 0 0; 1 0 0','0 0 0; 0 0 0; 0 0 0','1 0 0; 0 0 1','1 0 0; 0 0 1; 1e99 0 1'])
    assert.throws(()=>build({dimerVector}),e=>e.cp2kField==='dimerVector');
  for(const options of [{optimizer:'BFGS'},{periodic:'XYZ'},{smearing:true},{charge:1,multiplicity:2},{wavefunction:'restart.wfn'}])
    assert.throws(()=>build(options),e=>e.cp2kField==='dimer');
  const frozen={...frame,atoms:frame.atoms.map((atom,i)=>i===0?{...atom,movable:[false,true,true]}:atom)};
  assert.throws(()=>build({},frozen),e=>e.cp2kField==='dimer');
  const source=cp2kInitialSource(readCp2kInput(build().text.replace('DR [angstrom] 0.01','DR [angstrom] 0.01\n        K-DIMER TRUE')));
  const f=source.getFrame(0),o=defaultCp2kOptions(f,'wb10',source.cp2kSettings);
  assert.equal(o.reviewDimer,true);
  assert.throws(()=>buildCp2kInput(f,o),e=>e.cp2kField==='dimer');
});
