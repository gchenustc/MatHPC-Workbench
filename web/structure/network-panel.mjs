import {researchUI,prettyNumber as fmt} from './research-ui.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {declaredUnit} from './plot-column-labels.mjs';
import {inspectFrame,runNetwork,orderRequired} from './evolution-runner.mjs';
import {linkedChart,axisValue} from './evolution-chart.mjs';
import {evolutionChannels,seriesFor,axisTitle,networkDat,contactDat,evolutionDat,populationsDat} from './evolution-data.mjs';
import {networkInspection} from './network-inspection.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {logControls} from './network-log.mjs';
import {showMdStudy} from './md-study.mjs';
import {isAngstrom} from './visual/bonds.mjs';

export function mountNetwork({doc,el,field,button,input,choices,help,frame,original,current,trajectory,available,read,getSegments,
        seek,stop,selected,selectMany,redraw,claim,save,saveChart,cutoffs,api,track}){
    const ui=researchUI(doc),{tr,win,text}=ui;
    const tag=(k,n)=>{n.dataset.net=k;return n;};
    const box=(cls,...items)=>{const b=el('div',cls);b.append(...items.filter(Boolean));return b;};
    const row=(...items)=>box('ne-row',...items);
    const tip=(s='')=>el('p','swb-hint ne-note',s);
    const choice=(k,items)=>tag(k,choices(items));
    const num=(k,value,attrs={})=>tag(k,input('number',{min:1,step:1,value,...attrs}));
    const act=(k,label,handler,cls='')=>tag(k,button(label,handler,cls));
    const options=(control,items,preferred)=>{
        control.replaceChildren(...items.map(([id,label])=>new win.Option(label,String(id))));
        if(preferred!=null && items.some(([id])=>String(id)===String(preferred)))control.value=String(preferred);
        control.disabled=!items.length;
    };
    const stats=(node,metrics)=>node.replaceChildren(...metrics.map(([s,v])=>box('',el('span','',s),el('strong','',String(v)))));
    const kit={ui,tr,el,help,act,row,form:field,tag,box,choice,num,options,tip,stats,input};
    const panel=el('details','swb-network');
    const title=el('summary','','结构网络与演化');
    help.add(title,'按跨胞回路的独立平移方向区分有限组分、链、层和三维网络。有限团簇至少有两个原子，单原子另计。');
    const mode=choice('mode',[['single','当前结构'],...(trajectory?[['scan','扫描轨迹']]:[])]);
    const boundary=choice('boundary',[['frame','沿用结构边界'],['periodic','三轴周期'],['open','无周期']]);
    const cutoff=choice('cutoff',[['view','沿用成键截断'],['uniform','指定统一距离']]);
    const distance=num('distance','',{min:0,step:'any',placeholder:'> 0'});
    const length=field('统一距离',distance);
    const maximum=choice('max',[[6,'3 – 6'],[8,'3 – 8'],[10,'3 – 10'],[12,'3 – 12'],[0,'不统计']]);
    const first=num('first',1),last=num('last',Math.max(1,available())),stride=num('stride',1),persistence=num('persistence',2,{max:10000});
    const stable=tag('order',input('checkbox'));
    const order=field('已确认各帧原子顺序一致',stable,'无显式原子 ID 时须核对原子顺序。排序改变会导致错误的成断键和寿命。');
    const interval=box('ne-section',row(field('起始帧',first),field('结束帧',last),
        field('间隔',stride,'只用采样帧确认成断键。跳过的帧仍核对运行段和时间断点。若有断点，请选一侧重算。')),
        field('变化持续采样数',persistence,'连续达到设定采样数才记录成键或断键。事件定位到首次变化，瞬时结构、键数和环数不做滤波。'),order);
    const intro=tag('scope',tip());
    const modeLabel=field('分析方式',mode);modeLabel.hidden=!trajectory;
    const inputGroup=box('ne-section',row(modeLabel,field('周期边界',boundary)),intro,
        row(field('成键依据',cutoff,'默认沿用显示面板的元素对和统一截断，不受隐藏原子、隐藏键和显示镜像影响。程序枚举截断内的周期像，结果可能多于画面上按最近像绘制的键。'),
            field('环尺寸',maximum,'采用最短路径环。路径必须在同一个周期像上闭合，且环上任意两点之间都没有更短的外部通路。每个输入胞只计一次，最多提供每种尺寸的前 256 个示例。')),length,interval);
    const setup=el('details','ne-fold ne-setup');setup.open=true;setup.append(el('summary','','分析设置'),inputGroup);
    help.add(setup.firstElementChild,'用 RDF 第一谷底检查截断距离。距离判据表示几何连接，不能独立确定化学键级。高温下可增加变化持续采样数以过滤短暂断开。');
    const start=act('run','开始分析',run,'swb-primary'),cancel=act('cancel','取消分析',()=>task?.abort());
    const clearBtn=act('clear','清除结果',()=>clear());
    const progress=tag('progress',el('progress'));progress.max=1;
    const status=tag('status',tip());status.setAttribute('role','status');
    const recovery=tag('range-actions',row());
    let failure,rowStart,rangeKey;
    const samples=tag('samples',tip()),alert=tag('warning',tip());
    help.add(samples,()=>{
        const stats=(scan||detail)?.screening;
        if(!stats?.total)return tr('没有需筛选的异位原子对。自身周期像单独统计。',
            'No distinct site pairs to screen. Periodic self-images are counted separately.');
        if(!stats.tested)return tr('本次按元素对截断逐对检查所有周期像。',
            'All pairs were checked for periodic images using their element-specific cutoffs.');
        return tr('Rust 筛选 ','Rust screened ')+stats.tested+' / '+stats.total+
            tr(' 对候选，排除远邻 ', ' candidate pairs and ruled out ')+stats.rejected+
            tr(' 对，确认唯一成键镜像 ',' distant pairs. Unique bonded images ')+stats.single+
            tr(' 对。其余逐对枚举周期像。','. All remaining pairs were checked image by image.');
    });
    const overview=box('ne-overview');
    const result=tag('result',box('ne-result'));
    const seriesArea=tag('series',box('ne-section'));
    const clock=choice('axis',[['auto','优先文件时间'],['step','步号或帧序号'],['manual','手动时间步长']]);
    const dt=num('dt',1,{min:0,step:'any'}),dtField=field('时间步长 (fs)',dt);
    const clockText=tag('time-note',tip());
    const selector=box('ne-channel-picks'),choose=el('details','ne-fold');
    const search=tag('search',input('search',{placeholder:'筛选曲线'}));
    const selectInfo=tag('select-info',tip());
    const chooseTitle=el('summary','','曲线与时间轴');
    choose.append(chooseTitle,row(field('横坐标',clock),dtField),clockText,
        row(search,act('default','默认曲线',()=>{tableSave.edited();preferred=null;refreshChart();})),selector,selectInfo);
    const chart=linkedChart(ui,jump);
    const statsBtn=act('md','MD 平衡性检查',study);
    const plotBtn=act('plot','科研绘图',plot);
    const chartChannel=choice('channel',[]);
    const openEvents=act('show-events','成断键与寿命',()=>{inspection.display('events');reveal(inspection.detail);});
    help.add(openEvents,'键寿命按同一对原子追踪。若某对原子曾有多个同时成键的周期像，或连向自身镜像，整段排除该对的寿命和事件，瞬时统计仍保留。');
    const table=el('details','ne-fold');
    const sites=act('sites','原子与组分',()=>write('sites'));
    const bonds=act('bonds','逐键距离',()=>write('bonds'));
    const allDat=act('summary-dat','逐帧汇总',()=>write('series'));
    const selectedDat=act('curve-dat','勾选曲线',()=>write('selected'));
    const composition=act('species-dat','组分与元素对',()=>write('species'));
    table.append(el('summary','','导出 DAT'),row(sites,bonds,allDat,selectedDat,composition));
    help.add(table.firstElementChild,'逐帧汇总含连接维度、各环尺寸、键数及匹配的日志列。组分和元素对按长表导出。事件和寿命在成键变化中导出。');
    const detached=tag('detached',tip());
    const back=act('restore','回到分析帧',()=>jump(cursor));
    const resume=box('ne-section',detached,back);
    const badge=box('le-badge ne-badge',el('span'),act('off','关闭着色',()=>inspection.off()));
    badge.hidden=true;
    let task,disposed=false,userLast=false,scan,detail,bound,settings,activeMap,axis,link,channels=[],preferred,chosen=[];
    let rowsByIndex,focused=-1,cursor=0,request=0,seeking=0,recheck,refreshTimer,mdDialog,readAt=-1,attached;
    const exportNote=tip(),tableSave=tableSaveFeedback(ui,exportNote);
    const inspection=networkInspection(kit,{jump,setMap,selectMany,selected,save:write});
    const log=logControls(kit,api,next=>{
        if(!scan)return;
        const prev=link;link=next;
        try{
            preferred=undefined;refreshChart();present();tableSave.edited();
        }catch(e){link=prev;notify(text(e.message),true);throw e;}
    });
    overview.append(samples,alert);
    seriesArea.append(log.group,...(log.mini?[log.mini]:[]),choose,chart.box,row(statsBtn,openEvents),
        row(field('单条曲线',chartChannel),plotBtn));
    result.append(overview,seriesArea,resume,inspection.detail,table,exportNote);
    result.addEventListener('change',tableSave.edited);
    panel.append(title,setup,row(start,cancel,clearBtn),progress,status,recovery,result);
    const alive=()=>!disposed && !!bound && frame()===bound && (!scan || original() && current()===detail?.row.index);
    const modeScan=()=>mode.value==='scan';
    function notify(msg='',error=false){
        failure=undefined;recovery.hidden=true;recovery.replaceChildren();
        status.hidden=!msg;status.textContent=msg;status.classList.toggle('ne-error',error);
    }
    function showFailure(info){
        const {index,message,before,after}=info;
        const at=Number.isInteger(index)?tr('帧 ','Frame ')+(index+1)+' · ':'';
        notify(at+text(message),true);
        failure=info;
        function offer(key,label,control,value){
            recovery.hidden=false;
            recovery.append(act(key,label,()=>{
                if(task || disposed || failure!==info)return;
                setup.open=true;
                control.value=value;
                control.dispatchEvent(new win.Event('input',{bubbles:true}));
                control.focus();
            }));
        }
        if(before)offer('end-before',tr('截至第 '+before+' 帧','End at frame '+before),last,before);
        if(after)offer('start-after',tr('从第 '+after+' 帧开始','Start at frame '+after),first,after);
    }
    function reveal(item){
        const scroll=panel.closest('.swb-inspector');
        if(scroll)scroll.scrollTop+=item.getBoundingClientRect().top-scroll.getBoundingClientRect().top-4;
    }
    function setMap(map,caption){
        activeMap=map;
        if(map?.color && alive())claim?.();
        badge.hidden=!map?.color || !alive();
        badge.firstChild.textContent=tr('网络 · ','Network · ')+caption;
        if(!disposed && frame())redraw();
    }
    function detach(msg){
        bound=activeMap=undefined;readAt=-1;
        badge.hidden=inspection.detail.hidden=sites.disabled=bonds.disabled=true;
        detached.textContent=msg;resume.hidden=false;back.hidden=!scan;
        if(!disposed && frame())redraw();
    }
    function clear(message=''){
        tableSave.reset();
        request++;seeking=0;clearTimeout(refreshTimer);recheck?.abort();recheck=undefined;
        badge.hidden=clearBtn.hidden=result.hidden=resume.hidden=true;
        if(samples.hasAttribute('aria-describedby'))help.hide();
        samples.textContent='';delete samples.dataset.netKernel;
        mdDialog?.close();mdDialog=undefined;
        scan=detail=bound=activeMap=axis=link=rowsByIndex=preferred=settings=attached=undefined;
        focused=readAt=-1;cursor=0;
        channels=chosen=[];log.reset();inspection.reset();notify(message);
        chart.clear();selector.replaceChildren();chartChannel.replaceChildren();
        setup.open=true;
        if(!disposed && frame())redraw();
    }
    function controls(){
        const f=frame(),isScan=modeScan(),count=available();
        length.hidden=cutoff.value!=='uniform';
        interval.hidden=!isScan;
        if(!userLast)last.value=Math.max(1,count);
        // A recovery action changes the range without seeking. The first
        // analyzed frame may use a different ID convention from the canvas.
        const key=[first.value,last.value,stride.value].join('/');
        if(key!==rangeKey){stable.checked=false;rangeKey=key;}
        order.hidden=!!f?.explicitIds && rowStart!==first.valueAsNumber-1;
        first.max=last.max=Math.max(1,count);
        const cannot=isScan && !original();
        start.disabled=!!task || !f || cannot || isScan && count<2;
        const unit=isAngstrom(f)?'Å':f?.sourceUnits||tr('原始单位','native units');
        intro.textContent=cannot?tr('请先返回原始轨迹。','Return to the original trajectory first.'):
            (isScan?tr('已索引 ','Indexed ')+count+tr(' 帧',' frames'):tr('当前结构 · 全部位点','All sites of the current structure'))+
            tr(' · 距离单位 ',' · Distances in ')+unit;
    }
    function busy(on){
        setup.inert=clearBtn.disabled=result.inert=on;
        progress.hidden=cancel.hidden=!on;progress.value=0;controls();
    }
    function parameters(){
        const uniform=distance.valueAsNumber;
        if(cutoff.value==='uniform' && !(Number.isFinite(uniform)&&uniform>0))throw Error('请填写正的统一截断距离。');
        const rules=cutoff.value==='uniform'?{uniform,overrides:[]}:cutoffs();
        const cfg={...rules,ringMax:+maximum.value,boundary:boundary.value,
            assumeOrder:stable.checked,persistence:modeScan()?persistence.valueAsNumber:1};
        if(!modeScan())return {cfg};
        if(!original())throw Error('请先返回原始轨迹。');
        const a=first.valueAsNumber-1,b=last.valueAsNumber-1,s=stride.valueAsNumber;
        if(![a,b,s].every(Number.isSafeInteger)||a<0 || b>=available() || b<=a || s<1)throw Error('帧范围或间隔无效。');
        const size=Math.floor((b-a)/s)+1;
        if(size>100000)throw Error('逐帧记录过多，请增大间隔或分段扫描。');
        if(size<2 || cfg.persistence>size)throw Error('至少选择两个采样帧，且帧数不能少于持续采样数。');
        if(current()===a && !frame()?.explicitIds && !cfg.assumeOrder)throw Error(orderRequired);
        return {cfg,indices:Array.from({length:size},(_,i)=>a+i*s)};
    }
    async function run(){
        if(task || disposed || !frame())return;
        if(settings)clear();
        let plan;
        try{plan=parameters();}catch(e){notify(text(e.message),true);return;}
        const job=task=new AbortController(),{signal}=job;
        stop();notify();busy(true);recheck?.abort();clearTimeout(refreshTimer);request++;
        const {indices,cfg}=plan;
        const snap=frame(),origin=current();
        try{
            let series,single;
            if(indices){
                const work=report=>runNetwork(signal,cfg,indices,read,(k,n,i)=>{
                    if(signal.aborted)return;
                    progress.value=k/n;report?.(Math.floor(k),n);
                    notify(tr('扫描 ','Scan ')+Math.min(n,Math.floor(k)+1)+' / '+n+' · '+tr('帧 ','Frame ')+(i+1));
                },getSegments);
                series=await (track?track(work):work());
            }else single=await inspectFrame(signal,cfg,snap,origin,null,f=>{progress.value=f;});
            signal.throwIfAborted();
            if(!indices && snap!==frame())throw Error('结构已变化，请重新分析。');
            if(indices && !original())throw Error('请先返回原始轨迹。');
            clear();settings=cfg;scan=series;detail=single;
            clock.value='auto';search.value='';dt.value=1;
            if(scan){
                rowsByIndex=new Map(scan.rows.map((r,k)=>[r.index,k]));
                cursor=rowsByIndex.get(current())??0;
                log.set(scan);refreshChart();
            }else bound=snap;
            setup.open=false;result.hidden=clearBtn.hidden=false;
            seriesArea.hidden=allDat.hidden=selectedDat.hidden=composition.hidden=!scan;
            notify();summary();
            if(scan)await jump(cursor,true);else present();
        }catch(e){
            if(!disposed && task===job){
                if(signal.aborted)notify(tr('分析已取消。','Analysis cancelled.'));
                else{
                    const info={index:e.failedIndex,message:e.message};
                    if(e.needsOrder){rowStart=info.index;setup.open=true;}
                    if(indices && e.splitRange){
                        // Keep the original sampling grid. Never change the
                        // range or restart a scan without an explicit click.
                        const k=indices.findIndex(i=>i>=info.index),min=Math.max(2,cfg.persistence);
                        if(k>=min)info.before=indices[k-1]+1;
                        if(k>=0 && indices.length-k>=min)info.after=indices[k]+1;
                    }
                    showFailure(info);
                }
            }
        }finally{if(task===job){task=null;if(!disposed){busy(false);update();}}}
    }
    function summary(){
        const warnings=[];
        if(scan){
            const limited=scan.rows.reduce((n,r)=>n+Number(r.limited),0);
            if(limited)warnings.push(tr('环搜索超限的帧数 ','Frames over the ring budget ')+limited);
            if(scan.excluded)warnings.push(tr('已从事件中排除多重镜像或自身连接 ','Ambiguous pairs excluded from events ')+scan.excluded);
            samples.textContent=scan.rows.length+tr(' 帧 · ',' frames · ')+scan.events.length+tr(' 次变化 · 持续 ',' changes · persistence ')+scan.persistence;
        }else if(detail){
            if(detail.rings.limited)warnings.push(tr('环搜索量过大，未报告环数。可减小环尺寸或截断。','Ring count unavailable. Reduce ring size or cutoff.'));
            samples.textContent=detail.clusters.length+tr(' 个连通组分',' connected components');
        }
        const screening=(scan||detail)?.screening;
        samples.dataset.netKernel=screening?.tested?'wasm':'js';
        if(screening?.tested)samples.textContent+=tr(' · Rust 初筛',' · Rust screening');
        if(settings && cutoff.value==='view' && JSON.stringify(cutoffs())!==JSON.stringify({uniform:settings.uniform,overrides:settings.overrides}))
            warnings.push(tr('显示截断已改变，本结果保留扫描时的设置。','Display cutoffs changed. Results retain the scan settings.'));
        alert.hidden=!warnings.length;alert.textContent=warnings.join(' · ');
    }
    function present(){
        if(!alive())return;
        resume.hidden=sites.disabled=bonds.disabled=false;
        inspection.set({data:detail,scan,frame:bound,k:cursor,axis});
    }
    async function inspect(k){
        const row=scan?.rows[k];
        if(!row || !original() || current()!==row.index || disposed)return;
        const snap=frame();
        if(snap===bound && detail?.row.index===row.index){cursor=k;chart.move(k);present();return;}
        recheck?.abort();clearTimeout(refreshTimer);
        const job=recheck=new AbortController();
        cursor=k;chart.move(k);
        detach(tr('正在读取本帧的网络…','Inspecting frame network…'));readAt=row.index;
        try{
            const next=await inspectFrame(job.signal,settings,snap,row.index,row.hash);
            if(job.signal.aborted || disposed || snap!==frame() || row!==scan?.rows[cursor])return;
            tableSave.reset();
            detail=next;bound=snap;present();
        }catch(e){if(!job.signal.aborted && !disposed)detach(text(e.message));}
        finally{if(recheck===job){recheck=null;readAt=-1;}}
    }
    async function jump(k,force=false){
        const row=scan?.rows[k];
        if(!row || disposed || task && !force)return;
        const gen=++request;
        stop();clearTimeout(refreshTimer);recheck?.abort();
        try{
            if(!original())throw Error('请先返回原始轨迹。');
            if(row.index!==current() || seeking){
                seeking=gen;
                const ok=await seek(row.index);
                if(seeking===gen)seeking=0;
                if(disposed || gen!==request)return;
                if(!ok || current()!==row.index)throw Error('未能定位该帧。');
            }
            if(disposed || gen!==request)return;
            await inspect(k);
        }catch(e){
            if(gen===seeking)seeking=0;
            if(!disposed && gen===request){chart.move(cursor);notify(text(e.message),true);}
        }
    }
    function update(){
        if(disposed)return;
        controls();
        if(!settings || task || seeking)return;
        if(alive()){inspection.pick();return;}
        if(!scan){
            if(bound && bound!==frame())clear(tr('当前结构已变化，请重新分析。','The structure changed. Analyze it again.'));
            return;
        }
        if(readAt!==-1 && current()===readAt && original())return;
        const k=original()?rowsByIndex.get(current()):undefined;
        if(focused===current() && attached===frame() && refreshTimer)return;
        clearTimeout(refreshTimer);recheck?.abort();
        const msg=k==null?tr('当前帧不在采样内，临时着色已暂停。','This frame was not sampled. Coloring paused.'):
            tr('切换采样帧…','Changing sample…');
        detach(msg);
        if(k!=null){
            cursor=k;chart.move(k);focused=current();attached=frame();
            refreshTimer=win.setTimeout(()=>{refreshTimer=null;void inspect(k);},85);
        }
    }

    function plotChannels(){
        const selected=channels.filter(c=>preferred.includes(c.id));
        return selected.length?selected:[channels[0]];
    }
    function fillPicks(){
        const q=search.value.toLowerCase().trim();
        const list=channels.filter(c=>(c.label+' '+c.id+' '+c.unit).toLowerCase().includes(q));
        const found=list.slice(0,120);
        selector.replaceChildren(...found.map(c=>{
            const check=tag('pick-'+c.id,input('checkbox',{checked:preferred.includes(c.id)}));
            const label=el('label','ne-pick'),sample=el('i');
            sample.style.background=c.color;
            label.dataset.rdtVerbatim='';
            label.append(check,sample,el('span','',c.label+(c.unit?' · '+c.unit:'')));
            check.onchange=()=>{
                if(!check.checked && preferred.length===1 || check.checked && preferred.length>=6){
                    check.checked=!check.checked;
                    selectInfo.textContent=tr('请选择 1 至 6 条曲线。','Select 1 to 6 series.');return;
                }
                preferred=check.checked?[...preferred,c.id]:preferred.filter(id=>id!==c.id);
                draw();
            };
            return label;
        }));
        selectInfo.textContent=preferred.length+' / 6'+(found.length<list.length?tr(' · 仅列出前 120 项，可继续搜索',' · Showing the first 120 matches. Refine your search.'):'');
    }
    function draw(){
        chosen=plotChannels().map(c=>seriesFor(scan,c));
        chart.set(axis,chosen,cursor);
        options(chartChannel,chosen.map(c=>[c.id,c.label+(c.unit?' · '+c.unit:'')]),chartChannel.value);
        selectInfo.textContent=chosen.length+' / 6';
    }
    function refreshChart(){
        if(!scan)return;
        const model=evolutionChannels(scan,link,{mode:clock.value,dt:dt.valueAsNumber},tr);
        axis=model.axis;channels=model.channels;
        const present=new Set(channels.map(c=>c.id));
        const existing=preferred?.filter(id=>present.has(id));
        const initial=link?['log-temperature','log-pressure','log-energy','log-conserved','log-total','bonds','molecules']:
            ['cp2kEnergy','bonds','molecules','netPct','rings'];
        preferred=existing?.length?existing:initial.filter(id=>present.has(id)).slice(0,link?5:4);
        if(link && !existing?.length)preferred=[...preferred.filter(c=>c!=='bonds' && c!=='molecules').slice(0,4),'bonds','molecules'];
        dtField.hidden=clock.value!=='manual';
        clockText.textContent=({
            file:tr('使用轨迹记录的时间。','Using reported trajectory time.'),
            log:tr('使用日志中逐步匹配的时间。','Using matched log times.'),
            relative:tr('相对所选 VASP 段的首步，按 POTIM 换算。','Elapsed from the selected VASP run start using POTIM.'),
            manualStep:tr('每个模拟步的 fs 数，从首个采样步算起。','fs per simulation step, relative to the first sample.'),
            manualFrame:tr('每个原始帧的 fs 数，已计入采样间隔。','fs per source frame, including the sampling stride.'),
            step:tr('按模拟步号绘图。只有完整可靠的时间才会自动换算。','Step number. Only a verified complete clock is used automatically.'),
            frame:tr('无可靠时间与步号，按原始帧号绘图。','No reliable time or step. Using source frame numbers.')
        })[axis.basis];
        draw();fillPicks();
    }
    function axisChange(){
        dtField.hidden=clock.value!=='manual';
        try{refreshChart();present();notify();}
        catch(e){
            clock.value='auto';dtField.hidden=true;refreshChart();present();notify(text(e.message),true);
        }
    }
    function plot(){
        const c=chosen.find(c=>c.id===chartChannel.value);
        if(!scan || !c)return;
        showFigureStudio(doc,{kind:'evolution',title:c.label,xLabel:axisTitle(axis,tr),yLabel:c.label+(c.unit?' ('+c.unit+')':''),
            curves:[{label:c.label,x:axis.x,y:c.y,xUnit:declaredUnit(axis.unit),unit:declaredUnit(c.unit),
                color:c.color,gaps:c.gaps}]},saveChart);
    }
    function study(){
        if(!scan)return;
        const id=chosen.find(c=>c.id===chartChannel.value)?.id??chosen[0]?.id??channels[0]?.id;
        const frames=Float64Array.from(scan.rows,r=>r.frame),steps=Float64Array.from(scan.rows,r=>r.step??NaN);
        const mappedSteps=link?.manual?link.keys:undefined;
        mdDialog=showMdStudy(doc,{source:tr('结构演化','Structure evolution')+
            (link?' · '+link.name+' · '+tr('段 ','run ')+link.segment:''),
            axis,channels,initial:id,read:key=>({...seriesFor(scan,channels.find(c=>c.id===key)),frames,steps,mappedSteps}),
            save,saveChart,locate:jump,describe:k=>tr('帧 ','Frame ')+scan.rows[k].frame+
                (axis.unit==='frame'?'':' · '+axisValue(axis.x,k,8)+' '+axis.unit)});
    }
    async function write(kind,pair,type){
        if(disposed || !save || !settings)return;
        return tableSave.write(()=>{
            const table=kind==='sites'||kind==='bonds';
            if(table && !alive())throw Error('该帧已变化，已暂停着色。请重新扫描。');
            let data;
            if(table)data=networkDat(detail,bound,kind);
            else if(kind==='events'||kind==='lifetimes')data=contactDat(scan,axis,link,pair,kind==='events',type);
            else if(kind==='species')data=populationsDat(scan,axis,link);
            else data=evolutionDat(scan,axis,link,kind==='selected'?plotChannels():
                channels.filter(c=>!c.id.startsWith('species_') && !c.id.startsWith('pair_')));
            return save('network-'+kind,data);
        });
    }
    function invalidate(){
        rowStart=rangeKey=undefined;stable.checked=false;
        if(task){task.abort();task=null;busy(false);}
        clear(tr('数据来源或单位已改变，请重新分析。','Source or units changed. Analyze again.'));
    }
    function language(){
        if(disposed)return;
        tableSave.refresh();
        if(samples.hasAttribute('aria-describedby'))help.hide();
        if(failure)showFailure(failure);
        controls();if(!settings)return;
        log.language?.();
        if(scan)refreshChart();
        summary();present();
    }
    function configure(){
        if(settings)clear();else notify();
        controls();
    }
    last.addEventListener('input',()=>{userLast=true;});
    for(const c of [mode,boundary,cutoff,maximum,first,last,stride,persistence,stable,distance])
        c.addEventListener(c.type==='number'?'input':'change',configure);
    search.oninput=fillPicks;
    clock.onchange=dt.onchange=axisChange;
    win.addEventListener('rdt-language-change',language);
    clearBtn.hidden=result.hidden=resume.hidden=progress.hidden=cancel.hidden=true;
    notify();controls();
    panel.networkTrajectory=()=>{
        if(trajectory && !settings && !task){mode.value='scan';controls();setup.open=true;}
    };
    return {panel,badge,update,invalidate,
        pick:()=>{if(alive())inspection.pick();},
        changed:()=>{if(settings)summary();},
        pause:()=>{if(activeMap?.color)inspection.off();},
        visual:(display,shown)=>alive()?activeMap?.drawing(display,shown):undefined,
        dispose(){disposed=true;task?.abort();clearTimeout(refreshTimer);recheck?.abort();scan=undefined;
            mdDialog?.close();log.dispose();chart.dispose();win.removeEventListener('rdt-language-change',language);}
    };
}
