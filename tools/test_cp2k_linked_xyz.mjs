import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure,detectStructure} from '../web/structure/index.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {readCp2kInput,prepareCp2kReference,decorateCp2kFrame} from '../web/structure/cp2k-input.mjs';
import {cp2kCoordinatePlan} from '../web/structure/cp2k-coordinate-source.mjs';
import {readCp2kEditableProject} from '../web/structure/cp2k-workflows.mjs';
import {indexCp2kProject,stageCp2kGeometry} from '../web/structure/cp2k-project.mjs';

const raw='2\ntwo sites\nCA 1 2 3\nOW 2 3 4\n';
const input=(file='atoms.data',print='',first='C',more='')=>[
  '&FORCE_EVAL','&SUBSYS','&CELL','ABC 8 9 10','&END CELL',
  '&TOPOLOGY','COORD_FILE '+file,'COORDINATE XYZ','&END TOPOLOGY',
  '&KIND CA','ELEMENT '+first,'&END KIND','&KIND OW','ELEMENT O','&END KIND',more,
  '&END SUBSYS','&END FORCE_EVAL','&MOTION','&CONSTRAINT','&FIXED_ATOMS','LIST 2','&END','&END',
  '&PRINT','&TRAJECTORY',print,'&END','&END','&END',''
].join('\n');
const atoms=f=>f.atoms.map(a=>[a.element,a.label]);
const expected=[['C','CA'],['O','OW']];
const model=readCp2kInput(input());
const linked={cp2k:{model,initial:true,trustOrder:true,xyzKindNames:true}};
function plan(options={},text=input(),calls=[]){
  return cp2kCoordinatePlan({input:'/demo/test.inp',model:readCp2kInput(text),initial:!options.trajectory},
    options,{resolve:k=>!k?'':k.startsWith('/')?k:'/demo/'+k.replace(/^\.\//,''),detect:detectStructure,
      read:async path=>{calls.push(path);assert.equal(path,'/demo/atoms.data');return raw},parse:parseStructure});
}
async function stream(text,reference){
  const data=new TextEncoder().encode(text);
  return openMdStream({format:'xyz',reference,size:data.length,read:(i,n)=>data.slice(i,i+n)});
}
test('only a linked CP2K XYZ resolves KIND names before recognizing a chemical symbol',async()=>{
  assert.deepEqual(atoms(parseStructure(raw,'xyz').getFrame(0)),[['Ca',undefined],['X','OW']]);
  assert.deepEqual(atoms(await (await stream(raw)).getFrame(0)),[['Ca',undefined],['X','OW']]);
  const text=parseStructure(raw,'xyz',{reference:linked}).getFrame(0);
  assert.deepEqual(atoms(text),expected);
  const trajectory=await stream(raw+raw.replace('CA 1','Ca 4'),linked);
  const frame=decorateCp2kFrame(await trajectory.getFrame(0),prepareCp2kReference(linked.cp2k));
  assert.deepEqual(atoms(frame),expected);
  assert.deepEqual((await trajectory.getFrame(1)).atoms[0].position,[4,2,3]);
  assert.equal((await trajectory.getFrame(1)).atoms[0].element,'C');
  assert.deepEqual(frame.atoms[1].movable,[false,false,false]);
  assert.deepEqual(frame.cell,model.cell.cell);
  const calcium={cp2k:{...linked.cp2k,model:readCp2kInput(input('atoms.data','','Ca'))}};
  assert.equal(parseStructure(raw,'xyz',{reference:calcium}).getFrame(0).atoms[0].element,'Ca');
});
test('linked ExtXYZ matches variable cells by step and explicit fs, even with a stale CP2K title',async()=>{
  const model=readCp2kInput(input().replace('&MOTION','&MOTION\n&MD\nENSEMBLE NPT_I\n&END MD'));
  assert.equal(model.dynamicCell,true);
  const cellVectors=[[4,0,0],[1,5,0],[0,0,6]],row={step:5,time:2,cellVectors};
  const ref=cells=>prepareCp2kReference({model,expected:['C','O'],cells});
  const reference={cp2k:{model,expected:['C','O']}};
  const source=(metadata,header='step=5')=>'2\nProperties=species:S:1:pos:R:3 '+header+' '+metadata+'\nC 0 0 0\nO 1 1 1\n';
  const old='title="i = 5, time = 9, E = -1"';
  const text=source('time_fs=2 '+old)+source('time_fs=2')+source('time_fs=0 '+old)+source('time_fs=2 '+old,'');
  for(const data of [parseStructure(text,'extxyz',{reference}),await stream(text,reference)]){
    for(const i of [0,1,2,3]){
      const frame=await data.getFrame(i),time=i===2?0:2,stamp={...row,time};
      assert.equal(frame.timeFs,time);
      if(i===3)assert.equal(frame.step,undefined);
      else {
        const match=decorateCp2kFrame(frame,ref([stamp]));
        assert.deepEqual(match.cell,cellVectors);
        assert.deepEqual(match.atoms[1].movable,[false,false,false]);
        assert.ok(!match.warnings.some(w=>w.includes('变晶胞')));
      }
      for(const cells of [[{...row,time:9}],[{...stamp,step:6}],[stamp,stamp],...(i===3?[[stamp]]:[])]){
        const miss=decorateCp2kFrame(frame,ref(cells));
        assert.equal(miss.cell,null);
        assert.ok(miss.warnings.some(w=>w.includes('变晶胞')));
        assert.equal(miss.atoms[1].movable,undefined);
      }
      assert.equal(frame.cell,null);
    }
  }
});
test('CP2K editor keeps external XYZ names and verifies the original map before writing',async()=>{
  const path='/demo/test.inp',read=k=>{assert.ok([path,'/demo/atoms.data'].includes(k));return k===path?input():raw};
  const project=await readCp2kEditableProject(path,read),index=indexCp2kProject(project);
  const baseline=decorateCp2kFrame(parseStructure(raw,'xyz',{reference:linked}).getFrame(0),linked.cp2k);
  const frame=structuredClone(baseline);
  frame.atoms[0].position[0]=1.5;
  const staged=await stageCp2kGeometry({project,index,system:index.systems[0],read,frame,baseline,options:{coordinates:true}});
  assert.match(staged.files.get('atoms.data'),/\nCA\s+1\.5[0-9]*\s+2.*\nOW\s+2/);
  assert.deepEqual(atoms(parseStructure(staged.files.get('atoms.data'),'xyz',{reference:linked}).getFrame(0)),expected);
  assert.deepEqual(frame.atoms.map(a=>a.element),['C','O']);
});
test('the declared format wins over a LAMMPS suffix only for the linked initial file',async()=>{
  assert.equal(detectStructure('atoms.data'),'lammps-data');
  for(const options of [{},{coordinates:'./atoms.data'},{coordinates:'/demo/atoms.data'}]){
    const p=await plan(options);
    assert.equal(p.path,'/demo/atoms.data');
    assert.equal(p.format,'xyz');
    assert.deepEqual(atoms(await (await stream(raw,p.reference)).getFrame(0)),expected);
  }
  const replacement=await plan({coordinates:'alternate.xyz'});
  assert.deepEqual(atoms(parseStructure(raw,replacement.format,replacement).getFrame(0)),[['Ca',undefined],['X','OW']]);
  assert.equal((await plan({coordinates:'other.pdb'})).format,'pdb');
  const alternate=await plan({coordinates:'other-without-extension'});
  assert.equal(alternate.format,'xyz');
  assert.equal(alternate.reference.cp2k.xyzKindNames,undefined);
  assert.equal((await plan({},input('no-suffix'))).format,'xyz');
  const calls=[];
  const same=await plan({trajectory:'/demo/atoms.data'},input(),calls);
  assert.equal(same.reference.cp2k.expectedFromFirst,true);
  assert.deepEqual(calls,[]);
  assert.deepEqual(atoms(await (await stream(raw,same.reference)).getFrame(0)),expected);
});
test('CP2K trajectories default to elements, with KIND labels only on explicit request',async()=>{
  const trajectory='/demo/pair-pos-1.xyz';
  for(const [flag,kinds] of [['',false],['PRINT_ATOM_KIND .FALSE.',false],['PRINT_ATOM_KIND',true],['PRINT_ATOM_KIND T',true]]){
    const calls=[],p=await plan({trajectory},input('atoms.data',flag),calls);
    assert.deepEqual(calls,['/demo/atoms.data']);
    assert.deepEqual(p.reference.cp2k.expected,['C','O']);
    const ref=prepareCp2kReference(p.reference.cp2k);
    const s=await stream(kinds?raw:raw.replace('CA ','C ').replace('OW ','O '),p.reference);
    const f=decorateCp2kFrame(await s.getFrame(0),ref);
    assert.deepEqual(f.atoms.map(a=>a.element),['C','O']);
    assert.deepEqual(f.atoms[1].movable,[false,false,false]);
    const wrong=await stream(raw.replace('CA ','Ca ').replace('OW ','O '),p.reference);
    const check=decorateCp2kFrame(await wrong.getFrame(0),ref);
    assert.equal(check.atoms[0].element,kinds?'C':'Ca');
    if(!kinds)assert.equal(check.atoms[1].movable,undefined);
  }
});
test('invalid KIND assignments and conflicting ExtXYZ atomic numbers are never silently accepted',async()=>{
  const conflict=await plan({},input('atoms.data','','C','&KIND Ca\nELEMENT Ca\n&END'));
  assert.throws(()=>parseStructure(raw,'xyz',conflict),/KIND/);
  await assert.rejects(stream(raw,conflict.reference),/KIND/);
  const species='1\nProperties=species:S:1:Z:I:1:pos:R:3\nCA 6 0 0 0\n';
  assert.equal(parseStructure(species,'extxyz',{reference:linked}).getFrame(0).atoms[0].element,'C');
  assert.throws(()=>parseStructure(species.replace('CA 6 ','CA 20 '),'extxyz',{reference:linked}),/disagree/);
});
