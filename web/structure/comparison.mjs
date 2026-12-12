import {mountViewport} from './visual/viewport.mjs';
import {add, sub, norm, nearestImageSolver, isAngstrom} from './visual/bonds.mjs';
import {knownPeriodicAxes} from './geometry-edit.mjs';

const A = '#65a8ff', B = '#fc9a63';
const draftMarks={
    moved:['坐标变化','#ffb868'],constraint:['约束变化','#c2a1f5'],element:['元素变化','#f4df76'],
    replica:['扩胞副本','#54d6b6'],added:['仅工作副本有','#7bd5fa'],
    deleted:['已删除','#fb6577'],absent:['仅原始结构有','#b0a0a1']
};
const number = value => Number(value.toPrecision(4)).toString();
const origin = frame => frame.origin || [0,0,0];
const alignments = {coordinates:'原始坐标',origin:'晶胞原点对齐',anchor:'参考原子对齐'};
export function compareStructures(left,right,{align,alignment = align ? 'origin' : 'coordinates',anchor,order,periodic,editedCopy=false} = {}) {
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
    vectors.sort((a,b) => b.distance-a.distance);
    const rms = vectors[0]?.distance ?? null;
    const rmsDistance = rms === null ? null : rms === 0 ? 0 :
        rms*Math.sqrt(vectors.reduce((sum,v) => sum+(v.distance/rms)**2,0)/vectors.length);
    return {left,right:shifted,vectors,units:unitA,rms:rmsDistance,alignment,reference,periodic,translation};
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

export function mountComparison({el,button,field,input,choices,onSubmit,help,available,current,read,openExternal,stepAt,nearestStep,adjustExternal,save,workingCopy,offline=false}) {
    const panel = el('details','swb-compare');
    const name = el('summary','','结构与轨迹对比');
    help.add(name,offline ? '对比当前文件的两帧或本机的其他结构。' : '对比此文件的两帧，也可与本机文件或同一服务器上的结构对比。');
    const open = button('打开结构对比',show);
    panel.append(name,open);
    const openDraft=button('对照原始结构',()=>showDraft());
    panel.append(openDraft);
    const dialog = el('dialog','swb-result-dialog swb-compare-dialog');
    const win = dialog.ownerDocument.defaultView;
    const head = el('header','swb-toolbar');
    head.append(el('h3','','结构与轨迹对比'),button('关闭结构对比',() => dialog.close()));
    const form = el('form','swb-form'), controls = el('div','swb-toolbar');
    const frameA = input('number',{min:1,step:1,required:true});
    const frameB = input('number',{min:1,step:1,required:true});
    const target = choices([['current','同一文件'],['local','本机文件'],['remote',offline ? '本地工作区' : '同服务器文件']]);
    const link = choices([['manual','分别选帧'],['step','按原始步号联动'],['time','按经过时间联动']]);
    const dtA = input('number',{min:0,step:'any',value:'1',required:true});
    const dtB = input('number',{min:0,step:'any',value:'1',required:true});
    const timeA = field('A 步长 (fs/step)',dtA,'按各自第一帧的原始步号作为零点。默认 1 fs/step，请以模拟设置为准。');
    const timeB = field('B 步长 (fs/step)',dtB,'按 B 的原始步号和模拟步长匹配与 A 最接近的时刻。');
    const local = input('file');
    const remote = input('text',{placeholder:'CONTCAR 或 /目录/文件',maxLength:4096});
    const localField = field('对比文件',local);
    const remoteField = field('对比路径',remote,offline ? '填写同目录文件名或工作区内的路径。' : '可填写同一目录下的文件名，也可填写服务器上的绝对路径。');
    const order = input('checkbox');
    const alignment = choices(Object.entries(alignments));
    const anchor = input('number',{min:1,step:1,value:'1',required:true});
    const anchorField = field('参考原子 A 序号',anchor,'按 A 的原子序号选择锚点，整体平移 B 使这一对原子重合。');
    const periodic = input('checkbox');
    const inherit = input('checkbox');
    const inheritField = field('B 沿用 A 的 LAMMPS 设置',inherit,'只有两个文件使用相同单位、周期边界和原子类型映射时才勾选。');
    const submit = el('button','swb-primary','载入对比'); submit.type = 'submit';
    controls.append(field('A 帧序号',frameA),field('B 来源',target),localField,remoteField,field('B 帧序号',frameB),
        field('帧联动',link,'按步号匹配 B 中最接近的帧，或根据各自的模拟步长按经过时间匹配。'),timeA,timeB,inheritField,
        field('对齐方式',alignment,'原始坐标按文件直接比较。晶胞原点或参考原子对齐只平移 B，保留各自的晶格方向。'),anchorField,
        field('按顺序配对',order,'两个结构都没有可共同使用的显式原子 ID 时，确认原子顺序相同才启用。'),
        field('用最小镜像计算位移',periodic,'两份结构的晶胞与周期边界相同时，可以把跨周期的位置对应到最近镜像。'),submit);
    target.addEventListener('change',() => { closeSecondary(true); frameB.value = '1'; syncFields(); });
    local.addEventListener('change',() => { closeSecondary(true); syncFields(); });
    remote.addEventListener('input',() => { closeSecondary(true); syncFields(); });
    alignment.addEventListener('change',() => { syncFields(); invalidateSettings(); });
    link.addEventListener('change',() => { syncFields(); invalidateSettings(true); });
    for (const node of [frameA,dtA,dtB]) node.addEventListener('change',() => {
        if (link.value !== 'manual') invalidateSettings(true);
    });
    for (const node of [frameA,frameB,dtA,dtB,anchor]) node.addEventListener('input',() => invalidateSettings());
    for (const node of [order,periodic,inherit]) node.addEventListener('change',() => invalidateSettings());
    form.append(controls);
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
    const matchingStatus = el('p','swb-hint swb-compare-match');
    const guide = el('p','swb-hint','先选 A 的帧和 B 的来源，再选择分别选帧或联动。载入后可切换并排、叠加，并查看位移表。');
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
        alignment.value = 'anchor'; anchor.value = String(picked.i+1); syncFields();
        void load();
    });
    const exportData = button('导出位移表 DAT',async () => {
        if (!currentResult || !save) return;
        const data = currentResult;
        const rows = ['# Alignment: '+alignments[data.alignment]+(data.reference ? ' (A '+data.reference.index+')' : '')+
            '; minimum image: '+data.periodic+'; unit: '+data.units,
            'A_ordinal\tA_id\tB_ordinal\tB_id\telement\tdx\tdy\tdz\tdistance'];
        for (const row of ordered()) rows.push([row.i+1,row.id,row.j+1,row.targetId,row.element,...row.delta,row.distance].join('\t'));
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
    dialog.append(head,guide,form,indexingStatus,matchingStatus,tools,draftLegend,stage,status,movement); panel.append(dialog);
    const changedHint = '对比参数已更改，请重新载入对比。';
    let currentResult, serial = 0, picked, page = 0, requested = false;
    let secondary, waiting, retry;
    const pageSize = 12;
    tools.hidden = stage.hidden = true;
    dialog.addEventListener('close',() => { if (!dialog.open) closeSecondary(); });
    function clearResult(note = '') {
        serial++; waiting = null; win.clearTimeout(retry); retry = undefined;
        currentResult = picked = undefined;
        tools.hidden = stage.hidden = movement.hidden = true;
        draftLegend.hidden=true;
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
        clearResult(sourceChanged && dialog.open ? changedHint : '');
        requested = false;
        secondary?.controller.abort();
        secondary = undefined;
        indexingStatus.textContent = '';
    }
    function syncFields() {
        localField.hidden = target.value !== 'local';
        remoteField.hidden = target.value !== 'remote';
        const maximum = available();
        frameA.max = maximum;
        frameB.max = target.value === 'current' ? String(maximum)
            : secondary?.info && !secondary.info.indexing ? String(secondary.info.count) : '';
        frameB.disabled = link.value !== 'manual';
        timeA.hidden = dtA.disabled = timeB.hidden = dtB.disabled = link.value !== 'time';
        inheritField.hidden = inherit.disabled = target.value === 'current';
        anchorField.hidden = anchor.disabled = alignment.value !== 'anchor';
    }
    function show() {
        if (dialog.open || !available()) return;
        closeSecondary();
        form.hidden=guide.hidden=heatField.hidden=false;
        frameA.value = String(current()+1);
        if (!frameB.value) frameB.value = String(Math.min(available(),current()+2));
        syncFields(); dialog.showModal();
    }
    function showDraft() {
        const copy=workingCopy?.();
        if (!copy || dialog.open) return;
        closeSecondary();
        form.hidden=guide.hidden=heatField.hidden=true;
        dialog.showModal();
        try {
            currentResult=compareWorkingCopy(copy);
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
    async function getSecondary(where) {
        if (secondary?.where === where) return secondary.promise;
        if (secondary) secondary.controller.abort();
        const controller = new AbortController();
        const record = secondary = {where,controller};
        indexingStatus.textContent = '正在读取 B 的首帧…';
        record.promise = openExternal(where,controller.signal,(info,progress) => {
            if (secondary !== record) return;
            record.info = info;
            syncFields();
            if (!info) {
                indexingStatus.textContent = '正在读取 B 的首帧'+(progress?.total > 0 ?
                    ' · '+Math.floor(100*progress.loaded/progress.total)+'%' : '')+'…';
                return;
            }
            indexingStatus.textContent = 'B 已就绪 '+info.count+' 帧'+(info.indexError ? ' · '+info.indexError
                : info.indexing ? ' · 正在后台索引'+(progress?.total > 0 ? ' '+Math.min(99,Math.floor(100*progress.loaded/progress.total))+'%' : '')
                : ' · 索引完成');
            if (waiting && !retry && (!info.indexing || waiting.index == null && info.count > waiting.count ||
                waiting.index != null && info.count > waiting.index)) {
                retry = win.setTimeout(() => {
                    retry = undefined;
                    if (waiting && dialog.open && !submit.disabled) void load();
                },100);
            }
        });
        try { return await record.promise; }
        catch (error) { if (secondary === record) secondary = undefined; throw error; }
    }
    async function load() {
        clearResult();
        const token = serial;
        if (!form.reportValidity()) return;
        const external = target.value === 'local' ? local.files[0] : remote.value.trim();
        if (target.value !== 'current' && !external) { status.textContent = '请选择对比文件或输入路径。'; return; }
        const from = frameA.valueAsNumber-1;
        let to = frameB.valueAsNumber-1;
        const same = target.value === 'current';
        const linking = link.value, stepSizeA = dtA.valueAsNumber, stepSizeB = dtB.valueAsNumber;
        requested = true;
        const settings = {alignment:alignment.value,anchor:anchor.valueAsNumber-1,order:order.checked || same,periodic:periodic.checked};
        submit.disabled = true; status.textContent = '正在读取对比结构…'; matchingStatus.textContent = '';
        try {
            const left = await read(from);
            if (token !== serial) return;
            const other = same ? null : await getSecondary(external);
            if (token !== serial) return;
            const readiness = () => other ? other.info() : {count:available(),indexing:false};
            let ready = readiness();
            if (linking !== 'manual') {
                const stepA = left.step;
                if (!Number.isSafeInteger(stepA)) throw Error('A 的这一帧没有原始步号，可切换到「分别选帧」。');
                let wanted = stepA, elapsed;
                if (linking === 'time') {
                    const a = await stepAt(0);
                    if (token !== serial) return;
                    const b = other ? await other.stepAt(0) : a;
                    if (token !== serial) return;
                    if (![a,b].every(Number.isSafeInteger) || stepSizeA <= 0 || stepSizeB <= 0)
                        throw Error('按时间联动需要两个文件的首帧步号和正的步长。');
                    elapsed = (stepA-a)*stepSizeA;
                    wanted = b+elapsed/stepSizeB;
                }
                let match, checkedCount;
                do {
                    checkedCount = readiness().count;
                    match = await (other ? other.nearestStep(wanted) : nearestStep(wanted));
                    if (token !== serial) return;
                    ready = readiness();
                } while (ready.count > checkedCount && match?.step !== wanted);
                if (ready.indexing && (!match || wanted > match.max)) {
                    waiting = {count:ready.count}; status.textContent = '等待 B 索引到目标时刻…'; return;
                }
                if (!match) throw Error('B 没有可匹配的原始步号，可切换到「分别选帧」。');
                to = match.index; frameB.value = String(to+1);
                matchingStatus.textContent = (elapsed === undefined ? 'A 步号 '+stepA : 'A 已经过 '+number(elapsed)+' fs')+
                    ' → B 第 '+(to+1)+' 帧 · 实际步号 '+match.step+
                    (match.step === wanted ? '' : '（最接近目标 '+number(wanted)+'）');
            }
            if (to >= ready.count && ready.indexing) {
                waiting = {index:to,count:ready.count}; status.textContent = '等待 B 索引第 '+(to+1)+' 帧…'; return;
            }
            if (to < 0 || to >= ready.count) throw Error('B 只有 '+ready.count+' 个可用帧，请调整帧序号。');
            const raw = other ? await other.frame(to) : await read(to);
            if (token !== serial) return;
            const right = other && inherit.checked ? adjustExternal(raw) : raw;
            currentResult = compareStructures(left,right,settings);
            picked = null; page = 0; selectionStatus.textContent = '';
            tools.hidden = stage.hidden = false;
            const {vectors,rms,units,reference} = currentResult;
            status.textContent = 'A '+left.atoms.length+' 个原子 · B '+right.atoms.length+' 个原子 · '+
                (vectors.length ? '已匹配 '+vectors.length+' 个 · RMS 位移 '+number(rms)+' '+units :
                    '可比较几何，尚未建立原子配对。若确认顺序一致，可勾选「按顺序配对」。')+' · '+alignments[currentResult.alignment]+
                (reference ? '（A 原子 '+reference.index+'）' : '')+(currentResult.periodic ? ' · 最小镜像位移' : '');
            movement.hidden = !vectors.length;
            renderRows();
            paint(true);
        } catch (error) { if (token === serial) status.textContent = error.message; }
        finally { if (token === serial) submit.disabled = false; }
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
        exportData.disabled = !vectors.length || !save;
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
    function paint(refit) {
        const {left,right,vectors,draftChanges} = currentResult;
        const split = layout.value === 'split';
        stage.classList.toggle('swb-compare-overlay',!split);
        second.section.hidden = !split;
        first.section.firstElementChild.textContent=draftChanges ? (split ? 'A · 原始结构' : 'A · 原始结构　B · 当前工作副本')
            : split ? 'A · 蓝色' : 'A · 蓝色外圈　B · 橙色内点';
        second.section.firstElementChild.textContent=draftChanges ? 'B · 当前工作副本' : 'B · 橙色';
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
    return {panel,showDraft,updateDraft(ready){openDraft.disabled=!ready;},
        dispose(){ closeSecondary(); if (dialog.open) dialog.close(); first.view.dispose(); second.view.dispose(); }};
}
