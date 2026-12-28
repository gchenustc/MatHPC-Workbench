import {prettyNumber as fmt} from './research-ui.mjs';

// Rows evaluate geometries, columns identify where those geometries came from.
// Model names come from the archived records, including offline checkpoints.
export function mountEndpoints(ui,p,onPick,followChart){
  const {tr,el,ref,btn,row,select}=ui;
  if(p.settings.mode!=='endpointCheck')return;
  const rows=p.tables.endpoint_checks?.rows,models=p.models,n=models.length;
  if(n<2||n>3||rows?.length!==n*(n+1)||p.segments.length!==2*n||
    !rows.every(([index,i,j,done,e,force,site,stress,pass,lowest],k)=>
      i===Math.floor(k/(n+1))+1&&j===k%(n+1)&&index===k&&p.rows[k]?.modelId===models[i-1].id&&
      Number.isInteger(site)&&site>0&&site<=p.rows[k].frame.atoms.length&&Number.isFinite(e)&&Number.isFinite(force)&&
      [0,1].includes(pass)&&[0,1].includes(lowest)&&(j===0?done===null:[0,1].includes(done))))return;
  const variable=p.settings.cellMode!=='fixed';
  const title=tr('优化终点交叉复核','Cross-check relaxed structures');
  const root=ref(el('details','pw-card pw-regions pw-cross-matrix'),'endpointGrid');
  root.open=true;
  const summary=el('summary','',title);
  const choices=[[4,(variable?'ΔH':'ΔE')+' · meV/'+tr('原子','atom')],[5,tr('剩余力 · eV/Å','Remaining force · eV/Å')]];
  if(variable)choices.push([7,tr('应力残差 · GPa','Residual stress · GPa')]);
  const measure=select('endpointMetric',choices,4);
  measure.setAttribute('aria-label',tr('比较量','Measure'));
  const scroll=el('div','pw-regions-scroll'),table=el('table'),head=el('thead'),body=el('tbody');
  table.setAttribute('aria-label',title);
  const header=el('tr'),origin=tr('初态','Start'),label=i=>i?String.fromCharCode(64+i):origin;
  const th=(text,axis)=>{const node=el('th','',text);node.scope=axis;return node;};
  header.append(th(tr('势 ↓\n终点 →','Model ↓\nFrom →'),'col'),th(origin,'col'));
  const legend=el('div','pw-cross-matrix-key');
  const metricKey=el('small','',tr('★ 行内最低　! 残差超限','★ Row minimum　! Above tolerance'));
  const notes=el('details','pw-review-rule');
  notes.append(el('summary','',tr('如何读表','How to read it')),el('p','',tr(
    '按行看。每行用一种势，初态为本行零点。列 A、B 等是各势从同一起点独立优化后的结构。星号含设置范围内的并列值。感叹号表示本行的力或自由应变应力未达所设容差。点击任一格可检查最大力原子。',
    'Read along a row. Each model uses its own starting energy as zero. A, B and any further columns are independent relaxations of that start. Stars include near ties. The exclamation mark flags force or free-strain stress above tolerance. Select a cell to inspect its highest-force atom.')));
  const current=ref(el('div','pw-sub'),'endpointFocus');current.setAttribute('role','status');
  const buttons=[];
  for(const [i,m] of models.entries()){
    const completed=p.segments[n+i].status==='converged',id=label(i+1);
    const name=el('span','',m.name);
    const marker=el('strong','',id+' ');
    name.prepend(marker);
    if(!completed)name.append(el('b','',tr(' · 未收敛',' · Not converged')));
    legend.append(name);
    const col=th(id+(completed?'':' *'),'col');
    col.title=m.name+(completed?'':tr(' · 未收敛',' · Not converged'));header.append(col);
    const record=el('tr'),tag=th(id,'row');
    tag.title=m.name;record.append(tag);
    for(let j=0;j<=n;j++){
      const k=i*(n+1)+j,r=rows[k],td=el('td');
      const b=btn('','endpoint-'+(i+1)+'-'+j,()=>onPick(r[0],r[6]),'plain');
      b.dataset.region=k;b.dataset.alert=String(!r[8]);
      buttons.push(b);
      td.append(b);record.append(td);
    }
    body.append(record);
  }
  head.append(header);table.append(head,body);scroll.append(table);
  root.append(summary,legend,row(measure,metricKey),scroll,current,notes);
  let active=-1;
  function update(k){
    active=k;
    const idx=+measure.value;
    for(const [i,b] of buttons.entries()){
      const r=rows[i],val=fmt(r[idx],5),from=r[2]?models[r[2]-1].name:origin;
      const word=tr('计算势 ','Evaluator ')+models[r[1]-1].name+' · '+tr('结构 ','Geometry ')+from+
        ' · '+choices.find(x=>x[0]===idx)[1]+' '+val+
        (idx===4&&r[9]?tr(' · 本行最低',' · Row minimum'):'')+(!r[8]?tr(' · 超出容差',' · Above tolerance'):'');
      b.title=word;b.setAttribute('aria-label',word);b.setAttribute('aria-current',String(k===r[0]));
      b.replaceChildren(el('strong','',val));
      if(r[9]&&idx===4)b.append(el('span','','★'));
      if(!r[8])b.append(el('b','','!'));
    }
    const r=rows[k];
    current.textContent=r?label(r[1])+' ← '+label(r[2])+' · '+tr('原子 ','Site ')+r[6]+
      ' · Fmax '+fmt(r[5],5)+' eV/Å'+(variable?' · '+fmt(r[7],5)+' GPa':''):
      tr('当前预览独立优化轨迹','Previewing a relaxation path');
    metricKey.textContent=(idx===4?tr('★ 行内最低　','★ Row minimum　'):'')+tr('! 残差超限','! Above tolerance');
    for(const b of buttons)b.dataset.level=idx===4&&rows[+b.dataset.region][9]?'3':'0';
  }
  measure.onchange=()=>{
    update(active);
    followChart('endpoint_checks.'+p.tables.endpoint_checks.columns[+measure.value]);
  };
  return {root,update};
}
