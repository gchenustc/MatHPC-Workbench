import {isAngstrom} from './visual/bonds.mjs';
import {openLogStudy} from './log-study.mjs';
import {rowPoint,matchesPoint} from './case-ledger.mjs';
import {actionIcon,plotWidthControl} from './analysis-ui.mjs';
import {showReview} from './result-review.mjs';
import {figureStudioButton} from './analysis-figure.mjs';
import {tabularCurve} from './plot-data.mjs';
import * as thermo from './lammps-thermo.mjs';
import {thermoEnvelope} from './lammps-rows.mjs';
import {paintOutcarPlot, plotColors} from './vasp-output-plot.mjs';
import {lammpsDumpRunKey} from './lammps-session.mjs';
import {observeCanvasResize} from './canvas-resize.mjs';

const unitStyles = ['lj', 'real', 'metal', 'si', 'cgs', 'electron', 'micro', 'nano'];
const matchLabels = {
    'no-step': ['所选记录没有可靠步号。', 'This record has no verified step.'],
    'no-frame': ['此步没有完整的结构帧。', 'No complete frame exists at this step.'],
    'ambiguous-step': ['轨迹中存在重复步号，无法唯一匹配。', 'More than one frame has this step.'],
    'time-conflict': ['步号相同，日志时间与轨迹时间不一致。', 'The step agrees but the simulation times differ.'],
    'units-conflict': ['日志与轨迹的单位制冲突。', 'The log and trajectory use conflicting unit styles.'],
    'unknown-time-units': ['时间单位未确定，无法核对时间。', 'The time units are unknown.'],
    'choose-segment': ['请选择对应的轨迹段。', 'Select the corresponding trajectory segment.']
};

export function mountLammpsAnalysis(root, options) {
    const {text, sourceName = '', incompleteTail = false, onChooseStructure, onOpenFrame, onSaveDat, onClose,onRefreshLog,onStateChange} = options;
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    const english = () => (win.rdtLocale?.language || options.language || doc.documentElement.lang || '').startsWith('en');
    const tr = (zh, en) => english() ? en : zh;
    const node = (tag, className, label) => {
        const element = doc.createElement(tag);
        if (className) element.className = className;
        if (label !== undefined) element.textContent = label;
        return element;
    };
    const role = (element, name) => { element.dataset.la = name; return element; };
    const button = (label, name, handler) => {
        const element = role(node('button', '', label), name);
        element.type = 'button';
        element.onclick = handler;
        return actionIcon(element,name);
    };
    function select(name, entries, value, handler) {
        const element = role(node('select'), name);
        for (const [key, label] of entries) {
            const item = node('option', '', label);
            item.value = String(key);
            element.append(item);
        }
        element.value = String(value);
        if (handler) element.onchange = () => handler(element.value);
        return element;
    }
    function field(name, control) {
        const label = node('label', 'la-field');
        label.append(node('span', '', name), control);
        return label;
    }
    const page = node('section', 'lammps-analysis');
    page.dataset.rdtVerbatim = '';
    root.replaceChildren(page);
    let lines=text?.split(/\r\n|\n|\r/),readSource=options.readSource,sourceRequest;
    let report=options.report, failure;
    try {
        if (!report) report = thermo.parseLammpsThermo(text, {sourceName, incompleteTail});
    } catch (error) {
        failure = error.message;
    }
    let segmentIndex = 0, segment, selected = 0, x = 'index', y = 0, exportMode = 'curve';
    let source = null, segments = [], trajectoryId = null;
    let trajectoryUnits = '', reading, opening = false, saving = false, disposed = false;
    let mdStudy;
    let generation = 0, match = null, matchError = '', pendingMatch = false;
    let controls = {}, plot = null, stopCanvasResize, envelope;
    let status = '';
    const mappings = new Map(options.state?.mappings || []);
    const associations = new Map(options.state?.associations || []);
    const selections = new Map(options.state?.selections || []);
    let rawReport=report;
    report=thermo.mappedLammpsThermoReport(rawReport,mappings);
    const original = () => segment.mappingSource ?? segment;
    const key = () => segment && thermo.lammpsThermoRunKey(segment);
    const mappingKey = () => thermo.lammpsThermoRunKey(original());
    function savedRunIndex(runKey) {
        const found=report.segments.findIndex(item=>thermo.lammpsThermoRunKey(item)===runKey);
        if (found>=0 || !runKey) return found;
        // Appending the first restart may split the previously selected table.
        const saved=selections.get(runKey);
        if (!saved) return -1;
        const index=report.segments.findIndex(item=>item.splitByMapping && saved.line>=item.startLine &&
            saved.line<=item.endLine && thermo.lammpsThermoRunKey(item.mappingSource)===runKey);
        if (index>=0) selections.set(thermo.lammpsThermoRunKey(report.segments[index]),saved);
        return index;
    }
    function persist() {
        if (segment) selections.set(key(),{line:segment.rows[selected]?.line,x,y});
        onStateChange?.({run:key(),mappings:[...mappings].slice(-128),associations:[...associations].slice(-128),selections:[...selections].slice(-128)});
    }
    const hasKey = (key) => segment.columns.some(col => col.key === key);
    const colLabel = col => col.unit ? col.name + ' (' + col.unit + ')' : col.name;
    const stepKind = () => segment.kind === 'minimize' ? tr('迭代步', 'Iteration') : tr('步号', 'Step');
    const timeUnit = () => segment.columns.find(col => col.key === 'time')?.unit;
    const axisLabel = () => x === 'index' ? tr('记录序号', 'Record') : x === 'step' ? stepKind()
        : tr('模拟时间', 'Simulation time') + ' (' + (timeUnit() || tr('单位未知','unknown unit')) + ')';
    const rowX = (row,i) => x === 'index' ? row.index ?? i + 1 : row[x];

    function switchSegment(index,restore=true) {
        if (reading?.kind==='structure') reading.controller.abort();
        segmentIndex = index;
        segment = report.segments[index];
        const saved=selections.get(key());
        selected = saved?.line ? Math.max(0,segment.rows.findIndex(row=>row.line===saved.line)) : 0;
        x = saved?.x==='index' || hasKey(saved?.x) && !(saved.x==='time' && segment.kind==='minimize') ? saved.x
            : hasKey('time') && segment.kind !== 'minimize' ? 'time' : hasKey('step') ? 'step' : 'index';
        y = Number.isInteger(saved?.y) && segment.columns[saved.y] ? saved.y : segment.columns.findIndex(col => col.key === 'temp');
        if (y < 0) y = Math.max(0, segment.columns.findIndex(col => !['step', 'time'].includes(col.key)));
        selectSavedRun();
        status = '';
        render();
        persist();
        return restore ? restoreAssociation() : refreshMatch();
    }
    function selectSavedRun() {
        const association=associations.get(key());
        trajectoryId=association?.path===source?.path && association?.format===source?.format ?
            segments.find(run=>lammpsDumpRunKey(run)===association.dumpRun)?.id ?? null : null;
        trajectoryUnits=trajectoryId===null ? '' : association.trajectoryUnits || '';
    }
    async function restoreAssociation() {
        const association=associations.get(key());
        if (association && (source?.path!==association.path || source.format!==association.format)) {
            await choose(association);
        } else await refreshMatch();
    }
    function render() {
        if (disposed) return;
        sourceRequest?.abort();
        stopCanvasResize?.();
        stopCanvasResize=undefined;
        page.replaceChildren();
        controls = {};
        const header = node('header', 'la-header');
        const name = node('div');
        name.append(node('h2', '', tr('LAMMPS 计算分析', 'LAMMPS analysis')), node('div', 'la-path', sourceName));
        header.append(name);
        const actions=node('div','la-header-actions');
        const review=button(tr('结果可信度检查','Result checks'),'review',()=>{
            const frameStatus=match && (match.status==='matched' ? tr('所选记录已匹配结构帧。','Selected record matched to a frame.') :
                matchLabels[match.status]?.[english() ? 1 : 0]);
            showReview(page,'LAMMPS',{...thermo.lammpsReviewEvidence(report,segmentIndex),frameStatus,
                frameProblem:match && match.status!=='matched',reading:Boolean(reading)});
        });
        review.className='review-results';
        if (report) actions.append(review);
        if (onRefreshLog) {
            const refresh=button(tr('刷新日志','Refresh log'),'refresh-log',()=>refreshLog(false));
            const reread=button(tr('完整重读','Full reread'),'reread-log',()=>refreshLog(true));
            refresh.title=tr('校验旧内容，只解析追加的完整行。','Verify the previous content and parse appended complete lines.');
            reread.title=tr('从文件开头重建索引。','Rebuild the index from the beginning.');
            refresh.disabled=reread.disabled=Boolean(reading) || opening;
            actions.append(refresh,reread);
        }
        if (onClose) actions.append(button(tr('关闭', 'Close'), 'close', onClose));
        header.append(actions);
        page.append(header);
        if (reading) {
            const activity=node('div','la-read-status');
            controls.progressText=node('span','la-note');
            controls.progress=node('progress');
            activity.append(controls.progressText,controls.progress,button(tr('取消读取','Cancel read'),'cancel-read',()=>reading?.controller.abort()));
            page.append(activity);
            showProgress();
        }
        if (!segment) {
            page.append(node('p', 'la-note', failure || tr('没有找到完整的 LAMMPS 热力学记录。请打开包含热力学输出的日志或屏幕输出文件。', 'No complete LAMMPS thermodynamic records were found. Open a log or screen output containing thermo records.')));
            controls.status=role(node('p','la-note',status),'notice');
            page.append(controls.status);
            appendDiagnostics();
            return;
        }
        const summary = node('div', 'la-run');
        const label = item => {
            const kind = item.kind === 'md' ? 'MD' : item.kind === 'minimize' ? tr('最小化', 'Minimization') : tr('类型未知', 'Unclassified');
            return tr('段 ', 'Segment ') + item.id + ' · ' + kind + ' · ' + item.rows.length + tr(' 条记录', ' records');
        };
        summary.append(field(tr('运行段', 'Run segment'), select('segment', report.segments.map((item, i) => [i,label(item)]), segmentIndex, v => switchSegment(Number(v)))));
        const norm = segment.normalization === 'per-atom' ? tr('广延量按原子归一', 'Extensive values per atom')
            : segment.normalization === 'total' ? tr('广延量为总量', 'Extensive values as totals') : tr('归一方式未知', 'Normalization unknown');
        const first=segment.rows[0],last=segment.rows.at(-1);
        const steps=Number.isSafeInteger(first.step) && Number.isSafeInteger(last.step) ? tr('步号 ', 'Steps ')+first.step+'–'+last.step : '';
        const times=Number.isFinite(first.time) && Number.isFinite(last.time) ? tr('时间 ', 'Time ')+first.time+'–'+last.time+' '+(timeUnit() || '') : '';
        summary.append(node('p', 'la-meta', [segment.style.toUpperCase(), segment.units || tr('单位制未知', 'Unit style unknown'),
            norm+(segment.normalizationSource==='default' ? tr('（默认）',' (default)') : ''),steps,times,
            tr('原文行 ', 'Lines ') + segment.startLine + '–' + segment.endLine, segment.complete ? '' : tr('未见段结束', 'End marker absent')].filter(Boolean).join(' · ')));
        page.append(summary);
        const body = node('div', 'la-body');
        const left = node('div', 'la-column');
        const right = node('aside', 'la-column');
        body.append(left, right);
        page.append(body);

        const chart = node('section', 'la-card');
        const axes = node('div', 'la-axes');
        const xChoices = [['index', tr('记录序号', 'Record')]];
        if (hasKey('step')) xChoices.push(['step',stepKind()]);
        if (hasKey('time') && segment.kind !== 'minimize') xChoices.push(['time',tr('模拟时间', 'Simulation time')]);
        axes.append(field(tr('横轴', 'X axis'), select('x-axis', xChoices, x, value => { x = value; persist();draw(); })),
            field(tr('曲线', 'Curve'), select('y-axis', segment.columns.map((c, i) => [i,colLabel(c)]), y, value => { y = Number(value);persist();draw(); })));
        controls.canvas = role(node('canvas', 'la-plot'), 'plot');
        controls.canvas.setAttribute('aria-label', tr('所选热力学量的曲线', 'Selected thermodynamic series'));
        controls.canvas.onclick = event => {
            if (!plot) return;
            const fraction = ((event.clientX - controls.canvas.getBoundingClientRect().left) - plot.left) / plot.w;
            const target = plot.xmin + fraction * (plot.xmax - plot.xmin);
            let best = -1, distance = Infinity;
            for (const [i, row] of segment.rows.entries()) {
                const px = rowX(row, i);
                if (!Number.isFinite(px) || !Number.isFinite(row.values[y])) continue;
                const d = Math.abs(px - target);
                if (d < distance) { distance = d; best = i; }
            }
            if (best >= 0) selectRow(best);
        };
        plotWidthControl(body,axes,tr);
        chart.append(axes, controls.canvas);
        left.append(chart, recordCard());
        if(controls.caseLink)chart.append(controls.caseLink.bar);
        if (segment.summary?.length) {
            const detail = node('details', 'la-card');
            detail.append(node('summary', '', tr('最小化结果', 'Minimization summary')));
            const list = node('dl','la-values');
            for (const stat of segment.summary) {
                const item = node('div');
                item.append(node('dt','',stat.name),node('dd','',stat.value));
                list.append(item);
            }
            detail.append(list);
            left.append(detail);
        }

        const data = node('section', 'la-card');
        data.append(node('h3', '', tr('结构工作台', 'Structure workbench')));
        controls.structure = role(node('div', 'la-structure'), 'structure');
        data.append(controls.structure);
        right.append(data, exportCard(), metadataCard());
        appendDiagnostics();
        controls.status = role(node('div', 'la-message', status), 'notice');
        controls.status.setAttribute('role', 'status');
        page.append(controls.status);
        updateRecord();
        renderStructure();
        stopCanvasResize=observeCanvasResize([controls.canvas],draw);
        draw();
    }
    function recordCard() {
        const container = node('section', 'la-card');
        const nav = node('div', 'la-nav');
        controls.prev = button('‹', 'previous', () => selectRow(selected - 1));
        controls.next = button('›', 'next', () => selectRow(selected + 1));
        controls.prev.setAttribute('aria-label', tr('上一条记录', 'Previous record'));
        controls.next.setAttribute('aria-label', tr('下一条记录', 'Next record'));
        controls.record = role(node('input'), 'record');
        controls.record.type = 'number';
        controls.record.min = '1';
        controls.record.max = String(segment.rows.length);
        const applyRecord = () => {
            const index = controls.record.valueAsNumber - 1;
            if (Number.isInteger(index) && index >= 0 && index < segment.rows.length) selectRow(index);
            else controls.record.value = String(selected + 1);
        };
        controls.record.onchange = applyRecord;
        controls.record.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); applyRecord(); } };
        nav.append(node('h3', '', tr('所选记录', 'Selected record')), controls.prev, field(tr('序号','Record'), controls.record), node('span', '', '/ ' + segment.rows.length), controls.next);
        controls.values = node('dl', 'la-values');
        controls.sourceLabel = node('summary');
        controls.raw = role(node('pre', 'la-source'), 'source-lines');
        const detail = controls.detail = node('details', 'la-raw-details');
        detail.ontoggle=()=>{if (detail===controls.detail) updateSource();};
        detail.append(controls.sourceLabel, controls.raw);
        container.append(nav, controls.values, detail);
        controls.caseLink=options.caseLink?.controls(doc,()=>rowPoint('LAMMPS',segmentIndex+1,selected,segment?.rows[selected],
            {...options.caseVersion?.(),columns:segment?.columns}));
        return container;
    }
    function updateRecord() {
        controls.caseLink?.reset();
        const row = segment.rows[selected];
        if (!row) return;
        controls.record.value = String(selected + 1);
        controls.prev.disabled = selected === 0;
        controls.next.disabled = selected === segment.rows.length - 1;
        controls.values.replaceChildren();
        for (const [i, col] of segment.columns.entries()) {
            const item = node('div');
            item.append(node('dt', '', colLabel(col)), node('dd', '', row.values[i] ?? '—'));
            controls.values.append(item);
        }
        updateSource();
    }
    function updateSource() {
        sourceRequest?.abort();
        const row=segment.rows[selected];
        const firstLine = row.line;
        const end = row.endLine ?? (segment.style === 'multi' ? Math.min(segment.rows[selected+1]?.line - 1 || segment.endLine, segment.endLine) : firstLine);
        controls.sourceLabel.textContent = tr('查看原文 · 第 ', 'View source · Line ') + firstLine;
        const last=Math.min(end,firstLine+24);
        const display=data=>data.map((line,i)=>(firstLine+i)+'  '+line).join('\n');
        if (lines) {controls.raw.textContent=display(lines.slice(firstLine-1,last));return;}
        if (!controls.detail.open || !readSource) return;
        sourceRequest=new AbortController();
        const {signal}=sourceRequest,raw=controls.raw;
        raw.textContent=tr('正在读取原文…','Reading source…');
        readSource(firstLine,last,signal).then(data=>{
            if (!signal.aborted) raw.textContent=display(data);
        }).catch(error=>{
            if (!signal.aborted) raw.textContent=win.rdtLocale?.text(error.message) ?? error.message;
        });
    }
    function draw() {
        if (!controls.canvas || disposed) return;
        const width=controls.canvas.clientWidth;
        if (!width || !segment) return;
        if (envelope?.source!==segment.rows || envelope.x!==x || envelope.y!==y || envelope.width!==width)
            envelope={source:segment.rows,x,y,width,rows:thermoEnvelope(segment.rows,x,y,width)};
        plot = paintOutcarPlot(controls.canvas, {
            rows: envelope.rows, axis: {label: axisLabel(), value: rowX},
            curves: [{unit: segment.columns[y].unit || '', color: plotColors[0], value: row => row.values[y]}],
            active: rowX(segment.rows[selected], selected),
            breakBefore: (row, prev) => row.breakBefore || (x !== 'index' && row[x] < prev[x])
        });
    }
    function selectRow(index) {
        if (index < 0 || index >= segment.rows.length) return;
        selected = index;
        persist();
        updateRecord();
        draw();
        return refreshMatch();
    }
    function exportCard() {
        const box = node('section', 'la-card');
        box.append(node('h3', '', tr('导出数据', 'Export data')));
        const mode = select('export-mode', [['curve', tr('当前曲线和横轴', 'Plotted columns')], ['all', tr('此段全部列', 'All columns in segment')]], exportMode,
            value => { exportMode = value; });
        const save = button(tr('导出 .dat', 'Export .dat'), 'export', async () => {
            if (saving) return;
            saving = true;
            save.disabled = true;
            try {
                const xCol = segment.columns.findIndex(col => col.key === x);
                const cols = exportMode === 'all' ? undefined : [...new Set([xCol,y].filter(i => i >= 0))];
                const mapping = mappings.get(mappingKey());
                const notes = mapping ? Object.entries(mapping).filter(([key,val]) => key === 'units' ? Boolean(val) : val >= 0)
                    .map(([key,val]) => '# User mapping: ' + key + ' = ' + (key === 'units' ? val : segment.columns[val].name) + '\n').join('') : '';
                const data = notes + thermo.exportLammpsDat(segment, cols, {sourceName});
                const file = sourceName.split(/[\\/]/).at(-1) || 'lammps';
                const result = await onSaveDat(file + '-segment-' + segment.id + '.dat', data);
                if (result !== false && !result?.cancelled) notice(tr('已导出所选运行段。','Selected segment exported.'));
            } catch (err) { notice(err.message); }
            finally { saving = false; if (controls.save) controls.save.disabled = !onSaveDat; }
        });
        controls.save = save;
        save.disabled = saving || !onSaveDat;
        const studio=figureStudioButton(doc,()=>{
            const column=segment.columns[y];
            const run=segment,trajectory=source,id=trajectoryId,units=trajectoryUnits;
            const boardFrame=trajectory&&id!==null&&trajectory.format!=='lammps-data'?async(ci,i,signal)=>{
                const row=run.rows[i];
                if(ci!==0||!row||trajectory!==source||disposed||signal.aborted||!Number.isSafeInteger(row.step)||
                    run.rows.some((r,k)=>k!==i&&r.step===row.step))return;
                const match=await trajectory.matchLammpsRecord(id,{step:row.step,time:row.time,units:run.units,
                    timeTolerance:row.timeTolerance,trajectoryUnits:units});
                if(match.status!=='matched'||trajectory!==source||signal.aborted)return;
                const frame=await trajectory.frame(match.index);
                if(!disposed&&trajectory===source&&!signal.aborted&&frame?.step===row.step)
                    return {frame,angstrom:isAngstrom(frame),label:'LAMMPS · '+row.step};
            }:undefined;
            return {boardFrame,title:'LAMMPS · '+column.name,kind:'lammps-'+segment.id,xLabel:axisLabel(),yLabel:colLabel(column),
                curves:[tabularCurve(segment.rows,rowX,row=>row.values[y],{label:column.name,color:plotColors[0]})]};
        },options.onSaveChart);
        const equil=button(tr('MD 平衡性检查','MD equilibration checks'),'equilibration',()=>{
            const current=segment;
            mdStudy=openLogStudy(doc,{engine:'LAMMPS',path:sourceName,segment:current.id,run:current,rows:current.rows,
                column:y,note:notice,unverified:current.kind!=='md',saveChart:options.onSaveChart,
                save:onSaveDat && ((k,text)=>onSaveDat('lammps-'+current.id+'-'+k+'.dat',text)),
                locate:i=>{if(current===segment && !disposed)selectRow(i);}});
        });
        equil.dataset.mdLog='lammps';
        equil.hidden=segment.kind==='minimize';equil.disabled=segment.rows.length<3;
        box.append(field(tr('列范围','Columns'), mode), save,studio,equil);
        return box;
    }
    function metadataCard() {
        const card = role(node('details', 'la-card la-mapping'), 'metadata');
        card.append(node('summary', '', tr('列含义与单位', 'Column roles and units')));
        const src = original();
        const prior = mappings.get(mappingKey());
        if (segment.splitByMapping) card.append(node('p','la-note',tr(
            '步号重复、回退或时间倒退，已分段。此表头下各段共用列设置，请分别关联轨迹段。',
            'Repeated or decreasing steps or a decrease in time split this table. Runs share column settings. Link each trajectory segment separately.')));
        if (src.rawHeader) card.append(node('pre','la-source',src.rawHeader));
        const roleChoices = [[-1, tr('未指定', 'Unassigned')], ...src.columns.map((c,i) => [i,c.name])];
        const fields = {};
        for (const [key,title] of [['step',stepKind()], ['time',tr('模拟时间','Simulation time')]]) {
            const found = src.columns.findIndex(col => col.key === key);
            const chooser = select('map-' + key, roleChoices, found >= 0 ? found : prior?.[key] ?? -1);
            chooser.disabled = found >= 0;
            fields[key] = chooser;
            card.append(field(title, chooser));
        }
        const units = select('map-units', [['',tr('未知', 'Unknown')], ...[...new Set([...unitStyles,...(src.units ? [src.units] : [])])].map(u => [u,u])], src.units || prior?.units || '');
        units.disabled = Boolean(src.units);
        card.append(field(tr('单位制', 'Unit style'), units));
        const apply = button(segment.splitByMapping ? tr('应用到此表头各段','Apply to runs under this header') :
            tr('应用到此段', 'Apply to this segment'), 'apply-metadata', () => {
            const step = Number(fields.step.value), time = Number(fields.time.value);
            if (step >= 0 && step === time) return notice(tr('步号与时间需要不同的列。','Choose distinct step and time columns.'));
            if (!fields.step.disabled && step >= 0 && !src.rows.every(row => Number.isSafeInteger(row.values[step]) && row.values[step] >= 0)) {
                return notice(tr('步号列必须包含有效的非负整数。', 'The step column must contain valid nonnegative integers.'));
            }
            if (!fields.time.disabled && time >= 0 && !src.rows.every(row => Number.isFinite(row.values[time]))) {
                return notice(tr('所选时间列存在缺失值。', 'The selected time column has missing values.'));
            }
            const mapping = {step: fields.step.disabled ? -1 : step, time: fields.time.disabled ? -1 : time, units: units.disabled ? '' : units.value};
            const line=segment.rows[selected].line, origin=mappingKey();
            if (mapping.step >= 0 || mapping.time >= 0 || mapping.units) mappings.set(origin,mapping);
            else mappings.delete(origin);
            const next=thermo.mappedLammpsThermoReport(rawReport,mappings);
            const index=next.segments.findIndex(item=>line>=item.startLine && line<=item.endLine);
            const target=next.segments[index];
            if ((segment.splitByMapping || target.splitByMapping) &&
                (prior?.step!==mapping.step || prior?.time!==mapping.time)) {
                for (const item of report.segments) if (item.mappingSource===src || item===segment)
                    associations.delete(thermo.lammpsThermoRunKey(item));
                associations.delete(origin);
            }
            report=next;
            selections.set(thermo.lammpsThermoRunKey(target),{line,x,y});
            void switchSegment(index,false);
            notice(target.splitByMapping ? tr('已按映射后的步号或时间分段，请分别核对轨迹段。',
                'Split by the mapped step or time. Check each trajectory segment separately.') :
                tr('此段的列设置已更新。', 'Column settings updated for this segment.'));
        });
        apply.disabled = fields.step.disabled && fields.time.disabled && units.disabled;
        card.append(apply);
        return card;
    }
    function appendDiagnostics() {
        const list = report?.diagnostics || [];
        if (!list.length) return;
        const detail = node('details', 'la-card la-diagnostics');
        detail.append(node('summary', '', tr('读取提示', 'Read diagnostics') + ' (' + list.length + ')'));
        for (const item of list.slice(0, 120)) detail.append(node('p', '', item.line + ' · ' +
            (item.mappedRestart ? tr('映射后步号重复、回退或时间倒退，已另开运行段。',item.message) : item.message)));
        if (list.length > 120) detail.append(node('p', '', tr('已显示前 120 条。','Showing the first 120 entries.')));
        page.append(detail);
    }
    function notice(message) {
        status = message;
        if (!disposed && controls.status) controls.status.textContent = message;
    }
    async function refreshMatch() {
        const token = ++generation;
        match = null;
        matchError = '';
        pendingMatch = Boolean(source && source.format !== 'lammps-data' && trajectoryId !== null);
        renderStructure();
        if (!pendingMatch) return;
        const row = segment.rows[selected];
        try {
            const repeated=Number.isSafeInteger(row.step) && segment.rows.some((item,i)=>i!==selected && item.step===row.step);
            const result = repeated ? {status:'ambiguous-step'} : await source.matchLammpsRecord(trajectoryId,{step:row.step,time:row.time,units:segment.units,
                timeTolerance:row.timeTolerance,trajectoryUnits});
            if (disposed || token !== generation) return;
            match = result;
        } catch (err) { if (token === generation) matchError = err.message; }
        if (!disposed && token === generation) { pendingMatch = false; renderStructure(); }
    }
    async function closeSource(value) {
        try { await value?.close?.(); } catch (error) { if (!disposed) notice(error.message); }
    }
    function showProgress() {
        if (!reading || !controls.progress) return;
        const {kind,loaded,total}=reading;
        controls.progressText.textContent=(kind==='log' ? tr('正在读取日志…','Reading log…') : tr('正在索引结构…','Indexing structure…'))+
            (total>0 ? ' '+Math.round(100*loaded/total)+'%' : '');
        if (total>0) {controls.progress.max=total;controls.progress.value=loaded;}
        else controls.progress.removeAttribute('value');
    }
    function startRead(kind) {
        reading?.controller.abort();
        const job={kind,controller:new AbortController(),loaded:0,total:0};
        reading=job;
        render();
        return {job,signal:job.controller.signal,progress:(loaded,total)=>{
            job.loaded=loaded;job.total=total;
            if (reading===job) showProgress();
        }};
    }
    function endRead(job) {
        if (reading===job) {reading=null;render();}
    }
    async function refreshLog(force) {
        if (disposed || reading || opening || !onRefreshLog) return;
        const {job,signal,progress}=startRead('log');
        try {
            const next=await onRefreshLog({signal,progress,force});
            signal.throwIfAborted();
            if (disposed || !next) return;
            const prior=key();
            const replaced=next.mode==='replace';
            if (replaced) {
                mappings.clear();
                selections.clear();
                associations.clear();
            }
            rawReport=next.report;
            report=thermo.mappedLammpsThermoReport(rawReport,mappings);
            lines=next.text?.split(/\r\n|\n|\r/);
            readSource=next.readSource;
            const index=replaced ? -1 : savedRunIndex(prior);
            if (replaced) {
                await closeSource(source);
                source=null;segments=[];trajectoryId=null;
            }
            reading=null;
            if (report.segments.length) await switchSegment(Math.max(0,index));
            else {segment=undefined;segmentIndex=0;envelope=undefined;match=null;render();}
            notice(replaced ? tr('日志已重写或缩短，请重新确认列设置并关联轨迹。','The log was rewritten or shortened. Check column settings and link the trajectory again.') :
                force ? tr('已完整重读日志。','Full reread complete.') :
                next.mode==='append' ? tr('日志已刷新。已增量解析追加内容。','Log refreshed. Parsed the appended records.') :
                index>=0 || !prior ? tr('日志已刷新。','Log refreshed.') :
                tr('之前的运行段在新快照中不可用。','The previous run is unavailable in the new snapshot.'));
            persist();
        } catch (err) {
            if (reading===job) notice(signal.aborted ? tr('已取消读取。','Read canceled.') : err.message);
        } finally {endRead(job);}
    }
    function storeAssociation() {
        if (!source) return;
        const run=segments.find(item=>item.id===trajectoryId);
        associations.set(key(),{path:source.path,format:source.format,dumpRun:run && lammpsDumpRunKey(run),trajectoryUnits});
        persist();
    }
    async function choose(preferred,columns) {
        if (!onChooseStructure || reading?.kind==='log' || disposed || opening) return;
        const requestKey=key();
        const {job,signal,progress}=startRead('structure');
        let next;
        try {
            next = await onChooseStructure({preferred,columns,signal,progress});
            if (!next) return;
            const runs = next.format === 'lammps-data' ? [] : await next.getLammpsSegments();
            signal.throwIfAborted();
            if (disposed || requestKey!==key()) return;
            const previous = source;
            source = next;
            next = null;
            segments = runs;
            selectSavedRun();
            if (trajectoryId===null && runs.length===1 && report.segments.length===1 && !preferred) trajectoryId=runs[0].id;
            if (!preferred || source.format==='lammps-data' || trajectoryId!==null) storeAssociation();
            if (previous !== source) await closeSource(previous);
            await refreshMatch();
        } catch (err) {
            if (reading===job) notice(signal.aborted ? tr('已取消读取。','Read canceled.') : err.message);
        } finally { if (next && next !== source) await closeSource(next); endRead(job); }
    }
    async function open(index) {
        if (!source || opening || reading || !Number.isInteger(index)) return;
        opening = true;
        renderStructure();
        const run=segments.find(item=>item.id===trajectoryId);
        try { await onOpenFrame(source,index,run && {runKey:key(),dumpRun:lammpsDumpRunKey(run)}); }
        catch (err) { notice(err.message); }
        finally { opening = false; if (!disposed) renderStructure(); }
    }
    async function focusFrame(target) {
        if(target?.kind==='case-record'){
            let idx=target.run-1;
            if(disposed || !report?.segments?.length)return options.caseLink?.missing();
            const candidates=report.segments;
            const actual=({run,index})=>rowPoint('LAMMPS',target.run,target.index,candidates[run]?.rows[index],
                {...options.caseVersion?.(),metric:target.metric,columns:candidates[run]?.columns});
            let index=target.index;
            if(!matchesPoint(target,actual({run:idx,index}))){
                // A verified column mapping can split the viewed thermo segment.
                const hits=[];
                if(target.line!=null)for(const [run,s] of candidates.entries()){
                    const j=s.rows.findIndex(r=>r.line===target.line);
                    if(j>=0 && matchesPoint(target,actual({run,index:j})))hits.push([run,j]);
                }
                if(hits.length!==1)return options.caseLink?.missing();
                [idx,index]=hits[0];
            }
            if(disposed)return;
            await switchSegment(idx);
            if(disposed || segmentIndex!==idx)return;
            await selectRow(index);
            if(disposed || segmentIndex!==idx || selected!==index)return;
            if(target.action==='raw'){
                const detail=controls.raw.closest('details');
                detail.open=true;detail.scrollIntoView({block:'nearest'});
            }
            if(target.action==='frame'){
                if(match?.status==='matched' && source?.format==='lammps-dump')await open(match.index);
                else {
                    controls.structure?.scrollIntoView({block:'nearest'});
                    notice(tr('没有唯一匹配的轨迹帧。请关联 dump 并核对运行段、步号及单位。',
                        'No unique frame matches. Link a dump and verify the run, step and units.'));
                }
            }
            return;
        }
        if (disposed) return;
        const index=report?.segments.findIndex(item=>thermo.lammpsThermoRunKey(item)===target.runKey) ?? -1;
        if (index<0) return notice(tr('未找到此帧关联的日志段。','The log segment linked to this frame is unavailable.'));
        await switchSegment(index);
        if (disposed || key()!==target.runKey) return;
        const priorSource=source, priorRun=trajectoryId, ticket=generation;
        const candidates=segment.rows.map((row,i)=>row.step===target.step ? i : -1).filter(i=>i>=0);
        if (candidates.length===1 && priorSource?.path===target.path && priorRun!==null &&
            lammpsDumpRunKey(segments.find(run=>run.id===priorRun))===target.dumpRun) {
            const row=segment.rows[candidates[0]];
            const evidence=await priorSource.matchLammpsRecord(priorRun,{...row,units:segment.units,trajectoryUnits});
            if (!disposed && generation===ticket && priorSource===source && key()===target.runKey && trajectoryId===priorRun &&
                evidence.status==='matched' && evidence.index===target.ordinal) {
                const frame=await priorSource.frame(evidence.index);
                if (!disposed && generation===ticket && priorSource===source && key()===target.runKey && trajectoryId===priorRun &&
                    frame.time===target.time && frame.sourceUnits===target.sourceUnits) {
                    selectRow(candidates[0]);return;
                }
            }
        }
        notice(tr('此帧没有可唯一核对的日志记录。','No uniquely verified log record for this frame.'));
    }
    function renderStructure() {
        const box = controls.structure;
        if (!box || disposed) return;
        box.replaceChildren();
        const pick = button(source ? tr('更换结构文件','Change structure file') : tr('关联 dump 或 data','Link dump or data'), 'choose-structure', ()=>choose());
        pick.disabled = Boolean(reading) || opening || !onChooseStructure;
        const actions=node('div','la-header-actions');
        actions.append(pick);
        box.append(actions);
        if (!source) return;
        const refresh=button(tr('刷新轨迹','Refresh trajectory'),'refresh-dump',()=>choose(source));
        refresh.disabled=Boolean(reading) || opening;
        if (source.format==='lammps-dump') actions.append(refresh);
        box.append(node('div', 'la-path', source.name || source.path));
        if (source.format === 'lammps-data') {
            box.append(node('p', 'la-note', tr('静态 data 仅用作参考结构。', 'Static data file used as a reference structure.')));
            const ref = button(tr('打开参考结构','Open reference structure'), 'open-reference', () => open(0));
            ref.disabled = !onOpenFrame || Boolean(reading) || opening;
            box.append(ref);
            return;
        }
        if (source.indexError) box.append(node('p','la-note',tr('索引已停止，保留此前通过校验的帧。','Indexing stopped. Frames validated so far are available.')+' '+source.indexError));
        if (source.dumpColumns?.length) {
            const map=button(tr('映射 dump 列','Map dump columns'),'dump-columns',()=>choose(source,source.unmappedDumpColumns || source.dumpColumns));
            map.disabled=Boolean(reading) || opening;
            box.append(map);
        }
        const entries = [['',tr('选择对应段','Select a segment')], ...segments.map(s => [s.id, tr('段 ', 'Segment ') + (s.id + 1) + ' · ' + s.firstStep + '–' + s.lastStep + ' · ' + s.count + tr(' 帧', ' frames')])];
        const pickRun = select('structure-segment', entries, trajectoryId ?? '', value => {
            trajectoryId = value === '' ? null : Number(value); trajectoryUnits='';storeAssociation();refreshMatch();
        });
        box.append(field(tr('轨迹段','Trajectory segment'), pickRun));
        const selectedRun = segments.find(item=>item.id === trajectoryId);
        if (selectedRun && Number.isFinite(selectedRun.firstTime) && Number.isFinite(selectedRun.lastTime)) {
            box.append(node('p','la-note',tr('轨迹时间 ','Trajectory time ')+selectedRun.firstTime+'–'+selectedRun.lastTime+' '+
                (thermo.thermoColumnUnit('time',selectedRun.units || trajectoryUnits) || tr('单位未知','unknown unit'))));
        }
        if (selectedRun && !selectedRun.units) {
            const unit = select('trajectory-units', [['',tr('未知', 'Unknown')], ...unitStyles.map(item=>[item,item])],
                trajectoryUnits, value => {
                    trajectoryUnits=value;
                    storeAssociation();
                    refreshMatch();
                });
            box.append(field(tr('确认轨迹单位制','Confirm trajectory unit style'),unit));
        }
        const result = role(node('p','la-note'), 'match-status');
        result.setAttribute('aria-live','polite');
        box.append(result);
        if (matchError) result.textContent = matchError;
        else if (pendingMatch) result.textContent = tr('正在核对步号和时间…','Checking step and time…');
        else if (match?.status === 'matched') result.textContent = tr('已匹配帧 ', 'Matched frame ') + (match.index + 1) + ' · ' + stepKind() + ' ' + segment.rows[selected].step;
        else result.textContent = tr(...(matchLabels[match?.status] || matchLabels['choose-segment']));
        const go = button(tr('打开此步结构', 'Open matched frame'), 'open-frame', () => { if (match?.status === 'matched') open(match.index); });
        go.disabled = !onOpenFrame || Boolean(reading) || opening || match?.status !== 'matched';
        box.append(go);
        if (match?.status === 'no-frame' && Number.isInteger(match.nearestIndex)) {
            const near = button(tr('打开邻近步 ', 'Open nearby step ') + match.nearestStep, 'open-nearest', () => open(match.nearestIndex));
            near.disabled = !onOpenFrame || Boolean(reading) || opening;
            box.append(near);
        }
    }
    function dispose() {
        disposed = true;
        mdStudy?.close();
        sourceRequest?.abort();
        ++generation;
        reading?.controller.abort();
        stopCanvasResize?.();
        win.removeEventListener('rdt-language-change',render);
        void closeSource(source);
        source = null;
    }
    if (report?.segments?.length) {
        const initial=savedRunIndex(options.state?.run);
        void switchSegment(Math.max(0,initial),!options.initialFocus);
    }
    else render();
    win.addEventListener('rdt-language-change',render);
    if (options.stateChanged) notice(tr('无法核实上次日志内容，已跳过旧设置。请重新确认列设置并关联轨迹。',
        'The previous log content could not be verified. Check column settings and link the trajectory again.'));
    if (options.initialFocus) void focusFrame(options.initialFocus).catch(error=>notice(error.message));
    return {dispose,focusFrame};
}
