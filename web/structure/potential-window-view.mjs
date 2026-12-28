import {comparisonWindows,summarizeWindow,windowTable} from './potential-comparison-window.mjs';
import {hasDynamicsSeries} from './potential-md-study.mjs';
import {prettyNumber as fmt,setNote} from './research-ui.mjs';

// Detailed statistics live below the original plot. No data are indexed
// until the user opens this section, including when viewing large archives.
export function timeWindowView(ui,batch,{plot,state,signal,openAt,write}){
  const {el,tr,ref,btn,input,field,select,row,win}=ui;
  const root=ref(el('details','pw-fold pw-window'),'timeWindow');
  const summary=ref(el('summary','',tr('同一时段对照','Compare a time window')),'windowToggle');
  const stage=select('windowStage',[]),sampling=select('windowSampling',[
    ['paired',tr('共同采样点','Matching samples')],['all',tr('各自采样','All saved points')]
  ]);
  const start=input('number','windowStart',{step:'any'}),end=input('number','windowEnd',{step:'any'});
  const reset=btn(tr('完整时段','Full span'),'windowReset',()=>setRange(false),'plain');
  const stageField=field(tr('阶段','Stage'),stage);
  const controls=el('div','pw-window-controls');
  const describe=tr('共同采样点要求步号和时刻都相同。各自采样使用范围内的全部有效值，按点等权平均。两者都不插值。',
    'Match by step and time, or average each model’s saved points separately. Every included point has equal weight. No interpolation.');
  controls.append(stageField,field(tr('采样','Samples'),sampling,describe),
    field(tr('起点 (fs)','Start (fs)'),start),field(tr('终点 (fs)','End (fs)'),end),reset);
  const title=ref(el('div','pw-window-title'),'windowTitle');
  const message=ref(el('div','pw-sub'),'windowMessage'),list=ref(el('div','pw-window-models'),'windowModels');
  message.setAttribute('role','status');
  const format=select('windowFormat',[['summary',tr('统计汇总','Statistics')],['samples',tr('所用采样点','Samples used')]]);
  format.setAttribute('aria-label',tr('导出内容','Export content'));
  const save=btn(tr('导出 TSV','Export TSV'),'windowSave',download,'plain');
  const status=ref(el('span','pw-sub'),'windowSaveStatus');
  status.setAttribute('role','status');
  const actions=row(format,save,status);
  actions.classList.add('pw-window-actions');
  const help=el('details','pw-window-help');
  help.append(el('summary','',tr('统计口径','How samples are counted')),el('p','pw-sub',describe),
    el('p','pw-sub',tr('不计初始帧和重复的续算起点。能量变化仍以各势当前运行段首帧为零。标准差按样本计算，单点不报告标准差。',
      'Initial and repeated restart frames are excluded. Energy changes keep each model’s segment origin. Sample SD needs at least two points.')),
    el('p','pw-sub',tr('相同时刻的构型可以不同。比较的是演化趋势，不能直接判断哪个势更准确。',
      'Geometries can differ at equal times. These trends do not rank model accuracy.')));
  root.append(summary,title,controls,message,list,actions,help);
  let data,key,ranges=[],range,result,version=0,saving=false;
  const pref=state.window??={};
  sampling.value=pref.sampling??'paired';
  format.value=pref.format??'summary';
  function highlight(a,b){
    const chart=plot.model();
    if(!chart)return;
    chart.shade=a<b?[{a,b}]:[];
    chart.vlines=a==null?[]:(a===b?[a]:[a,b]).map(value=>({value}));
    plot.redraw();
  }
  function clear(){
    version++;result=null;
    list.replaceChildren();
    save.disabled=format.disabled=true;
    setNote(message,'');setNote(status,'');
    highlight();
  }
  function modelRow(m){
    const item=ref(el('article','pw-window-model'),'windowMember-'+m.member);
    const model=el('div','pw-window-name'),span=el('small','pw-sub');
    const name=el('strong','',m.model.name);
    name.title=m.model.name+' · '+m.model.version;
    model.style.setProperty('--member-color',plot.model().curves.find(c=>c.member===m.member).color);
    const times=m.first.t===m.last.t?fmt(m.first.t):fmt(m.first.t)+'–'+fmt(m.last.t);
    span.textContent=times+' fs · '+m.n+'/'+m.available+tr(' 点',' used')+(m.missing?tr(' · 缺 ',' · missing ')+m.missing:'');
    span.title=tr('首末实测时刻 · 纳入点数 / 范围内有效点数','Observed span · included / available samples');
    model.append(name,span);
    const mean=el('div','pw-window-mean');
    mean.append(el('small','pw-sub',tr('均值','Mean')),el('b','',fmt(m.mean,8)),
      el('small','pw-sub',tr('标准差 ','SD ')+fmt(m.sd,5)));
    const extreme=(p,label,field)=>{
      const b=btn('','window-'+field+'-'+m.member,()=>openAt(m.member,p.index),'plain pw-window-extreme');
      b.append(el('small','',label+' · #'+(p.index+1)),el('b','',fmt(p.value,7)));
      const detail=m.model.name+' · '+label+' '+fmt(p.value,10)+' '+range.unit+tr(' · 步 ',' · step ')+p.step+' · '+fmt(p.t)+' fs';
      b.title=detail;b.setAttribute('aria-label',detail+tr(' · 打开帧 ',' · Open frame ')+(p.index+1));
      return b;
    };
    item.append(model,mean,extreme(m.min,tr('最小','Min'),'min'),extreme(m.max,tr('最大','Max'),'max'));
    return item;
  }
  function compute(){
    clear();
    start.removeAttribute('aria-invalid');end.removeAttribute('aria-invalid');
    const from=start.valueAsNumber,to=end.valueAsNumber,paired=sampling.value==='paired';
    if(!range)return;
    pref.sampling=sampling.value;
    try{
      result=summarizeWindow(range,{from,to,paired},tr);
    }catch(e){
      if(range?.available){
        if(!Number.isFinite(from)||from<range.start||from>range.stop||from>to)start.setAttribute('aria-invalid','true');
        if(!Number.isFinite(to)||to<range.start||to>range.stop||from>to)end.setAttribute('aria-invalid','true');
      }
      setNote(message,e.message,true);return;
    }
    pref.from=from;pref.to=to;
    highlight(from,to);
    const notes=[tr('共同采样点 ','Matching samples ')+result.common];
    if(!result.identical)notes.push(paired?tr('已排除未配对点','Unmatched points excluded'):tr('各势采样不同','Sampling differs'));
    if(range.driven)notes.push(tr('变温或变压，仅看趋势','Changing setpoint, trends only'));
    if(result.rows.some(m=>m.n===1))notes.push(tr('单点无标准差','No SD for one point'));
    setNote(message,notes.join(' · '));
    list.append(...result.rows.map(modelRow));
    format.disabled=false;save.disabled=saving;
  }
  function setRange(restore){
    range=ranges[stage.selectedIndex];
    if(!range){clear();return;}
    pref.stage=range.stage;
    const span=range.available?fmt(range.start)+'–'+fmt(range.stop)+' fs':'';
    title.textContent=[range.title,range.label+' ('+range.unit+')',span].filter(Boolean).join(' · ');
    for(const f of [start,end]){
      f.disabled=!range.available;
      f.min=range.available?String(range.start):'';
      f.max=range.available?String(range.stop):'';
    }
    reset.disabled=sampling.disabled=!range.available;
    const keep=restore&&pref.from>=range.start&&pref.to<=range.stop&&pref.to>=pref.from;
    start.value=range.available?(keep?pref.from:range.start):'';
    end.value=range.available?(keep?pref.to:range.stop):'';
    compute();
  }
  function prepare(){
    clear();title.textContent='';controls.hidden=true;
    ranges=[];range=null;
    try{
      ranges=comparisonWindows(batch,data,key,plot.model()?.curves,tr);
    }catch(e){setNote(message,e.message,true);return;}
    if(!ranges.length){
      setNote(message,tr('没有可用于对照的积分采样点。','No integrated samples are available for comparison.'),true);return;
    }
    const cursor=state.cursor;
    const target=cursor&&batch.entries[cursor.member]?.packet?.rows[cursor.index]?.stage;
    const sameRun=pref.segment===data.segment;
    const selected=ranges.find(r=>sameRun&&r.stage===pref.stage)??ranges.find(r=>r.stage===target)??
      ranges.find(r=>r.production&&r.available)??ranges.find(r=>r.available)??ranges[0];
    stage.replaceChildren(...ranges.map((r,i)=>new win.Option(r.title,String(i))));
    stage.selectedIndex=ranges.indexOf(selected);
    stageField.hidden=ranges.length<2;
    controls.hidden=false;
    const restore=sameRun&&pref.stage===selected.stage;
    pref.segment=data.segment;
    setRange(restore);
  }
  function refresh(next,quantity){
    data=next;key=quantity;
    root.hidden=!plot.model()||data.axis!=='timeFs'||data.fixed||data.startMismatch||!hasDynamicsSeries({settings:batch.group},data.segment);
    if(root.hidden){clear();return;}
    if(pref.open&&!root.open){root.open=true;return;}
    if(root.open)prepare();
  }
  async function download(){
    if(saving||!result)return;
    const request=version,samples=format.value==='samples';
    const suffix='-run'+(range.segment+1)+(range.stage==null?'':'-stage'+range.stage);
    const name='comparison-'+key+suffix+'-'+format.value+'.tsv';
    save.disabled=saving=true;setNote(status,'');
    try{
      const answer=await write(name,windowTable(result,samples));
      if(!signal.aborted&&request===version)setNote(status,answer===false||answer?.cancelled?
        tr('已取消。','Cancelled.'):tr('已提交保存。','Sent to local storage.'));
    }catch(e){
      if(!signal.aborted&&request===version)setNote(status,ui.english?e.english||e.message:e.message,true);
    }finally{saving=false;save.disabled=!result;}
  }
  root.ontoggle=()=>{
    if(signal.aborted||root.hidden)return;
    pref.open=root.open;
    if(root.open){
      prepare();
      win.requestAnimationFrame(()=>{if(!signal.aborted&&root.open)root.scrollIntoView({block:'nearest'});});
    }else clear();
  };
  stage.onchange=()=>setRange(false);
  start.oninput=end.oninput=sampling.onchange=compute;
  format.onchange=()=>{pref.format=format.value;version++;setNote(status,'');};
  return {root,refresh};
}
