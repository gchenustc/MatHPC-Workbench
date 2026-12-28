// node tools/wasm-matrix/neighbor_bench.mjs <compiled neighbor_filter.wasm> [rounds]
// Cubic fixtures only. Include data packing on every call because coordinates are editable.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {findNeighbors} from '../../web/structure/visual/coordination.mjs';
import {imagesWithinSolver, sub, add} from '../../web/structure/periodic-distance.mjs';

const rounds=Number(process.argv[3] ?? 9);
assert.ok(Number.isSafeInteger(rounds) && rounds>=3 && rounds<=100);
const start=performance.now();
const bytes=readFileSync(process.argv[2]);
const {instance:{exports:wasm}}=await WebAssembly.instantiate(bytes);
const xyz=new Float64Array(wasm.memory.buffer,wasm.points(),3*65536);
const kept=new Uint32Array(wasm.memory.buffer,wasm.kept(),65536);
const startupMs=performance.now()-start;
const maximum=4;
function pack(atoms) {
  assert.ok(atoms.length <= kept.length);
  for (let i=0,j=0; i<atoms.length; i++) {
    const p=atoms[i].position;
    xyz[j++]=p[0]; xyz[j++]=p[1]; xyz[j++]=p[2];
  }
}

// Both controls use the same full final enumeration, self-image rule and sorting.
function enumerate(frame,center,filter) {
  const {atoms,cell,pbc}=frame, origin=atoms[center].position;
  const find=imagesWithinSolver(cell,pbc), neighbors=[];
  let work=0;
  const spend=()=>{ if (++work>750000) throw new Error('search limit'); };
  if (filter) pack(atoms);
  const n=filter ? wasm.select(atoms.length,center,cell[0][0],maximum) : atoms.length;
  for (let i=0; i<n; i++) {
    const index=filter ? kept[i] : i, atom=atoms[index];
    find(sub(atom.position,origin),maximum,image=>{
      if (index===center && !image.shift.some(Boolean)) return;
      const position=add(origin,image.delta);
      if (!position.every(Number.isFinite) || neighbors.length>=2000) throw new Error('invalid result');
      neighbors.push({...image,index,element:atom.element,position});
    },spend);
  }
  return neighbors.sort((a,b)=>a.length-b.length || a.index-b.index ||
    a.shift[0]-b.shift[0] || a.shift[1]-b.shift[1] || a.shift[2]-b.shift[2]);
}
const cases={
  unfiltered:(f,c)=>enumerate(f,c,false),
  js:(f,c)=>findNeighbors(f,c,{minimum:0,maximum}),
  rust:(f,c)=>enumerate(f,c,true)
};
function simulate(n,count) {
  const side=n*2.6;
  const frame={cell:[[side,0,0],[0,side,0],[0,0,side]],pbc:[true,true,true],
    atoms:Array.from({length:n**3},(_,i)=>({element:'Si',
      position:[i%n,Math.floor(i/n)%n,Math.floor(i/n**2)].map(x=>(x+.25)*2.6)}))};
  const centers=[0,n-1,n**2-1,n**3-1,Math.floor(n**3/2)].slice(0,count);
  const keys=Object.keys(cases), timings=Object.fromEntries(keys.map(id=>[id,[]]));
  let expected;
  for (let r=0; r<=rounds; r++) {
    for (let k=0; k<keys.length; k++) {
      const id=keys[(r+k)%keys.length];
      const then=performance.now();
      const result=centers.map(c=>cases[id](frame,c));
      timings[id].push(performance.now()-then);
      if (!expected) {
        expected=result;
        assert.ok(result.every(group=>group.length===18));
      } else assert.deepEqual(result,expected);
    }
  }
  const stats={};
  for (const [key,[first,...ms]] of Object.entries(timings)) {
    const sorted=ms.slice().sort((a,b)=>a-b);
    stats[key]={first,median:(sorted[rounds>>1]+sorted[(rounds-1)>>1])/2,ms};
  }
  return {atoms:frame.atoms.length,centers:count,stats};
}
const samples=[simulate(32,1),simulate(32,5),simulate(12,1),simulate(12,5)];
console.log(JSON.stringify({node:process.version,rounds,startupMs,wasmBytes:bytes.length,
  linearMemoryBytes:wasm.memory.buffer.byteLength,samples}));
