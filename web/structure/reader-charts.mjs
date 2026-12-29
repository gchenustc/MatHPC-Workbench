import {observeCanvasResize} from './canvas-resize.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {figureSaveMessage,figureStudioButton} from './analysis-figure.mjs';

// Keep source rows intact. In particular a missing optional quantity must not
// become zero, move a point on the other axis, or join two separate runs.
export function readerRows(series,x,count,zoom){
    const shown=(count ? series.slice(-count) : series).filter(r=>Number.isFinite(r[x]));
    return zoom>1 ? shown.slice(-Math.max(2,Math.ceil(shown.length/zoom))) : shown;
}
export function nearestSample(rows,x,y,layout,px,py){
    if(!layout)return -1;
    const {left,top,w,h,xmin,xmax,ymin,ymax}=layout;
    let best=-1,min=Infinity;
    for (const [i,r] of rows.entries()){
        if(!Number.isFinite(r[x]) || !Number.isFinite(r[y]))continue;
        const dx=px-left-(r[x]-xmin)*w/(xmax-xmin);
        const dy=py-top-(ymax-r[y])*h/(ymax-ymin);
        const distance=dx*dx+dy*dy;
        if(distance<min){min=distance;best=i;}
    }
    return best;
}

export function openReaderCharts({sheet,series,headers,info,scope,sampled,name,save}){
    const $=id=>document.getElementById(id);
    const tr=text=>window.rdtLocale?.text(text) ?? text;
    let release;
    sheet(`<div class="rdt-chart-sheet">
        <div class="rdt-chart-source"><code id="quickName"></code><span id="quickScope"></span></div>
        <p id="quickSampled" hidden>数据点已均匀抽样至 6000 个。</p>
        <div id="scienceInfo"></div>
        <div id="quickDisplay">
          <div id="chartControls">
            <label>横轴<select id="xCol"></select></label>
            <label>纵轴<select id="yCol"></select></label>
            <label>第二纵轴（单独绘制）<select id="y2Col"><option value="">不显示</option></select></label>
            <label>记录范围<select id="nRows"><option value="20">最近 20 条</option><option value="50">最近 50 条</option>
                <option value="100">最近 100 条</option><option value="0">全部记录</option></select></label>
          </div>
          <div class="toolbar rdt-quick-tools">
            <button id="zoomIn" data-glyph="plus">放大末段</button>
            <button id="zoomOut" data-glyph="minus">缩小</button>
            <button id="chartReset" data-glyph="history">重置</button>
            <button id="saveChart" class="primary" data-glyph="image">保存 PNG</button>
          </div>
          <div class="rdt-chart-readout"><output id="quickValues" aria-live="polite"></output>
            <span>点击曲线或使用左右键读数。单位以原文件为准。</span></div>
          <div class="rdt-quick-chart"><div><p id="chartHint"></p></div>
              <canvas id="chart" tabindex="0"></canvas></div>
          <div class="rdt-quick-chart" hidden><div><p id="chart2Hint"></p></div>
              <canvas id="chart2" tabindex="0"></canvas></div>
          <details><summary>末尾 10 条记录</summary><pre id="recentRows"></pre></details>
          <div role="status" id="quickSaveStatus"></div>
        </div></div>`,()=>release?.());
    $('sheetTitle').textContent='科研概览';$('sheetTitle').dataset.glyph='chart';
    $('quickName').textContent=name;$('quickScope').textContent=scope;
    $('quickSampled').hidden=!sampled;
    const note=$('scienceInfo'),hasSeries=series.length && headers.length>=2;
    note.hidden=hasSeries && !info.length;
    note.textContent=info.length?info.join('\n') : '未识别到可绘制的数据，请核对原文件。';
    const panel=$('quickDisplay');panel.hidden=!hasSeries;
    if(!hasSeries)return;
    const choices=['xCol','yCol','y2Col','nRows'].map($);
    for(const select of choices.slice(0,3)){
        for(const [index,label] of headers.entries())select.append(new Option(label,index));
    }
    $('yCol').value='1';
    const canvases=[$('chart'),$('chart2')],zoomIn=$('zoomIn'),zoomOut=$('zoomOut'),reset=$('chartReset');
    const records=$('recentRows'),values=$('quickValues'),status=$('quickSaveStatus'),download=$('saveChart');
    const models=canvases.map((canvas,i)=>{
        const box=canvas.parentElement,caption=box.querySelector('p');
        const studio=figureStudioButton(document,()=>{
            const {col,color}=models[i];
            return {kind:'curve',title:name,xLabel:tr(headers[x]),yLabel:tr(headers[col]),
                curves:[{label:tr(headers[col]),color,x:rows.map(r=>r[x]),y:rows.map(r=>r[col])}]};
        },save);
        box.firstElementChild.append(studio);
        return {canvas,caption,studio,box,color:plotColors[i]};
    });
    let zoom=1,rows=[],selected=-1,x=0,saving=false,closed=false;
    const active=()=>!closed&&panel.isConnected;
    const selection=()=>[zoom,...choices.map(n=>n.value)].join('|');
    function paint(model,canvas=model.canvas,paper,alignLeft){
        const {col,color}=model;
        return paintOutcarPlot(canvas,{
            rows,axis:{label:tr(headers[x]),value:r=>r[x]},active:paper?undefined:rows[selected]?.[x],
            activeRow:paper?undefined:rows[selected],alignLeft,curves:[{color,value:r=>r[col],unit:tr(headers[col])}],
            breakBefore:(a,b)=>headers[x]==='离子步' && a[x]<=b[x]
        },paper);
    }
    function draw(){
        if(!active())return;
        for(const m of models){
            m.layout=m.box.hidden ? null : paint(m);
            if(m.box.hidden)continue;
            const label=tr(headers[m.col])+' · '+rows.filter(r=>Number.isFinite(r[m.col])).length+'/'+rows.length;
            m.caption.textContent=label;
            m.canvas.setAttribute('aria-label',label+' · '+tr('使用左右键读数'));
            m.studio.disabled=!m.layout;
        }
        // Use the wider axis margin for both charts. A narrow second axis must
        // not shift the selected X position relative to the first plot.
        const left=Math.max(...models.map(m=>m.layout?.left || 0));
        for(const m of models)if(m.layout && m.layout.left<left)m.layout=paint(m,m.canvas,null,left);
        const cols=[x,...models.filter(m=>!m.box.hidden).map(m=>m.col)];
        const data=rows[selected];
        values.textContent=data?cols.map(c=>tr(headers[c])+'  '+(Number.isFinite(data[c])?data[c]:'—')).join('   ·   '):'';
        records.textContent=[cols.map(c=>tr(headers[c])).join('\t'),...rows.slice(-10).map(r=>
            cols.map(c=>Number.isFinite(r[c])?r[c]:'—').join('\t'))].join('\n');
        download.disabled=saving || !save || !models.some(m=>m.layout);
    }
    function refresh(){
        x=Number(choices[0].value);
        rows=readerRows(series,x,Number(choices[3].value),zoom);
        selected=-1;
        for(const [i,m] of models.entries()){
            const value=choices[i+1].value;
            m.box.hidden=value==='';
            m.col=Number(value);
        }
        zoomOut.disabled=reset.disabled=zoom===1;
        zoomIn.disabled=zoom>=32 || rows.length<=2;
        status.textContent='';
        draw();
    }
    zoomIn.onclick=()=>{zoom=Math.min(32,zoom*2);refresh();};
    zoomOut.onclick=()=>{zoom=Math.max(1,zoom/2);refresh();};
    reset.onclick=()=>{zoom=1;refresh();};
    for (const item of choices)item.onchange=reset.onclick;
    for(const m of models){
        const {canvas}=m;
        canvas.onclick=event=>{
            const r=canvas.getBoundingClientRect();
            selected=nearestSample(rows,x,m.col,m.layout,(event.clientX-r.left)*canvas.clientWidth/r.width,
                (event.clientY-r.top)*canvas.clientHeight/r.height);
            draw();
        };
        canvas.onkeydown=event=>{
            if(!['ArrowRight','ArrowLeft'].includes(event.key) || !m.layout)return;
            event.preventDefault();
            const step=event.key==='ArrowLeft'?-1:1;
            let i=selected<0 && step<0 ? rows.length : selected;
            while((i+=step)>=0 && i<rows.length){
                if(Number.isFinite(rows[i][m.col])){selected=i;draw();break;}
            }
        };
        let pinch=0;
        const span=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
        canvas.ontouchstart=event=>{if(event.touches.length===2)pinch=span(event.touches);};
        canvas.ontouchend=event=>{
            if(pinch && event.changedTouches.length && event.touches.length===1){
                const distance=span([event.changedTouches[0],event.touches[0]]);
                if(distance>pinch*1.15)zoomIn.click();else if(distance<pinch*.85)zoomOut.click();
            }
            pinch=0;
        };
        canvas.ontouchcancel=()=>{pinch=0;};
    }
    download.onclick=async()=>{
        if(saving||!active()||download.disabled)return;
        const initial=selection();
        status.textContent='';
        saving=download.disabled=true;
        try{
            const list=models.filter(m=>m.layout);
            const image=document.createElement('canvas');
            image.width=1800;image.height=list.length*900;
            const ctx=image.getContext('2d');
            ctx.fillStyle='white';ctx.fillRect(0,0,image.width,image.height);
            const paper={width:880,height:430};
            const panels=list.map(m=>{
                const canvas=document.createElement('canvas');
                return {canvas,m,left:paint(m,canvas,paper).left};
            });
            const left=Math.max(...panels.map(p=>p.left));
            for(const [i,{m,canvas,left:margin}] of panels.entries()){
                if(margin!==left)paint(m,canvas,paper,left);
                ctx.drawImage(canvas,20,20+i*900);
            }
            const blob=await new Promise(resolve=>image.toBlob(resolve,'image/png'));
            if(!blob)throw Error(tr('无法创建图片画布。'));
            if(!active())return;
            const result=await save({kind:'overview',format:'png',blob});
            if(!active())return;
            const message=(zh,en)=>(window.rdtLocale?.language||document.documentElement.lang||'').startsWith('en')?en:zh;
            status.textContent=figureSaveMessage(result,message,{changed:initial!==selection()});
        }catch(error){if(active())status.textContent=error?.message||String(error);}
        finally{saving=false;draw();}
    };
    const stop=observeCanvasResize(canvases,draw);
    window.addEventListener('rdt-language-change',draw);
    release=()=>{closed=true;stop();window.removeEventListener('rdt-language-change',draw);};
    refresh();
}
