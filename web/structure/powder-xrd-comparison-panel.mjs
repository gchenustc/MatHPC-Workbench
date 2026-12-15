import {figureSvg,mountFigureExport} from './analysis-figure.mjs';
import {researchUI,prettyNumber} from './research-ui.mjs';
import {parseXrdExperiment,XRD_FILE_LIMIT} from './powder-xrd.mjs';
import {compareXrd,measuredSnapshot,calculatedSnapshot,xrdStackNote,xrdStackData,
    XRD_TRACE_LIMIT,XRD_SAMPLE_LIMIT} from './powder-xrd-comparison.mjs';

const colors=['#1864ab','#c05621','#087f5b','#7048e8','#ac175a','#5c677d'];
export function mountXrdComparison({doc,field,input,button,current,save,saveChart}) {
    const {el,tr,win}=researchUI(doc);
    const panel=el('details','swb-advanced-controls swb-xrd-stack'),labels=[],items=[];
    panel.dataset.rdtVerbatim='';
    const bind=(node,zh,en)=>{
        const refresh=()=>{node.textContent=tr(zh,en);};
        labels.push(refresh);refresh();return node;
    };
    const hint=(zh,en)=>bind(el('p','swb-hint'),zh,en);
    const action=(key,fn,zh,en)=>{
        const node=bind(button('',fn),zh,en);node.dataset.action='xrd-stack-'+key;return node;
    };
    const row=(...nodes)=>{const bar=el('div','swb-toolbar');bar.append(...nodes);return bar;};
    const control=(node,zh,en)=>{const box=field('',node);bind(box.firstElementChild,zh,en);return box;};
    const number=(name,value,min,max)=>input('number',{name,value,min,max,step:'any',required:true});
    const file=input('file',{name:'xrdStackFiles',multiple:true,accept:'.txt,.tsv,.csv,.dat,.xy'});
    const source=action('pin',()=>addCurrent(true),'固定当前模拟谱','Pin current simulation');
    const measured=action('trace',()=>addCurrent(false),'固定当前实测谱','Pin current measurement');
    const clear=action('clear',()=>{token++;reading=false;items.length=0;changed();},'清空对照','Clear comparison');
    const status=el('p','swb-hint'),error=el('p','swb-measure');
    status.setAttribute('role','status');error.setAttribute('role','status');
    const settings=el('div','swb-form'),list=el('div','swb-form'),baseline=el('select'),mode=el('select');
    baseline.name='xrdStackBase';mode.name='xrdStackScale';
    mode.append(bind(new win.Option('','norm'),'逐谱峰值 = 100','Each max = 100'),
        bind(new win.Option('','source'),'原始值（模拟谱为相对值）','Source (simulation relative)'));
    mode.value='norm';
    const low=number('xrdStackLow',0,0,180),high=number('xrdStackHigh',180,0,180);
    const result=el('div','swb-form'),img=el('img'),saved=el('p','swb-hint');
    const chart=mountFigureExport(doc,()=>model && !reading ? figureModel() : null,saveChart,{tr,studio:false});
    const exportData=action('export',write,'导出对照数据','Export comparison data');
    exportData.hidden=!save;
    result.append(img,chart,exportData,saved);
    settings.append(row(control(mode,'强度','Intensity'),control(baseline,'基准谱','Reference')),
        row(control(low,'原始峰窗下限 (°)','Raw window min (°)'),control(high,'上限 (°)','Max (°)')),
        hint('Δ 为原始峰窗内唯一的正强度内部最高采样点与基准峰的角差，不含显示平移，不拟合。请自行核对同一反射与波长。虚线为各峰显示位置。',
            'Δ compares the unique, positive interior maximum sample in the original window with the reference, before display shifts. No fit. Verify wavelength and reflection identity. Dashes mark displayed peaks.'),
        error,result,list);
    panel.append(bind(el('summary'),'多谱叠加与峰位差','Multiple traces and peak offsets'),
        hint('本地添加 2θ (°) 实测谱，或固定上方结果。最多 6 条、共 100,000 点。快照不随帧或参数更新；原始数据不会改变。仅作目视对照，不校正、精修或自动鉴相。',
            'Add local 2θ (°) measurements or pin results above. Max 6 traces and 100,000 samples. Snapshots do not follow frame or parameter changes. Source data stay intact. No correction, refinement or automatic phase ID.'),
        row(control(file,'添加实测谱（可多选）','Add measured traces (multiple)')),
        row(source,measured,clear),status,settings);
    let serial=0,token=0,disposed=false,reading=false,saving=false,model,url,version=0;
    function available() {
        const r=current(),full=items.length>=XRD_TRACE_LIMIT;
        source.disabled=reading || full || !r?.result?.peaks.length;
        source.textContent=r?.result && r?.record?.draft ? tr('固定副本模拟谱','Pin draft simulation') : tr('固定当前模拟谱','Pin current simulation');
        measured.disabled=reading || full || !r?.experiment?.length || r.reading;
        file.disabled=reading || full;clear.disabled=!items.length && !reading;
        settings.hidden=!items.length;
        exportData.disabled=saving || reading || !model;
        for (const item of items) item.remove.disabled=reading;
    }
    function disposeImage() {
        if (url) {URL.revokeObjectURL(url);url=null;img.removeAttribute('src');}
    }
    function invalidate() {
        version++;model=null;disposeImage();error.textContent=saved.textContent='';
        result.hidden=true;exportData.disabled=true;
        for (const item of items) item.annotation.textContent='';
    }
    function addCurrent(simulated) {
        const r=current();
        if (disposed || reading || (simulated ? !r?.result?.peaks.length : !r?.experiment?.length || r.reading)) return;
        const entry=simulated ? calculatedSnapshot(r.result,r.record) : measuredSnapshot(r.experiment);
        append([{...entry,name:simulated ? r.record.source : r.experimentName}]);
    }
    function append(entries) {
        if (items.length+entries.length>XRD_TRACE_LIMIT ||
            [...items,...entries].reduce((n,t)=>n+t.points.length,0)>XRD_SAMPLE_LIMIT) {
            status.textContent=tr('未添加：最多 6 条、共 100,000 点。','Not added: max 6 traces and 100,000 samples.');
            return;
        }
        for (const data of entries) {
            const id='T'+(++serial),color=colors.find(c=>!items.some(t=>t.color===c));
            const dx=number('xrdStackX'+id,0,-180,180),dy=number('xrdStackY'+id,0,-1e30,1e30);
            const name=el('strong','swb-xrd-heading'),annotation=el('p','swb-hint');
            annotation.dataset.role='peak-'+id;
            const remove=button('',()=>{if (!reading) {items.splice(items.indexOf(entry),1);changed();}});
            remove.dataset.action='xrd-stack-remove-'+id;
            const card=el('div','swb-xrd-trace');
            card.style.borderInlineStartColor=color;
            card.append(name,row(field('Δ2θ (°)',dx),field('ΔI',dy),remove),annotation);
            const entry={...data,id,color,dx,dy,card,remove,annotation,nameNode:name};
            items.push(entry);listen(dx);listen(dy);
        }
        changed();
    }
    function changed() {
        status.textContent='';
        const previous=baseline.value;
        baseline.replaceChildren(...items.map(t=>new win.Option(t.id,t.id)));
        baseline.value=items.find(t=>t.id===previous)?.id || items[0]?.id || '';
        list.replaceChildren(...items.map(t=>t.card));translate();
    }
    function label(t) {return t.id+' '+(t.kind==='measured' ? tr('实测','Measured') : tr('模拟','Simulated'));}
    function translate() {
        for (const refresh of labels) refresh();
        chart.refreshFigureLanguage?.();
        for (const t of items) {
            t.remove.textContent=tr('移除 ','Remove ')+t.id;
            t.nameNode.textContent=label(t)+(t.name ? ' · '+t.name : '')+' · '+t.points.length+tr(' 点',' samples')+
                (t.kind==='simulated' ? tr(' · 快照，帧 ',' · Snapshot, frame ')+t.frames+
                    (t.draft ? tr('（副本）',' (draft)') : '')+' · λ='+t.wavelength+' Å · FWHM='+t.fwhm+'°' : tr(' · 波长未核验',' · λ unverified'));
            t.dx.setAttribute('aria-label',t.id+tr(' 角度显示平移（°）',' display angle shift (°)'));
            t.dy.setAttribute('aria-label',t.id+tr(' 强度显示平移',' display intensity shift'));
        }
        render();
    }
    function figureModel() {
        return {kind:'powder-xrd-comparison',analysisRecord:true,note:xrdStackNote(model),
            title:tr('粉末 XRD · 仅显示平移','Powder XRD · display offsets only'),xLabel:'2θ + Δ2θ (°)',
            yLabel:(model.normalize ? 'I (%)' : tr('I（实测原值，模拟相对）','I (raw / sim. relative)'))+' + ΔI',
            curves:model.series.map(t=>({label:label(t),color:t.color,x:t.x,y:t.y})),
            guides:model.series.filter(t=>t.peak.raw!=null).map(t=>({x:t.peak.raw+t.dx,color:t.color}))};
    }
    function render() {
        invalidate();available();
        if (!items.length || disposed || reading) return;
        try {
            model=compareXrd(items.map(t=>({...t,dx:t.dx.valueAsNumber,dy:t.dy.valueAsNumber})),
                {baseline:baseline.value,normalize:mode.value==='norm',min:low.valueAsNumber,max:high.valueAsNumber},tr);
            const reasons={no_positive_maximum:tr('无正峰','no positive peak'),window_edge:tr('峰在边界','edge peak'),
                tied_maximum:tr('最高点不唯一','tied maximum'),reference_unavailable:tr('基准峰不确定','no reference peak'),
                different_wavelength:tr('波长不同','different wavelengths')};
            for (const {annotation,peak,id,high,dx,dy} of model.series) {
                annotation.textContent=tr('原始峰位 ','Raw peak ')+(peak.raw==null ? '—' : prettyNumber(peak.raw)+'°')+
                    ' · Δ '+(peak.reason ? '— ('+reasons[peak.reason]+')' : prettyNumber(peak.delta)+'°')+
                    (id===baseline.value ? tr('（基准）',' (ref)') : '')+
                    tr(' · 原始峰值 ',' · Source max ')+prettyNumber(high)+tr(' · 仅显示偏移 ',' · Display only ')+dx+'°, '+dy;
            }
            const figure=figureModel();
            url=URL.createObjectURL(new Blob([figureSvg(figure,{width:830,height:550})],{type:'image/svg+xml'}));
            img.src=url;img.alt=figure.title+': '+model.series.map(label).join(', ');
            result.hidden=false;
        } catch (err) {model=null;error.textContent=err.message;}
        available();
    }
    function listen(node) {
        node.addEventListener('input',invalidate);
        node.addEventListener('change',render);
    }
    for (const node of [mode,baseline,low,high]) listen(node);
    file.addEventListener('change',async()=>{
        const files=Array.from(file.files || []);
        if (!files.length || reading || disposed) return;
        const id=++token;file.value='';reading=true;invalidate();available();
        status.textContent=tr('正在本地读取…','Reading locally…');
        try {
            if (files.length+items.length>XRD_TRACE_LIMIT || files.some(f=>f.size>XRD_FILE_LIMIT))
                throw Error(tr('最多 6 条，每份文件不超过 2 MiB。','Max 6 traces, 2 MiB per file.'));
            const entries=[];
            for (const f of files) {
                const text=await f.text();
                if (id!==token || disposed) return;
                entries.push({...measuredSnapshot(parseXrdExperiment(text,{tr})),name:f.name});
            }
            reading=false;append(entries);
        } catch (err) {
            if (id===token && !disposed) status.textContent=tr('本批未添加：','Batch not added: ')+err.message;
        } finally {if (id===token && !disposed) {reading=false;if (!model) render();}}
    });
    async function write() {
        if (disposed || !model || !save || saving || reading) return;
        const now=version;saving=true;available();saved.textContent='';
        try {
            const result=await save('powder-xrd-comparison.tsv',new TextEncoder().encode(xrdStackData(model)));
            if (!disposed && now===version) saved.textContent=result?.cancelled || result===false ?
                tr('已取消。','Cancelled.') : tr('已保存对照数据。','Comparison saved.');
        } catch (err) {if (!disposed && now===version) saved.textContent=err.message;}
        finally {saving=false;if (!disposed) available();}
    }
    win.addEventListener('rdt-language-change',translate);
    available();
    return {panel,available,dispose(){disposed=true;token++;disposeImage();win.removeEventListener('rdt-language-change',translate);}};
}
