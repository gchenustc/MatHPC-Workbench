import {thermalScale,thermalDat,sameTemperatures,nearestTemperature} from './thermal-results.mjs';
import {infoFold,referenceNote,valuesTable,fmt} from './spectra-ui.mjs';
import {fail,resultType,datFile,txtId} from './spectra-core.mjs';

export async function showThermalResults(ctx){
    const {ui,primary,side,sources,read,tools,scene,frame,status,errorOf,note}=ctx;
    const {tr,el,field,select,input,row,btn,ref}=ui;
    const titles={
        F:tr('振动自由能 F','Vibrational free energy F'),U:tr('振动内能 U','Vibrational energy U'),
        S:tr('熵 S','Entropy S'),Cv:tr('定容热容 Cᵥ','Heat capacity Cᵥ'),V:tr('平衡体积 V','Equilibrium volume V'),
        Cp:tr('定压热容 Cₚ','Heat capacity Cₚ'),Cp_fit:tr('定压热容 Cₚ · 拟合','Heat capacity Cₚ · fit'),
        G:tr('吉布斯自由能 G','Gibbs free energy G'),alpha_V:tr('体膨胀系数','Volume expansion'),
        Gruneisen:tr('格林艾森参数','Grüneisen parameter'),B:tr('体模量','Bulk modulus'),rms:tr('拟合均方根残差','Fit RMS error')
    };
    const warnings={
        identity:tr('内能与 F + TS 不符。核对单位与来源。','U differs from F + TS. Check units and provenance.'),
        excluded:tr('存在未计入的模式，需核对虚频、频率截断和 Γ 点设置。','Excluded modes. Check negative frequencies, cutoff and Γ settings.'),
        assumedUnits:tr('部分单位缺失，按 Phonopy 默认单位读取。','Some units are missing. Phonopy defaults assumed.'),
        negativeCv:tr('定容热容出现负值，请检查原始计算。','Negative heat capacity. Review the calculation.'),
        unstable:tr('存在低于 −0.1 THz 的虚频。热力学仅供诊断，不能据此判断稳定性。','Modes below −0.1 THz. Use these thermal results for diagnosis only.'),
        negativeCp:tr('出现负的定压热容，请核对能量与温度网格。','Negative Cp. Check energies and temperature spacing.')
    };
    const raw=ctx.computed?.thermal||await read('file',resultType(sources.file)==='qha'?'qha':'thermal');
    const isQha=raw.type==='qha';
    const files=[{key:'file',name:sources.file,raw}];
    if(sources.compare){
        const d=await read('compare',resultType(sources.compare)==='qha'?'qha':'thermal',true);
        if(d){
            if(d.type!==raw.type||!d.channels.some(c=>raw.channels.some(v=>v.id===c.id&&v.unit===c.unit)))note(errorOf({problem:'different'}));
            else files.push({key:'compare',name:sources.compare,raw:d});
        }
    }
    ctx.signal.throwIfAborted();
    for(const f of files)for(const w of f.raw.warnings)note(f.name+' · '+warnings[w]);
    const common=files.length===1||sameTemperatures(raw.T,files[1].raw.T);
    if(!common)note(errorOf({problem:'tempGrid'}));
    const sameSize=files.length===1||files[1].raw.meta.natom===raw.meta.natom;
    if(!sameSize)note(tr('两份数据的计算胞原子数不同，已优先显示每原子值。请再核对组成。','Cell sizes differ. Per-atom values preferred. Check composition.'));
    const card=el('section','rs-card sp-chart');
    const chan=select('th-channel',raw.channels.map(c=>[c.id,titles[c.id]]));
    const bases=[['cell',tr('每计算胞','Per cell')]];
    if(!isQha&&files.every(f=>f.raw.meta.natom)){
        bases.push(['atom',tr('每原子','Per atom')]);
        if(sameSize)bases.push(['formula',tr('每化学式单元','Per formula unit')]);
    }
    const basis=select('th-basis',bases,!sameSize&&bases.length>1?'atom':'cell');
    const fu=input('number','th-units',{value:1,min:1,step:1}),fuField=field(tr('每胞单元数','Units / cell'),fu);
    const ev=input('checkbox','th-ev'),diff=input('checkbox','th-delta');
    const top=row(field(tr('物理量','Quantity'),chan));
    if(bases.length>1)top.append(field(tr('归一方式','Normalization'),basis),fuField);
    if(!isQha)top.append(field(tr('能量用 eV','Energy in eV'),ev));
    if(files.length>1&&common)top.append(field(tr('差值 B − A','Difference B − A'),diff,tr('请先确认组成、计算设置与归一口径一致。','Check composition, settings and normalization first.')));
    const slider=input('range','th-slider',{min:0,max:raw.T.length-1,step:1,value:nearestTemperature(raw.T,300)});
    slider.setAttribute('aria-label',tr('温度点','Temperature sample'));
    const temp=input('number','th-temperature',{min:raw.T[0],max:raw.T.at(-1),step:'any'});
    const result=ref(el('strong','sp-number'),'th-value');
    const cursor=row(field(tr('温度 (K)','Temperature (K)'),temp),slider,result);
    cursor.classList.add('sp-cursor');
    const plot=ctx.plot('th-plot',hit=>{slider.value=nearestTemperature(raw.T,hit.x);draw();});
    card.append(top,plot.box,cursor);
    const inspect=el('section','rs-card sp-inspect');
    side.append(inspect);
    const original=raw.meta,quality=el('section','rs-card sp-inspect');
    const description=isQha?tr('准谐近似 · 温度表','QHA · Temperature table'):tr('声子热力学','Harmonic thermodynamics');
    quality.append(el('h3','',description),valuesTable(ui,[
        [tr('温度点','Samples'),raw.T.length+' · '+raw.T[0]+' – '+raw.T.at(-1)+' K'],
        ...(original.natom?[[tr('每胞原子','Atoms per cell'),original.natom]]:[]),
        ...(original.num_modes!=null?[[tr('计入模式 / 总数','Included / total modes'),(original.num_integrated_modes??'—')+' / '+original.num_modes]]:[]),
        ...(original.cutoff_frequency!=null?[[tr('频率截断','Cutoff frequency'),original.cutoff_frequency]]:[]),
    ],'th-info'));
    const guide=infoFold(ui,tr('如何解释这些量','Reading thermal properties'),
        tr('F 是晶格振动对亥姆霍兹自由能的贡献，通常已含零点能。U = F + TS。Cᵥ 对应定容过程。单个体积的热力学表不能确定高压相界。','F is the vibrational Helmholtz contribution and normally includes zero-point energy. U = F + TS. Cᵥ is at fixed volume. A single volume cannot determine a phase boundary.'),
        tr('QHA 的 G 和 Cₚ 取决于外压及多体积拟合。请核实压力和采样范围。参考结构不随温度形变，曲线上的点也不是 MD 帧。','QHA G and Cₚ depend on pressure and the volume fit. Check pressure and range. The reference structure stays fixed. Temperature samples are not MD frames.'),
        tr('每摩尔指当前选定的归一对象。更换归一方式会同时换算图、读数和 DAT。','Molar values refer to the selected basis. Changing basis updates the plot, readout and DAT together.'));
    quality.append(guide);
    primary.append(card,quality);
    const reference=frame&&(!original.natom||frame.atoms.length===original.natom);
    if(frame&&!reference)note(tr('参考晶胞的原子数与热力学文件不符，已停用结构显示。','Reference atom count does not match the thermal file. Structure disabled.'));
    if(ctx.computed?.volumeSet){ /* Updated from the selected temperature below. */ }
    else if(reference){
        const show=i=>scene.show({indices:new Set(i==null?[]:[i]),onPick:show,focus:i==null?null:{indices:[i]},
            note:(i==null?'':txtId(frame.atoms[i],i)+' · ')+tr('参考结构，仅用于核对计算胞。温度点不代表实际构型。','Reference cell only. Temperature samples do not give atomic configurations.')});
        show();
    }else side.append(el('p','rs-sub',referenceNote(ui,null)));
    const tip=ref(el('p','rs-note'),'th-tip');
    card.append(tip);
    let cachedKey='',cached;
    function draw(){
        tip.textContent='';
        fuField.hidden=basis.value!=='formula';
        try{
            const settings={basis:basis.value,formulaUnits:fu.valueAsNumber,ev:ev.checked};
            const key=JSON.stringify(settings);
            if(key!==cachedKey){
                cached=files.map(f=>({name:f.name,data:thermalScale(f.raw,settings)}));cachedKey=key;
            }
            const sets=cached;
            const channels=sets.map(s=>s.data.channels.find(c=>c.id===chan.value));
            const c=channels[0],comparable=channels.length>1&&channels[1]?.unit===c.unit;
            const i=slider.valueAsNumber,t=raw.T[i],v=c.values[i];
            temp.value=t;slider.setAttribute('aria-valuetext',t+' K');
            const curves=[{label:sets.length>1?'A · '+sets[0].name:titles[c.id],x:raw.T,y:c.values,markers:raw.T.length<15}];
            const values=[[titles[c.id],fmt(v)+' '+c.unit]];
            if(sets[0].data.zpe)values.push([tr('零点能','Zero-point energy'),fmt(sets[0].data.zpe.values[0])+' '+sets[0].data.zpe.unit]);
            const useDelta=diff.checked&&comparable&&common;
            if(!sameSize&&basis.value==='cell'&&diff.checked)fail('normalization');
            if(comparable){
                const second=sets[1].data.T,j=nearestTemperature(second,t);
                if(useDelta)curves.splice(0,1,{label:'Δ '+titles[c.id]+' (B − A)',x:raw.T,y:Float64Array.from(c.values,(z,k)=>channels[1].values[k]-z),markers:raw.T.length<15});
                else curves.push({label:'B · '+sets[1].name,x:second,y:channels[1].values,markers:second.length<15});
                if(t>=second[0]&&t<=second.at(-1)){
                    values.push(['B · '+second[j]+' K',fmt(channels[1].values[j])+' '+c.unit]);
                    if(common&&(sameSize||basis.value==='atom'))values.push(['B − A',fmt(channels[1].values[j]-v)+' '+c.unit]);
                }
            }else if(sets.length>1)tip.textContent=tr('对照文件没有同单位的此物理量。','Quantity unavailable in the same units for B.');
            result.textContent=(useDelta?'Δ ':'')+fmt(curves[0].y[i])+' '+c.unit;
            const unitName=Array.from(basis.options).find(o=>o.value===basis.value)?.textContent;
            inspect.replaceChildren(el('h3','',t+' K · '+unitName),valuesTable(ui,values));
            ctx.onTemperature?.(i);
            const model={title:description+' · '+c.id,xLabel:tr('温度 (K)','Temperature (K)'),yLabel:(useDelta?'Δ ':'')+titles[c.id]+' ('+c.unit+')',
                note:isQha?sources.file:unitName+' · '+sources.file,vlines:[{value:t}],
                curves:curves.map(line=>({...line,xUnit:'K',unit:c.unit})),
                hint:tr('点击曲线或拖动温度条，查看最近的实际采样点。','Click the curve or move the slider to inspect the nearest measured sample.')};
            plot.set(model);
            const exports=[{label:tr('主文件全部列','All primary columns'),filename:'phonopy-thermal',make:()=>thermalDat(sets.slice(0,1))}];
            if(sets.length>1){
                exports.push({label:tr('对照文件全部列','All comparison columns'),filename:'phonopy-reference',make:()=>thermalDat(sets.slice(1))});
                if(common)exports.push({label:tr('两份全部列','Both files'),filename:'phonopy-combined',make:()=>thermalDat(sets)});
            }
            if(common||sets.length===1)exports.push({label:tr('当前曲线','Current curves'),filename:'phonopy-view',
                make:()=>datFile([sets.map(f=>f.name).join(' | '),basis.value+' · '+c.unit],['T_K',...curves.map(x=>x.label+'_'+c.id)],
                    (function*(){for(const [k,x] of raw.T.entries())yield [x,...curves.map(r=>r.y[k])];})())});
            tools(exports,()=>model);status();
        }catch(e){tools();status(errorOf(e),true);plot.set(null);result.textContent='';inspect.replaceChildren();}
    }
    temp.onchange=()=>{
        if(!Number.isFinite(temp.valueAsNumber))temp.value=raw.T[slider.valueAsNumber];
        slider.value=nearestTemperature(raw.T,temp.valueAsNumber);draw();
    };
    for(const n of [chan,basis,ev,fu,diff])n.onchange=draw;
    slider.oninput=draw;
    draw();
}
