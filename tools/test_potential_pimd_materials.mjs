// NEP89 equilibrium sampler integration checks. Small, fixed-volume
// periodic cells, not converged quantum predictions for either material.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {settings,run} from '../web/structure/potential-pimd.mjs';
import {calculate} from '../web/structure/energy-calculator.mjs';
import {resultArchive,resultFromRun,openResult} from '../web/structure/potential-results.mjs';

const model='nep89',root=process.env.RDT_MODEL_FIXTURES;
const skip=(!root||!existsSync(join(root,sourceFor(model).fixture)))&&'Set RDT_MODEL_FIXTURES to the verified NEP89 folder';
const near=(x,y,tol=1e-9)=>assert.ok(Math.abs(x-y)<tol,String(x)+' vs '+y+' ± '+tol);
const records=t=>t.rows.map(row=>Object.fromEntries(t.columns.map((c,i)=>[c,row[i]])));
const kB=8.617333262145e-5;
function lattice(diamond){
  const a=(diamond?3.567:4.08)/2;
  return {pbc:[true,true,true],cell:[[0,a,a],[a,0,a],[a,a,0]],units:'angstrom',atoms:[
    {element:diamond?'C':'Li',position:[0,0,0]},
    {element:diamond?'C':'H',position:diamond?[a/2,a/2,a/2]:[a,0,0]}]};
}

async function sample(f,options,t){
  const s=settings(f,{model,steps:120,equilibration:40,dt:.5,blockSize:20,tauFs:10,
    seed:371,saveEvery:20,...options});
  const r=await run(f,s);
  const pkt=await openResult(await resultArchive(resultFromRun(r,f)));
  assert.deepEqual(pkt.tables,r.tables);
  const stats=records(pkt.tables.pimd_stats),trace=records(pkt.tables.pimd_trace);
  const rings=records(pkt.tables.pimd_beads),sites=records(pkt.tables.pimd_sites);
  for(const row of stats){
    const {segment,beads:P,dt_fs:dt,mean_K_cv_eV:K,se_K_cv_eV:se,mean_Rg_A:Rg}=row;
    const local=sites.filter(x=>x.segment===segment);
    assert.equal(row.blocks,4);
    assert.equal(local.length,2);
    near(local[0].mean_K_cv_eV+local[1].mean_K_cv_eV,K);
    near(row.volume_A3,2*f.cell[0][1]**3);
    if(P===1){
      near(K,3*kB*s.temperature);near(Rg,0);near(se,0);
    }else{
      assert.ok(Rg>0&&se>0&&Number.isFinite(se));
    }
    const frame=local[0].frame,last=trace[frame],centroid=pkt.rows[frame].frame;
    assert.equal(last.segment,segment);
    near(last.sampling_fs,s.steps*s.dt);
    const check=await calculate(centroid,{model});
    near(last.centroid_U_eV,check.energy);
    let kcv=3*kB*s.temperature,u=0,rad=0;
    for(let j=1;j<=P;j++){
      const bead=rings.filter(b=>b.frame===frame&&b.bead===j);
      assert.equal(bead.length,2);
      const atoms=f.atoms.map((a,i)=>({...a,position:[bead[i].x_A,bead[i].y_A,bead[i].z_A]}));
      const b=await calculate({...f,atoms},{model});
      u+=b.energy/P;
      near(bead[0].bead_U_eV,b.energy);
      for(let i=0;i<2;i++)for(let d=0;d<3;d++){
        const dx=atoms[i].position[d]-centroid.atoms[i].position[d];
        rad+=dx*dx/(2*P);
        kcv-=dx*b.forces[i][d]/(2*P);
        near([bead[i].Fx_eV_A,bead[i].Fy_eV_A,bead[i].Fz_eV_A][d],b.forces[i][d]);
      }
    }
    near(last.K_cv_eV,kcv);near(last.mean_U_eV,u);near(last.Rg_A,Math.sqrt(rad));
    t.diagnostic(JSON.stringify({T:s.temperature,P,dt,K,se,Rg,rms_A:local.map(x=>x.rms_Rg_A),
      dK:row.delta_K_cv_eV,dKse:row.delta_se_K_cv_eV}));
  }
  return {stats,sites};
}

for(const temperature of [100,300]){
  test('diamond C, '+temperature+' K, classical to 16 beads with matched half-step duration',{skip},async t=>{
    const {stats}=await sample(lattice(true),{temperature,beads:16,comparison:'ladder',halfStep:true},t);
    assert.deepEqual(stats.map(x=>x.beads),[1,2,4,8,16,16]);
    assert.equal(stats[5].dt_fs,.25);
    assert.ok(stats[4].mean_K_cv_eV>stats[0].mean_K_cv_eV);
  });
}
test('rocksalt LiH, atomic masses and hydrogen spreading with NEP89',{skip},async t=>{
  const {sites}=await sample(lattice(false),{temperature:300,beads:8,comparison:'classical',dt:.25},t);
  const [Li,H]=sites.slice(-2);
  near(Li.mass_u,6.94);near(H.mass_u,1.008);
  assert.ok(H.rms_Rg_A>Li.rms_Rg_A);
});
