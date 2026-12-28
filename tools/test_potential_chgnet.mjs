import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../web/structure/energy-calculator.mjs';
import {chgnetIndex,chgnetLayout} from '../web/structure/potential-chgnet-index.mjs';
import {chgnetKernel} from '../web/structure/potential-chgnet.mjs';
import {verifiedBytes} from '../web/structure/potential-files.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';

const model='chgnet';
const local={skip:!process.env.RDT_MODEL_FIXTURES&&'Set RDT_MODEL_FIXTURES to the directory containing chgnet.model'};
const run=frame=>calculate(frame,{model});

test('CHGNet 0.3.0 has a fixed digest and disjoint, aligned float32 spans',async()=>{
  const {bytes,sha256}=sourceFor(model);
  assert.equal(bytes,4863221);
  assert.equal(sha256,'d14ab7c0f093efe64b60a7bcd540bca10e74fb7f46c86108a079af60524659d1');
  assert.equal(chgnetIndex.sha256,sha256);
  assert.equal(chgnetIndex.bytes,bytes);
  const names=new Set();
  let end=0,total=0;
  for(const [key,start,shape] of [...chgnetLayout].sort((a,b)=>a[1]-b[1])){
    assert.ok(!names.has(key)&&start>=end&&start%4===0,key);
    names.add(key);
    assert.ok(shape.length>0&&shape.every(x=>Number.isInteger(x)&&x>0));
    const n=shape.reduce((a,b)=>a*b);
    end=start+n*4;total+=n;
    assert.ok(end<=bytes,key);
  }
  assert.equal(names.size,136);
  assert.equal(total,412525);
  await assert.rejects(verifiedBytes(model,new Uint8Array(bytes)),{code:'invalid'});
  await assert.rejects(verifiedBytes(model,new Uint8Array(bytes-1)),{code:'invalid'});
});

test('CHGNet rejects isolated sites, asymmetric shells and excessive angle count before projection',()=>{
  const edge={j:1,x:1,y:0,z:0,r:1},reverse={...edge,j:0,x:-1};
  assert.throws(()=>chgnetKernel(null,[1],()=>[]),{english:/neighbor/});
  assert.throws(()=>chgnetKernel(null,[1,1],i=>i?[reverse,reverse]:[edge]),{english:/Unpaired/});
  assert.throws(()=>chgnetKernel(null,[1,1],i=>Array(225).fill(i?reverse:edge)),{english:/angles/});
});

// Generated with tools/check_potential_chgnet.py, chgnet 0.4.2 and
// torch 2.8.0 CPU. Native output units are eV/atom, eV, eV/Å, GPa and μB.
const fixtures=[
  {
    name:'asymmetric SiC',elements:['Si','C'],positions:[[0,0,0],[1.1,1.19,1.09]],
    cell:[[0,2.2,2.2],[2.2,0,2.2],[2.2,2.2,0]],
    mean:-7.50367689,sites:[-6.42160082,-8.58575249],moments:[.00520493,.02027229],
    forces:[[.00947767,.83718270,-.07237892],[-.00947770,-.83718282,.07237898]],
    stress:[[2.639482,-.442998,4.382990],[-.443000,4.125348,.014312],[4.382992,.014317,2.697377]]
  },
  {
    name:'magnetic Fe, opposite self-images',elements:['Fe'],positions:[[0,0,0]],
    cell:[[2.81,.06,0],[0,2.89,0],[0,.03,2.91]],
    mean:-6.69805384,sites:[-6.69805384],moments:[3.06810474],forces:[[0,0,0]],
    stress:[[13.333131,-.227656,-.003727],[-.227656,14.048649,-.086024],[-.003727,-.086024,14.224806]]
  },
  {
    name:'mixed sites Fe-O-Fe',elements:['Fe','O','Fe'],positions:[[0,0,0],[1.9,.3,.2],[1.85,2.18,.3]],
    cell:[[4.9,.1,0],[0,5,.22],[0,.04,5.1]],
    mean:-6.73825216,sites:[-6.33582544,-7.49535561,-6.38357639],moments:[3.21547604,.12632334,3.27780867],
    forces:[[.39625293,-.00721562,.03399282],[-.29762208,.11384902,-.01165164],[-.09863080,-.10663341,-.02234118]],
    stress:[[3.130415,-.581628,.012421],[-.581628,2.241194,.015700],[.012421,.015700,1.309852]]
  },
  {
    name:'CO pair without angles',elements:['C','O'],positions:[[.3,0,0],[1.46,0,0]],
    cell:[[9,0,0],[.2,9,0],[0,0,9]],
    mean:-7.48255777,sites:[-7.15074253,-7.81437302],moments:[.01402297,.00939471],
    forces:[[1.37799573,0,0],[-1.37799573,0,0]],stress:[[.351309,0,0],[0,0,0],[0,0,0]]
  },
  {
    name:'triclinic Cu',elements:['Cu'],positions:[[.1,0,0]],
    cell:[[0,1.8,1.79],[1.77,0,1.82],[1.74,1.82,0]],
    mean:-4.07605457,sites:[-4.07605457],moments:[.03575017],forces:[[0,0,0]],
    stress:[[-5.655407,-.151457,1.085755],[-.151457,-4.760867,-.874207],[1.085753,-.874209,-4.930788]]
  }
];

function geometry({cell,elements,positions}){
  const atoms=elements.map((element,i)=>({element,position:positions[i]}));
  return {units:'angstrom',cell,atoms,pbc:[true,true,true]};
}
function close(value,expected,tol){
  if(Array.isArray(expected)){
    assert.equal(value.length,expected.length);
    expected.forEach((x,i)=>close(value[i],x,tol));
  }else assert.ok(Number.isFinite(value)&&Math.abs(value-expected)<tol,value+' differs from '+expected);
}

for(const fixture of fixtures)test('CHGNet CPU reference on '+fixture.name,local,async()=>{
  const result=await run(geometry(fixture));
  close(result.meanEnergy,fixture.mean,1e-5);
  close(result.energy,fixture.mean*fixture.elements.length,3e-5);
  close(result.energies,fixture.sites,1e-5);
  close(result.forces,fixture.forces,6e-5);
  close(result.magmoms,fixture.moments,1e-5);
  close(result.stress.map(row=>row.map(x=>x*160.21766208)),fixture.stress,6e-4);
  close(result.pressure,-fixture.stress.reduce((s,row,i)=>s+row[i],0)/3,6e-4);
  close(result.netForce,[0,0,0],1e-10);
});

test('CHGNet force and shear stress follow the total-energy derivative',local,async()=>{
  const frame=geometry(fixtures[0]),result=await run(frame);
  async function diff(change,h){
    const plus=structuredClone(frame),minus=structuredClone(frame);
    change(plus,h);change(minus,-h);
    return ((await run(plus)).energy-(await run(minus)).energy)/(2*h);
  }
  for(let k=0;k<3;k++){
    const force=-await diff((f,d)=>{f.atoms[0].position[k]+=d;},.002);
    close(force,result.forces[0][k],.002);
    for(let j=k;j<3;j++){
      const ds=await diff((f,d)=>{
        for(const row of [...f.cell,...f.atoms.map(a=>a.position)])row[j]+=row[k]*d;
      },.001);
      close(ds/result.volume,result.stress[k][j],.00012);
    }
  }
});

test('CHGNet replayed message tiles preserve energy, gradients and moment magnitudes',local,async()=>{
  // 3 × 3 × 3 cells exercise both the directed bond and ordered angle tiles.
  for(const index of [0,4]){
    const frame=geometry(fixtures[index]),small=await run(frame),atoms=[];
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)for(const atom of frame.atoms){
      const position=atom.position.map((x,d)=>x+i*frame.cell[0][d]+j*frame.cell[1][d]+k*frame.cell[2][d]);
      atoms.push({element:atom.element,position});
    }
    const large=await run({...frame,atoms,cell:frame.cell.map(row=>row.map(x=>3*x))});
    close(large.meanEnergy,small.meanEnergy,1e-5);
    close(large.stress,small.stress,1e-6);
    atoms.forEach((_,i)=>{
      const site=i%frame.atoms.length;
      close(large.magmoms[i],small.magmoms[site],1e-5);
      close(large.forces[i],small.forces[site],2e-5);
    });
  }
});

test('dedicated site-moment task only accepts a compatible version',async()=>{
  const {readTask}=await import('../web/structure/potential-tasks.mjs');
  const {checkFrame}=await import('../web/structure/potential-check.mjs');
  const f=checkFrame('chgnet');
  assert.deepEqual(readTask({task:'magnetic',model},f),{mode:'magnetic',model});
  assert.throws(()=>readTask({task:'magnetic',model:'nep89'},f),{english:/CHGNet/});
  const {runPotentialTask}=await import('../web/structure/potential-engine.mjs');
  await assert.rejects(runPotentialTask(f,{mode:'magnetic',model:'nep89'}),{english:/CHGNet/});
});

test('site moment magnitudes follow frame + atom through the result archive, XYZ and DAT',local,async()=>{
  const {readTask}=await import('../web/structure/potential-tasks.mjs');
  const {checkFrame,checkPotential}=await import('../web/structure/potential-check.mjs');
  const {runPotentialTask}=await import('../web/structure/potential-engine.mjs');
  const {energyXyz,energyTable}=await import('../web/structure/energy-calculator.mjs');
  const {resultArchive,openResult,resultFromRun,resultPrediction,resultDat}=await import('../web/structure/potential-results.mjs');
  const f=checkFrame('chgnet');
  assert.equal((await checkPotential('chgnet')).sha256,chgnetIndex.sha256);
  const task=readTask({task:'magnetic',model},f);
  const run=await runPotentialTask(f,task);
  const p=resultFromRun(run,f);
  const reopened=await openResult(await resultArchive(p));
  const prediction=resultPrediction(reopened,0);
  assert.deepEqual(prediction.magmoms,run.series[0][0].magmoms);
  assert.equal(reopened.settings.mode,'magnetic');
  assert.deepEqual(reopened.tables.magnetic_sites.rows,prediction.magmoms.map((x,k)=>[0,k+1,x]));
  assert.match(resultDat(reopened.tables.magnetic_sites),/^# frame\tatom\tmoment_abs_muB/);
  assert.match(energyXyz(prediction),/moment_abs_muB:R:1/);
  assert.match(energyTable(prediction),/moment_abs_muB\t/);
  for(const modify of [r=>r[1][2]=-1,r=>r[0][1]=2,r=>r.pop()]){
    const broken=structuredClone(p);
    modify(broken.tables.magnetic_sites.rows);
    await assert.rejects(async()=>resultArchive(broken),/不完整|不一致/);
  }
});
