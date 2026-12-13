import {valuesTable,fmt} from './spectra-ui.mjs';
import {displacedFrame} from './harmonic-displacements.mjs';
import {inspectModes,phononSpectrum,phononModesDat,phononDosDat} from './phonon-data.mjs';
import {assignmentTable,siteCode} from './wannier-centers.mjs';
import {sameGeometry} from './spectra-geometry.mjs';
import {showThermalResults} from './thermal-view.mjs';
import {datFile} from './spectra-core.mjs';
import {findBonds} from './visual/bonds.mjs';

export function archiveButton(ctx,files,name,label){
    const {ui,api,signal,status,errorOf}=ctx,{tr,btn}=ui;
    const action=btn(label||tr('保存结果包','Save bundle'),'calc-zip',async()=>{
        if(!files?.length||signal.aborted)return;
        action.disabled=true;
        try{
            const result=await api.archive(name+'.zip',files,'materials');
            if(!signal.aborted)status(result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已保存到本机。','Saved locally.'));
        }catch(e){if(!signal.aborted)status(errorOf(e),true);}
        finally{action.disabled=false;}
    },'plain');
    action.hidden=!api.archive;
    return action;
}
function displacementView(ctx,out,header){
    const {ui,primary,side,scene,tools,signal}=ctx;
    const {el,tr,btn,ref,input,row,field}=ui;
    const {geom,flags,frame}=out,n=geom.disp.length;
    const card=el('section','rs-card sp-inspect');
    const slider=input('range','calc-slider',{min:1,max:n,step:1,value:1});
    const index=input('number','calc-index',{min:1,max:n,step:1,value:1});
    const pick=ref(el('p','sp-readout'),'calc-readout');
    const before=btn('−','calc-back',()=>choose(+slider.value-1),'plain'),next=btn('+','calc-next',()=>choose(+slider.value+1),'plain');
    before.setAttribute('aria-label',tr('上一项','Previous'));next.setAttribute('aria-label',tr('下一项','Next'));
    slider.setAttribute('aria-label',tr('位移结构','Displacement'));
    const scale=input('number','calc-magnify',{min:1,max:50,step:1,value:10});
    const control=row(field(tr('编号','Index'),index),before,slider,next,field(tr('预览放大倍数','Preview magnification'),scale));
    control.classList.add('sp-cursor');
    card.append(header,valuesTable(ui,[[tr('参考胞原子','Reference sites'),geom.primitive.points.length],[tr('超胞原子','Supercell sites'),frame.atoms.length],
        [tr('位移数','Displacements'),n],[tr('元素顺序','Species order'),[...new Set(frame.atoms.map(a=>a.element))].join(' ')]], 'calc-plan'),
        control,pick,el('p','rs-sub',tr('高亮的原子按指定倍数放大位移，文件始终保留实际位移量。核对文件后再决定如何计算静态力。','The highlighted site moves by the preview factor. Files retain the true displacement. Review them before computing static forces.')));
    if(flags)ctx.note(tr('检测到固定自由度。位移副本不保留这些约束，计算使用全部自由度。','Constrained sites detected. The generated copies sample all degrees of freedom without constraints.'));
    const listing=el('div','sp-table'),rows=el('table');
    const head=el('tr');
    for(const title of [tr('目录','Folder'),tr('参考原子','Reference site'),tr('超胞原子','Supercell site'),tr('方向','Direction'),'Å'])head.append(el('th','',title));
    const thead=el('thead'),tbody=el('tbody');thead.append(head);rows.append(thead,tbody);listing.append(rows);
    const page=40;
    function choose(i){
        if(signal.aborted)return;
        if(!Number.isInteger(i)||i<1||i>n)i=+slider.value;
        slider.value=index.value=i;
        before.disabled=i<=1;next.disabled=i>=n;
        const d=geom.disp[i-1],atom=frame.atoms[d.atom],label=atom.element+' #'+(d.atom+1)+' · '+d.axis;
        pick.textContent=i+' / '+n+' · '+label+' · Δr = ['+d.v.map(fmt).join(', ')+'] Å';
        const view=displacedFrame(geom,i-1);
        const s=scale.checkValidity()&&scale.valueAsNumber>=1?scale.valueAsNumber:1;
        view.atoms[d.atom].position=atom.position.map((x,k)=>x+s*d.v[k]);
        let bonds=[];
        try{bonds=findBonds(view,new Map(),false).bonds;}catch{}
        scene.show({scene:{frame:view,options:{bonds}},indices:new Set([d.atom]),note:label+'  ·  ×'+s});
        const start=page*Math.floor((i-1)/page);
        if(tbody.dataset.start!==String(start)){
            tbody.dataset.start=String(start);tbody.replaceChildren();
            for(const [j,rec] of geom.disp.slice(start,start+page).entries()){
                const k=start+j+1,r=el('tr'),title=el('td');
                title.append(btn('disp-'+String(k).padStart(3,'0'),'calc-choose-'+k,()=>choose(k),'plain'));
                r.append(title,el('td','',rec.original+1),el('td','',frame.atoms[rec.atom].element+' #'+(rec.atom+1)),el('td','',rec.axis),el('td','',fmt(Math.hypot(...rec.v))));
                r.onclick=e=>{if(!e.target.closest('button'))choose(k);};tbody.append(r);
            }
        }
        const y=i-1-start;
        Array.from(tbody.rows).forEach((r,j)=>r.classList.toggle('is-picked',y===j));
        const r=tbody.rows[y],a=r.getBoundingClientRect(),b=listing.getBoundingClientRect();
        if(a.bottom>b.bottom||a.top<b.top+32)listing.scrollTop+=a.top-b.top-42;
    }
    card.append(listing);primary.append(card);
    side.append(el('p','rs-sub',tr('按正负和三个方向逐个核对。只在本机生成文件，不提交作业。','Inspect directions and signs. Generation is local. No jobs are submitted.')));
    slider.oninput=()=>choose(+slider.value);index.onchange=()=>choose(index.valueAsNumber);scale.onchange=()=>choose(+slider.value);
    choose(1);
    tools([{label:tr('位移清单','Displacement list'),filename:'displacements',make:()=>out.table}]);
}
function residualPanel(ctx,d){
    const {ui,side}=ctx,{tr,el}=ui;
    const title=el('h3','',tr('力常数核验','Force constant checks'));
    const items=[[tr('原胞 / 超胞','Primitive / supercell'),d.primitive+' / '+d.supercell],
        [tr('求和残差 · 前 / 后','Sum residual · before / after'),fmt(d.before)+' / '+fmt(d.after)],
        [tr('转置差异峰值','Peak transpose mismatch'),fmt(d.mismatch)]];
    if(d.displacements)items.push([tr('位移构型','Displacements'),d.displacements],
        [tr('平均力峰值','Peak mean force'),fmt(d.peakDrift)+' eV/Å'],[tr('力拟合偏差峰值','Peak force residual'),fmt(d.peakResidual)+' eV/Å']);
    if(d.maxScf)items.push([tr('最大电子步数','Max SCF steps'),d.maxScf],[tr('末两步最大能量差','Max final energy change'),fmt(d.residual)+' eV']);
    if(d.born!=null)items.push([tr('玻恩电荷求和误差','Born charge sum residual'),fmt(d.born)]);
    const card=el('section','rs-card sp-inspect');
    const process=[d.drift&&tr('扣除平均力','Mean force removed'),d.symmetry&&tr('对称性拟合','Symmetry fit'),
        d.enforce&&tr('声学求和修正','Acoustic sum rule'),d.born!=null&&tr('仅 Γ 方向极限修正','Γ directional limit only')].filter(Boolean);
    card.append(title,valuesTable(ui,items,'calc-verify'),el('p','rs-sub','Φ · eV/Å²'+(process.length?' · '+process.join(' · '):'')));
    side.append(card);
}
function qhaPanel(ctx,out){
    const {ui,primary,scene}=ctx,{el,tr,ref}=ui;
    const meta=out.thermal.meta,rows=out.volumeSet;
    const card=el('section','rs-card sp-inspect'),info=ref(el('p','rs-sub'),'calc-nearest-volume');
    const title=el('h3','',(meta.eos==='vinet'?'Vinet':'Birch–Murnaghan III')+' · '+meta.pressure+' GPa');
    const curve=ctx.plot('calc-eos');
    let sample;
    ctx.onTemperature=i=>{
        const volume=out.thermal.channels[0].values[i];
        const nearest=rows.reduce((a,b)=>Math.abs(a.v-volume)<Math.abs(b.v-volume)?a:b);
        info.textContent=tr('最接近的采样结构','Nearest sampled structure')+' · '+nearest.geometry+' · '+fmt(nearest.volume)+' Å³';
        const next=rows.map(r=>r.e+r.v*meta.pressure/160.2176634+r.f[i]);
        curve.set({title:'E + F + pV',xLabel:'V (Å³)',yLabel:'E + F + pV (eV)',curves:[{x:rows.map(r=>r.v),y:next,label:out.thermal.T[i]+' K',markers:true}],
            vlines:[{value:volume}],hint:tr('竖线标出拟合平衡体积，圆点为采样值。','Vertical line at fitted volume. Circles mark input samples.')});
        if(sample!==nearest){
            sample=nearest;
            let bonds=[];try{bonds=findBonds(nearest.frame,new Map(),false).bonds;}catch{}
            scene.show({scene:{frame:nearest.frame,options:{bonds}},note:info.textContent+' · '+tr('此为采样结构，未作热膨胀插值。','Input structure. No thermal expansion was interpolated.')});
        }
    };
    card.append(title,info,curve.box,el('p','rs-sub',tr('热膨胀与 Cp 使用中心差分，两个端点留空。最大拟合均方根残差','Expansion and Cp use central differences, leaving endpoints blank. Maximum fit RMS')+' · '+fmt(meta.maxRms)+' eV'));
    primary.append(card);
}
export async function showComputed(ctx,out){
    const {ui,primary,side,scene,tools,status}=ctx;
    const {tr,btn,row,el,ref}=ui;
    const panel=row(el('h3','',out.source));
    panel.classList.add('sp-computed');
    if(out.archive?.length)panel.append(archiveButton(ctx,out.archive,out.type==='displacements'?'displacements':'harmonic',
        out.type==='displacements'?tr('保存位移包','Save displacement bundle'):tr('保存计算包','Save calculation bundle')));
    status();
    if(out.type==='centers'){
        const {check,frame}=out;
        const box=el('section','rs-card sp-inspect'),scroll=el('div','sp-table');
        const table=el('table'),head=el('thead'),titles=el('tr'),body=el('tbody');
        for(const label of ['WF',tr('最近位点','Nearest site'),'Å',tr('次近位点','Next site'),'Å',tr('核对','Review')])
            titles.append(el('th','',label));
        head.append(titles);table.append(head,body);scroll.append(table);
        const select=i=>{
            const {best,position,wf,multiple}=check.entries[i];
            const local=frame.origin||[0,0,0];
            const center=position.map((x,k)=>x+local[k]);
            const atom=frame.atoms[best.site];
            const image=atom.position.map((x,k)=>x+frame.cell.reduce((s,v,d)=>s+v[k]*best.shift[d],0));
            const extra=best.shift.some(Boolean);
            const view=extra?{...frame,atoms:[...frame.atoms,{...atom,position:image}]}:frame;
            const j=extra?view.atoms.length-1:best.site;
            const options={bonds:[],analysisPoints:[{position:center,label:'WF '+wf,size:7,color:'#f7973a'}],
                analysisLines:[{from:image,to:center,color:'#f7973a',width:2,opacity:.9}]};
            scene.show({scene:{frame:view,options},indices:new Set([j]),fit:true,note:'WF '+wf+' · '+siteCode(best)+' · '+fmt(best.length)+' Å'+
                (multiple?' · '+tr('有多个近邻','Multiple candidates'):'')});
            Array.from(body.rows).forEach((row,k)=>row.classList.toggle('is-picked',k===i));
        };
        for(const [i,r] of check.entries.entries()){
            const row=el('tr'),first=el('td');
            const label=a=>a.element+' '+siteCode(a);
            first.append(btn(String(r.wf),'calc-wf-'+r.wf,()=>select(i),'plain'));
            row.append(first,el('td','',label(r.best)),el('td','',fmt(r.best.length)),
                el('td','',r.alternative?label(r.alternative):'—'),el('td','',fmt(r.alternative?.length)),
                el('td',r.multiple?'sp-caution':'',r.multiple?tr('需指定','Assign'):'—'));
            row.onclick=e=>{if(!e.target.closest('button'))select(i);};body.append(row);
        }
        panel.append(btn(tr('填入归属建议','Use suggestions'),'calc-use-map',()=>ctx.useAssignment(check.mapping),'primary'));
        box.append(panel,el('p','rs-sub',tr('按中心到原子的周期距离提出建议。距离相差 ≤ 0.05 Å 时留作问号。键中心轨道可能无法按最近原子分配。','Periodic nearest-site suggestions. Distances within 0.05 Å are left as ?. Bond-centered orbitals can require a different assignment.')),
            scroll,el('p','sp-readout',check.mapping));
        if(!check.ions)ctx.note(tr('中心文件没有离子坐标，未核对原子顺序。','No ionic coordinates in the center file. Site order was not verified.'));
        primary.append(box);select(0);
        tools([{label:tr('轨道中心配对','Center assignments'),filename:'center-assignments',make:()=>assignmentTable(check)}]);
        return;
    }
    if(out.type==='elastic'){
        const {showElastic}=await import('./elastic-view.mjs');
        if(!ctx.signal.aborted)showElastic(ctx,out);
        return;
    }
    if(out.type==='electronic'){
        const {showVaspkitResults}=await import('./vaspkit-view.mjs');
        if(!ctx.signal.aborted)return showVaspkitResults({...ctx,sources:{layout:out.data.type,file:out.source,dos:out.dosName}});
        return;
    }
    if(out.type==='path'){
        const {showZone}=await import('./kpath-view.mjs');
        if(!ctx.signal.aborted)showZone(ctx,out,archiveButton);
        return;
    }
    if(out.type==='bonding'){
        const {showCohpResults}=await import('./cohp-view.mjs');
        if(!ctx.signal.aborted)return showCohpResults(ctx);
        return;
    }
    if(out.type==='displacements')return displacementView(ctx,out,panel);
    if(out.diagnostics)residualPanel(ctx,out.diagnostics);
    const data=out.data;
    const open=async(showDos=false,focus)=>{
        try{
            const {showPhonons}=await import('./phonon-view.mjs');
            const matches=()=>ctx.host&&sameGeometry(ctx.host.frame(),ctx.frame);
            const mark=matches()?indices=>{
                if(ctx.signal.aborted||!matches())throw Error(tr('工作副本已变化，请重新计算。','Working copy changed. Calculate again.'));
                ctx.host.mark({indices});ctx.panel.close();
            }:null;
            if(!ctx.signal.aborted)showPhonons(ctx.doc,ctx.api,out.source,{data,dos:out.dos,showDos,parent:ctx.panel,focus,mark});
        }catch(e){status(ctx.errorOf(e),true);}
    };
    if(out.type==='thermal'){
        if(out.dos)panel.prepend(btn(tr('振动态密度与模态','Vibrational DOS and modes'),'calc-modes',()=>open(true),'plain'));
        primary.append(panel);
        if(out.volumeSet){
            qhaPanel(ctx,out);
            const exportMap=()=>datFile(['MatHPC QHA · sampled structures and matched volumes'],
                ['structure','thermal','cell_A^3','table_A^3','E_eV'],out.volumeSet.map(r=>[r.geometry,r.name,r.volume,r.v,r.e]));
            out.extras=[{label:tr('体积与文件配对','Volume mapping'),filename:'qha-pairs',make:exportMap}];
        }else out.extras=[{label:tr('振动态密度','Vibrational DOS'),filename:'vibrational-dos',make:()=>phononDosDat(out.dos)}];
        const context={...ctx,computed:out,sources:{file:out.source},frame:ctx.frame,
            tools:(items,model)=>tools(items?.length?[...items,...out.extras]:[],model)};
        await showThermalResults(context);
        if(out.volumeSet)primary.append(primary.querySelector('[data-rs=calc-eos]').closest('.rs-card'));
        return;
    }
    if(out.type==='modes'){
        const inspect=inspectModes(data),value=ref(el('p','sp-readout'),'calc-mode-value');
        let current=[inspect.minimum.i,inspect.minimum.j];
        const plot=ctx.plot('calc-dispersion',hit=>{current=[hit.j,hit.i];draw();});
        const card=el('section','rs-card sp-chart');
        const launch=btn(tr('振动与参与率','Motion and participation'),'calc-modes',()=>open(false,current),'primary');
        card.append(panel,plot.box,row(launch,value));primary.append(card);
        const details=el('section','rs-card sp-inspect');
        details.append(el('h3','',tr('路径采样','Path sampling')),valuesTable(ui,[
            [tr('路径点 × 模态','Points × modes'),data.qs.length+' × '+data.qs[0].modes.length],
            [tr('最低频率','Minimum'),fmt(inspect.minimum.frequency)+' THz'],[tr('低于 −0.1 THz','Below −0.1 THz'),inspect.imaginary.length]]),
            el('p','rs-sub',tr('路径上的频率不能单独证明全布里渊区稳定性。','Frequencies on a path alone cannot establish stability throughout the Brillouin zone.')));
        side.append(details);
        let model;
        function draw(){
            const [i,j]=current,f=data.qs[i].modes[j].frequency;
            value.textContent='q '+(i+1)+' · #'+(j+1)+' · '+fmt(f)+' THz';
            model={...phononSpectrum(data,{selected:j}),title:out.source,xLabel:tr('倒易路径 (Å⁻¹，无 2π)','Path (Å⁻¹ without 2π)'),yLabel:tr('频率 (THz)','Frequency (THz)'),
                hint:tr('选择一条分支，再查看对应原子的振动。','Pick a branch, then inspect its atomic motion.')};
            model.vlines=[{value:data.qs[i].x}];plot.set(model);
            const v=data.qs[i].modes[j].vector,sizes=[];
            for(let a=0;a<data.natom;a++)sizes.push(Math.hypot(...v.subarray(6*a,6*a+6))/Math.sqrt(data.structure.points[a].mass));
            scene.show({indices:new Set([sizes.indexOf(Math.max(...sizes))]),note:tr('标出该模态中位移幅值最大的位点之一。','One site with maximum modal amplitude is marked.')});
        }
        draw();
        tools([{label:tr('全部频率','All modes'),filename:'harmonic-modes',make:()=>phononModesDat(data)},
            {label:tr('标记虚频','Flagged modes'),filename:'harmonic-negative',make:()=>phononModesDat(data,{onlyFlagged:true})}],
            ()=>({...model,curves:model.curves.map((c,i)=>({...c,band:true,label:i===current[1]?c.label:tr('其他模态','Other modes')}))}));
    }
}
