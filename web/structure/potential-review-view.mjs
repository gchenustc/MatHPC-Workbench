import {pickColumns,reviewXyz} from './potential-review-picks.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';

// Only offer selection actions for a consistent set of links to source rows.
// Older packages still show the rank plot and the original tables.
export function validReview(p){
  if(p.settings?.mode!=='modelSpread')return false;
  const table=p.tables.review_pick,segment=p.settings.segment,s=p.segments[0];
  if(table?.columns?.join()!==pickColumns.join()||!table.rows.length||table.rows.length>100||
    !Number.isSafeInteger(segment)||segment<1||!s)return false;
  const seen=new Set(),offset=table.rows[0][2]-table.rows[0][1];
  if(offset<0)return false;
  return table.rows.every(([i,ordinal,source,,time,rank,site,value,spot,order],j)=>{
    const r=p.tables.review_rank?.rows?.[rank-1],row=p.rows[i];
    if(!r||!row||i<s.start||i>=s.start+s.count||seen.has(i))return false;
    seen.add(i);
    return [ordinal,source,rank,site].every(v=>Number.isSafeInteger(v)&&v>0)&&
      source-ordinal===offset&&rank===r[5]&&r[0]===i&&r[1]===ordinal&&site===r[6]&&site<=row.frame.atoms.length&&
      value===r[7]&&Number.isFinite(value)&&value>=0&&(time===null||Number.isFinite(time))&&
      [0,1].includes(spot)&&order===j+1;
  });
}

export function mountReview(ui,p,onPick,action,save){
  if(!validReview(p))return;
  const {el,tr,btn,ref,row}=ui,rows=p.tables.review_pick.rows;
  const root=ref(el('details','pw-card pw-review'),'reviewPicks'),list=el('div','pw-review-list');
  const caption=tr('复算候选','Review candidates')+' · '+rows.length+' / '+p.settings.reviewBudget;
  const download=action(tr('导出候选结构','Export geometries'),'saveCandidates',()=>save(reviewXyz(p)));
  download.title=tr('多帧 ExtXYZ，保留来源和位点，不含模型预测值。','Multi-frame ExtXYZ with source and site IDs, without model predictions.');
  const rule=el('details','pw-review-rule');
  rule.append(el('summary','',tr('筛选依据','Selection rules')),el('p','',tr(
    '先选力分歧最大的构型。'+(p.settings.spotCheck==='one'&&p.settings.reviewBudget>1?'有更低分歧的构型时，为最低者留一个抽查名额。':'')+
    '再按分歧补足，原帧至少相隔 '+p.settings.frameGap+' 帧。相同晶胞和边界下忽略整体平移与周期绕回，几何容差 10⁻⁵ Å。超过 96 个原子按原顺序比对。抽查用于发现模型可能共有的偏差。',
    'Pick the largest force disagreement first. '+(p.settings.spotCheck==='one'&&p.settings.reviewBudget>1?'Reserve one slot for the lowest eligible spread if lower. ':'')+
    'Fill by descending spread, with a source gap of at least '+p.settings.frameGap+'. With the same cell and boundaries, ignore translations and wrapping within 10⁻⁵ Å. Above 96 atoms compare in site order. A low-spread check can expose shared errors.')));
  const audit=p.tables.review_audit?.rows??[],dups=audit.filter(r=>r[4]!=null).length,near=audit.filter(r=>r[5]!=null).length;
  rule.append(el('small','',tr('已排除重复 '+dups+' 帧，间隔不足 '+near+' 帧。','Excluded '+dups+' repeats and '+near+' too-close frames.')));
  const buttons=rows.map(([k,,src,step,time,rank,site,value,spot,order])=>{
    const b=btn('','reviewPick-'+order,()=>onPick(k,site),'pw-review-point');
    b.dataset.spot=String(spot);
    const hint=tr('来源段 ','Input segment ')+p.settings.segment+' · '+tr('原帧 ','Source frame ')+src+
      (step==null?'':' · '+tr('步 ','Step ')+step)+(time==null?'':' · '+fmt(time,8)+' fs');
    b.title=hint;
    b.append(el('strong','',spot?tr('抽查','Check'):'#'+rank),
      el('span','',tr('原帧 ','Frame ')+src+(step!=null?' · '+tr('步 ','Step ')+step:'')),
      el('span','',tr('原子 ','Site ')+site),el('b','',fmt(value,4)));
    b.setAttribute('aria-label',[hint,...Array.from(b.children,n=>n.textContent)].join(' · ')+' eV/Å');
    list.append(b);
    return b;
  });
  root.append(el('summary','',caption),row(download,el('small','',tr('最大力分歧 · eV/Å','Peak force spread · eV/Å'))),list,rule);
  return {root,update:k=>buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(rows[j][0]===k)))};
}
