import {appendMethodSummary} from './potential-method-summary.mjs';
import {usesConstraints} from './potential-constraint-text.mjs';
// A readable projection of the recorded settings. Never rebuild a job from
// today's form defaults. Older records often include unused control values.
import {composition} from './energy-calculator.mjs';
import {taskText,tasks} from './potential-tasks.mjs';
import {catalogue,matchesEnsembleTimeline} from './potential-ensemble-settings.mjs';

const finite=Number.isFinite;
const active=(key,map)=>typeof key==='string'&&Object.hasOwn(map,key)?map[key]:null;
const measure=(value,unit='')=>finite(value)?String(value)+(unit?' '+unit:''):null;
const range=(a,b,unit)=>!finite(a)?null:finite(b)&&a!==b?a+' → '+b+' '+unit:measure(a,unit);
const basic=new Set(['nve','nvt','npt']);
const protocols=new Set(['ramp','anneal','load','quench','protocol']);
const ensembleTasks=new Set(['ensembleRun','trajectoryWatch']);
const tensor=['XX','YY','ZZ','YZ','XZ','XY'];

export function runSummary(settings,frame,english=false,packet=null){
  const s=settings??{},mode=s.mode,tr=(zh,en)=>english?en:zh;
  const sections=[];
  function group(name){
    const items=[];
    sections.push({name,items});
    return (label,value)=>{if(value!=null&&value!=='')items.push([label,String(value)]);};
  }
  const steps=n=>Number.isSafeInteger(n)&&n>=0?n+tr(' 步',n===1?' step':' steps'):null;
  const option=(key,id)=>catalogue.ensembleRun.fields.find(f=>f.key===key)?.options?.find(v=>v[0]===id)?.[english?2:1];
  const task=basic.has(mode)||typeof mode==='string'&&Object.hasOwn(tasks,mode)?taskText(mode,english):null;
  const main=group(tr('初始条件','Initial conditions'));
  main(tr('任务','Task'),task);
  if(Array.isArray(frame?.atoms)&&frame.atoms.length){
    const n=frame.atoms.length;
    main(tr('结构','Structure'),composition(frame)+' · '+n+tr(' 个原子',n===1?' atom':' atoms'));
  }
  if(Array.isArray(frame?.pbc)&&frame.pbc.length===3&&frame.pbc.every(v=>typeof v==='boolean'))
    main(tr('周期方向','Periodic axes'),['a','b','c'].filter((_,i)=>frame.pbc[i]).join(' · ')||tr('非周期','None'));
  main(tr('净电荷','Charge'),measure(s.charge,'e'));
  main(tr('自旋多重度','Spin multiplicity'),measure(s.multiplicity));

  if(mode==='relax'){
    const add=group(tr('优化设置','Relaxation controls'));
    add(tr('优化算法','Optimizer'),active(s.optimizer,{
      cg:'CG',bfgs:'BFGS',fire:'FIRE',lbfgs:'L-BFGS',plbfgs:tr('预条件 L-BFGS','Preconditioned L-BFGS'),
      descent:tr('最速下降','Steepest descent'),damped:tr('阻尼动力学','Damped dynamics')
    }));
    add(tr('晶胞','Cell'),active(s.cellMode,{
      fixed:tr('固定','Fixed'),volume:tr('等比缩放','Isotropic'),diagonal:tr('沿 X、Y、Z 伸缩','Diagonal XYZ strain'),full:tr('体积与形状','Shape and volume')
    }));
    add(tr('步数上限','Step limit'),steps(s.steps));
    add(tr('单步位移上限','Max displacement'),measure(s.maxStep,'Å'));
    add(tr('力容差','Force tolerance'),measure(s.tolerance,'eV/Å'));
    if(['volume','diagonal','full'].includes(s.cellMode)){
      add(tr('外压','External pressure'),measure(s.pressureGPa,'GPa'));
      add(tr('应力容差','Stress tolerance'),measure(s.stressTolerance,'GPa'));
    }
  }
  if(mode==='scan'){
    const add=group(tr('体积扫描','Volume scan'));
    add(tr('相对体积','Relative volume'),range(s.minPercent,s.maxPercent,'%'));
    add(tr('采样点','Samples'),measure(s.steps));
    add(tr('外压','External pressure'),measure(s.externalGPa,'GPa'));
    add(tr('状态方程','Equation of state'),active(s.eos,{birch:'Birch–Murnaghan',vinet:'Vinet'}));
  }

  const ensemble=ensembleTasks.has(mode),staged=protocols.has(mode);
  if(basic.has(mode)||ensemble||staged){
    const start=s.start??(ensemble?null:'fresh');
    const stages=staged&&Array.isArray(s.stages)&&s.stages.length<=12?s.stages:[];
    const first=staged?stages[0]:s;
    const md=group(tr('动力学','Dynamics'));
    md(tr('时间步长','Time step'),measure(s.dt,'fs'));
    md(tr('本次步数','Run length'),steps(s.steps));
    const checkClock=start==='resume'&&packet!=null;
    const clockOK=checkClock&&matchesEnsembleTimeline(packet);
    if(clockOK)md(tr('累计步号','Step range'),packet.rows[0].step+' → '+packet.rows.at(-1).step);
    md(tr('初速度','Initial velocities'),active(start,{
      fresh:tr('按温度采样','Thermal sampling'),velocities:tr('从结构导入','From structure'),
      previous:tr('上次末帧，另起计算','Previous final frame, new run'),resume:checkClock&&!clockOK?tr('断点时序未核实','Checkpoint clock unverified'):tr('沿用断点状态','From checkpoint')
    }));
    if(start==='fresh')md(tr('采样初温','Sampling temperature'),measure(s.initialK??first?.temperature,'K'));
    if((start==='velocities'||start==='previous')&&typeof s.removeDrift==='boolean')
      md(tr('去质心平动','Remove COM drift'),s.removeDrift?tr('是','Yes'):tr('否','No'));
    if(ensemble){
      if(s.equilibration>0)md(tr('平衡截止步','Equilibration cutoff'),measure(s.equilibration));
      md(tr('存帧间隔','Save interval'),steps(s.saveEvery));
    }
    if(mode==='trajectoryWatch'){
      md(tr('复核间隔','Check interval'),steps(s.watchEvery));
      md(tr('力差提醒值','Force alert'),measure(s.warnForce,'eV/Å'));
    }
    if(s.integrator==='rattle')md(tr('约束积分','Constrained integrator'),'RATTLE');
    const name=stage=>stage==='npt'&&ensemble&&s.barostat==='stress'?'NσT':
      active(stage,{nve:'NVE',nvt:'NVT',npt:'NPT',nph:'NPH'});
    function describe(p,kind,i){
      const label=name(kind);
      if(!label)return;
      const add=staged?group(tr('阶段 ','Stage ')+(i+1)+' · '+label):md;
      if(staged)add(tr('阶段步数','Stage length'),steps(p.steps));
      else add(tr('系综','Ensemble'),label);
      if(kind==='nve')return;
      if(kind==='nvt'||kind==='npt'){
        const thermo=ensemble?p.thermostat:'langevin';
        add(tr('热浴目标','Bath target'),range(p.temperature,ensemble?null:p.endTemperature,'K'));
        add(tr('温控','Thermostat'),s.integrator==='rattle'?'Langevin':option('thermostat',thermo));
        add(tr('控温时间','Thermostat time'),measure(p.tauFs,'fs'));
        if(thermo==='nhc'){
          add(tr('链长度','Chain length'),measure(p.chainLength));
          add(tr('链子步数','Chain substeps'),measure(p.subcycles));
        }
      }
      if(kind!=='npt'&&kind!=='nph')return;
      const baro=kind==='nph'?'mtk':ensemble?p.barostat:'mc';
      if(baro==='stress'){
        const values=tensor.map(key=>p['sigma'+key]);
        if(values.every(finite)){
          add(tr('正应力 xx / yy / zz','Normal stress xx / yy / zz'),values.slice(0,3).join(' / ')+' GPa');
          add(tr('剪应力 yz / xz / xy','Shear stress yz / xz / xy'),values.slice(3).join(' / ')+' GPa');
        }
      }else add(tr('外压','External pressure'),range(p.pressureGPa,ensemble?null:p.endPressure,'GPa'));
      if(kind==='nph'){
        add(tr('压控','Barostat'),tr('MTK 等比活塞','Isotropic MTK piston'));
        add(tr('活塞时间','Piston time'),measure(p.tauPFs,'fs'));
        add(tr('活塞质量参考温度','Piston mass reference'),measure(p.pistonK,'K'));
        return;
      }
      add(tr('压控','Barostat'),option('barostat',baro));
      add(tr('调压间隔','Barostat interval'),steps(p.barostatInterval));
      if(baro==='mc')add(tr('体积试探半宽','Volume trial half-width'),measure(p.volumeStep,'%'));
      else if(option('barostat',baro)){
        add(tr('控压时间','Barostat time'),measure(p.tauPFs,'fs'));
        add(tr('压缩率估值','Compressibility'),measure(p.compressibility,'GPa⁻¹'));
      }
    }
    if(staged)stages.forEach((p,i)=>describe(p,p?.mode,i));
    else describe(s,ensemble?s.ensemble:mode);
  }
  appendMethodSummary(s,{group,tr,steps,measure,range,frame,packet});
  if(usesConstraints(s)){
    const add=group(tr('约束','Constraints'));
    if(Array.isArray(s.frozen)){
      const sites=new Set(s.frozen.map(f=>f?.i).filter(Number.isSafeInteger));
      if(sites.size)add(tr('含固定方向的原子','Sites with fixed axes'),sites.size);
    }
    if(Array.isArray(s.locks)&&s.locks.length)add(tr('内部约束','Internal constraints'),s.locks.length);
    if(Array.isArray(s.rules)&&s.rules.length)add(tr('自定义规则','Custom rules'),s.rules.length);
  }
  return sections.filter(section=>section.items.length);
}
