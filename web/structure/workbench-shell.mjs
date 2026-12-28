// Compact, labelled controls. Icons do not replace button text or accessible names.
const icons={
  view:'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12',
  table:'M3 4H21V20H3ZM3 9H21M3 14H21M10 9V20',
  edit:'M4 16L16 4Q18 2 20 4Q22 6 20 8L8 20L3 21ZM14 6L18 10',
  analysis:'M3 4V20H21M6 15L10 9L14 13L20 5',
  export:'M12 16V3M7 8L12 3L17 8M4 14V20H20V14',
  tasks:'M3 4H21V20H3ZM14 4V20',
  menu:'M4 6H20M4 12H20M4 18H20',
  tray:'M3 4H21V20H3ZM3 10H21M8 7H9M12 7H13',
  search:'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21',
  save:'M4 3H16L21 8V21H3V3ZM7 3V10H16V3M8 21V14H16V21',
  sessions:'M3 6H10L12 8H21V20H3ZM6 3H13L15 5H19',
  close:'M6 6L18 18M6 18L18 6',
  point:'M4 3L20 13L13 14L10 21Z',
  box:'M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16M3 11V13M21 11V13M11 3H13M11 21H13',
  rotate:'M16 5C24 7 24 16 12 16L6 16M10 12L6 16L10 20M6 6C3 7 2 9 3 12M12 4H10',
  move:'M2 12H22M12 2V22M9 5L12 2L15 5M9 19L12 22L15 19M5 9L2 12L5 15M19 9L22 12L19 15',
  fit:'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M8 8H16V16H8Z',
  reset:'M4 10A8 8 0 1 1 5 17M3 4L4 10L10 9',
  undo:'M8 5L3 10L8 15M4 10H14Q21 10 21 19',
  redo:'M16 5L21 10L16 15M20 10H10Q3 10 3 19',
  history:'M3 11A9 9 0 1 1 5 18M2 6L3 11L8 10M12 7V12L16 14',
  camera:'M12 2L21 7V17L12 22L3 17V7ZM3 7L12 12L21 7M12 12V22',
  prev:'M5 5V19M19 5L8 12L19 19Z',next:'M19 5V19M5 5L16 12L5 19Z',
  more:'M3 7H6M11 7H21M3 17H13M18 17H21M6 4H11V10H6ZM13 14H18V20H13Z',
  back:'M5 5L12 12L5 19M13 5L20 12L13 19'
};
export function icon(node,key,title) {
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke="black" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[key]+'"/></svg>';
  node.style.setProperty('--tool-icon','url("data:image/svg+xml,'+encodeURIComponent(svg)+'")');
  node.dataset.icon=key;
  if (title || !node.title) node.title=title || node.getAttribute('aria-label') || node.textContent;
  return node;
}

// +c points out of the screen. Keep the same three sites in both orientations.
function axisExamples(doc) {
  const pair=doc.createElement('div');
  pair.className='swb-axis-examples';
  const en=doc.documentElement.lang.startsWith('en');
  for (const [up,right,turn] of [['+b','+a',0],['−a','+b',90]]) {
    const shape=(tag,attrs,parent)=>{
      const obj=doc.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,value] of Object.entries(attrs))obj.setAttribute(key,value);
      parent.append(obj);
      return obj;
    };
    const svg=shape('svg',{viewBox:'0 0 172 126',role:'img','aria-label':en?
      'From +c, up '+up+', right '+right:'从 +c 看，向上 '+up+'，向右 '+right},pair);
    const sites=shape('g',{transform:'translate(75 70) rotate('+turn+')'},svg);
    shape('rect',{x:-39,y:-28,width:78,height:56,fill:'none',stroke:'currentColor','stroke-opacity':.5,'stroke-dasharray':'4 3'},sites);
    shape('path',{d:'M-25 -16 L22 -15 L23 17',fill:'none',stroke:'currentColor','stroke-opacity':.5,'stroke-width':3},sites);
    for (const [cx,cy,r,fill] of [[-25,-16,7,'var(--rd-value)'],[22,-15,5,'var(--rd-good)'],[23,17,8,'var(--rd-caution)']])
      shape('circle',{cx,cy,r,fill},sites);
    for (const [d,x,y,text,fill] of [['M75 64 V23 m-4 5 4-5 4 5',75,16,up,'var(--rd-good)'],
      ['M81 70 H137 m-5 -4 5 4 -5 4',152,75,right,'var(--rd-value)']]) {
      shape('path',{d,fill:'none',stroke:fill,'stroke-width':2,'stroke-linejoin':'round'},svg);
      shape('text',{x,y,fill,'text-anchor':'middle'},svg).textContent=text;
    }
    shape('circle',{cx:75,cy:70,r:5,stroke:'currentColor',fill:'none','stroke-width':1.5},svg);
    shape('circle',{cx:75,cy:70,r:1.8,fill:'currentColor'},svg);
    shape('text',{x:58,y:turn?64:88,'text-anchor':'middle',fill:'currentColor'},svg).textContent='+c';
  }
  return pair;
}

export function mountWorkbenchShell({el,button,onCaseTimeline,root,heading,intro,frameLabel,headActions,guide,findTools,backToView,
  save,manage,toggleControls,toggleTools,close,openDrawer,closeDrawer,inspectorShell,tabs,view,controls,camera,display,legend,
  history,pickPoint,pickBox,drag,fit,reset,undo,redo,showHistory,zoomIn,zoomOut,renderMode,background,customBackground,
  viewGuide,viewCube,projection,rotationAxis,customAngle,rotate,nav,prev,next,stepForm,ordinalForm,summary,liveNote}) {
  const doc=root.ownerDocument;
  const guideMenu=guide.querySelector('.swb-feature-guide'),search=guideMenu.querySelector('input');
  const guideBody=el('div','swb-search-body');
  guideBody.append(...Array.from(guideMenu.children).slice(1));
  guideMenu.append(guideBody);
  const searchTrigger=guideMenu.firstElementChild;
  icon(searchTrigger,'search','查看全部功能');
  searchTrigger.setAttribute('aria-keyshortcuts','Control+k Meta+k');
  headActions.prepend(guide);
  heading.append(headActions);
  intro.querySelector('h2').title=intro.querySelector('.swb-path')?.textContent || intro.querySelector('h2').textContent;
  intro.append(frameLabel);
  for (const [node,key] of [[save,'save'],[manage,'sessions'],[toggleControls,'tray'],[toggleTools,'tasks'],[close,'close'],
      [findTools,'menu'],[backToView,'back'],[pickPoint,'point'],[pickBox,'box'],[drag,'rotate'],[fit,'fit'],[reset,'reset'],
      [undo,'undo'],[redo,'redo'],[showHistory,'history'],[prev,'prev'],[next,'next']]) icon(node,key);
  [...tabs.tablist.children].forEach((tab,i)=>icon(tab,['view','table','edit','analysis','export'][i]));
  const compact=el('div','swb-zoom');
  compact.append(zoomOut,zoomIn);
  drag.after(compact);
  zoomIn.title='放大';zoomOut.title='缩小';
  const popovers=[];
  function closeAll(except=null) {
    if (except!==guideMenu) guideMenu.open=false;
    for (const {trigger,panel} of popovers) if (except!==panel) {
      if(panel.classList.contains('swb-view-menu')&&panel.classList.contains('is-open'))viewGuide.reset();
      trigger.setAttribute('aria-expanded','false');panel.classList.remove('is-open');
    }
  }
  function popover(label,key,tag,...elements) {
    const panel=el('div','swb-flyout swb-'+tag+'-menu');
    panel.append(...elements);
    const trigger=icon(button(label,()=>{
      const show=!panel.classList.contains('is-open');
      closeAll();
      if (show) {panel.classList.add('is-open');trigger.setAttribute('aria-expanded','true');}
    },'swb-'+tag+'-toggle'),key);
    trigger.setAttribute('aria-expanded','false');
    panel.setAttribute('role','group');panel.setAttribute('aria-label',label);
    popovers.push({trigger,panel});
    return [trigger,panel];
  }
  // All camera operations keep one real form control each. The same fields
  // move into popovers at compact sizes without copying values or listeners.
  const label=node=>node.closest('.swb-field');
  const turns=el('details','swb-axis-turn');
  turns.append(el('summary','','绕轴旋转'),label(rotationAxis),label(customAngle),rotate);
  const [viewToggle,viewMenu]=popover('视角','camera','view',viewGuide.node,label(projection),turns);
  viewToggle.title='定向观察';
  viewToggle.addEventListener('click',()=>{if(viewMenu.classList.contains('is-open'))viewGuide.sync(true);});
  const headingRow=el('div','rd-reading-actions swb-orient-head');
  const headingText=viewGuide.node.querySelector('strong');
  const local=message=>()=>doc.defaultView.rdtLocale?.text(message)??message;
  const axisGuide=doc.defaultView.rdtReading.details('方向说明',['观察方向与画面朝上','View direction and screen up'],[
    {label:['从 +c 看，哪边朝上？','Looking from +c, which way is up?'],tone:'value',
      text:['你在 +c 一侧，视线朝 −c。以右手正交晶胞为例，换一条朝上的轴，画面就会绕视线旋转。原子坐标不变。',
        'You are on the +c side looking toward −c. In this right-handed orthogonal cell, changing the up axis rotates the view. Atom coordinates stay fixed.'],
      figure:()=>axisExamples(doc)},
    {label:['结构 X 和晶胞 a','Model X and cell a'],
      text:local('结构 X 沿模型的笛卡尔 X 轴。晶胞 a 沿第一条晶格矢量，在斜晶胞里可能与结构 X 不同向。')},
    {label:['屏幕 X、Y、Z','Screen X, Y and Z'],
      text:local('屏幕 X 始终向右，Y 向上，Z 指向你。旋转视图后，结构轴和晶胞轴在屏幕上的方向会变。')},
    {label:['斜晶胞与晶面法向','Tilted cells and plane normals'],
      text:['朝上方向取所选轴在屏幕上的投影，不能与视线平行。想正对 b、c 构成的晶面，请选法向 a*，它可能与 a 不同向。',
        'Screen up is the projection of the chosen axis. It cannot be parallel to the line of sight. To face the plane spanned by b and c, choose its normal a*. This can differ from a.']}
  ]);
  axisGuide.classList.add('swb-axis-guide');
  headingText.replaceWith(headingRow);
  headingRow.append(headingText,axisGuide);
  const quickMode=label(renderMode),quickBackground=label(background);
  quickMode.classList.add('swb-mode-select');quickBackground.classList.add('swb-bg-select');
  for (const node of [quickMode,quickBackground]) node.title=node.firstElementChild.textContent;
  display.replaceChildren(quickMode,quickBackground,customBackground,viewToggle,viewMenu);
  const [moreToggle,moreMenu]=popover('更多工具','more','extra',compact,reset,showHistory);
  if(onCaseTimeline)moreMenu.append(button('算例时间线',onCaseTimeline));
  camera.append(moreToggle,moreMenu);
  controls.replaceChildren(camera,display,legend,viewCube);
  const [frameToggle,frameMenu]=popover('帧工具','more','seek',ordinalForm,stepForm,summary);
  nav.append(frameToggle,frameMenu);
  if (nav.hidden) heading.after(summary);
  const pin=el('div','swb-toolbar-divider');
  history.before(pin);
  guideMenu.addEventListener('toggle',()=>{
    if (!guideMenu.open) return;
    closeAll(guideMenu);
    search.focus({preventScroll:true});search.select();
  });
  guideBody.addEventListener('click',e=>{if (e.target.closest('button')) guideMenu.open=false;});
  search.addEventListener('keydown',e=>{if (e.key==='Enter' && e.defaultPrevented) guideMenu.open=false;});
  const outside=e=>{
    if(e.target.closest?.('.rd-reading-dialog,.rd-reading-tip'))return;
    const panel=popovers.find(p=>p.trigger.contains(e.target) || p.panel.contains(e.target));
    if (!panel && !guideMenu.contains(e.target)) closeAll();
  };
  const keydown=e=>{
    if (!root.isConnected || doc.querySelector('dialog[open]') || e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase()==='k') {
      e.preventDefault();closeAll(guideMenu);guideMenu.open=true;search.focus({preventScroll:true});return;
    }
    if (e.key!=='Escape' || e.defaultPrevented) return;
    const active=guideMenu.open ? searchTrigger : popovers.find(p=>p.panel.classList.contains('is-open'))?.trigger;
    if (active) {e.preventDefault();closeAll();active.focus({preventScroll:true});}
    else if (root.classList.contains('swb-drawer-open')) {e.preventDefault();closeDrawer();}
  };
  doc.addEventListener('pointerdown',outside,true);
  doc.addEventListener('keydown',keydown);
  showHistory.addEventListener('click',()=>{closeAll();openDrawer();});
  findTools.addEventListener('click',closeAll);
  const update=()=>{
    const narrow=findTools.getClientRects().length>0;
    if (!narrow) root.classList.remove('swb-drawer-open');
    // display:none on an ancestor also hides modal dialogs in the top layer.
    // Preserve their active tool when a wide window moves to a smaller screen.
    else if(inspectorShell.querySelector('dialog:modal')) root.classList.add('swb-drawer-open');
    const opened=narrow && root.classList.contains('swb-drawer-open') && !inspectorShell.hidden;
    findTools.setAttribute('aria-expanded',String(opened));
    view.inert=opened;
  };
  const watcher=new doc.defaultView.ResizeObserver(update);
  watcher.observe(root);
  return {update,dispose(){
    watcher.disconnect();
    doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',keydown);
  }};
}
