import {calculatorFrame,potentials,pressureFactor} from './energy-calculator.mjs';
import {volumeFrame} from './energy-plan.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {meshPoints,gaussianGrid,energyBins} from './lattice-math.mjs';
import {pathData} from './material-kpath.mjs';
import {finiteDisplacements,validateForces,recordWaves} from './potential-phonons.mjs';
export {waveModeFrame} from './potential-phonons.mjs';
import {thermoTable} from './potential-thermo.mjs';
import {baseSettings,checkBudget,choice,fail,freeFrame,linspace,number,requireBulk,study} from './potential-study.mjs';

export const vibrationTasks={
  molecular:['vibration','分子振动','Molecular vibrations','非周期分子，去除整体平移和转动。','Nonperiodic molecules. Removes rigid translations and rotations.'],
  gamma:['vibration','Γ 点振动','Γ vibrations','仅筛查输入晶胞的 Γ 点，不能判定整个布里渊区的稳定性。','Screen Γ of the input cell only. Stability elsewhere is untested.'],
  phonons:['vibration','声子色散与态密度','Dispersion and phonon DOS','超胞有限位移。用独立的规则网格计算投影态密度和热力学。','Supercell displacements. Projected DOS and thermodynamics use a separate uniform grid.'],
  qha:['vibration','准谐热膨胀','Quasi-harmonic expansion','固定分数坐标，在不同体积重算声子并估计体膨胀系数。','Recompute phonons at fixed fractional positions across volumes to estimate volumetric expansion.']
};
const meshTask=s=>s.mode==='phonons'||s.mode==='qha';
const pathNodes=[[0,0,0],[.5,0,0],[.5,.5,0],[0,0,0],[.5,.5,.5]];

export function vibrationSettings(frame,v){
  const s=baseSettings(frame,v),f=calculatorFrame(frame),n=f.atoms.length;
  choice(s.mode,Object.keys(vibrationTasks));
  freeFrame(frame);
  if(s.mode==='molecular'){
    if(n<2||f.pbc.some(Boolean))fail('分子振动需要至少两个原子，且三个方向均不周期。','Use two or more atoms with all boundaries open for molecular vibrations.');
  }else requireBulk(f);
  if(f.atoms.some(a=>!atomicWeight.has(a.element)))
    fail('缺少标准原子量，无法计算振动。','A standard atomic weight is unavailable for this vibration calculation.');
  s.displacement=number(v.displacement??.01,.001,.1,'中心差分位移','Central displacement');
  s.cutoffTHz=number(v.cutoffTHz??.05,0,2,'低频截断','Low-frequency cutoff');
  s.minTemp=number(v.minTemp??0,0,5000,'起始温度','Starting temperature');
  s.maxTemp=number(v.maxTemp??600,0,5000,'终止温度','Final temperature');
  s.tempPoints=number(v.tempPoints??7,s.mode==='qha'?3:2,101,'温度点数','Temperature points',true);
  if((s.maxTemp-s.minTemp)/(s.tempPoints-1)<1e-6)
    fail('请递增温度，间隔至少 0.000001 K。','Increase the temperature by at least 0.000001 K per step.');
  if(meshTask(s)){
    s.supercell=number(v.supercell??2,2,5,'每轴重复数','Repeats per axis',true);
    s.mesh=number(v.mesh??3,2,10,'每轴网格数','Mesh per axis',true);
  }
  if(s.mode==='phonons'){
    s.bandPoints=number(v.bandPoints??10,2,50,'每段区间数','Intervals per segment',true);
    s.dosWidth=number(v.dosWidth??.15,.01,5,'展宽','DOS width');
  }
  if(s.mode==='qha'){
    s.minPercent=number(v.minPercent??94,50,150,'起始体积百分比','Starting volume percentage');
    s.maxPercent=number(v.maxPercent??106,50,150,'终止体积百分比','Final volume percentage');
    s.points=number(v.points??5,5,11,'体积点数','Volume points',true);
    s.pressureGPa=number(v.pressureGPa??0,-1000,1000,'外压','External pressure');
    if((s.maxPercent-s.minPercent)/(s.points-1)<1e-4)
      fail('请递增体积，间隔至少 0.0001 个百分点。','Increase volume by at least 0.0001 percentage points per sample.');
  }
  const volumes=s.points??1,N=n*(s.supercell??1)**3;
  const qCount=volumes*(s.mesh??1)**3+(s.bandPoints??0)*4;
  const cap=Math.min(512,potentials[s.model].maxAtoms);
  if(N>cap)fail('超胞超过 '+cap+' 个原子，请减小重复数或输入晶胞。',
    'The supercell exceeds '+cap+' sites. Reduce the repeats or the input cell.');
  if(n>64||qCount*(3*n)**3>1.5e8||qCount*n*N>3e7||qCount*3*n>85000)
    fail('本机振动计算最多 64 个输入原子。请减小输入结构、网格或采样点数。',
      'Local vibration calculations allow up to 64 input sites. Reduce the structure, grid or sample count.');
  checkBudget(N,volumes,(6*n+1)*volumes);
  return s;
}

function tables(api,s){
  const t={
    modes:api.table('modes',['frame','mode','frequency_THz','wavenumber_cm_1','imaginary','rigid']),
    vectors:api.table('vectors',['frame','mode','atom','dx','dy','dz']),
    diagnostics:api.table('vibration_check',['frame','max_force_eV_A','ASR_before_eV_A2','ASR_after_eV_A2',
      'pair_mismatch_eV_A2','rigid','minimum_THz','imaginary','soft']),
    thermal:api.table('vibrational_thermo',['frame','temperature_K','zpe_eV','free_energy_eV','entropy_eV_K','Cv_eV_K',
      'included','imaginary','excluded'])
  };
  if(meshTask(s))t.mesh=api.table('phonon_mesh',['frame','q_index','mode','frequency_THz','qx','qy','qz']);
  if(s.mode==='phonons')t.band=api.table('dispersion',['frame','distance_A_1','mode','frequency_THz','qx','qy','qz']);
  if(s.mode==='qha'){
    t.samples=api.table('qha_samples',['frame','temperature_K','volume_A3','static_eV','vib_eV','PV_eV','total_eV','eligible']);
    t.qha=api.table('qha',['temperature_K','volume_A3','alpha_V_per_K','G_eV','B_GPa','resolved']);
  }
  return t;
}
function modeRows(t,index,f,modes){
  for(const [i,{frequency,real,rigid}] of modes.entries()){
    t.modes.push([index,i+1,frequency,frequency*1e10/299792458,+(frequency<0),+rigid]);
    const displacements=f.atoms.map(({element},j)=>
      real.slice(3*j,3*j+3).map(x=>x/Math.sqrt(atomicWeight.get(element))));
    const amplitude=Math.max(...displacements.map(v=>Math.hypot(...v)));
    for(const [j,v] of displacements.entries())t.vectors.push([index,i+1,j+1,...v.map(x=>x/amplitude)]);
  }
}
function dosTable(api,index,s,elements,samples){
  const width=s.dosWidth;
  const all=samples.flat(),frequencies=all.map(m=>m.frequency);
  const lo=Math.min(...frequencies)-7*width,hi=Math.max(...frequencies)+7*width;
  if((hi-lo)/width>6000)fail('谱宽与展宽相差过大，请增大展宽或检查结构。','Increase DOS width or check the structure. The frequency range is too wide.');
  const points=energyBins(lo,hi,width/3),add=gaussianGrid(points,width);
  const columns=elements.map(()=>new Float64Array(points.length));
  for(const {frequency,weights} of all)
    weights.forEach((weight,i)=>add(frequency,columns[i],weight/samples.length));
  const rows=api.table('phonon_dos',['frame','frequency_THz','total_per_THz',...elements.map(e=>e+'_per_THz')]);
  points.forEach((x,i)=>{
    const partial=columns.map(c=>c[i]);
    rows.push([index,x,partial.reduce((a,b)=>a+b,0),...partial]);
  });
}
function* bandPoints(cell,intervals){
  const segments=pathNodes.slice(1).map((k,i)=>({a:{k:pathNodes[i]},b:{k}}));
  for(const {a,b,i,offset,length} of pathData({segments},cell).segments){
    for(let j=i?1:0;j<=intervals;j++){
      const t=j/intervals;
      yield {q:a.k.map((x,k)=>x+t*(b.k[k]-x)),distance:offset+t*length};
    }
  }
}
function spectraFor(api,t,index,f,s,data,signal,warnings){
  const samples=[],seen=new Set(),waves=[];
  let minimum=null,imaginary=0,soft=0;
  function inspect(q,modes){
    // Count a shared band/mesh point only once. Rigid translations are
    // zero by construction and do not enter the minimum internal frequency.
    const key=q.map(x=>Math.round(x*1e10)).join(',');
    if(seen.has(key))return;
    seen.add(key);
    if(t.band&&q.some(x=>x!==0)&&modes[0].frequency<0)waves.push({q,modes});
    for(const {frequency,rigid} of modes){
      if(rigid)continue;
      if(minimum==null||frequency<minimum)minimum=frequency;
      if(frequency<0)imaginary++;
      else if(frequency<=s.cutoffTHz)soft++;
    }
  }
  if(t.mesh){
    for(const {q} of meshPoints([s.mesh,s.mesh,s.mesh])){
      signal?.throwIfAborted();
      const modes=data.sample(q,!!t.band);
      samples.push(modes);inspect(q,modes);
      modes.forEach(({frequency},i)=>t.mesh.push([index,samples.length,i+1,frequency,...q]));
    }
    if(t.band){
      for(const {q,distance} of bandPoints(f.cell,s.bandPoints)){
        signal?.throwIfAborted();
        const modes=data.sample(q);
        inspect(q,modes);
        modes.forEach(({frequency},i)=>t.band.push([index,distance,i+1,frequency,...q]));
      }
      dosTable(api,index,s,data.elements,samples);
      if(recordWaves(api,index,f,data,waves,signal))warnings.add('vibration_wave_limited');
    }
  }else{
    samples.push(data.modes);inspect([0,0,0],data.modes);
  }
  return {spectra:samples.map(modes=>modes.map(m=>m.frequency)),minimum,imaginary,soft};
}

// Fixed-shape QHA. G(T,P) = min_V [U(V)+F_vib(V,T)+PV].
// https://phonopy.github.io/phonopy/qha.html
// Interpolate a single bracketed well by its nearest three samples. Do not
// extrapolate, bridge unstable volumes, or treat a sampled endpoint as a fit.
function minimumAt(rows){
  if(rows.some(r=>!r[7]))return null;
  const energies=rows.map(r=>r[6]),min=Math.min(...energies),i=energies.indexOf(min);
  const tol=1e-12*Math.max(1,...energies.map(Math.abs));
  if(energies[0]<=min+tol||energies.at(-1)<=min+tol)return null;
  for(let j=1;j<energies.length;j++){
    if((energies[j]-energies[j-1])*(j>i?1:-1)<-tol)return null;
  }
  const v=rows[i][2],a=v-rows[i-1][2],b=rows[i+1][2]-v;
  const left=(min-energies[i-1])/a,right=(energies[i+1]-min)/b;
  const curvature=2*(right-left)/(a+b);
  if(!(curvature*a*b>tol))return null;
  const offset=-left/curvature-a/2,volume=v+offset;
  if(!(offset>-a&&offset<b))return null;
  return {volume,G:min-.5*curvature*offset**2,B:pressureFactor*volume*curvature};
}
function expansion(t,temperatures,points){
  const eq=temperatures.map((_,k)=>minimumAt(t.samples.filter((__,i)=>i%temperatures.length===k)));
  if(eq.some(x=>!x))for(const point of points)point.warnings.push('qha_unresolved');
  for(const [k,x] of eq.entries()){
    const alpha=x&&eq[k-1]&&eq[k+1]?(eq[k+1].volume-eq[k-1].volume)/(temperatures[k+1]-temperatures[k-1])/x.volume:null;
    t.qha.push([temperatures[k],x?.volume??null,alpha,x?.G??null,x?.B??null,+!!x]);
  }
}
export async function runVibrations(frame,settings,options={}){
  const s=vibrationSettings(frame,{...settings,task:settings.mode});
  const initial=calculatorFrame(frame),temperatures=linspace(s.minTemp,s.maxTemp,s.tempPoints);
  const volumes=s.mode==='qha'?linspace(s.minPercent,s.maxPercent,s.points):[100];
  const api=study(s,options,volumes.length*(6*initial.atoms.length+1)),t=tables(api,s);
  const series=[],points=[];
  for(const [index,percent] of volumes.entries()){
    const f=s.mode==='qha'?volumeFrame(initial,percent):initial;
    const r=await api.predict(f),warnings=new Set();
    validateForces(r,f.atoms.length);
    const maxForce=Math.max(...r.forces.map(v=>Math.hypot(...v)));
    if(maxForce>.03)warnings.add('vibration_forces');
    let data,grid;
    try{
      data=await finiteDisplacements(f,s,api.predict,warnings);
      options.signal?.throwIfAborted();
      modeRows(t,index,f,data.modes);
      grid=spectraFor(api,t,index,f,s,data,options.signal,warnings);
    }catch(e){
      if(e.problem)fail('无法构造声子超胞或倒格子，请检查周期重复位点和晶胞形状。',
        'Cannot construct the phonon supercell or reciprocal lattice. Check duplicate sites and cell shape.');
      if(e instanceof RangeError)fail('振动矩阵求解失败，请检查结构或调整位移。','Vibration eigensolver failed. Check the structure or adjust displacement.');
      throw e;
    }
    const {spectra,minimum,imaginary,soft}=grid;
    if(imaginary)warnings.add('vibration_imaginary');
    if(soft)warnings.add('vibration_soft');
    t.diagnostics.push([index,maxForce,data.before,data.after,data.mismatch,data.rigid,minimum,imaginary,soft]);
    const eligible=!imaginary&&!soft&&maxForce<=.03;
    for(const row of thermoTable(spectra,temperatures,s).rows){
      if(!row[5])row.fill(null,1,5);
      t.thermal.push([index,...row]);
      if(t.samples){
        const pv=s.pressureGPa*r.volume/pressureFactor;
        t.samples.push([index,row[0],r.volume,r.energy,row[2],pv,eligible?r.energy+row[2]+pv:null,+eligible]);
      }
    }
    series.push(r);
    points.push({step:index,percent:t.samples?percent:null,warnings:[...warnings]});
  }
  if(t.samples)expansion(t,temperatures,points);
  options.signal?.throwIfAborted();
  api.segment(series,points);
  return api.finish();
}
