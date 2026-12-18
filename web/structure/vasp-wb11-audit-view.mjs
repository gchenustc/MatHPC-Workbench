import {parseElectronicSource} from './vasp-electronic.mjs';
import {auditVaspSpin,readVaspSpinTags,readVaspProjectionLayout} from './vasp-spin-audit.mjs';
import {auditVaspStrain,readVaspStrainWorkflow,readVaspStrainOutcar,strainBranches,strainComponents,maxStrainOutcarBytes} from './vasp-strain-audit.mjs';
const fitText=n=>Number.isFinite(n)?String(+n.toPrecision(8)):'—';
const reader=file=>({size:file.size,read:async(a,n)=>new Uint8Array(await file.slice(a,a+n).arrayBuffer())});
const maxInfo=1024*1024;
const boundedText=(f,limit)=>{
    if(!f || !f.size || f.size>limit)throw Object.assign(Error('size'),{code:'size'});
    return f.text();
};
const spinModes={
    scalar:['非自旋极化（单个总通道）','Non-spin-polarized (one total channel)'],
    collinear:['共线自旋极化（↑／↓）','Collinear spin-polarized (up/down)'],
    noncollinear:['非共线，自旋量子态','Noncollinear spinor'],
    soc:['非共线，含自旋轨道耦合','Noncollinear spinor with SOC'],
    conflict:['标签冲突','Conflicting tags']
};
const spinReasons={
    association:['尚未确认这三份文件来自同一次计算。','Same-run association has not been confirmed.'],
    inputTags:['INCAR 包含非法或不一致的自旋标签。','INCAR has invalid or conflicting spin tags.'],
    outputTags:['OUTCAR 包含非法或不一致的自旋标签。','OUTCAR has invalid or conflicting spin tags.'],
    inputMissing:['INCAR 没有可核的自旋标签。','No usable spin tags in INCAR.'],
    outputMissing:['OUTCAR 缺少明确的 ISPIN、LNONCOLLINEAR 或 LSORBIT。','OUTCAR does not explicitly report all of ISPIN, LNONCOLLINEAR and LSORBIT.'],
    modeMismatch:['输入所选模式与输出报告模式不一致。','Selected input and reported output modes differ.'],
    channelsMissing:['能量／总 DOS 通道数未核实。','Energy or total DOS channel count is unverified.'],
    channelMismatch:['实际能量／总 DOS 通道数与输出模式不符。','Observed channel count conflicts with the output mode.'],
    projectionMismatch:['实际投影布局与输出模式不符。','Observed projection layout conflicts with the output mode.'],
    outputRuns:['OUTCAR 无单一可识别的版本段，或报告了多个版本段。','OUTCAR must have exactly one recognizable version header.'],
    size:['有文件为空或超过核对上限（INCAR 1 MiB、每份输出 32 MiB）。','An input is empty or exceeds the audit limit (INCAR 1 MiB; 32 MiB per output).'],
    read:['未能解析所选文件；请核对文件类型、完整性及列格式。','Could not parse the selected files; check type, completeness and column layout.']
};
const strainReasons={
    missing:['缺少该支 OUTCAR','Missing branch OUTCAR'],
    size:['文件为空或超过 32 MiB','Empty file or over 32 MiB'],
    read:['OUTCAR 无法解析','Unreadable OUTCAR'],
    oneStaticStep:['不是单段单步固定结构静态应力','Not one static fixed-geometry stress step'],
    incomplete:['输出不完整、失败或 SCF 未确认收敛','Incomplete, failed or without SCF convergence evidence'],
    stressMissing:['无完整应力行','No complete stress row'],
    settings:['版本、设置、赝势标识或 k 网格证据不足／不支持','Missing or unsupported version, settings, potential identity or k-mesh evidence'],
    geometryMissing:['缺晶胞或实际原子坐标','Missing lattice or actual atomic positions'],
    settingsMismatch:['与零支的版本、设置、网格或原子顺序不一致','Settings, mesh, version or site order differs from zero branch'],
    latticeMismatch:['实际晶胞不符合该支的应变关系','Lattice does not match the required branch deformation'],
    siteMismatch:['实际原子位置不符合固定分数坐标的对应关系','Actual positions do not match fixed fractional coordinates']
};
function shell(root,kind,title){
    const doc=root.ownerDocument,win=doc.defaultView;
    const localized=[],label=pair=>tr(...pair);
    const tr=(zh,en)=>String(win.rdtLocale?.language||doc.documentElement.lang).startsWith('en')?en:zh;
    const el=(type,cls='',value='')=>{
        const e=doc.createElement(type);if(cls)e.className=cls;if(value)e.textContent=value;return e;
    };
    const local=(target,pair)=>{localized.push([target,pair]);target.textContent=label(pair);return target;};
    const panel=el('details','vout-panel electronic-card vasp-wb11-audit');panel.dataset.wb11Vasp=kind;
    panel.append(local(el('summary'),title));
    const inputs=el('div','vasp-wb11-inputs'), result=el('div','vasp-wb11-result');
    result.setAttribute('aria-live','polite');
    const go=local(el('button','primary'),['核对所选文件','Check selected files']);go.type='button';
    const heading=el('p','vout-caption');
    function field(name,input){
        const box=el('label','vout-field');
        box.append(local(el('span'),name),input); inputs.append(box); return input;
    }
    function file(name){
        const input=el('input');input.type='file';return field(name,input);
    }
    function post(text){result.append(el('p','vout-caption',text));}
    panel.append(heading,inputs,go,result);
    let revision=0,render=()=>{};
    function translate(){localized.forEach(([e,pair])=>e.textContent=label(pair));render();}
    win.addEventListener('rdt-language-change',translate);
    return {tr,label,el,local,file,field,heading,go,panel,result,post,translate,
        setRender(fn){render=fn;translate();},invalidate(){return ++revision;},current:n=>revision===n,
        dispose(){++revision;win.removeEventListener('rdt-language-change',translate);}};
}
export function mountVaspSpinAudit(root){
    const ui=shell(root,'spin',['自旋读数检查','Spin readout check']);
    const {tr,label,el,panel,result,go}=ui;
    ui.local(ui.heading,['选取同一次计算的 INCAR、OUTCAR 和一种电子结构输出。核对不读取磁矩、方向或占据结论，也不更改费米参考或原图。',
        'Select INCAR, OUTCAR and one electronic output from the same calculation. The check makes no moment, orientation or occupation inference and does not change the Fermi reference or original plots.']);
    const incar=ui.file(['输入 INCAR','Input INCAR']),outcar=ui.file(['运行 OUTCAR','Run OUTCAR']),
        artifact=ui.file(['电子输出（DOSCAR／EIGENVAL／PROCAR）','Electronic output (DOSCAR / EIGENVAL / PROCAR)']);
    const chosen=el('select');for(const kind of ['DOSCAR','EIGENVAL','PROCAR']){
        const opt=el('option','',kind);opt.value=kind;chosen.append(opt);
    }
    ui.field(['电子输出类型（不按文件名推断）','Electronic output type (not inferred from filename)'],chosen);
    const confirm=el('input');confirm.type='checkbox';ui.field(['确认所选文件来自同一次计算','I confirm these files are from the same calculation'],confirm);
    let state,waiting=false,failure;
    ui.setRender(()=>{
        result.replaceChildren();
        go.disabled=waiting || !incar.files.length||!outcar.files.length||!artifact.files.length;
        if(waiting)ui.post(tr('正在读取证据…','Reading evidence…'));
        if(failure)ui.post(tr('不能比较：','Comparison withheld: ')+label(spinReasons[failure]));
        if(!state)return;
        const {audit,input,outputFile,output,layoutName}=state;
        const summary=x=>x?label(spinModes[x]):tr('未验证','Unverified');
        ui.post('INCAR · '+summary(audit.requested)+'; OUTCAR · '+summary(audit.observed)+'; '+layoutName+' · '+
            tr('能量／总 DOS 通道：','Energy / total DOS channels: ')+fitText(audit.channels));
        for(const [name,t] of [[incar.files[0].name,input],[outputFile,output]]){
            const p=Object.entries(t.found).map(([k,v])=>k+'='+v.value+' (L'+v.line+')');
            ui.post(name+' · '+[...p,...t.issues.map(key=>key+tr('（冲突或无效）',' (conflicting or invalid)'))].join(', '));
        }
        if(audit.energyVerified){
            ui.post(tr('输入标签、输出标签和所选文件通道数相符。此核对不能独立证明运行身份。','Input flags, output flags and selected file channel count agree. This does not independently prove run identity.'));
            if(audit.projectionStatus==='matched')ui.post(tr('可识别的每通道投影分量／表数量：','Identified projection components/tables per channel: ')+audit.projectionComponents);
            if(['soc','noncollinear'].includes(audit.observed))ui.post(tr(
                '非共线自旋态不是普通 ↑／↓；若有投影分量，是总量及自旋坐标系中的分量，不推断磁矩方向。现有投影图仅取电荷／总分量。',
                'Spinors are not ordinary up/down channels. If available, projections comprise a total and spinor-basis components, not an inferred moment direction. Existing projection plots use the charge/total component only.'));
        }
        for(const reason of audit.reasons)ui.post(tr('不能比较：','Comparison withheld: ')+label(spinReasons[reason]));
        if(audit.projectionStatus!=='matched'){
            const why=audit.projectionStatus==='missing'
                ? tr('未核实完整投影，不能把缺失分量视为零。','Complete projections are unverified; missing components are not zero.')
                : audit.projectionStatus==='mismatch'
                    ? label(spinReasons.projectionMismatch)
                    : tr('请先解决运行标签或基本通道的缺失或矛盾。','Resolve missing or conflicting run flags or basic channels first.');
            ui.post(tr('投影不可比较：','Projection comparison unavailable: ')+why);
        }
    });
    const reset=()=>{ui.invalidate();state=failure=undefined;waiting=false;ui.translate();};
    for(const node of [incar,outcar,artifact,chosen])node.addEventListener('change',()=>{confirm.checked=false;reset();});
    confirm.addEventListener('change',reset);
    go.addEventListener('click',async()=>{
        const rev=ui.invalidate();waiting=true;state=failure=undefined;ui.translate();
        const [inputFile,outputFile,layout]=[incar.files[0],outcar.files[0],artifact.files[0]],layoutName=chosen.value;
        const associated=confirm.checked;
        try{
            if(!layout?.size || layout.size>maxStrainOutcarBytes)throw Object.assign(Error('size'),{code:'size'});
            const [a,b,d]=await Promise.all([boundedText(inputFile,maxInfo),boundedText(outputFile,maxStrainOutcarBytes),
                parseElectronicSource({DOSCAR:'dos',EIGENVAL:'band',PROCAR:'procar-band'}[layoutName],reader(layout))]);
            if(!ui.current(rev))return;
            if([...b.matchAll(/^\s*vasp[.\s]+\d+\.\d+\.\d+(?=\.|\s|$)/gmi)].length!==1){
                failure='outputRuns';return;
            }
            const input=readVaspSpinTags(a),output=readVaspSpinTags(b,{output:true});
            const procar=layoutName==='PROCAR'?readVaspProjectionLayout(await boundedText(layout,maxStrainOutcarBytes),d.nions):undefined;
            if(!ui.current(rev))return;
            const spinor=output.found.LNONCOLLINEAR?.value===true || output.found.LSORBIT?.value===true;
            const projectionComponents=procar?.tables??(d.projected?(d.noncollinear?4:spinor?undefined:1):undefined);
            const audit=auditVaspSpin({input,output,channels:d.spin,projectionComponents,associated});
            state={audit,input,output,layoutName,outputFile:outputFile.name};
        }catch(e){if(ui.current(rev))failure=e.code==='size'?'size':'read';}
        finally{if(ui.current(rev)){waiting=false;ui.translate();}}
    });
    return {panel,dispose:ui.dispose};
}
export function mountVaspStrainAudit(root){
    const ui=shell(root,'strain',['应变序列应力核对','Strain series stress check']);
    const {tr,label,el,panel,result,go}=ui;
    ui.local(ui.heading,['按包内 WORKFLOW.txt 对照零／负／正支。文件必须是同一序列的固定结构、完成且收敛的静态 OUTCAR；只拟合指定的应力分量。',
        'Use the package WORKFLOW.txt to pair zero/minus/plus. Supply completed, converged fixed-geometry static OUTCARs from the same series. Fits only the selected stress component.']);
    const manifest=ui.file(['原始 WORKFLOW.txt','Original WORKFLOW.txt']);
    const branchInputs=Object.fromEntries(strainBranches.map((k,i)=>[k,ui.file([
        ['零支 OUTCAR','负支 OUTCAR','正支 OUTCAR'][i]+' · '+k,k+' OUTCAR'])]));
    const select=el('select');
    const auto=ui.local(el('option'),['应变同分量（默认）','Same component as strain (default)']);auto.value='';select.append(auto);
    for(const c of strainComponents){const opt=el('option','',c.toUpperCase());opt.value=c;select.append(opt);}
    ui.field(['报告应力分量','Stress component to report'],select);
    const confirm=el('input');confirm.type='checkbox';
    ui.field(['确认来自同一序列，使用相同的原始 KPOINTS 和设置','I confirm the same series, original KPOINTS and settings'],confirm);
    let waiting=false,data,failure,job;
    ui.setRender(()=>{
        go.disabled=waiting || !manifest.files.length || !confirm.checked;result.replaceChildren();
        if(waiting)ui.post(tr('正在核对逐支证据…','Checking branch evidence…'));
        if(failure)ui.post(tr('不能拟合：请选用原始应变包 WORKFLOW.txt（最大 1 MiB）。','Cannot fit: select the original strain WORKFLOW.txt (max 1 MiB).'));
        if(!data)return;
        const {workflow,entries}=data,report=auditVaspStrain(workflow,entries,select.value||workflow.axis);
        ui.post(tr('工程应变／应力分量：','Engineering strain / stress component: ')+workflow.axis.toUpperCase()+' / '+report.component.toUpperCase()+
            tr('，使用张应力 GPa = −0.1 × VASP in kB；顺序 XX YY ZZ XY YZ ZX。', '; tensile GPa = −0.1 × VASP in kB; order XX YY ZZ XY YZ ZX.'));
        const list=el('ul');
        for(const row of report.rows){
            const name=row.entry?.name?(' · '+row.entry.name):'';
            const raw=Number.isFinite(row.raw)?' · '+fitText(row.raw)+' kbar / '+fitText(row.stress)+' GPa':'';
            const loc=Number.isFinite(row.line)?' · L'+row.line:'';
            const notes=row.issues.map(key=>label(strainReasons[key]));
            list.append(el('li','',row.branch+name+loc+' · ε='+fitText(row.strain)+raw+
                (notes.length?' · '+notes.join('；'):'')));
        }
        result.append(list);
        if(!report.fit){ui.post(tr('证据不足，不拟合。','Insufficient comparable evidence; no fit.'));return;}
        const f=report.fit;
        ui.post(tr('中心斜率：','Central slope: ')+fitText(f.slope)+' GPa; '+
            tr('相对零支的左右斜率：','One-sided slopes relative to zero: ')+fitText(f.left)+', '+fitText(f.right)+' GPa');
        ui.post(tr('线性拟合残差（零／负／正）：','Linear-fit residuals (zero/minus/plus): ')+f.residuals.map(fitText).join(' / ')+' GPa; '+
            tr('零支偏离两端中点：','Zero branch departure from endpoint midpoint: ')+fitText(f.midpointShift)+' GPa');
        if(Math.abs(f.midpointShift)>Math.max(.005,.01*Math.abs(f.right+f.left)*workflow.amplitude))
            ui.post(tr('复核力、应力精度和应变幅度：零支偏离两端中点，可能不是线性区。','Review force, print precision and strain amplitude: the zero branch departs from the endpoint midpoint.'));
        ui.post(tr('仅此输入序列的固定离子应力响应；不拼接完整弹性张量，不判定材料稳定性，也不修正 Pulay 应力。',
            'Fixed-ion stress response for this input series only; does not assemble the elastic tensor, assess material stability or correct Pulay stress.'));
    });
    function reset(){
        ui.invalidate();data=failure=undefined;waiting=false;job?.abort();ui.translate();
    }
    for(const node of [manifest,...Object.values(branchInputs)])node.addEventListener('change',()=>{confirm.checked=false;reset();});
    confirm.addEventListener('change',reset);
    select.addEventListener('change',ui.translate);
    go.addEventListener('click',async()=>{
        const rev=ui.invalidate();const controller=job=new AbortController();waiting=true;data=failure=undefined;ui.translate();
        const files=Object.fromEntries(Object.entries(branchInputs).map(([k,node])=>[k,node.files[0]]));
        try{
            const workflow=readVaspStrainWorkflow(await boundedText(manifest.files[0],maxInfo));
            if(!workflow)throw Error('bad-workflow');
            const entries={};
            for(const k of strainBranches){
                controller.signal.throwIfAborted();
                if(!files[k])continue;
                try{entries[k]=await readVaspStrainOutcar(files[k],{signal:controller.signal});}
                catch(e){entries[k]={name:files[k].name,error:e.code==='size'?'size':'read'};}
            }
            if(ui.current(rev))data={workflow,entries};
        }catch{if(ui.current(rev))failure=true;}
        finally{if(ui.current(rev)){waiting=false;ui.translate();}}
    });
    return {panel,dispose(){job?.abort();ui.dispose();}};
}
