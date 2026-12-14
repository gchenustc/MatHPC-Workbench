import {bondLabel,cohpSeries} from './cohp-data.mjs';
import {maskName} from './cohp-compare.mjs';
import {dataTable,fmt} from './spectra-ui.mjs';
import {setNote} from './research-ui.mjs';

// Drill down inside the active comparison. Reuse the reducer's leaders and
// masks: regrouping raw records here would double-count reverse translations.
export function binMemberPanel(ctx,{data,labelType,selectBond}){
    const {ui,signal,frame,errorOf}=ctx,{tr,el,ref,btn,row}=ui;
    const box=ref(el('section','rs-card sp-inspect'),'co-bin-members');
    const heading=el('strong'),list=el('div'),detail=ref(el('p','sp-readout'),'co-bin-selected');
    const prev=btn('‹','co-bin-members-prev',()=>{page--;paint();},'plain');
    const next=btn('›','co-bin-members-next',()=>{page++;paint();},'plain');
    prev.setAttribute('aria-label',tr('上一页','Previous page'));next.setAttribute('aria-label',tr('下一页','Next page'));
    const close=btn(tr('收起明细','Collapse details'),'co-bin-collapse',clear,'plain');
    const spectrum=ctx.plot('co-bin-spectrum');
    const info=el('p','rs-sub');
    box.append(row(heading,prev,next,close),info,list,detail,spectrum.box);
    let bin,lookup,group,selection,name,page=0,active,stamp=0;
    const size=10;
    function clear(){
        stamp++;box.hidden=true;bin=active=group=lookup=selection=undefined;
        list.replaceChildren();spectrum.set(null);detail.textContent='';
    }
    async function inspect(entry){
        const token=++stamp,bond=lookup.get(entry.id);
        active=entry;paint();spectrum.set(null);
        const label=bondLabel(bond);
        setNote(detail,label);
        try{
            await selectBond(bond);
            if(signal.aborted||token!==stamp)return;
            if(data.loadColumns&&!data.arrays.some(a=>a.index===bond.index)){
                setNote(detail,label+tr(' · 正在读取原始曲线…',' · Reading original curve…'));
                ctx.busy(true);ctx.primary.inert=ctx.side.inert=true;
                try{await data.loadColumns([bond.index]);}
                finally{
                    if(!signal.aborted){ctx.primary.inert=ctx.side.inert=false;ctx.busy(false);}
                }
            }
            if(signal.aborted||token!==stamp)return;
            const [{y,name:spin}]=cohpSeries(data,bond.index,{spin:group.spin,quantity:'raw'});
            const title=label+' '+spin;
            spectrum.set({title,xLabel:'E − EF (eV)',yLabel:labelType,curves:[{label:title,x:data.x,y}],
                shade:[{a:group.low,b:group.high}],hlines:[{value:0}],vlines:[{value:0}],
                hint:tr('原始符号，阴影为积分能窗。','Raw sign. Shading marks the integration window.')});
            setNote(detail,title+' · '+fmt(entry.net)+' eV · '+(frame?
                tr('已在结构中定位','Located in structure'):tr('未关联匹配结构，仅显示键谱','No matched structure; spectrum only')));
        }catch(e){if(!signal.aborted&&token===stamp)setNote(detail,errorOf(e),true);}
    }
    function paint(){
        const start=page*size,slice=bin.members.slice(start,start+size);
        heading.textContent=name+' · '+(start+1)+'–'+(start+slice.length)+' / '+bin.n;
        prev.hidden=next.hidden=bin.n<=size;prev.disabled=!page;next.disabled=start+slice.length>=bin.n;
        const table=dataTable(ui,'co-bin-members-table',[tr('定位键','Inspect bond'),tr('组','Group'),'Å',
            tr('成键 (eV)','Bonding (eV)'),tr('反键 (eV)','Antibonding (eV)'),tr('净值 (eV)','Net (eV)'),
            tr('来源记录','Source IDs')],slice.map(r=>['',maskName(r.mask)||'—',fmt(lookup.get(r.id).length),
                fmt(r.negative),fmt(r.positive),fmt(r.net),r.ids.map(id=>(selection?maskName(selection.original.get(id))+':':'')+id).join(', ')]));
        table.querySelectorAll('tbody tr').forEach((node,j)=>{
            const entry=slice[j],bond=lookup.get(entry.id);
            const link=btn(bondLabel(bond),'co-bin-member-'+entry.id,()=>void inspect(entry),'plain');
            link.setAttribute('aria-pressed',String(active===entry));node.classList.toggle('is-picked',active===entry);
            node.firstChild.append(link);
            node.onclick=e=>{if(!e.target.closest('button'))void inspect(entry);};
        });
        list.replaceChildren(table);
    }
    clear();
    return {box,clear,open(target,label,bonds,result,plan){
        clear();bin=target;name=(bin.series==='all'?'':bin.series+' · ')+label;
        lookup=bonds;group=result;selection=plan;page=0;
        info.textContent=(group.count==='unique'?
            tr('同一周期键的正反记录只计一次。','Opposite records of a periodic bond count once.'):
            tr('每条记录计一次，不乘重数。','Each record counts once, without multiplicity.'))+
            (selection?tr(' A+B 表示两组共有；来源记录标明原始匹配组。',' A+B: shared. Source IDs show original filter matches.'):'')+
            ' · E − EF ['+fmt(group.low)+', '+fmt(group.high)+'] eV';
        box.hidden=false;paint();box.scrollIntoView({block:'nearest'});
    }};
}
