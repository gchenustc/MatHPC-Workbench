import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculatorFrame,potentials} from '../web/structure/energy-calculator.mjs';
import {catalogue,settings,run} from '../web/structure/potential-finite-t.mjs';
import {GPa,KB,volume,mean,change} from '../web/structure/potential-finite-t-common.mjs';
import {logMove} from '../web/structure/potential-finite-t-alloy.mjs';
import {estimates,correlation,fluctuation,strained,grid} from '../web/structure/potential-finite-t-thermal.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
import {structural} from '../web/structure/potential-finite-t-order.mjs';
import {spring,einstein,quadrature,advance,routes} from '../web/structure/potential-finite-t-free.mjs';
import {masses} from '../web/structure/potential-ensemble-settings.mjs';
import {resultFromRun,resultArchive,openResult,resultTables} from '../web/structure/potential-results.mjs';
import {tableLines,xColumn} from '../web/structure/potential-data-view.mjs';
const model='nep89',m=potentials[model];
function cell(atoms,L=8){
  return calculatorFrame({units:'angstrom',cell:[[L,0,0],[0,L,0],[0,0,L]],pbc:[true,true,true],atoms});
}
const f=cell(['Cu','Cu','Au','Au'].map((element,i)=>({element,position:[i*2,1,2]})));
const near=(v,x,t=1e-10)=>assert.ok(Math.abs(v-x)<t,v+' vs '+x);
const opt=(task,values={})=>({task,model,steps:20,burn:0,block:4,every:10,...values});
function predict(q,energy=0,forces=q.atoms.map(()=>[0,0,0])){
  return {modelId:model,model:m.name,modelDigest:m.digest,frame:q,forces,volume:volume(q),energy,
    stress:[[0,0,0],[0,0,0],[0,0,0]],pressure:0};
}
async function packet(q,v,evaluate,extra={}){
  const s=settings(q,v,extra),r=await run(q,s,{evaluate});
  return openResult(await resultArchive(resultFromRun(r,q)));
}
test('settings validate hidden and visible data, mode-specific requirements, phase composition, packet identity and budgets',async()=>{
  for(const [k,a] of Object.entries(catalogue)){
    assert.ok(a.title.every(Boolean)&&a.hint.every(Boolean));
    assert.equal(a.fields.length,new Set(a.fields.map(f=>f.key)).size,k);
  }
  for(const v of [opt('thermalGrid',{temperatures:'200 100'}),opt('thermalGrid',{ensemble:'nvt',harmonic:'0'}),
    opt('thermalAnchor',{windows:4}),opt('thermalReplay'),opt('alloySemi',{sites:'1 1'}),opt('alloySwap',{sites:'1 2'}),
    opt('alloySwap',{seed:1.5}),opt('alloySemi',{mu:'NaN'}),opt('thermalOrder',{modeType:'vector',vector:'0 0 0'}),
    opt('thermalPhase'),opt('thermalCoexist',{repeat:20,every:1,steps:99999}),opt('thermalGrid',{burn:20})])
    assert.throws(()=>settings(f,v));
  const other=structuredClone(f);other.atoms[0].element='Si';
  assert.throws(()=>settings(f,opt('thermalPhase'),{frames:[f,other]}));
  const a=settings(f,opt('thermalGrid',{ensemble:'nvt',pressures:'invalid',pressureGPa:1,arbitrary:true}));
  assert.ok(!('pressures' in a)&&!('arbitrary' in a));
  const signal=AbortSignal.abort();
  await assert.rejects(run(f,a,{signal,evaluate:()=>assert.fail('should not evaluate')}),{name:'AbortError'});
});
test('fixed-composition swaps and semi-grand flips obey detailed balance including calibration and VC target',()=>{
  const n=f.atoms.length,T=350;
  const s=settings(f,opt('alloySemi',{temperature:T,kappa:.13,target:.3,calibrated:true,refA:-2,refB:-2.1}));
  const U=b=>.013*b*b-(.02-.1)*b+n*.13*(b/n-.3)**2/2;
  for(let b=0;b<n;b++){
    const x=logMove(s,.013*(2*b+1),b,1,.02);
    near(x,-(U(b+1)-U(b))/(KB*T));
    near(x+logMove(s,-.013*(2*b+1),b+1,-1,.02),0);
  }
  const swap=settings(f,opt('alloySwap',{temperature:T}));
  near(logMove(swap,.001,2,0,0),-.001/(KB*T));
});
test('four-site enumeration compared with 16000-step independent canonical and semi-grand occupation estimates',async()=>{
  const thermal=KB*300;
  const E=mask=>thermal*mask.reduce((s,x,i)=>s+i*x/3,0);
  const masks=Array.from({length:16},(_,n)=>f.atoms.map((_,i)=>(n>>i)&1));
  for(const task of ['alloySwap','alloySemi']){
    const states=task==='alloySwap'?masks.filter(m=>m.reduce((a,b)=>a+b)===2):masks;
    const weight=states.map(x=>Math.exp(-E(x)/thermal));
    const p=await packet(f,opt(task,{steps:16000,every:1000,burn:200,mu:'0'}),q=>predict(q,E(q.atoms.map(a=>+(a.element==='Au')))));
    for(let i=0;i<4;i++)near(p.tables.alloy_sites.rows[i][3],mean(states.map((q,j)=>q[i]*weight[j]))/mean(weight),.035);
  }
});
test('analytic heat, bulk response, block and autocorrelation gates',()=>{
  const a=Array.from({length:400},(_,i)=>i%2?1:-1);
  const b=estimates(a,a.map(x=>200+x*3),300,5,10,true);
  near(b.heat,1/(5*KB*300**2));
  near(b.compress,9/(KB*300*200*GPa));
  near(b.bulk,1/b.compress);
  near(b.seHeat,0);near(b.seCompress,0);
  assert.ok(!correlation(a.slice(0,10),5).ok);
  assert.ok(!correlation(Array(1000).fill(0),10).ok);
  assert.ok(!correlation(a.map((_,i)=>i),10).ok);
  assert.equal(estimates(a,a,300,5,10,false).compress,null);
});
async function gridPlot({T=[300,400,500],P=[0,1,2],jump=10,offset=()=>0}={}){
  const tables={},rows=[],ui={tr:(_,en)=>en};
  const s={mode:'thermalGrid',ensemble:P[0]==null?'nvt':'npt',block:5,T,P,jump,driftLimit:1};
  const api={table:(key,columns)=>(tables[key]={columns,rows:[]}).rows,segment:()=>rows.push({})-1};
  const sample=async(frame,temp,p,accept)=>{
    let a;
    for(let i=0;i<40;i++){
      const sign=i%2?1:-1;
      a={frame,stage:2,temperature:temp,instantPressure:p,volumeMove:p==null?null:1,
        volume:p==null?64:64+temp*.01-p+offset(temp,p)+sign*.01,totalEnergy:temp*.001+sign*.02};
      accept(a);
    }
    return a;
  };
  await grid({api,s,sample,warn(){}},cell(['Si','Si'].map((element,i)=>({element,position:[i*2,0,0]})),4));
  const p={settings:s,rows,tables,segments:[]},opts=chartOptions(ui,p,tables);
  return {tables,opts,plot:(col,table='thermal_slopes')=>makeCurve(ui,p,tables,opts.find(o=>o.metric===table+'.'+col),0)};
}
test('finite-temperature elastic curves keep each tensor component, signed strain and original frame together',async()=>{
  const p=await packet(f,opt('thermalElastic',{steps:4,burn:0,block:2,temperatures:'300',pressures:'0 1',strains:'0.25 0.5'}),q=>predict(q));
  const ui={tr:(_,en)=>en},tables=resultTables(p),opts=chartOptions(ui,p,tables);
  const before=JSON.stringify(p.tables),plot=(metric,component)=>{
    const opt=opts.find(o=>o.metric===metric);
    assert.ok(opt,metric);
    return makeCurve(ui,p,tables,{...opt,component},0);
  };
  const stress=plot('elastic_stress.xx_GPa','2');
  assert.match(stress.title,/Strain yy/);
  assert.deepEqual(stress.curves.map(c=>c.label),['300 K · 0 GPa','300 K · 1 GPa']);
  for(const [i,c] of stress.curves.entries()){
    assert.deepEqual(c.x,[-.005,-.0025,0,.0025,.005]);
    const rows=tables.elastic_stress.rows.filter(r=>r[2]===i&&[0,2].includes(r[3])).sort((a,b)=>a[4]-b[4]);
    assert.deepEqual(c.refs,rows.map(r=>r[0]));
    assert.deepEqual(c.y,rows.map(r=>r[5]));
  }
  const metric='elastic_slopes.slope_GPa',coeff=opts.find(o=>o.metric===metric);
  assert.equal(coeff.components.length,36);
  assert.match(plot(metric).title,/C11/);
  const slopes=plot(metric,'21');
  assert.match(slopes.title,/C21 · yy \/ xx/);
  assert.match(slopes.xLabel,/Strain amplitude/);
  assert.equal(slopes.curves.length,2);
  for(const [i,c] of slopes.curves.entries()){
    const rows=tables.elastic_slopes.rows.filter(r=>r[2]===i&&r[3]===2&&r[4]===1);
    assert.deepEqual(c.x,[.0025,.005]);
    assert.deepEqual(c.refs,rows.map(r=>r[0]));
    assert.deepEqual(c.y,rows.map(r=>r[6]));
  }
  const fit=plot('elastic_tangent.slope_fit_GPa','21');
  assert.equal(fit.xLabel,'Pressure (GPa)');
  assert.deepEqual(fit.curves.map(c=>c.x),[[0,1]]);
  assert.deepEqual(fit.curves[0].y,tables.elastic_tangent.rows.filter(r=>r[3]===2&&r[4]===1).map(r=>r[6]));
  assert.equal(plot(metric,'78'),null);
  assert.equal(JSON.stringify(p.tables),before);
});
test('a single isotherm uses pressure on the horizontal axis for state and response curves',async()=>{
  const {plot}=await gridPlot({T:[300]});
  for(const figure of [plot('volume_A3','thermal_states'),plot('Cp_eV_K_atom','thermal_response')]){
    assert.equal(figure.xLabel,'Pressure (GPa)');
    assert.deepEqual(figure.curves.map(c=>c.label),['300 K']);
    assert.deepEqual(figure.curves[0].x,[0,1,2]);
    assert.deepEqual(figure.curves[0].refs,[0,1,2]);
  }
});
test('grid differences use interval midpoints and stay on the same isobar or isotherm',async()=>{
  const {tables,plot,opts}=await gridPlot();
  assert.equal(tables.thermal_slopes.rows.length,12);
  assert.deepEqual(opts.filter(o=>o.table==='thermal_slopes').map(o=>o.metric.split('.')[1]),
    ['alphaV_K_inv','Cp_eV_K_atom','kappa_GPa_inv','bulk_GPa']);
  for(const col of ['alphaV_K_inv','Cp_eV_K_atom']){
    const {curves,xLabel}=plot(col);
    assert.match(xLabel,/temperature.*\(K\)/i);
    assert.deepEqual(curves.map(c=>c.label),['0 GPa','1 GPa','2 GPa']);
    assert.deepEqual(curves.map(c=>c.refs),[[3,6],[4,7],[5,8]]);
    for(const c of curves)assert.deepEqual(c.x,[350,450]);
  }
  for(const col of ['kappa_GPa_inv','bulk_GPa']){
    const {curves,xLabel}=plot(col);
    assert.match(xLabel,/pressure.*\(GPa\)/i);
    assert.deepEqual(curves.map(c=>c.label),['300 K','400 K','500 K']);
    assert.deepEqual(curves.map(c=>c.refs),[[1,2],[4,5],[7,8]]);
    for(const c of curves)assert.deepEqual(c.x,[.5,1.5]);
  }
  const nvt=await gridPlot({P:[null]}),cv=nvt.plot('Cv_eV_K_atom');
  assert.equal(cv.curves.length,1);
  assert.deepEqual(cv.curves[0].x,[350,450]);assert.deepEqual(cv.curves[0].refs,[1,2]);
  cv.curves[0].y.forEach(y=>near(y,.0005));
});
test('a rejected adjacent state interval breaks only its own line, even for very close pressures',async()=>{
  const {plot}=await gridPlot({T:[300,400,500,600],P:[1,1.0000001],offset:(t,p)=>p===1&&t>=500?20:0});
  const lines=plot('alphaV_K_inv').curves;
  assert.deepEqual(lines.map(c=>c.x),[[350],[350,450,550],[550]]);
  assert.deepEqual(lines.map(c=>c.refs),[[2],[3,5,7],[6]]);
  assert.equal(new Set(lines.map(c=>c.label)).size,2);
});
test('NPT volume uncertainty needs variation in complete production blocks',async()=>{
  const scan=async options=>(await packet(f,opt('thermalGrid',{temperatures:'300',...options}),q=>predict(q))).tables;
  // A move in warm-up or in the partial last block cannot support a volume SE.
  for(const [steps,burn,interval,moves] of [[34,18,18,0],[21,0,21,1]]){
    const t=await scan({steps,burn,barostatInterval:interval});
    const state=t.thermal_states.rows[0],raw=t.thermal_blocks.rows;
    assert.deepEqual(state.slice(14),[moves,moves,0]);
    assert.equal(raw.length,Math.floor((steps-burn)/4));
    assert.ok(raw.every(row=>row[3]===raw[0][3]&&row[5]===0));
    if(moves)assert.notEqual(state[8],raw[0][3]);
    assert.equal(state[9],null);
    assert.ok(Number.isFinite(state[13]));
  }
  const rejected=await packet(f,opt('thermalGrid',{temperatures:'300',barostatInterval:2}),
    q=>predict(q,volume(q)===volume(f)?0:100));
  const state=rejected.tables.thermal_states.rows[0];
  assert.deepEqual(state.slice(14),[0,10,0]);
  assert.equal(state[9],null);
  const valid=await scan({barostatInterval:2});
  const v=valid.thermal_blocks.rows.map(row=>row[3]),avg=mean(v);
  const se=Math.sqrt(v.reduce((a,x)=>a+(x-avg)**2,0)/(v.length*(v.length-1)));
  assert.ok(se>0);
  near(valid.thermal_states.rows[0][9],se);
  assert.equal((await scan({ensemble:'nvt'})).thermal_states.rows[0][9],0);
});
test('legacy NPT volume errors require complete blocks with real variation, keeping the original result intact',async()=>{
  const p=await packet(f,opt('thermalGrid',{temperatures:'300 400',steps:21,burn:0,barostatInterval:21}),q=>predict(q));
  for(const row of p.tables.thermal_states.rows)row[9]=0;
  const archive=await resultArchive(p),old=await openResult(archive);
  assert.deepEqual(resultTables(old).thermal_states.rows.map(row=>row[9]),[null,null]);
  assert.deepEqual(old.tables.thermal_states.rows.map(row=>row[9]),[0,0]);
  assert.deepEqual(await (await resultArchive(old)).arrayBuffer(),await archive.arrayBuffer());
  const valid=await packet(f,opt('thermalGrid',{temperatures:'300 400',barostatInterval:2}),q=>predict(q));
  assert.deepEqual(resultTables(valid).thermal_states,valid.tables.thermal_states);
});
test('thermal block plots keep a separate trace and label per temperature and pressure',async()=>{
  const p=await packet(f,opt('thermalGrid',{temperatures:'300 400',pressures:'0 1'}),q=>predict(q));
  const table='thermal_blocks',t=p.tables[table],x=xColumn(table,t);
  for(const y of [2,3,4,5]){
    const lines=tableLines(t,{table,x,y},(_,en)=>en);
    assert.equal(lines.length,4);
    for(const [i,line] of lines.entries()){
      assert.equal(line.label,'#'+(i+1));
      assert.deepEqual(line.x,[1,2,3,4,5]);
      assert.deepEqual(line.refs,Array(5).fill(i));
      assert.deepEqual(line.y,t.rows.filter(r=>r[0]===i).map(r=>r[y]));
    }
  }
  const ui=tableLines(t,{table,x,y:2},(_,en)=>en,p.tables);
  assert.deepEqual(ui.map(line=>line.label),['300 K · 0 GPa','300 K · 1 GPa','400 K · 0 GPa','400 K · 1 GPa']);
  const full={...t,rows:Array.from({length:24*24},(_,i)=>[i,1,i+1,512,0,0])};
  assert.equal(tableLines(full,{table,x,y:2},(_,en)=>en).length,576);
});
test('engineering strain and affine/covariance/kinetic separation use tension-positive Cauchy convention',()=>{
  near(strained(f,0,.01).cell[0][0],8.08);
  near(strained(f,3,.01).cell[1][2],.04);
  near(strained(f,3,.01).cell[2][1],.04);
  const a=fluctuation([[-2],[2]],[[[3]]],0,0,300,512,4);
  near(a[0],3);near(a[1],-512*4/(KB*300*GPa));near(a[2],3*KB*300*GPa/512);
  near(a[3],a[0]+a[1]+a[2]);
  const b=fluctuation([[1,2,3,4]],[[[0,0,0,5]]],3,0,300,512,4);
  near(b[3],5);
});
test('uniform rotation, scaling and translation drop out of normalized projection',()=>{
  const s=settings(f,opt('thermalOrder',{modeType:'vector',vector:'1 0 0 -1 0 0 0 0 0 0 0 0'}));
  const q=change(f,([x,y,z])=>[-y*2,x*2,z*2]);
  q.atoms.forEach(a=>a.position[2]+=1.2);
  near(structural(f,q,s).rms,0);
  q.atoms[0].position[1]+=.2;q.atoms[1].position[1]-=.2;
  near(structural(f,q,s).projection,.1*Math.SQRT2);
});
test('corner-sharing oxygen displacement distinguishes in-phase M and antiphase R rotations',()=>{
  const atoms=[];
  for(let i=0;i<2;i++)for(let j=0;j<2;j++)for(let k=0;k<2;k++){
    const r=[4*i,4*j,4*k];
    atoms.push({element:'Ti',position:r});
    for(let d=0;d<3;d++)atoms.push({element:'O',position:r.map((x,m)=>x+(d===m?2:0))});
  }
  const a=cell(atoms);
  const s=settings(a,opt('thermalOrder',{central:'Ti',neighbor:'O',modeType:'tilt'}));
  for(const inPhase of [true,false]){
    const q=structuredClone(a);
    q.atoms.forEach(({position:p},i)=>{
      const [x,y,z]=q.atoms[i-i%4].position;
      const d=.2*(-1)**((x+y+(inPhase?0:z))/4);
      if(i%4===1)p[1]+=d;
      if(i%4===2)p[0]-=d;
    });
    const r=structural(a,q,s);
    near(inPhase?r.M:r.R,.1/Math.hypot(1,.1));
    near(inPhase?r.R:r.M,0);
    q.atoms[1].position[2]+=2;
    assert.equal(structural(a,q,s).R,null);
  }
});
test('Einstein reference gradient, Simpson cubic and constant shift identity through both TI directions',async()=>{
  const q=structuredClone(f),mass=masses(f),frequency=7;
  const at=x=>{q.atoms[0].position[0]=x;return spring(q,f,mass,frequency);};
  near((at(.2-1e-5).energy-at(.2+1e-5).energy)/2e-5,at(.2).forces[0][0],1e-8);
  near(quadrature([0,.25,.5,.75,1].map(x=>x**3)).simpson,.25);
  const p=await packet(f,opt('thermalAnchor',{windows:5,frequency}),q=>{
    const h=spring(q,f,mass,frequency);return predict(q,h.energy+3,h.forces);
  });
  const a=p.tables.einstein_anchors.rows[0];
  near(a[5],9*KB*300*Math.log(.004135667696923859*frequency/(KB*300)));
  near(a[6],3);near(a[7],3);near(a[10],einstein(4,300,frequency)+3);
  near(a[12],0);assert.equal(a.at(-1),1);
});
test('two routes return the same G/T under an exactly integrable volume and enthalpy field',()=>{
  const x=[300,600].map(T=>[0,2].map(P=>({T,P,e:4*T+50,v:T/3,se:.2,sv:.01,ok:true})));
  const start={g:1,error:0,ok:true};
  const p=routes(x,start,true),q=routes(x,start,false);
  near(p[1][1].g,1-4*Math.log(2)-50/600+2/(3*GPa));near(q[1][1].g,p[1][1].g);
  const shift=-4050;
  const shifted=advance({...start,g:start.g+shift/300},{...x[0][0],e:x[0][0].e+shift},{...x[1][0],e:x[1][0].e+shift});
  near(600*(shifted.g-p[1][0].g),shift);
  near(advance(p[1][0],x[1][0],x[0][0]).g,1);
  x[1][1].v*=2;
  assert.notEqual(routes(x,start,true)[1][1].g,routes(x,start,false)[1][1].g);
});
