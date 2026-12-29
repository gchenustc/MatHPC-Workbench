import {openLogStudy} from './log-study.mjs';
import {rowPoint,matchesPoint} from './case-ledger.mjs';
import {actionIcon,plotWidthControl} from './analysis-ui.mjs';
import {showReview} from './result-review.mjs';
import {Groups,Tabs,getAxis,summarize,outcarDat,scfDat} from './vasp-output-series.mjs';
import {paintOutcarPlot,paintOutcarHistogram,plotColors} from './vasp-output-plot.mjs';
import {mountMdDiagnostics} from './vasp-md-view.mjs';
import {constantReferenceK,rescaleSchedule} from './vasp-md-evidence.mjs';
import {openRescaleTable} from './vasp-md-events-view.mjs';
import {mountVaspGeometry} from './vasp-geometry-view.mjs';
import {mountCaseCompare} from './vasp-run-compare.mjs';
import {figureStudioButton,mountFigureExport} from './analysis-figure.mjs';
import {mountContextHelp} from './context-help.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {readAnalysisState,writeAnalysisState,mountAnalysisPresets} from './analysis-presets.mjs';
import {observeCanvasResize} from './canvas-resize.mjs';
import {mountVaspStrainAudit} from './vasp-wb11-audit-view.mjs';

const kinds={static:'静态计算',md:'分子动力学',relaxation:'结构优化',other:'其他或未识别的任务'};
const refs={energy:'energy',relative:'energy',force:'force',atomForce:'force',pressure:'pressure',stress:'stress',
    volume:'cell',lattice:'cell',angle:'cell',magnetic:'magnetism',atomMag:'magnetism',temperature:'thermo',scf:'step',
    scfChange:'step',fermi:'fermi'};
const atomGroups={atomForce:'force',atomMag:'moment'};
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(9))) : '—';

export function mountVaspOutput(container,{path,sessionKey,close,reload,exportData,loadOszicar,request,follow,onAudit,
    caseLink,caseVersion,remember,compare,findCases,browseCases,openLinked,openElectronic,openPhonons,openElastic,saveChart,readConvergenceInputs,scanConvergenceCases}) {
    const doc=container.ownerDocument,win=doc.defaultView;
    const el=(tag,cls,text)=>{
        const node=doc.createElement(tag);
        if (cls) node.className=cls;
        if (text!==undefined) node.textContent=text;
        return node;
    };
    function button(name,click,primary=false) {
        const node=el('button',primary ? 'primary' : '',name);
        node.type='button'; node.addEventListener('click',click); return actionIcon(node,name);
    }
    function field(name,control,tip) {
        const label=el('label','vout-field'); label.append(el('span','',name),control);
        if (tip) help.add(label.firstElementChild,tip);
        return label;
    }
    const input=(type,options={})=>Object.assign(el('input'),{type},options);
    function options(select,list,value) {
        select.replaceChildren(...list.map(([key,label])=>Object.assign(el('option','',label),{value:key})));
        if (list.some(([key])=>String(key)===String(value))) select.value=String(value);
    }
    const root=el('section','vout');
    root.setAttribute('aria-label','VASP 计算分析');
    const help=mountContextHelp(root);
    const heading=el('header','vout-header'), title=el('div','vout-file'), headActions=el('div','vout-actions');
    const location=el('p','vout-path',path);
    location.title=path;
    title.append(el('h1','','VASP 计算分析'),location);
    const stop=button('停止读取',()=>{
        live.checked=false;follow?.();stop.disabled=true; status.textContent='正在停止读取…';
        void request('cancelOpen').catch(error=>{ status.textContent=error.message; });
    });
    const companion=button('补读同目录 OSZICAR',readCompanion);
    stop.disabled=companion.disabled=true;
    const live=input('checkbox',{checked:true});
    const compareButton=button('多算例对比',()=>comparison.open());
    compareButton.disabled=true;
    const followLabel=field('自动跟随输出',live,'定期检查 OUTCAR；新完成的步会加入曲线。');
    followLabel.classList.add('vout-check');
    if (openElectronic) headActions.append(button('能带与态密度',openElectronic));
    if (openPhonons) headActions.append(button('声子与动力学稳定性',openPhonons));
    if (openElastic) headActions.append(button('弹性性质',openElastic));
    const review=button('结果可信度检查',()=>{
        const current=run() || [...runs.values()].at(-1);
        const previous=runs.get(current?.id-1);
        const failedWithoutSteps=[...runs.values()].filter(item=>item.failed && !item.count && item!==current).map(item=>item.id);
        showReview(root,'VASP',{run:current,previous,rows:rows(),priorRows:dataset.get(previous?.id)?.rows,reading:scanning,failedWithoutSteps});
    });
    review.className='review-results';
    if(onAudit){
        const audit=button('输出核查',onAudit);
        audit.classList.add('rs-open-output-audit');
        headActions.append(audit);
    }
    headActions.append(review,compareButton,button('关闭分析',close));
    heading.append(title,headActions);
    const scan=el('section','vout-load'), status=el('p','vout-status','正在打开 OUTCAR…'), progress=el('progress');
    status.setAttribute('role','status'); progress.setAttribute('aria-label','OUTCAR 读取进度');
    scan.append(status,stop,progress);
    const metadata=el('section','vout-meta'), runSelect=el('select'), source=el('p','vout-caption');
    const params=el('section','vout-panel vout-parameters'), paramsText=el('dl','vout-readings');
    params.append(companion,paramsText);
    metadata.append(field('计算段',runSelect,'拼接或续算输出中的不同运行段可分别查看。'),source,followLabel,button('更新数据',reload));

    const tabs=el('nav','vout-tabs'); tabs.setAttribute('aria-label','分析项目');
    const chart=el('section','vout-chart'), chartHeader=el('header','vout-chart-head');
    const metric=el('select'), xAxis=el('select'), pressureUnit=el('select');
    options(pressureUnit,[['kbar','kbar'],['GPa','GPa']],'kbar');
    const pressureField=field('压力单位',pressureUnit), axisField=field('横坐标',xAxis);
    const manualDt=input('number',{min:0,step:'any',placeholder:'输入步长'});
    const manualField=field('步长 (fs/step)',manualDt,'OUTCAR 缺少有效 POTIM 时，输入该运行段的真实时间步长。');
    chartHeader.append(field('曲线内容',metric),axisField,manualField,pressureField);
    const chartTip=el('p','vout-caption'), canvas=el('canvas','vout-plot'), reading=el('p','vout-reading'), legend=el('div','vout-legend');
    canvas.tabIndex=0; canvas.setAttribute('aria-label','计算曲线，可拖动选择范围，点击查看记录');
    const from=input('number',{step:'any',placeholder:'起点'}), to=input('number',{step:'any',placeholder:'终点'});
    const range=el('div','vout-actions vout-range');
    const mdTool=button('区间对比与漂移',()=>diagnostics.open());
    let mdStudy;
    const equil=button('MD 平衡性检查',()=>{
        const current=run(),series=rows();
        mdStudy=openLogStudy(doc,{engine:'VASP',path,run:current,rows:series,segment:current.id,
            selection:from.value || to.value ? {start:series.indexOf(visibleRows[0]),stop:series.indexOf(visibleRows.at(-1)),
                count:visibleRows.length}:undefined,
            fields:curves.map(c=>c.key),axisKey:xAxis.value,manualDt:manualDt.valueAsNumber,pressureUnit:pressureUnit.value,
            note:notice,save:exportData,saveChart,locate:i=>{
                if(disposed || run()!==current || rows()!==series || !series[i])return;
                if(!visibleRows.includes(series[i])){from.value=to.value='';refreshChart();}
                selectRow(series[i]);
            }});
    });
    equil.dataset.mdLog='vasp';
    const peak=button('定位区间力峰',()=>{
        const largest=visibleRows.reduce((found,row)=>Number.isFinite(row.data.forceMax) &&
            (!found || row.data.forceMax>found.data.forceMax) ? row : found,null);
        if (largest) selectRow(largest);
    });
    equil.hidden=mdTool.hidden=peak.hidden=true;
    range.append(field('范围起点',from),field('范围终点',to),button('显示全部',()=>{from.value=to.value='';refreshChart();saveProfile();}),peak,mdTool,equil);
    const atomControls=el('div','vout-actions vout-atomic');
    const atomSource=el('select'),atom=input('number',{min:1,step:1,value:'1'}),element=el('select');
    options(atomSource,[['atom','单个原子'],['element','按元素平均']],'atom');
    const atomField=field('原子编号',atom), elementField=field('元素',element);
    const atomGo=button('生成原子曲线',calculateAtoms,true);
    const atomCancel=button('取消计算',()=>{
        atomCancel.disabled=true; void request('cancelAtoms').catch(error=>{atomStatus.textContent=error.message;});
    });
    const atomStatus=el('p','vout-caption'); atomStatus.setAttribute('role','status'); atomCancel.hidden=true;
    atomControls.append(field('原子范围',atomSource),atomField,elementField,atomGo,atomCancel,atomStatus);
    const aside=el('aside','vout-aside'), recordCard=el('section','vout-panel'), recordInfo=el('dl','vout-readings');
    const recordNumber=input('number',{min:1,step:1,placeholder:'离子步'});
    const recordNote=el('p','vout-caption'), recordJump=el('div','vout-actions'), recordActions=el('div','vout-actions');
    const goRecord=button('定位',()=>{
        const row=rows().find(row=>row.step===recordNumber.valueAsNumber);
        if (row) selectRow(row); else recordNote.textContent='该离子步暂无完整记录。';
    });
    recordJump.append(field('定位离子步',recordNumber),goRecord);
    const viewAtoms=button('原子力与磁矩表',()=>openDetail('atoms'));
    const viewStructure=button('查看该步结构',()=>void geometryView.open(active));
    const xdName=input('text',{placeholder:'同目录 XDATCAR',maxLength:4096});
    const goLink=button('定位到轨迹',()=>void visitLink());
    goLink.title='在结构工作台打开已匹配帧';
    const linkOptions=el('details','vout-link');
    linkOptions.append(el('summary','','指定 XDATCAR 路径'),field('轨迹路径',xdName,'默认使用 OUTCAR 同目录的 XDATCAR。可填文件名或远程绝对路径。'));
    const viewScf=button('单步 SCF 曲线',()=>openDetail('scf'));
    const viewRaw=button('核对原文',()=>openDetail('raw'));
    recordActions.append(viewStructure,goLink,viewAtoms,viewScf,viewRaw);
    recordCard.classList.add('vout-record');
    recordCard.append(recordJump,recordInfo,recordNote,recordActions,linkOptions);
    const caseControls=caseLink?.controls(doc,()=>{
        const index=active?.id-rows()[0]?.id;
        return rowPoint('VASP',activeRun,index,active,caseVersion?.());
    });
    const statsCard=el('section','vout-panel'),statsText=el('p','vout-caption'),histogram=el('canvas','vout-histogram');
    histogram.setAttribute('aria-label','所选时间范围的瞬时温度分布');
    const rangeStats=el('dl','vout-readings');
    statsCard.append(statsText,rangeStats,histogram);
    const exportCard=el('section','vout-panel'), exportMode=el('select');
    options(exportMode,[['curves','当前勾选曲线'],['summary','全部已识别的标量指标']],'curves');
    const save=button('导出 DAT',writeDat,true), saveInfo=el('p','vout-caption');
    saveInfo.setAttribute('role','status');
    exportCard.className='vout-export-tools';
    const studio=figureStudioButton(doc,()=>chartModel(),saveChart);
    studio.disabled=true;
    exportCard.append(field('数据列',exportMode),save,studio,
        mountFigureExport(doc,()=>chartModel(),saveChart,{studio:false}),saveInfo);
    aside.append(recordCard,statsCard,params);
    const inspector=mountPaneTabs(aside,'分析详情',[{name:'当前步',pane:recordCard},{name:'区间统计',pane:statsCard},
        {name:'运行参数',pane:params}],{activate:false,onSelect:index=>{if (index===1) updateStats();}});
    const compactRecord=el('p','vout-compact-record');
    compactRecord.setAttribute('aria-live','polite');
    chart.append(tabs,chartHeader,atomControls,legend,compactRecord,canvas,reading,chartTip,range,exportCard);
    if(caseControls)canvas.after(caseControls.bar);
    const columns=el('div','vout-columns'); columns.append(chart,aside);
    plotWidthControl(columns,chartHeader);
    const top=el('div','vout-top');top.append(heading,metadata,scan);
    const strainAudit=mountVaspStrainAudit(root);
    root.append(top,strainAudit.panel,columns);container.replaceChildren(root);
    metadata.hidden=columns.hidden=true;

    const dialog=el('dialog','vout-dialog'), dialogTitle=el('h2',''), dialogHead=el('header','vout-chart-head');
    dialogHead.append(dialogTitle,button('关闭详情',()=>dialog.close()));
    const dialogNote=el('p','vout-caption'); dialogNote.setAttribute('role','status');
    const detailControls=el('div','vout-actions'), pageStatus=el('span','vout-caption'), resultTable=el('div','vout-table');
    const scfCanvas=el('canvas','vout-plot'); scfCanvas.setAttribute('aria-label','该离子步的电子能量迭代曲线');
    const scfExport=button('导出单步 SCF DAT',writeScf),raw=el('pre','vout-raw');
    const scfMetric=el('select'); options(scfMetric,[['energy','电子能量'],['changes','能量变化']], 'energy');
    const scfControl=field('SCF 曲线',scfMetric); scfMetric.addEventListener('change',paintScf);
    const scfFigure=mountFigureExport(doc,()=>{
        if (!scfRows.length) return;
        const keys=scfMetric.value==='changes' ? [['delta','电子能量变化'],['eigenDelta','本征值能量变化']] : [['energy','电子能量']];
        return {kind:'vasp-scf-'+active.step,title:'第 '+active.step+' 步电子迭代',xLabel:'SCF 迭代',yLabel:'eV',
            curves:keys.map(([key,label],i)=>({label,color:plotColors[i],xUnit:'iteration',unit:'eV',
                x:scfRows.map(row=>row.iteration),y:scfRows.map(row=>row[key])}))};
    },saveChart);
    const previous=button('上一页',()=>void populateAtoms(detailPage-1));
    const next=button('下一页',()=>void populateAtoms(detailPage+1));
    detailControls.append(previous,next,pageStatus);
    dialog.append(dialogHead,dialogNote,detailControls,resultTable,scfControl,scfCanvas,scfExport,scfFigure,raw);
    root.append(dialog);

    const runs=new Map(), dataset=new Map(), byId=new Map(), imported=new Map(), choices=new Map(), manualSteps=new Map();
    const tabButtons=[];
    let activeRun,active,group='energy',geometry,visibleRows=[],axis,curves=[],stats,temperatureValues=[];
    const profileKey=sessionKey && 'rdt.vasp-session.v1:'+sessionKey;
    let pendingProfile=profileKey && readAnalysisState(win.localStorage,profileKey), linkBusy=false,lastSummary;
    let camera=pendingProfile?.camera;
    let scanning=true,disposed=false,renderTimer,brush,brushPaint,saving=false,loadingCompanion=false,atomic=false;
    let detailPage=0,detailVersion=0,scfRows=[],detailMode='',companionNote='',optionsKey='',previousLegend='';
    const run=()=>runs.get(activeRun);
    const rows=()=>dataset.get(activeRun)?.rows || [];
    const readValue=(row,key)=>row.data[key] ?? row.supplement?.[key];
    const geometryView=mountVaspGeometry(root,{el,button,input,field,request,
        camera:()=>camera,onCamera:value=>{camera=value;saveProfile();},onLink:atom=>visitLink(atom)});
    const physicalAxis=()=>getAxis(run(),'ps',rows()[0]?.step,manualDt.valueAsNumber);
    const diagnostics=mountMdDiagnostics(root,{el,button,input,field,options,exportData,getContext:()=>({
        rows:rows().slice(),run:run(),axis:physicalAxis(),pressureUnit:pressureUnit.value,visible:visibleRows
    }),saveChart});
    const comparison=mountCaseCompare(root,{el,input,options,field,button,load:compare,findCases,browseCases,exportData,saveChart,
        readInputs:readConvergenceInputs,scanCases:scanConvergenceCases,current:()=>({
        path,runs:[...runs.values()].filter(row=>row.count),records:[...byId.values()],selected:activeRun,manual:manualDt.valueAsNumber
    })});
    const presets=mountAnalysisPresets(doc,'vasp',{capture:()=>snapshot(false),restore:value=>{applyProfile(value);saveProfile();}});
    exportCard.insertBefore(presets,saveInfo);
    let eventDialog;
    const schedule=()=>!scanning && run()?.count===rows().length ? rescaleSchedule(run()) : undefined;
    function showRescale(event) {
        const opener=event.currentTarget,plan=schedule(),current=run();
        if (!plan || eventDialog?.open) return;
        eventDialog=openRescaleTable(root,{plan,rows:rows(),active,el,button,fmt,exportData,select:row=>{
            if (disposed || current!==run() || !row || rows()[row.step-1]!==row) return;
            if (!visibleRows.includes(row)) {from.value=to.value='';refreshChart();}
            selectRow(row);
        }});
        eventDialog.addEventListener('close',()=>{
            if (!disposed && opener.isConnected && !eventDialog?.open && !root.querySelector('dialog[open]'))
                opener.focus({preventScroll:true});
        },{once:true});
    }
    for (const [index,[name]] of Tabs.entries()) {
        const control=button(name,()=>{chooseTab(index);saveProfile();});
        tabButtons.push(control); tabs.append(control);
    }
    function setSelectRun() {
        const list=[...runs.values()].filter(row=>row.count);
        const ids=list.map(row=>row.id).join(',');
        if (optionsKey===ids) return;
        optionsKey=ids;
        options(runSelect,list.map(row=>[row.id,'第 '+row.id+' 段 · '+kinds[row.kind]]),activeRun);
        if (!activeRun && list.length) activate(list[0].id);
    }
    function activate(id) {
        activeRun=id; active=rows()[0];
        const current=run(), md=current.kind==='md';
        options(xAxis,md ? [['ps','时间 (ps)'],['fs','时间 (fs)'],['step','原始离子步']] : [['step','离子步']],md ? 'ps' : 'step');
        axisField.hidden=!md; manualDt.value=manualSteps.get(activeRun) ?? '';
        from.value=to.value=''; atom.max=current.settings.NIONS || 0;
        options(element,current.species.map((row,i)=>[i,(row.element || '类型 '+(i+1))+' · '+row.first+'–'+row.last]));
        chooseTab(md ? 4 : current.kind==='static' ? 5 : 0);
        renderRecord();
    }
    const atomKey=kind=>activeRun+'-'+kind;
    function available(key) {
        if (atomGroups[key]) return Boolean(imported.get(atomKey(atomGroups[key]))?.values.size);
        const flags=dataset.get(activeRun)?.keys;
        return Groups[key][2].some(([id])=>flags?.has(id==='energyDelta' ? 'toten' : id));
    }
    function chooseTab(index,wanted) {
        const sections=Tabs[index][1];
        group=sections.includes(wanted) ? wanted : sections.find(key=>available(key)) || sections[0];
        options(metric,sections.map(key=>[key,Groups[key][0]]),group);
        for (const [i,tab] of tabButtons.entries()) tab.setAttribute('aria-pressed',String(index===i));
        refreshChart();
    }
    function curvesFor(key) {
        const [_,unitBase,definitions]=Groups[key], kind=atomGroups[key], job=kind && imported.get(atomKey(kind));
        const scale=unitBase==='kbar' && pressureUnit.value==='GPa' ? .1 : 1;
        const unit=scale===.1 ? 'GPa' : unitBase;
        const flags=dataset.get(activeRun)?.keys, reference=rows()[0]?.data.toten;
        const referenceK=constantReferenceK(run()),plan=key==='temperature' ? schedule() : undefined;
        return definitions.flatMap(([id,label],i)=>{
            const shown=id==='temperatureTarget' ? Number.isFinite(referenceK) : id==='temperatureRescale' ? Boolean(plan)
                : kind ? job?.fields.has(i) : flags?.has(id==='energyDelta' ? 'toten' : id);
            if (!shown) return [];
            const value=row=>{
                if (job) {
                    const values=job.values.get(row.id);
                    return i<3 ? values?.vector[i] : values?.magnitude;
                }
                if (id==='temperatureRescale') return plan.target(row.step);
                const n=id==='temperatureTarget' ? referenceK : id==='energyDelta' ? row.data.toten-reference : readValue(row,id);
                return Number.isFinite(n) ? n*scale : undefined;
            };
            const marker=id==='temperatureRescale';
            return [{key:id,unit,pointsOnly:marker,label:(job ? job.label+' ' : '')+label,color:plotColors[i%plotColors.length],value}];
        });
    }
    function buildLegend() {
        const entries=curvesFor(group), choiceKey=activeRun+'|'+group;
        let selected=choices.get(choiceKey);
        if (!selected) {
            selected=new Set(group==='energy' ? ['toten','etotal'] : entries.map(row=>row.key));
            if (group==='temperature' && scanning) selected.add('temperatureRescale');
            if (entries.length) choices.set(choiceKey,selected);
        }
        const key=choiceKey+'|'+entries.map(row=>row.label+' '+row.unit).join('|');
        if (previousLegend!==key) {
            previousLegend=key;
            legend.replaceChildren(...entries.map(curve=>{
                const check=input('checkbox',{checked:selected.has(curve.key)});
                check.addEventListener('change',()=>{
                    if (check.checked) selected.add(curve.key); else selected.delete(curve.key);
                    refreshChart();
                });
                const label=el('label','vout-curve'), swatch=el('i');
                if (curve.pointsOnly) swatch.className='vout-event-marker';
                else swatch.style.background=curve.color;
                label.append(check,swatch,el('span','',curve.label));
                return label;
            }));
            if (group==='temperature' && schedule()) {
                const events=button('缩放与轨迹',showRescale);
                events.dataset.vaspRescale='';events.setAttribute('aria-haspopup','dialog');
                legend.append(events);
            }
        }
        curves=entries.filter(row=>selected.has(row.key));
    }
    function refreshChart() {
        if (disposed || !run()) return;
        const all=rows(), current=run();
        axis=getAxis(current,xAxis.value,all[0]?.step,manualDt.valueAsNumber);
        manualField.hidden=!axis.time || current.settings.POTIM>0;
        pressureField.hidden=!['pressure','stress'].includes(group);
        atomControls.hidden=!atomGroups[group];
        atomGo.disabled=atomic || !current.settings.NIONS || !all.length;
        elementField.hidden=atomSource.value!=='element'; atomField.hidden=!elementField.hidden;
        const min=from.valueAsNumber,max=to.valueAsNumber;
        visibleRows=all.filter(row=>{
            const x=axis.value(row);
            return Number.isFinite(x) && (!Number.isFinite(min) || x>=min) && (!Number.isFinite(max) || x<=max);
        });
        buildLegend();
        const notices=[];
        if (axis.time && !axis.dt) notices.push('填写当前计算段的真实步长后可显示时间曲线。');
        else if (axis.time) notices.push('第 '+axis.firstStep+' 步为时间零点 · '+fmt(axis.dt)+' fs/step · '+(current.settings.POTIM>0 ? 'OUTCAR POTIM' : '手动步长'));
        if (!available(group)) notices.push(atomGroups[group] ? '选择原子或元素，再生成所选范围的曲线。' : '当前计算段的 OUTCAR 未提供这项数据。');
        if (['magnetic','atomMag'].includes(group) && current.settings.noncollinear)
            notices.push(current.saxis ? '自旋坐标基 SAXIS '+current.saxis.join(' ') : '分量沿 OUTCAR 自旋坐标基。');
        const s=current.settings;
        if (group==='temperature' && !current.conflictingMdHeader && s.TEBEG>0 && s.TEEND>=0 && s.TEBEG!==s.TEEND)
            notices.push('TEBEG → TEEND · '+s.TEBEG+' → '+s.TEEND+' K');
        if (group==='scf' && s.NELM>0) notices.push('橙色标记为达到 NELM 且缺少明确收敛标记的记录');
        if (group==='force' && current.kind==='relaxation' && s.EDIFFG<0)
            notices.push('虚线为 |EDIFFG| 参考值，优化停止状态以原文为准');
        if (Number.isFinite(min) && Number.isFinite(max) && min>max) notices.push('范围起点应小于或等于终点。');
        chartTip.textContent=[visibleRows.length+' 个已确认记录',...notices].join(' · ');
        save.disabled=saving || !visibleRows.length || exportMode.value==='curves' && !curves.length;
        studio.disabled=!visibleRows.length || !curves.length;
        peak.hidden=group!=='force';
        peak.disabled=peak.hidden || !visibleRows.some(row=>Number.isFinite(row.data.forceMax));
        equil.hidden=mdTool.hidden=current.kind!=='md';
        equil.disabled=all.length<3;
        mdTool.disabled=!all.length || !physicalAxis().dt;
        temperatureValues=group==='temperature' ? visibleRows.map(row=>readValue(row,'temperature')) : [];
        stats=summarize(temperatureValues);
        if (inspector.current()===1) updateStats();
        draw();
    }
    function updateStats() {
        const series=curves.flatMap(curve=>{
            const values=summarize(visibleRows.map(curve.value));
            if (!values) return [];
            return [el('dt','',curve.label),el('dd','',fmt(values.mean)+' ± '+fmt(values.std)+' '+curve.unit+' · '+values.n+' 点')];
        });
        rangeStats.replaceChildren(...series);
        statsText.textContent=series.length ? '当前范围 · 均值 ± 标准差' : '当前范围没有可统计的曲线。';
        histogram.hidden=!stats;
        if (stats) paintOutcarHistogram(histogram,temperatureValues,stats);
    }
    function chartModel() {
        if (!axis || !visibleRows.length || !curves.length) return;
        const x=visibleRows.map(axis.value),gaps=visibleRows.map((row,i)=>i>0 && row.step!==visibleRows[i-1].step+1);
        const sourceRows=visibleRows.slice(),seriesCount=curves.length;
        const boardFrame=async(ci,i,signal)=>{
            const row=sourceRows[i];
            if(ci>=seriesCount||disposed||signal.aborted||!row?.tables.includes('force'))return;
            const {frame,line}=await request('geometry',{index:row.id});
            if(!signal.aborted&&!disposed)return {frame,label:'OUTCAR · '+row.step+' · L'+line};
        };
        return {boardFrame,title:Groups[group][0],kind:'vasp-'+group,xLabel:axis.label,yLabel:curves[0].unit,
            note:'运行段 '+activeRun+' · '+path.split('/').at(-1)+(axis.time ? ' · POTIM '+axis.dt+' fs/step' : ''),
            curves:curves.map(curve=>({label:curve.label,color:curve.color,x,gaps,y:visibleRows.map(curve.value),
                xUnit:axis.time?axis.unit:'step',unit:curve.unit,
                ...(curve.pointsOnly ? {pointsOnly:true,hollow:true} : {})}))};
    }
    function snapshot(includePosition=true) {
        if (!run()) return null;
        return {group,xAxis:xAxis.value,pressure:pressureUnit.value,from:from.value,to:to.value,
            manual:manualDt.value,atom:atom.value,atomSource:atomSource.value,element:element.value,
            selected:[...(choices.get(activeRun+'|'+group) || [])],live:live.checked,xd:xdName.value,
            ...(includePosition ? {run:activeRun,step:active?.step,camera} : {})};
    }
    function saveProfile() {
        if (!profileKey || !run() || pendingProfile || disposed) return;
        writeAnalysisState(win.localStorage,profileKey,snapshot());
    }
    function setOption(node,value) {
        if (value!=null && [...node.options].some(item=>item.value===String(value))) node.value=String(value);
    }
    function applyProfile(value) {
        if (!value || !run()) return;
        if (runs.get(value.run)?.count && value.run!==activeRun) {
            activate(value.run);runSelect.value=String(value.run);
        }
        const item=Tabs.findIndex(([,groups])=>groups.includes(value.group));
        if (item>=0) {
            choices.set(activeRun+'|'+value.group,new Set(Array.isArray(value.selected) ? value.selected : []));
            previousLegend='';chooseTab(item,value.group);
        }
        setOption(xAxis,value.xAxis);setOption(pressureUnit,value.pressure);
        setOption(atomSource,value.atomSource);setOption(element,value.element);
        for (const [control,text] of [[from,value.from],[to,value.to],[manualDt,value.manual],[atom,value.atom],[xdName,value.xd]])
            if (typeof text==='string') control.value=text;
        if (typeof value.manual==='string') manualSteps.set(activeRun,value.manual);
        if (typeof value.live==='boolean') live.checked=value.live;
        active=rows().find(row=>row.step===value.step) || active || rows()[0];
        refreshChart();renderRecord();
    }
    function restorePending() {
        if (!pendingProfile || !run()) return;
        const saved=pendingProfile,target=saved.run && dataset.get(saved.run);
        if (scanning && saved.step && (!target || target.rows.at(-1)?.step<saved.step)) return;
        pendingProfile=null;applyProfile(saved);
    }
    function draw() {
        const current=run();
        if (!axis || disposed || !current) return;
        const s=current.settings;
        const warning=group==='scf' && s.NELM>0 ? row=>!row.scfConverged && row.data.scfCount>=s.NELM : null;
        const guide=group==='force' && current.kind==='relaxation' && s.EDIFFG<0 ? Math.abs(s.EDIFFG) : undefined;
        geometry=paintOutcarPlot(canvas,{rows:visibleRows,axis,curves,active:active && axis.value(active),
            brush:brush && [brush.start,brush.end],warning,guide});
        if (stats) paintOutcarHistogram(histogram,temperatureValues,stats);
    }
    win.addEventListener('rdt-language-change',draw);
    function renderMetadata() {
        const current=run();
        if (!current) return;
        const s=current.settings, warnings=[];
        if (current.missingSteps) warnings.push('缺 '+current.missingSteps+' 个离子步记录');
        if (current.partial) warnings.push('存在不完整输出');
        const ending=current.ionicConverged ? '达到结构优化停止条件'
            : current.finished && current.kind==='relaxation' && rows().at(-1)?.step>=s.NSW ? '达到设定的离子步上限'
            : current.finished ? '日志记录了结束时间' : scanning ? '正在读取' : '日志未记录正常结束';
        source.textContent=['VASP '+(current.version || '版本未识别'),kinds[current.kind],s.NIONS ? s.NIONS+' 个原子' : '',
            current.count+' 步',rows().length ? '最新第 '+rows().at(-1).step+' 步' : '',ending,...warnings,companionNote].filter(Boolean).join(' · ');
        paramsText.replaceChildren(...Object.entries(s).filter(([key])=>key!=='noncollinear').flatMap(([key,value])=>
            [el('dt','',key),el('dd','',String(value))]));
        companion.disabled=loadingCompanion || scanning || !current.count || !loadOszicar;
    }
    function renderRecord() {
        const current=run(),row=active;
        caseControls?.reset();
        viewAtoms.disabled=!row?.tables.length; viewScf.disabled=viewRaw.disabled=!row;
        viewStructure.disabled=!row?.tables.includes('force');
        viewStructure.title=viewStructure.disabled ? '这一步需要完整的 OUTCAR 位置与力表。' : '';
        linkOptions.hidden=goLink.hidden=!openLinked;goLink.disabled=linkBusy || viewStructure.disabled;
        if (!row) { recordInfo.replaceChildren();compactRecord.textContent='';return; }
        recordNumber.value=String(row.step); recordNumber.max=String(rows().at(-1)?.step || row.step);
        const items=[['原始离子步',row.step],['时间',axis?.time && axis.dt ? fmt(axis.value(row))+' '+axis.unit : '—'],
            ['自由能 TOTEN',fmt(row.data.toten)+' eV'],['最大力',Number.isFinite(row.data.forceMax) ? fmt(row.data.forceMax)+' eV/Å · #'+row.data.forceAtom : '—'],
            ['压力',Number.isFinite(row.data.pressure) ? fmt(row.data.pressure*(pressureUnit.value==='GPa' ? .1 : 1))+' '+pressureUnit.value : '—'],
            ['温度',Number.isFinite(readValue(row,'temperature')) ? fmt(readValue(row,'temperature'))+' K' : '—'],
            ['SCF',row.scfConverged ? '已记录收敛 · '+row.data.scfCount+' 次'
                : row.data.scfCount>=current?.settings.NELM ? '达到迭代上限 · '+row.data.scfCount+' 次'
                : row.data.scfCount ? row.data.scfCount+' 次 · 无明确收敛标记' : '—']];
        const targetK=schedule()?.target(row.step);
        if (Number.isFinite(targetK)) items.push(['缩放目标估算',fmt(targetK)+' K']);
        recordInfo.replaceChildren(...items.flatMap(([name,value])=>[el('dt','',name),el('dd','',String(value))]));
        compactRecord.textContent=['第 '+row.step+' 步',...items.slice(1,6).filter(([,value])=>value!=='—' && !value.startsWith('—'))
            .map(([name,value])=>name+' '+value)].join(' · ');
        recordNote.textContent=[row.partial ? '该步有不完整数据块。' : '',row.supplemented?.length ? '含已核对的 OSZICAR 补充数据。' : '',
            row.companion?.conflict ? '此步的 OUTCAR 与 OSZICAR 能量不一致。' : '',row.companion?.disagrees?.length ?
            '部分辅助数据有差异，可核对原文。' : ''].filter(Boolean).join(' ');
    }
    function selectRow(row) {active=row;inspector.select(0);renderRecord();draw();saveProfile();}
    function notice(text) {scan.hidden=false;status.textContent=text;}
    async function visitLink(atom) {
        if (linkBusy || !openLinked || !active?.tables.includes('force')) return;
        linkBusy=true;renderRecord();notice('正在核对轨迹的步号、晶胞和原子坐标…');
        try {
            await openLinked(active,run(),atom,xdName.value.trim(),!scanning && runs.size===1);
            if (!disposed) notice('已打开匹配的 XDATCAR 帧。');
        }
        catch (error) {if (!disposed) notice(error.message);}
        finally {linkBusy=false;if (!disposed) renderRecord();}
    }
    function at(event) {
        if (!geometry) return;
        const rect=canvas.getBoundingClientRect(), {left,top,w,h,xmin,xmax,xs}=geometry;
        const x=event.clientX-rect.left, y=event.clientY-rect.top;
        const target=xmin+(xmax-xmin)*Math.max(0,Math.min(1,(x-left)/w));
        let lo=0,hi=xs.length-1;
        while (lo<hi) {const mid=Math.floor((lo+hi)/2); if (xs[mid]<target) lo=mid+1; else hi=mid;}
        const i=lo>0 && Math.abs(xs[lo-1]-target)<=Math.abs(xs[lo]-target) ? lo-1 : lo;
        return {target,row:visibleRows[i],inside:x>=left && x<=left+w && y>=top && y<=top+h};
    }
    canvas.addEventListener('pointerdown',event=>{
        const point=at(event);
        if (event.button!==0 || brush || !point?.inside) return;
        brush={id:event.pointerId,x:event.clientX,start:point.target,end:point.target};
        canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener('pointermove',event=>{
        const point=at(event);
        if (!point) return;
        if (brush?.id===event.pointerId) {
            brush.end=point.target;
            if (brushPaint===undefined) brushPaint=win.requestAnimationFrame(()=>{
                brushPaint=undefined;
                draw();
            });
        }
        if (!point.inside || !point.row) return;
        reading.textContent=['第 '+point.row.step+' 步',axis.time ? fmt(axis.value(point.row))+' '+axis.unit : '',
            ...curves.map(curve=>curve.label+' '+fmt(curve.value(point.row))+' '+curve.unit)].filter(Boolean).join(' · ');
    });
    canvas.addEventListener('pointerleave',()=>{reading.textContent='';});
    function clearBrush() {
        brush=null;
        if (brushPaint!==undefined) win.cancelAnimationFrame(brushPaint);
        brushPaint=undefined;
    }
    function cancelBrush(event) {
        if (brush?.id!==event.pointerId) return;
        clearBrush();draw();
    }
    canvas.addEventListener('pointercancel',cancelBrush);
    canvas.addEventListener('lostpointercapture',cancelBrush);
    canvas.addEventListener('pointerup',event=>{
        if (brush?.id!==event.pointerId) return;
        const old=brush,point=at(event);clearBrush();
        if (point && Math.abs(event.clientX-old.x)>7) {
            const limits=[old.start,point.target].sort((a,b)=>a-b);
            const hit=geometry.xs.filter(x=>x>=limits[0] && x<=limits[1]);
            if (hit.length) {from.value=String(hit[0]);to.value=String(hit.at(-1));refreshChart();saveProfile();}
            else if (point.row) selectRow(point.row);
            else draw();
        } else if (point?.row) selectRow(point.row);
        else draw();
    });
    canvas.addEventListener('keydown',event=>{
        const direction=event.key==='ArrowLeft' ? -1 : event.key==='ArrowRight' ? 1 : 0;
        if (!direction || !visibleRows.length) return;
        event.preventDefault();
        const i=visibleRows.indexOf(active);
        selectRow(visibleRows[Math.min(visibleRows.length-1,Math.max(0,i+direction))]);
    });

    async function readCompanion() {
        loadingCompanion=true; renderMetadata();
        try {
            const outcome=await loadOszicar();
            if (disposed) return;
            if (outcome.patches.length) eventDialog?.close();
            for (const patch of outcome.patches) {
                const row=byId.get(patch.id);
                if (!row) continue;
                row.supplement=patch.data; row.companion=patch.companion; row.supplemented=patch.supplemented;
            }
            if (outcome.patches.length) for (const data of dataset.values()) {
                data.keys.clear();
                for (const row of data.rows) for (const [key,value] of Object.entries({...row.data,...row.supplement}))
                    if (Number.isFinite(value)) data.keys.add(key);
            }
            companionNote=outcome.message || 'OSZICAR 核对 '+outcome.verified+' 步 · 冲突 '+outcome.conflicts+' 项 · 未匹配 '+outcome.unconfirmed+' 步';
            refreshChart(); renderRecord();
        } catch (error) { if (!disposed) companionNote=error.message; }
        finally {loadingCompanion=false;if (!disposed) renderMetadata();}
    }
    async function calculateAtoms() {
        const kind=atomGroups[group], current=run();
        if (!kind || !current || atomic || !visibleRows.length) {
            atomStatus.textContent='请先选定原子和图表范围。'; return;
        }
        const scope=atomSource.value==='element' ? current.species[Number(element.value)] : {first:atom.valueAsNumber,last:atom.valueAsNumber};
        if (!scope || !Number.isSafeInteger(scope.first) || scope.first<1 || scope.last>current.settings.NIONS) {
            atomStatus.textContent='请输入有效的原子编号。'; return;
        }
        const key=atomKey(kind),{first,last}=scope,start=visibleRows[0].step,end=visibleRows.at(-1).step;
        const label=first===last ? '#'+first : (scope.element || '该元素')+' 平均';
        atomic=true; atomCancel.hidden=false; atomCancel.disabled=false;
        atomStatus.textContent='正在读取原子表…'; refreshChart();
        try {
            const result=await request('atoms',{runId:current.id,kind,first,last,start,end},({done,total})=>{
                if (!disposed && !atomCancel.disabled) atomStatus.textContent='已检查 '+done+' / '+total+' 步';
            });
            if (disposed) return;
            if (atomCancel.disabled) { atomStatus.textContent='已取消原子曲线计算。'; return; }
            if (!result.values.length) {atomStatus.textContent='所选范围没有对应原子表。'; return;}
            const fields=new Set();
            for (const row of result.values) {
                row.vector.forEach((v,i)=>{if (Number.isFinite(v)) fields.add(i);});
                if (Number.isFinite(row.magnitude)) fields.add(3);
            }
            imported.set(key,{label,fields,start,end,values:new Map(result.values.map(row=>[row.id,row]))});
            choices.delete(current.id+'|'+(kind==='force' ? 'atomForce' : 'atomMag')); previousLegend='';
            atomStatus.textContent=label+' · 第 '+start+'–'+end+' 步 · '+result.values.length+' 步有数据';
        } catch (error) {if (!disposed) atomStatus.textContent=error.message;}
        finally {atomic=false;atomCancel.hidden=true;if (!disposed) refreshChart();}
    }
    async function writeDat() {
        if (saving || !axis || !visibleRows.length) return;
        const selected=exportMode.value==='curves' ? curves : Object.keys(Groups).filter(key=>!atomGroups[key]).flatMap(curvesFor);
        if (exportMode.value==='summary' && dataset.get(activeRun)?.keys.has('forceAtom'))
            selected.push({key:'forceAtom',unit:'',value:row=>row.data.forceAtom});
        if (!selected.length) return;
        saving=true; refreshChart();
        try {
            const name='vasp-'+(exportMode.value==='summary' ? 'summary' : group);
            const result=await exportData(name,outcarDat(visibleRows,axis,selected));
            if (!disposed) saveInfo.textContent=result?.cancelled ? '已取消保存。' : '已保存 DAT。';
        } catch (error) {if (!disposed) saveInfo.textContent=error.message;}
        finally {saving=false;if (!disposed) refreshChart();}
    }
    async function writeScf() {
        if (!scfRows.length || !active) return;
        scfExport.disabled=true;
        try {
            const result=await exportData('vasp-scf-'+active.step,scfDat(scfRows,active.step));
            if (!disposed) dialogNote.textContent=result?.cancelled ? '已取消保存。' : '已保存 SCF DAT。';
        } catch (error) {if (!disposed) dialogNote.textContent=error.message;}
        finally {if (!disposed) scfExport.disabled=false;}
    }
    function paintScf() {
        if (!scfRows.length || scfCanvas.hidden) return;
        const series=scfMetric.value==='changes' ? ['delta','eigenDelta'] : ['energy'];
        paintOutcarPlot(scfCanvas,{rows:scfRows.map(row=>({...row,step:row.iteration})),
            axis:{value:row=>row.iteration,label:'电子迭代次数'},
            curves:series.map((key,i)=>({color:plotColors[i],unit:'eV',value:row=>row[key]}))});
    }
    async function populateAtoms(page) {
        if (!active || page<0) return;
        const token=++detailVersion,first=page*30+1;
        previous.disabled=next.disabled=true;
        try {
            const detail=await request('detail',{index:active.id,first,last:first+29});
            if (disposed || token!==detailVersion) return;
            detailPage=page;
            const grid=el('table'),header=el('tr'),thead=el('thead'),body=el('tbody');
            const vector=run()?.settings.noncollinear || active.tables.includes('my') || active.tables.includes('mz');
            const names=['原子','元素','Fx (eV/Å)','Fy (eV/Å)','Fz (eV/Å)','|F| (eV/Å)',
                ...(vector ? ['自旋 1 (μB)','自旋 2 (μB)','自旋 3 (μB)'] : ['投影磁矩 (μB)'])];
            header.append(...names.map(name=>el('th','',name))); thead.append(header);
            for (const atom of detail.atoms) {
                const row=el('tr'),v=atom.force || [undefined,undefined,undefined], moment=vector ? atom.moment : atom.moment.slice(0,1);
                const idCell=el('td','',atom.force ? undefined : String(atom.id));
                if (atom.force) idCell.append(button('#'+atom.id,()=>{
                    dialog.close(); void geometryView.open(active,atom.id);
                }));
                row.append(idCell,...[atom.element || '—',...v.map(fmt),fmt(atom.force && Math.hypot(...atom.force)),...moment.map(fmt)]
                    .map(text=>el('td','',text)));
                body.append(row);
            }
            grid.append(thead,body); resultTable.replaceChildren(grid);
            pageStatus.textContent=first+'–'+Math.min(first+29,detail.count)+' / '+detail.count+' 个原子';
            previous.disabled=page===0; next.disabled=first+29>=detail.count;
            dialogNote.textContent='按 OUTCAR 原始原子编号排列。';
        } catch (error) {if (!disposed && token===detailVersion) dialogNote.textContent=error.message;}
    }
    async function openDetail(mode) {
        if (!active || dialog.open) return;
        const token=++detailVersion,row=active;
        detailMode=mode; scfRows=[]; raw.textContent='';
        dialogTitle.textContent='第 '+row.step+' 步 · '+({atoms:'原子数据',scf:'电子自洽迭代',raw:'输出原文'})[mode];
        detailControls.hidden=resultTable.hidden=mode!=='atoms';
        scfCanvas.hidden=scfControl.hidden=scfExport.hidden=mode!=='scf';
        scfFigure.hidden=!saveChart || mode!=='scf';
        scfMetric.value='energy';
        scfExport.disabled=true; raw.hidden=mode!=='raw'; resultTable.replaceChildren();
        dialogNote.textContent='正在读取该步…'; dialog.showModal();
        if (mode==='atoms') {await populateAtoms(0);return;}
        try {
            const copy=await request(mode==='scf' ? 'scf' : 'raw',{index:row.id,group:refs[group]});
            if (disposed || token!==detailVersion) return;
            if (mode==='scf') {
                scfRows=copy.iterations;
                const hasEnergy=scfRows.some(row=>Number.isFinite(row.energy));
                scfCanvas.hidden=!hasEnergy; scfExport.disabled=!scfRows.length;
                dialogNote.textContent=copy.source+' · '+scfRows.length+' 个电子迭代记录'+(hasEnergy ? '' : ' · 此步未输出逐迭代能量');
                paintScf();
            } else {
                raw.textContent=copy+(row.companion ? '\n\nOSZICAR 第 '+row.companion.line+' 行\n'+row.companion.text : '');
                dialogNote.textContent='以原文行号核对该离子步。';
            }
        } catch (error) {if (!disposed && token===detailVersion) dialogNote.textContent=error.message;}
    }
    runSelect.addEventListener('change',()=>activate(Number(runSelect.value)));
    live.addEventListener('change',()=>follow?.());
    root.addEventListener('change',saveProfile);
    metric.addEventListener('change',()=>{group=metric.value;refreshChart();});
    xAxis.addEventListener('change',()=>{from.value=to.value='';refreshChart();renderRecord();});
    manualDt.addEventListener('change',()=>{manualSteps.set(activeRun,manualDt.value);refreshChart();renderRecord();});
    pressureUnit.addEventListener('change',()=>{refreshChart();renderRecord();});
    for (const control of [from,to,exportMode,atomSource]) control.addEventListener('change',refreshChart);
    recordNumber.addEventListener('keydown',event=>{if (event.key==='Enter') goRecord.click();});
    dialog.addEventListener('close',()=>{if (!dialog.open) {detailVersion++;detailMode='';}});
    const stopCanvasResize=observeCanvasResize([canvas,scfCanvas,histogram],()=>{
        draw(); if (detailMode==='scf' && dialog.open) paintScf();
    });
    inspector.select(0);

    function update() {
        if (disposed) return;
        setSelectRun();
        const ready=Boolean(run());
        metadata.hidden=columns.hidden=!ready;
        compareButton.disabled=!ready || !compare;
        if (ready) {renderMetadata();refreshChart();renderRecord();restorePending();}
    }
    return {
        batch(batch) {
            if (batch.reset || Number.isSafeInteger(batch.replaceFrom)) {
                pendingProfile ||= snapshot();
                const cutoff=batch.reset ? 0 : batch.replaceFrom;
                imported.clear();previousLegend='';
                for (const [id] of byId) if (id>=cutoff) byId.delete(id);
                for (const [key,data] of dataset) {
                    data.rows=data.rows.filter(row=>row.id<cutoff);
                    data.keys=new Set(data.rows.flatMap(row=>Object.keys({...row.data,...row.supplement})));
                    if (!data.rows.length) {dataset.delete(key);runs.delete(key);}
                }
                if (batch.reset) runs.clear();
                if (active && active.id>=cutoff) active=dataset.get(activeRun)?.rows.at(-1);
                if (batch.reset) {activeRun=undefined;active=undefined;optionsKey='';}
            }
            for (const run of batch.runs) runs.set(run.id,run);
            for (const row of batch.records) {
                if (!dataset.has(row.run)) dataset.set(row.run,{rows:[],keys:new Set()});
                const data=dataset.get(row.run);
                data.rows.push(row); byId.set(row.id,row);
                for (const [key,value] of Object.entries(row.data)) if (Number.isFinite(value)) data.keys.add(key);
            }
            if (!activeRun && batch.records.length) update();
            else if (renderTimer===undefined) renderTimer=win.setTimeout(()=>{renderTimer=undefined;update();},260);
        },
        reading(){eventDialog?.close();scanning=true;scan.hidden=stop.hidden=progress.hidden=false;stop.disabled=false;},
        following:()=>live.checked,
        notice,
        focusRecord(target){
            const row=dataset.get(target.run)?.rows[target.index];
            const point=rowPoint('VASP',target.run,target.index,row,{...caseVersion?.(),metric:target.metric});
            if(!matchesPoint(target,point))return caseLink?.missing();
            if(activeRun!==target.run){activate(target.run);runSelect.value=String(target.run);}
            from.value=to.value='';brush=null;refreshChart();
            selectRow(row);
            if(target.action==='raw')void openDetail('raw');
            else if(target.action==='frame'){
                if(row.tables.includes('force'))void geometryView.open(row);
                else notice('这一步需要完整的 OUTCAR 位置与力表。');
            }
        },
        focusFrame(match,atomId,configuration) {
            const row=byId.get(match.id);
            if (!row) return;
            if (match.run!==activeRun) {activate(match.run);runSelect.value=String(match.run);}
            if (Number.isSafeInteger(atomId)) {atom.value=String(atomId);atomSource.value='atom';}
            selectRow(row);
            notice('已匹配 XDATCAR 配置 '+configuration+' · OUTCAR 第 '+row.step+' 步');
            if (atomId && row.tables.includes('force')) void geometryView.open(row,atomId);
        },
        progress({loaded,total}) {
            if (!scanning || stop.disabled) return;
            progress.max=total; progress.value=loaded;
            status.textContent='正在索引 OUTCAR · '+Math.floor(loaded*100/total)+'% · 已确认 '+byId.size+' 步';
        },
        done(error,mode) {
            const first=!lastSummary;
            scanning=false;stop.hidden=progress.hidden=true;
            const prefix=({cached:'已复用索引 · ',append:'已索引追加部分 · ',replace:'源文件变化，已重建索引 · '})[mode] || '';
            scan.hidden=!error && byId.size>0 && !prefix;
            status.textContent=error ? error.message : prefix+'已读取 '+byId.size+' 步'+(byId.size ? '' : ' · 未找到完整的离子步记录');
            update();saveProfile();
            if (!error && run()) {
                const current=run(),last=rows().at(-1);
                const summary=kinds[current.kind]+' · '+(current.finished ? '已记录作业结束' : '已读取输出')+
                    ' · 第 '+(last?.step || 0)+' 步'+(Number.isFinite(readValue(last || {data:{}},'temperature')) ? ' · '+fmt(readValue(last,'temperature'))+' K' : '');
                if (summary!==lastSummary) {lastSummary=summary;remember?.(summary);}
            }
            if (first && !error && run()?.kind==='static' && active) void openDetail('scf');
        },
        dispose() {
            win.removeEventListener('rdt-language-change',draw);
            clearBrush();
            saveProfile();disposed=true;win.clearTimeout(renderTimer);stopCanvasResize();help.dispose();
            eventDialog?.close();mdStudy?.close();diagnostics.dispose();geometryView.dispose();comparison.dispose();strainAudit.dispose();if (dialog.open) dialog.close();
        }
    };
}
