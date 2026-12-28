import {readLogExcerpt} from './case-links.mjs';
import {normalizeVelocityUnit,velocityCadence,velocityColumns,velocityFields,velocityPrintProfiles} from './cp2k-velocity.mjs';

export const velocityKind='velocity-xyz';
export const velocityProfiles=[['','未确认'],...velocityPrintProfiles.map(version=>[version,'CP2K '+version])];
export const velocityProfileLabel='确认同段速度和 .ener 的原始版本';
export const velocityUnits=[['unknown','按帧头核对，未声明则保留原值'],
  ...['bohr/au_time','Å/fs','Å/ps','nm/ps','m/s'].map(unit=>[unit,unit])];
export const velocityHint='只读速度 XYZ。单位选择仅标注原值，不换算。不能用作坐标、力或续算初速。';
const unitLabels={header:'帧头声明',user:'用户指定',unknown:'单位未确认，仅原值',conflict:'单位冲突，仅原值'};
const matchLabels={log:'已匹配主日志',ener:'已匹配热力学表',noStep:'无对应步号',missingTime:'缺少匹配时间',
  missingEner:'.ener 缺少同一步记录',
  time:'时间不一致',energy:'能量不一致',atoms:'原子数不一致',ambiguous:'匹配有歧义',
  unit:'单位冲突',segment:'运行段不一致',unknown:'证据不足'};

export function exactVelocityName(plan) {
  // CP2K adds suffixes to ordinary filenames. Only =name is an exact declaration.
  return /^=(?:\.\/)?([^/\\]+)$/.exec(plan?.filename ?? '')?.[1];
}

export function velocityRoleError(name,format,files={},plans=[],previous) {
  const plan=plans.find(item=>item.name==='速度轨迹');
  const basename=name.split('/').at(-1);
  const knownVelocity=files.velocities===name || exactVelocityName(plan)===name ||
    /(?:^|[-_.])(?:vel|velocities|velocity)(?:-\d+)?\.xyz$/i.test(basename);
  const knownOther=[files.coordinates,files.forces].includes(name) ||
    plans.some(item=>['轨迹','力轨迹'].includes(item.name) && exactVelocityName(item)===name) ||
    /(?:^|[-_.])(?:pos|frc|force|forces)(?:-\d+)?\.xyz$/i.test(basename);
  if (format===velocityKind) {
    if (knownOther || previous && previous!==velocityKind || /\.restart(?:\.bak-\d+)?$/i.test(basename))
      return '该文件已有其他用途，请核对速度 XYZ 来源。';
    if (exactVelocityName(plan)===name && plan.format && !/^(?:XYZ|XMOL)$/i.test(plan.format))
      return '输入声明的速度格式不是 XYZ / XMOL。';
  } else if (knownVelocity || previous===velocityKind) return '速度文件只能按速度 XYZ 读取。';
}

export function velocitySummary(data,match,plan,filename) {
  const {velocityUnit:unit,velocityUnitSource:source,velocityIssues:issues}=data;
  const details=[unitLabels[source] ?? unitLabels.unknown,unit && unit!=='unknown' && unit,
    issues?.unsupportedUnit && '跳过不受支持或量纲不符的速度单位 '+issues.unsupportedUnit,
    issues?.incomplete && '跳过未完整帧 '+issues.incomplete,issues?.invalid && '跳过无效帧 '+issues.invalid];
  if (data.fileUnitConflict) details.push('全文件单位存在冲突，所选段单独核对。');
  if (match) {
    details.push('已配对 '+match.matched+' 条','独立 '+match.unmatched+' 条');
    for (const [code,count] of Object.entries(match.issues ?? {})) if (count>0)
      details.push((matchLabels[code] ?? matchLabels.unknown)+' '+count);
  }
  if (plan) {
    const expected=exactVelocityName(plan);
    const plannedUnit=normalizeVelocityUnit(plan.unit ?? '');
    if (expected && expected!==filename) details.push('与输入指定的文件名不同');
    else if (plan.unit && plannedUnit!=='unknown' && unit && unit!=='unknown' && unit!==plannedUnit)
      details.push('与输入声明的单位不同');
    if (plan.unit) details.push('输入声明不能替代帧头证据');
  }
  return details.filter(Boolean).join(' · ');
}

function escapeDetails(details,target) {
  details.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || !details.open) return;
    event.preventDefault();event.stopPropagation();details.open=false;target().focus();
  });
}

// Keep source excerpts separate from coordinate links. An older asynchronous
// reply must not survive a frame change, a refresh or removal of its source.
export function velocityEvidence(doc,lookup) {
  const node=tag=>doc.createElement(tag);
  const root=node('section'), info=node('div'), details=node('details'), heading=node('summary'), raw=node('pre');
  const evidence=node('details'), evidenceTitle=node('summary'), ledger=node('dl'), energyDetails=node('details'),
    energyTitle=node('summary'), energyRaw=node('pre');
  const tr=(zh,en)=>(doc.defaultView.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en') ? en : zh;
  evidence.dataset.cp2kVelocityPair='';
  ledger.className='cp2k-velocity-pair';
  energyRaw.className='vout-raw';energyRaw.dataset.rdtVerbatim='';
  evidence.append(evidenceTitle,ledger,energyDetails);energyDetails.append(energyTitle,energyRaw);
  let energyTicket=0;
  energyDetails.addEventListener('toggle',async()=>{
    const id=++energyTicket, ref=active?.row.velocityPair?.ener?.ref, src=lookup?.(ref?.source);
    energyRaw.textContent='';
    if (!energyDetails.open || !ref || !src) return;
    try {
      const excerpt=await readLogExcerpt(src,ref);
      if (id===energyTicket) energyRaw.textContent=excerpt;
    } catch(error) {if (id===energyTicket) energyRaw.textContent=error.message;}
  });
  const set=(node,zh,en)=>{node.translate=false;node.textContent=tr(zh,en);};
  function renderPair(){
    const row=active?.row, pair=row?.velocityPair, ener=pair?.ener;
    set(evidenceTitle,'逐帧配对依据','Frame pairing evidence');
    set(energyTitle,'查看 .ener 原始行','Show original .ener row');
    energyDetails.hidden=!ener?.ref || !lookup?.(ener.ref.source);
    evidence.hidden=!row;
    ledger.replaceChildren();
    if (!row) return;
    function append(zh,en,value){
      const dt=node('dt'),dd=node('dd');set(dt,zh,en);dd.dataset.rdtVerbatim='';
      dd.textContent=value ?? '—';ledger.append(dt,dd);
    }
    const unit=(token,label)=>token==null ? '—' : token+' '+label;
    const status={log:['时间与势能证据相容（日志）','Consistent evidence (main log)'],
      ener:['时间与势能证据相容（.ener）','Consistent evidence (.ener)'],
      noStep:['段内没有对应步','No corresponding step in this segment'],
      missingTime:['缺少实读时间','Reported time missing'], time:['实读时间不一致','Reported times disagree'],
      missingEner:['.ener 缺少同一步记录，请核对能量和速度的写出间隔。','No .ener row for this step. Check energy and velocity output intervals.'],
      energy:['标题 E 与势能不一致','Title E and potential energy disagree'],
      ambiguous:['同段有重复候选','Duplicate candidates in this segment'],
      unit:['速度量纲未确认或冲突','Velocity unit is unconfirmed or conflicts'],
      atoms:['原子数不一致','Atom counts disagree'],segment:['尚未唯一确定单一运行段','Select a single unambiguous run segment'],
      unknown:['证据不足','Insufficient evidence']};
    const reason=status[row.velocityMatch ?? 'unknown'] ?? status.unknown;
    append('状态','Status',tr(...reason));
    append('段 / 步','Segment / step',(pair?.segment ?? row.segment ?? '—')+' / '+row.step);
    append('速度 XYZ 原始时间与 E','Velocity XYZ raw time and E',
      unit(row.velocityPrint?.time ?? rawTime(row),'fs')+' / '+unit(row.velocityPrint?.potential ?? row.velocityEnergy,'Ha'));
    if (ener) append('.ener 时间与 Pot.（不比较 Kin. 或 Cons. Qty.）','.ener time and Pot. (not Kin. or Cons. Qty.)',
      [ener.source,ener.line && '#'+ener.line,unit(ener.time,'fs'),unit(ener.potential,'Ha')].filter(Boolean).join(' · '));
    if (pair?.log) append('日志时间与势能','Log time and potential energy',
      [pair.log.source,pair.log.line && '#'+pair.log.line,unit(pair.log.time,'fs'),unit(pair.log.potential,'Ha')].filter(Boolean).join(' · '));
    if (pair?.rule==='native-rounded') append('确认格式','Confirmed format',tr(
      'CP2K '+pair.profile+' · 时间小数 3/6 位，势能 10/9 位，核对舍入区间。','CP2K '+pair.profile+' · Compares rounding intervals using 3/6 time decimals and 10/9 energy decimals.'));
    else if (pair?.rule==='native-unconfirmed') append('来源限制','Provenance limit',tr(
      '未确认原始输出版本或与日志不符，不凭打印数值确认配对。','The original version is unconfirmed or differs from the log. Printed values alone cannot establish a pair.'));
    else append('来源限制','Provenance limit',tr(
      '未确认固定打印格式，不使用舍入窗口。','The print format is unconfirmed. No rounding allowance applies.'));
  }
  doc.defaultView.addEventListener('rdt-language-change',renderPair);
  root.className='output-check-panel cp2k-velocity-evidence';
  root.hidden=true;info.className='output-check-note';details.className='rs-raw-record';
  heading.textContent='核对速度原帧';raw.className='vout-raw';raw.dataset.rdtVerbatim='';
  details.append(heading,raw);root.append(info,details,evidence);
  let active,revision=0,returnTo;
  escapeDetails(details,()=>returnTo?.isConnected ? returnTo : heading);
  function reveal(trigger) {
    if (!active) return;
    returnTo=trigger;details.open=true;heading.focus();heading.scrollIntoView({block:'nearest'});
  }
  async function show() {
    const ticket=++revision;
    raw.textContent='';
    if (!active || !details.open) return;
    const {source,ref}=active;
    raw.textContent='正在读取原文…';
    try {
      const value=await readLogExcerpt(source,ref);
      if (ticket===revision) raw.textContent=value;
    } catch(error) {if (ticket===revision) raw.textContent=error.message;}
  }
  details.addEventListener('toggle',show);
  function update(row,source) {
    const ref=row?.refs?.velocity;
    if (!ref || !source || source.data.kind!==velocityKind) {
      active=returnTo=undefined;root.hidden=true;revision++;energyTicket++;energyDetails.open=false;energyRaw.textContent='';raw.textContent=info.textContent='';renderPair();return;
    }
    if (active?.row===row && active.source===source && active.version===source.version) return;
    returnTo=undefined;
    active={source,ref,row,version:source.version};root.hidden=false;
    energyTicket++;energyDetails.open=false;energyRaw.textContent='';renderPair();
    const unit=row.velocityUnit;
    const label=(text,cls='')=>Object.assign(node('span'),{textContent:text,className:cls});
    const where=node('div'),name=label(source.name,'rd-key');
    name.dataset.rdtVerbatim='';name.dir='auto';
    where.append(name,' · ',['原文行 '+ref.line,'字节偏移 '+ref.start,'步 '+row.step,
      Number.isFinite(rawTime(row)) && rawTime(row)+' fs'].filter(Boolean).join(' · '));
    const state=node('div');
    if(row.velocityMatch)state.append(label(matchLabels[row.velocityMatch] ?? matchLabels.unknown),' · ');
    state.append(label(unitLabels[row.velocityUnitSource] ?? unitLabels.unknown,
      !unit || unit==='unknown' ? 'rd-caution' : ''));
    if(unit&&unit!=='unknown')state.append(' · ',label(unit,'rd-key'));
    const speeds=node('div');speeds.className='output-check-metrics';
    for(const [text,value] of [['最大原子速率',row.maxSpeed],['RMS 原子速率',Number(row.rmsSpeed.toPrecision(9))]]){
      const tile=node('div');tile.className='output-check-item';
      tile.append(label(text),' ',label(value,'output-check-value'));speeds.append(tile);
    }
    if(ref.end-ref.start>65536)where.append(' · ',label('仅显示前 64 KiB','rd-caution'));
    info.className='output-check-note cp2k-speed-reading';
    info.replaceChildren(where,state,speeds);
    void show();
  }
  return {root,update,reveal,dispose:()=>{doc.defaultView.removeEventListener('rdt-language-change',renderPair);revision++;energyTicket++;}};
}

const cadenceReasons={
  ok:'间隔符合所用步距',off:'计划为 OFF，不估算缺点',zero:'MD 为 0，不估算缺点',
  insufficient:'间隔证据不足',conflict:'步距证据冲突，不估算缺点',invalid:'步距声明无效',irregular:'存在异常间隔'
};
const anomalyLabels={gap:'整倍间隔',duplicate:'重复步号',irregular:'非整倍间隔',
  invalid:'步号无效',reset:'步号或时间回退',addLast:'可能的 ADD_LAST 末帧'};

function rawTime(row) {
  // Timeline rows also carry an offset clock. Never substitute it for missing evidence.
  return Object.hasOwn(row,'rawTime') ? row.rawTime : row.time;
}

function cadenceDat({source,segment,index,rows,report,evidence,plan}) {
  const field=value=>String(value ?? '').replace(/[\x00-\x1f\x7f]+/g,' ');
  const anomalies=new Map(report.anomalies.map(item=>[item.toLine,item]));
  const headers=['source','segment','file_segment','step','raw_time_fs',...velocityColumns,'header_unit',
    'segment_unit','segment_unit_source','file_unit_conflict','plan_level','plan_md','plan_add_last',
    'declared_stride','observed_stride','stride','stride_source','cadence_reason','missing_windows','missing_points',
    'previous_line','previous_step','delta','interval_reason','interval_missing_points','first_missing','last_missing'];
  const md=plan?.each?.filter(item=>item.kind==='MD').map(item=>item.steps).join('|');
  const lines=['# CP2K velocity sampling check. File order, one-based segments and lines, raw values only.',
    '# Estimates between observed steps only. A gap does not prove data loss. Interval fields refer to the preceding frame.',
    headers.join('\t')];
  for (const [i,row] of rows.entries()) {
    const ref=row.refs.velocity, previous=rows[i-1], issue=anomalies.get(ref.line);
    const delta=previous && Number.isSafeInteger(previous.step) && Number.isSafeInteger(row.step) ? row.step-previous.step : null;
    lines.push([source.path ?? source.name,segment,index+1,row.step,rawTime(row),...velocityFields(row),ref.declaredUnit,
      evidence.velocityUnit,evidence.velocityUnitSource,Number(evidence.fileUnitConflict),plan?.level,md,plan?.last,
      report.declared,report.observed,report.stride,report.source,report.reason,report.missingWindows,report.missingPoints,
      previous?.refs.velocity.line,previous?.step,delta,issue?.reason,issue?.missingPoints,issue?.firstMissing,issue?.lastMissing]
      .map(field).join('\t'));
  }
  return lines.join('\n')+'\n';
}

// One selected run only. Keep the original file order even on the time-sorted timeline.
export function velocityCadencePanel(doc,{saveDat,locate}) {
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const button=(text,fn)=>{
    const node=el('button',text);node.type='button';node.addEventListener('click',fn);return node;
  };
  const root=el('section','','output-check-panel cp2k-velocity-cadence'), head=el('div','','output-check-head');
  const info=el('div','','output-check-note'), metrics=el('div','','output-check-grid');
  const result=el('p'), warnings=el('div','','output-check-note'), pairs=el('p','','output-check-note');
  const details=el('details'), title=el('summary','查看异常间隔与原行'), scroll=el('div','','output-check-scroll');
  const actions=el('div','','output-check-actions'), page=el('span'), status=el('span','','output-check-note');
  const pageSize=30;
  let active,first=0;
  const back=button('上一页',()=>{first-=pageSize;renderPage();});
  const next=button('下一页',()=>{first+=pageSize;renderPage();});
  const save=button('导出速度间隔核验 DAT',async()=>{
    const snapshot=active;
    if (!snapshot) return;
    status.textContent='';save.disabled=true;
    try {
      const saved=await saveDat('cp2k-velocity-cadence',cadenceDat(snapshot));
      if (active===snapshot && !saved?.cancelled) status.textContent='DAT 已保存。';
    } catch(error) {if (active===snapshot) status.textContent=error.message;}
    finally {if (active===snapshot) save.disabled=false;}
  });
  status.setAttribute('role','status');root.hidden=true;
  const cadenceTip=doc.defaultView.rdtReading?.hint('间隔判据',[
    '仅核对段内相邻记录，不外推首尾。疑缺不等于丢帧。',
    'Only adjacent records within the same segment are compared. No extrapolation at either end. A suspected gap does not prove frame loss.'
  ]);
  head.append(el('strong','速度采样间隔核验'));
  if(cadenceTip)head.append(cadenceTip);
  head.append(save);
  actions.append(back,page,next);
  details.append(title,scroll,actions);details.addEventListener('toggle',renderPage);
  escapeDetails(details,()=>title);
  root.append(head,info,metrics,result,pairs,warnings,details,status);
  function renderPage() {
    scroll.replaceChildren();
    if (!details.open || !active) return;
    const {report,rows}=active, items=report.anomalies;
    const table=el('table','','output-check-table'), thead=el('thead'), labels=el('tr'), body=el('tbody');
    for (const label of ['间隔判据','起步','止步','步距','疑缺点数','首末疑缺步号','起始原行','结束原行'])
      labels.append(el('th',label));
    thead.append(labels);table.append(thead,body);
    for (const item of items.slice(first,first+pageSize)) {
      const tr=el('tr');
      const range=item.firstMissing==null ? '—' : item.firstMissing===item.lastMissing ?
        item.firstMissing : item.firstMissing+' … '+item.lastMissing;
      for (const value of [anomalyLabels[item.reason],item.fromStep,item.toStep,item.delta,item.missingPoints,range])
        tr.append(el('td',value ?? '—'));
      for (const line of [item.fromLine,item.toLine]) {
        const cell=el('td');
        if (line==null) cell.textContent='—';
        else cell.append(button(line,event=>{
          const row=rows.find(row=>row.refs.velocity.line===line);
          if (row) locate(row,event.currentTarget);
        }));
        tr.append(cell);
      }
      body.append(tr);
    }
    scroll.append(table);actions.hidden=items.length<=pageSize;
    const focused=doc.activeElement;
    back.disabled=first===0;next.disabled=first+pageSize>=items.length;
    page.textContent=(first+1)+'–'+Math.min(first+pageSize,items.length)+' / '+items.length;
    if (back.disabled && focused===back) next.focus();
    if (next.disabled && focused===next) back.focus();
  }
  function update(selection) {
    if (active?.selection===selection) return;
    active=undefined;root.hidden=!selection;save.disabled=!selection;status.textContent='';
    first=0;scroll.replaceChildren();info.replaceChildren();metrics.replaceChildren();
    result.textContent=pairs.textContent=warnings.textContent=page.textContent='';
    if (!selection) {details.open=false;return;}
    const {source,index,segment,rows,evidence,plan}=selection;
    const report=velocityCadence(source.data.runs[index].rows,{plan});
    active={...selection,selection,report};
    const name=el('span',source.name ?? source.path);
    name.dataset.rdtVerbatim='';
    info.append(name,' · ',el('span','文件段号'),' '+(index+1)+' · ',el('span','关联段号'),' '+segment+
      ' · ',el('span',unitLabels[evidence.velocityUnitSource] ?? unitLabels.unknown),
      evidence.velocityUnit && evidence.velocityUnit!=='unknown' ? ' '+evidence.velocityUnit : '');
    const addLast=report.anomalies.filter(item=>item.reason==='addLast').length;
    const planMD=plan?.each?.filter(item=>item.kind==='MD').map(item=>item.steps).join(' / ');
    for (const [label,value,attention] of [['计划步距 (MD)',planMD || '—'],['实读主步距',report.observed],['完整帧数',rows.length],
      ['异常间隔数',report.anomalies.length-addLast,true],['疑缺区间数',report.missingWindows,true],['疑缺点数',report.missingPoints,true]]) {
      const tile=el('div','','output-check-item');
      if(attention&&value>0)tile.dataset.attention='true';
      tile.append(el('span',label,'output-check-note'),el('strong',value ?? '—','output-check-value'));metrics.append(tile);
    }
    result.className=report.reason==='ok' ? 'output-check-note' : 'output-check-warning';
    result.append(el('span',cadenceReasons[report.reason]));
    if (report.stride!=null) result.append(' · ',el('span',report.source==='declared' ? '按计划步距' : '按实读主步距'),' '+report.stride);
    if (addLast) result.append(' · ',el('span',anomalyLabels.addLast));
    const counts=new Map();
    for (const row of rows) {
      const code=row.velocityMatch ?? 'unknown';
      counts.set(code,(counts.get(code) ?? 0)+1);
    }
    for (const [code,count] of counts) {
      if (pairs.childNodes.length) pairs.append(' · ');
      pairs.append(el('span',matchLabels[code] ?? matchLabels.unknown),' '+count);
    }
    if (evidence.fileUnitConflict) warnings.append(el('p','全文件单位存在冲突，所选段单独核对。','output-check-warning'));
    if(!cadenceTip||report.missingPoints)warnings.append(el('span','仅核对段内相邻记录，不外推首尾。疑缺不等于丢帧。'));
    details.hidden=!report.anomalies.length;
    if (details.hidden) details.open=false;
    else if (details.open) renderPage();
  }
  return {root,update};
}
