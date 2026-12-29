import {researchUI,setNote,prettyNumber} from './research-ui.mjs';
import {fileSaveMessage,requestBlobDownload} from './save-receipt.mjs';
import {maxThermalInput,parseVaspFrequencies,gasFromPoscar,vaspThermal,thermalDat} from './vasp-thermal.mjs';

// Deliberately local: only files explicitly selected by the user are read.
// Never persist an OUTCAR or include its raw contents in a report.
export function showVaspThermal(doc,{save}={}){
    const {win,tr,el,dialog,ref,row,input,field,select,btn}=researchUI(doc);
    const {panel,main,signal}=dialog('rs-thermal',tr('VASP 分子热修正','VASP molecular thermal corrections'),
        tr('本地计算 · 单组 OUTCAR 频率或波数列表 · 不读取当前远程目录','Offline · One OUTCAR frequency block or list · No remote directory access'));
    const errors={
        source:tr('请选择不超过 32 MiB 的文本文件，或粘贴一组频率。','Choose a text file up to 32 MiB or paste one frequency block.'),
        frequency:tr('需要完整的 f = 或 f/i = 行（含 cm-1），或纯数字列表，最多 3000 个模式。','Use complete f = or f/i = rows with cm-1 or a numeric list, up to 3000 modes.'),
        sequence:tr('频率编号缺失或重复。请只粘贴从 1 起连续编号的一组频率。','Missing or repeated indices. Paste one consecutive frequency block starting at 1.'),
        geometry:tr('需单个未固定分子的 POSCAR/CONTCAR（含元素名，≤1 MiB），也可手填参数。','Supply a single unconstrained molecule with element names (≤1 MiB), or enter parameters manually.'),
        count:tr('保留的气相内振动数不符。请核对原子数和线性，按振型排除平动和转动。','Check atom count and linearity. Exclude translations and rotations by mode shape.'),
        review:tr('请先核实模式选择和参数，再勾选确认。','Check mode assignments and parameters, then confirm.'),
        imaginary:tr('仍包含虚频或零频。先检查振型和稳定性，不要直接取绝对值。','Imaginary/zero mode retained. Inspect eigenvectors and stability; do not take absolute values.'),
        empty:tr('至少保留一个实振动。','Retain at least one real vibration.'),
        temperature:tr('温度须为正数，最高 100000 K。','Enter a positive temperature up to 100000 K.'),
        atoms:tr('线性分子至少 2 个原子，非线性至少 3 个。','Enter at least 2 atoms for linear or 3 for nonlinear.'),
        mass:tr('请填写正的分子总质量。','Enter a positive molecular mass.'),
        pressure:tr('分压须为正值，单位 bar。','Enter positive partial pressure in bar.'),
        moments:tr('线性分子填 1 个垂直主惯量；非线性填 3 个满足三角不等式的正主惯量。','Use one positive perpendicular moment for linear, or three positive moments satisfying triangle inequalities.'),
        sigma:tr('转动对称数应为正整数。','Enter a positive integer rotational symmetry number.'),
        multiplicity:tr('自旋多重度应为正整数。','Enter a positive integer spin multiplicity.')
    };
    const card=title=>{
        const node=el('section','rs-card');
        Object.assign(node.style,{display:'grid',gap:'9px',alignContent:'start',minWidth:'0'});
        node.append(el('strong','',title));
        return node;
    };
    const grid=el('div');
    Object.assign(grid.style,{display:'grid',gap:'10px',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,380px),1fr))',flexShrink:'0'});
    const sourceCard=card(tr('1　选择频率','1　Select frequencies')),params=card(tr('2　设置模型','2　Set model'));
    grid.append(sourceCard,params);
    const source=ref(el('textarea'),'thermal-source');
    source.placeholder=tr('粘贴一组 OUTCAR 频率行，或波数（cm⁻¹，空格分隔，负号表示虚频）','Paste OUTCAR frequency rows or wavenumbers (cm⁻¹, spaces; negative for imaginary)');
    source.setAttribute('aria-label',source.placeholder);
    source.rows=4;
    Object.assign(source.style,{width:'100%',resize:'vertical',fontFamily:'monospace',boxSizing:'border-box'});
    const file=input('file','thermal-file'),geometry=input('file','thermal-geometry');
    file.hidden=geometry.hidden=true;
    const read=btn(tr('解析粘贴内容','Parse pasted text'),'thermal-parse',()=>parse(source.value),'primary');
    const fileButton=btn(tr('打开本地 OUTCAR','Open local OUTCAR'),'thermal-open',()=>file.click());
    const summary=ref(el('div','rs-note'),'thermal-summary');
    const list=ref(el('div'),'thermal-modes');
    Object.assign(list.style,{maxHeight:'195px',overflow:'auto',display:'grid',gap:'5px',gridTemplateColumns:'repeat(auto-fill,minmax(156px,1fr))'});
    const warning=el('p','rs-note');
    sourceCard.append(source,row(read,fileButton,file),summary,list,warning);
    const model=select('thermal-model',[
        ['adsorbate',tr('吸附态 · 谐振子','Adsorbate · harmonic')],
        ['linear',tr('理想气体 · 线性','Ideal gas · linear')],
        ['nonlinear',tr('理想气体 · 非线性','Ideal gas · nonlinear')]
    ],'adsorbate');
    const num=(name,value='',step='any')=>input('number','thermal-'+name,{min:'0',step,value});
    const temperature=num('temperature','298.15'),pressure=num('pressure','1'),atoms=num('atoms','','1'),mass=num('mass');
    const sigma=num('sigma','','1'),multiplicity=num('multiplicity','','1'),moments=input('text','thermal-moments');
    const floor=input('checkbox','thermal-floor'),review=input('checkbox','thermal-review');
    const ads=el('div'),gas=el('div');
    const note=message=>el('p','rs-sub',message);
    ads.append(note(tr('仅对选中模式计振动，通常为吸附物的 3N 个自由度。忽略 pV、独立平动、转动、电子及构型熵。H≈U，G≈F。','Vibrations only, typically all 3N adsorbate modes. No pV, separate translation, rotation, electronic or configurational entropy. H≈U, G≈F.')),
        field(tr('将 0 < ν < 50 cm⁻¹ 按 50 计算（含 ZPE）','Floor 0 < ν < 50 cm⁻¹ at 50, including ZPE'),floor));
    const fill=btn(tr('从本地 POSCAR / CONTCAR 填入','Fill from local POSCAR / CONTCAR'),'thermal-fill',()=>geometry.click());
    const geomNote=el('p','rs-note'),inertiaLabel=field(tr('主惯量（u Å²，空格分隔）','Moments (u Å², spaces)'),moments);
    gas.append(row(fill,geometry),note(tr('仅限无约束、未跨周期边界的单个分子。使用标准原子量，需核对线性、同位素和振型。高温刚性转子近似，电子简并度取自旋多重度。','One intact, unconstrained, unwrapped molecule. Check linearity, standard masses and mode shapes. High-T rigid rotor; electronic degeneracy = spin multiplicity.')),
        geomNote,row(field(tr('原子数 N','Atoms N'),atoms),field(tr('总质量 (u)','Mass (u)'),mass),field(tr('分压 (bar)','Pressure (bar)'),pressure)),
        row(inertiaLabel,field(tr('转动对称数 σ','Symmetry σ'),sigma),field(tr('自旋多重度','Multiplicity'),multiplicity)),
        note(tr('1 atm = 1.01325 bar。按振型手动排除平动和转动，不能仅按频率排序。','1 atm = 1.01325 bar. Exclude translations and rotations by eigenvector, not just frequency rank.')));
    params.append(row(field(tr('模型','Model'),model),field(tr('温度 (K)','Temperature (K)'),temperature)),ads,gas,
        field(tr('已核对参数、振型及保留或排除的模式','I verified parameters, assignments and exclusions'),review),
        note(tr('有低频、排除项或气相参数时须确认。修正已含零点能，添加到不含 ZPE 的电子能一次，不是反应自由能。','Confirmation required for low modes, exclusions or gas. Add the correction once to electronic energy without ZPE; not a reaction free energy.')));
    const calc=btn(tr('计算热修正','Calculate'),'thermal-calc',calculate,'primary');
    const download=btn(tr('导出 DAT','Export DAT'),'thermal-save',exportReport);
    const status=ref(el('div','rs-note'),'thermal-status');
    status.setAttribute('role','status');
    const output=ref(el('section','rs-card'),'thermal-output');
    output.setAttribute('aria-live','polite');
    const controls=row(calc,download,status);
    controls.style.flexShrink=output.style.flexShrink='0';
    main.append(grid,controls,output);
    let modes=[],checks=[],report='',busy=false,saving=false,revision=0;
    function reset(){
        revision++;
        report='';output.replaceChildren();output.hidden=true;
        download.disabled=true;setNote(status,'');
    }
    function refresh(){
        const isGas=model.value!=='adsorbate',linear=model.value==='linear';
        ads.hidden=isGas;gas.hidden=!isGas;
        moments.placeholder=linear?tr('垂直轴 I','Perpendicular I'):'I₁ I₂ I₃';
        calc.disabled=busy||!modes.length;
        const count=checks.filter(c=>c.checked).length;
        const n=Number(atoms.value);
        let suffix='';
        if(isGas){
            suffix=linear?' · 3N−5':' · 3N−6';
            if(Number.isInteger(n)&&n>=(linear?2:3))suffix+=' = '+(3*n-(linear?5:6));
        }
        summary.textContent=modes.length?tr('勾选保留：','Included: ')+count+'/'+modes.length+suffix:
            tr('支持单组连续编号的频率行，文件 ≤32 MiB。','One consecutively numbered block; file ≤32 MiB.');
        const low=modes.filter(m=>m.frequency>0&&m.frequency<50).length;
        const bad=modes.filter(m=>m.frequency<=0).length;
        const hints=[];
        if(bad)hints.push(tr('虚频或零频：','Imaginary or zero: ')+bad+tr('。排除并不能证明结构稳定。','. Exclusion does not establish stability.'));
        if(low)hints.push(tr('低频 (<50 cm⁻¹)：','Low (<50 cm⁻¹): ')+low+tr('。熵对低频敏感。','. Entropy is sensitive to low modes.'));
        setNote(warning,hints.join(' '),Boolean(hints.length));
    }
    function clearModes(){
        modes=[];checks=[];list.replaceChildren();review.checked=false;reset();refresh();
    }
    function parse(text){
        clearModes();
        try{
            modes=parseVaspFrequencies(text);
            const fragment=doc.createDocumentFragment();
            checks=modes.map(({id,frequency:f,imaginary})=>{
                const box=input('checkbox','thermal-mode-'+id,{checked:true});
                const flag=imaginary?tr('虚频','imag.'):f===0?tr('零频','zero'):f<50?tr('低频','low'):'';
                const label=field('#'+id+' · '+prettyNumber(f,8)+' cm⁻¹ '+flag,box);
                if(flag)label.classList.add('rs-problem');
                fragment.append(label);
                return box;
            });
            list.append(fragment);
        }catch(err){setNote(status,errors[err.message]||errors.frequency,true);}
        refresh();
    }
    source.oninput=clearModes;
    for(const control of [model,temperature,pressure,atoms,mass,sigma,multiplicity,moments,floor,list,review]){
        control.addEventListener('input',()=>{if(control!==review)review.checked=false;reset();refresh();});
    }
    async function readLocal(target,structure){
        const selected=target.files[0];target.value='';
        if(!selected||busy)return;
        busy=true;main.inert=true;reset();review.checked=false;
        if(structure){
            atoms.value=mass.value=moments.value=sigma.value=multiplicity.value='';
            setNote(geomNote,'');
        }else{
            clearModes();source.value='';
        }
        setNote(status,tr('正在读取本地文件…','Reading local file…'));
        try{
            if(selected.size>(structure?1024*1024:maxThermalInput))throw new RangeError();
            const text=await selected.text();
            if(signal.aborted)return;
            if(structure){
                const g=gasFromPoscar(text);
                model.value=g.model;atoms.value=g.atoms;mass.value=prettyNumber(g.mass,12);
                moments.value=g.moments.map(v=>prettyNumber(v,12)).join(' ');
                setNote(geomNote,tr('已填入 N、质量和惯量。请补充 σ 与多重度。','Filled N, mass and moments. Enter σ and multiplicity.'));
                setNote(status,'');
            }else{
                parse(text);
                if(modes.length)source.value=modes.map(m=>m.frequency).join(' ');
            }
        }catch{setNote(status,structure?errors.geometry:errors.source,true);}
        finally{busy=false;main.inert=false;refresh();}
    }
    file.onchange=()=>readLocal(file,false);
    geometry.onchange=()=>readLocal(geometry,true);
    function calculate(){
        reset();
        try{
            const r=vaspThermal(modes,{model:model.value,temperature:temperature.value,pressure:pressure.value,atoms:atoms.value,
                mass:mass.value,sigma:sigma.value,multiplicity:multiplicity.value,moments:moments.value,
                reviewed:review.checked,floor50:!ads.hidden&&floor.checked,excluded:modes.filter((m,i)=>!checks[i].checked).map(m=>m.id)});
            const fmt=x=>prettyNumber(x,9);
            const title=el('strong','',tr('自由能修正 ','Free-energy correction ')+'G = H − TS = '+fmt(r.G)+' eV');
            const quantities=row();
            for(const [name,x] of [['ZPE',r.zpe],['U',r.U],['H',r.H],['TS',r.TS],['pV',r.pV]])
                quantities.append(el('span','',name+' = '+fmt(x)+' eV'));
            output.append(title,quantities,el('p','','S = '+fmt(r.S)+' eV/K = '+fmt(r.SJmol)+' J/(mol K)'),
                note(tr('相对电子能 · 已包含 ZPE · 保留 ','Relative to electronic energy · ZPE included · Used ')+r.count+'/'+r.records.length+
                    ' · '+r.temperature+' K'+(r.gas?' · '+r.gas.pressure+' bar':'')+(r.floor50?tr(' · 低频下限 50 cm⁻¹',' · Floor 50 cm⁻¹'):'')));
            if(r.cold)output.append(el('div','rs-note rs-problem',tr('温度不足最高转动温度的 10 倍，经典转动近似可能失准。','T < 10 × maximum rotational temperature; classical rotation may be inaccurate.')));
            report=thermalDat(r);
            const details=el('details'),raw=el('pre','',report);
            Object.assign(raw.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere'});
            details.append(el('summary','',tr('展开分项与逐模记录','Contributions and mode audit')),raw);output.append(details);
            output.hidden=false;download.disabled=saving;
            output.scrollIntoView({block:'nearest'});
        }catch(err){setNote(status,errors[err.message]||errors.frequency,true);}
    }
    async function exportReport(){
        if(!report||saving)return;
        const name='vasp-thermal.dat',version=revision;
        const current=()=>!signal.aborted&&revision===version;
        saving=download.disabled=true;
        setNote(status,tr('正在保存…','Saving…'));
        try{
            const reply=save?await save(name,report):requestBlobDownload(win,name,new win.Blob([report],{type:'text/plain;charset=utf-8'}));
            if(current())setNote(status,fileSaveMessage(reply,tr));
        }catch(error){
            if(current())setNote(status,error?.message||tr('未能导出，请重试。','Could not export. Please retry.'),true);
        }finally{
            saving=false;download.disabled=!report;
        }
    }
    clearModes();
    panel.showModal();
    return panel;
}
