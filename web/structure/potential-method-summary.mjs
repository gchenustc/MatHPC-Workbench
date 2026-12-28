import {bounded as count} from './potential-summary-values.mjs';
import {appendBiasSummary} from './potential-bias-summary.mjs';
import {appendSpectrumSummary} from './potential-spectrum-summary.mjs';

// Present the normalized inputs stored in the result, never the current
// values of a form or its inactive controls. Shared comparison inputs omit
// the model and can use the same projections as an individual job.
const cube=(n,max)=>count(n,2,max)?[n,n,n].join(' × '):null;
const numbers=(a,limit)=>Array.isArray(a)&&a.length>0&&a.length<=limit&&a.every(Number.isFinite);
const axis=(a,lo,hi)=>numbers(a,24)&&a.every((n,i)=>n>=lo&&n<=hi&&(!i||a[i-1]<n))?a:null;
const vibrations=new Set(['molecular','gamma','phonons','qha']);

function thermal(s,{group,tr,steps,measure}){
  const elastic=s.mode==='thermalElastic';
  const pressure=elastic||s.ensemble==='npt',fixed=!elastic&&s.ensemble==='nvt';
  const temperatures=axis(s.T,1,5000),pressures=pressure?axis(s.P,-1000,1000):null;
  const add=group(tr('温压条件','Thermal conditions'));
  add(tr('系综','Ensemble'),elastic?'NPT → NVT':pressure?'NPT':fixed?'NVT':null);
  if(temperatures)add(tr('温度序列','Temperatures'),temperatures.join(' · ')+' K');
  if(pressures)add(tr('压力序列','Pressures'),pressures.join(' · ')+' GPa');
  if(temperatures&&(fixed||pressures))
    add(tr('温压点数','State points'),temperatures.length*(fixed?1:pressures.length));
  if(fixed&&numbers(s.spectrum,3072))add(tr('谐波频率个数','Harmonic frequencies'),s.spectrum.length);
  if(elastic){
    if(numbers(s.amplitudes,4)&&s.amplitudes.every(x=>x>0&&x<=.03))
      add(tr('工程应变','Engineering strains'),s.amplitudes.map(x=>'±'+Number((100*x).toPrecision(14))).join(' · ')+' %');
    add(tr('仿射复核间隔','Affine check interval'),steps(s.bornEvery));
  }
  const sample=group(tr('每个采样窗口','Per sampling window'));
  sample(tr('时间步长','Time step'),measure(s.dt,'fs'));
  sample(tr('窗口总步数','Steps per window'),steps(s.steps));
  sample(tr('舍弃前段','Discard per window'),steps(s.burn));
  sample(tr('分块长度','Block length'),steps(s.block));
  sample(tr('初始种子','Base seed'),count(s.seed,0,0xffffffff));
  if(pressure){
    const baro=group(elastic?tr('参考体积 · NPT','Reference volume · NPT'):tr('体积试探','Volume trials'));
    baro(tr('调压间隔','Barostat interval'),steps(s.barostatInterval));
    baro(tr('体积试探半宽','Volume trial half-width'),measure(s.volumeStep,'%'));
    if(!elastic)baro(tr('体积跳变阈值','Volume jump cutoff'),measure(s.jump,'%'));
  }
}

function vibration(s,{group,tr,measure,range}){
  const add=group(tr('振动与热力学','Vibrations and thermodynamics'));
  add(tr('中心差分位移','Central displacement'),measure(s.displacement,'Å'));
  add(tr('低频截断','Low-frequency cutoff'),measure(s.cutoffTHz,'THz'));
  if(s.maxTemp>s.minTemp&&Number.isFinite(s.maxTemp))
    add(tr('温度范围','Temperature range'),range(s.minTemp,s.maxTemp,'K'));
  add(tr('温度点数','Temperature points'),count(s.tempPoints,s.mode==='qha'?3:2,101));
  if(s.mode!=='phonons'&&s.mode!=='qha')return;
  const mesh=group(tr('声子采样','Phonon sampling'));
  mesh(tr('超胞','Supercell'),cube(s.supercell,5));
  mesh(tr('波矢网格','q mesh'),cube(s.mesh,10));
  if(s.mode==='phonons'){
    mesh(tr('每段路径区间数','Intervals per path segment'),count(s.bandPoints,2,50));
    mesh(tr('态密度展宽','DOS broadening'),measure(s.dosWidth,'THz'));
  }else{
    const volume=group(tr('准谐体积扫描','Quasi-harmonic volume scan'));
    if(s.maxPercent>s.minPercent&&Number.isFinite(s.maxPercent))
      volume(tr('相对体积','Relative volume'),range(s.minPercent,s.maxPercent,'%'));
    volume(tr('体积点数','Volume points'),count(s.points,5,11));
    volume(tr('外压','External pressure'),measure(s.pressureGPa,'GPa'));
  }
}

export function appendMethodSummary(s,context){
  if(s.mode==='thermalGrid'||s.mode==='thermalElastic')thermal(s,context);
  if(vibrations.has(s.mode))vibration(s,context);
  appendSpectrumSummary(s,context);
  appendBiasSummary(s,context);
}
