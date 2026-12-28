import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';

const frame={cell:[[12,0,0],[0,12,0],[0,0,12]],pbc:[true,true,true],units:'angstrom',
  atoms:[[5,6,6],[6,6,6]].map((position,i)=>({id:i+1,position,element:'H'}))};
const build=changes=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'roundtrip'),
  run:'ENERGY',solver:'diagonalization',...changes});
const path='GAMMA 0 0 0\nX 0.5 0 0\nM 0.5 0.5 0\n\nY 0 0.5 0\nGAMMA 0 0 0';
const bands={band:true,bandPath:path,bandPoints:13,bandMos:7};
function reopen(text,change) {
  const source=cp2kInitialSource(readCp2kInput(text)),current=structuredClone(source.getFrame(0));
  change?.(current);
  const o=defaultCp2kOptions(current,'other',source.cp2kSettings);
  return {o,output:buildCp2kInput(current,o)};
}
function roundtrip(p) {
  const initial=build(p),{o,output}=reopen(initial.text);
  assert.equal(output.text,initial.text);
  for (const [key,value] of Object.entries(p)) assert.deepEqual(o[key],value,key);
  return output;
}
function review(text,key,pattern) {
  const {o,output}=reopen(text);
  assert.equal(o[key],true,key);
  assert.ok(output.warnings.some(w=>pattern.test(cp2kTuningEnglish(w) || '')),JSON.stringify(output.warnings));
  return {o,output};
}

test('electrostatic solver follows a matching source boundary, including non-default choices',()=>{
  for (const [periodic,poisson] of [['NONE','MULTIPOLE'],['NONE','ANALYTIC'],['XY','MT'],['XY','ANALYTIC'],
    ['X','ANALYTIC'],['XYZ','PERIODIC']]) roundtrip({periodic,poisson});
  const original=build({periodic:'NONE',poisson:'MULTIPOLE'}).text;
  for (const alias of ['POISSON_SOLVER','POISSON','psolver'])
    assert.equal(reopen(original.replace('PSOLVER',alias)).output.text,original);
  const changed=reopen(original,f=>{f.pbc=[true,true,true];});
  assert.equal(changed.o.reviewPoisson,true);
  assert.equal(changed.o.poisson,'AUTO');
});

test('ambiguous Poisson syntax or independent CELL and POISSON boundaries request review',()=>{
  const original=build({periodic:'NONE',poisson:'MULTIPOLE'}).text;
  for (const variant of ['PERIODIC NONE\nPSOLVER WAVELET','PERIODIC XYZ\nPSOLVER PERIODIC',
    'PERIODIC NONE\nPSOLVER MULTIPOLE\nPOISSON_SOLVER MT','PSOLVER MULTIPOLE',
    'PERIODIC NONE\nPSOLVER MULTIPOLE\n&MT\n&END MT','PERIODIC NONE\nPERIODIC NONE\nPSOLVER MT']) {
    const text=original.replace(/&POISSON[\s\S]*?&END POISSON/,'&POISSON\n'+variant+'\n&END POISSON');
    assert.equal(review(text,'reviewPoisson',/electrostatic/).o.poisson,'AUTO');
  }
  const absent=original.replace(/&POISSON[\s\S]*?&END POISSON/,'');
  assert.equal(review(absent,'reviewPoisson',/electrostatic/).o.poisson,'AUTO');
});

test('plain projected DOS preserves legacy and unified syntax with or without unoccupied states',()=>{
  for (const ldosSyntax of ['9.1','2026.2']) for (const solver of ['diagonalization','ot'])
    for (const run of ['ENERGY','ENERGY_FORCE','MD']) {
      const result=roundtrip({pdos:true,ldosSyntax,solver,run});
      assert.equal(result.pdosSyntax,ldosSyntax);
      assert.equal(result.ldos,undefined);
      assert.equal(result.text.includes('&DOS ON'),ldosSyntax==='2026.2');
      assert.equal(result.text.includes('&PDOS ON'),ldosSyntax==='9.1');
      assert.equal(result.text.includes('&KPOINTS'),false);
      assert.match(result.text,solver==='ot'?/NLUMO 0/:/NLUMO -1/);
    }
  assert.throws(()=>build({pdos:true,ldosSyntax:'other'}),e=>e.cp2kField==='ldosSyntax');
  assert.doesNotMatch(build({ldosSyntax:'2026.2'}).text,/&PDOS|&DOS /);
});

test('an explicit KPOINTS block can suppress state-resolved PDOS, even at 1 × 1 × 1',()=>{
  for (const ldosSyntax of ['9.1','2026.2']) {
    assert.throws(()=>build({pdos:true,ldosSyntax,kpoints:[2,1,1]}),e=>e.cp2kField==='pdos' && /Γ/.test(e.english));
    const original=build({pdos:true,ldosSyntax}).text;
    for (const scheme of ['MONKHORST-PACK 1 1 1','MONKHORST-PACK 2 1 1','GAMMA','GENERAL\nKPOINT 0 0 0 1']) {
      const text=original.replace('&DFT\n','&DFT\n&KPOINTS\nSCHEME '+scheme+'\n&END KPOINTS\n');
      const {o,output}=review(text,'reviewPdosMesh',/KPOINTS.*2026\.2/);
      assert.equal(o.pdos,false);
      assert.doesNotMatch(output.text,/&PDOS/);
      if (scheme.startsWith('GENERAL')) assert.equal(o.reviewKpoints,true);
    }
  }
});

test('unrepresentable PDOS settings are not reduced to the defaults and OFF stays off',()=>{
  const direct=build({pdos:true}).text,unified=build({pdos:true,ldosSyntax:'2026.2'}).text;
  for (const text of [direct.replace('NLUMO -1','NLUMO 18'),direct.replace('NLUMO -1','NLUMO -1\nCOMPONENTS TRUE'),
    unified.replace('&END PDOS','COMPONENTS TRUE\n&END PDOS'),unified.replace('&END DOS','&CURVE\n&END CURVE\n&END DOS'),
    direct.replace('&END PDOS','&END PDOS\n&PDOS ON\nNLUMO -1\n&END PDOS')]) {
    const {o}=review(text,'reviewPdos',/PDOS/);
    assert.equal(o.pdos,false);
    assert.equal(o.totalDos,false);
  }
  for (const text of [direct.replace('&PDOS ON','&PDOS OFF'),unified.replace('&DOS ON','&DOS OFF')])
    assert.equal(reopen(text).o.pdos,false);
});

test('density and potential grids share a stride only when the source is unambiguous',()=>{
  for (const [cube,espCube] of [[true,false],[false,true],[true,true]]) for (const cubeStride of [1,4,64])
    roundtrip({cube,espCube,cubeStride});
  const original=build({cube:true,espCube:true,cubeStride:4,pdos:true}).text;
  for (const variant of ['STRIDE 2 4 4','STRIDE 1 1 1','STRIDE 0 0 0','STRIDE 65 65 65',
    'STRIDE 4 4 4\nFILENAME =density.cube','STRIDE 4 4 4\n&EACH\nMD 4\n&END EACH']) {
    const {o}=review(original.replace('STRIDE 4 4 4',variant),'reviewDensityCubes',/CUBE/);
    assert.equal(o.cube,false);assert.equal(o.espCube,false);assert.equal(o.pdos,true);
  }
  const disabled=reopen(original.replace('&E_DENSITY_CUBE ON','&E_DENSITY_CUBE OFF'));
  assert.equal(disabled.o.cube,false);assert.equal(disabled.o.espCube,true);
});

test('connected and disjoint reciprocal-space paths preserve segments, points and grid',()=>{
  for (const periodic of ['XYZ','XY']) for (const run of ['ENERGY','ENERGY_FORCE']) {
    const b=roundtrip({...bands,periodic,run,kpoints:[2,2,1],cube:true,cubeStride:3});
    assert.equal(b.text.match(/&KPOINT_SET/g).length,3);
  }
});

test('lossy band paths and incompatible task or SCF never reappear as a valid band request',()=>{
  const original=build({...bands,periodic:'XY',cube:true}).text;
  for (const [from,to] of [['NPOINTS 13','NPOINTS 15'],['UNITS B_VECTOR','UNITS CART_ANGSTROM'],
    ['ADDED_MOS 7','ADDED_MOS 10001'],['roundtrip-bands.bs','custom.bs'],
    ['SPECIAL_POINT X 0.5 0 0','SPECIAL_POINT X 0 0 0'],['SPECIAL_POINT X 0.5 0 0','SPECIAL_POINT X 0.5 0 1'],
    ['SPECIAL_POINT X 0.5 0 0','SPECIAL_POINT X NaN 0 0'],['RUN_TYPE ENERGY','RUN_TYPE GEO_OPT'],
    ['&SCF\n','&SCF\n&OT\n&END OT\n'],['&DFT\n','&DFT\n&KPOINTS\nSCHEME GENERAL\n&END KPOINTS\n']]) {
    assert.ok(original.includes(from),from);
    const {o,output}=review(original.replace(from,to),'reviewBand',/band path/);
    assert.equal(o.band,false);assert.equal(o.cube,true);assert.doesNotMatch(output.text,/BAND_STRUCTURE/);
  }
});
