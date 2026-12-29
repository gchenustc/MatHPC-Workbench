import test from 'node:test';
import assert from 'node:assert/strict';
import {supercellFrames,supercellPlan} from '../web/structure/potential-supercell.mjs';

const cell=[[2,0,0],[1,3,0],[-.5,.75,4]];
const origin=[5,-7,11];
function frame({count=2,pbc=[true,true,true],velocities=false,movable=false,step=0}={}){
  return {cell:cell.map(row=>[...row]),origin:[...origin],pbc:[...pbc],pbcKnown:[true,true,true],units:'angstrom',step,
    atoms:Array.from({length:count},(_,i)=>({id:i+1,element:'Si',position:[...origin.map((x,k)=>x+[.25,.5,.75][k])],
      ...(velocities&&{velocity:[i+1,i+2,i+3]}),...(movable&&{movable:[i%2===0,false,true]})}))};
}

test('plan reports independent axes and unchanged plans reuse the input frame',()=>{
  const source=frame(),plan=supercellPlan([source],[2,1,3]);
  assert.deepEqual(plan,{axes:[true,true,true],counts:[12],copies:6,changed:true});
  const same=supercellFrames([source],[1,1,1]);
  assert.equal(same[0],source);
  assert.deepEqual(supercellPlan([source],[1,1,1]),{axes:[true,true,true],counts:[2],copies:1,changed:false});
});

test('diagonal repeats translate by skew lattice vectors and preserve origin, IDs, velocities and movable flags',()=>{
  const source=frame({velocities:true,movable:true}),[expanded]=supercellFrames([source],[2,2,1]);
  assert.deepEqual(expanded.cell,[[4,0,0],[2,6,0],[-.5,.75,4]]);
  assert.deepEqual(expanded.origin,origin);
  assert.equal(expanded.atoms.length,8);
  assert.equal(new Set(expanded.atoms.map(atom=>atom.id)).size,8);
  const byId=new Map(expanded.atoms.map(atom=>[atom.id,atom]));
  for(const atom of source.atoms){
    const original=byId.get(atom.id);assert.deepEqual(original.position,atom.position);
    assert.deepEqual(original.velocity,atom.velocity);assert.deepEqual(original.movable,atom.movable);
    const b=byId.get(atom.id+source.atoms.length),a=byId.get(atom.id+2*source.atoms.length),ab=byId.get(atom.id+3*source.atoms.length);
    assert.deepEqual(a.position,atom.position.map((x,i)=>x+cell[0][i]));
    assert.deepEqual(b.position,atom.position.map((x,i)=>x+cell[1][i]));
    assert.deepEqual(ab.position,atom.position.map((x,i)=>x+cell[0][i]+cell[1][i]));
    for(const copy of [a,b,ab]){assert.deepEqual(copy.velocity,atom.velocity);assert.deepEqual(copy.movable,atom.movable);}
  }
});

test('nonperiodic axes cannot be repeated',()=>{
  const source=frame({pbc:[true,false,true]});
  assert.deepEqual(supercellPlan([frame(),source],[2,1,1]).axes,[true,false,true]);
  assert.throws(()=>supercellPlan([source],[1,2,1]),/periodic|周期/i);
  assert.throws(()=>supercellFrames([source],[1,2,1]),/periodic|周期/i);
});

test('each input frame is capped at 10000 atoms and repeats must be bounded positive integers',()=>{
  const source=frame({count:10000});
  assert.equal(supercellPlan([source],[1,1,1]).copies,1);
  assert.throws(()=>supercellPlan([source],[2,1,1]),/10,000/);
  for(const repeats of [[1.5,1,1],[0,1,1],[-1,1,1],[NaN,1,1],[Infinity,1,1],[Number.MAX_SAFE_INTEGER,1,1]])
    assert.throws(()=>supercellPlan([frame()],repeats));
});

test('all frames receive the same plan without mutating the original frames',()=>{
  const first=frame({step:5,velocities:true,movable:true}),second=frame({step:10,velocities:true,movable:true});
  const before=structuredClone([first,second]);
  const expanded=supercellFrames([first,second],[1,2,1]);
  assert.equal(expanded.length,2);assert.ok(expanded.every(item=>item.atoms.length===4));
  assert.deepEqual(expanded.map(item=>item.step),[5,10]);
  assert.deepEqual([first,second],before);
});

test('implicit IDs and velocity vectors stay independent after tiling',()=>{
  const source=frame({velocities:true});
  for(const atom of source.atoms)delete atom.id;
  const [expanded]=supercellFrames([source],[2,1,1]);
  assert.deepEqual(expanded.atoms.map(a=>a.id),[1,2,3,4]);
  expanded.atoms[2].velocity[0]=17;
  assert.equal(source.atoms[0].velocity[0],1);
  assert.equal(expanded.atoms[0].velocity[0],1);
  source.pbcKnown[0]=false;
  assert.throws(()=>supercellFrames([source],[2,1,1]),/周期/);
});

test('an unconfirmed LAMMPS periodic direction does not become a supported repeat axis',()=>{
  const source=frame();source.lammps={};delete source.pbcKnown;
  assert.deepEqual(supercellPlan([source],[1,1,1]).axes,[false,false,false]);
  assert.throws(()=>supercellPlan([source],[1,1,2]),/c 轴/);
  source.pbcKnown=[true,false,true];
  assert.throws(()=>supercellPlan([frame(),source],[1,2,1]),/b 轴/);
});

test('every structure is checked before any input is expanded',()=>{
  const a=frame(),b=frame({count:5001});
  assert.throws(()=>supercellFrames([a,b],[2,1,1]),/10,000/);
  assert.throws(()=>supercellPlan([a],new Array(3)),/正整数/);
  assert.equal(a.atoms.length,2);
});

test('stored image flags retain the original position across a larger periodic box',()=>{
  const source=frame({count:1});
  const pos=source.atoms[0].position.slice(),a=source.cell[0];
  source.atoms[0].imageFlags=[3,0,0];
  source.atoms[0].unwrappedPosition=pos.map((x,i)=>x+3*a[i]);
  const [next]=supercellFrames([source],[2,1,1]);
  assert.deepEqual(next.atoms[0].unwrappedPosition,source.atoms[0].unwrappedPosition);
  assert.deepEqual(next.atoms[0].imageFlags,[1,0,0]);
  assert.deepEqual(next.atoms[1].imageFlags,[2,0,0]);
  assert.deepEqual(next.atoms[1].unwrappedPosition,pos.map((x,i)=>x+4*a[i]));
});
