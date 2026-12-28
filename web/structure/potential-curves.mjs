import {xColumn,tableLines,dataLabel,columnLabel,initialCurve,elasticComponents} from './potential-data-view.mjs';
import {mdField,alignedMdTable} from './potential-md-fields.mjs';
import {resultNotes} from './potential-insights.mjs';
import {restrainedMd} from './potential-md-energy.mjs';

export function resultQuantities(packet,tr){
  const extra=restrainedMd(packet)?tr('（不含约束能）',' (excl. restraints)'):'';
  return [
    ['energy',tr('势能','Potential energy'),'eV'],['relative',tr('相对首帧','Relative to first'),'eV/atom'],
    ['enthalpy',tr('焓','Enthalpy'),'eV'],['maxForce',tr('最大力','Max force'),'eV/Å'],
    ['rmsForce',tr('均方根力','RMS force'),'eV/Å'],['volume',tr('体积','Volume'),'Å³'],
    ['temperature',tr('温度','Temperature'),'K'],['targetTemperature',tr('热浴温度','Bath temperature'),'K'],
    ['targetPressure',tr('目标压力','Target pressure'),'GPa'],['instantPressure',tr('瞬时压力','Instantaneous pressure'),'GPa'],
    ['pressure',tr('静态压力','Static pressure'),'GPa'],['energyDrift',(packet.settings.mode==='nve'&&!extra?tr('能量漂移','Energy drift'):tr('总能量变化','Total energy change'))+extra,'eV'],
    ['totalEnergy',tr('总能量','Total energy')+extra,'eV'],['kineticEnergy',tr('动能','Kinetic energy'),'eV'],
    ['residual',tr('自由方向残余力','Free force residual'),'eV/Å']
  ];
}
export function chartOptions(ui,packet,tables){
  const {tr}=ui,series=[],{rows}=packet;
  for(const [key,label,unit] of resultQuantities(packet,tr)){
    if(key==='relative'&&!packet.segments.some(s=>s.count>1))continue;
    if(['maxForce','rmsForce'].includes(key)||key==='relative'||rows.some(o=>o[key]!=null))
      series.push({key,label:label+(unit?' ('+unit+')':'')});
  }
  if(tables.stress)for(const [i,column] of tables.stress.columns.slice(1).entries()){
    const field=mdField('stress',column,tr);
    series.push({key:field.id,label:columnLabel(column,tr,'stress'),group:field.group,table:'stress',y:i+1});
  }
  for(const key of Object.keys(packet.tables)){
    const t=tables[key]??packet.tables[key];
    if(key==='input_velocities')continue; // Input rows have no time or frame coordinate.
    const components=elasticComponents(key,t,tr);
    const fixedX=key==='thermal_slopes'?null:xColumn(key,t);
    t.columns.forEach((label,y)=>{
      const x=fixedX??xColumn(key,t,label);
      if(x<0||y===x||label==='frame'||!t.rows.some(r=>Number.isFinite(r[y])))return;
      if(key==='force_errors'&&label==='held_out')return;
      if(components&&(!components.length||['component','T_K','P_GPa','strain_j','stress_i'].includes(label)))return;
      if((key==='thermal_states'||key==='thermal_response')&&['T_K','P_GPa'].includes(label))return;
      if(key==='barostat_trials'&&(label==='stage'||label==='local_step'))return;
      const field=mdField(key,label,tr),prefix=dataLabel(key,tr),text=columnLabel(label,tr,key);
      series.push({key:key+'.'+y,metric:key+'.'+label,label:field?text:prefix+' · '+text,
        group:field?.group??prefix,table:key,x,y,...(components?{components}:{})});
    });
  }
  return series;
}
// The graph and the statistical export must use the same per-frame values.
export function resultValue(row,first,tables,key){
  if(key==='relative'){
    const n=row.frame.atoms.length,m=first.frame.atoms.length;
    return n===m?(row.energy-first.energy)/n:row.energy/n-first.energy/m;
  }
  if(key==='maxForce'||key==='rmsForce')return tables.convergence.rows[row.index][key==='maxForce'?1:2];
  return row[key];
}
export function makeCurve(ui,packet,tables,opt,segment,onError){
  const {tr}=ui,curves=[],n=packet.segments.length;
  let title=opt.label,xLabel=tr('步数','Step');
  if(opt.comparison){
    const trace=opt.comparison;
    if(trace.segment!=null&&trace.segment!==segment)return null;
    xLabel=trace.xLabel;
    curves.push(...trace.curves);
  }else if(opt.table&&opt.table!=='stress'){
    const t=alignedMdTable(packet,tables[opt.table],opt.table,tr,onError);
    if(!t)return null;
    xLabel=columnLabel(t.columns[opt.x],tr,opt.table);
    if(opt.components){
      const component=opt.components.find(([key])=>key===opt.component)??opt.components[0];
      title=component[1]+' · '+title;
    }
    curves.push(...tableLines(t,opt,tr,tables));
  }else{
    const scan=packet.settings.mode==='scan';
    const md=packet.rows.every(r=>r.timeFs!=null);
    const path=packet.rows.every(r=>r.reactionDistance!=null);
    if(scan)xLabel='V / V₀ (%)';
    if(md)xLabel=tr('时间 (fs)','Time (fs)');
    if(path)xLabel=tr('路径长度 (Å)','Reaction path (Å)');
    const stress=opt.table==='stress'?new Map(tables.stress.rows.map(r=>[r[0],r[opt.y]])):null;
    for(const s of packet.segments){
      if(n>8&&segment!==s.segment)continue;
      const m=packet.models.find(m=>m.id===s.modelId);
      const label=n>1?m.name+' · '+(s.segment+1):'';
      let line;
      const first=packet.rows[s.start];
      for(let i=s.start;i<s.start+s.count;i++){
        const r=packet.rows[i];
        const value=stress?stress.get(i):resultValue(r,first,tables,opt.key);
        const x=path?r.reactionDistance:md?r.timeFs:scan?r.percent:r.step;
        if(!Number.isFinite(value)||!Number.isFinite(x)){line=null;continue;}
        if(!line){
          line={x:[],y:[],refs:[],label,markers:s.count<80};
          curves.push(line);
        }
        line.refs.push(i);line.y.push(value);line.x.push(x);
      }
    }
  }
  if(!curves.length)return null;
  const legend=curves.length>10?[]:undefined;
  const linked=curves.some(c=>c.refs.some(Number.isInteger));
  const hint=linked?tr('单击曲线或用方向键定位。','Pick a point or use the arrow keys.'):
    tr('移动到曲线上查看数值。','Hover over the curve for values.');
  return {curves,legend,title,xLabel,yLabel:title,vlines:[],hint};
}
export function statusText(status,tr){
  return ({completed:tr('完成','Completed'),converged:tr('收敛','Converged'),'step-limit':tr('达到步数上限','Step limit'),stalled:tr('未找到下降步','Stalled')})[status]??status;
}
export function noteLabels(tr){
  const notes={dense:tr('近邻数偏多','High coordination'),isolated:tr('存在孤立原子','Isolated sites'),
    eos_unresolved:tr('能量点未能给出可靠的状态方程拟合，保留原始采样。','No reliable equation-of-state fit. Raw samples retained.'),
    close:tr('原子间距过短','Short contact'),extreme:tr('极端压力','Extreme pressure'),nonbulk:tr('非三维周期，不显示体压力','Non-bulk geometry. No bulk pressure.'),
    pressure_rise:tr('随体积增加出现压力上升','Pressure increases on expansion'),orb_limit:tr('近邻数达到上限','Neighbor cap reached')};
  Object.assign(notes,resultNotes(tr));
  return notes;
}
export function primaryCurve(p,opts){
  const fallback=p.models.length>1&&p.rows.length>p.segments.length?'relative':p.settings.mode==='relax'?
    (p.rows.some(r=>r.residual!=null)?'residual':'maxForce'):'energy';
  return initialCurve(p,opts,fallback);
}
