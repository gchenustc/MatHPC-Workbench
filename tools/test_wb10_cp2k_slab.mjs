import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput,cp2kInitialSource} from '../web/structure/cp2k-input.mjs';
import {parseXyz} from '../web/structure/md.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
const slab={units:'angstrom',cell:[[7,0,0],[0,7,0],[0,0,25]],pbc:[true,true,true],atoms:[
  {element:'Si',position:[0,0,12]},{element:'O',position:[3.5,3.5,13]},
  {element:'O',position:[2,2,14]}]};
const make=(changes={},frame=slab)=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb10-slab'),...changes});
test('WB10 #8 does not infer a slab or alter its raw geometry, order or 3D boundary',()=>{
  const opts={slabDipole:true,slabConfirm:true,slabAxis:'Z'};
  const output=make(opts);
  assert.deepEqual(output.slabDipole,{axis:'Z',vacuum:23});
  assert.match(output.text,/SURFACE_DIPOLE_CORRECTION TRUE\s+SURF_DIP_DIR Z/);
  assert.equal(output.text.replace(/^    (?:SURFACE_DIPOLE_CORRECTION|SURF_DIP_DIR).*\n/gm,''),make().text);
  assert.deepEqual(output.frame,make().frame);
  assert.equal(make({...opts,run:'GEO_OPT'}).text,make({run:'GEO_OPT'}).text);
});
test('WB10 #8 blocks guesswork, rotated/no vacuum and unverified feature combinations',()=>{
  const good={slabDipole:true,slabConfirm:true,slabAxis:'Z'};
  assert.throws(()=>make({...good,slabConfirm:false}),e=>e.cp2kField==='slabConfirm');
  assert.throws(()=>make({...good,slabAxis:'X'}),e=>e.cp2kField==='slabAxis');
  for(const changes of [{charge:1,multiplicity:2},{periodic:'XY'},{kpoints:[2,2,2]},{multipoles:true},
    {moMolden:true},{elfCube:true},{solver:'ot'},{sccs:true,run:'ENERGY'},{gapw:true}])
    assert.throws(()=>make({...good,...changes}),e=>['slabDipole','sccs','gapw'].includes(e.cp2kField));
  const warn='ExtXYZ pbc is absent; a supplied Lattice defaults to periodic on all axes.';
  for(const frame of [{...slab,cell:[[7,0,0],[1,7,0],[0,0,25]]},
    {...slab,warnings:[warn]},{...slab,pbcKnown:[true,true,false]},{...slab,pbc:[true,true,false]}])
    assert.throws(()=>make({...good,periodic:'XYZ'},frame),e=>e.cp2kField==='slabDipole');
  assert.equal(make(good,{...slab,warnings:[warn],pbcKnown:[true,true,true]}).slabDipole.axis,'Z');
});
test('WB10 B #8 uses shared raw provenance rather than guessed XYZ or LAMMPS axes',()=>{
  const options={slabDipole:true,slabConfirm:true,periodic:'XYZ'};
  const lattice='Lattice="7 0 0 0 7 0 0 0 25" Properties=species:S:1:pos:R:3';
  const xyz=header=>parseXyz('3\n'+header+'\nSi 0 0 12\nO 3.5 3.5 13\nO 2 2 14\n').getFrame(0);
  for(const frame of [xyz(lattice),xyz('Atoms. Timestep: 10 '+lattice+' units="metal"'),
    {...xyz(lattice),lammps:true,pbcKnown:undefined}])
    assert.throws(()=>make(options,frame),e=>e.cp2kField==='slabDipole');
  assert.equal(make(options,xyz(lattice+' pbc="T T T"')).slabDipole.axis,'Z');
  const poscar='Polar B test\n1\n7 0 0\n0 7 0\n0 0 25\nSi O\n1 2\nCartesian\n0 0 12\n3.5 3.5 13\n2 2 14\n';
  assert.equal(make(options,parseVasp(poscar).getFrame(0)).slabDipole.axis,'Z');
});
test('WB10 #8 imports the simple axis flag, not custom dipole plane',()=>{
  const input=make({slabDipole:true,slabConfirm:true}).text;
  const reopen=text=>{
    const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0),o=defaultCp2kOptions(frame,'wb10-slab',src.cp2kSettings);
    return buildCp2kInput(frame,o);
  };
  assert.deepEqual(reopen(input).slabDipole,{axis:'Z',vacuum:23});
  const unusual=reopen(input.replace('SURF_DIP_DIR Z','SURF_DIP_DIR Z\n    SURF_DIP_POS 4.0'));
  assert.equal(unusual.slabDipole,undefined);
  assert.ok(unusual.warnings.some(w=>/dipole correction/.test(cp2kTuningEnglish(w))));
});
