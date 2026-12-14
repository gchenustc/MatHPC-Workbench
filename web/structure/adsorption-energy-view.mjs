import {researchUI,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {MAX_ADSORPTION_CASES,adsorptionCaseName,adsorptionFormula,analyzeAdsorptionEnergies,adsorptionEnergyDat} from './adsorption-energy.mjs';

export function showAdsorptionEnergy(doc,api,selection,parent) {
    const {el,row,field,tr,btn,dialog,select,input,ref,text}=researchUI(doc);
    const {panel,main,actions,signal}=dialog('rs-adsorption-energy',tr('吸附能与位点排序','Adsorption energies'),
        tr('使用已勾选的运行段末步，不重新读取文件。','Uses the last step of each checked run, without rereading files.'),parent);
    const rows=selection.filter(r=>r.engine==='VASP');
    const notice=ref(el('p','rs-note'),'ads-energy-status');
    notice.setAttribute('role','status');
    if(rows.length<3 || rows.length>MAX_ADSORPTION_CASES) {
        main.append(notice,el('p','rs-sub',tr('在汇总中清除筛选，必要时打开「所有运行段」。选择完整、收敛的静态或优化结果；同一能量口径必须在各态都有报告。',
            'Clear filters in Case summary and use All runs if needed. Choose complete, converged static or relaxed runs reporting a common energy convention.')));
        if(parent) actions.prepend(btn(tr('返回选择算例','Back to case selection'),'ads-energy-back',()=>panel.close(),'primary'));
        setNote(notice,tr('已勾选 VASP：','Checked VASP: ')+rows.length+' · '+tr('请返回多算例汇总，勾选裸表面、单分子气相和至少一个吸附态。每次选 3 至 256 条 VASP 记录。',
            'In Case summary check 3–256 VASP runs: a clean slab, an isolated molecule and at least one adsorbed state.'),true);
        panel.showModal();return panel;
    }
    const reasons={
        record:tr('未正常结束、截断或记录冲突','Incomplete or conflicting output'),
        mode:tr('仅支持静态或优化','Static or relaxation only'),
        scf:tr('未确认 SCF 收敛','SCF convergence not verified'),
        ions:tr('未确认离子优化收敛','Relaxation convergence not verified'),
        energy:tr('所选能量缺失或无效','Chosen energy unavailable'),
        pressure:tr('不支持非零 PSTRESS','Nonzero PSTRESS unsupported'),
        duplicate:tr('运行段重复','Duplicate run'),
        species:tr('元素或原子数不完整','Incomplete atom counts'),
        gas:tr('气相必须恰好含一个指定分子','Gas must contain exactly one specified molecule'),
        balance:tr('组成差不是整数个吸附物','Composition difference is not a whole number of adsorbates'),
        volume:tr('晶胞体积不同','Cell volume differs'),
        NELECT:tr('总电子数不守恒','Electron count does not balance'),
        unverified:tr('缺项待核对','Missing data to review'),
        references:tr('参考算例未通过','Check reference runs'),
        confirmation:tr('等待人工确认','Awaiting confirmation'),
        radical:tr('核实气相 CHO 的自旋','Verify gas-phase CHO spin')
    };
    const reason=key=>reasons[key]??key+tr(' 不同',' differs');
    const note=(zh,en)=>el('p','rs-sub',tr(zh,en));
    const label=(r,i)=>(i+1)+' · '+adsorptionCaseName(r)+' #'+(r.segment??1)+' · '+adsorptionFormula(r);
    const options=[['',tr('请选择…','Choose…')],...rows.map((r,i)=>[String(i),label(r,i)])];
    const slab=select('ads-energy-slab',options),gas=select('ads-energy-gas',options);
    for(const node of [slab,gas]) node.style.maxWidth='min(310px,60vw)';
    const molecule=select('ads-energy-molecule',[['CO','CO'],['CHO','CHO']]);
    const energy=select('ads-energy-key',[['sigma0','E(σ→0)'],['noEntropy',tr('无熵能量','Without entropy')],['toten','TOTEN']]);
    const confirm=input('checkbox','ads-energy-confirm');
    const missing=input('checkbox','ads-energy-missing');
    const missingLabel=field(tr('我已逐项复核表中缺少的设置，确认可比','I verified all unreported settings in the table'),missing);
    const confirmLabel=field(tr('已核对基底晶胞、约束、气相分子与自旋、电荷、k 点偏移、泛函及 +U / 色散 / SOC 等设置',
        'I verified slab cells, constraints, gas identity and spin, charge, k-point offsets, XC, +U, dispersion and SOC'),confirm);
    const control=el('section','rs-card');
    const siteLabels=new Map();
    let result,saving=false;
    const save=btn(tr('导出 DAT','Export DAT'),'ads-energy-save',write,'primary');
    save.hidden=typeof api.save!=='function';
    actions.prepend(save);
    const host=ref(el('div','rs-table-box'),'ads-energy-table');
    host.style.minHeight='190px';
    const formula=note('E吸附 = (E吸附体系 − E裸表面 − n×E气相) / n。单位 eV/分子，越低越有利。按每个相同基底上的分子数 n 分组，不跨组排名。',
        'Eads = (Esite − Eslab − n×Egas) / n in eV per molecule. Lower is more favorable. Ranks compare the same n on the same slab only.');
    const warning=note('只比较总电子能。CHO 参考为孤立 CHO，不是 CO + H⁺ + e⁻。位点名称由你标记，请在末态结构中确认是否滑位、解离。缺少热、电位和溶剂修正。',
        'Electronic energies only. CHO refers to isolated CHO, not CO + H⁺ + e⁻. Check final structures for migration or dissociation before labeling sites. No thermal, potential or solvent corrections.');
    const intro=ref(note('① 指定裸表面和一个孤立分子，其余 VASP 记录为候选。② 统一能量口径，核对组成和收敛。③ 确认后按 n 分组排序。',
        '① Choose a clean slab and one isolated molecule. Other VASP runs are candidates. ② Check a common energy convention, composition and convergence. ③ Confirm to rank by n.'),'ads-energy-guide');
    const reviewHint=ref(note('气相可用不同晶胞、网格和自旋。「缺少」的设置须对照原始输入核实；缺能量、未收敛或参数冲突不能勾选放行。',
        'Gas cell, mesh and spin may differ. Verify unreported settings against original inputs. Confirmation cannot override missing energies, nonconvergence or conflicts.'),'ads-energy-review');
    if(rows.some(r=>r.path && !r.error) && typeof api.open==='function')
        reviewHint.textContent+=' '+tr('点算例名会关闭分析与汇总并打开原始输出，请先导出需保留的结果。',
            'Clicking a case name closes both views and opens its output. Export any results to keep first.');
    if(selection.length!==rows.length) intro.textContent+=' '+tr('已略过非 VASP 项：','Skipped non-VASP rows: ')+(selection.length-rows.length);
    control.append(row(field(tr('裸表面','Clean slab'),slab),field(tr('单分子气相','Gas reference'),gas),
        field(tr('吸附物','Adsorbate'),molecule),field(tr('能量口径','Energy convention'),energy)),intro,formula);
    const checks=el('section','rs-card');
    checks.append(reviewHint,row(confirmLabel),row(missingLabel),warning);
    main.append(control,notice,host,checks);
    function reset() {
        confirm.checked=missing.checked=false;
        render();
    }
    function enable() {
        save.disabled=saving || !result?.ranked.length;
    }
    function render() {
        result=undefined;enable();
        host.replaceChildren();host.hidden=true;checks.hidden=true;
        if(!slab.value || !gas.value || slab.value===gas.value) {
            setNote(notice,!slab.value ? tr('先选不含吸附物的裸表面。','Select the clean slab without adsorbates.') :
                !gas.value ? tr('再选只含一个分子的气相参考：','Select a single gas molecule: ')+molecule.value :
                    tr('请指定两个不同的参考算例。','Choose distinct slab and gas references.'),Boolean(slab.value && gas.value));
            return;
        }
        try {
            result=analyzeAdsorptionEnergies(rows,{slabIndex:Number(slab.value),gasIndex:Number(gas.value),
                energyKey:energy.value,adsorbate:molecule.value,confirmed:confirm.checked,checkedMissing:missing.checked});
        } catch(error) {setNote(notice,text(error.message),true);return;}
        checks.hidden=host.hidden=false;
        const all=[result.slab,result.gas,...result.ranked,...result.excluded];
        missingLabel.hidden=!all.some(i=>i.missing.length);
        const table=el('table','rs-table');
        const head=table.createTHead().insertRow();
        for(const title of [tr('角色 / 名次','Role / Rank'),tr('算例 · 运行段','Case · Run'),tr('位点备注','Site label'),
            'n',tr('吸附能 (eV/分子)','Eads (eV/molecule)'),tr('组内 Δ (eV/分子)','Group Δ (eV/molecule)'),
            tr('核查','Checks'),tr('组成','Composition'),tr('整胞能量 (eV)','Cell E (eV)'),
            'ENCUT · XC · k','ISPIN · ISMEAR · SIGMA',tr('体积 (Å³)','Volume (Å³)'),'NELECT','TITEL']) head.append(el('th','',title));
        const body=table.createTBody();
        for(const i of all) {
            const line=body.insertRow(), r=i.row, d=i.d;
            line.dataset.role=i.role;
            line.dataset.state=i.issues.length?'excluded':i.role==='site'?'ranked':'reference';
            const cell=value=>{const td=line.insertCell();td.textContent=value??'—';td.title=td.textContent;return td;};
            const role=i.role==='slab'?tr('裸表面','Slab'):i.role==='gas'?tr('气相','Gas'):i.rank?'#'+i.rank:'—';
            cell(role);
            const name=(i.index+1)+' · '+adsorptionCaseName(r)+' #'+(r.segment??1);
            const info=cell(name);
            if(r.path && typeof api.open==='function' && !r.error) {
                const open=btn(name,'ads-energy-open',()=>{panel.close();parent?.close?.();api.open(r.engine,r.path);},'rs-file plain');
                open.title=[tr('打开源输出：','Open original output: ')+name,
                    r.step!=null && tr('步 ','Step ')+r.step,d.sourceLine && 'L'+d.sourceLine].filter(Boolean).join(' · ');
                open.setAttribute('aria-label',open.title);
                info.replaceChildren(open);
            }
            if(i.role==='site') {
                const label=input('text','ads-energy-label',{maxLength:64,value:siteLabels.get(i.index)??'',
                    placeholder:tr('如 顶位','e.g. atop')});
                label.style.width='105px';label.setAttribute('aria-label',tr('位点：','Site: ')+name);
                label.oninput=()=>siteLabels.set(i.index,label.value);
                line.insertCell().append(label);
            } else cell('—');
            cell(i.n);cell(fmt(i.value));cell(fmt(i.delta));
            const details=i.issues.map(reason);
            if(i.missing.length) details.push((missing.checked?tr('已人工核实：','Manually verified: '):tr('缺少：','Missing: '))+i.missing.join(', '));
            if(i.notes.length) details.push(...i.notes.map(k=>k==='ISPIN'?tr('气相自旋不同','Gas spin differs'):reason(k)));
            const noteCell=cell(details.join(' · ')||tr('通过','OK'));
            noteCell.style.whiteSpace='normal';noteCell.style.minWidth='165px';
            if(i.issues.length) noteCell.className='rs-problem';
            cell(adsorptionFormula(r));cell(fmt(i.energy,14));
            cell([r.cutoff,d.method,i.mesh].map(v=>v??'—').join(' · '));
            cell([d.spin,d.smear,d.sigma].map(v=>v??'—').join(' · '));
            cell(fmt(d.volume));cell(fmt(r.electrons));cell(d.potentials);
        }
        host.append(table);
        const blocked=result.slab.issues.length || result.gas.issues.length;
        const refIssues=[result.slab,result.gas].flatMap(item=>item.issues);
        const noteText=blocked?refIssues.includes('energy')?
            tr('参考态缺少所选能量。请切换到各态均报告的能量口径，或返回汇总重新选取。','Reference energy unavailable. Choose a convention reported by all runs or reselect cases.'):
            refIssues.every(k=>k==='unverified')?
                tr('参考态有未报告的设置。请先核实「核查」列列出的缺项，再勾选下方复核项。','Review unreported reference settings in Checks before acknowledging them below.'):
                tr('参考态未通过。请查看「核查」列，更换不适用的参考算例。','Reference checks failed. See Checks and replace unsuitable reference runs.'):
            confirm.checked && !result.ranked.length?tr('暂无可排名的位点。请检查候选行的组成、收敛和缺项。','No eligible sites. Review composition, convergence and missing data under Checks.'):
            !confirm.checked?tr('核对表格后勾选下方确认项，即可按组排序。','Review the table and confirm below to rank each group.'):
            result.ranked.length+tr(' 个构型参与排序 · ',' ranked · ')+result.groups+tr(' 组 · ',' groups · ')+result.excluded.length+tr(' 个已排除',' excluded');
        setNote(notice,noteText,Boolean(blocked || confirm.checked && !result.ranked.length));
        enable();
    }
    async function write() {
        if(save.disabled || !api.save) return;
        const current=result;
        saving=true;enable();
        try {
            const outcome=await api.save('adsorption-energy.dat',adsorptionEnergyDat(current,{siteLabels}));
            if(current===result && !signal.aborted) setNote(notice,outcome?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已导出 DAT。','DAT exported.'));
        } catch(error) {if(current===result && !signal.aborted) setNote(notice,text(error.message),true);}
        finally {saving=false;enable();}
    }
    for(const selector of [slab,gas,molecule,energy]) selector.onchange=reset;
    confirm.onchange=missing.onchange=render;
    reset();panel.showModal();return panel;
}
