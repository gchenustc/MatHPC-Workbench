import {segmentDiagnostics,checkDiagnostic} from './potential-workflow.mjs';
import {restraintWarning} from './potential-md-energy.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';
import {noticeIndex} from './potential-notices.mjs';
import {taskText} from './potential-tasks.mjs';
import {statusText} from './potential-curves.mjs';

const labels={
  minimum:['最近原子间距','Shortest contact'],force:['最大力','Peak force'],net:['合力模长','Net force norm'],
  residual:['可动方向残余力','Free force residual'],temperature:['温度','Temperature'],
  pressure:['瞬时压力','Instantaneous pressure'],volume:['每原子体积','Volume per atom'],
  energy:['NVE 总能量最大偏移','Peak NVE energy excursion']
};
export function showDiagnostics(ui,p,index,go){
  const {tr,el,ref,btn,row,input,field}=ui;
  const d=segmentDiagnostics(p,index),r=p.rows[index],m=p.models.find(m=>m.id===r.modelId);
  const {panel,main}=ui.dialog('pw pw-checks',tr('稳定性检查','Stability checks'),
    m.name+' · '+tr('第 ','Segment ')+(d.segment+1)+tr(' 段','')+' · '+d.count+tr(' 帧',' frames'));
  const status=ref(el('div','pw-between'),'checksStatus');
  status.append(el('strong',d.uncertain?'rd-caution':'rd-key',tr('结束状态','Run status')+' · '+statusText(d.status,tr)),
    el('span','pw-sub',tr('帧 ','Frames ')+(d.first+1)+' – '+(d.last+1)));
  main.append(status);
  if(d.restraintStatus==='unverified')main.append(el('div','rd-caution',restraintWarning(tr)));
  const jump=k=>{panel.close();go(k);};
  if(d.uncertain)main.append(el('div','rd-caution',tr('此段未确认收敛。继续计算前请检查结束条件。','Convergence unconfirmed. Check the stopping criteria before continuing.')));
  if(!d.homogeneous)main.append(el('div','rd-caution',tr('段内体系或边界发生变化，请逐帧核对。','The system or its boundaries changed within this segment. Check individual frames.')));
  if(d.codes.length){
    const notices=noticeIndex(tr);
    const list=el('details','pw-fold');
    list.append(el('summary','',tr('段内提示','Segment notes')+' · '+d.codes.length));
    for(const key of d.codes){
      const item=notices.get(key),first=p.rows.findIndex(x=>x.segment===d.segment&&x.warnings.includes(key));
      const link=btn(tr('帧 ','Frame ')+(first+1),'jumpNote-'+key,()=>jump(first),'pw-link');
      list.append(row(el('strong',item?.tone==='value'?'rd-key':'rd-caution',item?.label||key),link));
      if(item&&item.text!==item.label)list.append(el('p','pw-sub',item.text));
    }
    main.append(list);
  }
  const summary=ref(el('div','pw-check-summary'),'checksLimits');
  summary.setAttribute('role','status');
  const grid=el('div','pw-check-grid'),checks=[];
  function update(){
    const tests=checks.map(f=>f()),over=tests.filter(t=>t?.exceeded).length,invalid=tests.some(t=>t?.invalid);
    summary.classList.toggle('rd-caution',invalid||over>0);
    summary.textContent=invalid?tr('请检查限值。','Check limits.'):!tests.some(Boolean)?
      tr('可自定限值，点帧号定位极值。','Set optional limits. Select a frame to inspect an extreme.'):
      tr('已设限值 ','Limits ')+tests.filter(Boolean).length+' · '+tr('超限 ','Exceeded ')+over;
  }
  for(const metric of d.metrics){
    const {key,unit,min,max,kind,count}=metric;
    const card=ref(el('section','pw-card'),'metric-'+key);
    const label=key==='energy'&&d.restraintStatus==='verified'?
      tr('NVE 最大偏移（含约束能）','Peak NVE excursion with restraints'):tr(...labels[key]);
    const direction=kind==='min'?tr('下限','Min'):tr('上限','Max');
    const limit=input('number','limit-'+key,{step:'any',placeholder:tr('可选','Optional')});
    if(key!=='pressure')limit.min=0;
    limit.setAttribute('aria-label',label+' '+direction+' ('+unit+')');
    const extremes=el('div','pw-check-range');
    for(const [item,title] of [[min,tr('最低','Min')],[max,tr('最高','Max')]]){
      if(min.index===max.index&&item===min)continue;
      const see=btn('#'+(item.index+1),'extreme-'+key+'-'+(item===min?'low':'high'),()=>jump(item.index),'pw-link');
      see.setAttribute('aria-label',label+' '+title+tr('在帧 ',' at frame ')+(item.index+1));
      const line=row(el('span','pw-sub',title),el('b','',fmt(item.value,6)),see);
      extremes.append(line);
    }
    const cap=el('div','pw-between');
    cap.append(el('strong','',label),el('small','pw-sub',unit));
    const mark=ref(el('small','pw-sub'),'state-'+key);
    const rule=field(direction,limit);
    rule.classList.add('pw-check-limit');
    card.append(cap,extremes,row(rule,mark));
    checks.push(()=>{
      let result;
      try{
        result=limit.validity.badInput?{invalid:true}:checkDiagnostic(metric,limit.value===''?null:limit.valueAsNumber);
      }catch{result={invalid:true};}
      limit.setAttribute('aria-invalid',String(!!result?.invalid));
      card.classList.toggle('pw-limit-exceeded',!!result?.exceeded);
      mark.classList.toggle('rd-caution',!!(result?.exceeded||result?.invalid));
      const coverage=count+'/'+d.count;
      mark.textContent=result?.invalid?tr('限值无效','Invalid'):result?.exceeded?tr('超限','Exceeded'):
        result?tr('限内','Within')+' · '+coverage:tr('有值 ','Samples ')+coverage;
      return result;
    });
    limit.oninput=update;grid.append(card);
  }
  main.append(summary,grid);
  const help=el('details','pw-fold');help.append(el('summary','',tr('如何判断？','How to read these checks')));
  const lines=[tr('这里只检查当前运行段的已记录帧，横向比较请保持采样间隔一致。限值只在本窗口使用。','Only recorded frames in this segment are checked. Use matching sample intervals. Limits apply to this window only.'),
    tr('受约束时，最大原子力和优化残余力可能不同。是否收敛还取决于应力等停止条件。','With constraints, peak forces and optimization residuals can differ. Convergence can also require stress criteria.'),
    tr('未超限不证明结构稳定。可继续核对声子、弹性、采样长度和时间步收敛。','Staying within limits does not prove stability. Examine phonons, elasticity, sampling duration and time-step convergence.')];
  if(d.restraintStatus==='verified')lines.push(tr('总能量计入弹簧或越界产生的附加能。原始热力学表仍保留势能与动能之和。',
    'The total includes spring or wall energy. The raw thermo table keeps potential plus kinetic energy.'));
  if(d.metrics.some(m=>m.key==='energy'))lines.unshift(tr('NVE 取相对本段首帧的最大总能量绝对变化，每原子计。短轨迹不能确定长期漂移率。',
    'NVE uses absolute total energy changes per atom relative to the segment start. A short run cannot establish a long-term drift rate.'));
  else if(r.timeFs!=null)lines.unshift(tr('仅对时间和总能量完整、条件一致的 NVE 段检查总能量偏移。','Energy excursions require an NVE segment with consistent conditions, times and total energies.'));
  for(const line of lines)help.append(el('p','pw-sub',line));
  main.append(help);update();panel.showModal();
}

export function nextActions(ui,p,index,{start,recheck},panel){
  const {el,btn,row,tr}=ui,r=p.rows[index],seg=p.segments[r.segment];
  const line=row(el('strong','',tr('从第 ','Frame ')+(index+1)+tr(' 帧新建',' →')));
  line.classList.add('pw-next-actions');
  const link=(key,label,fn)=>btn(label,'next-'+key,()=>{panel.close();fn();},'plain');
  line.append(link('single',tr('单点','Single point'),()=>start('single')),
    link('relax',tr('优化','Relax'),()=>start('relax')),link('md',tr('动力学','MD'),()=>start('md')));
  if(r.frame.atoms.every(a=>a.velocity)&&r.timeFs!=null)
    line.append(link('velocity',tr('沿用速度','MD with velocities'),()=>start('md',true)));
  if(p.rows.length>1)line.append(link('pair',tr('同构型复算','Recalculate A/B'),recheck));
  const block=el('section','pw-next-options');
  block.append(line);
  if(!['completed','converged'].includes(seg.status))block.append(el('small','rd-caution',
    tr('此段未确认收敛。','Convergence not confirmed in this segment.')));
  block.append(el('strong','',tr('用完整结果继续','Continue with the full result')));
  return block;
}
export function parentInfo(ui,p){
  const {el,tr,ref}=ui;
  if(!Array.isArray(p.settings.parents))return [];
  const sources=p.settings.parents.filter(r=>r&&Number.isSafeInteger(r.frame)&&r.frame>0&&typeof r.model==='string'&&
    typeof r.job==='string'&&typeof r.mode==='string'&&typeof r.sha256==='string');
  if(!sources.length)return [];
  const list=ref(el('details','pw-fold'),'parentResults');
  list.append(el('summary','',tr('上一步','Previous result')+' · '+sources.length));
  for(const r of sources){
    const head=taskText(r.mode,ui.english)+' · '+r.model+' · '+(r.scope==='input'?tr('初态 · 导入速度','Initial geometry · imported velocities'):r.scope==='result'?tr('完整结果','Full result'):
      tr('帧 ','Frame ')+r.frame+' · '+tr('步 ','Step ')+r.step+(r.timeFs!=null?' · '+fmt(r.timeFs,7)+' fs':''));
    list.append(el('strong','',head),el('p','pw-sub',tr('任务 ','Job ')+r.job+' · SHA-256 '+r.sha256));
  }
  return [list];
}
