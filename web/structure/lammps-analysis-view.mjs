import {isAngstrom} from './visual/bonds.mjs';
import {openLogStudy} from './log-study.mjs';
import {rowPoint,matchesPoint} from './case-ledger.mjs';
import {actionIcon,plotWidthControl} from './analysis-ui.mjs';
import {showReview} from './result-review.mjs';
import {figureStudioButton} from './analysis-figure.mjs';
import {tabularCurve,pressurePlotTable} from './plot-data.mjs';
import {fileSaveMessage,inputSaveError} from './save-receipt.mjs';
import * as thermo from './lammps-thermo.mjs';
import {stageAuditCard,heatAuditCard} from './lammps-wb11-view.mjs';
import {exportProvenanceJSON} from './wb11-export-provenance.mjs';
import {pressureOverview,pressureAt,principalPressureAt,pressureReportTable,pressureFields,pressureLabel} from './lammps-pressure.mjs';
import {thermoLineIndex,thermoPlot,uniqueThermoStep} from './lammps-rows.mjs';
import {paintOutcarPlot, plotColors} from './vasp-output-plot.mjs';
import {lammpsDumpRunKey} from './lammps-session.mjs';
import {observeCanvasResize} from './canvas-resize.mjs';

const tensorFields = dimension => dimension===2 ? ['pxx','pyy','pxy'] : pressureFields.slice(0,6);
const pressureReasons = {
    'dimension-required': ['请选择此段的维数', 'Select the dimension for this segment'],
    'dimension-conflict': ['维数与日志冲突', 'Dimension conflicts with the log'],
    'unknown-unit': ['压力单位未知', 'Unknown pressure unit'],
    'unit-mismatch': ['压力单位不一致', 'Inconsistent pressure units'],
    'missing-column': ['缺列', 'Missing column'],
    'duplicate-column': ['重复列', 'Duplicate column'],
    'unverified-column': ['仅有别名，原列含义未确认', 'Unverified column alias'],
    'non-finite': ['缺值或非有限值', 'Missing or non-finite'],
    'out-of-range': ['记录超出范围', 'Record outside segment'],
    'overflow': ['数值溢出', 'Numeric overflow']
};
const pressureValue = (value,signed=false) => Number.isFinite(value)
    ? (signed && value>0 ? '+' : '') + String(Number(value.toPrecision(9))) : '—';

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
    const statusText = () => typeof status==='function' ? status() : status;
    const mappings = new Map(options.state?.mappings || []);
    const associations = new Map(options.state?.associations || []);
    const selections = new Map(options.state?.selections || []);
    const pressureChoices = new Map(), pressureCache = new WeakMap();
    const exportNotes=new Map();
    let rawReport=report, logStale=false;
    const logReady=()=>!disposed && !logStale && reading?.kind!=='log';
    const canSaveLog=()=>logReady() && !saving && Boolean(onSaveDat);
    const retryMessage=()=>tr('请重新读取日志。','Please read the log again.');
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
    const colLabel = col => col.unit ? col.name + ' (' + col.unit + ')' :
        col.unverifiedLabel || col.ambiguousTime ? col.name+tr('（原始列）',' (raw column)') : col.name;
    const stepKind = () => segment.kind === 'minimize' ? tr('迭代步', 'Iteration') : tr('步号', 'Step');
    const timeUnit = () => segment.columns.find(col => col.key === 'time')?.unit;
    const axisLabel = () => x === 'index' ? tr('记录序号', 'Record') : x === 'step' ? stepKind()
        : tr('模拟时间', 'Simulation time') + ' (' + (timeUnit() || tr('单位未知','unknown unit')) + ')';
    const rowX = (row,i) => x === 'index' ? row.index ?? i + 1 : row[x];

    function switchSegment(index,restore=true) {
        exportNotes.clear();
        if (reading?.kind==='structure') reading.controller.abort();
        segmentIndex = index;
        segment = report.segments[index];
        const saved=selections.get(key());
        selected = saved?.line ? Math.max(0,thermoLineIndex(segment.rows,saved.line)) : 0;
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
        review.disabled=!logReady();
        if (report) actions.append(review);
        if(options.onAudit){
            const audit=button(tr('输出核查','Output checks'),'output-checks',options.onAudit);
            audit.classList.add('rs-open-output-audit');
            actions.append(audit);
        }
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
        if (logStale) {
            const warning=role(node('p','output-check-warning',tr(
                '日志刷新失败。当前为上次读取的结果，请重新读取后再导出。',
                'Refresh failed. Showing the last snapshot. Read the log again to export.')),'pressure-stale');
            warning.setAttribute('role','alert');
            page.append(warning);
        }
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
            controls.status=role(node('p','la-note',statusText()),'notice');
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
        axes.append(field(tr('横轴', 'X axis'), select('x-axis', xChoices, x, value => { x = value; columnsChanged();persist();draw(); })),
            field(tr('曲线', 'Curve'), select('y-axis', segment.columns.map((c, i) => [i,colLabel(c)]), y, value => { y = Number(value);columnsChanged();persist();draw(); })));
        controls.canvas = role(node('canvas', 'la-plot'), 'plot');
        controls.canvas.setAttribute('aria-label', tr('所选热力学量的曲线', 'Selected thermodynamic series'));
        controls.canvas.onclick = event => {
            if (!plot || envelope?.source!==segment.rows || envelope.x!==x || envelope.y!==y) return;
            const fraction = ((event.clientX - controls.canvas.getBoundingClientRect().left) - plot.left) / plot.w;
            const target = plot.xmin + fraction * (plot.xmax - plot.xmin);
            const best=envelope.nearest(target);
            if (best >= 0) selectRow(best);
        };
        plotWidthControl(body,axes,tr);
        chart.append(axes, controls.canvas);
        left.append(chart, recordCard());
        if (!logStale) left.append(pressureCard());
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
        right.append(data, exportCard(), metadataCard(), stageAuditCard(doc,tr,rawReport), heatAuditCard(doc,tr,segment));
        appendDiagnostics();
        controls.status = role(node('div', 'la-message', statusText()), 'notice');
        controls.status.setAttribute('role', 'status');
        refreshExport('status');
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
        if (logReady()) controls.caseLink=options.caseLink?.controls(doc,()=>rowPoint('LAMMPS',segmentIndex+1,selected,segment?.rows[selected],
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
        controls.updatePressure?.();
    }
    function updateSource() {
        sourceRequest?.abort();
        const row=segment.rows[selected];
        const firstLine = row.line;
        const end = row.endLine ?? (segment.style === 'multi' ? Math.min(segment.rows[selected+1]?.line - 1 || segment.endLine, segment.endLine) : firstLine);
        controls.sourceLabel.textContent = tr('查看原文 · 第 ', 'View source · Line ') + firstLine;
        if (!logReady()) {
            controls.raw.textContent=logStale ? retryMessage() : tr('正在刷新日志…','Refreshing log…');
            return;
        }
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
            envelope={source:segment.rows,x,y,width,...thermoPlot(segment.rows,x,y,width)};
        plot = paintOutcarPlot(controls.canvas, {
            ...envelope.selection(selected), axis: {label: axisLabel(), value: rowX},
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
    function pressureCard() {
        const box = role(node('section','output-check-panel la-pressure'),'pressure');
        const run = segment, runKey = key();
        const known = run.dimension===2 || run.dimension===3;
        const heading = node('div','output-check-head');
        heading.append(node('h3','',tr('压力核对','Pressure check')));
        const selector = select('pressure-dimension',[
            ['',tr('选择维数','Select dimension')],['2','2D'],['3','3D']
        ],pressureChoices.get(runKey) ?? '',value=>{
            if (value==='2' || value==='3') pressureChoices.set(runKey,Number(value));
            else pressureChoices.delete(runKey);
            refresh();
        });
        heading.append(known ? node('span','output-check-note',tr('日志维数：','Logged dimension: ')+run.dimension+'D')
            : field(tr('此段维数（手动）','Segment dimension (manual)'),selector));
        const totals = role(node('p','output-check-note'),'pressure-counts');
        const details = node('details','la-pressure-details');
        const detailLabel = role(node('summary','',tr('列覆盖与主压力算法',
            'Columns and principal pressure method')),'pressure-details');
        const coverage = node('div','output-check-grid la-pressure-coverage');
        const counts = node('p','output-check-note');
        details.append(detailLabel,coverage,node('p','output-check-note',tr(
            '主压力是同一行对称压力张量的特征值，保留符号并按升序排列。极差 = 最大值 − 最小值。2D 需 Pxx、Pyy、Pxy；3D 还需 Pzz、Pxz、Pyz。缺失的剪切分量不补零，不要求有 Press。',
            'Principal pressures are the signed eigenvalues of one row’s symmetric pressure tensor, in ascending order. Span = largest − smallest. 2D requires Pxx, Pyy, Pxy; 3D also requires Pzz, Pxz, Pyz. Missing shear is not set to zero. Press is optional.')),counts);
        const current = role(node('div','output-check-grid la-pressure-point'),'pressure-point');
        const info = role(node('p','output-check-note'),'pressure-note');
        const reason = role(node('p','output-check-warning'),'pressure-reason');
        const actions = node('div','output-check-actions');
        const raw = button('','pressure-line',()=>toSource(selected,raw));
        const jump = button('','pressure-max',()=>{
            const peak = summary.maxAbsDiff;
            if (peak && run===segment) toSource(peak.index,jump);
        });
        const units = button(tr('补充单位制','Set unit style'),'pressure-units',()=>{
            const metadata = page.querySelector('[data-la=metadata]');
            metadata.open=true;
            metadata.querySelector('[data-la=map-units]').focus();
        });
        const save = controls.pressureSave = button(tr('另存核对表 .dat','Save check table .dat'),'pressure-export',
            ()=>savePressure(run,summary));
        save.disabled = !canSaveLog();
        const checkPlot=plotButton(false);
        actions.append(jump,units,checkPlot,save);
        const feedback = controls.pressureFeedback = role(node('p','output-check-note'),'pressure-feedback');
        feedback.setAttribute('role','status');
        const subhead = node('div','output-check-head la-principal-head');
        const validCount = role(node('p','output-check-note'),'principal-counts');
        subhead.append(node('h3','',tr('主压力','Principal pressures')),validCount);
        const values = role(node('div','output-check-metrics'),'principal-point');
        const blocked = role(node('p','output-check-warning'),'principal-reason');
        const principalActions = node('div','output-check-actions');
        const line = button('','principal-line',()=>toSource(selected,line));
        const maximum = button('','principal-max',()=>{
            const peak=summary.principal.maxSpan;
            if (peak && run===segment) toSource(peak.index,maximum);
        });
        const download = controls.principalSave = button(tr('另存主压力 .dat','Save principal pressures .dat'),
            'principal-export',()=>savePressure(run,summary,true));
        download.disabled=save.disabled;
        const principalPlot=plotButton(true);
        principalActions.append(line,maximum,principalPlot,download);
        const report = controls.principalFeedback = role(node('p','output-check-note'),'principal-feedback');
        report.setAttribute('role','status');
        const deltaNote=()=>tr('Δ 为同一行的对角均值减 Press。打印精度和压力计算设置都可能影响差值，仅凭 Δ 无法判断计算对错。',
            'Δ is the diagonal mean minus Press on the same row. Printed precision and pressure settings can affect Δ. It cannot establish whether the calculation is correct.');
        const deltaHelp=win.rdtReading?.hint(tr('Δ 仅供核对','Δ · no pass/fail verdict'),deltaNote);
        if(deltaHelp)heading.append(deltaHelp);
        box.append(heading,totals,info,current,reason,actions,feedback);
        if(!deltaHelp)box.append(node('p','output-check-note',deltaNote()));
        box.append(subhead,values,blocked,principalActions,report,details);
        let summary,openingPlot;
        function plotButton(principal){
            const title=principal?tr('主压力','Principal pressures'):tr('压力核对','Pressure check');
            const name=principal?'principal-plot':'pressure-plot';
            const target=button(tr('绘图','Plot'),name,async()=>{
                if(openingPlot||target.disabled||!summary)return;
                const snapshot=summary;
                const current=()=>target.isConnected&&logReady()&&segment===run&&pressureCache.get(run)===snapshot;
                if(!current())return;
                openingPlot=target;
                target.setAttribute('aria-busy','true');
                try{
                    const {showPlotTable}=await import('./figure-studio.mjs');
                    if(!current())return;
                    const table=await pressurePlotTable(pressureReportTable(run,snapshot,principal),async()=>{
                        await new Promise(resolve=>win.setTimeout(resolve,0));
                        return current();
                    });
                    if(table&&current()){
                        const label=title+tr(' · 运行段 ',' · Segment ')+run.id;
                        showPlotTable(doc,label,table,options.onSaveChart,target.closest('dialog')||doc.body);
                    }
                }catch(error){
                    if(current())notice(error.message==='pressureUnavailable'?
                        tr('本段没有可绘制的压力值。','No pressure values to plot in this segment.'):
                        tr('未能打开压力图。请重新读取日志。','Could not open the pressure plot. Read the log again.'));
                }finally{
                    target.removeAttribute('aria-busy');
                    openingPlot=null;
                }
            });
            target.dataset.glyph='chart';
            target.hidden=!options.onSaveChart;
            target.setAttribute('aria-label',tr('绘图 · ','Plot · ')+title);
            return target;
        }
        const reasonText = code => pressureReasons[code] ? tr(...pressureReasons[code]) : code;
        function escape(detail,target) {
            detail.onkeydown=event=>{
                if (!detail.open || event.key!=='Escape' || event.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                detail.open=false;
                target.focus();
            };
        }
        escape(details,detailLabel);
        function toSource(index,origin) {
            selectRow(index);
            escape(controls.detail,origin);
            controls.detail.open=true;
            controls.sourceLabel.focus({preventScroll:true});
            controls.sourceLabel.scrollIntoView({block:'center'});
        }
        function point() {
            const p = pressureAt(run,selected,{dimension:summary.dimension});
            const metric = (label,name,value,kind='pressure') => {
                const item = node('div','output-check-item');
                item.append(node('span','output-check-note',label),
                    role(node('span','output-check-value',pressureValue(value,name==='diff')),kind+'-'+name));
                return item;
            };
            raw.textContent=tr('原文行 ','Line ')+p.line;
            current.replaceChildren(raw,metric('Press','press',p.press),
                metric(tr('对角均值','Diagonal mean'),'mean',p.mean),metric('Δ','diff',p.diff));
            reason.hidden = !p.reason;
            reason.textContent = p.reason ? tr('此行无法对照：','Cannot compare this row: ')+reasonText(p.reason) : '';

            const axis=principalPressureAt(run,selected,{dimension:summary.dimension});
            const labels=axis.dimension===3 ? ['P₁','P₂','P₃'] : ['P₁','P₂'];
            values.replaceChildren(...labels.map((label,i)=>metric(label,'p'+(i+1),axis.values?.[i],'principal')),
                metric(tr('极差','Span'),'span',axis.span,'principal'));
            values.hidden=!summary.principal.valid;
            line.textContent=tr('当前行 ','Current line ')+axis.line;
            blocked.hidden=!axis.reason;
            blocked.textContent='';
            if (axis.reason) {
                const missing=tensorFields(axis.dimension).filter(k=>summary.components[k].reason===axis.reason ||
                    (axis.reason==='non-finite' && !summary.components[k].reason && p[k]===null));
                blocked.textContent=(summary.principal.valid ? tr('此行无法计算：','Unavailable on this row: ') :
                    tr('本段无有效主压力。当前行：','No valid principal pressures. Current row: '))+
                    reasonText(axis.reason)+(missing.length ? ' ('+missing.map(pressureLabel).join(', ')+')' : '');
            }
        }
        function refresh() {
            const dimension = known ? run.dimension : pressureChoices.get(runKey);
            // Cache immutable snapshots, never the display envelope or the sampled curve.
            const cached = pressureCache.get(run);
            summary = cached?.dimension===(dimension ?? null) && cached.total===run.rows.length
                ? cached : pressureOverview(run,{dimension});
            pressureCache.set(run,summary);
            const {total,valid,compared,components,maxAbsDiff:peak} = summary;
            totals.textContent = tr('本段有效均值 ','Valid means ')+valid+'/'+total+
                tr(' · 同行可比 ',' · Comparable rows ')+compared+'/'+total;
            coverage.replaceChildren();
            for (const key of pressureFields) {
                const c = components[key];
                const item = role(node('div','output-check-item'),'pressure-coverage-'+key);
                item.append(node('span','output-check-value',pressureLabel(key)+' '+c.count+'/'+total));
                if (c.reason) item.append(node('span','output-check-note',reasonText(c.reason)));
                coverage.append(item);
            }
            const formula = summary.dimension===3 ? '(Pxx + Pyy + Pzz) / 3' : summary.dimension===2 ? '(Pxx + Pyy) / 2' : '—';
            info.textContent = tr('均值 = ','Mean = ')+formula+tr(' · 单位：',' · Unit: ')+(summary.unit || tr('未知','unknown'));
            jump.disabled = !peak;
            jump.textContent = peak ? tr('最大 |Δ| ','Max |Δ| ')+pressureValue(Math.abs(peak.diff))+
                tr(' · 跳至原文行 ',' · Go to line ')+peak.line : tr('无可比记录','No comparable rows');
            units.hidden = Boolean(run.units);
            const {valid:n,maxSpan,reasons,unit}=summary.principal;
            checkPlot.disabled=!logReady()||!pressureFields.some(key=>components[key].count);
            principalPlot.disabled=!logReady()||!n;
            checkPlot.title=checkPlot.disabled?tr('本段没有有效压力值','No finite pressures in this segment'):
                tr('用本段全部记录绘制压力分量、均值或差值','Plot components, mean or difference for the entire segment');
            principalPlot.title=principalPlot.disabled?tr('请核对维数、单位和张量分量','Check dimension, units and tensor components'):
                tr('绘制本段全部主压力与极差','Plot principal pressures and span for the entire segment');
            const suffix=unit ? ' '+unit : '';
            validCount.textContent=tr('本段有效 ','Valid rows ')+n+'/'+total+(unit ? ' · '+unit : '');
            counts.textContent=Object.entries(reasons).map(([code,count])=>reasonText(code)+': '+count).join(' · ');
            maximum.disabled=!maxSpan;
            maximum.textContent=maxSpan ? tr('最大极差 ','Max span ')+pressureValue(maxSpan.span)+suffix+
                tr(' · 跳至原文行 ',' · Go to line ')+maxSpan.line : tr('无有效极差','No valid span');
            for(const slot of ['pressureFeedback','principalFeedback']){
                if(cached!==summary)exportNotes.delete(slot);
                refreshExport(slot);
            }
            point();
        }
        // Ordinary logs without tensor output need no full-table scan on open.
        if (!pressureFields.slice(0,6).some(hasKey)) {
            const detail = node('details','la-card la-pressure-empty');
            detail.append(node('summary','',tr('压力核对 · 未识别压力张量分量','Pressure check · No tensor components identified')),box);
            detail.ontoggle=()=>{
                if (detail.open && !summary && box.isConnected && run===segment) refresh();
            };
            controls.updatePressure = ()=>{ if (summary) point(); };
            return detail;
        }
        controls.updatePressure = point;
        refresh();
        return box;
    }
    function setSaving(active) {
        saving=active;
        for (const action of [controls.save,controls.provenance,controls.pressureSave,controls.principalSave]) {
            if (action) action.disabled=!canSaveLog();
        }
    }
    // A language switch replaces the DOM. Keep the job with the log snapshot,
    // so its reply can update the rebuilt panel but never a different run.
    function refreshExport(slot) {
        const note=controls[slot], job=exportNotes.get(slot);
        if(!note)return;
        if(job)note.dataset.rdtVerbatim='';
        else delete note.dataset.rdtVerbatim;
        note.textContent=slot==='status'?statusText():job?.message()??'';
        note.classList.toggle('la-save-error',!!job?.failed);
    }
    function columnsChanged() {
        const job=exportNotes.get('status');
        if(!job)return;
        if(job.pending)job.changed=true;
        else notice('');
    }
    async function runExport(slot,label,write) {
        if(!canSaveLog())return;
        const job={pending:true};
        job.message=()=>{
            if(job.pending)return tr('正在导出…','Exporting…');
            try{
                if(job.thrown)throw job.error;
                return fileSaveMessage(job.reply,tr,{savedLabel:tr(...label),changed:job.changed,
                    cancelled:tr('已取消导出。','Export cancelled.')});
            }catch(error){
                job.failed=true;
                return inputSaveError(error,tr);
            }
        };
        exportNotes.set(slot,job);
        if(slot==='status')status=job.message;
        const current=()=>logReady() && exportNotes.get(slot)===job;
        setSaving(true);
        refreshExport(slot);
        try {
            job.reply=await write(current);
        } catch(error) {
            job.thrown=true;
            job.error=error;
        } finally {
            job.pending=false;
            setSaving(false);
            if(current())refreshExport(slot);
        }
    }
    function savePressure(run,summary,principal=false) {
        if (!summary || run!==segment || pressureCache.get(run)!==summary) return;
        const slot=principal?'principalFeedback':'pressureFeedback';
        const label=principal?['已另存此段的主压力','Principal pressures saved for this segment']:
            ['已另存此段的压力核对表','Pressure check table saved for this segment'];
        return runExport(slot,label,async current=>{
            const {dimension,total,valid,compared,components} = summary;
            const table=pressureReportTable(run,summary,principal);
            const clean = value => String(value ?? 'unknown').replace(/[\t\r\n]/g,' ');
            const mapping = mappings.get(mappingKey());
            const file = sourceName.split(/[\\/]/).at(-1) || 'lammps';
            const range = 'segment = '+run.id+'; lines = '+run.startLine+'-'+run.endLine+'; rows = '+total;
            const metadata = [
                '# dimension = '+(dimension ? dimension+'D ('+(run.dimension ? 'log' : 'manual')+')' : 'unknown')+
                    '; unit style = '+clean(run.units)+(mapping?.units ? ' (manual)' : ''),
                ...['step','time'].filter(k=>mapping?.[k]>=0).map(k=>
                    '# User mapping: '+k+' = column '+(mapping[k]+1)+' ('+clean(run.columns[mapping[k]].name)+')'),
            ];
            const columnInfo = key=>{
                const c=components[key];
                return '# '+pressureLabel(key)+': column '+(c.index===null ? 'unresolved' :
                    (c.index+1)+' ('+clean(run.columns[c.index].name)+')')+
                    '; finite = '+c.count+'/'+total+(c.reason ? '; '+c.reason : '');
            };
            const description = principal ? [
                '# LAMMPS principal pressures; ascending signed eigenvalues of the printed pressure tensor.',
                '# source = '+clean(file)+'; '+range+'; valid = '+summary.principal.valid,
                ...metadata,
                '# span = largest - smallest; NaN = unavailable; reason = first blocker or ok. No shear defaults.',
                ...tensorFields(dimension).map(columnInfo)
            ] : [
                '# LAMMPS pressure check; same-row comparison only, not a pass/fail test.',
                '# '+range+'; valid means = '+valid+'; compared = '+compared,
                ...metadata,
                '# mean = '+(dimension===2 ? '(Pxx + Pyy)/2' : dimension===3 ? '(Pxx + Pyy + Pzz)/3' : 'unavailable')+
                    '; delta = mean - Press; NaN = unavailable; reason = first comparison blocker.',
                ...pressureFields.map(columnInfo)
            ];
            const header=[...description,'# columns: '+table.labels.join('\t'),
                '# units: '+table.units.join('\t')].join('\n')+'\n';
            // Match the native text-save limit without building an oversized string.
            const parts = [header];
            let bytes = new TextEncoder().encode(header).length;
            for (const fields of table.rows()) {
                const row = fields.join('\t')+'\n';
                bytes+=row.length; // numeric fields and ASCII reason codes
                if (bytes>64*1024*1024) throw Error(tr('核对表超过 64 MiB，未导出。','Check table exceeds 64 MiB. Nothing was exported.'));
                parts.push(row);
                if (fields[0]%8192===0) {
                    await new Promise(resolve=>win.setTimeout(resolve,0));
                    if (!current()) return;
                }
            }
            const suffix=principal ? '-principal-pressure.dat' : '-pressure.dat';
            return onSaveDat(file+'-segment-'+run.id+suffix,parts.join(''));
        });
    }
    function provenance(cols,mode) {
        const rowCount=segment.rows.length, first=segment.rows[0],last=segment.rows.at(-1);
        const steps=Number.isSafeInteger(first?.step)&&Number.isSafeInteger(last?.step)&&first.step<=last.step?
            {min:first.step,max:last.step}:null;
        const source=options.caseVersion?.();
        const currentAxis=segment.columns.find(col=>col.key===x);
        return {engine:'lammps',fields:(cols??segment.columns.map((_,i)=>i)).map(i=>segment.columns[i]).filter(Boolean),
            source:{sizeBytes:source?.size},selection:{segment:segment.id,rowCount,stepRange:steps,
                firstLine:first?.line,lastLine:last?.endLine??last?.line},
            filters:{columns:mode},x:{basis:x==='index'?'record':x,unit:currentAxis?.unit}};
    }
    function exportCard() {
        const box = node('section', 'la-card');
        box.append(node('h3', '', tr('导出数据', 'Export data')));
        const mode = select('export-mode', [['curve', tr('当前曲线和横轴', 'Plotted columns')], ['all', tr('此段全部列', 'All columns in segment')]], exportMode,
            value => { exportMode = value; columnsChanged(); });
        const save = button(tr('导出 .dat', 'Export .dat'), 'export', () =>
            runExport('status',['已导出所选运行段','Selected segment exported'],()=>{
                const xCol = segment.columns.findIndex(col => col.key === x);
                const cols = exportMode === 'all' ? undefined : [...new Set([xCol,y].filter(i => i >= 0))];
                const mapping = mappings.get(mappingKey());
                const notes = mapping ? Object.entries(mapping).filter(([key,val]) => key === 'units' ? Boolean(val) : val >= 0)
                    .map(([key,val]) => '# User mapping: ' + key + ' = ' + (key === 'units' ? val : segment.columns[val].name) + '\n').join('') : '';
                const data = notes + thermo.exportLammpsDat(segment, cols, {sourceName});
                const file = sourceName.split(/[\\/]/).at(-1) || 'lammps';
                return onSaveDat(file + '-segment-' + segment.id + '.dat', data);
            }));
        const separate=button(tr('单独导出来源记录','Export provenance separately'),'export-provenance',()=>
            runExport('status',['已导出独立来源记录','Separate provenance exported'],()=>{
                const file=sourceName.split(/[\\/]/).at(-1) || 'lammps';
                const xCol=segment.columns.findIndex(col=>col.key===x);
                const cols=exportMode==='all'?undefined:[...new Set([xCol,y].filter(i=>i>=0))];
                const json=exportProvenanceJSON({...provenance(cols,exportMode==='all'?'all':'plotted'),kind:'dat'});
                return onSaveDat(file+'-segment-'+segment.id+'-provenance.json',json);
            }));
        controls.provenance=separate;
        separate.disabled=!canSaveLog();
        controls.save = save;
        save.disabled = !canSaveLog();
        const studio=figureStudioButton(doc,()=>{
            const column=segment.columns[y];
            const run=segment,trajectory=source,id=trajectoryId,units=trajectoryUnits;
            const boardFrame=trajectory&&id!==null&&trajectory.format!=='lammps-data'?async(ci,i,signal)=>{
                const row=run.rows[i];
                if(ci!==0||!row||trajectory!==source||disposed||signal.aborted||!Number.isSafeInteger(row.step)||
                    uniqueThermoStep(run.rows,row.step)!==i)return;
                const match=await trajectory.matchLammpsRecord(id,{step:row.step,time:row.time,units:run.units,
                    timeTolerance:row.timeTolerance,trajectoryUnits:units});
                if(match.status!=='matched'||trajectory!==source||signal.aborted)return;
                const frame=await trajectory.frame(match.index);
                if(!disposed&&trajectory===source&&!signal.aborted&&frame?.step===row.step)
                    return {frame,angstrom:isAngstrom(frame),label:'LAMMPS · '+row.step};
            }:undefined;
            const meta=provenance([...new Set([segment.columns.findIndex(col=>col.key===x),y])]);
            const curve=tabularCurve(segment.rows,rowX,row=>row.values[y],{
                label:column.name,color:plotColors[0],unit:column.unit,xUnit:x==='index'?'index':meta.x.unit});
            return {boardFrame,analysisProvenance:{...meta,y:{unit:column.unit}},title:'LAMMPS · '+column.name,kind:'lammps-'+segment.id,
                xLabel:axisLabel(),yLabel:colLabel(column),curves:[curve]};
        },options.onSaveChart);
        studio.disabled=!logReady();
        const equil=button(tr('MD 平衡性检查','MD equilibration checks'),'equilibration',()=>{
            const current=segment;
            mdStudy=openLogStudy(doc,{engine:'LAMMPS',path:sourceName,segment:current.id,run:current,rows:current.rows,
                column:y,axisKey:x,note:notice,unverified:current.kind!=='md',saveChart:options.onSaveChart,
                save:onSaveDat && ((k,text)=>onSaveDat('lammps-'+current.id+'-'+k+'.dat',text)),
                locate:i=>{if(current===segment && !disposed)selectRow(i);}});
        });
        equil.dataset.mdLog='lammps';
        equil.hidden=segment.kind==='minimize';equil.disabled=!logReady() || segment.rows.length<3;
        box.append(field(tr('列范围','Columns'), mode), save,separate,studio,equil);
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
        exportNotes.delete('status');
        status = message;
        if (!disposed)refreshExport('status');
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
            const repeated=Number.isSafeInteger(row.step) && uniqueThermoStep(segment.rows,row.step)!==selected;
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
        if(kind==='log'){
            if(exportNotes.has('status'))status='';
            exportNotes.clear();
        }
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
                pressureChoices.clear();
                selections.clear();
                associations.clear();
            }
            logStale=false;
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
            if (reading===job) {
                if (!signal.aborted) logStale=true;
                notice(signal.aborted ? tr('已取消读取。','Read canceled.') : err.message);
            }
        } finally {endRead(job);}
    }
    function storeAssociation() {
        if (!source) return;
        const run=segments.find(item=>item.id===trajectoryId);
        associations.set(key(),{path:source.path,format:source.format,dumpRun:run && lammpsDumpRunKey(run),trajectoryUnits});
        persist();
    }
    async function choose(preferred,columns) {
        if (!onChooseStructure || !logReady() || opening) return;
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
        if (!logReady() || !source || opening || reading || !Number.isInteger(index)) return;
        opening = true;
        renderStructure();
        const run=segments.find(item=>item.id===trajectoryId);
        try { await onOpenFrame(source,index,run && {runKey:key(),dumpRun:lammpsDumpRunKey(run)}); }
        catch (err) { notice(err.message); }
        finally { opening = false; if (!disposed) renderStructure(); }
    }
    async function focusFrame(target) {
        if (!logReady()) return;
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
                    const j=thermoLineIndex(s.rows,target.line);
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
        const candidate=uniqueThermoStep(segment.rows,target.step);
        if (candidate>=0 && priorSource?.path===target.path && priorRun!==null &&
            lammpsDumpRunKey(segments.find(run=>run.id===priorRun))===target.dumpRun) {
            const row=segment.rows[candidate];
            const evidence=await priorSource.matchLammpsRecord(priorRun,{...row,units:segment.units,trajectoryUnits});
            if (!disposed && generation===ticket && priorSource===source && key()===target.runKey && trajectoryId===priorRun &&
                evidence.status==='matched' && evidence.index===target.ordinal) {
                const frame=await priorSource.frame(evidence.index);
                if (!disposed && generation===ticket && priorSource===source && key()===target.runKey && trajectoryId===priorRun &&
                    frame.time===target.time && frame.sourceUnits===target.sourceUnits) {
                    selectRow(candidate);return;
                }
            }
        }
        notice(tr('此帧没有可唯一核对的日志记录。','No uniquely verified log record for this frame.'));
    }
    function renderStructure() {
        const box = controls.structure;
        if (!box || disposed) return;
        box.replaceChildren();
        if (logStale) {box.append(node('p','la-note',retryMessage()));return;}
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
