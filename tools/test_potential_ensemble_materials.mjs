// NEP89 trajectories verify integration, units and reconstruction. Finite
// crystals and these run lengths cannot establish material properties.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {sampleEnsemble,settings,run} from '../web/structure/potential-ensemble.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const model='nep89',root=process.env.RDT_MODEL_FIXTURES;
const skip=(!root||!existsSync(join(root,sourceFor(model).fixture)))&&'Set RDT_MODEL_FIXTURES to the verified NEP89 folder';
const long=process.env.RDT_ENSEMBLE_LONG==='1';
const init={model,dt:1,steps:100,temperature:300,seed:31207};
const near=(x,y,tol=1e-10)=>assert.ok(Math.abs(x-y)<tol,'Expected '+y+' ± '+tol+', got '+x);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const variance=a=>{const u=mean(a);return a.reduce((sum,x)=>sum+(x-u)**2,0)/(a.length-1);};
function crystal(element){
  const hcp=element==='Mg',a=hcp?3.209:element==='Au'?4.078:5.431;
  const unit=hcp?[[a,0,0],[-a/2,a*Math.sqrt(.75),0],[0,0,5.211]]:[[a,0,0],[0,a,0],[0,0,a]];
  const base=hcp?[[0,0,0],[2/3,1/3,.5]]:[[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]];
  if(element==='Si')base.push(...base.map(row=>row.map(x=>x+.25)));
  const reps=hcp?[3,3,2]:[2,2,2],atoms=[];
  for(let i=0;i<reps[0];i++)for(let j=0;j<reps[1];j++)for(let k=0;k<reps[2];k++)
    for(const q of base){
      const position=[0,1,2].map(d=>unit.reduce((z,row,n)=>z+row[d]*(q[n]+[i,j,k][n]),0));
      atoms.push({id:atoms.length+1,element,position});
    }
  const cell=unit.map((row,n)=>row.map(x=>x*reps[n]));
  return {units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell,atoms};
}
const si=crystal('Si'),au=crystal('Au'),mg=crystal('Mg');
async function archive(f,v,extra={}){
  const s=settings(f,v,extra),r=await run(f,s);
  return openResult(await resultArchive(resultFromRun(r,s.payload?.frame??f)));
}
test('64-site diamond Si uses previous velocities, reverses and converges in NVE',{skip},async t=>{
  const prep=await archive(si,{...init,ensemble:'nvt',steps:100});
  const f=prep.rows.at(-1).frame;
  const follow=await archive(si,{model,start:'previous',ensemble:'nve',steps:200,dt:1,saveEvery:1},{packet:prep});
  assert.deepEqual(follow.rows[0].frame,f);
  const first=follow.rows[1],h=.5*.009648533212331001/28.085;
  for(let i=0;i<64;i++)for(let j=0;j<3;j++){
    const v=f.atoms[i].velocity[j]+h*prep.rows.at(-1).forces[i][j];
    near(first.frame.atoms[i].position[j],f.atoms[i].position[j]+v);
    near(first.frame.atoms[i].velocity[j],v+h*first.forces[i][j]);
  }
  const reverse=structuredClone(follow.rows.at(-1).frame);
  for(const atom of reverse.atoms)atom.velocity=atom.velocity.map(x=>-x);
  const back=await sampleEnsemble(reverse,{...init,ensemble:'nve',start:'velocities',steps:200});
  let err=0;
  back.frame.atoms.forEach((a,i)=>a.position.forEach((x,j)=>{err=Math.max(err,Math.abs(x-f.atoms[i].position[j]));}));
  const coarse=Math.max(...follow.rows.slice(0,101).map(x=>Math.abs(x.energyDrift)));
  let fine=0;
  await sampleEnsemble(f,{...init,ensemble:'nve',start:'velocities',steps:200,dt:.5},
    {onStep:p=>{fine=Math.max(fine,Math.abs(p.invariantDrift));}});
  t.diagnostic(JSON.stringify({reversal_A:err,coarse_eV:coarse,fine_eV:fine,ratio:fine/coarse}));
  assert.ok(err<1e-7);
  near(fine/coarse,.25,.08);
});

test('64-site Si compares the three baths, zero total momentum and kinetic degrees of freedom',{skip},async t=>{
  for(const thermostat of ['langevin','csvr','nhc']){
    for(const seed of [31207,10001]){
      for(const temperature of long?[300,320]:[300]){
        const n=long?2000:140,T=[],U=[];
        const p=await sampleEnsemble(si,{...init,temperature,seed,ensemble:'nvt',thermostat,tauFs:40,steps:n,equilibration:n/2},{
          onStep:x=>{
            const k=x.velocities.reduce((sum,v)=>sum+v.reduce((a,b)=>a+b*b,0),0)*28.085/(2*.009648533212331001);
            near(x.temperature,2*k/(189*8.617333262145e-5),1e-8);
            for(let j=0;j<3;j++)near(x.velocities.reduce((sum,v)=>sum+v[j],0),0,1e-10);
            if(x.stage===2){T.push(x.temperature);U.push(x.potentialEnergy);}
          }});
        assert.equal(p.checkpoint.stats.count,n/2);
        near(p.checkpoint.stats.means[0],mean(T));
        assert.ok(variance(T)>0&&variance(U)>0);
        t.diagnostic(JSON.stringify({thermostat,temperature,seed,n,meanT:mean(T),sdT:Math.sqrt(variance(T)),
          meanU:mean(U),sdU:Math.sqrt(variance(U)),drift:p.invariantDrift}));
      }
    }
  }
});

test('32-site Au compares MC and SCR at two pressures, verifies volume and per-frame pressure units',{skip},async t=>{
  const n=long?4000:300;
  for(const barostat of ['mc','scr']){
    const average=[];
    for(const pressureGPa of [.0001,1]){
      const V=[],P=[];
      const s={...init,ensemble:'npt',temperature:298.15,pressureGPa,barostat,steps:n,equilibration:n/2,
        barostatInterval:5,tauPFs:100,compressibility:.006,volumeStep:1};
      const p=await sampleEnsemble(au,s,{onStep:x=>{
        const [[a],[,b],[,,c]]=x.frame.cell;
        near(a,b);
        near(b,c);
        near(a*b*c,x.volume);
        near(x.instantPressure,x.prediction.pressure+2*x.kineticEnergy*160.2176634/(3*x.volume));
        if(x.stage===2){V.push(x.volume);P.push(x.instantPressure);}
      }});
      assert.equal(p.checkpoint.trials,n/5);
      assert.ok(p.checkpoint.accepted>0&&variance(V)>0);
      average.push(mean(V));
      t.diagnostic(JSON.stringify({barostat,pressureGPa,n,meanV:mean(V),varianceV:variance(V),meanP:mean(P),
        accepted:p.checkpoint.accepted,trials:p.checkpoint.trials,kappa:variance(V)/(mean(V)*160.2176634*8.617333262145e-5*s.temperature)}));
    }
    assert.ok(average[1]<average[0]);
  }
});

test('36-site HCP Mg separates basal area and height, with zero changes on frozen axes',{skip},async t=>{
  for(const barostat of ['plane','normal','semi']){
    const p=await sampleEnsemble(mg,{...init,ensemble:'npt',barostat,steps:100,pressureGPa:1,tauPFs:200,compressibility:.028});
    const [a,b,c]=p.frame.cell;
    assert.ok(p.checkpoint.accepted>0);
    if(barostat==='normal')assert.deepEqual([a,b],mg.cell.slice(0,2));
    if(barostat==='plane')assert.deepEqual(c,mg.cell[2]);
    near(b[0]/a[0],-.5);
    near(b[1]/a[0],Math.sqrt(.75));
    t.diagnostic(JSON.stringify({barostat,accepted:p.checkpoint.accepted,a:a[0]/3,c:c[2]/2,c_a:c[2]*1.5/a[0]}));
  }
});

test('Au flexible SCR is covariant under a cyclic rotation, responds to signed shear and replays exactly',{skip},async t=>{
  const {frame:f}=await sampleEnsemble(au,{...init,steps:3});
  const rotate=([x,y,z])=>[z,x,y];
  const rotated={...f,cell:f.cell.map(rotate),atoms:f.atoms.map(a=>({...a,velocity:rotate(a.velocity),position:rotate(a.position)}))};
  const controls={...init,ensemble:'npt',thermostat:'csvr',start:'velocities',barostat:'stress',steps:80,
    barostatInterval:2,tauPFs:300,compressibility:.006,saveEvery:8};
  const plus=await archive(f,{...controls,sigmaXY:1.5});
  const minus=await archive(f,{...controls,sigmaXY:-1.5});
  const other=await archive(rotated,{...controls,sigmaYZ:1.5});
  const flex=await archive(f,{...controls,barostat:'flex'});
  const col=p=>p.tables.ensemble_cell.columns.indexOf('green_xy');
  const shear=p=>p.tables.ensemble_cell.rows.at(-1)[col(p)];
  const first=await archive(f,{...controls,sigmaXY:1.5,steps:39});
  const replay=await archive(f,{model,start:'resume',steps:41},{packet:first});
  assert.deepEqual(plus.settings.checkpoint,replay.settings.checkpoint);
  assert.deepEqual(plus.rows.at(-1).frame,replay.rows.at(-1).frame);
  const end=plus.rows.at(-1),rot=other.rows.at(-1);
  t.diagnostic(JSON.stringify({shearPositive:shear(plus),shearNegative:shear(minus),hydro:shear(flex),
    deltaEnergy:rot.energy-end.energy,deltaVolume:rot.volume-end.volume}));
  assert.ok(shear(plus)>shear(minus));
  near(end.energy,rot.energy,1e-7);
  near(end.volume,rot.volume,1e-7);
  end.frame.cell.forEach((a,i)=>rotate(a).forEach((x,j)=>near(x,rot.frame.cell[i][j],1e-8)));
});

test('Au NPT to NPH keeps velocities, controls the piston inertia, and conserves extended enthalpy',{skip},async t=>{
  const prep=await archive(au,{...init,ensemble:'npt',temperature:298.15,pressureGPa:.1});
  const f=prep.rows.at(-1).frame;
  for(const tauPFs of [400,800]){
    const max=[];
    for(const dt of [1,.5]){
      let error=0;
      await sampleEnsemble(f,{model,ensemble:'nph',pressureGPa:.1,tauPFs,start:'previous',dt,steps:100/dt},
        {packet:prep,onStep:p=>{
          if(!p.step)assert.deepEqual(p.frame,f);
          assert.equal(p.targetTemperature,null);
          near(p.invariant,p.potentialEnergy+p.kineticEnergy+.1*p.volume/160.2176634+p.pistonEnergy);
          error=Math.max(error,Math.abs(p.invariantDrift));
        }});
      max.push(error);
    }
    t.diagnostic(JSON.stringify({tauPFs,max,ratio:max[1]/max[0]}));
    near(max[1]/max[0],.25,.08);
  }
});
