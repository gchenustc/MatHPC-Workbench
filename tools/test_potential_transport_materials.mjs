// Small geometry and numerical regression cases. NOT converged transport
// values or a validation of NEP89 for this pressure or temperature range.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {settings,run} from '../web/structure/potential-transport.mjs';
import * as ensemble from '../web/structure/potential-ensemble.mjs';
import {calculate,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {resultArchive,resultFromRun,openResult} from '../web/structure/potential-results.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';

const model='nep89',root=process.env.RDT_MODEL_FIXTURES;
const skip=(!root||!existsSync(join(root,sourceFor(model).fixture)))&&'Set RDT_MODEL_FIXTURES for NEP89';
const diag=(a,b=a,c=a)=>[[a,0,0],[0,b,0],[0,0,c]];
const records=t=>t.rows.map(row=>Object.fromEntries(t.columns.map((c,i)=>[c,row[i]])));
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,String(x)+' vs '+y);
const fcc=[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]],diamond=[...fcc,...fcc.map(v=>v.map(x=>x+.25))];
const hex=(a,c)=>[[a,0,0],[-a/2,a*Math.sqrt(.75),0],[0,0,c]];
function build(element,cell,fractional){
  const {toCartesian}=coordinateTransform(cell);
  return {units:'angstrom',cell,pbc:[true,true,true],atoms:fractional.map((u,i)=>({
    element:typeof element==='string'?element:element[i],position:toCartesian(u)}))};
}
async function snapshots(frames){
  const rows=[];
  for(const f of frames)rows.push(await calculate(f,{model}));
  return resultFromRun({settings:{mode:'single',model},series:[rows],
    summaries:[{points:rows.map((_,step)=>({step}))}]},frames[0]);
}
async function compute(f,task,v,extra={}){
  const s=settings(f,{model,task,...v},extra);
  const output=await run(f,s);
  const packet=await openResult(await resultArchive(resultFromRun(output,f)));
  assert.deepEqual(packet.tables,JSON.parse(JSON.stringify(output.tables)));
  return Object.fromEntries(Object.entries(packet.tables).map(([k,v])=>[k,records(v)]));
}
async function md(f,values){
  const s=ensemble.settings(f,{model,ensemble:'nve',steps:100,dt:.4,temperature:300,seed:371,saveEvery:1,...values});
  return resultFromRun(await ensemble.run(f,s),f);
}
test('Cu, Mg, Fe phases invariant to rigid rotation and permutation, distorted sites remain unknown',{skip},async t=>{
  const tests=[
    [build('Cu',diag(3.615),fcc),3.1,1],
    [build('Mg',hex(3.209,5.211),[[0,0,0],[2/3,1/3,.5]]),3.7,2],
    [build('Fe',diag(2.866),[[0,0,0],[.5,.5,.5]]),3.15,3]];
  const R=([x,y,z])=>[(x+y)*Math.SQRT1_2,(y-x)*Math.SQRT1_2,z];
  for(const [f,cutoff,type] of tests){
    const g={...f,cell:f.cell.map(R),atoms:f.atoms.map(a=>({...a,position:R(a.position)})).reverse()};
    const packet=await snapshots([f,g]);
    const r=await compute(f,'localPhases',{cutoff},{packet});
    assert.ok(r.phase_sites.every(row=>row.phase===type&&row.cna===type&&row.rmsd<.01),JSON.stringify(r.phase_sites[0]));
    assert.ok(r.phase_fractions.every(q=>q.largest===f.atoms.length));
    t.diagnostic(JSON.stringify(r.phase_sites[0]));
  }
  const f=tests[0][0];f.atoms[0].position=[.5,.65,.7];
  const dis=await compute(f,'localPhases',{cutoff:3.1},{packet:await snapshots([f])});
  assert.ok(dis.phase_fractions[0].unknown>0);
});
test('ideal Cu fault distinguishes HCP layers from FCC and resolves grain connectivity',{skip},async t=>{
  const a=3.615/Math.sqrt(2),cell=hex(a,9*a*Math.sqrt(2/3));
  const stack=sequence=>build('Cu',cell,[...sequence].map((c,k)=>[...[[0,0],[2/3,1/3],[1/3,2/3]]['ABC'.indexOf(c)],k/9]));
  const f=stack('ABCABCABC'),g=stack('ABCACBABC');
  const r=await compute(f,'localPhases',{cutoff:3.1},{packet:await snapshots([f,g])});
  near(r.phase_fractions[0].fcc,1);near(r.phase_fractions[1].hcp,2/9);
  assert.equal(r.phase_fractions[1].changed_atoms,2);
  t.diagnostic(JSON.stringify(r.phase_fractions));
});
test('graphite vs diamond rank, winding, affine contraction and cutoff sensitivity',{skip},async t=>{
  for(const [f,rank] of [[build('C',hex(2.46,6.7),[[0,0,0],[2/3,1/3,0],[0,0,.5],[1/3,2/3,.5]]),2],
    [build('C',diag(3.567),diamond),3]]){
    const shrink=v=>v.map(x=>x*.97);
    const g={...f,cell:f.cell.map(shrink),atoms:f.atoms.map(a=>({...a,position:shrink(a.position)}))};
    const packet=await snapshots([f,g]);
    const r=await compute(f,'networkRings',{maxRing:6},{packet});
    assert.ok(r.network_clusters.every(c=>c.rank===rank&&c.winds_c===rank-2));
    assert.ok(r.ring_shape.length>0);
    for(const x of r.ring_shape){near(x.nonaffine_delta_A,0);assert.equal(x.first_frame,0);}
    assert.ok(r.coordination_life.every(row=>row.frames===2&&row.span_fs===null));
    const more=await compute(f,'networkRings',{maxRing:6,cutoff:1.2},{packet});
    assert.ok(more.networks.every(r=>r.cutoff_sensitive===1));
    t.diagnostic(JSON.stringify([r.networks[0],r.ring_shape[0]]));
  }
});
test('Si diamond reciprocal spacing, extinction, partial channels and RDF',{skip},async t=>{
  const a=5.431,f=build('Si',diag(a),diamond);
  const r=await compute(f,'scattering',{radius:3},{packet:await snapshots([f])});
  const hkl=(h,k,l)=>r.bragg.find(q=>q.h===h&&q.k===k&&q.l===l);
  near(hkl(1,1,1).d_A,a/Math.sqrt(3));near(hkl(1,1,1).intensity,4);
  near(hkl(2,0,0).intensity,0);near(hkl(2,2,2).intensity,0);near(hkl(2,2,0).intensity,8);
  assert.equal(r.pair_pdf.reduce((x,b)=>x+b.ordered_pairs,0),32);
  assert.ok(r.scattering.every(q=>q.powder_per_invA===q.S_Si_Si));
  t.diagnostic(JSON.stringify(hkl(1,1,1)));
});
test('Si AEMD and periodic direct energy exchange, lengths, amplitudes, axes and seeds',{skip},async t=>{
  for(const [n,d,T,seed] of [[8,0,40,31],[12,2,60,55]]){
    const lengths=[5.431,5.431,5.431];lengths[d]*=n;
    const u=Array.from({length:n},(_,i)=>diamond.map(q=>q.map((x,k)=>k===d?(x+i+.125)/n:x))).flat();
    const f=build('Si',diag(...lengths),u),axis='abc'[d];
    for(const method of ['aemd','nemd']){
      const r=await compute(f,'heatRelaxation',{method,axis,deltaK:T,seed,warmup:12,steps:40,exchange:5,saveEvery:4,dt:.25});
      if(method==='aemd')near(r.heat_relaxation[0].difference_K,T);
      else{
        near(r.heat_relaxation.at(-1).moved_eV,.008);
        near(r.heat_steady[0].flux_W_m2*2*5*.25*5.431**2/1.602176634e16,.001);
      }
      const fit=(r.heat_decay??r.heat_steady)[0];
      assert.equal(fit.k_W_mK,null);near(fit.length_A,n*5.431);
      assert.ok(fit.max_drift_eV_atom<.0001);
      t.diagnostic(JSON.stringify([method,n,axis,r.heat_relaxation.at(-1).difference_K,fit]));
    }
  }
});
test('hot Al NVE shear pressure reconstructed from kinetic and stress terms across seeds',{skip},async t=>{
  const u=Array.from({length:8},(_,i)=>fcc.map(v=>v.map((x,d)=>(x+((i>>d)&1))*.5))).flat();
  const f=build('Al',diag(8.52),u);
  for(const seed of [130,280]){
    const hot=await ensemble.sampleEnsemble(f,{model,ensemble:'nvt',temperature:2200,seed,dt:1,steps:400,tauFs:30});
    const packet=await md(hot.frame,{start:'velocities',temperature:1800,seed,dt:.5,steps:128});
    for(const lags of [8,12]){
      const r=await compute(f,'shearViscosity',{lags},{packet});
      const j=10,k=packet.rows[j+1];
      const actual=packet.tables.ensemble_cell,ix=actual.columns.indexOf('P_xy_GPa');
      const fromRow=k.frame.atoms.reduce((p,a)=>p+26.982*a.velocity[0]*a.velocity[1]/.009648533212331001,0);
      near(r.liquid_shear[j].xy_GPa,(fromRow/k.volume-k.stress[0][1])*pressureFactor,1e-5);
      near(r.liquid_shear[j].xy_GPa,actual.rows[j+1][ix]);
      assert.equal(r.liquid_summary[0].eta_Pa_s,null);
      t.diagnostic(JSON.stringify([seed,lags,r.liquid_summary[0],r.liquid_correlation.at(-1)]));
    }
  }
});
test('NaCl B1 to B2 variable cell enthalpy and endpoint re-evaluation',{skip},async t=>{
  const a=2.82,simple=[[0,0,0],[.5,.5,.5]],species=['Na','Cl'];
  const f=build(species,[[0,a,a],[a,0,a],[a,a,0]],simple);
  // Align B2 with the rotation in the B1 cell's polar decomposition.
  const Q=diag(1).map(row=>row.map(x=>(2/3-x)*3.28));
  const shear=[Q[0].map((x,j)=>x+Q[1][j]),Q[1],Q[2]];
  const singular=build(species,diag(3.28),simple);
  await assert.rejects(compute(f,'variableCellPath',{images:5,steps:1},{frames:[f,singular]}),/路径过近|右手/);
  for(const [images,cell,sites] of [[5,Q,simple],[7,shear,[[0,0,0],[.5,0,.5]]]]){
    const g=build(species,cell,sites),r=await compute(f,'variableCellPath',{pressureGPa:15,images,steps:6,climb:false},{frames:[f,g]});
    const start=await calculate(f,{model}),end=await calculate(g,{model});
    near(r.cell_band[0].energy_eV,start.energy);near(r.cell_band.at(-1).energy_eV,end.energy);
    near(r.cell_barrier[0].reaction_eV,end.energy-start.energy+15*(end.volume-start.volume)/pressureFactor);
    assert.ok(r.cell_band.every((q,i)=>q.volume_A3>0&&(!i||q.distance_A>r.cell_band[i-1].distance_A)));
    t.diagnostic(JSON.stringify([images,r.cell_barrier[0],r.cell_optimization.at(-1)]));
  }
});
test('Si and diamond NEP89 reference geometry anchors imported analytic currents and modes',{skip},async t=>{
  for(const [element,a] of [['Si',5.431],['C',3.567]]){
    const cell=[[0,a/2,a/2],[a/2,0,a/2],[a/2,a/2,0]];
    const f=build(element,cell,[[0,0,0],[.25,.25,.25]]),V=a**3/4;
    const data='t_fs F_invA Jx_eVA_fs Jy_eVA_fs Jz_eVA_fs\n'+[.01,-.01,.02,-.02]
      .flatMap(F=>Array.from({length:24},(_,i)=>[i,F,2*F,0,0].join(' '))).join('\n');
    const h=await compute(f,'thermalCurrent',{verified:true,method:'hnemd'},{data});
    near(h.heat_linearity[0].xx_W_mK,2*1.602176634e6/(V*300));
    const modes=['PHONON_radps_mps','Q 1',...Array.from({length:6},(_,i)=>'M '+(10+i)+' 2 3000 0 0')];
    const b=await compute(f,'phononTransport',{verified:true},{data:modes.join('\n')});
    const C=b.phonon_channels.reduce((n,x)=>n+x.capacity_eV_K,0);
    near(b.phonon_transport[0].xx_W_mK,C*3000**2/2*.1602176634/V);
    t.diagnostic(JSON.stringify({element,V,analyticInputOnly:true}));
  }
});
// Public Materials Cloud LGPS structures 9g5dv-4c011, no network in tests.
// RDT_LGPS_STRUCTURES accepts the two parsed frame objects as a JSON array.
test('t-LGPS and o-LGPS Li vs host MSD, NVT 500 K and 700 K',{skip:skip||!process.env.RDT_LGPS_STRUCTURES&&'Set RDT_LGPS_STRUCTURES'},async t=>{
  const structures=JSON.parse(process.env.RDT_LGPS_STRUCTURES);
  assert.deepEqual(structures.map(f=>f.atoms.length),[50,100]);
  for(const f of structures)for(const temperature of [500,700]){
    const packet=await md(f,{ensemble:'nvt',temperature,steps:80,equilibration:20,dt:.5,tauFs:10});
    for(const species of ['Li','S']){
      const v={species,temperature,chargeE:species==='Li'?'1':'',lastLag:10};
      const r=await compute(f,species==='Li'?'ionConduction':'diffusionTensor',v,{packet});
      assert.equal(r.diffusion_fit[0].D_cm2_s,null);
      if(species==='Li')assert.equal(r.ion_transport[0].collective_S_m,null);
      assert.ok(r.diffusion_msd.at(-1).msd_A2>0);
      t.diagnostic(JSON.stringify([f.atoms.length,temperature,species,r.diffusion_msd.at(-1).msd_A2]));
    }
  }
});
