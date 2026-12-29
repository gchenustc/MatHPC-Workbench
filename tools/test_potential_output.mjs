import test from 'node:test';
import assert from 'node:assert/strict';
import {outputStructure,outputFiles,outputOptions,outputSelection,saveOutput} from '../web/structure/potential-output.mjs';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';
import {readStoredArchive} from '../web/structure/batch.mjs';
import {runCalculator} from '../web/structure/energy-plan.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {parseXyz} from '../web/structure/md.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {observedTimeline,physicalTimeDat,exactTimePairs} from '../web/structure/trajectory-alignment.mjs';

const f=checkFrame('nep89'),custom={level:'custom'};
const series=Array.from({length:11},(_,k)=>({index:k,step:k*10,segment:k<6?0:1,timeFs:k*5,
  modelId:'nep89',volume:160,energy:-34+k*.1,forces:f.atoms.map((_,i)=>[i*.1,0,k]),
  frame:{...f,origin:[0,0,0],atoms:f.atoms.map((a,i)=>({...a,id:i+1,velocity:[k*.001,-i*.002,0]}))},
  stress:k<6?null:[[0,0,0],[0,0,0],[0,0,0]]}));
const packet={id:'00000000-0000-4000-8000-000000000001',created:'2026-01-02T00:00:00.000Z',
  settings:{mode:'nve'},rows:series,models:[{id:'nep89',name:'NEP89'}],segments:[{start:0,count:6},{start:6,count:5}],
  tables:{samples:{columns:['frame','ref'],rows:series.map((r,i)=>[r.index,i+99])},spectrum:{columns:['q','value'],rows:[[0,1],[1,0]]}}};
const files=(o,options)=>new Map(outputFiles(packet,o,options).map(f=>[f.name,f.text]));
test('frame index covers only data actually written, including sparse tensors and aggregate-only exports',()=>{
  const off={...custom,structures:false,thermo:false,convergence:false,properties:false,every:4,thermalEvery:3};
  const cases=[
    [{structures:true},[0,4,5,6,10],[]],
    [{atomTable:true},[0,4,5,6,10],[]],
    [{thermo:true},[],[0,3,5,6,9,10]],
    [{stress:true},[],[6,9,10]],
    [{properties:true},[],[]],
    [{structures:true,stress:true},[0,4,5,6,10],[6,9,10]]
  ];
  for(const [fields,sites,stats] of cases){
    const bundle=files({...off,...fields},{properties:['spectrum']});
    const info=JSON.parse(bundle.get('export.json'));
    assert.deepEqual(info.statisticsFrames,stats);
    assert.deepEqual(info.structureFrames,fields.structures?sites:[]);
    assert.deepEqual(info.siteFrames,fields.atomTable?sites:[]);
    assert.deepEqual(bundle.get('frames.dat').trim().split('\n').slice(1).map(line=>Number(line.split('\t')[0])),
      [...new Set([...sites,...stats])].sort((a,b)=>a-b));
  }
});
test('structure velocity units belong to the actual file, independently of atomic tables',()=>{
  for(const [format,units,velocity] of [['data','metal','Å/ps'],['data','real','Å/fs'],['cp2k','metal','bohr/au_t'],
    ['poscar','metal','Å/fs'],['extxyz','metal','Å/fs'],['xyz','metal',null],['pdb','metal',null],['cif','metal',null]]){
    const saved=files({...custom,scope:'current',format,units,atomTable:true},{current:4});
    const m=JSON.parse(saved.get('export.json'));
    assert.equal(m.structureUnits.velocity,velocity);
    assert.equal(m.units.velocity,'Å/fs');
    const atoms=saved.get('atoms.dat').trim().split('\n');
    assert.equal(Number(atoms[1].split('\t')[7]),.004);
    if(format==='data'){
      const raw=saved.get('frame-00005.data').split('Velocities')[1].trim().split(/\s+/);
      assert.equal(Number(raw[1]),units==='metal'?4:.004);
    }
  }
  const no=files({...custom,format:'data',velocity:false});
  assert.equal(JSON.parse(no.get('export.json')).structureUnits.velocity,null);
});
test('each segment keeps its own sampling origin and final frame for two independent strides',()=>{
  const o={...custom,every:4,thermalEvery:3};
  const {trajectory,statistics}=outputSelection(packet,o);
  assert.deepEqual(trajectory,[0,4,5,6,10]);assert.deepEqual(statistics,[0,3,5,6,9,10]);
  const result=files(o,{properties:['samples'],columns:{thermo:['energy_eV']}});
  const xyz=result.get('trajectory.extxyz');
  assert.equal(potentialInputFrame('md.extxyz',xyz).count,trajectory.length);
  assert.equal(potentialInputFrame('md.extxyz',xyz,5).frame.atoms[0].velocity[0],.01);
  assert.equal(result.get('thermo.dat').split('\n')[0],'# frame\tenergy_eV');
  assert.equal(result.get('analysis-samples.dat').trim().split('\n').length,7);
  assert.ok(!result.has('analysis-spectrum.dat'));
  assert.deepEqual(JSON.parse(result.get('export.json')).statisticsFrames,statistics);
  assert.deepEqual(outputSelection(packet,{...o,scope:'range',first:3,last:9,includeLast:false}).trajectory,[2,6]);
  assert.deepEqual(outputSelection(packet,{...o,scope:'current'},3).trajectory,[3]);
  assert.deepEqual(outputSelection(packet,{...o,scope:'ends'}).trajectory,[0,5,6,10]);
  assert.deepEqual(outputSelection(packet,{...o,scope:'final'}).trajectory,[5,10]);
});
test('sparse ExtXYZ retains observed times with or without velocities, including stage endpoints',async()=>{
  const clocks=[];
  for(const velocity of [true,false]){
    const text=files({...custom,every:4,thermalEvery:3,velocity}).get('trajectory.extxyz');
    const source=parseXyz(text),frames=Array.from({length:source.count},(_,i)=>source.getFrame(i));
    assert.deepEqual(frames.map(f=>f.step),[0,40,50,60,100]);
    assert.deepEqual(frames.map(f=>f.timeFs),[0,20,25,30,50]);
    assert.equal(frames.every(f=>f.atoms.every(a=>Boolean(a.velocity)===velocity)),true);
    assert.equal(frames.every(f=>!f.losses?.some(s=>s.includes('time_fs'))),true);
    if(!velocity)assert.doesNotMatch(text,/velocity_units|velocity:R:3/);
    const timeline=await observedTimeline({count:frames.length,read:i=>frames[i]});
    assert.equal(timeline.source,'ExtXYZ');
    assert.deepEqual(timeline.rows.map(row=>row.fs),[0,20,25,30,50]);
    clocks.push(timeline);
  }
  const pairs=exactTimePairs(...clocks);
  assert.equal(pairs.pairs.length,5);
  assert.match(physicalTimeDat(pairs),/A\t3\t50\t25\t25\t3\t50\t25\t25\tmatched/);
});
test('compact, standard and detailed export distinct data while leaving source objects intact',()=>{
  const before=structuredClone(packet);
  const a=files({level:'compact'}),b=files(),c=files({level:'detailed'});
  assert.deepEqual([...a.keys()],['trajectory.extxyz','thermo.dat','frames.dat','export.json']);
  assert.doesNotMatch(a.get('trajectory.extxyz'),/velocity|forces/);
  assert.ok(!b.has('stress.dat')&&b.has('analysis-spectrum.dat')&&b.has('convergence.dat'));
  assert.match(b.get('trajectory.extxyz'),/velocity:R:3/);
  assert.doesNotMatch(b.get('trajectory.extxyz'),/forces/);
  assert.match(c.get('trajectory.extxyz'),/forces:R:3/);
  assert.match(c.get('atoms.dat'),/vx_A_fs.*fx_eV_A/);
  assert.equal(c.get('stress.dat').trim().split('\n').length,6);
  assert.deepEqual(JSON.parse(c.get('export.json')).aggregateTables,['spectrum']);
  assert.deepEqual(packet,before);
});
test('filtering and fallback atom columns never invent missing values',()=>{
  const result=files({...custom,scope:'current',format:'poscar',forces:true,properties:false,stress:true},{current:1});
  assert.ok(result.has('frame-00002.vasp'));
  assert.match(result.get('atoms.dat'),/fx_eV_A/);assert.ok(!result.has('stress.dat'));
  assert.ok(!result.has('analysis-spectrum.dat'));
  const missing=structuredClone(packet);
  missing.rows.forEach(r=>r.frame.atoms.forEach(a=>delete a.velocity));
  const selected=outputFiles(missing,{level:'detailed'});
  assert.doesNotMatch(selected.find(f=>f.name==='atoms.dat').text,/vx_/);
  assert.doesNotMatch(selected.find(f=>f.name==='trajectory.extxyz').text,/velocity/);
  assert.ok(!files({...custom,structures:false,properties:false,thermo:false,stress:true}).has('trajectory.extxyz'));
  assert.throws(()=>files({...custom,structures:false,properties:false,thermo:false,stress:true,convergence:false,scope:'current'},{current:0}));
});
test('out-of-range, invalid data and unsafe options cannot silently generate an empty or misleading ZIP',()=>{
  for(const opts of [{level:'other'},{every:0},{thermalEvery:-1},{every:1.2},{first:3,last:2,scope:'range'},
    {format:'../../wrong'},{units:'reduced'},{structures:false,thermo:false,convergence:false,properties:false}])
    assert.throws(()=>outputOptions({...custom,...opts}));
  assert.throws(()=>files({...custom,scope:'range',last:12}));
  assert.throws(()=>files({...custom},{columns:{thermo:[]}}));
  assert.throws(()=>outputSelection({...packet,segments:[{start:0,count:101}]},{...custom,format:'data'}),/100/);
});
test('ZIP selection uses its own chooser kind, supports cancellation and is readable independently',async()=>{
  let seen;
  const win={rdtNative:{saveCp2kArchive:(name,b,kind)=>{seen={name,b,kind};return {cancelled:true};}}};
  assert.equal(await saveOutput(packet,{...custom,scope:'current',format:'cp2k'},{current:4},win),false);
  assert.equal(seen.kind,'potential-output');assert.match(seen.name,/-export\.zip$/);
  const archive=readStoredArchive(new Uint8Array(seen.b));
  const item=new TextDecoder().decode(archive.get('frame-00005.inc'));
  assert.match(item,/&VELOCITY/);
  const geometry=potentialInputFrame('cell.inc',item).frame;
  assert.ok(Math.abs(geometry.atoms[0].velocity[0]-.004)<1e-12);
  await assert.rejects(()=>openResult(new Uint8Array(seen.b)));
});
test('browser exports dispatch the requested archive without claiming a write',async()=>{
  const requested=[],release=[];
  const win={document:{createElement(tag){
    assert.equal(tag,'a');
    return {click(){requested.push([this.download,this.href]);}};
  }},setTimeout(fn){release.push(fn);}};
  try{
    const reply=await saveOutput(packet,custom,{current:4},win);
    assert.equal(reply.downloadRequested,true);
    assert.equal(reply.path,undefined);
    assert.equal(requested.length,1);
    assert.match(requested[0][0],/-export\.zip$/);
    assert.match(requested[0][1],/^blob:/);
    assert.equal(release.length,1);
    const data=await (await fetch(requested[0][1])).arrayBuffer();
    assert.ok(readStoredArchive(new Uint8Array(data)).has('export.json'));
  }finally{for(const releaseUrl of release)releaseUrl();}
});
test('production result archive retains the complete run, full settings and restart data after filtered export',async()=>{
  const run=await runCalculator(f,{model:'nep89',mode:'nve',dt:.2,temperature:300,steps:6,seed:123});
  run.settings.output=outputOptions({...custom,scope:'final',format:'data',units:'real'});
  const p=resultFromRun(run,f),before=await (await resultArchive(p)).arrayBuffer();
  const out=outputFiles(p,p.settings.output);
  assert.equal(out.filter(f=>f.name.endsWith('.data')).length,1);
  const reopened=await openResult(new Uint8Array(before));
  assert.deepEqual(reopened.settings.output,p.settings.output);
  assert.equal(reopened.rows.length,7);
  for(const velocity of [false,true]){
    const sparse=outputFiles(reopened,{...custom,velocity,every:4}).find(file=>file.name==='trajectory.extxyz');
    const source=parseXyz(sparse.text);
    assert.equal(source.count,3);
    const msd=await computeMsd(source,{start:0,end:2,dt:1,defaultDt:true,timeBasis:'auto',stepsPerFrame:1,
      coordinates:'raw',groups:['all'],directions:['total'],elements:[],ids:[]});
    assert.deepEqual([...msd.times],[0,4,6].map(i=>reopened.rows[i].timeFs));
    assert.equal(msd.timeSource,'extxyz');
    const final=reopened.rows.at(-1).frame.atoms;
    const expected=final.reduce((sum,a,i)=>sum+a.position.reduce((v,x,j)=>v+(x-f.atoms[i].position[j])**2,0),0)/final.length;
    assert.ok(Math.abs(msd.channels[0].values[2]-expected)<1e-12);
  }
  assert.deepEqual(reopened.rows.at(-1).frame.atoms[0].velocity,p.rows.at(-1).frame.atoms[0].velocity);
  assert.deepEqual(new Uint8Array(await (await resultArchive(p)).arrayBuffer()),new Uint8Array(before));
});

test('potential data output starts from Å and Å/fs even if the imported geometry retained its SI length metadata',()=>{
  const p=structuredClone(packet),row=p.rows[4];
  Object.assign(row.frame,{lammps:true,sourceUnits:'si',lammpsExportScale:1e10,lammpsLengthScale:1e10});
  const before=structuredClone(p);
  for(const units of ['real','metal']){
    const f=outputStructure(p,4,{...custom,format:'data',velocity:true,units});
    const reopened=potentialInputFrame(f.name,f.text).frame;
    assert.equal(reopened.sourceUnits,units);
    assert.deepEqual(reopened.cell,row.frame.cell);
    assert.deepEqual(reopened.atoms.map(a=>a.position),row.frame.atoms.map(a=>a.position));
    assert.ok(Math.abs(reopened.atoms[0].velocity[0]-.004)<1e-14);
  }
  assert.deepEqual(p,before);
});
