import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput,cp2kInitialSource} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
const silicon={units:'angstrom',cell:[[0,2.715,2.715],[2.715,0,2.715],[2.715,2.715,0]],pbc:[true,true,true],
  atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[1.3575,1.3575,1.3575]}]};
const defaults={kpoints:[2,2,2],run:'ENERGY'};
const make=(changes={},frame=silicon)=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb10-dos'),...defaults,...changes});
test('WB10 #13 adds only a native k-weighted total DOS request, not new SCF inputs or arbitrary weights',()=>{
  const result=make({totalDos:true});
  const {deltaEv,...sampling}=result.totalDos;
  assert.deepEqual(sampling,{delta:.001,kpoints:[2,2,2]});
  assert.ok(Math.abs(deltaEv-.027211386245988)<1e-15);
  assert.match(result.text,/SCHEME MONKHORST-PACK 2 2 2/);
  assert.match(result.text,/&DOS ON\s+DELTA_E 0.001\s+FILENAME DOS/);
  assert.doesNotMatch(result.text,/&PDOS|ADDED_MOS|WEIGHT|NLUMO/);
  const cleaned=result.text.replace(/^ +&DOS ON\n[\s\S]+?^ +&END DOS\n/m,'').replace(/^    &PRINT\n    &END PRINT\n/m,'');
  assert.equal(cleaned,make().text);
  assert.ok(!cp2kPackageFiles(cp2kPackagePlan(result,'wb10-dos')).some(f=>/\.(?:pdos|dos)$/i.test(f.name)));
  assert.equal(make({totalDos:true,run:'GEO_OPT'}).text,make({run:'GEO_OPT'}).text);
});
test('WB10 #13 requires an explicit usable mesh and does not relabel PDOS or adjust occupations',()=>{
  for (const opts of [{kpoints:[1,1,1]}, {periodic:'XY',kpoints:[2,2,1]}, {moMolden:true},
    {functional:'BLYP'}, {unrestricted:true}, {charge:1,multiplicity:2}])
    assert.throws(()=>make({...opts,totalDos:true}),e=>e.cp2kField==='totalDos');
  assert.throws(()=>make({totalDos:true,pdos:true}),/PDOS/);
  for(const dosDeltaE of [0,.00001,.2,'','1\n&END DOS'])
    assert.throws(()=>make({totalDos:true,dosDeltaE}),e=>e.cp2kField==='dosDeltaE');
  assert.throws(()=>make({totalDos:true},{...silicon,warnings:['ExtXYZ pbc is absent; a supplied Lattice defaults to periodic on all axes.']}),
    e=>e.cp2kField==='totalDos');
  const smeared=make({totalDos:true,smearing:true,addedMos:4});
  assert.match(smeared.text,/ADDED_MOS 4/);
  assert.match(smeared.text,/ELECTRONIC_TEMPERATURE \[K\] 300/);
});
test('WB10 #13 imports the original simple DOS, not arbitrary filename/sampling',()=>{
  const input=make({totalDos:true,dosDeltaE:.004}).text;
  const reopen=text=>{
    const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0);
    return buildCp2kInput(frame,defaultCp2kOptions(frame,'wb10-dos',src.cp2kSettings));
  };
  assert.equal(reopen(input).totalDos.delta,.004);
  const other=reopen(input.replace('FILENAME DOS','FILENAME =out.dat'));
  assert.equal(other.totalDos,undefined);
  assert.ok(other.warnings.some(w=>/original DOS/.test(cp2kTuningEnglish(w))));
});
