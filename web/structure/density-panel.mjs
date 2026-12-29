import {densityDifference,densityCube,densityDat,planeProfile,isVolumeFile,isChargeFile} from './density-field.mjs';
import {researchUI,prettyNumber} from './research-ui.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';

export function mountDensity({ui,entries,file,resolvePath,original,receive,reading,show,saveDat,saveChart,saveCube,feedback}){
    const {doc,el,field,fields,button,select,input,fileControl}=ui;
    const {tr,text}=researchUI(doc);
    const tag=(key,node)=>{node.dataset.density=key;return node;};
    const diff=tag('panel',el('details','','vout-panel density-difference'));
    const mode=tag('mode',select([['two','A − B − C'],['one','A − B']]));
    const unit=(id)=>tag(id,select([['','—'],['bohr','bohr⁻³'],['angstrom','Å⁻³']]));
    const unitA=unit('unit-a'),unitB=unit('unit-b'),unitC=unit('unit-c');
    const confirm=tag('confirm',input('checkbox'));
    const fragment=label=>fileControl(entries,label,item=>isVolumeFile(item.name));
    const b=fragment('片段 B'),c=fragment('片段 C');
    b.path.placeholder=c.path.placeholder=file.path.placeholder;
    tag('b',b.dropdown);tag('c',c.dropdown);tag('b-path',b.path);tag('c-path',c.path);
    const blockB=fields(...b.fields,field('B · 密度单位',unitB));
    const blockC=fields(...c.fields,field('C · 密度单位',unitC));
    const calculate=tag('calculate',button('计算差分',run));
    calculate.classList.add('primary');
    const help=el('p','A 为已读取的完整体系。B、C 使用同一原点、晶胞和网格，保留片段在 A 中的位置。CUBE 的密度单位请按实际输出选择。','vout-caption');
    diff.append(el('summary','差分电荷密度'),help,fields(field('差分公式',mode),field('A · 密度单位',unitA)),
        blockB,blockC,fields(field('已核实均为可比的总电子密度',confirm),calculate));
    const report=tag('report',el('section','','density-report'));
    report.hidden=true;
    const readout=tag('stats',el('div','','density-stats'));
    const detail=tag('files',el('p','','density-caption'));
    const warning=tag('warning',el('p','','density-warning'));
    const profileAxis=tag('axis',select([['0','a'],['1','b'],['2','c']]));profileAxis.value='2';
    const chart=tag('plot',button('绘制平面平均',plot));
    const table=tag('dat',button('导出平面平均 DAT',exportProfile));
    const cubeExport=tag('cube',button('导出差分 CUBE',exportCube));cubeExport.hidden=!saveCube;
    const restore=tag('original',button('返回原始场 A',restoreA));
    const outcome=tag('help',el('p','正值为电子积累，负值为电子耗减。沿所选分数坐标的等值面计算平均，距离沿平面法向。净积分为有符号的电子数变化。','vout-caption'));
    const exportNote=el('p','','vout-caption'),tableSave=tableSaveFeedback({tr,text},exportNote);
    report.append(readout,detail,warning,outcome,fields(field('平面法向对应轴',profileAxis),chart,table,cubeExport,restore),exportNote);
    let current,names=[],profile;
    function restoreA(){
        tableSave.reset();
        if(current && original().data)show(original().data);
        current=profile=undefined;report.hidden=true;
    }
    function update(clear=true){
        if(clear){confirm.checked=false;restoreA();}
        const two=mode.value==='two';
        blockC.hidden=!two;
        for(const [select,value] of [[unitA,original().path],[unitB,b.value()],[unitC,c.value()]]){
            const known=isChargeFile(value);
            if(known)select.value='angstrom';
            else if(select.disabled)select.value='';
            select.disabled=known;
        }
    }
    for(const control of [b.dropdown,b.path,c.dropdown,c.path,mode,unitA,unitB,unitC]){
        control.addEventListener(control.type==='text'?'input':'change',()=>{
            if(control===b.path || control===b.dropdown)unitB.value='';
            if(control===c.path || control===c.dropdown)unitC.value='';
            update();
        });
    }
    const display=n=>prettyNumber(n,7);
    function draw(relabel=false){
        if(!current)return;
        tableSave.refresh();
        cubeExport.title=tr('导出 CUBE 时，坐标和密度使用原子单位。','The exported CUBE uses atomic units for coordinates and density.');
        if(!relabel || !profile)profile=planeProfile(current,+profileAxis.value);
        readout.replaceChildren();
        for(const [label,value] of [[tr('电子积累','Accumulation'),profile.positive],[tr('电子耗减','Depletion'),profile.negative],
            [tr('净积分','Net integral'),profile.total]]){
            const metric=el('div');
            metric.append(el('span',label),el('strong',display(value)+' e⁻'));
            readout.append(metric);
        }
        detail.textContent=current.contributions.map((v,i)=>String.fromCharCode(65+i)+' · '+names[i].split('/').at(-1)+' · '+
            display(v.electrons)+' e⁻').join('   /   ');
        detail.title=names.join('\n');
        const notes=[];
        if(current.composition===false)notes.push(tr('片段元素计数与完整体系不同。','The fragments and full system have different element counts.'));
        if(current.composition===null)notes.push(tr('元素信息不足，无法核对片段组成。','Insufficient element data to check composition.'));
        if(Math.abs(profile.total)>.01)notes.push(tr('净积分偏离零超过 0.01。请核对体系电荷、密度单位和采样精度。','Net change exceeds 0.01 electrons in magnitude. Check charges, density units and grid sampling.'));
        warning.hidden=!notes.length;warning.textContent=notes.join(' ');
        report.hidden=false;
    }
    async function run(){
        const source=original();
        if(current)restoreA();
        if(!source.data || !source.path || !confirm.checked)return feedback(tr('请先读取 A，并确认文件都是可比的总电子密度。','Read A and confirm that the inputs are comparable total electron densities.'));
        const parts=mode.value==='two'?[b,c]:[b];
        if(parts.some(f=>!f.value()))return feedback(tr('请为公式中的每一项选择文件。','Select a file for every term.'));
        const units=[unitA.value,unitB.value,unitC.value].slice(0,parts.length+1);
        if(units.some(v=>!v))return feedback(tr('请确认每份 CUBE 文件的密度单位。','Select a density unit for every CUBE file.'));
        await reading(async(signal,progress)=>{
            const paths=[source.path,...parts.map(f=>f.value())].map(resolvePath);
            if(new Set(paths).size!==paths.length)throw Error('差分各项不能使用同一个文件。');
            if(paths.some(name=>!isVolumeFile(name)))throw Error('请选择 CHGCAR、CHG 或 CUBE 文件。');
            const inputs=paths.slice(1).map((path,i)=>async()=>{
                feedback(tr('正在读取并核对片段 ','Reading and checking fragment ')+(i===0?'B':'C'));
                return receive(path,signal);
            });
            const result=await densityDifference(source.data,inputs,{signal,units,progress:(_,n)=>progress(n,1)});
            signal.throwIfAborted();
            names=paths;current=result;
            show(result);draw();diff.open=false;ui.body.scrollTop=0;
        });
    }
    function plot(){
        if(!profile || !current)return;
        const k='abc'[+profileAxis.value],x=profile.x;
        showFigureStudio(doc,{kind:'density',title:current.title,xLabel:tr('法向距离','Normal distance')+' (Å)',
            yLabel:'Δn (Å⁻³)',curves:[{x,y:profile.mean,xUnit:'Å',unit:'Å⁻³',color:'#087f95',label:'Δn · '+k}]},saveChart,ui.dialog);
    }
    async function exportProfile(){
        if(!profile || !current || !saveDat)return;
        return tableSave.write(()=>saveDat('density-profile-'+'abc'[+profileAxis.value],densityDat(current,profile,names)));
    }
    async function exportCube(){
        if(!current || !saveCube)return;
        await reading((signal,progress)=>tableSave.write(async()=>{
            const output=await densityCube(current,{signal,progress});
            signal.throwIfAborted();
            return saveCube(output);
        }));
    }
    profileAxis.onchange=()=>{tableSave.edited();draw();};
    update(false);
    return {diff,report,relabel:()=>draw(true),reset(){
        tableSave.reset();
        current=profile=undefined;report.hidden=true;confirm.checked=false;unitA.value='';update(false);
    }};
}
