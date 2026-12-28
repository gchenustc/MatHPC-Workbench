// Optional, offline material regressions. RDT_MODEL_FIXTURES contains the
// NEP89 weights and method-qa. RDT_PHONON_FIXTURES contains TDEP sample
// trajectory, third-order constants and tabulated dynasor BaZrO3 spectra.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {protocolSettings,runProtocol} from '../web/structure/potential-dynamics.mjs';
import {settings,run} from '../web/structure/potential-thermal-phonon.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';

const model='nep89',weights=process.env.RDT_MODEL_FIXTURES,fixtures=process.env.RDT_PHONON_FIXTURES;
const material={skip:!weights},external={skip:!weights||!fixtures};
const read=n=>readFileSync(join(fixtures,n),'utf8');
const close=(x,y,tol=1e-7)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol,x+' versus '+y);
const english={tr:(_,en)=>en};
function plotted(packet,metric){
  const tables=packet.tables,opts=chartOptions(english,packet,tables);
  return makeCurve(english,packet,tables,opts.find(o=>o.metric===metric),0);
}
function crystal(cell,atoms){
  return {cell,units:'angstrom',origin:[0,0,0],pbc:[true,true,true],
    atoms:atoms.map(([element,position],i)=>({id:i+1,element,position}))};
}
function silicon(repeats=1,L=5.431){
  const atoms=[],b=L*repeats/2;
  for(let i=0;i<repeats;i++)for(let j=0;j<repeats;j++)for(let k=0;k<repeats;k++)
    for(const n of [0,1])atoms.push(['Si',[j+k,i+k,i+j].map(x=>L*(.5*x+.25*n))]);
  return crystal([[0,b,b],[b,0,b],[b,b,0]],atoms);
}
const cubic=a=>[[a,0,0],[0,a,0],[0,0,a]];
async function check(f,task,opts={},extra={},inspect=()=>{}){
  const s=settings(f,{model,task,...opts},extra);
  const r=await run(f,s);
  assert.ok(!('payload' in r.settings));
  const p=resultFromRun(r,f),blob=await resultArchive(p),reopened=await openResult(blob);
  assert.deepEqual(JSON.parse(JSON.stringify(p)),reopened);
  assert.equal(reopened.models[0].sha256,'dbc1dbb8f788c03cf1186bee2a43c27693907e2beec03ab94ac5da3fac6b7bbc');
  const {tables,rows}=reopened;
  inspect(reopened);
  if(extra.packet)assert.equal(reopened.settings.packetId,extra.packet.id);
  if(extra.data)assert.match(reopened.settings.dataDigest,/^[\da-f]{64}$/);
  console.log(task,blob.size,rows.length,rows[0].warnings.join(','));
  return Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,v.rows]));
}
test('NEP89 · 16-site diamond Si, NVT to NVE, five paths through the observation archive',material,async()=>{
  const f=silicon(2),seed=31207;
  const s=protocolSettings(f,{model,task:'protocol',dt:1,tauFs:50,seed,
    stages:[{ensemble:'nvt',steps:500,temperature:300,endTemperature:300},
      {ensemble:'nve',steps:500},{ensemble:'nve',steps:500}]});
  const p=resultFromRun(await runProtocol(f,s),f);
  const packet=await openResult(await resultArchive(p));
  const study=(task,opts)=>check(f,task,{skip:501,...opts},{packet});
  const a=await study('vacf',{selection:'1'});
  close(a.vdos_sum[0][0],1);
  assert.equal(a.vacf.length,1000);
  assert.equal(a.phonon_block[0][4],1);
  const b=await study('dynamicStructure',{pairA:'Si',pairB:'Si',overlay:true,repeatGrid:'2 2 2'});
  assert.equal(b.current_reference.length,18);
  for(const r of b.dynamic_structure)assert.deepEqual(r.slice(6,9),r.slice(9));
  const c=await study('modePower');
  console.log('DHO',c.dho_fit[0],c.projected_modes);
  const peak=c.mode_power.reduce((x,y)=>x[1]>y[1]?x:y);
  assert.ok(peak[0]>12&&peak[0]<18);
  assert.equal(c.dho_fit[0][10],null);
  const d=await study('anharmonicity');
  const sigma=d.anharmonicity[0][3];
  assert.ok(sigma>0&&sigma<1);
  close(d.sigma_sites.reduce((v,row)=>v+row.at(-1),0),1);
  const e=await study('effectivePhonons',{repeatGrid:'2 2 2'});
  assert.deepEqual(e.force_rank[0].slice(1,3),[45,45]);
  assert.ok(e.force_match[0][5]<1e-10);
  console.log('Si',a.phonon_block[0],a.vdos_sum[0],peak,sigma,e.force_match[0],e.thermal_dispersion[5]);
});
test('NEP89 · diamond Si, modal derivatives and both self-consistency methods',material,async()=>{
  const f=silicon();
  for(const approach of ['scph','stochastic']){
    const r=await check(f,'selfConsistent',{approach,pairs:96,iterations:10});
    console.log(approach,r.auxiliary_modes,r.self_consistency.at(-1));
    assert.equal(r.auxiliary_modes.length,3);
    for(const row of r.auxiliary_modes)assert.equal(row[3]===1,Number.isFinite(row[4]));
  }
  const a=await check(f,'modeScattering'),b=await check(f,'modeScattering',{modeStep:.0125});
  console.log('modal',a.quartic_shift,b.quartic_shift,a.bubble_sensitivity);
  assert.equal(a.three_phonon.length,9);
  assert.equal(b.bubble_sensitivity[1][10],null);
});
test('TDEP · Si 7554 configurations of 64 atoms, 20% chronological holdout, direct force import',external,async()=>{
  const lines=read('infile.ssposcar').trim().split('\n').map(s=>s.trim().split(/\s+/).map(Number));
  const L=2*lines[1][0],f=crystal(cubic(L),lines.slice(8,72).map(r=>['Si',r.slice(0,3).map(x=>x*L)]));
  const data=['meta','positions','forces'].map(n=>read('infile.'+n)).join('\n');
  let packet;
  const r=await check(f,'tdepFit',{repeatGrid:'2 2 2',nodes:'0 0 0\n.5 0 0\n.5 .5 .5',intervals:4},{data},p=>packet=p);
  console.log(r.force_match[0],r.thermal_dispersion[23]);
  assert.deepEqual(r.force_rank[0].slice(1,3),[189,189]);
  assert.deepEqual(r.force_match[0].slice(0,2),[6043,1511]);
  close(r.force_match[0][3],.08170702416487);
  close(r.thermal_dispersion[23][6],14.7094287,1e-5);
  const figure=plotted(packet,'force_errors.rms_eV_A');
  const errors=packet.tables.force_errors.rows,train=figure.curves.find(c=>c.label==='Training'),holdout=figure.curves.find(c=>c.label==='Holdout');
  assert.ok(train&&holdout);
  assert.equal(train.x.length,6043);assert.equal(holdout.x.length,1511);
  assert.deepEqual(train.x,Array.from({length:6043},(_,i)=>i));
  assert.deepEqual(holdout.x,Array.from({length:1511},(_,i)=>i+6043));
  assert.deepEqual(train.refs,Array(6043).fill(null));assert.deepEqual(holdout.refs,Array(1511).fill(null));
  assert.deepEqual(train.y,errors.filter(row=>row[1]===0).map(row=>row[2]));
  assert.deepEqual(holdout.y,errors.filter(row=>row[1]===1).map(row=>row[2]));
});
test('TDEP · Si 300 K 97-point path and on-shell cubic bubble',external,async()=>{
  const ref=n=>readFileSync(join(weights,'method-qa',n),'utf8');
  const freq=JSON.parse(ref('si-public.json')).find(x=>x.T===300).freq;
  const L=2*Number(ref('300.ucposcar').trim().split('\n')[2].trim().split(/\s+/)[1]);
  const f=silicon(1,L),data=ref('300.forceconstant');
  const a=await check(f,'tdepBands',{intervals:32},{data});
  assert.equal(a.thermal_dispersion.length,582);
  for(const [i,row] of a.thermal_dispersion.entries())close(row[6],freq[Math.floor(i/6)][i%6],1e-6);
  const b=await check(f,'tdepScattering',{mesh:4},{data:data+'\n'+read('300.fc3')});
  console.log(b.bubble_sensitivity);
  close(b.bubble_sensitivity[1][8],.156201,1e-5);
  assert.equal(b.bubble_sensitivity[1][10],null);
});
test('dynasor · BaZrO3 natural frequencies and damping at three pressures (meV)',external,async()=>{
  for(const [p,f,g] of [['0.0',8.99,.82],['8.0',6.18,1.48],['15.6',1.66,6.17]]){
    // The single point is intentionally unrelated to the imported spectrum.
    const a=await check(silicon(),'dhoFit',{axisUnit:'meV'},{data:read('BaZrO3-'+p+'.dat')});
    console.log('BZO',p,a.dho_fit[0]);
    close(a.dho_fit[0][2],f,.005);
    close(a.dho_fit[0][3],g,.005);
    if(p==='15.6')assert.equal(a.dho_fit[0][10],null);
  }
});

test('NEP89 · Si at 100 and 600 K, normalized Hann spectrum compared to direct DFT',material,async()=>{
  for(const temperature of [100,600]){
    const f=silicon(2),s=protocolSettings(f,{model,task:'protocol',dt:1,tauFs:50,seed:31207,
      stages:[{ensemble:'nvt',steps:500,temperature,endTemperature:temperature},
        {ensemble:'nve',steps:500},{ensemble:'nve',steps:500}]});
    const packet=resultFromRun(await runProtocol(f,s),f);
    const t=await check(f,'vacf',{skip:501,removeDrift:false},{packet});
    const rows=packet.rows.slice(501),N=rows.length,w=rows.map((_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
    const traces=Array.from({length:48},(_,k)=>{
      const v=rows.map(r=>r.frame.atoms[Math.floor(k/3)].velocity[k%3]);
      const mean=v.reduce((v,x)=>v+x,0)/N;
      return v.map((x,i)=>w[i]*(x-mean));
    });
    const norm=traces.flat().reduce((v,x)=>v+x*x,0);
    for(const i of [0,1,10,16,20,24,26,28,30,50,1024]){
      const [nu,power]=t.vdos[i];
      let P=0;
      for(const a of traces){
        let re=0,im=0;
        for(let j=0;j<N;j++){
          const x=2*Math.PI*nu*j/1000;
          re+=a[j]*Math.cos(x);
          im+=a[j]*Math.sin(x);
        }
        P+=re*re+im*im;
      }
      close(power,P*(i===0||i===1024?1:2)/1000/norm,1e-12);
    }
    console.log('Si power',temperature,t.phonon_block[0][6],t.vdos_sum[0]);
  }
});
test('NEP89 · 40-site cubic SrTiO3, noisy variational estimates remain labelled as trials',material,async()=>{
  const atoms=[],a=3.905;
  for(const x of [0,1])for(const y of [0,1])for(const z of [0,1]){
    for(const [atom,u,v,w] of [['Sr',0,0,0],['Ti',.5,.5,.5],['O',.5,.5,0],['O',.5,0,.5],['O',0,.5,.5]])
      atoms.push([atom,[x+u,y+v,z+w].map(p=>p*a)]);
  }
  const f=crystal(cubic(2*a),atoms);
  for(const pairs of [12,48]){
    const t=await check(f,'selfConsistent',{approach:'stochastic',pairs,iterations:2,temperature:300,seed:247,startTHz:5});
    console.log('STO',pairs,t.auxiliary_modes.slice(0,4),t.self_consistency);
    assert.equal(t.auxiliary_modes.length,117);
    assert.ok(t.auxiliary_modes.every(row=>!row[3]&&row[4]===null));
  }
});
