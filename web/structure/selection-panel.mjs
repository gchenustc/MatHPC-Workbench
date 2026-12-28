import {coordinationData,displacementData,matchSelection,selectionKeys} from './particle-analysis.mjs';
import {crystalLayer,wrapPeriodic} from './geometry-edit.mjs';
import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';

export function valueColor(fraction) {
    const x = Math.max(0,Math.min(1,fraction));
    const palette = [[59,111,222],[44,183,159],[241,170,66],[221,83,81]];
    const i = Math.min(palette.length-2,Math.floor(x*(palette.length-1)));
    const blend = x*(palette.length-1)-i;
    return '#'+palette[i].map((n,j)=>Math.round(n+(palette[i+1][j]-n)*blend).toString(16).padStart(2,'0')).join('');
}

export function mountSelectionPanel({doc,el,button,field,input,choices,onSubmit,help,frame,ordinal,available,layer,picked,original,
    sessionKey,fingerprint,sourceFormat,compute,cancel,onChange,getSelection,replaceSelection,onTrace,exportData,isDraft}) {
    const win = doc.defaultView;
    const panel = el('details','swb-particle-selection');
    const title = el('summary','','原子选择集与属性着色');
    const badge = cardStatus(title,el);
    const {tr}=researchUI(doc);
    help.add(title,()=>tr(
        '筛选或拖选直方图会替换当前选择。手动改选会暂停随帧筛选，保留已保存的选择集。同一原子的多个周期镜像只选中一个原子。',
        'Filters and histogram drags replace the selection. Manual selections pause live rules and preserve saved sets. Selecting periodic copies of the same atom selects just one atom.'));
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
    coord.append(field('着色配位截断',cutoff,'最大邻居距离，使用当前结构长度单位。周期镜像也计入配位。'),
        field('配位邻居元素',neighbor,()=>tr('只限制邻居元素，所有原子都作为中心。留空统计全部元素。',
            'Only neighbors are filtered. Every atom is a center. Leave blank to count all elements.')));
    const computeButton = button('计算原子属性',computeProperty,'swb-primary');
    const apply = button('应用原子选择条件',()=>select());
    const clear = button('清空当前选择',() => {
        if (!rule && !working && !live().size) return;
        const before=captureSelection();
        if (replaceSelection([],'清空当前选择集',before)===null) return;
        rule=working=appliedCriteria=undefined;
        changed();
    });
    const action = el('div','swb-toolbar');
    const stop = button('取消属性计算',() => {
        stop.disabled = true;
        cancelled = true; serial++;
        progress.textContent = '正在取消属性计算…';
        void cancel?.().catch(()=>{});
    });
    stop.hidden = true;
    action.append(computeButton,apply,clear,stop);
    const color = input('checkbox',{checked:true}), isolate = input('checkbox'), lock = input('checkbox');
    const appearance = el('div','swb-toolbar');
    appearance.append(field('按属性着色',color),field('只显示当前选择集',isolate,'只过滤当前视图，完整结构导出仍可使用。'));
    const colorMin=input('number',{step:'any'}),colorMax=input('number',{step:'any'});
    const colorPanel=el('details','swb-atom-color-overrides'),customRow=el('div','swb-toolbar');
    const colorPick=input('color',{value:'#e8873c'}),colorStatus=el('p','swb-hint');
    colorStatus.setAttribute('role','status');
    const colorGroup=button('应用到选中原子',()=>editColors(true)),
        clearGroup=button('清除选中原子颜色',()=>editColors(false)),
        clearColors=button('清除全部自定义着色',()=>{overrides=[];changed();});
    customRow.append(field('自定义原子颜色',colorPick),colorGroup,clearGroup,clearColors);
    colorPanel.append(el('summary','','手动着色'),customRow,colorStatus,
        el('p','swb-hint','自定义颜色优先于属性着色，清除后恢复原有配色。'));
    const limits = el('div','swb-toolbar'); limits.hidden = true;
    limits.append(field('色标下限',colorMin),field('色标上限',colorMax));
    appearance.append(field('锁定色标范围',lock,'默认锁定这一帧的范围。换帧重新着色时沿用该范围；超出范围的值显示为端点颜色。'));
    const hist = el('section','swb-selection-hist');
    const plot = el('canvas','swb-selection-chart'); plot.setAttribute('aria-label','原子属性直方图，可拖动选择数值区间');
    const range = el('div','swb-toolbar'); range.hidden = true;
    const lower = input('number',{step:'any'}), upper = input('number',{step:'any'});
    range.append(field('属性最小值',lower),field('属性最大值',upper),button('重置属性范围',() => {
        lower.value = upper.value = ''; pauseRule();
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
    const resultBar = el('div','swb-toolbar swb-displacement-result');
    const summary=el('span','rd-key'),receipt=el('span','swb-hint');
    const download=button('导出位移 DAT',saveProperty);
    download.hidden=!exportData;resultBar.hidden=true;
    summary.setAttribute('aria-live','polite');
    receipt.setAttribute('aria-live','polite');
    help.add(download,()=>shown?.kind==='coordination'
        ? tr('导出全部中心的配位数、截断距离、邻居元素与周期边界。筛选和色标不改变导出内容。',
            'Export every center’s count, the cutoff, neighbor element and periodic boundaries. Filters and colors do not change the data.')
        : tr('导出当前帧全部原子，未匹配或无法求值的位移记为 NaN。筛选和色标不影响原始数值。',
        'Export every atom in the current frame. Unmatched or unavailable values are NaN. Filters and colors do not alter the data.'));
    resultBar.append(summary,download,receipt);
    const next = el('div','swb-toolbar'); next.append(status,trace);
    panel.append(title,filters,disp,coord,measured,action,resultBar,appearance,limits,hist,range,next,progress,form);
    const legend = el('div','swb-particle-key'); legend.hidden = true;
    legend.setAttribute('aria-label','逐原子属性色标');
    const colorCaption = el('span','');
    const gradient = el('span','swb-particle-gradient');
    const colorRange = el('span','');
    legend.append(colorCaption,gradient,colorRange);
    const pickedInfo = el('div','swb-selection-pick swb-hint');
    const storageKey = sessionKey && 'rdt.particle-sets.v1:'+sessionKey;
    let working, rule, appliedCriteria, result, serial = 0, busy = false, disposed = false, visualCache, domain, drag, displayed;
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
        let record=snapshot(frame(),live());
        if (saveKind.value === 'fixed' && !record?.items.length) { status.textContent = '请先选择要保存的原子。'; return; }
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
            if (record.rule) {
                const before=captureSelection();
                rule=record.rule;appliedCriteria=rule.fields;
                refreshRule('保存选择集',before);
            }
            else {working=record;rule=undefined;syncPicks();}
            syncChoices(label); status.textContent = '已保存选择集「'+label+'」 · '+(record.rule ? '随帧筛选。' : record.items.length+' 个原子。');
        } catch { status.textContent = '本机选择集存储空间不足。'; }
    }
    function loadNamed() {
        const row = records().find(row => row.name === saved.value);
        if (!row || !frame()) return;
        if (row.fingerprint && fingerprint && row.fingerprint !== fingerprint &&
            !win.confirm('源文件已变化。是否仍尝试匹配此选择集？')) return;
        const same=row.rule ? JSON.stringify(rule)===JSON.stringify(row.rule) : !rule && sameSelection(working,row);
        const before=captureSelection();
        name.value = row.name;
        saveKind.value = row.rule ? 'rule' : 'fixed';
        if (same) return;
        if (!row.rule) {
            if (replaceSelection([...match(frame(),row)],'载入选择集',before)===null) return;
            rule = appliedCriteria = undefined; working = row;
            changed(); return;
        }
        if (row.rule.fields.property !== property.value) colorMin.value = colorMax.value = '';
        rule = row.rule; appliedCriteria=rule.fields;
        for (const [key,node] of Object.entries(filterFields)) setField(node,rule.fields[key]);
        resetProperty(false);
        refreshRule('载入选择集',before);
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
    // The canvas/table owns the live picks. Retain only the projection source
    // needed to follow a fixed group or a saved rule across trajectory frames.
    const live=()=>{const rows=getSelection(); return rows instanceof Set ? rows : new Set(rows);};
    function snapshot(current,indexes) {
        if (!current) return;
        const valid=[...indexes].filter(i=>current.atoms[i]);
        return {items:selectionKeys(current.atoms,valid),explicit:current.explicitIds===true,ordinal:ordinal(),
            trajectory:original(),fingerprint};
    }
    let lastStatus;
    function syncPicks() {
        matchStatus(true);
    }
    function manualSelectionChanged() {
        const hadProjection=Boolean(working || rule || appliedCriteria);
        rule=working=appliedCriteria=undefined;
        matchStatus();
        return hadProjection;
    }
    function select(keepRule=false,label=keepRule?null:'应用原子选择条件',before=captureSelection()) {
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
            const next=snapshot(current,indexes);
            if (!keepRule) {
                const criteria=readCriteria(),selected=live();
                if (!rule && working && sameSelection(working,next) &&
                    JSON.stringify(appliedCriteria)===JSON.stringify(criteria) &&
                    selected.size===indexes.length && indexes.every(i=>selected.has(i))) return;
                if (replaceSelection(indexes,label,before)===null) return;
                rule=undefined;appliedCriteria=criteria;
            } else if (replaceSelection(indexes,label,before)===null) return;
            working=next;
            changed();
        } catch (error) { status.textContent = error.message; }
    }

    // Row numbers are local to the reader's ordering. Explicit IDs can sort
    // two identical-looking sites into the opposite order in another frame.
    const incompatibleIds=(current,record)=>original() && Boolean(record.explicit)!==Boolean(current.explicitIds);
    function match(current,record) {
        if (!record || !current || !record.explicit && !(original() && record.trajectory || ordinal()===record.ordinal)) return new Set();
        if (incompatibleIds(current,record)) return new Set();
        return matchSelection(current.atoms,record.items,record.explicit);
    }
    function editColors(applyColor) {
        const current=frame(),selected=live();
        const record=snapshot(current,selected);
        if (!record?.items.length) {colorStatus.textContent='先选择要着色的原子。';return;}
        // A session can contain overlapping atom and group overrides. Remove
        // only the live members from every matching record; never mutate a
        // stored snapshot, and do not reveal an older override on clear.
        const ids=new Map(record.items.map(item=>[item.id,item.element]));
        overrides=overrides.flatMap(old=>{
            if (!old.items.length || incompatibleIds(current,old) ||
                !old.explicit && !(original() && old.trajectory || ordinal()===old.ordinal)) return [old];
            const items=old.items.filter(item=>old.explicit ?
                !ids.has(String(item.id)) || ids.get(String(item.id))!==item.element :
                !selected.has(item.index) || current.atoms[item.index]?.element!==item.element);
            return items.length ? [{...old,items}] : [];
        });
        if (applyColor) overrides.push({...record,kind:'group',color:colorPick.value});
        if (overrides.length>80) overrides.shift();
        changed();
    }
    function matchStatus(onlyChanged=false) {
        const current=frame(), matched=live().size, total=working?.items.length ?? matched;
        if (onlyChanged && lastStatus?.current===current && lastStatus?.matched===matched &&
            lastStatus.working===working && lastStatus.rule===rule) return;
        lastStatus={current,matched,working,rule};
        status.textContent = rule && !working ? '正在获取此帧的筛选结果。'
            : total && working && current && incompatibleIds(current,working) ? '当前帧匹配 0 个原子：显式原子 ID 与行号不能混用。请在当前帧重新选择。'
            : total ? '当前帧匹配 '+matched+' 个原子 · '+(rule ? '随帧筛选' : '选择集共 '+total+' 个') : '当前选择集为空。';
        badge(total ? '已选 '+matched+' 个原子' : '');
        trace.disabled = !matched || !original();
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
    let exporting=false,shown;
    function describeProperty(){
        if (!shown) return;
        if (shown.kind==='coordination') {
            const {neighbor,neighborCount,cutoff,lengthUnit,pairs}=shown;
            download.textContent=tr('导出逐原子配位数 DAT','Export per-atom coordination DAT');
            summary.textContent=(neighbor ? (neighborCount ? neighbor+' × '+neighborCount :
                tr('当前帧没有 '+neighbor,'No '+neighbor+' in this frame')) : tr('全部元素','All elements'))+
                ' · ≤ '+cutoff+' '+lengthUnit;
            summary.title=tr('数量为当前帧中可作邻居的原子数。每个中心分别统计截断内的所有周期镜像，排除中心自身的零平移。',
                'The element count is for this frame. Each center counts all periodic images within the cutoff, excluding itself at zero shift.')+
                (pairs?.classified ? tr(' Rust/Wasm 判定 '+pairs.classified+'/'+pairs.total+' 对，其他逐对精算。',
                    ' Rust/Wasm classified '+pairs.classified+'/'+pairs.total+' pairs. The rest used exact enumeration.') : '');
            summary.setAttribute('aria-label',summary.textContent+' · '+summary.title);
            return;
        }
        download.textContent=tr('导出位移 DAT','Export displacement DAT');
        const {mode,images,valid,values}=shown;
        const method=mode==='mic'?tr('最小镜像','Minimum image'):
            mode==='file'?tr('文件解缠','Unwrapped from file'):tr('原始坐标','Raw coordinates');
        const kernel=images?.classified?'Rust/Wasm':'JS';
        summary.textContent=method+' · '+tr('有效 ','Valid ')+valid+'/'+values.length+(mode==='mic'?' · '+kernel:'');
        summary.title=tr('当前帧相对参考帧的位移长度，不是累计路程。','Distance from the reference frame, not total distance traveled.')+
            (images?.classified ? tr(' Rust 核对了 '+images.classified+' 个最近镜像，其余匹配项逐个精算。',
                ' Rust verified '+images.classified+' nearest images. The remaining matches were solved individually.') : '');
        summary.setAttribute('aria-label',summary.textContent+' · '+summary.title);
    }
    win.addEventListener('rdt-language-change',describeProperty);
    async function saveProperty(){
        const snapshot=shown;
        if (disposed || exporting || !exportData || !snapshot || snapshot!==result || !validResult(frame())) return;
        exporting=download.disabled=true;
        receipt.textContent='';
        try {
            const coord=snapshot.kind==='coordination';
            const outcome=await (coord ? exportData('atom-coordination',coordinationData(snapshot)) :
                exportData('displacements',displacementData(snapshot)));
            if (!disposed && snapshot===shown) receipt.textContent=outcome?.cancelled ? tr('已取消导出。','Export cancelled.') :
                coord ? tr('已保存逐原子配位数 DAT。','Per-atom coordination DAT saved.') : tr('已保存位移 DAT。','Displacement DAT saved.');
        } catch (error) {
            if (!disposed && snapshot===shown) receipt.textContent=error.message;
        } finally {
            exporting=false;
            if (!disposed) download.disabled=!shown;
        }
    }
    async function computeProperty() {
        const current = frame(), kind = property.value;
        if (!current || busy || kind === 'none' || !compute) return;
        // A retry can fail or be cancelled. Never leave a previous result
        // available for coloring or applying a filter during that retry.
        if (result) {
            result=undefined;
            updateControls(current);changed();
        }
        const token = ++serial;
        const other = neighbor.value.trim();
        const options = {property:kind,reference:refFrame.valueAsNumber-1,coordinates:coordinates.value,
            assumeOrder:order.checked || sourceFormat === 'xdatcar',cutoff:cutoff.valueAsNumber,
            neighbor:other,component:component.value,outcar:outcarPath.value.trim()};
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
            let min = Infinity, max = -Infinity,valid=0;
            for (const n of data.values) if (Number.isFinite(n)) { min = Math.min(min,n); max = Math.max(max,n);valid++; }
            if (!Number.isFinite(min)) throw Error(kind==='force' || kind==='moment' ?
                '这一帧缺少所选分量的逐原子记录。' : '这一帧没有与参考帧匹配的原子。');
            result = {...data,frame:current,kind,min,max,valid,reference:options.reference,ordinal:ordinal(),draft:isDraft?.()};
            if (lock.checked) {
                if (colorMin.value === '') colorMin.value = String(min);
                if (colorMax.value === '') colorMax.value = String(max);
            }
            progress.textContent=kind==='displacement' ? '位移以第 '+(options.reference+1)+' 帧为参考。' :
                data.provenance ? '来源 '+data.provenance : '';
            // A completed calculation is not a request to select atoms.
            // Only an adopted, still-active rule can replace live picks.
            if (rule) select(true); else changed();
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
    function refreshRule(label=null,before) {
        if (!rule) return;
        if (property.value === 'none' || validResult(frame())) select(true,label,before);
        else {
            working=undefined;
            replaceSelection([],label,before);
            changed();scheduleProperty();
        }
    }
    function invalidateProperty() {
        serial++; result = attemptedFrame = undefined;
        progress.textContent='';cancelled=false;
        if (busy && !stop.disabled && cancel) {
            stop.disabled=true;
            void cancel().catch(()=>{});
        }
    }
    function resetProperty(clearScale = true) {
        invalidateProperty();
        if (clearScale) colorMin.value = colorMax.value = '';
        update(); changed(); scheduleProperty();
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
        if (domain && drag?.pointer === event.pointerId) { drag.end = draggedValue(event); repaint(); }
    });
    plot.addEventListener('pointercancel',()=>{drag = null; repaint();});
    plot.addEventListener('pointerup',event => {
        if (drag?.pointer !== event.pointerId || !domain) {drag=null;return;}
        const values = [drag.start,draggedValue(event)].sort((a,b)=>a-b);
        drag = null; lower.value = String(values[0]); upper.value = String(values[1]); select();
    });
    function pauseRule() {
        if (!rule) return;
        rule=working=appliedCriteria=undefined;
        syncPicks();
    }
    for (const control of [elements,onlyLayer,lower,upper]) {
        control.addEventListener('input',pauseRule);
        control.addEventListener('change',pauseRule);
    }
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
    for (const control of [property,refFrame,coordinates,order,cutoff,neighbor,component,outcarPath]) {
        const reset=()=>{pauseRule();resetProperty(control===property);};
        // Text and number inputs may retain focus while the user inspects the
        // plot. Invalidate on edit, not a second time on the following blur.
        let edited;
        if (control.type==='text'||control.type==='number') control.addEventListener('input',()=>{
            edited=control.value;reset();
        });
        control.addEventListener('change',()=>{
            if (edited!==control.value) reset();
            edited=undefined;
        });
    }
    panel.addEventListener('toggle',repaint);
    const observe = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(repaint) : null;
    observe?.observe(plot);
    function update() {
        const current = frame();
        const frameChanged = current !== displayed;
        if (frameChanged) {
            displayed = current;drag=null;
            invalidateProperty();
            if (rule) refreshRule();
            else {
                if (working && current) replaceSelection([...match(current,working)],null);
                syncPicks();
            }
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
        const nextResult=validResult(current) && (result.kind==='displacement' || result.kind==='coordination') ? result : undefined;
        resultBar.classList.toggle('swb-displacement-result',property.value!=='coordination');
        resultBar.classList.toggle('swb-coordination-result',property.value==='coordination');
        if (shown!==nextResult) {
            shown=nextResult;
            resultBar.hidden=!shown;
            download.disabled=!shown || exporting;
            receipt.textContent='';
            describeProperty();
        }
        apply.disabled = !current || property.value !== 'none' && !validResult(current);
        lock.disabled = property.value === 'none';
    }
    function restoreColors(savedColors) {
        overrides=Array.isArray(savedColors) ? savedColors.filter(record=>['atom','group'].includes(record?.kind) &&
            validColor(record.color) && Array.isArray(record.items)).slice(-80) : [];
        visualCache=undefined;
    }
    let trackedGroup;
    function tracked(brief=false) {
        const current=frame();
        if (!original() || !current) return;
        const selected=live();
        // The path form needs a stable result identity, not a fresh array on
        // every repaint. Never build a large, unusable group for its preflight.
        if (brief && selected.size>128) return {count:selected.size};
        if (trackedGroup?.items.length===selected.size && trackedGroup.explicit===Boolean(current.explicitIds) &&
            trackedGroup.items.every(item=>selected.has(item.index) && current.atoms[item.index]?.element===item.element &&
                (!trackedGroup.explicit || String(current.atoms[item.index].id)===item.id))) return trackedGroup;
        trackedGroup=snapshot(current,selected);
        return trackedGroup;
    }
    syncChoices();
    trace.disabled = true;
    return {panel,colorPanel,legend,pickedInfo,update,settingsFields,syncPicks,manualSelectionChanged,
        showProperty(kind) {
            if (kind!=='displacement' && kind!=='coordination') return false;
            // Opening a catalog shortcut must not cancel a running job, replace
            // an active rule or start a frame read through a locked scale.
            if (property.value!==kind) {
                if (busy || rule || lock.checked || property.value!=='none') return false;
                property.value=kind;
                updateControls(frame());refreshSelectionVisuals();
            }
            const field=kind==='coordination' ? cutoff : refFrame;
            field.focus({preventScroll:true});
            field.scrollIntoView({block:'nearest'});
            return true;
        },
        captureColors:()=>overrides,captureSelection,
        restoreSelection(state) {
            working=state.working;rule=state.rule;appliedCriteria=state.appliedCriteria;
            const criteria=rule?.fields ?? appliedCriteria;
            if (criteria) {
                const propertyInputs=['property','refFrame','coordinates','order','cutoff','neighbor','component','outcarPath'];
                if (propertyInputs.some(key=>fieldValue(filterFields[key])!==criteria[key])) {
                    invalidateProperty();
                }
                for (const [key,node] of Object.entries(filterFields)) setField(node,criteria[key]);
            }
            if (rule && !working && !busy) attemptedFrame=undefined;
            updateControls(frame());refreshSelectionVisuals();scheduleProperty();
            if (rule && !working && (property.value==='none' || validResult(frame()))) {
                const pendingRule=rule;
                timer=win.setTimeout(()=>{
                    if (!disposed && rule===pendingRule && !working) select(true);
                },0);
            }
        },
        projectGroups() {
            const current=frame();
            if (!current) return [];
            return records().filter(row=>!row.rule && row.items?.length && (!row.fingerprint || row.fingerprint===fingerprint))
                .map(row=>{
                    const sameFrame=!original() && ordinal()===row.ordinal;
                    const indices=[...(sameFrame ? matchSelection(current.atoms,row.items,true) : match(current,row))];
                    return {name:row.name,indices,missing:row.items.length-indices.length};
                });
        },
        restoreColors,
        restore(savedColors) {
            restoreColors(savedColors);
            rule=working=appliedCriteria=undefined;resetProperty(false);
        },
        sourceChanged() { resetProperty(); refreshRule(); },
        visual(current) {
            if (!current) return {};
            if (visualCache?.current!==current) {
                const customColors=new Map();
                for (const kind of ['group','atom']) for (const record of overrides) if (record.kind===kind)
                    for (const index of match(current,record)) customColors.set(index,record.color);
                visualCache={current,customColors};
            }
            const matched=live(), filtered=isolate.checked && (working || matched.size);
            const reading = validResult(current) && result;
            const i=picked(),atom=current.atoms[i],custom=visualCache.customColors;
            colorGroup.disabled=!matched.size;
            clearGroup.disabled=!custom.size || ![...custom.keys()].some(index=>matched.has(index));
            clearColors.disabled=!overrides.length;
            colorStatus.textContent=custom.size ? '当前帧 '+custom.size+' 个原子有自定义着色。' :
                matched.size ? '' : '先选择要着色的原子。';
            pickedInfo.textContent=atom && (working || matched.size || reading || custom.has(i)) ? atom.element+' · ID '+atom.id+
                (reading && Number.isFinite(reading.values[i]) ? ' · '+metricNames[reading.kind]+' '+
                    readable(reading.values[i])+' '+reading.units : '')+
                (working || matched.size ? matched.has(i) ? ' · 已入选' : ' · 未入选' : '')+
                (custom.has(i) ? ' · 自定义颜色 '+custom.get(i) : '') : '';
            const properties = color.checked && reading;
            const bounds = properties && scale();
            return {highlight:new Set(),visible:filtered ? matched : undefined,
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
        dispose(){disposed = true; serial++; win.clearTimeout(timer); observe?.disconnect();
            win.removeEventListener('rdt-language-change',describeProperty);}};
}
