import test from 'node:test';
import assert from 'node:assert/strict';
import {methodSettings,runStudy,methodExtra,needsPotential} from '../web/structure/potential-research.mjs';
import {resultFromRun,resultArchive,openResult,resultTables} from '../web/structure/potential-results.mjs';
import {potentials,calculatorFrame} from '../web/structure/energy-calculator.mjs';
import {KB} from '../web/structure/potential-ensemble-bath.mjs';
import {chartOptions,primaryCurve,makeCurve} from '../web/structure/potential-curves.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {noticeIndex} from '../web/structure/potential-notices.mjs';
import {track,projection,assignment} from '../web/structure/potential-kinetics-matching.mjs';
import {catalogue,resultFacts,noticeTitles} from '../web/structure/potential-kinetics.mjs';

// Synthetic, non-material observations and zero-force ballistic trajectories.
// Separate tests use actual NEP89 predictions from local model files.
const model='nep89';
const base=calculatorFrame({units:'angstrom',pbc:[true,true,true],cell:[[8,0,0],[0,8,0],[0,0,8]],
  atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[2.5,0,0]}]});
const predict=f=>({frame:f,modelId:model,model:'analytic fixture',modelDigest:potentials[model].digest,
  energy:0,forces:f.atoms.map(()=>[0,0,0]),volume:f.pbc.every(Boolean)?512:null});
const anchor=(frame=base)=>resultFromRun({settings:{mode:'single',model},
  series:[[predict(frame)]],summaries:[{points:[{step:0}]}]},frame);
const packet=anchor();
const off=()=>{throw Error('Unexpected model call')};
const config=(task,v,p=packet)=>methodSettings(base,{model,task,...v},{packet:p});
async function replay(task,v,p=packet,evaluate=off){
  const run=await runStudy(base,config(task,v,p),{evaluate});
  const q=await openResult(await resultArchive(resultFromRun(run,base)));
  if(methodExtra({task,...v})==='packet'){
    assert.equal(q.settings.packetId,p.id);
    for(const key of ['payload','energyModes','channels','targetRows'])assert.ok(!(key in q.settings));
    if(v.channels||v.energyModes||v.targetRows)assert.match(q.settings.dataDigest,/^[0-9a-f]{64}$/);
  }
  return q;
}
const manual={spectra:'manual',verified:true,energyModes:'0 2 3 4\n0.5 -1 3 4\n0 2 3 4'};
const close=(x,y,tol=1e-10)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol,x+' vs '+y);
const bilingual=e=>!!e.english&&/[\u3400-\u9fff]/.test(e.message);
const table=(p,key)=>p.tables[key].rows;
const warns=(p,key)=>assert.ok(p.rows.every(r=>r.warnings.includes(key)),key);

test('Study registry, local-only branches and concise bilingual notices',()=>{
  for(const [task,values,extra,needs] of [
    ['harmonicRate',{},'packet',true],['harmonicRate',manual,'packet',false],
    ['committor',{},undefined,true],['jumpNetwork',{},'packet',false],
    ['modeSoftening',{},undefined,true],['modeSoftening',{volumeInput:'qha'},'packet',false],
    ['freeEnergyCorrection',{},'packet',false]
  ]){
    assert.equal(methodExtra({task,...values}),extra);
    assert.equal(needsPotential({task,...values}),needs);
    if(extra)assert.throws(()=>config(task,values,null),bilingual);
  }
  for(const en of [true,false]){
    const tr=(zh,eng)=>en?eng:zh,idx=noticeIndex(tr);
    for(const key of Object.keys(noticeTitles)){
      const {label,text}=idx.get(key);
      assert.ok(label&&label.length<=(en?52:20),key+' '+label);
      assert.ok(text.length>label.length,key);
      assert.equal(/[\u3400-\u9fff]/.test(label),!en,key);
    }
  }
  for(const spec of Object.values(catalogue))assert.ok(spec.fields.every(f=>f.label.every(Boolean)));
});

test('T15 • a THz product ratio leaves exactly one factor of 10¹², with directional barriers',async()=>{
  const before=structuredClone(packet);
  const r=await replay('harmonicRate',{...manual,tempPoints:3,endK:500,
    energyModes:'0 2 3 4\r\n0.5 -1 3 4\r\n0.2 4 3 4'});
  assert.deepEqual(packet,before);
  assert.deepEqual(table(r,'htst_rates').map(a=>a[0]),[300,400,500]);
  for(const [T,ea,eb,pa,pb,ka,kb,la,lb,ok] of table(r,'htst_rates')){
    close(ea,.5);close(eb,.3);close(pa/1e12,2);close(pb/1e12,4);
    close(ka/(2e12*Math.exp(-.5/(KB*T))),1);close(kb/(4e12*Math.exp(-.3/(KB*T))),1);
    close(Math.log10(ka),la);close(Math.log10(kb),lb);assert.equal(ok,1);
  }
  warns(r,'htst_manual');warns(r,'htst_classical');
  const cold=await replay('harmonicRate',{...manual,temperature:1});
  const [row]=table(cold,'htst_rates');
  assert.equal(row[5],null);assert.ok(row[7]<-1000);warns(cold,'htst_range');
});

test('T15 • even a single bad stationary spectrum withholds both rates and prevents chaining',async()=>{
  for(const [i,line,why] of [
    [0,'0 -2 3 4','htst_spectrum'],[1,'0.5 -2 -1 3','htst_spectrum'],[1,'0.5 2 1 3','htst_spectrum'],
    [1,'0.5 -1 0 3','htst_spectrum'],[2,'0 .05 2 3','htst_spectrum'],[2,'0.5 1 2 3','htst_barrier']
  ]){
    const lines=manual.energyModes.split('\n');lines[i]=line;
    const r=await replay('harmonicRate',{...manual,energyModes:lines.join('\n')});
    warns(r,why);
    assert.deepEqual(table(r,'htst_rates')[0].slice(3),[null,null,null,null,null,null,0]);
    assert.throws(()=>config('jumpNetwork',{networkMode:'chain'},r),bilingual);
  }
});

test('T15 • isolated diatomics omit two rotational modes, malformed inputs fail preflight and worker',async()=>{
  const frame={...base,pbc:[false,false,false],cell:null};
  const r=await replay('harmonicRate',{...manual,energyModes:'0 5\n1 -2\n0 6'},anchor(frame));
  assert.deepEqual(table(r,'htst_stationary').map(a=>a.slice(5,8)),[[3,2,1],[3,2,1],[3,2,1]]);
  close(table(r,'htst_rates')[0][3]/1e12,5);
  for(const v of [{verified:false},{energyModes:'0 3'},{temperature:NaN},{tempPoints:2,endK:300},
    {energyModes:'0 2 -Infinity 3\n1 2 3 4\n0 2 3 4'},{energyModes:'0 2 3 4\n0.5 -1 3 4'}]){
    assert.throws(()=>config('harmonicRate',{...manual,...v}),bilingual);
  }
  const s=config('harmonicRate',manual);s.energyModes='broken';
  await assert.rejects(runStudy(base,s,{evaluate:off}),bilingual);
});

const ballistic={coordinate:'x',lowerA:2.499,upperB:2.501,steps:10,shots:128,saveEvery:10};
test('T16 • first hit checked every step, COM constrained Maxwell draws, striding changes only output',async()=>{
  const one=await replay('committor',ballistic,null,predict);
  const full=await replay('committor',{...ballistic,saveEvery:1},null,predict);
  const metrics=p=>table(p,'shooting_hits').map(a=>a.slice(1));
  assert.deepEqual(metrics(one),metrics(full));
  const [a,b,u,pa,pb,pu,fraction,lo,hi,min,max,start,drift]=table(one,'shooting_summary')[0];
  assert.deepEqual([a,b,u],[60,62,6]);close(pa+pb+pu,1);close(fraction,b/(a+b));
  close(min,b/128);close(max,(b+u)/128);assert.ok(lo<.5&&hi>.5);
  close(start,2.5);close(drift,0);warns(one,'shoot_unresolved');
  const temperatures=[];
  for(const [i,seg] of one.segments.entries()){
    const first=one.rows[seg.start],last=one.rows[seg.start+seg.count-1],hit=table(one,'shooting_hits')[i];
    temperatures.push(first.temperature);
    const [v,w]=first.frame.atoms.map(a=>a.velocity);
    v.forEach((x,k)=>close(x+w[k],0));
    const dx=(w[0]-v[0])*.5;
    close(hit[7],start+dx*last.step);
    const before=start+dx*(last.step-1);
    assert.ok(before>ballistic.lowerA&&before<ballistic.upperB);
    assert.equal(hit[2],+(hit[7]<=ballistic.lowerA));assert.equal(hit[3],+(hit[7]>=ballistic.upperB));
    assert.equal(hit[0],last.index);assert.equal(hit[5],last.step);
    assert.equal(seg.count,2);
  }
  assert.ok(Math.max(...temperatures)-Math.min(...temperatures)>300);
  close(temperatures.reduce((a,b)=>a+b)/temperatures.length,300,60);
});

test('T16 • all unresolved leaves resolved fraction and confidence bounds blank, never assigns 1/2',async()=>{
  const p=await replay('committor',{steps:1,shots:8},null,predict);
  assert.deepEqual(table(p,'shooting_summary')[0].slice(0,11),[0,0,8,0,0,1,null,null,null,0,1]);
  const many=await replay('committor',{steps:1,shots:193},null,predict);
  warns(many,'shoot_plot');
  assert.equal(table(many,'shooting_hits').length,193);
  assert.equal(table(many,'shooting_summary')[0][2],193);
  const periodic=structuredClone(base);
  periodic.atoms[1].position[0]+=8;
  const s=methodSettings(periodic,{task:'committor',model,steps:1,shots:2});
  const run=await runStudy(periodic,s,{evaluate:predict});
  close(run.tables.shooting_summary.rows[0][11],2.5);
  for(const v of [{lowerA:2.5},{upperB:2.5},{lowerA:-1},{atomB:1},{atomA:3},{steps:5000,shots:500}]){
    assert.throws(()=>config('committor',v),bilingual);
  }
  const abort=new AbortController();
  await assert.rejects(runStudy(base,config('committor',{}),{signal:abort.signal,evaluate:f=>{
    abort.abort();return predict(f);
  }}),{name:'AbortError'});
});

const symmetric={channels:'1 1 2 0 0 1e9\n1 1 -2 0 0 1e9',walkers:4096};
test('T17 • symmetric periodic walk recovers D=k a² and Poisson jump counts in seconds',async()=>{
  const p=await replay('jumpNetwork',symmetric);
  const q=await replay('jumpNetwork',{...symmetric,timeMode:'seconds',durationSec:5e-8,intervals:7});
  assert.deepEqual(table(p,'kmc_diffusion').at(-1),table(q,'kmc_diffusion').at(-1));
  const [t,jumps,msd,centered,D]=table(p,'kmc_diffusion').at(-1);
  close(t,5e-8,1e-20);close(jumps,100,.8);close(msd,400,20);close(centered,400,20);close(D,4e-7,2e-8);
  assert.equal(table(p,'kmc_diffusion')[0][4],null);
  assert.deepEqual(table(p,'kmc_edges').map(r=>r[7]),[2,1]);
  close(table(p,'kmc_states')[0][3],1);
  assert.ok(!p.rows[0].warnings.includes('kmc_balance'));
});

test('T17 • alternating HTST chain respects rate row, residence probabilities and rate identities',async()=>{
  const rates=await replay('harmonicRate',{...manual,tempPoints:2,energyModes:'0 2 3 4\n.5 -1 3 4\n0 4 3 4'});
  const v={networkMode:'chain',rateRow:2,walkers:5000,waits:180};
  const p=await replay('jumpNetwork',v,rates),row=table(rates,'htst_rates')[1];
  const [ka,kb]=row.slice(5,7),expected=2*ka*kb/(ka+kb)*4e-16;
  const last=table(p,'kmc_diffusion').at(-1);
  close(last[4]/expected,1,.06);close(last.at(-1),900);
  close(table(p,'kmc_states')[0][3],kb/(ka+kb),.004);
  assert.deepEqual(table(p,'kmc_edges').map(r=>r[6]),[ka,ka,kb,kb]);
  assert.throws(()=>config('jumpNetwork',{...v,rateRow:3},rates),bilingual);
  const cooling=await replay('harmonicRate',{...manual,temperature:500,tempPoints:2,endK:300});
  assert.equal(config('jumpNetwork',v,cooling).mode,'jumpNetwork');
  for(const edit of [
    p=>table(p,'htst_rates')[1][6]*=2,
    p=>table(p,'htst_stationary')[1][3]+=.01,
    p=>table(p,'htst_modes')[4][3]*=-1,
    p=>table(p,'htst_modes').pop(),
    p=>p.settings.endK=600,
    p=>p.tables.htst_stationary.columns[8]='wrong_column',
    p=>delete p.tables.htst_modes
  ]){
    // Rebuild a perfectly readable ZIP with internally inconsistent tables.
    const altered=structuredClone(rates);edit(altered);
    const reopened=await openResult(await resultArchive(altered));
    assert.throws(()=>config('jumpNetwork',v,reopened),bilingual);
  }
});

test('T17 • missing reverse edges, trapping and irreversible cycles are explicit, disconnected networks rejected',async()=>{
  const p=await replay('jumpNetwork',{channels:'1 2 1 0 0 1e9'});
  for(const code of ['kmc_reverse','kmc_trap','kmc_sparse'])warns(p,code);
  assert.equal(table(p,'kmc_edges')[0][7],null);
  const last=table(p,'kmc_diffusion').at(-1);
  assert.deepEqual(last.slice(1,5),[1,1,0,0]);
  close(table(p,'kmc_states').reduce((a,r)=>a+r[3],0),1);
  const driven=await replay('jumpNetwork',{channels:'1 1 1 0 0 2e9\n1 1 -1 0 0 1e9'});
  warns(driven,'kmc_balance');assert.ok(!driven.rows[0].warnings.includes('kmc_reverse'));
  for(const channels of ['1 1 0 0 0 1e9','1 1 1 0 0 0','1 1 1 0 0 1e-999','1 1 0 1 0 1e9',
    '1 2 1 0 0 1e9\n3 4 1 0 0 1e9','1 2 1 0 0 1e9\n1 2 1 0 0 2e9','1 1 1 0 0 0x10']){
    assert.throws(()=>config('jumpNetwork',{channels}),bilingual);
  }
  assert.throws(()=>config('jumpNetwork',{...symmetric,waits:1e6}),bilingual);
});

const pair=(volume,u,v,theta=0)=>({volume,modes:[
  {mode:1,frequency:u,real:[Math.cos(theta),Math.sin(theta)]},
  {mode:2,frequency:v,real:[-Math.sin(theta),Math.cos(theta)]}
]});
const matching={degenerateTHz:.01,minOverlap:.7,cutoffTHz:.05};
test('T18 • global assignment and complex phase invariance keep true crossings linked',()=>{
  assert.deepEqual(assignment([[.55,.45,0],[.45,.2,.35],[0,.35,.65]]),[1,0,2]);
  const r=Math.SQRT1_2,a={real:[r,0],imag:[0,r]};
  close(projection(a,{real:[0,-r],imag:[r,0]}),1);
  close(projection(a,{real:[r,0],imag:[0,-r]}),0);
  const samples=[.9,1,1.1].map(v=>pair(v,3*v,3.2/v,v===1?Math.PI:0)),notes=new Set();
  track(samples,matching,notes);
  assert.ok(notes.has('mode_crossing'));
  for(const sample of samples){
    const one=sample.modes.find(m=>m.mode===1),two=sample.modes.find(m=>m.mode===2);
    close(one.group.gamma,-1);close(two.group.gamma,1);
    assert.equal(one.group.id,1);assert.equal(two.group.id,2);
  }
  assert.equal(samples.at(-1).modes[0].changed,1);
});

test('T18 • degenerate subspaces tolerate basis rotation, a split or an ambiguous pair breaks derivatives',()=>{
  const notes=new Set(),cluster=[.9,1,1.1].map(v=>pair(v,4/v,4/v,Math.PI*v));
  track(cluster,matching,notes);
  for(const s of cluster){
    assert.equal(s.groups.length,1);close(s.groups[0].gamma,1);
  }
  close(cluster[1].groups[0].bound,1);assert.ok(notes.has('mode_cluster'));
  const flat=[.9,1,1.1].map((v,i)=>pair(v,3+Number.EPSILON*i,4));
  track(flat,matching,new Set());
  assert.ok(flat.every(s=>s.groups.every(g=>g.gamma===0)));
  for(const [sample,why] of [[pair(1,3,4,Math.PI/4),'mode_weak'],[pair(1,3,3),'mode_split']]){
    const samples=[pair(.9,2,4),sample,pair(1.1,3.5,4.1)],info=new Set();
    track(samples,matching,info);
    assert.ok(info.has(why));assert.ok(samples.every(s=>s.groups.every(g=>g.gamma===null)));
  }
  for(const v of [-1,.05]){
    const samples=[pair(.9,2,4),pair(1,v,4),pair(1.1,3.5,4)];
    track(samples,matching,new Set());
    assert.ok(samples.every(s=>s.groups[0].gamma===null&&s.groups[1].gamma===0));
  }
  for(const v of [{points:4},{qPoint:'.51 0 0'},{qPoint:'0 0'},{qPoint:'0 .2 NaN'},{volumeInput:'qha'}])
    assert.throws(()=>config('modeSoftening',v),bilingual);
});

function trajectory(n=32){
  const series=Array.from({length:n},(_,i)=>{
    const f=structuredClone(base);
    f.atoms[1].position[1]+=.001*i;
    f.atoms.forEach(a=>a.velocity=[0,0,0]);
    return {...predict(f),energy:-8+i/128};
  });
  const points=series.map((_,i)=>({step:i*5,timeFs:i*2.5}));
  return resultFromRun({settings:{mode:'nvt',model,temperature:300,dt:.5},series:[series],summaries:[{points}]},base);
}
const targets=(p,offset)=>({verified:true,targetRows:p.rows.map((r,i)=>[i,r.step,r.energy,
  r.energy+(typeof offset==='function'?offset(i):offset)].join(' ')).join('\n')});

test('T20 • shifted log mean handles either sign, normalized weights and known two-level perturbation',async()=>{
  const t=trajectory(),before=structuredClone(t);
  for(const d of [-1000,.35,1000]){
    const p=await replay('freeEnergyCorrection',targets(t,d),t);
    const [T,n,ess,f,w,b,ok,delta,atom,omit]=table(p,'fep_summary')[0];
    assert.deepEqual([T,n,ok],[300,32,1]);close(ess,32);close(f,1);close(w,1/32);close(b,.25);
    close(delta,d);close(atom,d/2);close(omit,0);
    assert.ok(table(p,'fep_samples').every((row,i)=>row[0]===i&&row[1]===i&&row[2]===i*5));
    warns(p,'fep_one_way');
  }
  const kt=KB*300,weights=await replay('freeEnergyCorrection',targets(t,i=>i%2?kt*Math.log(2):0),t);
  const [summary]=table(weights,'fep_summary');
  close(summary[7],-kt*Math.log(.75));close(summary[2],28.8);
  close(table(weights,'fep_samples').reduce((sum,r)=>sum+r[7],0),1);
  assert.deepEqual(t,before);
});

test('T20 • concentrated snapshots, too few samples or one dominant time block withhold all corrections',async()=>{
  for(const [n,d] of [[32,i=>i?0:-1000],[7,0],[32,i=>i<8?0:1000]]){
    const t=trajectory(n),p=await replay('freeEnergyCorrection',targets(t,d),t);
    const [row]=table(p,'fep_summary');
    if(n===32&&row[2]>1){close(row[2],8);close(row[5],1);}
    assert.deepEqual(row.slice(6),[0,null,null,null]);
    assert.ok(table(p,'fep_blocks').every(a=>a[3]===null));
    warns(p,'fep_overlap');
  }
});

test('T20 • wrong frame, order, energy, model, ensemble, temperature and cell are rejected',()=>{
  const t=trajectory(12),v=targets(t,0),rows=v.targetRows.split('\n');
  for(const x of [{verified:false},{targetRows:rows.slice().reverse().join('\n')},{targetRows:[rows[0],rows[1],rows[1]].join('\n')},
    {targetRows:rows.filter((_,i)=>i!==4).join('\n')},{targetRows:v.targetRows.replace('0 0 -8','0 0 -8.01')},
    {targetRows:v.targetRows.replace('0 0','0 1')},{targetRows:v.targetRows.replace('0 0','-1 0')},{minEffective:2},{blocks:1}])
    assert.throws(()=>config('freeEnergyCorrection',{...v,...x},t),bilingual);
  for(const edit of [
    p=>p.settings.model='other',p=>p.settings.mode='npt',p=>p.rows[1].targetTemperature=301,p=>p.rows[1].frame.atoms.reverse(),
    p=>p.rows[1].frame.cell[0][0]=7,p=>p.rows[1].segment=1,p=>p.rows[1].timeFs+=.1,p=>p.rows[1].stage=2,
    p=>p.initial.atoms.reverse(),p=>p.initial.cell[0][0]=7,p=>p.settings.dt=.25,p=>delete p.settings.dt,
    p=>p.rows.forEach(r=>r.timeFs*=2),p=>p.rows[10].frame.atoms[1].position=p.rows[0].frame.atoms[1].position
  ]){
    const p=structuredClone(t);edit(p);
    assert.throws(()=>config('freeEnergyCorrection',v,p),bilingual);
  }
  const prod=structuredClone(t);Object.assign(prod.settings,{mode:'ensembleRun',ensemble:'nvt'});
  prod.rows.forEach(r=>r.stage=1);assert.throws(()=>config('freeEnergyCorrection',v,prod),bilingual);
  prod.rows.forEach(r=>r.stage=2);assert.equal(config('freeEnergyCorrection',v,prod).mode,'freeEnergyCorrection');
});

test('Archive replay exposes bilingual reports, facts and numeric charts including withheld cases',async()=>{
  const t=trajectory(12);
  for(const [task,v,input,evaluate] of [
    ['harmonicRate',manual],['harmonicRate',{...manual,energyModes:manual.energyModes.replace('-1 3','-1 -3')}],
    ['committor',{steps:1,shots:8},null,predict],['jumpNetwork',{...symmetric,walkers:16}],
    ['freeEnergyCorrection',targets(t,.1),t],['freeEnergyCorrection',targets(t,i=>i?0:-20),t]
  ]){
    const p=await replay(task,v,input,evaluate),tables=resultTables(p);
    for(const english of [true,false]){
      const ui={tr:(zh,en)=>english?en:zh};
      const choices=chartOptions(ui,p,tables),key=primaryCurve(p,choices);
      const opt=choices.find(o=>o.key===key);
      assert.ok(opt?.table&&p.tables[opt.table],task+' '+key);
      const {curves}=makeCurve(ui,p,tables,opt,0);
      assert.ok(curves.some(c=>c.y.some(Number.isFinite)),key);
      assert.ok(resultFacts(p,0,ui.tr).length>=2);
      const html=potentialReport(p,{english});
      assert.ok(html.includes(ui.tr(...catalogue[task].title)),task);
      assert.ok(!html.includes('NaN'));
    }
  }
});
