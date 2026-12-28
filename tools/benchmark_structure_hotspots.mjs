// Run each case in a separate process, e.g. node --expose-gc tools/benchmark_structure_hotspots.mjs tilted standard 9
// Cases: dump, neighbors, tilted, batch. Use small or standard, then 3..100 measured runs.
// Model case is optional and uses the same checked, local weights as the scientific tests.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {parseLammps} from '../web/structure/md.mjs';
import {findNeighbors} from '../web/structure/visual/coordination.mjs';
import {calculate} from '../web/structure/energy-calculator.mjs';

const [id='dump',sizeText='standard',countText='7']=process.argv.slice(2);
const small=sizeText==='small',rounds=Number(countText);
assert.ok(small||sizeText==='standard');
assert.ok(Number.isInteger(rounds)&&rounds>=3&&rounds<=100);
const lattice=(n,a=2.6)=>{
  const l=n*a;
  return {cell:[[l,0,0],[0,l,0],[0,0,l]],pbc:[true,true,true],pbcKnown:[true,true,true],units:'angstrom',
    atoms:Array.from({length:n**3},(_,i)=>({id:i+1,element:'Si',position:[i%n,Math.floor(i/n)%n,Math.floor(i/n**2)].map(x=>(x+.25)*a)}))};
};

function dump(){
  const n=small?8:16,f=lattice(n),frames=small?8:24,rows=f.atoms.map(({id,position:p})=>[id,1,...p.map(x=>x.toFixed(7)),0,0,0,.001,0,0].join(' '));
  const box='0 '+f.cell[0][0]+'\n';
  const data='ITEM: UNITS\nmetal\n'+Array.from({length:frames},(_,i)=>
    'ITEM: TIMESTEP\n'+i*10+'\nITEM: NUMBER OF ATOMS\n'+rows.length+'\nITEM: BOX BOUNDS pp pp pp\n'+box.repeat(3)+
    'ITEM: ATOMS id type x y z ix iy iz vx vy vz\n'+rows.join('\n')+'\n').join('');
  return {size:{atoms:rows.length,frames,bytes:Buffer.byteLength(data)},run(){
    const trajectory=parseLammps(data,'lammps-dump');
    const last=trajectory.getFrame(trajectory.count-1);
    assert.equal(trajectory.count,frames);assert.equal(last.step,(frames-1)*10);assert.equal(last.atoms.length,rows.length);
    assert.equal(last.atoms.at(-1).velocity[0],.001);
    return last.atoms.at(-1).position[2];
  }};
}
function neighbors(tilted=false){
  const n=small?12:32,f=lattice(n);
  if(tilted) {
    // A shear of 1/4 changes how images are indexed, but leaves the lattice
    // of the periodic point set unchanged for n divisible by four.
    f.cell[1][0]=f.cell[0][0]/4;
  }
  const centers=[0,n-1,n**2-1,n**3-1,Math.floor(n**3/2)];
  return {size:{atoms:f.atoms.length,centers:centers.length},run(){
    let total=0;
    for(const center of centers){
      const shell=findNeighbors(f,center,{minimum:0,maximum:4});
      assert.equal(shell.length,18);total+=shell.reduce((a,b)=>a+b.length,0);
    }
    return total;
  }};
}
function batch(){
  const n=small?3:5,frames=[2.55,2.60,2.65].map(a=>lattice(n,a));
  return {size:{atoms:n**3,structures:frames.length},async run(){
    let total=0;
    for(const f of frames){
      const result=await calculate(f,{model:'nep89'});
      assert.ok(Number.isFinite(result.energy)&&Number.isFinite(result.maxForce));
      assert.equal(result.forces.length,f.atoms.length);
      total+=result.energy;
    }
    return total;
  }};
}
const cases={dump,neighbors,tilted:()=>neighbors(true),batch};
assert.ok(Object.hasOwn(cases,id));
const task=cases[id]();
const before=process.memoryUsage().rss,begin=performance.now(),check=await task.run();
const cold=performance.now()-begin,ms=[];
for(let k=0;k<rounds;k++){
  globalThis.gc?.();
  const start=performance.now(),out=await task.run();ms.push(performance.now()-start);
  assert.equal(out,check);
}
const sorted=ms.slice().sort((a,b)=>a-b),peak=process.resourceUsage().maxRSS;
console.log(JSON.stringify({id,size:task.size,platform:process.platform,node:process.version,gc:!!globalThis.gc,rounds,check,
  coldMs:cold,medianMs:(sorted[Math.floor((rounds-1)/2)]+sorted[Math.floor(rounds/2)])/2,ms,
  initialRssKiB:before/1024,peakRssKiB:peak}));
