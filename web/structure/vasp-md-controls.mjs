import {vaspMdSchedule} from './vasp-md-plan-view.mjs';

// Only geometry and optional ion velocities are imported into a new MD run.
export function vaspMdMessages(tr){
    return {
        mdOnly:tr('当前帧初速度只适用于分子动力学。','Frame velocities require a molecular dynamics task.'),
        mdVelocityMissing:tr('缺少完整的三分量速度。请改为按温度起算，或检查源原子行','A velocity is missing or invalid. Initialize by temperature or check source atom'),
        mdVelocityUnit:tr('无法核实速度单位或换算结果。请核对源文件或改为按温度起算。','Velocity units or conversion could not be verified. Check the source or initialize by temperature.'),
        mdVelocityFixed:tr('固定方向存在速度。请核对源原子行及晶格方向','Nonzero velocity along a fixed direction. Check source atom and lattice axis'),
        mdVelocityRounded:tr('固定轴速度残差在 VASP 输出的 8 位有效数字舍入范围内。已保留原值，请核对固定方向。','A fixed-axis velocity residual fits the eight-digit VASP rounding bound. Original values preserved. Check the fixed directions.'),
        mdFrozen:tr('所有原子均固定。请先释放可运动的方向，或改做静态计算。','All atoms are fixed. Release some coordinates before MD or choose Static SCF.'),
        mdFixedCell:tr('升降温和分段仅适用于固定晶胞的速度缩放。','Ramps and stages require fixed-cell velocity rescaling.'),
        mdInterval:tr('缩放间隔不能超过首段步数。','The rescaling interval cannot exceed the first run length.'),
        mdZeroVelocity:tr('当前帧所有速度均为零。请核对是否需要按温度随机起算。','All frame velocities are zero. Check whether thermal initialization is intended.'),
        mdLowTemperature:tr('低于 0.1 K 时，部分 VASP 分支可能按优化处理。请复核温度。','Below 0.1 K, some VASP paths may assume optimization. Check the temperatures.'),
        mdIncompleteBlock:tr('末尾不足一个完整分块，5.4.4 可能少跑。请核对 OUTCAR，或让 NSW 能被 NBLOCK × KBLOCK 整除。','A partial block can shorten the run in 5.4.4. Check OUTCAR or make NSW divisible by NBLOCK × KBLOCK.'),
        mdResetBlock:tr('分块过大。5.4.4 会调整间隔，请核对 OUTCAR 中的 NBLOCK 和 KBLOCK。','Oversized block. Check the adjusted NBLOCK and KBLOCK in the 5.4.4 OUTCAR.'),
        mdMissEnd:tr('按完整分块估算，末步未缩放。需要在末步施加终温时，将 NBLOCK 设为 1。','With complete blocks, the final step is between rescalings. Set NBLOCK to 1 to apply the end temperature on that step.')
    };
}

export function vaspMdControls(options){
    const {tr,row,num,list,check,fold,tip,nodes,labels,frame}=options;
    const source=row(num('temperature','TEBEG (K)',{min:0}),
        list('mdVelocity',tr('初速度','Initial velocities'),[
            ['temperature',tr('按温度生成','From temperature')],['frame',tr('读取当前帧','From current frame')]]));
    const sourceStep=num('mdSourceDt',tr('源速度的 POTIM (fs)','Original POTIM (fs)'),{min:0},
        tr('Direct 速度按源文件的每步位移换算。请填写原时间步长。','Direct velocities are fractions per source step. Enter its original length.'));
    const thermal=list('mdThermal',tr('固定晶胞控温','Fixed-cell method'),[
        ['nose',tr('Nosé · NVT','Nosé · NVT')],['rescale',tr('速度缩放 · 升降温','Velocity rescaling · ramp')]]);
    const ramp=row(num('mdEnd',tr('终温 · TEEND (K)','End · TEEND (K)'),{min:0}),
        num('mdInterval',tr('间隔 · NBLOCK (步)','NBLOCK (steps)'),{min:1,step:1}));
    const stages=check('mdStages',tr('另备平衡与采样输入','Add equilibration and sampling'));
    const counts=row(num('mdEquilibrate',tr('平衡步数 · NVT','Equilibration · NVT'),{min:1,step:1}),
        num('mdSample',tr('采样步数','Sampling steps'),{min:1,step:1}),
        list('mdSampleMode',tr('采样系综','Sampling ensemble'),[['nvt','NVT'],['nve','NVE']]));
    const handoff=tip(tr('首段用上方 NSW。后两段各用独立目录，按 MD-PLAN.txt 从上段 CONTCAR 传递坐标和速度，重新初始化电子和控温器。',
        'NSW above sets stage 1. Use separate folders for stages 2 and 3. Follow MD-PLAN.txt to transfer positions and velocities from CONTCAR and reset electronic and thermostat state.'));
    const method=fold('mdControl','控温与分段','Temperature and stages',thermal,ramp,stages,counts,handoff);
    const schedule=vaspMdSchedule(options),summary=schedule.host;
    function layout(name){
        const active=name==='nvt'||name==='nve',fixed=name==='nvt'&&!nodes.npt.checked;
        const useFrame=active&&nodes.mdVelocity.value==='frame',scaling=fixed&&nodes.mdThermal.value==='rescale';
        source.hidden=labels.mdVelocity.hidden=summary.hidden=!active;
        sourceStep.hidden=!useFrame||frame.velocityUnit!=='direct/step';
        method.hidden=labels.mdThermal.hidden=!fixed;
        ramp.hidden=stages.hidden=labels.mdEnd.hidden=labels.mdInterval.hidden=!scaling;
        counts.hidden=handoff.hidden=labels.mdEquilibrate.hidden=labels.mdSample.hidden=labels.mdSampleMode.hidden=!scaling||!nodes.mdStages.checked;
        labels.temperature.querySelector('span').textContent=(scaling?tr('起温','Start'):
            name==='nve'?useFrame?tr('参考温度','Reference'):tr('初温','Initial'):tr('目标温度','Target'))+' · TEBEG (K)';
        return {useFrame,scaling};
    }
    return {fields:[source,sourceStep,method,summary],layout,...schedule};
}
