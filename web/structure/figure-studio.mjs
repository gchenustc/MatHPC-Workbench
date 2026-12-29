import {figureSaveMessage,makeFigure} from './analysis-figure.mjs';
import {defaultPlot,plotStyle,plotFonts,plotPalette,publicationSvg,publicationRange,pickPlotSetting} from './publication-plot.mjs';
import {readPlotTable,plotTableCurves} from './plot-data.mjs';
import {withTableHeader} from './plot-table-header.mjs';
import {pasteTable,tableByteLimit} from './plot-paste.mjs';
import {columnControls,displayColumns} from './plot-column-controls.mjs';
import {overlayControls,prepareOverlay} from './plot-overlays.mjs';
import {pickSeries,usesSeriesPicker} from './plot-series-picker.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {uncertaintyTools} from './plot-error-controls.mjs';
import {axisControls} from './plot-axis-controls.mjs';
import {clippingButton} from './plot-clipping.mjs';
import {ordinateControls,seriesAxes,axisUnits,sideCaption,plotFilters,xUnitButton,energyReferenceButton} from './plot-ordinate-controls.mjs';
import {defaultRightAxis} from './plot-axis.mjs';
import {referenceControls} from './plot-reference-controls.mjs';
import {rangeControls} from './plot-range-controls.mjs';
import {zoomXSettings} from './plot-range.mjs';
import {probeControls} from './plot-probe-controls.mjs';
import {showPlotInterval} from './plot-interval-view.mjs';
import {styleControls} from './plot-style-controls.mjs';
import {plotArchive} from './plot-package.mjs';
import {plotHistory} from './plot-history.mjs';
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

function tableIssue(error,tr){
    const {message:code,numericRange,fieldIssue,widthIssue,emptyColumn}=error;
    if(error.commentIssue){
        const {kind,expected,bodyLine}=error.commentIssue,line=code.slice(5);
        const label=kind==='units'?tr('单位','units'):tr('列名','column names');
        return tr('第 '+line+' 行的'+label+'与第 '+bodyLine+' 行的 '+expected+' 列不对应。请检查分隔符，空位用 "" 表示。',
            'Line '+line+' lists '+label+' for a different number of columns. Match the '+expected+' columns on line '+bodyLine+'. Use "" for a blank.');
    }
    if(widthIssue){
        const line=code.slice(5),{expected,actual}=widthIssue;
        return actual===undefined?
            tr('第 '+line+' 行超过 '+expected+' 列。请检查多余的分隔符。','Line '+line+' has more than '+expected+' columns. Check for extra separators.'):
            tr('第 '+line+' 行应有 '+expected+' 列，读到 '+actual+' 列。请检查分隔符或缺值。',
                'Line '+line+' needs '+expected+' columns. Found '+actual+'. Check separators and missing values.');
    }
    if(fieldIssue){
        const {line,column,kind}=fieldIssue;
        const position=tr('第 '+line+' 行第 '+column+' 列','Line '+line+', column '+column+'. ');
        if(kind==='headerConflict')return position+tr('与第 '+fieldIssue.headerLine+' 行的列名不一致。请核对列名和单位。',
            'Column name differs from line '+fieldIssue.headerLine+'. Check names and units.');
        if(kind==='unitConflict')return position+tr('与第 '+fieldIssue.headerLine+' 行的单位不一致。请核对单位。',
            'Unit differs from line '+fieldIssue.headerLine+'. Check the units.');
        if(kind==='flag')return position+tr('的 break_before 只能填 0 或 1。','Use 0 or 1 for break_before.');
        if(kind==='scf')return position+tr('的 SCF 收敛标记应为 0、1 或留空。','Use 0, 1 or a blank for SCF convergence.');
        if(kind==='record')return position+tr('需要正整数记录序号。','Use a positive integer for the record index.');
        if(kind==='reason')return position+tr('的原因码无效。请核对原始压力表。','Check the reason code in the original pressure table.');
        if(kind==='axis')return position+tr('缺少 X 值。请填入数值。','Enter the missing X value.');
        if(kind==='unclosed')return position+tr('缺少结束双引号。','Add the closing double quote.');
        if(kind==='quote')return position+tr('的引号位置有误。请检查字段边界。','Check the quotes and separator around this field.');
        return position+tr('需要有效数值。','Enter a valid number.');
    }
    if(emptyColumn)return tr('第 '+emptyColumn+' 列没有数值。请补入数据或移除此列。',
        'Column '+emptyColumn+' has no numeric values. Add data or remove the column.');
    if(numericRange){
        const {line,column,kind}=numericRange;
        return tr('第 '+line+' 行第 '+column+' 列的数值','Line '+line+', column '+column+'. The value ')+
            (kind==='underflow'?tr('太小，读入会变为零。','would round to zero.'):tr('超出可表示范围。','is too large to represent.'))+
            tr('请核对指数或换算单位。',' Check the exponent or rescale the units.');
    }
    if(code==='velocityUnits')return tr('速度单位冲突，请将相同单位的运行段分开导出。','Conflicting speed units. Export each group of matching units separately.');
    if(code==='tableUnits')return tr('表头与单位声明冲突，请核对原表。','Column headers and declared units disagree. Check the source table.');
    if(code==='pressureUnavailable')return tr('没有可绘制的压力值。请查看原表 reason 列，核对维数、单位和张量分量。',
        'No pressure values to plot. Check the reason column, dimensions, units and tensor components.');
    if(error.pressureHeader)return tr('请保留 LAMMPS 压力表原有的列名、单位行和制表符。',
        'Keep the original LAMMPS pressure column names, units and tab separators.');
    if(error.thermoHeader)return tr('请保留 LAMMPS 热力学表原有的列名、单位行和制表符。',
        'Keep the original LAMMPS thermo column names, units and tab separators.');
}

export function openNumericTable(doc,name,data,save,active){
    return withTableHeader(researchUI(doc),line=>showNumericTable(doc,name,data,save,line),{active});
}

export function pasteNumericTable(doc,save,active=()=>true){
    const ui=researchUI(doc);
    return pasteTable(ui,{active,accept:(data,parent,signal)=>withTableHeader(ui,
        line=>showNumericTable(doc,ui.tr('粘贴的数据','Pasted data'),data,save,line),
        {parent,signal,active:()=>parent.open&&active()})});
}

function importProblem(error,message){
    const issue=Error(message);
    if(error.headerCandidate)issue.headerCandidate=error.headerCandidate;
    if(/^line:\d+$/.test(error.message))issue.line=Number(error.message.slice(5));
    if(issue.line&&error.selection)issue.selection=error.selection;
    return issue;
}

export function showNumericTable(doc,name,data,save,headerLine) {
    const {tr}=researchUI(doc);
    let table;
    try {
        if (data.size>tableByteLimit) throw Error('fileSize');
        table=readPlotTable(data.text,name,{headerLine});
        if(table.centerIndex!==undefined)table.names[table.centerIndex]=tr('分块中心','Block center');
    } catch (e) {
        const problem=e.message==='fileSize' ? tr('仅支持不超过 12 MiB 的本地数值表。','Choose a local numeric table up to 12 MiB.') :
            e.message.startsWith('line:') ? tr('数值表列数或数值无效，行号 ','Invalid number or column count on line ')+e.message.slice(5) :
            tr('普通表首列为 X，后接 1–24 列数值。CP2K、VASP 和 LAMMPS 热力学分析表最多 96 列，需保留原表头和制表符。','Use X and 1–24 Y columns. CP2K, VASP and LAMMPS thermo tables support up to 96 columns with their original headers and tabs.');
        throw importProblem(e,tableIssue(e,tr)??problem);
    }
    return showPlotTable(doc,name,table,save);
}

export function showPlotTable(doc,name,table,save,parent=doc.body){
    let curves=displayColumns(plotTableCurves(table));
    if(usesSeriesPicker(table))curves=curves.slice(0,1);
    curves.forEach((curve,i)=>{curve.visible=i===0;curve.imported=false;});
    return showFigureStudio(doc,{kind:'data',title:name,xLabel:curves[0].xLabel,yLabel:table.engine||table.primary.length===1 ? curves[0].label : 'Y',
        curves,table:true},save,parent,undefined,table);
}

export function showFigureStudio(doc,model,save,parent=doc.body,restored,table) {
    const ui=researchUI(doc);
    const {win,el,ref,btn,row,select,input,field,tr,text,dialog}=ui;
    const {panel,actions,main,signal}=dialog('rs-studio',tr('科研绘图','Plot studio'),
        tr('编辑副本，原数据不变。','Editing a copy. Source unchanged.'),parent);
    const layout=el('div','rs-plot-layout'),preview=el('div','rs-plot-preview'),controls=el('div','rs-plot-controls');
    const image=ref(el('img'),'preview'),problem=ref(el('p','rs-note'),'problem'),status=ref(el('p','rs-note'),'status');
    image.alt=tr('图表预览','Plot preview');
    image.tabIndex=0;image.setAttribute('role','button');
    image.title=tr('点击曲线、参考标记、画框、图例或文字定位设置。按回车编辑首条曲线。','Select a curve, reference, frame, legend or label to edit it. Enter edits the first visible curve.');
    image.setAttribute('aria-label',image.alt+' · '+image.title);
    problem.setAttribute('role','alert');status.setAttribute('role','status');
    const counts=ref(el('span','rs-sub'),'counts');
    const format=select('format',(win.rdtNative?.saveAnalysisPdf ? ['SVG','PDF','PNG'] : ['SVG','PNG']).map(f=>[f.toLowerCase(),f]));
    format.append(new win.Option(tr('可复现图包 ZIP','Plot package ZIP'),'zip'));
    const packageNote=ref(el('div','rd-reading-line rs-package-note'),'package-note');
    packageNote.append(el('strong','rd-caution',tr('共享前请核对。图包含所选曲线的全部数据，包括坐标范围外的点。','Review before sharing. Includes all points in selected series, even outside the axes.')),
        win.rdtReading.details(tr('图包内容','Package contents'),tr('可复现图包 ZIP','Plot package ZIP'),[
            {label:tr('随图保存','Included'),text:tr('所选曲线的全量数据、标签、误差、图形设置、SVG 与校验清单。','All data from checked series, labels, errors, settings, SVG and checksums.')},
            {label:tr('能量参考','Energy reference'),text:tr('带参考记录的谱线会保留来源文件名。单独导出的来源记录只按曲线顺序列出能量基准与平移量，省略文件名。','Spectra with energy references retain source file names. Separate provenance records give the references and shifts in series order and omit file names.')},
            {label:tr('重新打开','Reopen'),text:tr('在「本地」选择图包，继续调整图表。','Choose the package in Local to continue editing.')}
        ]));
    packageNote.hidden=true;format.onchange=()=>{packageNote.hidden=format.value!=='zip';notes('');};
    const exportBtn=btn(tr('保存图表','Save plot'),'save-figure',()=>exportFigure(false),'primary');
    format.setAttribute('aria-label',tr('导出格式','Export format'));
    const provenanceBtn=btn(tr('单独导出来源记录','Export provenance separately'),'save-provenance',()=>exportFigure(true));
    const undo=btn(tr('撤销','Undo'),'plot-undo',()=>navigate(false),'plain');
    const redo=btn(tr('重做','Redo'),'plot-redo',()=>navigate(true),'plain');
    undo.title=tr('撤销上次绘图修改','Undo last plot edit')+' · Ctrl+Z';
    redo.title=tr('重做绘图修改','Redo plot edit')+' · Ctrl+Y';
    undo.setAttribute('aria-keyshortcuts','Control+z Meta+z');
    redo.setAttribute('aria-keyshortcuts','Control+y Control+Shift+z Meta+Shift+z');
    actions.prepend(undo,redo,format,exportBtn,provenanceBtn);
    const holder=el('div','rs-plot-sheet');
    holder.append(image,problem);preview.append(holder,counts,packageNote,status);
    layout.append(preview,controls);main.append(layout);
    const messages={
        dimensions:tr('宽、高须为 400–5000 的整数，总像素不超过 1600 万。','Use 400–5000 whole pixels per side, up to 16 megapixels.'),
        sizes:tr('字号为 8–80 px，线宽为 0.25–24 px。','Use a font size of 8–80 px and line width of 0.25–24 px.'),
        minorTicks:tr('次刻度数为 0–9 的整数，刻度长度为 0–40 px。','Use 0–9 minor ticks and lengths of 0–40 px.'),
        symbolStyle:tr('点直径为 1–64 px，描边为 0.25–12 px，取点间隔为 1–1000000 的整数。','Use diameter 1–64 px, outline 0.25–12 px and an integer stride of 1–1,000,000.'),
        legendStyle:tr('图例字号为 8–80 px，最多 8 列。','Use a legend font of 8–80 px and up to 8 columns.'),
        axisStyle:tr('请检查轴比例、方向和数字格式。','Check the axis scale, direction and number format.'),
        ordinate:tr('请为曲线选择左 Y 轴或右 Y 轴。','Choose the left or right Y axis for this curve.'),
        rEmpty:tr('右 Y 轴没有有效的数值对，请检查选中的曲线。','No finite X/Y pairs on the right axis. Check the selected curves.'),
        reference:tr('请核对参考标记的坐标轴、颜色和标签。','Check reference axes, colors and labels.'),
        referenceValue:tr('请填写参考线位置，使用原坐标单位。','Enter a line position in axis units.'),
        referenceRange:tr('区间下限须小于上限，反向轴也按数值从小到大填写。','Enter the lower value first, even on a reversed axis.'),
        referenceStroke:tr('请选择线型并设置 0.25–24 px 线宽。','Choose a line style and a width of 0.25–24 px.'),
        referenceOpacity:tr('区间不透明度须为 1–100 的整数。','Use a whole band opacity from 1 to 100 percent.'),
        referenceLimit:tr('最多设置 16 项参考标记。','Use up to 16 reference lines and bands.'),
        axisDigits:tr('小数位数须为 0–15 的整数。','Use 0–15 decimal places.'),
        xLogDomain:tr('X 轴有非正值。请检查范围、数据和误差棒，或改用线性轴。','X has nonpositive values. Check limits, samples and error bars or use a linear X axis.'),
        yLogDomain:tr('Y 轴有非正值。请检查范围、数据和误差棒，或改用线性轴。','Y has nonpositive values. Check limits, samples and error bars or use a linear Y axis.'),
        rLogDomain:tr('右 Y 轴有非正值。请检查范围、数据和误差棒，或改用线性轴。','Right Y has nonpositive values. Check limits, samples and error bars or use a linear right axis.'),
        xPrecision:tr('X 轴刻度无法区分。请增加小数位数，或将数字格式改为自动。','X tick labels lose precision. Increase decimals or use Auto.'),
        yPrecision:tr('Y 轴刻度无法区分。请增加小数位数，或将数字格式改为自动。','Y tick labels lose precision. Increase decimals or use Auto.'),
        rPrecision:tr('右 Y 轴刻度无法区分。请增加小数位数，或改用自动格式。','Right Y tick labels lose precision. Increase decimals or use Auto.'),
        logStep:tr('对数轴幂间隔须为 1–632 的整数，留空自动确定。','Use a whole interval of 1–632 decades or leave blank for Auto.'),
        logNoTicks:tr('当前对数范围内没有指定的主刻度，请将间隔留空。','No major ticks in this log range. Leave the interval blank for Auto.'),
        style:tr('样式无效，请重置。','Invalid style. Reset and try again.'),
        range:tr('下限必须小于上限，刻度间隔必须大于零。留空可自动确定。','Min must be below max. Tick intervals must be positive. Leave blank for auto.'),
        outside:tr('范围在数据之外。请调整边界或恢复自动范围。','Range is outside the data. Change the limits or restore auto range.'),
        ticks:tr('刻度重叠。请增大刻度间隔、减小字号或加大画布。','Ticks overlap. Increase the interval, reduce the font or enlarge the canvas.'),
        pathTicks:tr('X 轴标签重叠。可改用数字刻度，也可加宽画布或减小字号。','X labels overlap. Use numbers, widen the plot or reduce the font size.'),
        space:tr('绘图区太小。请调整图例位置、减小字号或加大画布。','Not enough space. Move the legend, reduce the font or enlarge the canvas.'),
        empty:tr('没有可绘制的数值。请勾选有效曲线或导入数值表。','No finite points. Select a curve or import a numeric table.'),
        fileSize:tr('仅支持不超过 12 MiB 的本地数值表。','Choose a local numeric table up to 12 MiB.'),
        errors:tr('误差数据无效，请检查各列长度和数值。','Check error column lengths and values.'),
        errorValue:tr('误差值必须为非负数。','Use a nonnegative uncertainty.'),
        errorGrid:tr('请选择同一行数、相同 X 顺序和数值的误差列或重复样本列。','Select columns with the same row count, X values and order.'),
        errorStyle:tr('绘制间隔须为 1–1000000 的整数，端帽半宽为 0–40 px。','Bar interval must be an integer from 1 to 1,000,000. Cap half-width must be 0–40 px.'),
        errorEmpty:tr('没有与曲线对应的有效误差值。','No finite uncertainties align with this curve.'),
        errorLimit:tr('当前误差棒超过 5 万条，请增大绘制间隔。图包仍保留所有数值。','More than 50,000 bars. Increase the stride. The package retains all values.'),
        skippedMarkers:tr('取点间隔跳过了图中全部散点。','The marker interval skips every point in the plot.'),
        markerLimit:tr('标记超过 12 万个。增大取点间隔可保留原始数据。','Over 120,000 markers. A larger row interval keeps the source data intact.'),
        replicates:tr('请至少选择两列重复测量。','Select at least two replicate columns.'),
        replicateSource:tr('请选择不同的原始样本，均值曲线不能重复计入。','Choose distinct raw replicates. Mean curves cannot be counted again.'),
        packageSize:tr('图包最多 64 MiB、200 万个数据点和 64 条曲线。','Plot packages support 64 MiB, 2 million points and 64 series.'),
        packageLabel:tr('请缩短图表或曲线名称，检查控制字符。','Shorten chart or series labels and check for control characters.'),
        columns:tr('普通表须有 X 和 1–24 列 Y。CP2K、VASP 和 LAMMPS 热力学分析表最多 96 列。','Use X and 1–24 Y columns. CP2K, VASP and LAMMPS thermo tables support up to 96 columns.'),
        tooMany:tr('最多叠加 64 条曲线。','Overlay up to 64 curves.'),
        storage:tr('无法写入本机样式，请检查本地存储空间。','Could not write styles. Check local storage.'),
        name:tr('请输入样式名称。','Enter a style name.'),
        limit:tr('最多保存 40 套样式。','You can save up to 40 styles.')
    };
    const describe=e=>e.message==='errorUnit'&&e.units?
        e.axis+tr(' 轴单位不一致（',' units differ (')+e.units.join(' ≠ ')+
            tr('）。请选择同单位的列，或先换算数据。','). Select matching columns or convert the data first.'):
        tableIssue(e,tr) || messages[e.reason] || messages[e.message] || (e.message.startsWith('replicateRange:')?
        tr('第 '+e.message.split(':')[1]+' 行的均值或误差超出数值范围，请统一调整单位后重试。',
            'Mean or uncertainty out of range on row '+e.message.split(':')[1]+'. Rescale all samples to the same unit and try again.'):
        e.message.startsWith('errorRow:')?tr('误差距离无效或为负，行 ','Invalid or negative uncertainty on row ')+e.message.split(':')[1]:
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
    const original={title:chartText(model?.title || ''),xLabel:chartText(model?.xLabel || ''),yLabel:chartText(model?.yLabel || ''),
        rLabel:chartText(model?.rLabel||''),legendTitle:chartText(model?.legendTitle||''),note:chartText(model?.note || '')};
    const normalizer=doc.createElement('canvas').getContext('2d');
    function color(value,i) {
        if (!normalizer || !value) return plotPalette[i%plotPalette.length];
        normalizer.fillStyle=plotPalette[i%plotPalette.length];normalizer.fillStyle=value;
        return /^#[\da-f]{6}$/i.test(normalizer.fillStyle) ? normalizer.fillStyle : plotPalette[i%plotPalette.length];
    }
    const base=(model?.curves || []).map((c,i)=>({...c,label:chartText(restored?c.label:c.label || 'Y'+(i+1)),color:color(c.color,i)}));
    let curves=base.map(c=>({...c})),timer,url,saving=false,previewState;
    const grid=(...children)=>{const box=el('div','rs-plot-grid');box.append(...children);return box;};
    const ordinates=ordinateControls(ui,{getCurves:()=>curves,change(){
        followY=true;
        updateYCaption();
        notes('');render();
    }});
    const styles=styleControls(ui,{cfg,block,check,number,grid,ordinates,getCurves:()=>curves,render,
        onSync(key,count){
            edits.endGroup();
            const name=key==='strokeWidth'?tr('线宽','Line width'):tr('点直径','Marker diameter');
            if(render())notes(tr('已同步 '+count+' 条曲线的'+name+'，可撤销。',
                name+' applied to '+count+' series. You can undo this.'));
        },
        onRemove:i=>{curves.splice(i,1);series();render();},onRename:()=>{errors.columns();syncOverlays(true);}});
    labels.legendTitle=styles.legendTitle;
    const axes=axisControls(ui,{cfg,block,grid,check,render,namedX:!!model?.axisAnnotations?.xTicks?.length});
    const refs=referenceControls(ui,{block,grid,render,view:()=>previewState,
        pickRange:(trigger,commit)=>range.arm(trigger,commit),
        interval:(data,lo,hi)=>showPlotInterval(ui,panel,data,lo,hi,save,signal,bounds=>zoomX(bounds,data)),
        active:a=>a==='x'||(a==='r'?sides.right:sides.left),
        context:a=>a==='x'?(table?String(currentX):''):visibleKey(a)});
    const previewActions={panel,image,holder,counts,signal,view:()=>previewState};
    const range=rangeControls(ui,{...previewActions,onArm:()=>probe.stop(),
        zoomX:bounds=>{const error=zoomX(bounds);if(error)notes(error,true);},
        create:bounds=>refs.addInterval(bounds)});
    const probe=probeControls(ui,{...previewActions,onArm:()=>range.sync(true)});
    const errors=uncertaintyTools(doc,block,{curves:()=>curves,refresh:()=>{series();render();},describe,notes});
    let followY=!!table?.engine,currentX=table?.xIndex;
    const xTitles=new Map(),yTitles=new Map(),ids=new WeakMap();
    let serial=0,sides={},mirror=false,rightTicks=true;
    function visibleKey(a='y'){
        return a+':'+curves.filter(c=>c.visible!==false&&(a==='r')===(c.yAxis==='right')).map(c=>{
            if(table&&!c.imported&&c.sourceIndex!==undefined)return 'col'+c.sourceIndex;
            if(!ids.has(c.y))ids.set(c.y,++serial);
            return ids.get(c.y);
        }).join(',');
    }
    function updateYCaption(){
        for(const a of ['y','r'])labels[a+'Label'].value=yTitles.get(visibleKey(a))??sideCaption(curves,a);
    }
    function showOrdinates(){
        const {left,right}=seriesAxes(curves);
        for(const a of ['y','r'])axes.units(a,axisUnits(curves,a));
        if(left===sides.left&&right===sides.right)return;
        // Single-axis mirrors and independent ticks have separate drafts.
        if(sides.right!==undefined&&right!==sides.right){
            if(right){mirror=cfg.tickRight.checked;cfg.tickRight.checked=rightTicks;}
            else{rightTicks=cfg.tickRight.checked;cfg.tickRight.checked=mirror;}
        }
        sides={left,right};
        axes.display(left,right);
        labels.rLabel.parentElement.hidden=!right;
        labels.yLabel.parentElement.hidden=!left&&right;
        labels.yLabel.parentElement.firstElementChild.textContent=right?tr('左 Y 轴标题','Left Y label'):tr('纵坐标','Y label');
    }
    const columns=table&&columnControls(ui,table,{grid,channels:styles.channels,getCurves:()=>curves,onChange(next,{changed,swap,replaced,chosen,xIndex}){
        cancelRead();
        curves=next;
        if(chosen){
            followY=true;
            axes.clear('y');
            axes.clear('r');
        }
        if(changed){
            currentX=xIndex;
            labels.xLabel.value=xTitles.get(currentX)??curves[0].xLabel;
            axes.clear('x');
            if(replaced){
                followY=true;
                updateYCaption();
                axes.clear('y');
                axes.clear('r');
            }else if(followY)updateYCaption();
            agree.checked=false;lockImports(true);
        }
        series(true);render();
        notes(swap?tr('原横坐标暂作纵坐标，切回时恢复原曲线。','The previous X is temporarily Y. Switch back to restore the original series.'):
            tr('保留原始行顺序和文件断点。','Original row order and file breaks preserved.'));
    }});
    function series(reset=false) {
        if(followY)updateYCaption();
        columns?.sync();
        styles.series();
        syncOverlays();
        errors.columns(reset);
    }
    const file=input('file','import-file',{accept:'.dat,.tsv,.csv,.txt',hidden:true});
    const agree=input('checkbox','units');
    const choose=btn(tr('叠加本地数值表','Add a numeric table'),'import',()=>file.click());
    const paste=btn(tr('粘贴叠加','Paste overlay'),'paste-overlay',()=>{
        if(!agree.checked||paste.disabled)return;
        const id=++request;
        lockImports(true);
        const draft=pasteTable(ui,{parent:panel,signal,overlay:true,active:()=>id===request&&panel.open,
            accept:async({text},parent,lifetime)=>{
                try{return await addTable(text,tr('粘贴的数据','Pasted data'),id,parent,lifetime);}
                catch(error){throw importProblem(error,describe(error));}
            }});
        draft?.addEventListener('close',()=>finishRead(id),{once:true});
    });
    let request=0,groupNumber=0;
    function lockImports(locked){choose.disabled=paste.disabled=locked;}
    function finishRead(id){if(!signal.aborted&&id===request)lockImports(!agree.checked);}
    function cancelRead(){request++;lockImports(!agree.checked);}
    lockImports(true);agree.onchange=cancelRead;
    file.onchange=async()=>{
        const selected=file.files[0];file.value='';
        if (!selected||!agree.checked) return;
        const id=++request;
        lockImports(true);
        try {
            if (selected.size>tableByteLimit) throw Error('fileSize');
            const raw=await selected.text();
            await addTable(raw,selected.name,id,panel,signal);
        } catch(e) {if(!signal.aborted&&id===request)notes(describe(e),true);}
        finally {finishRead(id);}
    };
    async function addTable(raw,name,id,parent,lifetime){
        const active=()=>!signal.aborted&&!lifetime.aborted&&panel.open&&parent.open&&id===request&&agree.checked;
        if(!active())return;
        const extraTable=await withTableHeader(ui,headerLine=>readPlotTable(raw,name,{headerLine}),
            {parent,signal:lifetime,active});
        if(!extraTable||!active())return;
        let extra=displayColumns(plotTableCurves(extraTable,{offset:curves.length}));
        if(usesSeriesPicker(extraTable)){
            if(curves.length>=64)throw Error('tooMany');
            const ids=await pickSeries(ui,extraTable,extra,[extra[0].sourceIndex],parent,Math.min(24,64-curves.length));
            if(!ids||!active())return;
            extra=extra.filter(c=>ids.includes(c.sourceIndex));
            for(const c of extra)c.visible=true;
        }else if(extraTable.engine)extra.forEach((c,i)=>c.visible=i===0);
        if (curves.length+extra.length>64) throw Error('tooMany');
        const group=++groupNumber,added=prepareOverlay(curves,extra,group);
        curves.push(...added);series();render();
        if(extraTable.velocityConflict)notes(tr('已跳过单位冲突的速率列。','Skipped speed columns with conflicting units.'),true);
        else if(added.some((c,i)=>c.label!==extra[i].label))notes(tr('已叠加，重名曲线以 ['+group+'] 标识。请核对坐标和单位。',
            'Added overlay. Matching names start with ['+group+']. Check axes and units.'));
        else notes(tr('已添加曲线，请核对坐标和单位。','Curves added. Check the axes and units.'));
        return true;
    }
    if (table) styles.overlay.append(el('p','rs-sub',tr('请核对叠加表的横坐标与单位。','Check the added table’s X column and units.')));
    styles.overlay.append(win.rdtReading.hint(tr('DAT / CSV / TSV 格式','DAT / CSV / TSV format'),
        tr('默认首列为 X。可用 300、600 等数字作列名。首行含义不明确时，请先确认。识别 LAMMPS、CP2K、VASP 分析表中的时间或步号，保留断点，单位不换算。','X defaults to the first column. Numeric headers such as 300 and 600 are supported. Confirm ambiguous headings. LAMMPS, CP2K and VASP analysis tables use time or step where available. Breaks are kept. No unit conversion.')),
        field(tr('已核对坐标含义和单位','I checked axes and units'),agree),row(choose,paste),file);
    const syncOverlays=overlayControls(ui,styles.overlay,()=>curves,(group,n)=>{
        cancelRead();
        curves=curves.filter(c=>c.overlayGroup!==group);
        series();render();
        notes(tr('已移除叠加 '+group+' 的 '+n+' 条曲线。','Removed overlay '+group+' ('+n+' series).')+
            (edits.canUndo?tr(' 可撤销。',' You can undo this.'):''));
    });
    const captions=block(tr('标题、坐标名与字体','Labels and font'),'captions');
    cfg.font=select('font',plotFonts.map(f=>[f,f]));
    captions.append(grid(field(tr('字体','Font'),cfg.font),field(tr('字号 (px)','Font size (px)'),number('size',8,80))));
    for (const [id,label] of [['title',tr('标题','Title')],['xLabel',tr('横坐标','X label')],['yLabel',tr('纵坐标','Y label')],
        ['rLabel',tr('右 Y 轴标题','Right Y label')],['note',tr('脚注','Footnote')]]) {
        labels[id]=input('text',id,{maxLength:500});
        captions.append(field(label,labels[id]));
    }
    const dimensions=block(tr('画布尺寸和背景','Size and background'),'dimensions');
    dimensions.append(grid(field(tr('宽度 (px)','Width (px)'),number('width',400,5000,1)),field(tr('高度 (px)','Height (px)'),number('height',400,5000,1))),
        field(tr('透明背景','Transparent background'),check('transparent')));
    const sideFields=Object.keys(defaultRightAxis);
    function settings() {
        const out=Object.fromEntries(Object.entries(cfg).map(([k,n])=>[k,n.type==='checkbox' ? n.checked : (k==='legendColumns'||k.endsWith('Digits')) ? Number(n.value) :
            n.type==='number' ? n.validity.badInput ? NaN : n.value==='' ? '' : n.valueAsNumber : n.value]));
        // Hidden drafts must not block the other side or leak into a package.
        if(!sides.right)for(const k of sideFields)delete out[k];
        if(!sides.left&&sides.right)for(const k of sideFields){
            const key='y'+k.slice(1);out[key]=defaultPlot[key];
        }
        return out;
    }
    function fill(values) {
        for (const [k,value] of Object.entries(values)) if (cfg[k]) cfg[k][cfg[k].type==='checkbox' ? 'checked' : 'value']=value;
        axes.filled(values);
    }
    const edits=plotHistory({copyCurve:errors.copyCurve});
    const raw=fields=>Object.fromEntries(Object.entries(fields).map(([key,n])=>[key,n.type==='checkbox'?n.checked:n.value]));
    function syncHistory(){
        undo.disabled=!edits.canUndo;redo.disabled=!edits.canRedo;
    }
    function checkpoint(key){
        edits.record({state:{cfg:raw(cfg),labels:raw(labels),followY,currentX,mirror,rightTicks,
            xTitles:[...xTitles],yTitles:[...yTitles],axes:axes.snapshot(),refs:refs.snapshot(),columns:columns?.snapshot()},
            curves,cached:columns?.cached()},key);
        syncHistory();
    }
    function navigate(forward){
        const snapshot=forward?edits.redo():edits.undo();
        if(!snapshot)return;
        const focused=doc.activeElement,editor=styles.selectedIndex(),s=snapshot.state;
        win.clearTimeout(timer);probe.stop();range.sync(false);
        agree.checked=false;cancelRead();
        curves=snapshot.curves;
        currentX=s.currentX;followY=s.followY;mirror=s.mirror;rightTicks=s.rightTicks;sides={};
        xTitles.clear();yTitles.clear();
        for(const [key,title] of s.xTitles)xTitles.set(key,title);
        for(const [key,title] of s.yTitles)yTitles.set(key,title);
        fill(s.cfg);axes.restore(s.axes);
        columns?.restore(s.columns,snapshot.cached);
        refs.restore(s.refs);
        series(true);
        if(curves[editor])styles.focusCurve(curves[editor]);
        for(const [key,n] of Object.entries(labels))n.value=s.labels[key];
        render();syncHistory();
        if(focused===undo&&undo.disabled)redo.focus({preventScroll:true});
        if(focused===redo&&redo.disabled)undo.focus({preventScroll:true});
        notes(forward?tr('已重做。','Edit restored.'):tr('已撤销。','Edit undone.'));
    }
    panel.addEventListener('keydown',e=>{
        if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||!(e.ctrlKey||e.metaKey)||
            e.target.closest('dialog')!==panel||e.target.isContentEditable||
            e.target.matches('textarea,input:not([type=checkbox]):not([type=button])'))return;
        const key=e.key.toLowerCase();
        if(key!=='z'&&(key!=='y'||e.shiftKey))return;
        e.preventDefault();e.stopPropagation();
        navigate(e.shiftKey||key==='y');
    },{signal});
    controls.addEventListener('focusout',()=>edits.endGroup(),{signal});
    function locate(target,field){
        if(!target)return;
        if(typeof target==='string'&&target.startsWith('reference-'))return refs.focus(Number(target.slice(10)));
        const control=typeof target==='string'?cfg[target]||labels[target]:styles.focusCurve(target,field);
        if(!control)return;
        const card=control.closest('details.rs-card');
        card.open=true;
        const nested=control.closest('details.rs-more');
        if(nested)nested.open=true;
        control.focus({preventScroll:true});
        (control.closest('.rs-series-item')||card).scrollIntoView({block:'nearest'});
    }
    image.onclick=event=>{
        if(!previewState||!image.complete||!image.naturalWidth)return;
        locate(event.detail===0?curves.find(c=>c.visible!==false):
            pickPlotSetting(previewState,image.getBoundingClientRect(),event.clientX,event.clientY));
    };
    image.onkeydown=event=>{
        if(event.key==='Enter'||event.key===' '){event.preventDefault();image.click();}
    };
    function fitAxes(keys){
        axes.fit(keys);
        if(!image.hidden)image.focus({preventScroll:true});
    }
    function axisName(a){
        return a==='r'?tr('右 Y','Right Y'):a==='y'&&sides.right?tr('左 Y','Left Y'):a.toUpperCase();
    }
    function tickAction({axis,tickField,reason},config){
        const name=axisName(axis),format=tickField==='Format';
        const value=config[axis+tickField];
        if(value===undefined)return;
        const action=format?tr(name+' 轴改用自动格式','Auto '+name+' format'):
            tr(name+' 轴改用自动间隔','Auto '+name+' interval');
        const fix=btn(action,'auto-ticks',()=>{
            if(fix.disabled||!fix.isConnected)return;
            axes.autoTicks(axis,tickField);
            (image.hidden?problem.querySelector('button'):image)?.focus({preventScroll:true});
        },'primary');
        fix.title=tr('保留当前范围、比例、方向和其他轴的设置。可撤销。',
            'Keep limits, scale, direction and other axes. You can undo this change.');
        const target=axis+(format?'Digits':'step');
        const edit=btn(tr('手动调整','Adjust manually'),'edit-ticks',()=>{
            if(edit.disabled||!edit.isConnected)return;
            locate(target);
            cfg[target].scrollIntoView({block:'nearest'});
            if(!format)cfg[target].select();
        },'plain');
        edit.title=cfg[target].getAttribute('aria-label');
        const actions=el('span','rs-tick-actions');
        if(reason==='pathTicks'&&cfg.xTickMode){
            const numbers=btn(tr('改用数字刻度','Use numbers'),'numeric-ticks',()=>{
                if(numbers.disabled||!numbers.isConnected)return;
                axes.numericX();
                (image.hidden?problem.querySelector('button'):image)?.focus({preventScroll:true});
            },'primary');
            numbers.title=tr('保留原标签和数据，可撤销或在 X 轴比例与格式中恢复。',
                'Keep labels and data. Undo or restore under X scale and format.');
            actions.append(numbers);
        }
        if(value!==(format?'auto':''))actions.append(fix);
        actions.append(edit);
        problem.append(actions);
    }
    // Render first, then commit. Invalid zoom limits or tick precision must
    // leave the current image, editable fields and undo history intact.
    function zoomX(bounds,data=previewState?.data){
        if(signal.aborted||!previewState||previewState.data!==data)
            return tr('主图已变更，请重新选择区间。','The plot changed. Select the range again.');
        try{
            const config=zoomXSettings(previewState.config,bounds);
            displayPreview(data,config);
            for(const key of ['xmin','xmax','xstep'])cfg[key].value=config[key];
            axes.syncPath();
            checkpoint();notes('');
        }catch(e){return describe(e);}
    }
    const fitX=btn(tr('恢复 X','Fit X'),'zoom-fit-x',()=>fitAxes(['x']),'plain');
    fitX.title=tr('仅恢复 X 轴自动范围和刻度，两侧 Y 轴保持不变。',
        'Fit X limits and ticks to all data. Keep both Y axes.');
    function curveName(index){
        const name=String(curves[index].label||'').trim();
        return tr('曲线 ','Series ')+(index+1)+(name?' · '+name:'');
    }
    function markerActions(container,index,interval){
        const curve=curves[index];
        const valid=n=>panel.open&&!n.disabled&&container.contains(n)&&curves[index]===curve;
        const edit=btn(tr('调整取点间隔','Adjust marker interval'),'open-marker-stride',()=>{
            if(valid(edit))locate(curve,'stride');
        },'plain');
        container.append(edit);
        if(!interval)return;
        const restore=interval===1;
        const action=btn(restore?tr('逐行取点','Mark every row'):tr('每 '+interval+' 行标一点','Mark every '+interval+' rows'),
            restore?'restore-scatter-markers':'thin-line-markers',()=>{
                if(!valid(action))return;
                const stride=styles.focusCurve(curve,'stride');
                edits.endGroup();
                stride.value=String(interval);
                stride.dispatchEvent(new win.Event('input',{bubbles:true}));
                edits.endGroup();
                if(render())notes(tr('已调整此曲线的标记间隔，可撤销。','Marker interval updated for this series. You can undo this.'));
                locate(curve,'stride');
            },'plain');
        action.title=restore?tr('这组散点改为每行取点，保留坐标范围和数据权重。',
            'Mark every valid row for this series. Keep the axis limits and weights.'):
            tr('只调整这条线的标记，连线和原始数据保持不变。','Change markers on this line only. The line and original values stay intact.');
        container.append(' ',action);
    }
    function skippedNotice(container,items){
        const {index,inside,canRestore}=items.find(row=>row.canRestore)||items[0];
        const label=curveName(index);
        const count=inside.toLocaleString('en-US');
        const text=tr('漏取 '+count+' 个散点',count+(inside===1?' point skipped':' points skipped'));
        const more=items.length>1?tr('，另有 '+(items.length-1)+' 组',' (+'+(items.length-1)+' more)'):'';
        const info=el('strong','',(label.length>36?label.slice(0,35)+'…':label)+' · '+text+more);
        info.title=items.map(row=>curveName(row.index)+' × '+row.inside).join('\n');
        container.append(el('br'),info,' ');
        if(!canRestore)container.append(tr('逐行取点会超过 12 万个标记。','All rows would exceed 120,000 markers. '));
        markerActions(container,index,canRestore?1:undefined);
    }
    function displayPreview(data,config){
        let geometry;
        const svg=publicationSvg(data,config,info=>geometry=info);
        const n=curves.filter(c=>c.visible!==false).length;
        const {skippedMarkers}=geometry;
        // Do not export an empty plot when the row interval missed all dots.
        // Other series or separately drawn error bars can still carry data.
        if(skippedMarkers?.length===n&&skippedMarkers.every(row=>!curves[row.index].errors))
            throw Object.assign(Error('skippedMarkers'),{skippedMarkers});
        const next=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
        fitX.hidden=config.xmin===''&&config.xmax==='';
        fitX.disabled=false;
        refs.feedback(geometry.references);
        styles.legendLayout(geometry.keyBox);
        previewState={geometry,data,config};
        if(url)URL.revokeObjectURL(url);
        url=next;
        image.src=url;image.hidden=false;holder.classList.toggle('rs-transparent',config.transparent);
        range.sync(true,refs.full);probe.sync(true);
        counts.textContent=config.width+' × '+config.height+' px · '+n+tr(' 条曲线',n===1?' curve':' curves')+
            tr(' · 点击图中对象定位设置',' · Click a plot element to edit it');
        const reference=energyReferenceButton(ui,panel,curves,locate);
        if(reference)counts.append(' ',reference);
        const mixedX=xUnitButton(ui,panel,curves,locate);
        if(mixedX)counts.append(' ',mixedX);
        if(geometry.clipping)counts.append(' ',clippingButton(ui,panel,geometry.clipping,fitAxes));
        if(skippedMarkers)skippedNotice(counts,skippedMarkers);
        const issues=geometry.legendIssues;
        if(issues){
            const action=issues.title?tr('图例标题缩略','Legend title shortened'):
                issues.duplicates.length?tr('图例重名','Repeated legend labels'):tr('图例缩略','Legend shortened');
            const fix=btn(action+tr(' · 修改',' · Edit'),'legend-warning',()=>styles.editLegend(issues),'plain');
            fix.title=tr('定位到图例文字，设置更短或不同的名称。','Jump to the legend to enter a shorter or distinct label.');
            counts.append(' ',fix);
        }
        setNote(problem,'');exportBtn.disabled=provenanceBtn.disabled=saving||!save;
        return {svg,config,data};
    }
    function render() {
        win.clearTimeout(timer);
        previewState=undefined;range.sync(false);probe.sync(false);
        showOrdinates();
        axes.syncPath();
        checkpoint();
        const config=settings();
        const data={...model,curves,...Object.fromEntries(Object.entries(labels).map(([k,n])=>[k,n.value]))};
        if(!sides.right)delete data.rLabel;
        if(!sides.left&&sides.right)data.yLabel='';
        fitX.hidden=true;
        try {
            data.references=refs.read();
            return displayPreview(data,config);
        } catch(e) {
            if(url){URL.revokeObjectURL(url);url=undefined;}
            styles.legendLayout();
            image.hidden=true;setNote(problem,describe(e),true);counts.textContent='';exportBtn.disabled=provenanceBtn.disabled=true;
            if(e.message==='outside'&&['x','y','r'].includes(e.axis)){
                const name=axisName(e.axis);
                problem.append(' ',btn(tr('恢复 '+name+' 轴','Fit '+name+' axis'),'fit-outside',()=>fitAxes([e.axis]),'plain'));
            }
            if(e.tickField)tickAction(e,config);
            if(e.legendRecovery){
                const move=e.legendRecovery==='above';
                const action=move?tr('图例移到上方并自动分列','Move above with auto columns'):tr('图例改用自动列数','Auto legend columns');
                const fix=btn(action,'auto-legend',()=>{
                    if(fix.disabled||!fix.isConnected)return;
                    if(move)cfg.legend.value='top';
                    cfg.legendColumns.value='0';
                    render();
                    (image.hidden?problem.querySelector('button'):image)?.focus({preventScroll:true});
                },'primary');
                fix.title=tr('保留曲线、图例文字与刻度设置。可撤销。','Keep series, labels and tick settings. You can undo this.');
                problem.append(' ',fix);
            }
            if(e.skippedMarkers)skippedNotice(problem,e.skippedMarkers);
            if(e.reason==='markerLimit'&&curves[e.markerSeries]){
                const count=e.seriesMarkers.toLocaleString('en-US')+' / '+e.markerCount.toLocaleString('en-US');
                problem.append(el('br'),curveName(e.markerSeries)+' · '+count+tr(' 个标记',' markers'),el('br'));
                markerActions(problem,e.markerSeries,e.suggestedStride);
            }
        }
    }
    function provenanceFile(state,kind) {
        const bounds=publicationRange(state.data,state.config),meta=model?.analysisProvenance ?? {};
        const json=exportProvenanceJSON({...meta,kind,filters:plotFilters(bounds,state.config,meta)});
        return {kind:'analysis-provenance',format:'json',text:json,blob:new Blob([json],{type:'application/json;charset=utf-8'})};
    }
    async function exportFigure(provenance) {
        const active=()=>panel.open&&panel.isConnected&&!signal.aborted;
        if(saving||!save||!active())return;
        const state=render();
        if(!state)return;
        const revision=edits.revision,output=format.value;
        edits.endGroup();
        saving=true;exportBtn.disabled=provenanceBtn.disabled=true;
        const button=provenance?provenanceBtn:exportBtn;
        button.setAttribute('aria-busy','true');
        notes('');
        // Preserve feedback from edits made while the save dialog was open.
        const report=(message,error=false)=>{
            const prior=status.textContent;
            notes(prior?prior+' '+message:message,error||status.classList.contains('rs-problem'));
        };
        try {
            let payload;
            if(provenance)payload=provenanceFile(state,output);
            else {
                const result=output==='zip'?{format:'zip',blob:await plotArchive(state.data,state.config)}:
                    await makeFigure({renderSvg:()=>state.svg},{...state.config,format:output},doc);
                payload={...result,kind:state.data.kind||'plot'};
            }
            if(!active())return;
            const reply=await save(payload);
            if(!active())return;
            const changed=revision!==edits.revision||output!==format.value;
            report(figureSaveMessage(reply,tr,{changed,provenance}));
        } catch(e) {
            if(active())report(e?.message?describe(e):String(e),true);
        } finally {
            saving=false;
            if(active()){
                button.removeAttribute('aria-busy');
                exportBtn.disabled=provenanceBtn.disabled=!previewState||!problem.hidden;
            }
        }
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
        cancelRead();
        followY=!!table?.engine||seriesAxes(base).right;currentX=table?.xIndex;
        sides={};mirror=false;rightTicks=true;
        xTitles.clear();yTitles.clear();axes.forget();
        fill({xTickMode:'source',...defaultPlot,...(restored || model?.initialAxes)});
        curves=base.map(c=>({...c}));
        if(!table)yTitles.set(visibleKey('y'),original.yLabel);
        if(seriesAxes(curves).right&&model.rLabel!==undefined)yTitles.set(visibleKey('r'),original.rLabel);
        columns?.reset();
        refs.reset(model?.references);
        for (const [k,n] of Object.entries(labels)) n.value=original[k];
        styleName.value='';include.checked=agree.checked=false;lockImports(true);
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
    preview.append(row(probe.button,range.button,range.zoom,fitX,board,jumpErrors,jump,btn(tr('重置并移除叠加数据','Reset and clear imports'),'reset-plot',reset,'plain')));
    controls.addEventListener('input',e=>{
        if (library.contains(e.target) || errors.box.contains(e.target) || columns?.box.contains(e.target) || e.target===file || e.target===agree) return;
        if(table&&e.target===labels.xLabel)xTitles.set(currentX,labels.xLabel.value);
        if(e.target===labels.yLabel||e.target===labels.rLabel){
            yTitles.set(visibleKey(e.target===labels.rLabel?'r':'y'),e.target.value);
        }
        if(['series-visible','series-name'].includes(e.target.dataset.rs)){
            if(followY)updateYCaption();
            if(e.target.dataset.rs==='series-visible'){ordinates.update();showOrdinates();}
        }
        previewState=undefined;range.sync(false);probe.sync(false);
        fitX.disabled=true;
        for(const n of panel.querySelectorAll('[data-rs=counts] button,[data-rs=problem] button'))n.disabled=true;
        checkpoint(['text','number','color'].includes(e.target.type)?e.target:undefined);
        win.clearTimeout(timer);notes('');timer=win.setTimeout(render,90);
    });
    signal.addEventListener('abort',()=>{edits.clear();win.clearTimeout(timer);if (url) URL.revokeObjectURL(url);},{once:true});
    reset();panel.showModal();
    return panel;
}
