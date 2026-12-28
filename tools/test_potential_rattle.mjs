import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {resultFromRun,resultArchive,openResult,resultTables} from '../web/structure/potential-results.mjs';
import {segmentDiagnostics,checkDiagnostic} from '../web/structure/potential-workflow.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {potentialMdStudy} from '../web/structure/potential-md-study.mjs';
import {dot,norm,sub} from '../web/structure/periodic-distance.mjs';
import {atomicWeight} from '../web/structure/atomic-weights.mjs';
import {describeRule} from '../web/structure/potential-rules.mjs';

const close=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const atom=(element,...position)=>({element,position});
const base={units:'angstrom',pbc:[false,false,false],atoms:[atom('H',0,0,0),atom('O',.98,0,0),atom('H',1.23,.95,0)]};
const si={...base,cell:[[0,2.715,2.715],[2.715,0,2.715],[2.715,2.715,0]],pbc:[true,true,true],
  atoms:[atom('Si',0,0,0),atom('Si',1.3575,1.3575,1.3575)]};
const rule=(kind,...ids)=>({kind,ids});
const rigid=rule('rigid',1,2,3);
const settings=(frame,rules,opts={})=>readTask({task:'md',ensemble:'nve',temperature:300,dt:.2,steps:40,
  model:'nep89',seed:527,rules,...opts},frame);
const free=frame=>({energy:0,frame,forces:frame.atoms.map(()=>[0,0,0])});
const total=(frame,prop)=>frame.atoms.reduce((a,b)=>a.map((v,k)=>v+b[prop][k]*atomicWeight.get(b.element)),[0,0,0]);
test('RATTLE on a freely rotating heteronuclear molecule conserves mass center, distances, kinetic energy and tangent velocities',async()=>{
  const input=structuredClone(base),s=settings(input,[rigid],{steps:200});
  const run=await runPotentialTask(input,s,{evaluate:free});
  assert.equal(s.degreesOfFreedom,3);assert.equal(s.removeTranslation,true);
  const k0=run.summaries[0].points[0].kineticEnergy;
  close(k0,1.5*8.617333262145e-5*300);
  for(const [j,r] of run.series[0].entries()){
    close(norm(sub(total(r.frame,'position'),total(input,'position'))),0);
    close(norm(total(r.frame,'velocity')),0);
    for(const [a,b] of [[0,1],[1,2],[2,0]]){
      const [x,y]=[r.frame.atoms[a],r.frame.atoms[b]],q=sub(x.position,y.position);
      close(norm(q),norm(sub(input.atoms[a].position,input.atoms[b].position)),1e-9);
      close(dot(q,sub(x.velocity,y.velocity)),0,1e-9);
    }
    close(run.summaries[0].points[j].kineticEnergy,k0,1e-6);
    assert.ok(run.tables.rattle.rows[j][4]<1e-10);
  }
  assert.deepEqual(input,base);assert.notDeepEqual(input.atoms[0].position,run.series[0].at(-1).frame.atoms[0].position);
});
test('Cartesian anchor plus an angular target remove only their independent degrees of freedom',async()=>{
  const theta={...rule('angle',1,2,3),mode:'target',target:104.5};
  const s=settings(base,[rule('position',2),theta],{fixed:'2 x',ensemble:'nvt',tauFs:3});
  assert.equal(s.removeTranslation,false);assert.equal(s.degreesOfFreedom,5);
  const run=await runPotentialTask(base,s,{evaluate:free});
  const b=await runPotentialTask(base,s,{evaluate:free});assert.deepEqual(b,run);
  close(run.summaries[0].points[0].temperature,300);
  assert.ok(Math.abs(run.summaries[0].points.at(-1).temperature-300)>1);
  for(const r of run.series[0]){
    close(describeRule(r.frame,theta).value,104.5,1e-7);
    close(norm(r.frame.atoms[1].velocity),0,1e-9);
    close(norm(sub(base.atoms[1].position,r.frame.atoms[1].position)),0,1e-9);
  }
});
test('soft restraint stores original observables, independently verifies corrected NVE conservation',async()=>{
  const rules=[{...rule('distance',1,2),mode:'spring',target:.91,k:4}];
  const s=settings(base,rules,{temperature:0,steps:100,dt:.1});
  const run=await runPotentialTask(base,s,{evaluate:free}),t=run.tables;
  close(t.rattle.rows[0][5],.5*4*.07**2);
  assert.ok(t.rattle.rows.every(r=>Math.abs(r[7])<1e-5));
  assert.ok(run.summaries[0].points.some(p=>p.totalEnergy>.005));
  assert.ok(run.series[0].every(r=>r.energy===0&&r.forces.every(v=>norm(v)===0)));
  assert.equal(s.degreesOfFreedom,6);
});
const english=(_,en)=>en;
const diagnostic=p=>segmentDiagnostics(p,0).metrics.find(m=>m.key==='energy');
const softPlan=(mode,extra={})=>settings(base,[{...rule('distance',1,2),mode,k:20,
  ...(mode==='spring'?{target:.91}:{lo:.87,hi:.91})}],{temperature:0,steps:50,dt:.1,...extra});
test('NVE limits include distance springs and range walls, while raw thermal data stay unchanged',async()=>{
  for(const mode of ['spring','range']){
    const run=await runPotentialTask(base,softPlan(mode)),p=await openResult(await resultArchive(resultFromRun(run,base)));
    const raw=p.rows.map(r=>r.totalEnergy),expected=p.rows.map(r=>{
      const d=norm(sub(...r.frame.atoms.slice(0,2).map(a=>a.position)));
      const dx=mode==='spring'?d-.91:d-Math.max(.87,Math.min(.91,d));
      return r.kineticEnergy+r.energy+10*dx*dx;
    });
    const signed=expected.map(e=>e-expected[0]),absolute=signed.map(e=>1000*Math.abs(e)/3);
    const energy=diagnostic(p);
    assert.ok(Math.max(...raw.map(v=>Math.abs(v-raw[0])*1000/3))>1);
    close(energy.max.value,Math.max(...absolute),1e-8);
    assert.equal(energy.max.index,absolute.indexOf(Math.max(...absolute)));
    assert.equal(checkDiagnostic(energy,1).exceeded,false);
    assert.equal(checkDiagnostic(energy,.001).exceeded,true);
    const tables=resultTables(p),ui={tr:english},options=chartOptions(ui,p,tables);
    const change=options.find(o=>o.metric==='rattle.extended_change_eV');
    assert.match(options.find(o=>o.key==='energyDrift').label,/excl|without/i);
    const curve=makeCurve(ui,p,tables,change,0);
    assert.equal(curve.curves[0].y.length,p.rows.length);
    curve.curves[0].y.forEach((v,i)=>close(v,signed[i],1e-9));
    const study=potentialMdStudy(p,tables,0,change,english);
    assert.equal(study.initial,change.metric);
    const sample=study.read(change.metric);
    assert.equal(sample.y.length,p.rows.length-1);
    sample.y.forEach((v,i)=>close(v,signed[i+1],1e-9));
    const html=potentialReport(p,{english:true});
    assert.match(html,/Energy change with restraints/);
    assert.doesNotMatch(html,/Energy drift/);
    assert.deepEqual(tables.thermo.rows.map(r=>r[tables.thermo.columns.indexOf('total_eV')]),raw);
  }
});
test('missing or inconsistent spring work cannot become an NVE stability claim',async()=>{
  const run=await runPotentialTask(base,softPlan('spring'));
  const good=resultFromRun(run,base);
  for(const damage of [
    p=>delete p.tables.rattle,
    p=>p.tables.rattle.rows.pop(),
    p=>p.tables.rattle.rows[3][0]=2,
    p=>p.tables.rattle.rows[3][7]+=.25,
    p=>p.tables.restraints.rows[3][2]+=.25,
    p=>p.settings.rules[0].target=.98,
    p=>p.rows[2].frame.atoms.reverse(),
    p=>p.rows[2].frame.atoms[0].element='O',
    p=>p.rows[2].frame.pbc[0]=true,
    p=>p.rows[2].frame.cell=[[8,0,0],[0,8,0],[0,0,8]]
  ]){
    const p=structuredClone(good);damage(p);
    assert.equal(diagnostic(p),undefined);
    assert.equal(segmentDiagnostics(p,0).restraintStatus,'unverified');
  }
  const hard=resultFromRun(await runPotentialTask(base,settings(base,[rule('distance',1,2)])),base);
  assert.ok(diagnostic(hard));
  const nvt=resultFromRun(await runPotentialTask(base,softPlan('spring',{temperature:300,ensemble:'nvt'})),base);
  assert.equal(diagnostic(nvt),undefined);
});
test('disallow unsupported barostat, rank collapse and scans; imported component locks survive',async()=>{
  assert.throws(()=>settings(si,[rule('distance',1,2)],{ensemble:'npt'}),/NVE/);
  assert.throws(()=>settings(base,[rule('position',1,2,3)]),/自由度/);
  assert.throws(()=>settings(base,[{...rule('distance',1,2),mode:'scan',lo:.9,hi:1.1,points:5}]),/扫描/);
  const f=structuredClone(base);f.atoms[0].movable=[false,true,true];
  const s=settings(f,[]);
  assert.equal(s.degreesOfFreedom,8);
  const run=await runPotentialTask(f,s,{evaluate:free});
  assert.ok(run.series[0].every(r=>Math.abs(r.frame.atoms[0].position[0])<1e-11));
  assert.equal(settings(base,[]).integrator,undefined);
});
test('real NEP89 NVE and NVT diamond constraint archive stays self-contained and omits pressure without virial',async()=>{
  for(const ensemble of ['nve','nvt']){
    const s=settings(si,[rule('position',1),rule('distance',1,2)],{ensemble,steps:20,dt:.25});
    assert.equal(s.degreesOfFreedom,2);
    const out=await runPotentialTask(si,s);
    const p=await openResult(await resultArchive(resultFromRun(out,si)));
    assert.equal(p.rows.length,21);
    assert.equal(p.tables.rattle.rows.length,21);
    for(const o of p.rows){
      assert.ok(o.warnings.includes('constraint_virial_unavailable'));
      assert.equal(o.instantPressure,null);
      close(norm(o.frame.atoms[0].velocity),0,1e-10);
      close(norm(o.frame.atoms[1].position),norm(si.atoms[1].position),1e-9);
      close(dot(o.frame.atoms[1].position,o.frame.atoms[1].velocity),0,1e-10);
      if(ensemble==='nve')assert.ok(Math.abs(o.energyDrift)<1e-5);
    }
  }
});
