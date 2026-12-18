import {sameCubeGrid} from './cube-field.mjs';

const entries = {
    water:{file:'H2O.chg',instruction:['定位 H2O.chg 中的 O 和两个 H 电荷行，核对三个电荷的总和。','Find the O and two H charge rows in H2O.chg and sum the three reported charges.'],
        target:['3 项；电荷和与 0 e 相差不超过 0.000001 e。','3 rows; the charge sum is within 0.000001 e of zero.']},
    igmh:{file:'igmh-phenol/dg_inter.cub + sl2r.cub',instruction:['核对两份 CUBE 的第 4–6 行网格，选择片段间 δg 字段，并查看阈值 0.01。','Check grid lines 4–6 in both CUBE files, then inspect the interfragment δg field at 0.01.'],
        target:['两网格均为 42 × 26 × 24；显示阈值为 0.01。','Both grids are 42 × 26 × 24; the display isovalue is 0.01.']},
    nci:{file:'phenol-dimer/func2.cub + func1.cub',instruction:['核对两份网格的第 4–6 行；RDG 用于等值面，另一文件用于按 sign(λ₂)ρ 着色。','Check grid lines 4–6 in both files; use RDG for the isosurface and the second file for sign(λ₂)ρ colors.'],
        target:['网格为 42 × 26 × 24；RDG 阈值为 0.5，并保留带符号的颜色场。','The grids are 42 × 26 × 24; the RDG isovalue is 0.5 and the color field retains its sign.']},
    clf3:{file:'ClF3.chg',instruction:['核对 ClF3.chg 中 4 个电荷行和元素顺序，检查 Cl 是第一项。','Check the four charge rows and the element order in ClF3.chg; verify Cl is first.'],
        target:['Cl 为 +0.590849 e；其余 3 行为 F。','Cl is +0.590849 e; the remaining three rows are F.']},
    polyyne:{file:'polyyne.pqr',instruction:['用 PQR 的原子记录核对首末原子及电荷，不把最后一列半径当电荷。','Use the PQR atom records to check the first and last charges; the last field is the radius, not the charge.'],
        target:['共有 16 个原子；首末电荷均为 +0.2524 e。','There are 16 atoms; the first and last charges are both +0.2524 e.']}
};
export const multiwfnPractice = id => entries[id] ?? null;
export function checkMultiwfnPractice(sample){
    const exercise=multiwfnPractice(sample?.id);
    if(!exercise)return {ok:false};
    const atoms=sample.frame?.atoms ?? [], values=sample.charge?.byAtom ?? [];
    if(sample.id==='water'){
        const q=values.length===3&&values.every(a=>Number.isFinite(a?.charge)) ? values.reduce((s,a)=>s+a.charge,0) : null;
        return {ok:q!==null&&Math.abs(q)<=1e-6&&atoms.map(a=>a.element).join(',')==='O,H,H',rows:values.length,chargeSum:q};
    }
    if(sample.id==='clf3'||sample.id==='polyyne'){
        const element=atoms.map(a=>a.element).join(',');
        const first=values[0]?.charge, last=values.at(-1)?.charge;
        return {ok:sample.id==='clf3' ? values.length===4&&element==='Cl,F,F,F'&&first===0.590849 :
            values.length===16&&atoms.length===16&&first===0.2524&&last===0.2524,
            rows:values.length,first,last};
    }
    const {a,b}=sample.grid ?? {};
    const dims=a?.dimensions?.join('×');
    const aligned=Boolean(a&&b&&sameCubeGrid(a,b));
    const colorMinimum=b?.values?.reduce((min,v)=>Math.min(min,v),Infinity);
    return {ok:aligned&&dims==='42×26×24'&&(sample.id==='igmh'||colorMinimum<0),dims,aligned,
        isovalue:sample.id==='igmh'?0.01:0.5,colorMinimum};
}
