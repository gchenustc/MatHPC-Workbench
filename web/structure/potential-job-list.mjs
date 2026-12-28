import {potentials} from './energy-calculator.mjs';
import {taskText} from './potential-tasks.mjs';

const norm=text=>String(text).normalize('NFKC').toLowerCase().trim();
const active=new Set(['queued','running']);
const dynamics=new Set(['nvt','nve','npt']);
const statusOf=job=>active.has(job.state)?'active':job.state==='done'?'done':'retry';
export function jobTitle(job,english){
  const task=job.mode?taskText(job.mode,english)+(dynamics.has(job.mode)?' · '+job.mode.toUpperCase():''):'';
  const archived=job.group?.models?.[job.group.index];
  const name=archived?.name||potentials[job.model]?.name||(job.model==='both'?(english?'Two models':'双势对照'):job.model);
  return [job.composition,task,name].filter(Boolean).join(' · ')||(english?'Saved job':'历史任务');
}
export function jobTime(elapsed){
  if(!Number.isFinite(elapsed)||elapsed<=0)return '';
  return elapsed<10?'<0.01 s':(elapsed/1000).toFixed(2)+' s';
}
// Use only the queue headers. Searching must never open a saved model or
// result. A matching member brings the whole comparison along in slot order.
export function selectJobRows(jobs,query='',state='all'){
  const terms=String(query).normalize('NFKC').trim().split(/\s+/).filter(Boolean).map(word=>{
    // Formulae in the workbench use alphabetical element order (CSi for SiC).
    const formula=/^(?:[A-Z][a-z]?\d*){2,}$/.test(word)?word.match(/[A-Z][a-z]?\d*/g).sort().join(''):'';
    return {term:norm(word),formula};
  });
  const matches=new Set(),groups=new Map();
  const blocks=[];
  for(const j of jobs){
    const group=j.group?.id;
    if(group){
      if(!groups.has(group)){
        const block=[];groups.set(group,block);blocks.push(block);
      }
      groups.get(group).push(j);
    }else blocks.push([j]);
    if(state!=='all'&&state!==statusOf(j))continue;
    if(terms.length){
      const text=norm([j.mode,j.model,jobTitle(j,false),jobTitle(j,true),dynamics.has(j.mode)?'md':'',
        j.group?'多势对比 compare models':''].join(' '));
      if(!terms.every(({term,formula})=>text.includes(term)||formula&&formula===j.composition))continue;
    }
    matches.add(j);
  }
  const rows=[];
  for(const block of blocks){
    if(!block.some(j=>matches.has(j)))continue;
    if(block.length>1)block.sort((a,b)=>a.group.index-b.group.index);
    rows.push(...block);
  }
  return {rows,groups,matches};
}

// Grow a page only as far as the selected job and its comparison require.
export function jobWindow(rows,limit,locate){
  let n=Math.min(rows.length,Math.max(limit,locate?rows.indexOf(locate)+1:0));
  const group=rows[n-1]?.group?.id;
  while(group&&rows[n]?.group?.id===group)n++;
  return rows.slice(0,n);
}

export function queueFilters(ui,onChange,locate){
  const {tr,ref,el,input,select,btn}=ui;
  const bar=el('div','pw-job-filter');
  const placeholder=tr('任务、模型、组成','Task, model or composition');
  const search=input('search','jobSearch',{placeholder,maxLength:120,autocomplete:'off'});
  search.setAttribute('aria-label',tr('查找任务、模型或组成','Search by task, model or composition'));
  const filter=select('jobStatus',[
    ['all',tr('全部状态','All statuses')],['active',tr('计算与排队','Running & queued')],
    ['done',tr('已完成','Done')],['retry',tr('可重跑','Restartable')]],'all');
  filter.setAttribute('aria-label',tr('任务状态','Job status'));
  const summary=ref(el('span','pw-sub'),'jobCount');summary.setAttribute('role','status');
  const clear=btn(tr('清除筛选','Reset filters'),'resetJobSearch',()=>{reset();onChange();search.focus();},'pw-link');
  const meta=el('div','pw-between');meta.append(summary,clear);
  bar.append(search,filter,meta);
  const reset=()=>{search.value='';filter.value='all';};
  search.addEventListener('input',onChange);
  filter.addEventListener('change',onChange);
  search.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'&&(search.value||filter.value!=='all')){
      e.preventDefault();e.stopPropagation();reset();onChange();
    }else if(e.key==='Enter'){e.preventDefault();locate();}
  });
  function project(jobs){
    const {rows,groups,matches}=selectJobRows(jobs,search.value,filter.value);
    const enabled=!!search.value||filter.value!=='all';
    bar.hidden=!enabled&&jobs.length<4&&!bar.contains(ui.win.document.activeElement);
    meta.hidden=!enabled;
    if(enabled){
      const count=matches.size+' / '+jobs.length,others=rows.length-matches.size;
      summary.textContent=tr('匹配 '+count,count+' matched')+
        (others?tr(' · 同组另 '+others+' 项',' · '+others+' related'):'');
    }
    return {rows,groups,matches,enabled};
  }
  return {bar,project,reset,search};
}
