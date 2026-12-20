// This is a read-only display. Generator drafts are independent for each style.
// https://docs.lammps.org/units.html · LAMMPS 3D pressure, 1 atm = 101325 Pa.
export const lammpsInputUnits=Object.freeze({
    metal:Object.freeze({length:'Å',mass:'g/mol',time:'ps',energy:'eV',temp:'K',pressure:'bar',force:'eV/Å',velocity:'Å/ps',toGPa:1e-4}),
    real:Object.freeze({length:'Å',mass:'g/mol',time:'fs',energy:'kcal/mol',temp:'K',pressure:'atm',force:'(kcal/mol)/Å',velocity:'Å/fs',toGPa:1.01325e-4}),
    lj:Object.freeze({length:'σ',mass:'m',time:'τ',energy:'ε',temp:'ε/kB',pressure:'ε/σ³',force:'ε/σ',velocity:'σ/τ'})
});

export function unitSummary(style,tr){
    const u=lammpsInputUnits[style];
    return [tr('长度','Length')+' '+u.length,tr('能量','Energy')+' '+u.energy,tr('力','Force')+' '+u.force,
        tr('压力','Pressure')+' '+u.pressure,tr('速度','Velocity')+' '+u.velocity].join(' · ');
}

export function unitGuide(style,tr){
    if(style==='lj')return tr('约化单位。时间 τ，温度 ε/kB。请核对质量、σ 和 ε 的基准。坐标按约化长度读取，不自动换算为 Å 或 GPa。',
        'Reduced units. Time in τ, temperature in ε/kB. Check mass, σ and ε. Coordinates are reduced lengths. No automatic conversion to Å or GPa.');
    const u=lammpsInputUnits[style];
    return (style==='real'?'1 fs = 0.001 ps · 1 atm = 0.000101325 GPa':'0.001 ps = 1 fs · 1 bar = 0.0001 GPa')+
        ' · '+tr('质量','Mass')+' '+u.mass+' · '+tr('温度','Temperature')+' '+u.temp;
}

export function unitEquivalent(style,kind,value){
    const u=lammpsInputUnits[style];
    if(!u?.toGPa||value==null||String(value).trim()==='')return '';
    const n=Number(value);
    if(!Number.isFinite(n))return '';
    const amount=kind==='pressure'?n*u.toGPa:kind==='time'&&n>0?n*(style==='metal'?1000:.001):NaN;
    if(!Number.isFinite(amount))return '';
    const ref=kind==='pressure'?'GPa':style==='metal'?'fs':'ps';
    return '≈ '+Number(amount.toPrecision(8))+' '+ref;
}

// SI eV × N_A divided by joules per thermochemical kcal. The predicted
// virial pressure excludes kinetic terms, unlike usual MD thermo pressure.
export function potentialUnitGuide(style,r,tr){
    if(!Object.hasOwn(lammpsInputUnits,style))return '';
    const u=lammpsInputUnits[style];
    if(!u.toGPa)return tr('lj 为约化单位。内置势按 Å 计算，不将试算值换成约化数值。',
        'lj uses reduced units. The built-in potential requires Å. Results are not converted to reduced values.');
    const energyScale=style==='real'?1.602176634e-19*6.02214076e23/4184:1;
    const fmt=x=>Number(x.toPrecision(6));
    const terms=[];
    if(style==='real')terms.push('E/N ≈ '+fmt(r.meanEnergy*energyScale)+' '+u.energy,
        'Fmax ≈ '+fmt(r.maxForce*energyScale)+' '+u.force);
    if(r.pressure!=null)terms.push(tr('静态内压','Static pressure')+' ≈ '+fmt(r.pressure/u.toGPa)+' '+u.pressure);
    if(!terms.length)return '';
    return 'LAMMPS '+style+' · '+terms.join(' · ')+(r.pressure==null?'':tr('（不含动能项）',' (excludes kinetic pressure)'));
}

// Place the equivalent next to the input. It never participates in serialization.
export function withUnitEquivalent(field,node,style,kind){
    const hint=node.ownerDocument.createElement('small');
    hint.className='lammps-equivalent';
    field.append(hint);
    const update=()=>{
        const s=unitEquivalent(style(),kind,node.value);
        hint.hidden=!s;
        if(s!==hint.textContent)hint.textContent=s;
    };
    node.addEventListener('input',update);
    update();
    return update;
}
