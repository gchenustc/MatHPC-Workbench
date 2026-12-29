import {researchUI,prettyNumber} from './research-ui.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {candidates,localSiteTable,localSeriesTable} from './local-environment.mjs';
import {runEnvironment} from './local-environment-runner.mjs';
import {environmentChart,propertyInfo,propertyMap,palette} from './local-environment-view.mjs';
import {showFigureStudio} from './figure-studio.mjs';

export function mountEnvironment({doc,el,field,button,input,choices,help,frame,original,current,trajectory,available,read,
    seek,stop,selected,selectMany,redraw,claim,save,saveChart,getSegments}){
    const {tr,text,win}=researchUI(doc);
    const id=(k,n)=>{n.dataset.local=k;return n;};
    const group=(cls,...items)=>{const box=el('div',cls);box.append(...items);return box;};
    const row=(...items)=>group('swb-toolbar',...items);
    const caption=label=>el('p','swb-hint',label);
    const control=(k,list)=>id(k,choices(list));
    const action=(k,label,fn,cls)=>id(k,button(label,fn,cls));
    const num=(k,v,attrs={})=>id(k,input('number',{min:1,step:1,value:String(v),...attrs}));
    const panel=el('details','swb-environment');
    const title=el('summary','','局部晶型与应变');
    help.add(title,'Q₄、Q₆ 描述键取向有序度，统计截断内的所有近邻。CNA 不区分元素，不匹配常见模板的结构会归为未识别。');
    const mode=control('mode',[['single','当前结构'],...(trajectory?[['pair','参考帧与当前帧'],['scan','扫描轨迹']]:[])]);
    const boundary=control('boundary',[['frame','沿用结构边界'],['periodic','三轴周期'],['open','无周期']]);
    const cutoff=num('cutoff','',{min:0,step:'any',placeholder:'CNA'});
    const radius=num('radius','',{min:0,step:'any',placeholder:'CNA'});
    const reference=num('reference',1),first=num('first',1),last=num('last',Math.max(1,available())),stride=num('stride',1);
    const positions=control('positions',[['auto','优先文件解缠坐标'],['mic','相对晶胞变形取最近像'],['file','只用文件解缠坐标']]);
    const confirm=id('order',input('checkbox'));
    const modeRow=row(field('分析方式',mode),field('周期边界',boundary));
    modeRow.firstChild.hidden=!trajectory;
    const scope=id('scope',caption(''));
    const waiting=id('caution',caption('局部标签随截断和热振动改变。请结合 RDF、温度和能量核实相变。'));
    const typeHelp='CNA 按截断距离匹配 FCC、HCP、BCC、ICO。用 RDF 谷底选取壳层。FCC 和 HCP 包含 12 个近邻，BCC 包含前两层 14 个近邻。';
    const limitHelp='应变使用参考帧中的邻居，至少需要三个不共面的相对向量。留空时沿用 CNA 截断。';
    const cutoffLabel=field('CNA 截断',cutoff,typeHelp);
    const radiusLabel=field('应变截断',radius,limitHelp);
    const cutoffs=row(cutoffLabel,radiusLabel);
    const order=field('已确认各帧原子顺序一致',confirm,'没有显式原子 ID 时按行号匹配。若原子排序发生变化，结果不可信。');
    const comparison=group('le-comparison',row(field('参考帧',reference),field('位置匹配',positions,'最近像假设扣除晶胞形变后的相对位移没有跨过最近像边界。长时间扩散请使用文件解缠坐标或缩短比较间隔。')),order);
    const interval=row(field('起始帧',first),field('结束帧',last),field('间隔',stride));
    const setup=group('le-input',modeRow,scope,cutoffs,comparison,interval);
    const start=action('run','开始分析',()=>void run(),'swb-primary');
    const cancel=action('cancel','取消分析',()=>task?.abort());
    const status=id('status',el('p','swb-hint'));status.setAttribute('role','status');
    const progress=id('progress',el('progress'));progress.max=1;progress.hidden=cancel.hidden=true;
    const result=id('result',el('div','le-result'));result.hidden=true;
    const heading=id('heading',el('p','le-heading'));
    help.add(heading,()=>{
        const m=detail?.screening;
        if(!m?.tested && !m?.sites && !m?.fits)return tr('本帧使用常规算法，未使用 Rust 加速。',
            'This frame used the standard algorithms without Rust acceleration.');
        const neighbors=m.tested?tr('本帧 Rust 初筛 ','Rust screened ')+m.tested+' / '+m.total+
            tr(' 对候选近邻。',' candidate pairs in this frame.'):
            tr('本帧逐对查找近邻。','Neighbors were checked pair by pair in this frame.');
        const order=tr(' Rust 计算晶型与取向的位点为 ',' Rust evaluated local order at ')+
            (m.sites??0)+' / '+detail.stats.atoms+tr('。',' sites.');
        if(!config.compare)return neighbors+order;
        const fits=detail.stats.valid
            ? tr(' Rust 应变拟合 ',' Rust strain fits ')+(m.fits??0)+' / '+detail.stats.valid+
                tr('，分母为有效拟合数。',' out of all valid fits.')
            : tr(' 本帧无有效应变拟合。',' No valid strain fits in this frame.');
        return neighbors+order+fits;
    });
    const stats=id('stats',el('div','le-stats'));
    const warn=id('warning',caption(''));
    const colour=control('color',[]);
    const paint=id('paint',input('checkbox',{checked:true}));
    const legend=id('legend',el('div','le-legend'));
    const mapNote=id('match',caption(''));
    const restore=action('restore','定位结果帧',()=>void showFrame(detail.stats.frame-1));
    const selectedText=id('picked',caption(''));
    const saveSites=action('sites','导出逐原子 DAT',()=>write('sites'));
    const dismiss=action('clear','清除分析结果',()=>clear());
    const plot=control('curve',[['type','局部晶型占比'],['change','环境变化比例'],['order','平均键取向序参量'],
        ['shear','剪切应变'],['d2','D²min'],['volume','局部体积变化率'],['cn','平均近邻数']]);
    const threshold=num('threshold',10,{min:0,step:'any',max:100});
    const sample=control('sample',[]);
    const jumps=id('jumps',caption(''));
    help.add(jumps,()=>tr('仅比较同一运行段内的相邻采样。步号或时间未递增时另起一段。各段仍与选定的参考帧比较。',
        'Adjacent samples are compared within one run. A repeated or decreasing step or time starts a new run. The selected reference applies to all runs.'));
    const scanBox=id('series',group('le-series',el('h4','','轨迹汇总'),
        row(field('曲线',plot),action('plot','绘制曲线',drawPlot),action('series-dat','导出汇总 DAT',()=>write('series'))),
        field('环境变化阈值 (%)',threshold,'相邻采样帧之间，局部晶型标签改变的原子比例。包含从未识别变成已匹配和失去匹配的情况。'),
        jumps,waiting,row(field('采样帧',sample),action('seek','定位并着色',()=>void showFrame(Number(sample.value))))));
    help.add(scanBox.firstElementChild,'热振动、表面和截断值都可能改变匹配结果。请结合 RDF、能量与温度核实相变。');
    result.append(heading,stats,warn,row(field('显示属性',colour,'剪切应变反映局部形状变化。平均正应变为 tr(E)/3，体积变化率为 det(F)−1。D²min 是仿射拟合后邻居残差的平方和，随近邻数变化。'),field('临时着色',paint)),legend,mapNote,restore,
        selectedText,row(saveSites,dismiss),scanBox);
    const exportNote=el('p','swb-hint');
    const tableSave=tableSaveFeedback({tr,text},exportNote);
    result.append(exportNote);
    panel.append(title,setup,row(start,cancel),progress,status,result);
    const badge=group('le-badge',el('span'),action('off','关闭着色',()=>{paint.checked=false;updateMap();}));
    badge.hidden=true;
    const sourceChanged=Symbol('source changed');
    let task,disposed=false,detail,series,config,bound,map,lastSet=false;
    const unit=()=>frame()?.units==='angstrom'?'Å':frame()?.sourceUnits||tr('原始单位','native');
    const notify=(message='',error=false)=>{
        status.textContent=message;status.hidden=!message;status.classList.toggle('le-error',error);
    };
    const active=()=>!!bound && bound===frame();
    const asText=n=>prettyNumber(n,5);
    function update(){
        const f=frame(),compare=mode.value!=='single',scan=mode.value==='scan';
        const useSource=compare&&!original(),count=available();
        if(!lastSet)last.value=String(Math.max(1,count));
        for(const c of [first,last,reference])c.max=Math.max(1,count);
        comparison.hidden=radiusLabel.hidden=!compare;interval.hidden=!scan;
        order.hidden=!!f?.explicitIds;
        start.disabled=!!task || !f || useSource;
        scope.textContent=useSource?tr('请先返回原始轨迹。','Return to the original trajectory first.'):
            (compare?tr('原始轨迹 · 已读 ','Original trajectory · Indexed ')+count:tr('当前画面对应的结构','Current structure'))+
            tr(' · 距离单位 ',' · Distance in ')+unit();
        if(detail)syncMap();
    }
    function clear(message=''){
        tableSave.reset();
        detail=bound=series=config=map=undefined;
        if(heading.hasAttribute('aria-describedby')||jumps.hasAttribute('aria-describedby'))help.hide();
        heading.textContent='';
        delete heading.dataset.localKernel;
        badge.hidden=result.hidden=true;
        legend.replaceChildren();sample.replaceChildren();
        notify(message);
        if(!disposed)redraw();
    }
    function busy(on){
        setup.inert=result.inert=on;cancel.hidden=progress.hidden=!on;
        progress.value=0;update();
    }
    function setupJob(){
        const scan=mode.value==='scan',compare=mode.value!=='single',focus=current();
        if(compare && !original())throw Error('请先返回原始轨迹。');
        if(compare && !frame().explicitIds && !confirm.checked)
            throw Error('没有可匹配的显式原子 ID。若原子数和顺序始终一致，请勾选确认。');
        if(!(cutoff.valueAsNumber>0) || compare && radius.value!=='' && !(radius.valueAsNumber>0))
            throw Error('近邻截断距离必须大于零。');
        const ref=compare?reference.valueAsNumber:focus;
        const lo=scan?first.valueAsNumber-1:focus,hi=scan?last.valueAsNumber-1:focus,step=scan?stride.valueAsNumber:1;
        if(![lo,hi,step,ref].every(Number.isSafeInteger) || step<1 || lo<0 || hi>=available() || hi<lo ||
            compare && (ref<1 || ref>available()) || scan && hi-lo<step)throw Error('帧范围或间隔无效。');
        const indices=Array.from({length:Math.floor((hi-lo)/step)+1},(_,i)=>lo+i*step);
        const settings={compare,cutoff:cutoff.valueAsNumber,strainCutoff:compare && radius.value!==''?radius.valueAsNumber:cutoff.valueAsNumber,
            reference:compare?ref-1:focus,mode:positions.value,boundary:boundary.value,assumeOrder:!frame().explicitIds && confirm.checked};
        return {settings,indices,index:indices.includes(focus)?focus:indices.at(-1)};
    }
    async function run(target){
        if(task || disposed)return;
        tableSave.reset();
        const job=task=new AbortController();
        const {signal}=job;
        busy(true);notify();stop();
        try{
            const snap=frame(),focus=current();
            if(target!=null && config.compare && !original())throw Error('请先返回原始轨迹。');
            const revisit=target!=null;
            const {indices,settings,index}=revisit?{indices:[target],settings:config,index:target}:setupJob();
            const result=await runEnvironment(settings,{
                indices,detail:index,signal,getSegments,read:i=>i===focus?snap:read(i),
                progress:(i,f,n)=>{
                    progress.value=(i+1+f)/(n+1);
                    notify(i<0?tr('建立参考近邻表…','Building reference neighbors…'):
                        tr('正在分析第 ','Sample ')+(i+1)+' / '+n+tr(' · 帧 ',' · Frame ')+(indices[i]+1));
                }
            });
            signal.throwIfAborted();
            if(!settings.compare && frame()!==snap)throw Error('结构已变化，请重新分析。');
            config=result.config;detail=result.result;
            if(!revisit){series=result.rows;sample.replaceChildren();}
            bound=frame()===snap && current()===index?snap:undefined;
            if(!revisit)paint.checked=true;
            notify();report(revisit);
        }catch(error){
            if(disposed)return;
            if(signal.reason===sourceChanged)return;
            if(signal.aborted)notify(tr('分析已取消。','Analysis canceled.'));
            else notify((Number.isInteger(error.failedIndex)?tr('帧 ','Frame ')+(error.failedIndex+1)+' · ':'')+text(error.message),true);
        }finally{
            if(task===job){task=null;if(!disposed)busy(false);}
        }
    }
    async function showFrame(index){
        if(task || !detail)return;
        const expected=detail;
        try{
            if(!original())throw Error('请先返回原始轨迹。');
            stop();
            if(current()!==index && !await seek(index))throw Error('未能定位该帧。');
            if(disposed || expected!==detail || current()!==index)return;
            await run(index);
        }catch(error){notify(text(error.message),true);}
    }
    function syncMap(){
        const same=active();
        const local=!!detail && !!map && paint.checked && same;
        badge.hidden=!local;
        if(local)badge.firstChild.textContent=tr('临时着色 · ','Overlay · ')+propertyInfo(tr,detail.unit)[colour.value];
        restore.hidden=same || !config.compare || !original();
        mapNote.hidden=same;
        if(!same)mapNote.textContent=config.compare?tr('当前画面不对应结果帧，暂停着色。','Overlay paused outside the result frame.'):
            tr('当前结构已变化。重新分析后可着色。','Structure changed. Analyze again to update colors.');
        for(const b of legend.querySelectorAll('button'))b.disabled=!same;
        const i=selected();
        selectedText.hidden=!same || !map || i<0 || !detail.sites[i];
        if(!selectedText.hidden)selectedText.textContent='#'+(i+1)+' · '+detail.sites[i].element+' · '+
            propertyInfo(tr,detail.unit)[colour.value]+'  '+map.value(i);
    }
    function updateMap(){
        if(!detail)return;
        const key=colour.value;
        map=propertyMap(detail.fields,key,tr);legend.replaceChildren();
        if(map?.items){
            for(const {label,count,color,value} of map.items){
                const item=action('category',label+' · '+count,()=>{
                    if(!active())return;
                    const indices=[];
                    detail.fields[key].forEach((v,i)=>{if(v===value)indices.push(i);});
                    selectMany(indices);
                });
                item.title=tr('在画布和原子表中选择这组原子','Select this group in the scene and atom table');
                item.style.setProperty('--le-chip',color);legend.append(item);
            }
        }else if(map){
            if(Number.isFinite(map.low)){
                const colorBar=el('div','le-ramp');
                colorBar.style.background=map.constant?map.color(null,detail.fields[key].findIndex(Number.isFinite)):
                    'linear-gradient(to right,'+palette.join(',')+')';
                legend.append(group('le-scale',el('span','',asText(map.low)),colorBar,el('span','',asText(map.high))));
            }
            if(map.invalid)legend.append(caption(tr('灰色 · 无有效值 ','Gray · Unavailable ')+map.invalid));
        }
        if(paint.checked && active())claim?.();
        syncMap();redraw();
    }
    function fillSamples(){
        if(!detail || series.length<2)return;
        const pct=threshold.valueAsNumber;
        const valid=threshold.validity.valid && Number.isFinite(pct);
        const frames=valid?candidates(series,pct):[];
        const ids=new Set(frames);
        const runs=series.at(-1).segment??1,comparisons=series.length-runs;
        const summary=comparisons?tr('候选变化帧 ','Candidate changes ')+frames.length+' / '+comparisons:
            tr('段内没有相邻采样','No adjacent samples within a run');
        jumps.textContent=valid?summary+(runs>1?' · '+runs+tr(' 段，已断开',' runs, separated'):''):
            tr('请填写 0 到 100 之间的比例。','Enter a percentage from 0 to 100.');
        const old=sample.value===''?undefined:Number(sample.value);
        sample.replaceChildren();
        const limit=1500;
        let rows=series;
        if(rows.length>limit){
            const span=Math.ceil(rows.length/800);
            const top=new Set(frames.slice().sort((a,b)=>b.transitionPct-a.transitionPct).slice(0,600));
            rows=rows.filter((r,i)=>i%span===0 || top.has(r) || r===series.at(-1) || r.frame===detail.stats.frame);
            jumps.textContent+=tr(' 列表仅展示部分采样和变化最大的候选，完整结果请导出。',' Showing a subset and the largest changes. Export for all samples.');
        }
        const firstChange=frames.find(r=>rows.includes(r));
        for(const r of rows){
            const prefix=runs>1?tr('段 ','Run ')+(r.segment??1)+' · ':'';
            const value=Number.isFinite(r.transitionPct)?asText(r.transitionPct)+'%':runs>1?tr('段首','Start'):'—';
            sample.append(new win.Option((ids.has(r)?'◆ ':'')+prefix+tr('帧 ','Frame ')+r.frame+' · '+value,String(r.frame-1)));
        }
        sample.value=String(rows.some(r=>r.frame===old+1)?old:(firstChange??detail.stats).frame-1);
    }
    function report(preserve){
        const {stats:s,unit:u,fields}=detail;
        if(heading.hasAttribute('aria-describedby')||jumps.hasAttribute('aria-describedby'))help.hide();
        result.hidden=false;
        heading.textContent=tr('帧 ','Frame ')+s.frame+(config.compare?tr(' · 参考帧 ',' · Reference ')+(config.reference+1):'')+
            ' · '+detail.axes.map(a=>a?'P':'F').join('')+' · CNA '+config.cutoff+' '+u;
        const accelerated=detail.screening?.sites || detail.screening?.tested || detail.screening?.fits;
        heading.dataset.localKernel=accelerated?'wasm':'js';
        if(accelerated)heading.textContent+=tr(' · Rust 加速',' · Rust accelerated');
        const values=[[tr('匹配模板','Matched'),(s.atoms-s.other)+' / '+s.atoms],[tr('平均近邻','Mean neighbors'),asText(s.cn)],
            ['Q₄',asText(s.q4)],['Q₆',asText(s.q6)]];
        const warnings=[];
        if(s.other)warnings.push(tr('未识别 ','Unclassified ')+s.other+tr(' 个。请核对近邻层数和结构类型。',' sites. Check neighbor shells and structure type.'));
        if(config.compare){
            values.push([tr('标签变化','Labels changed'),asText(s.changePct)+'%'],[tr('有效拟合','Valid fits'),s.valid+' / '+s.atoms],
                [tr('平均剪切','Mean shear'),asText(s.shear)],['D²min ('+u+'²)',asText(s.d2)]);
            if(s.valid<s.atoms)warnings.push(tr('拟合失败的原子不计入应变平均。请核对截断距离及三维近邻。','Failed fits are excluded from strain averages. Check the cutoff and 3D neighborhood.'));
            if(s.mode==='mic')warnings.push(tr('使用相对晶胞形变的最近像。扩散较大时请使用解缠坐标。','Nearest images follow cell deformation. Use unwrapped coordinates for large displacements.'));
        }
        stats.replaceChildren(...values.map(([k,v])=>group('le-stat',el('span','',k),el('strong','',v))));
        warn.hidden=!warnings.length;warn.textContent=warnings.join(' ');
        const selectedKey=preserve&&colour.value;
        colour.replaceChildren(...Object.entries(propertyInfo(tr,u)).filter(([k])=>fields[k])
            .map(([k,name])=>new win.Option(name,k)));
        if(selectedKey && fields[selectedKey])colour.value=selectedKey;
        scanBox.hidden=series.length<2;
        fillSamples();updateMap();
    }
    function drawPlot(){
        const chart=environmentChart(series,plot.value,detail.unit,tr);
        if(!chart.curves.some(c=>c.y.some(Number.isFinite)))return notify(tr('没有可绘制的有效数值。','No valid data to plot.'),true);
        showFigureStudio(doc,chart,saveChart);
    }
    async function write(kind){
        if(disposed || !detail || !save)return;
        return tableSave.write(()=>{
            const data=kind==='sites'?localSiteTable(config,detail):localSeriesTable(config,detail,series);
            return save('local-'+(kind==='sites'?'sites-'+detail.stats.frame:'series'),data);
        });
    }
    function updateLanguage(){
        tableSave.refresh();
        if(detail)report(true);
        update();
    }
    function invalidate(){
        task?.abort(sourceChanged);
        if(detail || task)clear(tr('数据源已变化，请重新分析。','Source changed. Analyze again.'));
        confirm.checked=false;
    }
    win.addEventListener('rdt-language-change',updateLanguage);
    const change=event=>{
        if(event.target===last)lastSet=true;
        if(detail)clear();
        update();
    };
    setup.addEventListener('input',change);
    setup.addEventListener('change',change);
    colour.onchange=paint.onchange=updateMap;
    threshold.onchange=fillSamples;
    notify();
    return {panel,badge,update,invalidate,
        visual:()=>paint.checked && active()?map?.color:undefined,
        pause:()=>{if(detail && paint.checked){paint.checked=false;syncMap();}},
        pick:()=>{if(detail)syncMap();},
        dispose(){disposed=true;tableSave.reset();task?.abort();win.removeEventListener('rdt-language-change',updateLanguage);}
    };
}
