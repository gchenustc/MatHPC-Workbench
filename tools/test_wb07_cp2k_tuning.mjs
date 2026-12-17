import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput,expandCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {cp2kLessonForSpec} from '../web/structure/cp2k-lessons.mjs';

// Entirely synthetic Γ-point water and a conventional, periodic diamond Si cell.
// No binary, basis library, potential file or network access is required.
const water={units:'angstrom',atoms:[{element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const si={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
  atoms:[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]].flatMap(r=>[0,.25].map(x=>({element:'Si',position:r.map(v=>(v+x)*5.43)})))};
const build=(frame,overrides={})=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'study'),...overrides});
const ot={solver:'ot'},k={solver:'diagonalization',kpoints:[2,2,2]},md={run:'MD',steps:2,ensemble:'NVT'};
const cg={...ot,otMinimizer:'CG',otLineSearch:'3PNT',otPreconditioner:'FULL_ALL',otEnergyGap:.054422772491976,otGapUnit:'eV'};
const multigrid={ngrids:4,progressionFactor:3,epsDefault:1e-11,epsPgfOrb:1e-6,epsGvgRspace:1e-6};
const outer={outerScf:true,outerEpsScf:1e-7,outerMaxScf:6};
const pulay={...k,mixingMethod:'PULAY_MIXING',pulayHistory:6,pulayAlpha:.1,pulayBeta:.7};
const nose={...md,...ot,thermostatType:'NOSE',noseLength:4,noseMts:3,noseTime:100};
function reopen(text) {
  const input=cp2kInitialSource(readCp2kInput(text)),geometry=input.getFrame(0);
  const options=defaultCp2kOptions(geometry,'copy',structuredClone(input.cp2kSettings));
  return {options,generate:()=>buildCp2kInput(geometry,options)};
}
function reject(frame,settings,key,values) {
  for (const value of values) {
    assert.throws(()=>build(frame,{...settings,[key]:value}),issue=>{
      assert.equal(issue.cp2kField,key,issue.message);
      assert.match(issue.english,/[a-z]/i);
      return true;
    },key+' should reject '+String(value));
  }
  assert.ok(build(frame,settings).text); // a corrected submission must recover immediately
}

test('unaltered presets: single file and every packaged entry remain byte-identical',()=>{
  // SHA-256 of UTF-8 JSON [text, ordered files] generated directly at 3c7464b.
  for (const [frame,settings,expected] of [
    [water,{},'a02e2fa53bbc89449e42b3bb0bc6b9b72e22b6c6dd32f4c3045930462a90c814'],
    [water,ot,'1f44bb6e32800001c98583fba1c03ac4daedac9a5384c3d4dc40d7d31ac7702d'],
    [si,k,'12658104222e4109cce2bfeb7bac69130a9ffb6c13609a48bb829804b98fd644'],
    [water,{...md,...ot},'dc66e516cb1125b646a485f971293d1fc035e0189b9a2b3d4140e2cb40eef9a7'],
    [si,{...md,ensemble:'NPT_I'},'4d132388e215f0fab62430d05d04b5bc922f1784b5fccab663d96c297c1f56ab']
  ]) {
    const result=build(frame,settings),files=cp2kPackageFiles(cp2kPackagePlan(result,'study'));
    assert.equal(createHash('sha256').update(JSON.stringify([result.text,files])).digest('hex'),expected);
  }
});

test('MGRID only: adjacent cutoff ratio needs multiple levels; invalid numeric types are not coerced',()=>{
  const result=build(si,{...k,ngrids:5,progressionFactor:2.5});
  assert.match(result.text,/&MGRID\b[^&]*NGRIDS 5\s+PROGRESSION_FACTOR 2\.5\s+&END MGRID/);
  assert.doesNotMatch(result.text,/EPS_DEFAULT/);
  reject(si,k,'ngrids',[0,17,4.5,true,NaN,{},'0x4','4\n&END']);
  reject(si,k,'progressionFactor',[0,1,11,Infinity,'3 Ry']);
  reject(si,{...k,ngrids:1},'progressionFactor',[3]);
});

test('QS thresholds live in QS and remain independent; blank means engine-derived',()=>{
  const result=build(water,{epsDefault:'1e-12',epsPgfOrb:'1e-7'});
  assert.match(result.text,/&QS\b[^&]*EPS_DEFAULT 1e-12\s+EPS_PGF_ORB 1e-7\s+&END QS/);
  assert.doesNotMatch(result.text,/EPS_GVG_RSPACE|NGRIDS/);
  assert.match(result.text,/&SCF\b[^&]*EPS_SCF 0\.000001/);
  for (const key of ['epsDefault','epsPgfOrb','epsGvgRspace'])
    reject(water,{},key,[null,0,-1e-8,1e-31,1,'1e-9 [eV]',false,Infinity]);
});

test('Γ-only OT: line searches only for CG; no mixed diagonalization or smearing',()=>{
  for (const method of ['2PNT','3PNT','GOLD']) {
    const {text}=build(water,{...cg,otLineSearch:method});
    assert.match(text,/&OT\s+MINIMIZER CG/);
    assert.ok(text.includes('LINESEARCH '+method));
    assert.doesNotMatch(text,/&MIXING|&DIAGONALIZATION/);
  }
  assert.doesNotMatch(build(water,{...cg,otMinimizer:'DIIS'}).text,/LINESEARCH/);
  reject(water,cg,'otMinimizer',['BFGS','cg',null]);
  reject(water,cg,'otLineSearch',['DIIS','2PNT\n&END']);
  assert.throws(()=>build(water,{...cg,smearing:true}));
  assert.throws(()=>build(si,{...k,...cg}));
});

test('9.1 ENERGY_GAP: convert eV to a bare scalar, omit unused gap, warn on small single inverse',()=>{
  const gap=build(water,cg).text.match(/^\s*ENERGY_GAP (.+)$/m)[1];
  assert.equal(+gap,.002);
  assert.equal(build(water,{...cg,otGapUnit:'Ha',otEnergyGap:.002}).text,build(water,cg).text);
  assert.doesNotMatch(build(water,{...cg,otPreconditioner:'FULL_KINETIC'}).text,/ENERGY_GAP/);
  assert.ok(build(water,{...ot,otEnergyGap:.002}).warnings.some(v=>cp2kTuningEnglish(v)?.includes('0.05 Ha')));
  reject(water,cg,'otGapUnit',['Ry','eV\n']);
  reject(water,cg,'otEnergyGap',[0,NaN,-.1]);
  reject(water,cg,'otPreconditioner',['NONE','FULL_ALL\nEXIT']);
});

test('OUTER_SCF has independent limits, validated boolean, distinct lesson and no dormant leakage',()=>{
  const text=build(water,{...cg,...outer}).text;
  assert.match(text,/&SCF\b[^&]*EPS_SCF 0\.000001\s+MAX_SCF 100/);
  assert.match(text,/&OUTER_SCF\s+EPS_SCF 1e-7\s+MAX_SCF 6\s+&END OUTER_SCF/);
  assert.equal(cp2kLessonForSpec({path:'FORCE_EVAL/DFT/SCF/OUTER_SCF',name:'EPS_SCF'}).id,'outerEpsScf');
  assert.equal(cp2kLessonForSpec({path:'FORCE_EVAL/DFT/SCF',name:'EPS_SCF'}).id,'epsScf');
  for (const outerScf of [undefined,false])
    assert.equal(build(water,{outerScf,outerEpsScf:NaN,outerMaxScf:-1}).text,build(water).text);
  reject(water,outer,'outerScf',['false',1,[],null]);
  reject(water,outer,'outerEpsScf',[1e-5,1e-16,0,'']);
  reject(water,outer,'outerMaxScf',[0,2.5,10001]);
});

test('diagonalized Si: Pulay and Broyden have mutually exclusive history, independent coefficients',()=>{
  const {text}=build(si,{...pulay,broydenHistory:-1});
  assert.match(text,/&MIXING\s+METHOD PULAY_MIXING\s+ALPHA 0.4\s+NPULAY 6\s+PULAY_ALPHA 0.1\s+PULAY_BETA 0.7\s+&END MIXING/);
  assert.doesNotMatch(text,/NBROYDEN|&OT/);
  const switched=build(si,{...pulay,mixingMethod:'BROYDEN_MIXING',broydenHistory:9,pulayAlpha:NaN});
  assert.match(switched.text,/NBROYDEN 9/);
  assert.doesNotMatch(switched.text,/PULAY/);
  const direct=build(si,{...pulay,mixingMethod:'DIRECT_P_MIXING',broydenHistory:-1,pulayAlpha:NaN});
  assert.match(direct.text,/&MIXING\s+METHOD DIRECT_P_MIXING\s+ALPHA 0.4\s+&END MIXING/);
  assert.doesNotMatch(direct.text,/NBROYDEN|PULAY/);
  reject(si,pulay,'mixingMethod',['DIRECT','PULAY']);
  reject(si,pulay,'pulayHistory',[0,2.3,1001]);
  for (const key of ['pulayAlpha','pulayBeta']) reject(si,pulay,key,[-1,1.1,NaN,true,'']);
});

test('NVT Nosé–Hoover: separate CSVR, chain, substeps and tau; prohibit thermostat carryover',()=>{
  const {text}=build(water,nose);
  assert.match(text,/&THERMOSTAT\s+TYPE NOSE\s+&NOSE\s+LENGTH 4\s+MTS 3\s+TIMECON \[fs\] 100\s+&END NOSE/);
  assert.doesNotMatch(text,/CSVR/);
  assert.doesNotMatch(build(water,{...nose,run:'ENERGY'}).text,/NOSE|&THERMOSTAT/);
  assert.doesNotMatch(build(water,{...nose,thermostatType:'CSVR',noseLength:NaN}).text,/NOSE/);
  assert.ok(build(water,{...nose,noseTime:.5}).warnings.some(v=>cp2kTuningEnglish(v)?.includes('TIMECON')));
  for (const invalid of [{ensemble:'NVE'},{ensemble:'NPT_I'},{ensemble:'NPT_F'},
    {restartMode:'continue'},{restartThermostat:true,restartFile:'old.restart'}])
    assert.throws(()=>build(si,{...nose,...invalid}),{cp2kField:'thermostatType'});
  for (const key of ['noseLength','noseMts']) reject(water,nose,key,[0,1.5,101]);
  reject(water,nose,'noseTime',[0,-1,1e7,'']);
  reject(water,nose,'thermostatType',['NHC','NOSE\n&END']);
});

test('single-file read-back and project includes preserve chosen tuning; aliases and units normalize',async()=>{
  for (const [frame,cfg] of [[water,{...cg,...multigrid,...outer}],[si,pulay],[water,nose],[si,{...k,...outer}]]) {
    const result=build(frame,cfg),plan=cp2kPackagePlan(result,'study');
    const files=cp2kPackageFiles(plan);
    const expanded=await expandCp2kInput(plan.main,name=>files.find(file=>file.name===name).text);
    for (const text of [result.text,expanded,result.text.replace('MTS 3','MULTIPLE_TIME_STEPS 3')
      .replace('TIMECON [fs] 100','TIMECON [ps] 0.1').replace('NPULAY 6','NBUFFER 6')
      .replace('EPS_DEFAULT 1e-11','EPS_DEFAULT 1D-11').replace('EPS_GVG_RSPACE','EPS_GVG')
      .replace('LINESEARCH 3PNT','LINE_SEARCH 3PNT')]) {
      const {options,generate}=reopen(text);
      assert.equal(options.reviewTuning,false);
      assert.equal(generate().text,result.text);
    }
  }
});

test('out-of-preset imported settings require review; OFF sections must never turn on',()=>{
  const {text}=build(water,{...cg,...outer});
  const disabled=reopen(text.replace('&OT\n','&OT OFF\n').replace('&OUTER_SCF\n','&OUTER_SCF OFF\n'));
  assert.equal(disabled.options.solver,'diagonalization');
  assert.doesNotMatch(disabled.generate().text,/&OT|&OUTER_SCF/);
  for (const changed of [text.replace('3PNT','UNKNOWN'),text.replace('FULL_ALL','FULL_ALL\n        STEPSIZE 0.2'),
    text.replace('ENERGY_GAP 0.002','ENERGY_GAP [eV] 0.2'),text.replace('METHOD GPW','METHOD UNKNOWN'),
    text.replace('LINESEARCH 3PNT','LINESEARCH 2PNT\n        LINESEARCH 3PNT')]) {
    const {options,generate}=reopen(changed);
    assert.equal(options.reviewTuning,true);
    assert.ok(generate().warnings.some(message=>cp2kTuningEnglish(message)?.includes('project editor')));
  }
  // An OT deck with only the method changed lacks the all-electron libraries.
  const gapw=reopen(text.replace('METHOD GPW','METHOD GAPW'));
  assert.equal(gapw.options.reviewGapw,true);
  assert.throws(gapw.generate,e=>e.cp2kField==='gapw');
  const damaged=defaultCp2kOptions(water,'study',{mixingAlpha:Infinity,broydenHistory:5});
  assert.equal(damaged.reviewTuning,true);
  assert.throws(()=>buildCp2kInput(water,damaged),{cp2kField:'mixingAlpha'});
  damaged.mixingAlpha=.4;
  assert.match(buildCp2kInput(water,damaged).text,/NBROYDEN 5/);
  for (const tuning of [{outerScf:'false'},{ngrids:Infinity},{epsDefault:NaN},{otMinimizer:['CG']}]) {
    const settings=defaultCp2kOptions(water,'study',{tuning});
    assert.equal(settings.reviewTuning,true);
    assert.doesNotMatch(buildCp2kInput(water,settings).text,/NaN|Infinity|&OUTER_SCF/);
  }
});
