import {prettyNumber as fmt} from './research-ui.mjs';
import {metrics,reasons} from './potential-replica-labels.mjs';
import {sharedReplicaStart} from './potential-ensemble-evidence.mjs';

export function mountReplicas(ui,p,move,followChart){
  const {el,row,btn,select,ref,tr}=ui;
  const seeds=p.settings.seedList,summary=p.tables.replica_spread;
  if(p.settings.mode!=='seedReplicas'||!Array.isArray(seeds)||seeds.length<2||seeds.length>8||
    seeds.length!==p.segments.length||!summary?.rows?.[0])return;
  const choices=metrics.filter(m=>{
    const table=p.tables['replica_'+m.key];
    return table?.rows?.length===seeds.length&&table.rows.every(([frame,id,seed,count,value,,,,,,,,status],j)=>
      p.rows[frame]?.segment===j&&id===j+1&&seed===seeds[j]&&Number.isInteger(seed)&&count>0&&
      Number.isFinite(value)&&Number.isInteger(status)&&reasons[status]);
  });
  if(!choices.length)return;
  const root=ref(el('section','pw-card pw-review pw-seeds'),'replicaChecks');
  const quantity=select('replicaQuantity',choices.map(m=>[m.key,tr(...m.name)+' · '+m.unit]),choices[0].key);
  quantity.setAttribute('aria-label',tr('观测量','Observable'));
  const read=key=>summary.rows[0][summary.columns.indexOf(key)];
  const overview=ref(el('div','pw-sub'),'replicaOverview');
  const list=el('div','pw-review-list');
  const note=el('details','pw-review-rule');
  note.append(el('summary','',tr('读数与限制','Reading the checks')),
    el('p','',tr(
      '按每条轨迹平衡后的所有步计算。点选种子查看该条末帧。Nₑ 是按自相关初始正序列估计的有效样本数。不足 64 步、数值近乎常量、相关未衰减或 Nₑ 小于 20 时不估标准误。表格状态代码依次为 1 至 4，0 表示可估计。',
      'All post-equilibration steps count. Choose a seed to inspect its last frame. Nₑ estimates the effective count from the initial positive autocorrelation sequence. No SE is given for fewer than 64 steps, near constants, unresolved correlation or Nₑ below 20 (status 1 to 4, 0 if estimated).')),
    el('p','',tr(
      '每条标准误用标准差除以 √Nₑ。前后半均值差超过 4 倍本条标准误，或两条均值差超过 2 倍合并标准误时提醒。全部种子可评估且至少 3 条时，另列种子均值标准差除以种子数平方根。这些是筛查线索，无法证明已平衡。',
      'Run SE = SD / √Nₑ. Flags indicate a half-to-half change above 4 run SEs or a difference between two means above 2 combined SEs. With at least three assessed runs, the SE across seeds is their sample SD of means divided by the square root of the run count. These screens cannot establish equilibrium.')));
  root.append(row(el('strong','',tr('多种子对比','Compare seeds')),quantity),overview,list,note);
  let active=0;
  function paint(){
    const m=choices.find(x=>x.key===quantity.value),table=p.tables['replica_'+m.key];
    const key=m.suffix,range=read('seed_range_'+key),se=read('seed_se_'+key);
    const info=[tr('每条 ','Per run ')+table.rows[0][3]+tr(' 个生产步',' production steps')];
    if(Number.isFinite(range))info.push(tr('均值极差 ','Range of means ')+fmt(range,5)+' '+m.unit);
    if(sharedReplicaStart(p.settings))info.push(tr('0 K，未独立抽取初速','0 K, no independent velocity draws'));
    else if(Number.isFinite(se))info.push(tr('跨种子标准误 ','Across-seed SE ')+fmt(se,5)+' '+m.unit);
    if(table.rows.some(r=>r[12]))info.push(tr('证据不足','Limited sampling'));
    if(read(m.key+'_shift'))info.push(tr('种子间均值偏离','Means differ across seeds'));
    overview.textContent=info.join(' · ');
    list.replaceChildren(...table.rows.map(r=>{
      const [frame,id,seed,,mean,,,,change,,eff,,status,split]=r;
      const b=btn('','replica-'+id,()=>move(frame),'pw-seed-point');
      b.setAttribute('aria-pressed',String(id-1===active));
      b.dataset.alert=String(!!(status||split));
      const label=el('span','',tr('种子 ','Seed ')+seed),value=el('strong','',fmt(mean,6));
      const why=[split?tr('半程偏离','Split shift'):status?tr(...reasons[status]):'',
        Number.isFinite(eff)?'Nₑ '+fmt(eff,4):''].filter(Boolean);
      b.append(label,value,el('small','',why.join(' · ')));
      b.title=tr('均值 ','Mean ')+value.textContent+' '+m.unit+
        (Number.isFinite(change)?' · '+tr('后半减前半 ','Late minus early ')+fmt(change,6)+' '+m.unit:'');
      return b;
    }));
  }
  quantity.onchange=()=>{
    paint();
    followChart('replica_trace.running_'+choices.find(m=>m.key===quantity.value).suffix);
  };
  paint();
  return {root,update(index){
    active=p.rows[index]?.segment;
    for(const [i,b] of [...list.children].entries())b.setAttribute('aria-pressed',String(active===i));
  }};
}
