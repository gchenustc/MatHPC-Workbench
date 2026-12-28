import {mountViewport} from './visual/viewport.mjs';
import {add, sub, norm, nearestImageSolver, isAngstrom} from './visual/bonds.mjs';
import {knownPeriodicAxes} from './geometry-edit.mjs';
import {matchByElement,correspondenceRows} from './atom-correspondence.mjs';
import {physicalAlignment} from './trajectory-alignment-view.mjs';
import {researchUI} from './research-ui.mjs';

const A = '#65a8ff', B = '#fc9a63';
const draftMarks={
    moved:['坐标变化','#ffb868'],constraint:['约束变化','#c2a1f5'],element:['元素变化','#f4df76'],
    replica:['扩胞副本','#54d6b6'],added:['仅工作副本有','#7bd5fa'],
    deleted:['已删除','#fb6577'],absent:['仅原始结构有','#b0a0a1']
};
const number = value => Number(value.toPrecision(4)).toString();
const origin = frame => frame.origin || [0,0,0];
const alignments = {coordinates:'原始坐标',origin:'晶胞原点对齐',anchor:'参考原子对齐'};
export function compareStructures(left,right,{align,alignment = align ? 'origin' : 'coordinates',anchor,order,periodic,
    editedCopy=false,correspondence=false,cutoff,ambiguity,targetAnchor} = {}) {
    if (correspondence && !editedCopy)
        return summarize(matchByElement(left,right,{cutoff,ambiguity,periodic,alignment,anchor,targetAnchor}));
    const unitA = isAngstrom(left) ? 'Å' : left.sourceUnits || left.units || '原始长度单位';
    const unitB = isAngstrom(right) ? 'Å' : right.sourceUnits || right.units || '原始长度单位';
    if (unitA !== unitB) throw new Error('两个结构的长度单位不同，请先统一单位。');
    const axes = knownPeriodicAxes(left);
    const matchingCell = axes.some(Boolean) && knownPeriodicAxes(right).every((value,i) => value === axes[i]) &&
        left.cell?.every((v,i) => right.cell?.[i]?.every((value,j) => Math.abs(value-v[j]) <= 1e-8*Math.max(1,Math.abs(value),Math.abs(v[j]))));
    if (periodic && !matchingCell) throw new Error('最小镜像位移需要相同的晶胞与周期边界。');
    const nearest = periodic ? nearestImageSolver(left.cell,axes) : null;
    let byId;
    if (editedCopy || left.explicitIds && right.explicitIds) {
        byId = new Map(right.atoms.map((atom,i) => [String(atom.id),i]));
        if (byId.size !== right.atoms.length || new Set(left.atoms.map(atom => String(atom.id))).size !== left.atoms.length)
            throw new Error('存在重复原子 ID，无法配对。');
    }
    if (order && !byId && left.atoms.length !== right.atoms.length) throw new Error('按顺序配对需要相同的原子数量。');
    const counterpart = (atom,i) => byId ? byId.get(String(atom.id)) : order ? i : undefined;
    let translation = [0,0,0], reference;
    if (alignment === 'origin') translation = sub(origin(left),origin(right));
    if (alignment === 'anchor') {
        const atom = Number.isSafeInteger(anchor) && left.atoms[anchor];
        const other = atom && right.atoms[counterpart(atom,anchor)];
        if (!other || other.element !== atom.element) throw Error('参考原子必须能按 ID 或已确认的原子顺序在 B 中找到。');
        translation = sub(atom.position,other.position);
        reference = {index:anchor+1,id:atom.id};
    }
    const shifted = {...right,origin:add(origin(right),translation),
        atoms:right.atoms.map(atom => ({...atom,position:add(atom.position,translation)}))};
    const vectors = [];
    for (const [i,atom] of left.atoms.entries()) {
        const j = counterpart(atom,i);
        const other = shifted.atoms[j];
        if (!other || !editedCopy && atom.element !== other.element) continue;
        const delta = sub(other.position,atom.position);
        const image = nearest ? nearest(delta) : {delta,length:norm(delta)};
        if (!image || !Number.isFinite(image.length)) throw new Error('无法确定配对原子的位移。');
        if (nearest) other.position = add(atom.position,image.delta);
        vectors.push({from:atom.position,to:other.position,delta:image.delta,distance:image.length,
            id:atom.id,targetId:other.id,element:atom.element,i,j});
    }
    if (order && !byId && vectors.length !== left.atoms.length) throw new Error('两组原子的元素顺序不同，无法按顺序配对。');
    return summarize({left,right:shifted,vectors,units:unitA,alignment,reference,periodic,translation});
}

function summarize(result) {
    const {vectors} = result;
    vectors.sort((a,b) => b.distance-a.distance);
    const rms = vectors[0]?.distance ?? null;
    const rmsDistance = rms === null ? null : rms === 0 ? 0 :
        rms*Math.sqrt(vectors.reduce((sum,v) => sum+(v.distance/rms)**2,0)/vectors.length);
    return {...result,rms:rmsDistance};
}

export function compareWorkingCopy({original,frame,replicaIds,removedIds},{periodic=false}={}) {
    const result=compareStructures(original,frame,{editedCopy:true,periodic});
    const before=new Map(),after=new Map(),counts=new Map();
    const present=new Set(result.vectors.map(row=>String(row.id)));
    function mark(target,index,kind) {
        if (!target.has(index)) target.set(index,[]);
        target.get(index).push(kind);
        counts.set(kind,(counts.get(kind) ?? 0)+1);
    }
    for (const row of result.vectors) {
        const a=original.atoms[row.i],b=frame.atoms[row.j];
        if (a.element!==b.element) mark(after,row.j,'element');
        if ([0,1,2].some(axis=>(a.movable?.[axis]===false)!==(b.movable?.[axis]===false))) mark(after,row.j,'constraint');
        if (row.distance>1e-7) mark(after,row.j,'moved');
    }
    original.atoms.forEach((atom,i)=>{
        const id=String(atom.id);
        if (!present.has(id)) mark(before,i,removedIds?.has(id) ? 'deleted' : 'absent');
    });
    frame.atoms.forEach((atom,i)=>{
        const id=String(atom.id);
        if (!present.has(id)) mark(after,i,replicaIds?.has(id) ? 'replica' : 'added');
    });
    return {...result,draftChanges:{before,after,counts}};
}

export function mountComparison({el,button,field,input,choices,onSubmit,help,available,current,read,readClocks,getClockUnits,openExternal,openFile,stepAt,nearestStep,adjustExternal,save,workingCopy,offline=false,sourceIsLammps=false,getSegments,indexing=()=>false,indexError=()=>undefined}) {
    const fileOnly=Boolean(openFile && !openExternal);
    const panel = el('details','swb-compare');
    const name = el('summary','','结构与轨迹对比');
    help.add(name,fileOnly ? ()=>tr('将建模结果或原始结构与选中的本机文件对比。','Compare the working copy or original model with a local file you select.') : offline ? '对比当前文件的两帧或本机的其他结构。' : '对比此文件的两帧，也可与本机文件或同一服务器上的结构对比。');
    const open = button('打开结构对比',show);
    panel.append(name,open);
    const openDraft=button('对照原始结构',()=>showDraft());
    panel.append(openDraft);
    // The inspector collapses on narrow screens and can be hidden when
    // the working-copy comparison opens from the export panel.
    const dialog = el('dialog','swb-result-dialog swb-compare-dialog swb-compare');
    const {tr,win}=researchUI(dialog.ownerDocument);
    const head = el('header','swb-toolbar');
    head.append(el('h3','','结构与轨迹对比'),button('关闭结构对比',dismiss));
    const form = el('form','swb-form'), controls = el('div','swb-toolbar');
    help.add(head.firstElementChild,()=>form.hidden
        ? tr('A 为原始结构，B 为当前工作副本。','A is the original structure. B is the current working copy.')
        : fileOnly ? tr('选择本机文件作为 B。切换 A 来源后重新载入，查看位移。',
            'Choose a local file for B. Reload after switching A to inspect displacements.')
        : tr('先选 A 的帧和 B 的来源，再选择分别选帧或联动。载入后可切换并排、叠加，并查看位移表。',
            'Select frame A and source B. Pick frames independently or link them. Load the comparison to switch between split and overlay views and inspect displacements.'));
    const frameA = input('number',{min:1,step:1,required:true});
    const frameB = input('number',{min:1,step:1,required:true});
    const sourceA=choices([['draft','当前工作副本'],['source','原始结构']]);
    sourceA.dataset.rs='compare-source-a';
    sourceA.disabled=true;
    const usingCopy=()=>!sourceA.disabled && sourceA.value==='draft';
    const aFrame=field('A 帧序号',frameA),aSource=field('A 来源',sourceA,()=>fileOnly
        ? tr('选择编辑前或编辑后的结构。','Use the original or edited model.')
        : tr('副本使用当前编辑结果。切回原始结构后可选帧、按时间联动。',
            'The working copy includes your edits. Select the original for frame and time alignment.'));
    const targets=fileOnly ? [['local','本机文件']] : [['current','同一文件']];
    if(openExternal)targets.push(['local','本机文件'],['remote',offline ? '本地工作区' : '同服务器文件']);
    const target = choices(targets);
    const link = choices([['manual','分别选帧'],['step','按原始步号联动'],['physical',''],['time','按经过时间联动']]);
    link.dataset.rs='comparison-link';
    const physical=physicalAlignment({el,field,choices,button,input,tr,link,frameA,frameB,save,load,invalidate:invalidateSettings});
    const dtA = input('number',{min:0,step:'any',value:'1',required:true});
    const dtB = input('number',{min:0,step:'any',value:'1',required:true});
    const timeA = field('A 步长 (fs/step)',dtA,'按各自第一帧的原始步号作为零点。默认 1 fs/step，请以模拟设置为准。');
    const timeB = field('B 步长 (fs/step)',dtB,'按 B 的原始步号和模拟步长匹配与 A 最接近的时刻。');
    const local = input('file');
    const remote = input('text',{placeholder:tr('CONTCAR、input.inp 或 /目录/文件','CONTCAR, input.inp or /path/to/file'),maxLength:4096});
    const localField = field(fileOnly?'B 本机文件':'对比文件',local,()=>tr(
        '选择一个结构或轨迹文件。带有配套文件的 CP2K 输入请从工作区打开。',
        'Select a structure or trajectory. Open the folder in the workspace for a CP2K input that needs companion files.'));
    const remoteField = field('对比路径',remote,offline ? '填写同目录文件名或工作区内的路径。' : '可填写同一目录下的文件名，也可填写服务器上的绝对路径。');
    remoteField.classList.add('swb-compare-path');
    const order = input('checkbox');
    const alignment = choices(Object.entries(alignments));
    const anchor = input('number',{min:1,step:1,value:'1',required:true});
    const anchorField = field('参考原子 A 序号',anchor,'按 A 的原子序号选择锚点，整体平移 B 使这一对原子重合。');
    const periodic = input('checkbox');
    const orderField = field('按顺序配对',order,'两个结构都没有可共同使用的显式原子 ID 时，确认原子顺序相同才启用。');
    const periodicField = field('用最小镜像计算位移',periodic,'两份结构的晶胞与周期边界相同时，可以把跨周期的位置对应到最近镜像。');
    const byElement = input('checkbox');
    const targetAnchor = input('number',{min:1,step:1,value:'1',required:true});
    const targetAnchorField = field('参考原子 B 序号',targetAnchor,'选择对应的同元素原子。仅平移 B，不强制配对。');
    const cutoff = input('number',{min:0,max:100,step:'any',value:'1',required:true});
    const tolerance = input('number',{min:0,max:100,step:'any',value:'0.05',required:true});
    const cutoffField = field('最大配对距离 (Å)',cutoff,'只接受距离不超过此值的同元素原子。');
    const toleranceField = field('歧义容差 (Å)',tolerance,'最近和次近距离之差不超过此值时，不建立配对。');
    const matchHint = el('p','swb-hint');
    const pairingHelp=()=>tr('用于独立保存或重排的结构。忽略 ID 和顺序，仅接受同元素双向唯一最近邻；已确认的共同周期方向自动用最小镜像。仅推测位置对应，不代表原子身份。',
        'For separate or reordered structures. Ignore IDs and order; match only unique mutual nearest neighbors of the same element. Shared periodic axes use minimum images. Geometric correspondence does not establish atom identity.');
    for (const [name,control] of Object.entries({enabled:byElement,cutoff,ambiguity:tolerance,periodic,alignment,anchor,targetAnchor}))
        control.dataset.match = name;
    const inherit = input('checkbox');
    const inheritField = field('B 沿用 A 的 LAMMPS 设置',inherit,'只有两个文件使用相同单位、周期边界和原子类型映射时才勾选。');
    const submit = el('button','swb-primary','载入对比'); submit.type = 'submit';
    const sourceHelp=()=>tr('切换 B 文件后从第一帧开始，原子顺序需重新确认。A 的帧号保持不变。',
        'Changing file B starts at frame 1 and clears the atom-order confirmation. Frame A stays selected.');
    const bSource=field('B 来源',target,sourceHelp);
    const linkField=field('帧联动',link,'按步号匹配 B 中最接近的帧，或根据各自的模拟步长按经过时间匹配。');
    bSource.hidden=targets.length===1;
    let originalLink='manual';
    controls.append(aSource,aFrame,bSource,localField,remoteField,field('B 帧序号',frameB),
        linkField,timeA,timeB,inheritField,
        field('对齐方式',alignment,'原始坐标按文件直接比较。晶胞原点或参考原子对齐只平移 B，保留各自的晶格方向。'),anchorField,
        targetAnchorField,field('按元素和距离配对',byElement,pairingHelp),
        orderField,periodicField,cutoffField,toleranceField,submit);
    byElement.addEventListener('change',() => { syncFields(); invalidateSettings(); });
    function changeSource() {
        closeSecondary(true);
        frameB.value = '1';
        targetAnchor.value = '1';
        if (alignment.value === 'anchor') alignment.value = 'coordinates';
        syncFields();
    }
    sourceA.addEventListener('change',()=>{
        physical.clear(true);
        order.checked=periodic.checked=false;
        anchor.value=targetAnchor.value='1';
        if(alignment.value==='anchor')alignment.value='coordinates';
        syncFields();invalidateSettings();
    });
    target.addEventListener('change',changeSource);
    local.addEventListener('change',changeSource);
    remote.addEventListener('input',changeSource);
    alignment.addEventListener('change',() => { syncFields(); invalidateSettings(); });
    link.addEventListener('change',() => { syncFields(); invalidateSettings(true); });
    for (const node of [frameA,dtA,dtB]) node.addEventListener('change',() => {
        if (link.value !== 'manual') invalidateSettings(true);
    });
    for (const node of [frameA,frameB,dtA,dtB,anchor,targetAnchor,cutoff,tolerance]) node.addEventListener('input',() => invalidateSettings());
    for (const node of [order,periodic,inherit]) node.addEventListener('change',() => invalidateSettings());
    form.append(controls,physical.controls,matchHint);
    onSubmit(form,load);
    const tools = el('div','swb-toolbar');
    const layout = choices([['split','并排'],['overlay','叠加']]);
    const arrows = input('checkbox',{checked:true});
    const heat = input('checkbox');
    const heatField=field('B 按位移着色',heat,'蓝色到红色表示位移从小到大；灰色表示未匹配。');
    tools.append(field('布局',layout),field('显示位移箭头',arrows,'最多显示 300 条最大的非零位移。'),
        heatField,
        button('重置视图',() => currentResult && paint(true)));
    for (const input of [layout,arrows,heat]) input.addEventListener('change',() => currentResult && paint(false));
    const stage = el('div','swb-compare-stage');
    const makeView = (label,sync) => {
        const section = el('section','swb-compare-pane');
        const title = el('p','swb-hint',label);
        const canvas = el('canvas','swb-canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label',label);
        section.append(title,canvas); stage.append(section);
        return {section,canvas,view:mountViewport(canvas,{onCamera:sync})};
    };
    const first = makeView('A · 蓝色',camera => { if (layout.value === 'split') second.view.setCamera(camera); });
    const second = makeView('B · 橙色',camera => first.view.setCamera(camera));
    const status = el('p','swb-measure'); status.setAttribute('role','status');
    const draftLegend=el('ul','swb-compare-changes');draftLegend.hidden=true;
    const indexingStatus = el('p','swb-hint swb-compare-index'); indexingStatus.setAttribute('role','status');
    const sourceStatus=el('div','swb-toolbar swb-compare-source');
    const reloadB=button(tr('重读 B','Reload B'),()=>{
        if(target.value!=='remote'||!secondary?.info)return;
        closeSecondary();syncFields();
        void load();
    });
    reloadB.dataset.rs='reloadComparisonB';
    help.add(reloadB,()=>tr('从原路径重读 B 和配套文件，保留帧号。若按顺序配对，请重新确认原子顺序。',
        'Reload B and its companion files at the same frame number. Confirm atom order again before pairing by order.'));
    sourceStatus.append(indexingStatus,reloadB);
    sourceStatus.hidden=reloadB.hidden=true;
    const matchingStatus = el('p','swb-hint swb-compare-match rd-key');
    const summary = el('p','swb-hint');
    summary.dataset.match = 'summary';
    summary.setAttribute('role','status');
    const exclusions = el('details','swb-compare-data');
    const excludedTitle=el('summary','','查看歧义和未匹配原子');
    help.add(excludedTitle,()=>tr('序号从 1 开始，箭头后是另一侧的候选序号和距离 (Å)。',
        'Indices start at 1. Arrows point to candidate indices and distances (Å) on the other side.'));
    const excludedWarning=el('p','swb-hint rd-caution');
    function localizeWarnings() {
        physical.localize();
        reloadB.textContent=tr('重读 B','Reload B');
        if(secondary)renderIndex(secondary);
        if(currentResult){
            labelViews();
            if(!currentResult.draftChanges && !currentResult.correspondence) showDisplacementStatus(currentResult);
        }
        matchHint.textContent=tr('两结构应已同向，不推断旋转或应变。','Orient both structures alike. Rotation and strain are not inferred.');
        excludedWarning.textContent=tr('以下原子不计入 RMS 和位移箭头。','These atoms are excluded from RMS and displacement arrows.');
    }
    win.addEventListener('rdt-language-change',localizeWarnings);
    exclusions.dataset.match = 'issues';
    summary.hidden = exclusions.hidden = true;
    const movement = el('section','swb-compare-data');
    movement.hidden = true;
    const dataTools = el('div','swb-toolbar');
    const sort = choices([['distance','位移从大到小'],['index','按 A 原子序号'],['element','按元素']]);
    sort.addEventListener('change',() => { page = 0; renderRows(); });
    const previous = button('上一组原子',() => { page--; renderRows(); });
    const next = button('下一组原子',() => { page++; renderRows(); });
    const pageLabel = el('span','swb-hint');
    const useAnchor = button('用高亮原子对齐',() => {
        if (!picked) return;
        alignment.value = 'anchor'; anchor.value = String(picked.i+1);
        if (currentResult.correspondence) targetAnchor.value = String(picked.j+1);
        syncFields();
        void load();
    });
    const exportData = button('导出位移表 DAT',async () => {
        if (!currentResult || !save) return;
        const data = currentResult;
        const rows = data.correspondence ? correspondenceRows(data,ordered()) : ['# Alignment: '+alignments[data.alignment]+(data.reference ? ' (A '+data.reference.index+')' : '')+
            '; minimum image: '+data.periodic+'; unit: '+data.units,
            'A_ordinal\tA_id\tB_ordinal\tB_id\telement\tdx\tdy\tdz\tdistance'];
        if (!data.correspondence) for (const row of ordered()) rows.push([row.i+1,row.id,row.j+1,row.targetId,row.element,...row.delta,row.distance].join('\t'));
        if (data.sources) rows[0]+='; '+data.sources;
        try {
            const outcome = await save('displacement',rows.join('\n')+'\n');
            if (currentResult === data) selectionStatus.textContent = outcome?.cancelled ? '已取消导出。' : '已保存逐原子位移。';
        } catch (error) { if (currentResult === data) selectionStatus.textContent = error.message; }
    });
    dataTools.append(field('位移表排序',sort),previous,pageLabel,next,useAnchor,exportData);
    const table = el('table','swb-compare-table');
    const tableHeading = el('tr');
    for (const caption of ['A / B 原子','元素','ΔX','ΔY','ΔZ','位移']) tableHeading.append(el('th','',caption));
    const header = el('thead'); header.append(tableHeading);
    const rows = el('tbody'); table.append(header,rows);
    const selectionStatus = el('p','swb-hint'); selectionStatus.setAttribute('role','status');
    movement.append(dataTools,selectionStatus,table);
    dialog.append(head,form,sourceStatus,physical.results,matchingStatus,summary,exclusions,tools,draftLegend,stage,status,movement);
    const changedHint = '对比参数已更改，请重新载入对比。';
    let currentResult, serial = 0, picked, page = 0, requested = false;
    let secondary, waiting, retry;
    localizeWarnings();
    const pageSize = 12;
    tools.hidden = stage.hidden = true;
    // The native close event is queued. Cancel before a late read can
    // schedule another worker or restore a result on the hidden dialog.
    function dismiss() {
        closeSecondary();
        dialog.close();
    }
    dialog.addEventListener('cancel',event=>{
        if (!event.defaultPrevented) { event.preventDefault(); dismiss(); }
    });
    dialog.addEventListener('close',() => {
        if (!dialog.open && (secondary || requested || currentResult)) closeSecondary();
    });
    function clearResult(note = '') {
        physical.clear(false);
        serial++; waiting = null; win.clearTimeout(retry); retry = undefined;
        currentResult = picked = undefined;
        tools.hidden = stage.hidden = movement.hidden = true;
        draftLegend.hidden=true;
        summary.hidden = exclusions.hidden = true;
        summary.replaceChildren(); exclusions.replaceChildren(); exclusions.open = false;
        for (const key of ['matched','ambiguousA','ambiguousB','unmatchedA','unmatchedB']) delete summary.dataset[key];
        exportData.disabled = true;
        rows.replaceChildren();
        selectionStatus.textContent = matchingStatus.textContent = '';
        status.textContent = note;
        submit.disabled = false;
    }
    function invalidateSettings(reload = false) {
        if (!requested) return;
        clearResult(changedHint);
        if (reload) void load();
    }
    function closeSecondary(sourceChanged = false) {
        physical.clear(true);
        // A fresh read can contain reordered atoms, even at the same path.
        if (order.checked && !byElement.checked && alignment.value === 'anchor') alignment.value = 'coordinates';
        order.checked=false;
        if(sourceChanged){
            inherit.checked=false;
            periodic.checked=false;
        }
        clearResult(sourceChanged && dialog.open ? changedHint : '');
        requested = false;
        secondary?.controller.abort();
        secondary = undefined;
        indexingStatus.textContent = '';
        sourceStatus.hidden=reloadB.hidden=true;
    }
    function syncFields() {
        // A single edited geometry has no clock. Keep the original trajectory's
        // alignment preference without applying it to a snapshot or its B frame.
        const single=fileOnly || usingCopy();
        const enteringCopy=single && !link.disabled;
        if (single!==link.disabled) {
            if (single) originalLink=link.value;
            link.value=single?'manual':originalLink;
        }
        linkField.hidden=link.disabled=aFrame.hidden=frameA.disabled=single;
        physical.sync();
        localField.hidden = target.value !== 'local';
        remoteField.hidden = target.value !== 'remote';
        reloadB.hidden = target.value !== 'remote'||!secondary?.info;
        const maximum = available();
        frameA.max = maximum;
        frameB.max = target.value === 'current' ? String(maximum)
            : secondary?.info && !secondary.info.indexing ? String(secondary.info.count) : '';
        frameB.disabled = link.value !== 'manual';
        if (enteringCopy && !frameB.value)
            frameB.value=target.value==='current'?frameA.value:'1';
        timeA.hidden = dtA.disabled = timeB.hidden = dtB.disabled = link.value !== 'time';
        inheritField.hidden = inherit.disabled = target.value === 'current'||!sourceIsLammps||
            !!(secondary?.info?.format&&!secondary.info.lammps&&!secondary.info.format.startsWith('lammps-'));
        if(inherit.disabled)inherit.checked=false;
        anchorField.hidden = anchor.disabled = alignment.value !== 'anchor';
        const geometric = byElement.checked;
        targetAnchorField.hidden = targetAnchor.disabled = !geometric || anchor.disabled;
        orderField.hidden = order.disabled = periodicField.hidden = periodic.disabled = geometric;
        cutoffField.hidden = cutoff.disabled = toleranceField.hidden = tolerance.disabled = matchHint.hidden = !geometric;
    }
    function show() {
        if (dialog.open || !available()) return;
        closeSecondary();
        form.hidden=heatField.hidden=false;
        const copy=workingCopy?.({framesOnly:true});
        const draftAvailable=Boolean(copy && (fileOnly || copy.frame!==copy.original));
        aSource.hidden=sourceA.disabled=!draftAvailable;
        sourceA.value=draftAvailable?'draft':'source';
        frameA.value = String((draftAvailable ? copy.ordinal ?? current() : current())+1);
        if (draftAvailable && target.value==='current') frameB.value=frameA.value;
        else if (!frameB.value) frameB.value = String(Math.min(available(),current()+2));
        syncFields(); dialog.showModal();
    }
    function showDraft() {
        const copy=workingCopy?.();
        if (!copy || dialog.open) return;
        closeSecondary();
        form.hidden=heatField.hidden=true;
        dialog.showModal();
        try {
            currentResult=compareWorkingCopy(copy);
            currentResult.sources='A: original (frame '+(copy.ordinal+1)+'); B: working copy';
            const {left,right,vectors,draftChanges}=currentResult;
            page=0;
            status.textContent='原始结构 '+left.atoms.length+' 个原子 · 当前工作副本 '+right.atoms.length+' 个原子';
            draftLegend.replaceChildren(...Object.entries(draftMarks).flatMap(([key,[label,color]])=>{
                if (!draftChanges.counts.has(key)) return [];
                const item=el('li','',label+' · '+draftChanges.counts.get(key)+' 个原子');
                const dot=el('span','swb-legend-dot');dot.style.backgroundColor=color;
                item.prepend(dot);return [item];
            }));
            draftLegend.hidden=!draftLegend.children.length;
            if (draftLegend.hidden) status.textContent+=' · 对应原子的坐标、元素和约束相同';
            tools.hidden=stage.hidden=false;
            movement.hidden=!vectors.length;
            renderRows();paint(true);
        } catch (error) {status.textContent=error.message;}
    }
    function renderIndex({info,progress}) {
        if (!info) {
            indexingStatus.textContent = tr('正在读取 B 的首帧','Reading the first frame of B')+(progress?.total > 0 ?
                ' · '+Math.floor(100*progress.loaded/progress.total)+'%' : '')+'…';
            return;
        }
        indexingStatus.textContent = tr('B 已就绪 '+info.count+' 帧','B ready · '+info.count+(info.count===1?' frame':' frames'))+
            (info.indexError ? ' · '+info.indexError
            : info.indexing ? tr(' · 正在后台索引',' · Indexing')+(progress?.total > 0 ? ' '+Math.min(99,Math.floor(100*progress.loaded/progress.total))+'%' : '')
            : tr(' · 索引完成',' · Index complete'));
    }
    function resumeMatch(info) {
        if (!info || !waiting || retry) return;
        const threshold = waiting.index ?? waiting.count;
        if (info.indexing && info.count <= threshold) return;
        retry = win.setTimeout(() => {
            retry = undefined;
            if (waiting && dialog.open && !submit.disabled) void load();
        },100);
    }
    function invalidateClockIndex() {
        // A retry or a refreshed file can replace the clock at the same count.
        physical.clear(true);
        if (requested && link.value==='physical') clearResult(changedHint);
    }
    function updateIndex(info) {
        if (!dialog.open) return;
        if (info) invalidateClockIndex();
        syncFields();
        if (target.value === 'current') resumeMatch(info);
    }
    async function getSecondary(where) {
        if (secondary?.where === where) return secondary.promise;
        if (secondary) {
            physical.clear(true);
            secondary.controller.abort();
        }
        const controller = new AbortController();
        const record = secondary = {where,controller};
        sourceStatus.hidden=false;reloadB.hidden=true;
        renderIndex(record);
        const notify=(info,progress) => {
            if (secondary !== record) return;
            if (info && record.info && !record.info.indexing && info!==record.info) invalidateClockIndex();
            record.info = info;
            syncFields();
            record.progress=progress;
            renderIndex(record);
            resumeMatch(info);
        };
        try {
            const open=target.value==='local' && openFile ? openFile : openExternal;
            record.promise=open(where,controller.signal,notify);
            return await record.promise;
        } catch (error) {
            if (secondary === record) {
                secondary = undefined;
                controller.abort();
                sourceStatus.hidden=true;
                indexingStatus.textContent = '';
                syncFields();
            }
            throw error;
        }
    }
    async function load() {
        clearResult();
        const token = serial;
        if (!form.reportValidity()) return;
        const external = target.value === 'local' ? local.files[0] : remote.value.trim();
        if (target.value !== 'current' && !external) { status.textContent = '请选择对比文件或输入路径。'; return; }
        const from = frameA.valueAsNumber-1;
        let to = frameB.valueAsNumber-1;
        const same = target.value === 'current', draft=usingCopy();
        const linking = link.value, stepSizeA = dtA.valueAsNumber, stepSizeB = dtB.valueAsNumber;
        requested = true;
        const settings = {alignment:alignment.value,anchor:anchor.valueAsNumber-1,order:order.checked || (same && !draft),
            periodic:byElement.checked ? undefined : periodic.checked,correspondence:byElement.checked,
            cutoff:cutoff.valueAsNumber,ambiguity:tolerance.valueAsNumber,targetAnchor:targetAnchor.valueAsNumber-1};
        submit.disabled = true; status.textContent = '正在读取对比结构…'; matchingStatus.textContent = '';
        try {
            const copy=draft && workingCopy?.({framesOnly:true});
            // Wait for a shared physical sample before spending a coordinate read.
            // B may still be indexing and this request may have to resume.
            let left;
            if (linking === 'physical') {
                if (indexing()) throw Error(tr('请等 A 索引完成后再对齐。','Finish indexing A before alignment.'));
                if (indexError()) throw Error(tr('A 索引不完整，请核对文件。','Incomplete A index. Check the file.'));
            } else {
                left = draft ? copy?.frame : await read(from);
                if (token !== serial) return;
                if (!left) throw Error(tr('当前副本不可用，请重新打开对比。','The working copy is unavailable. Reopen the comparison.'));
            }
            const other = same ? null : await getSecondary(external);
            if (token !== serial) return;
            const readiness = () => other ? other.info() : {count:available(),indexing:indexing(),indexError:indexError()};
            let ready = readiness();
            if (linking === 'physical') {
                if (ready.indexing) {
                    waiting={index:Infinity,count:ready.count};
                    status.textContent=tr('等待 B 索引完成后对齐。','Waiting for B to finish indexing.');return;
                }
                if (ready.indexError) throw Error(tr('B 索引不完整，请核对文件。','Incomplete B index. Check the file.'));
                const source={read,readClocks,count:available(),runs:getSegments,companionUnits:sourceIsLammps ? getClockUnits?.() : undefined};
                const right=other ? {count:ready.count,runs:ready.format==='lammps-dump' ? other.getLammpsSegments : undefined,
                    readClocks:other.readClocks,companionUnits:inherit.checked ? getClockUnits?.() : undefined,
                    read:async index=>{const raw=await other.frame(index);return inherit.checked ? adjustExternal(raw) : raw;}} : source;
                const aligned=await physical.align({from,left:source,right,inherit:inherit.checked,progress:(side,n,total)=>{
                    if (token===serial) status.textContent=tr('核对时钟 ','Reading clocks ')+side+' '+n+' / '+total;
                }});
                if (token!==serial) return;
                to=aligned.index;frameB.value=String(to+1);matchingStatus.textContent=aligned.message;
                left=await read(from);
                if (token!==serial) return;
            } else if (linking !== 'manual') {
                const stepA = left.step;
                if (!Number.isSafeInteger(stepA)) throw Error('A 的这一帧没有原始步号，可切换到「分别选帧」。');
                let wanted = stepA, elapsed, baseB;
                if (linking === 'time') {
                    const a = await stepAt(0);
                    if (token !== serial) return;
                    const b = other ? await other.stepAt(0) : a;
                    if (token !== serial) return;
                    if (![a,b].every(Number.isSafeInteger) || stepSizeA <= 0 || stepSizeB <= 0)
                        throw Error('按时间联动需要两个文件的首帧步号和正的步长。');
                    elapsed = (stepA-a)*stepSizeA;
                    baseB=b;wanted = b+elapsed/stepSizeB;
                }
                let match, checkedCount;
                do {
                    checkedCount = readiness().count;
                    match = await (other ? other.nearestStep(wanted) : nearestStep(wanted));
                    if (token !== serial) return;
                    ready = readiness();
                } while (ready.count > checkedCount && match?.step !== wanted);
                // A later run may restart below the highest indexed step. Only
                // an exact match cannot be improved by reading the next chunk.
                if (match?.step !== wanted) {
                    if (ready.indexing) {
                        waiting = {count:ready.count,index:Number.isSafeInteger(wanted) ? undefined : Infinity};
                        status.textContent = tr('等待 B 索引完成后对齐。','Waiting for B to finish indexing.');return;
                    }
                    if (ready.indexError) throw Error(tr('B 索引不完整，请核对文件。','Incomplete B index. Check the file.'));
                }
                if (!match) throw Error('B 没有可匹配的原始步号，可切换到「分别选帧」。');
                to = match.index; frameB.value = String(to+1);
                matchingStatus.textContent = (elapsed === undefined ? 'A 步号 '+stepA : 'A 已经过 '+number(elapsed)+' fs')+
                    ' → B 第 '+(to+1)+' 帧 · 实际步号 '+match.step+
                    (match.step === wanted ? '' : '（最接近目标 '+number(wanted)+'）');
                if (elapsed!==undefined) matchingStatus.textContent+=' · B '+number((match.step-baseB)*stepSizeB)+' fs'+
                    tr('（按步长估算，最近帧，不插值）',' (derived from step durations; nearest sample, no interpolation)');
            }
            if (to >= ready.count && ready.indexing) {
                waiting = {index:to,count:ready.count}; status.textContent = '等待 B 索引第 '+(to+1)+' 帧…'; return;
            }
            if (to < 0 || to >= ready.count) throw Error('B 只有 '+ready.count+' 个可用帧，请调整帧序号。');
            const raw = other ? await other.frame(to) : !draft && to===from ? left : await read(to);
            if (token !== serial) return;
            const right = other && inherit.checked ? adjustExternal(raw) : raw;
            currentResult = compareStructures(left,right,settings);
            currentResult.sourceFrames={draft,a:(draft?copy.ordinal:from)+1,b:to+1};
            const labelA=draft?'working copy (source frame '+(copy.ordinal+1)+')':'original (frame '+(from+1)+')';
            const labelB=same?'same file':target.value==='local'?'selected file':'workspace file';
            currentResult.sources='A: '+labelA+'; B: '+labelB+' (frame '+(to+1)+')';
            picked = null; page = 0; selectionStatus.textContent = '';
            tools.hidden = stage.hidden = false;
            const {vectors}=currentResult;
            if (currentResult.correspondence) showCorrespondence(currentResult);
            else showDisplacementStatus(currentResult);
            movement.hidden = !vectors.length && !currentResult.correspondence;
            renderRows();
            paint(true);
        } catch (error) { if (token === serial) status.textContent = error.message; }
        finally { if (token === serial) submit.disabled = false; }
    }
    function showDisplacementStatus({left,right,vectors,rms,units,reference,alignment,periodic}) {
        const count=n=>n+tr(' 个原子',n===1?' atom':' atoms');
        const message=vectors.length ? tr('已匹配 '+vectors.length+' 个 · RMS 位移 ','Matched '+vectors.length+' · RMS displacement ')+number(rms)+' '+units
            : tr('可比较几何，尚未建立原子配对。若确认顺序一致，可勾选「按顺序配对」。',
                'Geometry only. If atom order is identical, select “Match by atom order”.');
        status.replaceChildren('A '+count(left.atoms.length)+' · B '+count(right.atoms.length)+' · '+message+' · ',
            el('span','',alignments[alignment]));
        if(reference) status.append(tr('（A 原子 '+reference.index+'）',' (atom '+reference.index+' in A)'));
        if(periodic) status.append(tr(' · 最小镜像位移',' · Minimum-image displacements'));
    }
    function showCorrespondence(result) {
        const c = result.correspondence;
        summary.hidden = false;
        summary.dataset.matched = String(c.matches.length);
        const count = (key,caption) => {
            summary.dataset[key] = String(c[key].length);
            summary.append(' · ',el('span','',caption),' '+c[key].length);
        };
        summary.append(el('span','','双向唯一配对'),' '+c.matches.length+' (A '+result.left.atoms.length+' / B '+result.right.atoms.length+')');
        count('ambiguousA','A 歧义'); count('ambiguousB','B 歧义');
        count('unmatchedA','A 未匹配'); count('unmatchedB','B 未匹配');
        if (c.matches.length) summary.append(' · RMS '+number(result.rms)+' Å');
        else summary.append(' · ',el('span','','没有可靠配对，未计算位移。'));
        const axes = ['a','b','c'].filter((_,i) => c.pbc[i]).join(', ');
        status.replaceChildren(el('span','',alignments[result.alignment]));
        if (result.reference) status.append(' (A '+result.reference.index+' ↔ B '+result.reference.targetIndex+')');
        status.append(' · ΔB = ('+result.translation.map(number).join(', ')+') Å · ',
            el('span','',axes ? '最小镜像方向' : '非周期直线距离'),axes ? ' '+axes : '');
        if (c.matches.length === result.left.atoms.length && c.matches.length === result.right.atoms.length) return;
        exclusions.hidden = false;
        exclusions.append(excludedTitle,excludedWarning);
        const reasons = {tie:'候选距离相近',image:'周期镜像不唯一',contested:'非双向唯一最近邻',
            missing:'另一侧无同元素原子',outside:'超过最大配对距离',unknown:'未识别元素'};
        for (const side of ['A','B']) {
            const groups = new Map();
            for (const row of [...c['ambiguous'+side],...c['unmatched'+side]]) {
                const {reason,candidate,distance,alternative,secondDistance} = row;
                const first = candidate == null ? '' : ' → #'+(candidate+1)+' ('+number(distance)+')';
                const second = alternative == null ? '' : ' / #'+(alternative+1)+' ('+number(secondDistance)+')';
                if (!groups.has(reason)) groups.set(reason,[]);
                groups.get(reason).push(row.element+' #'+(row.index+1)+first+second);
            }
            for (const [reason,items] of groups) {
                const line = el('p','swb-hint');
                line.append(side+' · ',el('strong','',reasons[reason]),' ('+items.length+'): '+items.join(' ; '));
                exclusions.append(line);
            }
        }
    }
    function ordered() {
        const vectors = currentResult?.vectors || [];
        if (sort.value === 'index') return [...vectors].sort((a,b) => a.i-b.i);
        if (sort.value === 'element') return [...vectors].sort((a,b) => a.element.localeCompare(b.element) || a.i-b.i);
        return vectors;
    }
    function renderRows() {
        const vectors = ordered();
        const pages = Math.max(1,Math.ceil(vectors.length/pageSize));
        page = Math.max(0,Math.min(pages-1,page));
        pageLabel.textContent = (page+1)+' / '+pages+' · '+(currentResult?.units || '');
        previous.disabled = page === 0; next.disabled = page+1 >= pages;
        useAnchor.hidden=Boolean(currentResult?.draftChanges);
        useAnchor.disabled = !picked;
        exportData.disabled = !save || !vectors.length && !currentResult.correspondence;
        table.hidden = sort.disabled = !vectors.length;
        rows.replaceChildren(...vectors.slice(page*pageSize,(page+1)*pageSize).map(row => {
            const tr = el('tr');
            if (row === picked) tr.className = 'is-picked';
            const td = el('td');
            td.append(button('定位 '+(row.i+1)+' / '+(row.j+1),() => {
                picked = row;
                const center = row.from.map((value,i) => value/2+row.to[i]/2);
                first.view.setCamera({...first.view.camera(),center,panX:0,panY:0});
                selectionStatus.textContent = 'A #'+row.id+' ↔ B #'+row.targetId+' · 位移 '+number(row.distance)+' '+currentResult.units;
                renderRows(); paint(false);
            }));
            const changes=currentResult.draftChanges?.after.get(row.j);
            const label=[row.element,...(changes ?? []).map(kind=>draftMarks[kind][0])].join(' · ');
            tr.append(td,el('td','',label),...[...row.delta,row.distance].map(value => el('td','',number(value))));
            return tr;
        }));
    }
    function labelViews() {
        const {draftChanges,sourceFrames}=currentResult;
        const split=layout.value==='split';
        first.section.firstElementChild.textContent=draftChanges ? (split ? 'A · 原始结构' : 'A · 原始结构　B · 当前工作副本')
            : split ? 'A · 蓝色' : 'A · 蓝色外圈　B · 橙色内点';
        second.section.firstElementChild.textContent=draftChanges ? 'B · 当前工作副本' : 'B · 橙色';
        if (sourceFrames?.draft) {
            const {a,b}=sourceFrames;
            const tag=fileOnly ? tr('副本','Working copy') : tr('第 '+a+' 帧副本','Copy of frame '+a);
            const aLabel=tr(split?'A · 蓝色':'A · 蓝色外圈',split?'A · Blue':'A · Blue rings')+' · '+tag;
            const bLabel=tr(split?'B · 橙色':'B · 橙色内点',split?'B · Orange':'B · Orange dots')+' · '+tr('第 '+b+' 帧','Frame '+b);
            first.section.firstElementChild.textContent=split ? aLabel : aLabel+'  /  '+bLabel;
            second.section.firstElementChild.textContent=bLabel;
        }
    }
    function paint(refit) {
        const {left,right,vectors,draftChanges} = currentResult;
        const split = layout.value === 'split';
        stage.classList.toggle('swb-compare-overlay',!split);
        second.section.hidden = !split;
        labelViews();
        const vectorByIndex = new Map(vectors.map(v => [v.j,v.distance]));
        const peak = vectors[0]?.distance || 1;
        const colorB = i => {
            if (draftChanges) return draftMarks[draftChanges.after.get(i)?.[0]]?.[1] ?? B;
            if (!heat.checked) return B;
            const value = vectorByIndex.get(i);
            if (value === undefined) return '#9ca3af';
            const fraction = Math.min(1,value/peak);
            return '#'+[60+191*fraction,147-81*fraction,232-136*fraction].map(n => Math.round(n).toString(16).padStart(2,'0')).join('');
        };
        const colored = right.atoms.map((atom,i) => ({...atom,compareColor:colorB(i),compareSide:1}));
        const settings = {renderMode:'atoms',projection:'orthographic',interactive:false,angstrom:currentResult.units === 'Å',
            material:'flat',size:.64};
        first.view.update(split ? left : {...left,atoms:[...left.atoms,...colored]},picked?.i ?? -1,[],{...settings,
            atomColor:(atom,i) => atom.compareColor || draftMarks[draftChanges?.before.get(i)?.[0]]?.[1] || A,atomScale:atom => atom.compareSide ? .58 : 1,
            highlight:!split && picked ? new Set([left.atoms.length+picked.j]) : null,
            vectors:!split && arrows.checked ? vectors.filter(v=>v.distance>0).slice(0,300) : []});
        second.view.update({...right,atoms:colored},picked?.j ?? -1,[],{...settings,atomColor:atom => atom.compareColor});
        if (refit) {
            const points = [...left.atoms,...right.atoms].map(atom => atom.position);
            for (const frame of [left,right]) if (frame.cell) for (let mask=0;mask<8;mask++) {
                points.push(frame.cell.reduce((p,v,i) => mask&(1<<i) ? add(p,v) : p,origin(frame)));
            }
            first.view.fit(points);
        }
        second.view.setCamera(first.view.camera());
    }
    return {panel,dialog,showDraft,updateIndex,updateDraft(ready){openDraft.disabled=!ready;},
        dispose(){ win.removeEventListener('rdt-language-change',localizeWarnings); closeSecondary(); if (dialog.open) dialog.close(); first.view.dispose(); second.view.dispose(); }};
}
