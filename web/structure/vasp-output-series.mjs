export const Groups = {
    energy:['能量','eV',[['toten','自由能 TOTEN'],['noEntropy','无熵能量'],['sigma0','零展宽能量'],['etotal','MD 扩展体系能量 ETOTAL'],['ekin','离子动能'],['ekinLattice','晶格动能']]],
    relative:['相对能量','eV',[['energyDelta','相对首步 ΔTOTEN']]],
    force:['受力统计','eV/Å',[['forceMax','最大力模长'],['forceRms','RMS 力']]],
    atomForce:['所选原子受力','eV/Å',[['selFx','Fx'],['selFy','Fy'],['selFz','Fz'],['selFn','力模长']]],
    pressure:['原文压力','kbar',[['pressure','外压（OUTCAR）']]],
    stress:['应力分量','kbar',[['sxx','XX'],['syy','YY'],['szz','ZZ'],['sxy','XY'],['syz','YZ'],['szx','ZX']]],
    volume:['晶胞体积','Å³',[['volume','体积']]],
    lattice:['晶格长度','Å',[['a','a'],['b','b'],['c','c']]],
    angle:['晶格夹角','°',[['alpha','α'],['beta','β'],['gamma','γ']]],
    magnetic:['晶胞总磁矩','μB',[['magTotal','总磁矩'],['magNorm','总磁矩模长'],['magX','自旋 1'],['magY','自旋 2'],['magZ','自旋 3']]],
    atomMag:['所选原子投影磁矩','μB',[['selMx','投影磁矩／自旋 1'],['selMy','自旋 2'],['selMz','自旋 3'],['selMn','投影磁矩模长']]],
    temperature:['温度','K',[['temperature','瞬时温度'],['temperatureTarget','输入参考温度'],['temperatureRescale','缩放目标估算']]],
    scf:['电子迭代次数','次',[['scfCount','SCF 迭代次数']]],
    scfChange:['末次电子能量变化','eV',[['scfDelta','末次电子能量变化']]],
    fermi:['费米能级','eV',[['fermi','费米能级']]]
};

export const Tabs = [
    ['能量',['energy','relative']],['原子受力',['force','atomForce']],
    ['压力与晶胞',['pressure','stress','volume','lattice','angle']],['磁矩',['magnetic','atomMag']],
    ['MD 热力学',['temperature']],['收敛诊断',['scf','scfChange','fermi']]
];

export function getAxis(run,requested,firstStep,manualDt) {
    const reported = run?.settings?.POTIM;
    const dt = Number.isFinite(reported) && reported > 0 ? reported : Number.isFinite(manualDt) && manualDt > 0 ? manualDt : undefined;
    const time = requested !== 'step' && run?.kind==='md';
    const unit = requested==='fs' ? 'fs' : 'ps';
    return {dt,time,unit,firstStep,label:time ? '时间 ('+unit+')' : '离子步',
        value:row=>time ? (dt ? Number(((row.step-firstStep)*dt/(unit==='ps' ? 1000 : 1)).toPrecision(15)) : undefined) : row.step};
}

export function summarize(values) {
    let n=0,sum=0,mean=0,lo=Infinity,hi=-Infinity;
    for (const value of values) if (Number.isFinite(value)) {
        lo=Math.min(lo,value); hi=Math.max(hi,value);
        const d=value-mean;
        mean+=d/++n; sum+=d*(value-mean);
    }
    return n ? {n,mean,lo,hi,std:Math.sqrt(sum/n)} : null;
}

export const outcarColumnName = (key,unit) => {
    const names = {toten:'TOTEN',etotal:'ETOTAL',sigma0:'energy_sigma0',noEntropy:'energy_without_entropy',energyDelta:'delta_TOTEN',
        forceMax:'max_force',forceRms:'rms_force',forceAtom:'max_force_atom',temperature:'temperature',temperatureTarget:'reference_temperature',
        temperatureRescale:'estimated_rescale_target',
        selFx:'Fx',selFy:'Fy',selFz:'Fz',selFn:'force_magnitude',selMx:'projected_m1',selMy:'projected_m2',selMz:'projected_m3',
        selMn:'projected_magnitude',magTotal:'total_moment',magNorm:'total_moment_magnitude',magX:'total_m1',magY:'total_m2',magZ:'total_m3',
        ekin:'ionic_kinetic_energy',ekinLattice:'lattice_kinetic_energy',scfCount:'scf_iterations',scfDelta:'last_scf_energy_change',fermi:'fermi_energy',
        sxx:'stress_xx',syy:'stress_yy',szz:'stress_zz',sxy:'stress_xy',syz:'stress_yz',szx:'stress_zx',
        a:'lattice_a',b:'lattice_b',c:'lattice_c'};
    const suffix = {'eV':'eV','eV/Å':'eV_A','Å³':'A3','Å':'A','μB':'muB','°':'deg','kbar':'kbar','GPa':'GPa','K':'K'}[unit];
    return [names[key] || key,suffix].filter(Boolean).join('_');
};
export function outcarDat(rows,axis,curves) {
    const columns = [
        ...(axis.time ? ['time_'+axis.unit] : []),'ionic_step',
        ...curves.map(curve=>outcarColumnName(curve.key,curve.unit))
    ];
    const lines=[columns.join('\t')];
    for (const row of rows) {
        const values=curves.map(curve=>curve.value(row));
        lines.push([...(axis.time ? [axis.value(row)] : []),row.step,...values]
            .map(n=>Number.isFinite(n) ? n : '').join('\t'));
    }
    return lines.join('\n')+'\n';
}
export function scfDat(rows,step) {
    const lines=['ionic_step\tscf_iteration\tenergy_eV\tenergy_change_eV\teigenvalue_energy_change_eV'];
    for (const row of rows) lines.push([step,row.iteration,row.energy,row.delta,row.eigenDelta]
        .map(n=>Number.isFinite(n) ? n : '').join('\t'));
    return lines.join('\n')+'\n';
}
