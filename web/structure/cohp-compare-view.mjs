import {bondToken} from './cohp-group.mjs';
import {energyInterval} from './spectral-window.mjs';
import {toggleSite,compareSelection,comparisonDat,compareValues,contrastCurves} from './cohp-compare.mjs';
import {atomSpec} from './spectra-core.mjs';
import {fmt,dataTable} from './spectra-ui.mjs';

export function comparisonPanel(ctx,{data,items,translated,invalidate,refreshDraft,draw,reapply,selectBond}){
    const {ui,frame}=ctx,{el,row,input,field,select,btn,ref,tr}=ui;
    const box=ref(el('div','sp-ab'),'co-ab-settings'),cards=el('div','sp-ab-columns');
    const pairKinds=[...new Set(items.map(b=>b.kind))].sort();
    const groupNames=['A','B'];
    const rules=[['any',tr('任一端在组内','Any endpoint')],['both',tr('两端均在组内','Both endpoints')],['cross',tr('仅一端在组内','Exactly one')]];
    const editors=groupNames.map((key,i)=>{
        const tag='co-'+key.toLowerCase()+'-';
        const panel=el('section','sp-ab-filter'),pair=select(tag+'pair',[['',tr('全部元素对','All pairs')],...pairKinds.map(k=>[k,k])]);
        const atoms=input('text',tag+'atoms',{placeholder:'1,3-6',maxLength:240}),rule=select(tag+'rule',rules);
        const min=input('number',tag+'min',{min:0,step:'any',placeholder:'0'});
        const max=input('number',tag+'max',{min:0,step:'any',placeholder:'∞'});
        const ids=input('text',tag+'ids',{placeholder:tr('全部','All'),maxLength:240});
        const controls={pair,atoms,rule,min,max,ids};
        function set(values={}){
            for(const [k,c] of Object.entries(controls))c.value=values[k]===Infinity?'':values[k]??(k==='rule'?'any':'');
        }
        function read(){
            const length=(n,fallback)=>n.validity.badInput?NaN:n.value===''?fallback:n.valueAsNumber;
            return {pair:pair.value,atoms:atoms.value.trim(),rule:rule.value,ids:ids.value.trim(),min:length(min,0),max:length(max,Infinity)};
        }
        for(const c of Object.values(controls)){
            c.oninput=invalidate;c.onchange=invalidate;
            c.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();reapply();}};
        }
        const clear=btn(tr('清空','Clear'),tag+'clear',()=>{set();invalidate();},'plain');
        const pick=btn(tr('用当前键','Use picked bond'),tag+'use',()=>{
            if(!selected)return;
            set({ids:selected.id});invalidate();
        },'plain');
        const head=row(el('strong','',tr('组 ','Group ')+key),pick,clear);
        panel.append(head,row(field(tr('元素对','Pair'),pair),field(tr('记录编号','Record IDs'),ids)),
            row(field(tr('原子编号','Sites'),atoms),field(tr('端点条件','Endpoint test'),rule)),
            row(field(tr('最短 ≥ (Å)','Min ≥ (Å)'),min),field(tr('最长 < (Å)','Max < (Å)'),max)));
        cards.append(panel);
        return {set,read,pick,atoms};
    });
    const overlap=select('co-overlap',[['keep',tr('两组各保留一次','Once per group')],['drop',tr('两组都排除','Drop from both')]]);
    overlap.onchange=invalidate;
    const target=select('co-ab-target',groupNames.map(s=>[s,s]));
    const active=field(tr('结构点选填入','Pick sites into'),target);active.hidden=!frame;
    target.onchange=refreshDraft;
    const swap=btn(tr('交换 A / B','Swap A / B'),'co-ab-swap',()=>{
        const [a,b]=editors.map(c=>c.read());
        editors[0].set(b);editors[1].set(a);invalidate();
    },'plain');
    // This is a visible, editable seed, never a chemical classification.
    function suggest(){
        const lengths=[...new Set(items.map(r=>r.length))].sort((a,b)=>a-b);
        if(pairKinds.length>1)editors.forEach((c,i)=>c.set({pair:pairKinds[i]}));
        else if(lengths.length>1){
            const j=Math.floor(lengths.length/2),boundary=(lengths[j-1]+lengths[j])/2;
            editors[0].set({max:boundary});editors[1].set({min:boundary});
        }else{
            const b=items.find(r=>translated?bondToken(r)!==bondToken(items[0]):r.id!==items[0].id)||items[0];
            editors[0].set({ids:items[0].id});editors[1].set({ids:b.id});
        }
        overlap.value='keep';
    }
    const seed=btn(tr('示例分组','Example split'),'co-ab-example',()=>{suggest();invalidate();},'plain');
    box.append(el('p','rs-sub',tr('同一份数据内独立筛选，条件取交集，空白表示不限。示例优先取前两种元素对，其次按键长分开，最后取两根键。请按研究目的调整。','Filters intersect within each group. Blank fields have no limit. The example uses the first two pairs, then a length split or two records. Adjust for your analysis.')),
        row(field(tr('共同键','Shared bonds'),overlap),active,swap,seed),cards);
    const mode=select('co-ab-layer',[['all',tr('A、B 与差值','A, B and difference')],['both',tr('仅 A 与 B','A and B')],['diff',tr('仅 A − B','A − B only')]]);
    const calculation=select('co-ab-method',[['total',tr('先合并曲线','Combine first')],['independent',tr('逐键积分','Split first')]]);
    const settings=row(field(tr('比较曲线','Curves'),mode),field(tr('面积统计','Areas'),calculation));
    settings.classList.add('sp-ab-operations');
    mode.onchange=calculation.onchange=draw;
    const legend=ref(el('div','sp-ab-legend'),'co-ab-legend'),note=ref(el('p','rs-sub'),'co-ab-note');
    let plan,selected;
    suggest();
    function prepare(count){
        plan=null;
        plan=compareSelection(items,editors.map(c=>c.read()),{exclusive:overlap.value==='drop',count,limit:frame?.atoms?.length});
        return plan.rows;
    }
    function selectSite(i){
        const field=editors[target.selectedIndex].atoms;
        try{
            field.value=toggleSite(field.value,i,frame.atoms.length,field.maxLength);
            ctx.status();
        }catch(e){
            ctx.status(ctx.errorOf(e),true);field.focus();return;
        }
        invalidate();
        box.closest('details').open=true;box.scrollIntoView({block:'nearest'});
    }
    function caption(f){
        return [f.pair||tr('全部','All'),f.atoms?rules.find(v=>v[0]===f.rule)[1]+' '+f.atoms:'',
            f.ids?'#'+f.ids:'',f.min||Number.isFinite(f.max)?'['+fmt(f.min)+', '+(Number.isFinite(f.max)?fmt(f.max):'∞')+') Å':''].filter(Boolean).join(' · ');
    }
    function windowLabel(group){
        return tr('同一能窗 ','Common window ')+energyInterval(group.low,group.high)+'  ·  '+
            (group.count==='records'?tr('按记录','Per record'):tr('按周期键','Unique bonds'));
    }
    function display(group,mean,key,summary,reported){
        const {sizes,filters,shared,exclusive}=plan;
        const totals=compareValues(group,mean,calculation.value);
        const curveData=contrastCurves(group,key,mean);
        const colors=['#2472e9','#dc7320','#099883'];
        const labels=['A','B','A − B'];
        const stats=totals.map((r,i)=>[labels[i],i<2?sizes[i]:'—',fmt(r.negative),fmt(r.positive),fmt(r.net),
            r.anti==null?'—':fmt(r.anti)+(i===2?' pp':'%')]);
        const names=[tr('组','Group'),tr('计数','Count'),tr('成键','Bonding'),tr('反键','Antibonding'),tr('净值','Net'),tr('反键占比','Anti %')];
        summary.replaceChildren(dataTable(ui,'co-ab-areas',names,stats));
        legend.replaceChildren(...filters.map((f,j)=>{
            const label=labels[j]+'  ·  '+caption(f);
            const button=btn(label,'co-target-'+labels[j].toLowerCase(),()=>{
                const r=group.entries.find(v=>v.mask&(j+1));
                if(r)selectBond(items.find(item=>item.id===r.id));
            },'plain');
            button.title=tr('在结构中查看该组第一根键','Locate the first bond in this group');
            button.style.setProperty('--series',colors[j]);return button;
        }));
        const same=!!shared&&shared===sizes[0]&&shared===sizes[1]&&!exclusive;
        note.classList.toggle('sp-ab-warning',!!shared);
        note.textContent=(group.count==='records'?tr('重叠记录 ','Shared records '):tr('共同周期键 ','Shared periodic bonds '))+shared+
            (shared?(exclusive?tr('，均已排除。',' removed from both. '):tr('，各计一次。',' included in each. ')):' · ')+
            (same?tr('两组相同。','Identical groups. '):'')+
            tr('能窗积分为 eV。A − B 是差值，占比差为百分点。','Window integrals in eV. A − B is a difference. Shares differ in percentage points.');
        reported.textContent=windowLabel(group)+'  ·  '+calculation.selectedOptions[0].textContent;
        return labels.map((label,i)=>({label,x:data.x,y:curveData[i],color:colors[i],dash:i===2}))
            .filter((_,i)=>mode.value==='all'||(mode.value==='diff')===(i===2));
    }
    function exports(group,notes,mean){
        return [['summary',tr('A/B 能窗与差值','A/B window statistics')],['curves',tr('A/B 曲线与差值','A/B spectra and difference')],
            ['members',tr('A/B 分组明细','A/B membership')]].map(([type,label])=>({filename:'cohp-ab-'+type,label,
            make:()=>comparisonDat(type,group,plan,data,notes,mean)}));
    }
    return {box,settings,legend,note,display,windowLabel,prepare,exports,selectSite,
        draft(){
            if(!frame)return;
            let indices;
            try{indices=atomSpec(editors[target.selectedIndex].atoms.value,frame.atoms.length);}
            catch{indices=new Set();}
            return {name:target.value,indices};
        },
        selected(b){selected=b;for(const e of editors)e.pick.disabled=!b;},
        get plan(){return plan;},
        show(value){box.hidden=settings.hidden=legend.hidden=note.hidden=!value;}};
}
