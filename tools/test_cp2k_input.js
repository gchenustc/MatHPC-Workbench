const assert=require('node:assert/strict');
const test=require('node:test');
const modules=Promise.all([import('../web/structure/cp2k-input.mjs'),import('../web/structure/index.mjs')]);

const input=[
  '&GLOBAL',' RUN_TYPE MD','&END GLOBAL','&FORCE_EVAL',' &SUBSYS',
  '  &CELL','   ABC 6 7 8','   ALPHA_BETA_GAMMA 90 90 75','   PERIODIC XYZ','  &END CELL',
  '  &TOPOLOGY','    COORD_FILE_FORMAT XYZ','    COORD_FILE_NAME "outside dir/coords.xyz"','  &END TOPOLOGY',
  ' &END SUBSYS','&END FORCE_EVAL','&MOTION',' &CONSTRAINT','  &FIXED_ATOMS','   COMPONENTS_TO_FIX XZ',
  '   LIST 2..3','  &END FIXED_ATOMS',' &END CONSTRAINT','&END MOTION'
].join('\n');

test('CP2K independent coordinates use the input lattice, order and fractional fixed masks',async()=>{
  const [{readCp2kInput,prepareCp2kReference,decorateCp2kFrame,exportCp2kPair,cp2kInitialSource},{parseStructure}]=await modules;
  const model=readCp2kInput(input);
  assert.equal(model.coordinate,'outside dir/coords.xyz');
  assert.equal(model.atoms.length,0);
  const coords=await parseStructure('3\nstep=0\nH 0 0 0\nO 1 1 1\nH 2 2 2\n','xyz').getFrame(0);
  const linked=decorateCp2kFrame(coords,prepareCp2kReference({model,expected:['H','O','H']}));
  assert.deepEqual(linked.atoms.map(a=>a.movable),[[true,true,true],[false,true,false],[false,true,false]]);
  assert.equal(linked.cell[0][0],6);
  const pair=exportCp2kPair(linked,{precision:11,constraintBasis:'lattice'});
  assert.deepEqual(pair.files.map(file=>file.suffix),['.inc','-fixed.inp']);
  assert.doesNotMatch(pair.files[1].text,/^\s*&(CONSTRAINT|CELL|COORD)\b/m);
  const reopened=cp2kInitialSource(readCp2kInput(pair.files.map(file=>file.text).join('\n'))).getFrame(0);
  assert.deepEqual(reopened.atoms.map(a=>a.movable),linked.atoms.map(a=>a.movable));
  assert.ok(reopened.cell.flat().every((value,i)=>Math.abs(value-linked.cell.flat()[i])<1e-9));
  const reversed=decorateCp2kFrame({...coords,atoms:[coords.atoms[1],coords.atoms[0],coords.atoms[2]]},
    prepareCp2kReference({model,expected:['H','O','H'],trustOrder:true}));
  assert.ok(reversed.atoms.every(atom=>!atom.movable));assert.match(reversed.warnings.join(' '),/顺序/);
  assert.throws(()=>exportCp2kPair(linked,{precision:9,constraintBasis:'cartesian'}),/分数坐标/);
  assert.doesNotMatch(exportCp2kPair(linked,{precision:9,constraintBasis:'lattice',includeCell:false}).files[0].text,/&CELL/);
});

test('CP2K input fragments distinguish valid bare coordinates from parameter and fixed-only files',async()=>{
  const [{readCp2kInput,expandCp2kInput}]=await modules;
  const files=new Map([['/case/job.inp','@SET coords body.inc\n&SUBSYS\n@INCLUDE ${coords}\n&END SUBSYS'],
    ['/case/body.inc','&CELL\nABC 3 4 5\n&END CELL\n&COORD\nSCALED TRUE\nC 0.5 0.5 0.5\n&END COORD']]);
  const expanded=await expandCp2kInput('/case/job.inp',file=>{assert.ok(files.has(file));return files.get(file);});
  assert.ok(readCp2kInput(expanded).atoms[0].position.every((value,i)=>Math.abs(value-[1.5,2,2.5][i])<1e-10));
  assert.equal(readCp2kInput('EPS_SCF 1E-6\nCUTOFF 350\n',{allowBare:true}).atoms.length,0);
  assert.equal(readCp2kInput('&FIXED_ATOMS\nLIST 1\n&END FIXED_ATOMS',{allowBare:true}).atoms.length,0);
  assert.equal(readCp2kInput('O 0 0 0\nH 1 0 0\n',{allowBare:true}).atoms.length,2);
  await assert.rejects(expandCp2kInput('/case/job.inp',()=> '@INCLUDE job.inp'),/循环/);
});

test('CP2K input generation validates physical switches and preserves fractional fixed axes',async()=>{
  const {buildCp2kInput,defaultCp2kOptions}=await import('../web/structure/cp2k-builder.mjs');
  const [{readCp2kInput,cp2kInitialSource}]=await modules;
  const frame=cp2kInitialSource(readCp2kInput(`&CELL
ABC 8 9 10
ALPHA_BETA_GAMMA 90 90 75
&END CELL
&COORD
H 1 1 1
H 2 1 1
&END COORD
&FIXED_ATOMS
COMPONENTS_TO_FIX YZ
LIST 1
&END FIXED_ATOMS`)).getFrame(0);
  const options={...defaultCp2kOptions(frame),run:'MD',ensemble:'NPT_I',timestep:.25,
    printForce:true,printStress:true,stride:2};
  const built=buildCp2kInput(frame,options,{constraintBasis:'lattice'});
  assert.match(built.text,/TIMESTEP \[fs\] 0.25/);
  assert.match(built.text,/COMPONENTS_TO_FIX YZ/);
  assert.match(built.text,/&BAROSTAT/);
  assert.doesNotMatch(built.text,/&END KIND H/);
  assert.deepEqual(cp2kInitialSource(readCp2kInput(built.text)).getFrame(0).atoms[0].movable,[true,false,false]);
  assert.throws(()=>buildCp2kInput(frame,{...options,solver:'ot',kpoints:[2,1,1]},{constraintBasis:'lattice'}),/对角化/);
  assert.throws(()=>buildCp2kInput(frame,{...options,periodic:'XY'},{constraintBasis:'lattice'}),/三维周期/);
  assert.throws(()=>buildCp2kInput(frame,{...options,multiplicity:2},{constraintBasis:'lattice'}),/不相容/);
});
test('CP2K variable cell trajectory requires a time-matched cell and preserves the input masks',async()=>{
  const [{readCp2kInput,decorateCp2kFrame,prepareCp2kReference}]=await modules;
  const model=readCp2kInput(input.replace(' &CONSTRAINT',' &MD\n ENSEMBLE NPT_I\n &END MD\n &CONSTRAINT'));
  const frame={title:'i = 2, time = 1.000, E = -2.5',step:2,atoms:['H','O','H'].map((element,id)=>({element,id:id+1,position:[0,0,0]})),units:'angstrom'};
  const expected=['H','O','H'],cellVectors=[[7,0,0],[0,8,0],[0,0,9]];
  assert.equal(decorateCp2kFrame(frame,prepareCp2kReference({model,expected})).cell,null);
  assert.equal(decorateCp2kFrame(frame,prepareCp2kReference({model,expected,cells:[{step:2,time:2,cellVectors}]})).cell,null);
  const linked=decorateCp2kFrame(frame,prepareCp2kReference({model,expected,cells:[{step:2,time:1.0001,cellVectors}]}));
  assert.deepEqual(linked.cell,cellVectors);assert.deepEqual(linked.atoms[1].movable,[false,true,false]);
});
