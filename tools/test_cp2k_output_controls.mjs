import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,cp2kOutputSchedule,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';

// Synthetic, hand-checkable input only. No CP2K executable, trajectory or potential files.
// CP2K 9.1: https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/PRINT/TRAJECTORY.html
//           https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/PRINT/VELOCITIES.html
const frame={cell:[[6,0,0],[0,6,0],[0,0,6]],pbc:[true,true,true],units:'angstrom',
  atoms:[[1,1,1],[2,2,2]].map((position,i)=>({id:i+1,position,element:'Si'}))};
const md=changes=>buildCp2kInput(frame,{...defaultCp2kOptions(frame),run:'MD',...changes});
const row=(result,key)=>result.outputSchedule.find(item=>item.key===key);
const motion=result=>readCp2kInput(result.text).settings.outputs.motion;
function reopen(text) {
  const source=cp2kInitialSource(readCp2kInput(text)), geometry=source.getFrame(0);
  const options=defaultCp2kOptions(geometry,'case',structuredClone(source.cp2kSettings));
  return {options,generate:()=>buildCp2kInput(geometry,options)};
}

test('single-point force tables follow FORCE_EVAL and ignore inactive motion sections',()=>{
  const base=buildCp2kInput(frame,{...defaultCp2kOptions(frame),run:'ENERGY_FORCE',print:'MEDIUM'}).text;
  const dormant=base+'\n&MOTION\n &PRINT\n &FORCES ON\n &END FORCES\n &STRESS ON\n &END STRESS\n &END PRINT\n&END MOTION\n';
  const restored=reopen(dormant);
  assert.equal(restored.options.printForce,false);
  assert.equal(restored.options.printStress,false);
  assert.equal(restored.generate().forceTable,null);
  assert.doesNotMatch(restored.generate().text,/&FORCES\b|STRESS_TENSOR ANALYTICAL/);
  for (const print of ['HIGH','DEBUG']) {
    const defaults=reopen(base.replace('PRINT_LEVEL MEDIUM','PRINT_LEVEL '+print));
    assert.equal(defaults.options.printForce,true);
    assert.equal(defaults.generate().forceTable,'STDOUT');
    defaults.options.printForce=false;
    assert.match(defaults.generate().text,/&FORCES OFF/);
    assert.equal(reopen(defaults.generate().text).generate().forceTable,null);
  }
});

test('force computation, table switch and file redirection round-trip independently',()=>{
  const text=buildCp2kInput(frame,{...defaultCp2kOptions(frame),printForce:true,print:'MEDIUM'}).text;
  for (const [key,destination] of [['', 'STDOUT'],['__STD_OUT__','STDOUT'],['=force.dat','force.dat'],['force','FILENAME force']]) {
    const raw=text.replace('&FORCES ON','&FORCES'+(key?'\n FILENAME '+key:''));
    const {options,generate}=reopen(raw);
    assert.equal(generate().forceTable,destination,key);
    if(key)assert.ok(generate().text.includes('FILENAME '+key+'\n'));
    assert.equal(reopen(generate().text).generate().forceTable,destination,key);
    options.printForce=false;
    assert.match(generate().text,/RUN_TYPE ENERGY_FORCE/);
    assert.match(generate().text,/&FORCES OFF/);
    assert.equal(generate().forceTable,null);
    const energy=reopen(raw.replace('RUN_TYPE ENERGY_FORCE','RUN_TYPE ENERGY')).generate();
    assert.equal(energy.forceTable,null);
    assert.ok(energy.warnings.some(w=>w.includes('计算原子受力')));
  }
});

test('velocity metadata survives import, preview, export and independent interval edits',()=>{
  const text=md().text.replace('&TRAJECTORY ON',
    '&VELOCITIES ON\n FILENAME =vel.xyz\n &EACH\n MD 5\n &END EACH\n&END VELOCITIES\n&TRAJECTORY ON');
  const {options,generate}=reopen(text);
  assert.equal(options.printVelocity,true);
  assert.equal(options.printIntervals.printVelocity,5);
  const result=generate(), velocity=row(result,'VELOCITIES');
  assert.equal(velocity.enabled,true);
  assert.equal(velocity.interval,5);
  assert.equal(velocity.filename,'=vel.xyz');
  assert.equal(velocity.pattern,'FILENAME =vel.xyz');
  assert.equal(velocity.format,'XMOL');
  assert.equal(velocity.unit,'bohr*au_t^-1');
  assert.deepEqual(motion(result).VELOCITIES,motion({text}).VELOCITIES);
  assert.deepEqual(cp2kOutputSchedule(result.text).find(item=>item.filename==='=vel.xyz').each,[{kind:'MD',steps:5}]);
  options.printIntervals.printVelocity=7;
  const edited=generate();
  assert.deepEqual(motion(edited).VELOCITIES.each,[['MD','7']]);
  assert.equal(row(edited,'TRAJECTORY').interval,10);
  assert.equal(row(edited,'CELL').interval,10);
  assert.doesNotMatch(edited.text,/RESTART_VEL|&VELOCITY\b/);
  options.printVelocity=false;
  assert.equal(motion(generate()).VELOCITIES.level,'OFF');
});

test('EACH MD 0 with ADD_LAST is a last-step request, not a routine frame or guarantee',()=>{
  for (const last of ['NUMERIC','SYMBOLIC','NO']) {
    const text=md().text.replace('&TRAJECTORY ON','&TRAJECTORY ON\n ADD_LAST '+last)
      .replace(/(&TRAJECTORY ON[\s\S]*?MD )10/,(_,prefix)=>prefix+'0');
    const {options,generate}=reopen(text);
    const result=generate(), positions=row(result,'TRAJECTORY');
    assert.equal(positions.enabled,false);
    assert.equal(positions.interval,0);
    assert.equal(positions.last,last);
    assert.equal(positions.addLast,last!=='NO');
    assert.deepEqual(motion(result).TRAJECTORY,motion({text}).TRAJECTORY);
    assert.equal(row(reopen(text.replace('&TRAJECTORY ON','&TRAJECTORY OFF')).generate(),'TRAJECTORY').addLast,false);
    options.printTraj=true;
    options.printIntervals.printTraj=6;
    assert.deepEqual(motion(generate()).TRAJECTORY.each,[['MD','6']]);
  }
});

test('legacy defaults, explicit position formats and independent MD intervals follow the 9.1 schema',async()=>{
  const {readFile}=await import('node:fs/promises');
  const schema=JSON.parse(await readFile(new URL('../web/structure/cp2k-91-schema.json',import.meta.url),'utf8'));
  assert.equal(schema.version,'9.1');
  const lookup=(path,name)=>schema.sections.find(r=>r[0]==='MOTION/PRINT/'+path)[3]
    .map(id=>schema.keywords[id]).find(k=>k[0]===name);
  const legacy=md({trajectoryFormat:undefined,printVelocity:undefined});
  assert.equal(md().text,legacy.text);
  assert.doesNotMatch(legacy.text,/&VELOCITIES|&TRAJECTORY ON\s+FORMAT/);
  for (const key of ['TRAJECTORY','VELOCITIES']) {
    assert.equal(row(legacy,key).format,lookup(key,'FORMAT')[3]);
    assert.equal(row(legacy,key).unit,lookup(key,'UNIT')[3]);
    assert.equal(row(legacy,key).last,lookup(key,'ADD_LAST')[3]);
  }
  assert.equal(row(legacy,'RESTART').last,lookup('RESTART','ADD_LAST')[3]);
  assert.equal(lookup('VELOCITIES','FORMAT')[7].includes('PDB'),false);
  for (const format of ['XMOL','PDB']) {
    assert.ok(lookup('TRAJECTORY','FORMAT')[7].includes(format));
    const result=md({trajectoryFormat:format,printVelocity:true,printIntervals:{printVelocity:3,printTraj:8,printCell:4}});
    const parsed=motion(result);
    assert.deepEqual(parsed.TRAJECTORY.rows,[['FORMAT',format]]);
    assert.deepEqual(parsed.TRAJECTORY.each,[['MD','8']]);
    assert.deepEqual(parsed.VELOCITIES,{level:'ON',rows:[],each:[['MD','3']]});
    assert.deepEqual(parsed.CELL.each,[['MD','4']]);
    assert.equal(row(result,'TRAJECTORY').pattern,format==='XMOL' ? '*-pos-*.xyz' : '*-pos-*.pdb');
    assert.equal(row(result,'VELOCITIES').pattern,'*-vel-*.xyz');
    assert.equal(row(result,'VELOCITIES').format,'XMOL');
    assert.equal(reopen(result.text).generate().text,result.text);
  }
});

test('custom names, units, formats and other iteration levels survive; only the chosen format changes',()=>{
  const input=md({printVelocity:true}).text
    .replace('&TRAJECTORY ON','&TRAJECTORY ON\n FILENAME "my path"\n FORMAT XYZ\n UNIT bohr\n ADD_LAST NUMERIC')
    .replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =speed.dat\n FORMAT ATOMIC\n UNIT angstrom*fs^-1\n ADD_LAST SYMBOLIC')
    .replace(/(&VELOCITIES ON[\s\S]*?&EACH)/,'$1\n GEO_OPT 7');
  const {options,generate}=reopen(input);
  const original=generate(), position=row(original,'TRAJECTORY'), velocity=row(original,'VELOCITIES');
  assert.equal(options.trajectoryFormat,'inherit');
  assert.equal(position.format,'XYZ');
  assert.equal(position.unit,'bohr');
  assert.equal(position.filename,'my path');
  assert.equal(position.addLast,true);
  assert.equal(velocity.format,'ATOMIC');
  assert.equal(velocity.unit,'angstrom*fs^-1');
  assert.equal(velocity.last,'SYMBOLIC');
  assert.match(original.text,/&TRAJECTORY ON\s+FILENAME "my path"\s/);
  assert.ok(original.warnings.some(w=>w.includes('FILENAME')));
  assert.match(original.text,/&VELOCITIES ON\s+FILENAME =speed\.dat\s/);
  assert.deepEqual(motion(original),motion({text:input}));
  options.trajectoryFormat='PDB';
  const changed=generate(), modified=motion(changed);
  assert.equal(row(changed,'TRAJECTORY').format,'PDB');
  assert.deepEqual(modified.TRAJECTORY.rows.filter(([name])=>name==='FORMAT'),[['FORMAT','PDB']]);
  assert.equal(row(changed,'TRAJECTORY').filename,'my path');
  assert.deepEqual(modified.VELOCITIES,motion(original).VELOCITIES);
  const scan=cp2kOutputSchedule(changed.text).find(r=>r.filename==='=speed.dat');
  assert.equal(scan.format,'ATOMIC');
  assert.equal(scan.unit,'angstrom*fs^-1');
  assert.deepEqual(scan.each,[{kind:'MD',steps:10},{kind:'GEO_OPT',steps:7}]);
  options.trajectoryFormat='inherit';
  assert.equal(generate().text,original.text);
});

test('velocity output is MD-only, independent of both position output and restart velocity input',()=>{
  const result=md({printTraj:false,printVelocity:true,stride:17});
  assert.equal(row(result,'TRAJECTORY').enabled,false);
  assert.deepEqual(motion(result).VELOCITIES.each,[['MD','17']]);
  const restart=md({restartFile:'prior.restart',restartVelocities:true});
  assert.match(restart.text,/RESTART_VEL TRUE/);
  assert.doesNotMatch(restart.text,/&VELOCITIES/);
  assert.equal(row(restart,'VELOCITIES').enabled,false);
  const {generate,options}=reopen(result.text);
  for (const run of ['ENERGY','ENERGY_FORCE','VIBRATIONAL_ANALYSIS','GEO_OPT','CELL_OPT']) {
    options.run=run;
    const next=generate();
    assert.equal(row(next,'VELOCITIES'),undefined);
    assert.doesNotMatch(next.text,/&VELOCITIES|RESTART_VEL/);
  }
  options.run='MD';
  assert.equal(generate().text,result.text);
});

test('disabled rows do not validate stale strides; malformed active values cannot become keywords',()=>{
  for (const printVelocity of [0,-1,1.25,10000001,Infinity,NaN,'oops','2\n&END']) {
    assert.throws(()=>md({printVelocity:true,printIntervals:{printVelocity}}),/VELOCITIES/);
    assert.equal(md({printVelocity:false,printIntervals:{printVelocity}}).text,md({printIntervals:{}}).text);
    assert.doesNotMatch(md({run:'GEO_OPT',printVelocity:true,printIntervals:{printVelocity}}).text,/&VELOCITIES/);
  }
  for (const trajectoryFormat of ['DCD','PDB\n&END','',123]) assert.throws(()=>md({trajectoryFormat}),/XMOL/);
  assert.equal(row(md({printVelocity:true,stride:19,printIntervals:{printVelocity:''}}),'VELOCITIES').interval,19);
});

test('implicit thresholds, zero velocity interval, OFF and explicit re-enabling agree with preview',()=>{
  const input=md({printVelocity:true}).text.replace('&VELOCITIES ON','&VELOCITIES\n ADD_LAST NUMERIC');
  const medium=reopen(input);
  assert.equal(medium.options.printVelocity,false);
  assert.equal(row(medium.generate(),'VELOCITIES').addLast,false);
  assert.equal(motion(medium.generate()).VELOCITIES.level,undefined);
  medium.options.printVelocity=true;
  assert.equal(motion(medium.generate()).VELOCITIES.level,'ON');
  const high=input.replace('PRINT_LEVEL MEDIUM','PRINT_LEVEL HIGH');
  assert.equal(reopen(high).options.printVelocity,true);
  const zero=reopen(high.replace(/(&VELOCITIES[\s\S]*?MD )10/,(_,prefix)=>prefix+'0')).generate();
  assert.equal(row(zero,'VELOCITIES').enabled,false);
  assert.equal(row(zero,'VELOCITIES').interval,0);
  assert.equal(row(zero,'VELOCITIES').addLast,true);
  assert.deepEqual(motion(zero).VELOCITIES.each,[['MD','0']]);
  for (const print of ['HIGH','DEBUG']) {
    assert.equal(motion(md({print})).VELOCITIES.level,'OFF');
    const legacy=md({print,printVelocity:undefined});
    assert.doesNotMatch(legacy.text,/&VELOCITIES/);
    assert.equal(row(legacy,'VELOCITIES').interval,1);
    const old=reopen(legacy.text);
    assert.equal(old.options.printVelocity,true);
    assert.equal(old.generate().text,legacy.text);
    old.options.printVelocity=false;
    assert.equal(motion(old.generate()).VELOCITIES.level,'OFF');
  }
});

test('variable-cell warnings follow independently enumerated frame steps, including an unpaired final request',()=>{
  for (const setting of [{ensemble:'NPT_I'},{ensemble:'NPT_F'},{run:'CELL_OPT'}]) {
    for (const printTraj of [1,3,4,6,12]) for (const printCell of [1,2,3,6]) {
      const result=md({...setting,printIntervals:{printTraj,printCell}});
      const steps=Array.from({length:12},(_,i)=>i+1);
      const uncovered=steps.some(i=>i%printTraj===0 && i%printCell!==0);
      assert.equal(result.warnings.some(w=>w.includes('整除')),uncovered);
    }
    assert.ok(md({...setting,printCell:false}).warnings.some(w=>w.includes('缺少逐帧晶胞')));
  }
  const text=md({ensemble:'NPT_F',steps:11}).text.replace('&TRAJECTORY ON','&TRAJECTORY ON\n ADD_LAST NUMERIC')
    .replace(/(&TRAJECTORY ON[\s\S]*?MD )10/,(_,prefix)=>prefix+'0');
  assert.ok(reopen(text).generate().warnings.some(w=>w.includes('核对实际输出步号')));
  const aligned=text.replace('&CELL ON','&CELL ON\n ADD_LAST NUMERIC');
  assert.ok(!reopen(aligned).generate().warnings.some(w=>w.includes('核对实际输出步号')));
  const fixed=md({printIntervals:{printTraj:5,printCell:3}});
  assert.ok(!fixed.warnings.some(w=>w.includes('整除')));
});

test('expected runtime files are absent from ZIP entries and external dependencies',()=>{
  const text=md({trajectoryFormat:'PDB',printVelocity:true}).text
    .replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =vel.xyz');
  const result=reopen(text).generate();
  const plan=cp2kPackagePlan(result,'sample');
  assert.deepEqual(cp2kPackageFiles(plan).map(file=>file.name),[
    'sample.inp','method.inc','structure.inc','manifest.json','README.txt'
  ]);
  assert.ok(!plan.dependencies.some(item=>item.value.includes('vel.xyz')));
  assert.match(plan.files[0].text,/&VELOCITIES ON\s+FILENAME =vel\.xyz\s/);
});
