import {actionIcon,plotWidthControl} from './analysis-ui.mjs';
import {afterReferenceRead,usableReference} from './vasp-reference-health.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {tableExportGroup} from './save-receipt.mjs';
import {mountAnalysisPresets,captureFields,applyFields,readAnalysisState,writeAnalysisState} from './analysis-presets.mjs';
import {mountContextHelp} from './context-help.mjs';
import {bandPath,observedGap} from './vasp-electronic.mjs';
import {buildDosSeries,samplingName,sourceCheck} from './vasp-electronic-series.mjs';
import {projectionSites,projectionsOverlap} from './orbital-map.mjs';
import {showBandMass} from './band-mass-view.mjs';
import {mountDosGrid} from './vasp-dos-grid-view.mjs';
import {mountDosRows} from './vasp-electronic-dos.mjs';
import {electronicPreviewSize,mountElectronicInteraction} from './vasp-electronic-interaction.mjs';
import {mountElectronicSources} from './vasp-electronic-sources.mjs';
import {electronicFigure,electronicDat} from './vasp-electronic-figure.mjs';
import {originDosTable} from './vasp-electronic-origin.mjs';
import {mountDosIntegral} from './vasp-electronic-quantities.mjs';
import {mountBandComparison} from './vasp-band-comparison.mjs';
import {mountVacuumView} from './vasp-vacuum-view.mjs';
import {mountVaspSpinAudit} from './vasp-wb11-audit-view.mjs';
import {manualVacuumWindow,vacuumSurfaces} from './vasp-locpot.mjs';
import {alignmentNote,calculationKey,companionPath,groupElectronicSources,mountElectronicAlignment,
    mountElectronicBandEdges,referenceLabel} from './vasp-electronic-comparison.mjs';

const fmt=n=>Number.isFinite(n) ? String(Number(n.toPrecision(8))) : '—';
const base=path=>path.split('/').at(-1);
const choices=['tot','s','p','d','f','px','py','pz','dxy','dyz','dz2','dxz','dx2-y2'];

export function mountElectronic(container,{folder,initial,resolve,load,close,candidates,discover,saveData,saveChart,sessionIdentity,materials}) {
    const doc=container.ownerDocument;
    const tr=(zh,en)=>String(doc.defaultView.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en')?en:zh;
    const el=(tag,cls,text)=>{
        const node=doc.createElement(tag);
        if (cls) node.className=cls;
        if (text) node.textContent=text;
        return node;
    };
    const input=(type,props={})=>Object.assign(el('input'),{type,...props});
    const root=el('section','vout electronic');
    root.setAttribute('aria-label','VASP 电子结构');
    const help=mountContextHelp(root);
    const button=(label,fn,cls='')=>actionIcon(Object.assign(el('button',cls,label),{type:'button',onclick:fn}),label);
    const text=value=>doc.defaultView.rdtLocale?.text?.(value)??value;
    const datGroup=()=>tableExportGroup({button,saveData,tr,text},el('p','vout-caption'));
    const data=datGroup(),gridData=datGroup(),integralData=datGroup(),comparisonData=datGroup(),vacuumData=datGroup();
    const spectra=[data,gridData,integralData,comparisonData];
    const edited=()=>spectra.forEach(group=>group.edited());
    function redraw(){edited();render();}
    function field(label,node,tip) {
        const box=el('label','vout-field'),span=el('span','',label);
        box.append(span,node);
        help.add(span,tip);
        return box;
    }
    function options(node,entries,preferred) {
        node.replaceChildren(...entries.map(([value,label])=>Object.assign(el('option','',label),{value})));
        if (entries.some(([value])=>value===preferred)) node.value=preferred;
        return node;
    }
    const select=(entries,preferred)=>options(el('select'),entries,preferred);
    const details=(label,children,open=false)=>{
        const node=el('details','electronic-card');node.open=open;
        node.append(el('summary','',label),...children);
        return node;
    };
    function notice(text) {status.textContent=text;}
    const top=el('header','vout-header'), heading=el('div','vout-file');
    const status=el('p','vout-status');status.setAttribute('role','status');
    const sourcePath=el('p','vout-path',folder);sourcePath.title=folder;
    heading.append(el('h1','','VASP 电子结构'),sourcePath);
    const reload=button('读取数据',()=>void refresh(), 'primary');
    const stop=button('取消读取',()=>active?.abort());
    stop.hidden=true;
    const topControls=el('div','vout-actions');
    if(materials)topControls.append(button('内置电子分析',()=>materials('vaspkit')),button('COHP',()=>materials('cohp')));
    topControls.append(reload,stop,button('关闭电子结构',close));
    top.append(heading,topControls);
    const main=el('div','electronic-columns'), plotSide=el('section','vout-panel electronic-chart'), controls=el('aside','electronic-controls');
    const preview=el('img','electronic-preview');preview.alt='VASP 能带与态密度图';preview.hidden=true;
    const plot=el('div','electronic-plot');plot.hidden=true;
    const hoverStatus=el('p','electronic-hover');
    const selectionStatus=el('p','electronic-sample');selectionStatus.setAttribute('aria-live','polite');
    const interaction=mountElectronicInteraction({doc,plot,figure:preview,hoverStatus,selectionStatus,
        onRange:(lo,hi)=>{lower.value=String(lo);upper.value=String(hi);redraw();}});
    const readout=el('p','electronic-summary');readout.setAttribute('aria-live','polite');
    const flags=el('ul','electronic-notes');
    const bandEdges=mountElectronicBandEdges({el,button,locate:locateBandEdge});
    const mode=select([['joint','能带 + DOS'],['band','能带'],['dos','DOS']],'joint');
    const spin=select([['all','全部'],['up','上'],['down','下']],'all');
    const lower=input('number',{step:'any',placeholder:'自动'}),upper=input('number',{step:'any',placeholder:'自动'});
    const chartTools=el('div','vout-actions electronic-toolbar');
    chartTools.append(field('图表',mode),field('起始能量 (eV)',lower),field('结束能量 (eV)',upper),field('能带自旋',spin),
        button('重置能量范围',()=>{lower.value='';upper.value='';redraw();}));
    let massDialog;
    const massButton=button('方向有效质量',()=>{
        if(!model?.band || active || disposed)return;
        massDialog?.close();
        massDialog=showBandMass(doc,{model,incar,picked:interaction.picked(),locate:locateBandEdge,saveData,saveChart});
    });
    massButton.dataset.rs='em-open';massButton.disabled=true;
    const quickProject=button('轨道着色',()=>{
        projectPanel.open=true;projectPanel.scrollIntoView({block:'nearest'});
        projectAtoms.focus({preventScroll:true});
    });
    quickProject.dataset.rs='ep-open';
    chartTools.append(quickProject,massButton);
    const hasDos=()=>canExport() && !!model?.dos.length;
    const bandDat=data.action('导出能带 DAT','bands',()=>electronicDat('band',model),()=>canExport() && !!model?.band);
    const dosDat=data.action('导出 DOS DAT','dos',()=>electronicDat('dos',model),hasDos);
    const originGrid=select([['native','原始采样点'],['first','插值到首条曲线网格']],'native');
    originGrid.addEventListener('change',data.edited);
    const originDat=data.action('保存 Origin DAT','dos-origin',()=>originDosTable(model,originGrid.value),hasDos);
    const originBox=details('导出 Origin 多列 DAT',[field('能量网格',originGrid,
        '原始采样保留每条曲线的能量点。插值使用第一条可见曲线的网格，超出其他曲线范围的单元格留空。'),originDat]);
    const resultTools=el('footer','rdt-result-footer');
    const figureExport=mountFigureExport(doc,()=>{
        const current=canExport() && model;
        return current && {kind:'electronic-'+current.mode,renderSvg:settings=>electronicFigure(current,settings)};
    },saveChart,{studio:false});
    resultTools.append(bandDat,dosDat,originBox,figureExport,data.note);
    const sourceHint=el('p','vout-caption is-source-mismatch electronic-preview-note');
    sourceHint.setAttribute('role','status');
    const grid=mountDosGrid({el,button,tr,dat:gridData});
    const integral=mountDosIntegral({el,button,field,dat:integralData});
    integral.view.hidden=true;
    const comparison=mountBandComparison({el,button,field,select,dat:comparisonData,saveChart,doc,update:()=>render()});
    const vacuum=mountVacuumView({el,button,field,select,doc,initialPath:initial.locpot,load:loadPotential,
        apply:applyVacuumReference,dat:vacuumData,saveChart,notice});
    plotWidthControl(main,chartTools);
    plotSide.append(chartTools,sourceHint,plot,hoverStatus,selectionStatus,readout,bandEdges.panel,flags,grid.panel,resultTools,comparison.panel,integral.view,vacuum.panel);

    const bandFile=input('text',{value:initial.band || '',placeholder:'EIGENVAL / PROCAR',maxLength:4096});
    const dosFile=input('text',{value:initial.dos || '',placeholder:'DOSCAR 路径',maxLength:4096});
    const otherDos=el('textarea');otherDos.rows=2;otherDos.placeholder='每行一个 DOSCAR 路径，最多三个';
    const pathSource=el('div','electronic-files');
    pathSource.append(field('能带文件',bandFile),field('态密度文件',dosFile),field('叠加其他 DOS',otherDos));
    const sourceFields=[bandFile,dosFile,otherDos,comparison.path];
    const selection=()=>JSON.stringify(sourceFields.map(node=>node.value.trim()));
    // A cancelled or failed reload can leave a useful chart on screen. Only a
    // successful read supplies fresh verification rows for that selection.
    let plottedSelection,verifiedSelection,readingSelection,integralModel;
    let validControls=false;
    function canExport() {
        return !disposed && !active && validControls && plottedSelection===selection();
    }
    function syncExports() {
        const enabled=canExport();
        data.sync();
        massButton.disabled=!enabled || !model?.band;
        figureExport.hidden=!enabled || !model || !saveChart;
        comparison.setExportable(enabled);
        const current=plottedSelection===selection();
        saveButton.disabled=!!active || !current;
        projectButton.disabled=!!active || !current || !bands;
        sourceHint.textContent=!(bands || dosCases.length) || current ? '' :
            tr('上次读取的预览。请点「读取数据」后再导出。','Previous preview. Read the selected files before exporting.');
    }
    function invalidateDosChecks() {
        integralModel=undefined;
        integral.setModel(undefined);
        grid.invalidate();
    }
    function selectionChanged() {
        spectra.forEach(group=>group.reset());
        const key=selection();
        if (readingSelection!==undefined && key!==readingSelection) active?.abort();
        if (verifiedSelection!==key) invalidateDosChecks();
        else if (dosCases.length && !integralModel) render();
        syncExports();
    }
    for (const node of sourceFields) {
        node.addEventListener('input',selectionChanged);
        node.addEventListener('change',selectionChanged);
    }
    const workingSources=el('div','electronic-source-check');
    const spinAudit=mountVaspSpinAudit(root);
    controls.append(spinAudit.panel);
    controls.append(details('数据文件',[pathSource,workingSources],true));

    const referenceType=select([['raw','原始能量'],['dos','主 DOSCAR 的费米能'],['file','指定自洽计算文件'],['manual','自定义能量零点'],['case','各算例独立对齐']],'raw');
    const referencePath=input('text',{placeholder:'自洽 OUTCAR 或 DOSCAR 路径',maxLength:4096});
    const loadRef=button('读取费米能',()=>void referenceFromFile());
    const offset=input('number',{step:'any',placeholder:'能量值'});
    const referenceNote=el('p','vout-caption');
    const refBox=el('div','vout-actions');
    refBox.append(field('参考能量 (eV)',offset),field('参考文件',referencePath,'选择来自同一体系、用 k 点网格得到的自洽输出。'),loadRef);
    const alignment=mountElectronicAlignment({el,button,field,select,onChange:()=>{
        redraw();
        if(referenceType.value==='case')notice(alignment.report().caption);
    },onLoad:refreshAlignment});
    alignment.panel.hidden=true;
    controls.append(details('能量零点',[field('能量参考',referenceType),refBox,alignment.panel,referenceNote],true));

    const sourcePicker=mountElectronicSources({el,button,field,initial:candidates,discover,load,onPick:(file,role)=>{
        if (role==='locpot') {vacuum.path.value=file.path;vacuum.panel.open=true;void vacuum.refresh();return;}
        if(role==='procar'){
            bandFile.value=projectPath.value=file.path;pendingProjection=true;projectPanel.open=true;
        }else if (role==='peer') {comparison.path.value=file.path;comparison.panel.open=true;}
        else if (role==='band') {bandFile.value=file.path;pendingProjection=false;}
        else if (role==='ref') {
            referencePath.value=file.path;referenceType.value='file';pendingReference=true;
            loadRef.hidden=referencePath.parentElement.hidden=false;
        } else if (!dosFile.value.trim()) dosFile.value=file.path;
        else if (resolve(dosFile.value.trim())!==file.path) {
            const paths=otherDos.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
            if (!paths.some(path=>resolve(path)===file.path)) {
                if (paths.length>=3) {notice('每张图最多加载四个 DOSCAR。');return;}
                otherDos.value=[...paths,file.path].join('\n');
            }
        }
        notice('已选 '+file.name+'。选择「读取数据」以加载。');
        if (role==='ref') redraw();
        else selectionChanged();
    }});
    controls.prepend(sourcePicker.panel);
    const dosRows=mountDosRows({el,button,field,select,onChange:redraw});
    controls.append(dosRows.panel);

    const projectPath=input('text',{value:initial.procar||'',placeholder:'默认用能带目录的 PROCAR',maxLength:4096});
    const projectAtoms=input('text',{placeholder:'全部原子',maxLength:512});
    const projectOrbital=select(choices.map(value=>[value,value==='tot' ? '全部轨道' : value]),'tot');
    const projectButton=button('读取 PROCAR 投影',()=>void project());
    const projectNote=el('p','vout-caption');
    const projectStyle=select([['color','单组权重着色'],['compare','两组贡献对比'],['dots','按权重调圆点大小']],'color');
    const projA=input('color',{value:'#176dd5'}),projB=input('color',{value:'#e07122'});
    const compareAtoms=input('text',{placeholder:'全部原子',maxLength:512});
    const compareOrbital=select(choices.map(value=>[value,value==='tot'?'全部轨道':value]),'p');
    const elementList=el('datalist');elementList.id='ep-elements';
    for(const a of [projectAtoms,compareAtoms])a.setAttribute('list',elementList.id);
    for(const [k,node] of Object.entries({style:projectStyle,atoms:projectAtoms,orbital:projectOrbital,read:projectButton,
        atoms2:compareAtoms,orbital2:compareOrbital,a:projA,b:projB,path:projectPath}))node.dataset.rs='ep-'+k;
    const bFields=[field('B · 元素或编号',compareAtoms),field('B · 轨道',compareOrbital),field('B · 颜色',projB)];
    const aColor=field('A · 颜色',projA);
    const overlayInfo=el('p','vout-caption');
    const filterHelp='留空选择全部，可输入 Fe、1-6 或逗号分隔的元素和原子编号。按 POSCAR 顺序从 1 开始。';
    projectAtoms.placeholder='元素、编号或范围';
    compareAtoms.placeholder=projectAtoms.placeholder;
    function layoutProjection(){
        for(const n of bFields)n.hidden=projectStyle.value!=='compare';
        if(projectAtoms.parentElement){
            projectAtoms.parentElement.firstElementChild.textContent=projectStyle.value==='compare'?'A · 元素或编号':'原子编号';
            projectOrbital.parentElement.firstElementChild.textContent=projectStyle.value==='compare'?'A · 轨道':'轨道';
        }
        aColor.hidden=projectStyle.value==='dots';
        overlayInfo.textContent=projectStyle.value==='compare'?
            '圆点大小表示 A 与 B 权重之和，颜色表示 A 占两组之和的比例。两组不能重复计数。':
            projectStyle.value==='color'?'颜色由浅到深表示投影权重从 0 到 1。原始值保留在 DAT 中。':'圆点大小表示投影权重。';
    }
    const projectionControls=el('div','electronic-settings');
    projectionControls.append(field('PROCAR 路径',projectPath),field('轨道显示',projectStyle),
        field('原子编号',projectAtoms,filterHelp),field('轨道',projectOrbital),aColor,...bFields,elementList,overlayInfo,
        el('p','vout-caption',filterHelp),
        projectButton,button('清除能带投影',()=>{if(active)return;clearTimeout(projectionTimer);projection=null;projectDirty=false;projectNote.textContent='';redraw();}),projectNote);
    const projectPanel=details('能带轨道投影',[projectionControls],!!initial.procar);
    controls.append(projectPanel);layoutProjection();

    const defaultTitle='VASP 能带与态密度';
    const title=input('text',{placeholder:defaultTitle,maxLength:100}),font=input('number',{value:'15',min:10,max:24,step:1});
    const line=input('number',{value:'1.5',min:.5,max:5,step:.1}),ticks=input('number',{value:'5',min:3,max:9,step:1});
    const primary=input('color',{value:'#2472b8'}),secondary=input('color',{value:'#e07636'}),showEdges=input('checkbox',{checked:true});
    const visual=el('div','electronic-settings');
    visual.append(field('图标题',title),field('字号',font),field('线宽',line),field('能量刻度数',ticks),
        field('主色',primary),field('第二颜色',secondary),field('标记价带顶与导带底',showEdges));
    const templateFields={mode,spin,lower,upper,title,font,line,ticks,primary,secondary,showEdges,projA,projB};
    const sessionFields={...templateFields,bandFile,dosFile,otherDos,referenceType,referencePath,offset,
        projectPath,projectAtoms,projectOrbital,projectStyle,compareAtoms,compareOrbital,originGrid,peerPath:comparison.path,peerLayout:comparison.mode,
        potentialFile:vacuum.path,potentialOutcar:vacuum.outcar,potentialAxis:vacuum.direction,
        potentialTolerance:vacuum.threshold,potentialMinWidth:vacuum.width};
    const sessionKey='rdt.vasp-electronic-session.v1:'+JSON.stringify(sessionIdentity || [folder]);
    const storage=doc.defaultView.localStorage;
    const restoreButton=button('恢复已保存会话',()=>void restoreSession());
    const saveButton=button('保存电子分析会话',saveSession);
    const sessionTools=el('div','vout-actions');sessionTools.append(saveButton,restoreButton);
    controls.append(details('电子分析会话',[sessionTools]));
    visual.append(mountAnalysisPresets(doc,'electronic-style',{capture:()=>({...captureFields(templateFields),...dosRows.capture()}),
        restore:value=>{applyFields(templateFields,value);dosRows.apply(value);redraw();}}));
    controls.append(details('出图样式与模板',[visual]));
    main.append(plotSide,controls);root.append(top,status,main);container.replaceChildren(root);

    let active,bands,dosCases=[],structure,kpoints,incar,projection,reference,model,previewUrl,existingPaths={};
    let bandPathInfo,bandRange,gapInfo,bandSource,peerBand,stagedSession,projectDirty=false,projectionTimer;
    let warnings=[],disposed=false,renderTimer,initialRead=true,pendingReference=false;
    let pendingProjection=!!initial.procar;
    const dosCache=new WeakMap();
    function setPending(controller) {
        active=controller;reload.disabled=Boolean(active);stop.hidden=!active;
        if(active)spectra.forEach(group=>group.reset());
        loadRef.disabled=referencePath.disabled=Boolean(active);
        projectStyle.disabled=compareAtoms.disabled=compareOrbital.disabled=Boolean(active);
        projectPath.disabled=projectAtoms.disabled=projectOrbital.disabled=referenceType.disabled=comparison.path.disabled=Boolean(active);
        alignment.setPending(Boolean(active));
        grid.setPending(Boolean(active));
        integral.setModel(active ? undefined : integralModel);
        syncExports();
        restoreButton.disabled=Boolean(active) || !readSavedSession();
    }
    function setProgress(label,{loaded,total,phase}) {
        const stage=phase==='index' ? ' · 下载并索引' : phase==='ranges' ? ' · 读取索引区间' : '';
        if (!disposed) notice(label+stage+' · '+Math.round(100*loaded/total)+'%');
    }
    function readSavedSession() {
        const value=readAnalysisState(storage,sessionKey);
        return value?.version===1 && value.fields && value.dos ? value : null;
    }
    function saveSession() {
        const state={version:1,fields:captureFields(sessionFields),dos:dosRows.capture(),rows:dosRows.values(),
            alignment:alignment.capture(),dosWindows:integral.capture(),vacuum:vacuum.capture(),projected:Boolean(projection) && !projectDirty};
        if (!writeAnalysisState(storage,sessionKey,state)) {notice('无法保存电子分析会话。');return;}
        restoreButton.disabled=false;notice('已保存电子分析会话。下次打开此目录时自动恢复。');
    }
    function stageSession(state) {
        applyFields(sessionFields,state.fields);alignment.restore(state.alignment);vacuum.restore(state.vacuum);
        layoutProjection();
        stagedSession=state;initialRead=false;
    }
    async function restoreSession() {
        const saved=readSavedSession();
        if (!saved || active || disposed) return;
        stageSession(saved);
        await refresh();
        if (!disposed && saved.vacuum?.open && vacuum.path.value.trim() && (bandFile.value.trim() || dosFile.value.trim()))
            await vacuum.refresh();
    }
    function locateBandEdge(index) {
        if (!model?.band) return;
        const energy=index.energy-model.reference.offset;
        const [lo,hi]=model.energy;
        if (energy<lo || energy>hi) {
            const padding=Math.max((hi-lo)*.05,.05);
            lower.value=String(Math.min(lo,energy-padding));upper.value=String(Math.max(hi,energy+padding));
        }
        if (model.band.spin===2 && spin.value!=='all') spin.value=index.spin ? 'down' : 'up';
        render();
        if (interaction.select(index)) plot.scrollIntoView({block:'nearest'});
    }
    function optional(format,path,signal,config) {
        return load(format,path,signal,undefined,config).catch(error=>{signal.throwIfAborted();return undefined;});
    }
    async function metadata(path,signal) {
        const companion=name=>companionPath(path,name);
        const kpointsSource=companion('KPOINTS');
        const [sampling,settings,cell]=await Promise.all([optional('kpoints',kpointsSource,signal),
            optional('incar',companion('INCAR'),signal),(async()=>await optional('structure',companion('POSCAR'),signal) ||
                optional('structure',companion('CONTCAR'),signal,{contcar:true}))()]);
        return {sampling,settings,structure:cell,kpointsSource:sampling ? kpointsSource : ''};
    }
    async function refresh() {
        if (active || disposed) return;
        const job=new AbortController(),{signal}=job;
        const wantedBand=bandFile.value.trim() ? resolve(bandFile.value.trim()) : '';
        const wantedPeer=comparison.path.value.trim() ? resolve(comparison.path.value.trim()) : '';
        // The plot intentionally survives a failed reload; a verification report must not.
        const requestedSelection=selection();
        verifiedSelection=undefined;
        invalidateDosChecks();
        const wantedDos=[...new Set([dosFile.value,...otherDos.value.split(/\r?\n/)].map(value=>value.trim()).filter(Boolean).map(resolve))];
        if (!wantedBand && !wantedDos.length) {
            if (vacuum.path.value.trim()) {vacuum.panel.open=true;await vacuum.refresh();}
            else notice('请指定 EIGENVAL、PROCAR 或 DOSCAR 文件。');
            return;
        }
        if (wantedDos.length>4) {notice('每张图最多叠加四个 DOSCAR。');return;}
        if (wantedPeer && (!wantedBand || wantedPeer===wantedBand)) {notice('请选择两份不同的 EIGENVAL。');return;}
        readingSelection=requestedSelection;
        setPending(job);notice('正在读取电子结构…');
        const restored=stagedSession;
        stagedSession=undefined;
        let loaded=false;
        try {
            const direct=/^PROCAR(?:[._-].+)?$/i.test(base(wantedBand));
            const bandWork=wantedBand ? Promise.all([
                load(direct?'procar-band':'band',wantedBand,signal,value=>setProgress(direct?'PROCAR':'EIGENVAL',value)),
                metadata(wantedBand,signal)
            ]) : Promise.resolve([]);
            const densities=async path=>{
                const info=await metadata(path,signal);
                const data=await load('dos',path,signal,value=>setProgress(base(path),value),{noncollinear:info.settings?.noncollinear});
                return {path,data,atoms:info.structure,...info,nions:data.nions,spin:data.spin};
            };
            const [bandResult,peerResult]=await Promise.allSettled([bandWork,wantedPeer ? Promise.all([
                load('band',wantedPeer,signal,value=>setProgress('对比 EIGENVAL',value)),metadata(wantedPeer,signal)
            ]) : Promise.resolve([])]);
            const results=[];
            for (const path of wantedDos) {
                signal.throwIfAborted();
                results.push((await Promise.allSettled([densities(path)]))[0]);
            }
            signal.throwIfAborted();
            if (disposed || requestedSelection!==selection()) return;
            let nextBands,nextBandInfo;
            const notes=[];
            if (bandResult.status==='fulfilled') [nextBands,nextBandInfo]=bandResult.value;
            else notes.push(base(wantedBand)+' · '+bandResult.reason.message);
            if(nextBands?.source==='procar'){
                if(nextBandInfo?.settings && nextBands.spin!==(nextBandInfo.settings.noncollinear?1:nextBandInfo.settings.spin)){
                    notes.push('PROCAR 与 INCAR 的自旋通道不一致。请核对是否拼接。');nextBands=undefined;
                }else if(nextBands.spin===2 && !nextBandInfo?.settings){
                    notes.push('PROCAR 含两套采样，缺少 INCAR。请核对共线自旋设置和拼接情况。');
                }
            }
            const nextDensities=results.flatMap((result,i)=>{
                if (result.status==='fulfilled') return [result.value];
                notes.push(base(wantedDos[i])+' · '+result.reason.message);return [];
            });
            if (peerResult.status==='rejected') notes.push(wantedPeer+' · '+peerResult.reason.message);
            if (!nextBands && !nextDensities.length || notes.length && (bands || dosCases.length)) {
                notice((bands || dosCases.length ? '保留上次成功读取的图。' : '')+notes.join(' · '));return;
            }
            const keptBand=bands && bands===nextBands && existingPaths.band===wantedBand;
            bands=nextBands;kpoints=nextBandInfo?.sampling;structure=nextBandInfo?.structure;incar=nextBandInfo?.settings;dosCases=nextDensities;
            existingPaths={band:bands ? wantedBand : '',kpoints:nextBandInfo?.kpointsSource || '',
                procar:keptBand ? existingPaths.procar : '',primaryDos:wantedDos[0]};
            warnings=notes;
            if (!keptBand) {projection=null;projectDirty=false;projectNote.textContent='';}
            bandSource=bands ? {path:wantedBand,...nextBandInfo,nions:bands.nions,spin:bands.spin} : null;
            if(!keptBand){
                elementList.replaceChildren(...[...new Set(structure?.elements||[])].filter(name=>name!=='X')
                    .map(name=>new doc.defaultView.Option(name,name)));
            }
            if(bands?.source==='procar' && !restored)projectPath.value=wantedBand;
            bandPathInfo=bands ? bandPath(bands,kpoints,structure) : undefined;
            bandRange=bands ? bandEnergyRange(bands) : undefined;
            gapInfo=bands && incar?.mode!==0 ? observedGap(bands,bandPathInfo,incar) : undefined;
            peerBand=undefined;
            if (peerResult.status==='fulfilled' && peerResult.value.length) {
                const [data,info]=peerResult.value,path=bandPath(data,info.sampling,info.structure);
                peerBand={band:data,path,structure:info.structure,range:bandEnergyRange(data),
                    edges:info.settings?.mode!==0 ? observedGap(data,path,info.settings) : undefined,
                    source:{path:wantedPeer,...info,nions:data.nions,spin:data.spin}};
            }
            const groups=groupElectronicSources(bandSource,dosCases,peerBand?.source);
            alignment.setGroups(groups,{retain:referenceType.value==='case' && !restored});vacuum.setTargets(groups);
            dosRows.setDatasets(dosCases);
            if (restored) {
                dosRows.restoreRows(restored.rows);dosRows.apply(restored.dos);integral.restore(restored.dosWindows);
                if (wantedPeer) comparison.panel.open=true;
            }
            plottedSelection=verifiedSelection=requestedSelection;
            loaded=true;
            if (initialRead || mode.value==='joint' && !(bands && dosCases.length) || mode.value==='dos' && !dosCases.length ||
                mode.value==='band' && !bands) mode.value=bands && dosCases.length ? 'joint' : bands ? 'band' : 'dos';
            if (initialRead && !bands && dosCases.length && !pendingReference) referenceType.value='dos';
            initialRead=false;render();notice('电子结构数据已读取。');
        } catch (error) {
            if (!disposed) notice(signal.aborted ? '已取消读取。'+(bands || dosCases.length ? '保留上次成功读取的图。' : '') : error.message);
        } finally {
            readingSelection=undefined;
            if (!loaded && !signal.aborted && plottedSelection===requestedSelection) plottedSelection=undefined;
            if (!disposed) setPending(null);
        }
        if (!loaded || disposed || signal.aborted) return;
        if (referenceType.value==='file' && referencePath.value.trim()) await referenceFromFile();
        else if (referenceType.value==='case') await refreshAlignment();
        if((restored?.projected || pendingProjection || !restored && bands?.source==='procar') && bands && !disposed){
            pendingProjection=false;projectPanel.open=true;await project();
        }
    }

    async function fermiReference(path,signal,progress) {
        const info=await metadata(path,signal);
        if (info.sampling?.kind==='line') throw Error('该参考文件对应高对称路径。请选择 k 点网格的输出。');
        if (info.settings?.mode===0) throw Error('该参考文件来自分子动力学。请选择静态电子结构输出。');
        const data=await load(/^OUTCAR/i.test(base(path))?'fermi':'dos-fermi',path,signal,progress);
        if (!Number.isFinite(data.fermi) && data.line) throw Error(path+tr(
            ' · 第 '+data.line+' 行：最后一条费米能记录无效，未自动使用较早的数值。',
            ' · Line '+data.line+': invalid last Fermi energy record. No earlier value was used automatically.'));
        if (!Number.isFinite(data.fermi)) throw Error('参考文件没有可用的费米能。');
        if (data.mode===0) throw Error('该 OUTCAR 属于分子动力学。请选择用于电子结构的静态参考。');
        return {path,kind:'fermi',offset:data.fermi,source:path+(data.line ? ' · 第 '+data.line+' 行' : ''),
            ...info,nions:data.nions,spin:data.spin, ...(info.sampling?.kind!=='grid' ? {note:'k 点网格待核对'} : {})};
    }
    async function refreshAlignment(onlyKey) {
        if (active || disposed || referenceType.value!=='case') return;
        clearTimeout(projectionTimer);
        const job=new AbortController(),{signal}=job;
        const groups=alignment.groups().filter(group=>onlyKey===undefined||group.key===onlyKey);
        if (!groups.length) return;
        setPending(job);notice('正在核对各算例的能量参考…');
        try {
            for (const group of groups) {
                signal.throwIfAborted();
                const selected=alignment.config(group.key), anchor=group.band || group.dos;
                if (selected.kind==='manual') {
                    if (!Number.isFinite(alignment.get(group.key)?.offset))
                        alignment.result(group.key,{error:'请输入该算例的公共基准数值。'});
                    continue;
                }
                try {
                    const explicit=selected.path && resolve(selected.path);
                    let ref;
                    if (selected.kind==='fermi') {
                        if (explicit) {
                            if (!/^(OUTCAR|DOSCAR)([._-].+)?$/i.test(base(explicit)))
                                throw Error('请选择 k 点网格计算的 OUTCAR 或 DOSCAR。');
                            ref=await fermiReference(explicit,signal);
                        } else {
                            const dos=group.dos;
                            if (dos?.sampling?.kind!=='grid' || dos.settings?.mode===0)
                                throw Error('请指定此算例的 k 点网格计算输出。');
                            ref={...dos,kind:'fermi',offset:dos.data.fermi,source:dos.path};
                        }
                    } else if (selected.kind==='vacuum') {
                        const path=explicit || companionPath(anchor.path,'LOCPOT');
                        const [axis,side]=String(selected.vacuumSide || '2:plus').split(':');
                        const source=await readPotential(path,signal);
                        const tolerance=Number.isFinite(selected.tolerance) ? selected.tolerance : .05;
                        const minWidth=Number.isFinite(selected.minWidth) ? selected.minWidth : 2;
                        const plane=source.data.axes[Number(axis)];
                        if (!plane) throw Error('所选表面法向无效。');
                        const options={tolerance,minWidth},bounds=selected.vacuumBounds;
                        const surface=Array.isArray(bounds) && bounds.length===2 && bounds.every(Number.isFinite) ?
                            manualVacuumWindow(plane,bounds,side,options) : vacuumSurfaces(plane,options).surfaces.find(row=>row.side===side);
                        ref=vacuumReference(anchor,source,Number(axis),surface);
                    } else {
                        const path=explicit || (group.band?.path || companionPath(anchor.path,'EIGENVAL'));
                        if (!/^EIGENVAL([._-].+)?$/i.test(base(path))) throw Error('请选择可确定价带顶的 EIGENVAL。');
                        let edges=gapInfo;
                        if (peerBand?.source.path===path) {
                            edges=peerBand.edges;ref=peerBand.source;
                        } else if (!bandSource || path!==bandSource.path) {
                            const [data,info]=await Promise.all([load('band',path,signal),metadata(path,signal)]);
                            if (info.settings?.mode===0) throw Error('请选择静态计算的 EIGENVAL。');
                            edges=observedGap(data,bandPath(data,info.sampling,info.structure),info.settings);
                            ref={path,...info,nions:data.nions,spin:data.spin};
                        } else ref=bandSource;
                        if (!edges?.gap) throw Error('当前采样无法可靠确定价带顶。'+(edges?.status || ''));
                        ref={...ref,kind:'vbm',offset:edges.vbm,source:path+' · '+edges.scope};
                    }
                    signal.throwIfAborted();
                    if (!Number.isFinite(ref.offset)) throw Error(tr('参考文件没有有效的能量值。','No finite energy reference.'));
                    alignment.result(group.key,{...ref,note:[ref.note,alignmentNote(anchor,ref)].filter(Boolean).join(' · ')});
                } catch(error) {
                    signal.throwIfAborted();
                    alignment.result(group.key,{error:error?.message||String(error)||tr('参考读取失败','Reference read failed')});
                    // A subsequent slow/aborted case must not keep a failed offset in the active plot or exports.
                    render();
                }
            }
            signal.throwIfAborted();
            render();
            const report=alignment.report();
            notice(report.stale||report.missing ? report.caption : '各算例参考已核对，可在能量零点面板查看结果。');
        } catch(error) {
            if (!disposed) {render();notice(signal.aborted ? '已取消读取参考。' : error.message);}
        } finally {if (!disposed) setPending(null);}
    }
    async function readPotential(path,signal) {
        if (!/^LOCPOT([._-].+)?$/i.test(base(path))) throw Error('请选择 LOCPOT 文件。');
        const settings=await optional('incar',companionPath(path,'INCAR'),signal);
        const data=await load('locpot',path,signal,value=>setProgress('LOCPOT',value),{noncollinear:settings?.noncollinear});
        return {path,data,settings,idipol:settings?.idipol,
            potentialKind:settings?.lvhar ? 'Hartree + 离子势' : settings?.lvtot ? '局域总势（含交换关联势）' : '势类型待核对'};
    }
    function vacuumReference(anchor,source,axis,surface) {
        if (!Number.isFinite(surface?.level)) throw Error('所选法向和表面没有通过平坦度检查的平台。');
        const comparison=sourceCheck(anchor,{structure:source.data.structure,settings:source.settings});
        const mismatch=comparison.differences.filter(note=>/晶胞|原子|元素/.test(note));
        if (mismatch.length) throw Error('LOCPOT 与所选算例的结构不一致。'+mismatch.join(' · '));
        if (!anchor.structure && calculationKey(anchor.path)!==calculationKey(source.path))
            throw Error('缺少结构文件，请在同算例目录内匹配 LOCPOT。');
        return {path:source.path,kind:'vacuum',offset:surface.level,structure:source.data.structure,
            settings:source.settings,source:source.path+' · '+['a','b','c'][axis]+' '+surface.label+
                (surface.manual ? ' · '+surface.bounds.map(fmt).join(' 至 ')+' Å' : '')};
    }
    function applyVacuumReference(key,source,surface) {
        if (active) throw Error('请等待读取结束。');
        const group=alignment.groups().find(row=>row.key===key);
        if (!group) throw Error('请先读取要对齐的电子结构文件。');
        const ref=vacuumReference(group.band || group.dos,source,source.axisNumber,surface);
        referenceType.value='case';
        alignment.chooseVacuum(key,source.path,source.axisNumber,surface.side,{...source,bounds:surface.bounds},ref);
        notice('已将所选真空平台用作此算例的能量零点。');
    }
    async function loadPotential(value,fermiPath,job) {
        if (active || disposed) throw Error('请等当前读取结束后再打开 LOCPOT。');
        const {signal}=job,path=resolve(value);
        setPending(job);notice('正在读取 LOCPOT…');
        try {
            const result=await readPotential(path,signal);
            const outcar=fermiPath ? resolve(fermiPath) : companionPath(path,'OUTCAR');
            try {
                if (!/^OUTCAR([._-].+)?$/i.test(base(outcar))) throw Error('请选择生成此 LOCPOT 的 OUTCAR。');
                const reference=await fermiReference(outcar,signal,value=>setProgress('费米能',value));
                const anchor={path,structure:result.data.structure,settings:result.settings};
                const mismatch=sourceCheck(anchor,reference).differences.filter(note=>/晶胞|原子|元素|自旋|SOC/.test(note));
                if (mismatch.length) throw Error('LOCPOT 和 OUTCAR 不匹配。'+mismatch.join(' · '));
                if (!reference.structure && calculationKey(path)!==calculationKey(outcar))
                    throw Error('跨目录 OUTCAR 缺少可核对的结构文件。');
                result.fermi=reference.offset;result.fermiSource=reference.source;
            } catch (error) {
                signal.throwIfAborted();result.fermiIssue='功函数需要匹配的费米能。'+error.message;
            }
            signal.throwIfAborted();
            notice('平面平均势已读取。');return result;
        } catch (error) {
            if (!disposed) notice(signal.aborted ? '已取消读取。' : error.message);
            throw error;
        } finally {if (!disposed) setPending(null);}
    }
    function matchingReference(){
        if (!reference || !referencePath.value.trim())return;
        try{return reference.path===resolve(referencePath.value.trim()) ? reference : undefined;}
        catch{return undefined;}
    }
    async function referenceFromFile() {
        if (active || disposed) return;
        if (!referencePath.value.trim()) {notice('请先输入参考文件路径。');return;}
        const job=new AbortController(),{signal}=job;
        pendingReference=false;
        let path;
        setPending(job);
        try {
            path=resolve(referencePath.value.trim());
            if (!/^(OUTCAR|DOSCAR)([._-].+)?$/i.test(base(path)))throw Error('请选择自洽计算的 OUTCAR 或 DOSCAR。');
            const next=await fermiReference(path,signal,value=>setProgress('费米能',value));
            signal.throwIfAborted();
            reference=next;referenceType.value='file';render();notice('已载入指定文件的费米能。');
        } catch (error) {
            if (!disposed){
                const reason=signal.aborted?'已取消读取。':error.message;
                reference=afterReferenceRead(reference?.path===path?reference:undefined,{path,error:reason});
                render();notice(reason);
            }
        }
        finally {if (!disposed) setPending(null);}
    }
    async function project() {
        if (!bands || active || disposed || plottedSelection!==selection()) return;
        const job=new AbortController(),{signal}=job;
        const path=projectPath.value.trim() ? resolve(projectPath.value.trim()) : companionPath(existingPaths.band,'PROCAR');
        setPending(job);notice('正在核验 PROCAR 文件版本…');
        try {
            const channel=(site,orb)=>({ions:projectionSites(site.value,structure?.elements,bands.nions),
                orbital:orb.value,siteLabel:site.value.trim()});
            const a=channel(projectAtoms,projectOrbital),b=projectStyle.value==='compare'?channel(compareAtoms,compareOrbital):null;
            if(b && projectionsOverlap(a,b))throw Error('两组选择的原子和轨道重叠。请调整其中一组。');
            const read=async c=>({...await load('procar',path,signal,value=>setProgress('PROCAR',value),
                {bands,ions:c.ions,orbital:c.orbital}),siteLabel:c.siteLabel});
            const data=await read(a);
            if(b){
                signal.throwIfAborted();
                const other=await read(b);
                if(other.snapshot!==data.snapshot)throw Error('读取期间 PROCAR 已变化。请重新读取两组投影。');
                data.other=other;
            }
            signal.throwIfAborted();
            projection=data;projectDirty=false;existingPaths.procar=path;
            const sourceInfo={cached:'命中所选投影缓存。',memory:'已从本地投影索引读取。',ranges:'已按索引读取远程区间。',index:'已核对 k 点与能带能量并建立索引。'};
            projectNote.textContent=(sourceInfo[data.readMode] || '已核对 k 点与能带能量。')+
                (incar?.noncollinear?'非共线计算仅显示电荷投影。':'');
            render();notice('PROCAR 投影已读取。');
        } catch (error) {
            if (!disposed) {projection=null;render();projectNote.textContent=signal.aborted ? '已取消读取。' : error.message;notice(projectNote.textContent);}
        } finally {if (!disposed) setPending(null);}
    }

    function renderSources(master,chosen) {
        const anchor=bandSource || master;
        const list=[];
        function item(label,row,check) {
            const card=el('div','electronic-checked-source');
            card.append(el('strong','',label+' · '+samplingName(row.sampling)));
            const detail=el('span','',row.path);detail.title=row.path;card.append(detail);
            if (check) {
                const {differences,missing}=sourceCheck(anchor,row);
                const status=el('small',differences.length ? 'is-source-mismatch' : '',[
                    ...differences,...(missing.length ? ['待核对 '+missing.join('、')] : []),
                    ...(!differences.length && !missing.length ? ['晶胞、原子顺序及自旋设置一致'] : [])
                ].join(' · '));
                card.append(status);
            }
            list.push(card);
        }
        if (bandSource) item('能带',bandSource,false);
        if (peerBand) item('对比能带',peerBand.source,true);
        for (const row of dosCases) item('DOS',row,row!==anchor);
        if (referenceType.value==='file' && chosen) item('费米能参考',chosen,Boolean(anchor));
        workingSources.replaceChildren(...list);
    }
    function bandEnergyRange(bands) {
        let min=Infinity,max=-Infinity;
        for (const channel of bands.energies) for (const energy of channel) {
            min=Math.min(min,energy);max=Math.max(max,energy);
        }
        return [min,max];
    }
    function render() {
        if (disposed || !bands && !dosCases.length) return;
        const alignCases=referenceType.value==='case';
        const caseReference=path=>usableReference(alignment.get(calculationKey(path)));
        const ownBandReference=alignCases && bandSource ? caseReference(bandSource.path) : undefined;
        const bandRequested=Boolean(bands) && mode.value!=='dos';
        const fileMode=referenceType.value==='file',fileRef=fileMode?matchingReference():undefined;
        const holdForFile=fileMode&&!usableReference(fileRef);
        const showBand=!holdForFile && bandRequested && (!alignCases || Boolean(ownBandReference));
        const showDos=!holdForFile && dosCases.length>0 && mode.value!=='band';
        const master=dosCases.find(x=>x.path===existingPaths.primaryDos);
        const chosen=fileMode ? usableReference(fileRef) : referenceType.value==='dos' && master ? {
            offset:master.data.fermi,source:master.path,kind:'fermi'
        } : referenceType.value==='manual' && Number.isFinite(offset.valueAsNumber) ? {
            offset:offset.valueAsNumber,source:'自定义',kind:'manual'
        } : undefined;
        loadRef.hidden=referencePath.parentElement.hidden=referenceType.value!=='file';
        offset.parentElement.hidden=referenceType.value!=='manual';
        alignment.panel.hidden=!alignCases;
        const missingZero=!alignCases && referenceType.value!=='raw' && !Number.isFinite(chosen?.offset);
        referenceNote.classList.toggle('is-source-mismatch',missingZero);
        referenceNote.textContent=holdForFile ?
            (fileRef?.stale ? tr('旧值未使用：','Previous value excluded: ')+fmt(fileRef.offset)+' eV · ' : '')+
            tr('请读取有效参考，或切换到原始能量。','Read a valid reference or switch to raw energies.') :
            alignCases ? '' : chosen ? 'E₀ = '+fmt(chosen.offset)+' eV · '+chosen.source :
            referenceType.value==='raw' ? '显示文件的原始能量。' :
            tr('零点无效。当前仅预览原始能量，选择「原始能量」可继续导出。',
                'Missing zero. Previewing raw energies. Select raw energy to export.');
        const baseline=ownBandReference || chosen || {offset:0,source:''};
        const notes=[...warnings];
        const dosResult=buildDosSeries(dosCases,showDos ? dosRows.values() : [],{basis:dosRows.basis.value,mirror:dosRows.mirror.checked,cache:dosCache});
        const referenceReport=alignCases ? alignment.report(new Set([
            ...(bandRequested?[bandSource.path]:[]),...dosResult.series.map(row=>row.source)
        ])) : undefined;
        const curves=alignCases ? dosResult.series.flatMap(row=>{
            const reference=caseReference(row.source);
            return reference ? [{...row,reference}] : [];
        }) : dosResult.series;
        const kinds=new Set([ownBandReference?.kind,...curves.map(row=>row.reference?.kind)].filter(Boolean));
        const alignmentLabel=alignCases ? kinds.size===1 ? referenceLabel[[...kinds][0]] : '各算例独立零点' : '';
        if (alignCases) {
            if (referenceReport.accepted) notes.push(tr('图中有已确认的旧参考值，导出时会标记。',
                'Confirmed previous references are marked in exports.'));
            if (kinds.size>1) notes.push('当前图中有多种对齐基准，请在能量零点面板核对每条曲线的参考。');
            if (bandRequested && !showBand || curves.length!==dosResult.series.length)
                notes.push('其余数据会在相应算例的能量参考就绪后显示。');
        }
        notes.push(...dosResult.notes);
        if (chosen && referenceType.value==='dos' && master?.sampling?.kind==='line') notes.push('主 DOSCAR 对应高对称路径。联图建议选用自洽 k 点网格的费米能。');
        const path=showBand ? bandPathInfo : undefined,edges=showBand ? gapInfo : undefined;
        if (path?.warning) notes.push(path.warning);
        if (showBand && incar?.mode===0) notes.push('该 INCAR 指定了分子动力学，EIGENVAL 可能为下一步的预测值。');
        if (mode.value==='joint' && !(showBand && curves.length)) notes.push('联图需要能带和可绘制的 DOS。');
        if (!alignCases && mode.value==='joint' && showBand && curves.length && !chosen) notes.push('请选择共同的能量参考后再比较两个面板的带边。');
        if (dosCases.length>1 && chosen) notes.push('叠加曲线使用同一个零点，请核对算例间的参考基准。');
        if (showBand && bands.nk*bands.nb>115000 || curves.some(row=>row.energy.length>13000)) notes.push('图表使用抽样。DAT 保留当前能量范围内的原始采样点。');
        let min=Infinity,max=-Infinity;
        const include=(lo,hi,offset)=>{
            min=Math.min(min,lo-offset);max=Math.max(max,hi-offset);
        };
        if (showBand) include(...bandRange,baseline.offset);
        for (const row of curves) include(row.energy[0],row.energy.at(-1),row.reference?.offset ?? baseline.offset);
        const auto=(chosen || alignCases) && min<-8 && max>8 ? [-8,8] : [min,max];
        let lo=Number.isFinite(lower.valueAsNumber) ? lower.valueAsNumber : Number.isFinite(auto[0]) ? auto[0] : -1;
        let hi=Number.isFinite(upper.valueAsNumber) ? upper.valueAsNumber : Number.isFinite(auto[1]) ? auto[1] : 1;
        if (!lower.value && !upper.value && hi===lo) {lo-=1;hi+=1;}
        const style={title:title.value.trim()||(doc.defaultView.rdtLocale?.text(defaultTitle) ?? defaultTitle),font:bounded(font,15,10,24),line:bounded(line,1.5,.5,5),
            ticks:Math.round(bounded(ticks,5,3,9)),primary:primary.value,secondary:secondary.value,spin:spin.value,projectStyle:projectStyle.value,projA:projA.value,projB:projB.value,mirror:dosRows.mirror.checked,showEdges:showEdges.checked};
        model=hi>lo && (showBand || curves.length) ? {mode:mode.value,band:showBand ? bands : undefined,path,dos:curves,
            reference:baseline,referenceReport,alignmentLabel,energy:[lo,hi],style,projection,edges,sources:{...existingPaths},
            dosKind:curves.every(row=>row.kind===curves[0]?.kind) ? curves[0]?.kind ?? dosResult.dimension : 'mixed',
            dosUnit:dosResult.unit,selection:'逐曲线'} : undefined;
        if (!(hi>lo)) notes.push('结束能量应大于起始能量。');
        renderSources(master,chosen);
        if (previewUrl) {URL.revokeObjectURL(previewUrl);previewUrl=undefined;}
        plot.hidden=preview.hidden=!model;
        if (model) try {
            const svg=electronicFigure(model,electronicPreviewSize);
            previewUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));preview.src=previewUrl;
        } catch (error) {plot.hidden=preview.hidden=true;notes.push(error.message);}
        interaction.set(plot.hidden ? undefined : model);
        bandEdges.render(edges,bands,path,baseline.offset,incar);
        // The retained plot may still be visible while a source or reference is
        // invalid. Do not let either verification panel export those old values.
        const selectionCurrent=verifiedSelection===selection();
        const invalidInput=lower.validity.badInput || upper.validity.badInput;
        validControls=!missingZero && !invalidInput;
        integralModel=selectionCurrent && validControls ? model : undefined;
        if (!active) integral.setModel(integralModel);
        grid.render({
            sources:mode.value==='band' ? [] : dosCases,
            selectionCurrent,invalidInput,
            requested:dosRows.values(),curves,window:[lo,hi],
            referenceType:referenceType.value,
            commonReference:chosen,
            caseReference:path=>alignment.get(calculationKey(path))
        });
        const compareMain=!holdForFile && bands && (!alignCases || ownBandReference) ?
            {band:bands,path:bandPathInfo,structure,edges:gapInfo,reference:baseline,source:bandSource} : undefined;
        const peerReference=peerBand && (alignCases ? caseReference(peerBand.source.path) : baseline);
        if (compareMain && peerReference) {
            const offset=peerReference.offset;
            const range=[Number.isFinite(lower.valueAsNumber) ? lo : Math.min(bandRange[0]-baseline.offset,peerBand.range[0]-offset),
                Number.isFinite(upper.valueAsNumber) ? hi : Math.max(bandRange[1]-baseline.offset,peerBand.range[1]-offset)];
            const compareReport=alignCases?alignment.report(new Set([bandSource.path,peerBand.source.path])):undefined;
            if (range[1]>range[0]) comparison.render({...compareMain,referenceReport:compareReport},
                {...peerBand,reference:peerReference,referenceReport:compareReport},style,range);
            else comparison.render(undefined,undefined,style,range,'请核对图表的能量范围。');
        } else comparison.render(undefined,undefined,style,undefined,peerBand && alignCases ? '请先为两组能带读取各自的能量参考。' : undefined);
        syncExports();
        readout.textContent=[
            ...(showBand ? [bands.nk+' 个 k 点 · '+bands.nb+' 条能带 · '+(bands.spin===2 ? '共线自旋极化' : '单列能量')] : []),
            ...(edges ? [edges.scope+' · '+(edges.gap ? '观察到的能隙 '+fmt(edges.gap)+' eV · VBM '+fmt(edges.vbm-baseline.offset)+
                ' eV · CBM '+fmt(edges.cbm-baseline.offset)+' eV' : edges.status)] : []),
            ...(curves.length ? [curves.length+' 条 DOS 曲线'] : [])
        ].join(' · ');
        flags.replaceChildren(...[...new Set(notes)].map(note=>el('li','',note)));
        flags.hidden=!notes.length;
    }
    function bounded(node,fallback,min,max) {
        const value=node.valueAsNumber;
        return Number.isFinite(value) ? Math.max(min,Math.min(max,value)) : fallback;
    }
    // Never save a previous window/reference during the deferred plot refresh.
    function queueRender() {
        clearTimeout(renderTimer);
        renderTimer=setTimeout(render,75);
    }
    function invalidateControls(){
        edited();
        validControls=false;
        invalidateDosChecks();
        syncExports();
        queueRender();
    }
    for (const node of [mode,lower,upper,spin,referenceType,referencePath,offset]) {
        node.addEventListener('input',invalidateControls);
        node.addEventListener('change',invalidateControls);
    }
    for (const node of [title,font,line,ticks,primary,secondary,showEdges,projA,projB])
        node.addEventListener('change',queueRender);
    for (const node of [projectPath,projectAtoms,projectOrbital,projectStyle,compareAtoms,compareOrbital]) node.addEventListener('change',()=>{
        layoutProjection();
        if (!projection && !projectDirty) return;
        projectDirty=true;projection=null;projectNote.textContent='正在更新投影…';render();
        clearTimeout(projectionTimer);
        projectionTimer=setTimeout(()=>void project(),160);
    });
    setPending(null);
    loadRef.hidden=referencePath.parentElement.hidden=offset.parentElement.hidden=true;
    const saved=readSavedSession();
    if (saved && !initial.procar) stageSession(saved);
    if (initial.openPotential) {vacuum.path.value=initial.openPotential;vacuum.panel.open=true;}
    const refreshLanguage=()=>{
        alignment.refreshLanguage();render();
        for(const group of [...spectra,vacuumData])group.refresh();
    };
    doc.defaultView.addEventListener('rdt-language-change',refreshLanguage);
    void (async()=>{
        await refresh();
        if (!disposed && (initial.openPotential || saved?.vacuum?.open && vacuum.path.value.trim()) &&
            (bandFile.value.trim() || dosFile.value.trim())) await vacuum.refresh();
    })();
    return ()=>{
        doc.defaultView.removeEventListener('rdt-language-change',refreshLanguage);
        disposed=true;active?.abort();clearTimeout(renderTimer);clearTimeout(projectionTimer);help.dispose();sourcePicker.dispose();comparison.dispose();vacuum.dispose();spinAudit.dispose();
        for(const group of [...spectra,vacuumData])group.reset();
        massDialog?.close();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
}
