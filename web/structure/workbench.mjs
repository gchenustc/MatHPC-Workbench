import {cp2kLabNumber} from '../interface/cp2k-lab-tools.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {mountIllustrations} from './illustration-tools.mjs';
import {restrictLayer} from './visual/section.mjs';
import {exportStructure, exportWorkbenchStructure, canWriteLammps} from './index.mjs';
import {xyzOccupancyWarning} from './site-occupancy.mjs';
import {structureNotice} from './structure-notices.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {mountLammpsSettings, applyLammpsSettings, isLammpsMetadataWarning} from './lammps-settings.mjs';
import {collectSparseBonds,bondImagePlacement, imageAtomShown, mountViewport, PRIMARY_IMAGE} from './visual/viewport.mjs';
import {coordinateTransform, crystalLayer, knownPeriodicAxes, MAX_DISPLAY_OFFSET, mirrorAtomSample, moveAtom, periodicBoundaryImages, remapRemovedAtoms, resizeSupercell,
  periodicDisplayRegion, SINGLE_CELL_RANGE, transformCell, validatePeriodicRange, wrapPeriodic} from './geometry-edit.mjs';
import {measurement,mountMeasurementPins} from './pinned-measurements.mjs';
import {measureLocalPlane} from './local-plane.mjs';
import {sub, isAngstrom, findBonds, pairKey, pairCutoff, imagePosition, measurementPoints, ATOM_BOND_LIMIT, MAX_BONDS} from './visual/bonds.mjs';
import {mountSpectraLink} from './spectra-link.mjs';
import {findNeighbors, coordinationPolyhedron, POLYHEDRON_LIMIT} from './visual/coordination.mjs';
import {displayRadius, elementStyle, constraintState, matchingAtoms, editConstraints, CONSTRAINTS, hasFixedAxis, FIXED_OUTLINE_COLOR} from './visual/elements.mjs';
import {DEFAULT_DECIMALS, MAX_DECIMALS} from './precision.mjs';
import {mountMsdPanel} from './msd-panel.mjs';
import {mountLammpsPropertyPanel} from './lammps-property-panel.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {mountTaskDeck} from './task-deck.mjs';
import {icon,mountWorkbenchShell} from './workbench-shell.mjs';
import {mountViewCube,mountOrientationGuide} from './visual/view-cube.mjs';
import {lightingFor,loadSurface,mountSurfaceEditor,surfaceDefaults} from './surface-editor.mjs';
import {mountContextHelp} from './context-help.mjs';
import {mountRdfPanel} from './rdf-panel.mjs';
import {mountHydrogenBonds} from './hydrogen-bond-view.mjs';
import {fixedLayer,FIXED_LAYER_COLOR,FIXED_LIQUID_COLOR} from './visual/fixed-layer.mjs';
import {mountMultiwfnResults} from './multiwfn-view.mjs';
import {mountEnvironment} from './local-environment-panel.mjs';
import {mountNetwork} from './network-panel.mjs';
import {mountComparison} from './comparison.mjs';
import {mountSymmetryPanel} from './symmetry-panel.mjs';
import {batchStem} from './batch.mjs';
import {openDraftStore,sourceFrameHash} from './recovery.mjs';
import {openBatchJournal,remainingBatchEntries} from './batch-journal.mjs';
import {frameReceipt,sameReceipt,sameBatchDirectory,auditLocalBatch,checkBatchSource,assertRepairJournal,
    captureBatchSource,verifyBatchSource,batchResumeIssue,
    auditReport,auditFolderError,auditSourceError,outputChanged} from './batch-audit.mjs';
import {mountWorkbenchEntries,catalogPanel} from './workbench-entry-guidance.mjs';
import {mountWorkbenchGuide,revealWorkbenchPanel} from './workbench-guide.mjs';
import {listStructureJobs,jobEvent,jobPrefix,jobStateLabel} from './task-ledger.mjs';
import {mountSelectionPanel} from './selection-panel.mjs';
import {mountVacuumCompression} from './visual/vacuum-compression-panel.mjs';
import {atomOrderWithRemoved,mountAtomRows,recordRemovedAtoms,removedAfterCompositionChange,restoreRemovedAtoms} from './atom-table.mjs';
import {readScenePicks,saveScenePicks} from './selection-session.mjs';
import {mountTrajectoryPanel} from './trajectory-panel.mjs';
import {mountTrajectoryEvents} from './trajectory-events-view.mjs';
import {mountSolventShell} from './solvent-shell-view.mjs';
import {mountSurfacePanel} from './surface-panel.mjs';
import {mountAdsorptionPanel} from './adsorption-panel.mjs';
import {mountInterfaceMatch} from './interface-match-panel.mjs';
import {mountDefectEnumeration} from './defect-enumeration-panel.mjs';
import {mountModelRecipesPanel} from './model-recipes-panel.mjs';
import {mountWaterLayerPanel} from './water-layer-panel.mjs';
import {mountRigidMotionPanel} from './rigid-motion-panel.mjs';
import {mountOperationPreflight} from './operation-preflight.mjs';
import {mountStructurePreflight} from './structure-preflight-panel.mjs';
import {mountPowderXrd} from './powder-xrd-panel.mjs';
import {mountDopingPanel} from './doping-panel.mjs';
import {editSiteElement} from './doping.mjs';
import {describeEdit, editHistoryText} from './edit-history.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {mountOpacityEditor,readOpacityOverrides} from './opacity-controls.mjs';
import {mountElementColor} from './element-color.mjs';
import {mountStylePresets,styleFamily,atomLayoutKey,styleCutoffUnits,readStyleCutoffs} from './style-presets.mjs';
import {createPeriodicVisibility,remapPeriodicOverrides,remapPrimaryAppearance,visibilityAtomKey} from './periodic-visibility.mjs';

const AXES = ['X', 'Y', 'Z'];
const CELL_AXES = ['a', 'b', 'c'];
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const ATOMS_PER_PAGE = 40;
const validColor = value => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);
const validSize = value => Number.isFinite(value) && value >= .1 && value <= 5;
const bondMaterials = [['cylinder','圆柱'],['solid','实线'],['dash','虚线']];
const liquidStyles=[
  ['water','蓝绿水体',FIXED_LIQUID_COLOR,FIXED_LAYER_COLOR],
  ['ice','冰蓝凝胶','#70aee9','#93d5ff'],
  ['amber','琥珀树脂','#c58635','#ffce70'],
  ['violet','淡紫凝胶','#9a70cf','#d1a6ff']
];
const LAYOUT_NAMES = new Map([['orthogonal','正交'], ['restricted-triclinic','受限三斜'], ['general-triclinic','一般三斜'],
  ['shared','共享晶胞'], ['per-frame','逐帧晶胞'], ['missing-header','缺失头部，使用参考晶胞']]);
const fmt = n => Number.isFinite(n) ? Number(n.toPrecision(6)).toString() : '未定义';
const stepLabel = frame => frame?.step != null ? String(frame.step) : '';
const warningText = items => (Array.isArray(items) ? items : []).map(item => String(item?.message ?? item));
const errorText = error => String(error?.message || error);
const unitsLabel = frame => {
  if (typeof frame?.units !== 'string' || !frame.units) return '单位未注明';
  if (frame.units === 'native') return '原始长度单位';
  return /^(?:a|å|angstroms?)$/i.test(frame.units) ? 'Å' : frame.units;
};

export function mountWorkbench(container, {path, source, offline=false, sessionKey, initialDraft=false, onClose, onCaseTimeline, onCampaign, onDensity, onExport, onRestoreStructure, onInspectStructure, onExportImage, onExportMsd, onExportAnalysis, onExportBatch, onExportDoping, onExportAdsorption, onExportDefects, onExportRecipes, onExportWaterReport, onNebBuilder, onVaspThermal, onVaspLink, onLammpsFrameLinked, onLammpsLink, hasLammpsLink, onDumpMap, onChart, initialFocus, cp2k, multiwfn}) {
  const doc = container.ownerDocument, win = doc.defaultView;
  const storageKey = sessionKey && 'rdt.structure.session.v1:'+sessionKey;
  let pendingSession = null;
  const namedKey = storageKey && storageKey.replace('.v1:','.named.v2:');
  const drafts = storageKey && openDraftStore(win);
  const batchJournal = storageKey && openBatchJournal(win);
  let draftSave = Promise.resolve();
  let sessionWriting=false;
  const recoveryHashes = new WeakMap();
  const fieldLabels=new WeakMap();
  function el(tag, cls = '', text = '') {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function button(text, action, cls = '') {
    const node = el('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function field(label, input, description) {
    fieldLabels.set(input,label);
    const wrapper = el('label', 'swb-field');
    const caption = el('span','',label);
    wrapper.append(caption,input);
    if (description) help.add(caption,description);
    return wrapper;
  }
  function commitNumber(control, apply) {
    control.step = 'any';
    let error = '';
    const clearError = () => {
      control.removeAttribute('aria-invalid');
      if (error && statusMessage === error) message();
      error = '';
    };
    const commit = () => {
      const value = control.valueAsNumber;
      if (Number.isFinite(value) && control.validity.valid) {
        clearError();
        apply(value);
      } else {
        const label = control.labels?.[0]?.firstElementChild?.textContent || '此设置';
        error = `${label} 请输入 ${control.min} 至 ${control.max} 之间的数值。`;
        control.setAttribute('aria-invalid','true');
        message(error,true);
      }
    };
    control.addEventListener('input',clearError);
    control.addEventListener('change',commit);
    control.addEventListener('keydown',event => {
      if (event.key === 'Enter') {event.preventDefault(); commit();}
    });
    return value => {control.value = String(value); clearError();};
  }
  function input(type, options = {}) {
    return Object.assign(el('input'), {type, ...options});
  }
  function choices(entries) {
    const node = el('select');
    for (const [value, label] of entries) {
      const choice = el('option', '', label); choice.value = value; node.append(choice);
    }
    return node;
  }
  function submitButton(text,cls='') {
    return Object.assign(el('button',cls,text),{type:'submit'});
  }
  function onSubmit(form, action) {
    form.addEventListener('submit', event => { event.preventDefault(); action(); });
    form.addEventListener('keydown',event=>{
      if (event.key!=='Enter' || event.isComposing || event.defaultPrevented ||
          !event.target.matches('input[type=text], input[type=number], input[type=search]')) return;
      const submit=form.querySelector('button[type=submit]');
      if (!submit || submit.matches(':disabled')) return;
      event.preventDefault();
      form.requestSubmit(submit);
    });
  }
  function section(title) {
    const box = el('section', 'swb-panel'); box.append(el('h3', '', title)); return box;
  }
  function toolGroup(title, open, ...children) {
    const group = el('details', 'swb-tool-group');
    group.open = open;
    const body = el('div', 'swb-tool-body');
    body.append(...children);
    group.append(el('summary', '', title), body);
    return group;
  }
  function toolCard(title, children, open = false) {
    const card = el('details','swb-tool-card');
    card.open = open;
    const body = el('div','swb-tool-card-body');
    body.append(...children);
    card.append(el('summary','',title),body);
    return card;
  }
  function numberVector(labels) {
    const row = el('div', 'swb-vector');
    const values = labels.map(label => {
      const node = input('number', {step:'any', required:true});
      row.append(field(label, node)); return node;
    });
    return {row, values};
  }
  function readVector(values) { return values.map(value => value.valueAsNumber); }
  function writeVector(values, vector) { values.forEach((node, i) => { node.value = vector[i]; }); }
  const previousWarnings=new WeakMap();
  function showWarnings(list, messages) {
    const prev=previousWarnings.get(list);
    if(prev && prev.length===messages.length && prev.every((s,i)=>s===messages[i]))return;
    previousWarnings.set(list,messages.slice());
    list.replaceChildren(...messages.map(message=>{
      const {title,detail}=structureNotice(message);
      if(!detail)return el('li','',title);
      const li=el('li'),details=el('details','swb-notice-info');
      const original=el('div','',detail);
      original.setAttribute('translate','no');
      details.append(el('summary','',title),original);
      li.append(details);
      return li;
    }));
    list.hidden = !messages.length;
  }

  let count = Number.isSafeInteger(source.count) && source.count > 0 ? source.count : 0;
  let indexing = Boolean(source.indexing), sourceFileChanged = false;
  const isTrajectory = Boolean(source.trajectory) || count > 1;
  let ordinal = 0, sourceFrame = null, draft = null, draftView = false;
  let selected = -1, marks = [], mode = 0, selectedBond = null;
  const sourceIsLammps = Boolean(source.lammps) || /^lammps-/.test(source.format);
  const lammpsMetadataKey = sourceIsLammps && storageKey && 'mathpc.lammps.metadata.v1:'+storageKey;
  let savedLammpsSettings;
  try {
    const saved=lammpsMetadataKey && JSON.parse(win.localStorage.getItem(lammpsMetadataKey));
    if(source.fingerprint && saved?.fingerprint===source.fingerprint && saved.dumpMappingKey===source.dumpMappingKey && saved.settings?.typeMap){
      applyLammpsSettings({atoms:[]},saved.settings);
      savedLammpsSettings=saved.settings;
    }
  } catch {}
  let lammpsSettings = {lengthUnit:'file', pbc:[null, null, null], typeMap:{}, ...savedLammpsSettings, companion:source.lammpsContext}, rawFrame = null;
  const isVasp = ['poscar', 'contcar', 'xdatcar'].includes(source.format);
  const latticeConstraints=isVasp || source.constraintBasis==='lattice';
  const maskAxes = latticeConstraints ? CELL_AXES : AXES;
  const maskHint = latticeConstraints ? '约束沿分数坐标轴 a/b/c；切换坐标显示不会改变约束。'
    : '移动约束使用笛卡尔 X/Y/Z；不同格式不一定支持保存。未记录不等于显式设为可移动。';
  const cutoffByUnits = {angstrom:new Map(), native:new Map()};
  const uniformCutoff = {angstrom:0, native:0};
  const unitKey = () => isAngstrom(active()) ? 'angstrom' : 'native';
  const cutoffs = () => cutoffByUnits[isAngstrom(active()) ? 'angstrom' : 'native'];
  let bondCache = {}, visibilityCache = {};
  let frameRequest = 0, playRequest = null, loading = false, timer = null, playing = false, disposed = false, hasFit = false;
  let scrubTimer = null, scrubTarget = null, scrubRead = null;
  let exportReview = null, exporting = false, editReview = null;
  let exportingImage = false, canvasUnavailable = false;
  const defaultCellStyle = {visible:true,color:'',line:'auto',mirrorColor:'',mirrorLine:'dash',divisions:true,width:1,opacity:1};
  const cellLineStyles=[['solid','实线'],['dash','虚线'],['dot','点线']];
  const defaultAppearance = () => ({...surfaceDefaults(),size:1,atomOpacity:1,background:'default',custom:'#243348',styles:new Map(),cell:{...defaultCellStyle},
    wrap:false,
    fixedRing:{color:FIXED_OUTLINE_COLOR,width:1.5},
    fixedLayer:{enabled:false,axis:'auto',includePartial:false,includeBonds:false,liquidColor:FIXED_LIQUID_COLOR,atomTint:FIXED_LAYER_COLOR},
    bond:{material:'cylinder',width:1,opacity:1,scheme:'element',color:'#8ea5c0'}});
  const appearance = defaultAppearance();
  let atomOpacities=new Map(),bondOpacities=new Map();
  const wrappedFrames = new WeakMap();
  function loadAppearance(saved) {
    if (validSize(saved?.size)) appearance.size = saved.size;
    if (['default','black','white','custom'].includes(saved?.background)) appearance.background = saved.background;
    if (validColor(saved?.custom)) appearance.custom = saved.custom;
    const cell = saved?.cell;
    if (typeof cell?.visible === 'boolean') appearance.cell.visible = cell.visible;
    if (validColor(cell?.color) || cell?.color === '') appearance.cell.color = cell.color;
    if (validColor(cell?.mirrorColor) || cell?.mirrorColor === '') appearance.cell.mirrorColor = cell.mirrorColor;
    if (cell?.line==='auto' || cellLineStyles.some(([key])=>key===cell?.line)) appearance.cell.line=cell.line;
    if (cellLineStyles.some(([key])=>key===cell?.mirrorLine)) appearance.cell.mirrorLine=cell.mirrorLine;
    if (typeof cell?.divisions==='boolean') appearance.cell.divisions=cell.divisions;
    if (cell?.width >= .5 && cell.width <= 6 && Number.isFinite(cell.width)) appearance.cell.width = cell.width;
    if (cell?.opacity >= 0 && cell.opacity <= 1 && Number.isFinite(cell.opacity)) appearance.cell.opacity = cell.opacity;
    if (typeof saved?.wrap === 'boolean') appearance.wrap = saved.wrap;
    loadSurface(appearance,saved);
    if (Number.isFinite(saved?.atomOpacity) && saved.atomOpacity>=0 && saved.atomOpacity<=1) appearance.atomOpacity=saved.atomOpacity;
    if (validColor(saved?.fixedRing?.color)) appearance.fixedRing.color=saved.fixedRing.color;
    if (Number.isFinite(saved?.fixedRing?.width) && saved.fixedRing.width>=.5 && saved.fixedRing.width<=8)
      appearance.fixedRing.width=saved.fixedRing.width;
    if (saved?.fixedLayer) {
      const {enabled,axis,includePartial,includeBonds,liquidColor,atomTint}=saved.fixedLayer;
      appearance.fixedLayer={enabled:enabled===true,axis:['a','b','c'].includes(axis) ? axis : 'auto',
        includePartial:includePartial===true,
        liquidColor:validColor(liquidColor) ? liquidColor.toLowerCase() : FIXED_LIQUID_COLOR,
        atomTint:validColor(atomTint) ? atomTint.toLowerCase() : FIXED_LAYER_COLOR,includeBonds:includeBonds===true};
    }
    const bond = saved?.bond;
    if (bondMaterials.some(([key]) => key === bond?.material)) appearance.bond.material = bond.material;
    if (Number.isFinite(bond?.width) && bond.width >= .2 && bond.width <= 4) appearance.bond.width = bond.width;
    if (Number.isFinite(bond?.opacity) && bond.opacity >= 0 && bond.opacity <= 1) appearance.bond.opacity = bond.opacity;
    if (['element','uniform'].includes(bond?.scheme)) appearance.bond.scheme = bond.scheme;
    if (validColor(bond?.color)) appearance.bond.color = bond.color;
    if (!Array.isArray(saved?.styles)) return;
    appearance.styles.clear();
    for (const entry of saved.styles.slice(0, 400)) {
      if (!Array.isArray(entry)) continue;
      const [element, style] = entry;
      if ((typeof element === 'string' || element === null) && validColor(style?.color) && validSize(style?.size)) appearance.styles.set(element, style);
    }
  }
  let atomBasis = 'cartesian', atomTransform = null, displayedPosition = null;
  const checkedAtoms=new Set(), checkedMirrors=new Map(), checkedBonds=new Map();
  const restorationAtoms=new Set();
  let revealAtomGroup=false, atomPickScope=null, atomScopeCache={};
  let coordination = null, coordinationUnits = null, neighborPage = 0, pickedNeighbor = -1;
  let planeState = null, planeUnits = null, layerFilterCache = {};
  const hiddenAtoms = new Set(), hiddenPrimaryBonds = new Set();
  const sourceHistory={undo:[],redo:[],start:0};
  let lastDisplay;
  const stepCache = new Map();
  const active = () => draftView ? draft?.frame : sourceFrame;
  const editable = () => draftView && Boolean(draft) && !loading;
  function wrapForDisplay(frame) {
    if (!appearance.wrap || !frame?.cell || !knownPeriodicAxes(frame).some(Boolean)) return {frame,moved:0};
    if (!wrappedFrames.has(frame)) {
      try {wrappedFrames.set(frame,wrapPeriodic(frame));}
      catch (error) {wrappedFrames.set(frame,{frame,moved:0,error:errorText(error)});}
    }
    return wrappedFrames.get(frame);
  }
  const displayedFrame = () => wrapForDisplay(active()).frame;

  const root = el('section', 'swb');
  let shellUI;
  const help = mountContextHelp(root);
  root.setAttribute('aria-label', '结构工作台');
  const heading = el('header', 'swb-header');
  const intro = el('div', 'swb-heading');
  const filename = path?.split(/[\\/]/).at(-1);
  intro.append(el('h2', '', String(filename || source.title || '原子结构')));
  if (path) {
    const filePath=el('div','swb-path',String(path));
    filePath.title=String(path);
    intro.append(filePath);
  }
  const close = button('关闭工作台', async () => {
    close.disabled = true;
    try {
      await draftSave;
      if (disposed) return;
      // Ask the owner first: a generated structure may have no saved copy.
      // The host normally unmounts on success; standalone callers may not.
      const accepted = await onClose?.();
      if (accepted !== false && !disposed) dispose();
    } finally {
      if (!disposed) close.disabled = false;
    }
  });
  close.dataset.action='close-workbench';
  const saveSessionButton = button('保存会话',()=>void saveSession(false));
  saveSessionButton.hidden = !storageKey;
  const manageSessions = button('会话管理',openSessions);
  manageSessions.hidden = !storageKey;
  const headActions=el('div','swb-header-actions');
  function revealAtomTable() {
    revealInspector(atomTable);
    inspectorTabs.tablist.querySelector('[aria-selected=true]')?.focus();
  }
  const compactCanvasTools=win.matchMedia('(max-height: 370px)');
  let canvasToolsCollapsed;
  const canvasToolsClosed=()=>canvasToolsCollapsed ?? compactCanvasTools.matches;
  const toggleCanvasTools=button('收起画布工具',()=>setCanvasToolsCollapsed(!canvasToolsClosed()));
  const toggleTools=button('收起工具',()=>showInspector(inspectorShell.hidden),'swb-toggle-inspector');
  toggleTools.setAttribute('aria-expanded','true');
  headActions.append(saveSessionButton,manageSessions,toggleCanvasTools,toggleTools,close);
  heading.append(intro,headActions);

  const nav = el('div', 'swb-toolbar swb-frames swb-timeline');
  const prev = button('上一帧', () => jump(ordinal - 1));
  const play = button('播放', togglePlayback);
  const next = button('下一帧', () => jump(ordinal + 1));
  const ordinalForm = el('form', 'swb-inline');
  const ordinalInput = input('number', {min:1, max:count || 1, step:1, required:true, value:'1'});
  const go = submitButton('跳转');
  onSubmit(ordinalForm, () => jump(ordinalInput.valueAsNumber - 1));
  ordinalForm.append(field('帧序号（从 1 开始）', ordinalInput), go);
  const slider = input('range', {min:1, max:count || 1, step:1, value:'1'});
  slider.setAttribute('aria-label', '轨迹帧序号');
  slider.addEventListener('input', () => queueScrub(false));
  slider.addEventListener('change', () => queueScrub(true));
  const stepForm = el('form', 'swb-inline');
  const stepInput = input('text', {required:true, maxLength:128});
  const seek = submitButton('查找');
  stepForm.append(field('原始步号', stepInput), seek);
  onSubmit(stepForm, () => seekStep(stepInput.value.trim()));
  nav.append(prev, play, next, ordinalForm, slider, stepForm);
  const indexStatus = el('span', 'swb-hint swb-index-status');
  indexStatus.setAttribute('role', 'status');
  indexStatus.hidden = true;
  const readTools=el('div','swb-toolbar swb-read-tools');
  const partialNotice=el('span','swb-hint rd-caution','仅含已索引帧，非全量');
  const indexCancel=button('取消索引',()=>void changeIndex(true),'swb-index-cancel');
  const indexRetry=button('重新索引',()=>void changeIndex(false),'swb-index-retry');
  const frameCancel=button('取消读帧',cancelFrameRead,'swb-frame-cancel');
  const frameRetry=button('重试读帧',retryFrameRead,'swb-frame-retry');
  let readAttempt, indexRetryable=false, indexBusy=false;
  readTools.append(indexStatus,partialNotice,indexCancel,indexRetry,frameCancel,frameRetry);
  readTools.hidden=true;
  nav.hidden = !isTrajectory;

  const summaryBar = el('div', 'swb-toolbar swb-summary');
  const frameLabel = el('div', 'swb-frame-label'); frameLabel.setAttribute('aria-live', 'polite');
  const copy = button('复制当前帧', copyFrame, 'swb-primary');
  const switchView = button('查看原始帧', switchFrameView);
  const undo = button('撤销', () => stepHistory('undo', 'redo'));
  const redo = button('重做', () => stepHistory('redo', 'undo'));
  function stepHistory(from,to) {
    const focused=doc.activeElement;
    restore(from,to);
    // At the end of a stack the clicked button becomes disabled. Keep the
    // opposite shortcut scoped to this workbench, without taking focus from edits.
    if ((focused===undo || focused===redo) && focused.disabled &&
        (doc.activeElement===focused || doc.activeElement===doc.body)) canvas.focus({preventScroll:true});
  }
  const historyPane=el('section','swb-history-pane');historyPane.hidden=true;
  historyPane.setAttribute('aria-label','操作历史');
  const historyList=el('ol','swb-history-list');
  const showHistory=button('操作历史',()=>{
    setHistoryOpen(historyPane.hidden || inspectorShell.hidden);
  });
  showHistory.setAttribute('aria-expanded','false');
  const restoreInitial=button('恢复初始结构',resetInitial);
  const historyHeader=el('header','swb-toolbar');
  const historyTitle=el('h3','','操作历史');
  help.add(historyTitle,'点击任意步骤可定位。恢复初始结构后也可撤销。');
  historyHeader.append(historyTitle,button('返回工具',()=>setHistoryOpen(false)));
  const historyActions=el('div','swb-toolbar');
  historyActions.append(restoreInitial);
  historyPane.append(historyHeader,
    el('p','swb-hint rd-caution','从较早的步骤开始新操作会替换后续历史。'),
    historyList,historyActions);
  undo.setAttribute('aria-keyshortcuts','Control+Z Meta+Z');
  redo.setAttribute('aria-keyshortcuts','Control+Y Control+Shift+Z Meta+Shift+Z');
  help.add(undo,'撤销上一个结构编辑、选择、显示或视角操作。快捷键 Ctrl+Z。');
  help.add(redo,'重做刚撤销的操作。快捷键 Ctrl+Y 或 Ctrl+Shift+Z。');
  const vaspLink=button('查看此帧 VASP 数据',()=>{
    if (sourceFrame && !draftView) onVaspLink?.({ordinal,step:sourceFrame.step,atom:sourceFrame.atoms[selected]?.id});
  });
  vaspLink.hidden=!onVaspLink;
  const lammpsLink=button('查看此帧 LAMMPS 日志',()=>{
    if (!sourceFrame || draftView) return;
    const {step,time,sourceUnits}=sourceFrame;
    void onLammpsLink?.({ordinal,step,time,sourceUnits}).catch(error=>message(errorText(error),true));
  });
  lammpsLink.hidden=true;
  summaryBar.append(frameLabel,vaspLink,lammpsLink);
  if (source.refreshTrajectory) {
    const following=input('checkbox');
    const liveNote=el('span','swb-hint swb-follow-status');
    liveNote.setAttribute('role','status');
    const feedback=({mode,error})=>{
      if (disposed) return;
      if (mode==='replace') {
        following.checked=false;
        source.followTrajectory(false);
        const issue='轨迹源文件已变化，请重新打开轨迹。当前视图和编辑副本已保留。';
        liveNote.textContent=issue;
        checkSourceVersion(issue);
      } else liveNote.textContent=error || ({unchanged:'当前已是最新帧。',append:'轨迹已更新。',busy:'正在索引，稍后可更新。'})[mode] || '';
    };
    const refreshFrames=button('更新轨迹',async()=>{
      refreshFrames.disabled=true;
      liveNote.textContent='正在检查轨迹…';
      try {feedback(await source.refreshTrajectory());}
      catch (error) {feedback({error:error.message});}
      finally {refreshFrames.disabled=false;}
    });
    following.addEventListener('change',()=>{
      liveNote.textContent='';
      source.followTrajectory(following.checked,feedback);
    });
    const liveLabel=field('自动跟随轨迹',following,'定期读取 XDATCAR 新写完的帧，保留当前帧和编辑副本。');
    summaryBar.append(refreshFrames,liveLabel,liveNote);
  }
  const draftTools = el('div', 'swb-toolbar swb-draft-tools');
  draftTools.append(copy, switchView);
  const status = el('div', 'swb-status'); status.setAttribute('role', 'status'); status.hidden = true;
  let statusMessage = '', historyNotice;
  const notices = el('ul', 'swb-warnings'); notices.setAttribute('aria-label', '结构警告');

  const columns = el('div', 'swb-columns');
  const view = el('section', 'swb-view'); view.setAttribute('aria-label', '三维视图');
  const controls = el('div', 'swb-view-controls');
  const cameraControls = el('div', 'swb-toolbar swb-camera-controls');
  const displayControls = el('div', 'swb-toolbar swb-display-controls');
  const renderMode = choices([['ball-stick','球棍'], ['spacefill','空间填充'], ['atoms','仅原子']]);
  const overlays = input('checkbox', {checked:true});
  const bondMic = choices([['mic','最小镜像 (MIC)'], ['direct','直接笛卡尔']]);
  for (const control of [renderMode,bondMic]) control.addEventListener('change',()=>{
    clearBondSelection(); renderVisual();
  });
  overlays.addEventListener('change',()=>renderVisual());
  let dragPan=false;
  const rotatePan=button('拖动：旋转',()=>setDragPan(!dragPan));
  function setDragPan(pan) {
    dragPan=pan;
    rotatePan.setAttribute('aria-pressed',String(pan));
    rotatePan.textContent=pan ? '拖动：平移' : '拖动：旋转';
    icon(rotatePan,pan ? 'move' : 'rotate',rotatePan.textContent);
    viewport.setPanMode(pan);
    updateGestureHint();
  }
  rotatePan.setAttribute('aria-pressed', 'false');
  const cellToggle = input('checkbox', {checked:appearance.cell.visible});
  cellToggle.addEventListener('change', () => {
    appearance.cell.visible = cellToggle.checked;
    viewport.showCell(cellToggle.checked);
    saveAppearance();
  });
  const projection = choices([['perspective','透视'], ['orthographic','正交']]);
  projection.addEventListener('change', () => renderVisual());
  const viewCube=mountViewCube({el,button,choices,input,
    turn:(axis,angle)=>cameraAction(()=>viewport.rotateAboutScreenAxis(axis,angle))
  });
  const viewGuide=mountOrientationGuide({el,field,input,choices,button,
    current:()=>{
      const frame=editReview?.showFrame?editReview.frame:active();
      return {orientation:viewport.camera().orientation,cell:rotationCell(frame),enabled:Boolean(frame)};
    },
    apply:orientation=>cameraAction(()=>viewport.setCamera({...viewport.camera(),orientation}))
  });
  // Numeric values in saved sessions are the original screen-relative axes.
  const rotationAxis=choices([
    ['X','笛卡尔轴 X'],['Y','笛卡尔轴 Y'],['Z','笛卡尔轴 Z'],
    ['a','晶格方向 a'],['b','晶格方向 b'],['c','晶格方向 c'],
    ['0','屏幕水平轴 X'],['1','屏幕竖直轴 Y'],['2','屏幕朝外轴 Z']
  ]);
  function rotationCell(frame) {
    if (!frame?.cell) return;
    try {coordinateTransform(frame.cell);return frame.cell;}
    catch {return;} // Invalid cells must not silently fall back to a Cartesian axis.
  }
  const customAngle=input('number',{step:'any',required:true,placeholder:'例如 5'});
  const customAngleField=field('自定义角度 (°)',customAngle);
  customAngleField.classList.add('swb-custom-angle');
  const rotateFixed=button('旋转视图',()=>{
    const angle=customAngle.valueAsNumber;
    if (!Number.isFinite(angle)) {customAngle.reportValidity();return;}
    const radians=(angle%360)*Math.PI/180,axis=rotationAxis.value;
    if (!radians) return;
    if (['0','1','2'].includes(axis)) {
      cameraAction(()=>viewport.rotateAboutScreenAxis(Number(axis),radians));
      return;
    }
    const vector=AXES.includes(axis) ? AXES.map(name=>Number(axis===name))
      : rotationCell(editReview?.showFrame ? editReview.frame : active())?.[CELL_AXES.indexOf(axis)];
    if (!vector) {message('当前结构没有有效晶胞，请选择结构轴或屏幕轴。',true);return;}
    cameraAction(()=>viewport.rotateAboutStructureAxis(vector,radians));
  });
  customAngle.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.isComposing) {event.preventDefault();rotateFixed.click();}
  });
  const planePanel = el('details', 'swb-bond-settings swb-plane');
  const planeForm = el('form', 'swb-form');
  const planeFields = el('fieldset');
  const planeInputs = el('div', 'swb-toolbar');
  const miller = ['h','k','l'].map((label, i) => {
    const node = input('number', {step:1, required:true, value:i < 2 ? '1' : '0'});
    planeInputs.append(field(label,node,'米勒指数 h、k、l 定义晶面方向。三项不能同时为零。')); return node;
  });
  const planeLevel = input('number', {step:'any', required:true, value:'1'});
  const layerLower = input('number', {step:'any', required:true, value:'0'});
  const layerUpper = input('number', {step:'any', required:true, value:'0'});
  const applyPlane = el('button', 'swb-primary', '计算晶面与晶层');
  applyPlane.type = 'submit';
  const planeHint = el('p', 'swb-hint');
  planeInputs.append(field('晶面位置 t',planeLevel,'在分数坐标中，hu + kv + lw = t。同一组指数可用不同 t 观察平行晶面。'),
    field('法向距离下限',layerLower,'距离以晶面为零点，沿法向一侧为正，另一侧为负。'),
    field('法向距离上限',layerUpper,'选入上下限之间的原子；例如 −0.25 到 0.25 Å 可以选出晶面两侧的薄层。'),applyPlane);
  planeFields.append(planeHint, planeInputs);
  planeForm.append(planeFields);
  onSubmit(planeForm, calculatePlane);
  const planeStatus = el('p', 'swb-measure swb-plane-status');
  planeStatus.setAttribute('role', 'status');
  const planeOptions = el('div', 'swb-toolbar');
  const showPlane = input('checkbox', {checked:true});
  showPlane.addEventListener('change', () => renderVisual());
  const layerMode = choices([['highlight','高亮晶层'], ['only','仅显示晶层'], ['all','显示全部']]);
  layerMode.addEventListener('change', refreshLayerSelection);
  const lookAtPlane = button('沿法向观察', () => {
    if (!activePlane()) return;
    const before=viewport.camera();
    projection.value = 'orthographic';
    renderVisual();
    viewport.lookAlong(planeState.normal);
    rememberDisplay(undefined,before);
  });
  const clearPlane = button('清除晶面与晶层', () => {
    planeState = null; renderPlanePanel(); refreshLayerSelection();
  });
  planeOptions.append(field('显示晶面', showPlane), field('晶层显示', layerMode), lookAtPlane, clearPlane);
  planePanel.append(el('summary', '', '晶面与晶层'), planeForm, planeStatus, planeOptions);
  help.add(planePanel.firstElementChild,'用米勒指数定义晶面，可沿法向观察，并筛选晶面两侧指定厚度内的原子。');
  for (const control of [...miller, planeLevel, layerLower, layerUpper]) control.addEventListener('input', () => {
    if (!planeState) return;
    planeState = null; renderPlanePanel(); refreshLayerSelection();
  });
  const imagePanel = el('details', 'swb-bond-settings swb-periodic');
  let periodicRange=SINGLE_CELL_RANGE, boundary={enabled:false,unit:'fractional',thresholds:[null,null,null]};
  const expansion=()=>draftView ? draft?.expansion : undefined;
  let imageGeometry,tableImageDelta=PRIMARY_IMAGE.delta;
  const imageForm=el('form','swb-periodic-range');
  const imageAxes=el('div','swb-periodic-axes');
  const rangeHeading=el('div','swb-axes-labels');
  rangeHeading.setAttribute('aria-hidden','true');
  rangeHeading.append(el('span','','轴'),el('span','','起点'),el('span','','终点'));
  imageAxes.append(rangeHeading);
  const imageBounds = CELL_AXES.map(axis => {
    const row=el('div','swb-periodic-axis');
    const axisLabel=el('strong','',axis);
    axisLabel.setAttribute('aria-hidden','true');
    row.append(axisLabel);
    const values=['起点','终点'].map((label,i)=>{
      const control=input('number',{min:-MAX_DISPLAY_OFFSET,max:MAX_DISPLAY_OFFSET,step:1,required:true,value:String(i)});
      row.append(field(`${axis} 轴${label}`,control));
      return control;
    });
    imageAxes.append(row);
    return values;
  });
  const imageError=el('p','swb-hint');imageError.setAttribute('role','status');imageError.hidden=true;
  const imageActions=el('div','swb-toolbar');
  imageForm.append(imageAxes,imageActions,imageError);
  function periodicError(node,text='') {node.textContent=text;node.hidden=!text;}
  function updatePeriodicView(label) {
    const picks=pickHistoryState();
    renderVisual();rememberDisplay(undefined,undefined,label,picks);
  }
  function updateExpansion() {
    if (!active()?.cell || loading || editReview) return;
    try {
      const axes=knownPeriodicAxes(expansion()?.base ?? active());
      const ranges=imageBounds.map((row,i)=>axes[i] ? row.map(node=>node.valueAsNumber) : SINGLE_CELL_RANGE[i]);
      validatePeriodicRange(ranges);
      periodicError(imageError);
      if (!editable()) {
        if (JSON.stringify(ranges)===JSON.stringify(SINGLE_CELL_RANGE)) return;
        copyFrame();
        if (!editable()) return;
      }
      const current=active(), prior=expansion();
      if (JSON.stringify(ranges)===JSON.stringify(prior?.bounds ?? SINGLE_CELL_RANGE)) return;
      const result=resizeSupercell(prior?.base ?? current,ranges,prior,current,draft.removed.keys());
      const records=outside.entries();
      const priorDisplay=displayedFrame(),nextDisplay=wrapForDisplay(result.frame).frame;
      const migrated=records.length ? remapPeriodicOverrides(records,priorDisplay,nextDisplay,prior,result.expansion,
        records.some(record=>record.kind==='bond') ? inferBonds(nextDisplay).bonds : []) : null;
      const nextRemoved=remapRemovedAtoms(draft.removed,prior,result);
      const size=ranges.map(([lo,hi])=>hi-lo).join(' × '), label='设定超胞范围 · '+size;
      change(result.frame,result.frame.atoms.findIndex(atom=>atom.id===current.atoms[selected]?.id),[],false,label,
        {expansion:ranges.every(([lo,hi])=>lo===0 && hi===1) ? null : result.expansion,removed:nextRemoved,resetMirrors:true,
          outsideRecords:migrated?.rows,historyAction:{kind:'range',size},
          framing:viewport.captureRelativeView()});
      if (migrated) message(`继承 ${migrated.rows.length} 项晶胞外设置 · ${migrated.inside} 项已进入晶胞内 · ${migrated.unmatched} 项无法对应`);
    } catch (error) {periodicError(imageError,errorText(error));}
  }
  onSubmit(imageForm,updateExpansion);
  for (const row of imageBounds) for (const node of row) {
    node.addEventListener('change',updateExpansion);
    node.addEventListener('keydown',event=>{
      if (event.key==='Enter' && !event.isComposing) {event.preventDefault();updateExpansion();}
    });
  }
  imageForm.addEventListener('input',()=>periodicError(imageError));
  const imageStatus = el('div', 'swb-hint');
  imageStatus.setAttribute('role', 'status');
  const imagePicked=el('div','swb-hint');imagePicked.setAttribute('role','status');
  const outside=createPeriodicVisibility();
  let pickedMirrorAtom=null;
  function selectOutside(record,mirrorAtom=null) {
    outside.select(record);
    pickedMirrorAtom=record ? mirrorAtom : null;
  }
  const outsideMode=choices([['normal','按周期镜像范围显示'],['kept','晶胞外只显示已保留对象']]);
  const mirrorStyle=choices([['dash','虚线轮廓'],['solid','与原胞相同'],['translucent','半透明球']]);
  const showOutside=button('显示周围一圈',showOutsideObjects);
  showOutside.setAttribute('aria-pressed','false');
  imageActions.append(showOutside);
  const edgeForm=el('form','swb-boundary-form');
  const edgeToggle=input('checkbox');
  const edgeMode=choices([['fractional','分数坐标'],['cartesian','笛卡尔距离']]);
  const edgeApply=submitButton('应用边缘阈值');
  const edgeStatus=el('p','swb-hint');edgeStatus.setAttribute('role','status');
  const edgeError=el('p','swb-hint');edgeError.setAttribute('role','status');edgeError.hidden=true;
  const edgeControls=el('div','swb-toolbar');
  const edgeInputs=CELL_AXES.map(axis=>input('number',{min:0,step:'any',placeholder:'默认'}));
  edgeControls.append(field('阈值坐标',edgeMode,'笛卡尔距离按到对应晶胞面的垂直距离计算，单位与当前结构一致。'),
    ...edgeInputs.map((node,i)=>field(`${CELL_AXES[i]} 轴阈值`,node)),edgeApply);
  edgeForm.append(field('补全边缘原子和键',edgeToggle,'开启时，跨周期键自动带出的原子也要符合边缘阈值。留空或填 0 只补全晶胞面上的原子，手动保留的对象仍可显示。'),
    edgeControls,edgeError,edgeStatus);
  edgeToggle.addEventListener('change',()=>{
    boundary={...boundary,enabled:edgeToggle.checked};
    updatePeriodicView('补全边缘原子和键');
  });
  onSubmit(edgeForm,()=>{
    const unit=edgeMode.value, axes=knownPeriodicAxes(displayedFrame());
    const thresholds=edgeInputs.map((node,i)=>axes[i] && node.value ? node.valueAsNumber : null);
    if (thresholds.some(value=>value!==null && (!Number.isFinite(value) || value<0 || unit==='fractional' && value>.5))) {
      periodicError(edgeError,'分数阈值须在 0 到 0.5 之间，笛卡尔距离须为非负数。');return;
    }
    boundary={...boundary,unit,thresholds};
    periodicError(edgeError);
    updatePeriodicView('应用边缘阈值');
  });
  edgeForm.addEventListener('input',()=>periodicError(edgeError));
  function capturePeriodicView() {return {ranges:periodicRange,boundary};}
  function syncPeriodicControls() {
    const ranges=expansion()?.bounds ?? SINGLE_CELL_RANGE;
    imageBounds.forEach((row,i)=>row.forEach((node,j)=>{node.value=String(ranges[i][j]);}));
    edgeToggle.checked=boundary.enabled;
    edgeMode.value=boundary.unit;
    edgeInputs.forEach((node,i)=>{node.value=boundary.thresholds[i] ?? '';});
    periodicError(imageError);periodicError(edgeError);
  }
  function restorePeriodicView(view,legacy,deferred=false) {
    const oldRadii=['imageA','imageB','imageC'].map(key=>Number(legacy?.[key]));
    const legacyRanges=oldRadii.map(n=>Number.isInteger(n) && n>=0 && n<=2 ? [-n,n+1] : [0,1]);
    try {periodicRange=validatePeriodicRange(view?.ranges ?? legacyRanges);}
    catch {periodicRange=SINGLE_CELL_RANGE;}
    const unit=view?.boundary?.unit==='cartesian' ? 'cartesian' : 'fractional';
    boundary={enabled:view?.boundary?.enabled===true,unit,thresholds:CELL_AXES.map((_,i)=>{
      const value=view?.boundary?.thresholds?.[i];
      return Number.isFinite(value) && value>=0 && (unit==='cartesian' || value<=.5) ? value : null;
    })};
    if (!deferred) syncPeriodicControls();
  }
  const outsideList=el('div','swb-outside-list'),outsideActions=el('div','swb-toolbar swb-outside-actions');
  const outsidePager=el('div','swb-toolbar'), outsidePageLabel=el('span','swb-hint');
  const outsidePrevious=button('上一页',()=>{outsidePage--; renderOutsideRecords();});
  const outsideNext=button('下一页',()=>{outsidePage++; renderOutsideRecords();});
  outsidePrevious.setAttribute('aria-label','上一页晶胞外记录');
  outsideNext.setAttribute('aria-label','下一页晶胞外记录');
  outsidePager.append(outsidePrevious,outsidePageLabel,outsideNext);
  const outsidePageSize=24;
  let outsidePage=0, shownOutsidePage=-1, shownOutsideEntries;
  const pinOutside=button('保留选中的晶胞外对象',()=>applyOutside('keep'));
  const hideOutside=button('隐藏选中的晶胞外对象',()=>applyOutside('hide'));
  help.add(pinOutside,'保留的原子会自动与仍可见的端点成键。手动隐藏的键仍然隐藏。');
  const keptMarkNote=el('p','swb-hint swb-kept-mark-note','◆ 青色菱形标记手动保留的原子。');
  keptMarkNote.hidden=true;
  outsideActions.append(imagePicked,pinOutside,hideOutside);
  outsideMode.addEventListener('change',()=>renderVisual());
  mirrorStyle.addEventListener('change',()=>renderVisual());
  function showOutsideObjects() {
    const frame=active();
    if (!frame?.cell || loading || editReview?.showFrame) return;
    const periodic=knownPeriodicAxes(frame);
    const enabled=!periodicRange.some(([start,end])=>start!==0 || end!==1);
    periodicRange=enabled ? periodic.map(axis=>axis ? [-1,2] : [0,1]) : SINGLE_CELL_RANGE;
    updatePeriodicView(enabled ? '显示周围一圈' : '隐藏周围一圈');
  }
  function applyOutside(state) {
    if (loading || editReview?.showFrame) return false;
    const {atoms,mirrors,bonds}=outsideSelection();
    const before=visibilityState();
    const changed=[...atoms,...mirrors,...bonds].map(([,record])=>record).filter(record=>outside.set(record,state));
    if (!changed.length) return false;
    recordHistory({visibility:before,label:state==='keep' ? '保留晶胞外对象' : '隐藏晶胞外对象'});
    if (state==='hide') {
      const indices=new Set(atoms.map(([index])=>index));
      for (const index of indices) checkedAtoms.delete(index);
      for (const [key] of mirrors) checkedMirrors.delete(key);
      for (const [key] of bonds) checkedBonds.delete(key);
      focusRemainingPick();
      renderMeasure();
    } else renderVisual();
    message((state==='keep' ? '已保留 ' : '已隐藏 ')+(changed.length===1 ? changed[0].label : `${changed.length} 个晶胞外对象`)+'。');
    return true;
  }
  function outsideSelection() {
    return {atoms:[...checkedAtoms].flatMap(index=>{const record=outside.atom(index);return record ? [[index,record]] : [];}),
      mirrors:[...checkedMirrors].map(([key,pick])=>[key,pick.record]),
      bonds:[...checkedBonds].flatMap(([key,pick])=>pick.record ? [[key,pick.record]] : [])};
  }
  function renderOutside(frame) {
    const available=Boolean(frame?.cell) && !loading && !editReview?.showFrame;
    showOutside.disabled=!available || !knownPeriodicAxes(frame).some(Boolean) || outsideMode.value==='kept';
    outsideMode.disabled=!available;
    showOutside.setAttribute('aria-pressed',String(periodicRange.some(([start,end])=>start!==0 || end!==1)));
    const targets=available ? Object.values(outsideSelection()).flat() : [];
    const count=targets.length,picked=targets[0]?.[1];
    pinOutside.disabled=hideOutside.disabled=!count;
    imagePicked.textContent=count>1 ? `已选 ${count} 个晶胞外对象` : picked ? (picked.kind==='atom' ? '晶胞外原子 · ' : '晶胞外键 · ')+picked.label
      : !frame?.cell ? '添加晶胞后可管理晶胞外对象。' : '可用 Shift 点选或框选多个晶胞外原子和键。';
    renderOutsideRecords();
  }
  function renderOutsideRecords() {
    const {entries,keptAtoms}=outside.records(), pages=Math.max(1,Math.ceil(entries.length/outsidePageSize));
    outsidePage=Math.max(0,Math.min(outsidePage,pages-1));
    if (entries===shownOutsideEntries && outsidePage===shownOutsidePage) return;
    shownOutsideEntries=entries; shownOutsidePage=outsidePage;
    keptMarkNote.hidden=!keptAtoms;
    outsidePager.hidden=pages<=1;
    outsidePrevious.disabled=outsidePage===0;
    outsideNext.disabled=outsidePage===pages-1;
    outsidePageLabel.textContent=`${entries.length} 条记录 · 第 ${outsidePage+1} / ${pages} 页`;
    const first=outsidePage*outsidePageSize;
    outsideList.replaceChildren(...entries.slice(first,first+outsidePageSize).map(entry=>{
      const row=el('div','swb-toolbar');
      row.append(el('span','',(entry.state==='keep' ? '保留 · ' : '隐藏 · ')+entry.label),
        button('恢复自动显示',()=>restoreOutsideRows([entry])));
      return row;
    }));
    outsideList.scrollTop=0;
  }
  const viewWrap = input('checkbox',{checked:appearance.wrap});
  const wrapStatus = el('p','swb-hint');
  viewWrap.addEventListener('change',() => {
    const before=viewport.camera(),picks=pickHistoryState();
    appearance.wrap=viewWrap.checked;
    selectOutside(undefined); checkedMirrors.clear(); clearBondSelection();
    renderPlanePanel(); renderMeasure(); viewport.fit();
    rememberDisplay(undefined,before,undefined,picks);saveAppearance();
  });
  const imageRange = el('div','swb-periodic-section');
  const wrapControls = el('div','swb-toolbar');
  wrapControls.append(field('回卷到原胞（仅显示）',viewWrap),wrapStatus);
  const rangeTitle=el('h4','','晶胞范围');
  help.add(rangeTitle,'范围包含起点，终点是外边界。按 Enter 或离开输入框后更新；0 到 1 仅取一个晶胞。');
  imageRange.append(rangeTitle,imageForm,imageStatus,wrapControls,
    field('晶胞外原子样式',mirrorStyle));
  const outsideEdit = el('div','swb-periodic-section');
  outsideEdit.append(el('h4','','保留或隐藏所选'),outsideActions,
    field('晶胞外对象',outsideMode,'选择只显示已保留对象后，晶胞外只留下标记过的原子和键。'),edgeForm,keptMarkNote,outsideList,outsidePager);
  imagePanel.addEventListener('toggle',()=>{if (root.isConnected && active()) renderVisual();});
  imagePanel.append(el('summary', '', '周期镜像与超胞'),imageRange,outsideEdit);
  help.add(imagePanel.firstElementChild,'有效范围直接生成工作副本中的超胞。可撤销范围修改，也可逐个保留或隐藏晶胞外的原子与键。');
  const cellLines = el('details', 'swb-bond-settings swb-cell-style');
  const cellStyleRow = el('div','swb-toolbar');
  const cellColor = input('color',{value:appearance.cell.color || '#79a8c7'});
  const cellLine=choices([['auto','随周期边界'],...cellLineStyles]);
  const mirrorCellColor=input('color',{value:'#657990'});
  const mirrorCellLine=choices(cellLineStyles);
  mirrorCellLine.value=defaultCellStyle.mirrorLine;
  const cellDivisions=input('checkbox',{checked:true});
  const cellWidth = input('number',{min:.5,max:6,step:.1,value:String(appearance.cell.width)});
  const cellOpacity = input('number',{min:0,max:100,step:1,value:String(Math.round(100*appearance.cell.opacity))});
  const resetCellStyle = button('恢复线框默认', () => {
    appearance.cell = {...defaultCellStyle};
    syncAppearanceControls(); saveAppearance();
  });
  cellStyleRow.append(field('显示晶胞', cellToggle),field('显示内部子胞分界',cellDivisions),field('线宽 (px)',cellWidth),
    field('不透明度 (%)',cellOpacity),resetCellStyle);
  const cellPrimaryRow=el('div','swb-toolbar'),cellMirrorRow=el('div','swb-toolbar');
  cellPrimaryRow.append(field('原胞线条颜色',cellColor),field('原胞线型',cellLine));
  cellMirrorRow.append(field('子胞线条颜色',mirrorCellColor),field('子胞线型',mirrorCellLine));
  cellLines.append(el('summary','','晶胞线框'),cellStyleRow,cellPrimaryRow,cellMirrorRow);
  help.add(cellLines.firstElementChild,'关闭内部子胞分界后，仅绘制超胞的外框。');
  cellColor.addEventListener('input', () => { appearance.cell.color = cellColor.value; saveAppearance(); });
  mirrorCellColor.addEventListener('input',()=>{appearance.cell.mirrorColor=mirrorCellColor.value;saveAppearance();});
  cellLine.addEventListener('change',()=>{appearance.cell.line=cellLine.value;saveAppearance();});
  mirrorCellLine.addEventListener('change',()=>{appearance.cell.mirrorLine=mirrorCellLine.value;saveAppearance();});
  cellDivisions.addEventListener('change',()=>{appearance.cell.divisions=cellDivisions.checked;saveAppearance();});
  const syncCellWidth = commitNumber(cellWidth,value => {appearance.cell.width = value; saveAppearance();});
  const syncCellOpacity = commitNumber(cellOpacity,value => {appearance.cell.opacity = value/100; saveAppearance();});
  const canvas = el('canvas', 'swb-canvas');
  canvas.tabIndex = 0; canvas.setAttribute('aria-label', '交互式三维结构视图');
  canvas.textContent = '浏览器不支持画布。仍可在右侧使用原子编号选择原子。';
  const boxOutline=el('div','swb-selection-rect');
  boxOutline.hidden=true;
  boxOutline.setAttribute('aria-hidden','true');
  let boxPicking=false;
  const pickPoint=button('点选',()=>setPickMode(false));
  const pickBox=button('框选',()=>setPickMode(true));
  const pickTools=el('div','swb-pick-mode');
  pickTools.setAttribute('role','group');
  pickTools.setAttribute('aria-label','鼠标选择方式');
  pickTools.append(pickPoint,pickBox);
  pickPoint.title='点击选择，按 Shift 点击可追加或取消';
  pickBox.title='拖动框选原子和键，按 Shift 拖动可追加';
  function setPickMode(box) {
    boxPicking=box;
    viewport.setBoxSelection(box);
    rotatePan.disabled=box;
    rotatePan.title=box ? '切回点选可切换左键旋转与平移。' : rotatePan.textContent;
    pickPoint.setAttribute('aria-pressed',String(!box));
    pickBox.setAttribute('aria-pressed',String(box));
    updateGestureHint();
  }
  function updateGestureHint() {
    if (canvasUnavailable) return;
    gesture.textContent=boxPicking ? '拖动框选 · Shift 追加' : dragPan ? '拖动平移 · Shift 多选' : '拖动旋转 · Shift 多选';
  }
  for (const control of [pickPoint,pickBox]) control.addEventListener('click',()=>{
    if (editReview) cancelEditPreview();
  });
  function setCanvasToolsCollapsed(collapsed) {
    canvasToolsCollapsed=collapsed;
    renderCanvasTools();
  }
  function renderCanvasTools() {
    const collapsed=canvasToolsClosed();
    controls.hidden=collapsed || canvasUnavailable;
    toggleCanvasTools.setAttribute('aria-expanded',String(!controls.hidden));
    toggleCanvasTools.textContent=collapsed ? '展开画布工具' : '收起画布工具';
    toggleCanvasTools.title=toggleCanvasTools.textContent;
    renderImageSize();
  }
  const zoomIn = button('＋', () => viewport.zoom(1.2)), zoomOut = button('－', () => viewport.zoom(1 / 1.2));
  zoomIn.setAttribute('aria-label','放大'); zoomOut.setAttribute('aria-label','缩小');
  const historyTools=el('div','swb-toolbar swb-edit-history');
  historyTools.setAttribute('role','group');historyTools.setAttribute('aria-label','编辑历史');
  historyTools.append(undo,redo,showHistory);
  const fitView=button('适应窗口', () => cameraAction(()=>viewport.fit()));
  const resetCamera=button('重置视图', () => cameraAction(()=>viewport.reset()));
  cameraControls.append(pickTools,rotatePan,zoomIn,zoomOut,fitView,resetCamera,historyTools);
  displayControls.append(field('显示模式', renderMode), field('投影', projection),
    field('旋转轴',rotationAxis,'轴线穿过当前旋转中心，平移时中心随结构移动。结构 X/Y/Z 是笛卡尔轴，晶胞 a/b/c 沿晶格矢量。屏幕 X/Y/Z 分别向右、向上、指向观察者。正角按右手定则旋转，负角反向。'),
    customAngleField,rotateFixed);
  const hint=el('p','swb-hint swb-view-hint'),gesture=el('span');
  hint.append(gesture);
  help.add(gesture,()=>{
    const note=boxPicking ? '拖动框选 · Shift 拖动追加 · 右键拖动平移 · Delete 隐藏所选'
      : dragPan ? '拖动平移 · Shift 点选多个原子或键 · 滚轮缩放'
      : '拖动旋转 · Shift / 右键拖动平移 · Shift 点选多个原子或键 · 滚轮缩放';
    return win.rdtLocale?.text(note)??note;
  });
  const legend = el('details', 'swb-legend'); legend.open = true;
  const legendElements = el('ul', 'swb-legend-list');
  const fixedLegend = el('p', 'swb-hint swb-fixed-key', '有固定轴（含部分固定）');
  const outline = el('span', 'swb-legend-dot swb-fixed-dot');
  outline.style.borderColor = FIXED_OUTLINE_COLOR;
  outline.setAttribute('aria-hidden', 'true');
  fixedLegend.prepend(outline);
  const legendBody=el('div','swb-legend-body');
  legendBody.tabIndex=0;
  legendBody.setAttribute('role','group');
  legendBody.setAttribute('aria-label','元素图例');
  legendBody.append(legendElements,fixedLegend);
  legend.append(el('summary','','元素图例'),legendBody);
  legend.addEventListener('toggle',()=>{legendBody.hidden=!legend.open;});
  controls.append(cameraControls,legend,displayControls);
  const bondSettings = el('details', 'swb-bond-settings');
  const bondLabels = input('checkbox');
  const lammpsBondLabelPreference = 'mathpc.lammps.bondLabels.v1';
  if (sourceIsLammps) {
    bondLabels.checked = true;
    try { bondLabels.checked = win.localStorage.getItem(lammpsBondLabelPreference) !== 'off'; } catch {}
  }
  bondLabels.addEventListener('change', () => {
    if (sourceIsLammps) {
      try { win.localStorage.setItem(lammpsBondLabelPreference, bondLabels.checked ? 'on' : 'off'); } catch {}
    }
    renderVisual();
  });
  const bondMode = choices([['auto','优先文件键'],['distance','按距离推断']]);
  const bondModeField = field('键来源', bondMode, '文件未提供键时才按距离推断；不使用损坏的键表。');
  bondModeField.hidden = !sourceIsLammps;
  bondMode.addEventListener('change', () => { bondCache={}; clearBondSelection(); renderCutoff(); renderVisual(); });
  const uniformForm = el('form', 'swb-toolbar');
  const uniformValue = input('number', {min:0, step:'any', placeholder:'自动'});
  const uniformApply = el('button', '', '应用统一截断'); uniformApply.type = 'submit';
  const uniformClear = button('恢复自动成键', () => setUniformCutoff(0));
  uniformForm.append(field('统一成键截断',uniformValue,'重新应用截断会重算并恢复从画面删除的键。'),uniformApply,uniformClear);
  onSubmit(uniformForm, () => setUniformCutoff(uniformValue.value === '' ? 0 : uniformValue.valueAsNumber));
  const bondStatus = el('div', 'swb-hint swb-bond-status');
  const bondPicked = el('div', 'swb-measure'); bondPicked.setAttribute('role', 'status');
  const cutoffForm = el('form', 'swb-toolbar');
  const cutoffA = choices([]), cutoffB = choices([]), cutoffValue = input('number', {min:0, step:'any', required:true});
  const cutoffApply = submitButton('应用截断');
  const cutoffReset = button('恢复此元素对的默认值', () => setPairCutoff(null));
  const cutoffHint = el('div', 'swb-hint');
  cutoffA.addEventListener('change', renderCutoff); cutoffB.addEventListener('change', renderCutoff);
  onSubmit(cutoffForm, () => setPairCutoff(cutoffValue.valueAsNumber));
  cutoffForm.append(field('元素 A', cutoffA), field('元素 B', cutoffB), field('距离上限', cutoffValue), cutoffApply, cutoffReset);
  const bondOptions = el('div','swb-toolbar'); bondOptions.append(bondModeField, field('成键方式', bondMic), field('显示键长', bondLabels));
  const bondAppearance = el('div','swb-toolbar swb-surface-controls');
  const bondWidth = input('number',{min:20,max:400,step:1,value:String(Math.round(100*appearance.bond.width))});
  const bondOpacity = input('number',{min:0,max:100,step:1,value:String(Math.round(100*appearance.bond.opacity))});
  const bondColorMode = choices([['element','按元素'],['uniform','统一颜色']]);
  bondColorMode.value = appearance.bond.scheme;
  const bondColor = input('color',{value:appearance.bond.color}), bondColorField = field('键颜色',bondColor);
  bondColorField.hidden = appearance.bond.scheme !== 'uniform';
  const bondMaterial = choices(bondMaterials); bondMaterial.value = appearance.bond.material;
  bondAppearance.append(field('键宽度 (%)',bondWidth),field('键不透明度 (%)',bondOpacity),
    field('键着色',bondColorMode),bondColorField,field('键样式',bondMaterial,'圆柱、实线或虚线控制形状，表面材质与原子共享。'));
  bondColorMode.addEventListener('change',() => {
    appearance.bond.scheme = bondColorMode.value; bondColorField.hidden = bondColorMode.value !== 'uniform'; saveAppearance();
  });
  bondColor.addEventListener('input',() => {appearance.bond.color = bondColor.value; saveAppearance();});
  bondMaterial.addEventListener('change',() => {appearance.bond.material = bondMaterial.value; saveAppearance();});
  function percentage(control,values,key) {
    commitNumber(control,value => {values[key] = value/100; saveAppearance();});
  }
  percentage(bondWidth,appearance.bond,'width'); percentage(bondOpacity,appearance.bond,'opacity');
  bondSettings.append(el('summary', '', '成键与键长'), bondOptions, uniformForm, cutoffForm, cutoffHint);
  help.add(bondSettings.firstElementChild,'自动成键需要已知元素和 Å 坐标。统一截断按当前长度单位使用，元素对截断可覆盖它；元素对填 0 可禁用。');
  const appearancePanel = el('details', 'swb-bond-settings swb-appearance');
  const appearanceRow = el('div', 'swb-toolbar'), elementAppearance = el('div','swb-toolbar');
  const atomScale = input('number',{min:10,max:500,value:String(Number((appearance.size*100).toPrecision(12)))});
  const backgroundMode = choices([['default','默认'],['black','黑色'],['white','白色'],['custom','自定义']]);
  backgroundMode.value = appearance.background;
  const backgroundColor = input('color',{value:appearance.custom});
  const backgroundField = field('自定义背景色',backgroundColor);
  const styleElement = choices([]), styleRadius = input('number',{min:10,max:500,value:'100'});
  const elementColor=mountElementColor({el,input,field,button,commitNumber,onColor:applyElementColor});
  const resetElementStyle = button('重置此元素', () => {
    appearance.styles.delete(appearanceElement()); renderAppearance(true); saveAppearance(true);
  });
  displayControls.append(field('结构背景',backgroundMode),backgroundField);
  const radiusProfile=choices([['balanced','均衡比例'],['classic','经典比例']]);
  const radiusReadout=el('p','swb-radius-readout swb-hint');
  radiusProfile.addEventListener('change',()=>{appearance.radiusProfile=radiusProfile.value;saveAppearance();});
  appearanceRow.append(field('半径方案',radiusProfile,'均衡比例区分轻元素并控制大原子的遮挡。经典比例保留旧图大小。空间填充沿用范德华半径。'),
    field('全部原子大小 (%)',atomScale));
  elementAppearance.append(field('元素外观',styleElement),field('元素大小 (%)',styleRadius),resetElementStyle,elementColor.panel);
  const atomOpacity=input('number',{min:0,max:100,step:1,value:String(Math.round(100*appearance.atomOpacity))});
  appearanceRow.append(field('原子不透明度 (%)',atomOpacity,'总体默认 100%。可在下方为选中或筛选出的原子设置独立数值。'));
  const atomNumberMode=choices([['off','不显示'],['global','总序号'],['element','元素内序号']]);
  const atomNumberElement=choices([['','全部元素']]);
  atomNumberMode.dataset.rs='atom-number-mode';atomNumberElement.dataset.rs='atom-number-element';
  const numberControls=el('div','swb-toolbar'),numberFilter=field('编号元素',atomNumberElement);
  const numberHint=el('p','swb-hint rd-reading-line');
  const numberRule=el('span','','结构序号从 1 开始，区别于原子 ID。');
  help.add(numberRule,'按当前结构顺序从 1 编号，不是原子 ID。隐藏不重排，镜像沿用原号。过密或被遮挡时省略，每幅最多 300 个。');
  numberHint.append(numberRule,el('strong','rd-key','最多 300 个'));
  numberFilter.hidden=numberHint.hidden=true;
  numberControls.append(field('显示原子序号',atomNumberMode),numberFilter);
  for (const node of [atomNumberMode,atomNumberElement]) node.addEventListener('change',()=>renderVisual());
  const pairA=choices([]),pairB=choices([]);
  const applyOpacity=map=>(keys,value)=>{
    for (const key of keys) {if (value===undefined) map.delete(key);else map.set(key,value);}
    saveAppearance();
  };
  const opacityControls={el,input,field,choices,button,onSubmit};
  const atomOpacityEditor=mountOpacityEditor({...opacityControls,heading:'原子不透明度范围',
    items:[['selected','选中原子'],['element','当前元素'],['filtered','原子表筛选结果']],targets:atomOpacityTargets,
    apply:(keys,value)=>applyOpacity(atomOpacities)(keys,value),defaultOpacity:()=>appearance.atomOpacity});
  const bondOpacityEditor=mountOpacityEditor({...opacityControls,heading:'键不透明度范围',
    items:[['selected','选中键'],['pair','按元素对'],['connected','连接所选原子的键'],['filtered','两端均符合原子表筛选']],targets:bondOpacityTargets,
    apply:(keys,value)=>applyOpacity(bondOpacities)(keys,value),defaultOpacity:()=>appearance.bond.opacity,
    options:[{mode:'pair',node:field('键端元素 A',pairA)},{mode:'pair',node:field('键端元素 B',pairB)}]});
  const fixedLayerToggle=input('checkbox');
  const ringColor=input('color',{value:appearance.fixedRing.color});
  const ringWidth=input('number',{min:.5,max:8,step:'any',value:String(appearance.fixedRing.width)});
  const ringSettings=el('div','swb-toolbar');
  ringSettings.append(field('显示约束圈',overlays,'标记全固定或部分固定的原子。约束圈会被前方不透明物体遮挡。'),
    field('约束圈颜色',ringColor),field('约束圈线宽 (px)',ringWidth));
  ringColor.addEventListener('input',()=>{appearance.fixedRing.color=ringColor.value;saveAppearance();});
  const syncRingWidth=commitNumber(ringWidth,value=>{appearance.fixedRing.width=value;saveAppearance();});
  const fixedLayerAxis=choices([['auto','自动（薄膜法向优先）'],...CELL_AXES.map(axis=>[axis,axis])]);
  const includePartial=input('checkbox'),includeImmersedBonds=input('checkbox');
  const liquidPreset=choices([...liquidStyles.map(([key,label])=>[key,label]),['custom','自定义配色']]);
  const liquidColor=input('color',{value:FIXED_LIQUID_COLOR}),atomTint=input('color',{value:FIXED_LAYER_COLOR});
  const fixedLayerStatus=el('p','swb-hint swb-fixed-layer-status');
  fixedLayerStatus.setAttribute('role','status');
  const fixedLayerRow=el('div','swb-toolbar');
  const fixedLayerSettings=el('div','swb-toolbar');
  fixedLayerRow.append(field('启用固定层浸没',fixedLayerToggle,'自动把半透明液面抬到参与浸没的约束原子上缘。未固定原子保留原色。'));
  fixedLayerSettings.append(field('液面晶轴',fixedLayerAxis,'液面平行于其余两根晶格向量。自动优先选二维周期薄膜的非周期轴，其他情况使用 c。'),
    field('浸没配色',liquidPreset),field('液体颜色',liquidColor),field('浸没原子颜色',atomTint),
    field('为部分固定原子着色',includePartial,'默认只浸没三个方向都固定的原子。勾选后，部分固定原子也参与自动定液面和浸没着色。'),
    field('键同步浸没',includeImmersedBonds,'为连接浸没原子的键着色。键靠近浸没原子的半段使用同一液面和浸没颜色。'));
  const fixedLayerCard=toolCard('固定原子浸没',[fixedLayerRow,fixedLayerSettings,fixedLayerStatus]);
  let fixedLayerCache;
  fixedLayerToggle.addEventListener('change',()=>{appearance.fixedLayer.enabled=fixedLayerToggle.checked;saveAppearance();});
  fixedLayerAxis.addEventListener('change',()=>{appearance.fixedLayer.axis=fixedLayerAxis.value;saveAppearance();});
  includePartial.addEventListener('change',()=>{appearance.fixedLayer.includePartial=includePartial.checked;saveAppearance();});
  includeImmersedBonds.addEventListener('change',()=>{appearance.fixedLayer.includeBonds=includeImmersedBonds.checked;saveAppearance();});
  function syncLiquidColors() {
    const state=appearance.fixedLayer;
    liquidColor.value=state.liquidColor;atomTint.value=state.atomTint;
    liquidPreset.value=liquidStyles.find(([, ,water,atom])=>state.liquidColor===water && state.atomTint===atom)?.[0] ?? 'custom';
  }
  liquidPreset.addEventListener('change',()=>{
    const preset=liquidStyles.find(([key])=>liquidPreset.value===key);
    if (!preset) return;
    [, ,appearance.fixedLayer.liquidColor,appearance.fixedLayer.atomTint]=preset;
    syncLiquidColors();saveAppearance();
  });
  for (const [control,key] of [[liquidColor,'liquidColor'],[atomTint,'atomTint']]) control.addEventListener('input',()=>{
    appearance.fixedLayer[key]=control.value;syncLiquidColors();saveAppearance();
  });
  const atomAppearanceCard=toolCard('原子外观',[appearanceRow,numberControls,numberHint,elementAppearance,radiusReadout,atomOpacityEditor.form],true);
  const bondAppearanceCard=toolCard('键外观',[bondAppearance,bondOpacityEditor.form]);
  const constraintAppearance=toolCard('原子约束外观',[ringSettings,fixedLayerCard]);
  appearancePanel.append(el('summary','','原子与键外观'),atomAppearanceCard,bondAppearanceCard,constraintAppearance);
  for (const card of [appearancePanel,atomAppearanceCard,bondAppearanceCard]) card.addEventListener('toggle',refreshOpacityEditors);
  const studio=mountSurfaceEditor({el,button,field,choices,input,commitNumber,appearance,
    captureView:()=>{
      if (loading || !active() || canvasUnavailable) return message('当前没有可导出的结构画面。',true);
      if (editReview) return message('请先确认或取消结构预览。',true);
      stopPlayback();clearScrub();
      return viewport.publicationView();
    },
    save:group=>saveAppearance(false,group)});
  const lightingPanel=studio.panel;
  percentage(atomOpacity,appearance,'atomOpacity');
  percentage(atomScale,appearance,'size');
  backgroundMode.addEventListener('change', () => { appearance.background = backgroundMode.value; renderAppearance(); saveAppearance(); });
  backgroundColor.addEventListener('input', () => { appearance.custom = backgroundColor.value; saveAppearance(); });
  styleElement.addEventListener('change',() => {renderAppearance(true);refreshOpacityEditors();});
  const syncElementRadius = commitNumber(styleRadius,value => {
    const element = appearanceElement();
    appearance.styles.set(element,{color:appearance.styles.get(element)?.color ?? elementStyle(element).color,size:value/100});
    saveAppearance(true);
  });
  function applyElementColor(color) {
    const element = appearanceElement();
    appearance.styles.set(element,{color,size:appearance.styles.get(element)?.size ?? 1});
    saveAppearance(true);
  }
  const imageExportPanel = el('details', 'swb-bond-settings');
  const imageExportOptions = el('div', 'swb-toolbar swb-output-grid');
  const imageFormat = choices([['png','PNG'],['tiff','TIFF'],['svg','SVG'],...(win.rdtNative?.saveAnalysisPdf ? [['pdf','PDF']] : [])]);
  const vectorFormat=()=>['svg','pdf'].includes(imageFormat.value);
  const vectorNote=el('p','swb-hint swb-vector-note rd-caution','SVG/PDF 会省略景深和接触阴影；需完整光影请选择 PNG 或 TIFF。');
  const previewVector=button('预览矢量图',previewVectorImage);
  const vectorDialog=el('dialog','swb-vector-dialog');
  const vectorImage=el('img');vectorImage.alt='矢量图预览';
  const vectorHead=el('div','swb-toolbar');
  vectorHead.append(el('h3','','矢量图预览'),button('关闭预览',()=>vectorDialog.close()));
  vectorDialog.append(vectorHead,vectorImage);
  function releaseVector() {
    if (vectorImage.src) win.URL.revokeObjectURL(vectorImage.src);
    vectorImage.removeAttribute('src');
  }
  vectorDialog.addEventListener('close',releaseVector);
  imageFormat.addEventListener('change',renderImageSize);
  const imageScale = choices([['1','1×'],['2','2×'],['3','3×'],['custom','自定义像素尺寸']]);imageScale.value='2';
  const imageWidth=input('number',{min:1,max:8192,step:1,value:'2400'});
  const imageHeight=input('number',{min:1,max:8192,step:1,value:'1800'});
  const imageAspect=input('checkbox',{checked:true});
  let lockedImageRatio=4/3;
  const imageDimensions=el('div','swb-toolbar swb-output-grid');
  imageDimensions.hidden=true;
  imageDimensions.append(field('宽度 (px)',imageWidth),field('高度 (px)',imageHeight),field('锁定宽高比',imageAspect,
    '根据当前宽高比联动另一项。取消锁定后可单独设置宽度和高度。'));
  const imageGuide=el('div','swb-image-guide');imageGuide.hidden=true;imageGuide.setAttribute('aria-hidden','true');
  const imageCrop=el('span','swb-image-crop');imageGuide.append(imageCrop);
  const imageTransparent = input('checkbox');
  const imageExportButton = button('保存图片', exportViewImage, 'swb-primary');
  const imageSize=el('p','swb-hint swb-image-size');imageSize.setAttribute('role','status');
  imageExportOptions.append(field('图片格式',imageFormat),field('图片分辨率',imageScale),
    field('透明背景',imageTransparent));
  const imageActionsRow=el('div','swb-toolbar swb-save-actions');
  let boardDialog;
  const layoutButton=button('科研组图',async()=>{
    if(loading||!active()||boardDialog?.open||canvasUnavailable)return;
    try{
      const {openBoard}=await import('./board-view.mjs');
      if(!disposed)boardDialog=openBoard(doc,root,{view:viewport.publicationView(),label:path.split(/[\\/]/).pop()},onChart);
    }catch(e){if(!disposed)message(errorText(e),true);}
  });
  layoutButton.dataset.rs='board-structure';
  imageActionsRow.append(previewVector,imageExportButton,layoutButton);
  imageExportPanel.append(el('summary','','导出结构图片'),imageExportOptions,imageDimensions,imageSize,vectorNote,imageActionsRow);
  help.add(imageExportPanel.firstElementChild,'矢量图保留几何、文字和渐变，遮挡与浸没采用近似绘制。');
  const viewInfo = el('div','swb-view-info');
  const selectionBar = el('div','swb-toolbar swb-selection-status');
  const pickedAtom = el('span','swb-measure'); pickedAtom.setAttribute('role','status');
  const pickedCoordinates=el('span','swb-hint swb-pick-coordinates');
  pickedCoordinates.hidden=true;
  const pickedCount=el('span','swb-measure');
  const hidePicked = button('隐藏',() => { if (hideSelection()) canvas.focus({preventScroll:true}); });
  hidePicked.setAttribute('aria-label','隐藏选中的原子和键');
  hidePicked.setAttribute('aria-keyshortcuts','Delete');
  hidePicked.title='隐藏选中对象（Delete）';
  const restoreHidden=button('恢复隐藏对象',restoreSceneHidden);
  selectionBar.append(pickedAtom,pickedCoordinates,bondPicked,pickedCount,hidePicked,restoreHidden);
  selectionBar.hidden=true;
  const measureOverlay=el('div','swb-measure-overlay');
  measureOverlay.hidden=true;
  const addCellShortcut=button('添加晶胞',()=>{
    if (!active() || active().cell) return;
    if (!editable()) copyFrame();
    if (!editable()) return;
    revealInspector(cellPanel);editTools.open=cellCard.open=true;
    preservePosition.value='cartesian';
    cellPanel.scrollIntoView({block:'nearest'});
    matrix[0].values[0].focus({preventScroll:true});
    message('输入 a、b、c 三个晶胞向量，并选择各轴周期边界后预览。');
  });
  addCellShortcut.hidden=true;
  viewInfo.append(measureOverlay,hint,bondStatus,addCellShortcut);
  view.append(controls,canvas,boxOutline,imageGuide,viewInfo);
  const viewport=mountViewport(canvas,{onPlace:event=>illustrations.place(event),onPick:selectAtom,onBondPick:selectBond,onPathPick:i=>paths.pick(i),
    onImagePick:selectMirrorAtom,onBoxPick:selectBox,onCameraChange:recordCamera,
    onBlockedPick:()=>message('当前是结构预览。点击画布上方的「点选」或「框选」退出预览，或先应用修改。'),
    onBoxRect:rect=>{
      boxOutline.hidden=!rect;
      if (rect) Object.assign(boxOutline.style,{left:(canvas.offsetLeft+rect.left)+'px',top:(canvas.offsetTop+rect.top)+'px',
        width:(rect.right-rect.left)+'px',height:(rect.bottom-rect.top)+'px'});
    },onUnavailable:()=>{
    canvasUnavailable = true;
    toggleCanvasTools.disabled=true;
    hint.classList.remove('swb-view-hint');
    hint.classList.add('rd-error');
    hint.setAttribute('role','alert');
    hint.textContent = '三维画布不可用。可用原子序号选择原子，继续查看、编辑和导出。';
    controls.hidden = true;
  }});
  viewport.showCell(appearance.cell.visible);
  setPickMode(false);
  const imageSizeObserver=typeof win.ResizeObserver==='function' ? new win.ResizeObserver(renderImageSize) : null;
  imageSizeObserver?.observe(canvas);
  imageScale.addEventListener('change',renderImageSize);
  imageExportPanel.addEventListener('toggle',renderImageSize);
  imageAspect.addEventListener('change',syncImageAspect);
  for (const [control,other,factor] of [[imageWidth,imageHeight,()=>1/lockedImageRatio],[imageHeight,imageWidth,()=>lockedImageRatio]]) {
    control.addEventListener('input',()=>{
      if (imageAspect.checked && Number.isSafeInteger(control.valueAsNumber) && control.valueAsNumber>0)
        other.value=String(Math.max(1,Math.round(control.valueAsNumber*factor())));
      renderImageSize();
    });
  }

  const inspectorShell=el('aside','swb-inspector-shell');
  const inspector = el('div', 'swb-inspector');
  function openTaskDrawer() {
    if (!findTools.getClientRects().length) return;
    if (inspectorShell.hidden) showInspector(true);
    root.classList.add('swb-drawer-open');
    shellUI?.update();
    placeEditPreview();
    syncMeasurementVisibility();
  }
  function closeTaskDrawer() {
    root.classList.remove('swb-drawer-open');
    shellUI?.update();
    placeEditPreview();
    findTools.focus({preventScroll:true});
    syncMeasurementVisibility();
  }
  const findTools=button('查看结构工具',()=>{
    if (root.classList.contains('swb-drawer-open')) return closeTaskDrawer();
    openTaskDrawer();
    const activeTab=inspectorTabs.tablist.querySelector('[aria-selected=true]');
    (historyPane.hidden ? activeTab : backToView)?.focus({preventScroll:true});
  },'swb-find-tools');
  const backToView=button('返回结构视图',closeTaskDrawer,'swb-back-to-view');
  inspectorShell.append(inspector,historyPane);
  function showInspector(show) {
    inspectorShell.hidden=!show;
    columns.classList.toggle('swb-view-only',!show);
    toggleTools.textContent=show ? '收起工具' : '展开工具';
    toggleTools.title=toggleTools.textContent;
    toggleTools.setAttribute('aria-expanded',String(show));
    showHistory.setAttribute('aria-expanded',String(show && !historyPane.hidden));
    if (imagePanel.open && active()) renderVisual();
    else if (show) renderAtomTable();
    renderImageSize();
    placeEditPreview();
    syncMeasurementVisibility();
  }
  function revealInspector(target) {
    if (!historyPane.hidden) setHistoryOpen(false,false);
    showInspector(true);
    inspectorTabs.reveal(target);
    // Task selection focuses the analysis back button and measures the task rail.
    // Both need a visible drawer; keep this synchronous so Tab and Escape win.
    openTaskDrawer();
    taskDeck.reveal(target);
    if (selectionTools.panel.contains(target)) selectionTools.panel.open=true;
  }
  function setHistoryOpen(open,focus=true) {
    historyPane.hidden=!open;inspector.hidden=open;inspectorTabs.tablist.hidden=open;
    inspectorShell.classList.toggle('swb-showing-history',open);
    placeEditPreview();
    if (open) {
      showInspector(true);renderHistory();
      if (focus) historyList.querySelector('[aria-current="true"]')?.focus();
    } else {
      showHistory.setAttribute('aria-expanded','false');
      renderAtomTable();
      renderImageSize();
      if (focus) showHistory.focus({preventScroll:true});
    }
    syncMeasurementVisibility();
  }
  const atomsPanel = section('原子');
  const atomPicker = el('form', 'swb-inline');
  const atomNumber = input('number', {min:1, max:1, step:1, required:true});
  const atomGo = submitButton('选择');
  atomPicker.append(field('原子序号（从 1 开始）', atomNumber), atomGo);
  onSubmit(atomPicker, () => selectAtom(atomNumber.valueAsNumber - 1));
  const atomInfo = el('div', 'swb-hint');
  const atomDumpProperties = el('div', 'swb-hint');
  const atomForm = el('form', 'swb-form');
  const atomFields = el('fieldset');
  const atomElement = input('text', {maxLength:32});
  const atomType = input('text', {maxLength:128});
  const atomLabel = input('text', {maxLength:128});
  const pos = numberVector(AXES);
  const positionBasis = choices([['cartesian','笛卡尔 X/Y/Z'], ['fractional','分数 a/b/c']]);
  positionBasis.addEventListener('change', switchAtomBasis);
  const coordinateHint = el('p', 'swb-hint');
  const atomPositionStatus = el('p','swb-hint');
  const editFrameHere = button('复制此帧以编辑',() => {
    copyFrame();
    if (editable()) pos.values[0].focus({preventScroll:true});
  });
  const atomConstraints = el('fieldset', 'swb-atom-constraints');
  const constraintTarget = el('p','swb-constraint-target');
  const constraintsInfo = el('p','swb-hint');
  const constraintButtons = el('div','swb-toolbar');
  const fixAtom = button('固定原子', () => applyAtomConstraint([false,false,false]));
  const freeAtom = button('全部可移动', () => applyAtomConstraint([true,true,true]));
  const clearAtomConstraints = button('清除约束', () => applyAtomConstraint(null));
  constraintButtons.append(fixAtom, freeAtom, clearAtomConstraints);
  const movableRow = el('div', 'swb-checks');
  const movable = maskAxes.map(axis => {
    const node = input('checkbox', {checked:true});
    movableRow.append(field(axis + ' 可移动', node)); return node;
  });
  for (const node of movable) node.addEventListener('change', () => applyAtomConstraint(movable.map(axis => axis.checked)));
  atomConstraints.append(constraintButtons,movableRow);
  const atomConstraintCard = toolCard('单原子约束',[constraintTarget,constraintsInfo,atomConstraints]);
  const atomButtons = el('div', 'swb-toolbar');
  const apply = submitButton('预览原子修改','swb-primary');
  atomButtons.append(apply);
  const atomMetadata = toolCard('元素、类型与标签',[
    field('元素',atomElement,'元素未识别时可以留空。'),field('类型（可选）',atomType),field('标签（可选）',atomLabel)
  ]);
  atomFields.append(pos.row,atomMetadata,atomButtons);
  atomForm.append(field('坐标表示',positionBasis),coordinateHint,atomFields);
  onSubmit(atomForm, applyAtom);
  const positionCard = toolCard('位置与属性',[atomPositionStatus,editFrameHere,atomForm],true);
  const add = button('添加原子', addAtom);
  const atomTable = el('div', 'swb-atom-table');
  const batch = el('details', 'swb-constraint-settings');
  const filterElement = choices([]);
  const filterConstraint = choices([['','全部状态'], ...Object.entries(CONSTRAINTS)]);
  const filterId = input('search', {maxLength:32});
  const filterAtomStatus=choices([['','全部原子'],['selected','仅选中'],['hidden','已隐藏'],['deleted','已删除']]);
  const filterSubcell=choices([['','全部子胞']]);
  const subcellField=field('按子胞筛选',filterSubcell);
  const solo = input('checkbox');
  const showAll = button('显示所有隐藏原子',restoreTableAtoms);
  solo.addEventListener('change', renderMeasure);
  const tableControls = el('div', 'swb-toolbar swb-atom-filters');
  tableControls.append(field('按元素筛选', filterElement), field('按约束筛选', filterConstraint),
    field('按原子 ID 筛选', filterId),field('按原子状态筛选',filterAtomStatus,'筛选原子表中的行。批量按钮只作用于当前筛选中的勾选对象。'),
    subcellField,field('只看选中原子', solo),showAll);
  const tableStatus=el('span','swb-hint');
  tableStatus.setAttribute('role','status');
  let tableSelectable=()=>[];
  let tableMatches=null,lastTableCandidates;
  const tableSelectAll=button('全选',()=>setTableChecks(tableSelectable(),true));
  const tableDeselectAll=button('全不选',()=>{
    const before=pickHistoryState();
    restorationAtoms.clear();setAtomChecks(selectedAtomIndices(),false,undefined,before);
  });
  const hideChecked=button('隐藏选中原子',()=>setAtomsHidden(selectedTableAtoms().visible,true));
  const deleteChecked=button('删除选中原子',()=>{
    const {visible,hidden}=selectedTableAtoms();deleteAtoms([...visible,...hidden]);
  },'swb-danger');
  const restoreChecked=button('还原选中原子',()=>restoreAtoms(selectedTableAtoms().restore));
  const selectFamily=button('选中同源原子',()=>extendAtomSelection('family'));
  const selectEquivalent=button('选中对称等价原子',()=>extendAtomSelection('symmetry'));
  help.add(selectFamily,'选中一个原子后，可选它在画面中的超胞副本或胞外镜像。跨周期键补出的胞外原子也可选。');
  help.add(selectEquivalent,'在「分析 → 空间群与标准晶胞」设置容差并识别。选中一个原子后，可选择当前结构中同元素、同对称轨道的原子。');
  tableSelectAll.title='勾选符合当前筛选条件的所有原子';
  tableDeselectAll.title='取消勾选所有原子';
  const tableSelection=el('div','swb-table-selection');
  const tableToggle=el('div','swb-table-toggles'),tableExtend=el('div','swb-table-extend'),tableEdit=el('div','swb-table-edit');
  tableToggle.append(tableSelectAll,tableDeselectAll,tableStatus);
  tableExtend.append(selectFamily,selectEquivalent);
  tableEdit.append(hideChecked,restoreChecked,deleteChecked);
  tableSelection.append(tableToggle,tableExtend,tableEdit);
  const atomRows=mountAtomRows({el,button,input,pageSize:ATOMS_PER_PAGE,onCheck:setTableChecks,
    onLocate:index=>{if (selectAtom(index)) cameraAction(()=>viewport.centerOn(displayedFrame().atoms[index].position.map((n,i)=>n+tableImageDelta[i])));},
    onHide:index=>setAtomsHidden([index],true),
    onDelete:index=>deleteAtoms([index]),
    onRestore:index=>restoreAtoms([index]),
    onRestoreImages:restoreOutsideRows});
  atomTable.append(tableControls,tableSelection,atomRows.node,
    el('p','swb-hint rd-caution','删除会从工作副本和结构导出移除原子。'));
  function onAtomFilter() {
    atomRows.resetPages();
    marks=[]; renderMeasure();
  }
  for (const control of [filterElement, filterConstraint]) control.addEventListener('change', onAtomFilter);
  for (const control of [filterAtomStatus,filterSubcell]) control.addEventListener('change',()=>{
    atomRows.resetPages();renderAtomTable();
  });
  filterId.addEventListener('input', onAtomFilter);
  const batchResult = el('p', 'swb-hint'); batchResult.setAttribute('role', 'status');
  const batchControls = el('fieldset');
  const batchScope = choices([['selected','选中原子'],['filtered','原子表筛选结果']]);
  const batchPreset = choices([['fixed','全部固定'], ['free','全部可移动'], ['partial','自定义各轴'], ['unknown','移除约束标记']]);
  const batchAxes = el('div', 'swb-checks'); batchAxes.hidden = true;
  const batchMovable = maskAxes.map(axis => {
    const node = input('checkbox'); batchAxes.append(field(`批量 ${axis} 可移动`, node)); return node;
  });
  const batchApply = button('应用约束', applyBatch, 'swb-primary');
  batchScope.addEventListener('change',renderBatch);
  batchPreset.addEventListener('change', () => { batchAxes.hidden = batchPreset.value !== 'partial'; });
  batchControls.append(field('约束范围',batchScope,'可使用画布和原子表的选区，或应用到原子表当前筛选的全部原子。'),
    field('批量动作',batchPreset),batchAxes,batchApply);
  batch.append(el('summary', '', '批量编辑约束'), batchResult, batchControls);
  help.add(batch.firstElementChild,maskHint);
  const constraintsCard=toolCard('原子约束',[atomConstraintCard,batch]);
  constraintsCard.classList.add('swb-constraints');
  atomsPanel.append(atomPicker,atomInfo,atomDumpProperties,positionCard,add);

  const cellPanel = section('晶胞');
  const cellForm = el('form', 'swb-form');
  const cellFields = el('fieldset');
  const cellInfo = el('div', 'swb-hint');
  const cellFeedback=el('p','swb-hint swb-cell-feedback');cellFeedback.setAttribute('role','status');cellFeedback.hidden=true;
  const matrix = CELL_AXES.map(axis => numberVector(AXES.map(component => `${axis} ${component}`)));
  const origin = numberVector(AXES.map(axis => `原点 ${axis}`));
  const periodic = el('div', 'swb-checks');
  const pbc = CELL_AXES.map(axis => {
    const node = choices([['unknown','未确认'], ['yes','周期'], ['no','非周期']]);
    periodic.append(field(axis + ' 边界', node)); return node;
  });
  const preservePosition = choices([['','请选择坐标保持方式'], ['cartesian','保留笛卡尔坐标（原子不动）'], ['fractional','保留分数坐标（原子随晶胞移动）']]);
  const cellButtons = el('div', 'swb-toolbar');
  const saveCell = submitButton('预览晶胞修改','swb-primary');
  const removeCell = button('删除晶胞', previewRemoveCell, 'swb-danger');
  const wrapCell = button('预览周期回卷', previewWrap);
  help.add(wrapCell,'只沿已确认的周期轴平移整数倍晶格向量，把越界原子放回当前晶胞。应用后更新工作副本和结构导出。');
  cellButtons.append(saveCell, wrapCell, removeCell);
  cellFields.append(...matrix.map(vector => vector.row), origin.row, periodic,
    field('晶胞变化时', preservePosition), cellButtons,cellFeedback);
  help.add(cellPanel.firstElementChild,'周期回卷把分数坐标超出 [0, 1) 的原子沿周期轴折回当前晶胞。应用后才更新工作副本和结构导出。');
  cellForm.append(cellFields); onSubmit(cellForm, applyCell);
  cellPanel.append(cellInfo,cellForm);

  const measurePanel = section('测量');
  const measureRow = el('div', 'swb-toolbar');
  // Values 2/3/4 are retained for saved sessions. A height also needs four sites.
  const LOCAL_PLANE=5, measureSize=()=>mode===LOCAL_PLANE ? 4 : mode;
  const measureMode = choices([['0', '不测量'], ['2', '距离（2 点）'], ['3', '夹角（3 点）'], ['4', '二面角（4 点）'],
    [String(LOCAL_PLANE),'点到局部平面（3+1 点）']]);
  const measurePick=el('form','swb-inline swb-measure-pick');
  const measureOrdinal=input('number',{min:1,max:1,step:1,required:true});
  const measureAdd=submitButton('加入测量');
  measurePick.append(field('测量原子序号',measureOrdinal,'按当前结构顺序从 1 开始，不是原子 ID。'),measureAdd);
  // The narrow tool drawer makes the canvas inert. Enter indices here instead
  // of keeping the canvas in a hidden picking mode after closing the drawer.
  onSubmit(measurePick,()=>{
    if (!measuringNow() || measureAdd.disabled || !measureOrdinal.validity.valid) return;
    if (selectAtom(measureOrdinal.valueAsNumber-1)) {
      measureOrdinal.value='';measureOrdinal.focus({preventScroll:true});
    }
  });
  // Clearing the points or changing the mode starts a new measurement.
  // A later undo of an unrelated display change must not revive the old one.
  let measurementEpoch=0;
  function resetMeasurement() { measurementEpoch++;measureOrdinal.value='';marks=[];renderMeasure(); }
  measureMode.addEventListener('change', () => { mode=Number(measureMode.value);resetMeasurement(); });
  const clearMeasure = button('清除点',resetMeasurement);
  const measureMic = choices([['direct','直接笛卡尔'], ['mic','最小镜像 (MIC)']]);
  measureMic.addEventListener('change', renderMeasure);
  measureRow.append(field('测量方式', measureMode), field('测量坐标', measureMic), clearMeasure);
  const measureOut = el('div', 'swb-measure'); measureOut.setAttribute('role', 'status');
  // A replacement draft can reuse the same ordinal and atom IDs. Give it
  // its own ephemeral scope without retaining the draft or its undo history.
  const pinScopes=new WeakMap();
  let nextScope=1;
  function pinContext(frame) {
    if (draftView && draft && !pinScopes.has(draft)) pinScopes.set(draft,nextScope++);
    return {frame,ordinal:draftView ? draft?.ordinal : ordinal,draft:draftView,
      scope:draftView ? pinScopes.get(draft) : 0,wrap:Boolean(appearance.wrap),changed:sourceFileChanged};
  }
  const pins=mountMeasurementPins({doc,el,button,save:onExportAnalysis,redraw:renderVisual,current:()=>{
    if (disposed || loading || sourceFileChanged || !measuringNow() || editReview?.showFrame || marks.length!==measureSize()) return;
    return {...pinContext(displayedFrame()),marks,mic:measureMic.value==='mic',localPlane:mode===LOCAL_PLANE};
  }});
  const localTools=el('div'),localDetails=el('div','swb-measure');
  localDetails.dataset.localPlane='details';
  const lookLocal=button('正视局部平面',()=>{
    if (mode!==LOCAL_PLANE || !measuringNow() || loading || editReview || sourceFileChanged) return;
    const plane=measureLocalPlane(displayedFrame(),marks,measureMic.value==='mic');
    if (plane.error) return;
    cameraAction(()=>{
      viewport.lookAlong(plane.normal);
      viewport.fit(plane.foot ? [...plane.points,plane.foot] : plane.points);
    });
  });
  lookLocal.dataset.localPlane='look';
  const localIntro=el('div','swb-hint rd-reading-line');
  localIntro.append(el('span','','依次选 A、B、C 定面，D 测高度。'),
    win.rdtReading.hint('方向与周期',['正法向为 AB × AC。交换 B、C 会反转正负。直接坐标使用所选镜像，MIC 以 A 为准展开其余三点。',
      'The positive normal is AB × AC. Swap B and C to flip its sign. Direct mode uses the selected images. MIC unwraps the other three sites around A.']));
  localTools.append(localIntro,localDetails,lookLocal);
  measurePanel.append(measureRow,measurePick,measureOut,localTools,pins.panel);
  const coordinationPanel = el('details', 'swb-bond-settings swb-coordination');
  const coordinationForm = el('form', 'swb-toolbar');
  const neighborElement = choices([['', '全部元素']]);
  const neighborMinimum = input('number', {min:0, step:'any', value:'0', required:true});
  const neighborMaximum = input('number', {min:0, step:'any', required:true});
  const computeNeighbors = el('button', 'swb-primary', '计算邻居');
  computeNeighbors.type = 'submit';
  coordinationForm.append(field('邻居元素', neighborElement), field('距离下限', neighborMinimum),
    field('距离上限', neighborMaximum), computeNeighbors);
  onSubmit(coordinationForm, calculateCoordination);
  const coordinationHint = el('p', 'swb-hint');
  const coordinationStatus = el('p', 'swb-measure swb-coordination-status');
  coordinationStatus.setAttribute('role', 'status');
  const coordinationResult = el('div', 'swb-neighbor-table');
  const polyhedronStyle = choices([['both','填充与边线'], ['faces','仅填充'], ['edges','仅边线'], ['off','隐藏']]);
  polyhedronStyle.addEventListener('change', () => renderVisual());
  const coordinationViews = el('div', 'swb-toolbar');
  const polyhedronField = field('配位多面体', polyhedronStyle);
  const focusCoordination = button('定位配位环境', () => {
    if (!coordination?.neighbors?.length) return;
    cameraAction(()=>viewport.fit([coordination.frame.atoms[coordination.center].position, ...coordination.neighbors.map(n => n.position)]));
  });
  coordinationViews.append(polyhedronField, focusCoordination);
  const polyhedronStatus = el('p', 'swb-hint swb-polyhedron-status');
  const neighborScroll = el('div', 'swb-atom-table-scroll');
  const neighborTable = el('table'), neighborHead = el('thead'), neighborHeader = el('tr');
  const neighborDistance = el('th', '', '距离');
  for (const column of [el('th', '', '邻居原子'), neighborDistance, el('th', '', '晶胞平移 [a, b, c]')]) {
    column.scope = 'col'; neighborHeader.append(column);
  }
  const neighborBody = el('tbody');
  neighborHead.append(neighborHeader); neighborTable.append(neighborHead, neighborBody); neighborScroll.append(neighborTable);
  const neighborNav = el('div', 'swb-toolbar');
  const neighborPrev = button('上一页邻居', () => { neighborPage--; renderNeighborTable(); });
  const neighborNext = button('下一页邻居', () => { neighborPage++; renderNeighborTable(); });
  const neighborPageLabel = el('span', 'swb-hint');
  neighborNav.append(neighborPrev, neighborNext, neighborPageLabel);
  coordinationResult.append(coordinationViews, polyhedronStatus, neighborScroll, neighborNav);
  coordinationPanel.append(el('summary', '', '配位分析'), coordinationHint, coordinationForm, coordinationStatus, coordinationResult);
  help.add(coordinationPanel.firstElementChild,'按元素和距离统计所选中心原子的邻居与配位数，并可在视口绘制配位多面体。');
  help.add(neighborElement.parentElement.firstElementChild,'只统计此元素的邻居。先在图中或原子表选择中心原子。');
  help.add(neighborMaximum.parentElement.firstElementChild,'按当前帧的长度单位填写截断距离。已确认周期的方向会计入邻居镜像。');
  coordinationPanel.addEventListener('toggle', () => renderVisual());
  for (const control of [neighborElement, neighborMinimum, neighborMaximum]) {
    control.addEventListener('input', () => { coordination = null; renderCoordination(); renderVisual(); });
  }
  const lammpsMount = el('div', 'swb-lammps');
  lammpsMount.hidden = !/^lammps-/.test(source.format);
  let lammpsPanel = null;
  columns.append(view, inspectorShell);

  const exportPanel = section('导出当前帧'); exportPanel.classList.add('swb-export');
  const exportRow = el('div', 'swb-toolbar swb-output-grid swb-output-format');
  const formats=[['extxyz','扩展 XYZ'],['xyz','XYZ'],['poscar','VASP POSCAR'],['cif','CIF (P1)'],['pdb','PDB'],['cp2k','CP2K 结构片段']];
  if (canWriteLammps) formats.push(['lammps-data','LAMMPS .data']);
  const exportFormat = choices(formats);
  if (source.format==='cp2k-input') exportFormat.value='cp2k';
  else if (formats.some(([key]) => key === source.format)) exportFormat.value = source.format;
  const destination = choices(offline ? [['local','本地文件']] : [['local','本地文件'], ['remote','远程目录']]);
  const exportPrecision = input('number',{min:0,max:MAX_DECIMALS,step:1,value:String(DEFAULT_DECIMALS),required:true});
  const exportButton = button('导出', () => prepareExport(), 'swb-primary');
  const compareDraftButton=button('对照原始结构',()=>comparison.showDraft());
  const changeReport=button('结构差异报告',showChanges,'rs-changes-open');
  const editReport=button('结构差异报告',showChanges,'rs-changes-open');
  let feedbackView,feedbackOn=false,feedbackGeneration=0;
  const feedbackToggle=button('实时试算',async()=>{
    const generation=++feedbackGeneration;
    feedbackOn=!feedbackOn;
    feedbackToggle.setAttribute('aria-pressed',String(feedbackOn));
    if(!feedbackOn){feedbackView?.dispose();feedbackView=null;return;}
    try{
      const {mountFeedback}=await import('./potential-feedback.mjs');
      if(disposed||generation!==feedbackGeneration)return;
      feedbackView=mountFeedback({doc,el,button,host:draftTools,selectAtom,english:englishAudit,
        getFrame:()=>editable()&&!editReview?active():null});
    }catch(error){
      if(disposed||generation!==feedbackGeneration)return;
      feedbackOn=false;feedbackToggle.setAttribute('aria-pressed','false');message(errorText(error),true);
    }
  },'swb-feedback-toggle');
  feedbackToggle.setAttribute('aria-pressed','false');
  help.add(feedbackToggle,'编辑副本后自动更新势能和最大力。只使用本机已安装的势，关闭后停止计算。');
  draftTools.append(editReport,feedbackToggle);
  function currentWorkingCopy({framesOnly=false}={}) {
    if (!editable() || editReview) return null;
    const frames={original:draft.original,frame:draft.frame,ordinal:draft.ordinal};
    if (framesOnly) return frames;
    return {...frames,
      replicaIds:expansion() && new Set([...expansion().copyIds.values()].flat().map(String)),
      removedIds:new Set([...draft.removed.keys()].map(String))};
  }
  async function showChanges() {
    stopPlayback();
    try {
      const {showStructureChanges}=await import('./structure-changes-view.mjs');
      if (disposed) return;
      const copy=currentWorkingCopy();
      if (copy) showStructureChanges(doc,copy,{save:onExportAnalysis,compare:()=>comparison.showDraft()});
    } catch(error) {message(errorText(error),true);}
  }
  const exportSource=el('p','swb-hint swb-export-source');exportSource.setAttribute('role','status');
  // Both export surfaces call the same generator on the current frame.
  // A transient structure gets only the archive function provided by the shell.
  const inputApi=source.researchApi;
  const canGenerate=engine=>engine==='cp2k' ? typeof onExport==='function' : typeof inputApi?.archive==='function';
  const guardInput=frame=>!disposed && frame?.atoms?.length && !loading && !editReview && frame===active();
  const inputLabels={cp2k:'生成 CP2K 输入',vasp:'生成 VASP 输入',lammps:'生成 LAMMPS 输入'};
  const inputTips={
    cp2k:'CP2K 9.1 可设置 D3 阻尼、优化器和 OT/SCF，固定 A/B 预览。打开输入实验室核对参数、设计 SCF 试算、复核收敛或筛选标注构型。',
    vasp:'VASP 默认 5.4.4：可设对称性容差及 Γ 点有限差分振动。只列 POTCAR 清单。',
    lammps:'LAMMPS 参考 22Jul2025 Update 4。可设异类对 LJ 覆盖或分数坐标轨迹。可从单项创建组合，逐段核对温压、采样与编译包。PPPM 需要 KSPACE 包，结构单独保存。'
  };
  function inputButtons() {
    return Object.fromEntries(Object.entries(inputLabels).map(([engine,label])=>{
      const control=button(label,()=>void (engine==='cp2k' ? showCp2kBuilder() : showFrameInput(engine)));
      control.hidden=!canGenerate(engine);
      control.dataset.engine=engine;
      help.add(control,inputTips[engine]);
      control.setAttribute('aria-haspopup','dialog');
      return [engine,control];
    }));
  }
  const currentInputButtons=inputButtons(),calculationInputButtons=inputButtons();
  const calculationActions=el('div','swb-toolbar');
  calculationActions.append(...Object.values(calculationInputButtons));
  const calculationHint='使用当前帧或编辑副本生成输入。可固定 A/B 快照，逐文件比较、筛选或查找差异。不会修改源结构或提交作业。';
  const calculationCard=toolCard('计算输入',[el('p','swb-hint','基于当前帧或编辑副本，不提交作业。'),calculationActions]);
  calculationCard.hidden=Object.values(calculationInputButtons).every(node=>node.hidden);
  help.add(calculationCard.firstElementChild,calculationHint);
  let calculationRequest=0,closeCalculationInput;
  const energySession={};
  async function showEnergy(){
    const frame=active();
    if(!guardInput(frame))return;
    stopPlayback();
    const request=++calculationRequest;
    try{
      const {showQuickPotential}=await import('./potential-quick.mjs');
      if(request!==calculationRequest||!guardInput(frame))return;
      closeCalculationInput?.();
      const dialog=showQuickPotential({doc,frame,session:energySession,save:onExportAnalysis,
        selectedIndices:[...selectedAtomIndices()],
        lockBasis:latticeConstraints?'lattice':'cartesian',lammpsUnits:frame.sourceUnits,
        onChild:child=>{closeCalculationInput=()=>child.close();},
        onApply:next=>{
          if(request!==calculationRequest||!guardInput(frame))
            throw Error(englishAudit()?'The input changed. Start a new calculation.':'来源已变化，请重新计算。');
          if(!draftView&&draft?.edited)
            throw Error(englishAudit()?'Return to your edited working copy first.':'请先返回已有的编辑副本进行试算。');
          if(!draftView)copyFrame();
          if(!editable())return false;
          change(next,selected,marks,false,englishAudit()?'Apply relaxed geometry':'应用通用势优化结构',{fit:true});
        },
        original:draftView?currentWorkingCopy({framesOnly:true})?.original:null,
        sourceLabel:draftView?(englishAudit()?'Working copy':'当前工作副本'):undefined});
      closeCalculationInput=()=>dialog.close();
    }catch(error){
      if(request===calculationRequest&&guardInput(frame))message(errorText(error),true);
    }
  }
  const energyShortcut=button('通用势试算',showEnergy,'swb-input-energy');
  energyShortcut.setAttribute('aria-haspopup','dialog');
  calculationActions.append(energyShortcut);
  const energyHint='对当前结构试算能量和力，或指定外压预优化。确认后应用到工作副本，可撤销。';
  const energyButton=button('打开能量与力计算器',showEnergy,'swb-energy-open');
  energyButton.setAttribute('aria-haspopup','dialog');
  const energyCard=toolCard('能量与力计算器',[el('p','swb-hint','能量、力与外压预优化。应用前会请你确认。'),energyButton]);
  help.add(energyShortcut,energyHint);
  help.add(energyButton,energyHint);help.add(energyCard.firstElementChild,energyHint);
  async function showFrameInput(engine) {
    const frame=active();
    if (!guardInput(frame) || !canGenerate(engine)) return;
    stopPlayback();
    const request=++calculationRequest;
    try {
      const show=engine==='vasp' ? (await import('./vasp-project-view.mjs')).showVaspProject :
        (await import('./lammps-project-view.mjs')).showLammpsProject;
      if (request!==calculationRequest || !guardInput(frame)) return;
      closeCalculationInput?.();
      const dialog=show({doc,frame,basis:latticeConstraints ? 'lattice' : 'cartesian',
        selectedIndices:engine==='lammps'?[...selectedAtomIndices()]:undefined,
        api:inputApi,analysisSave:onExportAnalysis,precision:exportPrecision.valueAsNumber,source:path.split('/').at(-1),
        allowPotentialRead:!initialDraft});
      closeCalculationInput=()=>dialog.close();
    } catch(error) {
      if (request===calculationRequest && guardInput(frame))
        message((engine==='vasp' ? '无法打开 VASP 输入生成器：' : '无法打开 LAMMPS 输入生成器：')+errorText(error),true);
    }
  }
  const campaignButton=button('批量计算与收敛测试',()=>{
    const frame=active();
    if(!frame || editReview || loading || !onCampaign)return;
    stopPlayback();
    onCampaign({kind:'single',base:frame,count:1,basis:latticeConstraints?'lattice':'cartesian',hasCell:!!frame.cell,
      settings:source.cp2kSettings,variant:()=>({frame,label:path.split('/').at(-1)})});
  });
  campaignButton.hidden=!onCampaign;
  let closeCp2kProject;
  const projectPath=input('text',{placeholder:'相对路径或服务器绝对路径',value:cp2k?.inputPath ?? ''});
  const updateProject=button('编辑 CP2K 项目',()=>void showCp2kProject());
  const cp2kProjectRow=el('div','swb-toolbar');
  if (cp2k?.openProject) cp2kProjectRow.append(field('关联现有 .inp',projectPath,'选择要保留原参数的 CP2K 输入。编辑后的结构可按区块暂存到项目副本。'),updateProject);
  const cp2kIncludeCell=input('checkbox',{checked:true});
  const cp2kFixed=input('checkbox',{checked:true}), cp2kKinds=input('checkbox');
  const cp2kCoordinates=choices([['cartesian','笛卡尔坐标 (Å)'],['fractional','分数坐标 (SCALED TRUE)']]);
  const cp2kPrefix=input('text',{placeholder:'沿用源文件名',maxlength:60});
  const cp2kExportFields=el('div','swb-toolbar swb-output-fields');
  cp2kExportFields.append(field('CP2K 坐标表示',cp2kCoordinates),field('CP2K 片段包含晶胞',cp2kIncludeCell),
    field('固定原子片段',cp2kFixed,'写入 -fixed.inp，编号按本次导出的原子顺序。'),
    field('KIND 元素映射',cp2kKinds,'按坐标标签写入 -kind.inc。基组、赝势和其他方法参数按算例填写。'),
    field('文件名前缀',cp2kPrefix,'坐标、固定原子和 KIND 文件共用这个前缀。'));
  const syncExportFormat=()=>{cp2kExportFields.hidden=exportFormat.value!=='cp2k';clearReview();};
  for (const control of [cp2kCoordinates,cp2kIncludeCell,cp2kFixed,cp2kKinds,cp2kPrefix]) control.addEventListener('input',clearReview);
  cp2kExportFields.hidden=exportFormat.value!=='cp2k';
  exportFormat.addEventListener('change',syncExportFormat); destination.addEventListener('change', clearReview);
  exportPrecision.addEventListener('input',clearReview);
  exportRow.append(field('格式',exportFormat),field('小数位数',exportPrecision),field('保存位置',destination));
  const exportActions=el('div','swb-toolbar swb-save-actions');
  const inspectPrevious=button('比较本机上一版',()=>void inspectPreviousStructure(),'swb-inspect-previous');
  help.add(inspectPrevious,'选择曾由 MatHPC 覆盖的本机结构文件。可查看两版摘要，或把上一版另存为新文件，不改动当前文件和备份。');
  const restorePrevious=button('恢复本机上一版',()=>void restorePreviousStructure(),'swb-restore-previous');
  help.add(restorePrevious,'选择曾由 MatHPC 覆盖保存的本机结构文件。恢复需要确认，当前版本也会保留为上一版。');
  exportActions.append(exportButton);
  if (typeof onInspectStructure==='function') exportActions.append(inspectPrevious);
  if (typeof onRestoreStructure==='function') exportActions.append(restorePrevious);
  const exportCheck=el('div','swb-export-check');
  exportCheck.append(changeReport,compareDraftButton);
  const review = el('div', 'swb-review'); review.hidden = true;
  const reviewWarnings=el('ul','swb-warnings'),reviewFields=el('dl','swb-export-fields');
  const reviewButtons = el('div', 'swb-toolbar');
  reviewButtons.append(button('接受警告并导出', () => {
    if (exportReview) void sendExport(exportReview.payload,exportReview.generatedFrame);
  }, 'swb-primary'), button('取消导出', clearReview));
  review.append(el('p','','核对本次导出能保存的内容。确认后才会写出文件。'),reviewFields,reviewWarnings,reviewButtons);
  exportPanel.append(exportSource,exportRow,cp2kExportFields,exportActions,review,exportCheck,
    ...Object.values(currentInputButtons),campaignButton,...(cp2k?.openProject ? [cp2kProjectRow] : []));
  projectPath.addEventListener('input',()=>{updateProject.disabled=loading || !active() || Boolean(editReview) || !projectPath.value.trim();});
  const atomCard = toolCard('原子',[atomsPanel],true);
  const cellCard = toolCard('晶胞',[cellPanel]);
  const dumpMap=button('映射 LAMMPS dump 列',()=>{
    const columns=source.unmappedDumpColumns || source.dumpColumns;
    if (columns && !(draftView && draft?.edited)) void onDumpMap?.(columns).catch(error=>message(errorText(error),true));
  });
  dumpMap.hidden=!onDumpMap;
  const lammpsCard = toolCard('LAMMPS 补充信息',[lammpsMount,dumpMap]);
  lammpsCard.hidden = lammpsMount.hidden;
  const analysisSource=()=>path;
  const analysisUnit=()=>sourceFrame?.units;
  const msd = mountMsdPanel({doc,el,sourceName:analysisSource,currentUnit:analysisUnit,button,field,input,choices,onSubmit,help,lammps:sourceIsLammps,
    run:typeof source.computeMsd === 'function' && ((settings,progress) => runAnalysis(source.computeMsd,settings,lammpsSettings,progress)),
    cancel:source.cancelMsd,save:onExportMsd,saveChart:onChart,lengthUnit:()=>sourceFrame && unitsLabel(sourceFrame)});
  const mountControls = {doc,el,button,field,input,choices,onSubmit,help};
  const vacuum=mountVacuumCompression({...mountControls,onChange:group=>{
    if (!active() || disposed) return;
    rememberDisplay(group,viewport.camera(),'真空压缩');
    renderVisual();
  }});
  let movieDialog;
  const moviePanel=el('details','swb-bond-settings');
  const launchMovie=button('制作结构动画',openMovie,'swb-primary');
  moviePanel.append(el('summary','','结构动画'),launchMovie);
  help.add(moviePanel.firstElementChild,'旋转当前结构或播放已读取的轨迹。先预览取景，再保存到本机。WebM 适合播放，APNG 支持透明背景，剖切和标注会随动画导出。');
  async function openMovie(){
    if(loading||!active()||movieDialog?.open||!onExportImage||canvasUnavailable)return;
    if(editReview){message('请先确认或取消结构预览。',true);return;}
    if (vacuum.get()) return message('制作动画前请先关闭真空压缩。',true);
    stopPlayback();clearScrub();launchMovie.disabled=true;
    const request=frameRequest;
    try{
      const {showMovie}=await import('./movie-view.mjs');
      if(disposed||request!==frameRequest||!active())return;
      if(editReview){message('请先确认或取消结构预览。',true);return;}
      if (vacuum.get()) return message('制作动画前请先关闭真空压缩。',true);
      const view=viewport.publicationView(),base=view.settings,plane=activePlane();
      const illustrationState=illustrations.capture();
      const config={wrap:appearance.wrap,section:illustrationState.section,
        visualOnly:illustrationState.visualOnly,planes:illustrationState.planes,
        plane:plane?{indices:plane.indices,level:plane.level,lower:plane.lower,upper:plane.upper,mode:layerMode.value,show:showPlane.checked}:null,
        wet:{...appearance.fixedLayer},range:periodicRange,keepOnly:outsideMode.value==='kept',
        edges:boundary.enabled&&outsideMode.value!=='kept'?boundary:null,outside:outside.entries(),
        cutoffs:new Map(cutoffs()),uniform:uniformCutoff[unitKey()],mic:bondMic.value==='mic',bondMode:bondMode.value,
        hidden:new Set(hiddenPrimaryBonds),bondKey:primaryBondKey,bondOpacity:new Map(bondOpacities),
        colors:base.atomColor?view.frame.atoms.map((a,i)=>base.atomColor(a,i)):null};
      movieDialog=showMovie(doc,{view,config,trace:isTrajectory&&!draftView&&count>=2,available:count,
        read:readAdjustedFrame,save:onExportImage,parent:root,title:path.split(/[\\/]/).pop()});
    }catch(e){if(!disposed)message(errorText(e),true);}
    finally{launchMovie.disabled=false;}
  }
  const illustrations=mountIllustrations({...mountControls,canvas,frame:displayedFrame,units:unitsLabel,stop:stopPlayback,
    view:viewport.camera,look:n=>cameraAction(()=>viewport.lookAlong(n)),redraw:()=>{if(active())renderVisual();},
    changed:(group,label)=>{if(active()){rememberDisplay(group,undefined,label);renderVisual();}},
    picked:()=>{
      const f=displayedFrame(),copy=pickedMirrorAtom,index=copy?.index??selected;
      return f?.atoms[index] && (copy?imagePosition(f,index,copy.shift):f.atoms[index].position);
    }});
  const reservedModelIds=()=>[...(draft?.removed?.keys()??[]),...(expansion()?.base?.atoms?.map(atom=>atom.id)??[])];
  const modeling = mountSurfacePanel({...mountControls,onCampaign,frame:active,editable,reservedIds:reservedModelIds,basis:() => latticeConstraints ? 'lattice' : 'cartesian',
    preview:(model,report,historyAction) => previewEdit(model,report,{index:-1,showFrame:true,anchor:modeling.panel,historyAction}),
    invalidate:()=>{if (editReview?.anchor===modeling.panel) clearEdit();},
    redrawCut:opening=>{if (opening) clearEdit();renderVisual();}});
  const modelingBasis=()=>latticeConstraints ? 'lattice' : 'cartesian';
  const adsorption=mountAdsorptionPanel({...mountControls,frame:active,editable,basis:modelingBasis,reservedIds:reservedModelIds,picked:selectedAtomIndices,
    toRecipe:(run,index)=>{
      recipes.takeAdsorption(run,index);
      if(editReview?.anchor===adsorption.panel) clearEdit();
      revealInspector(recipes.panel);
    },
    preview:(model,report)=>previewEdit(model,report,{index:-1,showFrame:true,anchor:adsorption.panel}),
    invalidate:()=>{if(editReview?.anchor===adsorption.panel)clearEdit();},save:onExportAdsorption});
  const matching=mountInterfaceMatch({...mountControls,frame:active,editable,basis:modelingBasis,reservedIds:reservedModelIds,
    preview:(model,report)=>previewEdit(model,report,{index:-1,showFrame:true,anchor:matching.panel}),
    invalidate:()=>{if(editReview?.anchor===matching.panel)clearEdit();}});
  const defects=mountDefectEnumeration({...mountControls,frame:active,editable,basis:modelingBasis,run:source.identifySymmetry,
    precision:()=>exportPrecision.valueAsNumber,save:onExportDefects,
    preview:(model,report,sites=[])=>{
      const original=active();
      const kept=new Set(model.atoms.map(atom=>atom.id));
      const deleted=original.atoms.filter(atom=>!kept.has(atom.id));
      const vacancy=deleted.length>0;
      const removed=vacancy ? recordRemovedAtoms(original.atoms,draft?.removed,deleted,{invalidateResults:true}) : undefined;
      if (vacancy && !removed) {clearEdit();removedIdConflict();return;}
      previewEdit(model,report,{index:vacancy ? -1 : sites[0]??-1,showFrame:true,
        removed,highlighted:vacancy ? undefined : new Set(sites),anchor:defects.panel,
        historyAction:{kind:vacancy ? 'deletion' : 'substitution'}});
    },invalidate:()=>{if(editReview?.anchor===defects.panel)clearEdit();}});
  const recipes=mountModelRecipesPanel({...mountControls,frame:active,editable,basis:modelingBasis,reservedIds:reservedModelIds,
    preview:(model,report)=>previewEdit(model,report,{index:-1,showFrame:true,anchor:recipes.panel}),
    invalidate:()=>{if(editReview?.anchor===recipes.panel)clearEdit();},save:onExportRecipes});
  const water=mountWaterLayerPanel({...mountControls,frame:active,editable,reservedIds:reservedModelIds,
    preview:(model,report)=>previewEdit(model,report,{index:-1,showFrame:true,anchor:water.panel}),
    invalidate:()=>{if(editReview?.anchor===water.panel)clearEdit();},save:onExportWaterReport});
  const rigid=mountRigidMotionPanel({...mountControls,frame:active,editable,copy:copyFrame,units:()=>unitsLabel(active()),
    selection:()=>({indices:[...checkedAtoms],mirrors:checkedMirrors.size,bonds:checkedBonds.size,restoring:restorationAtoms.size}),
    reviewing:()=>editReview?.anchor===rigid.panel,
    busy:()=>loading || exporting || Boolean(editReview && editReview.anchor!==rigid.panel),
    invalidate:()=>{if(editReview?.anchor===rigid.panel)clearEdit();},
    decision:()=>{if(editReview?.anchor===rigid.panel)syncEditDecision();},
    preview:(plan,summary)=>{
      previewEdit(plan.frame,summary,{index:plan.indices.includes(selected)?selected:plan.indices[0],showFrame:true,
        highlighted:new Set(plan.moved),anchor:rigid.panel});
    }});
  const preflight=mountStructurePreflight({...mountControls,
    frame:()=>loading||editReview ? null : active(),format:()=>exportFormat.value,basis:modelingBasis,
    pick:index=>selectAtom(index),focusCell:()=>revealInspector(cellCard),stop:stopPlayback,
    options:()=>({precision:exportPrecision.valueAsNumber,includeCell:cp2kIncludeCell.checked,
      includeFixed:cp2kFixed.checked,includeKinds:cp2kKinds.checked,scaled:cp2kCoordinates.value==='fractional'}),
    save:onExportAnalysis && (text=>onExportAnalysis('structure-preflight',text))});

  for(const option of [exportFormat,exportPrecision,cp2kIncludeCell,cp2kFixed,cp2kKinds,cp2kCoordinates]){
    option.addEventListener('input',()=>preflight.update());
    option.addEventListener('change',()=>preflight.update());
  }
  const doping=source.computeDoping && mountDopingPanel({...mountControls,onCampaign,frame:active,editable,picked:selectedAtomIndices,
    basis:()=>latticeConstraints ? 'lattice' : 'cartesian',run:source.computeDoping,cancel:source.cancelDoping,save:onExportDoping,
    precision:()=>exportPrecision.valueAsNumber,pack:source.packDoping,cancelPack:source.cancelPackDoping,
    preview:(frame,report,sites)=>previewEdit(frame,report,{index:sites[0],showFrame:true,showImages:true,highlighted:new Set(sites),anchor:doping.previewAnchor,
      historyAction:{kind:'substitution'}}),
    invalidate:()=>{if (editReview?.anchor===doping.previewAnchor) clearEdit();}});
  const editTools = toolGroup('编辑',false,draftTools,lammpsCard,atomCard,rigid.panel,constraintsCard,cellCard,...(doping ? [doping.panel] : []),modeling.panel,adsorption.panel,matching.panel,defects.panel,recipes.panel,water.panel);
  const isOriginalTrajectory = () => isTrajectory && !draftView && Boolean(sourceFrame);
  const selectionTools = mountSelectionPanel({...mountControls,frame:active,ordinal:() => draftView ? draft?.ordinal ?? ordinal : ordinal,
    available:() => count,layer:activePlane,picked:() => selected>=0 ? selected : pickedMirrorAtom?.index ?? -1,
    getSelection:selectedAtomIndices,replaceSelection:replaceAtomSelection,original:isOriginalTrajectory,sessionKey,
    fingerprint:source.fingerprint,sourceFormat:source.format,
    compute:source.computeParticleProperties && ((frame,settings) => runAnalysis(source.computeParticleProperties,frame,settings,lammpsSettings)),
    cancel:source.cancelParticleProperties,exportData:onExportAnalysis,isDraft:()=>draftView,
    onChange:() => { renderMeasure(); rememberDisplay(); },
    onTrace:isTrajectory ? () => {
      revealInspector(paths.panel); paths.panel.closest('.swb-tool-group').open = true; paths.openWithSelection();
      paths.panel.scrollIntoView({block:'nearest'});
    } : null});
  // Native, collapsible table controls: do not register as a task-deck page.
  selectionTools.panel.dataset.workPanel='selection';
  selectionTools.panel.open=false;
  atomTable.prepend(selectionTools.panel);
  const lammpsProperties=source.computeLammpsProperties && mountLammpsPropertyPanel({...mountControls,
    frame:()=>rawFrame,ordinal:()=>ordinal,segments:source.getLammpsSegments,
    selectedAtoms:()=>draftView || !rawFrame?.explicitIds ? [] : [...selectedAtomIndices()]
      .map(index=>rawFrame.atoms[index]?.id).filter(id=>id!==undefined),
    savedGroups:()=>draftView || !rawFrame?.explicitIds ? [] : selectionTools.projectGroups().map(({name,indices,missing})=>
      ({name,missing,ids:indices.map(index=>rawFrame.atoms[index]?.id).filter(id=>id!==undefined)})),
    run:(settings,progress)=>runAnalysis(source.computeLammpsProperties,settings,progress),
    cancel:source.cancelLammpsProperties,save:onExportAnalysis,saveChart:onChart});
  const siteAnalysis={...mountControls,frame:active,original:isOriginalTrajectory,current:()=>ordinal,
    trajectory:isTrajectory,available:()=>count,read:readAdjustedFrame,stop:stopPlayback,
    seek:index=>loadFrame(index,++frameRequest,undefined,{showSource:true}),
    selected:()=>selected,selectMany:indices=>{
      if(loading || editReview?.showFrame)return;
      const before=pickHistoryState();
      clearSceneSelection();selected=-1;setAtomChecks(indices,true,undefined,before);renderAtom();renderVisual();
    },redraw:()=>{if(active())renderVisual();},save:onExportAnalysis,saveChart:onChart};
  const getSiteSegments=()=>source.getNetworkSegments?.()??source.getLammpsSegments?.();
  const environment=mountEnvironment({...siteAnalysis,claim:()=>network.pause(),getSegments:getSiteSegments});
  const network=mountNetwork({...siteAnalysis,claim:()=>environment.pause(),api:source.researchApi,track:source.trackNetwork,
    getSegments:getSiteSegments,
    cutoffs:()=>({uniform:uniformCutoff[unitKey()],overrides:[...cutoffs()]})});
  const particleInfo = el('div','swb-view-particle');
  particleInfo.append(selectionTools.legend,selectionTools.pickedInfo,environment.badge,network.badge);
  viewInfo.append(particleInfo,selectionBar,status);
  const paths = mountTrajectoryPanel({...mountControls,frame:active,selected:() => selected,original:isOriginalTrajectory,
    selection:selectionTools.tracked,available:() => count,
    compute:source.computePaths && ((settings,progress) => runAnalysis(source.computePaths,settings,lammpsSettings,progress)),
    cancel:source.cancelPaths,exportData:onExportAnalysis,onChange:()=>renderVisual(),fit:()=>cameraAction(()=>viewport.fit()),
    returnOriginal:()=>{if (draftView && isTrajectory) switchFrameView();}});
  paths.panel.hidden = !isTrajectory;
  msd.panel.hidden = !isTrajectory;
  const trajectoryEventPanel=mountTrajectoryEvents({...mountControls,frame:()=>sourceFrame,available:()=>count,read:readAdjustedFrame,
    computeEvents:source.computeTrajectoryEvents && ((settings,progress,signal)=>
      runAnalysis(source.computeTrajectoryEvents,settings,lammpsSettings,progress,signal)),
    getSegments:()=>source.getLammpsSegments?.(),
    currentIndex:()=>draftView ? undefined : ordinal,
    selected:()=>draftView ? [] : [...checkedAtoms].map(index=>sourceFrame?.atoms[index]).filter(Boolean),
    seek:index=>{
      if (draftView && draft?.edited) throw Error('请先返回原始轨迹，再定位事件帧。');
      stopPlayback();return loadFrame(index,++frameRequest,undefined,{showSource:true});
    },save:onExportAnalysis,saveFrames:onExport && (async (samples,clock)=>{
      const records=[];
      let losesOccupancy=false;
      for (const {index,segment,time} of samples) {
        const frame=await readAdjustedFrame(index);
        const {text,warnings}=exportStructure(frame,'xyz',{allowConstraintLoss:true});
        if (warnings.includes(xyzOccupancyWarning)) losesOccupancy=true;
        const rows=text.trimEnd().split('\n');
        rows[1]='Frame='+String(index+1)+(Number.isSafeInteger(frame.step) ? ' Step='+frame.step : '')+
          ' Segment='+segment+(clock==='frame' ? '' : ' Time_fs='+time)+(frame.title ? ' '+rows[1] : '');
        records.push(rows.join('\n')+'\n');
      }
      if (disposed) return {cancelled:true};
      if (losesOccupancy) {
        const question=englishAudit() ? (win.rdtLocale?.text?.(xyzOccupancyWarning) ?? xyzOccupancyWarning)+' Export the event frames anyway?'
          : xyzOccupancyWarning+' 仍要导出事件前后结构吗？';
        if (!win.confirm(question)) return {cancelled:true};
      }
      return onExport({text:records.join(''),destination:'local',extension:'.xyz',suffix:'event'});
    })});
  trajectoryEventPanel.panel.hidden=!isTrajectory;
  const solventShell=mountSolventShell({...siteAnalysis,changed:()=>sourceFileChanged,
    computeShell:source.computeSolventShell && ((settings,progress,signal)=>
      runAnalysis(source.computeSolventShell,settings,lammpsSettings,progress,signal)),
    segments:()=>source.getLammpsSegments?.(),current:()=>draftView?undefined:ordinal,
    selected:()=>draftView||!sourceFrame?[]:[...selectedAtomIndices()].map(i=>sourceFrame.explicitIds?sourceFrame.atoms[i]?.id:i+1),
    seek:index=>{
      if (draftView && draft?.edited) throw Error('请先返回原始轨迹，再定位事件帧。');
      stopPlayback();return loadFrame(index,++frameRequest,undefined,{showSource:true});
    }});
  solventShell.panel.hidden=!isTrajectory;
  const xrd=mountPowderXrd({...mountControls,frame:active,sourceName:analysisSource,saveChart:onChart,
    frameInfo:()=>({index:draftView ? draft?.ordinal : ordinal,draft:draftView}),
    save:onExportAnalysis && ((name,bytes)=>onExportAnalysis(name==='powder-xrd-comparison.tsv'?'powder-xrd-comparison':name.includes('peak')?'powder-xrd-peaks':'powder-xrd-profile',new TextDecoder('utf-8',{fatal:true}).decode(bytes)))});
  const rdf = mountRdfPanel({...mountControls,sourceName:analysisSource,currentUnit:analysisUnit,
    run:source.computeRdf && ((settings,progress) => runAnalysis(source.computeRdf,settings,lammpsSettings,progress)),
    cancel:source.cancelRdf,save:onExportAnalysis,saveChart:onChart,frame:()=>sourceFrame,lammps:sourceIsLammps,
    originalLabel:()=>isTrajectory ? '原始轨迹' : '原始结构',
    selection:() => [...new Set((sourceFrame?.atoms || []).map(atom => atom.element))].filter(Boolean)});
  const hydrogen=mountHydrogenBonds({...mountControls,frame:displayedFrame,available:()=>count,trajectory:isTrajectory,
    getSegments:()=>source.getLammpsSegments?.(),
    read:readAdjustedFrame,save:onExportAnalysis,focus:selectAtom,center:point=>cameraAction(()=>viewport.centerOn(point)),onDisplay:()=>renderVisual()});
  const electronic=mountMultiwfnResults({...mountControls,...multiwfn,frame:active,save:onExportAnalysis,
    saveChart:onChart,focus:selectAtom,center:point=>cameraAction(()=>viewport.centerOn(point)),onDisplay:()=>renderVisual()});
  const densityPanel=onDensity && el('details','swb-density');
  if(densityPanel){
    const feedback=el('p','swb-hint');
    const chooseField=button('打开三维场与差分分析',async()=>{
      feedback.textContent='';chooseField.disabled=true;
      try{await onDensity(root);}
      catch(error){feedback.textContent=error.message;}
      finally{chooseField.disabled=false;}
    },'primary');
    densityPanel.append(el('summary','','差分电荷密度'),chooseField,feedback);
    help.add(densityPanel.firstElementChild,'从同目录选择 CHGCAR、CHG 或 CUBE。比较总电子密度，查看正负等值面、切片与平面平均。');
  }
  const spectraLink=mountSpectraLink({doc,root,el,button,help,active,api:source.researchApi,refresh:renderVisual,
    getPick:()=>({bond:wrapForDisplay(active()).moved ? null : selectedBond,site:selected}),
    prepare:()=>{stopPlayback();clearScrub();return Boolean(active()&&!loading&&!editReview);}});
  const spectraPanel=spectraLink?.panel;
  const comparison = mountComparison({...mountControls,offline,sourceIsLammps,available:() => count,current:() => ordinal,
    read:readAdjustedFrame,openExternal:source.openComparison,openFile:source.openComparisonFile,
    stepAt:source.stepAt,nearestStep:source.nearestStep,
    readClocks:source.readClocks,getClockUnits:()=>lammpsSettings.companion?.units,
    getSegments:()=>source.getLammpsSegments?.(),indexing:()=>indexing,indexError:()=>source.indexError,
    adjustExternal:frame => frame.lammps ? applyLammpsSettings(frame,lammpsSettings) : frame,save:onExportAnalysis,
    workingCopy:currentWorkingCopy});
  const symmetry = mountSymmetryPanel({...mountControls,frame:active,run:source.identifySymmetry,onChange:renderAtomTable,
    save:(standard,suffix) => prepareExport(standard,suffix)});
  const analysisSources=[
    ...[selectionTools.panel,planePanel,coordinationPanel,electronic.panel,symmetry.panel].map(panel=>[panel,'current']),
    ...[lammpsProperties?.panel,paths.panel,trajectoryEventPanel.panel,solventShell.panel].filter(Boolean).map(panel=>[panel,'source']),
    [comparison.panel,'comparison'],[hydrogen.panel,'hydrogen']
  ].map(([panel,kind])=>{
    const node=el('p','swb-hint swb-analysis-source');
    panel.firstElementChild.after(node);return {node,kind};
  });
  const batchPanel = el('details','swb-batch-export');
  const batchTitle = el('summary','','批量导出帧范围');
  const batchForm = el('form','swb-form');
  const batchSettings = el('div','swb-toolbar');
  const batchMode = choices([['frames','按帧序号'],['steps','按原始步号']]);
  const batchStart = input('number',{min:1,step:1,required:true,value:'1'});
  const batchEnd = input('number',{min:1,step:1,required:true,value:'1'});
  const batchStride = input('number',{min:1,step:1,required:true,value:'1'});
  const batchPrefix = input('text',{required:true,maxLength:60,value:(filename || 'stru').replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,60) || 'stru'});
  const batchStartCaption = field('起始帧序号',batchStart);
  const batchEndCaption = field('结束帧序号',batchEnd);
  const batchOutput = el('p','swb-hint'); batchOutput.setAttribute('role','status');
  const batchButton = el('button','swb-primary','导出帧范围'); batchButton.type = 'submit';
  const resumeBatch = button('续跑上次批量导出',resumeBatchExport);
  resumeBatch.hidden = true;
  const auditButton=button('验收上次本机批次',auditLastBatch);
  const fillButton=button('只补缺失文件',fillMissingBatch);
  auditButton.dataset.rs='batch-audit';fillButton.dataset.rs='batch-fill';
  const auditLines=el('pre','swb-batch-audit-report');
  auditLines.dataset.rs='batch-audit-report';
  help.add(auditButton,'对照各帧的 SHA-256 验收原目录。同名跳过、未完成或旧版缺少摘要的文件标记为未核验。');
  help.add(fillButton,'只按原轨迹和导出设置补回有原始校验记录的缺失文件，不覆盖已有文件。');
  auditLines.tabIndex=0;
  Object.assign(auditLines.style,{maxHeight:'16em',maxWidth:'100%',overflow:'auto',whiteSpace:'pre'});
  auditButton.hidden=fillButton.hidden=auditLines.hidden=true;
  let auditResult;
  const englishAudit=()=>String(win.rdtLocale?.language || doc.documentElement.lang).startsWith('en');
  const exportText=(zh,en)=>englishAudit()?en:zh;
  function renderAudit() {
    auditLines.setAttribute('aria-label',englishAudit() ? 'Local batch audit results' : '本机批次验收结果');
    auditLines.hidden=!auditResult;
    auditLines.textContent=auditResult ? auditReport(auditResult,englishAudit()) : '';
  }
  function clearAudit() {
    auditResult=undefined;fillButton.hidden=true;renderAudit();
  }
  win.addEventListener('rdt-language-change',renderAudit);
  win.addEventListener('rdt-language-change',refreshHistoryLanguage);
  win.addEventListener('rdt-language-change',viewGuide.sync);
  const batchStop = button('停止批量导出',() => batchJob?.abort()); batchStop.hidden = true;
  batchSettings.append(field('范围依据',batchMode,'按轨迹记录的步号筛选区间内已索引的帧。文件名使用从 1 开始的帧序号。'),
    batchStartCaption,batchEndCaption,field('导出间隔 (帧)',batchStride,'例如填 2，每隔一帧导出一次。'),
    field('文件名前缀',batchPrefix,'例如填 stru，VASP 格式会生成 stru-1.vasp、stru-2.vasp。'),batchButton,resumeBatch,auditButton,batchStop);
  const checkpointStatus = el('p','swb-hint swb-batch-checkpoint');
  const batchReview = el('div','swb-review'); batchReview.hidden = true;
  const batchWarnings=el('ul','swb-warnings'),batchFields=el('dl','swb-export-fields');
  const batchWarning=el('p','swb-hint');
  batchReview.append(el('p','','核对各帧可保留的字段后写入文件。'),batchFields,batchWarnings,batchWarning,
    button('确认批量导出',() => batchPending && void writeBatch(batchPending),'swb-primary'),
    button('取消批量导出',clearBatchReview));
  const batchReport = el('details','swb-batch-report'); batchReport.hidden = true;
  const reportLines = el('textarea'); reportLines.readOnly = true; reportLines.rows = 6;
  reportLines.setAttribute('aria-label','批量导出文件清单');
  batchReport.append(el('summary','','查看成功、跳过与失败的文件'), reportLines);
  batchForm.append(el('p','swb-hint swb-export-source rd-caution','批量导出读取原始轨迹帧。当前编辑副本请使用「导出当前帧」。'),
    batchSettings,checkpointStatus,batchOutput,auditLines,fillButton,batchReview,batchReport);batchPanel.append(batchTitle,batchForm);
  batchPanel.hidden = !isTrajectory || !onExportBatch;
  help.add(batchTitle,offline ? '按当前格式和精度逐帧保存到所选本地目录。' : '按现有的格式、小数位数和保存位置，每帧写成一个结构文件。远程导出保存在源目录。');
  let batchJob, preparingBatch, batchPending, batchWriting = false, customBatchEnd = false;
  batchEnd.addEventListener('input',() => { customBatchEnd = true; });
  for (const node of [batchMode,batchStart,batchEnd,batchStride,batchPrefix,exportFormat,exportPrecision,destination])
    node.addEventListener('input',clearBatchReview);
  batchMode.addEventListener('change',updateBatchRange);
  onSubmit(batchForm,prepareBatch);
  const stylePresets=mountStylePresets({...mountControls,capture:captureStyle,apply:applyStyle,
    ready:()=>Boolean(active() && !loading && !editReview)});
  const analysisOverview=el('section','swb-analysis-overview');
  analysisOverview.setAttribute('aria-label','分析入门');
  const analysisContext=el('p','swb-hint swb-analysis-context');analysisContext.setAttribute('role','status');
  const analysisOriginal=button('查看原始轨迹',()=>{if (draftView && isTrajectory) switchFrameView();},'swb-analysis-original');
  const analysisNavigation=el('div','swb-analysis-navigation');
  analysisNavigation.setAttribute('role','group');
  analysisNavigation.setAttribute('aria-label','分析分类');
  analysisOverview.append(el('h3','','按问题选分析'),analysisNavigation,analysisContext,analysisOriginal);
  const analysisGroups=[
    ['structure','结构','观察当前结构',planePanel,coordinationPanel,symmetry.panel,environment.panel,network.panel,energyCard,xrd.panel],
    ['motion','轨迹','运动、扩散与事件',paths.panel,msd.panel,trajectoryEventPanel.panel,solventShell.panel,lammpsProperties?.panel],
    ['interaction','相互作用','配位、氢键与电子结构',rdf.panel,hydrogen.panel,electronic.panel,spectraPanel,densityPanel],
    ['compare','对比','结构与轨迹对照',comparison.panel]
  ].map(([key,label,title,...panels])=>{
    const region=el('section','swb-analysis-category');
    region.dataset.section=key;
    region.dataset.label=label;
    const heading=el('h3','',title);
    heading.hidden=true;
    region.append(heading,...panels.filter(Boolean));
    return region;
  });
  if (!isTrajectory) help.add(analysisOverview.firstElementChild,'打开多帧轨迹后可使用迁移路径、MSD 和事件分析。');
  const atomTablePage=toolGroup('原子表',false,atomTable);
  const measurementCard=toolCard('测量',[measurePanel]);
  measurementCard.addEventListener('toggle',syncMeasurementVisibility);
  const exportCard=toolCard('导出当前帧',[exportPanel],true);
  const exportChecks=mountOperationPreflight({doc,owner:exportCard,frame:()=>loading||editReview ? null : active(),
    options:()=>({target:exportFormat.value,includeCell:cp2kIncludeCell.checked,includeFixed:cp2kFixed.checked,scaled:cp2kCoordinates.value==='fractional'})});
  exportActions.before(exportChecks.panel);
  for(const control of [exportFormat,cp2kIncludeCell,cp2kFixed,cp2kCoordinates]){
    control.addEventListener('change',exportChecks.update);
    control.addEventListener('input',exportChecks.update);
  }
  help.add(atomTablePage.firstElementChild,'隐藏影响画布和图片。删除会从工作副本和结构导出移除原子，表中保留该行供还原。画布上的 Delete 键只隐藏。');
  help.add(measurementCard.firstElementChild,'按顺序拾取原子，或输入原子序号。MIC 只折算已确认的周期方向。');
  help.add(exportCard.firstElementChild,'只导出当前显示的帧或副本，不会直接修改源文件。');
  const toolPageEntries=[
    ['display',toolGroup('显示',true,imagePanel,cellLines,vacuum.panel,appearancePanel,selectionTools.colorPanel,lightingPanel,bondSettings,illustrations.cut,illustrations.notes,stylePresets.panel,measurementCard)],
    ['atoms',atomTablePage],
    ['edit',editTools],
    ['analysis',toolGroup('分析',false,analysisOverview,...analysisGroups)],
    ['export',toolGroup('导出',false,imageExportPanel,moviePanel,exportCard,calculationCard,preflight.panel,batchPanel)]
  ];
  const toolPages=toolPageEntries.map(([,pane])=>pane);
  inspector.append(...toolPages);
  let taskDeck;
  const inspectorTabs=mountPaneTabs(inspectorShell,'结构工作台工具',toolPages.map(pane=>({name:pane.firstElementChild.textContent,pane})),
    {onSelect:index=>{
      toolPages[index].open=true; inspector.scrollTop=0;
      if (root.isConnected) {symmetry.update();defects.update();exportChecks.update();}
      taskDeck?.sync();
      if (root.isConnected && vacuum.panel.open) vacuum.update(displayedFrame(),Boolean(editReview?.showFrame));
      if (root.isConnected) placeEditPreview();
      renderImageSize();
      if (root.isConnected && imagePanel.open && active()) renderVisual();
      else if (toolPages[index]===atomTablePage) renderAtomTable();
      syncMeasurementVisibility();
    }});
  selectionTools.panel.id=atomTablePage.id+'-selection';
  inspectorShell.prepend(backToView);
  [...inspectorTabs.tablist.children].forEach((tab,index)=>help.add(tab,()=>help.description(toolPages[index]?.firstElementChild)||
    (toolPageEntries[index]?.[0]==='analysis'?help.description(analysisOverview.firstElementChild):'')));
  for (const card of inspector.querySelectorAll('details:not(.swb-tool-group)')) card.classList.add('swb-subpanel');
  // These are regular sections inside the chosen task, not extra levels
  // of navigation. Keep their original panel keys for saved sessions.
  for (const section of [positionCard,atomConstraintCard,batch,fixedLayerCard]) {
    section.open=true;
    section.classList.add('swb-direct-section');
    const title=section.firstElementChild;
    title.tabIndex=-1;
    title.setAttribute('role','heading');
    title.setAttribute('aria-level','4');
    title.addEventListener('click',event=>event.preventDefault());
  }
  taskDeck=mountTaskDeck({el,button,shell:inspectorShell,inspector,tabs:inspectorTabs,pages:toolPageEntries,
    appearance:appearancePanel,analysisGroups,analysisOverview,help,onChange:()=>{
      if (!root.isConnected) return;
      placeEditPreview();refreshOpacityEditors();renderImageSize();
      if (active()) renderVisual();
    },tools:{
      display:[['material','材质',lightingPanel],['atoms','原子',atomAppearanceCard],['atom-colors','手动着色',selectionTools.colorPanel],['bonds','键',bondAppearanceCard],
        ['markers','约束圈',constraintAppearance],['periodic','周期镜像',imagePanel],['wire','线框',cellLines],['vacuum-compression','真空压缩',vacuum.panel],
        ['cutoff','成键',bondSettings],['section','剖切',illustrations.cut],['annotations','标注',illustrations.notes],
        ['presets','预设',stylePresets.panel],['measure','测量',measurementCard]],
      edit:[['edit-atom','原子位置',atomCard],['rigid','选区刚体',rigid.panel],['constraints','约束',constraintsCard],['edit-cell','晶胞',cellCard],
        ['doping','替位掺杂',doping?.panel],['slab','晶面建模',modeling.panel],['adsorption','吸附构型',adsorption.panel],['interface-match','界面匹配',matching.panel],['defects','缺陷枚举',defects.panel],['recipes','建模配方',recipes.panel],['water-layer','显式水层',water.panel],['metadata','LAMMPS',lammpsCard]],
      analysis:[['plane','晶面与晶层',planePanel],
        ['coordination','配位分析',coordinationPanel],['symmetry','空间群与标准晶胞',symmetry.panel],['powder-xrd','粉末 XRD',xrd.panel],
        ['environment','局部晶型与应变',environment.panel],
        ['network','结构网络与演化',network.panel],['energy','能量与力计算器',energyCard],
        ['paths','原子迁移轨迹线',paths.panel],['msd','MSD 与扩散系数',msd.panel],
        ['events','轨迹事件与局部几何',trajectoryEventPanel.panel],['solvent-shell','溶剂壳层交换与驻留',solventShell.panel],
        ['atom-history','LAMMPS 原子属性历史',lammpsProperties?.panel],
        ['rdf','RDF 与配位统计',rdf.panel],['hbond','氢键分析',hydrogen.panel],
        ['electronic','电子结构结果',electronic.panel],['spectra','成键、能带与热力学',spectraPanel],
        ['density','差分电荷密度',densityPanel],['compare','并排或叠加对比',comparison.panel]],
      export:[['frame','当前帧',exportCard],['calculation','计算输入',calculationCard],['preflight','导出前体检',preflight.panel],['image','结构图片',imageExportPanel],['movie','动画',moviePanel],['batch','批量导出',batchPanel]]
    }});
  const entryGuidance=mountWorkbenchEntries({el,button,help,overview:analysisOverview,atomCard,exportCard,reveal:revealInspector,
    panels:{coordination:coordinationPanel,selection:selectionTools.panel,'powder-xrd':xrd.panel,paths:paths.panel,
      msd:msd.panel,events:trajectoryEventPanel.panel,metadata:lammpsCard,constraints:constraintsCard,
      'edit-cell':cellCard,preflight:preflight.panel,batch:batchPanel},
    context:()=>({frame:active(),format:source.format,trajectory:isTrajectory,count,draftView,edited:draft?.edited,
      latticeConstraints,lammps:sourceIsLammps,angstrom:isAngstrom(active()),changed:sourceFileChanged,
      review:Boolean(editReview),loading:loading || disposed,canBatch:!batchPanel.hidden,
      canTrack:typeof source.computePaths==='function',canMsd:typeof source.computeMsd==='function'})});
  const viewFields = {
    atomNumberMode,atomNumberElement,
    renderMode,projection,overlays,bondMic,bondMode,bondLabels,measureMode,measureMic,exportFormat,exportPrecision,destination,outsideMode,mirrorStyle,
    imageFormat,imageScale,imageWidth,imageHeight,imageAspect,imageTransparent,rotationAxis,customAngle,
    showPlane,layerMode,filterElement,filterConstraint,filterId,filterAtomStatus,filterSubcell,solo,cp2kIncludeCell,cp2kFixed,cp2kKinds,cp2kCoordinates,cp2kPrefix,batchMode,batchStart,batchEnd,batchStride,batchPrefix
  };
  const basicDisplayFields={renderMode,overlays,bondLabels,mirrorStyle};
  const displayFields={...basicDisplayFields,atomNumberMode,atomNumberElement,projection,bondMic,bondMode,outsideMode,
    filterElement,filterConstraint,filterId,solo,showPlane,layerMode,polyhedronStyle};
  // A field's ordinary handler can prune picks before the display history
  // listener runs. Preserve the old picks, but commit the final field state
  // as a single step (including a coalesced run of ID-filter keystrokes).
  const beforeDisplay=new WeakMap();
  for (const node of Object.values(displayFields)) {
    const type=node===filterId ? 'input' : 'change';
    node.addEventListener(type,event=>{
      const picks=pickHistoryState();
      if (node===solo) picks.solo=lastDisplay?.fields.solo ?? !solo.checked;
      beforeDisplay.set(event,picks);
    },true);
    node.addEventListener(type,event=>rememberDisplay(node===filterId ? node : undefined,undefined,
      fieldLabels.get(node),beforeDisplay.get(event)));
  }
  const defaultViewFields = readSessionFields(viewFields);
  const sessionPanels = new Map([legend,...inspector.querySelectorAll('details')]
    .filter(node=>node.firstElementChild?.matches('summary')).map(node=>[node,panelKey(node)]));
  const defaultPanels = readSessionPanels();
  const sessionFields = {
    ...viewFields,neighborElement,neighborMinimum,neighborMaximum,planeLevel,layerLower,layerUpper,
    ...Object.fromEntries([['msd',msd],['rdf',rdf],['symmetry',symmetry],['paths',paths],['particles',selectionTools],
        ...(lammpsProperties ? [['lammpsProperties',lammpsProperties]] : [])].flatMap(([key,part]) =>
        Object.entries(part.settingsFields).map(([name,node]) => [key+'-'+name,node])))
  };
  const sessionDialog = el('dialog','swb-result-dialog swb-session-dialog');
  const sessionHeader = el('header','swb-toolbar');
  sessionHeader.append(el('h3','','工作台会话'),button('关闭会话管理',() => sessionDialog.close()));
  const sessionName = input('text',{required:true,maxLength:40,placeholder:'例如 论文视图'});
  const sessionList = choices([]);
  const sessionControls = el('form','swb-toolbar');
  const saveNamed = el('button','swb-primary','保存命名会话'); saveNamed.type = 'submit';
  const includeSessionDraft=input('checkbox');
  const saveQuick=button('保存为快捷会话',()=>void saveSession(includeSessionDraft.checked));
  const sessionContents=el('p','swb-hint');sessionContents.setAttribute('role','status');
  const restoreNamed = button('恢复所选会话',restoreNamedSession);
  const forgetNamed = button('删除会话',deleteNamedSession);
  const resetView = button('恢复默认视图和导出设置',()=>resetSavedView(false));
  const recoveryInfo = el('p','swb-hint');
  const recoveryChoices = choices([]);
  const recoveryField = field('恢复点',recoveryChoices,'自动保留最近 8 次已应用的修改或撤销、重做。选择时间和帧号后，可恢复独立编辑副本。');
  const recoverCopy = button('恢复编辑副本',recoverDraft);
  // A dialog can close and reopen before the same source read completes.
  // Keep list requests scoped to the visit and restore requests to the choice.
  let sessionVisit=0, recoveryAttempt=0;
  const visiting=visit=>!disposed && sessionDialog.open && visit===sessionVisit;
  function cancelRecovery() {
    recoveryAttempt++;
    recoverCopy.disabled=!recoveryChoices.value;
  }
  recoveryChoices.addEventListener('change',cancelRecovery);
  const sessionStatus = el('p','swb-measure'); sessionStatus.setAttribute('role','status');
  sessionControls.append(field('会话名称',sessionName),field('包含当前编辑副本',includeSessionDraft,
    '勾选后，恢复会话会同时打开当时的结构副本、外观和视角。'),saveNamed,saveQuick);
  onSubmit(sessionControls,saveNamedSession);
  const sessionActions = el('div','swb-toolbar');
  sessionActions.append(field('已保存会话',sessionList,'工作台每次从默认设置打开，可在这里手动恢复快速保存或命名会话。'),restoreNamed,forgetNamed,resetView);
  help.add(resetView,'恢复视图和导出设置，同时保留正在编辑的结构。命名会话和编辑恢复点仍可使用。');
  const recoveryActions = el('div','swb-toolbar');
  recoveryActions.append(recoveryField,recoverCopy);
  sessionList.addEventListener('change',describeSession);
  sessionDialog.append(sessionHeader,sessionControls,sessionActions,sessionContents,recoveryInfo,recoveryActions,sessionStatus);
  sessionList.addEventListener('change',() => { restoreNamed.disabled = forgetNamed.disabled = !sessionList.value; });
  const taskDialog = el('dialog','swb-result-dialog swb-task-dialog');
  const taskHeading = el('header','swb-toolbar');
  const taskTitle=el('h3','','当前结构的任务');
  help.add(taskTitle,'主窗口的「传输 → 结构任务」可查看所有结构的任务。');
  taskHeading.append(taskTitle,button('关闭任务进度',() => taskDialog.close()));
  const taskRows = el('div','swb-task-list');
  taskDialog.append(taskHeading,taskRows);
  function showTaskProgress() {
    if (!taskDialog.open) return;
    const jobs = listStructureJobs(win).filter(job => (sessionKey ? JSON.stringify([job.server,job.path]) === sessionKey : job.path === path)).slice(0,12);
    const rows = jobs.map(job => {
      const row = el('div','swb-task-entry');
      row.append(el('strong','',job.kind),el('p','swb-hint',jobStateLabel(job.status)+
        (job.total ? ' · '+job.done+' / '+job.total : '')+(job.detail ? ' · '+job.detail : '')));
      if (job.status === 'running') {
        const progress = el('progress');
        progress.setAttribute('aria-label',job.kind+'进度');
        if (job.total) { progress.max = job.total; progress.value = job.done; }
        row.append(progress);
      }
      return row;
    });
    taskRows.replaceChildren(...(rows.length ? rows : [el('p','swb-hint','此结构暂无分析或批量导出任务。')]));
  }
  const refreshTaskStorage = event => { if (event.key?.startsWith(jobPrefix)) showTaskProgress(); };
  win.addEventListener('storage',refreshTaskStorage); win.addEventListener(jobEvent,showTaskProgress);
  const features = {
    appearance:{label:'结构外观',hint:'调整半径、颜色与不透明度，显示总序号或元素内序号。',keywords:'颜色 半径 大小 原子序号 编号 radius size color atom number index',target:atomAppearanceCard},
    surface:{label:'材质与光照',hint:'同步调整原子和键的质感、阴影、轮廓光和景深。',keywords:'渲染 模糊 材质 光照 立体感 同视角比较材质 金属 线稿 柔哑光 render focus blur lighting material compare finishes ink soft matte',target:lightingPanel},
    bondLook:{label:'键外观',hint:'设置键的颜色、宽度、线型和不透明度。',target:bondAppearanceCard},
    marker:{label:'原子约束外观',hint:'调整固定原子的约束圈和浸没颜色。',target:constraintAppearance},
    wire:{label:'晶胞线框',hint:'设置晶胞的线型、颜色和内部子胞分界。',target:cellLines},
    presets:{label:'样式预设',hint:'保存或应用基础样式和体系样式。',target:stylePresets.panel},
    mirrors:{label:'周期镜像与超胞',hint:'设定超胞范围和边缘补全，或逐个保留和隐藏晶胞外原子与键。',target:imagePanel},
    bonds:{label:'成键与键长',hint:'调整截断距离、键长标注和键外观。',target:bondSettings},
    measurement:{label:'距离、夹角与二面角',hint:'按顺序选取原子进行测量。',target:measurePanel.parentElement.parentElement},
    table:{label:'原子表',hint:'按元素、约束状态或编号筛选原子，选择与画布联动。',action:revealAtomTable},
    atoms:{label:'编辑原子位置与属性',hint:'调整选中原子的坐标、元素、类型和标签。',target:atomCard},
    rigid:{label:'选区刚体',hint:'在工作副本中整体平移选中原子，或绕两点定义的轴旋转。',keywords:'rigid translate rotate rotation 刚体 位移 转动',target:rigid.panel},
    constraints:{label:'原子约束',hint:'设置单个原子或一组原子的移动约束。',target:constraintsCard},
    cell:{label:'修改晶胞',hint:'预览晶格、原点和周期边界的修改。',target:cellCard},
    planes:{label:'晶面与晶层',hint:'按米勒指数显示晶面，或按高度筛选晶层。',target:planePanel},
    neighbors:{label:'配位分析',hint:'查看中心原子的邻居、距离与配位多面体。',keywords:'多面体 polyhedra neighbors neighbours',target:coordinationPanel},
    changes:{label:'结构差异报告',hint:'核对工作副本中的原子、约束和晶胞变化。',action:showChanges,disabled:()=>!editable() || Boolean(editReview)},
    metadata:{label:'LAMMPS 补充信息',hint:'设置单位、元素和原子类型映射。',target:lammpsCard},
    calculation:{label:'计算输入',hint:calculationHint,keywords:'CP2K INP MGRID OUTER_SCF VASP INCAR POSCAR KPOINTS DFT+U LOPTICS LAMMPS data PPPM RDF DFTD3 TRUST_RADIUS SYMPREC IBRION pair_coeff xs ys zs input A/B snapshot diff filter find 快照对比 差异筛选',
      target:calculationCard,disabled:()=>!guardInput(active())},
    frame:{label:'导出当前帧',hint:'选择结构格式，检查导出精度、约束和原子属性。',keywords:'CP2K VASP POSCAR XYZ CIF PDB LAMMPS',target:exportCard},
    modeling:{label:'晶面建模与矩阵超胞',short:'晶面建模',hint:'按晶面切 slab、设置真空和终止层，或做非对角扩胞。',keywords:'比较终止面 暴露元素 compare terminations vacuum exposed elements',target:modeling.panel},
    ...(doping && {doping:{label:'替位掺杂',hint:'替换画布选中的原子，或生成、预览和导出多种掺杂分布。',keywords:'掺杂 替换 dopant substitution',target:doping.panel}}),
    ...(onNebBuilder && {vaspNeb:{label:'VASP NEB 初始路径',hint:'核对初末态原子配对，预览并导出线性插值像。',keywords:'NEB interpolation diffusion 插值 反应路径',action:onNebBuilder}}),
    ...(onVaspThermal && {vaspThermal:{label:'VASP 热修正',hint:'核对频率和模型，查看零点能、焓和熵修正。',keywords:'thermal corrections ZPE entropy 热力学',action:onVaspThermal}}),
    adsorption:{label:'吸附构型生成',short:'吸附构型',hint:'预览表面候选位点、调整分子取向并批量导出。',keywords:'adsorption atop bridge hollow CO CHO',target:adsorption.panel},
    defects:{label:'对称不等价缺陷',short:'缺陷枚举',hint:'每类不等价位点预览一个空位或替位并另存。',keywords:'vacancy substitution defect orbit symmetry',target:defects.panel},
    recipes:{label:'建模配方重放',short:'建模配方',hint:'按参数重放结构建模，预览或批量保存。',keywords:'recipe replay batch slab',target:recipes.panel},
    waterLayer:{label:'显式水层与电解质',short:'显式水层',hint:'为薄膜生成初始水层和可选的 NaCl 离子对。',keywords:'water electrolyte NaCl 界面 电解液',target:water.panel},
    preflight:{label:'导出前体检',hint:'核对当前结构的晶胞、近接、边界和格式限制。',keywords:'geometry export validation POSCAR CP2K KPOINTS POTCAR',target:preflight.panel},
    interfaceMatch:{label:'双材料界面匹配',short:'界面匹配',hint:'对比面内超胞—失配、应变和原子数。',keywords:'interface slab lattice epitaxy 界面 失配',target:matching.panel},
    selection:{label:'按条件选择原子',short:'原子选择集',hint:'在原子表按元素、晶层或属性替换当前选择，也可保存选择集。',
      keywords:'相对参考帧位移 逐原子位移 位移加速 位移着色 位移 DAT 逐原子配位数 局部配位数 配位数直方图 配位着色 配位数 DAT per-atom coordination local coordination coordination histogram coordination coloring Rust/Wasm atomic displacements per-atom displacement accelerated displacement displacement coloring',
      target:selectionTools.panel},
    atomColors:{label:'手动着色',hint:'为当前选择的原子指定颜色。清空选择不会清除颜色。',target:selectionTools.colorPanel},
    vacuum:{label:'真空压缩',hint:'沿识别出的真空层法向压缩留白。显示厚度必须小于实际真空厚度。',keywords:'slab vacuum',target:vacuum.panel},
    paths:{label:'原子迁移轨迹线',hint:'沿原子 ID 追踪迁移路径和跨周期位移。',keywords:'原子轨迹 轨迹线 原子路径 迁移路径 原子追踪 原子跟踪 跨周期追踪 路径加速 Rust/Wasm atom paths atomic trajectories migration paths atom tracking track atoms trajectory lines accelerated paths',target:paths.panel,disabled:() => !isTrajectory},
    compare:{label:'并排或叠加对比',short:'结构对比',hint:'对照两条轨迹：分别选帧、按步号联动，或按物理时间精确配对。',keywords:'位移 RMS 同步 物理时间 时钟 时间对齐 physical time atom mapping reordered correspondence',target:comparison.panel},
    rdf:{label:'RDF 与配位统计',short:'RDF 与配位',hint:sourceIsLammps ? '选择元素对或类型对，比较局部配位或导出 DAT。'
      : '选择元素对和帧范围，比较局部配位或导出 DAT。',keywords:'径向 薄膜 近邻 RDF 加速 分箱加速 RDF acceleration batch binning Rust/Wasm 斜晶胞分箱 倾斜晶胞 RDF triclinic RDF skew cell RDF tilted cell RDF',target:rdf.panel},
    powderXrd:{label:'粉末 XRD 对比',short:'粉末 XRD',hint:'模拟当前晶体的粉末衍射，叠加本地实验谱并查看峰的 hkl。',keywords:'XRD powder diffraction hkl 衍射 物相 Bragg overlay 多谱 峰差 峰位差 叠加',target:xrd.panel},
    hydrogen:{label:'氢键分析',hint:'设置距离与角度阈值，在结构中用虚线显示氢键，或统计轨迹占据率。',keywords:'氢键 H-bond 供体 受体 占据率 hbond hydrogen bond occupancy hydrogen bonds',target:hydrogen.panel},
    electronic:{label:'电子结构结果',hint:'导入电荷、临界点、键路径、键级和弱相互作用网格。',keywords:'Multiwfn 电荷 临界点 拓扑 RDG 键级 IGMH Bader Mulliken site ID 净电荷 分组 电荷对照',target:electronic.panel},
    environment:{label:'局部晶型与应变',hint:'识别局部环境，比较参考帧并定位候选变化帧。',keywords:'相变 应变 剪切 CNA FCC HCP BCC Q4 Q6 D2min 晶型加速 局部应变加速 晶型分段 CNA acceleration local strain acceleration segmented local order',target:environment.panel},
    energy:{label:'能量与力计算器',hint:energyHint,keywords:'通用势 小模型 单点 高压 应力 体积 焓 压缩 NEP89 MatterSim 结构优化 弛豫 分子动力学 轨迹 NVE relaxation molecular dynamics energy forces pressure volume enthalpy potential',target:energyCard},
    network:{label:'结构网络与演化',hint:'识别分子、团簇和环，跟踪成断键，同步观察日志曲线并检查 MD 平衡性。',
      keywords:'网络 维度 链 层 环 分子 团簇 成断键 寿命 成键筛选 斜晶胞成键 协同 平衡 轨迹 RDF MD ring molecule cluster bond lifetime bond prefilter skew cell bonds equilibration',target:network.panel},
    ...(densityPanel && {density:{label:'差分电荷密度',hint:'对齐密度网格，查看差分和积分',keywords:'CHGCAR CHG CUBE',target:densityPanel}}),
    ...(spectraPanel && {spectra:{label:'成键、能带与热力学',hint:'计算电子结构、局域成键和声子，联动原子与周期键',keywords:'声子 位移 态密度 轨道 积分 带隙 布里渊区 声子谱 力常数 Wannier LOBSTER ICOHP COHP VASPKIT Phonopy QHA DOS BAND BORN KPATH FORCE_SETS',target:spectraPanel}}),
    ...(isTrajectory && {events:{label:'轨迹事件与局部几何',short:'轨迹事件',hint:'按时间查看接触进出、配位变化、距离突变和团簇，定位前后帧。',keywords:'距离突变 接触 团簇 事件时间线 jump cluster contact timeline 质子 配位加速 Rust/Wasm 斜晶胞配位 斜胞配位 triclinic coordination tilted cell coordination',target:trajectoryEventPanel.panel}}),
    ...(isTrajectory && {shell:{label:'溶剂壳层交换与驻留',short:'溶剂壳层交换与驻留',hint:'按中心与邻居的距离追踪几何交换，不判断化学反应。',keywords:'solvent shell residence 驻留 批量判定 Rust/Wasm 斜晶胞壳层 斜胞溶剂壳层 triclinic shell tilted cell shell',target:solventShell.panel}}),
    msd:{label:'MSD 与扩散系数',hint:'计算位移曲线并检查扩散系数的拟合区间。',keywords:'均方位移 斜晶胞位移 MSD 加速 Rust/Wasm triclinic MSD accelerated MSD 多起点 MSD 多时间起点平均 multi-origin MSD multi-origin averaging',target:msd.panel},
    ...(lammpsProperties && {lammpsProperties:{label:'LAMMPS 原子属性历史',hint:'查看力、速度、电荷及 dump 自定义列的历史曲线，可按原子、类型和分子分组。',
      keywords:'LAMMPS dump 动力学 力 电荷 速度',target:lammpsProperties.panel}}),
    symmetry:{label:'空间群与标准晶胞',hint:'识别空间群，预览和导出原胞或常规胞。',target:symmetry.panel},
    batch:{label:'导出多帧或续跑',short:'批量导出',hint:'按帧或步号选范围，继续上次失败或未处理的文件。',keywords:'命名 恢复 断点',action:() => {
      const target = batchPanel.hidden ? exportPanel : batchPanel;
      revealInspector(target); target.closest('.swb-tool-group').open = true;
      if (!batchPanel.hidden) batchPanel.open = true;
      else exportPanel.closest('.swb-tool-card').open = true;
      target.scrollIntoView({block:'nearest'});
    }},
    section:{label:'剖切与局部观察',hint:'按晶面或法向截取薄层，结构文件保持完整。',keywords:'clip slice hkl Miller',target:illustrations.cut},
    notes:{label:'科研图片标注',hint:'标记原子、角度和比例尺，或放大局部。',keywords:'放大镜 箭头 scale bar lens arrow annotation',target:illustrations.notes},
    image:{label:'导出图片',hint:'按当前视角保存 PNG、TIFF 或 SVG。桌面版还支持 PDF。',keywords:'PDF SVG 矢量图 vector',target:imageExportPanel},
    movie:{label:'结构动画',hint:'旋转相机或播放轨迹，另存 WebM 或 APNG。',keywords:'movie animation WebM APNG',target:moviePanel},
    sessions:{label:'会话与编辑恢复',hint:'打开命名会话，或从多个自动保存的编辑恢复点中选择。',action:openSessions},
    tasks:{label:'任务进度',hint:'集中查看本结构的分析和导出进度。',action:() => {
      if (!taskDialog.open) taskDialog.showModal();
      showTaskProgress();
    }}
  };
  const featureGuide = mountWorkbenchGuide({el,button,input,field,reveal:revealInspector,
    quick:[features.appearance,features.selection,features.compare,features.rdf,features.modeling,batchPanel.hidden?features.frame:features.batch,features.sessions,features.tasks],
    groups:[['观察与测量',[features.table,features.selection,features.surface,features.appearance,features.atomColors,features.bondLook,features.marker,features.mirrors,features.wire,features.vacuum,features.section,features.notes,features.bonds,features.presets,features.measurement]],
      ['结构与轨迹分析',[features.planes,features.neighbors,features.symmetry,features.powderXrd,features.environment,features.network,features.energy,
        ...(spectraPanel?[features.spectra]:[]),...(densityPanel?[features.density]:[]),...(lammpsProperties ? [features.lammpsProperties] : []),
        ...(isTrajectory ? [features.paths,features.events,features.shell,features.msd] : []),features.hydrogen,features.electronic,features.compare,features.rdf]],
      ['编辑、导出与恢复',[features.atoms,features.rigid,features.constraints,features.cell,...(doping ? [features.doping] : []),features.modeling,features.adsorption,features.interfaceMatch,features.defects,features.recipes,features.waterLayer,...(onNebBuilder?[features.vaspNeb]:[]),...(onVaspThermal?[features.vaspThermal]:[]),
        ...(lammpsCard.hidden ? [] : [features.metadata]),features.changes,features.frame,features.calculation,features.preflight,...(batchPanel.hidden ? [] : [features.batch]),features.image,features.movie,features.sessions,features.tasks]]]});
  featureGuide.append(findTools);
  const editBox = section('预览结构修改');
  editBox.classList.add('swb-edit-review'); editBox.hidden = true;
  const editSummary = el('div', 'swb-hint'); editSummary.setAttribute('role', 'status');
  const editActions = el('div', 'swb-toolbar');
  const acceptEdit = button('应用修改', commitEdit, 'swb-primary');
  editActions.append(acceptEdit,button('取消预览',cancelEditPreview));
  editBox.append(editSummary, editActions);
  for (const form of [atomForm,cellForm]) for (const event of ['input','change']) form.addEventListener(event,()=>{
    if (form===cellForm) periodicError(cellFeedback);
    clearEdit();
  });
  const workspaceTop=el('div','swb-workspace-top');
  workspaceTop.append(heading,summaryBar,readTools);
  shellUI=mountWorkbenchShell({el,button,onCaseTimeline,root,heading,intro,frameLabel,headActions,guide:featureGuide,findTools,backToView,
    save:saveSessionButton,manage:manageSessions,toggleControls:toggleCanvasTools,toggleTools,close,
    openDrawer:openTaskDrawer,closeDrawer:closeTaskDrawer,inspectorShell,tabs:inspectorTabs,view,controls,
    camera:cameraControls,display:displayControls,legend,history:historyTools,pickPoint,pickBox,drag:rotatePan,fit:fitView,
    reset:resetCamera,undo,redo,showHistory,zoomIn,zoomOut,renderMode,background:backgroundMode,customBackground:backgroundField,
    viewGuide,viewCube:viewCube.node,projection,rotationAxis,customAngle,rotate:rotateFixed,nav,prev,next,stepForm,ordinalForm,summary:summaryBar});
  root.append(workspaceTop,notices,editBox,columns,nav,sessionDialog,taskDialog,vectorDialog,comparison.dialog);
  function resizeCanvasToWindow() {
    if (!root.isConnected) return;
    const top=root.getBoundingClientRect().top+win.scrollY;
    root.style.setProperty('--swb-room',Math.floor(win.innerHeight-top-10)+'px');
    shellUI.update();
    placeEditPreview();
    syncMeasurementVisibility();
  }
  const layoutObserver=typeof win.ResizeObserver==='function' ? new win.ResizeObserver(resizeCanvasToWindow) : null;
  for (const element of [workspaceTop,featureGuide,notices,editBox,controls,measureMode,doc.querySelector('#sidebar')])
    if (element) layoutObserver?.observe(element);
  win.addEventListener('resize',resizeCanvasToWindow);
  root.addEventListener('keydown',event=>{
    if (event.defaultPrevented || event.repeat || event.altKey ||
        event.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable], dialog')) return;
    const key=event.key.toLowerCase(), command=event.ctrlKey || event.metaKey;
    if (command && (key==='z' || key==='y')) {
      const control=key==='y' || event.shiftKey ? redo : undo;
      if (!control.disabled) {event.preventDefault();control.click();}
    } else if (!command && key==='delete' && hideSelection()) {
      event.preventDefault();canvas.focus({preventScroll:true});
    }
  });
  container.append(root);
  compactCanvasTools.addEventListener('change',renderCanvasTools);
  renderCanvasTools();
  resizeCanvasToWindow();
  if (!lammpsMount.hidden) lammpsPanel = mountLammpsSettings(lammpsMount, {help,onChange:applyMetadata,settings:lammpsSettings,companion:source.lammpsContext});
  applyToolHelp();

  function message(text = '', error = false) {
    historyNotice=undefined;
    statusMessage = text;
    status.hidden = !text; status.textContent = text; status.classList.toggle('swb-error', error);
  }
  function clearReview() { exportReview = null; review.hidden = true; }
  function applyToolHelp() {
    const captions = new Map([
      ['帧序号（从 1 开始）','按文件中帧的排列顺序查找，第一帧为 1。'],
      ['原始步号','输入轨迹记录的 timestep 或 VASP configuration 编号。'],
      ['结构背景','仅调整视口背景。导出图片时可以另选透明背景。'],
      ['全部原子大小 (%)','以每种元素的默认大小为基准。元素自己的大小系数会与此设置相乘。'],
      ['元素大小 (%)','只改变当前选中的元素。100% 表示此元素的默认显示大小。'],
      ['键宽度 (%)','调整球棍模式中键的显示宽度，距离保持原值。'],
      ['键不透明度 (%)','100% 为完全不透明。降低数值后可看到键后方的原子。'],
      ['成键方式','最小镜像可跨越已确认的周期方向。直接笛卡尔使用当前坐标的直线距离。'],
      ['显示键长','在视口标注已画出的键。还可以点击单个键查看精确距离。'],
      ['回卷到原胞（仅显示）','把源结构中越过周期边界的原子映射回原胞。周期镜像由显示设置控制。'],
      ['测量坐标','最小镜像适合跨周期的测量，直接笛卡尔适合沿当前画面测量。'],
      ['测量方式','按顺序选择两个、三个或四个原子，可测距离、夹角或二面角。'],
      ['线宽 (px)','决定晶胞边框在视口里的绘制粗细。'],
      ['显示模式','可切换球棍、空间填充或仅原子。成键与键长在球棍模式中显示。'],
      ['坐标表示','切换笛卡尔坐标和分数坐标；VASP 固定轴仍以晶格方向定义。'],
      ['晶胞变化时','可保留分数坐标让原子随晶胞变形，或保留笛卡尔位置。'],
      ['键材质','可将键画成圆柱、实线或虚线，影响显示外观。'],
      ['表面材质','同时设置原子和键的光泽、哑光或金属效果。平面材质使用均匀颜色。'],
      ['图片分辨率','输出以当前视口为基准，2× 表示宽和高分别为两倍。'],
      ['原始坐标的长度单位','确认 LAMMPS 输入使用的长度单位。若使用约化单位，可填写到 Å 的换算比例。'],
      ['类型 → 元素（每行一条；覆盖同类型的文件元素）','用 1=Si 这样的格式补齐类型和元素的对应关系。'],
      ['小数位数','同时适用于单帧和范围导出。坐标和晶胞数值会按设置对齐。'],
      ['保存位置',offline ? '用保存对话框选择本地位置。' : '远程文件写到源文件所在目录，本地文件由保存对话框指定位置。'],
      ['透明背景','只影响导出的 PNG/TIFF，可以保留原子和晶胞并去掉底色。'],
      ['格式','不同结构格式支持的晶胞、原子约束和标签不同。导出时会列出转换警告。']
    ]);
    const headings = {
      显示:'调整晶胞、周期镜像、原子和键的外观，也可进行交互测量。',
      编辑:'编辑当前结构或将轨迹帧复制为工作副本，也可撤销上一步修改。',
      导出:'保存结构文件、帧范围或视口图片。',
      元素图例:'显示当前帧的元素颜色、数量和固定原子标记。',
      原子外观:'调整全部原子或单种元素的颜色和大小。',
      晶胞线框:'设置线框颜色、宽度、不透明度和显示状态。',
      材质与光照:'调整原子和键的表面、光线方向、亮度与阴影。',
      测量:'拾取原子测量距离、夹角或二面角。',
      晶胞:'编辑晶格、原点、周期边界和扩胞倍数。',
      原子:'查看并编辑选中原子的元素和坐标。',
      原子约束:'设置单个原子或一组原子的移动约束。',
      单原子约束:'选定一个原子后，可设置各轴的移动约束。',
      'LAMMPS 补充信息':'在文件缺少元数据时，手动确认单位、周期方向以及原子类型对应的元素。',
      导出当前帧:'导出当前轨迹帧或正在编辑的工作副本。',
      导出图片:'从当前视角导出 PNG 或 TIFF，可选择透明背景和分辨率。'
    };
    for (const node of root.querySelectorAll('.swb-field > span, summary')) {
      const info = node.tagName === 'SUMMARY' ? headings[node.dataset.panelTitle || node.textContent] : captions.get(node.textContent);
      if (!node.classList.contains('swb-help-anchor')) help.add(node,info);
    }
  }
  function panelKey(panel) {
    const summary = panel.firstElementChild;
    if (panel===imagePanel) return '显示周期镜像';
    if (panel.classList.contains('swb-advanced-controls'))
      return panelKey(panel.parentElement.closest('.swb-subpanel'))+' / '+summary.textContent;
    return summary.dataset.panelTitle || summary.textContent;
  }
  function readSessionFields(controls) {
    return Object.fromEntries(Object.entries(controls).map(([name,node]) =>
      [name,node.type === 'checkbox' ? node.checked : node.value]));
  }
  function applySessionFields(controls,fields) {
    for (const [name,node] of Object.entries(controls)) {
      const value = fields?.[name];
      if (node.type === 'checkbox' && typeof value === 'boolean') node.checked = value;
      else if (typeof value === 'string' && (node.tagName !== 'SELECT' || [...node.options].some(option => option.value === value)))
        node.value = value;
    }
  }
  function readSessionPanels() {
    return [...sessionPanels].map(([node,key]) => [key,node.open]);
  }
  function applySessionPanels(rows, english) {
    const panels = new Map(Array.isArray(rows) ? rows.filter(row=>Array.isArray(row) && typeof row[0]==='string') : []);
    for (const [node,key] of sessionPanels) {
      const legacy = english && key.split(' / ').map(english).join(' / ');
      const open = panels.get(key) ?? panels.get(legacy);
      if (typeof open==='boolean') node.open=open || node.classList.contains('swb-direct-section');
    }
  }
  function captureSession() {
    const fields = readSessionFields(sessionFields), panels = readSessionPanels();
    const hidden=Array.from(hiddenAtoms,String);
    const atoms=active().atoms, picked=atoms[selected];
    const pickedAtoms=[...checkedAtoms].map(i=>visibilityAtomKey(atoms[i]));
    const scenePicks=saveScenePicks(atoms,checkedMirrors.values(),checkedBonds.values(),{
      mirror:pickedMirrorAtom,bond:selectedBond,bondImage:selectedBondImage});
    return win.structuredClone({ordinal:draftView ? draft.ordinal : ordinal,camera:viewport.camera(),fields,panels,hidden,
      toolTab:toolPageEntries[inspectorTabs.current()][0],toolTasks:taskDeck.capture(),periodicView:capturePeriodicView(),
      vacuumCompression:vacuum.capture(),
      picked:picked && {id:String(picked.id),element:picked.element},pickedAtoms,scenePicks,boxPicking,dragPan,canvasToolsCollapsed,
      illustration:illustrations.capture(),atomGroups:atomRows.captureState(),appearance:{...appearance,styles:[...appearance.styles]},
      particleColors:selectionTools.captureColors(),atomOpacities:[...atomOpacities],bondOpacities:[...bondOpacities],
      outsideOverrides:outside.entries(),hiddenBonds:[...hiddenPrimaryBonds],lammpsSettings,cutoff:{uniform:uniformCutoff,angstrom:[...cutoffByUnits.angstrom],native:[...cutoffByUnits.native]}});
  }
  function sessionDraft(include) {
    if (!include || !draftView || !draft?.edited) return null;
    const {frame,base,original,initial,ordinal,removed,expansion}=draft;
    return {frame,base,original,initial,ordinal,removed,expansion,source:source.fingerprint};
  }
  async function writeSession(snapshot,copy,commit) {
    let id,oldId;
    try {
      if (copy) {
        id=win.crypto.randomUUID();
        await drafts.saveSession(storageKey,id,copy);
        snapshot.draftId=id;
      }
      oldId=commit(snapshot);
    } catch (error) {
      if (id) void drafts.deleteSession(storageKey,id).catch(()=>{});
      throw error;
    }
    if (oldId) void drafts.deleteSession(storageKey,oldId).catch(()=>{});
  }
  async function saveSession(include) {
    if (!storageKey || !active() || loading || editReview || sessionWriting) return;
    const snapshot=captureSession(),copy=sessionDraft(include);
    sessionWriting=true;
    if (copy) renderNav();
    try {
      await writeSession(snapshot,copy,state=>{
        const old=quickSession()?.draftId;
        win.localStorage.setItem(storageKey,JSON.stringify(state));
        return old;
      });
      if (disposed) return;
      if (sessionDialog.open) {refreshSessionList('quick');sessionStatus.textContent=copy ? '已保存视图和编辑副本。' : '已保存视图。';}
      message('已保存会话。可在「会话管理」选择「上次快速保存」进行恢复。');
    } catch {
      if (!disposed) {
        const error='当前存储空间不足，无法保存会话。';
        if (sessionDialog.open) sessionStatus.textContent=error;
        message(error,true);
      }
    }
    finally {sessionWriting=false;if (!disposed && copy) renderNav();}
  }
  const validSession=state=>Number.isSafeInteger(state?.ordinal) && state.ordinal>=0;
  function quickSession() {
    try {
      const state=storageKey && JSON.parse(win.localStorage.getItem(storageKey));
      return validSession(state) ? state : undefined;
    } catch { return undefined; }
  }
  function namedSessions() {
    try {
      const sessions = JSON.parse(win.localStorage.getItem(namedKey));
      return Array.isArray(sessions) ? sessions.filter(item=>typeof item?.id==='string' &&
        typeof item.name==='string' && validSession(item.state)) : [];
    } catch { return []; }
  }
  function refreshSessionList(select) {
    const entries = namedSessions().map(item => [item.id,item.name]);
    if (quickSession()) entries.unshift(['quick','上次快速保存']);
    sessionList.replaceChildren(...entries.map(([id,name]) => {
      const option = el('option','',name); option.value = id;
      if (id!=='quick') option.setAttribute('translate','no');
      return option;
    }));
    sessionList.value = entries.some(([id]) => id === select) ? select : entries[0]?.[0] || '';
    restoreNamed.disabled = forgetNamed.disabled = !sessionList.value;
    resetView.disabled = loading;
    describeSession();
  }
  function selectedSession() {
    return sessionList.value==='quick' ? quickSession() : namedSessions().find(item=>item.id===sessionList.value)?.state;
  }
  function describeSession() {
    const state=selectedSession();
    sessionContents.textContent=state ? (state.draftId ? '此会话包含视图和编辑副本。' : '此会话保存视图和工具设置。') : '';
  }
  async function saveNamedSession() {
    if (!active() || loading || editReview || sessionWriting) return;
    const name = sessionName.value.trim();
    if (!name) { sessionStatus.textContent = '请输入会话名称。'; return; }
    const sessions = namedSessions();
    const existing = sessions.find(item => item.name === name);
    if (existing && !win.confirm('更新「'+name+'」的已保存会话？')) return;
    if (!existing && sessions.length >= 20) { sessionStatus.textContent = '当前文件最多可保存 20 个命名会话。'; return; }
    const id = existing?.id || win.crypto.randomUUID();
    const snapshot=captureSession(),copy=sessionDraft(includeSessionDraft.checked);
    sessionWriting=true;
    if (copy) renderNav();
    try {
      await writeSession(snapshot,copy,state=>{
        const current=namedSessions(),prior=current.find(item=>item.id===id);
        if (!prior && current.length>=20) throw Error('Session limit');
        win.localStorage.setItem(namedKey,JSON.stringify([{id,name,state},...current.filter(item=>item.id!==id)]));
        return prior?.state.draftId;
      });
      if (!disposed) {refreshSessionList(id);sessionStatus.textContent=copy ? '已保存视图和编辑副本。' : '已保存「'+name+'」。';}
    } catch { sessionStatus.textContent = '存储空间不足，无法保存命名会话。'; }
    finally {sessionWriting=false;if (!disposed && copy) renderNav();}
  }
  function restoreNamedSession() {
    if (sessionWriting) return;
    const state=selectedSession();
    if (!state) return;
    discardExportReviews();
    sessionDialog.close(); clearScrub(); stopPlayback(); pendingSession = state;
    if (!indexing || count > state.ordinal) void restoreSession();
    else message('正在索引，已保存的位置就绪后会自动恢复。');
  }
  function deleteNamedSession() {
    if (sessionWriting) return;
    if (sessionList.value === 'quick') { resetSavedView(true); return; }
    const sessions = namedSessions(), row = sessions.find(item => item.id === sessionList.value);
    if (!row || !win.confirm('删除视图会话「'+row.name+'」？')) return;
    try { win.localStorage.setItem(namedKey,JSON.stringify(sessions.filter(item => item !== row))); }
    catch { sessionStatus.textContent = '当前无法删除会话。'; return; }
    if (row.state.draftId) void drafts.deleteSession(storageKey,row.state.draftId).catch(()=>{});
    refreshSessionList(); sessionStatus.textContent = '已删除「'+row.name+'」。';
  }
  function resetSavedView(deletingQuick) {
    if (sessionWriting) return;
    if (loading || !active()) { sessionStatus.textContent = '请等当前帧读取完成。'; return; }
    if (quickSession() && !win.confirm(deletingQuick
      ? '删除上次快速保存，并恢复当前帧的原始结构和默认设置？已有的编辑恢复点仍可使用。'
      : '恢复视图和导出默认设置，并清除上次快速保存？')) return;
    const restoreOrdinal=deletingQuick && draftView && draft ? draft.ordinal : ordinal;
    let restoredSource=sourceFrame;
    if (restoreOrdinal!==ordinal) {
      try { restoredSource=sourceIsLammps ? applyLammpsSettings(draft.base,lammpsSettings) : draft.base; }
      catch (error) { sessionStatus.textContent='无法恢复当前帧：'+errorText(error); return; }
    }
    const savedCopy=quickSession()?.draftId;
    try {
      win.localStorage.removeItem(storageKey);
    } catch { sessionStatus.textContent = '当前无法清除快速保存的设置。'; return; }
    if (savedCopy) void drafts.deleteSession(storageKey,savedCopy).catch(()=>{});
    cancelRecovery();
    pendingSession=null;
    clearScrub(); stopPlayback();
    if (deletingQuick) {
      clearEdit();
      if (restoreOrdinal!==ordinal) {
        ordinal=restoreOrdinal; sourceFrame=restoredSource;
        if (sourceIsLammps) { rawFrame=draft.base; lammpsPanel?.update(rawFrame); }
      }
      draft = isTrajectory ? null : newDraft(sourceFrame,ordinal);
      draftView = !isTrajectory;
    }
    const defaults=defaultAppearance(), bondAppearance=appearance.bond;
    Object.assign(bondAppearance,defaults.bond);
    Object.assign(appearance,defaults,{bond:bondAppearance});
    atomOpacities.clear();bondOpacities.clear();
    syncAppearanceControls();
    applySessionFields(viewFields,defaultViewFields);
    syncImageAspect();
    restorePeriodicView();
    vacuum.restore();
    setCanvasToolsCollapsed(false);
    applySessionPanels(defaultPanels);
    taskDeck.restore();
    inspectorTabs.select(0);
    if (!historyPane.hidden) setHistoryOpen(false,false);
    showInspector(true);
    mode=Number(measureMode.value);
    setDragPan(false); setPickMode(false);
    viewGuide.reset();
    resetSelection(); atomRows.restoreState();
    planeState=null; coordination=null;
    illustrations.restore();
    for (const key of ['angstrom','native']) {
      uniformCutoff[key]=0; cutoffByUnits[key].clear();
    }
    bondCache={}; visibilityCache={};
    outside.restore(); selectionTools.restore();
    customBatchEnd=false; updateBatchRange();
    discardExportReviews();
    if (deletingQuick) render();
    else { renderElements(true); renderAtom(); renderPlanePanel(); renderMeasure(); }
    renderCutoff('uniform'); viewport.reset();
    lastDisplay=displayState();
    refreshSessionList();
    sessionStatus.textContent=deletingQuick ? '已删除上次快速保存，已恢复原始结构和默认设置。'
      : '已恢复视图和导出默认设置。';
    message(sessionStatus.textContent);
  }
  async function openSessions() {
    if (sessionDialog.open || !storageKey || !active()) return;
    const visit=++sessionVisit;
    refreshSessionList(sessionList.value); sessionStatus.textContent = '';
    recoveryChoices.replaceChildren(); recoveryField.hidden=true;
    recoveryInfo.textContent = '正在检查自动保存的编辑副本…'; recoverCopy.disabled = true;
    sessionDialog.showModal();
    try {
      await draftSave;
      if (!visiting(visit)) return;
      const points = await drafts.list(storageKey);
      if (!visiting(visit)) return;
      recoveryChoices.replaceChildren(...points.map(point => {
        const label = new Date(point.saved).toLocaleString()+' · 第 '+(point.ordinal+1)+' 帧 · '+point.note;
        const option = el('option','',label); option.value = point.id; return option;
      }));
      recoveryInfo.textContent = points.length ? '已保存 '+points.length+' 个编辑恢复点（最多保留最近 8 个）。'
        : '此文件暂无自动保存的编辑副本。';
      recoverCopy.disabled = !points.length; recoveryField.hidden = !points.length;
    } catch { if (visiting(visit)) recoveryInfo.textContent = '当前无法读取编辑副本存储。'; }
  }
  function queueDraftSave(note) {
    if (!storageKey || !draft?.base) return;
    const {frame,base,ordinal,removed,expansion} = draft;
    const record = {id:win.crypto.randomUUID(),frame,ordinal,source:source.fingerprint,saved:Date.now(),
      removed,expansion,note,settings:lammpsSettings};
    draftSave = draftSave.catch(() => {}).then(async () => {
      if (!recoveryHashes.has(base)) recoveryHashes.set(base,sourceFrameHash(base,win.crypto));
      record.hash = await recoveryHashes.get(base);
      await drafts.save(storageKey,record);
    }).catch(() => {
      if (!disposed) message('编辑已应用。自动保存副本失败，可通过结构导出保存。',true);
    });
  }
  async function recoverDraft() {
    if (disposed || !sessionDialog.open || recoverCopy.disabled || !recoveryChoices.value) return;
    clearScrub(); stopPlayback();
    const visit=sessionVisit, attempt=++recoveryAttempt, request=frameRequest, id=recoveryChoices.value;
    const owns=()=>visiting(visit) && attempt===recoveryAttempt;
    const current=()=>owns() && id===recoveryChoices.value && request===frameRequest;
    sessionStatus.textContent=''; recoverCopy.disabled = true;
    try {
      const record = await drafts.load(storageKey,id);
      if (!current()) return;
      if (!Array.isArray(record?.frame?.atoms) || !Number.isSafeInteger(record.ordinal) || record.ordinal < 0)
        throw Error('该恢复点已不可用。');
      if (record.ordinal >= count)
        throw Error(indexing ? '请等这帧索引完成后再恢复。' : '当前轨迹已没有该帧。');
      const raw = await readFrame(record.ordinal);
      if (!current()) return;
      const currentHash = record.hash && await sourceFrameHash(raw,win.crypto);
      if (!current()) return;
      const knownFile = record.source && source.fingerprint;
      const changed = Boolean(knownFile && record.source !== source.fingerprint ||
        (record.hash ? currentHash !== record.hash : !knownFile));
      if (changed && !win.confirm('源帧已经变化或无法确认版本。仍将保存的几何恢复为独立编辑副本？')) return;
      if (draft?.edited && !win.confirm('用自动保存的工作副本替换当前编辑？')) return;
      if (!current()) return;
      discardExportReviews();
      sessionDialog.close(); pendingSession = null;
      const target=++frameRequest;
      if (!await loadFrame(record.ordinal,target,raw,{settings:record.settings,showSource:true}) ||
          disposed || target!==frameRequest || visit!==sessionVisit || attempt!==recoveryAttempt) return;
      draft=newDraft(sourceFrame,record.ordinal,raw);draftView=true;
      resetSelection();render();
      change(record.frame,-1,[],false,'恢复编辑副本',{removed:record.removed instanceof Map ? record.removed : new Map(),
        expansion:record.expansion?.copyIds instanceof Map ? record.expansion : null,fit:true,save:false});
      message(changed ? '已恢复旧几何为独立编辑副本。' : '已恢复自动保存的编辑副本：'+(record.note || '已保存版本'));
    } catch (error) { if (current()) sessionStatus.textContent = errorText(error); }
    finally { if (owns()) recoverCopy.disabled = false; }
  }
  function syncAppearanceControls() {
    const percent = fraction => String(Number((fraction*100).toPrecision(12)));
    atomScale.value = percent(appearance.size);
    backgroundMode.value = appearance.background; backgroundColor.value = appearance.custom;
    cellToggle.checked = appearance.cell.visible; viewport.showCell(appearance.cell.visible);
    cellColor.value = appearance.cell.color || '#79a8c7'; syncCellWidth(appearance.cell.width); syncCellOpacity(percent(appearance.cell.opacity));
    cellLine.value=appearance.cell.line;mirrorCellColor.value=appearance.cell.mirrorColor || '#657990';
    mirrorCellLine.value=appearance.cell.mirrorLine;cellDivisions.checked=appearance.cell.divisions;
    viewWrap.checked = appearance.wrap;
    studio.sync();
    atomOpacity.value=percent(appearance.atomOpacity);
    fixedLayerToggle.checked=appearance.fixedLayer.enabled;
    fixedLayerAxis.value=appearance.fixedLayer.axis;
    includePartial.checked=appearance.fixedLayer.includePartial;
    includeImmersedBonds.checked=appearance.fixedLayer.includeBonds;
    syncLiquidColors();
    ringColor.value=appearance.fixedRing.color;syncRingWidth(appearance.fixedRing.width);
    bondMaterial.value = appearance.bond.material; bondWidth.value = percent(appearance.bond.width);
    bondOpacity.value = percent(appearance.bond.opacity);
    bondColorMode.value = appearance.bond.scheme; bondColor.value = appearance.bond.color;
    bondColorField.hidden = appearance.bond.scheme !== 'uniform';
    renderAppearance(true);
  }
  async function restoreSession() {
    const snapshot = pendingSession;
    if (!snapshot || !count || (indexing && snapshot.ordinal >= count)) return false;
    pendingSession = null;
    let savedDraft;
    if (typeof snapshot.draftId==='string') {
      const request=frameRequest;
      try {savedDraft=await drafts.loadSession(storageKey,snapshot.draftId);}
      catch {if (!disposed && request===frameRequest && !pendingSession) message('无法读取会话的编辑副本。',true);return false;}
      if (disposed || request!==frameRequest || pendingSession) return false;
      if (savedDraft?.ordinal!==snapshot.ordinal || !Array.isArray(savedDraft.frame?.atoms) || !Array.isArray(savedDraft.original?.atoms)) {
        message('此会话的编辑副本不可用。',true);return false;
      }
    }
    const knownPanels=new Set(sessionPanels.values());
    let legacyTitle;
    if (Array.isArray(snapshot.panels) && snapshot.panels.some(row=>Array.isArray(row) && !knownPanels.has(row[0]))) {
      const request=frameRequest;
      try { legacyTitle=await win.rdtLocale?.englishLookup(); } catch { /* The canonical panel keys still work. */ }
      if (disposed || request!==frameRequest || pendingSession) return false;
    }
    const previousDraft=draft;
    const requested=Number.isSafeInteger(snapshot.ordinal) ? Math.max(0,snapshot.ordinal) : 0;
    const target=Math.min(requested,count-1);
    const restoreDraftView=draftView && previousDraft?.ordinal===target;
    if (savedDraft && requested!==target) {message('保存副本对应的帧超出当前轨迹范围。',true);return false;}
    const settings=sourceIsLammps && (savedDraft || !previousDraft?.edited) && snapshot.lammpsSettings || lammpsSettings;
    const settingsChanged=settings!==lammpsSettings;
    if (!(restoreDraftView && ordinal===target && !settingsChanged)) {
      const raw=sourceIsLammps && ordinal===target ? rawFrame : undefined;
      if (!await loadFrame(target,undefined,raw,{settings,showSource:true})) return true;
    }
    // The session can finish restoring asynchronously, even for the same
    // ordinal. Imports of saved field values do not emit input/change events.
    discardExportReviews();
    if (savedDraft) {
      draft=newDraft(savedDraft.original,target,savedDraft.base ?? rawFrame ?? sourceFrame);
      draftView=true;
      draft.initial={...savedDraft.initial,frame:draft.original,removed:new Map(),expansion:null,selected:-1,checked:[]};
      draft.undo.push({...draft.initial,label:'恢复会话的编辑副本'});
      draft.frame=savedDraft.frame;draft.edited=true;
      draft.removed=savedDraft.removed instanceof Map ? savedDraft.removed : new Map();
      draft.expansion=savedDraft.expansion?.copyIds instanceof Map ? savedDraft.expansion : null;
    } else if (restoreDraftView) {
      if (!settingsChanged) draft=previousDraft;
      else if (isTrajectory) draft=newDraft(sourceFrame,ordinal);
      draftView=true;
    }
    resetSelection();
    for (const key of ['angstrom','native']) {
      const uniform = snapshot.cutoff?.uniform?.[key];
      uniformCutoff[key]=Number.isFinite(uniform) && uniform>=0 ? uniform : 0;
      const entries = snapshot.cutoff?.[key];
      cutoffByUnits[key].clear();
      if (Array.isArray(entries)) for (const entry of entries) {
        if (!Array.isArray(entry)) continue;
        const [pair,value]=entry;
        if (typeof pair==='string' && Number.isFinite(value) && value>=0) cutoffByUnits[key].set(pair,value);
      }
    }
    loadAppearance(snapshot.appearance); syncAppearanceControls();
    illustrations.restore(snapshot.illustration);
    atomOpacities=readOpacityOverrides(snapshot.atomOpacities);bondOpacities=readOpacityOverrides(snapshot.bondOpacities);
    bondCache = {}; visibilityCache = {};
    syncSubcellFilter();applySessionFields(sessionFields,snapshot.fields);syncImageAspect();
    restorePeriodicView(snapshot.periodicView,snapshot.fields);
    vacuum.restore(snapshot.vacuumCompression);
    const legacyAngle=Number(snapshot.fields?.rotationAngle);
    if (snapshot.fields?.rotationAngle && snapshot.fields.rotationAngle!=='custom' && Number.isFinite(legacyAngle))
      customAngle.value=String(legacyAngle);
    setCanvasToolsCollapsed(typeof snapshot.canvasToolsCollapsed==='boolean' ? snapshot.canvasToolsCollapsed : undefined);
    const restoreSolo=solo.checked;
    applySessionPanels(snapshot.panels,legacyTitle);
    taskDeck.restore(snapshot.toolTasks,!snapshot.toolTasks);
    const tabId=Number.isInteger(snapshot.toolTab) ? ['display','edit','analysis','export'][snapshot.toolTab] : snapshot.toolTab;
    const legacySelection=tabId==='analysis' && snapshot.toolTasks?.analysis==='selection';
    if (legacySelection) selectionTools.panel.open=true;
    if (tabId) inspectorTabs.select(toolPageEntries.findIndex(([key])=>key===(legacySelection?'atoms':tabId)));
    if (!historyPane.hidden) setHistoryOpen(false,false);
    toolPages[inspectorTabs.current()].open=true;
    const hidden = new Set(Array.isArray(snapshot.hidden) ? snapshot.hidden : []);
    for (const atom of active().atoms) if (hidden.has(String(atom.id))) hiddenAtoms.add(atom.id);
    for (const key of Array.isArray(snapshot.hiddenBonds) ? snapshot.hiddenBonds : [])
      if (typeof key === 'string') hiddenPrimaryBonds.add(key);
    mode = Number(measureMode.value);
    customBatchEnd = batchEnd.value !== String(count);
    updateBatchRange(); msd.restore(); rdf.restore(snapshot.fields?.['rdf-thirds']);paths.restore();lammpsProperties?.restore(snapshot.fields?.['lammpsProperties-property']);
    outside.restore(snapshot.outsideOverrides);selectionTools.restore(snapshot.particleColors);
    selected=active().atoms.findIndex(atom=>String(atom.id)===snapshot.picked?.id && atom.element===snapshot.picked?.element);
    const savedAtoms=new Set(Array.isArray(snapshot.pickedAtoms) ? snapshot.pickedAtoms : []);
    for (const [i,atom] of active().atoms.entries()) {
      if ((i===selected || savedAtoms.has(visibilityAtomKey(atom))) && !atomHidden(atom)) checkedAtoms.add(i);
    }
    if (!checkedAtoms.has(selected)) selected=-1;
    const displayed=displayedFrame();
    outside.setFrame(displayed);
    const {mirrors,edges,mirror,edge}=readScenePicks(displayed.atoms,snapshot.scenePicks,()=>renderedBonds(displayed).bonds);
    for (const pick of mirrors) {
      const record=outside.atom(pick.index,pick.shift);
      if (record) checkedMirrors.set(imagePickKey(pick.index,pick.shift),{...pick,record});
    }
    for (const pick of edges)
      checkedBonds.set(bondPickKey(pick.bond,pick.shift),{...pick,record:outside.bond(pick.bond,pick.shift)});
    const focusMirror=mirror && checkedMirrors.get(imagePickKey(mirror.index,mirror.shift));
    const focusEdge=edge && checkedBonds.get(bondPickKey(edge.bond,edge.shift));
    if (selected>=0) activateAtom(selected);
    else if (focusMirror) activateMirror(focusMirror);
    else if (focusEdge) activateBond(focusEdge);
    else focusRemainingPick();
    solo.checked=restoreSolo && selectedAtomIndices().size>0;
    setPickMode(snapshot.boxPicking===true); setDragPan(snapshot.dragPan===true);
    atomRows.restoreState(snapshot.atomGroups);
    renderElements(true); renderCutoff('uniform'); render();
    if (snapshot.camera && requested === ordinal) viewport.setCamera(snapshot.camera);
    message(savedDraft ? (savedDraft.source && source.fingerprint && savedDraft.source!==source.fingerprint
      ? '源文件版本已变化。已恢复会话中保存的独立编辑副本。' : '已恢复会话的视图和编辑副本。')
      : requested!==ordinal ? '已恢复会话。原位置超出当前轨迹范围，已定位到最后一帧。' : '已恢复上次保存的会话。');
    return true;
  }
  function clearEdit() {
    if (!editReview) return;
    const {showFrame,anchor,base,camera}=editReview;
    editReview=null; editBox.hidden=true;acceptEdit.disabled=true;
    // A preview replaces the bond cache, not the selection on its base frame.
    // Rebind only still-selected image keys when returning to that same frame.
    if (showFrame && active()===base && checkedBonds.size) {
      const displayed=displayedFrame(),picks=[...checkedBonds.values()];
      const focus=selectedBond && bondPickKey(selectedBond,selectedBondImage);
      outside.setFrame(displayed);checkedBonds.clear();
      restoreBondPicks(displayed,picks);
      const pick=checkedBonds.get(focus);
      if (pick) {selectedBond=pick.bond;selectedBondImage=pick.shift;selectOutside(pick.record);}
    }
    renderNav();
    if (showFrame) {
      renderLegend(active()); renderCoordination(); renderVisual();
      if (active()===base) viewport.setCamera(camera);
      else if (anchor!==atomForm) viewport.fit();
    }
  }
  function cancelEditPreview() {
    clearEdit();modeling.clearPreview();render();
    message('已取消预览，工作副本未改变。');
  }
  // Keep the decision available when the originating task is no longer
  // visible, including a phone-width drawer and the operation history.
  function placeEditPreview() {
    const anchor=editReview?.anchor;
    if (!anchor) return;
    const inline=!!anchor.getClientRects().length;
    editBox.classList.toggle('swb-inline-edit-review',inline);
    if (inline && anchor.nextElementSibling!==editBox) anchor.after(editBox);
    if (!inline && editBox.parentElement!==root) columns.before(editBox);
  }
  function syncEditDecision() {
    acceptEdit.disabled=!editReview?.ready || editReview.anchor===rigid.panel && !rigid.canApply();
  }
  function previewEdit(frame,text,{index=selected,showFrame=false,showImages=false,highlighted,anchor,removed,historyAction}={}) {
    clearReview();
    const base=active();
    const camera=editReview?.showFrame && editReview.base===base ? editReview.camera : viewport.camera();
    const pending=editReview={base,frame,index,showFrame,showImages,highlighted,anchor,camera,removed,historyAction,ready:false};
    acceptEdit.disabled=true;
    try {
      editSummary.textContent = text;
      editBox.classList.toggle('swb-inline-edit-review',Boolean(anchor));
      if (anchor) anchor.after(editBox);
      else columns.before(editBox);
      editBox.hidden = false;
      renderNav();
      if (showFrame) {
        renderLegend(frame);renderCoordination();renderVisual();
        if (anchor!==atomForm && (!highlighted || anchor===rigid.panel)) viewport.fit();
        viewport.flushPreview();
      }
      if (editReview!==pending) return;
      pending.ready=true;syncEditDecision();
      acceptEdit.focus({preventScroll:true});
    } catch (error) {
      if (editReview===pending) clearEdit();
      const reason=errorText(error);
      message(englishAudit() ? 'Preview cancelled. Working copy unchanged. '+(win.rdtLocale?.text?.(reason) ?? reason)
        : '已取消预览，工作副本未改变。'+reason,true);
    }
  }
  function commitEdit() {
    const pending = editReview;
    if (!pending?.ready || !editable() || active() !== pending.base) { clearEdit(); return; }
    if (pending.anchor===rigid.panel && !rigid.canApply()) return;
    const addedCell=!pending.base.cell && Boolean(pending.frame.cell);
    if (doping && pending.anchor===doping.previewAnchor) doping.applied(pending.frame);
    change(pending.frame,pending.index,[],false,pending.anchor===cellForm ? '修改晶胞或周期坐标' : editSummary.textContent.slice(0,100),
      {removed:pending.removed,historyAction:pending.historyAction,fit:pending.anchor===cellForm || pending.anchor===rigid.panel,beforeCamera:pending.camera});
    if (addedCell) {
      appearance.cell.visible=cellToggle.checked=true;
      viewport.showCell(true);
      if (exportFormat.value==='xyz') {exportFormat.value='extxyz';syncExportFormat();}
      lastDisplay=displayState();
      message('晶胞已应用到编辑副本。导出 '+exportFormat.selectedOptions[0].textContent+' 时会使用新晶胞。');
    }
  }
  function renderPosition(position, values = atomBasis === 'fractional' ? atomTransform.toFractional(position) : position) {
    positionBasis.value = atomBasis;
    const labels = atomBasis === 'fractional' ? CELL_AXES : AXES;
    pos.values.forEach((node, i) => { node.parentElement.firstElementChild.textContent = labels[i]; });
    coordinateHint.textContent = atomBasis === 'fractional' ? '无量纲；相对于当前晶胞及原点。' : `长度单位：${unitsLabel(active())}`;
    writeVector(pos.values, values);
  }
  function switchAtomBasis() {
    const basis = positionBasis.value, atom = active()?.atoms[selected];
    if (!atom || basis === atomBasis) return;
    try {
      if (!atomTransform) throw new Error('当前结构没有可用晶胞，不能切换为分数坐标。');
      const values = readVector(pos.values);
      if (!values.every(Number.isFinite)) throw new Error('请先补全当前坐标。');
      const unchanged = displayedPosition?.every((value, i) => pos.values[i].value === value);
      const position = unchanged ? atom.position : atomBasis === 'fractional' ? atomTransform.toCartesian(values) : values;
      const targetValues = basis === 'fractional' ? atomTransform.toFractional(position) : position;
      atomBasis = basis;
      renderPosition(position, targetValues);
      displayedPosition = unchanged ? pos.values.map(node => node.value) : null;
    } catch (error) { positionBasis.value = atomBasis; message(errorText(error), true); }
  }
  function renderNav() {
    renderReadTools();
    stylePresets.update();
    trajectoryEventPanel.update();
    solventShell.update();
    hydrogen.update();
    const unavailable = !count || draftView;
    ordinalInput.max = slider.max = count || 1;
    ordinalInput.disabled = slider.disabled = go.disabled = unavailable;
    stepInput.disabled = seek.disabled = unavailable;
    prev.disabled = unavailable || ordinal <= 0;
    next.disabled = unavailable || ordinal >= count - 1;
    play.disabled = unavailable || count < 2;
    play.textContent = playing ? '暂停' : '播放';
    play.setAttribute('aria-pressed', String(playing));
    feedbackToggle.hidden=!draftView&&!feedbackOn;
    feedbackToggle.disabled=!feedbackOn&&(!editable()||Boolean(editReview));
    feedbackView?.update();
    copy.hidden = !isTrajectory || draftView;
    copy.disabled = loading || !sourceFrame;
    switchView.hidden = !isTrajectory || !draft;
    switchView.textContent = draftView ? '返回轨迹' : '查看编辑副本';
    renderHistory();
    exportButton.disabled = loading || !active() || exporting || Boolean(editReview) || typeof onExport !== 'function';
    inspectPrevious.disabled=restorePrevious.disabled=loading || !active() || exporting || Boolean(editReview);
    renderImageSize();
    exportSource.textContent=active() ? [draftView ? '当前工作副本' : '原始轨迹 · 当前帧',
      `${active().atoms.length} 个原子`,expansion()?.bounds.map(([lo,hi])=>hi-lo).join(' × ')].filter(Boolean).join(' · ') : '';
    exportFormat.disabled = destination.disabled = exportPrecision.disabled = exporting || Boolean(batchJob) || batchWriting;
    cp2kExportFields.hidden=exportFormat.value!=='cp2k';
    for (const group of [currentInputButtons,calculationInputButtons]) {
      for (const [engine,control] of Object.entries(group))
        control.disabled=!canGenerate(engine) || !guardInput(active());
    }
    energyButton.disabled=!guardInput(active());
    campaignButton.disabled=loading || !active() || Boolean(editReview);
    compareDraftButton.disabled=!editable() || Boolean(editReview);
    rigid.update();
    syncEditDecision();
    changeReport.disabled=editReport.disabled=compareDraftButton.disabled;
    editReport.hidden=!draftView;
    comparison.updateDraft(!compareDraftButton.disabled);
    updateProject.disabled=loading || !active() || Boolean(editReview) || !projectPath.value.trim();
    computeNeighbors.disabled = loading || Boolean(editReview?.showFrame) || !active()?.atoms[selected];
    renderPlanePanel();
    msd.update(count);
    rdf.update(count);
    xrd.update();
    lammpsProperties?.update(count);
    doping?.update();
    selectionTools.update(); paths.update(); modeling.update(); adsorption.update(); matching.update(); defects.update(); recipes.update(); water.update(); symmetry.update(); exportChecks.update(); preflight.update(); environment.update(); network.update();
    updateBatchRange();
    const showingCopy=draftView && (isTrajectory || draft?.edited);
    const analysisCaption=!active() ? '正在准备结构数据。' : showingCopy && isTrajectory
      ? '当前显示工作副本。本帧工具读取副本，轨迹统计仍读取源文件。'
      : showingCopy ? '当前显示编辑后的单帧结构。本帧工具读取副本，RDF 读取原始结构。'
        : isTrajectory ? '当前显示原始轨迹。'
        : '当前显示单帧结构。';
    if (analysisContext.dataset.caption!==analysisCaption) {
      analysisContext.dataset.caption=analysisCaption;
      analysisContext.textContent=analysisCaption;
    }
    analysisOverview.classList.toggle('is-draft',Boolean(showingCopy));
    analysisOriginal.hidden=!isTrajectory || !draftView;
    entryGuidance.update();
    for (const {node,kind} of analysisSources) {
      const label=kind==='comparison' ? isTrajectory ? '原始轨迹与对比文件' : '原始结构与对比文件'
        : kind==='source' ? '原始轨迹'
        : showingCopy ? '当前工作副本' : isTrajectory ? '原始轨迹 · 当前帧' : '原始结构';
      const frame=kind==='source' || kind==='comparison' ? sourceFrame : active();
      const note=kind==='hydrogen' && isTrajectory ? '占据率读取原始轨迹' : '';
      const caption=frame ? [label,note,unitsLabel(frame)].filter(Boolean).join(' · ') : '';
      if (node.dataset.caption!==caption) {node.textContent=caption;node.dataset.caption=caption;}
    }
    saveQuick.disabled=saveSessionButton.disabled=saveNamed.disabled=sessionWriting || loading || !active() || Boolean(editReview);
    includeSessionDraft.disabled=sessionWriting || !draftView || !draft?.edited || Boolean(editReview);
    manageSessions.disabled = !active() || loading;
  }
  function renderAtom(keepFields = false) {
    const frame = active(), atom = frame?.atoms[selected];
    atomNumber.max = frame?.atoms.length || 1;
    atomNumber.disabled = atomGo.disabled = loading || !frame?.atoms.length;
    atomNumber.value = atom ? selected + 1 : '';
    atomForm.hidden = !atom;
    editFrameHere.hidden = !atom || !isTrajectory || draftView;
    editFrameHere.disabled = loading;
    atomPositionStatus.textContent = !atom ? '从原子表或画布选择一个原子。' : !editable()
      ? '当前显示轨迹原帧。复制此帧后可填写新坐标。' : '';
    atomPositionStatus.hidden = !atomPositionStatus.textContent;
    const canSetConstraint = Boolean(atom) && editable() && (!latticeConstraints || Boolean(frame?.cell));
    atomConstraints.disabled = !canSetConstraint;
    constraintsInfo.textContent = canSetConstraint ? maskHint : !atom ? '请先选择一个原子。'
      : isTrajectory && !draftView ? '复制当前帧后可编辑约束。' : '当前结构无法编辑约束。';
    atomFields.disabled = !editable(); add.hidden = !editable();
    positionBasis.disabled = loading;
    const state = constraintState(atom);
    const mask = state === 'unknown' ? '' : ` · ${maskAxes.map((axis, i) => `${axis}=${atom.movable[i] ? 'T' : 'F'}`).join(' ')}`;
    const cifOrigin = atom?.cifSite ? ` · CIF 导入位点 ${atom.cifSite} · 操作 ${atom.cifOperation}` : '';
    atomInfo.textContent = atom ? `#${selected + 1} · ${atom.element} · ID ${atom.id} · ${CONSTRAINTS[state]}${mask}${cifOrigin}` : '未选择原子';
    constraintTarget.hidden=!atom;
    constraintTarget.textContent=atom ? `#${selected+1} · ${atom.element ?? '未识别'} · ID ${atom.id} · ${CONSTRAINTS[state]}` : '';
    atomDumpProperties.replaceChildren();
    if (!frame?.lammps && atom?.velocity && frame.velocityUnit) {
      const unit=({'angstrom/fs':'Å/fs','angstrom/ps':'Å/ps','direct/step':'Direct/step'})[frame.velocityUnit]??frame.velocityUnit;
      const info=el('div');
      info.append(el('span','','速度'),doc.createTextNode('  ['+atom.velocity.map(fmt).join(', ')+']  ('+unit+')'));
      atomDumpProperties.append(info);
    }
    if (frame?.lammps && atom) {
      const native = frame.sourceUnits || '?';
      const velocityUnit = ({metal:'Å/ps', real:'Å/fs'})[native] || native;
      const chargeUnit = ['metal','real'].includes(native) ? 'e' : native;
      for (const [label, value, unit] of [
        ['分子 ID', atom.moleculeId, ''], ['电荷', atom.charge, chargeUnit],
        ['速度', atom.velocity, velocityUnit], ['逐原子力', atom.force, frame.forceUnit || native]
      ]) {
        if (value === undefined) continue;
        const row = el('div'), key = el('span','',label);
        const number = Array.isArray(value) ? '['+value.map(fmt).join(', ')+']' : String(value);
        row.append(key, doc.createTextNode('  '+number+(unit ? '  ('+unit+')' : '')));
        atomDumpProperties.append(row);
      }
    }
    atomDumpProperties.hidden = !atomDumpProperties.childElementCount;
    if (!atom) return;
    fixAtom.disabled = state === 'fixed'; freeAtom.disabled = state === 'free'; clearAtomConstraints.disabled = state === 'unknown';
    movable.forEach((node, i) => { node.checked = state === 'unknown' || atom.movable[i]; });
    if (keepFields) return;
    atomTransform = null; displayedPosition = null;
    if (frame?.cell) {
      try { atomTransform = coordinateTransform(frame.cell, frame.origin); } catch { /* Invalid cell only disables fractional view. */ }
    }
    positionBasis.options[1].disabled = !atomTransform;
    if (!atomTransform) atomBasis = 'cartesian';
    atomElement.value = atom.element ?? '';
    atomType.value = atom.type ?? '';
    atomLabel.value = atom.label ?? '';
    try { renderPosition(atom.position); }
    catch { atomBasis = 'cartesian'; renderPosition(atom.position); }
    displayedPosition = pos.values.map(node => node.value);
  }
  function renderCell() {
    const frame = active();
    cellForm.hidden=!frame || (!editable() && !frame.cell);
    addCellShortcut.hidden=Boolean(frame?.cell) || !frame || !['xyz','extxyz'].includes(source.format);
    cellFields.disabled = !editable();
    cellButtons.hidden = !editable();
    removeCell.disabled = !frame?.cell;
    wrapCell.disabled = !frame?.cell || !knownPeriodicAxes(frame).some(Boolean);
    preservePosition.value=frame?.cell ? '' : 'cartesian';
    preservePosition.options[2].disabled = !frame?.cell;
    const layout = frame?.source?.cellLayout ?? frame?.cellLayout ?? source.cellLayout;
    const layoutName = layout ? LAYOUT_NAMES.get(layout) ?? String(layout) : '';
    const known = frame?.pbcKnown?.map(v => v === true);
    cellInfo.textContent = frame?.cell ? `晶胞向量按行排列 · ${unitsLabel(frame)}${layoutName ? ` · 源晶胞：${layoutName}` : ''}${known?.some(v => !v) ? ' · 部分或全部 PBC 未确认' : ''}` : '无晶胞';
    if (!frame) return;
    matrix.forEach((vector, i) => writeVector(vector.values, (frame.cell || IDENTITY)[i]));
    writeVector(origin.values, frame.origin || [0, 0, 0]);
    pbc.forEach((node, i) => {
      const known = frame.pbcKnown?.[i] ?? !frame.lammps;
      node.value = known ? (frame.pbc?.[i] ? 'yes' : 'no') : 'unknown';
    });
  }
  function syncChoice(select, entries) {
    const prior = select.value;
    if (select.options.length === entries.length && entries.every(([value], i) => select.options[i].value === value)) return;
    select.replaceChildren(...entries.map(([value, label]) => {
      const option = el('option', '', label); option.value = value; return option;
    }));
    if (entries.some(([value]) => value === prior)) select.value = prior;
  }
  function filterInfo(includeLayer = true) {
    const frame = active(), element = filterElement.value, constraint = filterConstraint.value, id = filterId.value.trim();
    if (visibilityCache.frame !== frame || visibilityCache.element !== element ||
        visibilityCache.constraint !== constraint || visibilityCache.id !== id) {
      const atoms = frame?.atoms ?? [];
      const filtered = Boolean(element || constraint || id);
      let indices = filtered ? matchingAtoms(atoms, {element, constraint}) : null;
      if (id) indices = indices.filter(i => String(atoms[i].id).includes(id));
      visibilityCache = {frame, element, constraint, id, indices, visible:filtered ? new Set(indices) : null};
    }
    const layer = includeLayer && layerMode.value === 'only' && activePlane();
    if (!layer) return visibilityCache;
    if (layerFilterCache.base !== visibilityCache || layerFilterCache.layer !== layer) {
      const visible = visibilityCache.visible;
      const indices = [...layer.matching].filter(i => !visible || visible.has(i));
      layerFilterCache = {...visibilityCache, base:visibilityCache, layer, indices, visible:new Set(indices)};
    }
    return layerFilterCache;
  }
  function displayedAtoms() {
    const {frame, indices, visible} = filterInfo(false);
    if (!hiddenAtoms.size) return visible;
    const atoms = frame?.atoms ?? [];
    const candidates = indices ?? atoms.map((_, i) => i);
    return new Set(candidates.filter(i => !hiddenAtoms.has(atoms[i].id)));
  }
  function atomHidden(atom) {
    return hiddenAtoms.has(atom.id) || Boolean(outside.hiddenPrimaryAtom(atom));
  }
  function restoreTableAtoms() {
    if (loading || editReview?.showFrame) return;
    const before=visibilityState();
    const removed=outside.removeHidden('atom');
    if (hiddenAtoms.size || removed || solo.checked) recordHistory({visibility:before,label:'显示所有隐藏原子'});
    hiddenAtoms.clear();restorationAtoms.clear();solo.checked=false;
    renderMeasure();
  }
  function unhideAtoms(atoms) {
    for (const atom of atoms) {
      restorationAtoms.delete(atom.id);
      hiddenAtoms.delete(atom.id);
      const prior=outside.hiddenPrimaryAtom(atom);
      if (prior) outside.remove(prior);
    }
  }
  function setAtomsHidden(indices,hidden) {
    const frame=active();
    if (!frame || loading || editReview) return;
    const targets=new Set([...indices].filter(index=>frame.atoms[index] && atomHidden(frame.atoms[index])!==hidden));
    if (!targets.size) return;
    const atoms=[...targets].map(index=>frame.atoms[index]);
    const label=atomActionLabel(hidden ? '隐藏原子' : '显示原子',atoms);
    recordHistory({visibility:visibilityState(),picks:pickHistoryState(),label});
    if (hidden) {
      for (const index of targets) {hiddenAtoms.add(frame.atoms[index].id);checkedAtoms.delete(index);}
      for (const [key,pick] of checkedMirrors) if (targets.has(pick.index)) checkedMirrors.delete(key);
      for (const [key,{bond}] of checkedBonds) if (targets.has(bond.i) || targets.has(bond.j)) checkedBonds.delete(key);
      if (targets.has(selected) || targets.has(pickedMirrorAtom?.index)) focusRemainingPick();
    } else unhideAtoms(atoms);
    renderMeasure();message(label);
  }
  function atomActionLabel(action,atoms) {
    const elements=new Set(atoms.map(atom=>atom.element).filter(Boolean));
    return `${action} · ${atoms.length} 个原子`+(elements.size===1 ? ' · '+[...elements][0] : '');
  }
  let tableCatalog;
  function atomTableSource(frame,indices) {
    const removed=draftView && draft?.removed;
    if (!removed?.size) return tableCatalog={frame,atoms:frame?.atoms ?? [],indices};
    if (tableCatalog?.frame===frame && tableCatalog.removed===removed && tableCatalog.match===indices)
      return tableCatalog;
    const records=[...removed.values()],deleted=records.map(record=>record.atom);
    const count=frame.atoms.length;
    const atoms=[...frame.atoms,...deleted];
    const indexByAtom=new Map(atoms.map((atom,index)=>[atom,index]));
    let allowed;
    if (indices) {
      const matches=matchingAtoms(deleted,{element:filterElement.value,constraint:filterConstraint.value});
      const id=filterId.value.trim();
      allowed=new Set([...indices,...matches.filter(i=>!id || String(deleted[i].id).includes(id)).map(i=>i+count)]);
    }
    const filtered=atomOrderWithRemoved(frame.atoms,records).map(atom=>indexByAtom.get(atom)).filter(i=>!allowed || allowed.has(i));
    return tableCatalog={frame,removed,match:indices,atoms,indices:filtered};
  }
  let mappedSubcells,subcellById;
  function syncSubcellFilter() {
    const layout=expansion();
    if (mappedSubcells!==layout || !subcellById) {
      mappedSubcells=layout;
      subcellById=new Map();
      for (const [cell,ids] of layout?.copyIds ?? []) for (const id of ids) subcellById.set(id,cell);
      for (const id of layout?.originalSlots?.keys() ?? []) subcellById.set(id,'0,0,0');
    }
    const cells=[...(layout?.copyIds.keys() ?? [])];
    if (layout?.originalSlots?.size && !layout.copyIds.has('0,0,0')) cells.push('0,0,0');
    const manual=layout && (active().atoms.some(atom=>!subcellById.has(atom.id)) ||
      [...draft.removed.keys()].some(id=>!subcellById.has(id)));
    syncChoice(filterSubcell,[['','全部子胞'],...cells.map(key=>[key,'['+key.replaceAll(',',', ')+']']),
      ...(manual ? [['unassigned','手动添加']] : [])]);
    subcellField.hidden=!layout;
    return layout ? atom=>subcellById.get(atom.id) ?? 'unassigned' : null;
  }
  function selectedRestoration() {
    const frame=active(), atoms=tableCatalog?.frame===frame ? tableCatalog.atoms : frame?.atoms;
    if (!atoms || !restorationAtoms.size) return [];
    const indices=[];
    for (let i=0;i<atoms.length;i++) if (restorationAtoms.has(atoms[i].id)) indices.push(i);
    return indices;
  }
  function selectedTableAtoms(restoration=selectedRestoration()) {
    const included=i=>!tableMatches || tableMatches.has(i);
    const restore=restoration.filter(included);
    return {visible:[...checkedAtoms].filter(included),restore,hidden:restore.filter(i=>i<active().atoms.length)};
  }
  function setTableChecks(indices,checked,focusIndex) {
    const frame=active(), atoms=tableCatalog?.atoms;
    if (!frame || !atoms || loading || editReview) return;
    const before=pickHistoryState(),visible=[];
    for (const i of indices) {
      const atom=atoms[i];
      if (!atom) continue;
      if (i>=frame.atoms.length || atomHidden(atom)) {
        if (checked) restorationAtoms.add(atom.id);
        else restorationAtoms.delete(atom.id);
      } else visible.push(i);
    }
    if (visible.length) setAtomChecks(visible,checked,focusIndex,before);
    else {recordPickHistory(before,checked ? '选择原子' : '取消原子选择');renderAtomTable();}
  }
  function renderAtomTable() {
    const checked=selectedAtomIndices();
    solo.disabled=!checked.size;
    if (solo.disabled && solo.checked) {
      solo.checked=false;
      // The pick snapshot already includes solo. Clearing the final atom must
      // not generate a second display-undo step when the panel redraws.
      if (lastDisplay?.fields.solo) lastDisplay={...lastDisplay,fields:{...lastDisplay.fields,solo:false}};
    }
    if (inspectorShell.hidden || inspector.hidden || !atomTablePage.classList.contains('is-active')) return;
    const {frame,indices}=filterInfo(), table=atomTableSource(frame,indices);
    const {primary,mirrors}=outside.records(), busy=loading || Boolean(editReview);
    const subcells=syncSubcellFilter(), restore=selectedRestoration();
    const tableChecked=restore.length ? new Set([...checked,...restore]) : checked;
    const status=filterAtomStatus.value,cell=filterSubcell.value;
    const candidates=status || cell ? (table.indices ?? [...table.atoms.keys()]).filter(i=>{
      if (cell && subcells?.(table.atoms[i])!==cell) return false;
      if (status==='selected') return tableChecked.has(i);
      if (status==='deleted') return i>=frame.atoms.length;
      if (status==='hidden') return i<frame.atoms.length && atomHidden(table.atoms[i]);
      return true;
    }) : table.indices;
    if (lastTableCandidates!==candidates) {
      lastTableCandidates=candidates;
      tableMatches=candidates ? new Set(candidates) : null;
    }
    const {count,available,checkedPrimaryCount,selectable}=atomRows.render(table.atoms,candidates,{
      checked:tableChecked,checkedPrimary:checkedAtoms,selected:selected>=0 ? selected : pickedMirrorAtom?.index,subcells,
      scope:atomPickScope,hiddenIds:hiddenAtoms,primaryHidden:primary,mirrors,identity:visibilityAtomKey,
      constraint:atom=>CONSTRAINTS[constraintState(atom)],color:element=>appearance.styles.get(element)?.color ?? elementStyle(element).color,
      liveCount:frame?.atoms.length ?? 0,editable:editable(),busy,reveal:revealAtomGroup});
    tableSelectable=selectable;
    tableSelectAll.disabled=busy || checkedPrimaryCount===available;
    tableDeselectAll.disabled=busy || !tableChecked.size;
    const single=singleAtomAnchor();
    selectFamily.disabled=busy || single<0 || sameSourcePicks(single).length<2;
    selectEquivalent.disabled=busy || single<0 || !symmetry?.orbitsFor(frame);
    const targets=selectedTableAtoms(restore);
    for (const [control,label,total,disabled] of [
      [hideChecked,'隐藏选中原子',targets.visible.length,busy],
      [deleteChecked,'删除选中原子',targets.visible.length+targets.hidden.length,busy || !editable()],
      [restoreChecked,'还原选中原子',targets.restore.length,busy]
    ]) {
      control.disabled=disabled || !total;
      const text=total ? `${label} (${total})` : label;
      if (control.dataset.count!==text) {control.textContent=text;control.dataset.count=text;}
    }
    showAll.disabled=busy || !hiddenAtoms.size && !solo.checked && !primary.size && !mirrors.size;
    const statusText=count ? `${count} 个匹配 · 已选 ${tableChecked.size}` : '没有匹配原子';
    if (tableStatus.textContent!==statusText) tableStatus.textContent=statusText;
    revealAtomGroup=false;
  }
  function renderBatch() {
    const n=active()?.atoms.length ?? 0;
    const targets=batchConstraintTargets();
    const matched=targets?.size ?? targets?.length ?? n;
    batchResult.textContent = `匹配 ${matched} / ${n} 个原子${!editable() && active() ? ' · 只读；复制当前帧后可编辑。' : ''}`;
    batchControls.disabled = !editable() || (latticeConstraints && !active()?.cell);
    batchApply.disabled = !matched;
  }
  function batchConstraintTargets() {
    return batchScope.value==='selected' ? selectedAtomIndices() : filterInfo().indices;
  }
  function applyBatch() {
    if (!editable() || (latticeConstraints && !active()?.cell)) return;
    const frame = active();
    const matches=batchConstraintTargets() ?? frame.atoms.keys();
    const flags = {fixed:[false,false,false], free:[true,true,true], partial:batchMovable.map(node => node.checked), unknown:null}[batchPreset.value];
    const {atoms, edited} = editConstraints(frame.atoms, matches, flags);
    if (!edited) { message('匹配原子的约束未改变。'); return; }
    change({...frame, atoms}, selected, [], false, '批量修改 '+edited+' 个原子约束');
    message(`已修改 ${edited} 个原子的移动约束；可一次撤销。`);
  }
  function renderCutoff(changed) {
    const frame = active(), key = pairKey(cutoffA.value, cutoffB.value), overrides = cutoffs();
    const uniform = uniformCutoff[unitKey()];
    const fallback = pairCutoff(cutoffA.value, cutoffB.value, null, isAngstrom(frame), uniform);
    const custom = overrides.has(key);
    const pending = Boolean(frame?.lammps && !custom && !fallback);
    if (renderCutoff.key !== key || renderCutoff.units !== unitKey() || renderCutoff.pending !== pending || typeof changed === 'string') {
      cutoffValue.value = custom ? overrides.get(key) : pending ? '' : Number(fallback.toPrecision(6));
    }
    cutoffValue.placeholder = pending ? '待确认' : '';
    renderCutoff.pending = pending;
    cutoffA.disabled = cutoffB.disabled = cutoffValue.disabled = cutoffApply.disabled = !cutoffA.options.length;
    cutoffReset.disabled = !custom;
    if (renderCutoff.units !== unitKey() || changed === 'uniform') uniformValue.value = uniform || '';
    renderCutoff.key = key; renderCutoff.units = unitKey();
    uniformApply.disabled = uniformValue.disabled = !frame;
    uniformClear.disabled = !uniform;
    if(changed && frame)network.changed();
    cutoffHint.textContent = cutoffA.options.length ? `${key} · ${custom ? '自定义' : '默认'} · ${unitsLabel(frame)}` : '当前帧无可设置的元素。';
  }
  function setUniformCutoff(value) {
    if (!Number.isFinite(value) || value < 0) return;
    recordCutoff(uniformCutoff[unitKey()]!==value);
    uniformCutoff[unitKey()] = value;
    rebuildVisibleBonds('uniform');
  }
  function setPairCutoff(value) {
    if (!cutoffA.value || !cutoffB.value || value !== null && !(Number.isFinite(value) && value >= 0)) return;
    const key = pairKey(cutoffA.value, cutoffB.value), overrides = cutoffs();
    recordCutoff(overrides.get(key)!==(value ?? undefined));
    if (value === null) overrides.delete(key); else overrides.set(key, value);
    rebuildVisibleBonds('pair');
  }
  function recordCutoff(changed) {
    if (changed || hiddenPrimaryBonds.size || outside.entries().some(row=>row.kind==='bond' && row.state==='hide'))
      recordHistory({visibility:visibilityState(),label:'调整成键截断'});
  }
  function rebuildVisibleBonds(changed) {
    hiddenPrimaryBonds.clear();
    outside.removeHidden('bond');
    bondCache={}; clearBondSelection(); renderCutoff(changed); renderVisual();
  }
  function elementCounts(frame) {
    const counts = new Map();
    for (const atom of frame?.atoms ?? []) counts.set(atom.element,(counts.get(atom.element) ?? 0)+1);
    return counts;
  }
  function renderElements(force = false) {
    const frame = active();
    if (!force && renderElements.frame === frame) return;
    renderElements.frame = frame;
    const counts=elementCounts(frame);
    const elements = [...counts.keys()].sort((a, b) => String(a).localeCompare(String(b)));
    const entries = elements.map(e => [e, e]);
    syncChoice(cutoffA, entries); syncChoice(cutoffB, entries);
    if (elements.length > 1 && cutoffA.value === cutoffB.value && !renderElements.initializedPairs) {
      cutoffB.value = elements[1]; renderElements.initializedPairs = true;
    }
    syncChoice(filterElement, [['','全部元素'], ...entries]);
    syncChoice(neighborElement, [['','全部元素'], ...entries]);
    syncChoice(styleElement, elements.map(e => [String(e), e ?? '未识别']));
    const symbols=new Set(elements.map(e=>e||'X'));
    syncChoice(atomNumberElement,[['','全部元素'],...[...symbols].map(e=>[e,e])]);
    renderAppearance(); renderLegend(frame,counts);
    renderCutoff();
  }
  function appearanceElement() { return styleElement.value === 'null' ? null : styleElement.value; }
  function renderAppearance(force = false) {
    updateRadiusReadout();
    const element = appearanceElement(), style = appearance.styles.get(element);
    backgroundField.hidden = appearance.background !== 'custom';
    styleElement.disabled = styleRadius.disabled = !styleElement.options.length;
    elementColor.disable(styleElement.disabled);
    elementColor.set(style?.color ?? elementStyle(element).color);
    if (force === true || renderAppearance.element !== element) syncElementRadius(Number(((style?.size ?? 1)*100).toPrecision(12)));
    renderAppearance.element = element;
    resetElementStyle.disabled = !style;
  }
  function updateRadiusReadout() {
    radiusProfile.value=appearance.radiusProfile;
    radiusProfile.disabled=renderMode.value==='spacefill';
    const element=appearanceElement(),frame=active();
    radiusReadout.hidden=!frame || !element || !isAngstrom(frame);
    if (radiusReadout.hidden) return;
    const value=displayRadius(element,renderMode.value,appearance.radiusProfile)*appearance.size*(appearance.styles.get(element)?.size ?? 1);
    radiusReadout.replaceChildren(element+' · ',el('span','','显示半径'),' '+value.toFixed(3)+' Å');
  }
  renderMode.addEventListener('change',updateRadiusReadout);
  function saveAppearance(updateLegend = false,group) {
    updateRadiusReadout();
    rememberDisplay(group ?? (doc.activeElement?.matches('input:not([type=checkbox])') ? doc.activeElement : undefined));
    if (updateLegend) {
      renderLegend(editReview?.showFrame ? editReview.frame : active());
      resetElementStyle.disabled = !appearance.styles.has(appearanceElement());
    }
    renderVisual();
  }
  function renderLegend(frame,counts=elementCounts(frame)) {
    fixedLegend.dataset.hasFixed=String(Boolean(frame?.atoms.some(hasFixedAxis)));
    legend.hidden=!frame;
    const elements = [...counts.keys()].sort((a,b) => String(a).localeCompare(String(b)));
    const items = elements.map(element => {
      const {color, covalent, vdw} = elementStyle(element);
      const dot = el('span', 'swb-legend-dot'); dot.style.backgroundColor = appearance.styles.get(element)?.color ?? color;
      dot.setAttribute('aria-hidden', 'true');
      const item = el('li', '', `${element ?? '未识别'} × ${counts.get(element)}`); item.prepend(dot);
      item.title = `共价：${covalent == null ? '未收录' : covalent + ' Å'}；范德华：${vdw == null ? '未收录' : vdw + ' Å'}`;
      return item;
    });
    legendElements.replaceChildren(...items);
  }
  function renderedBonds(frame) {
    if (renderMode.value !== 'ball-stick' || !frame) return {bonds:[], issue:null};
    const mic = bondMic.value === 'mic', mode = bondMode.value;
    if (bondCache.frame !== frame || bondCache.mic !== mic || bondCache.mode !== mode) bondCache = {frame, mic, mode, ...inferBonds(frame)};
    return bondCache;
  }
  function inferBonds(frame) {
    return findBonds(frame,cutoffs(),bondMic.value==='mic',uniformCutoff[unitKey()],bondMode.value);
  }
  function primaryBondKey(frame,bond) {
    return JSON.stringify([String(frame.atoms[bond.i].id),String(frame.atoms[bond.j].id),...bond.shift]);
  }
  function opacityTargets(keys,map,fallback) {
    const unique=[...new Set(keys)];
    const first=map.get(unique[0]) ?? fallback;
    return {keys:unique,value:unique.every(key=>(map.get(key) ?? fallback)===first) ? first : undefined,
      message:`${unique.length} 个匹配对象`};
  }
  function atomOpacityTargets(mode) {
    const frame=active();
    if (loading || editReview?.showFrame || !frame) return {keys:[]};
    const indices=mode==='selected' ? selectedAtomIndices() : mode==='filtered' ? filterInfo().indices ?? frame.atoms.keys() : frame.atoms.keys();
    const keys=[];
    for (const index of indices) {
      const atom=frame.atoms[index];
      if (atom && (mode!=='element' || atom.element===appearanceElement())) keys.push(visibilityAtomKey(atom));
    }
    return opacityTargets(keys,atomOpacities,appearance.atomOpacity);
  }
  function bondOpacityTargets(mode) {
    const frame=displayedFrame();
    if (loading || editReview?.showFrame || !frame) return {keys:[]};
    const selected=selectedAtomIndices(),filtered=filterInfo().visible;
    const pair=pairKey(pairA.value,pairB.value);
    const bonds=mode==='selected' ? [...checkedBonds.values()].map(({bond})=>bond) : renderedBonds(frame).bonds;
    const keys=[];
    for (const bond of bonds) {
      const {i,j}=bond;
      if (mode==='pair' && pairKey(frame.atoms[i].element,frame.atoms[j].element)!==pair ||
          mode==='connected' && !selected.has(i) && !selected.has(j) ||
          mode==='filtered' && filtered && (!filtered.has(i) || !filtered.has(j))) continue;
      keys.push(primaryBondKey(frame,bond));
    }
    return opacityTargets(keys,bondOpacities,appearance.bond.opacity);
  }
  function refreshOpacityEditors() {
    if (!appearancePanel.open) return;
    if (atomAppearanceCard.open) atomOpacityEditor.update();
    if (bondAppearanceCard.open) {
      const entries=[...new Set((active()?.atoms ?? []).map(atom=>atom.element ?? 'X'))].sort().map(value=>[value,value]);
      syncChoice(pairA,entries);syncChoice(pairB,entries);bondOpacityEditor.update();
    }
  }
  function imagePickKey(index,shift) { return index+':'+shift.join(','); }
  function bondPickKey(bond,shift) { return imagePickKey(bond.i,[bond.j,...bond.shift,...shift]); }
  function selectedAtomIndices() {
    if (!checkedMirrors.size) return checkedAtoms;
    const indices=new Set(checkedAtoms);
    for (const {index} of checkedMirrors.values()) indices.add(index);
    return indices;
  }
  function restoreSceneHidden() {
    if (loading || editReview?.showFrame) return;
    const before=visibilityState();
    const count=hiddenAtoms.size+hiddenPrimaryBonds.size+outside.removeHidden();
    if (!count) return;
    recordHistory({visibility:before,label:'还原隐藏对象'});
    hiddenAtoms.clear(); hiddenPrimaryBonds.clear();
    renderMeasure();
    message(`已恢复 ${count} 个隐藏对象。`);
  }
  function hideSelection() {
    const frame=active(), atomCount=checkedAtoms.size+checkedMirrors.size, bondCount=checkedBonds.size;
    if (!frame || loading || editReview?.showFrame || !atomCount && !bondCount) return false;
    recordHistory({visibility:visibilityState(),picks:pickHistoryState(),label:'隐藏所选对象'});
    for (const index of checkedAtoms) hiddenAtoms.add(frame.atoms[index].id);
    for (const {record} of checkedMirrors.values()) outside.set(record,'hide');
    for (const {bond,record} of checkedBonds.values()) {
      if (record) outside.set(record,'hide');
      else hiddenPrimaryBonds.add(primaryBondKey(frame,bond));
    }
    clearSceneSelection(); setActiveAtom(-1);
    renderMeasure();
    message('已隐藏 '+[atomCount && `${atomCount} 个原子`,bondCount && `${bondCount} 条键`].filter(Boolean).join('、')+'。');
    return true;
  }
  function restoreOutsideRows(rows) {
    if (loading || editReview?.showFrame || !rows.length) return;
    recordHistory({visibility:visibilityState(),label:'还原镜像'});
    for (const row of rows) outside.remove(row);
    renderMeasure();
  }
  let selectedBondImage;
  function clearBondSelection() {
    checkedBonds.clear();
    selectedBond=null;
    if (outside.picked()?.kind==='bond') selectOutside(undefined);
  }
  function clearSceneSelection() {
    checkedAtoms.clear(); checkedMirrors.clear(); clearBondSelection(); selectOutside(undefined);
  }
  function setActiveAtom(index) {
    if (selected===index) return;
    clearEdit(); selected=index; renderAtom();
  }
  function pickScope(frame,isolated,filter) {
    const opaque=appearance.atomOpacity>0 || atomOpacities.size>0;
    if (atomScopeCache.frame===frame && atomScopeCache.isolated===isolated &&
        atomScopeCache.filter===filter && atomScopeCache.opaque===opaque) return atomScopeCache.scope;
    let scope=isolated ?? null;
    if (!opaque) scope=new Set();
    else if (filter && frame) {
      scope=new Set();
      for (const i of isolated ?? frame.atoms.keys()) if (filter.atom(i,PRIMARY_IMAGE.shift)!==false) scope.add(i);
    }
    atomScopeCache={frame,isolated,filter,opaque,scope};
    return scope;
  }
  function activateAtom(index) {
    selectOutside(outside.atom(index)); selectedBond=null;
    setActiveAtom(index);
  }
  function activateMirror(pick) {
    selectOutside(pick.record,pick); selectedBond=null;
    setActiveAtom(-1);
  }
  function activateBond(pick) {
    selectOutside(pick.record);
    selectedBond=pick.bond; selectedBondImage=pick.shift;
    setActiveAtom(-1);
  }
  function focusRemainingPick() {
    const atom=checkedAtoms.values().next().value;
    const mirror=checkedMirrors.values().next().value;
    const bond=checkedBonds.values().next().value;
    if (atom!==undefined) activateAtom(atom);
    else if (mirror) activateMirror(mirror);
    else if (bond) activateBond(bond);
    else activateAtom(-1);
  }
  // Replace atom picks only. Do not add measurement points, promote sibling
  // sites, or use the previous selection's isolate mask as the new pick scope.
  // A null label is an automatic projection on a new frame, not a user action.
  function replaceAtomSelection(indices,label,condition) {
    const frame=active();
    if (disposed || loading || editReview || !frame) return null;
    const picks=label ? pickHistoryState() : null;
    const display=displayedFrame(), visible=filterInfo().visible;
    outside.setFrame(display);
    const filter=display.cell ? outside.view(outsideMode.value==='kept') : undefined;
    const section=illustrations.scene(display).section;
    const allowed=pickScope(display,null,outsideMode.value==='kept' ? filter : undefined);
    const next=new Set();
    for (const i of indices) {
      if (!Number.isInteger(i) || !frame.atoms[i] || atomHidden(frame.atoms[i]) ||
          visible && !visible.has(i) || section && !section.matching.has(i) ||
          allowed && !allowed.has(i) || filter?.atom(i,PRIMARY_IMAGE.shift)===false) continue;
      next.add(i);
    }
    checkedAtoms.clear(); checkedMirrors.clear(); restorationAtoms.clear();
    for (const index of next) checkedAtoms.add(index);
    if (checkedAtoms.has(selected)) activateAtom(selected);
    else focusRemainingPick();
    if (picks) {
      revealAtomGroup=true;
      recordHistory({picks,condition,label});
    }
    return next;
  }
  function setAtomChecks(indices,checked,focusIndex,before) {
    if (loading || editReview?.showFrame) return;
    const frame=active();
    if (!frame) return;
    before ??=pickHistoryState();
    const targets=new Set();
    for (const index of indices) {
      if (checked) {
        if (frame.atoms[index] && (!atomPickScope || atomPickScope.has(index)) && !atomHidden(frame.atoms[index])) checkedAtoms.add(index);
      } else {
        checkedAtoms.delete(index); targets.add(index);
      }
    }
    for (const [key,pick] of checkedMirrors) if (targets.has(pick.index)) checkedMirrors.delete(key);
    if (checked && checkedAtoms.size) {
      const next=checkedAtoms.has(focusIndex) ? focusIndex : checkedAtoms.has(selected) ? selected : checkedAtoms.values().next().value;
      activateAtom(next);
    } else if (targets.has(pickedMirrorAtom?.index) || targets.has(selected)) focusRemainingPick();
    recordPickHistory(before,checked ? '选择原子' : '取消原子选择');
    renderMeasure();
  }
  function selectMirrorAtom(index,shift,additive=false) {
    const record=outside.atom(index,shift);
    if (loading || editReview?.showFrame || !record) return;
    const before=pickHistoryState();
    if (!additive) clearSceneSelection();
    const key=imagePickKey(index,shift);
    if (!checkedMirrors.delete(key)) {
      const pick={index,shift,record};
      checkedMirrors.set(key,pick);
      activateMirror(pick);
      addMeasurementPoint(index,shift);
    } else focusRemainingPick();
    revealAtomGroup=true;
    recordPickHistory(before,'选择周期镜像原子');
    renderMeasure();
  }
  function selectBond(bond,shift=[0,0,0],additive=false) {
    if (loading || editReview?.showFrame) return;
    const before=pickHistoryState();
    if (!additive) clearSceneSelection();
    const key=bondPickKey(bond,shift), record=outside.bond(bond,shift);
    if (!checkedBonds.delete(key)) {
      const pick={bond,shift,record};
      checkedBonds.set(key,pick); activateBond(pick);
    } else focusRemainingPick();
    recordPickHistory(before,'选择键');
    renderMeasure();
  }
  function selectBox(atoms,bonds,additive,label='框选原子或键') {
    if (loading || editReview?.showFrame) return;
    const before=pickHistoryState();
    if (!additive) clearSceneSelection();
    for (const {index,shift} of atoms) {
      if (!shift) { checkedAtoms.add(index); continue; }
      const record=outside.atom(index,shift);
      if (record) checkedMirrors.set(imagePickKey(index,shift),{index,shift,record});
    }
    let hit=atoms.length>0;
    for (const {bond,shift} of bonds) {
      hit=true;checkedBonds.set(bondPickKey(bond,shift),{bond,shift,record:outside.bond(bond,shift)});
    }
    if (checkedAtoms.has(selected)) activateAtom(selected);
    else focusRemainingPick();
    revealAtomGroup=true;
    recordPickHistory(before,hit ? label : '清空画布选择');
    renderMeasure();
  }
  let pickableCopies;
  function singleAtomAnchor() {
    if (checkedBonds.size || checkedAtoms.size+checkedMirrors.size!==1) return -1;
    return checkedAtoms.size ? checkedAtoms.values().next().value : checkedMirrors.values().next().value.index;
  }
  // A copyIds column identifies a base site. Never infer provenance from
  // element, display order, or position; deleted sites can leave holes.
  const sourceFamilyCache=new WeakMap();
  function sourceFamilies() {
    const atoms=active()?.atoms,copies=expansion()?.copyIds;
    if (!atoms || !copies || copies.size<2) return;
    const cached=sourceFamilyCache.get(copies);
    if (cached?.atoms===atoms) return cached.byIndex;
    const byId=new Map(),sites=[],byIndex=[];
    for (const ids of copies.values()) ids.forEach((id,site)=>byId.set(id,sites[site] ??= []));
    atoms.forEach((atom,index)=>{
      const siblings=byId.get(atom.id);
      if (siblings) {siblings.push(index);byIndex[index]=siblings;}
    });
    sourceFamilyCache.set(copies,{atoms,byIndex});
    return byIndex;
  }
  function sourceFamilyIndices(index) {
    return active()?.atoms[index] ? sourceFamilies()?.[index] ?? [index] : [];
  }
  function sourceFamilyHints(matches) {
    // Image occurrences share an index. Include each real copy group just once
    // even for a large box selection; the renderer excludes the actual picks.
    const picked=selectedAtomIndices();
    if (!picked.size && !matches?.size) return;
    const families=sourceFamilies();
    if (!families) return picked.size ? picked : undefined;
    const related=new Set();
    for (const seeds of [picked,matches ?? []]) for (const index of seeds) {
      if (related.has(index)) continue;
      const siblings=families[index];
      if (siblings) for (const i of siblings) related.add(i);
      else related.add(index);
    }
    return related;
  }
  function sameSourcePicks(index) {
    return pickableCopies && pickableCopies.source===active() ? sourceFamilyIndices(index).flatMap(pickableCopies.occurrences) : [];
  }
  function extendAtomSelection(kind) {
    const frame=active(),index=singleAtomAnchor(),view=pickableCopies;
    if (index<0 || !view || view.source!==frame || loading || editReview) return;
    let picks;
    if (kind==='family') picks=sameSourcePicks(index);
    else {
      const orbits=symmetry.orbitsFor(frame);
      const orbit=orbits?.[index],element=frame.atoms[index].element;
      if (orbit==null) return;
      picks=frame.atoms.flatMap((atom,i)=>orbits[i]===orbit && atom.element===element ? view.occurrences(i) : []);
    }
    selectBox(picks,[],true,kind==='family' ? '扩选同源原子' : '扩选对称等价原子');
    message(`已选 ${selectedAtomIndices().size} 个原子`);
  }
  function calculateCoordination() {
    const frame = displayedFrame(), center = selected;
    if (computeNeighbors.disabled || !frame?.atoms[center]) return;
    const settings = {element:neighborElement.value, minimum:neighborMinimum.valueAsNumber, maximum:neighborMaximum.valueAsNumber};
    try {
      const neighbors = findNeighbors(frame, center, settings);
      coordination = {frame, center, neighbors, hull:coordinationPolyhedron(neighbors)};
    } catch (error) {
      coordination = {frame, center, error:errorText(error)};
    }
    neighborPage = 0; pickedNeighbor = -1;
    renderCoordination(); renderNeighborTable(); renderVisual();
  }
  function renderCoordination() {
    const frame = displayedFrame(), atom = frame?.atoms[selected];
    if (frame && coordinationUnits !== (frame.units ?? '')) {
      coordinationUnits = frame.units ?? '';
      neighborMinimum.value = '0'; neighborMaximum.value = isAngstrom(frame) ? '3' : '';
    }
    if (coordination?.frame !== frame || coordination?.center !== selected) {
      coordination = null; pickedNeighbor = -1;
    }
    const periodic = CELL_AXES.filter((_, i) => knownPeriodicAxes(frame)[i]);
    coordinationHint.textContent = frame
      ? `距离单位：${unitsLabel(frame)}。搜索方向：${periodic.length ? `沿 ${periodic.join('、')} 轴计入周期镜像` : '当前帧坐标'}。` : '';
    const preview = editReview?.showFrame;
    computeNeighbors.disabled = !atom || loading || Boolean(preview);
    const center = atom ? `中心原子 #${selected + 1} ${atom.element}` : '';
    coordinationStatus.textContent = preview ? '请先应用或取消当前结构预览。' : coordination?.error || (coordination
      ? `${center} · 配位数 ${coordination.neighbors.length}`
      : atom ? `${center} · 设定范围后计算邻居` : '请先在视图或原子表选择中心原子。');
    coordinationResult.hidden = Boolean(preview) || !coordination?.neighbors?.length;
    if (!coordination?.neighbors?.length) neighborBody.replaceChildren();
    const hull = coordination?.hull;
    if (hull) {
      const issues = {limit:`邻居超过 ${POLYHEDRON_LIMIT} 个。缩小范围后可绘制多面体。`,
        insufficient:'构成多面体至少需要 4 个不同位置的邻居。', coplanar:'邻居位置无法围出三维多面体。'};
      polyhedronField.hidden = Boolean(hull.issue);
      polyhedronStatus.textContent = hull.issue ? issues[hull.issue] : `${hull.faces.length} 面 · ${hull.edges.length} 边`;
    }
  }
  function renderNeighborTable() {
    if (!coordination?.neighbors) return;
    const {neighbors, frame} = coordination;
    const start = neighborPage * ATOMS_PER_PAGE, end = Math.min(neighbors.length, start + ATOMS_PER_PAGE);
    neighborBody.replaceChildren(...neighbors.slice(start, end).map((neighbor, offset) => {
      const index = start + offset, row = el('tr');
      const atom = el('td'), pick = button(`#${neighbor.index + 1} ${neighbor.element}`, () => {
        pickedNeighbor = pickedNeighbor === index ? -1 : index;
        for (const [i, node] of [...neighborBody.querySelectorAll('button')].entries()) {
          node.setAttribute('aria-pressed', String(start + i === pickedNeighbor));
        }
        renderVisual();
      });
      pick.setAttribute('aria-pressed', String(index === pickedNeighbor));
      pick.setAttribute('aria-label', `定位 #${neighbor.index + 1} ${neighbor.element}，晶胞平移 [${neighbor.shift.join(', ')}]`);
      const distance = el('td', '', fmt(neighbor.length)); distance.title = String(neighbor.length);
      atom.append(pick); row.append(atom, distance, el('td', '', `[${neighbor.shift.join(', ')}]`));
      return row;
    }));
    neighborDistance.textContent = `距离 (${unitsLabel(frame)})`;
    neighborNav.hidden = neighbors.length <= ATOMS_PER_PAGE;
    neighborPrev.disabled = start === 0; neighborNext.disabled = end >= neighbors.length;
    neighborPageLabel.textContent = `${start + 1}–${end} / ${neighbors.length}`;
  }
  function activePlane() {
    return planeState?.matching && planeState.frame === displayedFrame() ? planeState : null;
  }
  function refreshLayerSelection() {
    atomRows.resetPages();
    renderMeasure();
  }
  function calculatePlane() {
    if (planeFields.disabled) return;
    const frame = displayedFrame(), indices = miller.map(node => node.valueAsNumber);
    const settings = {indices, level:planeLevel.valueAsNumber, lower:layerLower.valueAsNumber, upper:layerUpper.valueAsNumber};
    try { planeState = {frame, ...settings, ...crystalLayer(frame, settings)}; }
    catch (error) { planeState = {frame, error:errorText(error)}; }
    renderPlanePanel(); refreshLayerSelection();
  }
  function renderPlanePanel() {
    const frame = displayedFrame(), preview = editReview?.showFrame;
    if (planeState && planeState.frame !== frame) { planeState = null; layerFilterCache = {}; }
    if (frame && planeUnits !== (frame.units ?? '')) {
      planeUnits = frame.units ?? '';
      layerLower.value = isAngstrom(frame) ? '-0.25' : '0';
      layerUpper.value = isAngstrom(frame) ? '0.25' : '0';
    }
    planeHint.textContent = frame?.cell
      ? `hu + kv + lw = t，u、v、w 为分数坐标。法向距离从该晶面起算（${unitsLabel(frame)}）。` : '';
    planeHint.hidden = !frame?.cell;
    planeFields.disabled = loading || !frame?.cell || Boolean(preview);
    const layer = activePlane();
    if (layerFilterCache.layer && layerFilterCache.layer !== layer) layerFilterCache = {};
    planeOptions.hidden = !layer || Boolean(preview) || loading;
    if (preview) planeStatus.textContent = '请先应用或取消当前结构预览。';
    else if (!frame?.cell) planeStatus.textContent = '需要有效的晶胞才能计算晶面。';
    else if (planeState?.error) planeStatus.textContent = planeState.error;
    else if (!layer) planeStatus.textContent = '';
    else {
      const units = unitsLabel(frame);
      const section = layer.polygon.length >= 3 ? `${layer.polygon.length} 边截面`
        : layer.polygon.length ? '与晶胞相切' : '未与晶胞相交';
      planeStatus.textContent = `(${layer.indices.join(' ')}) · t = ${fmt(layer.level)} · 晶面间距 ${fmt(layer.spacing)} ${units} · ${section} · 当前帧 ${layer.matching.size} 个晶层原子`;
    }
    planeStatus.hidden = !planeStatus.textContent;
  }
  function periodicGeometry(frame,range,edges) {
    if (imageGeometry && imageGeometry.frame===frame && imageGeometry.range===range && imageGeometry.edges===edges) return imageGeometry;
    let region=periodicDisplayRegion(undefined), additions={images:[],count:0,limited:false}, issue='';
    try {
      region=periodicDisplayRegion(frame,range);
      if (edges) additions=periodicBoundaryImages(frame,region,edges.unit,edges.thresholds);
    } catch (error) {issue=errorText(error);}
    return imageGeometry={frame,range,edges,region,additions,issue};
  }
  function renderVisual() {
    const preview = editReview?.showFrame;
    const cutPlane = !preview && modeling.cutFor(active());
    const geometryPreview = preview && editReview.anchor!==atomForm;
    const wrapped = wrapForDisplay(preview ? editReview.frame : active());
    const frame = wrapped.frame;
    const {enabled,axis,includePartial:partial,includeBonds,liquidColor:liquid,atomTint:tint}=appearance.fixedLayer;
    if (enabled) {
      const mode=renderMode.value;
      const scaleKey=JSON.stringify([mode,partial,appearance.radiusProfile,appearance.size,[...appearance.styles].map(([element,style])=>[element,style.size])]);
      if (fixedLayerCache?.frame!==frame || fixedLayerCache?.axis!==axis || fixedLayerCache.scaleKey!==scaleKey) {
        const angstrom=isAngstrom(frame);
        fixedLayerCache={frame,axis,scaleKey,model:fixedLayer(frame,{axis,includePartial:partial,radiusFor:(atom,spacing)=>
          (angstrom ? displayRadius(atom.element,mode,appearance.radiusProfile) : .035*spacing)*appearance.size*(appearance.styles.get(atom.element)?.size ?? 1)})};
      }
    }
    const water=enabled ? fixedLayerCache.model : null;
    fixedLayerSettings.hidden=!enabled;
    const waterCaption=!water ? '' : water.reason==='cell' ? '需要有效晶胞和至少一个已确认的周期方向。'
      : water.reason==='fixed' ? '当前结构没有可参与浸没的约束原子。' : `自动液面 · ${water.axis} = ${fmt(100*water.level)}% · 高于参与浸没的原子上缘`;
    if (fixedLayerStatus.dataset.caption!==waterCaption) {
      fixedLayerStatus.dataset.caption=waterCaption;
      fixedLayerStatus.textContent=waterCaption;
    }
    fixedLayerStatus.hidden=!waterCaption;
    const {bonds, issue, file: fileBonds} = renderedBonds(frame);
    const hiddenBonds = !geometryPreview && hiddenPrimaryBonds.size ? new Set(bonds.filter(bond=>hiddenPrimaryBonds.has(primaryBondKey(frame,bond)))) : null;
    let visible = geometryPreview ? null : displayedAtoms();
    particleInfo.hidden = Boolean(preview);
    environment.pick(); network.pick();
    const visualSelection = geometryPreview ? {} : selectionTools.visual(active());
    const trackAtom = preview ? -1 : paths.highlightedAtom(active());
    const highlight = trackAtom < 0 ? visualSelection.highlight : new Set([...(visualSelection.highlight || []),trackAtom]);
    if (visualSelection.visible) visible = visible
      ? new Set([...visualSelection.visible].filter(i => visible.has(i))) : visualSelection.visible;
    const periodic = knownPeriodicAxes(frame), allowImages = !geometryPreview || editReview.showImages;
    rotationAxis.disabled=customAngle.disabled=rotateFixed.disabled=!frame;
    const noCellAxis=!rotationCell(frame);
    viewCube.update(Boolean(frame));
    viewGuide.sync();
    for (const item of rotationAxis.options) {
      if (CELL_AXES.includes(item.value) && item.disabled!==noCellAxis) item.disabled=noCellAxis;
    }
    viewWrap.disabled = !frame?.cell || !periodic.some(Boolean);
    wrapStatus.textContent = wrapped.error || (viewWrap.checked && !viewWrap.disabled ? `回卷 ${wrapped.moved} 个原子。` : '');
    wrapStatus.hidden = !wrapStatus.textContent;
    const canSetRange=Boolean(frame?.cell && allowImages && periodic.some(Boolean));
    edgeToggle.disabled=edgeMode.disabled=edgeApply.disabled=!canSetRange;
    imageBounds.forEach((row,i)=>row.forEach(node=>{node.disabled=!canSetRange || !periodic[i] || Boolean(editReview);}));
    edgeInputs.forEach((node,i)=>{node.disabled=!canSetRange || !periodic[i];});
    outside.setFrame(frame);
    const onlyOutside=!geometryPreview && outsideMode.value==='kept';
    const filter=!geometryPreview && frame?.cell ? outside.view(onlyOutside) : undefined;
    const range=allowImages && !onlyOutside ? periodicRange : SINGLE_CELL_RANGE;
    const edges=canSetRange && !onlyOutside && boundary.enabled ? boundary : undefined;
    const {region,additions,issue:imageIssue}=periodicGeometry(frame,range,edges);
    const expanded=!preview && expansion();
    const cellGrid=expanded ? {cell:expanded.base.cell,origin:expanded.base.origin,bounds:expanded.bounds}
      : frame?.cell && region.images.length ? {cell:frame.cell,origin:frame.origin,bounds:region.bounds} : undefined;
    const showPrimary=region.includePrimary;
    tableImageDelta=showPrimary ? PRIMARY_IMAGE.delta : region.images[0]?.delta ?? PRIMARY_IMAGE.delta;
    const all=new Map(region.images.map(image=>[image.shift.join(','),image]));
    for (const image of additions.images) all.set(image.shift.join(','),{...image,bondCandidates:new Set()});
    for (const image of filter?.images ?? []) {
      const key=image.shift.join(',');
      if (!all.has(key)) all.set(key,{...image,retainedOnly:true,bondCandidates:new Set()});
    }
    const images=[...all.values()];
    const baseVisible=visible;
    const layer=!preview && activePlane();
    const ink=geometryPreview ? {} : illustrations.scene(frame);
    const layerView=restrictLayer(layer && layerMode.value!=='all' && {matching:layer.matching,contains:layer.contains,isolate:layerMode.value==='only'},ink.section);
    const imageByShift=new Map(images.map(image=>[image.shift.join(','),image]));
    const imageAt=shift=>showPrimary && !shift.some(Boolean) ? PRIMARY_IMAGE : imageByShift.get(shift.join(','));
    const edgeBondsLimited=collectSparseBonds(images,bonds,imageAt,filter);
    let lostFocus=false;
    if (!preview) {
      atomPickScope=pickScope(frame,visualSelection.visible,onlyOutside ? filter : undefined);
      const selectedBefore=checkedAtoms.has(selected);
      for (const i of checkedAtoms) {
        if (!frame?.atoms[i] || baseVisible && !baseVisible.has(i) || layerView?.isolate && !layerView.matching.has(i) ||
            atomPickScope && !atomPickScope.has(i) || filter?.atom(i,PRIMARY_IMAGE.shift)===false)
          checkedAtoms.delete(i);
      }
      if (selectedBefore && !checkedAtoms.has(selected)) {
        activateAtom(-1); lostFocus=true;
      }
    }
    const sampledImages=images.filter(image=>!image.boundaryAtoms).length;
    const repeatImageBonds=onlyOutside || sampledImages*bonds.length<=12_000;
    function selectionVisibility() {
      const checked=!preview && solo.checked && selectedAtomIndices();
      return checked?.size ? (baseVisible ? new Set([...checked].filter(i=>baseVisible.has(i))) : checked) : baseVisible;
    }
    function sampleMirrors() {
      return mirrorAtomSample(frame?.atoms.length ?? 0,sampledImages,visible,preview ? -1 : (pickedMirrorAtom?.index ?? selected));
    }
    visible=selectionVisibility();
    const scene={visible,hiddenBonds,outside:filter,mirrorSample:sampleMirrors(),requiredMirrorAtoms:filter?.required,repeatImageBonds,layer:layerView,
      allowImplicitEndpoints:!edges};
    const bondOpacity=bond=>bondOpacities.get(primaryBondKey(frame,bond)) ?? appearance.bond.opacity;
    let removedMirror=false, crossingBonds;
    function crossingAt(index) {
      if (renderMode.value!=='ball-stick' || appearance.bond.opacity<=0 && !bondOpacities.size) return [];
      if (!crossingBonds) {
        crossingBonds=new Map();
        for (const bond of bonds) if (bond.shift.some(Boolean)) {
          if (!crossingBonds.has(bond.j)) crossingBonds.set(bond.j,[]);
          crossingBonds.get(bond.j).push(bond);
        }
      }
      return crossingBonds.get(index) ?? [];
    }
    function implicitEndpoint(bond,image) {
      if (!image || bondOpacity(bond)<=0) return false;
      return bondImagePlacement(frame,bond,image,scene,imageAt)?.implicitEndpoint;
    }
    function atomPaintable(index,shift) {
      const atom=frame?.atoms[index];
      if (!atom) return false;
      const override=atomOpacities.get(visibilityAtomKey(atom));
      const outline=mirrorStyle.value==='dash' && (shift.some(Boolean) || outside.isOutside(index,shift));
      return (override ?? (outline ? 1 : appearance.atomOpacity))>0;
    }
    function shown(i,image) {
      return (image!==PRIMARY_IMAGE || showPrimary) && (!scene.visible || scene.visible.has(i)) &&
        imageAtomShown(i,image,scene) && atomPaintable(i,image.shift) &&
        (!layerView?.isolate || layerView.contains(frame.atoms[i].position.map((n,j)=>n+image.delta[j])));
    }
    function occurrences(index) {
      const matches=new Map();
      if (shown(index,PRIMARY_IMAGE)) matches.set('0,0,0',{index});
      for (const image of images) if (shown(index,image)) matches.set(image.shift.join(','),{index,shift:image.shift});
      const crossing=crossingAt(index);
      if (crossing.length) for (const image of showPrimary ? [PRIMARY_IMAGE,...images] : images) for (const bond of crossing) {
        if (!implicitEndpoint(bond,image)) continue;
        const shift=image.shift.map((value,axis)=>value+bond.shift[axis]);
        if (atomPaintable(index,shift)) matches.set(shift.join(','),{index,shift});
      }
      return [...matches.values()];
    }
    function occurrenceShown(index,shift) {
      if (!atomPaintable(index,shift)) return false;
      const image=imageAt(shift);
      return Boolean(image && shown(index,image)) || shift.some(Boolean) &&
        crossingAt(index).some(bond=>implicitEndpoint(bond,imageAt(sub(shift,bond.shift))));
    }
    if (!preview) for (const [key,{index,shift}] of checkedMirrors) {
      if (!occurrenceShown(index,shift)) {
        checkedMirrors.delete(key); removedMirror=true;
        if (pickedMirrorAtom && imagePickKey(index,shift)===imagePickKey(pickedMirrorAtom.index,pickedMirrorAtom.shift)) {
          selectOutside(undefined); lostFocus=true;
        }
      }
    }
    if (removedMirror && solo.checked) {
      visible=scene.visible=selectionVisibility();
      scene.mirrorSample=sampleMirrors();
    }
    const sampleNote=scene.mirrorSample ? `每个镜像显示 ${scene.mirrorSample.size} / ${visible?.size ?? frame.atoms.length} 个原子。` : '';
    const fullImages=region.images.length, retainedImages=images.filter(image=>image.retainedOnly).length;
    const sizes=expanded ? `${expanded.bounds.map(([lo,hi])=>hi-lo).join(' × ')} · ${frame.atoms.length} 个结构原子 · 与原子表和结构导出同步。`
      : canSetRange ? `${region.counts.join(' × ')} · ${showPrimary ? '包含原胞' : '不含原胞'}。` : '';
    const rangeStatus=fullImages && showPrimary ? `额外显示 ${fullImages} 个${preview ? '预览超胞镜像' : '晶胞'}。` : '';
    const bondLimitNote=repeatImageBonds ? '' : '镜像键数量过多，已限制整胞的镜像键。';
    const retainedStatus=retainedImages ? `${retainedImages} 个镜像位置只显示保留对象。` : '';
    imageStatus.textContent=[imageIssue || sizes,rangeStatus,sampleNote,bondLimitNote,retainedStatus].filter(Boolean).join(' · ') || '范围只沿已确认的周期轴生效。';
    edgeStatus.textContent=boundary.enabled && onlyOutside ? '仅显示已保留对象时，自动边缘补全暂停。' : edges ?
      `边缘补全候选 ${additions.count} 个原子。${additions.limited || edgeBondsLimited ? ' · 已达到显示上限，可缩小范围或阈值。' : ''}` : '';
    edgeStatus.hidden=!edgeStatus.textContent;
    if (!preview && checkedBonds.size) {
      const bonded=new Set(bonds);
      for (const [key,{bond,shift}] of checkedBonds) {
        const image=imageAt(shift);
        if (appearance.bond.opacity===0 && !bondOpacities.size || !bonded.has(bond) || !image || !bondImagePlacement(frame,bond,image,scene,imageAt))
          checkedBonds.delete(key);
      }
    }
    if (!preview && selectedBond && !checkedBonds.has(bondPickKey(selectedBond,selectedBondImage))) {
      selectedBond=null; lostFocus=true;
      if (outside.picked()?.kind==='bond') selectOutside(undefined);
    }
    if (lostFocus) focusRemainingPick();
    renderOutside(frame);
    const units = unitsLabel(frame), render = renderMode.value;
    const issues = {'atom-limit':`超过 ${ATOM_BOND_LIMIT} 个原子；已暂停成键。`, 'bond-limit':`已达到 ${MAX_BONDS} 条键的显示上限。`,
      'candidate-limit':'候选原子对过多，请缩小成键截断。', grid:'当前晶胞难以建立成键搜索网格，可尝试直接笛卡尔方式。',
      mic:'部分镜像无法可靠计算。', units:'文件未确认 Å。可在 LAMMPS 补充信息选择单位，或使用统一截断。',
      elements:'部分原子缺少元素。可映射类型或使用统一截断。'};
    let count = bonds.length;
    if (visible || hiddenBonds) count = bonds.reduce((total, b) => total + Number(!hiddenBonds?.has(b) && (!visible || visible.has(b.i) && visible.has(b.j))), 0);
    bondStatus.textContent = frame && render === 'ball-stick' ? `${count} 个${fileBonds ? '文件键' : '推断键'}${issue ? ` · ${issues[issue] ?? ({topology:'文件键表无效；可手动切换为按距离推断。',coincident:'有重合的键端点未绘制。'}[issue] ?? '')}` : ''}${bondLabels.checked ? ` · 键长单位 ${units}（最多标注 100 条）` : ''}` : '';
    bondPicked.textContent = !preview && selectedBond ? `#${selectedBond.i + 1} ${frame.atoms[selectedBond.i].element} – #${selectedBond.j + 1} ${frame.atoms[selectedBond.j].element}：${fmt(selectedBond.length)} ${units}${selectedBond.shift.some(Boolean) ? ` · 镜像 [${selectedBond.shift.join(', ')}]` : ''}` : '';
    const target=outside.picked(), atom=active()?.atoms[selected];
    const activePick=!preview && !loading;
    pickedAtom.textContent = activePick && target?.kind==='atom' ? '晶胞外原子 · '+target.label
      : activePick && atom ? `原子 #${selected+1} · ${atom.element ?? '未识别'} · ID ${atom.id}` : '';
    pickedAtom.hidden=!pickedAtom.textContent;
    const positionIndex=pickedMirrorAtom?.index ?? selected;
    const shownPosition=activePick && frame?.atoms[positionIndex]?.position;
    if (shownPosition) {
      const point=imagePosition(frame,positionIndex,pickedMirrorAtom?.shift);
      let fractional;
      if (frame.cell) try {fractional=coordinateTransform(frame.cell,frame.origin).toFractional(point);} catch { /* Cartesian coordinates remain available. */ }
      const tuple=value=>'('+value.map(fmt).join(', ')+')';
      pickedCoordinates.textContent=`笛卡尔坐标 ${tuple(point)} ${units}`+(fractional ? ' · 分数坐标 '+tuple(fractional) : '');
    } else pickedCoordinates.textContent='';
    pickedCoordinates.hidden=!shownPosition;
    bondPicked.hidden=!activePick || !bondPicked.textContent;
    const atomPickCount=selectedAtomIndices().size, bondPickCount=checkedBonds.size;
    const pickTotal=atomPickCount+bondPickCount;
    pickedCount.textContent=activePick && (pickTotal>1 || pickTotal===1 && pickedAtom.hidden && bondPicked.hidden)
      ? '已选 '+[atomPickCount && `${atomPickCount} 个原子`,bondPickCount && `${bondPickCount} 条键`].filter(Boolean).join('、') : '';
    pickedCount.hidden=!pickedCount.textContent;
    hidePicked.hidden=!activePick || !pickTotal;
    restoreHidden.hidden=!activePick || (!hiddenAtoms.size && !hiddenPrimaryBonds.size && !outside.records().hiddenCount);
    selectionBar.hidden=hidePicked.hidden && restoreHidden.hidden;
    if (rigid.panel.open && !editReview) rigid.update();
    bondStatus.hidden = !bondStatus.textContent;
    fixedLegend.hidden = !overlays.checked;
    outline.style.borderColor=appearance.fixedRing.color;
    outline.style.borderWidth=Math.min(4,appearance.fixedRing.width)+'px';
    const result = !preview && coordinationPanel.open && coordination && coordination.frame === frame &&
      coordination.center === selected && coordination.neighbors?.length ? coordination : null;
    const style = polyhedronStyle.value;
    const electronicView=preview ? {lines:[],points:[]} : electronic.visual(active(),frame,wrapped.moved>0);
    const shownAtom=(i,shift=PRIMARY_IMAGE.shift)=>(!visible || visible.has(i)) &&
      filter?.atom(i,shift)!==false && (!layerView?.isolate ||
        (shift.some(Boolean) ? layerView.contains(imagePosition(frame,i,shift)) : layerView.matching.has(i))) &&
      (!edges || !shift.some(Boolean) || imageAtomShown(i,imageAt(shift),scene));
    const spectraView=spectraLink?.visual({frame,preview,moved:wrapped.moved>0,shownAtom});
    const networkView=preview?undefined:network.visual(frame,shownAtom);
    const hydrogenLines=(preview ? [] : hydrogen.visual(frame) ?? []).filter(line=>
      shownAtom(line.h) && shownAtom(line.d,line.donorShift) && shownAtom(line.a,line.shift));
    const electronicLines=electronicView.lines.filter(line=>line.indices ?
      shownAtom(line.indices[0]) && shownAtom(line.indices[1],line.shift) : !layerView?.isolate);
    const hydrogenEndpoints=hydrogenLines.filter(line=>line.shift.some(Boolean) && !imageAtomShown(line.a,imageAt(line.shift),scene))
      .map(line=>({position:line.to,color:line.color,size:1.5,opacity:.82}));
    if (!preview && marks.length) {
      const visibleMark=({index,shift})=>occurrenceShown(index,shift);
      if (mode===LOCAL_PLANE) {
        // Dropping B must never silently turn C and D into the new B and C.
        const missing=marks.findIndex(mark=>!visibleMark(mark));
        if (missing!==-1) marks=marks.slice(0,missing);
      } else marks=marks.filter(visibleMark);
    }
    const {points,localPlane,complete}=updateMeasurement(frame,preview);
    const pinnedMeasurements=pins.update({...pinContext(frame),preview,shown:occurrenceShown},
      !sourceFileChanged && !loading && !preview && complete);
    numberFilter.hidden=atomNumberMode.value!=='element';
    numberHint.hidden=atomNumberMode.value==='off';
    // The mapper belongs only to this rendered frame. No stored coordinates,
    // measurement inputs, or structure exports are transformed.
    vacuum.update(frame,Boolean(preview));
    viewport.update(frame, geometryPreview ? -1 : selected, points ?? [], {
      vacuumCompression:preview ? null : vacuum.get(),pinnedMeasurements,localPlane,
      atomNumbers:numberHint.hidden ? null : {mode:atomNumberMode.value,element:atomNumberElement.value},
      notes:ink.notes,pendingNotes:ink.pendingNotes,placingNote:ink.placingNote,
      sectionGuides:ink.sectionGuides?.length ? ink.sectionGuides : ink.section?.polygons,
      sectionGuideStyles:ink.sectionGuideStyles,
      sectionGuideStyle:ink.sectionGuideStyle ?? ink.section?.style,
      sectionClip:ink.section?.clipEdge,
      ...scene, renderMode:render, overlays:overlays.checked, bonds, selectedBond:preview ? null : selectedBond, angstrom:isAngstrom(frame), units,
      fixedLayer:water && !water.reason ? {...water,includeBonds,liquidColor:liquid,atomTint:tint} : null,fixedRing:appearance.fixedRing,
      mirrorStyle:mirrorStyle.value,isOutsideAtom:outside.isOutside,
      sourceFamily:preview ? undefined : sourceFamilyHints(visualSelection.highlight),
      isAtomSelected:!preview && (checkedAtoms.size || checkedMirrors.size) ? (i,shift)=>shift ?
        (!showPrimary && checkedAtoms.has(i) || checkedMirrors.has(imagePickKey(i,shift))) : checkedAtoms.has(i) : null,
      isBondSelected:!preview && checkedBonds.size ? (bond,shift)=>checkedBonds.has(bondPickKey(bond,shift)) : null,
      markKeptAtoms:!preview && filter && imagePanel.open && imagePanel.getClientRects().length>0,
      background:appearance.background === 'custom' ? appearance.custom : ({black:'#000000',white:'#ffffff'})[appearance.background],
      size:appearance.size, styles:appearance.styles, bondLabels:bondLabels.checked,
      selectionHighlight:spectraView?.indices ? new Set([...(highlight||[]),...spectraView.indices]) : highlight,previewSites:editReview?.highlighted,atomColor:networkView?.color || (!preview && environment.visual()) || electronicView.color || visualSelection.color,paths:!ink.section && !preview && paths.visual(ordinal),
      atomOpacityFor:atomOpacities.size ? atom=>atomOpacities.get(visibilityAtomKey(atom)) : undefined,
      bondOpacityFor:bondOpacities.size ? bond=>bondOpacities.get(primaryBondKey(frame,bond)) : undefined,
      analysisLines:[...hydrogenLines,...electronicLines,...(spectraView?.lines||[]),...(networkView?.lines||[])],
      analysisPoints:[...(layerView?.isolate ? [] : electronicView.points.filter(point=>point.anchor===undefined || shownAtom(point.anchor))),
        ...hydrogenEndpoints,...(spectraView?.points||[])],
      fieldFaces:layerView?.isolate ? undefined : electronicView.faces,
      lighting:lightingFor(appearance),radiusProfile:appearance.radiusProfile,
      bondStyle:appearance.bond,
      images,showPrimary,cellStyle:appearance.cell,cellGrid,physicalGrid:Boolean(expanded),interactive:!preview,projection:projection.value,
      primaryCellOnly:onlyOutside,selectedBondImage,
      plane:cutPlane || (layer && showPlane.checked ? layer.polygon : null),cutPlane:Boolean(cutPlane),
      coordination:result && !layerView?.isolate && {neighbors:result.neighbors, faces:style === 'both' || style === 'faces' ? result.hull.faces : [],
        edges:style === 'both' || style === 'edges' ? result.hull.edges : [], picked:pickedNeighbor}
    });
    pickableCopies=preview || !frame ? null : {source:active(),occurrences};
    if (!preview) selectionTools.syncPicks();
    renderAtomTable();
    refreshOpacityEditors();
  }
  function syncMeasurementVisibility() {
    // A rapid show/hide can finish with the same size and no ResizeObserver
    // notification. Sync the overlay and canvas points on navigation as well.
    if (mode && !disposed && root.isConnected && active() && measureOverlay.hidden===measuringNow()) renderVisual();
  }
  function measuringNow() {
    // Mode and marks survive a pause. Neither history nor a saved session can
    // arm picking while another inspector, history, or the canvas alone is shown.
    return Boolean(mode && inspectorShell.dataset.tab==='display' && inspectorShell.dataset.current==='measure' &&
      measurementCard.open && measureMode.getClientRects().length);
  }
  function addMeasurementPoint(index,shift=PRIMARY_IMAGE.shift) {
    if (!measuringNow()) return;
    if (marks.length===measureSize()) marks=[];
    if (!marks.some(mark=>mark.index===index && mark.shift.every((n,i)=>n===shift[i]))) marks.push({index,shift});
  }
  function updateMeasurement(frame,preview) {
    const useMic = measureMic.value === 'mic';
    const chosen=preview ? [] : marks;
    const planeMode=mode===LOCAL_PLANE;
    const noPbc=!frame?.cell || !knownPeriodicAxes(frame).some(Boolean);
    const points = !planeMode && frame ? measurementPoints(frame,chosen,useMic) : [];
    clearMeasure.disabled = !marks.length;
    measureMic.disabled = !planeMode && noPbc;
    measureMic.options[1].disabled=planeMode && noPbc;
    localTools.hidden=!planeMode;
    measureMode.disabled = !frame?.atoms.length || loading;
    measureOrdinal.max=frame?.atoms.length || 1;
    measureOrdinal.disabled=measureAdd.disabled=!mode || measureMode.disabled || preview;
    if (planeMode) return updateLocalPlane(frame,chosen,useMic,preview,noPbc);
    if (!mode) measureOut.textContent = '选择一种测量方式。';
    else {
      const ids = chosen.map(({index,shift})=>`#${index+1}`+(shift.some(Boolean) ? ` [${shift.join(', ')}]` : '')).join(' → ');
      if (chosen.length < mode) measureOut.textContent = `${ids ? ids + ' · ' : ''}已选择 ${chosen.length} / ${mode} 个点`;
      else if (!points) measureOut.textContent = `${ids}：无法可靠求得最小镜像。`;
      else {
        const value = measurement(points);
        measureOut.textContent = `${ids}：${fmt(value)}${Number.isFinite(value) ? (mode === 2 ? ' ' + unitsLabel(frame) : '°') : '（点重合或共线）'}${useMic && !measureMic.disabled ? ' · MIC' : ''}`;
      }
    }
    measureOverlay.hidden=!measuringNow();
    measureOverlay.textContent=mode ? measureOut.textContent : '';
    return {points:measureOverlay.hidden ? [] : points,complete:!measureOverlay.hidden && points?.length===mode &&
      mode>0 && Number.isFinite(measurement(points))};
  }
  function updateLocalPlane(frame,chosen,useMic,preview,noPbc) {
    const raw=chosen.length>=3 ? measureLocalPlane(frame,chosen,useMic) : null;
    const plane=raw?.normal ? raw : null;
    const error=sourceFileChanged ? 'invalid' : useMic && noPbc ? 'periodic' : raw?.error;
    const unit=frame?.units==='native' && frame.sourceUnits || unitsLabel(frame);
    const ids=chosen.map(({index,shift},i)=>'ABCD'[i]+' #'+(index+1)+(shift.some(Boolean)?' ['+shift.join(',')+']':''));
    const complete=Number.isFinite(plane?.distance);
    const status=complete ? 'h = '+(plane.distance>0?'+':'')+fmt(plane.distance)+' '+unit : chosen.length+' / 4';
    measureOut.textContent=error ? ({
      collinear:'前三点重合或接近共线，请清除点后重选。',
      ambiguous:'最近镜像不唯一。请选择直接笛卡尔并指定所需镜像。',
      periodic:'MIC 需要已确认的周期方向，请改用直接笛卡尔。'
    }[error] || '无法可靠确定局部平面，请核对所选点、坐标与晶胞。')
      : [...ids,status,useMic?'MIC':''].filter(Boolean).join(' · ');
    localDetails.replaceChildren();
    const vector=v=>'['+v.map(fmt).join(', ')+']';
    const detail=(label,value)=>{
      const row=el('div');row.append(el('span','',label),el('span','',' = '+value));localDetails.append(row);
    };
    if (plane && !error) {
      detail('局部法向 n',vector(plane.normal));
      if (plane.foot) detail('垂足 F',vector(plane.foot)+' '+unit);
      if (useMic) detail('实际镜像偏移',plane.shifts.map(v=>'['+v.join(',')+']').join(' → '));
    }
    lookLocal.disabled=!plane || Boolean(error || loading || editReview);
    measureOverlay.hidden=!measuringNow();
    measureOverlay.textContent=measureOut.textContent;
    const live=!measureOverlay.hidden && !preview && !error;
    const localPlane=live ? plane || {points:measurementPoints(frame,chosen,false)} : null;
    return {points:[],localPlane,complete:live && complete};
  }
  function renderMeasure() {
    paths.update();renderBatch(); renderCoordination(); renderVisual();
    doping?.update();
  }
  function renderFrameLabel() {
    const frame = active(), index = draftView ? draft.ordinal : ordinal;
    const step = stepLabel(frame);
    const portion = count ? `第 ${index + 1} / ${count} 帧` : '无可用帧';
    frameLabel.textContent = frame
      ? `${draftView && isTrajectory ? '编辑副本 · ' : ''}${portion}${step ? ` · 原始步号 ${step}` : ''} · ${frame.atoms.length} 个原子 · ${unitsLabel(frame)}`
      : portion;
  }
  function renderFrameWarnings() {
    const frame = active();
    const parserWarnings = warningText(source.warnings).filter(w => !(sourceIsLammps && isLammpsMetadataWarning(w)));
    showWarnings(notices, [...new Set([...parserWarnings, ...warningText(frame?.warnings)])]);
  }
  let pendingLabTool=null;
  let requestedFeature=initialFocus?.kind==='catalog' ? initialFocus.featureId : null;
  if (initialFocus?.kind==='catalog') initialFocus=undefined;
  let requestedLink=initialFocus;
  function revealFeature(id) {
    const key=catalogPanel(id);
    if (!key || disposed) return;
    if (!active() || loading) { requestedFeature=id; return; }
    requestedFeature=null;
    pendingLabTool=null;
    const en=(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en');
    const hint=(zh,english)=>message(en ? english : zh);
    if (editReview) return hint('请先应用或取消当前预览，再打开工具。','Apply or cancel the current preview before opening a tool.');
    if (id==='solvent-shell' && (!isTrajectory || count<2 || draftView || sourceFileChanged))
      return hint('请打开至少两帧的原始轨迹，切回原始帧并等待索引完成。','Open an original trajectory with at least two frames, return to the source and wait for indexing.');
    const controls={manageSessions,campaignButton,vaspButton:calculationInputButtons.vasp,
      cp2kBuilderButton:calculationInputButtons.cp2k,lammpsButton:calculationInputButtons.lammps};
    const target=controls[key] || features[key]?.target;
    const shown=revealWorkbenchPanel(target,target===manageSessions ? null : revealInspector);
    if (id==='per-atom' && !shown)
      return hint('请打开带原子属性列的 LAMMPS dump 轨迹。','Open a LAMMPS dump trajectory with per-atom columns.');
    if (id==='msd' || id==='events' || id==='paths') {
      if (!isTrajectory || count<2 || draftView || sourceFileChanged)
        return hint('请打开至少两帧的原始轨迹，切回原始帧并等待索引完成。','Open an original trajectory with at least two frames, return to the source and wait for indexing.');
    }
    if (!shown) return hint('当前文件不支持此入口。请在「功能」核对输入格式后重新选择。','This file does not support the tool. Check its inputs under Features and choose another file.');
    if (id==='atom-coordination' && !selectionTools.showProperty('coordination'))
      return hint('已保留当前筛选。要统计配位数，请在「原子属性」选择「局部配位数」。',
        'Current filter preserved. Select Local coordination number under Atom property.');
    if (id==='displacement' && !selectionTools.showProperty('displacement'))
      return hint('已保留当前筛选。要比较位移，请在「原子属性」选择「相对参考帧位移」。',
        'Current filter preserved. Select Displacement from reference frame under Atom property.');
    pendingLabTool=cp2kLabNumber(id);
    if (isTrajectory && !draftView && ['recipes','water','surface','adsorption','interface','defects','doping','atoms'].includes(id))
      hint('请先复制当前帧进行编辑，原始轨迹不会被改写。','Copy this frame for editing first. The original trajectory stays unchanged.');
  }
  function renderReadTools() {
    if (readAttempt && (readAttempt.request!==frameRequest || draftView || disposed)) {
      readAttempt.controller.abort();
      readAttempt=null;
    }
    partialNotice.hidden=!indexing && !source.indexError;
    indexCancel.hidden=!indexing || !source.cancelIndex;
    indexRetry.hidden=indexing || !indexRetryable || !source.retryIndex || sourceFileChanged;
    indexCancel.disabled=indexRetry.disabled=indexBusy;
    frameCancel.hidden=!readAttempt || !loading;
    frameRetry.hidden=!readAttempt || loading || sourceFileChanged;
    if (!frameRetry.hidden) {
      const {index,step}=readAttempt;
      const en=(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en');
      frameRetry.textContent=step!==undefined ? (en ? 'Retry step '+step : '重试步号 '+step)
        : (en ? 'Retry frame '+(index+1) : '重试第 '+(index+1)+' 帧');
    }
    readTools.hidden=[...readTools.children].every(node=>node.hidden);
  }
  win.addEventListener('rdt-language-change',renderReadTools);
  async function changeIndex(cancel) {
    if (disposed || indexBusy || cancel!==indexing || (!cancel && (!indexRetryable || sourceFileChanged))) return;
    indexBusy=true;renderReadTools();
    try { await (cancel ? source.cancelIndex() : source.retryIndex()); }
    catch (error) { if (!disposed) message(errorText(error),true); }
    finally { indexBusy=false; if (!disposed) renderReadTools(); }
  }
  function updateIndex(info, progress) {
    if (disposed) return;
    if (info) {
      const wasEmpty=!count;
      const motionChanged=(count>=2)!==(info.count>=2);
      count = info.count;
      indexing = Boolean(info.indexing);
      indexRetryable=Boolean(info.indexRetryable);
      source.warnings = info.warnings;
      if (info.dumpColumns) {
        source.dumpColumns=info.dumpColumns;source.unmappedDumpColumns=info.unmappedDumpColumns;
      }
      renderFrameLabel(); renderFrameWarnings();
      // Preserve ordinal/step fields a user may be typing into while indexing.
      ordinalInput.max = slider.max = count || 1;
      next.disabled = draftView || ordinal >= count - 1;
      play.disabled = draftView || count < 2;
      msd.update(count);
      rdf.update(count);
      lammpsProperties?.update(count);
      paths.update(); selectionTools.update(); environment.update(); network.update();
      updateBatchRange();
      // Recompute shortcuts only at the single-/multi-frame boundary. Avoid
      // a full render, which would reset the user's frame and step fields.
      if (motionChanged && isTrajectory && !sourceFileChanged) entryGuidance.update();
      if (requestedLink && (!indexing || count > requestedLink.ordinal)) void applyLinkedFrame();
      else if (pendingSession && (!indexing || count > pendingSession.ordinal) && !loading) void restoreSession();
      else if (wasEmpty && count && !loading && !sourceFrame) void loadFrame(0);
    }
    const percent = progress?.total > 0 ? ` · ${Math.min(99, Math.floor(100 * progress.loaded / progress.total))}%` : '';
    if (info) { source.indexError = info.indexError; checkSourceVersion(info.indexError); comparison.updateIndex(info); }
    if (info?.indexMode) source.indexMode=info.indexMode;
    const warm=source.indexMode==='cached' ? '已复用轨迹索引' : source.indexMode==='append' ? '已追加轨迹索引' : '';
    indexStatus.hidden = !indexing && !source.indexError && !warm;
    indexStatus.textContent = source.indexError ? `索引在第 ${count} 帧后停止 · ${source.indexError}`
      : indexing ? `后台索引中${percent} · 可查看第 1–${count} 帧` : warm;
    slider.title = count ? `可查看第 1–${count} 帧` : '等待首帧';
    renderReadTools();
  }
  function render(keepAtomFields = false) {
    clearEdit();
    const frame = active();
    renderFrameLabel();
    if (!draftView) { ordinalInput.value = slider.value = String(ordinal + 1); stepInput.value = stepLabel(frame); }
    renderFrameWarnings();
    vaspLink.disabled=draftView || !Number.isSafeInteger(sourceFrame?.step);
    lammpsLink.hidden=!onLammpsLink || !hasLammpsLink?.();
    lammpsLink.disabled=draftView || !Number.isSafeInteger(sourceFrame?.step);
    dumpMap.disabled=Boolean(draftView && draft?.edited) || !source.dumpColumns;
    renderNav(); renderElements(); renderAtom(keepAtomFields === true); renderCell(); renderMeasure();
    if (frame && !hasFit) { hasFit = true; viewport.fit(); }
    lastDisplay=frame && displayState();
    if (frame && draftView && !draft.initial) {
      draft.initial={...structureHistoryState(),display:lastDisplay,visibility:visibilityState(),camera:viewport.camera()};
      renderHistory();
    }
  }
  function selectAtom(index,additive=false) {
    if (!Number.isInteger(index) || index < -1 || index >= (active()?.atoms.length ?? 0) ||
        loading || editReview?.showFrame || additive && index<0) return false;
    if (index >= 0 && filterInfo().visible && !filterInfo().visible.has(index)) {
      message('该原子已被筛选隐藏。请先调整筛选。', true); return;
    }
    if (index>=0 && atomHidden(active().atoms[index])) {
      message('该原子已隐藏。请先在原子表还原。',true); return false;
    }
    if (index>=0 && atomPickScope && !atomPickScope.has(index)) {
      message('该原子在当前显示范围外。请先调整显示。',true); return false;
    }
    const before=pickHistoryState();
    if (!additive) clearSceneSelection();
    const added=index>=0 && !checkedAtoms.delete(index);
    if (added) {
      checkedAtoms.add(index); activateAtom(index);
    } else focusRemainingPick();
    revealAtomGroup=true;
    if (added) addMeasurementPoint(index,pickableCopies?.occurrences(index)[0]?.shift);
    recordPickHistory(before,index<0 ? '清空画布选择' : '选择原子');
    renderMeasure();
    return true;
  }
  function resetSelection() {
    measureOrdinal.value='';
    selected=-1; marks=[]; revealAtomGroup=false; clearSceneSelection();
    restorationAtoms.clear();
    hiddenAtoms.clear(); hiddenPrimaryBonds.clear(); solo.checked=false; atomRows.resetPages();
    sourceHistory.undo.length=sourceHistory.redo.length=0;
    sourceHistory.start=0;
    historyGroup=undefined;
  }
  function cloneFrame(frame) { return win.structuredClone(frame); }
  function applyMetadata(settings) {
    if (!rawFrame || !sourceIsLammps || loading) throw new Error('请等当前帧读取完成。');
    settings = {...settings,companion:source.lammpsContext};
    const normalized = applyLammpsSettings(rawFrame, settings);
    const draftBase=draftView && draft ? draft.base : rawFrame;
    const draftOrdinal=draftView && draft ? draft.ordinal : ordinal;
    const draftNormalized=draftBase===rawFrame ? normalized : applyLammpsSettings(draftBase,settings);
    if (draft?.edited &&
        !win.confirm('更改 LAMMPS 补充信息需要从原始数据重新生成结构。是否丢弃当前编辑副本及其撤销记录？')) {
      throw new Error('未修改补充信息；编辑副本已保留。');
    }
    lammpsSettings = settings;
    if(lammpsMetadataKey && source.fingerprint){
      const {companion,...confirmed}=settings;
      try { win.localStorage.setItem(lammpsMetadataKey, JSON.stringify({fingerprint:source.fingerprint,dumpMappingKey:source.dumpMappingKey,settings:confirmed})); } catch {}
    }
    sourceFrame = normalized;
    draft = !isTrajectory || draftView ? newDraft(draftNormalized, draftOrdinal, draftBase) : null;
    lammpsPanel?.update(draftView && draft ? draft.base : rawFrame);
    clearReview(); resetSelection(); message('LAMMPS 补充信息已应用到当前帧；原始文件未改变。');
    invalidateAnalysisSource(); render();
  }
  function invalidateAnalysisSource(reason) {
    paths.sourceChanged(reason); selectionTools.sourceChanged(); msd.sourceChanged(reason); rdf.sourceChanged(reason);
    lammpsProperties?.sourceChanged(reason);
    trajectoryEventPanel.invalidate(); solventShell.invalidate(); environment.invalidate(); network.invalidate();
    hydrogen.invalidate();
  }
  async function runAnalysis(run,...parameters) {
    if (sourceFileChanged) throw Error('轨迹源文件已变化，请重新打开后再计算。');
    try { return await run.apply(source,parameters); }
    catch (error) { if (!disposed) checkSourceVersion(error.message); throw error; }
  }
  function checkSourceVersion(issue) {
    if (!sourceFileChanged && /轨迹源文件已变化/.test(issue || '')) {
      sourceFileChanged = true; renderReadTools(); invalidateAnalysisSource('轨迹源文件已变化。以下是此前的结果。请重新打开轨迹后计算。');
      entryGuidance.update();
      renderVisual();
    }
  }
  function newDraft(frame, index, base = rawFrame || frame) {
    const original=cloneFrame(frame);
    return {frame:original,original,base,ordinal:index,undo:[],redo:[],start:0,edited:false,removed:new Map(),expansion:null};
  }
  function copyFrame() {
    if (!sourceFrame || loading) return;
    stopPlayback();
    if (draft && draft.ordinal !== ordinal && !win.confirm('替换已有的编辑副本？未导出的编辑将丢失。')) return;
    if (!draft || draft.ordinal !== ordinal) draft = newDraft(sourceFrame, ordinal);
    draftView = true;clearReview();syncPeriodicControls();message('正在编辑独立副本；原始轨迹保持不变。');render();
  }
  function switchFrameView() {
    clearScrub(); stopPlayback(); frameRequest++; loading = false;clearEdit();clearReview();
    if (draftView) draft.suspended={...structureHistoryState(),display:displayState(),visibility:visibilityState(),camera:viewport.camera()};
    draftView=!draftView;
    lammpsPanel?.update(draftView && draft ? draft.base : rawFrame);
    resetSelection();periodicRange=SINGLE_CELL_RANGE;outside.restore([]);syncPeriodicControls();message();render();
    if (draftView && draft.suspended) applyHistoryState(draft.suspended);
  }
  function startFrameRead(request,target) {
    readAttempt?.controller.abort();
    readAttempt=isTrajectory && !draftView && !playing
      ? {request,controller:new AbortController(),...target} : null;
    return readAttempt?.controller.signal;
  }
  function restoreFrameControls() {
    ordinalInput.value=slider.value=String(ordinal+1);
    stepInput.value=stepLabel(sourceFrame);
    renderNav();
  }
  function cancelFrameRead() {
    if (disposed || !loading || readAttempt?.request!==frameRequest) return;
    // Only abandon our own wait. A late frame cannot update the view or
    // invalidate another analysis still using the same worker.
    readAttempt.controller.abort();readAttempt.request=++frameRequest;
    requestedLink=pendingSession=null;
    clearScrub();loading=false;stopPlayback();restoreFrameControls();
    message('已取消读帧。');
  }
  function retryFrameRead() {
    if (disposed || loading || sourceFileChanged || draftView || readAttempt?.request!==frameRequest) return;
    const {index,step}=readAttempt;
    if (step!==undefined) { stepInput.value=step;void seekStep(step); }
    else jump(index);
  }
  async function readFrame(index,waitSignal) {
    let frame;
    try { frame = await scanInput(waitSignal,()=>source.getFrame(index)); }
    catch (error) { if (!disposed && !waitSignal?.aborted) checkSourceVersion(error.message); throw error; }
    if (!frame || !Array.isArray(frame.atoms)) throw new Error(`第 ${index + 1} 帧不可用`);
    return frame.units == null && source.units ? {...frame, units:source.units} : frame;
  }
  async function readAdjustedFrame(index) {
    const frame = await readFrame(index);
    return sourceIsLammps ? applyLammpsSettings(frame,lammpsSettings) : frame;
  }
  async function loadFrame(index,request=++frameRequest,supplied,{settings=lammpsSettings,showSource=false}={}) {
    if (disposed || request!==frameRequest) return false;
    if (!supplied && !showSource && !draftView && sourceFrame && index===ordinal && settings===lammpsSettings) {
      readAttempt?.controller.abort();readAttempt=null;
      loading=false;
      ordinalInput.value=slider.value=String(ordinal+1);
      stepInput.value=stepLabel(sourceFrame);
      renderNav(); message();
      return true;
    }
    const waitSignal=startFrameRead(request,{index});
    loading = true; clearReview(); renderNav();
    if (!playing) message(`正在读取第 ${index + 1} 帧…`);
    try {
      const raw = supplied || await readFrame(index,waitSignal);
      if (disposed || request !== frameRequest) return false;
      if (sourceIsLammps && settings.companion!==source.lammpsContext)settings={...settings,companion:source.lammpsContext};
      const frame=sourceIsLammps ? applyLammpsSettings(raw,settings) : raw;
      const metadataChanged=sourceIsLammps && settings!==lammpsSettings;
      if (metadataChanged) { lammpsSettings=settings; lammpsPanel?.setSettings(settings); }
      if (sourceIsLammps) { rawFrame=raw; lammpsPanel?.update(raw); }
      sourceFrame=frame; ordinal=index;
      if (showSource) draftView=false;
      if (!isTrajectory) { draft=newDraft(frame,index); draftView=true; }
      if (metadataChanged) invalidateAnalysisSource();
      readAttempt=null;loading=false; resetSelection(); message(); render();
      if (multiwfn?.sample) electronic.loadSample();
      if (requestedFeature) revealFeature(requestedFeature);
      if (pendingSession && (!indexing || pendingSession.ordinal < count)) void restoreSession();
      return true;
    } catch (error) {
      if (disposed || request !== frameRequest) return false;
      loading = false; stopPlayback();
      message(`无法读取帧：${errorText(error)}`, true);restoreFrameControls();
      return false;
    }
  }
  async function applyLinkedFrame() {
    const target=requestedLink;
    if (!target || disposed) return;
    if (target.fingerprint && target.fingerprint!==source.fingerprint) {
      rejectLinkedFrame('文件版本不一致，请重新关联 LAMMPS 结构。');return;
    }
    if (target.mappingKey && target.format==='lammps-dump' && target.mappingKey!==source.dumpMappingKey) {
      rejectLinkedFrame('轨迹列映射已变化，请重新关联 LAMMPS 结构。');return;
    }
    if (draftView && draft?.edited) {
      requestedLink=null;message('当前正在编辑结构副本。返回轨迹后可再次打开联动帧。',true);return;
    }
    if (!Number.isSafeInteger(target.ordinal) || target.ordinal<0 || target.ordinal>=count) {
      if (!indexing || !Number.isSafeInteger(target.ordinal) || target.ordinal<0) rejectLinkedFrame('轨迹中未找到联动帧。');
      return;
    }
    requestedLink=null;pendingSession=null;
    clearScrub();stopPlayback();
    const ticket=++frameRequest;
    loading=true; renderNav();
    message(`正在读取第 ${target.ordinal + 1} 帧…`);
    try {
      const linked=await readFrame(target.ordinal);
      if (disposed || ticket!==frameRequest) return;
      if (target.step!==linked.step) {rejectLinkedFrame('轨迹步号已变化，请在计算分析中重新匹配。');return;}
      if (target.format==='lammps-dump' && (target.time!==linked.time || target.sourceUnits!==linked.sourceUnits)) {
        rejectLinkedFrame('轨迹时间或单位已变化，请重新关联 LAMMPS 结构。');return;
      }
      if (!await loadFrame(target.ordinal,ticket,linked,{showSource:true})) return;
      if (target.format==='lammps-dump') {
        onLammpsFrameLinked?.(target);
        lammpsLink.hidden=!onLammpsLink || !hasLammpsLink?.();
      }
      const atom=linked.atoms.findIndex(row=>row.id===target.atom);
      if (atom>=0) selectAtom(atom);
      const cp2k=['xyz','cp2k-pdb'].includes(target.format);
      message(target.format==='lammps-data' ? '已打开 LAMMPS 参考结构' :
        target.format==='lammps-dump' ? 'LAMMPS · '+target.step :
        cp2k ? Number.isSafeInteger(target.step) ? '已匹配 CP2K 轨迹步 '+target.step : '已打开 PDB 第 '+(target.ordinal+1)+' 帧'
        : '已匹配 OUTCAR 第 '+target.ionic+' 步 · XDATCAR 配置 '+target.step);
      if (target.task==='vibration') void showCp2kBuilder('VIBRATIONAL_ANALYSIS');
    } catch (error) {if (!disposed && ticket===frameRequest) rejectLinkedFrame(errorText(error),target.ordinal!==0);}
    finally {
      if (!disposed && ticket===frameRequest && loading) { loading=false; renderNav(); }
    }
  }
  function rejectLinkedFrame(issue,fallback=true) {
    requestedLink=null;
    if (!fallback || sourceFrame || !count) {message(issue,true);return;}
    const load=loadFrame(0), request=frameRequest;
    void load.then(ok=>{if (ok && !disposed && request===frameRequest) message(issue,true);});
  }
  function stopPlayback() {
    playing = false;
    if (timer !== null) { win.clearTimeout(timer); timer = null; }
    if (loading && playRequest === frameRequest) {
      frameRequest++;
      loading = false;
    }
    playRequest = null;
    renderNav();
  }
  function clearScrub() {
    if (scrubTimer !== null) win.clearTimeout(scrubTimer);
    scrubTimer = scrubTarget = null;
  }
  function queueScrub(flush) {
    const index = slider.valueAsNumber - 1;
    if (disposed || draftView || !Number.isInteger(index) || index < 0 || index >= count) return;
    requestedLink = null;
    pendingSession = null;
    if (scrubRead?.index===index && scrubRead.request===frameRequest) return;
    if (scrubTarget?.index===index && scrubTarget.request===frameRequest) {
      if (flush) {
        win.clearTimeout(scrubTimer);
        scrubTimer=null;
        void readScrubTarget();
      }
      return;
    }
    stopPlayback(); clearScrub();
    const request=++frameRequest;
    if (sourceFrame && ordinal===index) {void loadFrame(index,request);return;}
    ordinalInput.value = String(index + 1);
    scrubTarget = {index,request};
    loading = true; renderNav();
    message(`正在读取第 ${index + 1} 帧…`);
    if (flush) void readScrubTarget();
    else scrubTimer = win.setTimeout(() => { scrubTimer = null; void readScrubTarget(); },70);
  }
  async function readScrubTarget() {
    if (scrubRead || disposed || !scrubTarget) return;
    const {index,request} = scrubTarget;
    scrubRead=scrubTarget; scrubTarget=null;
    try { await loadFrame(index,request); }
    finally {
      scrubRead=null;
      if (scrubTimer === null && scrubTarget) void readScrubTarget();
    }
  }
  function jump(index) {
    if (draftView || !Number.isInteger(index) || index < 0 || index >= count) return;
    requestedLink = pendingSession = null;
    clearScrub(); stopPlayback(); void loadFrame(index);
  }
  function togglePlayback() {
    if (playing) { stopPlayback(); return; }
    if (count < 2 || draftView) return;
    requestedLink = pendingSession = null;
    clearScrub();
    playing = true; message(); renderNav();
    const advance = async () => {
      timer = null;
      if (!playing || disposed) return;
      if (indexing && sourceFrame && ordinal >= count - 1) {
        timer = win.setTimeout(advance, 220);
        return;
      }
      const request = playRequest = ++frameRequest;
      const success = await loadFrame(sourceFrame ? (ordinal + 1) % count : 0, request);
      if (!success || request !== playRequest || !playing || disposed) return;
      playRequest = null;
      timer = win.setTimeout(advance, 220);
    };
    timer = win.setTimeout(advance, 0);
  }
  async function seekStep(step) {
    if (!step || draftView || !count) return;
    requestedLink = pendingSession = null;
    clearScrub(); stopPlayback(); clearReview();
    const request = ++frameRequest;
    const waitSignal=startFrameRead(request,{step});
    loading = true; renderNav(); message(`正在查找原始步号 ${step}…`);
    let index = 0;
    try {
      // Scan lazily, without parsing or keeping every trajectory frame in memory.
      // Cache the first matching ordinal so duplicate step IDs always resolve consistently.
      if (typeof source.findStep === 'function') {
        const found = await scanInput(waitSignal,()=>source.findStep(step));
        if (disposed || request !== frameRequest) return;
        if (found >= 0) { await loadFrame(found, request); return; }
        index = count;
      }
      if (stepCache.has(step)) { await loadFrame(stepCache.get(step), request); return; }
      while (index < count) {
        if (disposed || request !== frameRequest) return;
        const frame = await readFrame(index,waitSignal);
        if (disposed || request !== frameRequest) return;
        const label = stepLabel(frame);
        if (label && stepCache.size < 4096 && !stepCache.has(label)) stepCache.set(label, index);
        if (label === step) {
          await loadFrame(index,request,index===ordinal && sourceFrame ? undefined : frame);
          return;
        }
        index++;
        if (index % 8 === 0) {
          message(`正在查找原始步号 ${step}（${index} / ${count}）…`);
          await new Promise(resolve => win.setTimeout(resolve, 0));
        }
      }
      if (disposed || request !== frameRequest) return;
      readAttempt=null;loading = false; renderNav(); message(indexing ? `已读取的帧中没有步号 ${step}，后台仍在索引。`
        : `找不到原始步号 ${step}。请核对步号或使用帧序号。`, true);
    } catch (error) {
      if (disposed || request !== frameRequest) return;
      loading = false; renderNav(); message(`无法查找原始步号：${errorText(error)}`, true);
    }
  }
  function change(frame, index = selected, nextMarks = marks, keepAtomFields = false, note = '编辑结构',opts={}) {
    const checked=[...checkedAtoms], ids=new Set(checked.map(i=>draft.frame.atoms[i].id));
    const previous=draft.frame;
    const layoutChanged=JSON.stringify([frame.cell,frame.origin,frame.pbc,frame.pbcKnown])!==
      JSON.stringify([previous.cell,previous.origin,previous.pbc,previous.pbcKnown]);
    const viewChanged=opts.resetMirrors || opts.fit || layoutChanged;
    const operation=describeEdit(opts.historyAction,previous,frame);
    if (operation) note=editHistoryText(operation,englishAudit());
    recordHistory({...structureHistoryState(),label:note,operation,
      ...(viewChanged && {camera:opts.beforeCamera ?? viewport.camera(),display:displayState()}),
      ...((viewChanged || opts.unhide) && {visibility:visibilityState()})});
    draft.frame=frame; draft.edited=frame!==draft.original; selected=index; marks=nextMarks;
    draft.removed=opts.removed ?? draft.removed;
    if (opts.historyAction?.kind==='substitution') draft.removed=removedAfterCompositionChange(draft.removed);
    if (Object.hasOwn(opts,'expansion')) draft.expansion=opts.expansion;
    else if (layoutChanged) draft.expansion=null;
    if (opts.resetMirrors) {
      const colors=selectionTools.captureColors();
      const next=remapPrimaryAppearance(frame.atoms,{hiddenAtoms,hiddenPrimaryBonds,atomOpacities,bondOpacities,colors});
      if (next!==colors) selectionTools.restoreColors(next);
    }
    if (opts.resetMirrors || layoutChanged) {
      periodicRange=SINGLE_CELL_RANGE;
      outside.restore(opts.outsideRecords);
      if (opts.resetMirrors && !opts.outsideRecords?.length) outsideMode.value='normal';
    }
    if (opts.unhide) unhideAtoms(opts.unhide);
    if (viewChanged) syncPeriodicControls();
    clearSceneSelection();
    for (const [i,atom] of frame.atoms.entries()) if ((i===index || ids.has(atom.id)) && !atomHidden(atom)) checkedAtoms.add(i);
    if (!checkedAtoms.has(selected)) selected=-1;
    if (opts.save!==false) queueDraftSave(note);
    clearReview(); message('修改已应用到工作副本。'); render(keepAtomFields);
    if (opts.fit) viewport.fit();
    if (opts.framing) viewport.applyRelativeView(opts.framing);
  }
  function pickHistoryState() {
    return {primary:[...checkedAtoms],mirrors:[...checkedMirrors.values()],bonds:[...checkedBonds.values()],
      selected,mirror:pickedMirrorAtom && imagePickKey(pickedMirrorAtom.index,pickedMirrorAtom.shift),
      bond:selectedBond && bondPickKey(selectedBond,selectedBondImage),restoration:[...restorationAtoms],
      marks:[...marks],mode,measurementEpoch,solo:solo.checked,revealAtomGroup};
  }
  function recordPickHistory(before,label) {
    const same=(a,b,key=x=>x)=>a.length===b.length && a.every((value,i)=>key(value)===key(b[i]));
    const after=pickHistoryState();
    if (before.selected===after.selected && before.mirror===after.mirror && before.bond===after.bond &&
        same(before.primary,after.primary) && same(before.restoration,after.restoration) &&
        same(before.marks,after.marks,p=>imagePickKey(p.index,p.shift)) &&
        same(before.mirrors,after.mirrors,p=>imagePickKey(p.index,p.shift)) &&
        same(before.bonds,after.bonds,p=>bondPickKey(p.bond,p.shift))) return;
    // Only a change in the underlying atom membership ends a saved rule.
    // Focusing a bond or a different image of the same site does not.
    const previous=before.mirrors.length ?
      new Set([...before.primary,...before.mirrors.map(p=>p.index)]) : null;
    const current=selectedAtomIndices();
    const changed=(previous?.size ?? before.primary.length)!==current.size ||
      before.primary.some(i=>!current.has(i)) || before.mirrors.some(p=>!current.has(p.index));
    const condition=changed && selectionTools.captureSelection();
    const detached=changed && selectionTools.manualSelectionChanged();
    recordHistory({picks:before,label,...(detached && {condition})});
  }
  function restoreBondPicks(displayed,picks) {
    if (!picks.length) return;
    const sourceKey=bond=>bondPickKey(bond,PRIMARY_IMAGE.shift);
    const currentBonds=new Map(renderedBonds(displayed).bonds.map(bond=>[sourceKey(bond),bond]));
    for (const {bond:previous,shift} of picks) {
      const bond=currentBonds.get(sourceKey(previous));
      if (bond) checkedBonds.set(bondPickKey(bond,shift),{bond,shift,record:outside.bond(bond,shift)});
    }
  }
  function applyPickHistory(state) {
    const frame=active();
    clearSceneSelection();
    const displayed=displayedFrame();
    outside.setFrame(displayed);
    restorationAtoms.clear();for (const id of state.restoration ?? []) restorationAtoms.add(id);
    for (const index of state.primary) {
      const atom=frame?.atoms[index];
      if (atom && !atomHidden(atom)) checkedAtoms.add(index);
    }
    for (const {index,shift} of state.mirrors) {
      const record=outside.atom(index,shift);
      if (record) checkedMirrors.set(imagePickKey(index,shift),{index,shift,record});
    }
    restoreBondPicks(displayed,state.bonds);
    selected=checkedAtoms.has(state.selected) ? state.selected : -1;
    if (selected>=0) selectOutside(outside.atom(selected));
    else if (checkedMirrors.has(state.mirror)) {
      const pick=checkedMirrors.get(state.mirror);
      selectOutside(pick.record,pick);
    } else if (checkedBonds.has(state.bond)) {
      const pick=checkedBonds.get(state.bond);
      selectedBond=pick.bond;selectedBondImage=pick.shift;selectOutside(pick.record);
    }
    solo.checked=Boolean(state.solo && (checkedAtoms.size || checkedMirrors.size));
    if (mode && mode===state.mode && measurementEpoch===state.measurementEpoch) marks=[...state.marks];
    revealAtomGroup=state.revealAtomGroup;
  }
  function structureHistoryState() {
    return {frame:draft.frame,removed:draft.removed,expansion:draft.expansion,picks:pickHistoryState()};
  }
  function currentHistory() {return draftView ? draft : sourceHistory;}
  function showHistoryNotice(operation,direction) {
    message(editHistoryText(operation,englishAudit(),direction));
    historyNotice={operation,direction};
  }
  function refreshHistoryLanguage() {
    if (!historyPane.hidden) renderHistory();
    if (historyNotice) showHistoryNotice(historyNotice.operation,historyNotice.direction);
  }
  function renderHistory() {
    viewGuide.sync();
    const history=currentHistory();
    undo.disabled=loading || !active() || !(editReview || history?.undo.length);
    redo.disabled=loading || !active() || Boolean(editReview) || !history?.redo.length;
    showHistory.disabled=loading || !active();
    restoreInitial.disabled=loading || !draftView || !draft?.initial ||
      draft.frame===draft.original && !draft.undo.length && !draft.start && !editReview;
    if (historyPane.hidden) return;
    const scroll=historyList.scrollTop;
    const focused=historyList.contains(doc.activeElement) ? doc.activeElement : null;
    const focusedIndex=focused ? [...historyList.querySelectorAll('.swb-history-step')].indexOf(focused) : -1;
    const steps=[...history.undo,...history.redo.slice().reverse()];
    const current=history.undo.length;
    const rows=[null,...steps].map((entry,index)=>{
      const item=el('li');
      const label=entry?.operation ? editHistoryText(entry.operation,englishAudit())
        : entry?.label ?? (index ? '编辑结构' : history.start ? '保留历史的起点' : '初始状态');
      const step=button(`${history.start+index} · ${label}`,()=>jumpHistory(index),'swb-history-step');
      if (entry?.operation) step.dataset.rdtVerbatim='';
      if (entry) {
        const kind=entry.frame ? '结构' : entry.display || entry.visibility ? '显示' : entry.picks || entry.condition ? '选区' : '视角';
        item.classList.add('swb-history-event');
        item.append(el('span','swb-history-kind',kind));
      }
      step.setAttribute('aria-current',String(index===current));
      item.append(step);
      return item;
    });
    historyList.replaceChildren(...rows);
    historyList.scrollTop=scroll;
    // Keep the next shortcut inside the workbench after replacing focused rows.
    if (focusedIndex>=0) {
      const target=focused.getAttribute('aria-current')==='true' ? current : focusedIndex;
      (rows[target] ?? rows[current]).querySelector('button').focus({preventScroll:true});
    }
  }
  let historyGroup;
  function recordHistory(entry,group) {
    const history=currentHistory();
    if (!history) return;
    if ((entry.visibility || entry.display) && !entry.picks) entry={...entry,picks:pickHistoryState()};
    const now=win.performance.now();
    if (!group || historyGroup?.key!==group || historyGroup.history!==history || now-historyGroup.time>400 || !history.undo.length) {
      history.undo.push(entry);
    }
    historyGroup=group ? {key:group,history,time:now} : undefined;
    if (history.undo.length>40) {history.undo.shift();history.start++;}
    history.redo.length=0;
    renderHistory();
  }
  function cameraAction(action) {
    const before=viewport.camera();action();recordCamera(before);
  }
  function recordCamera(camera,group) {
    viewGuide.sync();
    if (camera && active() && !loading && !editReview && JSON.stringify(camera)!==JSON.stringify(viewport.camera()))
      recordHistory({camera,label:'调整视角'},group);
  }
  function displayState() {
    return win.structuredClone({appearance:{...appearance,styles:[...appearance.styles]},fields:readSessionFields(displayFields),
      periodicView:capturePeriodicView(),vacuumCompression:vacuum.capture(),illustration:illustrations.capture(),
      colors:selectionTools.captureColors(),atomOpacities:[...atomOpacities],bondOpacities:[...bondOpacities]});
  }
  function rememberDisplay(group,camera,label,picks) {
    if (!active() || loading || editReview) return;
    const next=displayState();
    if (lastDisplay && JSON.stringify(next)!==JSON.stringify(lastDisplay)) {
      if (!label) label=JSON.stringify(next.appearance.cell)!==JSON.stringify(lastDisplay.appearance.cell) ? '调整晶胞线框'
        : JSON.stringify(next.appearance.bond)!==JSON.stringify(lastDisplay.appearance.bond) ? '调整键外观'
        : ['depthBlur','depthClear','depthSlope'].some(key=>next.appearance[key]!==lastDisplay.appearance[key])
          ? '调整景深模糊' : ['material','light','intensity','ambient','rim','contact','highlights','renderStyle','shadows']
            .some(key=>next.appearance[key]!==lastDisplay.appearance[key]) ? '调整材质与光照' : '调整显示';
      recordHistory({display:lastDisplay,camera,label,picks},group);
    }
    else if (camera) recordCamera(camera,group);
    lastDisplay=next;
  }
  function applyDisplay(state,deferred=false) {
    loadAppearance(state.appearance);
    if (state.illustration) illustrations.restore(state.illustration);
    if (state.vacuumCompression) vacuum.restore(state.vacuumCompression);
    const element=state.fields?.filterElement;
    if (deferred && typeof element==='string' && element && ![...filterElement.options].some(option=>option.value===element))
      filterElement.append(Object.assign(el('option','',element),{value:element}));
    applySessionFields(displayFields,state.fields);
    if (state.periodicView || ['imageA','imageB','imageC'].some(key=>state.fields?.[key]!==undefined))
      restorePeriodicView(state.periodicView,state.fields,deferred);
    if (state.atomOpacities) atomOpacities=readOpacityOverrides(state.atomOpacities);
    if (state.bondOpacities) bondOpacities=readOpacityOverrides(state.bondOpacities);
    if (state.colors && JSON.stringify(state.colors)!==JSON.stringify(selectionTools.captureColors())) selectionTools.restoreColors(state.colors);
    visibilityCache={};
    if (!deferred) {
      syncAppearanceControls();renderElements(true);renderPlanePanel();renderMeasure();
      lastDisplay=displayState();
    }
  }
  function captureStyle(kind) {
    const state=displayState(), frame=active();
    if (kind==='system') {
      delete state.fields.solo;
      return {display:state,visibility:visibilityState(),view:viewport.captureRelativeView(),family:styleFamily(frame),layout:atomLayoutKey(frame)};
    }
    delete state.appearance.wrap;
    const {fixedLayer,...appearance}=state.appearance;
    return {display:{appearance,fields:readSessionFields(basicDisplayFields)},
      bondCutoffs:{units:styleCutoffUnits(frame),uniform:uniformCutoff[unitKey()],pairs:[...cutoffs()]}};
  }
  function applyStyle({kind,style}) {
    const frame=active(), system=kind==='system';
    if (system && (!style.family || style.family!==styleFamily(frame))) return '体系样式需要相同的元素集合、周期方向和长度单位。';
    const before={display:displayState(),picks:pickHistoryState()};
    const camera=system && style.view ? viewport.camera() : undefined;
    const compatible=system && style.layout===atomLayoutKey(frame);
    const state={...style.display};
    if (system && !compatible) {delete state.colors;delete state.atomOpacities;delete state.bondOpacities;}
    if (system && !compatible && state.illustration) state.illustration={...state.illustration,items:
      state.illustration.items?.filter?.(item=>item?.points?.every?.(p=>!p?.key))||[]};
    if (compatible && Array.isArray(state.colors)) state.colors=state.colors.map(record=>({...record,ordinal:draftView ? draft.ordinal : ordinal}));
    const profile=!system && readStyleCutoffs(style.bondCutoffs,frame);
    if (profile && (uniformCutoff[unitKey()]!==profile.uniform || cutoffs().size!==profile.pairs.size ||
        [...profile.pairs].some(([pair,value])=>cutoffs().get(pair)!==value))) {
      before.visibility=visibilityState();
      const key=unitKey();
      uniformCutoff[key]=profile.uniform;
      cutoffByUnits[key]=profile.pairs;
      bondCache={};
    }
    applyDisplay(state);
    if (!system && before.visibility) renderCutoff('uniform');
    if (system) {
      const visibility=style.visibility;
      const current=visibilityState();
      const savedIds=new Set(compatible ? visibility.atoms.map(String) : []);
      const next=compatible ? {...visibility,atoms:frame.atoms.filter(atom=>savedIds.has(String(atom.id))).map(atom=>atom.id)}
        : {...current,uniform:visibility.uniform,pairs:visibility.pairs};
      if (JSON.stringify(current)!==JSON.stringify(next)) {
        before.visibility=current;
        restoreVisibility(next);
      }
    }
    if (camera && viewport.applyRelativeView(style.view)) before.camera=camera;
    lastDisplay=displayState();
    if (before.camera || before.visibility || JSON.stringify(before.display)!==JSON.stringify(lastDisplay))
      recordHistory({...before,label:'应用样式'});
    if (!system && style.bondCutoffs && !profile) return '已应用基础外观。成键阈值因单位不匹配或数据无效而保留原值。';
    return system && !compatible ? '已应用体系样式。逐原子、逐键和保留对象需要相同的原子编号与顺序。' : '已应用所选样式。';
  }
  function visibilityState() {
    return {atoms:[...hiddenAtoms],bonds:[...hiddenPrimaryBonds],outside:outside.entries(),
      uniform:{...uniformCutoff},pairs:Object.fromEntries(Object.entries(cutoffByUnits).map(([key,map])=>[key,[...map]]))};
  }
  function restoreVisibility(state,deferred=false) {
    restorationAtoms.clear();
    hiddenAtoms.clear();for (const id of state.atoms) hiddenAtoms.add(id);
    hiddenPrimaryBonds.clear();for (const key of state.bonds) hiddenPrimaryBonds.add(key);
    clearSceneSelection();outside.restore(state.outside);
    for (const key of Object.keys(uniformCutoff)) {
      uniformCutoff[key]=state.uniform[key];cutoffByUnits[key]=new Map(state.pairs[key]);
    }
    bondCache={};selected=-1;marks=[];solo.checked=false;
    if (!deferred) {renderAtom();renderCutoff('uniform');renderMeasure();}
  }
  function restore(from, to, deferred) {
    if (loading || !active()) return;
    if (editReview) {
      if (from==='undo') cancelEditPreview();
      return;
    }
    const history=currentHistory();
    const entry=history?.[from].at(-1);
    if (!entry || entry.frame && !editable()) return;
    historyGroup=undefined;
    history[to].push({label:entry.label,operation:entry.operation,...(entry.frame && structureHistoryState()),
      picks:(entry.picks || entry.frame) && pickHistoryState(),
      condition:entry.condition && selectionTools.captureSelection(),
      visibility:entry.visibility && visibilityState(),display:entry.display && displayState(),
      camera:entry.camera && (deferred?.camera ?? viewport.camera())});
    history[from].pop();
    applyHistoryState(entry,deferred);
    if (!deferred) {
      if (entry.frame) queueDraftSave(from==='undo' ? '撤销结构修改' : '重做结构修改');
      const onlySelection=entry.picks && !entry.frame && !entry.visibility && !entry.display;
      if (entry.operation) showHistoryNotice(entry.operation,from);
      else message(onlySelection ? (from==='undo' ? '已撤销选择。' : '已重做选择。')
        : (from==='undo' ? '已撤销修改。' : '已重做修改。'));
    }
  }
  function applyHistoryState(entry,deferred) {
    const refresh=deferred ?? {};
    // An earlier measuring session cannot replace a newer set of points. Keep them
    // across same-frame display changes, but never reinterpret their indices on another frame.
    const currentMarks=entry.frame && entry.frame!==active() ? [] : marks;
    if (entry.frame) {
      draft.frame=entry.frame;draft.edited=draft.frame!==draft.original;
      draft.removed=entry.removed;draft.expansion=entry.expansion;
      refresh.frame=true;
    }
    if (entry.display) {applyDisplay(entry.display,true);refresh.display=true;}
    if (entry.visibility) {restoreVisibility(entry.visibility,true);refresh.visibility=true;}
    if (entry.picks || entry.frame) {
      marks=currentMarks;
      applyPickHistory(entry.picks ?? {primary:entry.checked ?? [],selected:entry.selected,
        mirrors:[],bonds:[],marks:[],mode,revealAtomGroup:false});
      refresh.picks=true;
    }
    if (entry.condition) {
      selectionTools.restoreSelection(entry.condition);refresh.picks=true;
    }
    if (entry.camera) refresh.camera=entry.camera;
    if (!deferred) finishHistoryRestore(refresh);
  }
  function finishHistoryRestore(refresh) {
    clearReview();
    if (refresh.display) syncAppearanceControls();
    if (refresh.frame || refresh.display) syncPeriodicControls();
    if (refresh.frame || refresh.display || refresh.visibility) {
      renderElements(true);
      renderCutoff('uniform');
      render();
    } else if (refresh.picks) {
      renderAtom();renderMeasure();renderHistory();
    } else renderHistory();
    if (refresh.camera) viewport.setCamera(refresh.camera);
    lastDisplay=displayState();
  }
  function jumpHistory(index) {
    if (loading || !active()) return;
    clearEdit();
    const history=currentHistory(), frame=active();
    const from=index<history.undo.length ? 'undo' : 'redo';
    const to=from==='undo' ? 'redo' : 'undo';
    const count=Math.abs(index-history.undo.length);
    if (!count) return;
    // Move the reversible state between stacks without drawing any intermediate frame.
    const refresh={};
    for (let i=0;i<count;i++) restore(from,to,refresh);
    finishHistoryRestore(refresh);
    if (active()!==frame) queueDraftSave('定位操作历史');
    message('已定位到所选步骤。');
    historyList.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
  }
  function resetInitial() {
    if (!editable() || !draft.initial) return;
    clearEdit();
    const entry={...structureHistoryState(),display:displayState(),visibility:visibilityState(),camera:viewport.camera(),label:'恢复初始结构'};
    recordHistory(entry);
    applyHistoryState(draft.initial);
    queueDraftSave('恢复初始结构');
    message('已恢复打开时的结构及视图。');
    historyList.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
  }
  function addAtom() {
    if (!editable()) return;
    const frame = active();
    const ids = new Set([...frame.atoms.map(atom=>atom.id),...draft.removed.keys(),
      ...(expansion()?.base.atoms.map(atom=>atom.id) ?? [])].map(String));
    let id = frame.atoms.length + 1;
    while (ids.has(String(id))) id++;
    const position = (frame.atoms[selected]?.position || frame.origin || [0, 0, 0]).slice();
    const atom={id,element:'C',position,...(frame.coordinateKind==='image' && {imageFlags:[0,0,0],unwrappedPosition:[...position]})};
    change({...frame,atoms:[...frame.atoms,atom],speciesChanged:true},frame.atoms.length,marks,false,'添加原子 #'+id);
    atomMetadata.open=true;
    atomElement.focus({preventScroll:true}); atomElement.select();
  }
  function removedIdConflict() {
    message(englishAudit() ? 'An atom ID matches an earlier deletion. Nothing deleted. Undo the expansion or open an earlier copy.'
      : '原子 ID 与已删除的位点重复。此次未删除任何原子，请先撤销扩胞或恢复较早的副本。',true);
  }
  function deleteAtoms(indices) {
    if (!editable() || editReview) return;
    const frame = active();
    const targets=new Set(indices.filter(i=>frame.atoms[i]));
    if (!targets.size) return;
    const deleted=[];
    const atoms=frame.atoms.filter((atom,index)=>{
      if (!targets.has(index)) return true;
      deleted.push(atom);return false;
    });
    const removed=recordRemovedAtoms(frame.atoms,draft.removed,deleted);
    if (!removed) {removedIdConflict();return;}
    const hidden=deleted.filter(atomHidden);
    change({...frame,atoms,speciesChanged:true},atoms.indexOf(frame.atoms[selected]),[],false,
      atomActionLabel('删除原子',deleted),{removed,unhide:hidden.length ? hidden : undefined,
        historyAction:{kind:'deletion',element:deleted.every(a=>a.element===deleted[0].element) ? deleted[0].element : undefined}});
  }
  function restoreAtoms(indices) {
    if (loading || editReview) return;
    const frame=active();
    const records=editable() ? indices.filter(i=>i>=frame.atoms.length).map(i=>draft.removed.get(tableCatalog?.atoms[i]?.id)).filter(Boolean) : [];
    if (!records.length) {setAtomsHidden(indices,false);return;}
    // Older drafts may have reused an ID for a replica. Refuse the whole restore before changing state.
    const occupied=new Set(frame.atoms.map(atom=>String(atom.id)));
    for (const {atom} of records) {
      const id=String(atom.id);
      if (occupied.has(id)) {
        message(englishAudit() ? 'Atom ID '+id+' is already in use. No atoms restored. Undo the expansion or return to an earlier copy.'
          : '原子 ID '+id+' 已被占用。未还原任何原子，请先撤销扩胞或恢复较早的副本。',true);
        return;
      }
      occupied.add(id);
    }
    const {atoms,removed}=restoreRemovedAtoms(frame.atoms,draft.removed,records);
    const hidden=indices.map(i=>frame.atoms[i]).filter(atom=>atom && atomHidden(atom));
    for (const {atom} of records) restorationAtoms.delete(atom.id);
    change({...frame,atoms},atoms.indexOf(frame.atoms[selected]),[],false,
      atomActionLabel('还原原子',[...records.map(record=>record.atom),...hidden]),{removed,unhide:hidden.length ? hidden : undefined});
  }
  function applyAtomConstraint(flags) {
    if (!editable() || selected < 0 || (latticeConstraints && !active()?.cell)) return;
    const frame = active();
    const {atoms, edited} = editConstraints(frame.atoms,[selected],flags);
    if (!edited) return;
    change({...frame,atoms},selected,marks,true,'修改原子 #'+frame.atoms[selected].id+' 的约束');
    message(`原子 #${selected + 1} 的约束已更新，可撤销。`);
  }
  function applyAtom() {
    if (!editable() || selected < 0) return;
    const frame = active(), old = frame.atoms[selected];
    const raw = atomElement.value.trim(), values = readVector(pos.values);
    const sameElement = raw === (old.element ?? '') || (!raw && old.element === 'X');
    if (!values.every(Number.isFinite) || (!sameElement && !/^[a-zA-Z]{1,3}$/.test(raw))) {
      message('请输入有限的坐标和 1–3 个英文字母组成的元素符号。', true); return;
    }
    const unchanged = displayedPosition?.every((value, i) => pos.values[i].value === value);
    const element=sameElement ? old.element : raw[0].toUpperCase()+raw.slice(1).toLowerCase();
    // Removing the identity of a known element is also a substitution.
    const replacing=element!==old.element && old.element && normalizeElementSymbol(old.element)===old.element;
    let position,atom,model;
    try {
      position=unchanged ? old.position : atomBasis==='fractional' ? atomTransform.toCartesian(values) : values;
      model=editSiteElement(frame,selected,element);
      atom=moveAtom(model,model.atoms[selected],position);
    } catch (error) { message(errorText(error),true); return; }
    const type = atomType.value.trim(), label = atomLabel.value.trim();
    if (!type) delete atom.type;
    else if (type !== String(old.type ?? '').trim()) atom.type = /^\d+$/.test(type) && Number.isSafeInteger(Number(type)) ? Number(type) : type;
    if (label && (!replacing || label!==String(old.label ?? '').trim())) atom.label = label;
    else delete atom.label;
    const atoms = model.atoms.slice(); atoms[selected] = atom;
    const coordinates = point => `(${point.map(fmt).join(', ')})`;
    const positionDiff = position.some((n, i) => n !== old.position[i]);
    const detail = [
      element !== old.element && `元素 ${old.element} → ${element}`,
      positionDiff && `笛卡尔坐标 ${coordinates(old.position)} → ${coordinates(position)} ${unitsLabel(frame)}`,
      atom.type !== old.type && `类型 ${old.type ?? '无'} → ${atom.type ?? '无'}`,
      atom.label !== old.label && `标签 ${old.label ?? '无'} → ${atom.label ?? '无'}`,
    ].filter(Boolean);
    if (!detail.length) { message('原子属性没有变化。'); return; }
    let summary=`原子 #${selected + 1}：${detail.join('；')}。`;
    if (replacing) {
      if (englishAudit()) {
        const changes=detail.map(item=>win.rdtLocale?.text?.(item) ?? item);
        summary=`Atom #${selected + 1}: ${changes.join('; ')}. `+
          'Substitution clears the old site type, label, mass, charge and velocity, and all forces and magnetic moments. No new mass is inferred.';
      } else summary+='替位会清除该位点原有的类型、标签、质量、电荷和速度，以及全帧的力和磁矩。不会自动填入新质量。';
    }
    previewEdit({...model, atoms, speciesChanged:model.speciesChanged || element !== old.element},
      summary,{showFrame:true,anchor:atomForm,historyAction:replacing ? {kind:'substitution'} : undefined});
  }
  function applyCell() {
    if (!editable()) return;
    const preserve = preservePosition.value;
    if (!preserve) {periodicError(cellFeedback,'请先选择晶胞变化时要保留哪种坐标。');preservePosition.focus({preventScroll:true});return;}
    try {
      const cell = matrix.map(vector => readVector(vector.values));
      const originValue = readVector(origin.values);
      const nextPbc = pbc.map(node => node.value === 'yes');
      const nextKnown = pbc.map(node => node.value !== 'unknown');
      const current = active();
      const {frame, moved} = transformCell(current, {cell, origin:originValue, preserve});
      const previousOrigin = current.origin ?? [0, 0, 0];
      if (current.cell && cell.every((v, i) => v.every((n, j) => n === current.cell[i][j])) &&
          originValue.every((n, i) => n === previousOrigin[i]) && nextPbc.every((v, i) => v === Boolean(current.pbc?.[i])) &&
          nextKnown.every((v, i) => v === (current.pbcKnown?.[i] ?? !current.lammps))) {
        periodicError(cellFeedback,'晶胞、原点和周期边界没有变化。');return;
      }
      const boundary = pbc.map((node, i) => `${CELL_AXES[i]}=${node.selectedOptions[0].textContent}`).join('，');
      const constraint = latticeConstraints && current.atoms.some(hasFixedAxis) ? ' 固定轴仍按新晶胞的 a/b/c 定义。' : '';
      let removed;
      if (draft.removed.size) {
        const removedAtoms=[...draft.removed.values()].map(record=>record.atom);
        const converted=transformCell({...current,atoms:removedAtoms},{cell,origin:originValue,preserve}).frame.atoms;
        removed=new Map([...draft.removed].map(([id,record],i)=>[id,{...record,atom:converted[i]}]));
      }
      periodicError(cellFeedback);
      previewEdit({...frame, pbc:nextPbc, pbcKnown:nextKnown},
        `${preserve === 'cartesian' ? '保持笛卡尔坐标' : '保持分数坐标'}：${moved} / ${frame.atoms.length} 个原子的笛卡尔位置变化。周期边界：${boundary}。${constraint}`,
        {anchor:cellForm,showFrame:true,removed});
    } catch (error) {periodicError(cellFeedback,errorText(error));}
  }
  function previewRemoveCell() {
    if (!editable() || !active().cell) return;
    const frame = active();
    if (latticeConstraints && frame.atoms.some(hasFixedAxis)) { message('分数坐标固定轴依赖晶胞。请先处理固定约束，再删除晶胞。', true); return; }
    const next={...frame,cell:null,origin:[0,0,0],pbc:[false,false,false],pbcKnown:[true,true,true]};
    delete next.coordinateKind;
    const hasImages=frame.atoms.some(atom=>atom.imageFlags || atom.unwrappedPosition);
    if (hasImages) next.atoms=frame.atoms.map(({imageFlags,unwrappedPosition,...atom})=>atom);
    const removed=new Map([...draft.removed].map(([id,{atom:{imageFlags,unwrappedPosition,...atom},...record}])=>[id,{...record,atom}]));
    previewEdit(next,'删除晶胞并停用周期边界。保留原子的笛卡尔位置。'+(hasImages ? ' 已清除原晶胞的镜像标记。' : ''),{anchor:cellForm,showFrame:true,removed});
  }
  function previewWrap() {
    if (!editable()) return;
    try {
      const {frame, moved} = wrapPeriodic(active());
      if (!moved) {periodicError(cellFeedback,'已确认的周期方向上没有需要回卷的原子。');return;}
      const axes = CELL_AXES.filter((_, i) => knownPeriodicAxes(frame)[i]).join('、');
      const removed=new Map();
      if (draft.removed.size) {
        const wrapped=wrapPeriodic({...active(),atoms:[...draft.removed.values()].map(record=>record.atom)}).frame.atoms;
        [...draft.removed].forEach(([id,record],i)=>removed.set(id,{...record,atom:wrapped[i]}));
      }
      periodicError(cellFeedback);
      previewEdit(frame, `沿 ${axes} 回卷 ${moved} / ${frame.atoms.length} 个原子；只改变周期镜像位置，不改变原子数量或固定标志。`,{anchor:cellForm,showFrame:true,removed});
    } catch (error) {periodicError(cellFeedback,errorText(error));}
  }
  function produceExport(frame,format,precision) {
    return exportWorkbenchStructure(frame,format,{constraintBasis:latticeConstraints ? 'lattice' : 'cartesian',precision,
      includeCell:cp2kIncludeCell.checked,includeFixed:cp2kFixed.checked,includeKinds:cp2kKinds.checked,scaled:cp2kCoordinates.value==='fractional'});
  }
  function renderExportFields(node,items) {
    node.replaceChildren(...(items || []).flatMap(([label,description])=>[el('dt','',label),el('dd','',description)]));
    node.hidden=!items?.length;
  }
  function cp2kStructureContext(frame) {
    const current=[...checkedAtoms].filter(i=>frame.atoms[i] && !atomHidden(frame.atoms[i]));
    return {frame,baseline:draftView ? draft?.base : sourceFrame,precision:exportPrecision.valueAsNumber,
      constraintBasis:latticeConstraints ? 'lattice' : 'cartesian',
      label:path.split('/').at(-1)+' · '+(draftView ? '编辑副本' : '第 '+(ordinal+1)+' 帧'),
      groups:[...(current.length ? [{name:'当前画布或原子表选择',indices:current}] : []),...selectionTools.projectGroups()]};
  }
  async function showCp2kProject() {
    if (!cp2k?.openProject || updateProject.disabled) return;
    const frame=active(), name=projectPath.value.trim();
    stopPlayback();
    updateProject.disabled=true;
    try {
      closeCp2kProject?.();
      closeCp2kProject=await cp2k.openProject({parent:root,name,structure:cp2kStructureContext(frame)});
    } catch(error) {
      if (!disposed) message('无法打开 CP2K 项目：'+errorText(error),true);
    } finally {
      if (!disposed) renderNav();
    }
  }
  async function showCp2kBuilder(run) {
    const frame=active();
    if (!guardInput(frame) || !canGenerate('cp2k')) return;
    stopPlayback();
    const inputOrdinal=ordinal,inputDraft=draftView,inputSource=sourceFrame;
    const request=++calculationRequest;
    try {
      const {openCp2kBuilder}=await import('./cp2k-builder-view.mjs');
      if (request!==calculationRequest || !guardInput(frame)) return;
      closeCalculationInput?.();
      const labTool=!run && pendingLabTool;
      pendingLabTool=null;
      closeCalculationInput=openCp2kBuilder({parent:root,onCampaign,frame,labTool,analysisSave:onExportAnalysis,sourceName:path.split('/').at(-1).replace(/\.[^.]+$/,''),
        constraintBasis:latticeConstraints ? 'lattice' : 'cartesian',settings:source.cp2kSettings,
        ...cp2k,...(run && {next:{run}}),save:data=>onExport({...data,extension:'.inp'}),
        getSelectedAtomIndices:()=>{
          if(!guardInput(frame)||sourceFileChanged||ordinal!==inputOrdinal||
            draftView!==inputDraft||sourceFrame!==inputSource)return null;
          if(checkedMirrors.size)return null;
          const selection=[...checkedAtoms];
          if(selection.some(i=>!Number.isSafeInteger(i)||i<0||i>=frame.atoms.length))return null;
          return selection.sort((a,b)=>a-b);
        },
        openTemplate:cp2k?.openProject && (async (current,parent)=>{
          const {chooseCp2kTemplate}=await import('./cp2k-templates.mjs');
          if (disposed) return;
          const template=await chooseCp2kTemplate(parent);
          if (!template || disposed) return;
          return cp2k.openProject({parent,name:template.main,template,
            structure:{...cp2kStructureContext(frame),frame:current,baseline:undefined}});
        }),
        openAdvanced:cp2k?.openProject && ((generated,parent)=>cp2k.openProject({parent,name:generated.name,
          text:generated.text,structure:{...cp2kStructureContext(frame),frame:generated.frame,baseline:generated.frame}}))});
    } catch(error) {
      if (request===calculationRequest && guardInput(frame)) message('无法打开 CP2K 输入生成器：'+errorText(error),true);
    }
  }
  function prepareExport(frame = active(), suffix) {
    if (loading || exporting || editReview || !active() || typeof onExport !== 'function') return;
    stopPlayback(); clearReview();
    const format = exportFormat.value;
    try {
      const result = produceExport(frame,format,exportPrecision.valueAsNumber);
      const stem=format==='cp2k' && cp2kPrefix.value.trim() ? batchStem(cp2kPrefix.value) : undefined;
      const payload = {...result, format, suffix, stem, destination:destination.value};
      // Keep the reviewed revision in memory only. A standard cell or input bundle is not a save of the working copy.
      const generatedFrame = initialDraft && !suffix && !result.files && frame===active() ? frame : undefined;
      const warnings = warningText(result.warnings);
      if (!warnings.length && !result.review?.length) {void sendExport(payload,generatedFrame);return;}
      exportReview = {payload,generatedFrame};
      if (suffix) {
        revealInspector(exportPanel);
        exportPanel.closest('.swb-tool-card').open = true;
        exportPanel.closest('.swb-tool-group').open = true;
      }
      const fields=stem ? result.review.map(([label,description])=>[label.startsWith('.') || label.startsWith('-') ? stem+label : label,description]) : result.review;
      renderExportFields(reviewFields,fields);showWarnings(reviewWarnings,warnings);review.hidden=false;
      message('请在导出区确认本次格式转换。');
      reviewButtons.firstElementChild.focus({preventScroll:true});
    } catch (error) {
      message(`无法安全导出：${errorText(error)}`, true);
    }
  }
  async function sendExport(payload,generatedFrame) {
    if (exporting || disposed) return;
    clearReview(); exporting = true; renderNav(); message('正在导出当前帧…');
    try {
      const result = await onExport(payload,generatedFrame);
      if (disposed) return;
      const complete=payload.files?.length && result?.written?.length===payload.files.length;
      const receipt=complete && result.ok===undefined ? {...result,ok:true} : result;
      message(fileSaveMessage(receipt,exportText,{cancelled:'已取消导出。',
        saved:result?.recoverable ? '已覆盖保存。已保存上一版，可在这里恢复。'
          : payload.suffix?.startsWith('standard-') ? '已导出所选晶胞。' : '已导出当前帧。'}));
    } catch (error) {
      if (!disposed) message(`导出失败：${errorText(error)}`, true);
    } finally {
      exporting = false;
      if (!disposed) renderNav();
    }
  }
  async function inspectPreviousStructure() {
    if (disposed || loading || exporting || editReview || !active() || typeof onInspectStructure!=='function') return;
    exporting=true;renderNav();message('正在核对本机两版…');
    try {
      const result=await onInspectStructure();
      if (disposed) return;
      if (result?.error) message(result.error,true);
      else if (result?.cancelled) message('已取消比较。');
      else if (result?.inspected!==true) message('未能核实上一版的处理结果，请检查目标文件。',true);
      else message(result.saved===true ? '上一版已另存为新文件，当前文件和备份未改动。' : '已比较两版，文件未改动。');
    } catch {
      if (!disposed) message('未能核实上一版的处理结果，请检查目标文件。',true);
    } finally {
      exporting=false;
      if (!disposed) renderNav();
    }
  }
  async function restorePreviousStructure() {
    if (disposed || loading || exporting || editReview || !active() || typeof onRestoreStructure!=='function') return;
    clearReview();exporting=true;renderNav();message('正在恢复本机上一版…');
    try {
      const result=await onRestoreStructure();
      if (result?.error) throw Error(result.error);
      if (result!==false && !result?.cancelled && result?.restored!==true) throw Error('未收到恢复结果。');
      if (!disposed) message(result===false || result?.cancelled ? '已取消恢复。'
        : '已恢复本机上一版。如正在查看该文件，请重新打开。');
    } catch (error) {
      if (!disposed) message('恢复失败：'+errorText(error),true);
    } finally {
      exporting=false;
      if (!disposed) renderNav();
    }
  }
  const imageSettings=()=>({format:imageFormat.value,transparent:imageTransparent.checked && imageFormat.value!=='pdf',
    scale:Number(imageScale.value),dimensions:customImageDimensions()});
  async function previewVectorImage() {
    if (previewVector.disabled || !vectorFormat()) return;
    const request=frameRequest;
    try {
      const blob=await viewport.capture(imageSettings());
      if (disposed || request!==frameRequest) return;
      releaseVector();
      vectorImage.src=win.URL.createObjectURL(blob);
      await vectorImage.decode();
      if (disposed || request!==frameRequest) {releaseVector();return;}
      vectorDialog.showModal();
    } catch (error) {
      releaseVector();
      if (!disposed) message('矢量图预览失败。'+errorText(error),true);
    }
  }
  async function exportViewImage() {
    if (canvasUnavailable || exportingImage || loading || !active() || typeof onExportImage !== 'function') return;
    exportingImage = true; renderNav();
    const request=frameRequest;
    try {
      const settings=imageSettings(),{format}=settings;
      const {width,height}=viewport.captureSize(settings.scale,settings.dimensions);
      const blob = await viewport.capture(settings);
      const result = disposed ? false : await onExportImage({format,blob,width,height});
      if (!disposed && request===frameRequest) message(fileSaveMessage(result,exportText,{
        cancelled:'已取消图片导出。',saved:'已保存结构图片。'}));
    } catch (error) {
      if (!disposed && request===frameRequest) message(`图片导出失败：${errorText(error)}`, true);
    } finally {
      exportingImage = false;
      if (!disposed) renderNav();
    }
  }
  function syncImageAspect() {
    const ratio=imageWidth.valueAsNumber/imageHeight.valueAsNumber;
    if (Number.isFinite(ratio) && ratio>0) lockedImageRatio=ratio;
    renderImageSize();
  }
  function customImageDimensions() {
    return imageScale.value==='custom' ? {width:imageWidth.valueAsNumber,height:imageHeight.valueAsNumber} : undefined;
  }
  function renderImageSize() {
    const dimensions=customImageDimensions();
    imageDimensions.hidden=!dimensions;
    const {w,h,width,height,crop,valid}=viewport.captureSize(Number(imageScale.value),dimensions);
    const pdf=imageFormat.value==='pdf';
    const invalidPdf=pdf && valid && [width,height].some(n=>n<400 || n>5000);
    imageTransparent.closest('label').hidden=pdf;
    vectorNote.hidden=previewVector.hidden=!vectorFormat();
    const label=invalidPdf ? 'PDF 每边需要 400 至 5000 px，请调整图片尺寸。' : valid ? `${width} × ${height} px` : dimensions ? '尺寸须为正整数，每边最多 8192 px，总计最多 1600 万像素。'
      : w && h ? '画面过大，请降低导出分辨率。' : '';
    if (imageSize.dataset.label!==label) {imageSize.textContent=label;imageSize.dataset.label=label;}
    imageSize.hidden=!label;
    previewVector.disabled=!valid || invalidPdf || canvasUnavailable || loading || !active() || exportingImage;
    imageExportButton.disabled=previewVector.disabled || typeof onExportImage!=='function';
    const showGuide=dimensions && valid && active() && imageExportPanel.open && imageExportPanel.getClientRects().length;
    imageGuide.hidden=!showGuide;
    if (showGuide) {
      Object.assign(imageGuide.style,{left:canvas.offsetLeft+'px',top:canvas.offsetTop+'px',width:w+'px',height:h+'px'});
      Object.assign(imageCrop.style,{left:crop.x+'px',top:crop.y+'px',width:crop.width+'px',height:crop.height+'px'});
    }
  }
  function clearBatchReview() {
    batchPending = null; batchReview.hidden = true;
  }
  function discardExportReviews() {
    clearReview();
    if (batchPending || preparingBatch) batchOutput.textContent='';
    clearBatchReview();
    // Only revoke unconfirmed work. A directory write, audit, repair or
    // explicit resume owns its own controller and must not be interrupted.
    if (preparingBatch) {
      const stale=preparingBatch;
      preparingBatch=null;
      stale.abort();
      if (batchJob===stale) {
        batchJob=null;batchStop.hidden=true;
        if (!disposed) renderNav();
      }
    }
  }
  function updateBatchRange() {
    const frameRange = batchMode.value === 'frames';
    batchStartCaption.firstElementChild.textContent = frameRange ? '起始帧序号' : '起始原始步号';
    batchEndCaption.firstElementChild.textContent = frameRange ? '结束帧序号' : '结束原始步号';
    batchStart.min = batchEnd.min = frameRange ? '1' : '';
    batchStart.max = batchEnd.max = frameRange ? String(Math.max(1,count)) : '';
    if (frameRange && !customBatchEnd) batchEnd.value = String(Math.max(1,count));
    const busy = Boolean(batchJob) || batchWriting;
    for (const node of [batchMode,batchStart,batchEnd,batchStride,batchPrefix]) node.disabled = busy;
    batchButton.disabled = !count || busy || !onExportBatch;
    resumeBatch.disabled = busy;
    auditButton.disabled=fillButton.disabled=busy;
  }
  async function refreshBatchCheckpoint() {
    if (!batchJournal || !isTrajectory || disposed) return;
    try {
      const snapshot = await batchJournal.load(storageKey);
      const local=snapshot?.plan.destination==='local' ? snapshot : await batchJournal.load(storageKey,true);
      if (disposed) return;
      auditButton.hidden=!(local?.plan.directory && win.rdtNative?.auditStructureBatchFile);
      const remaining = snapshot && remainingBatchEntries(snapshot.plan.entries,snapshot.records).length;
      const issue=remaining && (sourceFileChanged ? auditSourceError : batchResumeIssue(snapshot.plan,source));
      resumeBatch.hidden = !remaining || Boolean(issue);
      checkpointStatus.textContent = !remaining ? '' : issue || '上次导出还有 '+remaining+' 个文件可续跑 · '+snapshot.plan.stem;
    } catch { checkpointStatus.textContent = '导出进度记录暂不可用。'; }
  }
  async function auditLastBatch() {
    if (!batchJournal || !win.rdtNative?.auditStructureBatchFile || batchJob || batchWriting || disposed) return;
    clearBatchReview();clearAudit();batchReport.hidden=true;
    const job=batchJob=new AbortController();
    batchStop.hidden=false;renderNav();
    batchOutput.textContent='请选择上次批量导出的本机目录。';
    try {
      const snapshot=await batchJournal.load(storageKey,true);
      const result=await auditLocalBatch(win.rdtNative,snapshot,job.signal,(done,total)=>{
        if (!disposed) batchOutput.textContent=(englishAudit() ? 'Checking files: ' : '正在验收：')+done+' / '+total;
      });
      if (!result || disposed) {batchOutput.textContent='已取消验收。';return;}
      auditResult=result;renderAudit();
      if (result.missing.length) {
        await checkBatchSource(result.plan,source);
        if (sourceFileChanged) throw Error(auditSourceError);
        job.signal.throwIfAborted();
        fillButton.hidden=false;
      }
      batchOutput.textContent='验收完成。只补有原始校验记录的缺失文件，已有文件不会被覆盖。';
    } catch (error) {
      if (!disposed) batchOutput.textContent=job.signal.aborted ? '已取消验收。' : errorText(error);
    } finally {
      batchJob=null;batchStop.hidden=true;if (!disposed) renderNav();
    }
  }
  async function fillMissingBatch() {
    if (batchJob || batchWriting || disposed || !auditResult?.missing.length || fillButton.hidden) return;
    const audit=auditResult,{plan,missing}=audit,job=batchJob=new AbortController();
    renderNav();
    try {
      assertRepairJournal(audit,await batchJournal.load(storageKey,true));
      await checkBatchSource(plan,source);
      if (sourceFileChanged || missing.some(row=>row.entry.index>=count)) throw Error(auditSourceError);
      job.signal.throwIfAborted();
      const entries=missing.map(row=>row.entry);
      const question=englishAudit() ? 'Fill only these missing files?' : '只补齐以下缺失文件？';
      if (!win.confirm(question+' ('+entries.length+')\n'+plan.directory+'\n\n'+entries.map(e=>e.name).join('\n'))) {
        batchOutput.textContent='已取消补齐。';return;
      }
      batchJob=null;
      await writeBatch(batchPayload(plan,entries,null,audit));
    } catch(error) {
      if (!disposed) batchOutput.textContent=errorText(error);
    } finally {
      if (batchJob===job) {batchJob=null;clearAudit();if (!disposed) renderNav();}
    }
  }
  async function convertedBatchFrame(index,plan) {
    const raw=await readFrame(index);
    const result=produceExport(sourceIsLammps ? applyLammpsSettings(raw,plan.settings) : raw,plan.format,plan.precision);
    return {...result,step:stepLabel(raw) || null};
  }
  function batchPayload(plan,entries,cached,repair) {
    const warnings = new Set(plan.warnings);
    const pending=new Map(),expected=new Map(repair?.missing.map(row=>[row.entry.name,row.receipt]));
    return {plan,entries,repair,pending,stem:plan.stem,destination:plan.destination,read:async entry => {
      const result = cached && entry.index === cached.index ? cached.result : await convertedBatchFrame(entry.index,plan);
      const extra = warningText(result.warnings).filter(note => !warnings.has(note));
      if (extra.length) {
        const question = englishAudit() && extra.includes(xyzOccupancyWarning)
          ? 'Additional conversion warnings for frame '+(entry.index+1)+'\n\n'+extra.map(note=>win.rdtLocale?.text?.(note) ?? note).join('\n')+'\n\nContinue exporting?'
          : '第 '+(entry.index+1)+' 帧有额外的转换警告\n\n'+extra.join('\n')+'\n\n继续导出？';
        if (!win.confirm(question)) throw new DOMException('用户结束了批次。','AbortError');
        extra.forEach(note => warnings.add(note));
      }
      if (plan.destination==='local' && batchJournal && win.rdtNative?.auditStructureBatchFile) {
        const proof=await frameReceipt(entry,plan.format,result);
        if (repair && (sourceFileChanged || source.fingerprint!==plan.fingerprint || !sameReceipt(proof,expected.get(entry.name))))
          throw Error(outputChanged);
        if (!repair) pending.set(entry.name,proof);
      } else if (repair) throw Error(outputChanged);
      return result.text;
    }};
  }
  async function resumeBatchExport() {
    if (!batchJournal || batchJob || batchWriting || disposed) return;
    const job=batchJob=new AbortController();
    clearBatchReview();batchStop.hidden=false;renderNav();
    batchOutput.textContent='正在核验原轨迹的 SHA-256…';
    try {
      const snapshot = await batchJournal.load(storageKey);
      job.signal.throwIfAborted();
      if (!snapshot || disposed) return;
      const {plan,records} = snapshot;
      if (sourceFileChanged) throw Error(auditSourceError);
      const entries = remainingBatchEntries(plan.entries,records);
      if (!entries.length) { void refreshBatchCheckpoint(); return; }
      if (entries.some(entry => entry.index >= count)) throw Error('仍有帧在索引中。请等索引完成后续跑。');
      await verifyBatchSource(plan,source,job.signal);
      job.signal.throwIfAborted();
      batchJob=null;
      await writeBatch(batchPayload(plan,entries),{resuming:true});
    } catch (error) {
      if (!disposed) batchOutput.textContent=job.signal.aborted ? '批量导出已停止。' : errorText(error);
    } finally {
      if (batchJob===job) {batchJob=null;batchStop.hidden=true;if (!disposed) renderNav();}
    }
  }
  async function prepareBatch() {
    if (batchJob || batchWriting || !onExportBatch || !batchForm.reportValidity()) return;
    if (exportFormat.value==='cp2k') { message('CP2K 的两份文件请通过「导出当前帧」保存。',true);return; }
    clearBatchReview();
    const job = preparingBatch = batchJob = new AbortController(), signal = job.signal;
    const format = exportFormat.value, precision = exportPrecision.valueAsNumber, target = destination.value;
    const requestedStart = batchStart.valueAsNumber, requestedEnd = batchEnd.valueAsNumber;
    const useSteps = batchMode.value === 'steps', stride = batchStride.valueAsNumber;
    const settings = lammpsSettings;
    batchStop.hidden = false; renderNav();
    batchReport.hidden = true;
    batchOutput.textContent = '正在准备批量导出…';
    try {
      const stem = batchStem(batchPrefix.value);
      if (![requestedStart,requestedEnd,stride].every(Number.isSafeInteger) || stride < 1 || requestedEnd < requestedStart)
        throw new Error('请检查起始和结束范围，以及帧间隔。');
      const max = count;
      const indexes = useSteps
        ? await source.batchOrdinals(requestedStart,requestedEnd,stride)
        : Array.from({length:Math.max(0,Math.floor((Math.min(requestedEnd,max)-requestedStart)/stride)+1)},(_,i) => requestedStart-1+i*stride);
      signal.throwIfAborted();
      if (!indexes.length || indexes[0] < 0) throw new Error('区间内没有可导出的已索引帧。');
      const plan = {id:win.crypto.randomUUID(),stem,destination:target,format,precision,settings,fingerprint:source.fingerprint,
        dumpMappingKey:source.dumpMappingKey};
      if (sourceFileChanged) throw Error(auditSourceError);
      await captureBatchSource(plan,source,signal);
      signal.throwIfAborted();
      const first = await convertedBatchFrame(indexes[0],plan);
      signal.throwIfAborted();
      const warnings = new Set(warningText(first.warnings));
      const entries = indexes.map(index => ({index,name:stem+'-'+(index+1)+first.extension}));
      plan.entries = entries; plan.warnings = [...warnings];
      batchPending = batchPayload(plan,entries,{index:indexes[0],result:first});
      batchOutput.textContent = '共 '+entries.length+' 个文件 · '+entries[0].name+' 至 '+entries.at(-1).name+
        (indexing || source.indexError ? ' · 仅包含当前已索引的帧' : '');
      batchWarning.textContent=batchResumeIssue(plan,source);
      batchWarning.hidden=!batchWarning.textContent;
      if (warnings.size || first.review?.length || !batchWarning.hidden) {
        renderExportFields(batchFields,first.review);
        showWarnings(batchWarnings,[...warnings].map(note => note.replace('仅导出当前帧结构','逐帧导出结构')));
        batchReview.hidden = false;
      }
    } catch (error) {
      if (!disposed && preparingBatch===job) batchOutput.textContent = signal.aborted ? '已停止批量导出准备。' : errorText(error);
    } finally {
      if (preparingBatch===job) {
        preparingBatch=batchJob=null; batchStop.hidden=true;
        if (!disposed) renderNav();
      }
    }
    if (!signal.aborted && batchPending && batchReview.hidden) await writeBatch(batchPending);
  }
  async function writeBatch(payload,{resuming=false}={}) {
    if (batchWriting || disposed) return;
    clearBatchReview(); clearAudit(); batchWriting = true;
    const {signal} = batchJob = new AbortController();
    const {plan,repair} = payload;
    const newBatch=!resuming && !repair;
    let awaitingListing=newBatch && plan.destination==='remote';
    async function verifyBeforeWriting() {
      signal.throwIfAborted();
      if (sourceFileChanged || plan.fingerprint!==source.fingerprint) throw Error(auditSourceError);
      if (plan.sourceSha256) await verifyBatchSource(plan,source,signal);
      signal.throwIfAborted();
    }
    let journalReady = false, journalFailed = false, changes = [];
    async function startJournal(onlyIfEmpty=false) {
      try { await batchJournal.start(storageKey,plan,changes,{onlyIfEmpty}); journalReady=true; }
      catch { journalFailed=true; }
      changes=[];
    }
    async function savePlan(directory,directoryId) {
      awaitingListing=false;
      if (plan.destination==='local' && plan.directory && !sameBatchDirectory(plan,{directory,directoryId}))
        throw Error(auditFolderError);
      if (repair) {
        assertRepairJournal(repair,await batchJournal.load(storageKey,true));
        await checkBatchSource(plan,source);
        signal.throwIfAborted();
        return; // Filling never replaces or downgrades the original receipts.
      }
      await verifyBeforeWriting();
      if (plan.directory && directory && (plan.destination === 'local'
        ? plan.directory.replace(/\\/g,'/').toLowerCase() !== directory.replace(/\\/g,'/').toLowerCase()
        : plan.directory !== directory)) throw Error('请选回上次的目标目录：'+plan.directory);
      if (directory) plan.directory = directory;
      if (directoryId) plan.directoryId=directoryId;
      if (!batchJournal || !plan.fingerprint || newBatch) return;
      await startJournal();
    }
    async function checkpoint() {
      if (!journalReady || journalFailed || !changes.length) return;
      const pending = changes; changes = [];
      try { await batchJournal.record(storageKey,plan.id,pending); }
      catch { journalFailed = true; }
    }
    batchStop.hidden = false; renderNav();
    batchOutput.textContent = '正在检查目标目录 · '+payload.entries.length+' 个结构文件';
    try {
      const outcome = await onExportBatch({...payload,signal,onDestination:savePlan,onOutcome:async result => {
        const proof=payload.pending.get(result.name);
        payload.pending.delete(result.name);
        if (!journalFailed && (journalReady || (newBatch && plan.directory && batchJournal && plan.fingerprint))) {
          changes.push(result.status==='written' && proof ? {...result,...proof} : result);
          // Neither a remote listing nor a local picker commits a new batch.
          // The first write commits the plan and any leading skips or failures
          // in one transaction. A zero-write attempt must not replace a prior job.
          if (!journalReady) {
            if (result.status!=='written') return;
            await startJournal();
          } else if (proof || changes.length >= 8 || result.status === 'failed') await checkpoint();
        }
      },onConflicts:async names => {
        if (disposed || signal.aborted) return false;
        if (repair) throw Error('目标目录已有同名文件，未补写。请重新验收。');
        const accepted=win.confirm('发现 '+names.length+' 个同名文件\n'+names.slice(0,8).join('\n')+
          (names.length > 8 ? '\n…' : '')+'\n\n跳过同名文件并继续？');
        if (accepted) await verifyBeforeWriting();
        return accepted;
      },onProgress:(done,total,written) => {
        if (!disposed) batchOutput.textContent = '已处理 '+done+' / '+total+' 个文件 · 已写入 '+written;
      }});
      if (disposed) return;
      const {written = [],failed = [],skipped = [],remaining = payload.entries.length} = outcome || {};
      if (outcome?.downloadRequested) {
        batchOutput.textContent=fileSaveMessage(outcome,exportText);
        reportLines.value=(outcome.packed||[]).map(name=>exportText('已打包','Packed')+'\t'+name).join('\n');
        batchReport.hidden=!reportLines.value;
        return;
      }
      batchOutput.textContent = (outcome?.paused ? '连接中断，批次已暂停 · ' : outcome?.cancelled ? '批量导出已停止 · ' : '')+
        '已导出 '+written.length+' 个结构文件'+(failed.length || skipped.length || outcome?.cancelled ? ' · '+failed.length+
          ' 失败 · '+skipped.length+' 跳过'+(outcome?.paused || outcome?.cancelled ? ' · '+remaining+' 未处理' : '') : '。');
      reportLines.value = [...written.map(name => '成功\t'+name),...skipped.map(name => '跳过同名\t'+name),
        ...failed.map(({name,error}) => '失败\t'+name+'\t'+error)].join('\n');
      batchReport.hidden = !reportLines.value;
    } catch (error) {
      // A first connection failure can still offer a retry. Do not save a
      // cancelled request or an invalid source that failed verification.
      if (awaitingListing && !signal.aborted && error?.name!=='AbortError' && batchJournal && plan.fingerprint)
        await startJournal(true);
      if (!disposed) batchOutput.textContent = signal.aborted ? '批量导出已停止。' : errorText(error);
    } finally {
      if (newBatch && !journalReady && !journalFailed && changes.some(row=>row.status==='failed'))
        await startJournal(true);
      await checkpoint();
      batchWriting = false; batchJob = null; batchStop.hidden = true;
      if (!disposed) {
        renderNav();
        if (journalFailed) checkpointStatus.textContent = '当前批次的续跑记录保存失败。已写入文件仍在目标目录。';
        else void refreshBatchCheckpoint();
      }
    }
  }
  function dispose() {
    feedbackGeneration++;feedbackView?.dispose();feedbackView=null;
    releaseVector();
    shellUI?.dispose();
    imageSizeObserver?.disconnect();
    layoutObserver?.disconnect();
    win.removeEventListener('resize',resizeCanvasToWindow);
    compactCanvasTools.removeEventListener('change',renderCanvasTools);
    closeCalculationInput?.();
    closeCp2kProject?.();
    if (disposed) return;
    disposed = true; frameRequest++; clearScrub();
    readAttempt?.controller.abort();
    win.removeEventListener('rdt-language-change',renderReadTools);
    batchJob?.abort();
    win.removeEventListener('rdt-language-change',renderAudit);
    win.removeEventListener('rdt-language-change',refreshHistoryLanguage);
    win.removeEventListener('rdt-language-change',viewGuide.sync);
    win.removeEventListener('storage',refreshTaskStorage); win.removeEventListener(jobEvent,showTaskProgress);
    studio.dispose();
    movieDialog?.close();
    boardDialog?.close();
    pins.dispose();illustrations.dispose();
    solventShell.dispose();
    selectionTools.dispose(); paths.dispose(); modeling.dispose();adsorption.dispose();matching.dispose();defects.dispose();recipes.dispose();water.dispose();rigid.dispose();exportChecks.dispose();preflight.dispose();trajectoryEventPanel.dispose();hydrogen.dispose();electronic.dispose();environment.dispose();network.dispose();
    spectraLink?.dispose();
    stopPlayback(); help.dispose(); msd.dispose(); rdf.dispose(); xrd.dispose(); lammpsProperties?.dispose(); doping?.dispose();
    comparison.dispose(); symmetry.dispose(); stylePresets.dispose(); lammpsPanel?.dispose(); viewport.dispose(); root.remove();
  }

  render();
  source.watchIndex?.(updateIndex);
  if (initialFocus) {
    if (requestedLink && count && indexing && requestedLink.ordinal >= count) void loadFrame(0);
    else if (requestedLink) void applyLinkedFrame();
  }
  else if (count && !loading) void loadFrame(0).then(()=>{if(initialDraft&&!disposed&&sourceFrame&&!loading&&!draftView)copyFrame();});
  else if (!loading) message('没有可读取的结构帧。', true);
  void refreshBatchCheckpoint();
  close.focus({preventScroll:true});
  dispose.revealFeature=revealFeature;
  dispose.focusFrame=target=>{requestedFeature=null;requestedLink=target;void applyLinkedFrame();};
  dispose.currentFrame=()=>active();
  return dispose;
}
