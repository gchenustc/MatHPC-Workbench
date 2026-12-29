import {mountAnalysisLayout} from './analysis-layout.mjs';
import {researchUI} from './research-ui.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {figureStudioButton} from './analysis-figure.mjs';
import {lammpsAtomGroup} from './lammps-columns.mjs';
import {lammpsPropertyChoices,lammpsPropertyData} from './lammps-properties.mjs';
import {curveLegend,seriesColor} from './msd-panel.mjs';
import {canPresentResult,cardStatus,resultContext} from './panel-controls.mjs';
import {paintOutcarPlot} from './vasp-output-plot.mjs';

const axes={dump:'距首个采样帧的 dump 时间',log:'距首个采样帧的日志时间',step:'原始模拟步号',frame:'原始帧序号'};
const labels={atom:'原子',selection:'选中原子组',type:'类型',molecule:'分子'};
const statistics={mean:'平均值',rms:'均方根',min:'最小值',max:'最大值'};
const number=value=>Number(value.toPrecision(6)).toString();
const local=value=>globalThis.rdtLocale?.text(value) ?? value;

export function mountLammpsPropertyPanel({doc,el,button,field,input,choices,onSubmit,help,frame,ordinal,selectedAtoms,
    savedGroups,segments,run,cancel,save,saveChart}) {
    const panel=el('details','swb-lammps-properties');
    const title=el('summary','','LAMMPS 原子属性历史');
    const badge=cardStatus(title,el);
    help.add(title,'从 dump 的 ITEM: ATOMS 表头选择一列数值。可跟踪指定 ID，或按每帧的类型、分子和选中组统计。');
    const form=el('form','swb-form');
    const property=choices([]);
    const unit=input('text',{maxLength:48,placeholder:'可选，仅标注'});
    const grouping=choices(Object.entries(labels).map(([key,label])=>[key,key==='selection' ? label : '按'+label]));
    const statistic=choices(Object.entries(statistics));
    const keys=input('text',{required:true,maxLength:4096,placeholder:'例如 1, 4, 12'});
    const start=input('number',{min:1,step:1,value:'1',required:true});
    const end=input('number',{min:1,step:1,value:'1',required:true});
    const stride=input('number',{min:1,step:1,value:'1',required:true});
    const timeBasis=choices([['auto','dump 时间或步号'],['log','已核对的日志时间'],['steps','原始模拟步号'],['frames','原始帧序号']]);
    const status=el('p','swb-measure'); status.setAttribute('role','status');
    const options=el('div','swb-toolbar');
    options.append(field('属性列',property,'单列按 dump 保留原名和符号。力的大小和速率需要完整的三个分量。'),
        field('属性单位',unit,'此处只标注曲线和 DAT，数值按 dump 原样统计。自定义列的单位由生成 dump 的命令决定。'),
        field('分组依据',grouping,'按原子时每个 ID 一条线；选中原子组合为一条线。类型和分子按每帧归属统计，分子 ID 0 视为未归属。'),
        field('组内统计',statistic,'统计本帧组内存在且数值有限的原子。均方根适合衡量带正负值属性的幅度。'));
    const pick=button('使用当前选中原子',()=>fillIds(selectedAtoms()));
    const saved=choices([['','选择已保存原子组']]);
    const savedField=field('已保存原子组',saved);
    saved.addEventListener('pointerdown',()=>refreshGroups());
    saved.addEventListener('focus',()=>refreshGroups());
    saved.addEventListener('change',()=>{
        if (!saved.value) return;
        const group=savedGroups().find(group=>group.name===saved.value);
        fillIds(group?.ids || [],true);
        if (group?.ids.length && group.missing) status.textContent=`当前帧有 ${group.missing} 个组成员无法核对。`;
        saved.value='';
    });
    const byFrame=button('填入当前帧分组',()=>{
        const values=[...new Set(frame()?.atoms.map(atom=>lammpsAtomGroup(atom,grouping.value)).filter(Boolean))];
        if (!values.length) {status.textContent='当前帧没有可用的类型或分子编号。';return;}
        keys.value=values.slice(0,24).join(', ');
        status.textContent=values.length>24 ? `当前帧有 ${values.length} 个分组，已填入前 24 个。` : '';
        context.update();
    });
    const cohorts=el('div','swb-toolbar');
    cohorts.append(field('编号或类型标签',keys,'填写文件中的编号或区分大小写的标签，用空格或逗号分隔。按原子跟踪需要显式 id。'),pick,savedField,byFrame);
    const frameFields=el('div','swb-toolbar');
    frameFields.append(field('起始帧',start),field('结束帧',end),field('采样间隔 (帧)',stride),
        button('采用当前轨迹段',()=>void useRun(true)));
    const clock=field('横轴',timeBasis,'默认优先用完整且递增的 ITEM: TIME。缺少可确认的时间时用步号，步号重复时用帧号。日志时间需要每个采样帧都有唯一匹配。');
    const submit=el('button','swb-primary','计算属性曲线'); submit.type='submit';
    const stop=button('取消属性计算',()=>{
        stop.disabled=true; status.textContent='正在取消属性计算…'; void cancel().catch(()=>{});
    });
    const show=button('查看属性曲线',openChart);
    stop.hidden=show.hidden=true;
    const actions=el('div','swb-toolbar'); actions.append(submit,stop,show);
    form.append(options,cohorts,frameFields,clock,actions);
    const progress=el('progress','swb-msd-progress'); progress.hidden=true;
    progress.setAttribute('aria-label','属性曲线计算进度');

    const dialog=el('dialog','swb-result-dialog');
    const heading=el('header','swb-toolbar');
    heading.append(el('h3','','LAMMPS 原子属性曲线'),button('关闭属性曲线',()=>dialog.close()));
    const plot=el('canvas','swb-msd-chart'); plot.setAttribute('aria-label','LAMMPS 原子属性曲线');
    const legend=el('div','swb-msd-selection');
    const contextStatus=el('p','swb-result-context'), chartContext=el('p','swb-result-context');
    const overview=el('p','swb-hint'), coverage=el('p','swb-hint'), detail=el('div','swb-fit-result');
    const exportStatus=el('p','swb-hint');
    const tableSave=tableSaveFeedback(researchUI(doc),exportStatus);
    legend.addEventListener('change',tableSave.edited);
    const exportButton=button('导出属性 DAT',write); exportButton.hidden=!save;
    exportButton.dataset.rs='property-dat';
    const studio=figureStudioButton(doc,()=>result && ({
        title:'LAMMPS · '+result.name,kind:'lammps-atom-properties',
        xLabel:local(axes[result.xSource])+(result.xUnit ? ' ('+result.xUnit+')' : ''),
        yLabel:result.name+(result.unit ? ' ('+result.unit+')' : ''),
        curves:result.series.flatMap((curve,i)=>selected.has(curve.key) ? [{x:result.x,y:curve.values,
            label:curve.key==='selection' ? local(labels.selection) : curve.key,color:seriesColor(i)}]:[])
    }),saveChart);
    mountAnalysisLayout(dialog,{heading,chart:[plot,legend,chartContext],sidebar:[overview,coverage,detail],footer:[exportButton,studio,exportStatus]});
    panel.append(title,form,progress,status,contextStatus,dialog);

    let count=0, nextRange=0, rangeSet=false, running=false, disposed=false, result, geometry, cursor;
    let restoredProperty, previousFrame, rows=[];
    const availableChoices=new Map();
    let selected=new Set();
    const settingsFields={property,unit,grouping,statistic,keys,start,end,stride,timeBasis};
    const context=resultContext([contextStatus,chartContext],Object.values(settingsFields),()=>Boolean(result));
    const observer=doc.defaultView.ResizeObserver ? new doc.defaultView.ResizeObserver(repaint) : null;
    observer?.observe(plot);
    onSubmit(form,compute);
    for (const bound of [start,end]) bound.addEventListener('input',()=>{rangeSet=true;nextRange++;});
    form.addEventListener('input',context.update);
    form.addEventListener('change',context.update);
    property.addEventListener('change',()=>{restoredProperty=undefined;});
    let formerGroup=grouping.value;
    grouping.addEventListener('change',()=>{
        if (![formerGroup,grouping.value].every(key=>['atom','selection'].includes(key))) keys.value='';
        formerGroup=grouping.value;syncGrouping();
    });
    doc.defaultView.addEventListener('rdt-language-change',repaint);
    doc.defaultView.addEventListener('rdt-language-change',tableSave.refresh);
    panel.addEventListener('toggle',()=>{if (panel.open && !rangeSet && count) void useRun();});
    plot.addEventListener('click',event=>{
        if (!geometry) return;
        const px=event.clientX-plot.getBoundingClientRect().left-geometry.left;
        if (px<0 || px>geometry.w) return;
        const x=geometry.xmin+(geometry.xmax-geometry.xmin)*px/geometry.w;
        let left=0,right=result.x.length-1;
        while (left<right) {
            const middle=(left+right)>>1;
            if (result.x[middle]<x) left=middle+1; else right=middle;
        }
        cursor=left>0 && x-result.x[left-1]<result.x[left]-x ? left-1 : left;
        repaint();
    });

    function replaceOptions(node,entries,preferred=node.value) {
        const options=choices(entries);
        node.replaceChildren(...options.options);
        if (entries.some(([key])=>key===preferred)) node.value=preferred;
    }
    function syncGrouping() {
        const ids=['atom','selection'].includes(grouping.value);
        statistic.disabled=grouping.value==='atom';
        pick.hidden=savedField.hidden=!ids;
        byFrame.hidden=ids;
        context.update();
    }
    function refreshGroups() {
        const groups=savedGroups();
        replaceOptions(saved,[['','选择已保存原子组'],...groups.map(group=>[group.name,group.name])]);
    }
    function fillIds(ids,fromGroup=false) {
        if (!ids.length) {
            keys.value=''; context.update();
            status.textContent=fromGroup ? '此组在当前帧没有可核对的原子 ID。已清空编号，请重新选择。'
                : '请在原始轨迹帧中选中带文件 ID 的原子。';
            return;
        }
        if (grouping.value==='atom' && ids.length>24) formerGroup=grouping.value='selection';
        keys.value=ids.join(', ');
        syncGrouping(); status.textContent='';
    }
    async function useRun(explicit=false) {
        const request=++nextRange;
        const current=ordinal();
        try {
            const range=(await segments()).find(run=>run.start<=current && current<=run.end);
            if (disposed || request!==nextRange) return;
            if (!range) throw Error('当前帧还没有可用的轨迹段。');
            start.value=String(range.start+1); end.value=String(range.end+1); rangeSet=true;
            context.update();
        } catch (error) {if (!disposed && explicit && request===nextRange) status.textContent=error.message;}
    }
    function refreshActions() {
        submit.disabled=running || !property.value || !count;
    }
    function captureKeys() {
        const groups=keys.value.trim().split(/[\s,，;；]+/).filter(Boolean);
        return ['atom','selection','molecule'].includes(grouping.value) ? groups.map(key=>key.replace(/^\+?0+(?=\d)|^\+/,'')) : groups;
    }
    async function compute() {
        if (running || !property.value || !form.reportValidity()) return;
        const settings={property:property.value,unit:unit.value,mode:grouping.value,statistic:statistic.value,
            keys:captureKeys(),start:start.valueAsNumber-1,end:end.valueAsNumber-1,stride:stride.valueAsNumber,timeBasis:timeBasis.value};
        rangeSet=true; nextRange++;
        tableSave.reset();
        const snapshot=context.start();
        running=true; refreshActions(); stop.hidden=stop.disabled=false;
        progress.hidden=false; progress.max=1; progress.value=0;
        status.textContent='正在计算原子属性…';
        try {
            const values=await run(settings,({done,total})=>{
                if (!disposed && !stop.disabled) {progress.max=total;progress.value=done;status.textContent=`已统计 ${done} / ${total} 帧`;}
            });
            if (disposed || stop.disabled) {if (!disposed) status.textContent='已取消计算。';return;}
            tableSave.reset();
            result=values; cursor=undefined; rows=Array.from(result.x.keys()); context.complete(snapshot);
            selected=new Set(result.series.map(curve=>curve.key));
            const label=key=>result.mode==='selection' ? labels.selection : `${labels[result.mode]} ${key}`;
            legend.replaceChildren(...curveLegend({el,input,field},result.series.map(curve=>({key:curve.key,label:label(curve.key)})),selected,repaint));
            const rawName=el('strong','',result.name); rawName.translate=false;
            const unitLabel=el('span','',result.unit || '原始单位');
            if (result.unit) unitLabel.translate=false;
            overview.replaceChildren(rawName,' · ',unitLabel,' · ',el('span','',statistics[result.statistic]));
            const issues=[`属性表头覆盖 ${result.seenField} / ${result.total} 帧`];
            if (['atom','selection'].includes(result.mode)) {
                issues.push(`显式 ID 覆盖 ${result.idFrames} / ${result.total} 帧`);
                if (result.identityConflicts) issues.push(`有 ${result.identityConflicts} 个原子样本的类型或元素变化，已跳过。`);
            }
            coverage.replaceChildren(...issues.map(message=>el('span','swb-property-line',message)));
            badge(`${result.series.length} 条曲线`);
            status.textContent=`${result.series.length} 条曲线 · 实际读取 ${result.total} 帧`;
            show.hidden=false;
            if (canPresentResult(show)) openChart();
        } catch (error) {if (!disposed) status.textContent=stop.disabled ? '已取消计算。' : error.message;}
        finally {
            running=false;
            if (!disposed) {refreshActions();progress.hidden=stop.hidden=true;}
        }
    }
    function openChart() {
        if (!result || dialog.open) return;
        dialog.showModal(); repaint();
    }
    function repaint() {
        if (!dialog.open || !result) return;
        const series=result.series.filter(curve=>selected.has(curve.key));
        const xLabel=local(axes[result.xSource])+(result.xUnit ? ` (${result.xUnit})` : '');
        geometry=paintOutcarPlot(plot,{rows,axis:{label:xLabel,value:i=>result.x[i]},
            curves:series.map(curve=>({unit:result.name+(result.unit ? ` (${result.unit})` : ''),
                color:seriesColor(result.series.indexOf(curve)),value:i=>curve.values[i]})),
            active:result.x[cursor],breakBefore:()=>false});
        studio.disabled=exportButton.disabled=!selected.size;
        if (cursor===undefined) {detail.textContent='点击曲线图查看该帧的值和有效原子数。';return;}
        const step=result.steps[cursor];
        const frameNumber=result.start+cursor*result.stride+1;
        detail.replaceChildren(el('strong','',`帧 ${frameNumber}${Number.isSafeInteger(step) ? ' · Step '+step : ''}`),
            ...series.map(curve=>{
                const value=curve.values[cursor];
                return el('p','',`${curve.key==='selection' ? local(labels.selection) : curve.key} · ${Number.isFinite(value) ? number(value) : local('缺值')} · ${curve.valid[cursor]} / ${curve.members[cursor]}`);
            }));
    }
    function write() {
        if (disposed || !result || !selected.size || !save) return;
        return tableSave.write(()=>save('lammps-atom-properties',lammpsPropertyData(result,selected)));
    }
    syncGrouping(); refreshActions();
    return {panel,settingsFields,restore(value) {
        restoredProperty=value; rangeSet=Boolean(value) || rangeSet; formerGroup=grouping.value; nextRange++;
        if (value && [...property.options].some(option=>option.value===value)) property.value=value;
        syncGrouping();
    },update(available) {
        const before=count; count=available;
        start.max=end.max=Math.max(1,count);
        const current=frame();
        if (previousFrame!==current) {
            previousFrame=current;
            const fields=lammpsPropertyChoices(current?.lammpsProperties);
            if (fields.some(([key])=>!availableChoices.has(key))) {
                for (const [key,label] of fields) availableChoices.set(key,label);
                replaceOptions(property,[...availableChoices],restoredProperty || property.value);
                for (const option of property.options) if (option.value.startsWith('column:')) option.translate=false;
                if (property.value===restoredProperty) restoredProperty=undefined;
            }
        }
        if (panel.open && !rangeSet && count && count!==before) void useRun();
        refreshActions();
    },sourceChanged(note) {tableSave.reset();context.sourceChanged(note);if (running && !stop.disabled) stop.click();},
    dispose() {
        disposed=true;tableSave.reset();
        doc.defaultView.removeEventListener('rdt-language-change',tableSave.refresh);
        doc.defaultView.removeEventListener('rdt-language-change',repaint);
        observer?.disconnect();if (dialog.open) dialog.close();
    }};
}
