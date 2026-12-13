const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const test=require('node:test');

const api=Promise.all([
  import('../web/structure/cp2k-workflows.mjs'),import('../web/structure/cp2k-builder.mjs'),
  import('../web/structure/cp2k-output.mjs'),import('../web/structure/cp2k-scan-view.mjs'),
  import('../web/structure/cp2k-input.mjs'),import('../web/structure/cp2k-workflows-view.mjs')
]);
const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
  atoms:[[1,1,1],[2,1,1],[2,2,1],[2,2,2]].map((position,i)=>({id:i+1,position,element:'H',label:i===0 ? 'H_up' : i===1 ? 'H_down' : 'H'}))};
const files=new Map([
  ['/case/job.inp','! input\r\n@SET cutoff 350\r\n&FORCE_EVAL\r\n &DFT\r\n  @INCLUDE sub/dft.inc\r\n &END DFT\r\n&END FORCE_EVAL\r\n'],
  ['/case/sub/dft.inc','  &MGRID\n    CUTOFF [Ry] ${cutoff}  ! keep this\n    REL_CUTOFF [Ry] 50\n  &END MGRID\n  &UNSUPPORTED\n    CUSTOM_PATH "a # b"\n  &END\n']
]);

test('source-aware editing preserves untouched comments, include paths and line endings',async()=>{
  const [{readCp2kEditableProject,patchCp2kProject}]=await api;
  const project=await readCp2kEditableProject('/case/job.inp',file=>files.get(file));
  const changed=project.fields.find(row=>row.key==='CUTOFF');
  assert.equal(changed.value,'[Ry] 350');
  assert.equal(changed.index,1);
  const result=patchCp2kProject(project,new Map([[changed.id,'[Ry] 500']]));
  assert.deepEqual(result.files.map(row=>row.name),['job.inp','sub/dft.inc']);
  assert.equal(result.files[0].text,files.get('/case/job.inp'));
  assert.equal(result.files[1].text,files.get('/case/sub/dft.inc').replace('${cutoff}','500'));
  assert.throws(()=>patchCp2kProject(project,new Map([[changed.id,'500\nPROJECT bad']])),/格式无效/);
});

test('advanced generation writes UKS, smearing, D3 and named KIND settings and rejects OT with smearing',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const options={...defaultCp2kOptions(frame),dispersion:true,smearing:true};
  options.overrides.H_up={magnetization:1,u:2,orbital:0};
  options.overrides.H_down={magnetization:-1};
  const {text}=buildCp2kInput(frame,options);
  assert.match(text,/UKS TRUE/);
  assert.match(text,/ELECTRONIC_TEMPERATURE \[K\] 300/);
  assert.match(text,/TYPE DFTD3\(BJ\)/);
  assert.match(text,/&KIND H_up[\s\S]*U_MINUS_J \[eV\] 2/);
  assert.match(text,/&KIND H_down[\s\S]*MAGNETIZATION -1/);
  assert.throws(()=>buildCp2kInput(frame,{...options,solver:'ot'}),/需要使用对角化/);
});

test('PBE0 and HSE06 produce explicit exchange recipes and typed ADMM libraries',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions,cp2kHybridRadiusLimit},,,{readCp2kInput}]=await api;
  const {cp2kLibraryPlan,cp2kLibintStatus}=await import('../web/structure/cp2k-library.mjs');
  const base={...defaultCp2kOptions(frame),functional:'PBE0',admm:true};
  for (const name of ['H_up','H_down','H']) base.overrides[name]={auxBasis:'cFIT3'};
  assert.equal(cp2kHybridRadiusLimit(frame.cell),5);
  const pbe0=buildCp2kInput(frame,base);
  assert.match(pbe0.text,/&PBE_HOLE_T_C_LR\s+SCALE_X 0.25\s+CUTOFF_RADIUS \[angstrom\] 4.5/);
  assert.match(pbe0.text,/POTENTIAL_TYPE TRUNCATED\s+CUTOFF_RADIUS \[angstrom\] 4.5\s+T_C_G_DATA "t_c_g.dat"/);
  assert.match(pbe0.text,/BASIS_SET_FILE_NAME "BASIS_MOLOPT"\s+BASIS_SET_FILE_NAME "BASIS_ADMM"/);
  assert.match(pbe0.text,/BASIS_SET ORB .+\s+POTENTIAL GTH-PBE-q1\s+BASIS_SET AUX_FIT cFIT3/);
  assert.match(pbe0.text,/&AUXILIARY_DENSITY_MATRIX_METHOD\s+METHOD BASIS_PROJECTION/);
  const parsed=readCp2kInput(pbe0.text);
  assert.equal(parsed.settings.functional,'PBE0');
  assert.equal(parsed.settings.kinds[0][4].auxBasis,'cFIT3');
  const plan=cp2kLibraryPlan(pbe0.text);
  assert.equal(plan.needsLibint,true);
  assert.equal(cp2kLibintStatus('  cp2kflags: omp libint fftw3\n'),'ok');
  assert.equal(cp2kLibintStatus('  cp2kflags: omp libxc\n'),'unavailable');
  assert.equal(plan.kinds.length,3);
  assert.equal(plan.checks.length,3,'equivalent library lookups across KINDs are deduplicated');
  assert.deepEqual(plan.checks.find(request=>request.name==='cFIT3').files,['BASIS_MOLOPT','BASIS_ADMM']);
  const [{cp2kDependencies}]=await api;
  assert.ok(cp2kDependencies(pbe0.text).some(row=>row.value==='t_c_g.dat' && row.data));
  const hse=buildCp2kInput(frame,{...base,functional:'HSE06'});
  assert.match(hse.text,/&XWPBE ON\s+SCALE_X -0.25\s+SCALE_X0 1\s+OMEGA 0.11/);
  assert.match(hse.text,/POTENTIAL_TYPE SHORTRANGE\s+OMEGA 0.11/);
  assert.equal(readCp2kInput(hse.text).settings.functional,'HSE06');
  assert.match(buildCp2kInput(frame,{...base,periodic:'NONE'}).text,/POTENTIAL_TYPE COULOMB/);
  assert.throws(()=>buildCp2kInput(frame,{...base,hfxRadius:5}),/半/);
  assert.throws(()=>buildCp2kInput(frame,{...base,kpoints:[2,1,1]}),/Γ 点/);
  assert.throws(()=>buildCp2kInput(frame,{...base,unrestricted:true}),/闭壳层/);
  assert.throws(()=>buildCp2kInput(frame,{...base,overrides:{}}),/辅助基组/);
});

test('KIND checks retain FORCE_EVAL scope and compare actual valence and auxiliary matches',async()=>{
  const {cp2kLibraryPlan,cp2kLibraryResults}=await import('../web/structure/cp2k-library.mjs');
  const block=(basis,potential)=>`&FORCE_EVAL
  METHOD QS
  &DFT
    BASIS_SET_FILE_NAME "my folder/${basis}"
    BASIS_SET_FILE_NAME AUX
    POTENTIAL_FILE_NAME ${potential}
    &AUXILIARY_DENSITY_MATRIX_METHOD
    &END
  &END
  &SUBSYS
    &KIND O_top
      ELEMENT O
      BASIS_SET ORB selected
      BASIS_SET AUX_FIT aux
      POTENTIAL GTH-PBE
    &END
  &END
&END`;
  const plan=cp2kLibraryPlan(block('A','GTH1')+'\n'+block('B','GTH2'));
  assert.equal(plan.checks.length,6);
  assert.deepEqual(plan.checks[0].files,['my folder/A','AUX']);
  const text=['RDT_LIB_0=ok\t21\tDZVP-MOLOPT-GTH-q4\t4\t/home/user/my folder/A',
    'RDT_LIB_1=missing-entry','RDT_LIB_2=ok\t36\tGTH-PBE-q6\t6\t/target/GTH1',
    'RDT_LIB_3=ok\t35\tDZVP-MOLOPT-GTH-q6\t6\t/target/B',
    'RDT_LIB_4=duplicate\t7\tcFIT3\t-\t/target/AUX','RDT_LIB_5=ok\t9\tGTH-PBE-q6\t6\t/target/GTH2'].join('\n');
  const [first,second]=cp2kLibraryResults(text,plan);
  assert.equal(first.mismatch,true);
  assert.equal(first.rows[0].path,'/home/user/my folder/A');
  assert.equal(second.mismatch,false);
  assert.equal(second.rows[1].state,'duplicate');
  assert.deepEqual([second.advice.cutoff,second.advice.relative],[450,60]);
  assert.match(cp2kLibraryPlan('@INCLUDE missing.inc').note,/未展开/);
  assert.equal(cp2kLibraryResults('',plan)[0].rows[0].state,'unknown');
});

const posix=process.env.RDT_POSIX_SH || (process.platform==='win32' ? undefined : '/bin/sh');
test('KIND lookup honors CP2K 9.1 role, form, alias and kind-specific potential file',async()=>{
  const {cp2kLibraryPlan}=await import('../web/structure/cp2k-library.mjs');
  const {readCp2kInput}=await import('../web/structure/cp2k-input.mjs');
  const source=`&FORCE_EVAL
 &DFT
  BASIS_SET_FILE_NAME BASIS
  POTENTIAL_FILE_NAME DEFAULT_POT
 &END
 &SUBSYS
  &COORD
   top 0 0 0
  &END
  &KIND top
   ELEMENT_SYMBOL O
   BASIS_SET ORB GTO main-q6
   BASIS_SET AUX_FIT GTO aux-q6
   POT GTH GTH-PBE
   POTENTIAL_FILE_NAME site-pot
  &END
 &END
&END`;
  const plan=cp2kLibraryPlan(source);
  assert.deepEqual(plan.kinds[0].rows.map(row=>[row.role,row.name]),
    [['orbital','main-q6'],['auxiliary','aux-q6'],['potential','GTH-PBE']]);
  assert.deepEqual(plan.checks.map(({element,name,files})=>[element,name,files]),
    [['O','main-q6',['BASIS']],['O','aux-q6',['BASIS']],['O','GTH-PBE',['site-pot']]]);
  assert.equal(readCp2kInput(source).atoms[0].element,'O');
  assert.equal(readCp2kInput(source).settings.kinds[0][4].auxBasis,'aux-q6');
  assert.equal(readCp2kInput(source).settings.kinds[0][3][0],'GTH-PBE');
});

test('preflight distinguishes combined inline and external orbital data and skips ghost libraries',async()=>{
  const {cp2kLibraryPlan}=await import('../web/structure/cp2k-library.mjs');
  const plan=cp2kLibraryPlan(`&FORCE_EVAL
 &DFT
 &END
 &SUBSYS
  &KIND H
   BASIS_SET NONE
   GHOST
  &END
  &KIND O
   BASIS_SET ORB reference
   &BASIS
    O local
    1
   &END
   POTENTIAL GTH-PBE
   &POTENTIAL
    O GTH-PBE
    2 4
   &END
  &END
 &END
&END`);
  assert.deepEqual(plan.checks,[{element:'O',name:'reference',type:'basis',files:['BASIS_SET']}]);
  assert.equal(plan.kinds[0].rows[0].state,'built-in');
  assert.deepEqual(plan.kinds[1].rows.map(row=>[row.name,row.state]),
    [['reference',undefined],['local','inline'],['GTH-PBE','inline']]);
});

test('target library probe reads aliases and GTH occupations without returning the library', {skip:!posix},async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'rdt-cp2k-library-'));
  try {
    await fs.mkdir(path.join(temp,'runtime data'));
    await fs.writeFile(path.join(temp,'BASIS'),[
      '# not a match: O my-alias',
      'C DZVP-MOLOPT-GTH-q4 my-alias','1','2 0 1 1 1 1','0.5 0.2 0.3',
      'O DZVP-MOLOPT-GTH-q6 my-alias','1','2 0 1 1 1 1','0.4 0.2 0.3'
    ].join('\n'));
    await fs.writeFile(path.join(temp,'runtime data','POT'),[
      'O GTH-PBE-q6 GTH-PBE','  2 4',' 0.3 1 -2.0',' 0',
      'F GTH-PBE-q8 GTH-PBE','  2 5',' 0.3 1 -2.0',' 0'
    ].join('\r\n'));
    const helper=await fs.readFile(path.join(__dirname,'../web/structure/cp2k-library-probe.sh'),'utf8');
    const script=helper.replace(/\r\n/g,'\n')+[
      '', 'CP2K_DATA_DIR="runtime data"; export CP2K_DATA_DIR',
      'rdt_probe_library 0 basis O MY-ALIAS BASIS',
      'rdt_probe_library 1 potential O GTH-PBE POT',
      'rdt_probe_library 2 potential F GTH-PBE POT',
      'rdt_probe_library 3 basis H my-alias BASIS',
      'rdt_probe_library 4 basis H my-alias absent',
      'rdt_probe_library 6 basis C my-alias absent BASIS',
      'rdt_probe_library 7 basis C my-alias BASIS absent',
      'unset CP2K_DATA_DIR',
      'rdt_probe_library 5 basis C my-alias absent BASIS',
      'CP2K_DATA_DIR=; export CP2K_DATA_DIR',
      'rdt_probe_library 8 basis O GTH-PBE absent BASIS'
    ].join('\n');
    const {stdout}=await promisify(execFile)(posix,['-c',script],{cwd:temp});
    assert.match(stdout,/RDT_LIB_0=ok\t6\tDZVP-MOLOPT-GTH-q6\t6\t.*\/BASIS/);
    assert.match(stdout,/RDT_LIB_1=ok\t1\tGTH-PBE-q6\t6\t.*\/runtime data\/POT/);
    assert.match(stdout,/RDT_LIB_2=malformed\t5\tGTH-PBE-q8/);
    assert.match(stdout,/RDT_LIB_3=missing-entry/);
    assert.match(stdout,/RDT_LIB_4=missing-file/);
    assert.match(stdout,/RDT_LIB_5=unknown/);
    assert.match(stdout,/RDT_LIB_6=missing-file/);
    assert.match(stdout,/RDT_LIB_7=ok\t2\tDZVP-MOLOPT-GTH-q4/);
    assert.match(stdout,/RDT_LIB_8=missing-file/);
    assert.doesNotMatch(stdout,/0.3 1 -2.0/);
  } finally {await fs.rm(temp,{recursive:true,force:true});}
});

test('collective atoms and internal units match the generated structure; restart only inherits selected fields',async()=>{
  const [{cp2kMeasure},{buildCp2kInput,defaultCp2kOptions}]=await api;
  assert.equal(cp2kMeasure(frame,'DISTANCE',[0,1]),1);
  assert.equal(cp2kMeasure(frame,'ANGLE',[0,1,2]),90);
  assert.equal(Math.abs(cp2kMeasure(frame,'TORSION',[0,1,2,3])),90);
  const collective=[{type:'DISTANCE',indices:[1,0],target:1,spring:''},{type:'ANGLE',indices:[0,1,2],target:90,spring:.01}];
  const settings={...defaultCp2kOptions(frame),run:'MD',restartFile:'existing.restart',restartPositions:true,
    restartVelocities:true,wavefunction:'existing.wfn',collective};
  const {text}=buildCp2kInput(frame,settings);
  assert.match(text,/ATOMS 2 1/);
  assert.match(text,/COLVAR 2\s+TARGET 1\.570796/);
  assert.match(text,/RESTART_DEFAULT FALSE\s+RESTART_POS TRUE\s+RESTART_VEL TRUE/);
  assert.doesNotMatch(text,/RESTART_CELL TRUE/);
  assert.match(text,/SCF_GUESS RESTART/);
  assert.match(text,/WFN_RESTART_FILE_NAME existing\.wfn\n/);
  assert.throws(()=>buildCp2kInput(frame,{...settings,wavefunction:'bad path.wfn'}),/无空白/);
  assert.throws(()=>buildCp2kInput(frame,{...settings,run:'ENERGY',collective:[]}),/仅用于 MD/);
});

test('variable-cell jobs emit per-file CP2K iteration keys and the modular project round-trips',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions},,,{readCp2kInput}]=await api;
  const {cp2kPackagePlan,cp2kPackageFiles}=await import('../web/structure/cp2k-delivery.mjs');
  const {batchArchive}=await import('../web/structure/batch.mjs');
  const [{readCp2kEditableProject}]=await api;
  const sample={...frame,atoms:frame.atoms.map((atom,i)=>i===0 ? {...atom,movable:[false,true,false]} : atom)};
  const opts={...defaultCp2kOptions(sample),run:'CELL_OPT',keepAngles:true,cellConstraint:'Z',printForce:true,
    printStress:true,printRestartHistory:true,printIntervals:{printTraj:7,printCell:3,printForce:11,printStress:12,printRestart:20,printRestartHistory:40},
    wavefunction:'restart.wfn',basisFile:'data/BASIS'};
  const built=buildCp2kInput(sample,opts);
  for (const [section,interval] of [['TRAJECTORY',7],['CELL',3],['FORCES',11],['STRESS',12],['RESTART',20],['RESTART_HISTORY',40]]) {
    assert.match(built.text,new RegExp('&'+section+' ON\\s+&EACH\\s+CELL_OPT '+interval+'\\b'));
  }
  assert.doesNotMatch(built.text,/GEO_OPT /);
  assert.match(built.text,/CONSTRAINT Z\s+KEEP_ANGLES TRUE/);
  assert.ok(built.warnings.some(message=>message.includes('整除')));
  assert.throws(()=>buildCp2kInput(sample,{...opts,printIntervals:{printTraj:0}}),/TRAJECTORY/);
  const bytes=Uint8Array.of(0x00,0x80,0xff,0x44);
  const plan=cp2kPackagePlan(built,opts.project,new Map([['restart.wfn',bytes]]));
  assert.deepEqual(plan.files.map(file=>file.name),['structure.inp','method.inc','structure.inc','constraints.inc','restart.wfn']);
  const input=await readCp2kEditableProject('/case/'+plan.main,file=>plan.files.find(entry=>entry.name===file.slice(6))?.text);
  assert.deepEqual(readCp2kInput(input.expanded),readCp2kInput(built.text));
  assert.equal(plan.dependencies.find(d=>d.value==='restart.wfn').status,'packed');
  assert.equal(plan.dependencies.find(d=>d.value==='data/BASIS').status,'missing');
  assert.equal(plan.dependencies.find(d=>d.value==='GTH_POTENTIALS').status,'target-data');
  const zip=new Uint8Array(await batchArchive(cp2kPackageFiles(plan)).arrayBuffer());
  assert.ok(Buffer.from(zip).includes(Buffer.from(bytes)));
  const npt=buildCp2kInput(sample,{...opts,run:'MD',ensemble:'NPT_F'}).text;
  assert.match(npt,/ENSEMBLE NPT_F[\s\S]*&BAROSTAT/);
  assert.throws(()=>buildCp2kInput(sample,{...opts,run:'MD',ensemble:'NPT_F',periodic:'XY'}),/三维周期/);
});

test('band and charge outputs keep the SCF mesh independent and validate electrostatic periodicity',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const options={...defaultCp2kOptions(frame),periodic:'XY',kpoints:[3,3,1],band:true,bandPoints:12,bandMos:4,
    bandPath:'Γ 0 0 0\nM .5 .5 0\n\nM .5 .5 0\nX .5 0 0',espCube:true,cube:true,cubeStride:3};
  const {text,solver}=buildCp2kInput(frame,options);
  assert.equal(solver,'ANALYTIC');
  assert.match(text,/SCHEME MONKHORST-PACK 3 3 1/);
  assert.match(text,/SPECIAL_POINT GAMMA 0 0 0/);
  assert.equal((text.match(/&KPOINT_SET\n/g) ?? []).length,2);
  assert.match(text,/&V_HARTREE_CUBE ON\s+STRIDE 3 3 3/);
  assert.throws(()=>buildCp2kInput(frame,{...options,poisson:'PERIODIC'}),/周期方向不相容/);
  assert.throws(()=>buildCp2kInput(frame,{...options,bandPath:'A 0 0 0\nB 0 0 .5'}),/非周期方向/);
});

async function reopenInGenerator(text) {
  const [,{buildCp2kInput,defaultCp2kOptions},,,{readCp2kInput,cp2kInitialSource}]=await api;
  const source=cp2kInitialSource(readCp2kInput(text));
  const geometry=source.getFrame(0);
  const options=defaultCp2kOptions(geometry,'fresh',structuredClone(source.cp2kSettings));
  return {options,generate:()=>buildCp2kInput(geometry,options)};
}

test('CELL_OPT and GEO_OPT keep their own optimizer, tolerances, constraints and pressure when reopened',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  for (const run of ['CELL_OPT','GEO_OPT']) {
    const options={...defaultCp2kOptions(frame),run,optimizer:'LBFGS',iterations:88,pressure:50000,pressureTolerance:50,
      cellConstraint:'XY',keepAngles:true,maxDr:.002,rmsDr:.001,maxForce:1e-5,rmsForce:5e-6};
    const {text}=buildCp2kInput(frame,options);
    const reopened=await reopenInGenerator(text);
    assert.equal(reopened.generate().text,text);
    const mixed=await reopenInGenerator(text.replace('&MOTION','&MOTION\n &MD\n  &BAROSTAT\n   PRESSURE 99\n  &END\n &END')
      .replace('OPTIMIZER LBFGS','MINIMIZER lbfgs').replace('KEEP_ANGLES TRUE','KEEP_ANGLES')
      .replace('CONSTRAINT XY','CONSTRAINT xy').replace('[bar] 50000','[GPa] 5D+0').replace('[bar] 50','[MPa] 5'));
    assert.equal(mixed.generate().text,text);
    if (run==='CELL_OPT') {
      const tensor=await reopenInGenerator(text.replace('[bar] 50000','[bar] 100 0 0 0 200 0 0 0 300'));
      assert.equal(tensor.options.pressure,'');
      assert.equal(tensor.options.unconverted,true);
      assert.throws(tensor.generate,/外压/);
    }
  }
});

test('generator converts Ha, Ry, length and gradient units and never substitutes a preset for an unfamiliar unit',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const {text}=buildCp2kInput(frame,{...defaultCp2kOptions(frame),run:'CELL_OPT',overrides:{H_up:{orbital:0,u:1}}});
  const source=text.replace('CUTOFF [Ry] 350','CUTOFF [Ha] 3D2').replace('REL_CUTOFF [Ry] 50','RELATIVE_CUTOFF [Hartree] 31')
    .replace('U_MINUS_J [eV] 1','U_MINUS_J [Ha] 0.1').replace('MAX_FORCE 0.00045','MAX_FORCE [eV/angstrom] 0.05')
    .replace('RMS_FORCE 0.0003','RMS_FORCE [bohr^-1*hartree] 2D-4').replace('MAX_DR 0.003','MAX_DR [angstrom] 0.01');
  const imported=await reopenInGenerator(source);
  assert.equal(imported.options.cutoff,600);
  assert.equal(imported.options.relativeCutoff,62);
  assert.equal(imported.options.rmsForce,.0002);
  assert.ok(Math.abs(imported.options.maxForce-.05*.529177210903/27.211386245988)<1e-12);
  assert.ok(Math.abs(imported.options.maxDr-.01/.529177210903)<1e-12);
  assert.match(imported.generate().text,/U_MINUS_J \[eV\] 2\.7211386/);
  const unrecognized=await reopenInGenerator(source.replace('CUTOFF [Ha]','CUTOFF [unknown]'));
  assert.throws(unrecognized.generate,/CUTOFF/);
});

test('MD force, stress, trajectory, energy, restart and population print settings survive a generator round trip',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const options={...defaultCp2kOptions(frame),run:'MD',ensemble:'NPT_I',pressure:40000,mulliken:true,hirshfeld:true,
    printForce:true,printStress:true,printRestartHistory:true,printIntervals:{printTraj:6,printCell:2,printEnergy:4,
      printForce:11,printStress:15,printRestart:50,printRestartHistory:800}};
  for (const override of [{},{printTraj:false,printRestart:false,printEnergy:false},
      {printForce:false,printStress:false,printCell:false,printRestartHistory:false}]) {
    const {text}=buildCp2kInput(frame,{...options,...override});
    const reopened=await reopenInGenerator(text);
    assert.equal(reopened.generate().text,text);
  }
});

test('main and motion force/stress reports remain independent, including custom file format and cadence edits',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions},,,{readCp2kInput}]=await api;
  const {text}=buildCp2kInput(frame,{...defaultCp2kOptions(frame),run:'MD',printForce:true,printStress:false});
  const source=text.replace('&FORCES ON','&FORCES OFF').replace('&STRESS_TENSOR OFF','&STRESS_TENSOR ON')
    .replace('&TRAJECTORY ON','&TRAJECTORY ON\n FORMAT PDB\n FILENAME "my file"\n ADD_LAST NUMERIC')
    .replace('&RESTART ON','&RESTART ON\n BACKUP_COPIES 7');
  const {options,generate}=await reopenInGenerator(source);
  assert.equal(options.mainForce,false);assert.equal(options.printForce,true);
  assert.equal(options.mainStress,true);assert.equal(options.printStress,false);
  options.printIntervals.printTraj=42;
  const result=generate();
  const outputs=readCp2kInput(result.text).settings.outputs;
  assert.equal(outputs.motion.TRAJECTORY.each[0][1],'42');
  assert.deepEqual(outputs.motion.TRAJECTORY.rows,[['FORMAT','PDB'],['FILENAME','my file'],['ADD_LAST','NUMERIC']]);
  assert.equal(result.outputSchedule.find(item=>item.key==='TRAJECTORY').pattern,'FILENAME my file');
  assert.deepEqual(outputs.motion.RESTART.rows,[['BACKUP_COPIES','7']]);
  assert.equal(outputs.main.FORCES.level,'OFF');assert.equal(outputs.main.STRESS_TENSOR.level,'ON');
  assert.equal(outputs.motion.FORCES.level,'ON');assert.equal(outputs.motion.STRESS.level,'OFF');
  assert.match(result.text,/STRESS_TENSOR ANALYTICAL/);
  options.printForce=false;
  assert.equal(readCp2kInput(generate().text).settings.outputs.motion.FORCES.level,'OFF');
});

test('print thresholds and disabled periodic writes preserve explicit final-frame and custom format settings',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions},,,{readCp2kInput}]=await api;
  const {text}=buildCp2kInput(frame,{...defaultCp2kOptions(frame),run:'MD'});
  const source=text.replace('&TRAJECTORY ON','&TRAJECTORY ON\n FORMAT PDB\n ADD_LAST NUMERIC')
    .replace(/(&TRAJECTORY ON[\s\S]*?MD )10/,(_,prefix)=>prefix+'0').replace('&RESTART ON','&RESTART HIGH');
  const {options,generate}=await reopenInGenerator(source);
  assert.equal(options.printTraj,false);
  assert.equal(options.printRestart,false);
  const outputs=readCp2kInput(generate().text).settings.outputs;
  assert.equal(outputs.motion.TRAJECTORY.level,'ON');
  assert.equal(outputs.motion.TRAJECTORY.each[0][1],'0');
  assert.equal(outputs.motion.RESTART.level,'HIGH');
  options.printTraj=true;
  options.printIntervals.printTraj=9;
  const result=generate();
  assert.equal(result.outputSchedule.find(item=>item.key==='TRAJECTORY').pattern,'*-pos-*.pdb');
  assert.deepEqual(readCp2kInput(result.text).settings.outputs.motion.TRAJECTORY.each,[['MD','9']]);
  const bare=await reopenInGenerator(text.replace('&TRAJECTORY ON','&TRAJECTORY\n ADD_LAST NUMERIC'));
  assert.match(bare.generate().text,/&TRAJECTORY\s+ADD_LAST NUMERIC/);
  bare.options.printIntervals.printTraj=7;
  assert.match(bare.generate().text,/&TRAJECTORY ON\s+ADD_LAST NUMERIC\s+&EACH\s+MD 7\b/);
});

test('per-KIND potential paths survive regeneration, library planning, ZIP dependencies and explicit reset',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const {cp2kLibraryPlan}=await import('../web/structure/cp2k-library.mjs');
  const {cp2kPackagePlan}=await import('../web/structure/cp2k-delivery.mjs');
  const {text}=buildCp2kInput(frame,defaultCp2kOptions(frame));
  const source=text.replace('&KIND H_up','&KIND h_UP\n POTENTIAL_FILE_NAME "lib/other file"')
    .replace('&KIND H_down','&KIND H_down\n POTENTIAL_FILE_NAME -');
  const {options,generate}=await reopenInGenerator(source);
  const result=generate(),plan=cp2kLibraryPlan(result.text);
  const files=plan.kinds.map(kind=>plan.checks[kind.rows.find(row=>row.role==='potential').index].files[0]);
  assert.deepEqual(files,['lib/other file','GTH_POTENTIALS','GTH_POTENTIALS']);
  assert.ok(cp2kPackagePlan(result,'job').dependencies.some(row=>row.path==='lib/other file'));
  options.overrides.H_up.potentialFile='bad"file';
  assert.throws(generate,/文件路径/);
  options.overrides.H_up.potentialFile='';
  assert.equal(generate().text,text);
});

test('grid advice combines verified KIND rows without applying a heuristic to custom basis names',async()=>{
  const {cp2kGridAdvice}=await import('../web/structure/cp2k-delivery.mjs');
  const kinds=[
    {name:'C',element:'C',basis:'DZVP-MOLOPT-GTH-q4',potential:'GTH-PBE-q4'},
    {name:'O',element:'O',basis:'DZVP-MOLOPT-GTH-q6',potential:'GTH-PBE-q6'},
    {name:'Fe_high',element:'Fe',basis:'DZVP-MOLOPT-SR-GTH-q16',potential:'GTH-PBE-q16'}
  ];
  const advice=cp2kGridAdvice(kinds);
  assert.deepEqual(advice.rows.map(row=>[row.cutoff,row.relative]),[[350,50],[450,60],[600,70]]);
  assert.deepEqual([advice.cutoff,advice.relative,advice.complete],[600,70,true]);
  assert.equal(cp2kGridAdvice([{...kinds[0],basis:'Custom'}]).complete,false);
});

test('continuation checks velocity contents, site order and counters from the selected restart',async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions},,,{readCp2kInput}]=await api;
  const {cp2kRestartInfo}=await import('../web/structure/cp2k-delivery.mjs');
  const basis={...defaultCp2kOptions(frame),run:'MD',ensemble:'NVE'};
  const {text}=buildCp2kInput(frame,basis);
  const withData=text.replace('&END SUBSYS','&VELOCITY\n0 0 0\n0 0 0\n0 0 0\n0 0 0\n&END VELOCITY\n&END SUBSYS')
    .replace('ENSEMBLE NVE','ENSEMBLE NVE\nSTEP_START_VAL 17\nTIME_START_VAL [fs] 8.5');
  const restartInfo=cp2kRestartInfo('job.restart',readCp2kInput(withData));
  const configuration={...basis,restartMode:'continue',restartFile:'job.restart',restartPositions:true,
    restartCell:true,restartVelocities:true,restartCounters:true,restartInfo};
  assert.equal(restartInfo.step,17);
  assert.equal(restartInfo.time,8.5);
  assert.match(buildCp2kInput(frame,configuration).text,/RESTART_COUNTERS TRUE/);
  assert.throws(()=>buildCp2kInput({...frame,atoms:frame.atoms.slice().reverse()},configuration),/KIND 顺序不匹配/);
  const damaged=cp2kRestartInfo('job.restart',readCp2kInput(withData.replace('0 0 0','NaN 0 0')));
  assert.equal(damaged.hasVelocities,false);
  assert.throws(()=>buildCp2kInput(frame,{...configuration,restartInfo:damaged}),/缺少已勾选/);
});

test('scan output reads only one complete, converged project and computes vector force differences',async()=>{
  const [{parseCp2kScan,cp2kScanCases,validateScanManifest},{defaultCp2kOptions},,{cp2kScanRun,compareCp2kScan,cp2kScanDat}]=await api;
  const cases=cp2kScanCases(defaultCp2kOptions(frame),parseCp2kScan('350 450','40,50','1x1x1','1e-6'));
  assert.throws(()=>parseCp2kScan('350','','65x1x1',''),/1–64/);
  assert.equal(cases.length,4);
  assert.deepEqual(validateScanManifest({format:'RemoteDrive-Term CP2K scan v1',cases}),cases);
  assert.throws(()=>validateScanManifest({format:'RemoteDrive-Term CP2K scan v1',cases:[{...cases[0],output:'../../other'}]}),/无效/);
  const sample={meta:{project:cases[0].project,type:'ENERGY_FORCE',completed:true,wallSeconds:.5},
    evaluations:[{scfOK:true,potential:-1,refs:{force:{count:1}}}]};
  const item=async (testCase,run,vector)=>({...testCase,...await cp2kScanRun(testCase,{data:{kind:'log',runs:[run]},
    request:()=>[{id:1,element:'H',vector}]})});
  const a=await item(cases[0],sample,[1,0,0]);
  const b=await item(cases[1],{...sample,meta:{...sample.meta,project:cases[1].project}},[0,1,0]);
  const compared=compareCp2kScan([a,b],b);
  assert.ok(compared[0].deltaForce>72 && compared[0].deltaForce<73);
  assert.equal(compared[0].deltaEnergy,0);
  assert.equal(compared[0].wallSeconds,.5);
  assert.match(cp2kScanDat(compared,b),/force_delta_rms_eV_per_A/);
  assert.equal((await item(cases[0],{...sample,meta:{...sample.meta,completed:false}},[])).ok,undefined);
});

test('WSL CP2K 9.1 accepts generated electronic options, constraints and restart syntax', {
  skip:process.env.RDT_CP2K_BINARY ? false : 'set RDT_CP2K_BINARY, RDT_CP2K_DIRECTORY and RDT_CP2K_DATA_DIR to WSL paths'
},async()=>{
  const [{cp2kDependencies},{buildCp2kInput,defaultCp2kOptions},,,{cp2kInitialSource,readCp2kInput},{formatCp2kCheck}]=await api;
  const {checkCp2kInWsl}=require('../electron/cp2k-check.js');
  const base=defaultCp2kOptions(frame);
  const advanced={...base,dispersion:true,smearing:true,overrides:{H_up:{magnetization:1,u:2,orbital:0},H_down:{magnetization:-1}}};
  const motion={...base,run:'MD',collective:[{type:'TORSION',indices:[0,1,2,3],target:90,spring:.01}]};
  const samples=[[frame,advanced],[frame,motion]];
  if (process.env.RDT_CP2K_SAMPLES) {
    const model=readCp2kInput(await fs.readFile(path.join(process.env.RDT_CP2K_SAMPLES,'nvt','dual_sources-1.restart'),'utf8'));
    const restartFrame=cp2kInitialSource(model).getFrame(0);
    samples.push([restartFrame,{...defaultCp2kOptions(restartFrame,'next',model.settings),run:'MD',
      restartFile:'nvt/dual_sources-1.restart',restartPositions:true,restartVelocities:true,wavefunction:'previous.wfn'}]);
  }
  for (const [geometry,options] of samples) {
    const {text}=buildCp2kInput(geometry,options,{constraintBasis:'lattice'});
    const dependencies=cp2kDependencies(text);
    const result=await checkCp2kInWsl({text,dependencies,executable:process.env.RDT_CP2K_BINARY,
      directory:process.env.RDT_CP2K_DIRECTORY,dataDirectory:process.env.RDT_CP2K_DATA_DIR});
    const formatted=formatCp2kCheck(result.text,dependencies);
    assert.match(formatted,/^语法检查通过/,formatted);
    if (options===advanced) assert.match(formatted,/可读 · dftd3.dat/);
    if (options.restartFile) {
      assert.match(formatted,/可读 · nvt\/dual_sources-1.restart/);
      assert.match(formatted,/缺失或不可读 · previous.wfn/);
    }
  }
});

test('CP2K 9.1 real output recognizes the completion marker and wall time', {
  skip:process.env.RDT_CP2K_SAMPLES ? false : 'set RDT_CP2K_SAMPLES to compiled CP2K sample folder'
},async()=>{
  const [,,{parseCp2k},,{readCp2kInput}]=await api;
  const source=process.env.RDT_CP2K_SAMPLES;
  const log=await fs.readFile(path.join(source,'single','simulation-report'));
  const {runs}=await parseCp2k({size:log.length,read:(offset,n)=>log.subarray(offset,offset+n)});
  assert.equal(runs.at(-1).meta.completed,true);
  assert.ok(runs.at(-1).meta.wallSeconds>0);
  const restart=await fs.readFile(path.join(source,'nvt','dual_sources-1.restart'),'utf8');
  assert.equal(readCp2kInput(restart).hasVelocities,true);
});

test('WSL preflight accepts long dependency lists and distinguishes setup errors from CP2K syntax errors', {
  skip:process.env.RDT_CP2K_BINARY ? false : 'set RDT_CP2K_BINARY, RDT_CP2K_DIRECTORY and RDT_CP2K_DATA_DIR to WSL paths'
},async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions}]=await api;
  const {checkCp2kInWsl}=require('../electron/cp2k-check');
  const {text}=buildCp2kInput(frame,defaultCp2kOptions(frame));
  const config={text,directory:process.env.RDT_CP2K_DIRECTORY,executable:process.env.RDT_CP2K_BINARY,
    dataDirectory:process.env.RDT_CP2K_DATA_DIR,dependencies:[]};
  const missing='rdt-preflight-missing-'+process.pid;
  await assert.rejects(checkCp2kInWsl({...config,directory:'/tmp/'+missing+' with space'}),/无法进入指定的 Linux 工作目录/);
  await assert.rejects(checkCp2kInWsl({...config,executable:missing}),/找不到可执行的 CP2K 程序/);
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'rdt-wsl-preflight-'));
  const folder=path.join(scratch,'预检 目录'), dependency='基组 备份.dat';
  try {
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder,dependency),'preflight path fixture');
    const {stdout}=await promisify(execFile)('wsl.exe',['--exec','wslpath','-a',folder],{windowsHide:true});
    const dependencies=[{data:true,value:'BASIS_MOLOPT'},{value:dependency},...Array.from({length:98},(_,i)=>
      ({value:missing+'/'+i+' 引用 /* '+ 'x'.repeat(420)}))];
    const checked=await checkCp2kInWsl({...config,directory:stdout.trim(),dependencies});
    assert.match(checked.text,/SUCCESS, the input could be parsed correctly/);
    assert.match(checked.text,/^RDT_CP2K_EXIT=0$/m);
    assert.match(checked.text,/^RDT_DEP_0=ok$/m);
    assert.match(checked.text,/^RDT_DEP_1=ok$/m);
    assert.match(checked.text,/^RDT_DEP_99=missing$/m);
  } finally {
    await fs.unlink(path.join(folder,dependency)).catch(()=>{});
    await fs.rmdir(folder).catch(()=>{});
    await fs.rmdir(scratch);
  }
  const bad=await checkCp2kInWsl({...config,text:text.replace('&GLOBAL','&GLOBAL\n  TYPO_TEST 1')});
  assert.match(bad.text,/unknown keyword TYPO_TEST/i);
  assert.match(bad.text,/^RDT_CP2K_EXIT=[1-9]\d*$/m);
});

test('a real NVT continuation reads the selected wavefunction and advances the saved counters', {
  skip:process.env.RDT_CP2K_RUN==='1' && process.env.RDT_CP2K_BINARY && process.env.RDT_CP2K_SAMPLES ?
    false : 'set RDT_CP2K_RUN=1 and real CP2K 9.1 sample settings'
},async()=>{
  const [,{buildCp2kInput,defaultCp2kOptions},{parseCp2k},,{cp2kInitialSource,readCp2kInput}]=await api;
  const fixture=path.join(process.env.RDT_CP2K_SAMPLES,'nvt');
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'rdt-cp2k-test-restart-'));
  try {
    const restart='dual_sources-1.restart', wavefunction='dual_sources-RESTART.wfn';
    await fs.copyFile(path.join(fixture,restart),path.join(scratch,restart));
    await fs.copyFile(path.join(fixture,wavefunction),path.join(scratch,wavefunction));
    const model=readCp2kInput(await fs.readFile(path.join(scratch,restart),'utf8'));
    const geometry=cp2kInitialSource(model).getFrame(0);
    const options={...defaultCp2kOptions(geometry,'test',model.settings),project:'test-next',run:'MD',steps:2,stride:1,
      restartFile:restart,restartPositions:true,restartCell:true,restartVelocities:true,restartCounters:true,
      restartThermostat:true,wavefunction};
    await fs.writeFile(path.join(scratch,'input.inp'),buildCp2kInput(geometry,options,{constraintBasis:'lattice'}).text);
    await promisify(execFile)('wsl.exe',['--cd',scratch,'--exec','env','OMP_NUM_THREADS=1',
      'CP2K_DATA_DIR='+process.env.RDT_CP2K_DATA_DIR,process.env.RDT_CP2K_BINARY,'-i','input.inp','-o','cp2k.out'],
    {timeout:30000,windowsHide:true});
    const bytes=await fs.readFile(path.join(scratch,'cp2k.out'));
    assert.doesNotMatch(bytes.toString(),/Calculation continues using ATOMIC GUESS/);
    const {runs}=await parseCp2k({size:bytes.length,read:(at,n)=>bytes.subarray(at,at+n)});
    assert.equal(runs.at(-1).ended,true);
    assert.deepEqual(runs.at(-1).rows.map(row=>[row.step,row.time]),[[4,2],[5,2.5]]);
  } finally {
    // Delete only this known temporary test directory under os.tmpdir().
    if (path.dirname(scratch)===os.tmpdir() && path.basename(scratch).startsWith('rdt-cp2k-test-restart-'))
      await fs.rm(scratch,{recursive:true,force:true});
  }
});

test('scan lines keep independent k-mesh and cutoff groups separate and reject conflicting evidence',async()=>{
  const {cp2kScanSeries,cp2kScanRun,compareCp2kScan}=await import('../web/structure/cp2k-scan-view.mjs');
  const row={project:'grid',relativeCutoff:50,cutoff:350,kpoints:[1,1,1],epsScf:1e-6};
  const group=cp2kScanSeries([row,{...row,relativeCutoff:60},{...row,cutoff:410},{...row,kpoints:[2,1,1]}],'cutoff');
  assert.equal(group.length,3);
  assert.deepEqual(group[0].rows.map(r=>r.cutoff),[350,410]);
  assert.equal(group[0].breakBefore(group[0].rows[1],group[0].rows[0]),false);
  const repeat=cp2kScanSeries([row,{...row}],'cutoff')[0];
  assert.equal(repeat.breakBefore(...repeat.rows),true);
  const good={meta:{project:'grid',type:'ENERGY',cutoff:350,relativeCutoff:50,completed:true},
    evaluations:[{potential:-10,scfOK:true}]};
  for(const runs of [[good,{...good,meta:{project:'other'}}],[{...good,failed:true}],[{...good,scfFailures:1}],
      [{...good,meta:{...good.meta,relativeCutoff:55}}],[{...good,meta:{...good.meta,conflictingHeader:true}}]])
    assert.equal((await cp2kScanRun(row,{data:{kind:'log',runs}})).ok,undefined);
  const complete=await cp2kScanRun(row,{data:{kind:'log',runs:[good]}});
  assert.equal(complete.ok,true);
  const force={values:[1,0,0],elements:'H'};
  assert.equal(compareCp2kScan([{ok:false,force}],{ok:true,force})[0].deltaForce,undefined);
});
