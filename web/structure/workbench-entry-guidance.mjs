import {cp2kLabNumber} from '../interface/cp2k-lab-tools.mjs';
// These are shortcuts to mounted tools, not alternate editors or exporters.
// Keep original-frame analyses separate from local edits and pending previews.
// Only foreground a panel or a button. Never dispatch a catalog id as an
// action: even entries such as "export" and "batch" require a second click.
const catalogPanels=Object.freeze({
  recipes:'recipes',water:'waterLayer',preflight:'preflight',surface:'modeling',
  adsorption:'adsorption',interface:'interfaceMatch',defects:'defects',doping:'doping',
  atoms:'atoms','atom-coordination':'selection',symmetry:'symmetry',measure:'measurement',appearance:'appearance',
  recovery:'manageSessions',export:'frame',compare:'compare',displacement:'selection',paths:'paths',events:'events',
  'energy-calculator':'energy',network:'network',rdf:'rdf',hbond:'hydrogen','solvent-shell':'shell',msd:'msd',strain:'environment','per-atom':'lammpsProperties',
  'vasp-input':'vaspButton','cp2k-input':'cp2kBuilderButton','lammps-input':'lammpsButton',batch:'campaignButton',
  multiwfn:'electronic','powder-xrd':'powderXrd',slice:'section',image:'image',movie:'movie'
});
export function catalogPanel(id) {
  if (cp2kLabNumber(id)) return catalogPanels['cp2k-input'];
  return typeof id==='string' && Object.hasOwn(catalogPanels,id) ? catalogPanels[id] : null;
}

export function workbenchEntryPlan({
  frame,format,trajectory,count,draftView,edited,latticeConstraints,lammps,angstrom,
  changed,review,canBatch,canTrack,canMsd
}) {
  if (!frame?.atoms?.length) return {};
  if (review) {
    const pending=['请先应用修改或取消预览，再继续处理当前帧。'];
    return {analysis:pending,edit:pending,export:pending};
  }
  const original=trajectory && !draftView;
  const motion=original && count>=2 && !changed;
  const known=i=>frame.pbcKnown ? frame.pbcKnown[i]===true : !lammps;
  const periodic=frame.cell && [0,1,2].every(i=>known(i) && frame.pbc?.[i]===true);
  const metadata=lammps && (!angstrom || [0,1,2].some(i=>!known(i)));
  const crystal=periodic && angstrom && frame.atoms.length<=2048;
  let analysis,edit,output;
  if (original && changed) {
    analysis=['源轨迹已变化。请重新打开文件后再做跨帧分析。','coordination'];
  } else if (metadata) {
    analysis=['先核对 LAMMPS 长度单位、周期边界和类型映射。','metadata','selection'];
  } else if (motion && canTrack) {
    analysis=['先在画布上选中原子，再设定追踪范围。跨帧分析读取原始轨迹。','paths',canMsd?'msd':'events'];
  } else if (motion) {
    analysis=['按帧查看键长和配位变化。跨帧分析读取原始轨迹。','events',canMsd?'msd':'coordination'];
  } else if (original) {
    analysis=['目前只有一帧，可先选中中心原子查看近邻。','coordination','selection'];
  } else if (crystal) {
    analysis=['先选中原子查看近邻，或用当前三维周期晶胞模拟衍射峰。','coordination','powder-xrd'];
  } else {
    analysis=['在画布选中中心原子查看近邻，或到原子表按条件选择原子。','coordination','selection'];
  }
  if (original) {
    edit=['原始轨迹只读。先点「复制当前帧」，再选择原子调整坐标。'];
  } else if (metadata) {
    edit=['请先核对 LAMMPS 映射。修改补充信息可能需要重建副本。','metadata'];
  } else if (!frame.cell) {
    edit=['当前没有晶胞。可直接编辑笛卡尔坐标，或先添加晶胞再用分数坐标。','edit-cell'];
  } else if (latticeConstraints) {
    edit=['在副本中修改坐标；固定方向始终沿晶格轴 a/b/c，不随坐标显示切换。','constraints','edit-cell'];
  } else {
    edit=['选中原子并预览坐标修改。移动约束沿笛卡尔 X/Y/Z 方向。','constraints','edit-cell'];
  }
  if (motion && canBatch) {
    output=['此处只保存当前原始帧。要保存多帧，请按范围批量导出。','preflight','batch'];
  } else if (trajectory && draftView) {
    output=[canBatch?'此处保存编辑副本。批量导出只读取原始轨迹。':'此处只保存当前编辑副本。','preflight'];
  } else if (original) {
    output=['此处只保存当前原始帧，不包含编辑副本。','preflight'];
  } else if (!frame.cell) {
    output=['无晶胞可选 XYZ。要导出 POSCAR，请先在副本中添加晶胞。','preflight','edit-cell'];
  } else if (format==='cp2k-input') {
    output=['CP2K 结构片段不是完整输入文件。导出前请核对晶胞、坐标和约束。','preflight'];
  } else if (edited) {
    output=['当前导出的是修改后的副本。先核对格式、晶胞和原子间距。','preflight'];
  } else {
    output=['先选择目标格式，再检查晶胞、原子间距和格式限制。','preflight'];
  }
  return {analysis,edit,export:output};
}

const labels={
  coordination:'配位分析',selection:'按条件选择原子',metadata:'LAMMPS 补充信息',
  paths:'原子迁移轨迹线',msd:'MSD 与扩散系数',events:'轨迹事件','powder-xrd':'粉末 XRD',
  constraints:'原子约束','edit-cell':'修改晶胞',preflight:'导出前体检',batch:'批量导出'
};

export function mountWorkbenchEntries({el,button,help,overview,atomCard,exportCard,context,panels,reveal}) {
  const entries={};
  for (const key of ['analysis','edit','export']) {
    const box=el('div','swb-hint swb-entry-guide'+(key==='analysis'?' swb-analysis-note':''));
    box.dataset.entryGuide=key;
    box.tabIndex=-1;
    const message=el('p','swb-hint'), links=el('div','swb-toolbar');
    box.append(message,links);
    if (key==='analysis') overview.append(box);
    else (key==='edit'?atomCard:exportCard).lastElementChild.prepend(box);
    const anchor=(key==='analysis'?overview:key==='edit'?atomCard:exportCard).firstElementChild;
    const original=help?.description(anchor);
    const entry=entries[key]={box,message,links,tipText:''};
    help?.add(anchor,()=>[original,entry.tipText].filter(Boolean).join(' '));
  }
  function update() {
    const state=context(), plan=workbenchEntryPlan(state);
    for (const [key,entry] of Object.entries(entries)) {
      const {box,message,links}=entry;
      const [text,...ids]=plan[key] ?? [];
      const targets=ids.filter(id=>panels[id] && !panels[id].hidden);
      const keepVisible=!help||state.review||state.changed||(key==='edit'&&state.trajectory&&!state.draftView);
      const signature=[text,keepVisible,...targets].join('|');
      if (entry.signature!==signature) {
        const focus=box.ownerDocument?.activeElement;
        const previous=focus && links.contains(focus) ? focus.dataset.entryTool : null;
        entry.signature=signature;
        box.hidden=!text||(!keepVisible&&!targets.length);
        entry.tipText=keepVisible?'':text??'';
        message.hidden=!keepVisible;
        message.textContent=keepVisible?text??'':'';
        links.hidden=!targets.length;
        links.replaceChildren(...targets.map(id=>{
          const panel=panels[id];
          const link=button(labels[id],()=>{
            // A frame or draft can change between rendering and activation.
            const now=context();
            if (now.loading || panel.hidden || !panel.isConnected || !box.contains(link) ||
                !workbenchEntryPlan(now)[key]?.slice(1).includes(id)) return;
            reveal(panel);
            // Analysis navigation already focuses the back control.
            if (key!=='analysis' || id==='metadata' || id==='selection') panel.firstElementChild?.focus({preventScroll:true});
          });
          link.dataset.entryTool=id;
          link.setAttribute('aria-controls',panel.id);
          return link;
        }));
        // Indexing can finish with a shortcut focused. Preserve its identity,
        // or focus the guide rather than redirecting Enter to a new action.
        if (previous && !box.hidden && !state.loading) {
          const replacement=[...links.children].find(link=>link.dataset.entryTool===previous);
          (replacement ?? box).focus({preventScroll:true});
        }
      }
      for (const link of links.children) link.disabled=Boolean(state.loading);
    }
  }
  return {update};
}
