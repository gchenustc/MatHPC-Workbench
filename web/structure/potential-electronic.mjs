// This module deliberately accepts no force or energy predictions. Only
// independent electronic records enter the DOS and optical response tables.
import {number,fail,linspace} from './potential-study.mjs';
import {spectralGrid} from './potential-thermal-phonon-spectra.mjs';

const valid=(v,lo=-1e7,hi=1e7)=>typeof v==='number'&&v>=lo&&v<=hi;
function badRecord(i){
  fail('电子数据第 '+(i+1)+' 项无效。检查温度、参考能、电子数、态权重和占据数。','Invalid electronic record '+(i+1)+'. Check temperatures, reference, electrons, state weights and occupations.');
}
function mean(xs){return xs.reduce((a,b)=>a+b,0)/xs.length;}
function stats(xs){
  if(!xs.length)return [null,null];
  const avg=mean(xs);
  return [avg,xs.length===1?null:Math.sqrt(xs.reduce((a,x)=>a+(x-avg)**2,0)/(xs.length-1))];
}
function electronicRecords(text,s){
  let records;
  try{records=JSON.parse(text);}catch{fail('电子数据须为有效的 JSON 数组。','Provide a valid JSON array of electronic records.');}
  if(!Array.isArray(records)||!records.length||records.length>2000)
    fail('请输入 1 至 2000 个电子构型。','Use 1–2000 electronic snapshots.');
  let operations=0;
  const groups=new Map();
  for(const [index,r] of records.entries()){
    if(!r||!valid(r.T,0)||!valid(r.Te,0)||!valid(r.EF)||!valid(r.electrons,1e-9)||
      s.alignment==='common'&&!valid(r.zero)||('states' in Object(r))===('dos' in Object(r)))badRecord(index);
    const values=r.states??r.dos;
    if(!Array.isArray(values)||values.length<(r.states?1:2)||values.length>250000)badRecord(index);
    operations+=r.states?values.length*(s.intervals+1):values.length+s.intervals+1;
    if(operations>4e7||records.length*(s.intervals+1)>1e6)
      fail('能窗或构型过多，请减少构型、态或能窗区间数。','Reduce snapshots, states or grid intervals.');
    let sum=0;
    for(const [j,v] of values.entries()){
      if(!Array.isArray(v)||v.length!==(r.states?3:2)||!valid(v[0])||!valid(v[1],0))badRecord(index);
      if(r.states){
        if(!valid(v[2],0,1))badRecord(index);
        sum+=v[1]*v[2];
      }else if(j&&v[0]<=values[j-1][0])badRecord(index);
    }
    if(r.states&&Math.abs(sum-r.electrons)>Math.max(1e-5,r.electrons*1e-5))
      fail('第 '+(index+1)+' 项的加权占据数与电子数不符。','Weighted occupations do not match the electron count in record '+(index+1)+'.');
    if(Math.abs(records[0].electrons-r.electrons)>1e-6)
      fail('不同电子数请分批比较。','Analyze different electron counts separately.');
    if(!groups.has(r.T))groups.set(r.T,[]);
    groups.get(r.T).push({...r,index:index+1});
  }
  if(groups.size*(s.intervals+1)>200000)fail('温度分组或区间数超限。','Reduce temperature groups or grid intervals.');
  return groups;
}
function density(r,s,x,notes){
  const zero=s.alignment==='common'?r.zero:r.EF;
  const values=Array(x.length).fill(0);
  let occupied=null,empty=null,fractional=false;
  if(r.states){
    if(s.sigma<(s.upper-s.lower)/s.intervals)notes.add('ref_grid');
    const scale=1/(Math.sqrt(2*Math.PI)*s.sigma);
    for(const [energy,weight,occupation] of r.states){
      if(!weight)continue;
      const e=energy-zero;
      if(occupation>=1-s.occupationTol)occupied=occupied==null?e:Math.max(occupied,e);
      else if(occupation<=s.occupationTol)empty=empty==null?e:Math.min(empty,e);
      else fractional=true;
      if(e-4*s.sigma<s.lower||e+4*s.sigma>s.upper)notes.add('ref_window');
      for(let k=0;k<x.length;k++)values[k]+=weight*scale*Math.exp(-.5*((x[k]-e)/s.sigma)**2);
    }
  }else{
    // No extrapolation or zero padding beyond the measured energy window.
    const a=r.dos;
    let j=1;
    for(let k=0;k<x.length;k++){
      const e=x[k]+zero;
      while(j<a.length-1&&a[j][0]<e)j++;
      const [lo,y]=a[j-1],[hi,z]=a[j];
      const tol=8*Number.EPSILON*Math.max(1,Math.abs(e),Math.abs(zero));
      if(e<lo-tol||e>hi+tol){values[k]=null;notes.add('ref_coverage');}
      else values[k]=y+(z-y)*Math.min(1,Math.max(0,(e-lo)/(hi-lo)));
    }
  }
  const gap=occupied!=null&&empty!=null&&!fractional?Math.max(0,empty-occupied):null;
  if(fractional)notes.add('ref_fractional');
  else if(gap===null)notes.add('ref_no_gap');
  return {values,meta:[r.index,r.T,r.Te,r.EF,zero,r.electrons,r.states?1:0,r.states?+fractional:null,occupied,empty,gap],gap};
}
export function electronic(text,s,api,notes){
  const groups=electronicRecords(text,s);
  const grid=linspace(s.lower,s.upper,s.intervals+1);
  const spectrum=api.table('electronic_dos',['temperature_K','energy_eV','states_per_eV','sd_per_eV','covered','snapshots']);
  const rows=api.table('electronic_snapshots',['snapshot','temperature_K','electronic_K','fermi_eV','zero_eV','electrons','discrete','fractional','occupied_eV','empty_eV','gap_eV']);
  const gaps=api.table('electronic_gaps',['temperature_K','snapshots','resolved','mean_gap_eV','sd_gap_eV']);
  for(const t of [...groups.keys()].sort((a,b)=>a-b)){
    const group=groups.get(t);
    if(new Set(group.map(r=>r.Te)).size>1||new Set(group.map(r=>!!r.states)).size>1)
      fail('同一晶格温度下请分别分析不同电子温度和不同输入形式。','Separate electronic temperatures and input types at each ionic temperature.');
    const curves=group.map(r=>density(r,s,grid,notes));
    const resolved=curves.map(c=>c.gap).filter(Number.isFinite);
    for(const curve of curves)rows.push(curve.meta);
    gaps.push([t,group.length,resolved.length,...stats(resolved)]);
    for(const [k,e] of grid.entries()){
      const ys=curves.map(c=>c.values[k]).filter(Number.isFinite);
      spectrum.push([t,e,...(ys.length===group.length?stats(ys):[null,null]),ys.length,group.length]);
    }
  }
}

const responseLabels={dipole:'dipole_D',polarization:'polarization_Cm2',raman:'alpha_A3'};
function signals(text,s){
  const blocks=[],width=s.response==='raman'?7:4;
  let current,total=0;
  const invalid=()=>fail('电响应数据需要匹配的物理量、温度和等间隔时间列。','Check the response type, temperature and regularly spaced time column.');
  for(const line of text.split(/\r\n?|\n/)){
    if(!line.trim()||line.trim().startsWith('#'))continue;
    const fields=line.trim().split(/\s+/);
    if(fields[0]==='@'){
      if(fields.length!==3||fields[1]!==responseLabels[s.response]||!valid(+fields[2],0))invalid();
      current={temperature:+fields[2],rows:[]};
      blocks.push(current);
      continue;
    }
    if(!current||fields.length!==width||fields.some(v=>!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)||!valid(+v,-1e12,1e12)))invalid();
    const row=fields.map(Number),a=current.rows;
    if(a.length===1)current.dt=number(row[0]-a[0][0],1e-7,1e7,'采样间隔','Time interval');
    if(a.length>1&&(row[0]<=a.at(-1)[0]||Math.abs(row[0]-a[0][0]-current.dt*a.length)>current.dt*1e-5))invalid();
    a.push(row);
    if(++total>100000||a.length>65536)fail('电响应时间序列过长，请分批分析。','Split long time series into separate analyses.');
  }
  if(!blocks.length||blocks.some(b=>b.rows.length<16))
    fail('每段电响应至少需要 16 个样本。','At least 16 samples per response block are required.');
  return blocks;
}
export function optical(text,s,api,notes){
  const isRaman=s.response==='raman';
  const spectrum=api.table(isRaman?'raman':'infrared',['block','temperature_K','frequency_THz','wavenumber_cm1',
    ...(isRaman?['isotropic','anisotropic','parallel','perpendicular','total']:['dipole_power','relative'])]);
  const summary=api.table('optical_peaks',['block','temperature_K','samples','dt_fs','resolution_THz','nyquist_THz','peak_THz','peak_cm1']);
  for(const [idx,{rows,temperature,dt}] of signals(text,s).entries()){
    const g=spectralGrid(rows.length,dt,s.window),block=idx+1;
    const power=fn=>{
      const out=new Float64Array(g.bins),series=rows.map(fn);
      if(series.some(v=>v!==series[0]))g.add(out,g.transform(series));
      return out;
    };
    const xx=power(r=>(r[1]+r[2]+r[3])/3);
    const sum=(arr,k)=>arr.reduce((a,x)=>a+x[k],0);
    const components=[1,2,3].map(i=>power(r=>isRaman?r[i]-r[i%3+1]:r[i]));
    const off=isRaman?[4,5,6].map(i=>power(r=>r[i])):[];
    let peak=null,maximum=0;
    for(const [k,f] of g.frequency.entries()){
      const omega=2*Math.PI*f;
      let values;
      if(isRaman){
        const iso=xx[k],aniso=.5*sum(components,k)+3*sum(off,k);
        const parallel=45*iso+4*aniso,perpendicular=3*aniso;
        values=[iso,aniso,parallel,perpendicular,parallel+perpendicular];
      }else{
        const p=sum(components,k);
        values=[p,omega*omega*p];
      }
      spectrum.push([block,temperature,f,f/.0299792458,...values]);
      if(k&&values.at(-1)>maximum){maximum=values.at(-1);peak=f;}
    }
    if(peak===null)notes.add('ref_silent');
    else if(rows.length<64||peak<=g.resolution||peak>=g.frequency.at(-1)-g.resolution)notes.add('ref_short');
    summary.push([block,temperature,rows.length,dt,g.resolution,g.frequency.at(-1),peak,peak===null?null:peak/.0299792458]);
  }
}
