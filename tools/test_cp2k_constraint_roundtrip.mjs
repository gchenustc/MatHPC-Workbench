import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,cp2kTuningEnglish,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';

const frame={units:'angstrom',pbc:[true,true,true],cell:[[12,0,0],[0,12,0],[0,0,12]],
  atoms:[[5,5,5],[6,5,5],[6,6,5],[6,6,6]].map((position,i)=>({id:i+1,element:'H',position}))};
const pair={...frame,atoms:frame.atoms.slice(0,2)};
const distance={type:'DISTANCE',indices:[1,0],target:1,spring:''};
const group=[distance,{type:'ANGLE',indices:[0,1,2],target:90,spring:.01},
  {type:'TORSION',indices:[3,2,1,0],target:-120.25,spring:.002}];
function build(geometry,run,collective) {
  return buildCp2kInput(geometry,{...defaultCp2kOptions(geometry),run,collective}).text;
}
function reopen(text,edit=()=>{}) {
  const source=cp2kInitialSource(readCp2kInput(text));
  const geometry=structuredClone(source.getFrame(0)),settings=structuredClone(source.cp2kSettings);
  edit(geometry);
  const options=defaultCp2kOptions(geometry,'case',settings);
  return {options,generate:()=>buildCp2kInput(geometry,options)};
}
function expectReview(text,edit) {
  const {options,generate}=reopen(text,edit);
  assert.deepEqual(options.collective,[]);
  const result=generate();
  assert.doesNotMatch(result.text,/&COLLECTIVE\b|&COLVAR\b/);
  const warning=result.warnings.find(line=>line.includes('COLLECTIVE'));
  assert.match(warning ?? '',/项目编辑器/);
  assert.match(cp2kTuningEnglish(warning),/project editor/i);
}

for (const run of ['GEO_OPT','MD','CELL_OPT']) {
  test(run+' preserves the H2 collective atom order, hard target and harmonic K',()=>{
    for (const spring of ['',.01]) {
      const input=build(pair,run,[{...distance,spring}]);
      assert.match(input,/ATOMS 2 1[\s\S]*TARGET 1\.889726124626\s/);
      const {options,generate}=reopen(input);
      assert.deepEqual(options.collective,[{...distance,spring}]);
      assert.equal(generate().text,input);
    }
  });
}

test('mixed variables and fixed atoms survive two cycles and remain editable',()=>{
  const geometry=structuredClone(frame);
  geometry.atoms[0].movable=[false,true,true];
  const text=build(geometry,'MD',group);
  assert.match(text,/COLVAR 2\s+TARGET 1\.570796326795/);
  const {options,generate}=reopen(text);
  assert.deepEqual(options.collective,group);
  assert.equal(reopen(generate().text).generate().text,text);
  options.run='ENERGY';
  assert.throws(generate,/集体约束/);
  options.run='MD';
  assert.equal(generate().text,text);
  options.collective.splice(1,1);
  options.collective[0].target=2;
  assert.equal(generate().text,build(geometry,'MD',[{...distance,target:2},group[2]]));
});

test('rounded internal targets at the allowed endpoints do not drift out of range',()=>{
  for (const [item,target] of [[distance,1e-8],[distance,1e5],[group[1],180],[group[2],-180]]) {
    const input=build(frame,'GEO_OPT',[{...item,target}]);
    assert.equal(reopen(input).generate().text,input);
  }
});

test('out-of-scope constraints are reviewed as a whole, never guessed or partially copied',()=>{
  const input=build(frame,'MD',group);
  for (const [from,to] of [
    ['METHOD QUICKSTEP','METHOD FIST'],['METHOD QUICKSTEP','METHOD FIST\n METHOD QUICKSTEP'],
    ['COLVAR 2','COLVAR 1'],['COLVAR 3','COLVAR 5'],['ATOMS 2 1','ATOMS 1 1'],['ATOMS 2 1','ATOMS 2 7'],
    ['&DISTANCE','&DISTANCE EXTRA'],['ATOMS 2 1','ATOMS 2 1 3'],['ATOMS 2 1','ATOMS 2.5 1'],
    ['ATOMS 2 1','ATOMS 2 1\n PBC FALSE'],['TARGET 1.889726124626','TARGET [angstrom] 1'],
    ['INTERMOLECULAR TRUE','INTERMOLECULAR FALSE'],['TARGET 1.889726124626','TARGET -2'],
    ['K 0.01','K 0.01\n K 0.02'],['K 0.01','K -1'],['K 0.01','K 0.01\n TARGET_GROWTH 0.2'],
    ['&COLLECTIVE','&COLLECTIVE\n TARGET 1'],['&COLLECTIVE','&COLLECTIVE\n TARGET_GROWTH 0.001'],
    ['&SUBSYS','&SUBSYS\n &COLVAR\n &END COLVAR'],['&SUBSYS','&SUBSYS\n &TOPOLOGY\n &END TOPOLOGY'],
    ['&CELL','&CELL\n MULTIPLE_UNIT_CELL 2 1 1'],['&GLOBAL','&EXT_RESTART\n&END EXT_RESTART\n&GLOBAL'],
    ['&COORD','&COORD\n UNIT ANGSTROM'],['&MOTION','&MOTION\n &FREE_ENERGY\n &END FREE_ENERGY']
  ]) {
    const text=input.replace(from,to);
    assert.notEqual(text,input,from);
    expectReview(text);
  }
  expectReview(input.replaceAll('DISTANCE','UNSUPPORTED'));
});

test('only the matched source structure can inherit atom-indexed constraints',()=>{
  const input=build(frame,'MD',group);
  for (const edit of [g=>g.atoms.reverse(),g=>g.atoms.splice(2),g=>g.atoms[0].position[0]++,
    g=>g.atoms[2].label='H2',g=>g.cell[0][0]++,g=>g.pbc[0]=false]) expectReview(input,edit);
  const plain=build(pair,'GEO_OPT',[]);
  assert.equal(reopen(plain).generate().text,plain);
  assert.ok(!reopen(plain).generate().warnings.some(line=>line.includes('COLLECTIVE')));
});

const handwritten=`&GLOBAL
 RUN_TYPE GEOMETRY_OPTIMIZATION
&END GLOBAL
&FORCE_EVAL
 METHOD QS
 &SUBSYS
  &CELL
   ABC 12 12 12
  &END CELL
  &COORD
   H 5 5 5
   H 6 5 5
   H 6 6 5
   H 6 6 6
  &END COORD
  &COLVAR
   &DISTANCE
    ATOMS 2 1
   &END DISTANCE
  &END COLVAR
 &END SUBSYS
&END FORCE_EVAL
&MOTION
 &CONSTRAINT
  &FIXED_ATOMS
   COMPONENTS_TO_FIX YZ
   LIST 3
   LIST 4
  &END FIXED_ATOMS
  &COLLECTIVE
   INTERMOLECULAR .TRUE.
   COLVAR 1
   TARGET 1.889726124626D+00
   &RESTRAINT
    K 1.25D-02
   &END RESTRAINT
  &END COLLECTIVE
 &END CONSTRAINT
&END MOTION`;

test('handwritten Quickstep aliases, repeated lists and internal units survive a round trip',()=>{
  for (const fields of ['', '\n EXCLUDE_MM FALSE\n EXCLUDE_QM F\n QM_SUBSYS NONE\n MM_SUBSYS NONE']) {
    const {options,generate}=reopen(handwritten.replace('LIST 4','LIST 4'+fields));
    assert.deepEqual(options.collective,[{...distance,spring:.0125}]);
    assert.ok(!options.reviewFixed);
    const {text}=generate();
    assert.match(text,/COMPONENTS_TO_FIX YZ\s+LIST 3 4/);
    assert.match(text,/ATOMS 2 1[\s\S]*TARGET 1\.889726124626\s+&RESTRAINT\s+K 0\.0125/);
    assert.equal(reopen(text).generate().text,text);
  }
});

test('conditional or out-of-range fixed groups cannot silently become unconditional with or without COLVAR',()=>{
  const fixedOnly=handwritten.replace(/&COLVAR[\s\S]*?&END COLVAR/,'').replace(/&COLLECTIVE[\s\S]*?&END COLLECTIVE/,'');
  for (const extra of ['EXCLUDE_QM TRUE','EXCLUDE_MM','SEGNAME MOL','MOLNAME MOL','QM_SUBSYS ATOMIC',
    'MM_SUBSYS MOLECULAR','PROTEIN ATOMIC','&RESTRAINT\n K 0.1\n &END RESTRAINT','LIST 5']) {
    for (const input of [handwritten,fixedOnly]) {
      const source=input.replace('LIST 4','LIST 4\n '+extra);
      const {options,generate}=reopen(source);
      assert.equal(options.reviewFixed,true,extra);
      const result=generate();
      assert.doesNotMatch(result.text,/&FIXED_ATOMS|&COLLECTIVE|&COLVAR/);
      assert.match(cp2kTuningEnglish(result.warnings.find(line=>line.includes('FIXED_ATOMS'))),/project editor/i);
      assert.equal(result.warnings.some(line=>line.includes('COLLECTIVE')),input===handwritten);
    }
  }
});

test('independent plain fixed groups retain their exact components beside an unsupported group',()=>{
  const input=handwritten.replace('LIST 4','EXCLUDE_QM TRUE\n &END FIXED_ATOMS\n &FIXED_ATOMS\n COMPONENTS_TO_FIX X\n LIST 4');
  const {text,warnings}=reopen(input).generate();
  assert.match(text,/COMPONENTS_TO_FIX X\s+LIST 4\s+&END FIXED_ATOMS/);
  assert.doesNotMatch(text,/LIST 3|&COLLECTIVE|&COLVAR/);
  assert.ok(warnings.some(line=>line.includes('FIXED_ATOMS')));
});

test('the automatically suggested molecular box cannot stand in for the missing original fixed lattice',()=>{
  const input=handwritten.replace(/&CELL[\s\S]*?&END CELL/,'');
  const {options,generate}=reopen(input);
  assert.ok(options.reviewFixed && options.reviewCollective);
  const {text,warnings}=generate();
  assert.doesNotMatch(text,/&FIXED_ATOMS|&COLLECTIVE|&COLVAR/);
  assert.ok(warnings.some(line=>line.includes('FIXED_ATOMS')));
});
