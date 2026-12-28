import test from 'node:test';
import {runSummary} from '../web/structure/potential-run-summary.mjs';
import assert from 'node:assert/strict';
import {calculatorFrame,potentials} from '../web/structure/energy-calculator.mjs';
import {catalogue,settings,run} from '../web/structure/potential-bias.mjs';
import {KB,emptyHistory,deposit,adaptive,bias,gridAxis,weights,effective} from '../web/structure/potential-bias-history.mjs';
import {cellVolume,coordinate,centeredPositions,descriptors,novelty} from '../web/structure/potential-bias-cv.mjs';
import {random,volumeLog} from '../web/structure/potential-bias-dynamics.mjs';
import {combine,mbar,gridPair} from '../web/structure/potential-bias-umbrella.mjs';
import {exchangeLog,reduced} from '../web/structure/potential-bias-ensemble.mjs';
import {tica} from '../web/structure/potential-bias-learn.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const model='nep89',f=calculatorFrame({units:'angstrom',pbc:[true,true,true],cell:[[5,.2,0],[0,5.2,0],[.1,.3,5]],
  atoms:[[.2,.1,.4],[2.3,1,.1],[1.8,2.1,.8],[.5,2.3,1.6]].map(position=>({element:'Si',position}))});
const off=calculatorFrame({...f,cell:null,pbc:[false,false,false]});
function predict(frame){
  const {name,digest}=potentials[model],periodic=frame.pbc.every(Boolean);
  return {model:name,modelId:model,modelDigest:digest,energy:0,maxForce:0,rmsForce:0,forces:frame.atoms.map(()=>[0,0,0]),
    volume:periodic?cellVolume(frame):null,pressure:null,stress:null,frame};
}
async function execute(v,frame=f,packet){
  const s=settings(frame,{model,...v},{packet});
  const before=structuredClone(s);
  const r=await run(frame,s,{evaluate:predict});
  assert.deepEqual(s,before);
  const p=resultFromRun(r,frame);
  assert.ok(!('payload' in p.settings));
  const copy=await openResult(await resultArchive(p));
  assert.equal(JSON.stringify(copy.rows),JSON.stringify(p.rows));
  assert.equal(JSON.stringify(copy.tables),JSON.stringify(p.tables));
  return copy;
}
const resume=(packet,steps)=>execute({task:'biasResume',steps},packet.rows.at(-1).frame,packet);
function conditions(p,en=true){
  return Object.fromEntries(runSummary(p.settings,p.initial,en,p).map(g=>[g.name,Object.fromEntries(g.items)]));
}
test('two CV axes keep their own units, wall and recorded cell trials through a restart',async()=>{
  const base=await execute({task:'biasMeta',method:'wt',dim:'two',cv:'volume',cv2:'order',
    ensemble:'npt',interval:2,volumePercent:1.2,pressureGPa:-1.25,temperature:320,tauFs:40,steps:8,
    central:'Si',neighbor:'Si',sigma:1.5,sigma2:.03,walls:true,lower:20,upper:50,wallK:2,pace:2,burn:3,seed:0});
  const g=conditions(base),one=g['CV 1 · Volume per atom'],two=g['CV 2 · Mean local q₄²'];
  assert.equal(one['Kernel width'],'1.5 Å³/atom');
  assert.equal(one['Wall interval'],'20 → 50 Å³/atom');
  assert.equal(one['Wall stiffness'],'2 eV/(Å³/atom)²');
  assert.equal(two['Kernel width'],'0.03');
  assert.equal(two['Wall interval'],undefined);
  assert.equal(two['Center → neighbor'],'Si → Si');
  assert.equal(two['Full weight → cutoff'],'2.8 → 3.4 Å');
  assert.equal(g['Sampling dynamics']['Langevin time'],'40 fs');
  assert.equal(g['Sampling dynamics']['Random seed'],'0');
  assert.equal(g['Sampling dynamics']['Target pressure'],'-1.25 GPa');
  assert.equal(g['Sampling dynamics']['Volume trial stride'],'2 steps');
  assert.equal(g['Sampling dynamics']['Trial half-width'],'1.2 %');
  assert.equal(g['Bias history']['Samples used'],'5');
  assert.equal(g['Bias history']['Deposits in history'],'4');
  const continued=await resume(base,4),history=conditions(continued)['Bias history'];
  assert.equal(history['Steps in this run'],'4 steps');
  assert.equal(history['Step range'],'8 → 12');
  assert.equal(history['Samples used'],'4');
  assert.equal(history['Deposits in history'],'6');
  assert.equal(history['New deposits'],'2');
  assert.equal(history['Discard through step'],'3');
  assert.equal(conditions(continued,false)['集体变量 1 · 单原子体积']['核宽度'],'1.5 Å³/原子');
  assert.equal(conditions(continued)['Sampling dynamics']['Trial half-width (absolute)'],
    g['Sampling dynamics']['Trial half-width (absolute)']);
});

test('bias summaries use normalized CV definitions, omit inactive controls and refuse conflicting counts',async()=>{
  const p=await execute({task:'biasOpes',method:'explore',dim:'two',cv:'difference',sites1:'3 1 2',cv2:'distance',
    sites2:'4 1',sigma:.04,sigma2:.12,walls:true,lower:-.7,upper:.7,steps:6,pace:2,gamma:9,barrier:.2});
  Object.assign(p.settings,{height:1,sites1:'private/input',pressureGPa:5,interval:3});
  const g=conditions(p),a=g['CV 1 · Distance AB − AC'],b=g['CV 2 · Pair distance'];
  assert.equal(g.Bias.Method,'OPES Explore');
  assert.equal(g.Bias['Barrier scale'],'0.2 eV');
  assert.equal(g.Bias['Bias factor'],'9');
  assert.equal(g.Bias['Initial hill height'],undefined);
  assert.equal(a['Atom rows (A, B, C)'],'3 · 1 · 2');
  assert.equal(a['Wall stiffness'],'5 eV/Å²');
  assert.equal(b['Atom rows (A, B)'],'4 · 1');
  assert.equal(b['Kernel width'],'0.12 Å');
  assert.doesNotMatch(JSON.stringify(g),/private|GPa|Volume trial|trial half-width/i);
  p.tables.bias_support.rows[0][0]=1000;
  assert.equal(conditions(p)['Bias history']['Samples used'],undefined);
  assert.equal(conditions(p)['Bias history']['History data'],'Inconsistent record');
  const meta=await execute({task:'biasMeta',method:'meta',cv:'projection',site:2,direction:'0 -3 0',steps:6,pace:4});
  const q=conditions(meta);
  assert.equal(q.Bias.Method,'MetaD');
  assert.equal(q.Bias['Initial hill height'],'0.01 eV');
  assert.equal(q.Bias['Bias factor'],undefined);
  assert.equal(q['CV 1 · Projected displacement']['Moving atom row'],'2');
  assert.equal(q['CV 1 · Projected displacement']['Unit direction'],'0 · -1 · 0');
  assert.equal(q['Bias history']['Samples used'],'6');
  assert.equal(q['Bias history']['Deposits in history'],'1');
  meta.tables.hills.rows[0][0]=3;
  assert.equal(conditions(meta)['Bias history']['History data'],'Inconsistent record');
  const brief=await execute({task:'biasMeta',method:'meta',steps:2,pace:10});
  assert.equal(conditions(brief)['Bias history']['Deposits in history'],'0');
  const legacy=conditions({...meta,settings:{mode:'biasMeta',method:'wt',cvs:[{kind:'unknown'}]},tables:{}});
  assert.deepEqual(Object.keys(legacy),['Initial conditions','Bias']);
});

test('independent reproducible random streams are in the open unit interval',()=>{
  const a=random(1);
  for(let i=0;i<10000;i++){
    const u=a.uniform();
    assert.ok(u>0&&u<1);
    assert.ok(Number.isFinite(a.normal()));
  }
  assert.equal(random(a.state).normal(),a.normal());
});
test('input validation and bilingual descriptors',()=>{
  for(const [task,c] of Object.entries(catalogue)){
    assert.equal(c.group,'enhanced');
    assert.equal(new Set(c.fields.map(x=>x.key)).size,c.fields.length);
    assert.equal(c.title.length,2);
    for(const field of c.fields)assert.equal(field.label.length,2);
    if(!c.extra)assert.equal(settings(f,{task,model}).mode,task);
  }
  const invalid=[{steps:2.4},{cv:'distance',sites1:'1 1'},{cv:'difference',sites1:'1 2'},
    {cv:'progress',nodes:'C:/secret'},{cv:'volume'},{tauFs:.1},{seed:-1},{gamma:1},{dim:'two',cv2:'distance',sites2:'2 1'},
    {cv:'order',central:'Xe'},{cv:'order',inner:4,outer:3},{walls:true,lower:1,upper:0},
    {task:'biasExpanded',pressureGPa:0,highP:0},{task:'biasOpes',barrier:Infinity},{task:'biasResume'},{task:'biasBand'},
    {task:'biasUmbrella',dim:'two',windows1:10,windows2:4},{task:'biasUmbrella',dim:'two',first2:3,last2:3}];
  for(const v of invalid)assert.throws(()=>settings(f,{task:'biasMeta',model,...v}),e=>!!e.english);
  assert.throws(()=>settings(off,{task:'biasExpanded',model}));
  assert.throws(()=>settings({...f,atoms:f.atoms.map(a=>({...a,movable:[false,true,true]}))},{task:'biasExchange',model}));
  assert.equal(settings(f,{task:'biasMeta',model,gamma:NaN,method:'meta',unused:'credential'}).unused,undefined);
});
test('all CV derivatives with triclinic strain, self images and translations',()=>{
  const shell={inner:1.5,outer:3.6};
  const list=[{kind:'distance',indices:[0,1]},{kind:'difference',indices:[0,1,2]},{kind:'volume'},
    {kind:'order',...shell},{kind:'coordination',...shell},{kind:'coordination',inner:4.9,outer:5.8},
    {kind:'projection',i:1,ref:[0,0,0],direction:[1,0,0]},
    {kind:'progress',i:1,ref:[1,-.5,0],nodes:[[0,0,0],[.7,.3,.4],[1,1,1]],width:.9},
    {kind:'band',nodes:[centeredPositions(f),centeredPositions(displace(f,1,2,.5))],width:.3},
    {kind:'entropy',...shell,refs:descriptors(displace(f,0,0,.1),shell).groups.map(a=>a.y),bandwidth:.3},
    {kind:'similarity',...shell,reference:descriptors(displace(f,0,0,.1),shell).avg,bandwidth:.3},
    {kind:'tica',...shell,coeff:[.6,.1,-.7,.9,-2,1],mean:[0,0,1,1,1,0]}];
  let worst=0;
  for(const cv of list){
    const {value,gradient,strain}=coordinate(f,cv),h=2e-6;
    const val=g=>coordinate(g,cv).value;
    for(let k=0;k<3;k++){
      near(gradient.reduce((t,g)=>t+g[k],0),0);
      for(let i=0;i<f.atoms.length;i++){
        const slope=(val(displace(f,i,k,h))-val(displace(f,i,k,-h)))/(2*h);
        worst=Math.max(worst,Math.abs(slope-gradient[i][k]));
        near(slope,gradient[i][k],1e-6);
      }
      for(let j=0;j<3;j++){
        const slope=(val(strainFrame(f,k,j,h))-val(strainFrame(f,k,j,-h)))/(2*h);
        worst=Math.max(worst,Math.abs(slope-strain[k][j]));
        near(slope,strain[k][j],1e-6);
      }
    }
    const moved=structuredClone(f);
    for(const a of moved.atoms)a.position=a.position.map(x=>x+7);
    near(val(moved),value);
    if(['order','coordination','entropy','tica','volume'].includes(cv.kind)){
      moved.atoms.reverse();moved.atoms[0].position=moved.atoms[0].position.map((x,i)=>x+moved.cell[0][i]);
      near(val(moved),value);
    }
  }
  console.log('maximum coordinate derivative error',worst);
});
function displace(f,i,k,h){const g=structuredClone(f);g.atoms[i].position[k]+=h;return g;}
function strainFrame(f,k,j,h){
  const g=structuredClone(f);
  for(const a of [...g.cell,...g.atoms.map(a=>a.position)])a[j]+=a[k]*h;
  return g;
}
test('analytic static, tempered and OPES heights, explicit O(n²) Z and total gradients',()=>{
  for(const method of ['meta','wt','opes','explore']){
    const s={method,cvs:[{kind:'distance',indices:[0,1]},{kind:'coordination',inner:2,outer:3.8}],sigma:[.2,.3],
      temperature:300,gamma:5,height:.02,barrier:.4,walls:true,lower:2.5,upper:4,wallK:1};
    const h=emptyHistory();
    for(const [j,x] of [[2.2,3],[2.2,3],[2.5,3.4],[2.3,2.8]].entries()){
      const prior=adaptive(h,s,x).energy;
      const k=deposit(h,s,x,prior,j+1);
      if(method==='meta')near(k.height,.02);
      if(method==='wt'&&j===1)near(k.height,.02*Math.exp(-.02/(4*KB*300)));
      if(k.logZ!=null){
        near(k.logW,method==='explore'?0:prior/(KB*300));
        let z=0;
        const w=weights(h.kernels.map(t=>t.logW));
        h.kernels.forEach(t=>h.kernels.forEach((q,i)=>{
          const d2=((t.x[0]-q.x[0])/.2)**2+((t.x[1]-q.x[1])/.3)**2;
          z+=w[i]*Math.exp(-.5*d2)/w.length;
        }));
        near(Math.exp(k.logZ),z);
      }
    }
    const b=bias(f,s,h),eps=1e-6;
    const e=g=>bias(g,s,h).energy;
    near((e(displace(f,1,0,-eps))-e(displace(f,1,0,eps)))/(2*eps),b.forces[1][0]);
    near((e(strainFrame(f,0,0,eps))-e(strainFrame(f,0,0,-eps)))/(2*eps),b.strain[0][0]);
  }
});
test('three segments restart exactly in 1D and 2D, including accepted MC volumes and connector hills',async()=>{
  for(const [method,opt] of [['meta',{cv:'projection'}],['wt',{dim:'two',cv:'volume',cv2:'order',ensemble:'npt',interval:1}],
    ['opes',{cv:'progress',nodes:'0 0 0\n.3 .3 0',dim:'two',cv2:'distance',sites2:'1 2'}],['explore',{}]]){
    const args={task:['wt','meta'].includes(method)?'biasMeta':'biasOpes',method,pace:2,seed:55,...opt};
    const full=await execute({...args,steps:13});
    const p=await execute({...args,steps:6}),q=await resume(p,3),r=await resume(q,4);
    assert.deepEqual(r.rows.at(-1).frame,full.rows.at(-1).frame);
    assert.equal(r.rows.at(-1).timeFs,6.5);
    assert.deepEqual(r.tables.hills??r.tables.opes_kernels,full.tables.hills??full.tables.opes_kernels);
    assert.deepEqual(r.tables.bias_checkpoint.rows[0].slice(1),full.tables.bias_checkpoint.rows[0].slice(1));
    assert.equal(r.tables.bias_support.rows[0][0],4);
    const g=conditions(r);
    assert.equal(g['Bias history']['Samples used'],'4');
    assert.equal(g['Bias history']['New deposits'],'2');
    assert.equal(g['Sampling dynamics']['Random state'],'Continued from previous run');
    assert.equal(g['Sampling dynamics']['Random seed'],undefined);
    if(method==='opes'){
      const cv=g['CV 1 · Site path progress'];
      assert.equal(cv['Path nodes'],'2');
      assert.equal(cv['Smoothing width'],'0.4 Å');
      assert.equal(cv['Kernel width'],'0.1');
      assert.equal(g['CV 2 · Pair distance']['Kernel width'],'0.1 Å');
    }
    assert.ok(full.rows.every(a=>a.energy===0&&a.forces.flat().every(x=>x===0)));
    assert.ok(full.tables.bias_forces.rows.some(a=>a.slice(2,5).some(x=>x!==0)));
    if(opt.ensemble==='npt')assert.ok(full.rows.some(r=>r.volumeMove===1));
    if(method==='meta')assert.ok(!r.tables.bias_weights);
    else {
      near(r.tables.bias_weights.rows.reduce((t,a)=>t+a.at(-1),0),1);
      for(const row of full.tables.bias_blocks.rows){
        const [ref,a,z,drift]=row.slice(-4);
        if(ref){near(a,0);near(z,0);}
        if(a===null||z===null)assert.equal(drift,null);else near(drift,z-a);
      }
    }
    assert.ok(full.tables.bias_surface.rows.some(a=>a[0]===null&&a.at(-1)===null&&a.at(-2)===null));
    const bad=structuredClone(q);(bad.tables.hills??bad.tables.opes_kernels).rows.at(-1)[1]++;
    await assert.rejects(resume(bad,1));
    const changed=structuredClone(q);changed.models[0].sha256='0'.repeat(64);
    await assert.rejects(resume(changed,1));
  }
});
test('WT offset uses only earlier hills and attains the direct midpoint integral',async()=>{
  const gamma=6,kT=KB*300;
  const p=await execute({task:'biasMeta',steps:11,pace:2,gamma,sigma:.15,height:.025,burn:3});
  const [[,lo,hi,n]]=p.tables.bias_quadrature.rows;
  for(const [,step,v,offset,logW] of p.tables.bias_weights.rows){
    let top=0,bottom=0;
    for(let i=0;i<n;i++){
      const x=lo+(i+.5)*(hi-lo)/n;
      let V=0;
      for(const [t,c,sigma,h] of p.tables.hills.rows)
        if(t<step)V+=h*Math.exp(-.5*((x-c)/sigma)**2);
      bottom+=Math.exp(V/((gamma-1)*kT));top+=Math.exp(gamma*V/((gamma-1)*kT));
    }
    near(offset,kT*Math.log(top/bottom),1e-12);
    near(logW,(v-offset)/kT,1e-12);
  }
});
test('MBAR Newton and independently iterated partition functions agree for five asymmetric windows',()=>{
  const u=[-2,-1,0,1,2].flatMap((center,i)=>Array.from({length:30+i},(_,j)=>
    [-2,-1,0,1,2].map(c=>(center+.5*Math.cos(j)-c)**2)));
  const counts=[30,31,32,33,34],fitted=mbar(u,counts);
  assert.ok(fitted.converged);
  let Z=counts.map(()=>1);
  const B=u.map(v=>v.map(x=>Math.exp(-x)));
  for(let t=0;t<500;t++){
    const den=B.map(row=>row.reduce((sum,b,i)=>sum+b*counts[i]/Z[i],0));
    Z=counts.map((_,i)=>B.reduce((sum,row,n)=>sum+row[i]/den[n],0));
    Z=Z.map(v=>v/Z[0]);
  }
  Z.forEach((z,i)=>near(fitted.f[i],-Math.log(z),1e-8));
});
test('exact WHAM and MBAR for two discrete energies with analytic weights, no PMF on disconnection',()=>{
  // Unbiased degeneracies (1,2), relative penalty ln(2). Window counts
  // respectively (2,2) and (1,4) give P(0)=1/3, P(1)=2/3.
  const groups=[[0,0,1,1],[0,1,1,1,1]],axis=gridAxis([-.5,1.5],2);
  for(const method of ['mbar','wham']){
    const a=combine(groups,[0,1],2*Math.log(2),1,axis,method);
    assert.equal(a.fit.converged,true);
    near(a.p[0],1/3);near(a.pmf[0],Math.log(2));near(a.fit.f[1],Math.log(4/5));
    near(a.matrix[0][1],.7);
    const b=combine([[0,0],[1,1]],[0,1],1,1,axis,method);
    assert.equal(b.connected,false);assert.equal(b.pmf,undefined);
  }
  near(mbar([[0,1],[0,1],[0,1]],[1,2]).f[1],1);
  near(effective(weights([-1e6,-1e6,-1e7])),2);
  const coarse=combine([[0],[1]],[0,1],1e5,1,gridAxis([0,1],1),'mbar');
  assert.equal(coarse.matrix[0][1],1);
  assert.equal(coarse.connected,false);assert.equal(coarse.pmf,undefined);
});
test('rectangular umbrella PMF equals independent discrete marginals, with both bias components archived',async()=>{
  const axis=gridAxis([-.5,1.5],2),pairs=(a,b)=>a.flatMap(x=>b.map(y=>[x,y]));
  const counts=[[0,0,1,1],[0,1,1,1,1]],centers=pairs([0,1],[0,1]);
  const groups=centers.map(([i,j])=>pairs(counts[i],counts[j]));
  for(const method of ['wham','mbar']){
    const out=combine(groups,centers,Array(2).fill(2*Math.log(2)),1,gridPair(axis,axis),method);
    out.p.forEach((v,i)=>near(v,[1/9,2/9,2/9,4/9][i]));
    const packet=await execute({task:'biasUmbrella',method,dim:'two',cv2:'distance',sites2:'1 3',
      first:2.2,last:2.3,first2:2.5,last2:2.6,windows1:2,windows2:2,spring:2,spring2:3,bins:4,steps:12,repeats:0});
    assert.equal(packet.tables.bias_pmf.rows.length,16);
    assert.equal(packet.tables.bias_overlap.rows.filter(a=>a[3]).length,4);
    for(const row of packet.tables.bias_samples.rows){
      const [,,x0,y0]=packet.tables.bias_windows.rows[row[2]-1];
      near(row[5],(row[3]-x0)**2+1.5*(row[4]-y0)**2);
    }
  }
});
test('saved umbrella windows distinguish units and count retained steps from each segment and bin table',async()=>{
  for(const method of ['mbar','wham']){
    const p=await execute({task:'biasUmbrella',method,dim:'two',ensemble:'npt',cv2:'volume',
      first:2.44,last:2.33,first2:31,last2:33,windows1:2,windows2:3,spring:2,spring2:.25,
      temperature:312,interval:2,steps:8,burn:3,bins:4,repeats:0});
    const c=conditions(p),u=c['Umbrella windows'],t=c['Recorded samples'];
    assert.equal(u.Estimator,method.toUpperCase());assert.equal(u.Windows,'2 × 3 = 6');
    assert.equal(u['Discard per window'],'3 steps');assert.equal(u['Steps per window'],'8 steps');
    assert.equal(u['Bootstrap draws'],'0');assert.ok(!('Block length' in u));
    assert.equal(c['CV 1 · Pair distance']['Window centers'],'2.44 → 2.33 Å');
    assert.equal(c['CV 1 · Pair distance']['Spring constant'],'2 eV/Å²');
    assert.equal(c['CV 2 · Volume per atom']['Window centers'],'31 → 33 Å³/atom');
    assert.equal(c['CV 2 · Volume per atom']['Spring constant'],'0.25 eV/(Å³/atom)²');
    assert.equal(c['Sampling dynamics'].Ensemble,'NPT');
    assert.equal(t['Samples per window'],'5');assert.equal(t['Total samples'],'30');
    assert.equal(conditions(p,false)['实测留样']['总留样数'],'30');
    assert.ok(!('Bias history' in c));
    assert.ok(!('Recorded samples' in conditions({settings:p.settings,initial:p.initial})));
    const flipped=structuredClone(p);
    for(const k of ['bias_windows','bias_samples','bias_pmf']){
      flipped.tables[k].columns.reverse();flipped.tables[k].rows.forEach(r=>r.reverse());
    }
    assert.deepEqual(conditions(flipped),c);
    const partial=structuredClone(p);delete partial.tables.bias_samples;
    assert.deepEqual(conditions(partial)['Recorded samples'],{'Window data':'Missing tables'});
    const invalid=structuredClone(p);invalid.settings.cvs[1]=null;
    assert.deepEqual(conditions(invalid)['Recorded samples'],{'Window data':'Inconsistent record'});
    for(const breakRecord of [
      q=>q.tables.bias_windows.rows[1][2]+=.1,
      q=>q.tables.bias_windows.rows[2][3]+=.01,
      q=>q.tables.bias_windows.rows[1][7]=5,
      q=>q.tables.bias_windows.rows[2][10]=3,
      q=>q.tables.bias_windows.rows[1][6]++,
      q=>q.tables.bias_samples.rows[20][1]++,
      q=>q.tables.bias_samples.rows[20][2]--,
      q=>q.tables.bias_samples.rows[20][3]+=.1,
      q=>q.tables.bias_samples.rows[20][8]+=.1,
      q=>q.tables.bias_pmf.rows[0][3]++,
      q=>q.rows[8].step=3,
      q=>q.segments[0].count=7
    ]){
      const q=structuredClone(p);breakRecord(q);
      assert.deepEqual(conditions(q)['Recorded samples'],{'Window data':'Inconsistent record'});
    }
  }
});
test('umbrella reports block intervals when overlap is present and preserves band frames',async()=>{
  for(const method of ['mbar','wham']){
    const p=await execute({task:'biasUmbrella',first:2.25,last:2.35,windows:3,steps:40,method,bins:4,block:2,repeats:50});
    assert.equal(p.tables.bias_fit.rows[0][1],1);
    const summary=conditions(p);
    assert.equal(summary['Umbrella windows']['Block length'],'2 steps');
    assert.equal(summary['Recorded samples']['Total samples'],'120');
    assert.equal(summary['Recorded samples']['PMF fit'],'Converged');
    assert.equal(p.tables.bias_samples.rows.length,123);
    assert.ok(p.tables.bias_pmf.rows.some(a=>a[4]!==null&&a[5]!==null&&a[6]>=a[5]));
  }
  const images=[f,displace(f,0,0,.15),displace(f,0,0,.3)];
  const p=resultFromRun({settings:{model,mode:'cineb'},tables:{},series:[images.map(predict)],
    summaries:[{points:images.map((_,step)=>({step,image:step}))}]},f);
  const q=await execute({task:'biasBand',width:.1,steps:3},images.at(-1),p);
  assert.equal(q.segments.length,3);
  const band=conditions(q);
  assert.equal(band['CV 1 · Band progress']['Smoothing width'],'0.1 Å');
  assert.equal(band['CV 1 · Band progress']['Spring constant'],'4 eV');
  assert.equal(band['Sampling dynamics'].Ensemble,'NVT');
  assert.equal(band['Recorded samples']['Samples per window'],'3');
  assert.equal(band['Recorded samples']['PMF fit'],'Disconnected windows');
  assert.ok(q.rows[0].warnings.includes('biasDisconnected'));
  assert.ok(q.tables.bias_pmf.rows.every(a=>a[4]===null));
  const params={task:'biasReference',ensemble:'npt',interval:1,inner:1.5,outer:3.5,steps:6,pace:2};
  const whole=await execute(params,images.at(-1),p);
  near(whole.tables.bias_samples.rows[0][4],1);
  assert.ok(whole.tables.bias_samples.rows[0][3]<1);
  const start=await execute({...params,steps:3},images.at(-1),p);
  const restarted=await resume(start,3);
  assert.deepEqual(restarted.rows.at(-1).frame,whole.rows.at(-1).frame);
  assert.deepEqual(restarted.tables.hills,whole.tables.hills);
  const axes=conditions(restarted);
  assert.equal(axes['CV 1 · Endpoint similarity']['Reference endpoint'],'First frame');
  assert.equal(axes['CV 2 · Endpoint similarity']['Reference endpoint'],'Last frame');
  assert.equal(axes['CV 1 · Endpoint similarity']['Descriptor bandwidth'],'1');
  const duplicate=structuredClone(p);duplicate.rows.at(-1).frame=images[0];
  await assert.rejects(execute(params,images[0],duplicate));
});
test('temperature exchange detailed balance, roundtrips and NPT state support',async()=>{
  near(exchangeLog(300,600,1,2),-1/(600*KB));
  near(volumeLog(4,100,1,.01,300,2),3*Math.log(1.01)-(.01+2/160.2176634)/(300*KB));
  near(volumeLog(4,101,-1,-.01,300,2),-volumeLog(4,100,1,.01,300,2));
  near(reduced({temperature:300,pressure:2},{energy:1,volume:161.2176634},{energy:0,volume:1}),3/(300*KB));
  const ex=await execute({task:'biasExchange',exchange:1,replicas:3,steps:12},off);
  assert.ok(ex.tables.bias_swaps.rows.every(a=>a.at(-1)===1));
  assert.ok(ex.tables.bias_trips.rows.every(a=>a[1]>=1));
  const m=await execute({task:'biasExpanded',replicas:2,pressures:2,pilot:20,steps:180,exchange:1,interval:2,highP:.001});
  assert.equal(m.tables.bias_pilot_fit.rows[0][2],1);
  assert.equal(m.tables.bias_grid.rows.length,4);
  assert.ok(m.tables.bias_grid.rows.some(a=>a[6]===1));
  const poor=await execute({task:'biasExpanded',replicas:2,pressures:2,pilot:4,steps:6});
  assert.ok(poor.tables.bias_grid.rows.every(a=>a[6]===0&&a[7]===null&&a[8]===null));
});
test('tICA holds out the second trajectory, handles singular features and biases only after replay',async()=>{
  const a=tica([[1,2],[2,4],[3,6],[4,8]],1);
  assert.equal(a.rank,1);near(a.lambda,5/11);
  near(novelty([1,1],[[1,1],[1,1]],.5).value,-Math.log(2));
  const p=await execute({task:'biasTrajectories',steps:14});
  assert.notDeepEqual(p.rows[1].frame,p.rows[16].frame);
  await assert.rejects(execute({task:'biasLearned'},f,p));
  const q=await execute({task:'biasLearn',lag:2},p.rows.at(-1).frame,p);
  const repeated=structuredClone(p);
  for(let i=0;i<15;i++)repeated.rows[i+15].frame=repeated.rows[i].frame;
  await assert.rejects(execute({task:'biasLearn',lag:2},repeated.rows.at(-1).frame,repeated));
  const warm=structuredClone(p);
  for(const row of warm.rows.slice(15))row.targetTemperature=600;
  await assert.rejects(execute({task:'biasLearn',lag:2},warm.rows.at(-1).frame,warm));
  const other=structuredClone(p);
  for(const r of other.rows.slice(15))r.frame.atoms[0].position[2]+=.1;
  const r=await execute({task:'biasLearn',lag:2},other.rows.at(-1).frame,other);
  assert.deepEqual(r.tables.tica_coefficients,q.tables.tica_coefficients);
  assert.deepEqual(r.tables.entropy_reference,q.tables.entropy_reference);
  assert.notDeepEqual(r.tables.bias_replay,q.tables.bias_replay);
  for(const learned of ['tica','entropy']){
    const args={task:'biasLearned',learned,pace:2,height:.0001,sigma:2,steps:8};
    const full=await execute(args,q.rows.at(-1).frame,q);
    const first=await execute({...args,steps:4},q.rows.at(-1).frame,q);
    const end=await resume(first,4);
    const g=conditions(end);
    assert.equal(g.Bias.Method,'WT-MetaD');
    assert.equal(g['Sampling dynamics'].Ensemble,'NVT');
    if(learned==='entropy')assert.equal(g['CV 1 · Mean local information entropy']['Kernel width'],'2 nat');
    else assert.equal(g['CV 1 · Linear tICA']['Kernel width'],'2');
    assert.deepEqual(end.rows.at(-1).frame,full.rows.at(-1).frame);
  }
});
