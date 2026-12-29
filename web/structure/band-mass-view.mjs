import {researchUI,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {fitBandMass,suggestedWindow,samePathSites,pathSection,massDat} from './band-mass.mjs';
import {sciencePlot} from './science-plot.mjs';
import {showFigureStudio} from './figure-studio.mjs';

export function showBandMass(doc,{model,incar,picked,locate,saveData,saveChart}){
    const ui=researchUI(doc),{win,tr,el,ref,row,field,btn,dialog,select,input,text}=ui;
    const {band:bands,path,edges,reference}=model;
    const {panel,main,actions,signal}=dialog('sc-mass',tr('带边与方向有效质量','Band edges and directional mass'),
        (model.sources?.band||'EIGENVAL').split('/').at(-1)+'  ·  '+bands.nk+' k × '+bands.nb+tr(' 条带',' bands'));
    const errors={
        distance:tr('需要同算例的 EIGENVAL、线模式 KPOINTS 与 POSCAR 或 CONTCAR。只有核对坐标后才能使用 Å⁻¹ 距离。','Load matching EIGENVAL, line-mode KPOINTS and POSCAR or CONTCAR. Coordinates must match to obtain distances in Å⁻¹.'),
        md:tr('INCAR 的 IBRION = 0，分子动力学的预测能量不能用于此拟合。','IBRION = 0. Molecular dynamics can contain predicted energies. Fitting is disabled.'),
        bands:tr('能量或占据数不完整。','Incomplete energies or occupations.'),
        k:tr('请核对中心 k 点序号。','Check the center k index.'),
        band:tr('请核对能带与自旋序号。','Check the band and spin index.'),
        window:tr('区间需包含所选 k 点，最多使用 301 个点。','The interval must contain the selected k point. Use at most 301 points.'),
        count:tr('至少需要 3 个不同 k 点，建议 5 个以上。','Use at least 3 distinct k points, preferably 5 or more.'),
        gap:tr('区间不能跨越路径分段，请调整起止点。','Fit one path segment at a time. Adjust the endpoints.'),
        flat:tr('未分辨出曲率。请核对近平带、能量精度与拟合区间。','Unresolved curvature. Check flat bands, energy precision and fit range.'),
        spacing:tr('k 点距离重复或区间过短。','Repeated k distances or insufficient span.'),
        spin:tr('自旋设置与数据列不一致。','Spin settings conflict with the energy columns.')
    };
    const warnings={
        oneSide:tr('单侧拟合。此处未镜像另一侧的采样点。','One-sided fit. No mirrored samples were added.'),
        noIncar:tr('未核对 INCAR。请确认来自静态计算。','INCAR unavailable. Verify static calculation.'),
        few:tr('少于 5 个点，区间变化对结果影响可能很大。','Fewer than five points. Test another window.'),
        degenerate:tr('相邻带间隔小于 10 meV 或带序异常，检查简并和交叉换带。','Adjacent bands within 10 meV or out of order. Inspect degeneracies and crossings.'),
        partial:tr('出现部分占据，无法可靠划分载流子。','Fractional occupations make carrier assignment ambiguous.'),
        sign:tr('曲率方向与所选带边不符。','Curvature sign disagrees with the chosen edge.'),
        offCenter:tr('极值偏离选点或不在窗口内。请重新定位。','The extremum lies away from the selection or outside the window. Recenter the fit.'),
        quality:tr('抛物线拟合偏差较大，尝试缩小区间或加密采样。','Large fit discrepancy. Narrow the interval or use denser sampling.')
    };
    const number=(key,max)=>input('number','em-'+key,{min:1,step:1,max});
    const center=number('k',bands.nk),band=number('band',bands.nb),first=number('first',bands.nk),last=number('last',bands.nk);
    const spin=select('em-spin',bands.spin===2?[[0,'↑'],[1,'↓']]:[[0,tr('单列','Single')]]);
    const dir=select('em-direction',[]);
    const dirField=field(tr('同一 k 点的路径方向','Directions at this k point'),dir);
    const n=number('count',301);n.min=3;n.value=7;
    const sectionLabel=ref(el('p','rs-sub'),'em-segment'),current=ref(el('p','rs-sub'),'em-current');
    const problem=ref(el('p','sc-alert is-error'),'em-notice');problem.setAttribute('role','status');
    const options=el('section','rs-card sc-box');
    const shortcuts=el('nav','sc-tabs');
    const vbm=btn('VBM','em-vbm',()=>move(edges.vIndex,'vbm'),'plain');
    const cbm=btn('CBM','em-cbm',()=>move(edges.cIndex,'cbm'),'plain');
    const selected=btn(tr('图中选点','Plot selection'),'em-picked',()=>move(picked),'plain');
    vbm.disabled=cbm.disabled=!edges?.gap;selected.disabled=!picked;
    shortcuts.append(vbm,cbm,selected);
    const tip=s=>el('p','rs-sub',s);
    const numRow=row(field(tr('中心 k 点','Center k'),center),field(tr('带号','Band'),band),field(tr('自旋','Spin'),spin));
    const jump=btn(tr('回到能带图定位','Locate in bands'),'em-locate',()=>{
        locate({k:+center.value,band:+band.value,spin:+spin.value,
            energy:bands.energies[+spin.value][(+center.value-1)*bands.nb+(+band.value-1)]});
        panel.close();
    },'plain');
    const auto=btn(tr('按点数取窗','Set interval'),'em-auto',()=>resetWindow());
    const info=el('details','sc-fold');
    info.append(el('summary','',tr('如何判断拟合可用','Interpreting the fit')),
        tip(tr('只对当前直线方向的 E(k) 局部拟合。选中极值附近的连续同一条带，改变区间，检查曲率是否稳定。没有外推采样点或合并不同方向。','Local E(k) along one straight segment. Choose a continuous band near an extremum. Vary the window to test curvature stability. No added points or mixing of directions.')),
        tip(tr('E = a Δk² + b Δk + c。带符号曲率质量 m*/mₑ = 3.809982116 / a，a 的单位为 eV Å²。空穴按正值报告。三点能精确插值，R² 接近 1 也不能排除交叉或简并。','E = a Δk² + b Δk + c. Signed curvature mass m*/mₑ = 3.809982116 / a with a in eV Å². Hole masses use positive magnitudes. Three points interpolate exactly. High R² cannot exclude crossings or degeneracy.')),
        tip(tr('阈值仅作提醒。R² 低于 0.99 或二次项相对标准误大于 15% 时标记偏差。此处不能推断完整有效质量张量。','Advisory checks flag R² below 0.99 or relative standard error of the quadratic term above 15%. This does not determine the full mass tensor.')));
    options.append(shortcuts,current,numRow,dirField,sectionLabel,
        row(field(tr('点数目标','Target count'),n),auto),
        row(field(tr('起始 k','First k'),first),field(tr('结束 k','Last k'),last)),jump,problem,info);
    const mainResult=ref(el('strong','sc-em-number'),'em-result');
    const metrics=ref(tip(''),'em-metrics'),formula=ref(tip(''),'em-formula'),notes=ref(el('ul','sc-tips'),'em-warnings');
    const graph=sciencePlot(ui,{key:'em-plot',signal,onPick:({x})=>{
        if(!result)return;
        const end=result.rows.reduce((a,b)=>Math.abs(b.dk-x)<Math.abs(a.dk-x)?b:a);
        if(end.k!==result.center){center.value=end.k;role='manual';resetWindow();}
    }});
    const display=el('section','rs-card sc-box sc-em-data');
    display.append(mainResult,metrics,graph.box,formula,notes);
    const save=btn(tr('导出拟合 DAT','Save fit DAT'),'em-save',async()=>{
        if(!result)return;
        try{
            const r=await saveData('effective-mass',massDat(result));
            if(!signal.aborted)setNote(problem,r?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已保存到本机。','Saved locally.'));
        }catch(e){setNote(problem,text(e.message),true);}
    });
    const studio=btn(tr('科研绘图','Plot studio'),'em-studio',()=>{
        const m=graph.model();
        if(m)showFigureStudio(doc,{...m,kind:'effective-mass'},saveChart,panel);
    });
    actions.prepend(studio,save);main.append(options,display);
    let result,role;
    const issue=e=>errors[e.issue]||text(e.message);
    function clear(e){
        result=null;graph.set(null);save.disabled=studio.disabled=true;
        mainResult.textContent=tr('无法拟合','Fit unavailable');
        formula.textContent=metrics.textContent='';notes.hidden=true;
        setNote(problem,issue(e),true);
        problem.classList.add('is-error');
    }
    const dirText=s=>(s.labels?.[0]||'#'+s.first)+' → '+(s.labels?.[1]||'#'+s.last)+'    ·    '+s.first+'–'+s.last;
    function describe(){
        const k=center.valueAsNumber;
        const row=bands.points[k-1],valid=!!row&&Number.isInteger(band.valueAsNumber)&&band.valueAsNumber>=1&&band.valueAsNumber<=bands.nb;
        jump.disabled=!valid;
        const e=valid?bands.energies[+spin.value][(k-1)*bands.nb+band.valueAsNumber-1]-reference.offset:NaN;
        current.textContent=valid?('k = ('+row.slice(0,3).map(x=>fmt(x,6)).join(', ')+')  ·  '+fmt(e,8)+' eV'):'';
        for(const [button,r] of [[cbm,'cbm'],[vbm,'vbm'],[selected,'picked']])button.setAttribute('aria-pressed',String(role===r));
        dir.replaceChildren();dirField.hidden=true;sectionLabel.textContent='';
        const section=pathSection(path,k);
        const same=samePathSites(bands,path,k);
        dirField.hidden=same.length<2;
        for(const site of same)dir.add(new win.Option(dirText(site)+'   (#'+site.k+')',String(site.k)));
        dir.value=k;
        sectionLabel.textContent=dirText(section)+(section.unit?
            '   ·   '+tr('笛卡尔方向 ','Cartesian direction ')+'['+section.unit.map(v=>fmt(v,5)).join(', ')+']':'');
    }
    function show(){
        try{
            describe();
            const roleName=role==='picked'?'manual':role;
            result=fitBandMass({bands,path,incar,center:center.valueAsNumber,band:band.valueAsNumber,spin:+spin.value,
                first:first.valueAsNumber,last:last.valueAsNumber,offset:reference.offset,role:roleName});
            setNote(problem,'');problem.classList.remove('is-error');
            const {fit,rows,carrier,unreliable}=result;
            mainResult.classList.toggle('is-warning',unreliable);
            mainResult.textContent=({hole:tr('空穴质量','Hole mass'),electron:tr('电子质量','Electron mass'),
                curvature:tr('仅供核对的曲率质量','Curvature only. Verify')})[carrier]+'   '+fmt(unreliable?fit.mass:Math.abs(fit.mass),7)+' mₑ';
            metrics.textContent='R²  '+fmt(fit.rsq,7)+'   ·   RMS  '+fmt(fit.rms*1000,5)+' meV   ·   '+rows.length+
                tr(' 个采样点',' samples')+'    ·    Δk*  '+fmt(fit.vertex,5)+' Å⁻¹';
            formula.textContent='E (eV)  =  '+fmt(fit.a,7)+' Δk²  '+(fit.b<0?'−':'+')+' '+fmt(Math.abs(fit.b),6)+' Δk  '+
                (fit.c<0?'−':'+')+' '+fmt(Math.abs(fit.c),8)+'    ·    '+tr('有符号质量 ','Signed mass ')+fmt(fit.mass,7)+' mₑ';
            notes.replaceChildren(...result.warnings.map(k=>el('li','',warnings[k])));
            notes.hidden=!result.warnings.length;
            const x=Array.from({length:151},(_,j)=>rows[0].dk+(rows.at(-1).dk-rows[0].dk)*j/150);
            graph.set({title:tr('方向有效质量','Directional mass'),xLabel:'Δk (Å⁻¹)',yLabel:'E (eV)',
                curves:[{x,y:x.map(fit.evaluate),xUnit:'Å⁻¹',unit:'eV',color:'#228b76',label:tr('抛物线','Parabola'),ignorePick:true},
                    {x:rows.map(p=>p.dk),y:rows.map(p=>p.e),xUnit:'Å⁻¹',unit:'eV',color:'#4181db',label:'EIGENVAL',pointsOnly:true}],
                vlines:[{value:0}],hint:tr('点选实测点可移动拟合中心。','Pick a sample to recenter the fit.'),
                describe:({x,y,j,i})=>'Δk '+fmt(x,6)+' Å⁻¹   ·   '+fmt(y,8)+' eV'+(i===1?'   ·   k #'+rows[j].k+'   ·   ΔE '+fmt(rows[j].residual*1000,4)+' meV':'')});
            save.disabled=studio.disabled=false;
        }catch(e){clear(e);}
    }
    function resetWindow(){
        try{
            const {first:a,last:b}=suggestedWindow(path,center.valueAsNumber,n.valueAsNumber);
            first.value=a;last.value=b;
        }catch(e){try{describe();}catch{ /* Show the range error below. */ }clear(e);return;}
        show();
    }
    function move(s,r='picked'){
        role=r;
        center.value=s.k;band.value=s.band;spin.value=typeof s.spin==='string'?Number(s.spin==='down'):s.spin;
        resetWindow();
    }
    center.onchange=()=>{role='manual';resetWindow();};
    band.onchange=spin.onchange=()=>{role='manual';show();};
    n.onchange=resetWindow;
    first.onchange=last.onchange=show;
    dir.onchange=()=>{center.value=dir.value;role='manual';resetWindow();};
    for(const node of [first,last,n,band,center])node.oninput=()=>{save.disabled=studio.disabled=jump.disabled=true;};
    panel.showModal();
    if(picked)move(picked);
    else if(edges?.gap)move(edges.cIndex,'cbm');
    else move({k:1,band:1,spin:model.style.spin==='down'?1:0},'manual');
    return panel;
}
