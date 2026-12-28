import {constraintSections} from './potential-constraint-text.mjs';
import {samplingWarnings} from './potential-ensemble-evidence.mjs';
import {studyPlotNames} from './potential-research-plots.mjs';
import {resultTables,resultUnits,resultPrediction} from './potential-results.mjs';
import {chartOptions,makeCurve,primaryCurve,statusText,noteLabels} from './potential-curves.mjs';
import {dataLabel,columnLabel} from './potential-data-view.mjs';
import {resultFacts} from './potential-insights.mjs';
import {compareForces} from './energy-plan.mjs';
import {restraintEvidence,restraintWarning} from './potential-md-energy.mjs';
import {taskText} from './potential-tasks.mjs';
import {runSummary} from './potential-run-summary.mjs';
import {escapeHtml as esc,reportFigure,fmt} from './potential-report-plot.mjs';

const finite=Number.isFinite;
function date(value){
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleString():String(value??'');
}
const cells=(values,tag='td')=>'<tr>'+values.map(v=>'<'+tag+'>'+esc(v)+'</'+tag+'>').join('')+'</tr>';
const table=(header,rows)=>'<div class="table-scroll"><table><thead>'+cells(header,'th')+'</thead><tbody>'+
  rows.map(row=>cells(row)).join('')+'</tbody></table></div>';
const card=([name,value,unit=''])=>'<div class="card"><span>'+esc(name)+'</span><strong>'+
  esc(typeof value==='string'?value:fmt(value,7))+'</strong><span>'+esc(unit)+'</span></div>';

function reportSettings(p,english,tr){
  const sections=runSummary(p.settings,p.initial,english,p);
  if(!sections.length)return '';
  const groups=sections.map(({name,items})=>{
    const list=items.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('');
    return '<div class="run-group"><h3>'+esc(name)+'</h3><dl>'+list+'</dl></div>';
  });
  for(const {name,items} of constraintSections(p.settings,p.initial,english)){
    const rows=items.map(item=>{
      const value=item.description.split(' · ').map(part=>'<span>'+esc(part)+'</span>').join(' · ');
      return '<div><dt>'+esc(item.name)+'</dt><dd>'+value+'</dd></div>';
    }).join('');
    groups.push('<div class="run-group run-rules"><h3>'+esc(name)+tr(' · 明细',' · Details')+'</h3><dl>'+rows+'</dl></div>');
  }
  return '<details class="run-settings"><summary>'+tr('计算条件','Run settings')+'</summary>'+groups.join('')+'</details>';
}

function tableSummary(tables,tr){
  return Object.entries(tables).map(([key,t])=>{
    const count=t.rows.length,indices=count>8?[0,1,2,3,count-4,count-3,count-2,count-1]:t.rows.map((_,i)=>i);
    const sample=indices.map(i=>[i+1,...t.rows[i].map(v=>fmt(v,8))]);
    return '<div class="table-card"><h3>'+esc(dataLabel(key,tr))+' · '+count+tr(' 行',' rows')+'</h3>'+
      (count>8?'<p class="small">'+tr('仅显示开头和结尾各 4 行。','Showing the first and last four rows.')+'</p>':'')+
      table(['#',...t.columns.map(c=>columnLabel(c,tr,key))],sample)+'</div>';
  }).join('');
}
function factsFor(p,tr){
  const last=p.rows.length-1,r=resultPrediction(p,last),mode=p.settings.mode;
  const facts=resultFacts(p,last,tr);
  if(r.magmoms&&mode==='magnetic'){
    const peak=Math.max(...r.magmoms),atom=r.frame.atoms[r.magmoms.indexOf(peak)];
    facts.unshift([tr('最大磁矩大小','Peak site moment'),peak,'μB · '+atom.element+' #'+atom.id],
      [tr('平均磁矩大小','Mean magnitude'),r.magmoms.reduce((s,v)=>s+v,0)/r.magmoms.length,'μB']);
  }
  if(p.tables.ranking){
    const rows=p.tables.ranking.rows,top=rows.filter(row=>row[7]===1);
    facts.push([tr('可排序候选','Eligible candidates'),rows.filter(row=>row[8]===1).length+' / '+rows.length]);
    if(top.length===1)facts.push([tr('最低候选','Lowest candidate'),'#'+top[0][1],tr('同组内比较','Within group')]);
  }
  if(p.tables.crossings)facts.push([tr('候选交点数','Candidate crossings'),p.tables.crossings.rows.length]);
  if(p.tables.eos?.rows.length===1){
    const row=p.tables.eos.rows[0];
    facts.push([tr('平衡体积','Equilibrium volume'),row[1],'Å³'],[tr('体积模量','Bulk modulus'),row[3],'GPa']);
  }
  if(p.segments.length===1&&!p.tables.electronic_dos&&!p.tables.optical_peaks){
    if(mode==='relax')facts.unshift([tr('优化能量变化','Relaxation ΔE'),r.energy-p.rows[0].energy,'eV']);
    if(finite(r.temperature))facts.push([tr('末帧温度','Final temperature'),r.temperature,'K']);
    if(finite(r.instantPressure))facts.push([tr('末帧瞬时压力','Final instant pressure'),r.instantPressure,'GPa']);
    else if(finite(r.pressure))facts.push([tr('静态压力','Static pressure'),r.pressure,'GPa']);
    facts.push([tr('势能','Potential energy'),r.energy,'eV'],[tr('最大力','Maximum force'),r.maxForce,'eV/Å']);
  }
  return facts.slice(0,8);
}

function forceSummary(p,tr){
  if(p.models.length!==2||p.segments.length!==2)return '';
  const [a,b]=p.segments;
  if(a.modelId===b.modelId)return '';
  const matches=[];
  for(let j=0;j<Math.min(a.count,b.count);j++){
    try{
      const delta=compareForces(resultPrediction(p,a.start+j),resultPrediction(p,b.start+j));
      matches.push([j+1,fmt(delta.rms),fmt(delta.max),delta.index+1,fmt(delta.pressure)]);
    }catch{/* Different cells or sites have no direct force comparison. */}
  }
  const intro=tr('各模型的能量零点可以不同。只在原子顺序、坐标、边界和晶胞相同的帧对上比较力。','Energy references can differ. Forces are compared only on matching site order, coordinates, boundaries and cells.');
  const explanation=tr('匹配帧对','Matched pairs')+' '+matches.length+' / '+Math.max(a.count,b.count);
  return '<section><h2>'+tr('同构型模型对照','Models on identical structures')+'</h2><p>'+intro+'</p><p>'+explanation+'</p>'+
    (matches.length?table([tr('段内帧','Frame in segment'),'RMS |ΔF| (eV/Å)','max |ΔF| (eV/Å)',tr('最大差原子序号','Site of max'),'|ΔP| (GPa)'],matches):'')+'</section>';
}

function illustrations(p,tables,tr,evidence){
  const ui={tr},opts=chartOptions(ui,p,tables);
  const mode=p.settings.mode,one=p.models.length===1;
  const primary=primaryCurve(p,opts),wanted=new Set([primary]);
  if(['nve','nvt','npt','anneal','ramp','load','quench','protocol'].includes(mode)){
    wanted.add('temperature');wanted.add('instantPressure');
    if(evidence?.valid!==false){
      wanted.add(evidence?'rattle.extended_total_eV':'totalEnergy');
      if(mode==='nve')wanted.add(evidence?'rattle.extended_change_eV':'energyDrift');
    }
  }else if(['single','relax','scan'].includes(mode)){
    if(one)wanted.add('energy');
    wanted.add('maxForce');wanted.add('pressure');
  }else if(mode==='phonons')wanted.add('phonon_dos.total_per_THz');
  for(const name of studyPlotNames(mode)){
    const item=opts.find(o=>o.metric===name||o.key===name);
    if(item)wanted.add(item.key);
  }
  if(!one)wanted.delete('energy');
  const plots=[];
  for(const key of wanted){
    const option=opts.find(o=>o.key===key||o.metric===key);
    if(!option)continue;
    // Multi-geometry studies use their own grouped measures. An isolated
    // optimization segment would be misleading when shown as the whole run.
    if(p.segments.length>8&&!option.table)continue;
    plots.push(reportFigure(makeCurve(ui,p,tables,option,0),tr));
  }
  return plots.join('');
}

function warnings(p,tr,evidence){
  const labels=noteLabels(tr),keys=new Set(),messages=new Set();
  if(evidence?.valid===false)messages.add(restraintWarning(tr));
  for(const row of p.rows)for(const key of row.warnings??[])keys.add(key);
  for(const s of p.segments)if(!['completed','converged'].includes(s.status))
    messages.add(tr('此段未确认收敛','Convergence unconfirmed')+' · '+statusText(s.status,tr));
  for(const key of samplingWarnings(p,keys))messages.add(Object.hasOwn(labels,key)?labels[key]:key);
  if(p.settings.mode==='magnetic')messages.add(tr('仅预测各位点磁矩的大小，不能确定自旋方向、带隙或电子态密度。','Only site moment magnitudes are predicted. Spin signs, band gaps and electronic DOS are unavailable.'));
  if(p.settings.mode==='gamma')messages.add(tr('仅检查 Γ 点振动。其他波矢处的稳定性未验证。','Only Γ modes were tested. Stability elsewhere is unverified.'));
  return messages.size?'<aside><strong>'+tr('解读提示','Interpretation')+'</strong><ul>'+
    [...messages].map(m=>'<li>'+esc(m)+'</li>').join('')+'</ul></aside>':'';
}

// One portable HTML file. No scripts, fonts, original files or model runtime.
export function potentialReport(p,{english=false}={}){
  const tr=(cn,en)=>english?en:cn;
  const {models,segments,rows}=p,tables=resultTables(p),m=new Map(models.map(v=>[v.id,v]));
  const title=tr('通用势计算结果','ML potential result'),mode=p.settings.mode;
  const name=taskText(mode,english);
  const facts=factsFor(p,tr);
  const sizes=rows.map(r=>r.frame.atoms.length),min=Math.min(...sizes),max=Math.max(...sizes);
  const meta=[min===max?min:min+'–'+max,rows.length,segments.length,models.length].map((n,i)=>n+' '+
    tr(['个原子','帧','段','个模型'][i],['site','frame','segment','model'][i]+(n===1?'':'s'))).join(' · ');
  const final=segments.map(s=>{
    const end=s.start+s.count-1,r=rows[end];
    return [s.segment+1,m.get(s.modelId)?.name,(s.start+1)+' – '+(end+1),statusText(s.status,tr),fmt(r.energy,9),
      fmt(tables.convergence.rows[end][1]),fmt(r.pressure)];
  });
  const headings=[tr('段','Segment'),tr('模型','Model'),tr('帧范围','Frames'),tr('状态','Status'),
    tr('势能 (eV)','Energy (eV)'),tr('最大力 (eV/Å)','Max force (eV/Å)'),tr('静态压力 (GPa)','Static P (GPa)')];
  const targets=(key,unit)=>{
    let lo=Infinity,hi=-Infinity;
    for(const row of rows)if(finite(row[key])){lo=Math.min(lo,row[key]);hi=Math.max(hi,row[key]);}
    return finite(lo)?(lo===hi?fmt(lo):fmt(lo)+' – '+fmt(hi))+' '+unit:null;
  };
  const conditions=[targets('targetTemperature','K'),targets('targetPressure','GPa')].filter(Boolean).join(' · ');
  const evidence=restraintEvidence(p,tables),charts=illustrations(p,tables,tr,evidence);
  const modelList=models.map(obj=>'<li><strong>'+esc(obj.name)+'</strong> · '+esc(obj.version)+' · '+esc(obj.tag)+
    '<br><code>SHA-256 '+esc(obj.sha256)+'</code></li>').join('');
  const stats=facts.length?'<p class="small">'+(segments.length===1?
    tr('数值取末帧，任务统计覆盖本次计算。','Values refer to the last frame. Task summaries cover the run.'):
    tr('按任务汇总，逐段数值见下表。','Task summary. See the table for each segment.'))+'</p><div class="cards">'+facts.map(card).join('')+'</div>':'';
  const units=[resultUnits.position,resultUnits.force,resultUnits.volume,resultUnits.pressure,resultUnits.stress].map(esc).join(' · ');
  return `<!doctype html><html lang="${english?'en':'zh-CN'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>${title}</title><style>
:root{color-scheme:light;--ink:#162647;--muted:#546680;--line:#dce5f2;--card:#fff;--accent:#185ad0}*{box-sizing:border-box}body{margin:0;background:#f3f6fc;color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:980px;margin:0 auto;padding:28px 22px 56px}header{border-bottom:2px solid var(--accent);padding-bottom:16px;margin-bottom:18px}h1{font-size:clamp(1.55rem,4vw,2.2rem);line-height:1.2;margin:0 0 6px}h2{font-size:1.2rem;margin:0 0 12px}h3{font-size:1rem;margin:0 0 5px}p{margin:6px 0}.muted,.small{color:var(--muted);font-size:.9rem}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px;margin:18px 0}.card,section,details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;min-width:0}.card strong{display:block;font-size:1.15rem}.card span{color:var(--muted);font-size:.87rem}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.grid section{margin-bottom:12px}ul{margin:4px 0;padding-inline-start:22px}li{margin:3px 0}table{border-collapse:collapse;font-size:.84rem;width:100%;min-width:520px}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{background:#edf3ff;position:sticky;top:0}.table-scroll{overflow:auto;max-width:100%}details{margin:16px 0}summary{font-weight:650;cursor:pointer}figure{margin:12px 0 20px;padding:12px;background:#fff;border:1px solid var(--line);border-radius:10px}figcaption{font-weight:650}svg{display:block;width:100%;height:auto;max-height:300px;margin-top:8px}.axis{fill:none;stroke:#71837a;stroke-width:1}.axis~text,svg text{font:12px system-ui,sans-serif;fill:#546680}.legend{display:flex;flex-wrap:wrap;gap:8px 14px;font-size:.82rem}.legend span{display:flex;align-items:center;gap:5px}.legend i{width:11px;height:3px;display:inline-block}.empty{color:var(--muted);font-style:italic}.toolbar{display:flex;justify-content:flex-end;margin:8px 0}.print{border:1px solid var(--line);border-radius:8px;background:white;color:var(--ink);padding:7px 11px;font:inherit}.scope{border-left:3px solid var(--accent);padding:8px 11px;background:#eaf2ec;color:#31483d;border-radius:4px}.table-card{margin:8px 0;padding:10px 0;border-top:1px solid var(--line)}@media(max-width:640px){main{padding:18px 12px 34px}.grid{grid-template-columns:1fr}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.card{padding:10px}figure{padding:8px}}@media print{body{background:#fff;font-size:11pt}main{max-width:none;padding:0}.toolbar{display:none}.card,section,details,figure{break-inside:avoid;box-shadow:none}details{border:0;padding:0}details>summary{display:none}details:not([open])>*:not(summary){display:block!important}table{font-size:8pt;min-width:0}th{position:static}svg{max-height:220px}}

main{overflow-wrap:anywhere}section{margin-top:16px}.eyebrow,.card:first-child strong{color:var(--accent)}.eyebrow{font-size:14px;font-weight:650;letter-spacing:.04em}aside{padding:12px 16px;margin:12px 0;background:#fff6e5;border-left:4px solid #bb6d10;color:#653a08}.guide{stroke:#e0e8f5;fill:none}svg text{font-size:14px}.table-scroll{overflow-wrap:normal}th,td{font-variant-numeric:tabular-nums}code{font-size:.82rem}footer{margin-top:20px}@media print{.table-scroll{overflow:visible}table{table-layout:fixed;overflow-wrap:anywhere}details:not([open]){display:none}aside{break-inside:avoid}}
.run-settings h3{color:var(--accent);font-size:.95rem;margin:1em 0 .5em}.run-group dl{display:flex;flex-wrap:wrap;gap:1px;border:1px solid var(--line);border-radius:8px;background:var(--line);overflow:hidden;margin:0}
.run-group dl>div{flex:1 1 max(145px,calc((100% - 2px)/3));min-width:0;background:#f7faff;padding:8px 12px}.run-group dt{font-size:.83rem;color:var(--muted)}.run-group dd{font-size:.95rem;font-weight:650;font-variant-numeric:tabular-nums;margin:2px 0 0}
@media(max-width:640px){.run-group dl>div{padding:7px 9px}}@media print{details.run-settings,details.run-settings:not([open]){display:block;break-inside:auto}details.run-settings>summary{display:block;font-size:1.1rem}details.run-settings::details-content{display:block;content-visibility:visible}.run-group{break-inside:avoid}.run-group dl>div{border:1px solid var(--line);padding:4px 8px;flex-basis:calc((100% - 2px)/3)}.run-group dd{font-size:9pt}.run-group dt{font-size:8pt}}
.run-rules dd>span{display:inline-block;max-width:100%;vertical-align:top}.run-rules dl{display:block}.run-rules dl>div{display:grid;grid-template-columns:minmax(130px,25%) minmax(0,1fr);gap:3px 14px;align-items:baseline}
.run-rules dl>div+div{margin-top:1px}.run-rules dt{font-weight:680;color:var(--ink)}.run-rules dd{margin:0;font-weight:450}
@media(max-width:640px){.run-rules dl>div{grid-template-columns:minmax(0,1fr)}}
@media print{.run-settings .run-rules{break-inside:auto}.run-rules h3{break-after:avoid}.run-rules dl{overflow:visible}.run-rules dl>div{break-inside:avoid}}
</style></head><body><main><header><p class="eyebrow">MatHPC Workbench　 /　${title}</p>
<h1>${esc(name)}</h1><p>${esc(meta)}　 ·　${esc(date(p.created))}</p>
<p class="muted">${models.map(m=>esc(m.name)).join('　 /　 ')}${conditions?'　 ·　'+tr('目标值 ','Targets ')+esc(conditions):''}</p></header>
${warnings(p,tr,evidence)}${stats}${reportSettings(p,english,tr)}${forceSummary(p,tr)}
<section><h2>${tr('逐段末帧','Last frame of each segment')}</h2>${table(headings,final)}</section>
${charts}
<details><summary>${tr('数据表摘要','Table previews')} · ${Object.keys(tables).length}</summary>
<p class="small">${tr('帧索引从 0 开始，对应工作台帧号减 1。原子序号从 1 开始。破折号表示无此值。','Frame indices are zero-based. Subtract one from the displayed frame number. Site numbers start at one. A dash marks a missing value.')}</p>
${tableSummary(tables,tr)}</details>
<details><summary>${tr('模型版本与单位','Model versions and units')}</summary><ul>${modelList}</ul><p>${units}</p>
<p>${tr('压力以压缩为正，应力以拉伸为正。','Pressure is positive under compression. Tensile stress is positive.')}</p></details>
<footer class="small"><p>${tr('此离线报告只展示已记录的模型预测，换电脑后可直接打开。重新分析请同时保留 .mhresult 结果包。','This offline report shows recorded predictions. Keep the .mhresult archive to reanalyze them.')}</p>
<p>${tr('通过浏览器的打印命令另存为 PDF。','Use the Print command to print or save as PDF.')}</p></footer></main></body></html>`;
}
