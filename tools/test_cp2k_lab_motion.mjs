import test from 'node:test';
import assert from 'node:assert/strict';
import {input,water,md,periodic,fromMap,stringOf} from './cp2k-lab-cases.mjs';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {aimdPlan,aimdDraft,restartEvidence,freshGuess,printPlan,checkPrinted} from '../web/structure/cp2k-lab-dynamics.mjs';
import {framesFromText,frameText,inspectPath,pathDraft,cvDefinitions,cvDelta,sampling,sampleTrajectory,
  histograms,topologyFromPsf,regionReview} from '../web/structure/cp2k-lab-paths.mjs';

const restartText=md.replace('PROJECT demo','PROJECT NVTWB').replace('7.00 6.207','7.20 6.207')
  .replace('ENSEMBLE NVE','ENSEMBLE NVT\n    STEP_START_VAL 2\n    TIME_START_VAL 1.0')
  .replace('&END COORD','&END COORD\n    &VELOCITY\n       0 0 0\n       1 0 0\n       -1 0 0\n    &END VELOCITY');
const prior={log:`GLOBAL| Project name NVTWB
GLOBAL| Run type MD
SCF run converged in 10 steps
ENERGY| E [hartree] -16.7
MD_PAR| Ensemble type NVT
MD_PAR| Number of time steps 2
MD_PAR| Temperature [K] 300.000000
MD_PAR| Time step [fs] 0.500000
MD| Step number 1
MD| Time [fs] 0.5
MD| Step number 2
MD| Time [fs] 1.0
PROGRAM ENDED AT 12:00
`,restart:{name:'03-nvt.restart',text:restartText}};

test('25 • stages require matching successful output and restart, production NVE inherits velocities exactly once',async()=>{
  const p=await input(md),series=aimdPlan({geo:4,nve:2,nvt:2,heat:2});
  assert.deepEqual(series.map(s=>s.previous),[undefined,'01-geo','02-heat','03-nvt']);
  const first=aimdDraft(p,series,0);
  assert.match(stringOf(first.files),/RUN_TYPE GEO_OPT/);
  assert.doesNotMatch(stringOf(first.files),/ENSEMBLE/);
  assert.equal(aimdDraft(p,series,3).gate.state,'log');
  assert.equal(aimdDraft(p,series,3,{log:prior.log}).gate.state,'restart');
  for(const edit of ['SCF run','PROGRAM ENDED AT','NVTWB','Step number 2','Step number 1','Ensemble type NVT','300.000000','0.500000','Time [fs] 1.0']) {
    assert.equal(aimdDraft(p,series,3,{...prior,log:prior.log.replace(edit,'')}).gate.state,'failed');
  }
  for(const edit of ['NVTWB','STEP_START_VAL 2','ENSEMBLE NVT','TIME_START_VAL 1.0','TIMESTEP [fs] 0.5']) {
    assert.equal(aimdDraft(p,series,3,{...prior,restart:{...prior.restart,text:restartText.replace(edit,'')}}).gate.state,'incompatible');
  }
  const result=aimdDraft(p,series,3,prior);
  assert.equal(result.gate.state,'ready');
  assert.equal(result.files.get('previous.restart'),restartText);
  assert.match(stringOf(result.files),/RESTART_VEL TRUE/);
  assert.match(stringOf(result.files),/ENSEMBLE NVE/);
  assert.doesNotMatch(stringOf(result.files),/THERMOSTAT|TEMPERATURE|&VELOCITY|ANNEALING/);
  assert.equal(result.manifest[3].expected,'04-nve.restart');
});

test('26 • external coordinates, local counters and changed WFN origin remain independent',async()=>{
  const text=md.replace('SCF_GUESS ATOMIC','SCF_GUESS RESTART').replace('CHARGE 0','CHARGE 0\n    WFN_RESTART_FILE_NAME data.wfn');
  const p=await input(text+`&EXT_RESTART
  RESTART_FILE_NAME 03-nvt.restart
  RESTART_DEFAULT FALSE
  RESTART_POS TRUE
  RESTART_VEL TRUE
&END EXT_RESTART
`);
  const wfn={name:'data.wfn',size:1};
  const rows=restartEvidence(p,{restart:prior.restart,wfn,origin:await input(text.replaceAll('DZVP','TZVP'))}).rows;
  assert.deepEqual(rows.map(r=>r.state),['present','local','present','local','local','changed']);
  assert.ok(rows[0].local && rows[0].row && rows[0].shadowed && rows[0].differs);
  assert.ok(rows[5].issues.includes('KIND') && rows[5].issues.includes('RESTART_POS'));
  const simple=await input(text);
  assert.equal(restartEvidence(simple,{wfn}).rows[5].state,'unverified');
  assert.equal(restartEvidence(simple,{wfn,origin:simple}).rows[5].state,'inputs-match');
  assert.equal(restartEvidence(simple,{wfn:{...wfn,name:'other.wfn'}}).rows[5].state,'name');
  assert.match(stringOf(freshGuess(p)),/&EXT_RESTART/);
  const reset=stringOf(freshGuess(p,true));
  assert.doesNotMatch(reset,/EXT_RESTART|WFN_RESTART/);
  assert.match(reset,/SCF_GUESS ATOMIC/);
});

test('27 • MD print cadence and last-step attempts, names, cost and actual intersection',async()=>{
  const p=await input(md),r=printPlan(p,['msd','vacf'],{TRAJECTORY:{interval:2},VELOCITIES:{interval:3,last:'NUMERIC'}});
  assert.equal(r.sync,6);
  assert.equal(r.together,17);
  assert.equal(r.rows[2].count,34);
  assert.ok(r.rows[2].extra && r.estimate>0);
  assert.equal(printPlan(await fromMap(r.draft),['msd','vacf'],{},true).sync,6);
  const colliding=printPlan(p,['vacf','msd'],{TRAJECTORY:{file:'same.xyz'},VELOCITIES:{file:'Same.XYZ'}});
  assert.equal(colliding.collisions.length,1);
  assert.equal(colliding.draft,undefined);
  const off=printPlan(p,['vacf'],{VELOCITIES:{interval:0,last:'SYMBOLIC'}});
  assert.deepEqual([off.together,off.rows[0].count,off.rows[0].extra],[0,0,true]);
  for(const file of ['DEMO.inp','BASIS_MOLOPT','gth_potentials']) {
    assert.equal(printPlan(p,['vacf'],{VELOCITIES:{file}}).draft,undefined);
  }
  const xyz=steps=>steps.map(i=>'3\ni = '+i+', time = '+i*0.5+'\nO 0 0 0\nH 0 1 0\nH 0 0 1\n').join('');
  const cell=[0,3,6].map(i=>[i,i*.5,12,0,0,0,13,0,0,0,14,2184].join(' ')).join('\n');
  const read=(velocity,box=cell)=>checkPrinted(r,new Map([['position.xyz',{text:xyz([0,2,4,6,8]),size:700}],
    ['box.cell',{text:box,size:133}],['velocity.xyz',{text:velocity,size:480}]]));
  const observed=read(xyz([0,3,6]));
  assert.equal(observed.common,2);
  assert.deepEqual(observed.rows.map(a=>[a.count,a.bytes,a.state]),[[5,700,'read'],[3,133,'read'],[3,480,'read']]);
  for(const [vel,state] of [[xyz([0,3,6,6]),'duplicate'],[xyz([0,6,3]),'segment'],[xyz([0,101]),'segment'],
    [xyz([0,3])+'3\ntail','unknown'],[xyz([0]).replace('O 0','He 0'),'unknown'],['1\ni = 0, time = 0\nH 0 0 0\n','unknown']]){
    const bad=read(vel);
    assert.equal(bad.common,0);
    assert.equal(bad.rows[2].state,state);
  }
  assert.equal(read(xyz([0,3,6]),'0 1 2\n3 3 4\n6 1 5\n').common,0);
  assert.equal(checkPrinted(r,new Map()).common,0);
  assert.match(stringOf(printPlan(p,['pressure']).draft),/STRESS_TENSOR ANALYTICAL/);
});

test('28 • collision between sound endpoints is localized, detour preserves both endpoints',async()=>{
  const p=await input(water),a=frameOf(p);
  const [end,via]=framesFromText(a,`3
end
O 7 6.207 6
H 6.243 5.621 6
H 6.243 6.793 6
3
via
O 7 6.207 6
H 7 6.207 7.1
H 6.243 6.793 6
`);
  const opts={images:5,radius:0.65,confirmOrder:true};
  const straight=inspectPath(p,end,opts);
  assert.equal(straight.rows[0].collisions+straight.rows.at(-1).collisions,0);
  assert.ok(straight.rows[2].nearest.length<1e-6);
  assert.deepEqual(straight.rows[2].pairs[0].ids,[1,2]);
  assert.throws(()=>pathDraft(p,straight));
  const detour=inspectPath(p,end,{...opts,waypoints:[via]});
  assert.ok(!detour.blocked);
  const map=pathDraft(p,detour);
  assert.equal(map.get('wb-replica-01.xyz'),frameText(a));
  assert.equal(map.get('wb-replica-05.xyz'),frameText(end));
  assert.match(stringOf(map),/NUMBER_OF_REPLICA 5/);
  assert.throws(()=>framesFromText(a,frameText(a)+'3\ntruncated\nH 0 0 1\n'));
});

test('28 • periodic crossings and fractional frozen directions are reported separately',async()=>{
  const p=await input(periodic+`&MOTION
  &CONSTRAINT
    &FIXED_ATOMS
      LIST 2
      COMPONENTS_TO_FIX X
    &END FIXED_ATOMS
  &END CONSTRAINT
&END MOTION
`);
  const end=frameOf(p);
  end.atoms[1].position[0]+=14.4;
  const path=inspectPath(p,end,{confirmOrder:true});
  assert.equal(path.crossings[0].id,2);
  assert.equal(path.rows.at(-1).forbidden[0].mask,'X');
  assert.ok(path.blocked);
});

test('29 • umbrella shortest torsion direction and overlap do not fabricate missing windows',async()=>{
  assert.equal(cvDelta(179,-179,true),2);
  const p=await input(md.replace('&END COORD','H 7 5 7\n    &END COORD'));
  const s=sampling(p,{sites:'1..4',type:'TORSION',start:179,end:-179,count:3,width:1});
  assert.deepEqual(s.centers.map(c=>c.target),[179,-180,-179]);
  assert.equal(s.files.length,3);
  assert.match(stringOf(s.files[0]),/TARGET 3\.124/);
  const h=histograms(s,[[179,180],[179,-180],[]]);
  assert.deepEqual(h.overlaps,[1,null]);
  assert.throws(()=>histograms(s,[[NaN]]));
  const q=await input(md),d=sampling(q,{sites:'1 2',start:0.7,end:1.2,kind:'meta'});
  assert.equal(d.files.length,1);
  assert.match(stringOf(d.files[0]),/WW \[hartree\] 0\.001/);
  assert.deepEqual(cvDefinitions(await fromMap(d.files[0]))[0].ids,[1,2]);
  assert.equal(sampleTrajectory(d,frameText(d.frame))[0],d.current);
});

test('30 • PSF yields boundary links, moved boundary, charge balance and refusal of ambiguous topology',async()=>{
  const p=await input(water),psf=`PSF

3 !NATOM
1 W 1 W O O -0.8 16
2 W 1 W H H 0.4 1
3 W 1 W H H 0.4 1

2 !NBOND: bonds
1 2 1 3
`;
  const topology=topologyFromPsf(psf),options={topology,sites:'1 2',qmCharge:'0',linkKind:'H',confirm:true,psf:'demo.psf',parameter:'demo.prm'};
  const r=regionReview(p,options);
  assert.deepEqual(r.issues,[]);
  assert.deepEqual(r.links,[[1,3]]);
  assert.deepEqual(r.missing,r.links);
  assert.equal(r.total,0.4);
  assert.match(stringOf(r.files),/LINK_TYPE IMOMM/);
  const moved=regionReview(await fromMap(r.files),{...options,sites:'1 3'});
  assert.deepEqual(moved.obsolete,[[1,3]]);
  assert.deepEqual(moved.missing,[[1,2]]);
  for(const change of [{sites:'1 1'},{topology:null},{qmCharge:''},{parameter:''},{confirm:false},{linkKind:'C'},
    {topology:topologyFromPsf(psf.replace('1 2 1 3','1 2 2 1'))},{topology:topologyFromPsf(psf.replace('0.4','N/A'))}]) {
    assert.ok(!regionReview(p,{...options,...change}).files,JSON.stringify(change));
  }
  assert.throws(()=>topologyFromPsf(psf.replace('2 !NBOND','1 !NBOND')));
});

test('29 · bias profiles in internal units, fixed-cell trajectories require consistent site order',async()=>{
  const {biasCurves}=await import('../web/structure/cp2k-lab-paths.mjs');
  const p=await input(md);
  const meta=sampling(p,{sites:'1 2',kind:'meta',width:.1,height:.003});
  const g=biasCurves(meta);
  assert.equal(meta.centers[0].target,meta.current);
  assert.equal(g.values.length,1);
  assert.ok(Math.abs(g.values[0][100]-.003)<1e-14);
  assert.ok(Math.abs(g.values[0][0]-.003*Math.exp(-4.5))<1e-13);
  const u=sampling(p,{sites:'1 2',kind:'umbrella',k:.1,start:1,end:1.5,count:2});
  const profiles=biasCurves(u);
  assert.ok(Math.abs(profiles.values[0][100]-.1*(.25/.529177210903)**2)<1e-12);
  assert.throws(()=>sampleTrajectory(meta,frameText(meta.frame)+'2\nx\nO 0 0 0\nH 1 0 0\n'));
  assert.throws(()=>sampleTrajectory(meta,frameText(meta.frame).replace('\nO ','\nH ')));
  assert.equal(sampleTrajectory(meta,frameText(meta.frame).repeat(3)).length,3);
  const c=await input(md.replace('&END COORD','H 7 5 7\n    &END COORD'));
  const t=sampling(c,{sites:'1..4',type:'TORSION',start:-179,end:179,count:3});
  const b=biasCurves(t);
  assert.ok(b.hi-b.lo<10);
  assert.ok(b.values[1][100]<1e-20);
});
test('30 · displayed bonds follow explicit PSF connectivity and react to the QM selection',async()=>{
  const {topologyBonds}=await import('../web/structure/cp2k-lab-paths.mjs');
  const p=await input(water);
  const opts={topology:{atoms:['O','H','H'].map((name,i)=>({id:i+1,name,type:name,mass:1,charge:0})),
    bonds:[[1,2],[1,3]]},sites:'1 2',qmCharge:0,parameter:'charmm.prm',psf:'s.psf',linkKind:'H',confirm:true};
  const result=regionReview(p,opts);
  const bonds=topologyBonds(result.frame,opts.topology,result.selected);
  assert.deepEqual(bonds.map(b=>[b.i,b.j,b.boundary]),[[0,1,false],[0,2,true]]);
  assert.ok(bonds.every(b=>b.length>0&&b.shift.length===3));
  assert.equal(topologyBonds(result.frame,opts.topology,[1]).filter(b=>b.boundary).length,2);
  const text=stringOf(result.files);
  const dup=regionReview(await input(text.replace('MM_INDEX 2','MM_INDEX 1')),opts);
  assert.ok(dup.issues.includes('duplicate-qm'));
  assert.ok(!dup.files);
});

test('28 • replacing an MD block with an included timestep leaves the source fragment intact',async()=>{
  const frag='  TIMESTEP [fs] 0.5   ! retain\r\n',files={'step.inc':frag};
  const src=md.replace('TIMESTEP [fs] 0.5','@INCLUDE step.inc');
  const project=await input(src,files);
  const path=inspectPath(project,frameOf(await input(water.replace("7.757","7.857"))),{images:3,confirmOrder:true});
  const next=pathDraft(project,path);
  assert.equal(next.get('step.inc'),frag);
  assert.doesNotMatch(stringOf(next),/TIMESTEP|@INCLUDE step/);
  assert.equal((await fromMap(next)).error,undefined);
  assert.equal(stringOf(project.files),src);
  for(const hidden of ['@SET VAR 3\n'+frag,'@IF 1\n'+frag+'@ENDIF\n']){
    const unsafe=await input(src,{'step.inc':hidden});
    assert.throws(()=>pathDraft(unsafe,path),/逐字段/);
  }
});

test('30 · GPW and MM electrostatics match the selected geometry and respect explicit settings',async()=>{
  const {psf}=await import('./cp2k-lab-cases.mjs');
  const opts={topology:topologyFromPsf(psf),sites:'1 2',qmCharge:0,parameter:'water.prm',psf:'water.psf',linkKind:'H',confirm:true};
  const p=await input(water),f=regionReview(p,opts);
  const isolated=stringOf(f.files);
  for(const tag of ['E_COUPL GAUSS','COMMENSURATE TRUE','EWALD_TYPE NONE','USE_GEEP_LIB 6'])assert.ok(isolated.includes(tag));
  assert.doesNotMatch(isolated,/GMAX|E_COUPL COULOMB/);
  const periodicInput=stringOf(regionReview(await input(periodic),{...opts,gmax:31}).files);
  assert.match(periodicInput,/GMAX 31 31 31/);
  assert.doesNotMatch(stringOf(regionReview(p,{...opts,coupling:'NONE'}).files),/COMMENSURATE|USE_GEEP_LIB/);
  for(const [text,issue,options] of [[periodic.replaceAll('PERIODIC XYZ','PERIODIC XY'),'mm-partial'],
    [water.replace('METHOD GPW','METHOD DFTB'),'coupling'],[water,'geep',{geep:16}],
    [isolated.replace('E_COUPL GAUSS','E_COUPL COULOMB'),'coupling'],
    [isolated.replace('COMMENSURATE TRUE','COMMENSURATE FALSE'),'grid-conflict'],
    [isolated.replace('LINK_TYPE IMOMM','LINK_TYPE IMOMM\n ALPHA 1.25'),'custom-link'],
    [periodicInput.replace('GMAX 31 31 31',''),'mm-grid'],[periodicInput,'review',{confirm:false}]]) {
    const r=regionReview(await input(text),{...opts,...options});
    assert.ok(r.issues.includes(issue),issue);assert.equal(r.files,undefined);
  }
  const reused=stringOf(regionReview(await input(periodicInput),{...opts,gmax:25}).files);
  assert.match(reused,/GMAX 31 31 31/);
  assert.equal(reused.match(/COMMENSURATE/g).length,1);
});
test('28 · short DIIS check has an explicit cap under the optimizer, default remains implicit',async()=>{
  const p=await input(water),dest=frameOf(p);dest.atoms[2].position[1]+=.2;
  const path=inspectPath(p,dest,{confirmOrder:true,images:3});
  assert.doesNotMatch(stringOf(pathDraft(p,path)),/MAX_STEPS/);
  assert.match(stringOf(pathDraft(p,path,.02,1,1)),/&OPTIMIZE_BAND\s+OPTIMIZE_END_POINTS FALSE\s+OPT_TYPE DIIS\s+&DIIS\s+MAX_STEPS 1\s+&END DIIS/);
  assert.throws(()=>pathDraft(p,path,.02,1,0));
});
