import test from 'node:test';
import assert from 'node:assert/strict';
import * as builder from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {parseCp2kScan} from '../web/structure/cp2k-workflows.mjs';
import {buildCampaign} from '../web/structure/campaign.mjs';
import {cp2kMdStages} from '../web/structure/cp2k-md-stages.mjs';
import {buildCp2kNeb,prepareCp2kNeb} from '../web/structure/cp2k-neb.mjs';

const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
  atoms:[[1,1,1],[1.74,1,1]].map((position,i)=>({id:i+1,position,element:'H'}))};
const raw=changes=>builder.buildCp2kInput(frame,{...builder.defaultCp2kOptions(frame,'trial'),...changes}).text;
const reopen=text=>{
  const source=cp2kInitialSource(readCp2kInput(text));
  return builder.defaultCp2kOptions(source.getFrame(0),'trial',source.cp2kSettings);
};
const force=name=>reopen(raw({run:'ENERGY_FORCE',printForce:true}).replace('&FORCES ON','&FORCES ON\n FILENAME '+name));
const build=(o,settings)=>builder.buildCp2kInput(frame,o,settings);
const scan=o=>builder.buildCp2kScanFiles(frame,o,parseCp2kScan('300,400','','',''));
const conflict=error=>error.code==='cp2kOutputConflict' && /FILENAME/.test(error.message) && /FILENAME/.test(error.english);

test('exact output names cannot replace the input or a referenced file, independent of case and ./',()=>{
  for (const name of ['=trial.inp','=TRIAL.INP','=./trial.inp','=./out/../trial.inp','=BASIS_MOLOPT','=GTH_POTENTIALS']) {
    const o=force(name);
    assert.throws(()=>build(o),conflict,name);
    o.printForce=false;
    assert.equal(build(o).forceTable,null);
  }
});

test('ordinary prefixes, stdout and an independent exact name stay byte stable',()=>{
  for (const name of ['trial.inp','__STD_OUT__','=vel.xyz','=my-trial.inp','=./force.dat','./force.dat']) {
    const o=force(name),a=build(o);
    assert.ok(a.text.includes('FILENAME '+name+'\n'));
    assert.equal(build(reopen(a.text)).text,a.text);
    assert.doesNotThrow(()=>cp2kPackagePlan(a,'trial'));
  }
});

test('relative subdirectories keep unquoted exact names and prefixes on regeneration',()=>{
  for (const name of ['=out/forces.dat','=./out/results/forces.dat','out/force','./out/force','=.forces.dat','=-A','=my+data.dat']) {
    const result=build(force(name));
    assert.ok(result.text.includes('FILENAME '+name+'\n'),name);
    assert.equal(result.forceTable,name.startsWith('=')?name.slice(1):'FILENAME '+name);
    assert.equal(build(reopen(result.text)).text,result.text);
    if (name.includes('out/')) assert.ok(result.warnings.some(message=>message.includes('目录')));
  }
});

test('a file cannot double as the containing directory of another input or active output',()=>{
  for (const name of ['=trial.inp/force.dat','=./GTH_POTENTIALS/force.dat','=out/..','=out/','=.','=pressure@1']) {
    assert.throws(()=>build(force(name)),conflict,name);
  }
  assert.throws(()=>build(force('=top'),{runFiles:['top/input.inp']}),conflict);
  assert.throws(()=>scan(force('=input.inp/forces.dat')),conflict);
  const pair=raw({run:'MD',printVelocity:true})
    .replace('&TRAJECTORY ON','&TRAJECTORY ON\n FILENAME =out')
    .replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =out/v.xyz');
  assert.throws(()=>build(reopen(pair)),conflict);
  assert.doesNotThrow(()=>build(reopen(pair.replace('=out\n','=out/pos.xyz\n'))));
  assert.doesNotThrow(()=>build(force('=trial.inp.bak/forces.dat')));
});

test('an exact velocity file cannot mix with default motion streams that actually write',()=>{
  const md=(name,controls={})=>reopen(raw({run:'MD',printVelocity:true,printForce:true,printStress:true,
      steps:2,stride:10,...controls}).replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME ='+name));
  for (const name of ['trial-pos-1.xyz','./TRIAL-frc-1.XYZ','trial-1.ener','trial-1.cell',
    'trial-1.stress','trial-1.restart','trial-RESTART.wfn']) assert.throws(()=>build(md(name)),conflict,name);
  for (const [name,flag] of [['trial-pos-1.xyz','printTraj'],['trial-frc-1.xyz','printForce'],
    ['trial-1.ener','printEnergy'],['trial-1.cell','printCell'],['trial-1.stress','printStress'],
    ['trial-1.restart','printRestart']]) assert.doesNotThrow(()=>build(md(name,{[flag]:false})),name);
  assert.doesNotThrow(()=>build(md('trial-pos-1.xyz',{trajectoryFormat:'PDB'})));
  assert.throws(()=>build(md('trial-pos-1.pdb',{trajectoryFormat:'PDB'})),conflict);
  assert.doesNotThrow(()=>build(md('trial-vel-1.xyz')),'its own exact name should be allowed');
  assert.doesNotThrow(()=>build({...md('trial-pos-1.xyz'),project:'newproject'}));
  const adjusted=build({...md('trial-pos-1.xyz'),defaultOutputNames:true});
  assert.doesNotMatch(adjusted.text,/FILENAME =trial-pos-/);
});

test('quotation cannot silently change a prefix into an exact file or bypass the name check',()=>{
  for (const name of ['"=forces.dat"',"'=forces.dat'",'"=./forces.dat"','"=force data.dat"','="forces.dat"',
    '=trial.inp\n FILENAME =forces.dat']) {
    const o=force(name),original=structuredClone(o.sourceOutputs);
    assert.throws(()=>build(o),conflict,name);
    const restored=build({...o,defaultOutputNames:true});
    assert.equal(restored.forceTable,'STDOUT');
    assert.deepEqual(o.sourceOutputs,original);
    assert.throws(()=>build(o),conflict,name);
  }
  const dormant=force('"=trial.inp"');
  dormant.printForce=false;
  const copy=build(dormant);
  assert.doesNotMatch(copy.text,/FILENAME =trial\.inp/);
  assert.equal(copy.forceTable,null);
});

test('project ZIP protects only its actual fragments, manifest and README',()=>{
  for (const name of ['=manifest.json','=README.TXT','=method.inc','=STRUCTURE.inc']) {
    const o=force(name), result=build(o);
    assert.throws(()=>cp2kPackagePlan(result,'trial'),conflict,name);
    assert.ok(result.text.includes(name),'standalone input remains available');
  }
  assert.doesNotThrow(()=>cp2kPackagePlan(build(force('=constraints.inc')),'trial'));
});

test('independent scans guard each case input and log as well as neighbouring case directories',()=>{
  for (const name of ['=input.inp','=CP2K.out','=./input.inp','=../case-002/input.inp','=../scan.json']) {
    const o=force(name);
    assert.ok(build(o).text.includes(name));
    assert.throws(()=>scan(o),conflict,name);
  }
  const files=scan(force('=forces.dat'));
  assert.deepEqual(files.map(f=>f.name),['case-001/input.inp','case-002/input.inp','scan.json','README.txt']);
  assert.deepEqual(files.slice(0,2).map(f=>Number(f.text.match(/\bCUTOFF (?:\[Ry\] )?(\d+)/i)[1])),[300,400]);
  assert.ok(files.slice(0,2).every(f=>f.text.includes('FILENAME =forces.dat')));
});

test('active motion outputs cannot share a destination, including final-only output',()=>{
  const md=raw({run:'MD',printVelocity:true}).replace('&TRAJECTORY ON','&TRAJECTORY ON\n FILENAME =pair.xyz')
    .replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =PAIR.xyz');
  assert.throws(()=>build(reopen(md)),conflict);
  const last=md.replace(/(&TRAJECTORY ON[\s\S]*?)MD \d+/,'$1MD 0').replace('&TRAJECTORY ON','&TRAJECTORY ON\n ADD_LAST NUMERIC');
  assert.throws(()=>build(reopen(last)),conflict);
  const dormant=reopen(md.replace('&VELOCITIES ON','&VELOCITIES OFF'));
  assert.doesNotThrow(()=>build(dormant));
  dormant.printVelocity=true;
  assert.throws(()=>build(dormant),conflict);
});

test('restoring CP2K-generated names is reversible and preserves each print schedule',()=>{
  const o=reopen(raw({run:'MD',printVelocity:true}).replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =trial.inp'));
  const imported=structuredClone(o.sourceOutputs);
  assert.throws(()=>build(o),conflict);
  o.defaultOutputNames=true;
  const result=build(o),v=result.outputSchedule.find(row=>row.key==='VELOCITIES');
  assert.doesNotMatch(result.text,/FILENAME =trial.inp/);
  assert.equal(v.enabled,true);
  assert.equal(v.interval,10);
  assert.equal(v.filename,undefined);
  assert.deepEqual(o.sourceOutputs,imported);
  o.defaultOutputNames=false;
  assert.throws(()=>build(o),conflict);
});

test('a scheduled campaign protects its own input, log and job script',async()=>{
  const source={kind:'builder',count:1,basis:'lattice',variant:()=>({frame,label:'H2'})};
  const config={engine:'CP2K',axis:'CUTOFF',values:'300,400',name:'batch',
    resources:{scheduler:'slurm',nodes:1,ranks:1,threads:1,minutes:20,queue:'compute'},
    command:'srun cp2k.psmp -i calc.inp -o cp2k.out'};
  for (const scheduler of ['slurm','pbs']) for (const name of ['=scheduler.out','=./SCHEDULER.ERR']) {
    const job={...config,resources:{...config.resources,scheduler}},options=force(name);
    await assert.rejects(buildCampaign({...source,options},job),conflict);
    const unscheduled=await buildCampaign({...source,options},{...job,command:''});
    assert.ok(!unscheduled.files.some(f=>f.name.endsWith('/run.sh')));
  }
  for (const name of ['=calc.inp','=CP2K.out','=./run.sh','=../task-001/force.dat']) {
    const options=force(name);
    await assert.rejects(buildCampaign({...source,options},config),conflict);
    const batch=await buildCampaign({...source,options:{...options,defaultOutputNames:true}},config);
    const inputs=batch.files.filter(f=>f.name.endsWith('/calc.inp'));
    assert.equal(inputs.length,2);
    assert.ok(inputs.every(f=>!f.text.includes('FILENAME '+name)));
  }
});

test('NEB protects its real image and README names without reserving unrelated names',()=>{
  const end=structuredClone(frame);
  end.atoms[1].position[0]=1.84;
  const plan=prepareCp2kNeb(frame,end,{images:3,confirmOrder:true});
  for (const name of ['=replica-01.xyz','=RePliCa-03.XYZ','=README.txt'])
    assert.throws(()=>buildCp2kNeb(frame,plan,force(name)),conflict);
  assert.doesNotThrow(()=>buildCp2kNeb(frame,plan,force('=forces.dat')));
});

test('MD regeneration clears imported names, not the explicit stage restart contract',()=>{
  const o=reopen(raw({run:'MD',ensemble:'NVT',printVelocity:true})
    .replace('&VELOCITIES ON','&VELOCITIES ON\n FILENAME =custom.xyz'));
  const following=[{ensemble:'NVE',steps:3}];
  assert.throws(()=>cp2kMdStages(frame,o,following),/原输入指定/);
  const plan=cp2kMdStages(frame,{...o,defaultOutputNames:true},following);
  const inputs=plan.files.filter(f=>f.name.endsWith('.inp'));
  assert.equal(inputs.length,2);
  assert.ok(inputs.every(f=>!f.text.includes('custom.xyz')));
  assert.match(inputs[0].text,/FILENAME =trial-md01\.restart/);
  assert.match(inputs[1].text,/RESTART_FILE_NAME "?trial-md01\.restart/);
  assert.match(inputs[1].text,/FILENAME =trial-md02\.restart/);
});

test('resetting a quoted restart name also resets its original quoting for generated stages',()=>{
  const o=reopen(raw({run:'MD',ensemble:'NVT',printRestart:true})
    .replace('&RESTART ON','&RESTART ON\n FILENAME "=saved.restart"'));
  assert.throws(()=>build(o),conflict);
  const plan=cp2kMdStages(frame,{...o,defaultOutputNames:true},[{ensemble:'NVE',steps:2}]);
  const inputs=plan.files.filter(f=>f.name.endsWith('.inp'));
  assert.match(inputs[0].text,/FILENAME =trial-md01\.restart/);
  assert.match(inputs[1].text,/FILENAME =trial-md02\.restart/);
  assert.ok(inputs.every(file=>!file.text.includes('saved.restart')));
  assert.throws(()=>build(o),conflict);
});
