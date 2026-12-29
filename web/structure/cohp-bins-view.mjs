import {binsDat,bondBins,alignedBins,alignedDat,binMembersDat} from './cohp-compare.mjs';
import {binMemberPanel} from './cohp-bin-members.mjs';
import {dataTable,fmt} from './spectra-ui.mjs';
import {setNote} from './research-ui.mjs';

export function binsPanel(ctx,{selectBond,publish,data,labelType}){
    const {ui,errorOf}=ctx,{tr,el,field,input,row,select,ref,btn}=ui;
    const box=ref(el('div','sp-buckets'),'co-bins-box');
    const by=select('co-bin-by',[['both',tr('元素对 × 键长','Pair × length')],['element',tr('元素对','Element pair')],['length',tr('键长','Length')]]);
    const width=input('number','co-bin-width',{min:.00001,max:1e4,step:'any',value:.25});
    const interval=field(tr('分段宽度 (Å)','Width (Å)'),width);
    const view=select('co-bin-view',[['table',tr('统计表','Table')],['paired',tr('A/B 分段差值','A/B bin differences')],['mean',tr('平均净值','Mean net')],['n',tr('计数','Count')],['anti',tr('反键占比','Anti %')]]);
    const header=row(field(tr('分组依据','Group by'),by),interval,field(tr('查看','Show'),view));
    const stats=el('div'),report=ref(el('p','rs-sub'),'co-bin-status'),pages=el('strong');
    const prev=btn('‹','co-bin-prev',()=>{page--;paint();},'plain'),next=btn('›','co-bin-next',()=>{page++;paint();},'plain');
    prev.setAttribute('aria-label',tr('上一页','Previous page'));next.setAttribute('aria-label',tr('下一页','Next page'));
    const controls=row(pages,prev,next),hint=el('p','rs-sub',
        tr('逐键积分，仅列左闭右开的非空段。σ 为净值样本标准差，单键留空。点柱子或明细查看该段全部键，点键号定位最低净值。','Individual integrals, nonempty left-closed bins. σ is the sample deviation, blank for one bond. Select a bar or Details for all members, or an ID for the lowest net.'));
    let bins,aligned,group,lookup,settings,page=0,current,selection,shown=false;
    const graph=ctx.plot('co-bin-chart',({c,j})=>locate(c.buckets[j]));
    const members=binMemberPanel(ctx,{data,labelType,selectBond});
    box.append(header,report,controls,stats,graph.box,hint,members.box);
    function locate(b){
        if(!b)return;
        selectBond(lookup.get(b.top.id));
        members.open(b,label(b),lookup,group,selection);
    }
    function label(b){
        return [(b.pair==='*'?'':b.pair),b.lo==null?'':'['+fmt(b.lo)+', '+fmt(b.hi)+')'].filter(Boolean).join(' ');
    }
    function link(b,key){return btn('#'+b.top.id,'co-bin-bond-'+key,()=>selectBond(lookup.get(b.top.id)),'plain');}
    function expand(b,key){return btn(tr('明细','Details')+' ('+b.n+')','co-bin-expand-'+key,
        ()=>members.open(b,label(b),lookup,group,selection),'plain');}
    function table(slice){
        const tab=dataTable(ui,'co-bin-table',[tr('组 · 区间 (Å)','Group · bin (Å)'),'N',tr('平均长度','Mean Å'),
            tr('净值总和','Net sum'),tr('平均净值','Mean net'),'σ (eV)',tr('反键占比','Anti %'),tr('最低键号','Lowest net ID')],
            slice.map(b=>[(b.series==='all'?'':b.series+' ')+label(b),b.n,fmt(b.length),fmt(b.net),fmt(b.mean),fmt(b.sd),b.anti==null?'—':fmt(b.anti)+'%','']));
        tab.querySelectorAll('tbody tr').forEach((r,j)=>r.lastChild.append(link(slice[j],10*page+j+1),expand(slice[j],10*page+j+1)));
        stats.append(tab);
    }
    function pairedTable(slice){
        const tab=dataTable(ui,'co-bin-paired',[tr('区间 (Å)','Bin (Å)'),'N (A / B)',tr('A 平均','A mean'),tr('B 平均','B mean'),
            tr('均值差','Δ mean'),tr('总和差','Δ sum'),tr('占比差 (pp)','Δ anti (pp)'),tr('最低键号','Lowest IDs')],
            slice.map(b=>[label(b),fmt(b.A?.n)+' / '+fmt(b.B?.n),fmt(b.A?.mean),fmt(b.B?.mean),fmt(b.mean),fmt(b.net),fmt(b.anti),'']));
        tab.querySelectorAll('tbody tr').forEach((r,j)=>{
            for(const s of ['A','B'])if(slice[j][s]){
                const button=link(slice[j][s],s+'-'+(10*page+j+1));
                button.prepend(s+' ');
                const more=expand(slice[j][s],s+'-'+(10*page+j+1));more.prepend(s+' ');
                r.lastChild.append(button,more);
            }
        });
        stats.append(tab);
    }
    function histogram(slice){
        const k=view.value;
        const unit={mean:'eV',anti:'%',n:'1'}[k];
        const yLabel=view.selectedOptions[0].textContent+(k==='n'?'':' ('+unit+')');
        const series=aligned?['A','B']:['all'];
        const curves=series.map((name,i)=>{
            // Tick labels describe the buckets. The actual samples are their indices on this page.
            const c={label:aligned?name:yLabel,color:['#2472e9','#dc7320'][i],x:[],y:[],xUnit:'index',unit,buckets:[],pointsOnly:true};
            for(const [j,r] of slice.entries()){
                const b=aligned?r[name]:r;
                if(!Number.isFinite(b?.[k]))continue;
                c.x.push(j+1);c.y.push(b[k]);c.buckets.push(b);
            }
            return c;
        }).filter(c=>c.x.length);
        const finite=curves.flatMap(c=>c.y);
        if(!finite.length){stats.hidden=false;stats.textContent=tr('本页没有可用数值。','No defined values on this page.');return;}
        const min=Math.min(0,...finite),max=Math.max(0,...finite),pad=(max-min||1)*.09;
        const xLabel=by.selectedOptions[0].textContent+(settings.by==='element'?'':' (Å)');
        current={title:yLabel+' · '+pages.textContent,note:tr('逐键积分','Per-bond integrals')+' · '+group.low+' – '+group.high+' eV',
            xLabel,yLabel,xlim:[.5,slice.length+.5],ylim:[min-pad,max+pad],
            xTicks:slice.map((r,j)=>({value:j+1,label:label(r)})),hlines:[{value:0}],groupedBars:true,curves,
            hint:tr('悬停查看区间。科研绘图以点图展示本页，DAT 包含全部分组。','Hover for bins. Plot studio shows points on this page. DAT includes all bins.'),
            describe:({c,j,y})=>{
                const b=c.buckets[j];
                return (aligned?c.label+' · ':'')+label(b)+' · N '+b.n+' · '+yLabel+' '+fmt(y);
            }};
        graph.set(current);
    }
    function paint(){
        members.clear();current=null;graph.set(null);stats.replaceChildren();stats.hidden=controls.hidden=!bins;
        if(!bins||!shown){publish();return;}
        const tabular=view.value==='table',paired=view.value==='paired';
        const count=tabular||paired?10:6,all=!tabular&&aligned?aligned:bins;
        const start=page*count,slice=all.slice(start,start+count),max=start+slice.length;
        prev.hidden=next.hidden=all.length<=count;prev.disabled=!page;next.disabled=max>=all.length;
        pages.textContent=tr('分组 ','Groups ')+(start+1)+'–'+max+' / '+all.length;
        stats.hidden=!tabular&&!paired;
        if(tabular)table(slice);
        else if(paired)pairedTable(slice);
        else histogram(slice);
        publish();
    }
    function compute(){
        interval.hidden=by.value==='element';
        page=0;bins=aligned=null;
        view.options[1].hidden=view.options[1].disabled=!group?.pair;
        if(!group?.pair&&view.value==='paired')view.value='table';
        if(group&&shown){
            settings={by:by.value,width:width.valueAsNumber};
            try{
                bins=bondBins(group,lookup,settings);
                if(group.pair)aligned=alignedBins(bins);
                setNote(report,tr('逐键积分，净值单位 eV。','Per-bond integrals in eV. ')+
                    (aligned?tr('同一区间比较 A − B。缺一组时不作差。','A − B is defined only for bins with both groups.'):''));
            }catch(e){setNote(report,errorOf(e),true);}
        }
        paint();
    }
    by.onchange=compute;width.oninput=compute;view.onchange=()=>{page=0;paint();};
    box.hidden=true;
    return {box,
        open(value,g,bonds,plan){
            box.hidden=!value;
            const reload=g!==group||value!==shown;
            shown=value;group=g;lookup=bonds;selection=plan;
            if(reload)compute();
        },
        get model(){return current;},
        datasets(notes){
            if(!bins||!shown)return [];
            const files=[{filename:group.pair?'cohp-ab-bins':'cohp-bins',
                label:tr('全部分组与键长分段','All groups and bins'),make:()=>binsDat(bins,group,settings,notes,selection)}];
            if(aligned)files.push({filename:'cohp-ab-paired',label:tr('A/B 分段差值','A/B bin differences'),
                make:()=>alignedDat(aligned,group,settings,notes,selection)});
            files.push({filename:'cohp-bin-members',label:tr('分段逐键明细','Members of all bins'),
                make:()=>binMembersDat(bins,group,settings,lookup,notes,selection)});
            return files;
        }};
}
