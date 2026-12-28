import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,decorateCp2kFrame,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {cp2kMdStages} from '../web/structure/cp2k-md-stages.mjs';

// Synthetic, asymmetric data. IDs and rows deliberately have opposite
// order. Atomic speed in Å/fs, rounded independently for the comparisons.
const au=21.8769126;
function frame() {
  return {units:'angstrom',origin:[10,20,30],cell:[[6,0,0],[0,7,0],[0,0,8]],pbc:[true,true,true],
    velocityUnit:'angstrom/ps',atoms:[
      {element:'H',id:31,position:[11,22,33],velocity:[2,-4,0]},
      {element:'H',id:11,position:[12,24,35],velocity:[-1,0,3]}]};
}
const md=f=>({...defaultCp2kOptions(f,'pair'),run:'MD',steps:5,stride:2,initialVelocity:'frame'});
const stage2={ensemble:'NVT',steps:7,temperature:730},stage3={ensemble:'NVE',steps:13};
const get=(plan,name)=>plan.files.find(f=>f.name===name).text;
const reopen=text=>{
  const source=cp2kInitialSource(readCp2kInput(text)),frame=source.getFrame(0);
  return {f:frame,o:defaultCp2kOptions(frame,'pair',source.cp2kSettings)};
};
function compare(got,expected) {
  assert.equal(got.length,expected.length);
  got.forEach((v,i)=>v.forEach((x,j)=>assert.ok(Math.abs(x-expected[i][j])<=1e-9*Math.abs(expected[i][j]),
    'row '+(i+1)+' axis '+j+' got '+x+' expected '+expected[i][j])));
}

test('frame velocities are opt-in for MD, distinct from velocity output and ignored for static tasks',()=>{
  const f=frame(),plain=frame();
  for (const a of plain.atoms) delete a.velocity;
  delete plain.velocityUnit;
  for (const run of ['ENERGY','ENERGY_FORCE','GEO_OPT','MD']) {
    const o={...defaultCp2kOptions(f),run,printVelocity:true};
    const expected=buildCp2kInput(plain,o).text;
    assert.equal(buildCp2kInput(f,o).text,expected);
    assert.doesNotMatch(expected,/&VELOCITY\b/);
    if (run==='MD') assert.match(expected,/&VELOCITIES ON/);
    else assert.equal(buildCp2kInput(f,{...o,initialVelocity:'frame'}).text,expected);
  }
});

test('Cartesian direction and site order survive translation, INP reimport and the standalone structure fragment',()=>{
  const f=frame(),o=md(f),before=structuredClone(f);
  const built=buildCp2kInput(f,o),model=readCp2kInput(built.text);
  assert.equal(built.initialVelocity.count,2);
  assert.equal(built.initialVelocity.unit,'angstrom/ps');
  assert.equal(built.text.match(/&VELOCITY\b/g).length,1);
  assert.doesNotMatch(built.text,/&VELOCITIES ON|PINT_UNIT/);
  assert.deepEqual(model.atoms.map(a=>a.position),[[1,2,3],[2,4,5]]);
  const expected=f.atoms.map(a=>a.velocity.map(x=>x/1000/au));
  compare(model.inlineVelocities,expected);
  const plan=cp2kPackagePlan(built,o.project);
  assert.match(get(plan,'structure.inc'),/&VELOCITY\b/);
  assert.doesNotMatch(get(plan,plan.main),/&VELOCITY\b/);
  const opened=reopen(built.text);
  assert.equal(opened.f.cp2kVelocityUnit,'bohr/au_t');
  assert.equal(opened.f.atoms[0].velocity,undefined);
  assert.doesNotMatch(buildCp2kInput(opened.f,opened.o).text,/&VELOCITY\b/);
  const again=buildCp2kInput(opened.f,{...opened.o,initialVelocity:'frame'});
  assert.deepEqual(readCp2kInput(again.text).inlineVelocities,model.inlineVelocities);
  assert.equal(decorateCp2kFrame({atoms:model.atoms},{model}).atoms[0].cp2kVelocity,undefined);
  assert.deepEqual(f,before);
});

test('uncertain CP2K native rows do not become a velocity source, without breaking legacy input parsing',()=>{
  const f=frame(),base=buildCp2kInput(f,md(f)).text;
  for (const text of [base+'\n&EXT_RESTART\nRESTART_FILE_NAME old.restart\n&END\n',
      base.replace('&VELOCITY','&VELOCITY\nUNIT bohr*au_t^-1'),
      base.replace('&VELOCITY','&VELOCITY\nPINT_UNIT 1'),
      base.replace('&VELOCITY','&VELOCITY\n1 2 3'),
      base.replace('&END VELOCITY','&END VELOCITY\n&VELOCITY\n1 2 3\n4 5 6\n&END'),
      base.replace('&END MOTION','&CONSTRAINT\n&FIXED_ATOMS\nLIST 3\n&END\n&END\n&END MOTION')]) {
    const model=readCp2kInput(text);
    assert.equal(model.inlineVelocities,undefined);
    assert.equal(cp2kInitialSource(model).getFrame(0).cp2kVelocityUnit,undefined);
  }
});

test('LAMMPS source clocks, explicit units, zero velocities and contradictory metadata',()=>{
  const f=frame(),o=md(f);
  const rows=x=>readCp2kInput(buildCp2kInput({...f,...x},o).text).inlineVelocities;
  for (const [style,time] of [['metal',1000],['real',1]]) {
    const q={lammps:true,velocityUnit:undefined,sourceUnits:style};
    compare(rows(q),f.atoms.map(a=>a.velocity.map(x=>x/time/au)));
    assert.throws(()=>rows({...q,lammpsExportUnits:time===1 ? 'metal' : 'real'}),/源单位/);
    assert.throws(()=>rows({...q,velocityUnit:time===1 ? 'angstrom/ps' : 'angstrom/fs'}),/源单位/);
  }
  assert.deepEqual(rows({velocityUnit:'bohr*au_t^-1'}),f.atoms.map(a=>a.velocity));
  compare(rows({velocityUnit:'nm/ps'}),f.atoms.map(a=>a.velocity.map(x=>x*.01/au)));
  for (const bad of [{velocityUnit:undefined},{velocityUnit:'angstrom'},{velocityUnit:[]},
      {velocityUnitSource:'conflict'},{unreadVelocity:true},
      {lammps:true,velocityUnit:undefined,lammpsExportUnits:'metal'},
      {lammps:true,velocityUnit:undefined,sourceUnits:'lj'}])
    assert.throws(()=>rows(bad),e=>e.cp2kField==='initialVelocity' && Boolean(e.english));
  for (const a of f.atoms) a.velocity=[0,0,0];
  assert.deepEqual(rows({}),[[0,0,0],[0,0,0]]);
});

test('Direct values use original POTIM and skew lattice vectors, never the box origin or target time step',()=>{
  const f=frame(),o={...md(f),timestep:.125};
  f.velocityUnit='direct/step';f.cell[1]=[1,7,0];
  for (const velocityPotim of ['',true,0,-2,'0x2',Infinity,undefined]) {
    assert.throws(()=>buildCp2kInput(f,{...o,velocityPotim}),e=>e.cp2kField==='velocityPotim');
  }
  const built=buildCp2kInput(f,{...o,velocityPotim:'2.0'});
  assert.equal(built.initialVelocity.potim,2);
  compare(readCp2kInput(built.text).inlineVelocities,[[4,-14,0],[-3,0,12]].map(v=>v.map(x=>x/au)));
});

test('no silent truncation, hole filling, site renumbering, clipping or projection on constrained axes',()=>{
  const f=frame(),o=md(f);
  const check=(change,re)=>assert.throws(()=>buildCp2kInput({...f,atoms:[f.atoms[0],{...f.atoms[1],...change}]},o),re);
  for (const velocity of [undefined,[1,2],[0,,0],[1,NaN,0],[1,0,0,0]]) check({velocity},/第 2 行/);
  check({id:31},/第 2 行/);check({id:null},/第 2 行/);
  check({movable:[true]},/第 2 行/);
  check({movable:[false,true,false]},/第 2 行的固定轴 XZ/);
  f.atoms[1].movable=[true,false,true];
  assert.match(buildCp2kInput(f,o).text,/COMPONENTS_TO_FIX Y/);
  assert.throws(()=>buildCp2kInput(f,{...o,ensemble:'NPT_F'}),/固定轴 Y.*耦合/);
  assert.throws(()=>buildCp2kInput(f,{...o,collective:[{spring:''}]}),/刚性/);
  f.cell[1][0]=1;
  assert.throws(()=>buildCp2kInput(f,o,{constraintBasis:'lattice'}),/固定轴 Y.*耦合/);
  f.atoms[1].movable=[false,false,false];f.atoms[1].velocity=[0,0,0];
  assert.match(buildCp2kInput(f,o).text,/COMPONENTS_TO_FIX XYZ/);
});

test('frame initializers and stage plans cannot override inherited data or restart switches',()=>{
  const f=frame(),o=md(f);
  for (const change of [{restartFile:'old.restart'},{restartMode:'manual'},{restartMode:'continue'},
      ...['Positions','Cell','Velocities','Counters','Thermostat','Barostat'].map(k=>({['restart'+k]:true}))]) {
    assert.throws(()=>buildCp2kInput(f,{...o,...change}),/仅适用于新计算/);
    assert.throws(()=>cp2kMdStages(f,{...o,...change,initialVelocity:'default'},[stage2]),/首段/);
  }
  const restart=buildCp2kInput(f,{...o,initialVelocity:'default',restartMode:'manual',
    restartFile:'old.restart',restartPositions:true,restartVelocities:true});
  assert.match(restart.text,/RESTART_VEL TRUE/);
  assert.doesNotMatch(restart.text,/&VELOCITY\b/);
});

test('an NVE start defers the shared bath draft to each NVT stage',()=>{
  const f=frame(),o={...md(f),ensemble:'NVE',thermostatType:'NOSE',noseLength:4,noseMts:3,noseTime:123,thermostatTime:0};
  const plan=cp2kMdStages(f,o,[stage2,stage3,stage2]);
  assert.deepEqual(plan.stages.map(s=>s.thermostat),[undefined,'NOSE',undefined,'NOSE']);
  for (const stage of plan.stages) {
    const text=get(plan,stage.input);
    if (stage.ensemble==='NVE') assert.doesNotMatch(text,/&THERMOSTAT|NOSE/);
    else {
      assert.match(text,/TYPE NOSE\s+&NOSE\s+LENGTH 4\s+MTS 3\s+TIMECON \[fs\] 123/);
      const {o:imported}=reopen(text);
      assert.deepEqual([imported.thermostatType,+imported.noseLength,+imported.noseMts,+imported.noseTime],['NOSE',4,3,123]);
    }
  }
  for (const bad of [{...o,noseMts:0},{...o,thermostatType:'CSVR'}]) {
    assert.throws(()=>cp2kMdStages(f,bad,[stage3,stage2]),/MTS|恒温时间常数/);
    assert.deepEqual(cp2kMdStages(f,bad,[stage3]).files,cp2kMdStages(f,o,[stage3]).files);
  }
  assert.throws(()=>buildCp2kInput(f,o),/NOSE/);
  assert.throws(()=>cp2kMdStages(f,{...o,ensemble:'NPT_I'},[stage2]),/首段/);
});

test('each additional MD run takes exactly the preceding final cell, coordinates and velocity',()=>{
  const f=frame(),o={...md(f),thermostatType:'NOSE',printVelocity:true,printIntervals:{printRestart:33,printVelocity:4}};
  const single=buildCp2kInput(f,o).text;
  const plan=cp2kMdStages(f,o,[stage2,stage3,stage2]);
  assert.equal(plan.name,'pair-md-stages.zip');
  assert.equal(buildCp2kInput(f,o).text,single);
  assert.deepEqual(plan.stages.map(s=>s.durationFs),[2.5,3.5,6.5,3.5]);
  assert.deepEqual(JSON.parse(get(plan,'stages.json')).stages,plan.stages);
  assert.match(get(plan,'README.txt'),/Stop.*missing.*STEP_START_VAL/);
  assert.match(get(plan,'README.txt'),/步号与时间归零/);
  assert.equal(plan.files.length,6);
  assert.ok(plan.files.every(f=>!f.name.endsWith('.restart')));
  for (const [i,stage] of plan.stages.entries()) {
    const text=get(plan,stage.input);
    assert.equal(stage.input,'pair-md0'+(i+1)+'.inp');
    assert.equal(stage.checkpoint,stage.project+'.restart');
    assert.ok(text.includes('FILENAME ='+stage.checkpoint+'\n'));
    assert.match(text,/&RESTART ON\s+FILENAME =\S+\.restart\s+ADD_LAST NUMERIC\s+&EACH\s+MD 33/);
    assert.match(text,/&VELOCITIES ON\s+&EACH\s+MD 4/);
    assert.equal(/&VELOCITY\b/.test(text),!i);
    assert.equal(/&THERMOSTAT\s+TYPE NOSE/.test(text),i!==2);
    assert.equal(/&EXT_RESTART/.test(text),i>0);
    if (i>0) {
      assert.equal(stage.requires,plan.stages[i-1].checkpoint);
      assert.ok(text.includes('RESTART_FILE_NAME '+stage.requires+'\n'));
      assert.match(text,/RESTART_DEFAULT FALSE\s+RESTART_POS TRUE\s+RESTART_CELL TRUE\s+RESTART_VEL TRUE\s+&END EXT_RESTART/);
      assert.doesNotMatch(text,/RESTART_COUNTERS|RESTART_THERMOSTAT|RESTART_BAROSTAT|STEP_START_VAL|TIME_START_VAL|WFN_RESTART_FILE_NAME/);
    }
  }
});

test('stage export carries referenced bytes once and blocks conflicting dependencies, partial selections and unsafe plans',()=>{
  const f=frame(),o=md(f);
  const attachments=new Map([['BASIS_MOLOPT',new Uint8Array([1,2,3])]]);
  const plan=cp2kMdStages(f,o,[stage3],{attachments});
  assert.deepEqual(plan.files.filter(f=>f.bytes).map(f=>f.name),['BASIS_MOLOPT']);
  assert.equal(plan.dependencies.find(d=>d.path==='BASIS_MOLOPT').status,'packed');
  assert.equal(plan.dependencies.find(d=>d.path==='GTH_POTENTIALS').status,'target-data');
  assert.throws(()=>cp2kMdStages(f,{...o,basisFile:'pair-md01.restart'},[stage2]),/重名/);
  attachments.set('old.restart',new Uint8Array([4]));
  assert.throws(()=>cp2kMdStages(f,o,[stage2],{attachments}),/附件/);
  for (const stages of [[],Array(8).fill(stage2),[null],[{...stage2,steps:true}],[{...stage2,temperature:NaN}],
      [{...stage2,temperature:0}],[{...stage2,steps:0}],[{...stage3,temperature:300}],
      [{...stage3,timestep:.4}],[{...stage2,ensemble:'NPT_I'}]])
    assert.throws(()=>cp2kMdStages(f,o,stages),e=>Boolean(e.english));
  for (const changes of [{project:'../unsafe'},{project:'p'.repeat(60)},{run:'ENERGY'},{ensemble:'NPT_I'},
      {wavefunction:'old.wfn'},{printRestart:false}])
    assert.throws(()=>cp2kMdStages(f,{...o,...changes},[stage3]),e=>Boolean(e.english));
});

test('custom output names and nonstandard restart controls stay available in the single-run editor',()=>{
  const f=frame(),base=buildCp2kInput(f,md(f)).text;
  for (const [section,line] of [['TRAJECTORY','FILENAME =pos.xyz'],['RESTART','ADD_LAST NO'],
      ['RESTART','SPLIT_RESTART_FILE TRUE']]) {
    const opened=reopen(base.replace('&'+section+' ON','&'+section+' ON\n'+line));
    assert.ok(buildCp2kInput(opened.f,opened.o).text.includes(line));
    assert.throws(()=>cp2kMdStages(opened.f,opened.o,[stage2]),/文件名|自定义/);
  }
});

test('plan timing uses the common time step and only the previous local counters',()=>{
  const f=frame(),o={...md(f),steps:1,timestep:.1};
  const plan=cp2kMdStages(f,o,[{...stage2,steps:2},{...stage3,steps:3}]);
  assert.deepEqual(plan.timing,{steps:6,durationFs:.6,spans:[
    {startFs:0,endFs:.1,previousSteps:null},
    {startFs:.1,endFs:.3,previousSteps:1},
    {startFs:.3,endFs:.6,previousSteps:2}
  ]});
  assert.equal('timing' in JSON.parse(get(plan,'stages.json')),false);
  const full=cp2kMdStages(f,{...o,steps:1e8,timestep:.00001},Array(7).fill({...stage3,steps:1e8}));
  assert.equal(full.timing.steps,8e8);
  assert.equal(full.timing.durationFs,8000);
  assert.equal(full.timing.spans.at(-1).startFs,7000);
});
