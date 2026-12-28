import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {gridDraft} from '../web/structure/cp2k-lab-convergence.mjs';
import {aimdDraft,aimdPlan,printPlan} from '../web/structure/cp2k-lab-dynamics.mjs';
import {uSeries} from '../web/structure/cp2k-lab-materials.mjs';
import {parseDraft} from '../web/structure/cp2k-lab-source.mjs';
import {trialDraft} from '../web/structure/cp2k-lab-target.mjs';
import {cp2kScanCases,parseCp2kScan} from '../web/structure/cp2k-workflows.mjs';

const frame={cell:[[7,0,0],[0,7,0],[0,0,7]],pbc:[true,true,true],units:'angstrom',
  atoms:[[3.1,3.5,3.5],[3.9,3.5,3.5]].map((position,i)=>({id:i+1,position,element:'H'}))};
const scan=parseCp2kScan('300,400','','','');
const input=run=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'h2'),run,steps:7,iterations:11,
  ensemble:'NVE',vibrationDx:.018,print:'MEDIUM',printForce:false}).text;
function reopen(text) {
  const model=readCp2kInput(text),source=cp2kInitialSource(model),geometry=source.getFrame(0);
  const options=defaultCp2kOptions(geometry,'case',structuredClone(source.cp2kSettings));
  return {model,options,generate:changes=>buildCp2kInput(geometry,{...options,...changes})};
}

test('GLOBAL IOLEVEL preserves implicit single-point forces in preview and scans',()=>{
  const base=input('ENERGY_FORCE');
  for (const level of ['HIGH','DEBUG','MEDIUM','LOW','SILENT']) {
    const {options,generate}=reopen(base.replace('PRINT_LEVEL MEDIUM','iolevel '+level.toLowerCase()));
    assert.equal(options.print,level);
    const destination=['HIGH','DEBUG'].includes(level) ? 'STDOUT' : null;
    assert.equal(options.printForce,Boolean(destination));
    assert.equal(generate().forceTable,destination);
    for (const row of cp2kScanCases(options,scan)) {
      const result=generate(row);
      assert.ok(result.text.includes('PRINT_LEVEL '+level+'\n'));
      assert.equal(result.forceTable,destination);
      assert.equal(reopen(result.text).generate().forceTable,destination);
    }
  }
});

test('GLOBAL default is MEDIUM and explicit FORCES OFF wins over IOLEVEL HIGH',()=>{
  const base=input('ENERGY_FORCE');
  const implicit=reopen(base.replace('PRINT_LEVEL MEDIUM',''));
  assert.equal(implicit.options.print,'MEDIUM');
  assert.equal(implicit.generate().forceTable,null);
  const off=reopen(base.replace('PRINT_LEVEL MEDIUM','IOLEVEL HIGH')
    .replace('&END FORCE_EVAL','  &PRINT\n    &FORCES OFF\n    &END FORCES\n  &END PRINT\n&END FORCE_EVAL'));
  assert.equal(off.options.print,'HIGH');
  assert.equal(off.generate().forceTable,null);
  assert.match(off.generate().text,/&FORCES OFF/);
});

for (const [alias,run,key,value] of [
  ['MOLECULAR_DYNAMICS','MD','steps',7],
  ['GEOMETRY_OPTIMIZATION','GEO_OPT','iterations',11],
  ['NORMAL_MODES','VIBRATIONAL_ANALYSIS','vibrationDx',.018]
]) test(alias+' keeps task controls on regeneration and cannot enter single-point scans',()=>{
  const base=input(run),canonical=reopen(base);
  const {model,options,generate}=reopen(base.replace('RUN_TYPE '+run,'run_type '+alias.toLowerCase()));
  assert.equal(model.settings.runType,run);
  assert.equal(options.run,run);
  assert.equal(options.sourceRun,run);
  assert.equal(options[key],value);
  assert.throws(()=>cp2kScanCases(options,scan),/单点/);
  const result=generate();
  assert.equal(result.text,canonical.generate().text);
  assert.equal(reopen(result.text).options.run,run);
});

test('non-repeatable GLOBAL settings reject canonical and alias duplicates in either order',()=>{
  for (const pair of ['PRINT_LEVEL HIGH\niolevel HIGH','IOLEVEL LOW\nprint_level MEDIUM','IOLEVEL HIGH\niolevel LOW']) {
    assert.throws(()=>readCp2kInput('&GLOBAL\n'+pair+'\n&END GLOBAL'),/GLOBAL.*PRINT_LEVEL/);
  }
  for (const task of ['MD','ENERGY_FORCE']) {
    assert.throws(()=>readCp2kInput('&GLOBAL\nRUN_TYPE '+task+'\nrun_type MOLECULAR_DYNAMICS\n&END GLOBAL'),/GLOBAL.*RUN_TYPE/);
  }
});

test('alias matching is exact and scoped to GLOBAL',()=>{
  const {settings}=readCp2kInput('&GLOBAL\nRUN_TYPE NORMAL_MODES_EXTRA\nIOLEVEL_EXTRA HIGH\n&END GLOBAL\n&MOTION\n IOLEVEL HIGH\n&END MOTION');
  assert.equal(settings.runType,'NORMAL_MODES_EXTRA');
  assert.equal(settings.print,undefined);
  for (const row of ['IOLEVEL','IOLEVEL HIGH DEBUG','RUN_TYPE MOLECULAR_DYNAMICS EXTRA'])
    assert.throws(()=>readCp2kInput('&GLOBAL\n'+row+'\n&END GLOBAL'),/GLOBAL/);
});

const draft=text=>parseDraft('h2.inp',new Map([['h2.inp',text]]));
const md=input('MD').replace('&TRAJECTORY ON','&VELOCITIES HIGH\n FILENAME =vel.xyz\n &EACH\n MD 2\n &END EACH\n&END VELOCITIES\n&TRAJECTORY ON');
test('MD planner reads IOLEVEL for explicit print thresholds and preserves the MEDIUM default',async()=>{
  for (const [row,count] of [['PRINT_LEVEL HIGH',4],['iolevel high',4],['IOLEVEL LOW',0],['',0]]) {
    const p=await draft(md.replace('PRINT_LEVEL MEDIUM',row));
    const report=printPlan(p,['vacf'],{},true);
    assert.equal(report.rows[0].old.active,count>0,row);
    assert.equal(report.rows[0].count,count,row);
  }
});

test('MD planner accepts the verified task alias without changing the source or relaxing uniqueness checks',async()=>{
  const text=md.replace('RUN_TYPE MD','RUN_TYPE molecular_dynamics').replace('PRINT_LEVEL MEDIUM','IOLEVEL HIGH');
  const p=await draft(text);
  assert.equal(printPlan(p,['vacf'],{},true).together,4);
  const proposed=printPlan(p,['vacf']).draft.get('h2.inp');
  assert.match(proposed,/RUN_TYPE molecular_dynamics/);
  assert.match(proposed,/IOLEVEL HIGH/);
  assert.equal(p.files.get('h2.inp'),text);
  for (const bad of [text.replace('molecular_dynamics','GEOMETRY_OPTIMIZATION'),
    text.replace('IOLEVEL HIGH','IOLEVEL HIGH\n PRINT_LEVEL HIGH'),
    text+'\n&GLOBAL\n RUN_TYPE MD\n&END GLOBAL']) {
    const invalid=await draft(bad);
    assert.throws(()=>printPlan(invalid,['vacf']),/MD|GLOBAL/);
  }
});

for (const [name,generate] of [
  ['AIMD',p=>aimdDraft(p,aimdPlan(),0).files.get('h2.inp')],
  ['grid',p=>gridDraft(p,300,40).get('h2.inp')],
  ['materials',p=>uSeries(p,{kind:'H',l:0,us:'0 1'})[0].files.get('h2.inp')],
  ['trial',async p=>(await trialDraft(p)).expanded]
]) test(name+' drafts replace one print level and refuse ambiguous declarations',async()=>{
  const base=input('ENERGY_FORCE');
  for (const keyword of ['iolevel','PRINT_LEVEL','']) {
    const text=base.replace('PRINT_LEVEL MEDIUM',keyword ? keyword+' HIGH ! keep this note' : '');
    const p=await draft(text),out=await generate(p);
    assert.equal(readCp2kInput(out).settings.print,'MEDIUM');
    if (keyword && name!=='trial') assert.ok(out.includes(keyword+' MEDIUM ! keep this note'));
    assert.equal(p.files.get('h2.inp'),text);
  }
  const ambiguous=await draft(base.replace('PRINT_LEVEL MEDIUM','IOLEVEL HIGH\n PRINT_LEVEL LOW'));
  await assert.rejects(async()=>generate(ambiguous),/PRINT_LEVEL/);
  if (name!=='trial') {
    const variable=await draft('@SET LEVEL HIGH\n'+base.replace('PRINT_LEVEL MEDIUM','IOLEVEL ${LEVEL}'));
    await assert.rejects(async()=>generate(variable),/变量/);
  }
});
