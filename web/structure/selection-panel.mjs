import {matchSelection,selectionKeys} from './particle-analysis.mjs';
import {crystalLayer,wrapPeriodic} from './geometry-edit.mjs';
import {advancedControls,cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';

export function valueColor(fraction) {
    const x = Math.max(0,Math.min(1,fraction));
    const palette = [[59,111,222],[44,183,159],[241,170,66],[221,83,81]];
    const i = Math.min(palette.length-2,Math.floor(x*(palette.length-1)));
    const blend = x*(palette.length-1)-i;
    return '#'+palette[i].map((n,j)=>Math.round(n+(palette[i+1][j]-n)*blend).toString(16).padStart(2,'0')).join('');
}

export function mountSelectionPanel({doc,el,button,field,input,choices,onSubmit,help,frame,ordinal,available,layer,picked,sourceFamily,original,
    sessionKey,fingerprint,sourceFormat,compute,cancel,onChange,onSelectionHistory,onTrace}) {
    const win = doc.defaultView;
    const panel = el('details','swb-particle-selection');
    const title = el('summary','','原子选择集与属性着色');
    const badge = cardStatus(title,el);
    const {tr}=researchUI(doc);
    help.add(title,()=>tr(
        '按元素、当前晶层和数值筛选原子，保存选择集后可用于跟踪轨迹。如需按配位数或位移筛选，先计算属性，再在直方图上拖选范围。蓝圈标记选择集，一个位点的周期镜像只计一次。',
        'Filter atoms by element, layer or value and save the selection for tracking. For coordination or displacement, calculate properties before dragging a histogram range. Blue rings mark selected sites. Periodic images count only once.'));
    const elements = input('text',{placeholder:'全部元素，例如 Li, O',maxLength:120});
    const onlyLayer = input('checkbox');
    const property=choices([['none','元素与晶层'],['displacement','相对参考帧位移'],['coordination','局部配位数'],
        ['force','逐原子力'],['moment','逐原子磁矩']]);
    const metricNames={displacement:'位移',coordination:'配位数',force:'原子力',moment:'磁矩'};
    const component=choices([['norm','模长'],['x','X / 分量 1'],['y','Y / 分量 2'],['z','Z / 分量 3']]);
    const outcarPath=input('text',{placeholder:'文件缺少属性时，尝试同目录 OUTCAR',maxLength:4096});
    const measured=el('div','swb-toolbar');
    measured.append(field('取值分量',component),field('原子属性的 OUTCAR',outcarPath,
        '仅在文件没有对应的逐原子记录时，从晶胞、元素和坐标核对成功的 OUTCAR 离子步读取。'));
    const filters = el('div','swb-toolbar');
    filters.append(field('选择元素',elements,'多个元素用逗号分隔。留空表示所有元素。'),
        field('仅使用当前晶层',onlyLayer,'范围来自「晶面与晶层」已计算的晶层。'),
        field('原子属性',property,()=>tr('直方图横轴为属性值，纵轴为原子数。拖选区间可高亮原子。',
            'The histogram shows atom counts (y) by property value (x). Drag over a range to highlight atoms.')));
    const refFrame = input('number',{min:1,step:1,value:'1',required:true});
    const coordinates = choices([['auto','自动处理周期'],['mic','计算最小镜像位移'],['raw','原始笛卡尔坐标']]);
    const order = input('checkbox');
    const disp = el('div','swb-toolbar');
    disp.append(field('位移参考帧',refFrame),field('位移坐标',coordinates,'优先使用文件中解缠坐标；固定晶胞缺少镜像数据时计算最小镜像。'),
        field('确认参考帧原子顺序一致',order,'文件没有显式原子 ID 时，按确认过的原子顺序匹配。'));
    const cutoff = input('number',{min:0,step:'any',value:'3',required:true}), neighbor = input('text',{placeholder:'任意元素',maxLength:3});
    const coord = el('div','swb-toolbar');
    coord.append(field('着色配位截断',cutoff,'最大邻居距离，使用当前结构长度单位。周期镜像也计入配位。'),field('配位邻居元素',neighbor));
    const computeButton = button('计算原子属性',computeProperty,'swb-primary');
    const apply = button('应用原子选择条件',select);
    const add = button('加入当前原子',()=>changePicked(true));
    const remove = button('移出当前原子',()=>changePicked(false));
    help.add(add,'可点原胞原子或胞外镜像。周期镜像共享一个选择位点，超胞中的同源原子也一并加入。');
    help.add(remove,'移出当前位点及同源超胞原子，也会清除其显示镜像的蓝圈。');
    const clear = button('清空当前选择',() => {
        if (!rule && !working) return;
        onSelectionHistory?.(captureSelection(),'清空当前选择集');
        rule = working = appliedCriteria = undefined; activeRevision++; changed();
    });
    const action = el('div','swb-toolbar');
    const stop = button('取消属性计算',() => {
        stop.disabled = true;
        cancelled = true; serial++;
        progress.textContent = '正在取消属性计算…';
        void cancel?.().catch(()=>{});
    });
    stop.hidden = true;
    action.append(computeButton,apply,stop);
    const color = input('checkbox',{checked:true}), isolate = input('checkbox'), lock = input('checkbox');
    const appearance = el('div','swb-toolbar');
    appearance.append(field('按属性着色',color),field('只显示当前选择集',isolate,'只过滤当前视图，完整结构导出仍可使用。'));
    const colorMin=input('number',{step:'any'}),colorMax=input('number',{step:'any'});
    const custom=el('details','swb-atom-color-overrides'),customRow=el('div','swb-toolbar');
    const colorPick=input('color',{value:'#e8873c'}),colorStatus=el('p','swb-hint');
    const colorOne=button('给当前原子着色',()=>setOverride('atom')),
        colorGroup=button('给选中组着色',()=>setOverride('group')),
        clearOne=button('清除当前原子着色',clearAtomOverride),
        clearColors=button('清除全部自定义着色',()=>{overrides=[];changed();});
    customRow.append(field('自定义原子颜色',colorPick),colorOne,colorGroup,clearOne,clearColors);
    custom.append(el('summary','','单原子与选中组着色'),customRow,colorStatus);
    const limits = el('div','swb-toolbar'); limits.hidden = true;
    limits.append(field('色标下限',colorMin),field('色标上限',colorMax));
    appearance.append(field('锁定色标范围',lock,'默认锁定这一帧的范围。换帧重新着色时沿用该范围；超出范围的值显示为端点颜色。'));
    const hist = el('section','swb-selection-hist');
    const plot = el('canvas','swb-selection-chart'); plot.setAttribute('aria-label','原子属性直方图，可拖动选择数值区间');
    const range = el('div','swb-toolbar'); range.hidden = true;
    const lower = input('number',{step:'any'}), upper = input('number',{step:'any'});
    range.append(field('属性最小值',lower),field('属性最大值',upper),button('重置属性范围',() => {
        lower.value = upper.value = ''; select();
    }));
    hist.append(plot); hist.hidden = true;
    const saved = choices([]);
    const name = input('text',{maxLength:40,placeholder:'例如 位移最大的 Li'});
    const form = el('form','swb-toolbar');
    const saveKind = choices([['fixed','固定这批原子'],['rule','保存筛选条件']]);
    const save = el('button','swb-primary','保存选择集'); save.type = 'submit';
    const trace = button('将选择集用于轨迹线',() => onTrace?.());
    trace.hidden = !onTrace;
    form.append(field('选择集名称',name),field('保存方式',saveKind,'固定成员适合连贯追踪。保存条件后会在每一帧重新筛选；开始追踪时使用当时匹配的原子。'),
        save,field('已保存选择集',saved),button('载入选择集',loadNamed),button('删除选择集',deleteNamed));
    onSubmit(form,saveNamed);
    const status = el('p','swb-measure'); status.setAttribute('role','status');
    const progress = el('p','swb-hint');
    const edits = el('div','swb-toolbar'); edits.append(add,remove,clear);
    const next = el('div','swb-toolbar'); next.append(status,trace);
    panel.append(title,filters,disp,coord,measured,action,appearance,limits,hist,range,next,progress,form,custom,advancedControls(el,edits));
    const legend = el('div','swb-particle-key'); legend.hidden = true;
    legend.setAttribute('aria-label','逐原子属性色标');
    const colorCaption = el('span','');
    const gradient = el('span','swb-particle-gradient');
    const colorRange = el('span','');
    legend.append(colorCaption,gradient,colorRange);
    const pickedInfo = el('div','swb-selection-pick swb-hint');
    const storageKey = sessionKey && 'rdt.particle-sets.v1:'+sessionKey;
    let working, rule, appliedCriteria, result, activeRevision = 0, serial = 0, busy = false, disposed = false, visualCache, domain, drag, displayed;
    let timer,attemptedFrame,cancelled=false,overrides=[];
    const validColor=value=>/^#[0-9a-f]{6}$/i.test(value || '');
    const settingsFields={elements,onlyLayer,property,refFrame,coordinates,order,cutoff,neighbor,color,isolate,lock,colorMin,colorMax,lower,upper,
        component,outcarPath,colorPick};
    const fieldValue = node => node.type === 'checkbox' ? node.checked : node.value;
    const setField = (node,value) => {
        if (node.type === 'checkbox') node.checked = Boolean(value);
        else if (typeof value === 'string') node.value = value;
    };
    const filterFields={elements,onlyLayer,property,refFrame,coordinates,order,cutoff,neighbor,lower,upper,component,outcarPath};
    const readable = n => Number(n.toPrecision(6));

    function records() {
        try {
            const rows = storageKey && JSON.parse(win.localStorage.getItem(storageKey));
            return Array.isArray(rows) ? rows : [];
        }
        catch { return []; }
    }
    function syncChoices(value) {
        const options = records();
        value ??= saved.value;
        saved.replaceChildren(...options.map(row => {
            const option = el('option','',row.name+' · '+(row.rule ? '随帧筛选' : (row.items?.length || 0)+' 个原子'));
            option.value = row.name; return option;
        }));
        if (options.some(row => row.name === value)) saved.value = value;
    }
    function saveNamed() {
        if (saveKind.value === 'fixed' && !working?.items.length) { status.textContent = '请先选择要保存的原子。'; return; }
        let record = working;
        if (saveKind.value === 'rule') {
            const current = frame(), currentLayer = onlyLayer.checked ? rule?.layer || layer() : null;
            if (!current) return;
            if (onlyLayer.checked && !currentLayer) { status.textContent = '请先计算要保存的晶层范围。'; return; }
            if (lower.value !== '' && upper.value !== '' && lower.valueAsNumber > upper.valueAsNumber) {
                status.textContent = '属性最小值不能大于最大值。'; return;
            }
            const layerSettings = currentLayer && {indices:currentLayer.indices,level:currentLayer.level,
                lower:currentLayer.lower,upper:currentLayer.upper,wrap:currentLayer.wrap ?? currentLayer.frame !== current};
            record = {fingerprint,rule:{fields:Object.fromEntries(Object.entries(filterFields).map(([key,node])=>[key,fieldValue(node)])),
                layer:layerSettings}};
        }
        if (!storageKey) { status.textContent = '当前无法持久保存选择集。'; return; }
        const label = name.value.trim();
        if (!label) { status.textContent = '请输入选择集名称。'; return; }
        const current = records();
        if (current.some(row => row.name === label) && !win.confirm('更新选择集「'+label+'」？')) return;
        try {
            win.localStorage.setItem(storageKey,JSON.stringify([{...record,name:label},...current.filter(row => row.name !== label)]));
            if (record.rule) { rule = record.rule; refreshRule(); }
            syncChoices(label); status.textContent = '已保存选择集「'+label+'」 · '+(record.rule ? '随帧筛选。' : record.items.length+' 个原子。');
        } catch { status.textContent = '本机选择集存储空间不足。'; }
    }
    function loadNamed() {
        const row = records().find(row => row.name === saved.value);
        if (!row || !frame()) return;
        if (row.fingerprint && fingerprint && row.fingerprint !== fingerprint &&
            !win.confirm('源文件已变化。是否仍尝试匹配此选择集？')) return;
        const same=row.rule ? JSON.stringify(rule)===JSON.stringify(row.rule) : !rule && sameSelection(working,row);
        if (!same) onSelectionHistory?.(captureSelection(),'载入选择集');
        name.value = row.name;
        saveKind.value = row.rule ? 'rule' : 'fixed';
        if (same) return;
        if (!row.rule) { rule = appliedCriteria = undefined; working = row; activeRevision++; changed(); return; }
        if (row.rule.fields.property !== property.value) colorMin.value = colorMax.value = '';
        rule = row.rule; appliedCriteria=rule.fields;
        for (const [key,node] of Object.entries(filterFields)) setField(node,rule.fields[key]);
        resetProperty(false);
        refreshRule();
    }
    function deleteNamed() {
        const label = saved.value;
        if (!label || !win.confirm('删除已保存的选择集「'+label+'」？')) return;
        try { win.localStorage.setItem(storageKey,JSON.stringify(records().filter(row=>row.name !== label))); }
        catch { return; }
        syncChoices(); status.textContent = '已删除保存的选择集「'+label+'」。';
    }
    function baseIndices(current) {
        const symbols = new Set(elements.value.trim().toLowerCase().split(/[\s,，;；]+/).filter(Boolean));
        const currentLayer = onlyLayer.checked && (rule?.layer
            ? crystalLayer(rule.layer.wrap ? wrapPeriodic(current).frame : current,rule.layer)
            : layer());
        if (onlyLayer.checked && !currentLayer) throw Error('请先在「晶面与晶层」计算一个晶层范围。');
        const indexes = [];
        for (const [i,atom] of current.atoms.entries()) {
            if (symbols.size && !symbols.has(atom.element?.toLowerCase()) || currentLayer && !currentLayer.matching.has(i)) continue;
            indexes.push(i);
        }
        return indexes;
    }
    const validResult = current => Boolean(result && result.frame === current && result.kind === property.value);
    const readCriteria=()=>Object.fromEntries(Object.entries(filterFields).map(([key,node])=>[key,fieldValue(node)]));
    function captureSelection() { return {working,rule,appliedCriteria}; }
    function sameSelection(a,b) {
        if (!a || !b) return !a?.items.length && !b?.items.length;
        if (a.items.length!==b.items.length || a.ordinal!==b.ordinal || a.fingerprint!==b.fingerprint ||
            a.explicit!==b.explicit || a.trajectory!==b.trajectory) return false;
        const key=item=>JSON.stringify([item.id,item.element,item.index]);
        const keys=new Set(a.items.map(key));
        return b.items.every(item=>keys.has(key(item)));
    }
    function fromIndices(indexes,current,label,notify=true,criteria) {
        const before=captureSelection();
        const next = {items:selectionKeys(current.atoms,indexes),explicit:current.explicitIds === true,ordinal:ordinal(),
            trajectory:original(),fingerprint};
        if (label) {
            const sameCriteria=!criteria || JSON.stringify(appliedCriteria)===JSON.stringify(criteria);
            if (!rule && (working ? sameSelection(working,next) && sameCriteria : !criteria && !indexes.length)) {
                if (notify) changed();
                return;
            }
            if (working || indexes.length || rule || criteria) onSelectionHistory?.(before,label);
            rule=undefined;
            if (criteria) appliedCriteria=criteria;
        }
        working=next;
        activeRevision++; refreshSelectionVisuals();
        if (notify) onChange?.();
    }
    function select(keepRule = false,notify=true) {
        const current = frame();
        if (!current) return;
        try {
            let indexes = baseIndices(current);
            if (property.value !== 'none') {
                if (!validResult(current)) throw Error('请先计算当前帧的原子属性。');
                const min = lower.value === '' ? -Infinity : lower.valueAsNumber;
                const max = upper.value === '' ? Infinity : upper.valueAsNumber;
                if (Number.isNaN(min) || Number.isNaN(max) || min > max) throw Error('属性最小值不能大于最大值。');
                indexes = indexes.filter(i => Number.isFinite(result.values[i]) && result.values[i] >= min && result.values[i] <= max);
            }
            fromIndices(indexes,current,keepRule===true ? undefined : '应用原子选择条件',notify,readCriteria());
        } catch (error) { status.textContent = error.message; }
    }
    function changePicked(include) {
        const current = frame(), i = picked();
        if (!current?.atoms[i]) { status.textContent = '请在结构图中先点击一个原子。'; return; }
        const indexes = currentMatches(current);
        for (const index of sourceFamily?.(i) ?? [i]) {
            if (include) indexes.add(index); else indexes.delete(index);
        }
        fromIndices([...indexes],current,include ? '加入选择集原子' : '移出选择集原子');
    }
    // Row numbers are local to the reader's ordering. Explicit IDs can sort
    // two identical-looking sites into the opposite order in another frame.
    const incompatibleIds=(current,record)=>original() && Boolean(record.explicit)!==Boolean(current.explicitIds);
    function match(current,record) {
        if (!record || !current || !record.explicit && !(original() && record.trajectory || ordinal()===record.ordinal)) return new Set();
        if (incompatibleIds(current,record)) return new Set();
        return matchSelection(current.atoms,record.items,record.explicit);
    }
    const currentMatches=current=>match(current,working);
    function clearAtomOverride() {
        const current=frame(),index=picked();
        overrides=overrides.filter(record=>record.kind!=='atom' || !match(current,record).has(index));
        changed();
    }
    function setOverride(kind) {
        const current=frame(),index=picked();
        const indexes=kind==='atom' ? current?.atoms[index] ? [index] : [] : [...currentMatches(current)];
        if (!indexes.length) {colorStatus.textContent='先选择要着色的原子。';return;}
        if (kind==='atom') overrides=overrides.filter(record=>record.kind!=='atom' || !match(current,record).has(index));
        overrides.push({kind,color:colorPick.value,items:selectionKeys(current.atoms,indexes),ordinal:ordinal(),
            explicit:current.explicitIds===true,trajectory:original()});
        if (overrides.length>80) overrides.shift();
        changed();
    }
    function matchStatus() {
        const current=frame(), total = working?.items.length || 0, matched = currentMatches(current).size;
        status.textContent = rule && !working ? '正在获取此帧的筛选结果。'
            : total && current && incompatibleIds(current,working) ? '当前帧匹配 0 个原子：显式原子 ID 与行号不能混用。请在当前帧重新选择。'
            : total ? '当前帧匹配 '+matched+' 个原子 · '+(rule ? '随帧筛选' : '选择集共 '+total+' 个') : '当前选择集为空。';
        badge(total ? '已选 '+matched+' 个原子' : '');
        trace.disabled = !matched || !tracked()?.items.length;
    }
    function refreshSelectionVisuals() {
        visualCache = undefined;
        matchStatus();
        repaint();
    }
    function changed() {
        refreshSelectionVisuals();
        onChange?.();
    }
    async function computeProperty(automatic = false) {
        const current = frame(), kind = property.value;
        if (!current || busy || kind === 'none' || !compute) return;
        const token = ++serial;
        const other = neighbor.value.trim();
        const options = {property:kind,reference:refFrame.valueAsNumber-1,coordinates:coordinates.value,
            assumeOrder:order.checked || sourceFormat === 'xdatcar',cutoff:cutoff.valueAsNumber,
            neighbor:other.charAt(0).toUpperCase()+other.slice(1).toLowerCase(),component:component.value,outcar:outcarPath.value.trim()};
        attemptedFrame = current;
        if (kind === 'displacement' && (!Number.isSafeInteger(options.reference) || options.reference < 0 || options.reference >= available())) {
            progress.textContent = '请选择一个已索引的位移参考帧。'; return;
        }
        cancelled = false; busy = true; stop.hidden = !cancel; stop.disabled = false;
        update(); progress.textContent = '正在计算当前帧属性…';
        try {
            const data = await compute(current,options);
            if (disposed || token !== serial) return;
            if (frame() !== current) { progress.textContent = '帧已切换，可计算当前帧的属性。'; return; }
            let min = Infinity, max = -Infinity;
            for (const n of data.values) if (Number.isFinite(n)) { min = Math.min(min,n); max = Math.max(max,n); }
            if (!Number.isFinite(min)) throw Error(kind==='force' || kind==='moment' ?
                '这一帧缺少所选分量的逐原子记录。' : '这一帧没有与参考帧匹配的原子。');
            result = {...data,frame:current,kind,min,max};
            if (lock.checked) {
                if (colorMin.value === '') colorMin.value = String(min);
                if (colorMax.value === '') colorMax.value = String(max);
            }
            progress.textContent=kind==='displacement' ? '位移以第 '+(options.reference+1)+' 帧为参考。' :
                data.provenance ? '来源 '+data.provenance : '';
            if (rule || automatic !== true) select(Boolean(rule)); else changed();
        } catch (error) { if (!disposed && token === serial) progress.textContent = error.message; }
        finally {
            busy = false; stop.hidden = true;
            if (!disposed) {
                if (cancelled) progress.textContent = '已取消属性计算。';
                update(); scheduleProperty();
            }
        }
    }
    function scheduleProperty() {
        win.clearTimeout(timer);
        if (disposed || busy || !frame() || !compute || property.value === 'none' ||
            !rule && !lock.checked || validResult(frame()) || attemptedFrame === frame()) return;
        timer = win.setTimeout(()=>{ if (rule || lock.checked) void computeProperty(true); },130);
    }
    function refreshRule() {
        if (!rule) return;
        if (property.value === 'none' || validResult(frame())) select(true);
        else { working = undefined; activeRevision++; changed(); scheduleProperty(); }
    }
    function resetProperty(clearScale = true) {
        serial++; result = attemptedFrame = undefined;
        if (clearScale) colorMin.value = colorMax.value = '';
        progress.textContent = ''; update(); changed(); scheduleProperty();
    }
    function scale() {
        const min = colorMin.valueAsNumber, max = colorMax.valueAsNumber;
        if (lock.checked && Number.isFinite(min) && Number.isFinite(max) && max >= min) return {min,max};
        return {min:result.min,max:result.max};
    }
    function repaint() {
        const current = frame();
        hist.hidden = !validResult(current);
        range.hidden = property.value === 'none';
        limits.hidden = !lock.checked || property.value === 'none';
        const paint = !hist.hidden && color.checked;
        legend.hidden = !paint;
        if (paint) {
            colorCaption.textContent=metricNames[property.value];
            const {min,max} = scale();
            colorRange.textContent = readable(min)+'–'+readable(max)+' '+result.units+(lock.checked && min === colorMin.valueAsNumber &&
                max === colorMax.valueAsNumber ? ' · 已锁定' : '');
        }
        if (hist.hidden || !plot.clientWidth) { domain = undefined; return; }
        const ctx = plot.getContext('2d');
        if (!ctx) return;
        const w = plot.clientWidth, h = plot.clientHeight, dpr = Math.min(2,win.devicePixelRatio || 1);
        plot.width = Math.round(w*dpr); plot.height = Math.round(h*dpr); ctx.scale(dpr,dpr);
        const left = 36, top = 8, graphWidth = w-left-20, graphHeight = h-top-26;
        if (graphWidth <= 0 || graphHeight <= 0) return;
        const {min,max,units,values} = result;
        domain = {left,width:graphWidth,min,max};
        const selected = new Uint32Array(24);
        let candidates = [];
        try { candidates = baseIndices(current); } catch { /* The layer may have been cleared. */ }
        for (const i of candidates) if (Number.isFinite(values[i])) {
            const bin = max === min ? 0 : Math.min(selected.length-1,Math.floor((values[i]-min)/(max-min)*selected.length));
            selected[bin]++;
        }
        const peak = Math.max(1,...selected), bw = graphWidth/selected.length;
        const ink = win.getComputedStyle(plot).getPropertyValue('--ink').trim() || '#243046';
        const colorScale = scale();
        ctx.fillStyle = ink; ctx.font = '11px system-ui'; ctx.textAlign = 'right';
        ctx.fillText(String(peak),left-4,top+8);
        ctx.textAlign = 'left'; ctx.fillText(readable(min)+' '+units,left,top+graphHeight+17);
        ctx.textAlign = 'right'; ctx.fillText(readable(max)+' '+units,left+graphWidth,top+graphHeight+17);
        for (const [i,n] of selected.entries()) {
            const mid = min+(i+.5)*(max-min)/selected.length;
            ctx.fillStyle = valueColor(colorScale.max > colorScale.min ? (mid-colorScale.min)/(colorScale.max-colorScale.min) : .4);
            ctx.fillRect(left+bw*i,top+graphHeight*(1-n/peak),Math.max(1,bw-1),graphHeight*n/peak);
        }
        const active = drag ? [drag.start,drag.end] : [lower.value === '' ? min : lower.valueAsNumber,upper.value === '' ? max : upper.valueAsNumber];
        if (active.every(Number.isFinite) && max>min && (drag || lower.value !== '' || upper.value !== '')) {
            const xs = active.map(n => left+graphWidth*Math.max(0,Math.min(1,(n-min)/(max-min))));
            ctx.fillStyle = '#94d6fc50'; ctx.fillRect(Math.min(...xs),top,Math.max(1,Math.abs(xs[1]-xs[0])),graphHeight);
        }
    }
    function draggedValue(event) {
        const ratio = (event.clientX-plot.getBoundingClientRect().left-domain.left)/domain.width;
        return domain.min+(domain.max-domain.min)*Math.max(0,Math.min(1,ratio));
    }
    plot.addEventListener('pointerdown',event => {
        if (!domain || event.button !== 0) return;
        const value = draggedValue(event); drag = {pointer:event.pointerId,start:value,end:value};
        plot.setPointerCapture?.(event.pointerId); repaint();
    });
    plot.addEventListener('pointermove',event => {
        if (drag?.pointer === event.pointerId) { drag.end = draggedValue(event); repaint(); }
    });
    plot.addEventListener('pointercancel',()=>{drag = null; repaint();});
    plot.addEventListener('pointerup',event => {
        if (drag?.pointer !== event.pointerId) return;
        const values = [drag.start,draggedValue(event)].sort((a,b)=>a-b);
        drag = null; lower.value = String(values[0]); upper.value = String(values[1]); select();
    });
    for (const control of [elements,onlyLayer,lower,upper]) control.addEventListener('change',() => select());
    lock.addEventListener('change',() => {
        if (lock.checked && validResult(frame()) && colorMin.value === '' && colorMax.value === '') {
            colorMin.value = String(result.min); colorMax.value = String(result.max);
        }
        changed(); scheduleProperty();
    });
    for (const node of [colorMin,colorMax]) node.addEventListener('change',() => {
        if (colorMin.valueAsNumber > colorMax.valueAsNumber) {
            progress.textContent = '色标下限须小于或等于上限。'; changed(); return;
        }
        progress.textContent = ''; changed();
    });
    for (const control of [color,isolate]) control.addEventListener('change',changed);
    for (const control of [property,refFrame,coordinates,order,cutoff,neighbor,component,outcarPath]) control.addEventListener('change',()=>{
        rule = undefined; resetProperty(control === property);
    });
    panel.addEventListener('toggle',repaint);
    const observe = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(repaint) : null;
    observe?.observe(plot);
    function update() {
        const current = frame();
        const frameChanged = current !== displayed;
        if (frameChanged) {
            displayed = current;
            if (rule) refreshRule(); else if (working) matchStatus();
            scheduleProperty();
        }
        if (Number(refFrame.max) < refFrame.valueAsNumber && refFrame.valueAsNumber <= available()) {
            attemptedFrame = undefined; scheduleProperty();
        }
        updateControls(current);
        if (frameChanged) repaint();
    }
    function updateControls(current) {
        refFrame.max = Math.max(1,available());
        disp.hidden = property.value !== 'displacement';
        coord.hidden=property.value!=='coordination';
        measured.hidden=property.value!=='force' && property.value!=='moment';
        computeButton.hidden = property.value === 'none';
        computeButton.disabled = busy || !current || !compute;
        apply.disabled = !current || property.value !== 'none' && !validResult(current);
        lock.disabled = property.value === 'none';
    }
    const tracked = () => working?.trajectory ? working : undefined;
    syncChoices();
    trace.disabled = true;
    return {panel,legend,pickedInfo,update,settingsFields,
        captureColors:()=>overrides,captureSelection,
        restoreSelection(state) {
            working=state.working;rule=state.rule;appliedCriteria=state.appliedCriteria;
            const criteria=rule?.fields ?? appliedCriteria;
            if (criteria) {
                const propertyInputs=['property','refFrame','coordinates','order','cutoff','neighbor','component','outcarPath'];
                if (propertyInputs.some(key=>fieldValue(filterFields[key])!==criteria[key])) {
                    serial++;result=attemptedFrame=undefined;
                }
                for (const [key,node] of Object.entries(filterFields)) setField(node,criteria[key]);
            }
            if (rule) {
                if (!working && (property.value==='none' || validResult(frame()))) select(true,false);
                if (!working && !busy) attemptedFrame=undefined;
            }
            activeRevision++;updateControls(frame());refreshSelectionVisuals();scheduleProperty();
        },
        fromPicked(indexes) {
            const current=frame();
            if (!current || !indexes.length) {status.textContent='请先在画布或原子表中选中原子。';return;}
            fromIndices(indexes,current,'从画布或原子表创建选择集');
            name.focus({preventScroll:true});
        },
        projectGroups() {
            const current=frame();
            if (!current) return [];
            return records().filter(row=>!row.rule && row.items?.length && (!row.fingerprint || row.fingerprint===fingerprint))
                .map(row=>{
                    const sameFrame=ordinal()===row.ordinal && !incompatibleIds(current,row);
                    const indices=[...(sameFrame ? matchSelection(current.atoms,row.items,true) : match(current,row))];
                    return {name:row.name,indices,missing:row.items.length-indices.length};
                });
        },
        restore(savedColors) {
            overrides=Array.isArray(savedColors) ? savedColors.filter(record=>['atom','group'].includes(record?.kind) &&
                validColor(record.color) && Array.isArray(record.items)).slice(-80) : [];
            rule=appliedCriteria=undefined;resetProperty(false);
        },
        sourceChanged() { resetProperty(); refreshRule(); },
        visual(current) {
            if (!current) return {};
            if (visualCache?.current!==current || visualCache.revision!==activeRevision) {
                const customColors=new Map();
                for (const kind of ['group','atom']) for (const record of overrides) if (record.kind===kind)
                    for (const index of match(current,record)) customColors.set(index,record.color);
                visualCache={current,revision:activeRevision,matched:currentMatches(current),customColors};
            }
            const matched = visualCache.matched, filtered = isolate.checked && working;
            const reading = validResult(current) && result;
            const i=picked(),atom=current.atoms[i],custom=visualCache.customColors;
            colorOne.disabled=!atom;colorGroup.disabled=!matched.size;clearOne.disabled=!atom || !custom.has(i);
            clearColors.disabled=!overrides.length;colorStatus.textContent=custom.size ?
                '当前帧 '+custom.size+' 个原子有自定义着色 · 单原子覆盖优先于组选色。' : '';
            pickedInfo.textContent=atom && (working || reading || custom.has(i)) ? atom.element+' · ID '+atom.id+
                (reading && Number.isFinite(reading.values[i]) ? ' · '+metricNames[reading.kind]+' '+
                    readable(reading.values[i])+' '+reading.units : '')+
                (working ? matched.has(i) ? ' · 已入选' : ' · 未入选' : '')+
                (custom.has(i) ? ' · 自定义颜色 '+custom.get(i) : '') : '';
            const properties = color.checked && reading;
            const bounds = properties && scale();
            return {highlight:matched,visible:filtered ? matched : undefined,
                color:properties || custom.size ? (_atom,i)=>{
                    if (custom.has(i)) return custom.get(i);
                    if (!properties) return undefined;
                    const n=properties.values[i];
                    if (!Number.isFinite(n)) return undefined;
                    const fraction = bounds.max > bounds.min ? (n-bounds.min)/(bounds.max-bounds.min) : .4;
                    return valueColor(Math.round(48*fraction)/48);
                } : undefined};
        },
        tracked,
        dispose(){disposed = true; serial++; win.clearTimeout(timer); observe?.disconnect();}};
}
