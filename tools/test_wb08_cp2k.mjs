import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {buildCp2kInput,defaultCp2kOptions,cp2kTuningEnglish} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput,expandCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackagePlan,cp2kPackageFiles} from '../web/structure/cp2k-delivery.mjs';
import {cp2kLessonForSpec} from '../web/structure/cp2k-lessons.mjs';

// Synthetic fixtures. These tests require no CP2K binary, external data or network access.
const water={units:'angstrom',atoms:[{element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
const silicon={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
  atoms:[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]].flatMap(r=>[0,.25].map(x=>({element:'Si',position:r.map(v=>(v+x)*5.43)})))};
const make=(frame,changes={})=>buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb08-study'),...changes});

function reopen(text) {
  const source=cp2kInitialSource(readCp2kInput(text)), frame=source.getFrame(0);
  const options=defaultCp2kOptions(frame,'copy',source.cp2kSettings);
  return {options,generate:()=>buildCp2kInput(frame,options)};
}
const warning=(result,phrase)=>result.warnings.some(text=>cp2kTuningEnglish(text)?.includes(phrase));

test('BC1: finite-difference DX and supported molecular IR survive source readback',()=>{
  const configured=make(water,{run:'VIBRATIONAL_ANALYSIS',vibrationDx:.02,vibrationIr:true}).text;
  const source=configured.replace('DX [bohr] 0.02','DX [angstrom] 0.01058354421806');
  const {options,generate}=reopen(source);
  assert.ok(Math.abs(options.vibrationDx-.02)<1e-14);
  assert.equal(options.vibrationIr,true);
  assert.match(generate().text,/DX \[bohr\] 0\.02(?:0{0,12}\d*)?\b/);
  assert.match(generate().text,/&MOMENTS ON\s+PERIODIC FALSE\s+&END MOMENTS/);
  assert.match(generate().text,/&VIBRATIONAL_ANALYSIS\b[^&]*INTENSITIES TRUE/);
  const noIr=make(water,{run:'VIBRATIONAL_ANALYSIS',vibrationDx:.015}).text;
  const restored=reopen(noIr);
  assert.equal(restored.options.vibrationIr,false);
  assert.equal(restored.generate().text,noIr);
  const bad=reopen(noIr.replace('DX [bohr]','DX [not-a-unit]'));
  assert.throws(()=>bad.generate(),/位移/);
});

test('BC1: an unrepresentable MOMENTS/IR pair is reviewed, not moved to a generated preset',()=>{
  const prototype=make(water,{run:'VIBRATIONAL_ANALYSIS',vibrationIr:true}).text;
  for (const source of [
    prototype.replace('PERIODIC FALSE','PERIODIC TRUE'),
    prototype.replace('&MOMENTS ON','&MOMENTS OFF'),
    prototype.replace('PERIODIC FALSE','PERIODIC FALSE\n        MAX_MOMENT 2'),
    prototype.replace('INTENSITIES TRUE','INTENSITIES FALSE')
  ]) {
    const {options,generate}=reopen(source);
    assert.equal(options.vibrationIr,false);
    const result=generate();
    assert.doesNotMatch(result.text,/&MOMENTS|INTENSITIES TRUE/);
    assert.ok(warning(result,'INTENSITIES/MOMENTS'));
  }
});

test('BC2: explicitly disabled CP2K 9.1 smearing is not re-enabled during import',()=>{
  const smeared=make(water,{smearing:true,electronicTemperature:350}).text;
  for (const keyword of ['.FALSE.','.false.','OFF','FALSE','F','NO']) {
    const {options,generate}=reopen(smeared.replace('&SMEAR ON','&SMEAR '+keyword));
    assert.equal(options.smearing,false,keyword);
    assert.doesNotMatch(generate().text,/&SMEAR|ADDED_MOS|ELECTRONIC_TEMPERATURE/);
  }
  assert.equal(reopen(smeared).generate().text,smeared);
  assert.equal(reopen(smeared.replace('&SMEAR ON','&SMEAR .TRUE.')).options.smearing,true);
});

test('F01: one type emits the corresponding D3 method, reference and real dependency',async()=>{
  for (const dispersionModel of ['DFTD3','DFTD3(BJ)']) {
    for (const functional of ['PBE','BLYP']) {
      const {text,...rest}=make(water,{dispersion:true,dispersionModel,functional});
      assert.equal((text.match(/^\s*&PAIR_POTENTIAL\s*$/gm) ?? []).length,1);
      assert.equal(text.match(/^\s*TYPE (DFTD3(?:\(BJ\))?)$/m)?.[1],dispersionModel);
      assert.ok(text.includes('REFERENCE_FUNCTIONAL '+functional));
      assert.match(text,/PARAMETER_FILE_NAME dftd3\.dat\n/);
      const plan=cp2kPackagePlan({text,...rest},'wb08-study');
      assert.deepEqual(plan.dependencies.filter(dep=>dep.key==='PARAMETER_FILE_NAME').map(dep=>[dep.path,dep.status]),
        [['dftd3.dat','target-data']]);
      const expanded=await expandCp2kInput(plan.main,name=>plan.files.find(file=>file.name===name).text);
      for (const source of [text,expanded]) {
        const {options,generate}=reopen(source);
        assert.equal(options.dispersionModel,dispersionModel);
        assert.equal(options.reviewDispersion,false);
        assert.equal(generate().text,text);
      }
    }
  }
  const custom=make(water,{dispersion:true,dispersionModel:'DFTD3',dispersionFile:'data/custom-d3.dat'});
  const packagePlan=cp2kPackagePlan(custom,'wb08-study');
  assert.equal(packagePlan.dependencies.find(({key})=>key==='PARAMETER_FILE_NAME').status,'missing');
  assert.equal(cp2kPackagePlan(custom,'wb08-study',new Map([['data/custom-d3.dat',Uint8Array.from([0,42])]]))
    .dependencies.find(({key})=>key==='PARAMETER_FILE_NAME').status,'packed');
});

test('F01: invalid models, methods and files block only when active; custom imported terms need review',()=>{
  for (const [changes,key] of [
    [{dispersionModel:'DFTD2'},'dispersionModel'],[{dispersionModel:'DFTD3\nTYPE DFTD2'},'dispersionModel'],
    [{functional:'PADE'},'dispersionModel'],[{functional:'PBE0'},'dispersionModel'],
    [{dispersionFile:''},'dispersionFile'],[{dispersionFile:'bad"\nfoo'},'dispersionFile'],
    [{dispersionFile:'data/custom file.dat'},'dispersionFile'],[{dispersionFile:'data\\file.dat'},'dispersionFile'],
    [{dispersionFile:'data/a;TYPE.dat'},'dispersionFile']
  ]) assert.throws(()=>make(water,{dispersion:true,...changes}),{cp2kField:key});
  assert.equal(make(water,{dispersion:false,dispersionModel:'bad',dispersionFile:null}).text,make(water).text);
  const text=make(water,{dispersion:true,dispersionModel:'DFTD3'}).text;
  const custom=reopen(text.replace('REFERENCE_FUNCTIONAL PBE','REFERENCE_FUNCTIONAL BLYP\n          D3_SCALING 1 2 3'));
  assert.ok(custom.options.reviewDispersion);
  assert.ok(warning(custom.generate(),'source dispersion'));
  const off=reopen(text.replace('POTENTIAL_TYPE PAIR_POTENTIAL','POTENTIAL_TYPE NONE'));
  assert.equal(off.options.dispersion,false);
  assert.doesNotMatch(off.generate().text,/&PAIR_POTENTIAL/);
  const unknown=reopen(text.replace('TYPE DFTD3','TYPE DFTD2'));
  assert.equal(unknown.options.dispersion,false);
  assert.ok(warning(unknown.generate(),'source dispersion'));
});

test('F02: correct optimizer subsection, units and optional values in geometry and direct cell optimization',()=>{
  for (const [frame,run] of [[water,'GEO_OPT'],[silicon,'CELL_OPT']]) {
    const bfgs=make(frame,{run,optimizer:'BFGS',bfgsTrustRadius:.15,lbfgsHistory:-1}).text;
    assert.match(bfgs,/&BFGS\s+TRUST_RADIUS \[angstrom\] 0\.15\s+&END BFGS/);
    assert.doesNotMatch(bfgs,/MAX_H_RANK/);
    const across=reopen(bfgs.replace('TRUST_RADIUS [angstrom] 0.15','TRUST_RADIUS [bohr] '+(.15/.529177210903)));
    assert.ok(Math.abs(across.options.bfgsTrustRadius-.15)<1e-14);
    assert.equal(across.options.reviewOptimization,false);
    const lbfgs=make(frame,{run,optimizer:'LBFGS',lbfgsHistory:8,bfgsTrustRadius:-1}).text;
    assert.match(lbfgs,/&LBFGS\s+MAX_H_RANK 8\s+&END LBFGS/);
    assert.doesNotMatch(lbfgs,/TRUST_RADIUS/);
    assert.equal(reopen(lbfgs).generate().text,lbfgs);
    assert.equal(make(frame,{run,optimizer:'CG',bfgsTrustRadius:-1,lbfgsHistory:-1}).text,
      make(frame,{run,optimizer:'CG'}).text);
    for (const bfgsTrustRadius of [0,11,true,NaN,'1\n&END'])
      assert.throws(()=>make(frame,{run,optimizer:'BFGS',bfgsTrustRadius}),{cp2kField:'bfgsTrustRadius'});
    for (const lbfgsHistory of [0,2.5,1001,false,Infinity])
      assert.throws(()=>make(frame,{run,optimizer:'LBFGS',lbfgsHistory}),{cp2kField:'lbfgsHistory'});
    assert.doesNotMatch(make(frame,{run,optimizer:'BFGS',bfgsTrustRadius:''}).text,/&BFGS/);
    assert.doesNotMatch(make(frame,{run,optimizer:'LBFGS',lbfgsHistory:''}).text,/&LBFGS/);
  }
  assert.equal(make(water,{bfgsTrustRadius:-1,lbfgsHistory:-1}).text,make(water).text);
  const source=make(silicon,{run:'CELL_OPT',optimizer:'LBFGS',lbfgsHistory:8}).text.replace('&CELL_OPT\n','&CELL_OPT\n    TYPE GEO_OPT\n');
  const nested=reopen(source);
  assert.equal(nested.options.lbfgsHistory,'');
  assert.doesNotMatch(nested.generate().text,/MAX_H_RANK/);
  assert.ok(warning(nested.generate(),'source optimization'));
});

test('F01 and F02: path-specific teaching; existing presets and all packaged text entries keep exact bytes',()=>{
  assert.equal(cp2kLessonForSpec({path:'FORCE_EVAL/DFT/XC/VDW_POTENTIAL/PAIR_POTENTIAL',name:'TYPE'}).id,'dispersionModel');
  for (const run of ['GEO_OPT','CELL_OPT']) {
    assert.equal(cp2kLessonForSpec({path:'MOTION/'+run+'/BFGS',name:'TRUST_RADIUS'}).id,'bfgsTrustRadius');
    assert.equal(cp2kLessonForSpec({path:'MOTION/'+run+'/LBFGS',name:'MAX_H_RANK'}).id,'lbfgsHistory');
    assert.equal(cp2kLessonForSpec({path:'MOTION/'+run+'/LBFGS',name:'TRUST_RADIUS'}),undefined);
  }
  for (const [frame,settings,expected] of [
    [water,{},'befec9c8f8739cb13c2396121ee4644e57762fd70e52960de3f7e1240b3cbf77'],
    [water,{dispersion:true},'548075a12b2a5a3d81b862e4c90ebf6cd6c4f82ad1d982b25c085a3a241cf85d'],
    [water,{dispersion:true,functional:'BLYP'},'ebe1e3949c67a3fa8f57c3548e7e1b82de05c1e2eb5f4f43fc6bc7e4ce91083e'],
    [water,{run:'GEO_OPT',optimizer:'BFGS'},'78fd2f098ba456a6d3d47667d7abccffec1d2bbaffb388bd2191007e75e939a9'],
    [silicon,{run:'CELL_OPT',optimizer:'LBFGS'},'923864df9ce4b4692063ad3a4132f2033bb42abf140f76883d60ac29304b9c01'],
    [water,{run:'VIBRATIONAL_ANALYSIS',vibrationDx:.02,vibrationIr:true},'db5d7febcea7e16ce99d05cffa3c392f61bf00622a2f8726d9826f7316dc0990']
  ]) {
    const result=make(frame,settings),files=cp2kPackageFiles(cp2kPackagePlan(result,'wb08-study'));
    // The sole permitted legacy active-D3 delta is a required native fix:
    // with the old quotes CP2K 9.1 aborts even with a valid default data file.
    const allowNativeD3Fix=text=>settings.dispersion ? text.replace(/(^\s*PARAMETER_FILE_NAME )dftd3\.dat$/m,'$1"dftd3.dat"') : text;
    if (settings.dispersion) assert.notEqual(allowNativeD3Fix(result.text),result.text);
    assert.equal(createHash('sha256').update(JSON.stringify([allowNativeD3Fix(result.text),
      files.map(file=>({...file,text:allowNativeD3Fix(file.text)}))])).digest('hex'),expected);
  }
});
