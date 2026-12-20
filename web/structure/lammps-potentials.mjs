// https://docs.lammps.org/pair_morse.html, pair_buck.html, pair_meam.html,
// pair_airebo.html and pair_reaxff.html. Coefficients always come from the
// user. No lookup by material name or implicit cross-interaction estimates.
import {fail,number,positive,enabled,tokens,option} from './lammps-values.mjs';
import {normalizeElementSymbol} from './md.mjs';

export const analyticPairs=Object.freeze(['morse','buck','buck/coul/long']);
export const usesPPPM=pair=>pair==='lj/cut/coul/long'||pair==='buck/coul/long';
export const pairPackage=pair=>({meam:'MEAM',reaxff:'REAXFF',deepmd:''})[pair]??'MANYBODY';

export function analyticCoefficients(c,groups){
    if(typeof c.pairTable!=='string'||c.pairTable.length>65536)
        fail('pairTable','pairTable','参数表最多 65536 字符。','Limit the table to 65,536 characters.');
    const terms=new Map(),morse=c.pair==='morse',n=groups.length;
    for(const [i,line] of c.pairTable.split(/\r\n?|\n/).entries()){
        if(!line.trim())continue;
        const f=line.trim().split(/[ \t]+/);
        const invalid=(code,zh,en)=>fail(code,'pairTable','第 '+(i+1)+' 行 · '+zh,'Line '+(i+1)+' · '+en);
        if(f.length!==5||f.slice(0,2).some(t=>!/^[1-9]\d*$/.test(t)||Number(t)>n))
            invalid('pairTableShape','请填写两个有效类型编号和三个系数。','Use two valid type IDs followed by three coefficients.');
        const [a,b]=f.slice(0,2).map(Number).sort((x,y)=>x-y),key=a+' '+b;
        if(terms.has(key))invalid('pairTableDuplicate','重复的类型对 '+key+'。','Duplicate pair '+key+'.');
        let params;
        try{params=[number('pairTable',f[2]),positive('pairTable',f[3]),(morse?positive:number)('pairTable',f[4])];}
        catch{invalid('pairTableValue',morse?'要求 D₀ ≥ 0、α > 0、r₀ > 0。':'要求 A ≥ 0、ρ > 0、C ≥ 0。',
            morse?'Use D0 ≥ 0, alpha > 0 and r0 > 0.':'Use A ≥ 0, rho > 0 and C ≥ 0.');}
        if(morse&&params[1]*params[2]>300)
            invalid('morseOverflow','α × r₀ 过大，请检查单位及指数溢出风险。','Check units. Alpha times r0 risks exponential overflow.');
        terms.set(key,'pair_coeff '+key+' '+params.join(' '));
    }
    const lines=[];
    for(let a=1;a<=n;a++)for(let b=a;b<=n;b++){
        const key=a+' '+b;
        if(!terms.has(key))fail('pairTableMissing','pairTable','缺少类型对 '+key+'。请逐对填写，包括同类对。','Missing pair '+key+'. Specify all pairs including self pairs.');
        lines.push(terms.get(key));
    }
    return lines;
}

// https://docs.lammps.org/pair_hybrid.html. Exactly one many-body description
// of one object. Every other pair, including the interface, is explicit.
// No superposition, automatic mixing across phases, or partial embeddings.
export const solidStyles=Object.freeze(['eam/alloy','eam/fs','tersoff','sw']);
export function interfacePairs(n,types){
    if(n<2||n>64)fail('hybridCount','pair','此界面模板需要 2 至 64 个原子类型。','This interface template requires 2 to 64 atom types.');
    const ids=tokens(types);
    const solid=new Set(ids.map(Number));
    if(!ids.length||ids.length!==solid.size||solid.size===n||ids.some(t=>!/^[1-9]\d*$/.test(t)||Number(t)>n))
        fail('hybridTypes','hybridTypes','指定多体势覆盖的类型编号，每种只写一次，至少留一种给 LJ。',
            'List distinct many-body type IDs. Leave at least one other type for LJ.');
    const pairs=[];
    for(let i=1;i<=n;i++)for(let j=i;j<=n;j++)if(!solid.has(i)||!solid.has(j))pairs.push(i+' '+j);
    return {solid,pairs};
}
function interfaceModel(c,plan,groups,map,file,warn){
    if(plan.style!=='atomic')fail('hybridStyle','pair','此双相模板限无电荷、无键的 atomic 体系。','Use an atomic system without charge or bonds for this two-phase template.');
    const style=option('solidStyle',c.solidStyle,solidStyles);
    const {solid,pairs}=interfacePairs(groups.length,c.hybridTypes);
    const table=c.hybridPairs;
    if(typeof table!=='string'||table.length>65536)
        fail('hybridSize','hybridPairs','界面参数表最多 65536 字符。','Limit the interface table to 65,536 characters.');
    const terms=new Map();
    for(const [i,line] of table.split(/\r\n?|\n/).entries()){
        if(!line.trim())continue;
        const f=line.trim().split(/[ \t]+/);
        const invalid=(code,zh,en)=>fail(code,'hybridPairs','第 '+(i+1)+' 行 · '+zh,'Line '+(i+1)+' · '+en);
        if(f.length!==4||f.slice(0,2).some(t=>!/^[1-9]\d*$/.test(t)||Number(t)>groups.length))
            invalid('hybridShape','请按 I J ε σ 填写两个有效类型及一对系数。','Enter two valid type IDs and coefficients as I J ε σ.');
        const [a,b]=f.slice(0,2).map(Number).sort((x,y)=>x-y),key=a+' '+b;
        if(solid.has(a)&&solid.has(b))invalid('hybridOverlap',key+' 已由多体势覆盖，请删除此行。',key+' already uses the many-body potential. Remove this row.');
        if(terms.has(key))invalid('hybridDuplicate','重复的 LJ 对 '+key+'。','Duplicate LJ pair '+key+'.');
        let epsilon,sigma;
        try{epsilon=positive('hybridPairs',f[2]);sigma=positive('hybridPairs',f[3]);}
        catch{invalid('hybridValue','ε 和 σ 均须大于 0。','Both ε and σ must be positive.');}
        terms.set(key,'pair_coeff '+key+' lj/cut '+epsilon+' '+sigma);
    }
    const missing=pairs.filter(k=>!terms.has(k));
    if(missing.length)fail('hybridMissing','hybridPairs','缺少 '+missing.length+' 对 LJ 参数，首项为 '+missing[0]+'。',
        'Missing '+missing.length+' LJ pairs, starting with '+missing[0]+'.');
    if(!enabled(c,'hybridReady'))fail('hybridReady','hybridReady','请核对两相分区和界面参数。这种划分不适合混合成键或替代合金势。',
        'Verify the two distinct objects and interface parameters. Do not split a bonded material or substitute for an alloy potential.');
    const assignment=map.map((symbol,i)=>solid.has(i+1)?symbol:'NULL');
    const styles=['pair_style hybrid '+style+' lj/cut '+positive('cutoff',c.cutoff)];
    const coeffs=['pair_coeff * * '+style+' '+file+' '+assignment.join(' '),...pairs.map(k=>terms.get(k))];
    if(style.startsWith('eam/'))for(const g of groups)coeffs.push('mass '+g.id+' '+g.mass);
    warn('hybridModel','hybridTypes','多体势只看指定相内的原子。LJ 逐对覆盖界面和另一相。请用分离态与接触态的能量、力做独立对照。势文件需另备。',
        'Only the selected object contributes to the many-body environment. LJ covers all other pairs. Compare separated and contacting energies and forces. Supply the potential separately.');
    return {manyBody:true,styles,coeffs,external:[file]};
}

export function filePotential(c,plan,groups,warn,filename){
    const {pair}=c,real=pair==='reaxff';
    if(c.units!==(real?'real':'metal'))
        fail('potentialUnits','units',real?'本 ReaxFF 模板限定 real 单位。':'本文件势模板限定 metal 单位。',
            real?'Use real units for this ReaxFF template.':'Use metal units for this file potential.');
    const file=filename(c.potential),map=tokens(c.elements);
    if(map.length!==groups.length||map.some((symbol,i)=>{
        const expected=normalizeElementSymbol(groups[i].symbol);
        return normalizeElementSymbol(symbol)!==symbol || expected&&expected!==symbol;
    }))fail('mapping','elements','按类型顺序核对势文件元素符号及数量。','Check the potential species and count in atom type order.');
    if(pair==='hybrid')return interfaceModel(c,plan,groups,map,file,warn);
    const external=[file],styles=['pair_style '+pair],coeffs=['pair_coeff * * '+file+' '+map.join(' ')];
    if(pair==='meam'){
        const lib=filename(c.library,'library'),order=tokens(c.libraryOrder);
        if(lib.toLowerCase()===file.toLowerCase()||[lib,file].some(x=>x.toUpperCase()==='NULL'))
            fail('meamFiles','library','库文件和参数文件必须为两个不同的真实文件。','Use two distinct MEAM filenames, not NULL.');
        if(order.length>32||!order.length||new Set(order).size!==order.length||
            order.some(x=>normalizeElementSymbol(x)!==x)||map.some(x=>!order.includes(x)))
            fail('meamOrder','libraryOrder','按参数文件内部索引填写不重复的库元素，须覆盖所有类型。','List distinct library elements in the parameter file’s index order, including all mapped species.');
        external.unshift(lib);
        coeffs[0]='pair_coeff * * '+lib+' '+order.join(' ')+' '+file+' '+map.join(' ');
        warn('libraryIndices','libraryOrder','MEAM 库元素顺序取决于参数文件内部索引，请逐项核实。','Check library order against the MEAM parameter file indices.');
    }
    if(pair==='airebo'){
        if(map.some(x=>!['C','H'].includes(x)))fail('aireboMapping','elements','AIREBO 仅支持 C 和 H。','AIREBO supports C and H only.');
        styles[0]+=' '+positive('aireboCut',c.aireboCut)+' '+Number(enabled(c,'aireboLJ'))+' '+Number(enabled(c,'aireboTorsion'));
    }
    if(real){
        if(!plan.charge)fail('reaxCharge','zeroCharge','ReaxFF 要求完整电荷列。无原始电荷时可明确选择用零初值启动 QEq。',
            'ReaxFF requires charges. If the source has none, explicitly initialize QEq at zero.');
        styles[0]+=' NULL';
        warn('qeq','qeqTolerance','整个体系按电中性执行 QEq。请核对势文件、时间步与电荷收敛。','QEq enforces neutrality. Verify the parameterization, time step and charge convergence.');
    }
    if(pair==='deepmd'){
        // https://docs.deepmodeling.com/projects/deepmd/en/stable/third-party/lammps-command.html
        if(!enabled(c,'modelReady'))fail('modelReady','modelReady','请先确认目标程序能使用 deepmd 样式，且模型含匹配的 type_map。仅有 PLUGIN 包不足以确认。',
            'Confirm the deepmd style is available and the model has a matching type_map. PLUGIN alone is insufficient.');
        styles[0]+=' '+file;coeffs[0]='pair_coeff * * '+map.join(' ');
        warn('deepmd','modelReady','仅引用一个外部模型。不会加载插件或检查模型，请在目标环境做单点对照。',
            'One external model. No plugin loading or model inspection. Validate a single point on the target.');
    }
    if(pair.startsWith('eam/')||pair==='meam'||real)
        for(const g of groups)coeffs.push('mass '+g.id+' '+g.mass);
    warn('externalPotential','potential','不包含势文件。请另备同名文件并核验单位、元素映射和质量。','Potential file not included. Supply it separately and verify units, type mapping and masses.');
    return {manyBody:true,styles,coeffs,external};
}
export function qeq(c,frame){
    if(Math.abs(frame.atoms.reduce((q,a)=>q+a.charge,0))>1e-8)
        fail('qeqNeutral','pair','QEq 模板要求初始体系电中性，请核对原子电荷。','This QEq template requires a neutral initial system. Verify charges.');
    const r=positive('qeqCutoff',c.qeqCutoff),t=positive('qeqTolerance',c.qeqTolerance);
    if(t>=1)fail('qeqTolerance','qeqTolerance','QEq 容差须小于 1。','Use a QEq tolerance below 1.');
    const [a,b,d]=frame.cell;
    const cross=(x,y)=>x.map((_,i)=>x[(i+1)%3]*y[(i+2)%3]-x[(i+2)%3]*y[(i+1)%3]);
    const volume=Math.abs(cross(a,b).reduce((v,f,i)=>v+f*d[i],0));
    const heights=[cross(b,d),cross(d,a),cross(a,b)].map(v=>volume/Math.hypot(...v));
    if(tokens(c.boundary).some((x,i)=>x==='p'&&heights[i]<=r))
        fail('qeqBox','qeqCutoff','周期方向盒高须大于 QEq 截断。请检查超胞和势参数。','Use a periodic cell height larger than the QEq cutoff. Check the supercell and parameterization.');
    return 'fix wbQEq all qeq/reaxff 1 0.0 '+r+' '+t+' reaxff';
}
