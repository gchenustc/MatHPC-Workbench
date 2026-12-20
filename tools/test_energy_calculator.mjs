// Synthetic references. NEP89 20250409 via Calorine 4.1 CPUNEP, and the
// original MatterSim v1.0.0 1M checkpoint with torch.float64/autograd.
// No model servers, optional tools, user structures or real input libraries.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculate,calculatorFrame,energyDifference,energyXyz,energyTable,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {runCalculator,describeSeries,presets,settings,sampling,saveSettings,readSettings,scanTable,pointTable,
  calculatorElements,volumeFrame,compareForces,checkWorkload} from '../web/structure/energy-plan.mjs';
import {parseXyz} from '../web/structure/md.mjs';

const cases=JSON.parse(readFileSync(new URL('energy-reference.json',import.meta.url)));
function make(name='alloy'){
  const f=cases[name];
  return {units:'angstrom',pbc:[...f.pbc],cell:structuredClone(f.cell),
    atoms:f.symbols.map((element,i)=>({element,position:f.xyz[i].slice(),id:i+1}))};
}
function near(x,y,tolerance=2e-9){
  if(Array.isArray(y)){
    assert.equal(x.length,y.length);
    y.forEach((v,i)=>near(x[i],v,tolerance));
  }else assert.ok(Math.abs(x-y)<=tolerance, x+' vs '+y);
}
const mapPosition=(f,fn)=>({...f,cell:f.cell.map(fn),atoms:f.atoms.map(a=>({...a,position:fn(a.position)}))});
for(const model of ['nep89','mattersim']){
  const evalAt=f=>calculate(f,{model});
  test(model+' energy, site decomposition, vector forces and tensile stress against independent kernels',async()=>{
    for(const [name,f] of Object.entries(cases)){
      const src=make(name),snapshot=structuredClone(src),r=await evalAt(src);
      assert.deepEqual(src,snapshot);
      for(const [key,expected] of Object.entries(f[model]))near(r[key],expected);
      near(r.netForce,[0,0,0]);
      near(r.energies.reduce((s,n)=>s+n,0),r.energy);
      if(!f.pbc.every(Boolean)){
        assert.equal(r.stress,null);assert.equal(r.pressure,null);assert.equal(r.volume,null);
        assert.ok(r.warnings.includes('nonbulk'));
      }
    }
  });
  test(model+' finite differences: atomic displacement, axial strain, shear and compression',async()=>{
    const f=make(),base=await evalAt(f);
    const h=2e-6;
    async function derivative(move){
      const [a,b]=await Promise.all([evalAt(move(h)),evalAt(move(-h))]);
      return (a.energy-b.energy)/(2*h);
    }
    for(const k of [0,1,2]){
      const gradient=await derivative(dx=>{
        const g=structuredClone(f);g.atoms[2].position[k]+=dx;return g;
      });
      near(-gradient,base.forces[2][k],2e-6);
    }
    for(const [i,j] of [[0,0],[1,2],[2,0]]){
      const d=await derivative(dx=>mapPosition(f,v=>v.map((x,k)=>x+(k===i?v[j]*dx:0))));
      near(d/base.volume,base.stress[i][j],1e-6);
    }
    const dEdV=await derivative(dx=>volumeFrame(calculatorFrame(f),100*(1+dx)))/base.volume;
    near(-dEdV*pressureFactor,base.pressure,1e-5);
  });
  test(model+' energy invariant, forces equivariant under rigid rotation, atom reorder and lattice shift',async()=>{
    const f=make(),r=await evalAt(f);
    const rotate=([x,y,z])=>[.8*x-.6*y,.6*x+.8*y,z];
    const turned=mapPosition(f,rotate);
    turned.atoms[1].position=turned.atoms[1].position.map((x,i)=>x-turned.cell[0][i]+2*turned.cell[2][i]);
    turned.atoms.reverse();
    const q=await evalAt(turned);
    near(q.energy,r.energy);near(q.forces,r.forces.map(rotate).reverse());near(q.pressure,r.pressure);
    assert.throws(()=>compareForces(r,q));
  });
  test(model+' bulk supercell and its one-site primitive cell yield identical intensive predictions',async()=>{
    const cell=make('copper'),a=await evalAt(cell);
    cell.atoms.push({position:cell.cell[0].slice(),element:'Cu',id:2});
    cell.cell[0]=cell.cell[0].map(x=>2*x);
    const b=await evalAt(cell);
    near(a.energy*2,b.energy);near(a.pressure,b.pressure);near(a.stress,b.stress);
    near(b.forces,[[0,0,0],[0,0,0]]);
  });
}

test('a usable zero-configuration preset, six built-in settings, round trip without credentials or structure',async()=>{
  assert.equal(calculatorElements.split(' ').length,89);
  assert.equal(new Set(calculatorElements.split(' ')).size,89);
  assert.equal(Object.keys(presets).length,6);
  for(const p of Object.values(presets)){
    const pbc=[true,true,true];
    const text=saveSettings({...p,path:'private',token:123},pbc);
    assert.deepEqual(readSettings(text),{...p,pbc});assert.doesNotMatch(text,/private|token/);
  }
  const f=make('water');delete f.cell;
  const result=await runCalculator(f,presets.quick);
  near(result.series[0][0].energy,cases.water.nep89.energy);
  assert.deepEqual(sampling(presets.pressure),[60,65,70,75,80,85,90,95,100]);
  assert.deepEqual(sampling(presets.extreme),Array.from({length:13},(_,i)=>40+5*i));
  const cfg=saveSettings(presets.compare,f.pbc);
  for(const bad of ['','{',cfg+' '.repeat(16384),cfg.replace('both','file'),cfg.replace('false','0'),
    cfg.replace('{','{"path":"X",'),cfg.replace('MatHPC-Energy-1','x')])assert.throws(()=>readSettings(bad));
  for(const invalid of [{model:'constructor'},{externalGPa:NaN},{steps:12.5},{steps:32},
    {maxPercent:60},{maxPercent:60.00000000000001},{minPercent:9},{externalGPa:1001},{mode:'remote'}])
    assert.throws(()=>settings({...presets.pressure,...invalid}));
  assert.throws(()=>checkWorkload(10000,{...presets.extreme,model:'both'}));
});

test('geometric validation rejects unresolved types, missing units or ambiguous boundary evidence before evaluating',async()=>{
  const f=make();
  const src=calculatorFrame({...f,path:'/private',history:'test',atoms:f.atoms.map(a=>({...a,velocity:[1,2,3]}))});
  assert.doesNotMatch(JSON.stringify(src),/private|history|velocity/);
  for(const b of [{pbc:null},{pbcKnown:[true,true,false]},{lammps:true},{cell:null},{units:'bohr'},
    {atoms:[]},{cell:[[1,0,0],[0,1,0],[0,0,0]]},{origin:[NaN,1,2]}])
    assert.throws(()=>calculatorFrame({...f,...b}));
  for(const atom of [{element:'X1'},{element:'Po'},{id:2},{id:-1},{id:'9.5'},{position:[1,NaN,2]},
    {occupancy:.5},{ghost:true},{mixed:true}]){
    assert.throws(()=>calculatorFrame({...f,atoms:[{...f.atoms[0],...atom},...f.atoms.slice(1)]}));
  }
  const axes=[true,false,false];
  assert.deepEqual(calculatorFrame({...f,pbcKnown:[false,true,false]},axes).pbc,axes);
  await assert.rejects(runCalculator(make('slab'),presets.pressure));
  await assert.rejects(runCalculator(make('water'),{...presets.quick,externalGPa:1}));
  const pair=make('heavy');pair.atoms[1].position=pair.atoms[0].position;
  await assert.rejects(calculate(pair));
  pair.atoms[1].position=[.01,0,0];pair.atoms[0].position=[0,0,0];
  await assert.rejects(calculate(pair));
  assert.ok((await calculate(make('isolated'))).warnings.includes('isolated'));
  await assert.rejects(calculate(f,{model:'toString'}));
});

test('enthalpy is external P times V plus E, while computed pressure is the negative stress trace',async()=>{
  const f=make('salt'),origin=[1,2,3];
  for(const a of f.atoms)a.position=a.position.map((x,i)=>x+origin[i]);
  f.origin=origin;
  const snapshot=structuredClone(f),updates=[];
  const run=await runCalculator(f,{...presets.pressure,model:'both',steps:3},{progress:p=>updates.push(p.fraction)});
  assert.deepEqual(f,snapshot);
  assert.deepEqual(run.samples,[60,80,100]);assert.equal(run.comparisons.length,3);
  assert.equal(updates.at(-1),1);assert.ok(updates.every((x,i)=>!i||x>=updates[i-1]));
  for(const [m,list] of run.series.entries()){
    for(const [i,p] of list.entries()){
      near(p.frame.atoms[0].position,origin);
      near(p.volume,list.at(-1).volume*run.samples[i]/100);
      near(run.summaries[m].points[i].enthalpy,p.energy+100*p.volume/160.2176634);
      near(p.pressure,-pressureFactor*p.stress.reduce((s,v,k)=>s+v[k],0)/3);
      near(energyDifference(p,list[2]),p.energy-list[2].energy);
    }
    const s=run.summaries[m];near(s.points[s.best].enthalpy,Math.min(...s.points.map(p=>p.enthalpy)));
  }
  const [a,b]=run.series;
  assert.equal(energyDifference(a[0],b[0]),null);
  assert.equal(energyDifference(a[0],{...a[0],composition:'KCl'}),null);
  assert.equal(energyDifference(a[0],{...a[0],pbc:[false,true,true]}),null);
  near(run.comparisons[0].pressure,Math.abs(a[0].pressure-b[0].pressure));
  assert.match(pointTable(run,1,0,b[2]),/delta_energy_eV/);
  assert.doesNotMatch(pointTable(run,1,0,a[2]),/delta_energy_eV/);
  const text=scanTable(run);
  assert.equal(text.split('\n').filter(x=>x.startsWith('difference\t')).length,3);
  assert.match(text,/static_pressure compression_positive/);
  const point=await calculate(make('Fe-v0.5'),{model:'mattersim'});
  assert.ok(point.pressure>600&&point.pressure<610);
});

test('prediction table and ExtXYZ retain the geometry, IDs, raw forces and model tag',async()=>{
  const f=make('alloy'),r=await calculate(f),xyz=energyXyz(r);
  assert.match(xyz,/energies:R:1/);assert.match(xyz,/stress="/);
  const parsed=parseXyz(xyz).getFrame(0);
  near(parsed.cell,f.cell);assert.deepEqual(parsed.pbc,f.pbc);
  for(const [i,a] of parsed.atoms.entries()){
    assert.equal(a.element,f.atoms[i].element);assert.equal(a.id,f.atoms[i].id);
    near(a.position,f.atoms[i].position);near(a.force,r.forces[i]);
  }
  f.atoms[1].id='9223372036854775806';
  const big=await calculate(f);
  assert.match(energyTable(big),/9223372036854775806/);assert.match(energyXyz(big),/source_id:S:1/);
  assert.match(energyXyz(big),/9223372036854775806\n/);
  const open=await calculate(f,{boundary:'open'});
  assert.doesNotMatch(energyXyz(open),/stress=/);
});

test('pressure review ignores rounding and does not change the original warnings',()=>{
  const a=[200,200+1e-8,230,120].map((pressure,i)=>({pressure,percent:40+5*i,volume:8+i,energy:-i,warnings:['trial']}));
  const snap=structuredClone(a),s=describeSeries(a,210);
  assert.deepEqual(s.rises,[{left:1,right:2,gain:230-a[1].pressure}]);
  assert.deepEqual(s.points.map(x=>x.warnings.includes('pressure_rise')),[false,true,true,false]);
  assert.deepEqual(a,snap);
  assert.deepEqual(describeSeries(a.slice(0,1),0).rises,[]);
  const adjacent=describeSeries(a.map((x,i)=>({...x,pressure:100+i})),0);
  assert.equal(adjacent.rises.length,3);
  assert.deepEqual(adjacent.points[1].warnings,['trial','pressure_rise']);
});

test('compressed Si keeps the anomalous endpoints and peak cross-model gap in exported results',async()=>{
  const pos=[[0,0,0],[.25,.25,.25],[0,.5,.5],[.25,.75,.75],[.5,0,.5],[.75,.25,.75],[.5,.5,0],[.75,.75,.25]];
  const f={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
    atoms:pos.map((r,i)=>({id:i+1,element:'Si',position:r.map(x=>5.43*x)}))};
  f.atoms[1].position[1]+=.22;
  const run=await runCalculator(f,{...presets.extreme,model:'both',maxPercent:50,steps:3});
  assert.deepEqual(run.summaries.map(s=>s.rises.map(({left,right})=>[left,right])),[[[0,1]],[]]);
  assert.equal(run.maxGap,0);
  assert.ok(run.comparisons[0].pressure>290);
  assert.match(scanTable(run),/# pressure_rise .+ V_over_V0_percent 40 45 increase_GPa /);
  assert.match(scanTable(run),/# largest_abs_dP_GPa .+ V_over_V0_percent 40\n/);
  for(const end of [0,1])assert.match(pointTable(run,0,end),/# pressure_rise /);
  assert.doesNotMatch(pointTable(run,1,0),/# pressure_rise /);
  assert.doesNotMatch(pointTable(run,0,2),/# pressure_rise /);
  const single=await runCalculator(f,presets.compare);
  assert.equal(single.maxGap,null);
  const one=await runCalculator(f,{...presets.volume,steps:3});
  assert.equal(one.maxGap,null);
  assert.doesNotMatch(scanTable(one),/largest_abs_dP_GPa/);
});
