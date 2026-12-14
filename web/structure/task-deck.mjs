import {mountAnalysisIndex} from './analysis-index.mjs';

// One working surface per task. Preserve the underlying forms and their
// listeners when switching pages (including long-running analyses).
export function mountTaskDeck({el,button,shell,inspector,tabs,pages,tools,appearance,analysisGroups,analysisOverview,help,onChange}) {
  const nav=el('nav','swb-task-nav');
  nav.setAttribute('aria-label','当前任务');
  const options=new Map();
  const returnToAnalysis=button('返回分析目录',()=>select('analysis',null),'swb-analysis-back');
  const current=el('strong');
  const analysisBar=el('div','swb-analysis-bar');
  analysisBar.append(returnToAnalysis,current);
  nav.append(analysisBar);
  tabs.tablist.after(nav);
  const byTab=new Map(),active=new Map(),initial=new Map();
  for (const [tab,page] of pages) {
    const rows=[];
    for (const [id,label,panel] of tools[tab] || []) {
      if (!panel || panel.hidden) continue;
      const group=analysisGroups.find(region=>region.contains(panel));
      const caption=panel.firstElementChild;
      const name=caption.dataset.panelTitle || caption.firstChild.textContent;
      const control=button(label,()=>select(tab,id),'swb-task-option');
      control.dataset.workTool=id;
      control.title=name;
      panel.dataset.workPanel=id;
      panel.classList.add('swb-task-panel');
      panel.id=page.id+'-'+id;
      control.setAttribute('aria-controls',panel.id);
      // Summaries are headings in the focused layout. The tab strip or
      // analysis catalogue controls navigation, not a stack of accordions.
      caption.tabIndex=caption.classList.contains('swb-help-anchor')?0:-1;
      caption.addEventListener('click',event=>{
        if (event.target.closest('button,input,a,select')) return;
        event.preventDefault();
        select(tab,id);
      });
      panel.addEventListener('toggle',()=>{
        if (panel.open && active.get(tab)!==id && !panel.hidden) select(tab,id);
      });
      rows.push({id,label,name,control,panel,group});
    }
    byTab.set(tab,rows);
    if (tab!=='analysis' && rows.length) {
      const strip=el('div','swb-task-options');
      strip.append(...rows.map(row=>row.control));
      options.set(tab,strip);nav.append(strip);
    }
    initial.set(tab,tab==='analysis' ? null : rows[0]?.id ?? null);
  }
  const analysisPage=pages.find(([key])=>key==='analysis')[1];
  for(const group of analysisGroups)group.id=analysisPage.id+'-index-'+group.dataset.section;
  const catalogue=mountAnalysisIndex({el,button,overview:analysisOverview,sections:analysisGroups,rows:byTab.get('analysis'),inspector,help});
  help?.add(current,()=>{
    const selected=byTab.get('analysis')?.find(row=>row.id===active.get('analysis'));
    return selected ? help.description(selected.panel.firstElementChild)||catalogue.describe(selected.id) : '';
  });
  if (appearance) {
    appearance.firstElementChild.tabIndex=appearance.firstElementChild.classList.contains('swb-help-anchor')?0:-1;
    appearance.firstElementChild.addEventListener('click',event=>{event.preventDefault();select('display','atoms');});
  }
  const currentTab=()=>pages[tabs.current()]?.[0];
  function sync() {
    const tab=currentTab(),rows=byTab.get(tab) || [],analysis=tab==='analysis';
    nav.hidden=!rows.length || analysis && !active.get(tab);
    analysisBar.hidden=!analysis;
    // Mounted controls keep keyboard focus and receive language changes
    // even if a different inspector was active during the switch.
    for (const [key,strip] of options) strip.hidden=key!==tab;
    if (analysis) {
      current.textContent=rows.find(t=>t.id===active.get(tab))?.name || '';
    }
    help?.hide();
    shell.dataset.tab=tab;
    shell.dataset.current=active.get(tab) ?? '';
    inspector.scrollTop=0;
  }
  function select(tab,id,refresh=true) {
    const rows=byTab.get(tab);
    if (!rows?.length) return;
    const selected=rows.find(t=>t.id===id);
    if (!selected && tab!=='analysis') return;
    const previous=active.get(tab);
    active.set(tab,selected?.id ?? null);
    for (const {control,panel,id} of rows) {
      const chosen=selected?.id===id;
      if (tab!=='analysis')control.setAttribute('aria-pressed',String(chosen));
      panel.classList.toggle('is-current-task',chosen);
      panel.open=chosen;
    }
    if (tab==='display') {
      const show=!!selected && appearance.contains(selected.panel);
      appearance.classList.toggle('is-current-task',show);
      appearance.open=show;
    }
    if (tab==='analysis') {
      catalogue.enter(selected?.group);
      analysisOverview.classList.toggle('is-browsing',!selected);
      for (const region of analysisGroups) {
        region.classList.toggle('is-browsing',!selected);
        region.classList.toggle('is-current-task',region===selected?.group);
      }
    }
    if (refresh && currentTab()===tab) {
      sync();
      if (tab==='analysis') {
        const target=selected ? returnToAnalysis : catalogue.backTarget(previous) || rows.find(t=>t.id===previous)?.control;
        if(!selected)catalogue.resume();
        target?.focus({preventScroll:true});
        if (!selected) target?.scrollIntoView({block:'nearest'});
      }
      onChange?.();
    }
  }
  function restore(state,oldSession=false) {
    catalogue.restore(state?.analysisGroup);
    for (const [tab,rows] of byTab) {
      const id=oldSession ? rows.find(t=>t.panel.open && (!appearance.contains(t.panel) || appearance.open))?.id : state?.[tab];
      select(tab,rows.some(t=>t.id===id) ? id : initial.get(tab),false);
    }
    sync();
  }
  function reveal(target) {
    for (const [tab,rows] of byTab) {
      const entry=rows.find(t=>t.panel.contains(target) || target===appearance && t.id==='atoms');
      if (entry) {
        select(tab,entry.id);
        for (let parent=target.parentElement;parent && parent!==inspector;parent=parent.parentElement)
          if (parent.tagName==='DETAILS') parent.open=true;
        return;
      }
    }
  }
  restore();
  return {sync,restore,reveal,capture:()=>({...Object.fromEntries(active),analysisGroup:catalogue.current()})};
}
