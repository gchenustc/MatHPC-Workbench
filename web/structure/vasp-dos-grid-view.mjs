import {dosWindowCheck,dosWindowReader} from './vasp-dos-grid.mjs';

const fmt=n=>Number.isFinite(n) ? String(Number(n.toPrecision(10))) : '—';
const bounds=([a,b])=>'['+fmt(a)+', '+fmt(b)+']';
const pair=a=>a || [null,null];
const safe=v=>v==null || v==='' || typeof v==='number'&&!Number.isFinite(v)
    ? 'NA' : String(v).replace(/[\u0000-\u001f\u007f]/g,' ');

// Only displayed sources share a plot window. Never infer an offset from another
// curve when one case has a missing/stale reference, or count spin channels twice.
export function gridRows({sources,requested,curves,window,referenceType,commonReference,caseReference,invalidInput}) {
    const visible=new Set(requested.filter(row=>row.visible).map(row=>row.path));
    const plotted=new Map();
    for (const curve of curves) {
        if (!plotted.has(curve.source)) plotted.set(curve.source,new Map());
        const spins=plotted.get(curve.source);
        // A projected curve alone cannot establish a total-DOS comparison.
        if (!spins.has(curve.spin) || curve.kind!=='projected') spins.set(curve.spin,curve);
    }
    return sources.filter(row=>visible.has(row.path)).map(({path,data})=>{
        const ref=referenceType==='case' ? caseReference(path) :
            referenceType==='raw' ? {offset:0,kind:'raw'} : commonReference;
        const excluded=ref?.stale&&!ref.accepted ? 'stale-excluded' :
            !Number.isFinite(ref?.offset) ? 'missing-reference' :
            invalidInput || !(window[1]>window[0]) ? 'invalid-window' :
            !plotted.has(path) ? 'not-plotted' : '';
        if (excluded) return {path,excluded};
        const channels=[...plotted.get(path).values()];
        const offset=channels[0].reference?.offset ?? ref.offset;
        try {
            const checks=channels.map(({kind,basis,spin,divisor})=>{
                if (kind!=='projected') return {basis,...dosWindowCheck(data,{offset,window,spin,divisor})};
                const {report,overlap,partial,interpolationOnly}=dosWindowReader(data,offset)(window);
                return {...report,overlap,partial,interpolationOnly,basis,spin,divisor,reason:'projected-only'};
            });
            return {path,data,ref,referenceType,report:checks[0],checks};
        } catch (error) {
            return {path,excluded:error.code||'invalid-grid'};
        }
    });
}

function reportDat(rows) {
    const lines=[
        '# DOSCAR total-DOS sampling grid; energies and steps in eV. One row per requested visible source.',
        '# Closed plot window; actual sample hits only (no interpolation). Full means both limits within sampled extent and >=2 hits.',
        '# 1-based sample numbers and physical file lines. NA = unavailable. Excluded sources carry no previous values.',
        '# source\tstate\treference_mode\treference_kind\treference_source\toffset_eV\tEMIN_eV\tEMAX_eV\tNEDOS\tEF_eV\tcount'+
        '\traw_first_eV\traw_last_eV\town_E_EF_first_eV\town_E_EF_last_eV\tcurrent_first_eV\tcurrent_last_eV'+
        '\tmin_step_eV\tmax_step_eV\twindow_low_eV\twindow_high_eV\tcoverage\tmatched\tcovered_first_eV\tcovered_last_eV'+
        '\tfirst_sample\tlast_sample\tfirst_line\tlast_line\twarnings'
    ];
    for (const {path,excluded,ref,referenceType,report:r} of rows) {
        lines.push([path,excluded || (ref.stale?'stale-accepted':'ready'),referenceType,ref?.kind,ref?.path || (ref?.kind!=='manual'&&ref?.source || null),
            r?.offset,r?.header?.emin,r?.header?.emax,r?.header?.nedos,r?.header?.fermi,r?.count,
            ...pair(r?.raw),...pair(r?.relative),...pair(r?.current),r?.minStep,r?.maxStep,...pair(r?.window),
            r?.coverage,r?.matched,...pair(r?.covered),r?.firstIndex,r?.lastIndex,r?.firstLine,r?.lastLine,
            r?.warnings.join(',')].map(safe).join('\t'));
    }
    return lines.join('\n')+'\n';
}

const countUnit=basis=>'states/'+({atom:'atom',formula:'formula-unit',cell:'cell'})[basis];

export function windowReportDat(rows) {
    const lines=[
        '# DOSCAR total-DOS check by source and spin. Energies in eV on the E - offset axis. No display mirroring.',
        '# Window requested; overlap = integrable intersection (may require interpolation); covered = actual sample endpoints.',
        '# Trapezoid and IDOS(last) - IDOS(first) use ONLY those same samples. Difference = trapezoid - delta_IDOS.',
        '# Raw counts in states; normalized counts = raw / divisor. Differences alone do not establish convergence or error.',
        '# Sample and physical line numbers start at 1. NA = unavailable. Excluded sources carry no previous values.',
        '# source\tstate\tspin\treference_mode\treference_kind\treference_source\toffset_eV\tbasis\tdivisor\tunit'+
        '\twindow_low_eV\twindow_high_eV\toverlap_low_eV\toverlap_high_eV\tpartial\tinterpolation_only\tcoverage\tmatched'+
        '\tcovered_first_eV\tcovered_last_eV\tfirst_sample\tlast_sample\tfirst_line\tlast_line'+
        '\ttrapezoid\tdelta_IDOS\tdifference\traw_trapezoid\traw_delta_IDOS\traw_difference\treason\twarnings'
    ];
    for (const {path,ref,referenceType,checks,excluded} of rows) {
        for (const c of checks || [{}]) {
            const state=excluded || (ref.stale?'stale-accepted':'ready');
            lines.push([path,state,c.spin,referenceType,ref?.kind,ref?.path || (ref?.kind!=='manual'&&ref?.source || null),
                c.offset,c.basis,c.divisor,c.basis && countUnit(c.basis),...pair(c.window),...pair(c.overlap),
                c.partial,c.interpolationOnly,c.coverage,c.matched,...pair(c.covered),c.firstIndex,c.lastIndex,c.firstLine,c.lastLine,
                c.trapezoid,c.deltaIdos,c.difference,c.rawCheck?.trapezoid,c.rawCheck?.deltaIdos,c.rawCheck?.difference,
                excluded || c.reason || 'ok',c.warnings?.join(',')].map(safe).join('\t'));
        }
    }
    return lines.join('\n')+'\n';
}

export function mountDosGrid({el,button,tr,saveData,notice}) {
    const panel=el('details','electronic-card electronic-dos-grid');
    panel.hidden=true;panel.open=true;
    const title=el('summary'),body=el('div','output-check-panel');
    const header=el('div','output-check-head'),caption=el('strong'),cards=el('div','output-check-grid');
    const method=()=>[
        {label:tr('覆盖与步距','Coverage and grid steps'),tone:'value',
            text:tr('能量和步距以 eV 计。完整覆盖要求采样范围包含整个闭区间，且窗内至少有两个实采点。点之间仍可能有空隙。',
                'Energy and step size are in eV. Full coverage requires the sampled range to span the closed interval and at least two measured samples in the window. Gaps may remain.')},
        {label:tr('定位原始采样','Locate a sample'),
            text:tr('定位显示未经镜像或归一化的原始总 DOS。积分只在重叠区间内插值，插值不会增加命中点数。',
                'The locator shows original total DOS without mirroring or normalization. Integration can interpolate within the overlap. Interpolation never adds hits.')},
        {label:tr('差值的含义','Reading the difference'),tone:'risk',
            text:tr('总 DOS 对照只用同一自旋在窗内的首末实点及其间采样。差值 = 梯形积分 − ΔIDOS。仅凭差值无法判定物理错误或收敛。',
                'The comparison uses samples between the first and last hits, inclusive, for the same spin. Difference = trapezoid − ΔIDOS. The difference alone cannot establish physical validity or convergence.')}
    ];
    const help=panel.ownerDocument.defaultView.rdtReading?.details('',()=>tr('DOS 覆盖与积分','DOS coverage and integration'),method);
    const note=help?null:el('p','output-check-note');
    let rows=[],pending=false,saving=false;
    function exportButton(name,format,saved) {
        const control=button('',async()=>{
            if (control.disabled) return;
            saving=true;updateSave();
            try {
                const result=await saveData(name,format(rows));
                notice(result?.cancelled ? tr('已取消保存。','Save cancelled.') : saved());
            } catch (error) {notice(error.message);}
            finally {saving=false;updateSave();}
        });
        control.dataset.rs=name+'-save';
        return control;
    }
    const save=exportButton('dos-grid',reportDat,()=>tr('DOS 网格报告已保存。','DOS grid report saved.'));
    const saveWindow=exportButton('dos-window',windowReportDat,()=>tr('DOS 积分对照已保存。','DOS comparison saved.'));
    function updateSave(){save.disabled=saveWindow.disabled=saving || pending || !rows.some(row=>row.report);}
    header.append(caption);
    if(help)header.append(help);
    header.append(save,saveWindow);body.append(header,cards);
    if(note)body.append(note);
    panel.append(title,body);

    // Read a single original total-DOS record on demand, not the plotted,
    // normalized, spin-mirrored or display-decimated series.
    function locator({path,data,report:r}) {
        const box=el('div','output-check-actions'),label=el('label','',tr('序号 ','Sample '));
        const input=Object.assign(el('input'),{type:'number',step:'1',min:'1',max:String(r.count),value:String(r.firstIndex??1)});
        input.setAttribute('aria-label',tr('采样序号','Sample number')+' · '+path);
        label.append(input);box.append(label);
        const record=el('p','electronic-grid-record');
        record.setAttribute('role','status');
        function locate(){
            const i=input.valueAsNumber;
            if (!Number.isInteger(i) || i<1 || i>r.count) {
                record.textContent=tr('请输入整数 1–','Enter an integer from 1 to ')+r.count;
                return;
            }
            const j=i-1,raw=data.energy[j],line=data.sourceLines?.[j];
            const channels=values=>Array.from({length:data.spin===2 ? 2 : 1},(_,k)=>values?.[k]?.[j] ?? '—').join(', ');
            record.textContent=[tr('原文件行 ','File line ')+fmt(line),'#'+i,
                'E = '+raw+' eV','E − E₀ = '+fmt(raw-r.offset)+' eV',
                'DOS'+(data.spin===2?' (↑, ↓)':'')+' = '+channels(data.density),
                tr('积分 DOS','Integrated DOS')+' = '+channels(data.integrated)].join(' · ');
        }
        input.oninput=locate;
        input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();locate();}};
        for (const [index,name] of [[r.firstIndex,tr('窗内首点','First hit')],[r.lastIndex,tr('窗内末点','Last hit')]]) {
            const jump=button(name,()=>{input.value=String(index);locate();});
            jump.disabled=index==null;
            jump.setAttribute('aria-label',name+' · '+path);
            box.append(jump);
        }
        locate();
        return [box,record];
    }

    function appendChecks(article,{path,checks}) {
        const details=el('details','electronic-window-check');
        const summary=el('summary','',tr('梯形积分与 ΔIDOS 明细','Trapezoid and ΔIDOS details'));
        details.append(summary);
        const messages={
            'no-samples':tr('无实采点，无法对照。','No samples to compare.'),
            'single-sample':tr('仅一个实采点，无法对照。','One sample is insufficient.'),
            'projected-only':tr('只有投影曲线，不能与总 DOS 对照。','Projected curves cannot be compared with total DOS.'),
            'missing-density':tr('缺少对应的总 DOS 列。','Missing total DOS column.'),
            'missing-idos':tr('缺少对应的积分 DOS 列。','Missing integrated DOS column.'),
            'invalid-spin':tr('缺少对应的自旋列。','Spin channel unavailable.'),
            'invalid-divisor':tr('归一化因子无效。','Invalid normalization divisor.'),
            'nonfinite-result':tr('结果超出数值范围。','Result outside numeric range.')
        };
        for (const c of checks) {
            const spin=({up:tr('自旋上 ↑','Spin ↑'),down:tr('自旋下 ↓','Spin ↓'),total:tr('总计','Total')})[c.spin];
            const unit=tr('态数 / '+({atom:'原子',formula:'化学式单元',cell:'晶胞'})[c.basis],countUnit(c.basis));
            const text=c.reason ? messages[c.reason] || c.reason :
                tr('差值 ','Difference ')+fmt(c.difference)+' '+unit;
            const result=el('span',c.reason?'output-check-warning':'output-check-value',spin+' · '+text);
            result.dataset.spin=c.spin;
            article.append(result);
            if (c.reason) continue;
            const table=el('table','output-check-table'),head=el('thead'),header=el('tr'),body=el('tbody');
            table.append(el('caption','',spin+' · '+tr('归一化除数 ','Divisor ')+fmt(c.divisor)));
            table.setAttribute('aria-label',path+' · '+spin);
            for (const label of [tr('实点对照','Sample check'),unit,tr('原始态数','Raw states')])
                header.append(Object.assign(el('th','',label),{scope:'col'}));
            for (const [label,key] of [[tr('梯形积分','Trapezoid'),'trapezoid'],['ΔIDOS','deltaIdos'],[tr('差值','Difference'),'difference']]) {
                const row=el('tr');
                row.append(Object.assign(el('th','',label),{scope:'row'}),el('td','',fmt(c[key])),el('td','',fmt(c.rawCheck[key])));
                body.append(row);
            }
            head.append(header);table.append(head,body);details.append(table);
        }
        if (details.childElementCount===1) return;
        details.addEventListener('keydown',event=>{
            if (event.key!=='Escape' || !details.open) return;
            event.preventDefault();event.stopPropagation();details.open=false;summary.focus();
        });
        article.append(details);
    }

    function card(row) {
        const {path,excluded,ref,report:r}=row;
        const article=el('section','output-check-item');
        article.dataset.source=path;
        article.append(el('strong','',path));
        const warning=text=>article.append(el('p','output-check-warning',text));
        if (excluded) {
            article.dataset.coverage=excluded;
            warning(({
                'missing-reference':tr('请先设置有效的能量参考。','Set a valid reference first.'),
                'stale-excluded':tr('旧参考未使用，请重新读取或确认。','Previous reference excluded. Reread or confirm it.'),
                'invalid-window':tr('结束能量应大于起始能量。','End energy must exceed start energy.'),
                'not-plotted':tr('此来源没有可用曲线。','No usable curve for this source.')
            })[excluded] || tr('无法核对能量网格。','Unable to verify this grid.'));
            return article;
        }
        article.dataset.coverage=r.coverage;
        const state=({none:tr('无采样点','No hits'),single:tr('单点','Single hit'),
            partial:tr('部分覆盖','Partial'),full:tr('完整覆盖','Full')})[r.coverage];
        article.append(el('span','output-check-value',state+tr(' · 命中 ',' · Hits: ')+r.matched+' / '+r.count+tr(' 点',' points')));
        if (!r.overlap) warning(tr('没有可积分的重叠区间，不外推。','No integrable overlap. No extrapolation.'));
        else if (r.interpolationOnly) warning(tr('区间积分仅靠插值，不能当作实采点。','The integral uses interpolation only, not actual hits.'));
        else if (r.matched===1) warning(tr('区间积分含插值，对照至少需要两个实采点。','The integral uses interpolation. Comparison requires two samples.'));
        else if (r.partial) warning(tr('只在重叠区间内积分，不外推。','Integration is limited to the overlap. No extrapolation.'));
        appendChecks(article,row);
        const metrics=el('dl');
        const entry=(name,value)=>metrics.append(el('dt','',name),el('dd','',value));
        entry(tr('请求能窗','Requested window'),bounds(r.window));
        entry(tr('可积分区间','Integrable overlap'),r.overlap ? bounds(r.overlap) : '—');
        entry(tr('表头声明','Declared'),bounds([r.header?.emin,r.header?.emax])+' · NEDOS '+fmt(r.header?.nedos));
        entry(tr('原始采样 E','Sampled E'),bounds(r.raw));
        entry(tr('自身 E − EF','Own E − EF'),bounds(r.relative)+' · EF '+fmt(r.header?.fermi));
        entry(tr('当前 E − E₀','Current E − E₀'),bounds(r.current)+' · E₀ '+fmt(r.offset));
        entry(tr('最小 / 最大步距','Min / max step'),fmt(r.minStep)+' / '+fmt(r.maxStep));
        entry(tr('窗内实采','Sampled in window'),r.covered ? bounds(r.covered) : '—');
        if (r.matched) {
            entry(tr('序号 · 文件行','Samples · file lines'),'#'+r.firstIndex+'–'+r.lastIndex+' · '+fmt(r.firstLine)+'–'+fmt(r.lastLine));
        }
        article.append(metrics);
        const kind=({fermi:tr('费米能','Fermi level'),vbm:tr('价带顶','VBM'),vacuum:tr('真空能级','Vacuum level'),
            manual:tr('自定义','Manual'),raw:tr('原始能量','Raw')})[ref.kind];
        const source=ref.path || (ref.kind!=='manual' && ref.source);
        article.append(el('p','output-check-note',['E₀: '+(kind || ref.kind),source].filter(Boolean).join(' · ')));
        if (ref.stale) warning(tr('使用已确认的旧参考值。','Using a confirmed previous reference.'));
        for (const code of r.warnings) warning(({
            'invalid-bounds':tr('表头能量范围无效，以实采为准。','Invalid header bounds. Using the actual samples.'),
            'endpoint-mismatch':tr('声明与实采端点不同，以实采为准。','Declared and sampled endpoints differ. Using the actual samples.'),
            'count-mismatch':tr('声明点数与实采不符。','Declared and sampled counts differ.'),
            'missing-header':tr('缺少表头信息。','Header unavailable.')
        })[code] || code);
        article.append(...locator(row));
        return article;
    }

    function invalidate() {
        rows=[];cards.replaceChildren();panel.hidden=true;updateSave();
    }
    function render(state) {
        if (!state.selectionCurrent) {invalidate();return;}
        rows=gridRows(state);
        if (!rows.length) {invalidate();return;}
        title.textContent=tr('DOS 网格核对','DOS grid check')+' · '+rows.length+tr(' 个来源',rows.length===1?' source':' sources');
        caption.textContent=tr('图示能窗 ','Plot window ')+bounds(state.window)+' eV';
        saveWindow.textContent=tr('另存积分对照 DAT','Save comparison DAT');
        save.textContent=tr('另存网格报告 DAT','Save grid report DAT');
        if(help)help.firstElementChild.textContent=tr('如何解读','How to read');
        if(note)note.textContent=method().map(row=>row.text).join(' ');
        // Rebuild from fresh records, retaining disclosure and keyboard position
        // only for the same source (e.g. after a language change).
        const previous=new Map([...cards.children].map(item=>[item.dataset.source,item]));
        const active=cards.ownerDocument.activeElement;
        let focus;
        cards.replaceChildren(...rows.map(row=>{
            const article=card(row),prior=previous.get(row.path);
            if (prior?.querySelector('details[open]')) article.querySelector('details')?.setAttribute('open','');
            if (prior?.contains(active)) {
                const controls='summary,input,button';
                const index=[...prior.querySelectorAll(controls)].indexOf(active);
                focus=article.querySelectorAll(controls)[index] || title;
            }
            return article;
        }));
        panel.hidden=false;updateSave();
        focus?.focus({preventScroll:true});
    }
    return {panel,render,invalidate,setPending(value){pending=value;updateSave();}};
}
