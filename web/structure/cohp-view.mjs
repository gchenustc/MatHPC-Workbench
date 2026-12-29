import {energyWindow} from './spectral-window.mjs';
import {plottedReference} from './plot-energy-reference.mjs';
import {bondGroupPanel} from './cohp-group-view.mjs';
import {combineCohp,filterCohp,cohpSeries,bondDat,bondSummary,bondLabel,curveDat,checkBondGeometry} from './cohp-data.mjs';
import {cohpScene,matchBond,sameGeometry} from './spectra-geometry.mjs';
import {atomSpec,fail} from './spectra-core.mjs';
import {valuesTable,infoFold,fmt} from './spectra-ui.mjs';
import {seriesColor} from './science-plot.mjs';

export async function showCohpResults(ctx){
    const {ui,read,sources,primary,side,frame,host,signal,tools,note,status,errorOf,scene}=ctx;
    const {el,tr,row,btn,field,input,select,ref,win}=ui;
    const built=ctx.computed;
    const list=built?.list??await read('list','icohp',!!sources.curve);
    let data=built?.data??await read('curve','cohp',!!list);
    const quality=built?null:await read('quality','quality',true);
    signal.throwIfAborted();
    let paired;
    try{paired=built?list:combineCohp(list,data);}
    catch(e){
        if(!list)throw e;
        data=null;paired=list;
        note(errorOf(e)+' · '+tr('仅使用键表。','Showing the list alone.'));
    }
    const {items,spins}=paired;
    let linked=false;
    if(frame&&list&&!list.legacy){
        try{checkBondGeometry(frame,items);linked=true;}
        catch(e){note(errorOf(e));}
    }
    if(list?.legacy||!list)note(tr('缺少平移向量，无法唯一定位周期键。可关联同次计算的新版 ICOHPLIST。','Cell translations unavailable. Link a matching modern ICOHPLIST for periodic bonds.'));
    else if(!frame)note(tr('关联匹配的 POSCAR 或 CONTCAR 后可在三维结构中定位键。','Link a matching POSCAR or CONTCAR to locate bonds in 3D.'));
    if(quality?.channels?.length && quality.channels.length!==spins)note(tr('投影日志与曲线自旋通道数不同，需核对是否来自同一次计算。','Spin counts differ between the projection log and the results. Check provenance.'));
    if(data&&data.zero<0&&!list)note(tr('无精确的 E − Eᶠ = 0 采样点。未估算 ICOHP(Eᶠ)。','No sample at E − EF = 0. No ICOHP(EF) was inferred.'));
    const ids=new Map(items.map(i=>[i.id,i]));
    const initial=linked&&host?.bond&&sameGeometry(host.frame(),frame)&&matchBond(items,host.bond);
    const pins=new Set();
    let selected=initial||items.reduce((a,b)=>b.length<a.length?b:a);
    let visible=[],page=0,updating=false,batch=false;
    const qualityBox=el('section','rs-card sp-inspect');
    const identity=ref(el('section','rs-card sp-inspect'),'co-selection');
    const listCard=el('section','rs-card sp-list');
    const filters=el('div','sp-filter');
    const type=select('co-group',[['',tr('所有元素对','All pairs')],...[...new Set(items.map(v=>v.kind))].sort().map(k=>[k,k])]);
    const sites=input('text','co-sites',{placeholder:'1, 3-5',maxLength:512});
    const max=input('number','co-max',{placeholder:tr('不限','No limit'),min:0,step:'any'});
    const min=input('number','co-min',{placeholder:'0',min:0,step:'any'});
    const threshold=input('number','co-ico',{placeholder:tr('不限','No limit'),min:0,step:'any'});
    const sort=select('co-order',[['distance',tr('从短到长','Shortest')],['ico',tr('ICOHP 从小到大','Lowest ICOHP')],['index',tr('文件顺序','File order')]]);
    const apply=btn(tr('应用','Apply'),'co-apply',filter,'plain');
    const reset=btn(tr('清空筛选','Clear filters'),'co-reset',()=>{
        sites.value=type.value=min.value=max.value=threshold.value='';filter();
    },'plain');
    filters.append(field(tr('元素对','Pair'),type),field(tr('涉及原子','Sites'),sites),
        field(tr('最长 (Å)','Max (Å)'),max),field(tr('排序','Sort'),sort),apply);
    const extra=infoFold(ui,tr('更多筛选','More filters'),row(field(tr('最短 (Å)','Min (Å)'),min),
        field(tr('−ICOHP 下限 (eV)','Minimum −ICOHP (eV)'),threshold,tr('积分保持文件原符号。下限为零会排除正 ICOHP。','Uses signed integrals. A zero minimum excludes positive ICOHP.')),reset));
    const table=ref(el('div','sp-table'),'co-table'),total=ref(el('strong',''),'co-count');
    const back=btn('‹','co-previous',()=>{page--;renderRows();},'plain');
    const more=btn('›','co-next',()=>{page++;renderRows();},'plain');
    back.setAttribute('aria-label',tr('上页','Previous page'));more.setAttribute('aria-label',tr('下页','Next page'));
    const nav=row(total,back,more);nav.classList.add('sp-pages');
    listCard.append(filters,extra,table,nav);
    const chart=el('section','rs-card sp-chart');
    const labelType=built?'COHP':'pCOHP';
    const quantity=select('co-quantity',[['minus','−'+labelType],['raw',labelType],['integral','ICOHP(E)'],...(list?[['distance',tr('键长与积分','Length vs integral')]]:[])],data?'minus':'distance');
    const orbital=select('co-orbital',[]);
    const spin=select('co-spin',[['sum',tr('合计','Sum')],['both',tr('分开显示','Separate')],['up','↑'],['down','↓']]);
    const orbitalField=field(tr('轨道','Orbitals'),orbital),spinField=field(tr('自旋','Spin'),spin);
    const top=row(field(tr('显示','Plot'),quantity),orbitalField,spinField);
    if(!data)quantity.disabled=true;
    const pin=btn('','co-pin',()=>{
        if(pins.has(selected.id))pins.delete(selected.id);
        else if(pins.size<3)pins.add(selected.id);
        else{status(tr('最多锁定三根对照键。请先移除一根。','Pin up to three reference bonds. Remove one first.'),true);return;}
        renderSelection();
    },'plain');
    const pinned=row();
    const plot=ctx.plot('co-plot',hit=>{
        if(hit.c.items)choose(hit.c.items[hit.j],true);
    });
    const header=row(el('h3','',tr('键分辨谱','Bond-resolved spectra')),pin);
    const integral=energyWindow(ctx,'co',()=>void draw());
    chart.append(header,top,pinned,plot.box,integral.box);
    const tabs=el('nav','sp-tabs sp-co-tabs');
    tabs.setAttribute('aria-label',tr('成键分析范围','Bond analysis scope'));
    const single=btn(tr('单键与对照','Individual bonds'),'co-single',()=>mode(false),'plain');
    const multiple=btn(tr('批量比较','Group analysis'),'co-batch',()=>mode(true),'plain');
    const comparison=btn(tr('A/B 比较','A/B comparison'),'co-ab',()=>mode('compare'),'plain');
    tabs.append(single,multiple,comparison);comparison.setAttribute('aria-pressed','false');
    single.setAttribute('aria-pressed','true');multiple.setAttribute('aria-pressed','false');
    const energyReference=data&&(built?plottedReference(built.source,'x',{mode:'absolute',shift:data.fermi}):
        plottedReference(sources.curve,'x',{mode:'relative',shift:0},data.fermi));
    const group=data&&data.x.length>1?bondGroupPanel(linked?ctx:{...ctx,frame:null},{data,items,labelType,energyReference,translated:!!list&&!list.legacy,
        selectBond:b=>choose(b,true),reapply:filter,
        stale:draft=>{
            listCard.hidden=identity.hidden=true;
            if(!draft){scene.clear();return;}
            scene.show({scene:{frame,options:{bonds:[]}},indices:draft.indices,onPick:i=>group.selectSite(i),
                note:tr('正编辑组 ','Editing group ')+draft.name+' · '+draft.indices.size+
                    tr(' 个原子。点选可添加或移除，空白表示不限。更新后重新显示匹配的键。',' sites. Pick to add or remove. Blank allows all. Apply to show matching bonds.')});
        }}):null;
    if(group){group.card.hidden=true;primary.append(tabs,group.card);}
    else if(!data)note(tr('批量比较需要 COHPCAR 能量曲线。仅有积分键表时可筛选或导出。','Group spectra need COHPCAR curves. A bond list alone supports filtering and export.'));
    primary.append(chart,listCard);
    function mode(value){
        if(updating||batch===value)return;
        batch=value;
        single.setAttribute('aria-pressed',String(!batch));multiple.setAttribute('aria-pressed',String(batch===true));
        comparison.setAttribute('aria-pressed',String(batch==='compare'));
        group.mode(batch==='compare');
        chart.hidden=!!batch;group.card.hidden=!batch;
        apply.hidden=sort.parentElement.hidden=!!batch;
        if(batch)group.head.append(filters,extra);
        else{group.clear();listCard.prepend(filters,extra);}
        filter();
        primary.scrollTop=0;
    }
    for(const n of [sites,min,max,threshold])n.addEventListener('input',()=>{if(batch)group.invalidate();});
    side.append(identity,qualityBox);
    const showAll=input('checkbox','co-all');
    const renderView=()=>{
        if(!linked||!selected||!visible.length){scene.clear();return;}
        const set=new Set(batch?[selected]:[selected,...[...pins].map(id=>ids.get(id))]);
        if(showAll.checked)for(const b of visible.slice(0,80))set.add(b);
        const m=cohpScene(frame,[...set],selected.id);
        scene.show({scene:m,focus:{indices:[selected.i,selected.j],bond:selected},fit:true,
            onPick:i=>{if(batch==='compare')return group.selectSite(i);sites.value=String(i+1);filter();},
            onBondPick:id=>{const b=ids.get(id);if(visible.includes(b))choose(b,true);else{
                sites.value=type.value=min.value=max.value=threshold.value='';selected=b;filter();
            }},
            note:(batch==='compare'?tr('点选原子可在指定组添加或移除编号。点键查看记录。','Pick sites to add or remove from the chosen group. Pick a bond to inspect.'):tr('点原子筛选，点键看谱。蓝色为负 ICOHP，橙色为正，线宽表示绝对值。','Pick a site to filter or a bond to inspect. Blue is negative, orange positive. Width encodes |ICOHP|.'))+
                (showAll.checked&&visible.length>80?tr(' 预览前 80 根及对照键。',' First 80 plus pinned bonds shown.'):'')});
    };
    showAll.onchange=renderView;
    function renderSelection(){
        const b=selected;
        pin.disabled=false;
        listCard.hidden=identity.hidden=false;
        const values=[[tr('键长','Length'),fmt(b.length)+' Å'],[tr('晶胞平移','Cell shift'),b.shift?'['+b.shift.join(', ')+']':'—'],
            ['ICOHP(EF)',Number.isFinite(b.ico)?fmt(b.ico)+' eV':'—']];
        if(batch==='compare')values.unshift([tr('所属组','Group'),group.membership(b.id)]);
        if(spins===2&&b.values)values.push(['↑ / ↓  (eV)',b.values.map(fmt).join(' / ')]);
        if(list?.legacy)values.push([tr('重数','Multiplicity'),b.multiplicity]);
        identity.replaceChildren(el('h3','',bondLabel(b)),valuesTable(ui,values,'co-values'));
        if(linked)identity.append(field(tr('同时画出筛选中的键','Show matching bonds'),showAll));
        pin.textContent=pins.has(b.id)?tr('取消对照','Unpin'):tr('保留对照','Pin for comparison');
        pinned.replaceChildren(...[...pins].map(id=>btn('#'+id+' ×','co-unpin-'+id,()=>{pins.delete(id);renderSelection();},'plain')));
        pinned.hidden=!pins.size;
        const prior=orbital.value;
        orbital.replaceChildren(new win.Option(tr('总键','Total bond'),''),...b.orbitals.map(o=>new win.Option(o.orbital,o.orbital)));
        if(b.orbitals.some(o=>o.orbital===prior))orbital.value=prior;
        renderView();renderRows();return draw();
    }
    const size=30;
    function renderRows(){
        const rows=el('table'),head=el('tr');
        for(const label of ['#',tr('原子对','Sites'),tr('平移','Shift'),'Å','ICOHP (eV)'])head.append(el('th','',label));
        const thead=el('thead'),body=el('tbody');thead.append(head);rows.append(thead,body);
        for(const b of visible.slice(page*size,page*size+size)){
            const item=ref(el('tr'),'co-row-'+b.id),first=el('td');
            item.classList.toggle('is-picked',b===selected);
            const link=btn((batch==='compare'?group.membership(b.id)+' · ':'')+'#'+b.id,'co-bond-'+b.id,()=>choose(b),'plain');
            link.setAttribute('aria-label',bondLabel(b));link.setAttribute('aria-pressed',String(b===selected));
            first.append(link);
            item.onclick=e=>{if(!e.target.closest('button'))choose(b);};
            item.append(first,el('td','',b.a+(b.i+1)+'–'+b.b+(b.j+1)),el('td','',b.shift?.join(' ')??'—'),
                el('td','',fmt(b.length)),el('td','',fmt(b.ico)));
            body.append(item);
        }
        const y=table.scrollTop;table.replaceChildren(rows);table.scrollTop=y;
        total.textContent=tr('匹配 ','Matched ')+visible.length+' / '+items.length+'   ·   '+(page+1)+' / '+Math.max(1,Math.ceil(visible.length/size));
        back.disabled=page===0;more.disabled=(page+1)*size>=visible.length;
    }
    function choose(b,reveal=false){
        if(updating||!b)return;
        selected=b;
        if(reveal)page=Math.max(0,Math.floor(visible.indexOf(b)/size));
        const drawn=renderSelection();
        if(reveal)table.scrollTop=Math.max(0,(visible.indexOf(b)%size-1)*33);
        return drawn;
    }

    function filter(){
        if(batch&&!updating)group.clear();
        if(updating)return;
        try{
            const optional=(node,def)=>node.validity.badInput?NaN:node.value===''?def:node.valueAsNumber;
            visible=batch==='compare'?group.comparisonRows():filterCohp(items,{kind:type.value,atoms:atomSpec(sites.value,linked?frame.atoms.length:undefined),
                min:optional(min,0),max:optional(max,Infinity),maxIco:optional(threshold,Infinity),order:sort.value});
            pins.clear();
            if(!visible.includes(selected))selected=visible[0];
            page=selected?Math.floor(visible.indexOf(selected)/size):0;
            table.scrollTop=0;
            if(!selected)fail('noRows');
            renderSelection();
        }catch(e){
            if(batch)group.clear(errorOf(e),true);
            listCard.hidden=identity.hidden=!!batch;
            pin.disabled=true;visible=[];integral.box.hidden=true;tools();scene.clear();renderRows();plot.set(null);pinned.replaceChildren();
            identity.replaceChildren();status(errorOf(e),true);
        }
    }
    function displayMessage(){
        const records=[
            [tr('键编号 / 自旋数','Bonds / spins'),items.length+' / '+spins],
            ...(data?[[tr('能量点','Energies'),data.x.length],[built?'EF':'EF · '+tr('文件头','header'),fmt(data.fermi)+' eV']]:[]),
            ...(paired.compared?[[tr('积分最大差值','Max ICOHP difference'),fmt(paired.residual)+' eV']]:[])
        ];
        if(built){
            const m=built.meta;
            records.push([tr('轨道维度','Basis size'),m.n],[tr('网格','Mesh'),m.mesh.join(' × ')],
                [tr('每通道简并度','Multiplicity / spin'),m.spinWeight],['σ / ΔE',m.sigma+' / '+m.delta+' eV'],
                ['H(R) − H(−R)†',fmt(m.mismatch)+' eV'],[tr('中心处理','Center shifts'),m.shifts.join(' / ')]);
            if(m.assignment?.disagreements||m.assignment?.multiple)note(tr('轨道中心需核对。非最近归属 / 多候选','Review centers. Non-nearest / ambiguous')+' · '+m.assignment.disagreements+' / '+m.assignment.multiple);
            if(m.shifts.includes('hr'))note(tr('按原始平移和简并度计算。如使用了中心距离修正，请补齐同前缀的 _wsvec.dat。','Using HR translations and degeneracies. Supply matching _wsvec.dat files if the Hamiltonian needs center corrections.'));
            if(m.edges.every(([a,b])=>m.fermi<a||m.fermi>b))note(tr('费米能在能谱以外。请检查能量基准。','EF is outside the spectrum. Check the reference.'));
        }
        if(quality?.version)records.push(['LOBSTER',quality.version]);
        for(const [i,c] of (quality?.channels||[]).entries()){
            if(!c)continue;
            for(const [k,label] of [['abs_charge',tr('绝对电荷溢出','Absolute charge spilling')],['abs_total',tr('绝对总溢出','Absolute total spilling')],
                ['charge',tr('电荷溢出','Charge spilling')],['total',tr('总溢出','Total spilling')]]){
                if(Number.isFinite(c[k]))records.push([label+' · '+(i+1),fmt(c[k])+'%']);
            }
        }
        qualityBox.append(el('h3','',tr('数据核对','Source checks')),valuesTable(ui,records,'co-quality'));
        if(built)qualityBox.append(el('p','rs-sub',tr('正交局域轨道 COHP。每根键合计正反两个矩阵元，计入所选的自旋简并度。积分从负无穷起算，包含图外的态。与平面波投影的数值口径可能不同。','Orthogonal localized COHP. Each bond includes both hopping directions with the chosen spin multiplicity. Integrals include tails below the plot range. Values may differ from plane-wave projections.')),
            infoFold(ui,tr('轨道与原子对应','Orbital to site mapping'),built.meta.mapping));
        else if(!quality?.channels?.length)qualityBox.append(el('p','rs-sub',tr('未核验投影质量。可在数据来源中关联 lobsterout。','Projection quality not checked. Add lobsterout in Sources.')));
        else if(!quality.finished)qualityBox.append(el('p','sp-caution',tr('日志没有完成标记。','No completion marker in log.')));
        if(quality&&(quality.warnings.length||quality.basis.length))qualityBox.append(infoFold(ui,tr('基组与日志提示','Basis and log messages'),...quality.basis,...quality.warnings));
        qualityBox.append(infoFold(ui,tr('如何读 COHP','How to read COHP'),
            tr('默认 −COHP 为正时代表成键，负时代表反键。原始 COHP 符号相反。ICOHP(EF) 保留原始积分符号，有能量单位，不能直接当作键级或解离能。','Positive −COHP indicates bonding and negative indicates antibonding. Raw COHP has the opposite sign. ICOHP(EF) is signed, with units of energy. It is neither a bond order nor a dissociation energy.'),
            tr('平移向量加在第二个端点上。相同原子编号也可能对应不同周期键。锁定最多三根对照键，再选择另一根或切换轨道。','The translation applies to the second site. A site pair can represent several periodic bonds. Pin up to three bonds and select another bond or orbital.'),
            tr('积分键表的筛选与结构颜色均使用总键的自旋合计。曲线 DAT 同时给出原始、反号和积分列。大文件的分轨道曲线按需读取。','Filters and bond colors use spin-summed total bonds. Curve DAT includes raw, sign-reversed and integrated channels. Large orbital sets load on demand.')));
    }
    async function draw(){
        if(updating||!visible.length)return;
        const distance=quantity.value==='distance';
        spinField.hidden=distance||spins===1;
        orbitalField.hidden=distance||!selected.orbitals.length;
        const notes=built?.provenance||[list?sources.list:'',data?sources.curve:'',quality?sources.quality:''];
        const exports=[];
        if(list||data?.zero>=0)exports.push({filename:'cohp-bonds',label:tr('筛选后的键表','Filtered bonds'),make:()=>bondDat(visible,notes)});
        if(list&&!list.legacy)exports.push({filename:'cohp-groups',label:tr('按记录汇总元素对和原子','Pair and site totals by record'),make:()=>bondSummary(visible,notes)});
        status();integral.box.hidden=true;plot.set(null);
        if(batch){
            updating=true;ctx.busy(true);primary.inert=side.inert=true;
            try{await group.show(visible,selected,{notes,exports});}
            finally{updating=false;primary.inert=side.inert=false;if(!signal.aborted)ctx.busy(false);}
            return;
        }
        try{
            let model;
            if(distance){
                const valid=visible.filter(b=>Number.isFinite(b.ico));
                if(!valid.length)fail('noRows');
                const series=[{items:valid,pointsOnly:true,markers:true,label:'ICOHP',xUnit:'Å',unit:'eV',x:valid.map(b=>b.length),y:valid.map(b=>b.ico)}];
                if(Number.isFinite(selected.ico))series.push({items:[selected],label:'#'+selected.id,x:[selected.length],y:[selected.ico],
                    xUnit:'Å',unit:'eV',color:'#e48233',radii:[5],pointsOnly:true,markers:true});
                model={title:'ICOHP',xLabel:tr('键长 (Å)','Bond length (Å)'),yLabel:'ICOHP(EF) (eV)',curves:series,
                    describe:hit=>bondLabel(hit.c.items[hit.j])+'  ·  '+fmt(hit.x)+' Å  ·  '+fmt(hit.y)+' eV',
                    hint:tr('点击散点定位键，或在下方表格中选择重叠的点。','Pick a point to locate a bond. Use the table for overlapping points.')};
            }else{
                const q=quantity.value,sp=spin.value,part=orbital.value;
                const targets=[...new Set([selected,...[...pins].map(id=>ids.get(id))])].map(b=>{
                    const col=part?b.orbitals.find(t=>t.orbital===part):b;
                    if(!col)fail('orbital',b.id);
                    return {index:col.index,label:bondLabel(b)+(part?' '+part:'')};
                });
                if(data.loadColumns&&targets.some(o=>!data.arrays.some(a=>a.index===o.index))){
                    updating=true;ctx.busy(true);primary.inert=side.inert=true;
                    try{
                        status(tr('正在从原始快照读取轨道…','Reading selected orbitals…'));
                        await data.loadColumns(targets.map(t=>t.index));
                        signal.throwIfAborted();status();
                    }finally{updating=false;primary.inert=side.inert=false;if(!signal.aborted)ctx.busy(false);}
                }
                const spectra=[];
                targets.forEach(({index,label},i)=>{
                    const curves=cohpSeries(data,index,{spin:sp,quantity:q});
                    curves.forEach(({name,y},j)=>spectra.push({x:data.x,y,label:label+' '+name,
                        xUnit:'eV',unit:q==='integral'?'eV':'',energyReference,color:seriesColor(i),dash:j===1,markers:y.length===1}));
                });
                const raw=targets.flatMap(({index,label})=>cohpSeries(data,index,{spin:sp,quantity:'raw'}).map(({y,name})=>({x:data.x,y,label:label+' '+name})));
                integral.show(raw,notes,exports);
                model={title:targets[0].label,xLabel:'E − EF (eV)',yLabel:q==='integral'?'ICOHP(E) (eV)':q==='raw'?labelType:'−'+labelType,curves:spectra,
                    vlines:[{value:0}],hlines:[{value:0}],hint:tr('零点为费米能。移动指针查看对应能量和贡献。','Fermi energy is at zero. Point to a curve to inspect its contribution.'),
                    describe:hit=>[hit.c.label,fmt(hit.x)+' eV',fmt(hit.y)+(q==='integral'?' eV':'')].join(' · ')};
                exports.unshift({filename:'cohp-curves',label:tr('当前键和对照曲线','Selected and pinned curves'),make:()=>curveDat(data,targets,notes)});
            }
            plot.set(model);tools(exports,()=>model);
        }catch(e){if(!signal.aborted){status(errorOf(e),true);tools(exports);}}
    }
    for(const n of [quantity,spin,orbital])n.onchange=()=>void draw();
    for(const n of [type,sort])n.onchange=filter;
    for(const n of [sites,min,max,threshold])n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();filter();}};
    displayMessage();filter();
}
