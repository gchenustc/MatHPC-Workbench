// Short integration tests with real NEP89. Lattice prototypes exercise
// representations and controls; no bulk convergence is inferred.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculatorFrame,calculate} from '../web/structure/energy-calculator.mjs';
import {settings,run} from '../web/structure/potential-finite-t.mjs';
import {cowley} from '../web/structure/potential-finite-t-alloy.mjs';
import {solidProfile} from '../web/structure/potential-finite-t-coexist.mjs';
import {structural} from '../web/structure/potential-finite-t-order.mjs';
import {resultFromRun,openResult,resultArchive} from '../web/structure/potential-results.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
const model='nep89',skip=!process.env.RDT_MODEL_FIXTURES;
const fcc=[[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]];
function frame(cell,sites){
  const atoms=sites.map(([element,v])=>({element,position:v.map((_,j)=>v.reduce((s,x,k)=>s+x*cell[k][j],0))}));
  return calculatorFrame({units:'angstrom',pbc:[true,true,true],cell,atoms});
}
function cubic(a,sites,r=1){
  const q=[],L=a*r;
  for(let i=0;i<r;i++)for(let j=0;j<r;j++)for(let k=0;k<r;k++)
    for(const [e,v] of sites)q.push([e,[i,j,k].map((t,i)=>(v[i]+t)/r)]);
  return frame([[L,0,0],[0,L,0],[0,0,L]],q);
}
const au=cubic(4.078,fcc.map(x=>['Au',x])),al=cubic(4.049,fcc.map(x=>['Al',x]));
const diamond=(e,b)=>[...fcc.map(v=>[e,v]),...fcc.map(v=>[b,v.map(x=>x+.25)])];
const si=cubic(5.431,diamond('Si','Si'));
const l12=cubic(3.75,fcc.map((v,i)=>[i?'Cu':'Au',v]),2);
const mg=frame([[3.209,0,0],[-3.209/2,Math.sqrt(3)*3.209/2,0],[0,0,5.211]],
  [['Mg',[0,0,0]],['Mg',[2/3,1/3,.5]]]);
const perovskite=(a,A,B,X)=>cubic(a,[[A,[0,0,0]],[B,[.5,.5,.5]],...fcc.slice(1).map(x=>[X,x])],2);
const near=(x,y,t=1e-7)=>assert.ok(Math.abs(x-y)<t,x+' vs '+y);
const english={tr:(_,en)=>en};
function plotted(packet,metric){
  const tables=packet.tables,opts=chartOptions(english,packet,tables);
  return makeCurve(english,packet,tables,opts.find(o=>o.metric===metric),0);
}
async function packet(f,task,values={},extra={}){
  const s=settings(f,{task,model,steps:3,burn:0,block:2,barostatInterval:1,dt:.2,every:1,...values},extra);
  const r=await run(f,structuredClone(s)),p=resultFromRun(r,f);
  const reopened=await openResult(await resultArchive(p));
  assert.deepEqual(reopened.tables,JSON.parse(JSON.stringify(p.tables)));
  assert.equal(reopened.settings.payload,undefined);
  return reopened;
}
test('L12 Cu3Au nearest shell with translated images and fcc Al solid bonds',()=>{
  const x=cowley(l12,l12.atoms.map((_,i)=>i),['Cu','Au'],3.2);
  assert.equal(x.all,24*12);assert.equal(x.ab,24*4);
  near(x.alpha,-1/3);
  assert.equal(solidProfile(al,{cutoff:3.45,links:7,threshold:.7,slices:4}).solid,1);
});
test('NEP89 Cu3Au runs from ordered and permuted states, NVT intervals, endpoint semi-grand reversals',{skip},async()=>{
  const other=structuredClone(l12);
  other.atoms.forEach((a,i)=>a.element=(13*i+7)%32<8?'Au':'Cu');
  for(const f of [l12,other]){
    const p=await packet(f,'alloySwap',{steps:8,mdSteps:1});
    assert.ok(p.rows.every(r=>r.frame.atoms.filter(a=>a.element==='Au').length===8&&r.timeFs===null));
    const last=p.rows.at(-1);
    near(last.energy,(await calculate(last.frame,{model})).energy);
  }
  const p=await packet(l12,'alloySemi',{mu:'-100 100',steps:160,burn:80,every:40,kappa:.01});
  const x=p.tables.alloy_scan.rows;
  assert.deepEqual(x.map(a=>a[2]),[1,1,-1,-1]);
  assert.ok(x[0][7]<.12&&x[1][7]>.88&&x[2][7]>.88&&x[3][7]<.12);
  assert.ok(x.every(a=>a[5]===null));
  console.log('Cu-Au endpoint scan',x.map(a=>a[7]));
});
test('NEP89 neutral Cd vacancy in 64-site CdTe, reference and six Te dimer attempts',{skip},async()=>{
  const f=cubic(6.48,diamond('Cd','Te'),2);
  const p=await packet(f,'defectSearch',{ligand:'Te',distortions:'-30',steps:80});
  assert.equal(p.tables.defect_branches.rows.length,7);
  assert.ok(p.rows.every(r=>r.frame.atoms.length===63));
  assert.ok(p.tables.defect_branches.rows.every(a=>a[5]===1||a[9]===null&&a[10]===null));
  console.log('CdTe vacancy status and pair separation',p.tables.defect_branches.rows.map(a=>[a[5],a[11]]));
});
// P 21 3, 20 °C, table 3, https://backoffice.biblio.ugent.be/download/468902/1880478#page=55
function zrw(){
  const sites=[];
  for(const [e,p] of [['Zr',.0004],['W',.3409],['W',.6009],['O',.4914],['O',.2322],
    ['O',[.0529,-.2069,-.0619]],['O',[.0697,-.0575,.2132]]]){
    const q=Array.isArray(p)?p:[p,p,p];
    for(let i=0;i<(Array.isArray(p)?3:1);i++){
      const [x,y,z]=[...q,...q].slice(i);
      for(const v of [[x,y,z],[x+.5,.5-y,-z],[-x,y+.5,.5-z],[.5-x,-y,z+.5]])
        sites.push([e,v.map(t=>t-Math.floor(t))]);
    }
  }
  return cubic(9.1569,sites);
}
test('NEP89 Si, Au and P213 alpha-ZrW2O8, Zr/W coordination and short thermal scans',{skip},async()=>{
  const z=zrw();assert.equal(z.atoms.length,44);
  for(const [central,cn] of [['Zr',6],['W',4]]){
    const s=settings(z,{task:'thermalOrder',model,central,neighbor:'O',cutoff:2.3});
    near(structural(z,z,s).cn,cn);
  }
  for(const f of [si,au,z]){
    const p=await packet(f,'thermalGrid',{temperatures:'200 250 300 350',pressures:f===z?'0':'0 1'});
    assert.equal(p.rows.length,f===z?4:8);
    assert.ok(p.tables.thermal_response.rows.every(a=>a[4]===null&&a[6]===null));
    assert.ok(p.tables.thermal_slopes.rows.every(a=>!a.at(-1)));
    const choices=chartOptions(english,p,p.tables).map(o=>o.metric);
    assert.ok(!choices.some(x=>/^thermal_slopes\.(alphaV_K_inv|Cv_eV_K_atom|Cp_eV_K_atom|kappa_GPa_inv|bulk_GPa)$/.test(x)),
      'unsupported finite differences must not advertise slope plots');
    const volumePlot=plotted(p,'thermal_states.volume_A3');
    assert.ok(volumePlot);
    const states=p.tables.thermal_states.rows;
    assert.equal(volumePlot.curves.reduce((n,c)=>n+c.x.length,0),states.length);
    for(const curve of volumePlot.curves){
      const matched=states.filter(row=>row[2]+' GPa'===curve.label);
      assert.deepEqual(curve.refs,matched.map(row=>row[0]));
      assert.deepEqual(curve.x,matched.map(row=>row[1]));
      assert.deepEqual(curve.y,matched.map(row=>row[8]));
    }
    console.log(f.atoms[0].element,'volumes',p.tables.thermal_states.rows.map(x=>x[8]));
  }
  const p=await packet(si,'thermalGrid',{ensemble:'nvt',harmonic:Array(21).fill(12).join(' ')});
  assert.ok(p.tables.thermal_response.rows.every(x=>x[9]>0&&x[4]===null));
  const figure=plotted(p,'thermal_response.harmonic_Cv_eV_K_atom');
  assert.ok(figure);
  assert.deepEqual(figure.curves.flatMap(c=>c.refs),p.tables.thermal_response.rows.map(row=>row[0]));
  assert.deepEqual(figure.curves.flatMap(c=>c.y),p.tables.thermal_response.rows.map(row=>row[9]));
});
test('NEP89 cubic Al and hexagonal Mg six directions at ±0.25%, ±0.5%, ±1%',{skip},async()=>{
  for(const f of [al,mg]){
    const p=await packet(f,'thermalElastic',{temperatures:'300',steps:2});
    assert.equal(p.tables.elastic_tangent.rows.length,36);
    assert.equal(p.tables.elastic_slopes.rows.length,108);
    assert.equal(p.tables.elastic_stress.rows.length,37);
    assert.ok(p.tables.elastic_tangent.rows.every(a=>Number.isFinite(a[11])&&!a.at(-1)));
    console.log(f.atoms[0].element,'C11 affine check GPa',p.tables.elastic_tangent.rows[0][8]);
  }
});
test('NEP89 SrTiO3 and CsPbI3 heating/cooling, M/R replay and immutable packet',{skip},async()=>{
  for(const [a,A,B,X] of [[3.905,'Sr','Ti','O'],[6.3,'Cs','Pb','I']]){
    const f=perovskite(a,A,B,X);
    const values={temperatures:'250 350',central:B,neighbor:X,cutoff:a*.61,modeType:'tilt'};
    const p=await packet(f,'thermalOrder',values);
    assert.equal(p.tables.order_scan.rows.length,4);assert.equal(p.tables.order_hysteresis.rows.length,2);
    assert.equal(p.tables.order_samples.rows[0][11],8);
    const old=JSON.stringify(p);
    const q=await packet(p.rows.at(-1).frame,'thermalReplay',values,{packet:p});
    assert.deepEqual(q.tables.order_samples.rows.map(r=>r.slice(8)),p.tables.order_samples.rows.map(r=>r.slice(8)));
    assert.equal(JSON.stringify(p),old);
  }
});
test('NEP89 solid Einstein windows record physical energy and forces even at zero coupling',{skip},async()=>{
  const p=await packet(au,'thermalAnchor',{windows:3});
  assert.equal(p.tables.einstein_windows.rows.length,6);
  for(const r of p.rows){
    const q=await calculate(r.frame,{model});near(q.energy,r.energy);
    assert.deepEqual(q.forces,r.forces);
  }
  assert.equal(p.tables.einstein_anchors.rows[0].at(-1),0);
});
// Rounded prototype models, fractional orbits checked with ASE 3.30.
// Pnma (62) duplicated along c and Fd-3m (227, origin 2).
test('NEP89 Mg2SiO4 olivine and ringwoodite prototypes at matched size, two T/P routes and inconclusive delta G',{skip},async()=>{
  const a=[
    [0,0,0],[0.5,0,0.5],[0,0.5,0],[0.5,0.5,0.5],
    [0.278,0.25,0.991],[0.222,0.75,0.491],[0.722,0.75,0.009],[0.778,0.25,0.509],
    [0.094,0.25,0.426],[0.406,0.75,0.926],[0.906,0.75,0.574],[0.594,0.25,0.074],
    [0.092,0.25,0.765],[0.408,0.75,0.265],[0.908,0.75,0.235],[0.592,0.25,0.735],
    [0.447,0.25,0.221],[0.053,0.75,0.721],[0.553,0.75,0.779],[0.947,0.25,0.279],
    [0.163,0.033,0.277],[0.337,0.967,0.777],[0.837,0.533,0.723],[0.663,0.467,0.223],
    [0.837,0.967,0.723],[0.663,0.033,0.223],[0.163,0.467,0.277],[0.337,0.533,0.777]
  ];
  const b=[
    [0.5,0.5,0.5],[0.25,0.75,0],[0.75,0,0.25],[0,0.25,0.75],
    [0.5,0,0],[0.25,0.25,0.5],[0.75,0.5,0.75],[0,0.75,0.25],
    [0,0.5,0],[0.75,0.75,0.5],[0.25,0,0.75],[0.5,0.25,0.25],
    [0,0,0.5],[0.75,0.25,0],[0.25,0.5,0.25],[0.5,0.75,0.75],
    [0.125,0.125,0.125],[0.625,0.125,0.625],[0.125,0.625,0.625],[0.625,0.625,0.125],
    [0.875,0.375,0.375],[0.875,0.875,0.875],[0.375,0.375,0.875],[0.375,0.875,0.375],
    [0.244,0.244,0.244],[0.506,0.006,0.744],[0.006,0.744,0.506],[0.744,0.506,0.006],
    [0.994,0.494,0.256],[0.756,0.756,0.756],[0.494,0.256,0.994],[0.256,0.994,0.494],
    [0.244,0.744,0.744],[0.506,0.506,0.244],[0.006,0.244,0.006],[0.744,0.006,0.506],
    [0.994,0.994,0.756],[0.756,0.256,0.256],[0.494,0.756,0.494],[0.256,0.494,0.994],
    [0.744,0.244,0.744],[0.006,0.006,0.244],[0.506,0.744,0.006],[0.244,0.506,0.506],
    [0.494,0.494,0.756],[0.256,0.756,0.256],[0.994,0.256,0.494],[0.756,0.994,0.994],
    [0.744,0.744,0.244],[0.006,0.506,0.744],[0.506,0.244,0.506],[0.244,0.006,0.006],
    [0.494,0.994,0.256],[0.256,0.256,0.756],[0.994,0.756,0.994],[0.756,0.494,0.494]
  ];
  const species=(i,n)=>i<2*n?'Mg':i<3*n?'Si':'O';
  const olivine=frame([[10.2,0,0],[0,5.98,0],[0,0,9.512]],
    a.flatMap(([x,y,z],i)=>[0,1].map(k=>[species(i,4),[x,y,(z+k)/2]])));
  const spinel=cubic(8.07,b.map((q,i)=>[species(i,8),q]));
  const frames=[olivine,spinel];
  for(const f of frames){
    for(const [central,cn] of [['Mg',6],['Si',4]]){
      const s=settings(f,{task:'thermalOrder',model,central,neighbor:'O',cutoff:2.3});
      near(structural(f,f,s).cn,cn);
    }
  }
  const p=await packet(olivine,'thermalPhase',{temperatures:'300 600',pressures:'0 15',windows:3,steps:2},{frames});
  assert.equal(p.tables.phase_routes.rows.length,8);
  assert.equal(p.tables.phase_difference.rows.length,4);
  assert.ok(p.tables.phase_difference.rows.every(a=>a.at(-1)===null&&!a.at(-2)));
  assert.ok(p.tables.phase_routes.rows.every(a=>Number.isFinite(a[10])));
  console.log('Mg2SiO4 loop errors eV/cell',p.tables.phase_routes.rows.map(a=>a[10]));
});
test('NEP89 Al, B2 NiAl preparation, release to NPH, nonzero-P profile and invariant',{skip},async()=>{
  for(const [f,fraction,initialK] of [[al,.4,700],[al,.6,1000],[cubic(2.89,[['Ni',[0,0,0]],['Al',[.5,.5,.5]]]),.5,1500]]){
    const p=await packet(f,'thermalCoexist',{fraction,initialK,prepare:3,pressureGPa:1,steps:5});
    const q=p.tables.interface_trace.rows;
    assert.equal(q.length,6);assert.ok(p.rows.every(r=>r.frame.atoms.length===4*f.atoms.length));
    assert.ok(p.tables.interface_change.rows[0].at(-1)<.001);
    assert.ok(p.rows[0].warnings.includes('finiteCoexist'));
    console.log(f.atoms[0].element,initialK,'max drift eV/atom',p.tables.interface_change.rows[0].at(-1));
  }
});
