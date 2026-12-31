import test from 'node:test';
import assert from 'node:assert/strict';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';
import {velocityFrame,atomicSpeed} from '../web/structure/potential-velocity.mjs';
import {parseStructure} from '../web/structure/index.mjs';
import {outputStructure} from '../web/structure/potential-output.mjs';
import {inputVelocities} from '../web/structure/energy-evolution.mjs';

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
  const plain='2\ni = 4, time = 2\nSi .1 0 0\nSi 0 .2 0\n';
  const pair=(sidecar,start=frame)=>read('run-pos.xyz',start,{sidecar,sideUnit:'angstrom/fs'});
  for(const schema of ['Properties=species:S:1:pos:R:3','Lattice="6 0 0 0 6 0 0 0 6"','pbc="F F F"','Origin="1 2 3"']){
    const pos='2\n'+schema+' Title="base" step=3 time_fs=1.5\nSi 9 8 7\nSi 6 5 4\n';
    for(const s of [pos,plain+pos,pos+plain])assert.throws(()=>pair(s),e=>/坐标列/.test(e.message)&&/velocity:R:3/.test(e.english));
    assert.deepEqual(pair(pos+plain,plain).atoms[0].velocity,[.1,0,0]);
    assert.deepEqual(pair(plain+pos,plain).atoms[1].velocity,[0,.2,0]);
    assert.ok(read('run-pos.xyz',frame,{sidecar:pos,ignore:true}).atoms.every(a=>!a.velocity));
  }
  const explicit='2\nProperties=species:S:1:pos:R:3:velocity:R:3 velocity_units="Angstrom/fs" pbc="F F F" step=3 time_fs=1.5\nSi 9 8 7 .1 0 0\nSi 6 5 4 0 .2 0\n';
  assert.deepEqual(pair(plain+explicit).atoms.map(a=>a.velocity),[[.1,0,0],[0,.2,0]]);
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

test('velocity companions keep unit evidence when Title replaces the header, only on the chosen frame',()=>{
  const start='2\nstep=3\nSi 0 0 0\nSi 2 0 0\n';
  const vel=header=>'2\n'+header+'\nSi 1 0 0\nSi -1 0 0\n';
  const pair=(sidecar,sideUnit='angstrom/fs')=>read('pos.xyz',start,{sidecar,sideUnit});
  for(const header of ['Title="ok" unit=angstrom/ps','units="angstrom/ps" Title="ok"','Title="ok" unit:angstrom/ps','Title="ok" unit=angstrom/ps unit=angstrom/fs']){
    assert.throws(()=>pair(vel('step=3 '+header)),e=>/冲突/.test(e.message)&&/unit/.test(e.english));
  }
  const other=vel('step=2 Title="other" unit=angstrom/fs');
  const good=vel('step=3 Title="ok" unit=angstrom/ps');
  for(const s of [good,good+other,other+good])close(pair(s,'angstrom/ps').atoms[0].velocity,[.001,0,0]);
  close(pair(vel('step=3 Title="ok" Note="old unit=angstrom/ps" unit=angstrom/fs')).atoms[0].velocity,[1,0,0]);
});
test('conflicting ExtXYZ velocity units cannot be resolved by key ordering or by a display title',()=>{
  const xyz=header=>'2\nProperties=species:S:1:pos:R:3:velocity:R:3 units=angstrom Title="ok" '+header+'\nSi 0 0 0 1 0 0\nSi 2 0 0 -1 0 0\n';
  const pos='2\n\nSi 0 0 0\nSi 2 0 0\n';
  for(const [a,b] of [['fs','ps'],['ps','fs']]){
    const bad=xyz('velocity_units=Angstrom/'+a+' VELOCITY_UNITS="Angstrom/'+b+'"');
    const good=xyz('velocity_units=Angstrom/'+b+' VELOCITY_UNITS="angstrom/'+b+'"');
    const unit='angstrom/'+b;
    for(const call of [()=>read('in.xyz',bad),()=>read('in.xyz',pos,{sidecar:bad,sideUnit:unit})])
      assert.throws(call,e=>/单位.*冲突/.test(e.message)&&/conflict/i.test(e.english));
    assert.ok(read('in.xyz',bad,{ignore:true}).atoms.every(a=>a.velocity==null));
    assert.deepEqual(read('in.xyz',bad,{ignore:true}).atoms[1].position,[2,0,0]);
    close(read('in.xyz',bad+good,{},2).atoms[0].velocity,[b==='fs'?1:.001,0,0]);
    close(read('in.xyz',pos,{sidecar:good,sideUnit:unit}).atoms[0].velocity,[b==='fs'?1:.001,0,0]);
  }
});
test('MD input rejects ambiguous velocity flags, including a private velocity payload',()=>{
  const source={...frame,velocityUnit:'angstrom/fs',velocityUnitSource:'converted'};
  assert.equal(inputVelocities(source,{},false).velocities.length,3);
  for(const props of [{unreadVelocity:true},{velocityUnitSource:'conflict'}]){
    const bad={...source,...props};
    assert.throws(()=>inputVelocities(bad,{},false),/速度/);
    assert.throws(()=>inputVelocities(source,{payload:{frame:bad}},false),/速度/);
  }
});

test('XYZ companion metadata respects attribute boundaries, including apostrophes and quoted lists',()=>{
  const pos='1\n\nSi 0 0 0\n';
  const pair=header=>read('pos.xyz',pos,{sidecar:'1\n'+header+'\nSi 1 0 0\n',sideUnit:'angstrom/fs'});
  for(const header of [
    "Owner=O'Brien unit=angstrom/ps Label=O'Brien",
    'Owner=old,unit:angstrom/ps,Label=now',
    'Title="ok" velocity units={angstrom/ps}',
    'Velocity: unit=angstrom/ps',
    'Title="Velocity: unit=angstrom/ps"',
    'Title="unit=angstrom/ps" unit=angstrom/fs'
  ])assert.throws(()=>pair(header),e=>/冲突/.test(e.message)&&/unit/.test(e.english));
  for(const header of [
    'Title="ok" Note={old unit=angstrom/ps} unit=angstrom/fs',
    'Title="ok" Note=[old unit=angstrom/ps] unit=angstrom/fs',
    'Title="ok" Note="old \\" unit=angstrom/ps" unit=angstrom/fs',
    'Title="ok" Note=old unit=[angstrom/fs]',
    "Owner=O'Brien unit:angstrom/fs Label=O'Brien"
  ])close(pair(header).atoms[0].velocity,[1,0,0]);
});
test('ExtXYZ velocity-unit evidence agrees across direct and companion import',()=>{
  const pos='1\n\nSi 0 0 0\n';
  const xyz=header=>'1\nProperties=species:S:1:pos:R:3:velocity:R:3 units=angstrom '+header+'\nSi 0 0 0 1 0 0\n';
  for(const load of [s=>read('test.xyz',s),s=>read('pos.xyz',pos,{sidecar:s,sideUnit:'angstrom/fs'})]){
    for(const header of [
      'velocity_units=angstrom/fs velocity_unit=angstrom/ps',
      'velocity_unit=angstrom/ps velocity_units=angstrom/fs',
      'Velocity: velocity_units=angstrom/ps velocity_units=angstrom/fs',
      'Units: velocity_units=angstrom/ps velocity_units=angstrom/fs',
      'velocity_units=angstrom/fs Title="velocity_unit=angstrom/ps"'
    ])assert.throws(()=>load(xyz(header)),/冲突/);
    for(const header of [
      'velocity_units={angstrom/fs} Title="ok"',
      'velocity_units=[angstrom/fs] Title="ok"',
      'velocity_units=angstrom/fs Title="T: [ok"',
      'velocity_units=angstrom/fs Title="T= [ok"',
      'velocity_units=angstrom/fs velocity_unit="Å/fs"',
      'velocity_units=angstrom/fs Note={old velocity_unit=angstrom/ps}'
    ])close(load(xyz(header)).atoms[0].velocity,[1,0,0]);
  }
});

test('a display Title cannot conceal a companion clock or replace the selected XYZ frame',()=>{
  const xyz=(header,x=0)=>'2\n'+header+'\nSi '+x+' 0 0\nSi 2 3 4\n';
  const pair=(pos,sidecar,ordinal=1)=>read('pos.xyz',pos,{sidecar,sideUnit:'angstrom/ps'},ordinal);
  const conflict=e=>/步号|时间/.test(e.message)&&/step|time/i.test(e.english);
  for(const [a,b] of [
    ['Title="base" i=5, time=2.5','Title="vel" i=6, time=3'],
    ['i=5, time=2.5, E=-1 Title="base"','i=5, time=3, E=-1 Title="vel"'],
    ['step=5 time_fs=2.5','step=5 time_fs=3'],
    ['step=5','Title="Atoms. Timestep: 6" step=5'],
    ['i=5, time=2.5','Title="i=5, time=2.5" i=8, time=4'],
    ['step=5','Title="ok" i=5, i=6, step=5'],
    ['step=5','Title="ok" step=5 time=nan']
  ]){
    for(const [p,v] of [[a,b],[b,a]]){
      assert.throws(()=>pair(xyz(p),xyz(v,1)),conflict);
      const frame=read('pos.xyz',xyz(p),{ignore:true,sidecar:xyz(v,1)});
      assert.deepEqual(frame.atoms[0].position,[0,0,0]);
      assert.equal(frame.atoms[0].velocity,undefined);
    }
  }
  assert.throws(()=>pair(xyz('step=5'),xyz('Atoms. Timestep: 6 step=5',1)),conflict);
  close(pair(xyz('step=5'),xyz('Atoms. Timestep: 5 step=5',1)).atoms[0].velocity,[.001,0,0]);
  for(const token of ['5.75','5bad','5e2','']){
    const label='Atoms. Timestep: '+token;
    for(const header of [label,'Title="'+label+'" step=5']){
      assert.throws(()=>pair(xyz('step=5'),xyz(header,1)),conflict);
      assert.throws(()=>read('pos.xyz',xyz(header),{units:'metal',boundary:'fff',
        sidecar:xyz('step=5',1),sideUnit:'angstrom/ps'}),conflict);
    }
  }
  close(pair(xyz('step=5'),xyz('Title="  Atoms. Timestep: +005"',1)).atoms[0].velocity,[.001,0,0]);
  for(const label of ['i=6, time=3','unit=angstrom/fs']){
    const title='Title="'+label+'" title="vel" i=5, time=2.5';
    assert.throws(()=>pair(xyz('i=5, time=2.5'),xyz(title,1)),/conflicting.*title|duplicate/i);
  }
  const p=xyz('i=4, time=2.0')+xyz('Title="frame 5" i=5, time=2.5');
  const v=xyz('Title="vel" i=5, time=2.5D+00 Note="prior i=99, time=99"',7);
  const other=xyz('Title="vel" i=4, time=2',12);
  for(const text of [v+other,other+v])close(pair(p,text,2).atoms[0].velocity,[.007,0,0]);
  assert.throws(()=>pair(p,v+v,2),conflict);
  const schema='Properties=species:S:1:pos:R:3 ';
  close(pair(xyz(schema+'step=5 time_fs=2.5 Title="i=5, time=2.5"'),v).atoms[0].velocity,[.007,0,0]);
  for(const note of ['Note={old i=1, time=0}','Note="old \\" time=0"',"Owner=O'Brien"]){
    close(pair(xyz('i=5, time=2.5'),xyz(note+' i=5, time=2.5',1)).atoms[0].velocity,[.001,0,0]);
  }
});
