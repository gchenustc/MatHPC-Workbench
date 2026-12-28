// Local NEP89 integration tests. Structures are constructed from lattice
// parameters and standard bases, not recovered private inputs. Short tests
// exercise methods and representations, not physical convergence.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate,calculatorFrame} from '../web/structure/energy-calculator.mjs';
import {coordinate} from '../web/structure/potential-bias-cv.mjs';
import {bias,emptyHistory,deposit} from '../web/structure/potential-bias-history.mjs';
import {settings,run} from '../web/structure/potential-bias.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
const model='nep89',skip=!process.env.RDT_MODEL_FIXTURES;
const fcc=[[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]];
function crystal(a,sites,repeat=1){
  const atoms=[],L=a*repeat;
  for(let i=0;i<repeat;i++)for(let j=0;j<repeat;j++)for(let k=0;k<repeat;k++){
    for(const [element,q] of sites)atoms.push({element,position:[i,j,k].map((m,n)=>(q[n]+m)*a)});
  }
  return calculatorFrame({units:'angstrom',pbc:[true,true,true],cell:[[L,0,0],[0,L,0],[0,0,L]],atoms});
}
const au=crystal(4.078,fcc.map(q=>['Au',q]),2);
au.atoms.splice(1,1);
const hop=4.078/Math.sqrt(2),u=[Math.SQRT1_2,Math.SQRT1_2,0];
function shifted(x){
  const f=structuredClone(au);
  f.atoms[0].position=u.map(z=>x*z);
  return f;
}
const b1=crystal(5.64,[...fcc.map(q=>['Na',q]),...fcc.map(q=>['Cl',[(q[0]+.5)%1,q[1],q[2]]])]);
const b2=crystal(3.28,[['Na',[0,0,0]],['Cl',[.5,.5,.5]]]);
const silicon=crystal(5.431,[...fcc,...fcc.map(p=>p.map(x=>x+.25))].map(q=>['Si',q]));
const al=crystal(4.049,fcc.map(q=>['Al',q]));
const na=crystal(4.23,[['Na',[0,0,0]],['Na',[.5,.5,.5]]]);
const cluster=calculatorFrame({units:'angstrom',atoms:silicon.atoms.slice(0,5)});
const near=(v,x,t=1e-8)=>assert.ok(Math.abs(v-x)<t,v+' vs '+x);
async function packet(f,v,p){
  const s=settings(f,{model,...v},{packet:p});
  const raw=await run(f,s);
  const archived=resultFromRun(raw,f);
  const restored=await openResult(await resultArchive(archived));
  assert.deepEqual(restored.tables,JSON.parse(JSON.stringify(archived.tables)));
  return restored;
}
test('B1/B2 NaCl coordination 6/8 with periodic heteroatom images and primitive-cell permutation',()=>{
  const cv={inner:2.9,outer:3.4,central:'Na',neighbor:'Cl',kind:'coordination'};
  near(coordinate(b1,cv).value,6);near(coordinate(b2,cv).value,8);
  const g=structuredClone(b2);g.atoms.reverse();g.atoms[0].position[0]+=3.28;
  near(coordinate(g,cv).value,8);
});
test('NEP89 31-site Au vacancy analytic energy/force and biased nine-window calculations',{skip},async()=>{
  assert.equal(au.atoms.length,31);
  const opt={model,task:'biasMeta',cv:'projection',direction:'1 1 0',pace:2,sigma:.15,height:.02,steps:8};
  const s=settings(au,opt),h=emptyHistory();
  for(const x of [.23,.49,.8,1.24])deposit(h,s,[x],bias(shifted(x),s,h).energy,h.kernels.length+1);
  async function at(x){
    const f=shifted(x),r=await calculate(f,{model}),v=bias(f,s,h);
    return {net:u.reduce((z,y,k)=>z+y*(r.forces[0][k]+v.forces[0][k]),0),total:r.energy+v.energy,e:r.energy};
  }
  const delta=(await at(hop)).e-(await at(0)).e;
  near(delta,0,1e-7);
  let worst=0;
  for(const x of [.37,1.2,1.8]){
    const dh=1e-5;
    const diff=((await at(x-dh)).total-(await at(x+dh)).total)/(2*dh);
    worst=Math.max(worst,Math.abs(diff-(await at(x)).net));
  }
  assert.ok(worst<1e-5);
  const full=await packet(au,opt);
  const part=await packet(au,{...opt,steps:4});
  const end=await packet(part.rows.at(-1).frame,{task:'biasResume',steps:4},part);
  assert.deepEqual(end.rows.at(-1).frame,full.rows.at(-1).frame);
  assert.deepEqual(end.tables.hills,full.tables.hills);
  for(const [method,seed,reverse] of [['wt',21,true],['meta',4,false],['opes',5,false],['explore',6,true]]){
    const q=await packet(reverse?shifted(hop):au,{...opt,task:['meta','wt'].includes(method)?'biasMeta':'biasOpes',
      method,seed,direction:reverse?'-1 -1 0':'1 1 0',steps:4});
    assert.equal((q.tables.hills??q.tables.opes_kernels).rows.length,2);
    assert.ok(q.rows[0].warnings.includes('biasShort'));
  }
  const band=Array.from({length:9},(_,j)=>shifted(j*hop/8));
  const images=[];
  for(const f of band)images.push(await calculate(f,{model}));
  const path=resultFromRun({settings:{model,mode:'diffusion'},series:[images],tables:{},
    summaries:[{points:images.map((_,step)=>({step,image:step}))}]},au);
  const q=await packet(band[8],{task:'biasBand',method:'mbar',steps:3,width:.3,repeats:0},path);
  assert.equal(q.segments.length,9);assert.equal(q.tables.bias_overlap.rows.length,36);
  assert.ok(q.rows[0].warnings.includes('biasDisconnected'));
  assert.ok(q.tables.bias_pmf.rows.every(r=>r[4]===null));
  console.log('Au vacancy',JSON.stringify({delta,worst,windows:q.segments.length,rng:full.tables.bias_checkpoint.rows[0][2]}));
});
test('NEP89 two-dimensional NaCl under MC pressure includes separate bias stress and no fabricated FES',{skip},async()=>{
  const args={task:'biasMeta',dim:'two',cv:'coordination',cv2:'volume',central:'Na',neighbor:'Cl',
    inner:2.5,outer:3.4,steps:7,pace:2,ensemble:'npt',pressureGPa:5,volumePercent:.2,interval:1,seed:42};
  const p=await packet(b1,args);
  const first=await packet(b1,{...args,steps:3});
  const q=await packet(first.rows.at(-1).frame,{task:'biasResume',steps:4},first);
  assert.deepEqual(p.rows.at(-1).frame,q.rows.at(-1).frame);
  assert.ok(p.tables.bias_stress.rows.some(a=>Math.abs(a.at(-1))>1e-7));
  assert.ok(p.tables.bias_surface.rows.some(a=>a[0]===null&&a.at(-1)===null));
  const r=await calculate(p.rows.at(-1).frame,{model});
  near(r.pressure,p.rows.at(-1).pressure);near(r.energy,p.rows.at(-1).energy);
  assert.deepEqual(r.forces,p.rows.at(-1).forces);
  const paired=await packet(b1,{...args,task:'biasUmbrella',windows1:2,windows2:2,
    first:4,last:6,first2:22,last2:23,spring:.2,spring2:.3,repeats:0,steps:4});
  assert.equal(paired.tables.bias_windows.rows.length,4);
  assert.ok(paired.tables.bias_stress.rows.some(x=>x.at(-1)!==0));
  const train=await packet(b1,{task:'biasTrajectories',steps:10});
  const replay=await packet(train.rows.at(-1).frame,{task:'biasLearn',lag:2,
    central:'Na',neighbor:'Cl',inner:2.5,outer:3.4},train);
  assert.equal(replay.tables.bias_replay.rows.length,22);
  const rock=structuredClone(b1);
  const cube=structuredClone(b1);
  cube.cell=[[6.56,0,0],[0,6.56,0],[0,0,3.28]];
  for(const [i,a] of cube.atoms.entries()){
    const z=a.element==='Cl'?.5:0;
    a.position=[(i%2+z)*3.28,(Math.floor(i%4/2)+z)*3.28,z*3.28];
  }
  const ends=[await calculate(rock,{model}),await calculate(cube,{model})];
  const endpoints=resultFromRun({settings:{model,mode:'batch'},series:[ends],tables:{},
    summaries:[{points:[{step:0},{step:1}]}]},rock);
  const phase=await packet(cube,{task:'biasReference',inner:2.9,outer:3.4,
    central:'Na',neighbor:'Cl',steps:4,pace:2},endpoints);
  const [,,,simB1,simB2]=phase.tables.bias_samples.rows[0];
  near(simB2,1);assert.ok(simB1<.5);
  console.log('B2 NaCl reference similarities',JSON.stringify({simB1,simB2}));
  console.log('NaCl',JSON.stringify({accepted:p.rows.filter(a=>a.volumeMove===1).length,biasP:p.tables.bias_stress.rows.at(-1).at(-1),physicalP:r.pressure}));
});
test('NEP89 Si cluster replica exchange and separate crystal training, holdout and feedback',{skip},async()=>{
  const rex=await packet(cluster,{task:'biasExchange',steps:10,temperature:300,hot:350,replicas:3,exchange:1});
  assert.equal(rex.tables.bias_swaps.rows.length,10);
  assert.ok(rex.tables.bias_trips.rows.every(a=>a[1]>0));
  const p=await packet(silicon,{task:'biasTrajectories',steps:16});
  const replay=await packet(p.rows.at(-1).frame,{task:'biasLearn',lag:2,inner:2,outer:3.2},p);
  assert.equal(replay.tables.bias_replay.rows.length,34);
  const f=replay.rows.at(-1).frame;
  for(const learned of ['tica','entropy']){
    const q=await packet(f,{task:'biasLearned',learned,steps:4,pace:2,height:.0001,sigma:1},replay);
    assert.equal(q.tables.hills.rows.length,2);
  }
  console.log('Si',JSON.stringify({trips:rex.tables.bias_trips.rows,validation:replay.tables.bias_validation.rows}));
});
test('NEP89 fcc Al and bcc Na expanded ensembles, unsupported states left empty',{skip},async()=>{
  for(const f of [al,na]){
    const p=await packet(f,{task:'biasExpanded',temperature:300,hot:350,highP:.1,steps:12,pilot:6,exchange:1,interval:2,replicas:2});
    assert.equal(p.tables.bias_grid.rows.length,4);
    assert.ok(p.tables.bias_grid.rows.every(a=>!a[6]&&a.at(-1)===null));
    console.log(f.atoms[0].element,JSON.stringify({moves:p.tables.bias_moves.rows.length,pilot:p.tables.bias_pilot_fit.rows}));
  }
});
