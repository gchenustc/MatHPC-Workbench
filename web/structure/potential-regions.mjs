// Conditions are supplied with the reference data. Never use a prediction to
// choose which reference bin will be used to score that prediction.
import {pressureFactor} from './energy-calculator.mjs';
import {fail} from './potential-study.mjs';

export function regionCuts(value,temperature=false){
  const list=String(value).trim().split(/[,，]/).map(s=>s.trim());
  const out=list.map(Number);
  if(list.length>12||list.some((s,i)=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)||
       !Number.isFinite(out[i])||Math.abs(out[i])>1e8||temperature&&out[i]<=0||i&&out[i]<=out[i-1]))
    fail(temperature?'请按升序输入 1–12 个正温度分界，用逗号分隔。':'请按升序输入 1–12 个压力分界，用逗号分隔。',
      temperature?'Enter 1–12 increasing positive temperature cuts separated by commas.':'Enter 1–12 increasing pressure cuts separated by commas.');
  return out;
}
const bin=(x,cuts)=>cuts.reduce((i,b)=>i+(x>=b?1:0),0);
const rms=(v,n)=>n?Math.sqrt(v/n):null;
const voigt=[0,4,8,5,2,1];
const bad=()=>fail('模型返回的参考对照量无效。','Invalid model prediction in reference comparison.');

export function validateGridSize(compositions,s){
  const groups=s.holdoutGroup?2:1;
  if(compositions*groups*(regionCuts(s.pCuts).length+1)*(regionCuts(s.tCuts,true).length+1)>16000)
    fail('分区过多，请减少分界或按组成分批。','Too many regions. Reduce the cuts or split the file by composition.');
}

export async function evaluateRegions({rows},s,api,notes){
  const ps=regionCuts(s.pCuts),ts=regionCuts(s.tCuts,true);
  const cells=api.table('region_grid',['frame','composition_id','held_out','P_bin','T_bin','P_from_GPa','P_until_GPa',
    'T_from_K','T_until_K','samples','atoms','force_rms_eV_A','force_max_eV_A','stress_samples','stress_rms_GPa',
    'energy_pairs','relative_rms_meV_atom','sparse','worst_stress_frame','worst_energy_frame']);
  const details=api.table('region_samples',['frame','input_index','group_id','composition_id','held_out','P_GPa','T_K',
    'P_bin','T_bin','force_rms_eV_A','force_max_eV_A','worst_site','stress_rms_GPa','anchor_input','relative_error_meV_atom']);
  const bins=new Map(),anchors=new Map(),series=[],points=[];
  for(const {composition} of rows)if(!bins.has(composition)){
    const partitions=[];
    bins.set(composition,partitions);
    for(let h=0;h<=(s.holdoutGroup?1:0);h++)partitions.push(Array.from({length:ps.length+1},()=>Array.from({length:ts.length+1},()=>({
      n:0,atoms:0,f2:0,max:null,peak:null,ns:0,s2:0,sPeak:null,sm:-1,ne:0,e2:0,ePeak:null,em:-1
    }))));
  }
  notes.add('regions_scope');
  if(!s.holdoutGroup)notes.add('regions_unheld');
  for(const [i,{frame,reference:ref,ordinal,composition,group,held}] of rows.entries()){
    const r=await api.predict(frame),n=frame.atoms.length;
    if(!Number.isFinite(r.energy)||r.forces?.length!==n)bad();
    const pi=bin(ref.pressure,ps),ti=bin(ref.temperature,ts),b=bins.get(composition)[+held][pi][ti];
    b.n++;b.atoms+=n;
    let f2=0,max=-1,site=0;
    for(let j=0;j<n;j++){
      const f=r.forces[j],a=ref.forces[j];
      if(f?.length!==3||!f.every(Number.isFinite))bad();
      const d=Math.hypot(f[0]-a[0],f[1]-a[1],f[2]-a[2]);
      f2+=d*d;
      if(d>max){max=d;site=j+1;}
    }
    b.f2+=f2;
    if(b.max===null||max>b.max){b.max=max;b.peak=i;}
    let stress=null,relative=null,anchor=null;
    if(ref.stress&&r.stress){
      const sigma=r.stress.flat();
      if(sigma.length!==9||!sigma.every(Number.isFinite))bad();
      // Use each independent component once, with stress in GPa.
      const sum=voigt.reduce((q,k)=>q+(sigma[k]*pressureFactor-ref.stress[k])**2,0);
      b.ns++;b.s2+=sum;stress=rms(sum,6);
      if(stress>b.sm){b.sm=stress;b.sPeak=i;}
    }else notes.add('ref_stress_missing');
    // Never add the by-construction zero of the anchor to the RMS sample.
    if(ref.energy!==null){
      const key=composition+'_'+group;
      const a=anchors.get(key);
      if(a){
        anchor=a.ordinal;
        relative=1000*((r.energy/n-a.pred)-(ref.energy/n-a.ref));
        b.ne++;b.e2+=relative**2;
        if(Math.abs(relative)>b.em){b.em=Math.abs(relative);b.ePeak=i;}
      }else anchors.set(key,{ordinal,ref:ref.energy/n,pred:r.energy/n});
    }
    details.push([i,ordinal,group,composition,+held,ref.pressure,ref.temperature,pi+1,ti+1,rms(f2,n),max,site,stress,anchor,relative]);
    series.push(r);points.push({step:ordinal,warnings:[]});
  }
  for(const [composition,partitions] of bins)
    for(const [h,map] of partitions.entries())for(const [pi,col] of map.entries())for(const [ti,b] of col.entries()){
      const sparse=b.n>0&&b.n<s.minSamples;
      if(sparse)notes.add('ref_sparse');
      if(!b.n)notes.add('regions_empty');
      cells.push([b.peak,composition,h,pi+1,ti+1,ps[pi-1]??null,ps[pi]??null,ts[ti-1]??0,ts[ti]??null,
        b.n,b.atoms,rms(b.f2,b.atoms),b.max,b.ns,rms(b.s2,6*b.ns),b.ne,rms(b.e2,b.ne),+sparse,b.sPeak,b.ePeak]);
    }
  api.segment(series,points);
}
