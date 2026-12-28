import {titles,shortNames,categories} from './potential-method-titles.mjs';

// Users often know a physical observable or an acronym, not the menu name.
// Each entry opens the task editor only. A search never applies a numerical preset.
export const methodAliases=Object.freeze({
    relax:'几何优化 几何弛豫 最小化 geometry optimization minimization FIRE BFGS LBFGS CG',
    pressure:'变胞优化 带压优化 变胞弛豫 压力优化 cell relaxation enthalpy optimization',
    cycle:'压力循环 hysteresis decompression',
    md:'分子模拟 分子动力学 单段模拟 基础积分 升降温 起始温度 终止温度 起始压力 终止压力 加卸压 MD NVT NVE NPT 温浴 压浴 控温 控压 single run temperature ramp pressure ramp thermostat barostat',
    ensembleRun:'动力学 续算 系综 系综采样与续算 NVT NVE NPT 温浴 压浴 Nosé Nose Hoover Langevin MTK trajectory restart ensemble sampling and restart',
    protocol:'分段动力学 多段动力学 多阶段 逐段编辑 阶段方案 multi stage MD staged protocol edit stages',
    magnetic:'磁矩 磁性 CHGNet magnetism',
    elastic:'弹性常数 弹性矩阵 杨氏模量 泊松比 elastic constants Young modulus Poisson',
    phonons:'声子谱 声子色散 DOS phonon bands dispersion',
    qha:'准谐近似 热膨胀 体膨胀 quasiharmonic quasi harmonic',
    cineb:'攀爬 NEB climbing image',
    biasMeta:'元分子动力学 元动力学 metadynamics well tempered MetaD',
    biasUmbrella:'伞采样 umbrella sampling PMF',
    biasExchange:'副本交换 replicas REMD parallel tempering',
    pimd:'路径积分 核量子 path integral quantum nuclei',
    effectivePhonons:'有限温度声子 高温声子 温度声子 finite temperature phonons',
    tdepFit:'温度下的声子 温度相关声子谱 有限温度声子 有效势 TDEP finite temperature phonons',
    tdepBands:'温度声子谱 有限温度声子 温度色散 effective phonon bands',
    thermalGrid:'定压热容 热容 热膨胀 扫温 扫压 heat capacity thermal expansion',
    thermalElastic:'有限温度弹性 高温弹性 temperature dependent elasticity',
    thermalCurrent:'热导 热导率 Green Kubo conductivity',
    diffusionTensor:'均方位移 扩散系数 MSD diffusivity',
    ionConduction:'离子电导率 离子迁移 ionic conductivity',
    shearViscosity:'剪切粘度 液体粘度 Green Kubo',
    localPhases:'局部结构 晶界 晶粒 local order grains',
    scattering:'粉末衍射 XRD PDF powder diffraction',
    electronicDos:'电子性质 带隙 DOS band gap',
    opticalSpectra:'红外光谱 拉曼光谱 IR Raman',
    referenceRegions:'压力分区 温压分区 分区评估 按温压验势 温压验证 温度分区 验证集 validation grid pressure bins',
    modelSpread:'挑帧 筛帧 代表帧 多势复算 复算预算 分歧筛选 主动选帧 shortlist representative frame selection review budget',
    modelCalibration:'校准 误差分箱 漏报率 reliability calibration',
    derivativeCheck:'导数一致性 能量力自检 力自检 应力自检 有限差分 数值力 finite differences consistency check',
    endpointCheck:'优化终点 终点对比 终点复核 交叉计算 多势优化 relaxed endpoints cross check',
    trajectoryWatch:'分歧监测 动力学分歧 轨迹分歧 监控 多势监测 在线复核 MD disagreement watchdog',
    seedReplicas:'随机种子 独立重复 多种子 多随机种子 种子对比 采样收敛 有效样本 多条轨迹 MD replicas seed convergence effective sample size ESS',
    minimaHopping:'极小值跳跃 全局搜索 minima hopping',
    wulffShape:'晶形预测 表面晶形 晶体形貌 Wulff construction',
    slipBarrier:'滑移势垒 层错 GSFE gamma surface',
    vacancyBinding:'掺杂空位 缺陷结合能 vacancy dopant',
    harmonicRate:'跃迁速率 HTST attempt frequency',
    committor:'承诺概率 分裂概率 shooting probability',
    jumpNetwork:'跳跃扩散 跃迁扩散 diffusion network',
    freeEnergyCorrection:'自由能微扰 自由能校正 权重重叠 单点校正 FEP Zwanzig reweighting perturbation',
    modeSoftening:'高压声子 软模追踪 soft mode',
    pressureHull:'凸包 分解焓 convex hull',
    phaseBracket:'相变压力 压力夹逼 phase boundary'
});
const clean=s=>s.normalize('NFKC').toLowerCase().trim().replace(/(?<=[\p{L}\p{N}])_(?=[\p{L}\p{N}])/gu,' ').replace(/[\s‑–—-]+/g,' ');
const words=s=>clean(s).split(' ').filter(Boolean);
const namesById=new Map(shortNames.map(([id,...names])=>[id,names]));
const groupById=new Map(categories.flatMap(([zh,en,...ids])=>ids.map(id=>[id,clean(zh+' '+en)])));
const rows=titles.map(([id,zh,en])=>{
    const aliases=methodAliases[id]||'';
    const item=Object.freeze({id,zh,en});
    const names=[id,zh,en,...namesById.get(id)||[]].map(clean);
    return {item,names,terms:new Set(words(aliases)),text:names.join(' ')+' '+clean(aliases),group:groupById.get(id)};
});
const prefix=/^(?:通用势(?:函数)?|势函数|机器学习势|(?:ml )?potentials?\b)(?:计算工作台|计算|工作台| workbench)?[\s·:：]*/;
export function methodQueryText(s){
    return typeof s==='string'&&s.length<=320?clean(s).replace(prefix,'').trim():'';
}
export function isMethodQuery(s){return typeof s==='string'&&prefix.test(clean(s));}
const byId=new Map(rows.map(({item})=>[item.id,item]));
export function potentialMethod(id){return byId.get(id);}
export function searchPotentialMethods(query){
    const q=methodQueryText(query);
    if(q.length<2||q.length>160)return [];
    const terms=words(q),matches=[];
    for(const {item,names,text,group,terms:aliases} of rows){
        if(!terms.every(t=>text.includes(t)||group.includes(t)))continue;
        const rank=!terms.every(t=>text.includes(t))?5:names.includes(q)?0:names.slice(1).some(n=>n.includes(q))?1:
            aliases.has(q)?2:text.includes(q)?3:4;
        matches.push({item,rank});
    }
    return matches.sort((a,b)=>a.rank-b.rank).map(m=>m.item);
}
