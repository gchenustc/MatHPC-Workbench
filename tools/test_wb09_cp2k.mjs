import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {buildCp2kInput,cp2kTuningEnglish,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput,parseCp2kInputTree,expandCp2kInput,cp2kInputSource,loadCp2kModelWithSource} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {cp2kLessonForSpec} from '../web/structure/cp2k-lessons.mjs';

const water={units:'angstrom',atoms:[
  {element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const silicon={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
  atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[1.3575,1.3575,1.3575]}]};
const name='wb09-cubes';
const make=(changes={},frame=water)=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,name),...changes});
const block=(node,name)=>node.sections.find(s=>s.name===name);
const print=text=>block(block(block(parseCp2kInputTree(text).root,'FORCE_EVAL'),'DFT'),'PRINT');
const english=(result,key)=>result.warnings.some(w=>cp2kTuningEnglish(w)?.includes(key));
function reopen(text) {
  const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0);
  const opts=defaultCp2kOptions(frame,'fallback',src.cp2kSettings);
  return {opts,build:()=>buildCp2kInput(frame,opts)};
}

test('WB09 F01: emits one MO_CUBES neighborhood, independent of ELF/density and ZIP',async()=>{
  const result=make({moCubes:true,moHomo:2,moLumo:3,moAddedMos:4,moStrideX:1,moStrideY:3,moStrideZ:4,cube:true,cubeStride:5});
  const p=print(result.text);
  assert.deepEqual(p.sections.map(s=>s.name),['E_DENSITY_CUBE','MO_CUBES']);
  const mo=block(p,'MO_CUBES');
  assert.deepEqual(mo.args,['ON']);
  assert.deepEqual(mo.rows,[['NHOMO','2'],['NLUMO','3'],['STRIDE','1','3','4'],['WRITE_CUBE','TRUE']]);
  assert.match(result.text,/ADDED_MOS 4\n/);
  const recovered=reopen(result.text);
  assert.deepEqual(block(print(recovered.build().text),'MO_CUBES'),mo);
  assert.match(recovered.build().text,/ADDED_MOS 4$/m);
  // Legacy E_DENSITY_CUBE import behavior is outside WB09 scope.
  assert.deepEqual(reopen(result.text).opts.moStrideY,3);
  assert.doesNotMatch(make({moCubes:true}).text,/ADDED_MOS/);
  const plan=cp2kPackagePlan(result,name);
  assert.ok(plan.files.some(f=>f.name==='method.inc' && f.text.includes('&MO_CUBES ON')));
  assert.ok(cp2kPackageFiles(plan).every(f=>!f.name.endsWith('.cube')));
  const filled=await expandCp2kInput(plan.main,n=>plan.files.find(f=>f.name===n).text);
  assert.deepEqual(block(print(filled),'MO_CUBES').rows,mo.rows);
});

test('WB09 F02: independent anisotropic ELF grid and numeric density cutoff round-trip with OT',()=>{
  const source=make({run:'ENERGY',solver:'ot',elfCube:true,elfStrideX:5,elfStrideY:2,
    elfStrideZ:8,elfDensityCutoff:2e-9}).text;
  const elf=block(print(source),'ELF_CUBE');
  assert.deepEqual(elf.args,['ON']);
  assert.deepEqual(elf.rows,[['STRIDE','5','2','8'],['DENSITY_CUTOFF','2e-9']]);
  assert.doesNotMatch(source,/MO_CUBES|ADDED_MOS|E_DENSITY_CUBE/);
  const imported=reopen(source.replace('DENSITY_CUTOFF 2e-9','DENSITY_CUTOFF 2D-9'));
  assert.equal(imported.opts.elfCube,true);
  assert.equal(imported.opts.elfDensityCutoff,2e-9);
  assert.equal(imported.build().text,source);
  const scalar=reopen(source.replace('STRIDE 5 2 8','STRIDE 4'));
  assert.deepEqual(scalar.build().realSpaceCubes.elf.strides,[4,4,4]);
  const both=make({moCubes:true,elfCube:true,moStrideX:3,elfStrideX:7});
  assert.deepEqual(both.realSpaceCubes.mo.strides,[3,2,2]);
  assert.deepEqual(both.realSpaceCubes.elf.strides,[7,2,2]);
  assert.equal(reopen(both.text).build().text,both.text);
});

test('WB09 verifies invalid inputs, solver, mesh and spin-independent space without mutating the draft',()=>{
  const checks=[
    [{moCubes:true,moHomo:1.5},'moHomo'],[{moCubes:true,moHomo:0,moLumo:0},'moHomo'],
    [{moCubes:true,moLumo:201},'moLumo'],[{moCubes:true,moLumo:3,moAddedMos:2},'moAddedMos'],
    [{moCubes:true,moAddedMos:true},'moAddedMos'],[{moCubes:true,moStrideY:0},'moStrideY'],
    [{moCubes:true,solver:'ot'},'moCubes'],[{moCubes:true,smearing:true},'moCubes'],
    [{elfCube:true,elfStrideZ:65},'elfStrideZ'],[{elfCube:true,elfStrideX:'1\n@INCLUDE a'},'elfStrideX'],
    [{elfCube:true,elfDensityCutoff:-1},'elfDensityCutoff'],[{elfCube:true,elfDensityCutoff:Infinity},'elfDensityCutoff'],
    [{elfCube:true,elfDensityCutoff:'.'},'elfDensityCutoff'],[{elfCube:true,smearing:true},'elfCube']
  ];
  for(const [options,field] of checks) assert.throws(()=>make(options),{cp2kField:field});
  for (const flag of ['moCubes','elfCube']) {
    assert.throws(()=>make({[flag]:true,kpoints:[2,2,2]},silicon),{cp2kField:flag});
    assert.ok(make({[flag]:true},silicon).realSpaceCubes);
  }
  assert.equal(make({moCubes:true,moHomo:0,moLumo:1,moAddedMos:0}).realSpaceCubes.mo.added,0);
  assert.equal(make({elfCube:true,elfDensityCutoff:0}).realSpaceCubes.elf.densityCutoff,0);
});

test('WB09 dormant output configuration does not alter original CP2K inputs, packages or other tasks',()=>{
  const options=defaultCp2kOptions(water,'wb08-study');
  const result=buildCp2kInput(water,options);
  const files=cp2kPackageFiles(cp2kPackagePlan(result,'wb08-study'));
  assert.equal(createHash('sha256').update(JSON.stringify([result.text,files])).digest('hex'),
    'befec9c8f8739cb13c2396121ee4644e57762fd70e52960de3f7e1240b3cbf77');
  const preferences={moCubes:true,elfCube:true,moHomo:8,moAddedMos:4,elfDensityCutoff:2e-7};
  for (const run of ['MD','GEO_OPT','CELL_OPT','VIBRATIONAL_ANALYSIS']) {
    const frame=run==='CELL_OPT'?silicon:water;
    const both=make({run,...preferences},frame),base=make({run},frame);
    assert.equal(both.text,base.text,run);
    assert.deepEqual(both.realSpaceCubes,{},run);
    assert.equal(reopen(both.text).opts.moCubes,false,run);
  }
  assert.deepEqual(make(preferences).realSpaceCubes.elf.densityCutoff,2e-7);
  assert.deepEqual(make({moCubes:false,moHomo:'bad',elfCube:false,elfDensityCutoff:-5}).realSpaceCubes,{});
});

test('WB09 import warns for settings that cannot be represented rather than producing misleading CUBEs',async()=>{
  const text=make({moCubes:true,elfCube:true}).text;
  const variants=[
    [text.replace('NHOMO 1','HOMO_LIST 2 4'),'MO_CUBES'],
    [text.replace('NHOMO 1','NHOMO -1'),'MO_CUBES'],
    [text.replace('NLUMO 1','NLUMO 1\n        NLUMO 3'),'MO_CUBES'],
    [text.replace('WRITE_CUBE TRUE','WRITE_CUBE FALSE'),'MO_CUBES'],
    [text.replace('&MO_CUBES ON','&MO_CUBES HIGH'),'MO_CUBES'],
    [text.replace('DENSITY_CUTOFF 1e-10','DENSITY_CUTOFF 1e-10\n        FILENAME private.cube'),'ELF_CUBE'],
    [text.replace('&ELF_CUBE ON','&ELF_CUBE ON\n        &EACH\n          QS_SCF 5\n        &END EACH'),'ELF_CUBE'],
    [text.replace('&ELF_CUBE ON','&ELF_CUBE ON\n        STRIDE 2 4'),'ELF_CUBE'],
    [text.replace('RUN_TYPE ENERGY_FORCE','RUN_TYPE MD'),'MO_CUBES'],
    [text.replace('&DFT\n','&DFT\n    &KPOINTS\n      SCHEME GENERAL\n      KPOINT 0 0 0 1\n    &END KPOINTS\n'),'ELF_CUBE'],
    [text.replace('&DFT\n','&DFT\n    &KPOINTS\n      SCHEME MONKHORST-PACK 1 1 1\n    &END KPOINTS\n'),'MO_CUBES'],
    [text.replace('MAX_SCF 100','MAX_SCF 100\n      ADDED_MOS 2 3'),'MO_CUBES'],
    [text.replace('MAX_SCF 100','MAX_SCF 100\n      &SMEAR ON\n        METHOD FERMI_DIRAC\n      &END SMEAR'),'ELF_CUBE']
  ];
  for(const [input,key] of variants) {
    const r=reopen(input).build();
    assert.ok(english(r,key),key);
    assert.ok(!r.text.includes('&'+key+' ON'),key);
  }
  // Changing only the method leaves an unverified GAPW + GPW library/CUBE
  // combination. WB10 retains the source and refuses to regenerate it as GPW.
  const gapwInput=text.replace('METHOD GPW','METHOD GAPW');
  const model=await loadCp2kModelWithSource('wb09-gapw.inp',async path=>{
    assert.equal(path,'wb09-gapw.inp');
    return gapwInput;
  });
  const mapped=reopen(gapwInput);
  assert.equal(mapped.opts.reviewGapw,true);
  assert.equal(mapped.opts.elfCube,false);
  assert.throws(mapped.build,e=>e.cp2kField==='gapw' &&
    /original GAPW combination was not safely imported/.test(e.english));
  assert.equal(cp2kInputSource(model.settings).text,gapwInput);
  const disabled=reopen(text.replace(/&MO_CUBES ON[^&]+&END MO_CUBES/,'&MO_CUBES OFF\n      &END MO_CUBES')).build();
  assert.ok(!english(disabled,'MO_CUBES'));
  assert.equal(disabled.realSpaceCubes.mo,undefined);
  assert.ok(disabled.realSpaceCubes.elf);
});

test('WB09 teaching uses path-specific primary references for both independent STRIDEs',()=>{
  for (const [section,key,id] of [
    ['MO_CUBES','NHOMO','moHomo'],['MO_CUBES','NLUMO','moLumo'],['MO_CUBES','STRIDE','moStrideX'],
    ['ELF_CUBE','STRIDE','elfStrideX'],['ELF_CUBE','DENSITY_CUTOFF','elfDensityCutoff']
  ]) {
    const lesson=cp2kLessonForSpec({path:'FORCE_EVAL/DFT/PRINT/'+section,name:key});
    assert.equal(lesson.id,id);
    assert.match(lesson.version.en,/CP2K 9\.1.*Γ/);
    assert.ok(lesson.sources.includes('https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/FORCE_EVAL/DFT/PRINT/'+section+'.html'));
    assert.notEqual(lesson.meaning.zh,lesson.meaning.en);
  }
});

const binary=process.env.CP2K_WB09_BINARY,data=process.env.CP2K_WB09_DATA;
test('WB09 optional CP2K 9.1 smoke: water MO actual output and OT ELF actual output',
  {skip:binary && data ? false : 'CP2K 9.1 executable and data not configured',timeout:120000},()=>{
    const bin=resolve(binary);
    const info=spawnSync(bin,['--version'],{encoding:'utf8',timeout:10000});
    assert.match(info.stdout,/CP2K version 9\.1\b/);
    // Compact synthetic run to verify CP2K file creation and structure,
    // not the convergence or physical quality of the production settings.
    const smoke={run:'ENERGY',box:[8,8,8],cutoff:120,relativeCutoff:25,epsScf:1e-6,maxScf:40};
    for(const [options,expected] of [
      [{moCubes:true,moHomo:1,moLumo:1},/WFN_\d+_1.*\.cube$/],
      [{elfCube:true,solver:'ot'},/ELF_S1.*\.cube$/],
      [{moCubes:true,moHomo:1,moLumo:1,moAddedMos:1},/WFN_\d+_1.*\.cube$/]
    ]) {
      const cwd=mkdtempSync(join(tmpdir(),'mathpc-wb09-cp2k-synth-'));
      try {
        writeFileSync(join(cwd,'case.inp'),make({...smoke,...options}).text,{flag:'wx'});
        const run=spawnSync(bin,['-i','case.inp','-o','case.out'],{cwd,encoding:'utf8',timeout:50000,
          env:{...process.env,OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',CP2K_DATA_DIR:resolve(data)}});
        assert.ifError(run.error);
        const log=readFileSync(join(cwd,'case.out'),'utf8');
        assert.equal(run.status,0,log.slice(-4000));
        assert.match(log,/SCF run converged/);
        const files=readdirSync(cwd).filter(f=>expected.test(f));
        assert.equal(files.length,options.moCubes?2:1);
        for(const file of files) {
          const cube=readFileSync(join(cwd,file),'utf8').trimEnd().split('\n');
          assert.match(cube.slice(0,2).join(" "),options.moCubes?/WAVEFUNCTION/:/ELF spin/);
          const nAtoms=Math.abs(+cube[2].trimStart().split(/\s+/)[0]);
          const size=cube.slice(3,6).map(line=>Math.abs(+line.trimStart().split(/\s+/)[0]));
          const values=cube.slice(6+nAtoms).join(' ').trim().split(/\s+/).map(Number);
          assert.ok(size.every(Number.isSafeInteger));
          assert.equal(values.length,size.reduce((a,b)=>a*b,1));
          assert.ok(values.every(Number.isFinite));
          if(options.elfCube)assert.ok(values.every(x=>x>=0&&x<=1) && values.some(x=>x>.5));
          else assert.ok(values.some(x=>Math.abs(x)>.01));
        }
      } finally { rmSync(cwd,{recursive:true,force:true}); }
    }
  });
