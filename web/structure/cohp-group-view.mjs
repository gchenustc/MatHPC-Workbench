import {groupedBonds,groupOrder,groupDat,scaledAreas} from './cohp-group.mjs';
import {bondLabel} from './cohp-data.mjs';
import {dataTable,fmt,infoFold} from './spectra-ui.mjs';
import {setNote} from './research-ui.mjs';
import {comparisonPanel} from './cohp-compare-view.mjs';
import {binsPanel} from './cohp-bins-view.mjs';
import {maskName} from './cohp-compare.mjs';
import {energyInterval,setupEnergyReset} from './spectral-window.mjs';

// The analysis always uses the whole filter, independent of pagination,
// reference pins and the 3D preview limit.
export function bondGroupPanel(ctx,{data,items,translated,labelType,energyReference,selectBond,reapply,stale}){
    const {ui,tools,signal,status,errorOf}=ctx;
    const {el,btn,row,field,select,input,tr,ref}=ui;
    const card=ref(el('section','rs-card sp-chart'),'co-collection');
    const head=el('div','sp-co-source');
    const form=el('div','sp-co-options');
    const unit=select('co-unit',[
        ...(translated?[['unique',tr('每根周期键一次','Unique periodic bonds')]]:[]),
        ['records',tr('每条文件记录一次','Each record once')]]);
    const operation=select('co-reduce',[['sum',tr('求和','Sum')],['mean',tr('平均','Mean')]]);
    const channel=select('co-channel',[['sum',tr('合计','Sum')],['up','↑'],['down','↓']]);
    const spin=field(tr('自旋','Spin'),channel);spin.hidden=data.spins===1;
    const plotType=select('co-display',[['minus','−'+labelType],['raw',labelType],['integral','ICOHP(E)']]);
    const low=input('number','co-start',{step:'any',value:data.x[0]});
    const reference=btn('','co-ef',()=>{low.value=data.x[0];high.value=end;reapply();},'plain');
    const {end,hint}=setupEnergyReset(reference,data.x[0],data.x.at(-1),tr);
    const high=input('number','co-end',{step:'any',value:end??''});
    const go=btn(tr('更新筛选与能窗','Apply and integrate'),'co-run',()=>{settings.open=false;reapply();},'primary');
    const energy=row(field(tr('下限 (eV)','From (eV)'),low),field(tr('上限 (eV)','To (eV)'),high),reference,go);
    energy.classList.add('sp-window');
    if(hint)energy.append(el('span','rs-sub',hint));
    form.append(field(tr('计数方式','Count by'),unit),spin);
    const report=ref(el('p','sp-readout'),'co-stat'),summary=el('div','sp-group-summary');
    const guide=infoFold(ui,tr('计数、符号与抵消','Counts, signs and cancellation'),
        tr('只统计筛选内的总键曲线，覆盖全部分页。按周期键统计时，(i, j, T) 与 (j, i, −T) 计一次，核对两个方向各自的曲线与积分。同一对原子的其他平移仍单列。','Uses total curves across every matching page. Periodic counting treats (i, j, T) and (j, i, −T) as one after comparing every spin curve and integral. Other translations remain distinct.'),
        tr('先合并再积分时，同一能量的相反贡献会抵消。逐键统计则对每根键先分正负，最后相加。选择自旋合计时，每根键先合并自旋。按记录统计不会乘旧版重数。','Combining spectra first allows opposite signs to cancel at the same energy. The second row splits each bond before combining. Spin sum combines spins on each bond first. Record counting ignores legacy multiplicities.'),
        tr('原始 COHP 的负面积代表成键，正面积代表反键。反键占比为正面积除以正负面积绝对值之和，分母为零或合并后仅剩数值舍入误差时留空。图中积分曲线使用原始累计值，表格只对所选能窗内的数据线性插值积分。','Negative raw COHP contributes to bonding, positive to antibonding. The antibonding fraction uses positive area over absolute area and is undefined at zero or cancellation to roundoff. The plot uses supplied cumulative integrals. Tables integrate linearly within the window only.'));
    const chart=ctx.plot('co-group-plot');
    const rankBox=ref(el('div','sp-table'),'co-ranking');
    const order=select('co-rank-sort',[['net',tr('净值最负','Lowest net')],['negative',tr('成键最多','Most bonding')],
        ['positive',tr('反键最多','Most antibonding')],['share',tr('反键占比最高','Highest antibonding %')],['label',tr('键编号','Bond ID')]]);
    const pageLabel=el('strong'),count=12;
    const back=btn('‹','co-rank-prev',()=>{page--;rank();},'plain');
    const next=btn('›','co-rank-next',()=>{page++;rank();},'plain');
    back.setAttribute('aria-label',tr('上一页','Previous page'));next.setAttribute('aria-label',tr('下一页','Next page'));
    const buttons=row(pageLabel,field(tr('逐键排名','Rank individual bonds'),order),back,next);buttons.classList.add('sp-pages');
    const content=el('div','sp-co-results');
    const settings=ref(el('details','sp-settings'),'co-settings');
    const ab=comparisonPanel(ctx,{data,items,translated,invalidate,refreshDraft,draw,reapply,selectBond});
    const bins=binsPanel(ctx,{selectBond,publish,data,labelType});
    const detailsTitle=el('summary');
    settings.append(detailsTitle,head,ab.box,form,energy);
    const scope=el('nav','sp-tabs');
    scope.setAttribute('aria-label',tr('批量结果','Group result'));
    const spectrum=btn(tr('能量曲线','Spectrum'),'co-spectra',()=>switchView('spectrum'),'plain');
    const list=btn(tr('逐键排名','Ranking'),'co-ranks',()=>switchView('ranking'),'plain');
    const intervals=btn(tr('分段统计','Binned statistics'),'co-bins',()=>switchView('bins'),'plain');
    const plotted=field(tr('显示','Plot'),plotType);
    scope.append(spectrum,list,intervals);
    const aggregation=field(tr('组内处理','Aggregation'),operation);
    const control=row(scope,aggregation,plotted);
    control.classList.add('sp-co-controls');
    let compare=false,view='spectrum';
    function switchView(key){
        view=key;
        spectrum.setAttribute('aria-pressed',String(key==='spectrum'));
        list.setAttribute('aria-pressed',String(key==='ranking'));
        intervals.setAttribute('aria-pressed',String(key==='bins'));
        rankBox.hidden=buttons.hidden=key!=='ranking';
        chart.box.hidden=plotted.hidden=key!=='spectrum';
        summary.hidden=aggregation.hidden=key==='bins';
        ab.settings.hidden=!compare||key==='bins';
        ab.note.hidden=!compare;
        if(compare&&model){
            report.textContent=key==='bins'?ab.windowLabel(group)+'  ·  '+tr('逐键积分','Per-bond integration')+spinLabel():model.note;
        }
        ab.settings.firstChild.hidden=key!=='spectrum';
        bins.open(key==='bins',group,byId,compare?ab.plan:null);
        if(key==='spectrum')chart.redraw();
        publish();
    }
    content.append(ab.legend,control,ab.settings,summary,ab.note,chart.box,buttons,rankBox,bins.box,guide);
    card.append(settings,report,content);
    if(!translated)settings.insertBefore(el('p','sp-caution',tr('没有平移向量，仅按记录统计，不合并反向记录或展开旧表重数。','No translations. Count records without deduplication or expanding legacy multiplicities.')),form);
    let group,rows,byId,source,ordered=[],page=0,chosen,model,dirty=false,byRecord;
    const pct=x=>x==null?'—':fmt(x)+'%';
    function rank(){
        if(!group)return;
        const table=el('table'),line=el('tr'),body=el('tbody'),header=el('thead');
        for(const s of ['#',tr('键与平移','Bond and shift'),tr('成键 (eV)','Bonding (eV)'),tr('反键 (eV)','Antibonding (eV)'),
                tr('净值 (eV)','Net (eV)'),tr('反键占比','Anti %')])line.append(el('th','',s));
        header.append(line);table.append(header,body);
        const end=Math.min(ordered.length,(page+1)*count);
        for(let i=page*count;i<end;i++){
            const r=ordered[i],bond=byId.get(r.id),item=el('tr');
            const link=btn((r.mask?maskName(r.mask)+' · ':'')+bondLabel(bond),'co-rank-'+r.id,()=>selectBond(bond),'plain');
            const selected=r.ids.includes(chosen.id);
            link.setAttribute('aria-pressed',String(selected));
            link.title=r.ids.length>1?tr('合并记录 ','Merged IDs ')+r.ids.join(', '):bondLabel(bond);
            const first=el('td');first.append(link);
            item.classList.toggle('is-picked',selected);
            item.onclick=e=>{if(!e.target.closest('button'))selectBond(bond);};
            item.append(el('td','',i+1),first,...[r.negative,r.positive,r.net].map(x=>el('td','',fmt(x))),el('td','',pct(r.anti)));
            body.append(item);
        }
        rankBox.replaceChildren(table);
        pageLabel.textContent=tr('单键 ','Per bond ')+(page*count+1)+'–'+end+' / '+ordered.length;
        back.disabled=!page;next.disabled=end===ordered.length;
        back.hidden=next.hidden=ordered.length<=count;
    }
    function publish(){
        if(!group||!source)return;
        const mean=operation.value==='mean';
        const exports=compare?ab.exports(group,source.notes,mean):[['ranking',tr('能窗逐键排名','Window ranking')],['summary',tr('能窗分组统计','Window summary')],['spectra',tr('整组曲线','Group curves')]]
            .map(([type,label])=>({filename:'cohp-batch-'+type,label,make:()=>groupDat(type,group,data,rows,source.notes,mean,order.value)}));
        const files=view==='bins'?bins.datasets(source.notes):[...exports,...(compare?[]:source.exports)];
        const active=view==='bins'?bins.model:model;
        tools(files,active?()=>active:undefined);
    }
    function spinLabel(){return data.spins===2?' · '+(channel.value==='sum'?'↑+↓':channel.selectedOptions[0].textContent):'';}
    function draw(){
        if(!group)return;
        const mean=operation.value==='mean',divisor=mean?group.size:1;
        if(!compare){
            const labels=[tr('合并曲线后积分','Combine first'),tr('逐键积分后汇总','Split first')];
            const stats=[group.total,group.independent].map((v,i)=>{
                const r=scaledAreas(v,divisor);
                return [labels[i],fmt(r.negative),fmt(r.positive),fmt(r.net),pct(r.anti==null?null:100-r.anti),pct(r.anti)];
            });
            const mode=operation.selectedOptions[0].textContent;
            summary.replaceChildren(dataTable(ui,'co-areas',[mode+' (eV)',tr('成键','Bonding'),tr('反键','Antibonding'),tr('净值','Net'),tr('成键占比','Bond %'),tr('反键占比','Anti %')],stats));
            report.textContent=tr('匹配记录 ','Matched records ')+group.records+'  ·  '+
                (group.count==='unique'?tr('独立周期键 ','Unique periodic bonds '):tr('按记录 ','Per record '))+group.size+
                '    ·    E − EF   '+energyInterval(group.low,group.high);
        }
        report.className='sp-readout';
        const value=plotType.value,scale=(value==='minus'?-1:1)/divisor;
        const channelName=spinLabel();
        const label=operation.selectedOptions[0].textContent+' · '+group.size+(group.count==='unique'?tr(' 根键',' bonds'):tr(' 条记录',' records'))+channelName;
        const curves=compare?ab.display(group,mean,value,summary,report):[
            {label,x:data.x,y:Float64Array.from(value==='integral'?group.integral:group.raw,v=>v*scale)}];
        if(compare)report.textContent+=channelName;
        const vlines=[...new Set([0,group.low,group.high])].map(value=>({value}));
        model={title:(compare?'A / B · '+operation.selectedOptions[0].textContent+channelName:label)+' · '+plotType.selectedOptions[0].textContent,note:report.textContent,
            xLabel:'E − EF (eV)',yLabel:plotType.selectedOptions[0].textContent+(value==='integral'?' (eV)':''),
            vlines,hlines:[{value:0}],shade:[{a:group.low,b:group.high}],
            curves:curves.map(c=>({...c,xUnit:'eV',unit:value==='integral'?'eV':'',energyReference})),
            hint:tr('阴影为积分能窗。点击排名可在右侧查看对应的单键。','Shading marks the integration window. Select a ranking row to locate the bond.')};
        chart.set(model);content.hidden=false;switchView(view);
    }
    function clear(message='',error=false){
        group=model=null;ordered=[];rows=byId=byRecord=undefined;page=0;dirty=false;
        bins.open(false,null,null,null);chart.set(null);content.hidden=true;tools();setNote(report,message,error);
        if(error)settings.open=true;
    }
    function refreshDraft(){
        if(dirty)stale(compare?ab.draft():null);
    }
    function invalidate(){
        clear(tr('条件已更改。请点击「更新筛选与能窗」。','Settings changed. Select Apply and integrate to update.'));
        dirty=true;refreshDraft();
    }
    async function show(visible,b,base){
        chosen=b;source=base;ab.selected(b);
        if(dirty)return;
        if(group&&rows===visible){
            const i=byRecord.get(b.id);
            if(i!=null)page=Math.floor(i/count);
            rank();return;
        }
        clear(tr('正在处理匹配的键…','Processing matching bonds…'));
        rows=visible;
        try{
            const settings={low:low.valueAsNumber,high:high.valueAsNumber,spin:channel.value,count:unit.value,membership:compare?ab.plan.membership:undefined};
            const result=await groupedBonds(data,visible,settings,{signal,progress:p=>{
                report.textContent=tr('汇总中 ','Summing ')+Math.floor(p*100)+'%';
            }});
            signal.throwIfAborted();
            group=result;byId=new Map(visible.map(b=>[b.id,b]));
            sortRows();draw();
        }catch(e){
            if(signal.aborted)return;
            clear(errorOf(e)+'   ·   '+energyInterval(data.x[0],data.x.at(-1)),true);
        }finally{if(!signal.aborted)status();}
    }
    function sortRows(){
        if(!group)return;
        ordered=groupOrder(group.entries,order.value);page=0;
        byRecord=new Map();
        ordered.forEach((r,i)=>r.ids.forEach(id=>byRecord.set(id,i)));
        rank();rankBox.scrollTop=0;
    }
    low.oninput=high.oninput=invalidate;
    low.onkeydown=high.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();reapply();}};
    order.onchange=sortRows;
    unit.onchange=channel.onchange=reapply;
    operation.onchange=plotType.onchange=draw;
    function mode(value){
        compare=value;view='spectrum';ab.show(value);head.hidden=value;
        settings.open=false;
        detailsTitle.textContent=compare?tr('编辑 A / B 分组、计数与能窗','Edit A / B groups, counts and window'):
            tr('筛选、计数与能窗','Filters, counting and energy window');
    }
    return {card,head,clear,show,invalidate,mode,selectSite:ab.selectSite,
        comparisonRows:()=>ab.prepare(unit.value),
        membership:id=>compare?maskName(ab.plan?.membership.get(id)):''
    };
}
