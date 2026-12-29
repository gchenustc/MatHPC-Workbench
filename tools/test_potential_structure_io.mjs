import test from 'node:test';
import assert from 'node:assert/strict';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';
import {velocityFrame,atomicSpeed} from '../web/structure/potential-velocity.mjs';
import {parseStructure} from '../web/structure/index.mjs';
import {outputStructure} from '../web/structure/potential-output.mjs';

const read=(name,text,options={},ordinal=1)=>potentialInputFrame(name,text,ordinal,options).frame;
const close=(a,b,tol=1e-10)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<tol,[a,b]));
const cell=[[6,0,0],[1,7,0],[0,-1,8]],origin=[2,-1,4];
const atoms=['O','Si','O'].map((element,i)=>({id:i+17,element,position:[3+i,.2+i,5+i],velocity:[.001*(1+i),-.002,0]}));
const frame={atoms,cell,units:'angstrom',origin,pbc:[true,true,true]};
const packet={models:[{id:'nep89'}],tables:{},rows:[{index:0,modelId:'nep89',frame,forces:atoms.map(()=>[1,2,3]),timeFs:.5,step:1}]};
const make=(format,units='metal')=>outputStructure(packet,0,{format,units,level:'custom',velocity:true,forces:true});
test('POSCAR groups species, positions and ion velocities together, without changing ordinary geometry reading',()=>{
  const {text,name}=make('poscar'),f=read(name,text);
  assert.deepEqual(f.atoms.map(a=>a.element),['O','O','Si']);
  [0,2,1].forEach((k,i)=>{
    close(f.atoms[i].velocity,atoms[k].velocity);
    close(f.atoms[i].position,atoms[k].position.map((x,j)=>x-origin[j]));
  });
  assert.equal(parseStructure(text,'poscar').getFrame(0).atoms[0].velocity,undefined);
  const direct=text.replace('\n\n0.001','\nDirect\n0.001');
  assert.throws(()=>read('CONTCAR',direct),/POTIM/);
  close(read('CONTCAR',direct,{potim:2}).atoms[0].velocity,[.002,-.007,0]);
  assert.equal(read('CONTCAR',direct,{ignore:true}).atoms[0].velocity,undefined);
  assert.throws(()=>read('POSCAR',text.trim().split('\n').slice(0,-1).join('\n')));
});
test('CP2K SUBSYS fragments and restarts handle default atomic velocities and explicit units',()=>{
  const {name,text}=make('cp2k');
  for(const f of [read(name,text),read('test-1.restart','&FORCE_EVAL\n&SUBSYS\n'+text+'&END SUBSYS\n&END FORCE_EVAL\n')]){
    assert.deepEqual(f.pbc,[true,true,true]);
    f.atoms.forEach((a,i)=>{close(a.velocity,atoms[i].velocity);close(a.position,atoms[i].position.map((x,j)=>x-origin[j]));});
  }
  assert.ok(Math.abs(atomicSpeed-21.8769126)<1e-6);
  const explicit=text.replace('&VELOCITY\n','&VELOCITY\n  UNIT angstrom/fs\n');
  close(read('input.inp',explicit).atoms[0].velocity,atoms[0].velocity.map(x=>x/atomicSpeed));
  assert.throws(()=>read(name,explicit.replace('angstrom/fs','xyz')),/UNIT/);
  assert.throws(()=>read(name,text.replace('&END VELOCITY','1 2 3\n&END VELOCITY')),/速度/);
  assert.throws(()=>read(name,text+'&VELOCITY\n&END VELOCITY'),/重复/);
});
test('LAMMPS atomic data round trips origin, tilt, mass/type map and metal versus real velocities',()=>{
  for(const units of ['metal','real']){
    const {name,text}=make('data',units);
    assert.match(text,/Masses/);assert.match(text,/Atoms # atomic/);
    const f=read(name,text);
    assert.deepEqual(f.pbc,frame.pbc);
    close(f.origin,origin);f.cell.forEach((v,i)=>close(v,cell[i]));
    f.atoms.forEach((a,i)=>{assert.equal(a.element,atoms[i].element);close(a.position,atoms[i].position);close(a.velocity,atoms[i].velocity);});
    const first=Number(text.split('Velocities\n\n1 ')[1].split(' ')[0]);
    assert.equal(first,units==='metal'?1:.001);
    assert.throws(()=>read(name,text,{units:units==='metal'?'real':'metal'}),/冲突/);
    assert.throws(()=>read(name,text,{types:'1=Li,2=O'}));
  }
});
test('LAMMPS dump requires an explicit type mapping and checks declared boundary, dimensions and units',()=>{
  const data='ITEM: TIMESTEP\n20\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp ff\n0 6\n0 7\n0 8\nITEM: ATOMS id type x y z vx vy vz\n2 2 4 5 6 -1 2 0\n1 1 1 2 3 1 2 0\n';
  const opts={units:'metal',types:'1=O, 2=Si'};
  const f=read('md.lammpstrj',data,opts);
  assert.deepEqual(f.pbc,[true,true,false]);
  close(f.atoms.find(a=>Number(a.id)===2).velocity,[-.001,.002,0]);
  assert.throws(()=>read('md.lammpstrj',data,{...opts,boundary:'ppp'}),/冲突/);
  assert.throws(()=>read('md.dump',data,{units:'metal'}));
  assert.throws(()=>read('md.dump',data,{types:opts.types}));
  assert.throws(()=>read('md.dump',data,{...opts,types:'1=O,1=Si'}));
  assert.throws(()=>read('md.dump',data.replace('vx vy vz','vx vy other'),opts),/vx/);
});
test('a CP2K velocity sidecar requires the same time, step, elemental order and units',()=>{
  const one=(i,element='O')=>'2\ni = '+i+', time = '+i*.5+', E = -1, unit=angstrom/ps\nSi 1 2 3\n'+element+' 4 5 6\n';
  const good=one(0)+one(1);
  const pair=(sidecar,sideUnit='angstrom/ps')=>read('run-pos-1.xyz',good,{sidecar,sideUnit},2);
  close(pair(one(1)+one(0)).atoms[0].velocity,[.001,.002,.003]);
  assert.throws(()=>pair(one(0)),/步号/);
  assert.throws(()=>pair(one(1).replace('0.5','0.6')),/步号/);
  assert.throws(()=>pair(one(1)+one(1)),/步号/);
  assert.throws(()=>pair(one(1,'Si')),/顺序/);
  assert.throws(()=>pair(one(1),'bohr/au_t'),/冲突/);
  assert.throws(()=>read('run-vel-1.xyz',one(0)),/坐标/);
});
test('a companion with IDs on only one side must follow the generated one-based row IDs',()=>{
  const xyz=(ids,velocity=false)=>{
    const props=ids?'Properties=species:S:1:pos:R:3:id:I:1'+(velocity?':velocity:R:3 velocity_units="Angstrom/fs"':''):'';
    return '2\n'+props+'\n'+[0,1].map(i=>{
      const x=velocity?(i+1)*10:i;
      return 'Si '+(ids?i:x)+' 0 0'+(ids?' '+ids[i]+(velocity?' '+x+' 0 0':''):'')+'\n';
    }).join('');
  };
  const pair=(a,b,ignore=false)=>read('run-pos.xyz',xyz(a),{sidecar:xyz(b,true),sideUnit:'angstrom/fs',ignore});
  for(const ids of [[2,1],[0,1],[7,13]]){
    for(const args of [[ids,null],[null,ids]]){
      assert.throws(()=>pair(...args),e=>/ID/.test(e.message)&&/ID/.test(e.english));
      assert.ok(pair(...args,true).atoms.every(a=>!a.velocity));
    }
  }
  for(const args of [[null,null],[[1,2],null],[null,[1,2]],[[13,7],[13,7]]]){
    assert.deepEqual(pair(...args).atoms.map(a=>a.velocity[0]),[10,20]);
  }
  assert.throws(()=>pair([7,13],[13,7]),/ID/);
  assert.throws(()=>pair(null,[1,1]),/Duplicate atom ID/);
});
test('an ExtXYZ coordinate schema never supplies velocity vectors, even with an alternate Title or mixed frames',()=>{
  const frame='2\ni = 3, time = 1.5\nSi 0 0 0\nSi 1 1 1\n';
  const pos='2\nProperties=species:S:1:pos:R:3 Title="base" step=3 time_fs=1.5\nSi 9 8 7\nSi 6 5 4\n';
  const plain='2\ni = 4, time = 2\nSi .1 0 0\nSi 0 .2 0\n';
  const pair=(sidecar,start=frame)=>read('run-pos.xyz',start,{sidecar,sideUnit:'angstrom/fs'});
  for(const s of [pos,plain+pos,pos+plain])assert.throws(()=>pair(s),e=>/坐标列/.test(e.message)&&/velocity:R:3/.test(e.english));
  assert.deepEqual(pair(pos+plain,plain).atoms[0].velocity,[.1,0,0]);
});
test('extended XYZ keeps velocities, time and identity, malformed, partial or unknown velocity units fail closed',()=>{
  const {name,text}=make('extxyz'),f=read(name,text);
  assert.equal(f.step,1);assert.equal(f.timeFs,.5);assert.equal(f.velocityUnit,'angstrom/fs');
  f.atoms.forEach((a,i)=>{close(a.velocity,atoms[i].velocity);close(a.force,[1,2,3]);});
  assert.throws(()=>read(name,text.replace(/velocity_units="[^"]+"/,'')));
  assert.throws(()=>read(name,text,{sidecar:'bad'}));
  assert.throws(()=>velocityFrame({...frame,atoms:[atoms[0],{...atoms[1],velocity:undefined}]}),/缺少/);
  assert.throws(()=>velocityFrame({...frame,velocityUnit:'furlongs/sec'}));
  for(const s of ['xyz','pdb','cif']){
    const {name,text}=make(s);
    assert.equal(read(name,text).atoms.length,atoms.length);
  }
  assert.throws(()=>read('unknown.inp','arbitrary text'));
  assert.throws(()=>read('README.md','test'));
});
