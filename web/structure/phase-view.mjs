import {calculationSource as phaseBoardSource} from './calculation-source.mjs';
import {researchUI,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {pointFromCase,defaultPressure,pastePoints,normalized,assessPoints,phaseChart,phaseDat} from './phase-data.mjs';
import {phaseCurves} from './equation-state.mjs';
import {showPhaseDetails,nearestCases} from './phase-detail.mjs';
import {sciencePlot,seriesColor} from './science-plot.mjs';
import {showFigureStudio} from './figure-studio.mjs';

export function showPhaseStudy(doc,api,selected,parent){
    const ui=researchUI(doc),{el,row,field,tr,btn,dialog,select,input,ref,text}=ui;
    const names={
        badVolume:tr('检查相名、能量和正体积','Check phase names, energies and positive volumes'),
        fewVolumes:tr('每相至少需要 5 个不同体积','Use at least 5 distinct volumes per phase'),
        equalVolumes:tr('同一相包含重复体积，请筛选或合并','Remove or combine duplicate volumes in this phase'),
        unstableFit:tr('拟合存在非正体模量，检查体积范围或相变','Nonpositive bulk modulus in the fit. Review the range or phase assignment'),
        singular:tr('数据不足以稳定拟合','Poorly conditioned fit'),
        fewPressures:tr('每相至少需要两个压力点','Use at least two pressures per phase'),
        equalPressures:tr('同一相压力重复，请更改相名或取消多余点','Duplicate pressures. Rename phases or exclude repeated points'),
        overlap:tr('各相没有共同的压力区间','The phases have no shared pressure interval'),
        incomplete:tr('中断、记录不完整或来源冲突','Incomplete, failed or inconsistent output'),
        failed:tr('未收敛或达到迭代上限','Unconverged or iteration limit reached'),
        missing:tr('原子数或体积不全','Missing atom count or volume'),
        energy:tr('缺少所选能量','Selected energy unavailable'),
        convergence:tr('完成或收敛信息不足','Incomplete convergence or termination evidence'),
        composition:tr('元素组成需核实','Verify composition'),
        metadata:tr('部分参数未报告','Some settings are unreported'),
        pressure:tr('请确认输入压力的用途','Verify the purpose of applied pressure'),
        manual:tr('手动数据的单位与口径需核实','Verify units and conventions for pasted data'),
        different:tr('参数存在差异','Different settings'),
        hamiltonian:tr('泛函、势或非共线设置不同','Different functionals, potentials or noncollinear settings'),
        mode:tr('仅支持 VASP 与 CP2K 静态或优化结果','Requires static or optimized VASP or CP2K results'),
        engine:tr('不能混用不同程序或表格的能量基准','Use a single engine or one pasted energy convention'),
        formula:tr('化学计量比不同','Stoichiometry differs'),
        empty:tr('请勾选记录或粘贴数据','Check rows or paste data'),
        name:tr('填写相名，最长 64 字符','Enter phase names up to 64 characters'),
        needPressure:tr('请填入压力，或改用能量–体积拟合','Enter pressures or fit energy versus volume'),
        smearing:tr('TOTEN 包含展宽贡献，核对占据设置','TOTEN includes smearing contributions. Check occupations'),
        tooMany:tr('最多比较 16 个相、3000 条记录','Compare up to 16 phases and 3000 records')
    };
    const message=k=>names[k]||k;
    const {panel,main,actions,signal}=dialog('sc-phase',tr('高压相稳定性','High-pressure phase stability'),
        tr('每原子静态焓 · H = E + P V / 160.2176634，P 用 GPa，V 用 Å³，E 和 H 用 eV。','Static enthalpy per atom · H = E + P V / 160.2176634 with GPa, Å³ and eV.'),parent);
    const tip=s=>el('p','rs-sub',s);
    const card=(...items)=>{const b=el('section','rs-card sc-box');b.append(...items);return b;};
    const notice=ref(el('p','rs-note'),'phase-notice'),hint=ref(el('p','sc-alert'),'phase-review');
    notice.setAttribute('role','status');
    const samples=selected.map(pointFromCase);
    let rows=samples,info,result,offset=0,dirty=false;
    const checked=input('checkbox','phase-accept');
    const accept=field(tr('我已核对物相、计算参数、收敛与压力来源','I verified phase, settings, convergence and pressure sources'),checked);
    const method=select('phase-method',[['measured',tr('按压力点比较焓','Measured pressure · H(P)')],['eos',tr('三阶 Birch–Murnaghan','Birch–Murnaghan (3rd order)')],['ev',tr('仅查看 E–V 数据','E–V points only')]]);
    const energy=select('phase-energy',[['sigma0','VASP · E(σ→0)'],['noEntropy',tr('VASP · 无熵能量','VASP · without entropy')],['toten','VASP · TOTEN']]);
    const energyField=field(tr('能量口径','Energy convention'),energy);
    const source=select('phase-pressure',[['auto',tr('优先非零输入压力','Prefer nonzero applied pressure')],['target',tr('输入 / 目标压力','Applied or target pressure')],['pressure',tr('输出压力','Reported pressure')]]);
    const low=input('number','phase-min',{step:'any',placeholder:tr('自动','Auto')});
    const high=input('number','phase-max',{step:'any',placeholder:tr('自动','Auto')});
    const shared=field(tr('压力来源','Pressure source'),source);
    const restorePressure=btn(tr('清除手填压力','Reset manual pressures'),'phase-restore-pressure',()=>setPressures(true),'plain');
    const refName=select('phase-reference',[]);
    const bounds=row(field('P min (GPa)',low),field('P max (GPa)',high));
    const sourceCard=el('details','sc-fold');
    const manual=ref(el('textarea','sc-paste'),'phase-text');
    const tableError=ref(el('p','rs-note'),'phase-table-error');
    tableError.hidden=true;tableError.setAttribute('role','alert');
    manual.setAttribute('aria-label',tr('粘贴物相数据','Paste phase data'));
    manual.spellcheck=false;manual.placeholder='A   10   7.18   -8.142\nA   20   6.70   -8.005\nB   10   6.62   -8.093\nB   20   6.25   -7.997';
    const basis=select('phase-basis',[['atom',tr('每原子','Per atom')],['cell',tr('每晶胞','Per cell')]]);
    const pUnit=select('phase-p-unit',['GPa','kbar','bar'].map(t=>[t,t]));
    const vUnit=select('phase-v-unit',[['A3','Å³'],['bohr3','bohr³']]);
    const eUnit=select('phase-e-unit',['eV','Ha','Ry'].map(t=>[t,t]));
    sourceCard.append(el('summary','',tr('粘贴一组 E–V 或 P–V–E 数据','Paste E–V or P–V–E data')),
        tip(tr('每行填写相名、压力、体积、能量。按晶胞输入时，第五列填原子数。末列可附化学式。相名不含空格。缺少压力用 -，从电子表格复制时也可留空压力列。','Enter phase, pressure, volume and energy. For cell totals add the atom count in column 5. An optional formula goes last. Avoid spaces in names. Use - for missing pressure or leave its spreadsheet cell empty.')),
        row(basis,pUnit,vUnit,eUnit),manual,tableError,row(btn(tr('使用表格','Use table'),'phase-use',loadTable),btn(tr('返回算例数据','Use scanned cases'),'phase-cases',()=>{rows=samples;dirty=false;sourceCard.open=false;offset=0;update(true);})));
    const help=el('details','sc-fold');
    help.append(el('summary','',tr('压力和能量怎么选？','Which energy and pressure?')),
        tip(tr('只比较同一组成、相同计算口径的静态点。检查势、泛函、磁态、截断、k 点密度和收敛。相名相同的点归入一条曲线。','Use the same composition and energy convention. Compare potentials, functional, spin, cutoff, k density and convergence. A shared phase name groups points on one curve.')),
        tip(tr('VASP 默认用 E(σ→0)。PSTRESS 也可能用于 Pulay 应力修正，输出 external pressure 可能是残余量。请核实压力列，可逐行输入实际外压。程序忽略已经加过 PV 的焓行。CP2K 使用势能，自动换算 Ha 和 bar。','VASP defaults to E(σ→0). PSTRESS may correct Pulay stress and external pressure may be residual. Check the pressure column or type applied pressures. Printed enthalpies are excluded. CP2K uses potential energy with Ha and bar converted automatically.')),
        tip(tr('按压力点比较时，先逐点求 H，再在各相共有压力范围内线性插值。拟合模式只用 E–V，在观测体积范围内由 −dE/dV 得 P。没有外推。候选交点按焓差变号筛查，可能遗漏相切或过近的交点。结果未添加零点能、振动或有限温度自由能。','Measured mode interpolates pointwise H over the shared pressure range. The fit uses E–V alone and P = −dE/dV inside the sampled volume range. Sign changes can miss tangencies and closely spaced crossings. No zero-point, vibrational or finite-temperature free energies are added.')));
    const start=btn(tr('计算与绘图','Calculate and plot'),'phase-run',calculate,'primary');
    const count=ref(el('strong','sc-count'),'phase-count');
    const pick=btn(tr('全选可用','Select usable'),'phase-all',()=>{for(const r of rows)r.use=!r.faults.length;update(true);},'plain');
    const none=btn(tr('全不选','Clear selection'),'phase-none',()=>{for(const r of rows)r.use=false;update(true);},'plain');
    const target=input('text','phase-group',{maxLength:64,placeholder:tr('统一相名','Group name')});
    const group=btn(tr('命名勾选行','Name checked rows'),'phase-name',()=>{
        if(!target.value.trim())return setNote(notice,names.name,true);
        for(const r of rows)if(r.use)r.phase=target.value.trim();
        update(true);
    });
    const host=ref(el('div','rs-table-box sc-table'),'phase-table');
    const previous=btn(tr('上一页','Previous'),'phase-prev',()=>{offset=Math.max(0,offset-60);render();},'plain');
    const next=btn(tr('下一页','Next'),'phase-next',()=>{offset+=60;render();},'plain');
    const page=el('span','rs-sub');
    const inputs=card(row(count,pick,none,target,group),host,row(previous,page,next),hint,accept);
    const parameters=card(field(tr('计算方法','Method'),method),energyField,shared,restorePressure,bounds,field(tr('相对焓基准相','Reference phase'),refName),start,sourceCard,help);
    const setup=el('div','sc-phase-grid');setup.append(inputs,parameters);
    const view=select('phase-view',[['delta',tr('相对焓 ΔH–P','Relative enthalpy ΔH–P')],['h',tr('静态焓 H–P','Static enthalpy H–P')],['ev',tr('能量 E–V','Energy E–V')],['v',tr('体积 V–P','Volume V–P')]]);
    const edit=btn(tr('返回数据与设置','Data and settings'),'phase-edit',()=>{display(false);start.focus();},'plain');
    const plot=sciencePlot(ui,{key:'phase-plot',signal,onPick:hit=>{
        const name=hit.c.key,a=nearestCases(result,name,hit.x,view.value)[0];
        const second=result.keys.length>1?(name===result.ref?result.keys.find(k=>k!==name):result.ref):null;
        const points=[a];if(second)points.push(nearestCases(result,second,hit.x,view.value)[0]);
        showPhaseDetails(doc,api,panel,points,(view.value==='ev'?'V ≈ ':'P ≈ ')+fmt(hit.x,7)+(view.value==='ev'?' Å³':' GPa'));
    }});
    const crossings=ref(el('div','sc-list'),'phase-changes'),fits=ref(el('div','sc-list'),'phase-fits');
    const label=el('p','rs-sub');
    const graph=card(row(edit,view),label,plot.box);
    const summary=card(el('h3','',tr('交点与拟合','Crossings and fits')),crossings,fits,tip(tr('交点仅为静态焓候选。请在交点附近加密计算并检查动力学稳定性。','Crossings are static candidates. Sample nearby pressures and verify dynamical stability.')));
    const results=el('div','sc-phase-grid');results.append(graph,summary);
    const save=btn(tr('导出 DAT','Export DAT'),'phase-dat',async()=>{
        try{await api.save('phase-stability.dat',phaseDat(result,info));}catch(e){setNote(notice,text(e.message),true);}
    });
    const studio=btn(tr('科研绘图','Plot studio'),'phase-studio',()=>{
        const m=plot.model();
        if(!m)return;
        const dataset=result,mode=view.value;
        const boardFrame=async(ci,i,signal)=>{
            const c=m.curves[ci];if(!c)return;
            const sample=nearestCases(dataset,c.key,c.x[i],mode)[0],src=sample?.sourceRow;
            if(src?.engine!=='VASP'||!src.phaseData?.positions)return;
            const reader=phaseBoardSource(api);
            try{
                const runs=await reader.read(src,signal,{trace:{phaseFrame:src.segment}});
                const frame=runs.find(r=>r.segment===src.segment)?.phaseFrame;
                const actual=mode==='ev'?'V = '+fmt(sample.v,6)+' Å³':Number.isFinite(sample.p)?'P = '+fmt(sample.p,6)+' GPa':'V = '+fmt(sample.v,6)+' Å³';
                return {frame,label:c.key+tr(' · 实测 ',' · sampled ')+actual};
            }finally{reader.stop();}
        };
        showFigureStudio(doc,{...m,boardFrame,kind:'phase-stability'},api.saveChart,panel);
    });
    actions.prepend(studio,save);main.append(notice,setup,results);
    function display(on){
        save.hidden=studio.hidden=results.hidden=!on;setup.hidden=on;
        if(on)plot.redraw();
    }
    function loadTable(){
        try{
            rows=pastePoints(manual.value,{basis:basis.value,energyUnit:eUnit.value,volumeUnit:vUnit.value,pressureUnit:pUnit.value});
            offset=0;dirty=false;sourceCard.open=false;
            if(rows.some(r=>r.p==null))method.value='eos';
            update(true);
        }catch(e){
            dirty=true;update();
            const detail=e.detail==='cellCount'?
                tr('第 5 列像是原子数。若体积和能量是整胞值，请选择「每晶胞」。','Column 5 looks like an atom count. Choose Per cell for whole-cell volumes and energies.'):
                e.detail==='missing'?tr('缺少必填列，请核对相名、体积、能量及每晶胞模式的原子数。','Check for missing phase, volume, energy or atom count for cell totals.'):
                tr('请检查数值、列顺序和化学式。','Check numbers, column order and the formula.');
            const note=e.line?tr('第 '+e.line+' 行 · ','Line '+e.line+' · ')+detail:message(e.message);
            setNote(tableError,note,true);setNote(notice,'');
            sourceCard.open=true;
            manual.setAttribute('aria-invalid','true');
            manual.focus();
            if(e.line){
                let begin=0;
                for(let i=1;i<e.line;i++)begin=manual.value.indexOf('\n',begin)+1;
                const end=manual.value.indexOf('\n',begin);
                manual.setSelectionRange(begin,end<0?manual.value.length:end);
            }
        }
    }
    function update(full=false){
        setNote(notice,'');result=null;checked.checked=false;
        setNote(tableError,'');manual.removeAttribute('aria-invalid');
        info=assessPoints(rows,{method:method.value,quantity:energy.value});
        energyField.hidden=!rows.some(r=>r.engine==='VASP');
        shared.hidden=rows!==samples;
        restorePressure.hidden=rows!==samples||!rows.some(r=>r.pressureField==='manual');
        if(dirty) setNote(notice,tr('表格或单位已修改。请点击「使用表格」重新载入，或返回算例数据。','Table or units changed. Choose Use table to reload or return to scanned cases.'),true);
        bounds.hidden=method.value==='ev';
        count.textContent=info.points.length+' / '+rows.length+tr(' 条记录',' records');
        const before=refName.value;
        const phases=[...new Set(info.points.map(r=>r.phase))];
        refName.replaceChildren(...phases.map(p=>new doc.defaultView.Option(p,p)));
        if(phases.includes(before))refName.value=before;
        hint.textContent=[...info.block,...info.review].map(message).join(' · ')+(info.mismatches.length?' ('+info.mismatches.join(', ')+')':'');
        hint.classList.toggle('is-error',!!info.block.length);hint.hidden=!hint.textContent;
        accept.hidden=!info.review.length;
        start.disabled=dirty||!!info.block.length;
        if(full)render();
    }
    function render(){
        const table=el('table','rs-table');
        const head=table.createTHead().insertRow();
        for(const s of [tr('用','Use'),tr('相名','Phase'),'P (GPa)','V (Å³)','E (eV)','H (eV)',tr('核查','Checks'),
            tr('来源','Source'),'N',tr('组成','Formula'),tr('输入 P','Target P'),tr('输出 P','Reported P'),'SCF',tr('优化','Optimization'),
            'ENCUT / Ry','k','XC','POTCAR'])head.append(el('th','',s));
        const body=table.createTBody();
        for(const [i,r] of rows.slice(offset,offset+60).entries()){
            const line=body.insertRow();
            const use=input('checkbox','phase-check',{checked:r.use,disabled:!!r.faults.length});
            const title=input('text','phase-label',{value:r.phase,maxLength:64});
            const pressure=input('number','phase-p',{step:'any',value:Number.isFinite(r.p)?r.p:''});
            for(const [k,ctrl] of [use,title,pressure].entries()){
                ctrl.setAttribute('aria-label',head.cells[k].textContent+' '+(i+offset+1));line.insertCell().append(ctrl);
            }
            const v=line.insertCell(),e=line.insertCell(),h=line.insertCell(),quality=line.insertCell();
            const src=r.sourceRow,d=src?.phaseData;
            const status=key=>({converged:tr('收敛','Converged'),unknown:tr('待核','Check'),limit:tr('达上限','Limit'),unconverged:tr('未收敛','Unconverged')})[key]||'—';
            const origin=line.insertCell();
            const open=btn(r.source,'phase-source',()=>{
                showPhaseDetails(doc,api,panel,[normalized(r,energy.value)],r.source);
            },'plain');
            open.disabled=!src;open.title=r.source;origin.append(open);
            for(const value of [r.atoms,r.formula,fmt(d?.target),fmt(d?.pressure),status(src?.scf),status(src?.optimization),
                src?.cutoff?src.cutoff+(r.engine==='VASP'?' eV':' Ry'):'',d?.mesh,d?.method,d?.potentials]){
                const c=line.insertCell();c.textContent=value||'—';c.title=c.textContent;
            }
            const refresh=()=>{
                const s=normalized(r,energy.value);
                v.textContent=fmt(s.v,8);e.textContent=fmt(s.e,10);h.textContent=fmt(s.h,10);
                const flags=r.faults.length?r.faults:r.review;
                quality.textContent=flags.length?r.faults.length?message(flags[0]):tr('需核对','Check'):tr('可用','Usable');
                quality.title=flags.map(message).join(' · ');
                quality.className=flags.length?r.faults.length?'rs-problem':'sc-caution':'sc-valid';
                line.classList.toggle('sc-unselected',!r.use);
                pressure.title=(r.pressureField==='target'?d?.targetSource:r.pressureField==='pressure'?tr('输出压力','Reported pressure'):
                    r.pressureField==='input'?tr('表格压力','Table input'):tr('手动压力','Manual pressure'))||'—';
                pressure.dataset.pressureSource=r.pressureField||'';
                pressure.classList.toggle('sc-manual-p',r.pressureField==='manual');
            };
            use.onchange=()=>{r.use=use.checked;update();refresh();};
            title.oninput=()=>{r.phase=title.value;update();};
            pressure.oninput=()=>{r.p=pressure.valueAsNumber;r.pressureField='manual';update();refresh();};
            refresh();
        }
        host.replaceChildren(table);
        previous.disabled=!offset;next.disabled=offset+60>=rows.length;
        previous.hidden=next.hidden=rows.length<=60;
        page.textContent=rows.length>60?(offset+1)+'–'+Math.min(rows.length,offset+60)+' / '+rows.length:
            tr('V、E、H 均按每原子显示。横向滚动核对输出、收敛与计算设置。','V, E and H are per atom. Scroll horizontally to review sources and calculation settings.');
    }
    function calculate(){
        if(dirty||info.block.length)return;
        if(info.review.length && !checked.checked){
            setNote(notice,tr('请先核对并勾选表格下方的确认项。','Review the rows and confirm below the table first.'),true);
            checked.focus();return;
        }
        try{
            const bound=c=>c.value==='' && !c.validity.badInput?undefined:c.valueAsNumber;
            result=phaseCurves(info.points,{method:method.value,reference:refName.value,min:bound(low),max:bound(high)});
            display(true);setNote(notice,'');
            for(const o of view.options)o.disabled=result.method==='ev' && o.value!=='ev';
            view.value=result.method==='ev'?'ev':result.keys.length===1?'h':'delta';
            fits.replaceChildren();crossings.replaceChildren();
            for(const a of result.crossings.slice(0,120)){
                const active=a.stable?tr('最低焓候选','Lowest H'):tr('有其他低焓相','Above lower phase');
                const candidate=btn(fmt(a.p,8)+' GPa   ·   '+a.before+' → '+a.after,'phase-crossing',()=>{
                    const pair=[a.before,a.after].map(n=>nearestCases(result,n,a.p,'h')[0]);
                    showPhaseDetails(doc,api,panel,pair,fmt(a.p,8)+' GPa · '+active);
                },'sc-cross');
                candidate.append(el('small','',active+' · ΔV '+fmt(a.deltaV,6)+' Å³'));
                crossings.append(candidate);
            }
            if(!result.crossings.length)crossings.append(tip(result.keys.length<2?tr('需要第二个相才能比较交点。','A second phase is needed for crossings.'):
                result.method==='ev'?tr('只查看实测数据。','Showing measured points only.'):
                tr('共同区间内未见焓差变号。','No sign change in the shared range.')));
            if(result.crossings.length>120)crossings.append(tip(tr('仅列前 120 项，DAT 含全部交点。','First 120 shown. DAT includes all crossings.')));
            if(result.method==='eos')for(const [name,m] of result.models){
                const eq=m.eq,stats=el('section','sc-fit');
                stats.append(el('strong','',name),tip('RMSE  '+fmt(m.rms*1000,5)+' meV · '+fmt(m.pmin,5)+' – '+fmt(m.pmax,5)+' GPa'));
                if(eq)stats.append(tip('B₀  '+fmt(eq.b0,7)+' GPa    ·    B′  '+fmt(eq.derivative,5)),
                    tip('V₀  '+fmt(eq.v0,7)+' Å³    ·    E₀  '+fmt(eq.e0,8)+' eV'));
                else stats.append(tip(tr('采样范围未覆盖零压平衡体积，未报告零压参数。','Zero pressure lies outside the fit. Equilibrium parameters withheld.')));
                fits.append(stats);
            }
            draw();
        }catch(e){setNote(notice,(e.phase?e.phase+' · ':'')+message(e.code||e.message),true);}
    }
    function draw(){
        if(!result)return;
        const ev=view.value==='ev';
        const axes={ev:'E (eV / atom)',delta:'ΔH (meV / atom)',h:'H (eV / atom)',v:'V (Å³ / atom)'};
        label.textContent=ev?tr('圆点为实际数据。单击查看对应结构。','Dots are measured samples. Click to inspect the corresponding structure.'):
            fmt(result.lo,7)+' – '+fmt(result.hi,7)+' GPa  ·  '+tr('基准相 ','Reference ')+result.ref+
            tr(' · 单击曲线查看附近实际算例。',' · Click a curve to inspect nearby cases.');
        const curves=phaseChart(result,view.value).map(c=>({...c,color:seriesColor(c.index),markers:c.kind==='measure',
            pointsOnly:c.kind==='measure' && result.method==='eos',width:1.9}));
        plot.set({curves,title:view.selectedOptions[0].textContent,xLabel:ev?'V (Å³ / atom)':'P (GPa)',yLabel:axes[view.value],
            hlines:view.value==='delta'?[{value:0}]:[],
            vlines:ev?[]:result.crossings.filter(c=>c.stable).slice(0,25).map(c=>({value:c.p,color:'#1b9b7a'})),
            describe:({x,y,c})=>c.key+' · '+fmt(x,8)+(ev?' Å³':' GPa')+' · '+fmt(y,9)+(view.value==='delta'?' meV':view.value==='v'?' Å³':' eV')});
    }
    function setPressures(clear){
        if(rows!==samples)return;
        for(const r of rows){
            if(!clear && r.pressureField==='manual')continue;
            const d=r.sourceRow?.phaseData;
            r.pressureField=source.value==='auto'?defaultPressure(d):source.value;
            r.p=d?.[r.pressureField];
        }
        update(true);
        if(!clear && !restorePressure.hidden)setNote(notice,tr('已保留高亮显示的手填压力。','Highlighted manual pressures were kept.'));
    }
    source.onchange=()=>setPressures(false);
    for(const control of [manual,basis,eUnit,pUnit,vUnit])control.addEventListener('input',()=>{
        if(rows===samples && !manual.value.trim())return;
        dirty=true;update();
    });
    method.onchange=()=>update();energy.onchange=()=>update(true);view.onchange=draw;
    checked.onchange=()=>setNote(notice,'');
    display(false);update(true);
    if(!samples.length)sourceCard.open=true;
    panel.showModal();return panel;
}
