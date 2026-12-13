import {spectraFigure} from './spectra-figure.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {sciencePlot} from './science-plot.mjs';
import {scienceEntries} from './science-file.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {resultType,resultFamily,computeFamily,bare,fail} from './spectra-core.mjs';
import {nativeControls} from './native-controls.mjs';
import {computeLocal} from './native-compute-io.mjs';
import {showComputed} from './native-results.mjs';
import {resultDefaults,readResult} from './spectra-io.mjs';
import {resultMessage,resultScene} from './spectra-ui.mjs';
import {validateFrame} from './spectra-geometry.mjs';
import {showThermalResults} from './thermal-view.mjs';
import {showCohpResults} from './cohp-view.mjs';
import {showVaspkitResults} from './vaspkit-view.mjs';

const views={thermal:showThermalResults,cohp:showCohpResults,vaspkit:showVaspkitResults};
export async function showSpectra(doc,api,{name='',family,compute=false,host,parent=doc.body}={}){
    const ui=researchUI(doc),{win,tr,el,ref,row,btn,field,select,input,dialog}=ui;
    const {main,panel,actions,signal}=dialog('sp-dialog',tr('材料分析','Materials analysis'),
        (api.local?tr('本机','Local'):api.title)+' · '+api.folder,parent);
    const notice=ref(el('p','rs-note sp-status'),'sp-status');notice.setAttribute('role','status');
    const tabs=el('nav','sp-tabs');tabs.setAttribute('aria-label',tr('结果类型','Result type'));
    const families=[['cohp',tr('化学键与 COHP','Bonds and COHP')],['thermal',tr('声子与热力学','Phonons and thermal')],['vaspkit',tr('电子结构与弹性','Electrons and elasticity')]];
    const contextual=explicit=>/^(?:EIGENVAL|DOSCAR|PROCAR)(?:[._-].+)?$/i.test(bare(explicit))?'vaspkit':
        /^mesh\.ya?ml$/i.test(bare(explicit))?'thermal':computeFamily(explicit);
    const inferred=(!family||family===contextual(name))?contextual(name):'';
    let computing=compute||!!inferred,form,folders=[],incomplete=false;
    let kind=family||inferred||resultFamily(name)||'cohp',names=[],job,editor={},sourceNames,datasets=[],current,started=false,working=false;
    function status(s='',error=false){setNote(notice,s,error);}
    const errorOf=e=>resultMessage(ui,e);
    const buttons=new Map(families.map(([k,label])=>[k,btn(label,'sp-'+k,()=>{
        if(kind!==k){kind=k;initialize('');}
    },'plain')]));
    tabs.append(...buttons.values());
    const warning=ref(el('div','sp-warning'),'sp-warning');
    const source=ref(el('details','rs-card sp-source'),'sp-source'),summary=el('summary');
    const sourceHead=ref(el('span'),'sp-names'),fields=el('div','sp-fields');
    const help=el('p','rs-sub');
    const reload=btn(tr('读取所选文件','Read selected files'),'sp-read',load,'primary');
    const stop=btn(tr('停止','Stop'),'sp-stop',()=>{
        destroy();if(!fields.childElementCount)initializeForm(name);source.open=true;status(tr('已停止。','Stopped.'));
    },'plain');
    const refresh=btn(tr('刷新列表','Refresh list'),'sp-refresh',()=>start(true),'plain');
    const dataList=el('datalist');dataList.id='sp-options-'+(win.crypto.randomUUID?.()||Math.random().toString(36).slice(2));
    const setup=row(reload,refresh,help);
    summary.append(el('strong','',tr('数据来源','Sources')),sourceHead);
    source.append(summary,fields,setup,dataList);
    const content=el('div','sp-body');
    const format=select('sp-format',[]);format.setAttribute('aria-label',tr('导出内容','Data to export'));
    const chart=btn(tr('科研绘图','Plot studio'),'sp-studio',()=>{
        if(!current?.()?.curves?.length)return;
        let m;
        try{m=spectraFigure(current());}
        catch(e){status(errorOf(e),true);return;}
        if(m.curves.length>64){status(tr('科研绘图最多支持 64 条曲线，请先筛选。','Select up to 64 curves for Plot studio.'),true);return;}
        showFigureStudio(doc,m,api.saveChart,panel);
    },'plain');
    const save=btn(tr('导出 DAT','Export DAT'),'sp-save',async()=>{
        const item=datasets[format.selectedIndex],token=job;
        if(!item||working)return;
        save.disabled=true;
        try{
            const text=item.make();
            const result=await api.save(item.filename+'.dat',text);
            if(job===token)status(result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已保存到本机。','Saved locally.'));
        }catch(e){if(job===token)status(errorOf(e),true);}
        finally{if(job===token)save.disabled=false;}
    },'primary');
    const modes=el('nav','sp-tabs sp-modes');
    modes.setAttribute('aria-label',tr('分析方式','Analysis mode'));
    const changeMode=value=>{if(value!==computing){computing=value;initialize(resultFamily(name)===kind?name:'');}};
    const fromFile=btn(tr('读取结果','Read results'),'sp-import',()=>changeMode(false),'plain');
    const computeBtn=btn(tr('内置计算','Calculate'),'sp-compute',()=>changeMode(true),'plain');
    modes.append(fromFile,computeBtn);
    const nav=row(tabs,modes,stop);nav.classList.add('sp-nav');
    actions.prepend(format,save,chart);
    main.append(nav,source,notice,warning,content);
    function busy(value){
        working=value;stop.hidden=!value;
        for(const button of [reload,refresh,...fields.querySelectorAll("button"),...Object.values(editor)])button.disabled=value;
        save.disabled=chart.disabled=value;
    }
    function tools(items=[],model){
        const choice=format.value;
        datasets=items;current=model;
        format.replaceChildren(...items.map(i=>new win.Option(i.label,i.filename)));
        if(items.some(i=>i.filename===choice))format.value=choice;
        format.hidden=items.length<2;save.hidden=!items.length;chart.hidden=!model;
    }
    function destroy(){
        job?.abort();job=null;content.replaceChildren();warning.replaceChildren();warning.hidden=true;
        tools();busy(false);
    }
    function configure(initial){
        editor={};form=null;fields.replaceChildren();help.textContent='';
        fromFile.setAttribute('aria-pressed',String(!computing));
        computeBtn.setAttribute('aria-pressed',String(computing));
        fields.classList.toggle('sp-native',computing);
        source.querySelector('strong').textContent=computing?tr('计算设置','Calculation settings'):tr('数据来源','Sources');
        reload.textContent=computing?tr('开始计算','Calculate now'):tr('读取所选文件','Read selected files');
        if(computing){
            form=nativeControls({ui,kind,initial,names,host,fields,dataList,help,modified,inspectCenters:()=>load(true)});
            editor=form.controls;
            sourceHead.textContent=sourceHead.title=form.title();return;
        }
        const defaults=resultDefaults(kind,names,initial);
        const entry=(id,label,tip)=>{
            const n=editor[id]=input('text','sp-file-'+id,{value:defaults[id]||'',placeholder:tr('可选，输入或选择','Optional, type or select'),spellcheck:false,maxLength:255});
            n.setAttribute('list',dataList.id);n.autocomplete='off';
            n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!working)load();}};
            n.oninput=modified;
            fields.append(field(label,n,tip));
        };
        const option=(id,label,values,defaultValue)=>{
            const n=editor[id]=select('sp-file-'+id,values,defaultValue);
            n.onchange=modified;fields.append(field(label,n));
        };
        if(kind==='cohp'){
            entry('list',tr('积分键表 · ICOHPLIST','Bond list · ICOHPLIST'));
            entry('curve',tr('能量曲线 · COHPCAR','Energy curves · COHPCAR'));
            entry('quality',tr('投影质量 · lobsterout','Projection log · lobsterout'));
            help.textContent=tr('键表或曲线至少选一项。若来自不同计算，请清空不匹配的文件。','Choose a list, curves or both. Clear unrelated files from other runs.');
        }else{
            entry('file',kind==='thermal'?tr('热力学或 QHA 文件','Thermal or QHA file'):tr('能带或态密度','Bands or DOS'));
            entry('compare',tr('对照文件','Compare with'),tr('可选，请使用相同物理量和单位。','Optional. Match the quantity and units.'));
            if(kind==='vaspkit'){
                entry('labels',tr('高对称点 · KLABELS','Path labels · KLABELS'));
                entry('dos',tr('联动态密度','Linked DOS'));
                option('layout',tr('主文件列格式','Main file layout'),[
                    ['auto',tr('自动识别','Detect')],['band',tr('分带能带','Segmented bands')],['projected',tr('投影能带','Projected bands')],
                    ['wide',tr('宽表能带','Wide bands')],['dos',tr('态密度','DOS')]],'auto');
                help.textContent=tr('支持 BAND、PBAND、TDOS 和 PDOS。请核对数据是否已相对费米能对齐。','BAND, PBAND, TDOS and PDOS. Verify the energy reference before comparing.');
            }else help.textContent=tr('支持 thermal_properties.yaml、编号副本和标准 QHA 温度表。','Use thermal_properties.yaml, numbered copies or standard QHA temperature tables.');
        }
        entry('geometry',tr('参考结构','Reference structure'),tr('同次计算的 POSCAR、CONTCAR 或 Phonopy 原胞 YAML。','Matching POSCAR, CONTCAR or Phonopy primitive YAML.'));
        if(host)editor.geometry.placeholder=tr('留空使用当前工作副本','Blank for working copy');
        sourceHead.textContent=Object.entries(defaults).filter(([id,v])=>v&&id!=='geometry').map(([,v])=>v).join(' · ')||tr('选择文件','Choose files');
        sourceHead.title=sourceHead.textContent;
    }
    function modified(){
        if(job)destroy();
        sourceHead.textContent=sourceHead.title=computing?form.title():tr('来源已更改，待读取','Changed, ready to load');
        status();
    }
    function initializeForm(initial){
        for(const [key,b] of buttons)b.setAttribute('aria-pressed',String(kind===key));
        configure(initial);
    }
    function initialize(initial){
        destroy();status();initializeForm(initial);
        if(computing){source.open=true;if(incomplete)status(tr('目录列表未完整载入，自动配对受限。请指定所需文件或选择较小的目录。','The directory listing is incomplete. Specify files or choose a smaller directory.'),true);return;}
        const filled=editor.file?.value||editor.list?.value||editor.curve?.value;
        source.open=!filled;
        if(filled)void load();
        else status(tr('本目录未识别到对应结果。请指定文件，或切换到内置计算。','No matching results here. Choose files or switch to Calculate.'));
    }
    async function start(again=false){
        if(started)return;
        started=true;
        const switching=[...buttons.values(),fromFile,computeBtn];
        switching.forEach(b=>b.disabled=true);
        destroy();busy(true);status(tr('正在查找同目录结果…','Finding related files…'));
        const ac=job=new AbortController(),stop=AbortSignal.any([ac.signal,signal]);
        try{
            const listing=await scienceEntries(api,api.folder,stop);
            if(stop.aborted)return;
            names=listing.files.map(f=>f.name).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
            folders=listing.directories||[];
            const priority=x=>resultType(x)||computeFamily(x)||/^(?:POSCAR|CONTCAR|phonopy|KPOINTS|PROCAR|DOSCAR|EIGENVAL|OUTCAR|BORN|mesh)/i.test(x);
            const options=[...names.filter(priority),...names.filter(x=>!priority(x))];
            dataList.replaceChildren(...options.slice(0,1000).map(v=>new win.Option('',v)));
            incomplete=!!listing.truncated;
            if(!again&&!family&&!resultFamily(name)&&!inferred){
                const raw=names.find(n=>resultType(n)&&resultFamily(n)),native=names.find(computeFamily)||names.find(contextual);
                if(native&&(compute||!raw)){computing=true;name=native;kind=contextual(native);}
                else kind=resultFamily(raw)||'vaspkit';
            }else if(!again&&family&&!name&&!compute){
                const defaults=resultDefaults(family,names);
                if(!(defaults.list||defaults.curve||defaults.file)){
                    computing=true;
                    name=names.find(f=>contextual(f)===family)||'';
                }
            }
            if(again){
                source.open=true;busy(false);
                if(incomplete)status(tr('列表仍不完整。需要自动配对时请选择较小的目录。','The listing is still incomplete. Choose a smaller folder for automatic pairing.'),true);
                else status(tr('列表已刷新，请确认文件后读取。','List refreshed. Check the sources before reading.'));
            }else initialize(name);
        }catch(e){
            if(stop.aborted)return;
            configure(name);busy(false);source.open=true;status(errorOf(e),true);
        }finally{started=false;switching.forEach(b=>b.disabled=false);}
    }
    async function load(preview=false){
        if(working)return;
        let params;
        try{params=form?.values(preview===true);}
        catch(e){status(errorOf(e),true);return;}
        destroy();busy(true);
        const ac=job=new AbortController(),cancel=AbortSignal.any([ac.signal,signal]);
        const sources=Object.fromEntries(Object.entries(editor).map(([key,n])=>[key,n.value.trim()]));
        const problems=new Set();
        const note=s=>{if(s)problems.add(s);warning.hidden=!problems.size;warning.textContent=[...problems].join('  ·  ');};
        const progress=(file,f,mb)=>status((f===1?tr('正在解析 ','Parsing '):Math.round(f*100)+'%   ')+file+(mb?'  ·  '+Math.round(mb/1048576)+' MiB':''));
        const read=async (key,type,optional=false,layout)=>{
            const file=sources[key];
            if(!file)return;
            try{
                const result=await readResult(api,file,type,cancel,{layout,progress});
                cancel.throwIfAborted();return result;
            }catch(e){
                cancel.throwIfAborted();
                if(!optional)throw e;
                note(file+' · '+errorOf(e));
            }
        };
        const primary=el('div','sp-primary'),side=el('aside','sp-side');
        const ctx={doc,api,ui,host,kind,panel,names,status,note,tools,busy,read,sources,signal:cancel,primary,side,errorOf,
            openSource:file=>{
                if(working||cancel.aborted)return;
                editor.file.value=file;editor.compare.value='';
                if(editor.layout)editor.layout.value='auto';
                void load();
            },
            plot:(key,onPick)=>sciencePlot(ui,{key,signal:cancel,onPick})};
        try{
            if(computing){
                status(tr('正在计算…','Calculating…'));
                if(incomplete&&['collect','qha','bonding','centers'].includes(params.task))fail('partialFolder');
                const out=await computeLocal(api,params,{signal:cancel,names,folders,frame:params.useFrame?host.frame():undefined,
                    progress:(f,file,mode)=>status((mode==='read'?tr('读取','Reading'):tr('计算','Calculating'))+
                        '  '+Math.round(100*f)+'%   '+(file||form.title()))});
                cancel.throwIfAborted();
                ctx.computed=out;ctx.frame=out.frame;ctx.geometryName=out.geometryName||out.source;
                ctx.reproject=site=>{
                    if(cancel.aborted||working||!editor.ionSites)return;
                    editor.ionSites.value=String(site+1);editor.elements.value='';
                    for(const n of [editor.ionSites,editor.elements])n.dispatchEvent(new win.Event('input',{bubbles:true}));
                    void load();
                };
                ctx.useAssignment=mapping=>{
                    if(cancel.aborted)return;
                    const n=editor.mapping;n.value=mapping;
                    n.dispatchEvent(new win.Event('input',{bubbles:true}));
                    source.open=true;n.focus();
                    status(tr('已填入归属建议。请核对后重新计算，问号需手动替换。','Suggestions filled. Review and replace any ? before calculating.'));
                };
                ctx.scene=resultScene(ctx);
                content.replaceChildren(primary,side);
                sourceHead.textContent=sourceHead.title=form.title()+'  ·  '+out.source;
                await showComputed(ctx,out);
                cancel.throwIfAborted();source.open=false;
                if(!side.querySelector(':scope > :not([hidden])'))side.hidden=true;
                return;
            }
            if(kind==='cohp'? !sources.list&&!sources.curve : !sources.file)fail('selectFile');
            if(sources.compare&&sources.file===sources.compare)fail('duplicate',sources.file);
            if(sources.geometry){
                ctx.frame=await read('geometry','structure',true);
                ctx.geometryName=sources.geometry;
            }else if(host){
                try{ctx.frame=validateFrame(host.frame());ctx.geometryName=tr('当前工作副本','Current working copy');}
                catch(e){note(errorOf(e));}
            }
            cancel.throwIfAborted();
            ctx.scene=resultScene(ctx);
            content.replaceChildren(primary,side);
            sourceNames=Object.entries(sources).filter(([k,v])=>k!=='layout'&&v).map(([,v])=>v).join('  ·  ');
            sourceHead.textContent=sourceHead.title=sourceNames;
            await views[kind](ctx);
            cancel.throwIfAborted();
            source.open=false;
            if(!side.querySelector(':scope > :not([hidden])'))side.hidden=true;
        }catch(e){
            if(cancel.aborted)return;
            destroy();status(errorOf(e),true);source.open=true;
        }finally{if(job===ac)busy(false);}
    }
    signal.addEventListener('abort',destroy,{once:true});
    panel.showModal();
    await start();
    return panel;
}
