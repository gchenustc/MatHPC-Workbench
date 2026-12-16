import {dosChannel} from './vasp-electronic.mjs';
import {nearestImageSolver} from './visual/bonds.mjs';

export const dosPalette=['#2472b8','#e07636','#267f70','#a05db5','#aa4f68','#99702e','#395ea1','#247d87'];
const gcd=(a,b)=>b ? gcd(b,a%b) : a;
const basename=path=>path.split('/').at(-1);

export function atomicSelection(text) {
    if (!text.trim()) return [];
    const ids=text.trim().split(/[\s,，]+/).map(Number);
    if (!ids.every(value=>Number.isSafeInteger(value)&&value>0)) throw Error('请用正整数指定原子编号。');
    return [...new Set(ids)].sort((a,b)=>a-b);
}

export function knownElements(dataset) {
    const elements=dataset?.atoms?.elements;
    return Array.isArray(elements) && elements.length===dataset.data.nions && elements.every(element=>Boolean(element) && element!=='X') ? elements : undefined;
}

function normalization(dataset,basis,dimension) {
    const {data}=dataset;
    const prefix=dimension==='integral' ? '态数' : '态 / eV';
    if (basis==='atom') return {divisor:data.nions,unit:prefix+' / 原子'};
    if (basis==='formula') {
        const elements=knownElements(dataset);
        if (!elements) throw Error('每化学式单元归一需要原子数匹配且元素明确的结构文件。');
        const counts=new Map();
        for (const element of elements) counts.set(element,(counts.get(element)||0)+1);
        return {divisor:[...counts.values()].reduce(gcd),unit:prefix+' / 化学式单元'};
    }
    return {divisor:1,unit:prefix+' / 晶胞'};
}

export const dosValue=(row,index)=>row.values[index]*(row.sign ?? 1)/(row.divisor ?? 1);
export const dosOffset=(row,model)=>row.reference?.offset ?? model.reference.offset;

export function buildDosSeries(datasets,definitions,{basis='cell',mirror=true,cache=new WeakMap()}={}) {
    const series=[],notes=[];
    let dimension,unit;
    for (const definition of definitions) {
        if (!definition.visible) continue;
        const dataset=datasets.find(row=>row.path===definition.path);
        if (!dataset) continue;
        const {data,path}=dataset, kind=definition.kind;
        const quantities=kind==='integral' ? 'integral' : 'density';
        const name=definition.name?.trim() || path.split('/').filter(Boolean).slice(-2).join('/');
        if (dimension && dimension!==quantities) {
            notes.push(name+' 暂未绘制。积分 DOS 和态密度使用不同单位，请分开显示。');
            continue;
        }
        try {
            const orbital=kind==='projected' ? definition.orbital : 'tot';
            let ids=kind==='projected' ? atomicSelection(definition.atoms) : [];
            let filter='';
            if (kind==='projected') {
                if (data.partialMessage) throw Error(data.partialMessage);
                if (definition.element && !ids.length) {
                    const elements=knownElements(dataset);
                    if (!elements) throw Error('还无法核对结构文件中的投影元素。');
                    ids=elements.flatMap((element,i)=>element===definition.element ? [i+1] : []);
                    if (!ids.length) throw Error('该算例没有所选元素。');
                }
                filter=[definition.atoms.trim() ? '原子 '+ids.join(',') : definition.element || '全部原子',orbital].join(' · ');
            }
            const {divisor,unit:rowUnit}=normalization(dataset,basis,quantities);
            if (data.spin!==2 && definition.spin!=='all') throw Error('该文件只有总自旋列。');
            let memo=cache.get(data);
            if (!memo) {memo=new Map();cache.set(data,memo);}
            const key=JSON.stringify([kind,orbital,ids]);
            let values=memo.get(key);
            if (!values) {
                values=dosChannel(data,{kind,ions:ids,orbital});
                memo.set(key,values);
                if (memo.size>12) memo.delete(memo.keys().next().value);
            }
            dimension=quantities;unit=rowUnit;
            for (const [s,channel] of values.entries()) {
                const spin=data.spin===2 ? (s ? 'down' : 'up') : 'total';
                if (definition.spin!=='all' && definition.spin!==spin) continue;
                series.push({source:path,label:[name,filter,spin==='up'?'↑':spin==='down'?'↓':''].filter(Boolean).join(' '),
                    energy:data.energy,fermi:data.fermi,values:channel,sign:spin==='down' && mirror && kind!=='integral' ? -1 : 1,spin,
                    color:definition.color,kind,filter,divisor,unit,basis});
            }
            if (dataset.settings?.mode===0) notes.push(basename(path)+' 来自分子动力学，可能包含按运行设置平均的 DOS。');
        } catch (error) {notes.push(name+' · '+error.message);}
    }
    return {series,notes,dimension:dimension || 'density',unit:unit || '态 / eV'};
}

export function sourceCheck(left,right) {
    if (!left || !right) return {differences:[],missing:['来源']};
    const differences=[],missing=[];
    const a=left.structure,b=right.structure;
    let sameCell=false;
    if (Array.isArray(a?.cell) && Array.isArray(b?.cell)) {
        sameCell=a.cell.every((row,i)=>row.every((n,j)=>Math.abs(n-b.cell[i][j])<=0.002));
        if (!sameCell) differences.push('晶胞矢量不同');
    } else missing.push('晶胞');
    const ac=left.nions ?? a?.elements.length,bc=right.nions ?? b?.elements.length;
    if (Number.isSafeInteger(ac) && Number.isSafeInteger(bc) && ac!==bc) differences.push('原子数不同（'+ac+' / '+bc+'）');
    const known=source=>source?.elements.length && source.elements.every(x=>Boolean(x) && x!=='X');
    if (known(a) && known(b)) {
        if (a.elements.length===b.elements.length && a.elements.some((e,i)=>e!==b.elements[i])) {
            const chemicalOrder=list=>[...list].sort().join(' ');
            differences.push(chemicalOrder(a.elements)===chemicalOrder(b.elements) ? '元素排列顺序不同' : '元素组成不同');
        }
    } else missing.push('元素顺序');
    if (sameCell && Number.isSafeInteger(ac) && ac===bc) {
        if (a.positions?.length===ac && b.positions?.length===bc) {
            let mic;
            if (a.positions.some((position,i)=>{
                const delta=position.map((n,j)=>n-b.positions[i][j]);
                if (Math.hypot(...delta)<=0.002) return false;
                mic ||= nearestImageSolver(a.cell,[true,true,true]);
                return !(mic(delta)?.length<=0.002);
            })) differences.push('同序号原子的坐标不同');
        } else missing.push('原子坐标');
    }
    const spin=source=>source.settings?.noncollinear===true ? '非共线' :
        (source.spin ?? source.settings?.spin)===2 ? '共线自旋极化' :
            source.settings?.noncollinear===false || source.settings?.spin===1 ? '非自旋极化' : undefined;
    const as=spin(left),bs=spin(right);
    if (as && bs && as!==bs) differences.push('自旋设置不同（'+as+' / '+bs+'）');
    else if (!as || !bs) missing.push('自旋设置');
    if (typeof left.settings?.soc==='boolean' && typeof right.settings?.soc==='boolean' && left.settings.soc!==right.settings.soc)
        differences.push('SOC 设置不同');
    return {differences,missing};
}

export function samplingName(kpoints) {
    return ({line:'高对称路径',grid:'k 点网格',explicit:'显式 k 点'})[kpoints?.kind] || 'k 点设置待核对';
}
