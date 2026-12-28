import {formula} from './potential-study.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';

// The shaded grid is a lookup into archived observations. A blank cell has
// no running model behind it, and no interpolation or nearest-frame fallback.
export function mountRegions(ui,p,onPick){
  if(p.settings.mode!=='referenceRegions')return;
  const samples=p.tables.region_samples?.rows,grid=p.tables.region_grid?.rows;
  if(!samples||samples.length!==p.rows.length||!grid?.length||grid.length>16000)return;
  const {tr,el,row,select,ref}=ui,groups=new Map(),names=new Map();
  const key=r=>r[3]+'_'+r[4];
  for(const s of samples){
    const f=p.rows[s[0]]?.frame;
    if(!f)return;
    if(!names.has(s[3]))names.set(s[3],formula(f).replace(/1(?!\d)/g,(m,i,t)=>/\d/.test(t[i-1])?m:''));
  }
  for(const b of grid){
    if(!names.has(b[1])||![0,1].includes(b[2])||![b[3],b[4]].every(n=>Number.isInteger(n)&&n>=1&&n<=13))return;
    if(!groups.has(b[1]))groups.set(b[1],[new Map(),new Map()]);
    const block=groups.get(b[1])[b[2]];
    if(block.has(key(b)))return;
    block.set(key(b),b);
  }
  const holdout=!!p.settings.heldGroupId,first=holdout?samples.find(s=>s[4]):samples[0];
  if(!first)return;
  const root=ref(el('details','pw-card pw-regions'),'regionMap'),caption=el('summary');
  const chem=select('regionComposition',[...names],first[3]),part=select('regionPartition',[
    ['1',tr('留出组','Holdout')],['0',tr('对照组','Comparison')]],first[4]);
  chem.hidden=names.size===1;part.hidden=!holdout;
  const values=[
    [tr('力 RMS · eV/Å','Force RMS · eV/Å'),11,9,0],
    [tr('最大力误差 · eV/Å','Peak force error · eV/Å'),12,9,0],
    [tr('应力 RMS · GPa','Stress RMS · GPa'),14,13,18],
    [tr('相对能 RMS · meV/atom','Energy RMS · meV/atom'),16,15,19]
  ];
  const metric=select('regionMetric',values.map(([label],i)=>[i,label]),0);
  for(const [node,title] of [[metric,tr('误差量','Error metric')],[part,tr('来源','Partition')],[chem,tr('组成','Composition')]])
    node.setAttribute('aria-label',title);
  const scroller=el('div','pw-regions-scroll'),table=el('table'),note=el('small','pw-sub');
  scroller.append(table);scroller.tabIndex=0;
  root.append(caption,row(chem,part,metric),scroller,note);
  root.open=true;
  const span=(a,b)=>a===null?'< '+b:b===null?'≥ '+a:'['+a+', '+b+')';
  let active;
  function render(){
    const block=groups.get(+chem.value)?.[+part.value];
    scroller.setAttribute('aria-label',tr('温压误差和样本数','Error and count by temperature and pressure'));
    if(!block){table.replaceChildren();return;}
    const [,column,count,jump]=values[+metric.value];
    const samples=[...block.values()],available=samples.filter(b=>Number.isFinite(b[column]));
    const highest=Math.max(0,...available.map(b=>b[column]));
    caption.textContent=tr('温压分区','P–T regions')+' · '+names.get(+chem.value)+' · '+
      available.length+' / '+block.size+' '+tr('格有数据','cells measured');
    const head=el('tr'),body=el('tbody'),top=el('thead');
    head.append(el('th','',tr('温度 K ↑\n压力 GPa →','T (K) ↑\nP (GPa) →')));
    const labels=samples.filter(b=>b[4]===1).sort((a,b)=>a[3]-b[3]);
    for(const b of labels){
      const cell=el('th','',span(b[5],b[6]));cell.scope='col';head.append(cell);
    }
    top.append(head);table.replaceChildren(top,body);
    for(const r of samples.filter(b=>b[3]===1).sort((a,b)=>b[4]-a[4])){
      const line=el('tr'),side=el('th','',span(r[7],r[8]));
      side.scope='row';line.append(side);
      for(const col of labels){
        const b=block.get(col[3]+'_'+r[4]),td=el('td');line.append(td);
        if(!b||!Number.isFinite(b[column])||!p.rows[b[jump]]){
          td.className='pw-region-blank';
          td.textContent='—';td.title=b?.[9]?tr('该项无可比较的参考量','No comparable reference'):tr('没有样本','No samples');
          td.setAttribute('aria-label',td.title);
          continue;
        }
        const button=el('button','plain'),index=b[jump];
        button.type='button';button.dataset.region=key(b);
        button.dataset.level=highest?Math.max(0,Math.min(4,Math.ceil(b[column]/highest*4))):0;
        button.append(el('strong','',fmt(b[column],4)),el('small','',tr(b[count]+' 帧', 'n='+b[count])+(b[count]<p.settings.minSamples?' *':'')));
        button.title=tr('查看此区间误差最大的原构型 ','Show the input with the largest error in this bin ')+
          '#'+p.tables.region_samples.rows[index][1]+' · '+span(b[7],b[8])+' K · '+span(b[5],b[6])+' GPa';
        button.setAttribute('aria-label',fmt(b[column],5)+' · '+b[count]+' '+tr('帧','samples')+' · '+button.title);
        button.onclick=()=>onPick(index);
        td.append(button);
      }
      body.append(line);
    }
    note.textContent=tr('格内为误差和样本数，色深按本表最大值。* 样本偏少。点格子看最差一帧。力按最大原子误差定位。',
      'Error and count. Shading follows this grid’s maximum. * Low count. Click for the worst frame. Force uses the largest site error.');
    mark();
  }
  function mark(){
    for(const node of table.querySelectorAll('button')){
      const selected=active&&+chem.value===active[3]&&+part.value===active[4]&&node.dataset.region===active[7]+'_'+active[8];
      node.setAttribute('aria-current',String(!!selected));
    }
  }
  const update=i=>{active=samples[i];mark();};
  chem.onchange=part.onchange=metric.onchange=render;
  render();
  return {root,update};
}
