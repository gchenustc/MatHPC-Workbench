import test from 'node:test';
import assert from 'node:assert/strict';
import {inputFrame,inputSource,startSettings,generateInput,inputFields} from '../web/structure/input-start.mjs';
import {parseStructure,exportStructure} from '../web/structure/index.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';

const base='No external files\n2\n4 0 0\n0 4 0\n0 0 4\nSi\n2\nDirect\n.25 .25 .25\n.5 .5 .5\n';
const speeds='0.002 -0.003 0\n-0.002 0.003 0\n';
const sample=base+'\n'+speeds,frac=base+'Direct\n'+speeds;
const load=text=>inputFrame(inputSource('CONTCAR',text),1);
const file=(p,name)=>p.files.find(f=>f.name===name).text;
const velocities=f=>f.atoms.map(a=>a.velocity);
const v=[[.002,-.003,0],[-.002,.003,0]];
test('input picker carries original velocity units through the detailed VASP handoff, defaults stay geometry only',()=>{
  const {frame,basis}=load(sample);
  assert.deepEqual(velocities(frame),v);assert.equal(frame.velocityUnit,'angstrom/fs');
  assert.deepEqual(velocities(parseStructure(sample,'poscar').getFrame(0)),[undefined,undefined]);
  const out=mdVelocity=>parseStructure(file(buildVaspProject(frame,{job:'nve',mdVelocity},basis),'POSCAR'),'poscar',{readVelocities:true}).getFrame(0);
  assert.deepEqual(velocities(out('frame')),v);
  assert.deepEqual(velocities(out('temperature')),[undefined,undefined]);
  const direct=load(frac).frame;
  assert.equal(direct.velocityUnit,'direct/step');
  const prepared=mdSourceDt=>buildVaspProject(direct,{job:'nve',mdVelocity:'frame',mdSourceDt},basis);
  assert.throws(()=>prepared(''));
  const converted=parseStructure(file(prepared(2),'POSCAR'),'poscar',{readVelocities:true}).getFrame(0);
  assert.deepEqual(velocities(converted),v.map(a=>a.map(x=>x*4)));
  assert.deepEqual(velocities(direct),v);
});
test('an ionic tail cannot silently switch LAMMPS startup or leak fractional velocity into data',()=>{
  const input=load(sample),direct=load(frac);
  const quick=(settings={})=>generateInput('lammps',{...startSettings('lammps'),job:'nve',masses:'28.085',...settings},input);
  const script=quick();
  assert.ok(inputFields('lammps',{job:'nve'},input).includes('temperature'));
  assert.match(file(script,'in.workbench'),/velocity all create/);
  assert.doesNotMatch(file(script,'structure.data'),/Velocities/);
  const kept=(selected,units)=>buildLammpsProject(selected.frame,{job:'nve',masses:'28.085',units,velocity:'keep'});
  for(const [units,scale] of [['real',1],['metal',1000]]){
    const plan=kept(input,units);
    const data=parseStructure(file(plan,'structure.data'),'lammps-data').getFrame(0);
    assert.deepEqual(velocities(data),v.map(a=>a.map(x=>x*scale)));
    assert.doesNotMatch(file(plan,'in.workbench'),/velocity all create/);
  }
  assert.throws(()=>kept(direct,'real'),e=>e.code==='velocityUnits');
  assert.doesNotMatch(exportStructure(direct.frame,'lammps-data').text,/Velocities/);
  assert.deepEqual(velocities(input.frame),v);
});
test('geometry conversions report losses, preserve explicit Cartesian EXTXYZ and explain raw LAMMPS units',()=>{
  const {frame}=load(sample),direct=load(frac).frame;
  const dropped=(source,fmt)=>exportStructure(source,fmt,{precision:10}).warnings.filter(w=>/不含原子速度/.test(w)).length;
  for(const format of ['cp2k','poscar','xyz','lammps-data','pdb','cif']){
    assert.equal(dropped(frame,format),1,format);
    assert.equal(dropped(load(base).frame,format),0,format);
  }
  assert.equal(dropped(frame,'extxyz'),0);
  assert.equal(dropped(direct,'extxyz'),1);
  assert.equal(dropped({...frame,atoms:[frame.atoms[0],{...frame.atoms[1],velocity:undefined}]},'extxyz'),1);
  const back=parseStructure(exportStructure(frame,'extxyz').text,'extxyz').getFrame(0);
  assert.equal(back.velocityUnit,'angstrom/fs');assert.deepEqual(velocities(back),v);
  for(const [unit,style] of [['angstrom/fs','real'],['angstrom/ps','metal']]){
    const exported=exportStructure({...back,velocityUnit:unit},'lammps-data');
    assert.match(exported.text,/Velocities/);
    assert.ok(exported.warnings.some(w=>w.includes(style)));
  }
  assert.deepEqual(velocities(frame),v);
});
test('the workbench worker preserves a complete POSCAR velocity tail and rejects incomplete replacements',async t=>{
  const old=globalThis.self,replies=[];
  t.after(()=>{if(old===undefined)delete globalThis.self;else globalThis.self=old;});
  globalThis.self={postMessage:m=>replies.push(m)};
  await import('../web/structure/worker.mjs?ionic');
  let id=0;
  const send=async data=>{await self.onmessage({data:{id:++id,...data}});return replies.find(m=>m.id===id);};
  for(const [text,unit] of [[sample,'angstrom/fs'],[frac,'direct/step']]){
    assert.equal((await send({action:'open',format:'poscar',text})).error,undefined);
    const {value:frame}=await send({action:'frame',index:0});
    assert.equal(frame.velocityUnit,unit);assert.deepEqual(velocities(frame),v);
  }
  assert.ok((await send({action:'open',format:'poscar',text:base+'\n1 2 3\n'})).error);
  assert.ok((await send({action:'frame',index:0})).error);
});
