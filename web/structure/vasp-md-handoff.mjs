import {parseVasp,readVaspRestart,writePoscar} from './vasp.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {prepareVaspMd} from './vasp-md-input.mjs';

const axes=[0,1,2];
function fail(issue,subject){
    throw Object.assign(new Error(issue),{issue,subject});
}

function compareFrames(source,frame){
    if(source.atoms.length!==frame.atoms.length)fail('count',frame.atoms.length);
    // Compare the actual vectors, not just volume and side lengths. The flags
    // below constrain components in the original (possibly oblique) basis.
    for(const j of axes){
        if(frame.cell[j].some((v,k)=>Math.abs(v-source.cell[j][k])>5e-8))fail('cell','abc'[j]);
    }
    const original=coordinateTransform(source.cell),next=coordinateTransform(frame.cell);
    let fixed=0;
    for(const [i,site] of source.atoms.entries()){
        const other=frame.atoms[i];
        if(other.element!==site.element||other.type!=null)fail('species',i+1);
        const movable=j=>site.movable?.[j]!==false;
        if(axes.some(j=>movable(j)!==(other.movable?.[j]!==false)))fail('flags',i+1);
        if(!site.movable?.includes(false))continue;
        const a=original.toFractional(site.position),b=next.toFractional(other.position);
        for(const j of axes)if(!movable(j)){
            fixed++;
            const d=a[j]-b[j];
            // A periodic wrap by an integer translation must remain legal.
            if(!Number.isFinite(d)||Math.abs(d-Math.round(d))*Math.hypot(...source.cell[j])>1e-6)
                fail('fixed',(i+1)+' · '+'abc'[j]);
        }
    }
    return fixed;
}

function instructions(project,stage,target,info){
    const md=project.md;
    const lines=[
        'VASP '+md.version+' · 0'+(target-1)+' → 0'+target+' · '+stage.mode.toUpperCase(),
        stage.name+' → INCAR · '+stage.steps+' × '+md.dt+' fs',
        '上段最终 CONTCAR → POSCAR · Previous final CONTCAR → POSCAR',
        info.count+' atoms · '+info.fixed+' fixed components · '+info.source+' → Å/fs',
        '最大速率 / Max speed · '+info.maxSpeed+' Å/fs','',
        '请在独立空目录中运行。自行提供顺序和版本一致的 POTCAR。POTCAR.spec 只列出所需势。',
        '同元素位点顺序和上段是否正常结束需自行核对。检查温度与能量，平衡充分后再采样。',
        '不沿用波函数、电荷密度、控温器或预测校正状态。NVE 不控制温度。',
        'Use a separate empty directory. Supply the same POTCAR in the same order. POTCAR.spec only lists the potentials.',
        'Verify completion and the order of sites of the same species. Check temperature, energy and equilibration before sampling.',
        'Fresh electronic start. Thermostat and predictor-corrector state reset. NVE does not regulate temperature.',
        ...(info.rounded?['固定轴残差在速度舍入范围内，请复核。 / Check fixed-axis residuals within velocity rounding bounds.']:[]),
        '','POSCAR row  |  original structure row  |  element'];
    let row=0;
    for(const group of project.groups)for(const index of group.indices)lines.push(++row+'\t'+(index+1)+'\t'+group.element);
    return lines.join('\n')+'\n';
}

// This only consumes the currently generated fixed-cell plan and a single
// user-selected text. Neither the source filename nor the CONTCAR title travels.
export function buildVaspMdHandoff(project,text,target){
    const md=project?.md;
    if(![2,3].includes(target)||md?.stages?.length!==3||md.mode!=='rescale')fail('plan');
    const stage=md.stages[target-1];
    const get=name=>{
        const value=project.files.find(f=>f.name===name)?.text;
        if(!value)fail('plan');
        return value;
    };
    const control=get(stage.name);
    const kpoints=get('KPOINTS'),spec=get('POTCAR.spec');
    const source=parseVasp(get('POSCAR')).getFrame(0);
    let restart;
    try{restart=readVaspRestart(text);}catch{fail('format');}
    const {frame,predictorDt}=restart;
    if(restart.latticeVelocities)fail('lattice');
    if(restart.emptyGroup)fail('species');
    const fixed=compareFrames(source,frame);
    if(predictorDt!=null&&Math.abs(predictorDt-md.dt)>1e-8*Math.max(Math.abs(predictorDt),md.dt))
        fail('step',predictorDt);
    if(!frame.velocityUnit)fail('mdVelocityMissing');
    // Every stage of this plan has the same POTIM. Direct velocities without
    // a predictor block require the user's confirmation of that source step.
    const cfg={job:stage.mode,mdVelocity:'frame',mdSourceDt:md.dt,mdThermal:'nose',mdStages:false};
    const {prepared,maxSpeed,rounded,source:unit}=prepareVaspMd(cfg,frame,frame,16);
    if(!(maxSpeed>0))fail('zero');
    const poscar=writePoscar(prepared,{precision:16,includeVelocities:true});
    const info={count:frame.atoms.length,fixed,maxSpeed,source:unit,rounded,predictorDt};
    const files=[{name:'INCAR',text:control},{name:'KPOINTS',text:kpoints},{name:'POSCAR',text:poscar},
        {name:'POTCAR.spec',text:spec},{name:'CHECKLIST.txt',text:instructions(project,stage,target,info)}];
    return {target,files,...info};
}
