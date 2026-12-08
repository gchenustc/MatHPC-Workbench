const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const test=require('node:test');

const api=Promise.all([
  import('../web/structure/cp2k-output.mjs'),import('../web/structure/cp2k-timeline.mjs'),
  import('../web/structure/cp2k-pdos.mjs'),import('../web/structure/cp2k-neb.mjs'),
  import('../web/structure/cp2k-builder.mjs'),import('../web/structure/cp2k-project.mjs'),
  import('../web/structure/cp2k-workflows.mjs'),import('../web/structure/cp2k-inspect-view.mjs')
]);
const source=text=>{const bytes=Buffer.from(text);return {read:(offset,n)=>bytes.subarray(offset,offset+n),size:bytes.length};};
const file=(kind,rows,name=kind,segment=0)=>({name,key:name,segment,data:{kind,runs:[{rows}]}});
const logHead=' **** PROGRAM STARTED AT 2026-01-01\n CP2K| version string: CP2K version 9.1\n GLOBAL| Run type MD\n';
const logStep=(step,time,energy)=>[
  ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+energy,' MD| Step number    '+step,
  ' MD| Time [fs]    '+time,' MD| Potential energy [hartree]    '+energy,' MD| *******',''
].join('\n');
const xyz=(step,time,e)=>'1\ni = '+step+', time = '+time+', E = '+e+'\nH 1 1 1\n';
const tableHead='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n';

test('MD timeline uses the actual independent files when log steps and XYZ frames end differently',async()=>{
  const [{parseCp2k},{cp2kTimeline,cp2kTimelineDat}]=await api;
  const log=await parseCp2k(source(logHead+logStep(1,.5,-2)+logStep(2,1,-2.1)+' MD| Step number    3\n MD| Time [fs]    1.5\n'));
  const coords=await parseCp2k({...source(xyz(0,0,-2)+xyz(2,1,-2.1)+xyz(4,2,-2.3)+xyz(6,3,-2.4)+'1\ni = 8, time = 4, E = -2.5\nH 1 1'),format:'trajectory'});
  const thermo=await parseCp2k(source(tableHead+'0 0 .2 300 -2 -1.8 .2\n3 1.5 .2 300 -2.2 -2 .2\n'));
  const wrap=(name,data)=>({name,key:name,data});
  const result=cp2kTimeline([
    {caseName:'md',files:[wrap('log-first',log),wrap('xyz-first',coords),wrap('ener-first',thermo)]},
    {caseName:'md',files:[file('log',[{step:7,time:3.5,potential:-2.45}],'log-second')]}
  ]);
  assert.equal(result.sources.find(s=>s.source==='log-first').coverage.last.step,2);
  assert.equal(result.sources.find(s=>s.source==='xyz-first').coverage.last.step,6);
  assert.equal(result.sources.find(s=>s.source==='ener-first').coverage.last.step,3);
  assert.equal(result.rows.find(row=>row.source==='log-second').time,3.5);
  assert.match(result.notes.join('\n'),/独立保留的记录/);
  assert.match(cp2kTimelineDat(result,['potential']),/md\t1\ttrajectory\txyz-first\t6\t3\t3/);
  assert.match(cp2kTimelineDat({rows:result.rows.filter(row=>row.role==='trajectory')},['trajectoryEnergy'],
    {axis:'time',role:'trajectory',range:[0,.003]}),/# Visible trajectory time_ps 0 0.003/);
  assert.ok(!result.rows.some(row=>row.step===8),'incomplete final XYZ frame must not be attached');
});

test('only explicit offsets shift time, duplicates remain auditable, and independent cases do not merge',async()=>{
  const [,{cp2kTimeline}]=await api;
  const first=file('ener',[{step:4,time:2,potential:-1,temperature:300}],'a');
  const same=file('ener',[{step:4,time:0,potential:-1,temperature:300},{step:5,time:.5,potential:-1.1,temperature:310}],'b');
  const xyz1=file('trajectory',[{step:4,time:2,trajectoryEnergy:-1,trajectoryIndex:1}],'x');
  const xyz2=file('trajectory',[{step:4,time:0,trajectoryEnergy:-1,trajectoryIndex:0}],'y');
  const different=file('ener',[{step:4,time:2,potential:-1,temperature:300}],'c');
  const result=cp2kTimeline([{caseName:'one',files:[first,xyz1]},{caseName:'one',offset:2,files:[same,xyz2]},
    {caseName:'other',files:[different]}]);
  assert.equal(result.duplicates,1);
  assert.equal(result.rows.find(row=>row.source==='a').alsoIn[0].rawTime,0);
  assert.equal(result.rows.find(row=>row.source==='b').time,2.5);
  assert.equal(result.rows.find(row=>row.source==='b').rawTime,.5);
  assert.equal(result.rows.filter(row=>row.role==='trajectory').length,2);
  assert.equal(result.rows.find(row=>row.source==='c').caseName,'other');
});

test('timeline overlap checks use actual coverage independent of file import order',async()=>{
  const [,{cp2kTimeline}]=await api;
  const segment=(name,times)=>({caseName:'md',files:[file('ener',times.map(time=>({step:time,time,potential:-2})),name)]});
  const early=segment('early',[0,1,2]), late=segment('late',[8,9,10]);
  const between=segment('between',[1,2,3]);
  assert.doesNotMatch(cp2kTimeline([late,early]).notes.join('\n'),/时间区间重叠/);
  assert.match(cp2kTimeline([late,early,between]).notes.join('\n'),/时间区间重叠/);
});

test('a third restart can confirm one of two differing scalar observations at the same boundary',async()=>{
  const [,{cp2kTimeline}]=await api;
  const segment=(name,temperature)=>({caseName:'md',files:[file('ener',[{step:4,time:2,potential:-3,temperature}],name)]});
  const result=cp2kTimeline([segment('a',300),segment('b',301),segment('c',300)]);
  assert.deepEqual(result.rows.map(row=>[row.source,row.temperature]),[['a',300],['b',301]]);
  assert.equal(result.duplicates,1);
  assert.equal(result.overlaps,1);
  assert.deepEqual(result.rows[0].alsoIn,[{segment:3,source:'c',rawTime:2,step:4}]);
});

test('SCF rows keep physical print values and a trajectory ref can be read as exact XYZ atoms',async()=>{
  const [{parseCp2k,readCp2kAtoms,readCp2kScf},,,,,,,{cp2kMatchAtomRows}]=await api;
  const data=source(logHead+[
    ' SCF WAVEFUNCTION OPTIMIZATION',' Step     Update method      Time    Convergence         Total energy    Change',
    ' --------------------------------------',' 1 OT DIIS 0.15E+00 0.2 0.015 -8.0 -1e-1',
    ' 2 OT DIIS 0.15E+00 0.3 0.001 -8.1 -1e-3',' *** SCF run converged in 2 steps ***',''
  ].join('\n')+logStep(1,.5,-8.1));
  const parsed=await parseCp2k(data), row=parsed.runs[0].rows[0];
  assert.equal(row.scfTrace.length,1);
  const trace=await readCp2kScf(data.read,row.scfTrace);
  assert.deepEqual(trace.map(point=>[point.iteration,point.residual]),[[1,.015],[2,.001]]);
  const coordinates=source(xyz(1,.5,-8.1));
  const trajectory=await parseCp2k({...coordinates,format:'trajectory'});
  const ref=trajectory.runs[0].rows[0].trajectoryRef;
  const frames=await readCp2kAtoms(coordinates.read,ref,null,{all:true});
  assert.deepEqual(frames,[{id:1,element:'H',vector:[1,1,1]}]);
  assert.ok(cp2kMatchAtomRows(frames,[{id:1,element:'H'}]));
  assert.ok(!cp2kMatchAtomRows(frames,[{id:1,element:'O'}]));
});

test('PDOS projection reads appended blocks, keeps spin tags and normalizes density on the eV grid',async()=>{
  const [,,{parseCp2kPdos,cp2kPdosCurves}]=await api;
  const header='# Projected DOS for atomic kind H at iteration step i = 0, E(Fermi) = -0.3 a.u.\n# MO Eigenvalue [a.u.] Occupation s px py\n';
  const blocks=parseCp2kPdos(header+'1 -0.3 1 0.4 0.1 0.5\n'+header.replace('i = 0','i = 1')+
    '1 -0.3 1 0.4 0.1 0.5\n','job-ALPHA_k1-1.pdos');
  assert.deepEqual(blocks.map(row=>[row.iteration,row.spin]),[[0,'ALPHA'],[1,'ALPHA']]);
  const grid=cp2kPdosCurves([{block:blocks[0],indices:[1,2]}],{sigma:.15,min:-2,max:2});
  const area=grid.reduce((sum,row)=>sum+row.dos0*.025,0);
  assert.ok(Math.abs(area-.6)<1e-7);
});

const atoms=coords=>coords.map((position,i)=>({id:i+1,position,element:'H'}));
test('a damaged appended PDOS block cannot silently lose orbitals from the plotted spectrum',async()=>{
  const [,,{parseCp2kPdos}]=await api;
  const header=i=>`# Projected DOS for atomic kind H at iteration step i = ${i}, E(Fermi) = -0.3 a.u.\n# MO Eigenvalue [a.u.] Occupation s\n`;
  const row='1 -0.3 1 0.4\n';
  const blocks=parseCp2kPdos(header(0)+row+header(1)+row+'2 -0.2 0 invalid\n');
  assert.deepEqual(blocks.map(block=>block.iteration),[0]);
  assert.equal(blocks.dropped,1);
});
const start={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
  atoms:atoms([[9.7,4,4],[6,4,4]])};
test('NEB uses explicit periodic matching and writes all replica files',async()=>{
  const [,,,{prepareCp2kNeb,buildCp2kNeb},{defaultCp2kOptions}]=await api;
  const end={...start,atoms:atoms([[.3,4,4],[6,4,4]])};
  assert.throws(()=>prepareCp2kNeb(start,end,{images:3}),/对应/);
  const plan=prepareCp2kNeb(start,end,{images:3,confirmOrder:true});
  assert.equal(plan.wrapped,1);
  assert.ok(Math.abs(plan.frameAt(1).atoms[0].position[0]-10)<1e-9);
  const result=buildCp2kNeb(start,plan,defaultCp2kOptions(start,'hop'));
  assert.match(result.text,/RUN_TYPE BAND/);
  assert.match(result.text,/COORD_FILE_NAME replica-03.xyz/);
  assert.equal(result.files.filter(row=>row.name.endsWith('.xyz')).length,3);
});

test('snippet insertion detects conflicting sections and replaces only the chosen parent',async()=>{
  const [,,,,,{indexCp2kProject,stageCp2kSnippet},{readCp2kEditableProject}]=await api;
  const old='&FORCE_EVAL\n &DFT\n  &SCF\n   MAX_SCF 10\n  &END SCF\n &END DFT\n&END FORCE_EVAL\n';
  const project=await readCp2kEditableProject('/case/job.inp',()=>old);
  const index=indexCp2kProject(project), parent=index.sections.find(section=>section.path==='FORCE_EVAL/DFT');
  const snippet={name:'metal',key:'SCF',parentPath:parent.path,text:'&SCF\n    MAX_SCF 60\n&END SCF'};
  assert.throws(()=>stageCp2kSnippet(project,parent,snippet),/已有/);
  const output=stageCp2kSnippet(project,parent,snippet,{replace:true}).get('job.inp');
  assert.match(output,/MAX_SCF 60/);
  assert.doesNotMatch(output,/MAX_SCF 10/);
});

test('official CP2K outputs with differing print cadences and BAND distances are read without inferred steps',{
  skip:process.env.RDT_CP2K_ADVANCED_SAMPLES ? false : 'set RDT_CP2K_ADVANCED_SAMPLES to the real sample directory'
},async()=>{
  const [{parseCp2k},{cp2kTimeline},,{cp2kNebProfile}]=await api;
  const root=process.env.RDT_CP2K_ADVANCED_SAMPLES;
  const read=async(name,format)=>({key:name,name,data:await parseCp2k({...source(await fs.readFile(path.join(root,name),'utf8')),format})});
  const actual=await read('cadence/partial-log');
  const completed=await read('cadence/cp2k.out');
  const coords=await read('cadence/cadence-pos-1.xyz','trajectory');
  const thermo=await read('cadence/cadence-1.ener');
  const [logCoverage,coordCoverage,thermalCoverage]=cp2kTimeline([{caseName:'cadence',files:[actual,coords,thermo]}]).sources;
  assert.equal(logCoverage.coverage.last.step,4);
  assert.ok(coordCoverage.coverage.last.step>4);
  assert.ok(thermalCoverage.coverage.last.step>4);
  assert.equal(completed.data.runs[0].rows.at(-1).step,7);
  assert.equal(coordCoverage.coverage.last.step,6);
  assert.equal(thermalCoverage.coverage.last.step,6);
  assert.equal(coordCoverage.coverage.cadence,2);
  assert.deepEqual(thermo.data.runs[0].rows.slice(0,3).map(row=>row.step),[0,3,6]);
  const band=(await read('neb/cp2k.out')).data.runs[0].bands.at(-1);
  assert.equal(band.iteration,1);
  assert.equal(band.energies.length,3);
  assert.ok(cp2kNebProfile(band)[2].distance>.7);
  const {cp2kOutputSchedule}=await import('../web/structure/cp2k-input.mjs');
  const configured=cp2kOutputSchedule(await fs.readFile(path.join(root,'cadence/input.inp'),'utf8'));
  assert.deepEqual(configured.find(item=>item.name==='热力学').each,[{kind:'MD',steps:3}]);
  assert.deepEqual(configured.find(item=>item.name==='轨迹').each,[{kind:'MD',steps:2}]);
  const {readCp2kInput}=await import('../web/structure/cp2k-input.mjs');
  const restart=readCp2kInput(await fs.readFile(path.join(root,'cadence/cadence-1.restart'),'utf8'));
  assert.equal(restart.settings.stepStart,7);
  assert.ok(Math.abs(restart.settings.timeStart-1.75)<1e-9);
});

test('CP2K preflight maps explicit expanded lines and unique diagnostics to the actual included input',async()=>{
  const {locateCp2kDiagnostics}=await import('../web/structure/cp2k-workflows-view.mjs');
  const {readCp2kEditableProject}=await import('../web/structure/cp2k-workflows.mjs');
  const source=new Map([['/job/input.inp','&GLOBAL\n @INCLUDE "config.inc"\n&END GLOBAL\n'],
    ['/job/config.inc','# a comment\n BAD_KEY 1\n']]);
  const project=await readCp2kEditableProject('/job/input.inp',file=>source.get(file));
  const byLine=locateCp2kDiagnostics('error in line 2 of file /home/user/.rdt-cp2k-check-123/input.inp',project,{expanded:true});
  const byKey=locateCp2kDiagnostics('* found an unknown keyword BAD_KEY in section GLOBAL *',project,{expanded:true});
  const original=locateCp2kDiagnostics('error in line 2 of file /job/config.inc',project);
  for (const locations of [byLine,byKey,original]) {
    assert.equal(locations.length,1);
    assert.equal(locations[0].name,'config.inc');assert.equal(locations[0].index,1);
  }
  source.set('/job/input.inp','&GLOBAL\n @INCLUDE "config.inc"\n BAD_KEY 2\n&END GLOBAL\n');
  const ambiguous=await readCp2kEditableProject('/job/input.inp',file=>source.get(file));
  assert.deepEqual(locateCp2kDiagnostics('found an unknown keyword BAD_KEY in section GLOBAL',ambiguous),[]);
});
