import {figureSvg,figureGeometry,mountFigureExport} from './analysis-figure.mjs';
import {manualVacuumWindow,vacuumGap,vacuumSurfaces,vacuumDat} from './vasp-locpot.mjs';
import {calculationKey} from './vasp-electronic-comparison.mjs';

const axes=['a','b','c'];
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(7))) : '—';
const colors=['#267f70','#a05db5'];
const previewSize={width:950,height:520};
const validRange=range=>Array.isArray(range) && range.length===2 && range.every(Number.isFinite) && range[0]>=0 && range[1]>range[0];

export function mountVacuumView({el,button,field,select,doc,initialPath,load,apply,dat,saveChart,notice}) {
    const panel=el('details','electronic-card electronic-vacuum');
    const path=Object.assign(el('input'),{type:'text',maxLength:4096,value:initialPath || '',placeholder:'LOCPOT 路径'});
    const outcar=Object.assign(el('input'),{type:'text',maxLength:4096,placeholder:'默认用同目录的 OUTCAR'});
    const direction=select(axes.map((name,i)=>[String(i),name+' 方向（垂直于其余两轴张成的面）']),'2');
    const threshold=Object.assign(el('input'),{type:'number',min:.001,max:.3,step:.005,value:'.05'});
    const width=Object.assign(el('input'),{type:'number',min:.5,max:20,step:.5,value:'2'});
    const target=select([],'');
    const status=el('p','vout-caption'), range=el('p','vout-caption');
    status.setAttribute('role','status');
    const image=el('img','electronic-preview');image.draggable=false;
    image.alt='LOCPOT 平面平均势与真空平台';
    const chart=el('div','electronic-vacuum-chart');
    const ns='http://www.w3.org/2000/svg', overlay=doc.createElementNS(ns,'svg'), brush=doc.createElementNS(ns,'rect');
    overlay.setAttribute('viewBox','0 0 '+previewSize.width+' '+previewSize.height);
    overlay.setAttribute('aria-hidden','true');brush.setAttribute('visibility','hidden');overlay.append(brush);
    chart.append(image,overlay);chart.hidden=true;
    const manual=el('div','vout-actions electronic-vacuum-manual');
    const side=select([['plus','+ 法向'],['minus','− 法向']],'plus');
    const left=Object.assign(el('input'),{type:'number',min:0,step:'any'});
    const right=Object.assign(el('input'),{type:'number',min:0,step:'any'});
    const preview=el('p','vout-caption');preview.setAttribute('role','status');
    manual.append(field('手动选区的表面',side,'在图上沿距离轴拖动，或输入两端的位置。'),field('选区起点 (Å)',left),
        field('选区终点 (Å)',right),button('应用手动选区',()=>commit([left.valueAsNumber,right.valueAsNumber])),
        button('恢复此侧自动识别',()=>{
            if (!model) return;
            const key=selectionKey();const next={...manualSelections.get(key)};delete next[side.value];
            if (Object.keys(next).length) manualSelections.set(key,next);else manualSelections.delete(key);
            preview.textContent='';loadManualInputs();render();
        }));
    const tableArea=el('div','electronic-edge-content');
    const start=button('读取 LOCPOT',()=>void refresh());
    const selection=()=>JSON.stringify([path.value.trim(),outcar.value.trim()]);
    const current=()=>!!model && !pending && !disposed && loaded===selection();
    const save=dat.action('导出真空势 DAT','vacuum-potential',()=>vacuumDat(model),current);
    const provenance=el('div','electronic-vacuum-fields');
    provenance.append(field('LOCPOT 文件',path),field('功函数的 OUTCAR',outcar,
        '使用生成此 LOCPOT 的同一次静态计算。没有费米能时仍可查看真空平台。'),
        field('表面法向',direction),field('平台允许峰谷差 (eV)',threshold),field('最短平台长度 (Å)',width),start);
    const alignment=field('应用到算例',target);
    const figureExport=mountFigureExport(doc,()=>current() && model.figure,saveChart);
    figureExport.hidden=true;
    panel.append(el('summary','','平面平均势与功函数'),provenance,status,range,chart,manual,preview,alignment,tableArea,save,dat.note,figureExport);
    let source,loaded,model,url,groups=[],pending,disposed=false,geometry,drag;
    let manualSelections=new Map();
    const release=()=>{if (url) URL.revokeObjectURL(url);url=undefined;};
    const selectionKey=()=>JSON.stringify([source?.path,Number(direction.value)]);
    function loadManualInputs() {
        const bounds=manualSelections.get(selectionKey())?.[side.value];
        left.value=bounds ? String(bounds[0]) : '';right.value=bounds ? String(bounds[1]) : '';
    }
    function measure(bounds) {
        const other=manualSelections.get(selectionKey())?.[side.value==='plus' ? 'minus' : 'plus'];
        const data=manualVacuumWindow(model.axis,bounds,side.value,model);
        if (validRange(other) && Math.min(other[1],bounds[1])-Math.max(other[0],bounds[0])>1e-8)
            return {...data,level:undefined,reason:'选区与另一侧手动平台重叠。'};
        return data;
    }
    function showMeasurement(result) {
        preview.textContent=[result.label+' · 平均势 '+fmt(result.average)+' eV',
            '峰谷差 '+fmt(result.spread)+' eV','斜率 '+fmt(result.slope)+' eV/Å',result.reason].filter(Boolean).join(' · ');
    }
    function commit(bounds) {
        if (!model || pending) return;
        if (!validRange(bounds) || bounds[1]>model.axis.length) {preview.textContent='请在图表范围内指定递增的上下限。';return;}
        const key=selectionKey(),current={...manualSelections.get(key),[side.value]:bounds};
        manualSelections.set(key,current);
        if (manualSelections.size>18) manualSelections.delete(manualSelections.keys().next().value);
        const result=measure(bounds);
        loadManualInputs();render();showMeasurement(result);
    }
    function screen(event) {
        const box=overlay.getBoundingClientRect();
        return {x:(event.clientX-box.left)*previewSize.width/box.width,y:(event.clientY-box.top)*previewSize.height/box.height};
    }
    function at(x) {return geometry.xmin+Math.max(0,Math.min(1,(x-geometry.left)/geometry.w))*(geometry.xmax-geometry.xmin);}
    function clearBrush() {drag=undefined;brush.setAttribute('visibility','hidden');}
    chart.addEventListener('pointerdown',event=>{
        if (event.button!==0 || !geometry || pending) return;
        const point=screen(event);
        if (point.x<geometry.left || point.x>geometry.left+geometry.w || point.y<geometry.top || point.y>geometry.top+geometry.h) return;
        drag={id:event.pointerId,start:at(point.x),clientX:event.clientX};chart.setPointerCapture(event.pointerId);
    });
    chart.addEventListener('pointermove',event=>{
        if (event.pointerId!==drag?.id || !geometry) return;
        const bounds=[drag.start,at(screen(event).x)].sort((a,b)=>a-b),x=geometry.px(bounds[0]);
        for (const [key,value] of Object.entries({x,y:geometry.top,width:geometry.px(bounds[1])-x,height:geometry.h,visibility:'visible'}))
            brush.setAttribute(key,String(value));
        showMeasurement(measure(bounds));
    });
    chart.addEventListener('pointerup',event=>{
        if (event.pointerId!==drag?.id || !geometry) return;
        const bounds=[drag.start,at(screen(event).x)].sort((a,b)=>a-b),distance=Math.abs(drag.clientX-event.clientX);
        clearBrush();
        if (distance>=5) commit(bounds);
    });
    chart.addEventListener('lostpointercapture',clearBrush);
    chart.addEventListener('pointercancel',clearBrush);
    side.addEventListener('change',()=>{loadManualInputs();preview.textContent='';});

    function setTargets(next) {
        groups=next;
        const previous=target.value;
        const preferred=source && calculationKey(source.path);
        target.replaceChildren(...groups.map(group=>Object.assign(el('option','',group.paths[0].split('/').filter(Boolean).slice(-2).join('/')),{value:group.key})));
        if (groups.some(group=>group.key===previous)) target.value=previous;
        else if (groups.some(group=>group.key===preferred)) target.value=preferred;
        alignment.hidden=!groups.length || !current();
        drawTable();
    }
    function drawTable() {
        if (!model) {tableArea.replaceChildren();return;}
        const table=el('table','electronic-edge-table'), head=el('thead'), caption=el('tr'), body=el('tbody');
        for (const label of ['表面','真空能级 (eV)','功函数 (eV)','平台范围 (Å)','选区诊断','']) caption.append(el('th','',label));
        head.append(caption);
        for (const row of model.surfaces) {
            const line=el('tr');
            const interval=Number.isFinite(row.start) ? fmt(row.start)+' 至 '+fmt(row.end)+(row.end<row.start ? '（跨边界）' : '') : '—';
            const quality=row.manual ? [row.reason,'均值 '+fmt(row.average)+' eV','峰谷差 '+fmt(row.spread)+' eV','斜率 '+fmt(row.slope)+' eV/Å']
                .filter(Boolean).join(' · ') : Number.isFinite(row.level) ? '自动识别' : '';
            for (const value of [row.label+(row.manual ? ' · 手动' : ''),fmt(row.level),fmt(row.level-model.fermi),interval,quality])
                line.append(el('td','',value));
            const action=el('td');
            if (Number.isFinite(row.level) && groups.length) action.append(button('用作真空零点',()=>{
                if (!current() || !model.surfaces.includes(row)) return;
                try {apply(target.value,model,row);}
                catch (error) {notice(error.message);}
            }));
            line.append(action);body.append(line);
        }
        table.append(head,body);tableArea.replaceChildren(table);
    }
    function render() {
        dat.edited();release();model=geometry=undefined;chart.hidden=manual.hidden=true;dat.sync();
        figureExport.hidden=alignment.hidden=true;
        clearBrush();image.removeAttribute('src');preview.textContent='';
        if (!source || loaded!==selection()) {range.textContent='';drawTable();return;}
        const axisNumber=Number(direction.value),axis=source.data.axes[axisNumber],tolerance=threshold.valueAsNumber,minWidth=width.valueAsNumber;
        if (!Number.isFinite(tolerance) || tolerance<.001 || tolerance>.3 || !Number.isFinite(minWidth) || minWidth<.5 || minWidth>20) {
            range.textContent='请核对平台允许峰谷差和最短长度。';drawTable();return;
        }
        const geometryGap=vacuumGap(axis),options={tolerance,minWidth,gap:geometryGap};
        const automatic=vacuumSurfaces(axis,options);
        const saved=manualSelections.get(selectionKey()) || {},regions=[];
        const surfaces=['plus','minus'].map((key,i)=>{
            if (validRange(saved[key])) {
                const row=manualVacuumWindow(axis,saved[key],key,options);
                const other=saved[key==='plus' ? 'minus' : 'plus'];
                const overlap=validRange(other) && Math.min(row.bounds[1],other[1])-Math.max(row.bounds[0],other[0])>1e-8;
                regions.push({lo:row.bounds[0],hi:row.bounds[1],color:overlap || row.reason ? '#b2593b' : colors[i]});
                return overlap ? {...row,reason:'两侧手动平台重叠。',level:undefined} : row;
            }
            return automatic.surfaces.find(row=>row.side===key) || {side:key,label:i?'− 法向':'+ 法向'};
        });
        range.textContent=['最大无原子区间 '+fmt(automatic.gap)+' Å',
            surfaces.every(row=>Number.isFinite(row.level)) ? '' : automatic.reason || '部分选区需要核对。'].filter(Boolean).join(' · ');
        const curves=[{label:'平面平均势',x:axis.x,y:axis.potential,color:'#2472b8'}];
        if (Number.isFinite(source.fermi)) curves.push({label:'费米能',x:[0,axis.x.at(-1)],y:[source.fermi,source.fermi],color:'#e07636',dash:true});
        for (const [i,row] of surfaces.entries()) if (row.indices && Number.isFinite(row.level)) {
            const sorted=[...row.indices].sort((a,b)=>a-b);
            curves.push({label:row.label+' 真空平台',x:sorted.map(index=>axis.x[index]),y:sorted.map(()=>row.level),
                gaps:sorted.map((index,j)=>j>0 && index!==sorted[j-1]+1),color:colors[i],dash:true});
        }
        const figure={kind:'vacuum-potential',title:'LOCPOT 平面平均势',xLabel:'沿所选法向的距离 (Å)',yLabel:'局域势 (eV)',
            note:[source.path,source.fermiSource && '费米能 · '+source.fermiSource].filter(Boolean).join(' · '),curves,regions};
        model={...source,axis,axisNumber,tolerance,minWidth,gap:geometryGap,surfaces,figure};
        geometry=figureGeometry(figure,previewSize);
        const svg=figureSvg(figure,previewSize);
        url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));image.src=url;chart.hidden=manual.hidden=false;dat.sync();
        figureExport.hidden=!saveChart || !current();
        alignment.hidden=!groups.length || !current();
        drawTable();
    }

    function clearSource() {
        source=loaded=undefined;
        dat.reset();
        render();
    }
    async function refresh() {
        if (disposed || pending) return;
        clearSource();
        if (!path.value.trim()) {status.textContent='请指定 LOCPOT 文件。';return;}
        const key=selection(),job=new AbortController();
        pending=job;start.disabled=true;
        status.textContent='正在读取平面平均势…';
        try {
            const next=await load(path.value.trim(),outcar.value.trim(),job);
            if (disposed || job.signal.aborted || selection()!==key) return;
            if (!next) throw Error('已取消读取 LOCPOT。');
            source=next;loaded=key;
            status.textContent=[source.data.grid.join(' × ')+' 网格',source.data.blocks===2 ? '共线自旋势平均' : '单网格局域势',
                source.potentialKind,Number.isFinite(source.fermi) ? '费米能 '+fmt(source.fermi)+' eV · '+source.fermiSource : source.fermiIssue]
                .filter(Boolean).join(' · ');
            if (Number.isSafeInteger(source.idipol) && source.idipol>=1 && source.idipol<=3 && !direction.dataset.chosen)
                direction.value=String(source.idipol-1);
            const matched=groups.find(group=>group.key===calculationKey(source.path));
            if (matched) target.value=matched.key;
            loadManualInputs();
        } catch (error) {
            if (!disposed && !job.signal.aborted) status.textContent=error.message;
        } finally {
            pending=undefined;start.disabled=false;
            if (!disposed) {
                if (job.signal.aborted || key!==selection())
                    status.textContent=key===selection() && !job.signal.reason?.sourceChanged ? '已取消读取 LOCPOT。' : '来源已更改，请重新读取 LOCPOT。';
                render();
            }
        }
    }
    function sourceChanged() {
        if (loaded===selection()) return;
        pending?.abort({sourceChanged:true});
        clearSource();
        status.textContent='来源已更改，请重新读取 LOCPOT。';
    }
    for (const node of [path,outcar]) {
        node.addEventListener('input',sourceChanged);
        node.addEventListener('change',sourceChanged);
    }
    direction.addEventListener('change',()=>{direction.dataset.chosen='1';loadManualInputs();preview.textContent='';render();});
    for (const node of [threshold,width]) {
        node.addEventListener('input',render);
        node.addEventListener('change',render);
    }
    manual.hidden=true;alignment.hidden=true;
    return {panel,path,outcar,direction,threshold,width,setTargets,refresh,
        capture:()=>({open:panel.open,side:side.value,manual:[...manualSelections]}),
        restore(value) {
            if (loaded!==selection()) clearSource();
            if (value?.open) panel.open=true;
            if (value?.side==='minus') side.value='minus';
            if (Array.isArray(value?.manual)) manualSelections=new Map(value.manual.slice(0,18)
                .filter(item=>Array.isArray(item) && typeof item[0]==='string')
                .map(([key,entry])=>[key,Object.fromEntries(['plus','minus'].filter(name=>validRange(entry?.[name])).map(name=>[name,entry[name]]))]));
            if (value) direction.dataset.chosen='1';
            loadManualInputs();render();
        },
        dispose(){disposed=true;pending?.abort();release();}};
}
