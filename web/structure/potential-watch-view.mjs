import {prettyNumber as fmt} from './research-ui.mjs';

// Join by the two recorded frame indices. A saved MD frame need not be
// monitored, so segment offsets and slider positions are not join keys.
export function mountWatch(ui,p,onPick){
  const {ref,btn,el,row,tr}=ui;
  const checks=p.tables.watch_forces?.rows,s=p.settings;
  if(s.mode!=='trajectoryWatch'||!checks?.length||!Number.isFinite(s.warnForce))return;
  const index=new Map(),byCheck=new Map();
  for(const r of checks){
    const [i,step,time,m,j,site,peak,rms]=r,a=p.rows[i],b=p.rows[j];
    if(!a||!b||a.segment!==0||m<2||m>3||b.segment!==m-1||!p.models[m-1]||
      a.step!==step||b.step!==step||a.timeFs!==time||b.timeFs!==time||!Number.isInteger(site)||
      site<1||site>a.forces.length||site>b.forces.length||!Number.isFinite(peak)||!Number.isFinite(rms))return;
    if(!index.has(i))index.set(i,[]);
    if(index.get(i).some(x=>x[3]===m)||byCheck.has(j))return;
    index.get(i).push(r);byCheck.set(j,r);
  }
  const first=checks.find(r=>r[10]),peak=checks.find(r=>r[11]);
  if(!peak)return;
  const root=ref(el('section','pw-review pw-card pw-watch'),'watchSummary');
  const heading=el('strong','',tr('抽样力差','Sampled force differences'));
  const n=[...index.values()].filter(rows=>rows.some(r=>r[9])).length;
  const tally=ref(el('span','pw-sub',tr(n+' / '+index.size+' 帧超限',n+' / '+index.size+' above limit')),'watchCount');
  tally.dataset.alert=String(n>0);
  const rule=el('details','pw-review-rule');
  rule.append(el('summary','',tr('如何判断','How to read it')),el('p','',tr(
    '只有主势参与积分，对照势在同一构型单点算力。逐原子取对照力减主势力的矢量长度，任一原子超过提醒值就计一次超限帧。峰值是所有抽查中的最大值。未检查步不参与统计。',
    'The primary model alone advances MD. Other models calculate forces on the same snapshots. A frame counts once if any site exceeds the threshold on the vector norm of check minus primary force. The peak includes all checks. Unsampled steps are excluded.')));
  const list=el('div','pw-review-list');
  const events=[];
  function event(r,key,title){
    const b=btn('',key,()=>onPick(r[0],r[5]),'pw-review-point');
    b.title=p.models[r[3]-1].name+' · '+fmt(r[2],7)+' fs · RMS '+fmt(r[7],5)+' eV/Å';
    b.append(el('strong','',title),el('span','',tr('第 '+r[1]+' 步','Step '+r[1])),
      el('span','',tr('原子 ','Site ')+r[5]),el('b','',fmt(r[6],5)));
    list.append(b);events.push([b,r]);
  }
  if(first)event(first,'watchFirst',tr('首次超限','First alert'));
  if(first!==peak)event(peak,'watchPeak',tr('最大分歧','Peak'));
  else events[0][0].firstChild.textContent=tr('首次即峰值','First & peak');
  const compare=ref(el('div','pw-watch-compare'),'watchPair');
  root.append(row(heading,tally,el('small','',tr('提醒 > ','Alert > ')+fmt(s.warnForce,5)+' eV/Å')),list,compare,rule);
  function update(k){
    const target=byCheck.get(k),i=target?.[0]??k,rs=index.get(i);
    for(const [b,r] of events)b.setAttribute('aria-pressed',String(i===r[0]&&(!target||r===target)));
    if(!rs){
      compare.replaceChildren(el('small','pw-sub',tr('本步仅存帧，未复核。','Saved snapshot, no check at this step.')));
      return;
    }
    compare.replaceChildren(...rs.map(r=>{
      const m=p.models[r[3]-1],opposite=k===r[4]?i:r[4];
      const key='watchCompare-'+r[3];
      const b=btn(opposite===i?tr('看主势','Primary forces'):tr('看对照','Check forces'),key,()=>onPick(opposite,r[5]),'plain');
      b.title=p.models[p.rows[opposite].segment].name;
      const delta=el('strong','',fmt(r[6],5)+' eV/Å');
      delta.dataset.alert=String(!!r[9]);
      const name=el('small','',m.name+' · '+tr('原子 ','Site ')+r[5]);
      return row(name,delta,b);
    }));
  }
  return {root,update};
}
