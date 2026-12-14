import {researchUI,setNote,prettyNumber} from './research-ui.mjs';
import {showCustomReactionEnergy} from './custom-reaction-energy-view.mjs';
import {adsorptionCaseName,adsorptionFormula} from './adsorption-energy.mjs';
import {reactionLabels,reactionSpecies,calculateReactionFreeEnergy,reactionExample,
    reactionFreeEnergyDat,reactionFreeEnergySvg} from './reaction-free-energy.mjs';

export function showReactionFreeEnergy(doc,api={},parent) {
    return showCustomReactionEnergy(doc,api,parent,()=>showCO2RRTemplate(doc,api,parent));
}

function showCO2RRTemplate(doc,api,parent) {
    const ui=researchUI(doc),{el,row,field,dialog,select,input,btn,ref,tr,text,win}=ui;
    const {panel,actions,main,signal}=dialog('rs-reaction-energy',tr('CO₂RR 反应自由能图','CO₂RR free-energy diagram'),
        tr('Cu 表面 · 计算氢电极（CHE）· 仅分析输入，不提交计算','Cu surface · Computational hydrogen electrode (CHE) · Analysis only'),parent);
    const selected=(api.rows??[]).map((r,index)=>({r,index})).filter(v=>v.r.engine==='VASP');
    const cases=selected.slice(0,256);
    const note=(zh,en)=>el('p','rs-sub',tr(zh,en));
    const number=(key,width=100)=>{
        const node=input('number','che-'+key,{step:'any',required:true});
        node.style.width=width+'px';return node;
    };
    const options=(key,entries)=>select('che-'+key,[['',tr('请选择','Choose')],...entries]);
    const card=()=>{
        const section=el('section','rs-card');
        Object.assign(section.style,{display:'grid',gap:'8px',minWidth:'0',flexShrink:'0'});
        return section;
    };
    const fmt=n=>prettyNumber(Math.abs(n)<1e-9?0:n,7);
    const params=card(), data=card(),resultBox=ref(card(),'che-results');
    const endpoint=select('che-path',[['co',tr('脱附 CO(g)','Release CO(g)')],['bound',tr('止于 *CO','Stop at *CO')],
        ['cho',tr('继续至 *CHO','Continue to *CHO')]]);
    const adsorbed=input('checkbox','che-adsorbed');
    const water=options('water',[['liquid','H₂O(l), a=1'],['gas','H₂O(g), 1 bar']]);
    const conventional=options('energy',[['sigma0','VASP · E(σ→0)'],['noEntropy',tr('VASP · 无熵能量','VASP · without entropy')],
        ['electronic',tr('手工 · 一致电子能','Manual · electronic')]]);
    const entropy=options('entropy',[['TS_eV','+TS (eV)'],['eV/K','S (eV/K)'],['J/mol/K','S (J/mol/K)']]);
    const T=number('temperature'),ph=number('ph'),potential=number('potential');
    const scale=options('scale',[['RHE','RHE'],['SHE','SHE']]);
    const example=btn(tr('填入合成示例','Load synthetic example'),'che-example',()=>load(true),'plain');
    const clear=btn(tr('清空','Clear'),'che-clear',()=>load(false),'plain');
    const demoNote=ref(note('合成示例或其修改版，非实际计算结果。请清空后再录入真实数据。',
        'Synthetic example or derivative. Clear before entering real data.'),'che-demo');
    const route=ref(el('strong'),'che-route');
    const guide=ref(note('① 选路径和水参考，设定温度、pH、电位与参比。② 填电子能和各项修正。③ 核对后生成图，导出 DAT 或 SVG。',
        '① Choose path, water reference, T, pH, potential and scale. ② Supply energies and corrections. ③ Review, plot and export DAT or SVG.'),'che-guide');
    params.append(guide,row(field(tr('终点','Endpoint'),endpoint),field(tr('单列 *CO₂ 吸附步','Include *CO₂ adsorption'),adsorbed),
        field(tr('水参考','Water'),water),example,clear),route,demoNote,
        row(field('T (K)',T),field('pH',ph),field('U (V)',potential),field(tr('参比','Scale'),scale),
            field(tr('电子能','E convention'),conventional),field(tr('熵输入','Entropy column'),entropy)),
        note('气体均为 1 bar。每消耗 1 对 H⁺/e⁻，ΔG 加 U_RHE（eV）。U_RHE = U_SHE + kBT ln(10) × pH；RHE 不再加 pH 项。',
            'Gases: 1 bar. Each consumed H⁺/e⁻ pair adds U_RHE in eV. U_RHE = U_SHE + kBT ln(10) × pH; no extra pH term on RHE.'));
    const table=el('table','rs-table'),head=table.createTHead().insertRow();
    for(const name of [tr('物种','Species'),tr('电子能来源','E source'),'E (eV)','ZPE (eV)','ΔHₜₕ (eV)','S / +TS',
        tr('其他 ΔG (eV)','Other ΔG (eV)'),'G (eV)'])head.append(el('th','',name));
    const body=table.createTBody(), grid=ref(el('div','rs-table-box'),'che-inputs');
    Object.assign(grid.style,{flex:'none',maxHeight:'440px',minWidth:'0'});
    grid.append(table);
    const sourceOptions=[['',tr('手工','Manual')],...cases.map(({r,index})=>[String(index),
        (index+1)+' · '+adsorptionCaseName(r)+' #'+(r.segment??1)+' · '+adsorptionFormula(r)])];
    const controls=new Map();
    for(const [key,label] of Object.entries(reactionLabels)) {
        const line=body.insertRow(),name=line.insertCell();
        line.dataset.species=key;name.textContent=label;
        const source=select('che-'+key+'-source',sourceOptions);
        source.setAttribute('aria-label',label+tr(' 电子能来源',' energy source'));
        source.style.maxWidth='154px';source.disabled=!cases.length;
        const open=btn(tr('源','Open'),'che-'+key+'-open',()=>{
            const r=source.value===''?null:api.rows[Number(source.value)];
            if(!r?.path || typeof api.open!=='function')return;
            panel.close();parent?.close?.();api.open(r.engine,r.path);
        },'plain');
        line.insertCell().append(source,open);
        const inputs={};
        for(const field of ['E','ZPE','dH','S','extra']) {
            const node=number(key+'-'+field,field==='E'?118:86);
            node.setAttribute('aria-label',label+' '+field);
            line.insertCell().append(node);inputs[field]=node;
        }
        const total=line.insertCell();
        controls.set(key,{line,name,source,open,inputs,total,manual:''});
    }
    const confirm=input('checkbox','che-confirm');
    const run=btn(tr('生成自由能图','Plot free energy'),'che-run',calculate,'primary');
    const warning=ref(el('p','rs-note'),'che-note');warning.setAttribute('role','status');
    const sourceHint=ref(el('p','rs-sub'),'che-sources');
    sourceHint.textContent=cases.length ? tr('可绑定 VASP：','Available VASP: ')+cases.length+' / '+selected.length+
        tr('。选 VASP 能量口径后逐行绑定纯 Cu 基底各态或单分子。只读 E，不导入修正。',
            '. Choose a VASP convention and link pure Cu surface states or individual molecules. Links provide E only, not corrections.') :
        tr('当前为手工输入。要绑定电子能，请在「多算例汇总」勾选 VASP 结果，再从那里打开此图。',
            'Manual input. To link energies, check VASP results in Case summary and open this diagram there.');
    if(selected.length>cases.length) sourceHint.textContent+=' '+tr('仅列前 256 条，可返回缩小范围。','Only the first 256 are listed. Narrow the selection in Case summary.');
    if(cases.some(({r})=>r.path && !r.error) && typeof api.open==='function')
        sourceHint.textContent+=' '+tr('点「源」会关闭此图和汇总，未导出的输入不会保留。','Open leaves both views and discards unsaved inputs.');
    const remaining=ref(el('span','rs-sub'),'che-remaining');
    const locate=btn(tr('定位首个缺项','Go to first gap'),'che-locate',()=>firstGap?.focus(),'plain');
    let firstGap;
    data.append(sourceHint,note('每个表面态填整胞，每个分子填单分子。G = E + ZPE + ΔHₜₕ − TS + 其他 ΔG。E 不含 ZPE；ΔHₜₕ = H_corr − ZPE。若用热修正结果，不要再加 G_corr。空白不等于 0；确认不计的项请填 0。',
        'Use a whole surface cell or one molecule. G = E + ZPE + ΔHₜₕ − TS + other ΔG. E excludes ZPE; ΔHₜₕ = H_corr − ZPE. Never add G_corr again. Blank is not zero; enter 0 only for deliberately omitted terms.'),
        row(remaining,locate),grid,note('H₂ 填整分子，程序按反应取用。液水相态与溶剂修正需自行计入，气相 H₂O 单点能不能代表液水。改变温度或熵单位后需重核修正。',
            'Enter a whole H₂ molecule; the calculation applies stoichiometry. Supply phase and solvation corrections: a gas H₂O energy alone is not liquid water. Recheck corrections after T or entropy unit changes.'),
        row(field(tr('已核对各态基底、组成、设置、温度和参考态；电子能与修正未重复计算',
            'I verified slab, composition, settings, T, references and no double counting'),confirm),run),warning);
    const save=btn(tr('导出 DAT','Export DAT'),'che-save',()=>write('dat'));
    const svg=btn(tr('导出 SVG','Export SVG'),'che-svg',()=>write('svg'));
    actions.prepend(save,svg);save.hidden=svg.hidden=!api.save;
    main.append(params,data,resultBox,note('CHE 方法：Nørskov 等，J. Phys. Chem. B (2004)，DOI 10.1021/jp047349j。示意连接线不是势垒，不能由此判断选择性。',
        'CHE: Nørskov et al., J. Phys. Chem. B (2004), DOI 10.1021/jp047349j. Connectors are not kinetic barriers or selectivity predictions.'));
    let result,chart,demo=false,saving=false,dirty=false;
    actions.prepend(btn(tr('自定义路径','Custom path'),'che-custom',()=>{
        if(dirty&&!win.confirm(tr('切回自定义将丢弃当前未保存输入，继续？','Discard current unsaved inputs and switch to a custom path?')))return;
        panel.close();showReactionFreeEnergy(doc,api,parent);
    },'plain'));
    const keys=()=>reactionSpecies(endpoint.value,adsorbed.checked);
    function enable() {save.disabled=svg.disabled=!result || saving;}
    function update() {
        const used=keys();
        // Count empty fields on the active path only. Scientific validation stays in the calculator.
        let gaps=0,firstLabel='';
        firstGap=null;
        const missing=(node,label)=>{
            if(!firstGap){firstGap=node;firstLabel=label;}
            gaps++;
        };
        for(const [node,label] of [[water,tr('水参考','Water')],[T,'T'],[ph,'pH'],[potential,'U'],
            [scale,tr('参比','Scale')],[conventional,tr('电子能口径','E convention')],[entropy,tr('熵输入','Entropy')]])
            if(node.value==='')missing(node,label);
        demoNote.hidden=!demo;
        route.textContent='* + CO₂(g) → '+(adsorbed.checked?'*CO₂ → ':'')+'*COOH → *CO'+
            (endpoint.value==='cho'?' → *CHO':endpoint.value==='co'?' → * + CO(g)':'');
        head.cells[5].textContent=entropy.value?entropy.selectedOptions[0].textContent:'S / +TS';
        for(const [key,c] of controls) {
            c.line.hidden=!used.includes(key);c.total.textContent='—';
            if(key==='water')c.name.textContent=water.value==='liquid'?'H₂O(l)':water.value==='gas'?'H₂O(g)':'H₂O';
            const bound=c.source.value!=='';
            if(bound) {
                const r=api.rows[Number(c.source.value)];
                if(!c.inputs.E.disabled)c.manual=c.inputs.E.value;
                c.inputs.E.value=r.phaseData?.energies?.[conventional.value]??'';
                c.source.title=[c.source.selectedOptions[0].textContent,r.step!=null && tr('步 ','Step ')+r.step,
                    r.phaseData?.sourceLine && 'L'+r.phaseData.sourceLine].filter(Boolean).join(' · ');
                c.open.hidden=!r.path || !!r.error || typeof api.open!=='function';
                c.open.title=tr('打开源输出：','Open original output: ')+c.source.title;
                c.open.setAttribute('aria-label',c.name.textContent+' · '+c.open.title);
            } else {
                if(c.inputs.E.disabled)c.inputs.E.value=c.manual;
                c.open.hidden=true;c.source.title='';
            }
            c.inputs.E.disabled=bound;
            const unavailable=bound && !c.inputs.E.value;
            c.inputs.E.placeholder=unavailable?tr('未取到 E','E unavailable'):'';
            c.inputs.E.title=unavailable?tr('请核对能量口径，或改选来源。','Check the energy convention or change the source.'):'';
            if(c.line.hidden)continue;
            for(const [field,node] of Object.entries(c.inputs)) {
                if(node.value!=='')continue;
                const column=field==='dH'?'ΔHₜₕ':field==='extra'?tr('其他 ΔG','Other ΔG'):field==='S'?head.cells[5].textContent:field;
                missing(node.disabled?c.source:node,c.name.textContent+' · '+column+(node.disabled?' · '+node.title:''));
            }
        }
        locate.hidden=!gaps;
        remaining.textContent=tr('当前路径 ','Active path: ')+used.length+tr(' 个物种 · ',' species · ')+
            (gaps?tr('待填 ','Missing: ')+gaps+tr(' 项，首项：','; first: ')+firstLabel:
                tr('已填齐，生成时再核查数值与算例。','Fields filled. Plotting will validate values and cases.'));
    }
    function invalidate(event) {
        if(event && event.target!==confirm){confirm.checked=false;dirty=true;}
        result=chart=undefined;
        resultBox.hidden=true;resultBox.replaceChildren();setNote(warning,'');enable();update();
    }
    for(const group of [params,data]) {
        group.addEventListener('input',invalidate);
        group.addEventListener('change',invalidate);
    }
    function load(sample) {
        if(dirty && !win.confirm(tr('替换当前表格中的输入？','Replace the current inputs?')))return;
        const x=sample?reactionExample():{};
        demo=sample;dirty=false;
        endpoint.value=x.path??'co';adsorbed.checked=x.adsorbedCO2??false;
        for(const [field,value] of [[T,x.temperatureK],[ph,x.pH],[potential,x.potentialV],[scale,x.scale],
            [water,x.waterPhase],[conventional,x.energyKey],[entropy,x.entropyUnit]])field.value=value??'';
        for(const [key,c] of controls) {
            c.source.value='';c.inputs.E.disabled=false;c.manual='';
            for(const [name,node] of Object.entries(c.inputs))node.value=x.species?.[key]?.[name]??'';
        }
        confirm.checked=false;invalidate();
    }
    function read() {
        const species={};
        for(const key of keys()) {
            const c=controls.get(key),values={};
            for(const [field,node] of Object.entries(c.inputs)) {
                if(field==='E' && c.source.value!=='') values.caseIndex=Number(c.source.value);
                else values[field]=node.valueAsNumber;
            }
            species[key]=values;
        }
        return {path:endpoint.value,adsorbedCO2:adsorbed.checked,temperatureK:T.valueAsNumber,pH:ph.valueAsNumber,
            potentialV:potential.valueAsNumber,scale:scale.value,waterPhase:water.value,energyKey:conventional.value,
            energyUnit:'eV',entropyUnit:entropy.value,species,confirmed:confirm.checked,demo};
    }
    const errors={
        number:tr('请输入有效数值，空白不视为 0。温度 1–5000 K，pH −5 至 20，电位 ±10 V 内；ZPE、S 和 TS 不能为负。',
            'Enter a value; blanks are not 0. T: 1–5000 K, pH: −5 to 20, potential ±10 V; ZPE, S and TS must be nonnegative.'),
        case:tr('该算例未正常结束、未确认收敛或不适用。','Case incomplete, unconverged or unsuitable.'),
        caseEnergy:tr('请选择该算例已报告的 VASP 能量口径，或切换手工输入。','Choose a reported VASP energy convention or switch to manual entry.'),
        composition:tr('元素计数与绑定物种不符，或不是纯 Cu 基底。','Element counts do not match this species or a pure Cu slab.'),
        mismatch:tr('绑定算例的组成或设置不一致。','Linked cases have incompatible compositions or settings.'),
        units:tr('请选择熵输入单位。','Choose entropy units.'),scale:tr('请选择 RHE 或 SHE。','Choose RHE or SHE.'),
        electronic:tr('请选择电子能口径。','Choose an energy convention.'),water:tr('请选择水参考态。','Choose a water reference.'),
        review:tr('请核对并勾选确认项。','Review and confirm the inputs.')
    };
    function calculate() {
        invalidate();
        try {
            const analysis=calculateReactionFreeEnergy(read(),{rows:api.rows});
            const markup=reactionFreeEnergySvg(analysis,{english:ui.english});
            const parsed=new win.DOMParser().parseFromString(markup,'image/svg+xml');
            if(parsed.querySelector('parsererror')) throw Error('SVG');
            const plot=doc.importNode(parsed.documentElement,true);
            Object.assign(plot.style,{display:'block',width:'100%',maxWidth:'960px',height:'auto',margin:'auto'});
            const {steps,parameters:p,limitingRHE,limitingSHE,limitingSteps,chemicalUphill}=analysis;
            const summary=el('strong','',tr('仅电子转移步骤 · 限制电位 ','PCET-only limiting potential ')+
                fmt(limitingRHE)+' V vs RHE / '+fmt(limitingSHE)+' V vs SHE · '+tr('限制步骤 ','Step ')+limitingSteps.join(', '));
            const stepGrid=el('div','rs-table-box'),stepsTable=el('table','rs-table');
            Object.assign(stepGrid.style,{flex:'none',minHeight:'0'});
            const cols=stepsTable.createTHead().insertRow();
            for(const label of [tr('步骤','Step'),tr('反应态','States'),'Δn','ΔG (0 RHE, eV)','ΔG (U, eV)',tr('累计 ΔG (eV)','Cumulative ΔG (eV)')])
                cols.append(el('th','',label));
            const history=stepsTable.createTBody();
            for(const step of steps) {
                const line=history.insertRow();
                for(const value of [step.number,step.from+' → '+step.to,step.electrons,fmt(step.delta0),fmt(step.delta),fmt(analysis.levels[step.number].g)])
                    line.insertCell().textContent=value;
            }
            stepGrid.append(stepsTable);
            resultBox.append(summary);
            if(chemicalUphill.length)resultBox.append(el('p','rs-note rs-problem',tr('以下非电子转移步骤仍上坡，不能靠调电位消除：',
                'Uphill chemical steps unaffected by potential: ')+chemicalUphill.join(', ')));
            resultBox.append(plot,stepGrid);
            for(const state of Object.values(analysis.state))controls.get(state.key).total.textContent=fmt(state.G);
            setNote(warning,tr('图已生成 · ','Diagram ready · ')+fmt(p.U_RHE)+' V vs RHE / '+fmt(p.U_SHE)+' V vs SHE');
            chart=markup;result=analysis;resultBox.hidden=false;enable();
            resultBox.scrollIntoView({block:'nearest'});
        } catch(error) {
            const [id,column]=String(error.field??'').split('.');
            const c=controls.get(id);
            const node=c?.inputs?.[column]??c?.source??({temperatureK:T,pH:ph,potentialV:potential})[id]??
                ({units:entropy,electronic:conventional,water,scale,review:confirm})[error.message];
            (node?.disabled?c?.source:node)?.focus();
            setNote(warning,(error.field?(reactionLabels[id]??id)+(column?' · '+column:'')+': ':'')+(errors[error.message]??text(error.message)),true);
        }
    }
    async function write(type) {
        if(!api.save || !result || saving)return;
        const output=result;
        saving=true;enable();
        try {
            const action=await api.save('co2rr-free-energy.'+type,type==='svg'?chart:reactionFreeEnergyDat(result));
            if(!signal.aborted && result===output)setNote(warning,action?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已导出 ','Exported ')+type.toUpperCase());
        } catch(error) {if(!signal.aborted && result===output)setNote(warning,text(error.message),true);}
        finally {saving=false;enable();}
    }
    load(false);panel.showModal();return panel;
}
