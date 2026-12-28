import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {referencePreflight} from '../web/structure/potential-reference-data.mjs';
import {tableLines} from '../web/structure/potential-data-view.mjs';
import {resultFacts} from '../web/structure/potential-insights.mjs';

const diag=x=>[[x,0,0],[0,x,0],[0,0,x]];
const frame={units:'angstrom',cell:diag(5),pbc:[true,true,true],atoms:[{id:1,element:'Si',position:[0,0,0]}]};
const label=(x,P,T,g='run1',atom='Si',extra='')=>[
  '1','Lattice="5 0 0 0 5 0 0 0 5" Properties=species:S:1:pos:R:3:forces:R:3 config_type="'+g+'" pressure_GPa='+P+
  ' temperature_K='+T+' energy='+(x*2+1000)+' '+extra,atom+' '+x+' 0 0 0 0 0'].join('\n');
const evaluate=async(f,{model:id})=>{
  const x=f.atoms[0].position[0];
  return {frame:f,modelId:id,model:potentials[id].name,modelDigest:potentials[id].digest,
    forces:f.atoms.map(()=>[3*x,4*x,0]),energy:2.5*x+1,stress:diag(-1/pressureFactor),pressure:1,volume:125,warnings:[]};
};
const setup=(data,v={})=>methodSettings(frame,{model:'nep89',task:'referenceRegions',pCuts:'0，10',tCuts:'300',minSamples:2,verified:true,...v},{data});
const check=async(data,v,calc=evaluate)=>{
  const s=setup(data,v);
  referencePreflight()(s);
  const p=resultFromRun(await runStudy(frame,s,{evaluate:calc}),frame);
  return openResult(await resultArchive(p));
};
const near=(a,b,tol=1e-9)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
test('reference bins use actual P and T, exclude energy anchors and do not interpolate empty regions',async()=>{
  const input=[label(1,-1,0),label(2,0,300),label(3,0,400),label(1,10,200,'run1','C')].join('\n');
  const p=await check(input);
  const {region_grid:{rows:grid},region_samples:{rows:samples}}=p.tables;
  assert.equal(grid.length,12);
  assert.deepEqual(grid.filter(r=>r[9]).map(r=>[r[1],r[3],r[4],r[9]]),[[1,1,1,1],[1,2,2,2],[2,3,1,1]]);
  assert.ok(grid.filter(r=>!r[9]).every(r=>r[0]===null&&r[11]===null&&r[12]===null&&r[14]===null&&r[16]===null));
  const bin=grid.find(r=>r[9]===2);
  near(bin[11],Math.sqrt(162.5));near(bin[12],15);
  assert.equal(bin[0],2);assert.equal(bin[15],2);assert.equal(bin[17],0);assert.equal(bin[19],2);
  near(bin[16],Math.sqrt(625000));
  assert.deepEqual(samples.map(r=>r.slice(13)),[[null,null],[1,500],[1,1000],[null,null]]);
  assert.equal(resultFacts(p,1,(_,v)=>v).find(r=>r[0]==='Reference T')[1],300);
  assert.equal(p.settings.pCuts,'0,10');
  assert.equal(p.settings.payload,undefined);
});
test('a region curve jumps to the worst frame for its own metric and identifies the group',()=>{
  const t={columns:['frame','composition_id','held_out','T_bin','P_bin','stress_rms_GPa','relative_rms_meV_atom','worst_stress_frame','worst_energy_frame'],
    rows:[[0,1,1,2,1,1.2,30,2,3]]};
  for(const [y,index] of [[5,2],[6,3]]){
    const [line]=tableLines(t,{table:'region_grid',x:4,y},(_,en)=>en);
    assert.deepEqual(line.refs,[index]);assert.match(line.label,/Composition 1 · Holdout · Temperature bin 2/);
  }
});
test('reference bins keep a complete source apart and never record raw provenance labels',async()=>{
  const input=[label(1,2,400,'private/name'),label(3,2,400),label(4,2,400,'private/name')].join('\n');
  const v={holdoutGroup:'private/name'};
  const p=await check(input,v);
  assert.deepEqual(p.tables.region_grid.rows.filter(r=>r[9]).map(r=>[r[2],r[9],r[15]]),[[0,1,0],[1,2,1]]);
  assert.equal(JSON.stringify(p).includes(v.holdoutGroup),false);
  assert.throws(()=>referencePreflight()(setup(input,{...v,take:2})),/留出/);
  assert.throws(()=>referencePreflight()(setup(input,{...v,skip:1})),/留出/);
});
test('tension and compression signs, tensor error, missing measurements and temperature units',async()=>{
  const t=diag(-2/pressureFactor);t[1][2]=t[2][1]=2/pressureFactor;
  const input=label(1,2,300,'run1','Si','stress="'+t.flat().join(' ')+'" temperature_units=K').replace('pressure_GPa=2','');
  const p=await check(input+'\n'+label(2,2,300));
  const r=p.tables.region_grid.rows.find(r=>r[9]);
  near(p.tables.region_samples.rows[0][5],2);
  assert.equal(r[13],1);near(r[14],Math.sqrt(7/6));assert.equal(r[18],0);
  for(const bad of [input.replace('temperature_units=K','temperature_units=C'),input.replace('temperature_K=300','temperature_K=-1'),
    input.replace('temperature_K=300',''),input.replace('stress=','invalid='),input.replace('stress=','pressure_GPa=-2 stress='),
    input.replace('stress=','pbc="F T T" stress=')])assert.throws(()=>referencePreflight()(setup(bad)));
  for(const bad of ['3,3','1e999','2,1','1,,2','3 K','0x10',Array.from({length:13},(_,i)=>i).join(',')])
    assert.throws(()=>setup(input,{pCuts:bad}));
  assert.throws(()=>setup(input,{tCuts:'0,300'}));
  await assert.rejects(check(input,{},async(...args)=>({...await evaluate(...args),forces:[[1,NaN,0]]})));
});

test('explicit stress, virial and pressure conventions must agree with the reference reader',async()=>{
  const pressure=label(1,2,300,'run1','Si','pressure_sign=compression pressure_units=GPa');
  const tensor=(value,name,sign)=>pressure.replace('pressure_GPa=2',name+'="'+diag(value).flat().join(' ')+'" '+name+'_sign='+sign);
  const stress=tensor(-2/pressureFactor,'stress','tension'),virial=tensor(2*125/pressureFactor,'virial','compression');
  const p=await check([pressure,stress,virial].join('\n'));
  for(const r of p.tables.region_samples.rows)near(r[5],2);
  for(const bad of [pressure.replace('compression','tension'),stress.replace('tension','compression'),
      virial.replace('virial_sign=compression','virial_sign=tension'),stress.replace('tension','unknown')])
    assert.throws(()=>referencePreflight()(setup(bad)),/_sign=/);
});

// Synthetic Si2. Local VASP 5.4.4, 2x2x2, 400 eV, 8 NVE steps per cell.
// Static stress (not Total+kin) converted from kbar, instantaneous ionic T.
// Only numeric reference labels, no program files or licensed datasets.
test('two short reference runs remain disjoint with the intermediate pressure band empty',
    {skip:!process.env.RDT_MODEL_FIXTURES&&'requires NEP89'},async t=>{
  const data=readFileSync(new URL('./fixtures/wb30-si-pt.extxyz',import.meta.url),'utf8');
  const s=setup(data,{pCuts:'20,40',tCuts:'500',holdoutGroup:'run1'});
  referencePreflight()(s);
  const p=await openResult(await resultArchive(resultFromRun(await runStudy(frame,s),frame)));
  const grid=p.tables.region_grid.rows,r=grid.filter(row=>row[9]);
  assert.equal(p.rows.length,16);
  assert.deepEqual(r.map(b=>[b[2],b[3],b[4],b[9],b[13],b[15]]),[[0,1,1,8,8,7],[1,3,2,8,8,7]]);
  assert.ok(grid.filter(b=>b[3]===2).every(b=>b[9]===0&&b[11]===null&&b[14]===null&&b[16]===null));
  assert.ok(r.every(b=>[b[11],b[14],b[16]].every(Number.isFinite)));
  t.diagnostic(JSON.stringify(r.map(b=>({held:b[2],n:b[9],force:b[11],stress:b[14],relative:b[16]}))));
});
