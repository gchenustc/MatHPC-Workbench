import {mountChargeComparison} from './charge-comparison-panel.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {researchUI} from './research-ui.mjs';
import {multiwfnPractice,checkMultiwfnPractice} from './multiwfn-wb11-practice.mjs';
import {readCube} from './cube-field.mjs';
import {add,knownPeriodicAxes,nearestImageSolver,sub} from './visual/bonds.mjs';
import {canvasPng} from './scientific-tools-ui.mjs';
import {cpColors,interactionColor,interactionScatter,linkCriticalPointAtoms,matchResultAtoms,parseBondOrderMatrix,parseBondOrderPairs,
  parseCharges,readCriticalPoints,readTopologyPaths,weakGridRole,weakInteractionSurface} from './multiwfn-results.mjs';

const safe=value=>String(value ?? '').replace(/[\t\r\n]/g,' ');
const sourceLeaf=name=>name.split(/[\\/]/).at(-1);
const precision=value=>Number.isFinite(value) ? Number(value.toPrecision(8)) : '—';
const finite=Number.isFinite;

function frameMatches(frame,before) {
  if (frame===before) return true;
  if (!frame || !before || frame.atoms.length!==before.atoms.length || frame.step!==before.step ||
      frame.units!==before.units || Boolean(frame.cell)!==Boolean(before.cell)) return false;
  if (frame.cell?.some((axis,i)=>axis.some((n,j)=>Math.abs(n-before.cell[i][j])>1e-7))) return false;
  const axes=knownPeriodicAxes(before);
  if (knownPeriodicAxes(frame).some((enabled,i)=>enabled!==axes[i])) return false;
  return frame.atoms.every((atom,i)=>{
    const previous=before.atoms[i];
    return atom.id===previous.id && atom.element===previous.element &&
      atom.position.every((n,j)=>Math.abs(n-previous.position[j])<1e-6);
  });
}

export function mountMultiwfnResults({doc,el,button,field,input,choices,help,frame,readText,readVolume,save,saveChart,onDisplay,focus,center,sample,onSampleReady,saveSample}) {
  const panel=el('details','swb-tool-card'),notice=el('p','swb-hint');
  const frameStatus=el('p','swb-hint');
  frameStatus.hidden=true;
  const title=el('summary','','电子结构结果');
  help.add(title,'选择与当前结构匹配的结果文件。导入后，结果会随对应的结构帧显示。');
  panel.append(title,notice,frameStatus);
  notice.setAttribute('role','status');
  const grid=(...nodes)=>{const row=el('div','swb-toolbar');row.append(...nodes);return row;};
  const card=(name,...nodes)=>{const details=el('details','swb-tool-card');details.append(el('summary','',name),...nodes);panel.append(details);return details;};
  const scaleBar=(name,stops)=>{
    const scale=el('div','swb-analysis-scale'),ramp=el('span','swb-analysis-ramp'),labels=el('div','swb-analysis-scale-labels');
    scale.hidden=true;ramp.setAttribute('aria-hidden','true');
    ramp.style.background='linear-gradient(90deg,'+stops.join(',')+')';
    scale.append(el('span','',name),ramp,labels);
    return {scale,update(values){scale.hidden=false;labels.replaceChildren(...values.map(value=>el('span','',String(value))));}};
  };
  const checkbox=(checked=false)=>input('checkbox',{checked});
  const number=(value,min,step='any')=>input('number',{value,min,step});
  const fieldFile=(label,accept)=>{
    const local=input('file',{accept});
    const remote=input('text',{placeholder:'在服务器输入文件名或绝对路径'});
    local.onchange=()=>{if (local.files.length) remote.value='';};
    remote.oninput=()=>{if (remote.value) local.value='';};
    return {local,remote,labels:[field(label,local),...(readText ? [field(label+'（远程）',remote,
      '相对文件名以当前结构的服务器目录为基准，也可输入服务器绝对路径。')] : [])]};
  };
  function source(files) {
    const local=files.local.files[0],path=files.remote.value.trim();
    if (!local && (!path || !readText)) throw Error('请选择或指定所需文件。');
    return {name:local?.name ?? path,
      text:async signal=>{
        if (local && local.size>64*1024*1024) throw Error('文本文件超过 64 MiB。');
        return local ? local.text() : readText(path,signal);
      },
      volume:async (signal,progress)=>{
        if (!local && !readVolume) throw Error('远程网格读取不可用。');
        return local ? readCube({size:local.size,signal,progress,read:async(at,n)=>new Uint8Array(await local.slice(at,at+n).arrayBuffer())}) :
          readVolume(path,signal,progress);
      }};
  }
  function table(holder,headers,entries) {
    const node=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
    for (const title of headers) tr.append(el('th','',title));
    head.append(tr);node.append(head,body);
    for (const record of entries) {
      const tr=el('tr');
      for (const value of record) {
        const td=el('td');
        if (value?.nodeType) td.append(value);else td.textContent=String(value ?? '—');
        tr.append(td);
      }
      body.append(tr);
    }
    holder.replaceChildren(...(entries.length ? [node] : []));
  }
  function dat(kind,sourceName,metadata,headers,rows) {
    const lines=['# Source: '+safe(sourceName),...metadata.map(value=>'# '+safe(value)),headers.join('\t')];
    for (const row of rows) lines.push(row.map(safe).join('\t'));
    lines.push('');
    return save(kind,lines.join('\n'));
  }
  function alert(message) {notice.textContent=message;}
  const controllers=new Set();
  let disposed=false;
  async function task(control,action,output) {
    if (control.disabled || disposed) return;
    control.disabled=true;
    output?.reading(true);
    const controller=new AbortController();
    controllers.add(controller);
    try {
      const model=frame();
      if (!model?.atoms?.length) throw Error('请先打开用于关联的结构。');
      await action(model,controller.signal,controller);
      if (!disposed) output?.loaded();
    } catch(error) {if (!disposed) alert(error.message);}
    finally {controllers.delete(controller);if (!disposed) {control.disabled=false;output?.reading(false);}}
  }
  const {tr,win}=researchUI(doc),results=[];
  // Each card owns a snapshot. Picking another source leaves the previous
  // visualization visible, but it cannot be exported as the new file's data.
  function resultOutput(sources,...settings) {
    const note=el('p','swb-hint'),stale=el('p','swb-hint');
    const feedback=tableSaveFeedback({tr},note),actions=[];
    const controls=[...sources.flatMap(f=>[f.local,f.remote]),...settings];
    let valid=false,previous=false,reading=false,writing=false;
    stale.dataset.rdtVerbatim='';
    stale.setAttribute('role','status');
    function refresh(){
      for(const {control,available} of actions)control.disabled=!valid || reading || writing || !available();
      stale.hidden=!previous || valid || reading;
      stale.textContent=stale.hidden?'':tr('仍显示上次结果。请重新读取后再导出。','Showing the previous result. Reload before exporting.');
    }
    function invalidate(){valid=false;feedback.reset();refresh();}
    for(const pair of sources){
      pair.local.addEventListener('change',invalidate);
      pair.remote.addEventListener('input',invalidate);
    }
    for(const control of settings)control.addEventListener('change',invalidate);
    function action(key,title,available,write) {
      const control=button(title,async()=>{
        if(disposed || control.disabled || writing || !valid)return;
        writing=true;refresh();
        try {await feedback.write(write);}
        finally {writing=false;if(!disposed)refresh();}
      });
      control.dataset.mwExport=key;
      actions.push({control,available});refresh();
      return control;
    }
    const result={note,stale,action,refresh,feedback,get current(){return valid;},
      reading(active){
        reading=active;
        for(const control of controls)control.disabled=active;
        if(active)invalidate();else refresh();
      },
      loaded(){valid=previous=true;feedback.reset();refresh();}};
    results.push(result);
    return result;
  }
  const translate=()=>{for(const result of results){result.feedback.refresh();result.refresh();}};
  win.addEventListener('rdt-language-change',translate);

  const chargeSource=fieldFile('电荷文件 CHG / PQR','.chg,.pqr,.txt'),chargeMode=checkbox(true);
  const chargeMethod=choices([['未注明','未注明'],['Hirshfeld','Hirshfeld'],['Hirshfeld-I','Hirshfeld-I'],['Mulliken','Mulliken'],
    ['CM5','CM5'],['RESP','RESP'],['CHELPG','CHELPG'],['其他','其他']]);
  const chargeStats=el('p','swb-hint'),chargeTable=el('div','swb-hbond-table');
  const chargeScale=scaleBar('原子电荷（e）',[chargeColor(-1,1),chargeColor(0,1),chargeColor(1,1)]);
  let charges;
  const chargeOutput=resultOutput([chargeSource]);
  chargeMethod.addEventListener('change',chargeOutput.feedback.edited);
  const chargeLoad=button('读取并匹配电荷',()=>void task(chargeLoad,async(model,signal)=>{
    const file=source(chargeSource),text=await file.text(signal);
    signal.throwIfAborted();
    const values=parseCharges(text,{format:/\.pqr$/i.test(file.name) ? 'pqr' : 'chg'});
    const mapping=matchResultAtoms(model,values,{periodic:true});
    const reordered=mapping.some((index,i)=>index!==i);
    const byAtom=[];
    mapping.forEach((index,i)=>{byAtom[index]=values[i];});
    const range=values.reduce((max,item)=>Math.max(max,Math.abs(item.charge)),0);
    charges={model,values,mapping,byAtom,range,name:sourceLeaf(file.name)};
    drawCharges();onDisplay();alert(reordered ? '已按元素和坐标重新匹配电荷，结构原子顺序已核对。' : '已按元素、坐标和原子顺序匹配电荷。');
  },chargeOutput));
  const chargeDat=chargeOutput.action('charges','导出电荷 DAT',()=>save,()=>dat('atomic-charges',charges.name,
    ['population method '+chargeMethod.value,'positive values indicate positive atomic charge'],
    ['source_index','structure_index','atom_id','element','x_A','y_A','z_A','charge_e'],charges.values.map((item,i)=>[
      i+1,charges.mapping[i]+1,charges.model.atoms[charges.mapping[i]].id,item.element,...item.position,item.charge])));
  chargeLoad.dataset.mwRead='charges';
  card('原子电荷',grid(...chargeSource.labels),grid(field('电荷布居方法',chargeMethod,'选择生成 .chg 时实际使用的布居方法，供导出时记录。'),
    field('按电荷着色原子',chargeMode,'用蓝色显示负电荷、红色显示正电荷。关闭后恢复原有的原子着色。'),chargeLoad,chargeDat),
    chargeOutput.note,chargeOutput.stale,chargeStats,chargeScale.scale,chargeTable);
  const comparison=mountChargeComparison({doc,field,button,input,save});
  panel.append(comparison.panel);
  function chargeColor(value,max) {
    const t=Math.min(1,Math.abs(value)/(max || 1)),end=value>=0 ? [207,67,49] : [62,125,238];
    return '#'+end.map(n=>Math.round(238+(n-238)*t).toString(16).padStart(2,'0')).join('');
  }
  function drawCharges() {
    chargeStats.textContent=charges ? charges.values.length+' 个原子 · 总电荷 '+precision(charges.values.reduce((sum,item)=>sum+item.charge,0))+
      ' e · 蓝色为负，红色为正，色阶 ±'+precision(charges.range)+' e。' : '';
    if (charges) chargeScale.update(charges.range ? [precision(-charges.range),0,precision(charges.range)] : [0]);
    table(chargeTable,['原子','电荷（e）'],(charges?.byAtom ?? []).slice(0,200).map((item,i)=>[
      button(item.element+' '+charges.model.atoms[i].id,()=>{
        if (frameMatches(frame(),charges.model)) focus(i);
        else alert('请返回导入结果对应的结构帧。');
      }),precision(item.charge)]));
  }

  const cpSource=fieldFile('临界点 CPprop / CPs / 日志','.txt,.log,.out,.pdb');
  const pathSource=fieldFile('拓扑路径 paths.pdb','.pdb');
  const topologyMode=checkbox(true),pathsMode=checkbox(true),topologyConfirmed=checkbox();
  const cpUnit=choices([['auto','自动核对'],['bohr','Bohr'],['angstrom','Å']]);
  const cpKind=choices([['BCP','键临界点 BCP'],['all','全部临界点'],['NCP','核临界点 NCP'],['RCP','环临界点 RCP'],['CCP','笼临界点 CCP']]);
  const cpTable=el('div','swb-hbond-table'),cpStats=el('p','swb-hint');
  let topology,focusCp;
  const cpOutput=resultOutput([cpSource,pathSource],cpUnit,topologyConfirmed);
  const loadCp=button('读取临界点与路径',()=>void task(loadCp,async(model,signal)=>{
    const data=source(cpSource);
    const paths=pathSource.local.files.length || pathSource.remote.value.trim() ? source(pathSource) : undefined;
    const unit=cpUnit.value,confirmed=topologyConfirmed.checked;
    const [text,pathText]=await Promise.all([data.text(signal),paths?.text(signal)]);
    signal.throwIfAborted();
    const points=readCriticalPoints(text,{summaryUnit:unit});
    let linked;
    if (unit==='auto' && /^\s*Summary of found CPs/im.test(text)) {
      const attempts=[points,readCriticalPoints(text,{summaryUnit:'angstrom'})].map(candidate=>{
        try {return {result:linkCriticalPointAtoms(model,candidate)};} catch(error) {return {error};}
      });
      const [bohr,angstrom]=attempts;
      if (bohr.result && angstrom.result && points.some((point,i)=>point.position.some((n,j)=>
        Math.abs(n-angstrom.result.points[i].position[j])>1e-6))) throw Error('日志单位无法唯一确定，请选择 Bohr 或 Å。');
      linked=bohr.result ?? angstrom.result;
      if (!linked) {
        if (points.filter(point=>point.type==='NCP').length===model.atoms.length) throw bohr.error;
        throw Error('日志缺少完整核点，请明确选择摘要的坐标单位，并确认结果对应当前结构。');
      }
    } else linked=linkCriticalPointAtoms(model,points,{confirmed});
    topology={model,...linked,path:pathText ? readTopologyPaths(pathText) : undefined,name:[data.name,paths?.name].filter(Boolean).map(sourceLeaf).join(' | ')};
    focusCp=undefined;drawCp();onDisplay();alert('已载入临界点'+(paths ? '和拓扑路径。' : '。'));
  },cpOutput));
  const cpHeaders=['id','type','x_A','y_A','z_A','rho_au','laplacian_au','ellipticity','G_au','V_au','H_au','ELF','connected_source_indices','connected_structure_ids'];
  const cpDat=cpOutput.action('topology','导出拓扑 DAT',()=>save,()=>dat('topology',topology.name,
    ['coordinates in angstrom; local fields in source atomic units'],cpHeaders,topology.points.map(point=>[
      point.id,point.type,...point.position,point.density,point.laplacian,point.ellipticity,point.G,point.V,point.H,point.elf,
      point.connected?.map(atom=>atom.index+1).join(' '),point.connected?.map(atom=>topology.model.atoms[atom.targetIndex].id).join(' ')])));
  card('QTAIM 临界点与拓扑路径',grid(...cpSource.labels),grid(...pathSource.labels),
    grid(field('核点不足时确认结构和坐标系',topologyConfirmed,'简版输出可能缺少核点对应关系。核对原子顺序、坐标和结构帧后再勾选。'),
      field('日志摘要的坐标单位',cpUnit,'只用于无单位标记的日志摘要。CPprop、CPs.txt 和 CPs.pdb 使用文件本身对应的单位。'),
      field('显示临界点',topologyMode),field('显示导入的路径',pathsMode,'路径文件须与临界点来自同一次分析。'),
      field('临界点类型',cpKind,'CP 类型包括核、键、环和笼。选择类型后，列表和画布同时筛选。'),loadCp,cpDat),cpOutput.note,cpOutput.stale,cpStats,cpTable);
  const selectedPoints=()=>topology?.points.filter(point=>cpKind.value==='all' || cpKind.value===point.type) ?? [];
  function drawCp() {
    const points=selectedPoints();
    cpStats.textContent=topology ? topology.points.length+' 个临界点 · 当前类型 '+points.length+
      (topology.path ? ' · 路径采样 '+topology.path.count+' 点' : '')+(topology.reordered ? ' · 已重排连接原子编号' : '') : '';
    table(cpTable,['临界点','ρ（a.u.）','∇²ρ（a.u.）','椭圆率','连接原子'],points.slice(0,240).map(point=>[
      button(point.type+' '+point.id,()=>{
        if (!frameMatches(frame(),topology.model)) {alert('请返回导入结果对应的结构帧。');return;}
        focusCp=point.id;topologyMode.checked=true;center(point.position);onDisplay();
      }),precision(point.density),precision(point.laplacian),precision(point.ellipticity),
      point.connected?.map(atom=>atom.element+topology.model.atoms[atom.targetIndex].id).join('–') ?? '—']));
  }
  cpKind.onchange=()=>{focusCp=undefined;drawCp();onDisplay();};

  const bondSource=fieldFile('键级列表或 bndmat.txt','.txt,.out,.log,.dat');
  const bondMethod=choices([['未注明','未注明'],['Mayer','Mayer'],['Wiberg','Wiberg'],['Mulliken','Mulliken'],['Laplacian','Laplacian'],['其他','其他']]);
  const bondMode=checkbox(true),bondVerified=checkbox(),bondSet=choices([]),minBond=number(.15,0);
  const bondTable=el('div','swb-hbond-table'),bondStats=el('p','swb-hint');
  let orders,focusPair,orderRows=[];
  const bondOutput=resultOutput([bondSource],bondMethod,bondVerified);
  bondSet.addEventListener('change',bondOutput.feedback.edited);
  const loadOrders=button('读取键级',()=>void task(loadOrders,async(model,signal)=>{
    if (!bondVerified.checked) throw Error('请先确认键级报告与当前结构使用相同的原子顺序。');
    const data=source(bondSource),text=await data.text(signal);
    signal.throwIfAborted();
    let groups=parseBondOrderPairs(text,model.atoms.length,bondMethod.value);
    if (!groups.length) groups=parseBondOrderMatrix(text,model.atoms.length,bondMethod.value);
    if (groups.some(group=>group.rows.some(row=>row.first && (model.atoms[row.a]?.element!==row.first || model.atoms[row.b]?.element!==row.second))))
      throw Error('报告中的键级原子种类与当前结构不一致。');
    orders={model,groups,name:sourceLeaf(data.name)};focusPair=undefined;
    bondSet.replaceChildren(...groups.map((group,i)=>Object.assign(el('option','',i+1+' · '+group.name+
      (group.caption ? ' · '+group.caption : '')),{value:String(i)})));
    drawOrders();onDisplay();alert('已读取键级；显示宽度对应键级绝对值。');
  },bondOutput));
  const bondDat=bondOutput.action('bonds','导出键级 DAT',()=>save,()=>{
    const series=orders.groups[+bondSet.value];
    return dat('bond-order',orders.name,[series.name,series.caption].filter(Boolean),
      ['source_index_a','source_index_b','atom_id_a','atom_id_b','element_a','element_b','bond_order'],
      series.rows.map(row=>{const a=orders.model.atoms[row.a],b=orders.model.atoms[row.b];
        return [row.a+1,row.b+1,a.id,b.id,a.element,b.element,row.value];}));
  });
  card('键级',grid(...bondSource.labels),grid(field('报告方法',bondMethod),field('确认与当前结构的原子顺序一致',bondVerified),
    field('键级数据组',bondSet),field('最小显示键级绝对值',minBond),field('显示键级连线',bondMode),loadOrders,bondDat),bondOutput.note,bondOutput.stale,bondStats,bondTable);
  function visibleOrders() {
    const minimum=minBond.valueAsNumber;
    return (orders?.groups[+bondSet.value]?.rows ?? []).filter(row=>finite(row.value) && finite(minimum) && minimum>=0 && Math.abs(row.value)>=minimum);
  }
  function drawOrders() {
    orderRows=visibleOrders().sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
    bondStats.textContent=orders ? orderRows.length+' 条符合显示阈值 · 蓝色为正，橙色为负。DAT 保留当前数据组的原始值。' : '';
    table(bondTable,['原子对','键级'],orderRows.slice(0,240).map(row=>{
      const a=orders.model.atoms[row.a],b=orders.model.atoms[row.b];
      return [button(a.element+' '+a.id+' – '+b.element+' '+b.id,()=>{
        if (!frameMatches(frame(),orders.model)) {alert('请返回该报告对应的结构帧。');return;}
        focusPair=row;bondMode.checked=true;focus(row.a);onDisplay();
      }),precision(row.value)];
    }));
  }
  for (const node of [bondSet,minBond]) node.onchange=()=>{focusPair=undefined;drawOrders();onDisplay();};

  const metricFile=fieldFile('RDG 或 δg 等值面 CUBE','.cub,.cube'),signFile=fieldFile('sign(λ₂)ρ 着色 CUBE','.cub,.cube');
  const weakMethod=choices([['NCI','NCI · RDG'],['IGM','IGM · δg'],['IGMH','IGMH · δg']]);
  const threshold=number(.5,.000001),colorLimit=number(.05,.000001),maxScatter=number(2,.000001),weakMode=checkbox(true);
  const opacity=input('number',{value:.6,min:.05,max:1,step:'any'});
  const scatter=el('canvas','vout-plot swb-interaction-plot');scatter.hidden=true;scatter.setAttribute('aria-label','弱相互作用二维散点图');
  const weakStats=el('p','swb-hint');
  const weakProgress=el('progress'),weakReadStatus=el('p','swb-hint');
  const weakScale=scaleBar('sign(λ₂)ρ',[interactionColor(-1,1),interactionColor(0,1),interactionColor(1,1)]);
  weakProgress.hidden=weakReadStatus.hidden=true;weakReadStatus.setAttribute('role','status');
  let weak,weakRead;
  const weakSettings=[weakMethod,threshold,colorLimit,maxScatter,opacity];
  const weakOutput=resultOutput([metricFile,signFile]);
  const loadWeak=button('读取弱相互作用网格',()=>void task(loadWeak,async(model,signal,controller)=>{
    let metric=source(metricFile),sign=source(signFile);
    let metricRole=weakGridRole(metric.name),signRole=weakGridRole(sign.name);
    const swapped=metricRole==='sign' && signRole && signRole!=='sign';
    if (swapped) {
      [metric,sign]=[sign,metric];
      [metricRole,signRole]=[signRole,metricRole];
    }
    if (metricRole==='sign' || signRole && signRole!=='sign' || metric.name===sign.name)
      throw Error('请分别选择 RDG 或 δg 等值面文件和 sign(λ₂)ρ 着色文件。');
    const fieldName=metricRole ?? (weakMethod.value==='NCI' ? 'RDG' : 'δg');
    checkWeakMethod(fieldName);
    const controls=[...weakSettings,replot];
    weakRead=controller;
    for (const control of controls) control.disabled=true;
    cancelWeak.hidden=false;weakProgress.hidden=weakReadStatus.hidden=false;
    weakProgress.max=200;weakProgress.value=0;
    const meter=(offset,name)=>(read,total)=>{
      weakReadStatus.textContent='正在读取 '+name+' · '+Math.floor(100*read/total)+'%';
      weakProgress.value=offset+100*read/total;
    };
    try {
      weakReadStatus.textContent='正在读取等值面网格…';
      const a=await metric.volume(signal,meter(0,'等值面网格'));
      weakReadStatus.textContent='正在读取着色网格…';
      const b=await sign.volume(signal,meter(100,'着色网格'));
      signal.throwIfAborted();
      if (!a.atoms.length && !b.atoms.length) throw Error('这两个网格均缺少原子坐标，无法核对当前结构。');
      if (a.atoms.length) matchResultAtoms(model,a.atoms);
      if (b.atoms.length) matchResultAtoms(model,b.atoms);
      const result=buildWeak(a,b,fieldName);
      weak={...result,model,a,b,fieldName,name:sourceLeaf(metric.name)+' | '+sourceLeaf(sign.name)};
      drawWeak();onDisplay();alert((swapped ? '已按文件名纠正等值面与着色文件的顺序。' : '已核对网格与当前结构。')+
        (a.atoms.length && b.atoms.length ? '' : ' 原子坐标来自包含结构记录的网格。'));
    } finally {
      weakRead=undefined;cancelWeak.hidden=true;weakProgress.hidden=weakReadStatus.hidden=true;
      for (const control of controls) control.disabled=false;
    }
  },weakOutput));
  const cancelWeak=button('取消读取网格',()=>weakRead?.abort(Error('已取消弱相互作用网格读取。')));
  cancelWeak.hidden=true;
  const replot=button('更新等值面和散点图',()=>void task(replot,async(_model,signal)=>{
    if (!weak || !weakOutput.current) throw Error('请先读取两个重合网格。');
    const result=buildWeak(weak.a,weak.b,weak.fieldName);signal.throwIfAborted();
    weakOutput.feedback.reset();
    Object.assign(weak,result,{dirty:false});drawWeak();onDisplay();
  }));
  const hasScatter=()=>!weak.dirty && weak.scatter.rows.length;
  const weakDat=weakOutput.action('weak','导出弱相互作用 DAT',()=>save && hasScatter(),()=>dat('weak-interactions',weak.name,
    [weak.method+' · '+weak.fieldName+' · grid values are used as stored',
      'isovalue '+weak.threshold+' · |sign_lambda2_rho| <= '+weak.scatter.limit+' · y <= '+weak.scatter.maximum,
      weak.scatter.rows.length+' exported / '+weak.scatter.observed+' grid points within plot bounds'],
    ['sign_lambda2_rho',weak.fieldName.replace('δ','delta_')],weak.scatter.rows.map(row=>[row.x,row.y])));
  const weakPng=weakOutput.action('scatter','导出散点图 PNG',()=>saveChart && hasScatter(),async()=>{
    const output=el('canvas');
    const snapshot=weak.scatter;
    drawScatter(output,weak,1050,510);
    const blob=await canvasPng(output);
    if(disposed || !weakOutput.current || weak.dirty || snapshot!==weak.scatter)return {cancelled:true};
    return saveChart({kind:'weak-interactions',format:'png',blob,width:output.width,height:output.height});
  });
  replot.dataset.mwReplot='';
  const weakCard=card('弱相互作用 NCI / IGM / IGMH',
    grid(...metricFile.labels),grid(...signFile.labels),
    grid(field('弱相互作用方法',weakMethod,'NCI 用 RDG 作等值面，IGM 和 IGMH 用对应的 δg。选择与文件一致的方法。'),
      field('等值面阈值',threshold,'决定哪一层网格等值面画到结构上。'),
      field('着色范围 ±（文件原值）',colorLimit,'负值偏蓝，接近零偏绿，正值偏红。超过色阶范围时使用端点颜色。'),
      field('散点图 Y 上限',maxScatter),field('等值面不透明度',opacity),field('叠加弱相互作用等值面',weakMode)),
    grid(loadWeak,replot,weakDat,weakPng,cancelWeak),weakOutput.note,weakOutput.stale,weakReadStatus,weakProgress,weakStats,weakScale.scale,scatter);
  help.add(weakCard.firstElementChild,'NCI 通常搭配 func2.cub 和 func1.cub。IGM／IGMH 通常搭配 dg、dg_inter 或 dg_intra 与 sl2r.cub。');
  weakMethod.onchange=()=>{threshold.value=weakMethod.value==='NCI' ? '.5' : '.01';maxScatter.value=weakMethod.value==='NCI' ? '2' : '.1';};
  function checkWeakMethod(fieldName) {
    if ((fieldName==='RDG')!==(weakMethod.value==='NCI')) throw Error('所选网格与分析方法不一致，请核对 RDG 或 δg。');
  }
  function buildWeak(metric,sign,fieldName) {
    checkWeakMethod(fieldName);
    const limit=colorLimit.valueAsNumber,maximum=maxScatter.valueAsNumber,level=threshold.valueAsNumber;
    return {mesh:weakInteractionSurface(metric,sign,level,limit,{opacity:opacity.valueAsNumber}),
      scatter:interactionScatter(metric,sign,{limit,maximum}),method:weakMethod.value,threshold:level};
  }
  function drawWeak() {
    if (!weak) return;
    weakOutput.refresh();
    scatter.hidden=false;
    repaintScatter();
    const data=weak.scatter;
    weakScale.update([precision(-data.limit),0,precision(data.limit)]);
    const [lo,hi]=weak.mesh.range;
    const meshNote=weak.mesh.faces.length ? weak.mesh.faces.length+' 个面片 · 网格步距 '+weak.mesh.stride :
      weak.threshold>lo && weak.threshold<=hi ? '当前采样未构成等值面 · 网格步距 '+weak.mesh.stride :
        '当前阈值无等值面 · 文件范围 '+precision(lo)+' 至 '+precision(hi);
    weakStats.textContent=weak.dirty ? '参数已修改，当前仍显示上次生成的图。' : weak.fieldName+' · '+meshNote+' · '+
      data.rows.length+' / '+data.observed+' 个散点。';
  }
  function repaintScatter() {
    if (weak && scatter.clientWidth && scatter.clientHeight)
      drawScatter(scatter,weak,scatter.clientWidth,scatter.clientHeight,Math.min(2,doc.defaultView.devicePixelRatio || 1));
  }
  const observer=new doc.defaultView.ResizeObserver(repaintScatter);
  observer.observe(scatter);
  function drawScatter(canvas,chart,w,h,scale=1) {
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext('2d'),data=chart.scatter;
    if (!ctx) return;
    ctx.setTransform(scale,0,0,scale,0,0);
    const left=w<330 ? 55 : 68,top=16,height=Math.max(1,h-top-47),width=Math.max(1,w-left-26);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
    ctx.strokeStyle='#8ea4b6';ctx.strokeRect(left,top,width,height);
    ctx.font='12px system-ui';ctx.fillStyle='#23384f';ctx.textAlign='center';
    for (let i=0;i<=4;i++) ctx.fillText(String(precision((i/2-1)*data.limit)),left+i*width/4,top+height+17);
    ctx.fillText('sign(λ₂)ρ（文件原值）',left+width/2,top+height+36);
    ctx.textAlign='right';
    for (let i=0;i<=4;i++) ctx.fillText(String(precision(data.maximum*i/4)),left-5,top+height*(1-i/4)+4);
    ctx.save();ctx.translate(17,h/2);ctx.rotate(-Math.PI/2);ctx.textAlign='center';
    ctx.fillText(chart.fieldName,0,0);ctx.restore();
    ctx.globalAlpha=.6;
    const colors=Array.from({length:129},(_,i)=>interactionColor(i/64-1,1));
    const size=w>=650 ? 1.7 : 1.25;
    for (const point of data.rows) {
      ctx.fillStyle=colors[Math.round(64*(1+point.x/data.limit))];
      ctx.fillRect(left+width*(1+point.x/data.limit)/2,top+height*(1-point.y/data.maximum),size,size);
    }
    ctx.globalAlpha=1;
    if (!data.rows.length) {
      ctx.fillStyle='#23384f';ctx.textAlign='center';ctx.fillText('当前范围内没有散点',left+width/2,top+height/2);
    }
  }
  weakCard.addEventListener('toggle',drawWeak);
  for (const toggle of [chargeMode,topologyMode,pathsMode,bondMode,weakMode]) toggle.oninput=onDisplay;
  function changeGridSettings(){
    if(!weak || !weakOutput.current)return;
    weak.dirty=true;
    weakOutput.feedback.edited();
    weakOutput.refresh();
    weakStats.textContent='参数已修改，当前仍显示上次生成的图。';
  }
  for (const node of weakSettings) {
    node.addEventListener('input',changeGridSettings);
    node.addEventListener('change',changeGridSettings);
  }
  const matchCache=new WeakMap();
  function matches(current,model) {
    if (current===model) return true;
    const last=matchCache.get(model);
    if (last?.current===current) return last.value;
    const value=frameMatches(current,model);
    matchCache.set(model,{current,value});return value;
  }
  function visual(original,display,wrapped) {
    const result={lines:[],points:[]};
    if (!original || !display) return result;
    const pending=[['电荷',charges],['拓扑',topology],['键级',orders],['弱相互作用',weak]]
      .filter(([,dataset])=>dataset && !matches(original,dataset.model)).map(([label])=>label);
    const wrapIssue=wrapped && [topology,weak].some(dataset=>dataset && matches(original,dataset.model));
    const hint=[pending.length ? pending.join('、')+'属于之前载入的结构帧。' : '',
      wrapIssue ? '回卷改变了坐标。关闭回卷可查看原坐标中的拓扑和等值面。' : ''].filter(Boolean).join(' ');
    if (hint!==frameStatus.textContent) frameStatus.textContent=hint;
    frameStatus.hidden=!hint;
    if (charges && chargeMode.checked && matches(original,charges.model))
      result.color=(_atom,i)=>chargeColor(charges.byAtom[i].charge,charges.range);
    if (!wrapped && weak && weakMode.checked && matches(original,weak.model)) result.faces=weak.mesh.faces;
    if (!wrapped && topology && matches(original,topology.model)) {
      if (topologyMode.checked) for (const point of selectedPoints().slice(0,4000)) result.points.push({position:point.position,
        color:cpColors[point.type],size:point.id===focusCp ? 6 : 3.5,label:point.id===focusCp ? point.type+' '+point.id : undefined,
        anchor:point.anchor,onBond:point.type==='BCP'});
      if (pathsMode.checked && topology.path) {
        if (topology.path.edges.length) for (const [from,to] of topology.path.edges)
          result.lines.push({from,to,width:1.5,color:'#eb8c33',opacity:.82});
        else for (const position of topology.path.points) result.points.push({position,color:'#eb8c33',size:1.4,opacity:.78});
      }
    }
    if (orders && bondMode.checked && matches(original,orders.model)) {
      const solve=nearestImageSolver(display.cell,knownPeriodicAxes(display));
      for (const row of orderRows.slice(0,7000)) {
        const from=display.atoms[row.a].position,image=solve(sub(display.atoms[row.b].position,from));
        if (!image) continue;
        result.lines.push({from,to:add(from,image.delta),width:row===focusPair ? 5 : 1+Math.min(4,Math.abs(row.value)*2),
          color:row.value>=0 ? '#4290f3' : '#ff9446',opacity:row===focusPair ? 1 : .82,indices:[row.a,row.b],shift:image.shift});
      }
    }
    return result;
  }
  let prepared=false;
  function loadSample(){
    const model=frame();
    if (prepared || !sample || disposed || !frameMatches(model,sample.frame)) return;
    if (sample.charge) {
      chargeMethod.value=sample.id==='water'?'Mulliken':'未注明';
      charges={...sample.charge,model};
      chargeOutput.loaded();
      drawCharges();
      chargeTable.closest('details').open=true;
    }
    if (sample.topology) {
      topology={...sample.topology,model};
      cpOutput.loaded();
      drawCp();
    }
    if (sample.orders) {
      orders={...sample.orders,model};
      bondOutput.loaded();
      bondMethod.value='Mayer';
      bondSet.replaceChildren(...orders.groups.map((group,i)=>Object.assign(el('option','',i+1+' · '+group.name),{value:String(i)})));
      drawOrders();
    }
    if (sample.grid) {
      const {method,a,b,fieldName}=sample.grid;
      weakMethod.value=method;weakMethod.onchange();
      weak={...sample.grid,model,...buildWeak(a,b,fieldName)};
      weakOutput.loaded();
      weakCard.open=true;drawWeak();
    }
    const download=button('保存示例 ZIP',()=>void task(download,saveSample));
    download.dataset.mwSave=sample.id;
    const guide=el('p','swb-hint',sample.grid
      ?'粗网格仅供练习。示例 ZIP 包含原始示例结构和两份网格，不含编辑。'
      :'示例 ZIP 包含原始示例结构和结果，不含编辑。');
    const exercise=multiwfnPractice(sample.id);
    const practice=el('details','swb-tool-card');
    const summary=el('summary'),instruction=el('p','swb-hint'),target=el('p','swb-hint');
    const selfCheck=button('',()=>{checked=true;present();});
    const language=()=>String(doc.defaultView.rdtLocale?.language||doc.documentElement.lang).startsWith('en')?1:0;
    let checked=false;
    const present=()=>{
      const lang=language();
      summary.textContent=['离线练习与自检','Offline exercise and self-check'][lang];
      instruction.textContent=exercise?.instruction[lang] ?? '';
      selfCheck.textContent=['显示预期与文件核对','Show expected result and check source files'][lang];
      if(checked){
        const evidence=checkMultiwfnPractice(sample);
        const sameSetting=!sample.grid||(weakMethod.value===sample.grid.method && threshold.valueAsNumber===evidence.isovalue);
        target.textContent=[exercise?.target[lang],
          evidence.ok?['示例文件读数核对通过。','The source-file readings match.'][lang]:['示例文件读数未通过。','The source-file readings did not match.'][lang],
          sameSetting?'':['当前显示设置已改变；此检查不重置设置。','Display settings have changed; the check does not reset them.'][lang],
          ['只验证示例读取与显示设置，不代表科学结论。','This checks sample import and display settings, not scientific conclusions.'][lang]].filter(Boolean).join(' ');
      }
    };
    practice.dataset.rdtVerbatim='';
    practice.dataset.mwPractice=sample.id;
    target.setAttribute('role','status');
    practice.append(summary,el('code','',exercise?.file),instruction,selfCheck,target);
    practice.ontoggle=present;
    present();
    title.after(grid(download),guide,practice);
    prepared=true;
    onSampleReady(model);
    onDisplay();
  }
  return {panel,visual,loadSample,dispose(){
    disposed=true;
    win.removeEventListener('rdt-language-change',translate);
    for(const result of results)result.feedback.reset();
    comparison.dispose();observer.disconnect();
    for (const controller of controllers) controller.abort();
  }};
}
