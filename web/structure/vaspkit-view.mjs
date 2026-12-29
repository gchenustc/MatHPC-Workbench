import {energyWindow} from './spectral-window.mjs';
import {electronicChecks} from './electronic-checks.mjs';
import {spectraFigure} from './spectra-figure.mjs';
import {plottedReference} from './plot-energy-reference.mjs';
import {resultType,bare,fail} from './spectra-core.mjs';
import {bandSelection,dosSelection,bandDat,dosDat,projectionSites,vaspkitProjection,verifyKlabels,spectrumReference} from './vaspkit-data.mjs';
import {valuesTable,infoFold,referenceNote,fmt} from './spectra-ui.mjs';
import {nearestTemperature} from './thermal-results.mjs';
import {seriesColor} from './science-plot.mjs';
const spinText=spin=>spin==='up'?'↑':spin==='down'?'↓':'';
const isTotal=label=>/^(?:tot|sum|total|dos)(?:[-_.](?:up|dw|dn|down))?$/i.test(label);

export async function showVaspkitResults(ctx){
    const {ui,primary,side,sources,read,tools,frame,scene,note,errorOf,status,signal}=ctx;
    const {tr,row,el,btn,select,field,ref,input}=ui;
    const type=sources.layout==='auto'?resultType(sources.file):sources.layout==='dos'?'dos':'band';
    if(!['band','dos'].includes(type))fail('vkType');
    const band=type==='band';
    const built=ctx.computed;
    const data=built?.data??await read('file',type,false,sources.layout);
    const sourcesLoaded=[{file:sources.file,data}];
    const keys=d=>band?d.orbitalNames:d.channels.map(c=>c.label);
    if(sources.compare){
        if(resultType(sources.compare)!==type)note(errorOf({problem:'different'}));
        else{
            const alt=await read('compare',type,true);
            if(alt){
                const dims=band?alt.wide===data.wide&&alt.projected===data.projected&&alt.nb===data.nb&&alt.nk===data.nk&&
                    alt.bands.every((b,i)=>b.id===data.bands[i]?.id && b.x.every((x,j)=>Math.abs(x-data.bands[i].x[j])<.0001))&&alt.bands.length===data.bands.length:
                    alt.integral===data.integral;
                if(!dims||keys(alt).join('|')!==keys(data).join('|'))note(errorOf({problem:'overlay'}));
                else sourcesLoaded.push({file:sources.compare,data:alt});
            }
        }
    }
    let ticks=built?.data.ticks;
    if(band&&!built){
        const labels=await read('labels','labels',true);
        if(labels)try{ticks=verifyKlabels(data,labels);}catch(e){note(errorOf(e));}
    }
    const linked=built?built.linked:band?await read('dos','dos',true):null;
    signal.throwIfAborted();
    for(const entry of [...sourcesLoaded,...(linked?[{file:sources.dos,data:linked}]:[])]){
        if(entry.data.warnings.includes('unknownColumns'))note(entry.file+' · '+tr('表头不完整，使用原始列编号。','No full header. Columns use source indices.'));
        if(entry.data.warnings.includes('unknownSize'))note(entry.file+' · '+tr('未注明 NKPTS 和 NBANDS，无法核实总数。','No NKPTS and NBANDS counts. Completeness unverified.'));
    }
    const reference=select('vk-reference',[
        ['unknown',tr('保留文件原值','Keep file values')],['relative',tr('文件已减 EF','File already relative to EF')],['absolute',tr('绝对能量，减 EF','Absolute energies, subtract EF')]
    ]);
    const ef=input('number','vk-ef',{step:'any',placeholder:'eV'});
    const efField=field('EF (eV)',ef);
    const auxRef=select('vk-aux-ref',[['same',tr('同主文件','Same as primary')],['relative',tr('已减 EF','Already relative')],['absolute',tr('减下方 EF','Subtract separate EF')]]);
    const auxF=input('number','vk-aux-ef',{step:'any',placeholder:'eV'});
    const auxInput=field(tr('另一参考 (eV)','Other EF (eV)'),auxF);
    const companionLabel=tr('对照与联动 DOS','Comparison and linked DOS');
    const top=row(field(tr('能量基准','Energy reference'),reference,tr('默认不平移。只有确认原值为绝对能量时才减去 EF。','No shift by default. Subtract EF only from absolute energies.')),efField);
    if(built){
        reference.value='absolute';ef.value=built.fermi;
        top.replaceChildren(el('h3','',sources.file),el('span','rs-sub','EF = '+fmt(built.fermi)+' eV · '+built.refName));
    }else if(sourcesLoaded.length>1||linked)top.append(field(companionLabel,auxRef),auxInput);
    const spin=select('vk-spin',[['',tr('全部','All')],['up','↑'],['down','↓']]);
    const spinStyle=select('vk-sign',[['raw',tr('文件符号','File sign')],['mirror',tr('向下自旋镜像','Mirror spin down')],['positive',tr('向下自旋取正','Positive spin down')]]);
    const bands=band?data.bands:null;
    const first=band?bands.reduce((n,b)=>Math.min(n,b.id),Infinity):1;
    const last=band?bands.reduce((n,b)=>Math.max(n,b.id),1):1;
    const from=input('number','vk-from',{min:1,step:1,value:first}),to=input('number','vk-to',{min:1,step:1,value:Math.min(last,first+63)});
    const low=input('number','vk-plot-low',{step:'any',placeholder:tr('自动','Auto')});
    const high=input('number','vk-plot-high',{step:'any',placeholder:tr('自动','Auto')});
    const sum=input('checkbox','vk-sum'),scale=input('number','vk-size',{value:5,min:.2,max:16,step:'any'});
    const extra=row();
    if(band){
        extra.append(field(tr('首带','First band'),from),field(tr('末带','Last band'),to));
        if(sourcesLoaded.some(v=>v.data.bands.some(b=>b.spin)))extra.append(field(tr('自旋','Spin'),spin));
        if(data.projected)extra.append(field(tr('投影点大小','Marker scale'),scale));
        if(last>to.valueAsNumber)note(tr('先显示前 64 条能带，可调整带号。','Showing the first 64 bands. Adjust indices to inspect others.'));
    }
    extra.append(field(tr('能量下限','Min eV'),low),field(tr('能量上限','Max eV'),high));
    if(linked||!band)extra.append(field(tr('DOS 符号','DOS sign'),spinStyle));
    const sourceCards=sourcesLoaded.map((f,i)=>[String(i),(i?'B · ':'A · ')+f.file]);
    const origin=select('vk-projection',sourceCards,'0');
    const main=el('section','rs-card sp-chart');
    const axisNote=ref(el('p','rs-sub'),'vk-origin');
    const position=ref(el('p','sp-readout'),'vk-picked');
    const plot=ctx.plot('vk-plot',onChart);
    const cols=keys(data);
    const columnBox=ref(el('div','sp-checks'),'vk-columns');
    const total=cols.findIndex(isTotal);
    const checks=cols.map((label,i)=>{
        const c=input('checkbox','vk-col-'+i,{checked:band?(i===total||total<0&&i===0):(cols.length<=3||isTotal(label)||total<0&&i===0)});
        c.onchange=redraw;columnBox.append(field(label,c));return c;
    });
    const defaultChannel=btn(tr('重置列','Reset columns'),'vk-default',()=>{
        checks.forEach((c,i)=>c.checked=band?i===(total<0?0:total):cols.length<=3||isTotal(cols[i])||total<0&&i===0);redraw();
    },'plain');
    const pickLines=el('section','rs-card sp-inspect');
    const selectHead=row(el('h3','',band?tr('轨道权重','Orbital weights'):tr('态密度列','DOS columns')),defaultChannel);
    if(!band)selectHead.append(field(tr('按自旋求和','Sum per spin'),sum));
    pickLines.append(selectHead,columnBox,el('p','rs-sub',band?
        tr('点面积与选中轨道的权重和成正比。总列和分量请分开使用。','Marker area is proportional to summed weight. Choose totals or components.'):
        tr('合计按自旋分组。导出同时保留原始数值与显示值。','Totals are grouped by spin. DAT includes file and displayed values.')));
    const windowStats=energyWindow(ctx,'vk',redraw);
    main.append(top,extra,axisNote,plot.box,position);
    if(!band&&!data.integral)main.append(windowStats.box);
    primary.append(main);
    if(cols.length)side.append(pickLines);
    const markers=ref(el('section','rs-card sp-inspect'),'vk-details');
    const sideplot=linked&&ctx.plot('vk-dos',onDos);
    if(linked){
        const block=el('section','rs-card sp-chart sp-dos');
        const exportPlot=btn(tr('绘制 DOS','Plot DOS'),'vk-dos-studio',async()=>{
            const {showFigureStudio}=await import('./figure-studio.mjs');
            if(!signal.aborted&&sideplot.model())showFigureStudio(ctx.doc,spectraFigure(sideplot.model()),ctx.api.saveChart,ctx.panel);
        },'plain');
        block.append(row(el('h3','',sources.dos),exportPlot),sideplot.box);primary.append(block);
        if(!linked.integral)block.append(windowStats.box);
    }
    const derived=built?electronicChecks(ctx,built,locatePartial):[];
    side.append(markers);
    const siteInfo=ref(el('p','rs-sub'),'vk-map');
    const siteMap=input('text','vk-map-sites',{placeholder:tr('自动，或 1,3-5','Auto or 1,3-5'),maxLength:400});
    const next=ref(el('div','sp-choices'),'vk-near');
    const spatial=el('section','rs-card sp-inspect');
    spatial.append(el('h3','',tr('投影原子','Projection sites')));
    if(sourcesLoaded.length>1)spatial.append(field(tr('当前投影','Active projection'),origin));
    spatial.append(row(field(tr('手动指定编号','Manual indices'),siteMap),btn(tr('标出','Highlight'),'vk-highlight',mapSites,'plain')),siteInfo,next);
    if(built){
        spatial.replaceChildren(el('h3','',tr('投影原子','Projection sites')),siteInfo,next);
        spatial.hidden=!built.projected;
    }
    if(frame)side.append(spatial);
    else markers.append(el('p','rs-sub',referenceNote(ui,null)));
    const guide=infoFold(ui,tr('能量零点与结构投影','Energy zero and projections'),
        tr('VASPKIT 可能已经将费米能设为零。默认显示原文件能量。比较能带和 DOS 之前请先核对共同的零点、结构与自旋设置。','VASPKIT may have shifted EF to zero. Energy values are left as read. Confirm a common reference, structure and spin convention before comparison.'),
        tr('PBAND_A2 对应第 2 号原子。元素文件只能关联整个元素。SUM 或自定义文件不会自动分摊到每个原子。编号和元素由文件名推断，请核对原始 POSCAR。','PBAND_A2 refers to site 2. Element projections cover the whole species. SUM and custom projections are not decomposed. Check filename-based site assignments against the original POSCAR.'),
        tr('点选结构中的原子可以查找本目录对应的原子或元素投影。倒序的路径段保持文件顺序，重复端点断开连线。','Pick a site to find matching projection files in this folder. Reverse paths keep file order and repeated endpoints break the line.'));
    if(!built)side.append(guide);
    let link,model,plotted;
    function mapSites(){
        if(!frame)return;
        if(built){
            const indices=new Set(built.projected?(built.ions.length?built.ions.map(i=>i-1):frame.atoms.map((_,i)=>i)):[]);
            siteInfo.textContent=tr('选中 ','Selected ')+indices.size+tr(' 个原子',' sites')+
                (built.ions.length?' · '+built.ions.slice(0,32).join(', ')+(built.ions.length>32?'…':''):'');
            const onPick=built.projected?i=>{
                next.replaceChildren(btn(tr('只计算此原子','Recalculate for')+' · '+frame.atoms[i].element+' #'+(i+1),
                    'vk-reproject',()=>ctx.reproject(i),'plain'));
            }:undefined;
            scene.show({indices,focus:indices.size?{indices:[...indices]}:null,onPick,
                note:built.projected?tr('点选一个位点，可单独重算该原子的投影。','Pick a site to recalculate its projection.'):
                    tr('显示参考结构。当前结果没有分原子权重。','Reference geometry. No site weights in the current result.')});
            return;
        }
        const {data:d}=sourcesLoaded[Number(origin.value)];
        next.replaceChildren();
        let group;
        try{
            group=projectionSites(frame,d.projection,siteMap.value);
            siteInfo.textContent=group.size?(siteMap.value.trim()?tr('指定编号','User mapping'):tr('按文件名推断，请核对顺序','Inferred from filename, verify order'))+
                ' · '+group.size+tr(' 个原子',' sites'):tr('无独立原子投影。点选结构可查找其他投影文件。','No site projection. Pick a site to find related files.');
        }catch(e){group=new Set();siteInfo.textContent=errorOf(e);}
        scene.show({indices:group,focus:group.size?{indices:[...group]}:null,onPick:findSite,
            note:tr('点击原子查找其投影文件。','Pick a site to locate its projection file.')});
    }
    function findSite(i){
        const element=frame.atoms[i].element;
        const matches=ctx.names.filter(n=>{
            if(resultType(n)!==type)return false;
            const p=vaspkitProjection(n);
            return p&&(p.site===i+1||p.element===element);
        });
        next.replaceChildren(el('strong','',element+' #'+(i+1)+' · '+matches.length+tr(' 个相关文件',' matching files')));
        for(const file of matches.slice(0,24)){
            const b=btn(file,'vk-open-site',()=>ctx.openSource(file),'plain');
            b.disabled=file===sources.file;next.append(b);
        }
        scene.show({indices:new Set([i]),focus:{indices:[i]},onPick:findSite,note:tr('已选原子。切换文件后才会更改曲线。','Site selected. Open a different file to change curves.')});
    }

    function showEnergy(e,label){
        let readout=label+' · '+fmt(e)+' eV';
        if(link){
            const {x,channels}=link;
            if(e>=x[0]&&e<=x.at(-1)){
                const i=nearestTemperature(x,e);
                readout+=' · DOS @ '+fmt(x[i])+' eV   '+channels.map(c=>c.label+' '+fmt(c.y[i])).join('   ');
                link.fig.vlines=[...link.lines,{value:e,color:'#c28224'}];sideplot.redraw();
            }else{
                link.fig.vlines=link.lines;sideplot.redraw();
                readout+=' · '+tr('超出 DOS 范围','Outside DOS range');
            }
        }
        position.textContent=readout;
    }
    function locatePartial(item){
        const e=item.energy-built.fermi;
        const channel=built.spin===2?(item.spin?'down':'up'):'';
        const coords=built.points[item.k-1].slice(0,3).map(fmt).join(', ');
        const identity='k'+item.k+' ['+coords+'] · #'+item.band+(channel==='down'?' ↓':channel?' ↑':'')+
            tr(' · 占据 ',' · occupation ')+fmt(item.occupation);
        if(band){
            if(from.valueAsNumber>item.band||to.valueAsNumber<item.band||
                !Number.isInteger(from.valueAsNumber)||!Number.isInteger(to.valueAsNumber))
                from.value=to.value=item.band;
            if(channel)spin.value=channel;
        }
        if(low.value!==''&&low.valueAsNumber>=e)low.value=e-.1;
        if(high.value!==''&&high.valueAsNumber<=e)high.value=e+.1;
        redraw();
        if(!model)return;
        if(band){
            const x=data.bands[0].x[item.k-1];
            model.overlay=(c,{px,py})=>{
                c.save();c.strokeStyle='#d66717';c.lineWidth=2.5;c.beginPath();
                c.arc(px(x),py(e),6,0,Math.PI*2);c.stroke();c.restore();
            };
        }else{
            if(e<model.curves[0].x[0]||e>model.curves[0].x.at(-1)){
                showEnergy(e,identity+tr(' · 超出 DOS 采样范围',' · Outside the DOS grid'));return;
            }
            model.vlines=[...model.vlines,{value:e,color:'#d66717'}];
        }
        plot.redraw();showEnergy(e,identity);plot.box.scrollIntoView({block:'nearest'});
    }
    function onChart(hit){
        if(model?.overlay){delete model.overlay;plot.redraw();}
        const c=hit.c;
        showEnergy(band?hit.y:hit.x,band?c.title+' · k '+fmt(hit.x)+(c.weight?' · w '+fmt(c.weight[hit.j]):''):
            c.label+' · '+fmt(hit.y));
        if(frame&&c.origin!=null&&Number(origin.value)!==c.origin){
            origin.value=c.origin;siteMap.value='';mapSites();
        }
    }
    function onDos(hit){
        if(!band||!model||!link)return;
        const e=hit.x;
        let n=0;
        for(const b of model.curves){
            for(let i=1;i<b.y.length;i++){
                if(b.gaps[i])continue;
                if((b.y[i-1]<e&&b.y[i]>=e)||(b.y[i-1]>e&&b.y[i]<=e))n++;
            }
        }
        model.hlines=[...(reference.value==='unknown'?[]:[{value:0}]),{value:e,color:'#c28224'}];
        plot.redraw();showEnergy(e,tr('当前能带穿越次数 ','Crossings in displayed bands ')+n);
    }
    function redraw(){
        position.textContent='';status();link=null;model=null;windowStats.box.hidden=true;
        const mode=reference.value;
        efField.hidden=mode!=='absolute';
        auxInput.hidden=auxRef.value!=='absolute';
        axisNote.textContent=mode==='unknown'?tr('沿用文件能量，零点未确认。请确认参考后再比较能量。','File energies retained. Verify the reference before comparing.'):
            tr('显示相对费米能，零点为 EF。','Showing energy relative to EF.');
        try{
            const mainRef=spectrumReference(mode,ef.valueAsNumber);
            const other=spectrumReference(auxRef.value,auxF.valueAsNumber,mainRef);
            const min=low.value===''?-Infinity:low.valueAsNumber,max=high.value===''?Infinity:high.valueAsNumber;
            if(!(max>min)||low.validity.badInput||high.validity.badInput)fail('limits');
            const chosen=checks.flatMap((c,i)=>c.checked?[i]:[]);
            if(cols.length&&!chosen.length)fail('noRows');
            if((band||sum.checked)&&chosen.length>1&&chosen.some(i=>isTotal(cols[i]))&&chosen.some(i=>!isTotal(cols[i])))fail('orbital');
            const eLabel=mode==='unknown'?tr('文件能量 (eV)','File energy (eV)'):'E − EF (eV)';
            const one=sourcesLoaded.length===1;
            const traces=[],densities=[],exports=[],references=mode==='unknown'?[]:[{value:0}];
            const provenance=built?.provenance||[],windowNotes=[...provenance];
            const dosLabel=d=>d.integral?'Integrated DOS':d.dosUnit?'DOS ('+d.dosUnit+')':'DOS';
            const addDos=(d,file,energy,aux=false,j=0)=>{
                const {shift:s}=energy,sign=spinStyle.value;
                let use=aux?d.channels.map((v,i)=>i).filter(i=>isTotal(d.channels[i].label)):chosen;
                if(aux&&!use.length)use=d.channels.map((v,i)=>i).slice(0,3);
                const channels=dosSelection(d,{indices:use,style:sign,sum:aux?false:sum.checked});
                const x=Float64Array.from(d.x,v=>v-s);
                const energyReference=plottedReference(file,'x',energy);
                const curves=channels.map((c,i)=>({x,y:c.y,label:(one||aux?'':j?'B · ':'A · ')+c.label+(!c.label.includes(c.spin)?' '+spinText(c.spin):''),
                    xUnit:'eV',unit:d.dosUnit,energyReference,color:seriesColor(aux?i:traces.length+i),dash:j===1,origin:j,markers:x.length===1}));
                if(!d.integral)windowNotes.push((one||aux?'':j?'B · ':'A · ')+file,energy.note);
                if(!d.integral)channels.forEach((c,i)=>densities.push({x,y:c.spin==='down'&&c.raw.every(y=>y<=0)?Float64Array.from(c.raw,Math.abs):c.raw,label:curves[i].label}));
                exports.push({label:aux?tr('联动 DOS','Linked DOS'):file,filename:aux?'vaspkit-linked-dos':'vaspkit-dos-'+(j+1),
                    make:()=>dosDat(d.x,channels,s,[...provenance,file,energy.note,'DOS '+sign+' | '+use.map(i=>d.channels[i].label).join(' ')])});
                return {channels,x,curves};
            };
            let minAll=Infinity,maxAll=-Infinity,points=0;
            for(const [j,{file,data:d}] of sourcesLoaded.entries()){
                const energy=j?other:mainRef,s=energy.shift;
                if(band){
                    const energyReference=plottedReference(file,'y',energy);
                    if(!from.checkValidity()||!to.checkValidity()||!Number.isInteger(from.valueAsNumber)||!Number.isInteger(to.valueAsNumber)||
                        d.projected&&(!scale.checkValidity()||!(scale.valueAsNumber>0)))fail('limits');
                    if(spin.value&&!d.bands.some(b=>b.spin===spin.value))continue;
                    const list=bandSelection(d,{from:from.valueAsNumber,to:to.valueAsNumber,spin:spin.value,orbitals:chosen,min,max,shift:s});
                    const orbitals=chosen.map(i=>({label:cols[i],index:i}));
                    const noteCols=orbitals.map(o=>o.label).join(' + ');
                    for(const b of list){
                        if((points+=b.x.length)>1000000||traces.length>=1000)fail('plotLimit');
                        const label=(one?'':j?'B · ':'A · ')+(noteCols||file)+' '+spinText(b.spin);
                        traces.push({band:true,label,title:label+' #'+b.id,origin:j,x:b.x,y:Float64Array.from(b.energy,v=>v-s),
                            xUnit:'Å⁻¹',unit:'eV',energyReference,gaps:b.gaps,weight:b.weight,markers:!!b.weight||b.x.length===1,
                            radii:b.weight&&Float32Array.from(b.weight,w=>Math.min(25,scale.valueAsNumber*Math.sqrt(Math.max(0,w)))),
                            color:seriesColor(j*2+Number(b.spin==='down')),width:b.weight?1.1:1.8,dash:b.spin==='down'});
                    }
                    exports.push({label:file,filename:'vaspkit-bands-'+(j+1),make:()=>bandDat(list,s,
                        [...provenance,file,energy.note,ticks?.map(t=>t.label+' '+t.value).join('  '),
                            'All k samples of displayed bands. Cropping affects only the plot.'],orbitals)});
                }else traces.push(...addDos(d,file,energy,false,j).curves);
            }
            if(!traces.length)fail('noRows');
            if(!band&&(traces.length>64||traces.reduce((a,c)=>a+c.x.length,0)>1500000))fail('plotLimit');
            for(const c of traces)for(const v of band?c.y:c.x){
                minAll=Math.min(minAll,v);maxAll=Math.max(maxAll,v);
            }
            if(max<minAll||min>maxAll)fail('noRows');
            const range=Number.isFinite(min)||Number.isFinite(max)?[Number.isFinite(min)?min:minAll,Number.isFinite(max)?max:maxAll]:undefined;
            if(range&&!(range[1]>range[0]))fail('limits');
            model={title:sources.file,curves:traces,
                xLabel:band?tr('k 路径 (Å⁻¹)','k path (Å⁻¹)'):eLabel,yLabel:band?eLabel:dosLabel(data),
                xTicks:ticks,hlines:band?references:[],vlines:band?[]:references,ylim:band?range:undefined,xlim:band?undefined:range,
                describe:h=>[(h.c.title||h.c.label),fmt(h.x),fmt(h.y),h.c.weight?'w '+fmt(h.c.weight[h.j]):''].filter(Boolean).join(' · '),
                hint:tr('点选曲线读取数值。','Select a curve for values.')};
            plot.set(model);
            if(linked){
                link=addDos(linked,sources.dos,other,true);
                link.lines=mode==='unknown'?[]:[{value:0}];
                link.fig={title:sources.dos,xLabel:eLabel,yLabel:dosLabel(linked),curves:link.curves,vlines:link.lines,
                    hint:tr('点 DOS 定位能量，或在上方选择能带查看对应 DOS。','Select a DOS point for its energy or pick a band to inspect DOS.')};
                sideplot.set(link.fig);
            }
            markers.replaceChildren(el('h3','',tr('数据核对','Source checks')),valuesTable(ui,[
                ...(band?[[tr('文件带数','Bands in file'),data.nb],[tr('每带 k 点','k points / band'),data.nk]]:[]),
                [tr('显示曲线','Plotted series'),traces.length],[tr('能量平移量','Energy offset'),fmt(-mainRef.shift)+' eV'],
                ...(other!==mainRef?[[linked?(one?'DOS ΔE':'B / DOS ΔE'):'B ΔE',fmt(-other.shift)+' eV']]:[]),
                ...(sourcesLoaded.length>1?[['B',sources.compare]]:[])]));
            if(densities.length&&mode!=='unknown')windowStats.show(densities,windowNotes,exports);
            if(built){
                exports.forEach(v=>v.filename=v.filename.replace(/^vaspkit-/,'electronic-'));
                exports.push(...derived);
            }
            tools(exports,()=>model);
        }catch(e){tools();status(errorOf(e),true);plot.set(null);sideplot?.set(null);markers.replaceChildren();}
    }
    for(const n of [spin,spinStyle,from,to,low,high,reference,ef,auxRef,auxF,scale,sum])n.onchange=redraw;
    origin.onchange=()=>{siteMap.value='';mapSites();};
    siteMap.onchange=mapSites;
    mapSites();redraw();
}
