import {makeFigure} from './analysis-figure.mjs';
import {defaultPlot,plotStyle,plotFonts,plotPalette,publicationSvg,publicationRange} from './publication-plot.mjs';
import {importPlotTable} from './plot-data.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {uncertaintyTools} from './plot-error-controls.mjs';
import {plotArchive} from './plot-package.mjs';
import {exportProvenanceJSON} from './wb11-export-provenance.mjs';

const key='rdt.research.plotStyles.v1';
function presets(win) {
    try {
        const list=JSON.parse(win.localStorage.getItem(key) || '[]');
        if (!Array.isArray(list)) return [];
        return list.slice(0,40).flatMap(item=>{
            try {
                if (typeof item.name!=='string' || !item.name || item.name.length>48) return [];
                return [{name:item.name,...plotStyle(item.settings,item.series,item.includeRange)}];
            } catch {return [];}
        });
    } catch {return [];}
}

export function showNumericTable(doc,name,data,save) {
    const {tr}=researchUI(doc);
    let curves;
    try {
        if (data.size>12*1024*1024) throw Error('fileSize');
        curves=importPlotTable(data.text,name);
    } catch (e) {
        const problem=e.message==='fileSize' ? tr('仅支持不超过 12 MiB 的本地数值表。','Choose a local numeric table up to 12 MiB.') :
            e.message.startsWith('line:') ? tr('数值表列数或数值无效，行号 ','Invalid number or column count on line ')+e.message.slice(5) :
            tr('首列应为 X，之后应有 1–24 列有效数值，支持一行表头。','Use an X column followed by 1–24 numeric Y columns and at most one header.');
        throw Error(problem);
    }
    curves.forEach((curve,i)=>{curve.visible=i===0;curve.imported=false;});
    return showFigureStudio(doc,{kind:'data',title:name,xLabel:curves[0].xLabel,yLabel:curves.length===1 ? curves[0].label : 'Y',
        curves,table:true},save);
}

export function showFigureStudio(doc,model,save,parent=doc.body,restored) {
    const {win,el,ref,btn,row,select,input,field,tr,text,dialog}=researchUI(doc);
    const {panel,actions,main,signal}=dialog('rs-studio',tr('科研绘图','Plot studio'),
        tr('编辑副本，原数据不变。','Editing a copy. Source unchanged.'),parent);
    const layout=el('div','rs-plot-layout'),preview=el('div','rs-plot-preview'),controls=el('div','rs-plot-controls');
    const image=ref(el('img'),'preview'),problem=ref(el('p','rs-note'),'problem'),status=ref(el('p','rs-note'),'status');
    image.alt=tr('图表预览','Plot preview');
    problem.setAttribute('role','alert');status.setAttribute('role','status');
    const counts=ref(el('span','rs-sub'),'counts');
    const format=select('format',(win.rdtNative?.saveAnalysisPdf ? ['SVG','PDF','PNG'] : ['SVG','PNG']).map(f=>[f.toLowerCase(),f]));
    format.append(new win.Option(tr('可复现图包 ZIP','Plot package ZIP'),'zip'));
    const packageNote=ref(el('div','rd-reading-line rs-package-note'),'package-note');
    packageNote.append(el('strong','rd-caution',tr('共享前请核对。图包含所选曲线的全部数据，包括坐标范围外的点。','Review before sharing. Includes all points in selected series, even outside the axes.')),
        win.rdtReading.details(tr('图包内容','Package contents'),tr('可复现图包 ZIP','Plot package ZIP'),[
            {label:tr('随图保存','Included'),text:tr('所选曲线的全量数据、标签、误差、图形设置、SVG 与校验清单。','All data from checked series, labels, errors, settings, SVG and checksums.')},
            {label:tr('重新打开','Reopen'),text:tr('在「本地」选择图包，继续调整图表。','Choose the package in Local to continue editing.')}
        ]));
    packageNote.hidden=true;format.onchange=()=>packageNote.hidden=format.value!=='zip';
    const exportBtn=btn(tr('保存图表','Save plot'),'save-figure',exportFigure,'primary');
    format.setAttribute('aria-label',tr('导出格式','Export format'));
    const provenanceBtn=btn(tr('单独导出来源记录','Export provenance separately'),'save-provenance',exportProvenance);
    actions.prepend(format,exportBtn,provenanceBtn);
    const holder=el('div','rs-plot-sheet');
    holder.append(image,problem);preview.append(holder,counts,packageNote,status);
    layout.append(preview,controls);main.append(layout);
    const messages={
        dimensions:tr('宽、高须为 400–5000 的整数，总像素不超过 1600 万。','Use 400–5000 whole pixels per side, up to 16 megapixels.'),
        sizes:tr('字号为 8–80 px，线宽为 0.25–24 px。','Use a font size of 8–80 px and line width of 0.25–24 px.'),
        style:tr('样式无效，请重置。','Invalid style. Reset and try again.'),
        range:tr('下限必须小于上限，刻度间隔必须大于零。留空可自动确定。','Min must be below max. Tick intervals must be positive. Leave blank for auto.'),
        outside:tr('范围在数据之外。请调整边界或恢复自动范围。','Range is outside the data. Change the limits or restore auto range.'),
        ticks:tr('刻度重叠。请增大刻度间隔、减小字号或加大画布。','Ticks overlap. Increase the interval, reduce the font or enlarge the canvas.'),
        space:tr('绘图区太小。请调整图例位置、减小字号或加大画布。','Not enough space. Move the legend, reduce the font or enlarge the canvas.'),
        empty:tr('没有可绘制的数值。请勾选有效曲线或导入数值表。','No finite points. Select a curve or import a numeric table.'),
        fileSize:tr('仅支持不超过 12 MiB 的本地数值表。','Choose a local numeric table up to 12 MiB.'),
        errors:tr('误差数据无效，请检查各列长度和数值。','Check error column lengths and values.'),
        errorValue:tr('误差值必须为非负数。','Use a nonnegative uncertainty.'),
        errorGrid:tr('请选择同一行数、相同 X 顺序和数值的误差列或重复样本列。','Select columns with the same row count, X values and order.'),
        errorStyle:tr('绘制间隔须为 1–1000000 的整数，端帽半宽为 0–40 px。','Bar interval must be an integer from 1 to 1,000,000. Cap half-width must be 0–40 px.'),
        errorEmpty:tr('没有与曲线对应的有效误差值。','No finite uncertainties align with this curve.'),
        errorLimit:tr('当前误差棒超过 5 万条，请增大绘制间隔。图包仍保留所有数值。','More than 50,000 bars. Increase the stride. The package retains all values.'),
        replicates:tr('请至少选择两列重复测量。','Select at least two replicate columns.'),
        packageSize:tr('图包最多 64 MiB、200 万个数据点和 64 条曲线。','Plot packages support 64 MiB, 2 million points and 64 series.'),
        packageLabel:tr('请缩短图表或曲线名称，检查控制字符。','Shorten chart or series labels and check for control characters.'),
        columns:tr('需要一列横坐标、1–24 列纵坐标。','Use one X column and 1–24 Y columns.'),
        tooMany:tr('最多叠加 64 条曲线。','Overlay up to 64 curves.'),
        storage:tr('无法写入本机样式，请检查本地存储空间。','Could not write styles. Check local storage.'),
        name:tr('请输入样式名称。','Enter a style name.'),
        limit:tr('最多保存 40 套样式。','You can save up to 40 styles.')
    };
    const describe=e=>messages[e.message] || (e.message.startsWith('errorRow:')?tr('误差距离无效或为负，行 ','Invalid or negative uncertainty on row ')+e.message.split(':')[1]:
        e.message.startsWith('errorBounds:')?tr('上下界未包含中心值，行 ','Bounds exclude the center on row ')+e.message.split(':')[1]:e.message.startsWith('line:') ?
        tr('数值表列数或数值无效，行号 ','Invalid number or column count on line ')+e.message.split(':')[1] : text(e.message));
    const notes=(s,error=false)=>setNote(status,s,error);
    const block=(title,id,open=false)=>{
        const details=ref(el('details','rs-card'),id);
        details.open=open;details.append(el('summary','',title));controls.append(details);return details;
    };
    const cfg={},labels={};
    const number=(name,min,max,step='any')=>cfg[name]=input('number',name,{min,max,step});
    const check=name=>cfg[name]=input('checkbox',name);
    const chartText=v=>restored?String(v??''):text(v);
    const original={title:chartText(model?.title || ''),xLabel:chartText(model?.xLabel || ''),yLabel:chartText(model?.yLabel || ''),note:chartText(model?.note || '')};
    const normalizer=doc.createElement('canvas').getContext('2d');
    function color(value,i) {
        if (!normalizer || !value) return plotPalette[i%plotPalette.length];
        normalizer.fillStyle=plotPalette[i%plotPalette.length];normalizer.fillStyle=value;
        return /^#[\da-f]{6}$/i.test(normalizer.fillStyle) ? normalizer.fillStyle : plotPalette[i%plotPalette.length];
    }
    const base=(model?.curves || []).map((c,i)=>({...c,label:chartText(restored?c.label:c.label || 'Y'+(i+1)),color:color(c.color,i)}));
    let curves=base.map(c=>({...c})),timer,url,saving=false;
    const ranges=block(tr('坐标与刻度','Axes and ticks'),'axes',true);
    const auto=()=>{for (const key of ['xmin','xmax','xstep','ymin','ymax','ystep']) cfg[key].value='';};
    for (const axis of ['x','y']) {
        const line=row(el('strong','',axis.toUpperCase()));
        line.classList.add('rs-range-row');
        for (const [suffix,label] of [['min',tr('下限','Min')],['max',tr('上限','Max')],['step',tr('间隔','Tick step')]]) {
            const control=cfg[axis+suffix]=input('number',axis+suffix,{step:'any',placeholder:tr('自动','Auto')});
            control.setAttribute('aria-label',axis.toUpperCase()+' '+label);
            line.append(field(label,control));
        }
        ranges.append(line);
    }
    ranges.append(row(btn(tr('自动范围和刻度','Auto range and ticks'),'auto',()=>{auto();render();},'plain'),field(tr('网格','Grid'),check('grid'))));
    const appearance=block(tr('字体、线宽和图例','Font, line width and legend'),'style',true);
    cfg.font=select('font',plotFonts.map(f=>[f,f]));
    cfg.legend=select('legend',[['top',tr('上方','Above')],['bottom',tr('下方','Below')],['upper-left',tr('图内左上','Top left')],['upper-right',tr('图内右上','Top right')],['none',tr('隐藏','Off')]]);
    const grid=(...children)=>{const box=el('div','rs-plot-grid');box.append(...children);return box;};
    appearance.append(grid(field(tr('字体','Font'),cfg.font),field(tr('字号 (px)','Font size (px)'),number('size',8,80)),
        field(tr('图例','Legend'),cfg.legend),field(tr('线宽 (px)','Line width (px)'),number('lineWidth',.25,24,.25))));
    const channels=block(tr('曲线与叠加','Curves and overlays'),'series',true);
    const list=el('div','rs-series');
    const errors=uncertaintyTools(doc,block,{curves:()=>curves,refresh:()=>{series();render();},describe,notes});
    function series(reset=false) {
        list.replaceChildren();
        for (const [i,c] of curves.entries()) {
            const active=input('checkbox','series-visible',{checked:c.visible!==false});
            const picker=input('color','series-color',{value:c.color});
            const name=input('text','series-name',{value:c.label,maxLength:180,title:c.label});
            const dash=input('checkbox','series-dash',{checked:!!c.dash}),points=input('checkbox','series-points',{checked:!!c.markers});
            const line=row(active,picker,name);
            const options=row(field(tr('虚线','Dashed'),dash),field(tr('数据点','Markers'),points));
            if(c.pointsOnly){
                points.checked=c.markers=true;
                points.disabled=dash.disabled=true;
                dash.checked=c.dash=false;
                options.replaceChildren(el('span','rs-sub',tr('独立散点，无连线','Scatter points, no connecting line')));
            }
            const axes=['x','y'].filter(a=>c.errors?.[a]).join(', ').toUpperCase();
            if(axes)options.append(el('span','rs-has-bars','± '+axes));
            for (const [control,label] of [[active,tr('绘制','Plot')],[picker,tr('颜色','Color')],[name,tr('名称','Name')]]) control.setAttribute('aria-label',label+' '+(i+1));
            name.oninput=()=>c.label=name.value;name.onchange=()=>errors.columns();
            picker.oninput=()=>c.color=picker.value;
            active.oninput=()=>c.visible=active.checked;
            dash.oninput=()=>c.dash=dash.checked;points.oninput=()=>c.markers=points.checked;
            if (c.imported) options.append(btn(tr('移除','Remove'),'remove-series',()=>{curves.splice(i,1);series();render();},'plain'));
            const card=el('div','rs-series-item');card.append(line,options);list.append(card);
        }
        errors.columns(reset);
    }
    const file=input('file','import-file',{accept:'.dat,.tsv,.csv,.txt',hidden:true});
    const agree=input('checkbox','units');
    const choose=btn(tr('叠加本地数值表','Add a numeric table'),'import',()=>file.click());
    choose.disabled=true;agree.onchange=()=>choose.disabled=!agree.checked;
    file.onchange=async()=>{
        const selected=file.files[0];file.value='';
        if (!selected) return;
        try {
            if (selected.size>12*1024*1024) throw Error('fileSize');
            const extra=importPlotTable(await selected.text(),selected.name,curves.length);
            if (signal.aborted) return;
            if (curves.length+extra.length>64) throw Error('tooMany');
            curves.push(...extra);series();render();
            notes(tr('已添加曲线，沿用当前坐标范围。','Curves added using the current axis limits.'));
        } catch(e) {notes(describe(e),true);}
    };
    if (model?.table) channels.append(el('p','rs-sub',tr('默认选首个 Y 列。多列需同单位。','First Y selected. Match units across columns.')));
    channels.append(list,win.rdtReading.hint(tr('DAT / CSV / TSV 格式','DAT / CSV / TSV format'),
        tr('首列为 X，其余为 Y。可含一行表头，数值不会自动换算。','X first, then Y columns. One optional header. No unit conversion.')),
        field(tr('已核对坐标含义和单位','I checked axes and units'),agree),choose,file);
    const captions=block(tr('标题和坐标名称','Title and axis labels'),'captions');
    for (const [id,label] of [['title',tr('标题','Title')],['xLabel',tr('横坐标','X label')],['yLabel',tr('纵坐标','Y label')],['note',tr('脚注','Footnote')]]) {
        labels[id]=input('text',id,{maxLength:500});
        captions.append(field(label,labels[id]));
    }
    const dimensions=block(tr('画布尺寸和背景','Size and background'),'dimensions');
    dimensions.append(grid(field(tr('宽度 (px)','Width (px)'),number('width',400,5000,1)),field(tr('高度 (px)','Height (px)'),number('height',400,5000,1))),
        field(tr('透明背景','Transparent background'),check('transparent')));
    function settings() {
        return Object.fromEntries(Object.entries(cfg).map(([k,n])=>[k,n.type==='checkbox' ? n.checked :
            n.type==='number' ? n.validity.badInput ? NaN : n.value==='' ? '' : n.valueAsNumber : n.value]));
    }
    function fill(values) {
        for (const [k,value] of Object.entries(values)) if (cfg[k]) cfg[k][cfg[k].type==='checkbox' ? 'checked' : 'value']=value;
    }
    function render() {
        win.clearTimeout(timer);
        const config=settings();
        const data={...model,curves,...Object.fromEntries(Object.entries(labels).map(([k,n])=>[k,n.value]))};
        if (url) {URL.revokeObjectURL(url);url=undefined;}
        try {
            const svg=publicationSvg(data,config);
            url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
            image.src=url;image.hidden=false;holder.classList.toggle('rs-transparent',config.transparent);
            counts.textContent=config.width+' × '+config.height+' px · '+curves.filter(c=>c.visible!==false).length+tr(' 条曲线',' curves');
            setNote(problem,'');exportBtn.disabled=provenanceBtn.disabled=saving||!save;
            return {svg,config,data};
        } catch(e) {
            image.hidden=true;setNote(problem,describe(e),true);counts.textContent='';exportBtn.disabled=provenanceBtn.disabled=true;
        }
    }
    async function exportProvenance() {
        if(saving || !save)return;
        const state=render();
        if(!state)return;
        saving=true;exportBtn.disabled=provenanceBtn.disabled=true;
        try {
            const bounds=publicationRange(state.data,state.config),meta=model?.analysisProvenance ?? {};
            const json=exportProvenanceJSON({...meta,kind:format.value,filters:{
                x:{basis:meta.x?.basis,unit:meta.x?.unit,range:{min:bounds.xmin,max:bounds.xmax}},
                y:{basis:meta.y?.basis,unit:meta.y?.unit,range:{min:bounds.ymin,max:bounds.ymax}},
                visibleSeries:bounds.curves.length}});
            if(signal.aborted)return;
            const reply=await save({kind:'analysis-provenance',format:'json',text:json,
                blob:new Blob([json],{type:'application/json;charset=utf-8'})});
            if(!signal.aborted)notes(reply===false||reply?.cancelled?tr('已取消来源记录。','Provenance save cancelled.'):
                tr('已提交独立来源记录。','Separate provenance export requested.'));
        } catch(e) {if(!signal.aborted)notes(describe(e),true);}
        finally {saving=false;exportBtn.disabled=provenanceBtn.disabled=!problem.hidden;}
    }
    async function exportFigure() {
        const state=render();
        if (!state || saving) return;
        saving=true;exportBtn.disabled=provenanceBtn.disabled=true;
        try {
            const result=format.value==='zip'?{format:'zip',blob:await plotArchive(state.data,state.config)}:
                await makeFigure({renderSvg:()=>state.svg},{...state.config,format:format.value},doc);
            if(signal.aborted)return;
            const reply=await save({...result,kind:model?.kind || 'plot'});
            notes(reply?.cancelled ? tr('已取消保存。','Save cancelled.') : tr('已保存图表。','Plot saved.'));
        } catch(e) {notes(describe(e),true);}
        finally {saving=false;exportBtn.disabled=provenanceBtn.disabled=!problem.hidden;}
    }
    const library=block(tr('绘图样式','Plot styles'),'styles');
    const styleName=input('text','style-name',{maxLength:48,placeholder:tr('新样式名称','New style name')});
    const include=input('checkbox','include-range');
    const saved=select('saved-styles',[]);
    const refresh=(value='')=>{
        const stored=presets(win);
        saved.replaceChildren(new win.Option(tr('选择已保存的样式','Select a saved style'),''));
        for (const item of stored) saved.append(new win.Option(item.name,item.name));
        saved.value=value;
        apply.disabled=remove.disabled=!saved.value;
        saveStyle.textContent=stored.some(s=>s.name===styleName.value.trim()) ? tr('更新样式','Update style') : tr('保存样式','Save style');
    };
    const saveStyle=btn('','save-style',()=>{
        try {
            const name=styleName.value.trim();
            if (!name) throw Error('name');
            if (!render()) return;
            const stored=presets(win).filter(item=>item.name!==name);
            if (stored.length>=40) throw Error('limit');
            stored.unshift({name,...plotStyle(settings(),curves,include.checked)});
            win.localStorage.setItem(key,JSON.stringify(stored));
            refresh(name);notes(tr('样式已保存在本机。','Style saved locally.'));
        } catch(e) {notes(messages[e.message] || messages.storage,true);}
    });
    const apply=btn(tr('应用','Apply'),'apply-style',()=>{
        const item=presets(win).find(p=>p.name===saved.value);
        if (!item) {refresh();return;}
        fill(item.settings);
        include.checked=item.includeRange;
        curves.forEach((c,i)=>Object.assign(c,item.series[i] || {}));
        series();render();notes(tr('已按曲线顺序应用样式。','Style applied in curve order.'));
    });
    const remove=btn(tr('删除','Delete'),'delete-style',()=>{
        try {
            win.localStorage.setItem(key,JSON.stringify(presets(win).filter(p=>p.name!==saved.value)));
            styleName.value='';refresh();notes(tr('已删除样式。','Style deleted.'));
        } catch {notes(messages.storage,true);}
    },'plain');
    function reset() {
        fill(restored || {...defaultPlot,...model?.initialAxes});
        curves=base.map(c=>({...c}));
        for (const [k,n] of Object.entries(labels)) n.value=original[k];
        styleName.value='';include.checked=agree.checked=false;choose.disabled=true;
        refresh();series(true);render();notes('');
    }
    saved.onchange=()=>{styleName.value=saved.value;refresh(saved.value);};
    styleName.oninput=()=>refresh(saved.value);
    library.append(field(tr('已保存的样式','Saved styles'),saved),row(apply,remove),field(tr('名称','Name'),styleName),
        field(tr('同时保存坐标范围和刻度','Include axis limits and ticks'),include),saveStyle,
        el('p','rs-sub',tr('仅保存外观，按曲线顺序套用。不会保存标题、文件名或数据。','Styles follow curve order. Titles, file names and data are excluded.')));
    const jump=btn(tr('绘图样式','Plot styles'),'open-styles',()=>{
        library.open=true;library.scrollIntoView({block:'nearest'});styleName.focus({preventScroll:true});
    },'plain');
    const jumpErrors=btn(tr('误差棒','Error bars'),'open-errors',()=>{
        errors.box.open=true;errors.box.scrollIntoView({block:'nearest'});
        errors.box.querySelector('select').focus({preventScroll:true});
    },'plain');
    const board=btn(tr('科研组图','Figure layout'),'board',async()=>{
        const state=render();if(!state)return;
        try{
            const {openBoard}=await import('./board-view.mjs');
            if(panel.open)openBoard(doc,panel,state,save);
        }catch(e){setNote(status,text(e.message),true);}
    });
    preview.append(row(board,jumpErrors,jump,btn(tr('重置并移除叠加数据','Reset and clear imports'),'reset-plot',reset,'plain')));
    controls.addEventListener('input',e=>{
        if (library.contains(e.target) || errors.box.contains(e.target) || e.target===file || e.target===agree) return;
        win.clearTimeout(timer);notes('');timer=win.setTimeout(render,90);
    });
    signal.addEventListener('abort',()=>{win.clearTimeout(timer);if (url) URL.revokeObjectURL(url);},{once:true});
    reset();panel.showModal();
    return panel;
}
