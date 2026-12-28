import test from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {pressureFactor} from '../web/structure/energy-calculator.mjs';
import {openResult,resultArchive,resultFromRun} from '../web/structure/potential-results.mjs';
import {anisotropySurface} from '../web/structure/potential-anisotropy.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {cross,dot} from '../web/structure/periodic-distance.mjs';
const f={origin:[1,-2,3],cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true],units:'angstrom',
  atoms:[{element:'Si',position:[2,-.5,4]}]};
const read=(task,v={},frame=f)=>readTask({task,model:'nep89',...v},frame);
const matrix=fn=>[0,1,2].map(i=>[0,1,2].map(j=>fn(i,j)));
const multiply=(a,b)=>matrix((i,j)=>a[i].reduce((s,x,k)=>s+x*b[k][j],0));
const transpose=a=>matrix((i,j)=>a[j][i]);
const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
// Stress pushed forward from a material with known Lamé constants 60,40 GPa.
// At hydrostatic load 2 GPa the zero strain stiffness should be 138,62,38.
function synthetic(frame,p=2){
  const F=matrix((i,j)=>frame.cell[j][i]/4),J=dot(F[0],cross(F[1],F[2]));
  const G=multiply(transpose(F),F);
  const E=matrix((i,j)=>(G[i][j]-+(i===j))/2);
  const tr=E[0][0]+E[1][1]+E[2][2];
  const S=matrix((i,j)=>80*E[i][j]+(i===j?60*tr-p:0));
  const raw=multiply(multiply(F,S),transpose(F));
  const stress=matrix((i,j)=>raw[i][j]/J/pressureFactor);
  return {frame,stress,volume:J*64,maxForce:0,energy:0,pressure:-pressureFactor*stress.reduce((s,row,i)=>s+row[i],0)/3};
}
test('finite-strain pullback and pressure correction recover all six columns without double counting',async()=>{
  const r=await runPotentialTask(f,read('elastic'),{evaluate:x=>synthetic(x)});
  assert.equal(r.series[0].length,13);
  const {stiffness,material,elasticity,stability}=r.tables;
  for(let i=0;i<6;i++)for(let j=0;j<6;j++){
    near(material.rows[i][j+2],i===j?(i>=3?40:140):i<3&&j<3?60:0);
    near(stiffness.rows[i][j+2],i===j?(i>=3?38:138):i<3&&j<3?62:0);
  }
  near(stability.rows[0][6],76);assert.equal(stability.rows[0][7],1);
  for(const [,,k,g,e,nu] of elasticity.rows){
    near(k,262/3);near(g,38);near(e,9*k*g/(3*k+g));near(nu,e/(2*g)-1);
  }
  const sphere=anisotropySurface(stiffness.rows.map(r=>r.slice(2)));
  near(sphere.max,sphere.min);
});
test('applied pressure mismatch, residual forces or unstable modes do not produce a trusted Hill modulus',async()=>{
  for(const [p,c,force,flag] of [[0,2,0,'elastic_nonhydrostatic'],[41,41,0,'elastic_indefinite'],[0,0,1,'elastic_residual']]){
    const r=await runPotentialTask(f,read('elastic',{pressureSource:'specified',correctionGPa:c}),
      {evaluate:x=>({...synthetic(x,p),maxForce:force})});
    assert.equal(r.tables.elasticity,undefined);
    assert.ok(r.summaries[0].points[0].warnings.includes(flag));
    assert.equal(r.tables.stability.rows[0][7],p===41?-1:null);
  }
});
test('shear is directed, relative to the origin, and warns only on a negative tangent',async()=>{
  const r=await runPotentialTask(f,read('shear',{shearAxis:'xy',startStrain:0,endStrain:20,points:3}),{evaluate:x=>{
    const t=synthetic(x),g=x.cell[1][0]/4;
    t.stress[0][1]=t.stress[1][0]=(g-g*g*6)/pressureFactor;return t;
  }});
  near(r.series[0].at(-1).frame.atoms[0].position[0],2.3);
  assert.deepEqual(r.tables.strain.rows.map(row=>row[5]),[null,0,1]);
  assert.deepEqual(r.summaries[0].points[2].warnings,['negative_tangent']);
  const u=await runPotentialTask(f,read('uniaxial',{axis:'y',startStrain:0,endStrain:-2,points:3}),{evaluate:x=>synthetic(x)});
  near(u.series[0].at(-1).frame.cell[1][1],3.92);assert.equal(u.tables.strain.rows.at(-1)[5],0);
});
test('reject nonperiodic cells, frozen axes, invalid amplitude, repeated strains and missing stress',async()=>{
  assert.throws(()=>read('elastic',{}, {...f,pbc:[true,true,false]}));
  assert.throws(()=>read('elastic',{}, {...f,atoms:[{...f.atoms[0],movable:[false,true,true]}]}));
  assert.throws(()=>read('elastic',{strainPct:0}));assert.throws(()=>read('shear',{startStrain:2,endStrain:2}));
  await assert.rejects(runPotentialTask(f,read('elastic'),{evaluate:frame=>({frame,stress:null})}),/应力/);
});
test('real local potential, probes, relaxed ions, tensor and strain tables survive the portable format',async()=>{
  const crystal=checkFrame('nep89');crystal.atoms[1].position=[1.1,1.1,1.1];
  for(const task of ['elastic','uniaxial','shear']){
    const s=read(task,{points:3,steps:2,relaxIons:task==='uniaxial'},crystal);
    const r=await runPotentialTask(crystal,s);
    const packet=await openResult(await resultArchive(resultFromRun(r,crystal)));
    assert.deepEqual(packet.tables,r.tables);
    if(task==='elastic'){
      assert.equal(packet.tables.probes.rows.length,12);
      assert.equal(packet.tables.kelvin.rows.length,6);
    }else assert.equal(packet.tables.strain.rows.length,3);
  }
});
