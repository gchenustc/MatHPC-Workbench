import test from 'node:test';
import {runSummary} from '../web/structure/potential-run-summary.mjs';
import assert from 'node:assert/strict';
import {resultFromRun,openResult,resultArchive,resultTables} from '../web/structure/potential-results.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {settings,run,catalogue,warningText} from '../web/structure/potential-thermal-phonon.mjs';
import {bubble,occupancy,zeroPoint} from '../web/structure/potential-thermal-phonon-scattering.mjs';
import {spectralGrid,fitDho} from '../web/structure/potential-thermal-phonon-spectra.mjs';

const model='nep89',digest='0'.repeat(64),mass=28.085,tau=2*Math.PI;
const close=(x,y,tol=1e-9)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<tol,x+' versus '+y);
const positions=[[1,1,1],[3.2,2.1,1.3]];
const f={cell:[[7,0,0],[0,8,0],[0,0,9]],units:'angstrom',pbc:[true,true,true],
  atoms:positions.map((position,i)=>({id:i+1,position,element:'Si'}))};
// Strict harmonic reference, plus optional cubic and quartic terms along z.
// Q = sqrt(m/2) Δz, so d³V/dQ³ = a (2/m)^1.5 and d⁴V/dQ⁴ = b (2/m)².
function spring(a=0,b=0){
  return frame=>{
    let energy=0;
    const forces=positions[1].map((v,k)=>{
      const u=(frame.atoms[1].position[k]-frame.atoms[0].position[k])-(v-positions[0][k]);
      const K=[2,4,6][k];
      energy+=K*u*u/2+(k===2?a*u**3/6+b*u**4/24:0);
      return K*u+(k===2?a*u*u/2+b*u**3/6:0);
    });
    return {frame,volume:504,modelId:model,model:'Analytic spring',modelDigest:digest,
      energy,forces:[forces,forces.map(x=>-x)],warnings:[]};
  };
}
function trajectory({n=128,dt=10,standing=false,frequency=12.5}={}){
  const seq=Array.from({length:n},(_,i)=>{
    const u=[2,5,7].map(k=>standing?0:.03*Math.sin(i*k*.13));
    const v=.002*Math.cos(tau*frequency*dt*i/1000);
    const atoms=f.atoms.map((a,j)=>({...a,position:a.position.map((x,k)=>x+(j?1:-1)*u[k]),
      velocity:[0,0,(j?1:-1)*v]}));
    return spring()({...f,atoms});
  });
  const points=seq.map((_,step)=>({step,timeFs:step*dt,temperature:300}));
  return resultFromRun({settings:{mode:'nve',model},series:[seq],summaries:[{points}]},f);
}
async function study(task,extra={},opts={},evaluate=spring()){
  const s=settings(f,{task,model,...opts},extra);
  const r=await run(f,structuredClone(s),{evaluate});
  assert.ok(!('payload' in r.settings));
  const p=resultFromRun(r,f),q=await openResult(await resultArchive(p));
  assert.deepEqual(JSON.parse(JSON.stringify(p)),q);
  for(const key of q.rows[0].warnings)assert.ok(warningText[key]||key.startsWith('vibration_'),key);
  return {packet:q,t:Object.fromEntries(Object.entries(q.tables).map(([k,v])=>[k,v.rows])),warnings:q.rows[0].warnings};
}
const conditions=(p,en=true)=>Object.fromEntries(runSummary(p.settings,p.initial,en,p).flatMap(g=>g.items));
test('study conditions distinguish source frames, saved steps, elapsed time and zero padding after reopen',async()=>{
  const packet=trajectory();
  const start=32;
  const seg=packet.segments[0];
  packet.segments=[{...seg,count:start},{...seg,start,count:packet.rows.length-start,segment:seg.segment+1}];
  for(const [i,r] of packet.rows.entries()){
    r.step=3*i;
    if(i>=start)r.segment=packet.segments[1].segment;
  }
  const {packet:p,t}=await study('vacf',{packet},{segment:2,skip:8,take:64,selection:'1',element:'Si',direction:'z',removeDrift:true,window:'rect'});
  assert.deepEqual(t.phonon_block[0].slice(0,6),[40,103,64,3,10,630]);
  const m=conditions(p);
  assert.equal(m['Source segment'],'2');
  assert.equal(m['Source frames (1-based)'],'41–104');
  assert.equal(m['Frames used'],'64');
  assert.equal(m['Step stride'],'3 steps');
  assert.equal(m['Sample interval'],'10 fs');
  assert.equal(m['First to last sample'],'630 fs');
  assert.equal(m['Transform period'],'640 fs');
  assert.equal(m['Unpadded spacing'],'1.5625 THz');
  assert.equal(m['Padded spacing'],'0.78125 THz');
  assert.equal(m['Nyquist limit'],'50 THz');
  assert.equal(m.Window,'Rectangular');
  assert.equal(m.Projection,'Z');
  assert.equal(m.Element,'Si');
  assert.equal(m['Atom rows (1-based)'],'1');
  assert.equal(m['Remove COM drift'],'Yes');
  assert.equal(conditions(p,false)['原始帧（从 1 起）'],'41–104');
  assert.equal(conditions(p,false)['补零后频率间隔'],'0.78125 THz');
  const block=p.tables.phonon_block;
  block.columns.reverse();block.rows[0].reverse();
  assert.deepEqual(conditions(p),m);
  p.rows[31].step++;
  assert.equal(conditions(p)['Trajectory data'],'Inconsistent record');
  p.rows[31].step--;
  assert.deepEqual(conditions(p),m);
  t.spectral_resolution[0][3]=500;
  assert.equal(conditions(p)['Nyquist limit'],undefined);
  assert.equal(conditions(p)['Frequency grid'],'Inconsistent record');
  assert.equal(conditions(p)['Sample interval'],'10 fs');
  block.rows[0][block.columns.indexOf('count')]=65;
  assert.equal(conditions(p)['Source frames (1-based)'],undefined);
  assert.equal(conditions(p)['Trajectory data'],'Inconsistent record');
  assert.equal(conditions(p)['Padded spacing'],undefined);
  const legacy=conditions({...p,tables:{}});
  assert.equal(legacy['Source segment'],'2');
  assert.equal(legacy['Source frames (1-based)'],undefined);
  assert.equal(legacy['Trajectory data'],undefined);
  assert.equal(legacy['Sample interval'],undefined);
});

test('dynamic spectra keep vector order, pair and only the active reference settings',async()=>{
  const packet=trajectory({n:80});
  const opts={hkl:' 1D0 0 0\n-1,1,0 ',pairA:'Si',pairB:'Si',overlay:true,skip:8};
  const {packet:p}=await study('dynamicStructure',{packet},opts);
  const m=conditions(p);
  assert.equal(m['Wave vectors (h k l)'],'(1 0 0) · (-1 1 0)');
  assert.equal(m['Element pair'],'Si–Si');
  assert.equal(m['Harmonic reference'],'Yes');
  assert.equal(m['Reference repeats'],'1 × 1 × 1');
  assert.equal(m['Harmonic displacement'],'0.01 Å');
  assert.equal(m['Frames used'],'72');
  assert.equal(m.Window,'Hann');
  assert.equal(m['Padded spacing'],'0.390625 THz');
  const noRef=conditions({...p,settings:{...p.settings,overlay:false}});
  assert.equal(noRef['Harmonic reference'],'No');
  assert.equal(noRef['Harmonic displacement'],undefined);
  assert.equal(noRef['Reference repeats'],undefined);
  assert.equal(noRef.Projection,undefined);
  const bad=conditions({...p,settings:{...p.settings,hkl:'D:/data.inp',pairB:'D:/private',repeatGrid:'-1 1 1'}});
  assert.doesNotMatch(JSON.stringify(bad),/private|data\.inp|Reference repeats|Wave vectors|Element pair/);
});

test('all eleven studies have localized controls, explicit data conventions and model requirements',()=>{
  assert.equal(Object.keys(catalogue).length,11);
  for(const [task,spec] of Object.entries(catalogue)){
    for(const a of [spec.title,spec.hint,...spec.fields.map(x=>x.label),...(spec.extra==='data'?[spec.dataHelp]:[])]){
      assert.equal(a.length,2);
      assert.ok(a.every(Boolean));
    }
    if(spec.extra==='packet')assert.equal(spec.requiresModel({}),['modePower','anharmonicity'].includes(task));
  }
  assert.equal(catalogue.dynamicStructure.requiresModel({overlay:true}),true);
});
test('VACF and projection have exact area, DC and Nyquist multiplicities, no circular wrap',async()=>{
  const packet=trajectory();
  const {t,packet:q}=await study('vacf',{packet},{selection:'1',window:'rect',direction:'z',model:'unused'},
    ()=>assert.fail('A weights-free calculation attempted a single point'));
  assert.deepEqual(q.models,packet.models);
  close(t.vdos_sum[0][0],1);
  close(t.vdos_sum[0][1],.5);
  close(t.vdos_sum[0][2],12.5);
  close(t.vacf[0][2],mass*.002**2);
  close(t.vacf[0][3],1);
  close(t.vacf[0][4],.5);
  for(const [lag,count,,x] of t.vacf){
    const j=lag/10;
    let raw=0;
    for(let i=0;i<count;i++)raw+=Math.cos(tau*i/8)*Math.cos(tau*(i+j)/8);
    close(x,raw/64);
  }
  const grid=spectralGrid(17,5,'hann'),v=Array.from({length:17},(_,i)=>.3*i+(-1)**i),out=new Float64Array(grid.bins);
  grid.add(out,grid.transform(v));
  const w=v.map((_,i)=>.5-.5*Math.cos(tau*i/16)),mean=v.reduce((a,b)=>a+b,0)/17;
  const expected=w.reduce((a,x,i)=>a+(x*(v[i]-mean))**2,0)/w.reduce((a,x)=>a+x*x,0);
  close(out.reduce((x,y)=>x+y,0)*grid.df,expected);
  close(grid.correlations(out)[0],expected);
});
test('known alias above Nyquist folds, under-resolved branch never gets a lifetime',async()=>{
  const {t}=await study('vacf',{packet:trajectory({frequency:87.5})},{window:'rect'});
  close(t.spectral_resolution[0][3],50);
  close(t.vdos_sum[0][2],12.5);
  const q=await study('modePower',{packet:trajectory({dt:100})});
  const m=conditions(q.packet);
  assert.equal(m['Mode number'],'Highest frequency');
  assert.equal(m['Requested blocks'],'3');
  assert.equal(m['Fit half range'],'4 THz');
  assert.equal(m['Degeneracy tolerance'],'0.02 THz');
  assert.equal(m['Harmonic displacement'],'0.01 Å');
  assert.equal(m['Sample interval'],'100 fs');
  assert.equal(m['Remove COM drift'],undefined);
  assert.ok(q.warnings.includes('dho_unresolved'));
  assert.ok(q.t.mode_power.length&&!q.t.dho_fit);
});
test('S(q,f) is invariant to wrapped sites, with pure transverse current and matching self-pair',async()=>{
  const packet=trajectory(),opts={hkl:'1 0 0',pairA:'Si',pairB:'Si'};
  const a=await study('dynamicStructure',{packet},opts);
  packet.rows[0].frame.atoms[0].position[0]+=7;
  const b=await study('dynamicStructure',{packet},{...opts,overlay:true});
  assert.equal(b.t.current_reference.length,6);
  let transverse=0;
  for(const [i,row] of a.t.dynamic_structure.entries()){
    close(row[4],tau/7);
    close(row[7],0);
    transverse+=row[8];
    assert.deepEqual(row.slice(6,9),row.slice(9));
    row.forEach((x,k)=>close(x,b.t.dynamic_structure[i][k]));
  }
  assert.ok(transverse>0);
});
test('selected slice preserves original step and identity, flags bath, rejects gaps, site mismatch and changed weights',async()=>{
  const packet=trajectory();
  packet.settings.mode='nvt';
  const r=await study('vacf',{packet},{skip:12,take:48});
  assert.equal(r.packet.rows[0].step,12);
  assert.equal(r.packet.rows.length,48);
  assert.ok(r.warnings.includes('phonon_bath'));
  await assert.rejects(study('modePower',{packet},{},x=>({...spring()(x),modelDigest:'a'.repeat(64)})),/权重/);
  for(const mutate of [r=>r.timeFs++,r=>r.step++,r=>r.frame.atoms.reverse(),r=>r.frame.cell[0][0]++,
    r=>delete r.frame.atoms[0].velocity]){
    const p=structuredClone(packet);
    mutate(p.rows[33]);
    assert.throws(()=>settings(f,{task:'vacf',model},{packet:p}),/固定/);
  }
  for(const opts of [{task:'vacf',selection:'1 1'},{task:'vacf',segment:2},{task:'dynamicStructure',hkl:'0 0 0'},
    {task:'dynamicStructure',hkl:'.1 0 0'},{task:'modePower',branch:7},{task:'vacf',element:'Ti'},
    {task:'effectivePhonons',holdout:0},{task:'modePower',skip:121}])
    assert.throws(()=>settings(f,{model,...opts},{packet}));
});
test('harmonic limit of sigma and symmetric LS recovers known force constants and zero translations',async()=>{
  const packet=trajectory();
  const z=await study('anharmonicity',{packet});
  assert.equal(conditions(z.packet)['Harmonic displacement'],'0.01 Å');
  assert.equal(conditions(z.packet)['Padded spacing'],undefined);
  close(z.t.anharmonicity[0][3],0);
  assert.equal(z.t.sigma_frames[0][3],null);
  const a=await study('effectivePhonons',{packet});
  const m=conditions(a.packet);
  assert.equal(m['Final holdout'],'20 %');
  assert.equal(m['Relative ridge'],'0');
  assert.equal(m['Harmonic displacement'],undefined);
  assert.equal(m.Window,undefined);
  assert.deepEqual(a.t.force_rank[0].slice(1,3),[3,3]);
  close(a.t.force_match[0][3],0);
  close(a.t.force_match[0][5],0);
  for(const row of a.t.effective_fc2){
    for(const [i,v] of [2,4,6].entries())close(row[3+4*i],row[0]===row[1]?v:-v);
  }
  for(const row of a.t.thermal_dispersion.slice(0,3))close(row[6],0,1e-6);
});
test('unidentifiable and unmappable data do not fabricate a Hessian or ratio',async()=>{
  const packet=trajectory({standing:true});
  const a=await study('effectivePhonons',{packet});
  assert.ok(a.warnings.includes('phonon_rank')&&!a.t.effective_fc2);
  const b=await study('anharmonicity',{packet});
  assert.ok(b.warnings.includes('phonon_zero_force'));
  assert.equal(b.t.anharmonicity[0][3],null);
  packet.rows[4].frame.atoms[0].position[0]+=1.9;
  const c=await study('anharmonicity',{packet});
  assert.ok(c.warnings.includes('phonon_mapping')&&!c.t.anharmonicity);
  assert.equal(c.t.site_mapping[4][3],0);
});
test('DHO position, velocity, angular units, amplitude lifetime and overlapping peaks',async()=>{
  const x=Array.from({length:161},(_,i)=>i*.05);
  const value=(x,f,g)=>1/((f*f-x*x)**2+(g*x)**2);
  const data=x.map(v=>v*tau+', '+value(v,3,.5)).join('\n');
  const {t}=await study('dhoFit',{data},{axisUnit:'radps'});
  const fit=t.dho_fit[0];
  close(fit[0],3,1e-6);
  close(fit[1],.5,1e-6);
  close(fit[10],2/Math.PI,1e-6);
  const v=fitDho(x,x.map(z=>z*z*value(z,3,.5)),'velocity',.05);
  close(v.lifetime,2/Math.PI,1e-6);
  const mixed=fitDho(x,x.map(z=>value(z,3,.5)+4*value(z,6,.5)),'position',.05);
  assert.ok(mixed.bad&&mixed.overlap&&mixed.lifetime===null);
  const p=await study('dhoFit',{data},{axisUnit:'radps',resolution:2});
  assert.equal(p.t.dho_fit[0][10],null);
});
test('analytic cubic and quartic loop, finite cell withholds RTA lifetime',async()=>{
  const a=2,b=10;
  const {t,warnings}=await study('modeScattering',{},{},spring(a,b));
  close(t.quartic_loop.at(-1)[2],b*(2/mass)**2);
  close(t.quartic_loop[0][2],0);
  close(t.three_phonon.at(-1)[7],a*a*(2/mass)**3);
  assert.ok(warnings.includes('phonon_no_tau'));
  assert.equal(t.bubble_sensitivity[1][10],null);
  const pair=bubble(7,3,4,1,0,.1);
  close(pair.collision,0);
  assert.ok(pair.decay>0&&pair.shift<0);
  assert.ok(occupancy(5,500)>occupancy(5,100));
  close(zeroPoint(2)/zeroPoint(8),2);
});
test('classical quartic self-consistency solves K²−K₀K−φkT/2 = 0 and hides failed iterations',async()=>{
  const opts={statistics:'classical',temperature:500,tolerance:.0001,iterations:60,mixing:.8};
  const b=24;
  const {t}=await study('selfConsistent',{},opts,spring(0,b));
  const [,,trial,ok,final]=t.auxiliary_modes.at(-1);
  assert.equal(ok,1);assert.equal(trial,final);
  const phi=b*(2/mass)**2,K0=2/mass*(6+b*.01**2/6);
  const k=.5*(K0+Math.sqrt(K0*K0+2*phi*8.617333262145e-5*500));
  close(final,Math.sqrt(.009648533212331001*k)*1000/tau,.001);
  const fail=await study('selfConsistent',{},{...opts,iterations:1},spring(0,b));
  assert.ok(fail.warnings.includes('phonon_not_converged'));
  assert.equal(fail.t.auxiliary_modes.at(-1)[4],null);
});
test('stochastic harmonic fixed point, correlated sampling seed and control variate',async()=>{
  const opts={approach:'stochastic',pairs:16,seed:9};
  const a=await study('selfConsistent',{},opts),b=await study('selfConsistent',{},opts);
  assert.deepEqual(a.t,b.t);
  for(const row of a.t.auxiliary_modes)close(row[1],row[4]);
  close(a.t.self_consistency[0][2],0);close(a.t.self_consistency[0][6],0);
});
test('thermal force fits separate training and holdout with only real trajectory frames linked',async()=>{
  const packet=trajectory({n:8}),ui={tr:(_,en)=>en};
  const data=[2,8,10,300,...packet.rows.flatMap(r=>r.frame.atoms.map(a=>a.position.map((x,i)=>x/f.cell[i][i]).join(' '))),
    ...packet.rows.flatMap(r=>r.forces.map(a=>a.join(' ')))].join('\n');
  for(const [mode,payload,external] of [['effectivePhonons',{packet},false],['tdepFit',{data},true]]){
    const {packet:p}=await study(mode,payload),tables=resultTables(p),opts=chartOptions(ui,p,tables);
    const plot=metric=>makeCurve(ui,p,tables,opts.find(o=>o.metric===metric),0);
    const {curves,xLabel}=plot('force_errors.rms_eV_A');
    assert.equal(xLabel,external?'External sample index':'Frame index');
    assert.deepEqual(curves.map(c=>c.label),['Training','Holdout']);
    assert.deepEqual(curves.map(c=>c.x),[[0,1,2,3,4,5],[6,7]]);
    assert.match(plot('force_errors.force_rms_eV_A').title,/Reference force component RMS/);
    const sites=plot('site_mapping.max_displacement_A').curves[0];
    assert.deepEqual(sites.x,[0,1,2,3,4,5,6,7]);
    for(const c of [...curves,sites])assert.deepEqual(c.refs,external?c.x.map(()=>null):c.x);
    assert.deepEqual(sites.y,tables.site_mapping.rows.map(r=>r[1]));
    const html=potentialReport(p,{english:true});
    assert.ok(html.includes(xLabel));assert.match(html,/Training[\s\S]*Holdout/);
    assert.match(potentialReport(p),/训练组[\s\S]*留出组/);
  }
});
test('text and local controls reject malformed, non-finite, missing, overbudget and cancelled inputs',async()=>{
  for(const task of ['dhoFit','tdepFit','tdepBands','tdepScattering']){
    assert.throws(()=>settings(f,{task,model}));
    for(const data of ['1 NaN','<xml>','1\n2\n3\n4\n5\n6\n7\n8'])await assert.rejects(study(task,{data}));
  }
  for(const opts of [{temperature:0,statistics:'classical'},{iterations:Infinity},{pairs:2049,approach:'stochastic'}])
    assert.throws(()=>settings(f,{task:'selfConsistent',model,...opts}));
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(run(f,settings(f,{task:'selfConsistent',model}),{signal:controller.signal}),{name:'AbortError'});
});
