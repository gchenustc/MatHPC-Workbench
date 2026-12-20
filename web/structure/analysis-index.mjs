// Keep the catalogue separate from the forms. Navigating between categories
// only changes visibility; live plots, selections and pending reads stay mounted.
const descriptions = {
  'powder-xrd':'模拟衍射峰并对照实验谱，需三维周期晶胞和 Å 单位',
  selection:'按元素、晶层或属性选择并着色',
  plane:'标出晶面，查看层间距',
  coordination:'查看邻居、键长和配位多面体',
  symmetry:'识别对称性，预览原胞或常规胞',
  paths:'追踪选中原子的运动路径',
  msd:'绘制均方位移，拟合扩散系数',
  events:'跟踪键长、键角和配位变化',
  'solvent-shell':'按中心与邻居的距离追踪几何交换，不判断化学反应。',
  'atom-history':'按原子或分组绘制力、速度和电荷',
  rdf:'统计原子对距离和累计配位数',
  hbond:'显示氢键，统计轨迹占据率',
  electronic:'导入电荷、键级和弱相互作用',
  density:'对齐密度网格，查看差分和积分',
  spectra:'计算电子结构、弹性、声子和成键，联动原子与周期键',
  environment:'识别局部环境，比较参考帧并定位候选变化帧。',
  energy:'使用内置 NEP89 与 MatterSim 1M 计算能量和力，扫描体积并比较压力与静态焓。',
  network:'识别分子、团簇和环，跟踪成断键，同步观察日志曲线并检查 MD 平衡性。',
  compare:'对齐帧或时间，比较两组原子位置'
};

const shapes = {
  'powder-xrd':'M3 4V20H21 M4 17H6L8 8L10 17H12L14 3L16 17H18L19 12L20 17H21',
  selection:'M9 4H4V9 M4 15V20H9 M15 4H20V9 M20 15V20H15 M16 12A4 4 0 1 0 8 12A4 4 0 1 0 16 12',
  plane:'M2 8L12 3L22 8L12 13Z M2 12L12 17L22 12 M2 16L12 21L22 16',
  coordination:'M12 3L21 9L17 20H7L3 9Z M3 9L12 13L21 9 M7 20L12 13L17 20 M12 3V13',
  symmetry:'M3 7L12 2L21 7V17L12 22L3 17Z M3 7L12 12L21 7 M12 12V22 M7 5L17 10V19',
  paths:'M5 18C-2 12 20 16 13 10S9 1 18 5 M7 19A2 2 0 1 1 3 19A2 2 0 1 1 7 19 M16 8L20 6L18 2',
  msd:'M3 3V21H21 M6 17L10 12L14 13L20 6 M6 13L9 11 M13 8L16 6 M19 4H20',
  events:'M2 12H6L9 4L14 20L17 12H22',
  'solvent-shell':'M3 12A9 9 0 1 0 12 3M7 3H3V7M3 3L9 9M12 10A2 2 0 1 1 12 14A2 2 0 1 1 12 10M16 8L22 2M17 2H22V7',
  'atom-history':'M3 19H21 M6 15V10 M12 15V4 M18 15V7',
  rdf:'M3 3V20H21 M5 18C9 18 7 4 10 4S10 16 13 16S15 10 17 10S18 14 21 13',
  hbond:'M8 17A3 3 0 1 1 2 17A3 3 0 1 1 8 17 M22 7A3 3 0 1 1 16 7A3 3 0 1 1 22 7 M8 15L9 14 M11 12.5L13 11 M15 9.5L16 9',
  electronic:'M7 12C1 5 6 0 13 6S24 20 16 19S10 15 7 12 M17 12C23 5 18 0 11 6S0 20 8 19S14 15 17 12 M11.5 12H12.5',
  density:'M12 2L2 8L12 14L22 8Z M2 12L12 18L22 12 M2 16L12 22L22 16 M8 8H16 M12 6V10',
  spectra:'M3 18V6 M4 15C10 15 9 4 12 4S15 15 21 15 M7 20H21 M12 8V19',
  environment:'M4 8L12 3L20 8L20 16L12 21L4 16Z M12 3L12 21 M4 8L20 16 M4 16L20 8 M8 12A4 4 0 1 0 16 12A4 4 0 1 0 8 12',
  energy:'M13 2L4 14H11L10 22L20 9H13Z',
  network:'M3 8L9 4L15 8L15 16L9 20L3 16Z M15 8L21 5 M15 16L21 19 M3 8L9 12L3 16 M9 12L15 8',
  compare:'M9 4H3V20H9Z M15 4H21V20H15Z M12 3V21'
};

// Section keys and cards also serve search, history and restored sessions.
// Group only the links. Optional tools and new, unclassified links stay usable.
const linkGroups = {
  structure:[
    ['晶面与配位',['plane','coordination']],
    ['对称性与衍射',['symmetry','powder-xrd']],
    ['局部环境与网络',['environment','network']],
    ['能量与力',['energy']]
  ],
  motion:[
    ['运动与扩散',['paths','msd']],
    ['轨迹事件与属性',['events','solvent-shell','atom-history','network-trajectory']]
  ],
  interaction:[
    ['配位与氢键',['rdf','hbond']],
    ['电子结构与谱学',['electronic','spectra','density']]
  ]
};

function groupLinks(el,section,list,items) {
  const links=new Map(items.map(({control})=>[control.dataset.workTool,control]));
  for(const [label,ids] of linkGroups[section.dataset.section] || []){
    const cards=ids.map(id=>links.get(id)).filter(Boolean);
    if(!cards.length)continue;
    const group=el('div','swb-analysis-link-group');
    const title=el('h4','swb-analysis-group-name',label);
    title.id=section.id+'-'+ids[0]+'-group';
    group.setAttribute('role','group');
    group.setAttribute('aria-labelledby',title.id);
    group.append(title,...cards);
    list.append(group);
    for(const id of ids)links.delete(id);
  }
  list.append(...links.values());
}

function pictogram(el,id) {
  const mark=el('span','swb-analysis-symbol');
  mark.setAttribute('aria-hidden','true');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[id]+'"/></svg>';
  mark.style.setProperty('--analysis-mask','url("data:image/svg+xml,'+encodeURIComponent(svg)+'")');
  return mark;
}

export function mountAnalysisIndex({el,button,overview,sections,rows,inspector,help}){
  const nav=overview.querySelector('.swb-analysis-navigation');
  const entries=[];
  const tabs=new Map();
  let selected,offset=0,shortcut,fromMotion=false;
  for(const section of sections){
    const name=section.dataset.section;
    const items=rows.filter(row=>row.group===section);
    const heading=section.querySelector('h3');
    const control=button(section.dataset.label,()=>choose(name),'swb-section-choice');
    control.title=heading.textContent;
    control.dataset.section=name;
    control.setAttribute('aria-controls',section.id);
    control.setAttribute('aria-pressed','false');
    if(!items.length){
      control.disabled=true;
      control.title='打开多帧轨迹后可用';
    }else entries.push(name);
    tabs.set(name,{control,section});
    nav.append(control);
    const list=el('div','swb-analysis-links');
    const network=name==='motion' && items.length && rows.find(r=>r.id==='network');
    if(network){
      shortcut=button('扫描结构演化',()=>{
        network.panel.networkTrajectory?.();
        fromMotion=true;
        try{network.control.click();}finally{fromMotion=false;}
      },'swb-task-option');
      shortcut.dataset.workTool='network-trajectory';
      shortcut.setAttribute('aria-controls',network.panel.id);
      items.push({...network,label:'扫描结构演化',control:shortcut});
    }
    for (const row of items) {
      const link=row.control;
      const copy=el('span','swb-analysis-copy');
      const title=el('strong','',row.label);
      title.id=row.panel.id+(link===shortcut?'-scan':'')+'-title';
      copy.append(title);
      if(help)help.add(link,descriptions[row.id]);
      else {
        const detail=el('span','swb-analysis-purpose',descriptions[row.id]);
        detail.id=row.panel.id+(link===shortcut?'-scan':'')+'-purpose';
        copy.append(detail);link.setAttribute('aria-describedby',detail.id);
      }
      link.replaceChildren(pictogram(el,row.id),copy);
      link.removeAttribute('title');
      link.removeAttribute('aria-pressed');
      link.setAttribute('aria-labelledby',title.id);
    }
    groupLinks(el,section,list,items);
    section.append(list);
  }
  function choose(name,resetScroll=true){
    selected=entries.includes(name)?name:entries[0];
    for(const [id,{control,section}] of tabs){
      const on=selected===id;
      control.setAttribute('aria-pressed',String(on));
      section.classList.toggle('is-selected-section',on);
    }
    if(resetScroll){offset=0;inspector.scrollTop=0;}
  }
  nav.addEventListener('keydown',event=>{
    const pos=entries.indexOf(event.target.dataset.section);
    if(pos<0 || event.altKey || event.metaKey || event.ctrlKey || event.isComposing)return;
    const n=entries.length;
    const next={Home:0,End:n-1,ArrowLeft:(pos+n-1)%n,ArrowRight:(pos+1)%n}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    choose(entries[next]);
    tabs.get(selected).control.focus({preventScroll:true});
  });
  function backTarget(id){
    return id==='network' && selected==='motion' ? shortcut : null;
  }
  choose(null,false);
  return {
    describe:id=>descriptions[id]||'',
    enter(section,restoredId){
      if(!section)return;
      if(overview.classList.contains('is-browsing'))offset=inspector.scrollTop;
      // Only honor a saved alternate route if its shortcut exists here.
      // Direct search/reveal still follows the actual panel's category.
      if(!fromMotion && !backTarget(restoredId) && selected!==section.dataset.section){
        choose(section.dataset.section,false);
        offset=0;
      }
    },
    resume(){inspector.scrollTop=offset;},
    backTarget,
    current:()=>selected,
    restore(name){choose(name,false);offset=0;}
  };
}
