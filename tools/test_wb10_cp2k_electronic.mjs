import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildCp2kInput,cp2kTuningEnglish,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,parseCp2kInputTree,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {cp2kLessonForSpec} from '../web/structure/cp2k-lessons.mjs';

const water={units:'angstrom',atoms:[
  {element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const project='wb10-water';
const make=(changes={})=>buildCp2kInput(water,{...defaultCp2kOptions(water,project),...changes});
const section=(node,name)=>node.sections.find(child=>child.name===name);
const dft=text=>section(section(parseCp2kInputTree(text).root,'FORCE_EVAL'),'DFT');
const sha=text=>createHash('sha256').update(text).digest('hex');
function reopen(text) {
  const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0);
  const opts=defaultCp2kOptions(frame,'fallback',src.cp2kSettings);
  return {opts,result:buildCp2kInput(frame,opts)};
}
const base=()=>make({run:'ENERGY',box:[8,8,8],cutoff:120,relativeCutoff:25,epsScf:1e-6,maxScf:40});
const strip=(text,name)=>text.replace(new RegExp('^ +&'+name+' ON\\n[\\s\\S]*?^ +&END '+name+'\\n','m'),'');

test('WB10 #4/#5 do not change pre-WB10 default/IR byte fingerprints',()=>{
  assert.equal(sha(make().text),'620673c816c9b848898dddb813df6a1e8ed7116c1f98e735289397128f81a57b');
  const ir={run:'VIBRATIONAL_ANALYSIS',vibrationIr:true};
  assert.equal(sha(make(ir).text),'f5e83037464554a9df93274fafd338124af4fb0eb8e96f7c9f65a971c200a04c');
  assert.equal(make({...ir,multipoles:true,moMolden:true}).text,make(ir).text);
  assert.doesNotMatch(make({run:'GEO_OPT',multipoles:true,moMolden:true}).text,/MO_MOLDEN|MOMENTS ON/);
  assert.deepEqual(make({run:'MD',multipoles:true,moMolden:true}).electronicOutputs,{});
});

test('WB10 #4 emits independent one-shot MOMENTS, keeps exact SCF and coordinates',()=>{
  const result=make({multipoles:true,momentOrder:2,momentReference:'COM'});
  const block=section(section(dft(result.text),'PRINT'),'MOMENTS');
  assert.deepEqual(block.args,['ON']);
  assert.deepEqual(block.rows,[['PERIODIC','FALSE'],['MAX_MOMENT','2'],['REFERENCE','COM'],['FILENAME','__STD_OUT__']]);
  assert.equal(strip(result.text,'MOMENTS').replace(/^    &PRINT\n    &END PRINT\n/m,''),make().text);
  const src=reopen(result.text);
  assert.deepEqual(src.result.electronicOutputs,{multipoles:{order:2,reference:'COM'}});
  assert.deepEqual(section(section(dft(src.result.text),'PRINT'),'MOMENTS').rows,block.rows);
  assert.deepEqual(make({multipoles:true,solver:'ot'}).electronicOutputs,{multipoles:{order:1,reference:'ZERO'}});
});

test('WB10 #5 writes only CP2K input + 9.1 native keywords, no ADDED_MOS or vibration Molden',()=>{
  const result=make({multipoles:true,moMolden:true,moldenDigits:10});
  const block=section(section(dft(result.text),'PRINT'),'MO_MOLDEN');
  assert.deepEqual(block.args,['ON']);
  assert.deepEqual(block.rows,[['GTO_KIND','SPHERICAL'],['NDIGITS','10']]);
  assert.equal(strip(result.text,'MO_MOLDEN'),make({multipoles:true}).text);
  assert.doesNotMatch(result.text,/ADDED_MOS|MOLDEN_VIB|NLUMO/);
  for(const file of cp2kPackageFiles(cp2kPackagePlan(result,project)))
    assert.doesNotMatch(file.name,/\.molden$|^case\.out$/i);
  const src=reopen(result.text);
  assert.deepEqual(src.result.electronicOutputs,{multipoles:{order:1,reference:'ZERO'},moMolden:{digits:10}});
  assert.equal(src.opts.moMolden,true);
});

test('WB10 rejects incompatible settings without adjusting the old generator',()=>{
  for(const changes of [{charge:1,multiplicity:2},{unrestricted:true},{smearing:true},{periodic:'XYZ'},
    {periodic:'XY',kpoints:[2,2,1]},{poisson:'ANALYTIC'}]) {
    for (const feature of ['multipoles','moMolden'])
      assert.throws(()=>make({...changes,[feature]:true}),e=>e.cp2kField===feature && /neutral.*Γ/.test(e.english));
  }
  assert.throws(()=>make({moMolden:true,solver:'ot'}),e=>e.cp2kField==='moMolden' && /ADDED_MOS/.test(e.english));
  assert.throws(()=>make({moMolden:true,moCubes:true,moAddedMos:2}),e=>e.cp2kField==='moMolden' && /virtual/.test(e.english));
  for(const digits of ['',0,2,13,4.5,'NaN','9\n&SCF']) {
    assert.throws(()=>make({moMolden:true,moldenDigits:digits}),e=>e.cp2kField==='moldenDigits');
  }
  assert.throws(()=>make({multipoles:true,momentReference:'USER_DEFINED'}),e=>e.cp2kField==='momentReference');
  assert.throws(()=>make({multipoles:true,momentOrder:3}),e=>e.cp2kField==='momentOrder');
});

test('WB10 source import preserves only supported electronic print cards and warns independently',()=>{
  const input=make({multipoles:true,moMolden:true}).text;
  const cases=[
    [input.replace('REFERENCE ZERO','REFERENCE COAC'),'multipoles','reviewMultipoles',/electronic multipole/],
    [input.replace('FILENAME __STD_OUT__','FILENAME =moments.txt'),'multipoles','reviewMultipoles',/electronic multipole/],
    [input.replace('MAX_MOMENT 1','MAX_MOMENT 1\n      MAX_MOMENT 2'),'multipoles','reviewMultipoles',/electronic multipole/],
    [input.replace('GTO_KIND SPHERICAL','GTO_KIND CARTESIAN'),'moMolden','reviewMolden',/MO_MOLDEN/],
    [input.replace('NDIGITS 9','NDIGITS 9\n      &EACH\n        QS_SCF 1\n      &END EACH'),'moMolden','reviewMolden',/MO_MOLDEN/],
    [input.replace('SCF_GUESS ATOMIC','SCF_GUESS ATOMIC\n      ADDED_MOS 1'),'moMolden','reviewMolden',/MO_MOLDEN/],
    [input.replace('&DFT','&DFT\n    UKS'),'moMolden','reviewMolden',/MO_MOLDEN/],
    [input.replace('&DFT','&DFT\n    &KPOINTS\n      SCHEME MONKHORST-PACK 1 1 1\n    &END KPOINTS'),'moMolden','reviewMolden',/MO_MOLDEN/],
    [input.replace('PSOLVER MT','PSOLVER ANALYTIC'),'multipoles','reviewMultipoles',/electronic multipole/]
  ];
  for(const [text,flag,review,english] of cases){
    const result=reopen(text);
    assert.equal(result.opts[flag],false,flag+' not silently reinterpreted');
    assert.equal(result.opts[review],true);
    assert.ok(result.result.warnings.some(warning=>english.test(cp2kTuningEnglish(warning) || '')));
  }
  const disabled=reopen(input.replace(/&MO_MOLDEN ON[\s\S]+?&END MO_MOLDEN/,'&MO_MOLDEN OFF\n      &END MO_MOLDEN'));
  assert.equal(disabled.opts.moMolden,false);
  assert.notEqual(disabled.opts.reviewMolden,true);
});

test('WB10 separate contextual bilingual parameter lessons use 9.1 source',()=>{
  for(const [name,key] of [['MOMENTS','MAX_MOMENT'],['MOMENTS','REFERENCE'],['MO_MOLDEN','NDIGITS']]){
    const path='FORCE_EVAL/DFT/PRINT/'+name;
    const lesson=cp2kLessonForSpec({path,name:key});
    assert.match(lesson.version.en,/CP2K 9\.1/);
    assert.ok(lesson.sources.includes('https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/'+path+'.html'));
    assert.notEqual(lesson.meaning.zh,lesson.meaning.en);
  }
});

const bin=process.env.CP2K_WB10_BINARY, data=process.env.CP2K_WB10_DATA, evidence=process.env.CP2K_WB10_EVIDENCE;
test('WB10 optional real CP2K 9.1: both ranks and genuine occupied electronic Molden',
  {skip:bin && data && evidence ? false : 'Set CP2K_WB10_BINARY, CP2K_WB10_DATA, and a new isolated CP2K_WB10_EVIDENCE directory',timeout:140000},()=>{
    const exe=resolve(bin);
    assert.match(spawnSync(exe,['--version'],{encoding:'utf8',timeout:10000}).stdout,/CP2K version 9\.1\b/);
    mkdirSync(evidence);
    for(const [sub,features] of [['dipole',{multipoles:true}],['quadrupole-molden',{multipoles:true,momentOrder:2,momentReference:'COM',moMolden:true}]]){
      const cwd=join(evidence,sub);
      mkdirSync(cwd);
      const settings={...defaultCp2kOptions(water,project),run:'ENERGY',box:[8,8,8],cutoff:120,
        relativeCutoff:25,epsScf:1e-6,maxScf:40,...features};
      const result=buildCp2kInput(water,settings);
      assert.deepEqual(section(dft(result.text),'SCF'),section(dft(base().text),'SCF'));
      writeFileSync(join(cwd,'case.inp'),result.text,{flag:'wx'});
      const run=spawnSync(exe,['-i','case.inp','-o','case.out'],{cwd,encoding:'utf8',timeout:50000,
        env:{...process.env,OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',CP2K_DATA_DIR:resolve(data)}});
      assert.ifError(run.error);
      const log=readFileSync(join(cwd,'case.out'),'utf8');
      assert.equal(run.status,0,log.slice(-4000));
      assert.match(log,/SCF run converged/i);
      assert.match(log,/Dipole moment\s*\[Debye\]/i);
      assert.equal(/Quadrupole moment\s*\[Debye\*angstrom\]/i.test(log),features.momentOrder===2);
      const files=readdirSync(cwd).filter(name=>/-MOS-.*\.molden$/i.test(name));
      assert.equal(files.length,features.moMolden ? 1 : 0);
      if (files.length){
        const text=readFileSync(join(cwd,files[0]),'utf8');
        for(const block of ['Atoms','GTO','MO']) assert.match(text,new RegExp('^\\s*\\['+block+'\\]','mi'));
        const occupancies=[...text.matchAll(/^\s*Occup\s*=\s*(\S+)/gmi)].map(match=>+match[1]);
        assert.deepEqual(occupancies,[2,2,2,2],'GTH water: eight valence electrons in four occupied orbitals');
        assert.doesNotMatch(text,/^\s*\[(?:FREQ|FR-COORD|FR-NORM-COORD)\]/mi);
      }
    }
  });
