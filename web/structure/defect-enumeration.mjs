import {knownPeriodicAxes,coordinateTransform} from './geometry-edit.mjs';
import {isAngstrom} from './periodic-distance.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {dopingElements,substituteSites} from './doping.mjs';
import {exportStructure} from './index.mjs';
import {batchArchive} from './batch.mjs';

const vector=(v,test)=>Array.isArray(v) && v.length===3 && [0,1,2].every(i=>test(v[i]));
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const invalidOrbit=()=>Error('原始位点的等价映射不完整或混合了不同元素，请重新识别。');

function validate(frame,kind,host,tolerance) {
    if (!['vacancy','substitution'].includes(kind) || !host) throw Error('请选择缺陷类型和母体元素。');
    if (!Number.isFinite(tolerance) || tolerance<.00001 || tolerance>.2)
        throw Error('识别容差范围为 0.00001–0.2 Å。');
    if (!isAngstrom(frame) || !knownPeriodicAxes(frame).every(Boolean) || !frame.cell)
        throw Error('空间群识别需要已确认的 Å 坐标及三个周期轴。');
    if (frame.lammps || frame.lammpsBonds?.length || frame.pdbBonds?.length || frame.bonds?.length)
        throw Error('此工具不分配 LAMMPS 类型或拓扑。请先导出并重新打开 POSCAR 或 ExtXYZ。');
    if (!Array.isArray(frame.atoms) || !frame.atoms.length || frame.atoms.length>10000)
        throw Error('请选择包含 1–10000 个原子的三维周期结构。');
    if (kind==='vacancy' && frame.atoms.length===1) throw Error('不能移除结构中唯一的原子。');
    coordinateTransform(frame.cell,frame.origin);
    const ids=new Set();
    for (const atom of frame.atoms) {
        // ExtXYZ may keep an integer larger than Number.MAX_SAFE_INTEGER as text.
        const id=atom?.id;
        const integer=typeof id==='string' ? /^(?:0|[1-9]\d*)$/.test(id) : Number.isSafeInteger(id) && id>=0;
        if (!integer || ids.has(String(id)) || !vector(atom.position,Number.isFinite) ||
            !atom.element || normalizeElementSymbol(atom.element)!==atom.element)
            throw Error('请检查原子 ID、元素和坐标，ID 必须是唯一的整数。');
        ids.add(String(id));
        if (atom.movable!==undefined && !vector(atom.movable,n=>typeof n==='boolean'))
            throw Error('固定轴约束须包含三个布尔值。');
        if (atom.occupancy!=null && (!Number.isFinite(atom.occupancy) || Math.abs(atom.occupancy-1)>1e-8))
            throw Error('不支持部分占位，请先构建有序结构。');
    }
    if (!frame.atoms.some(atom=>atom.element===host)) throw Error('所选位点须属于待替换元素。');
}

// Element-only operations can relate two geometrically equivalent atoms while
// breaking a constraint, type or magnetic decoration elsewhere in the crystal.
// Without the decorated subgroup, splitting just the affected orbit is unsafe.
const siteKey=a=>JSON.stringify([a.movable,a.type,a.typeLabel,a.label,a.mass,a.charge,a.occupancy,
    a.moment,a.pdb,a.velocity,a.temperature,a.spin,a.isotope,a.oxidationState]);
function originalOrbits(atoms,result) {
    const refs=result?.siteOrbits;
    if (!Array.isArray(refs) || refs.length!==atoms.length ||
        (result.original?.atoms!=null && result.original.atoms!==atoms.length)) throw invalidOrbit();
    let conservative=false;
    const groups=new Map();
    for (const [index,atom] of atoms.entries()) {
        const root=refs[index];
        if (!Number.isSafeInteger(root) || root<0 || root>=atoms.length || refs[root]!==root ||
            atoms[root].element!==atom.element) throw invalidOrbit();
        if (!groups.has(root)) groups.set(root,[]);
        groups.get(root).push(index);
        if (atom.movable?.some(Boolean) && atom.movable.includes(false) ||
            Array.isArray(atom.moment) || atom.velocity!=null || siteKey(atom)!==siteKey(atoms[root])) conservative=true;
    }
    if (result.orbits!=null && result.orbits!==groups.size) throw invalidOrbit();
    return {groups,conservative};
}

export async function enumerateDefects(source,{kind,host,dopant,tolerance=.001},{run,signal}) {
    signal?.throwIfAborted();
    host=normalizeElementSymbol(host);
    validate(source,kind,host,tolerance);
    dopant=kind==='substitution' ? dopingElements(host,dopant).to : null;
    const analyzed=await run(source,tolerance);
    signal?.throwIfAborted();
    const {groups,conservative}=originalOrbits(source.atoms,analyzed);
    const symmetry={number:analyzed.number,symbol:analyzed.symbol,tolerance:analyzed.tolerance ?? tolerance,
        requestedTolerance:tolerance,orbits:groups.size};
    const candidates=[];
    let hostCount=0;
    function append(indices,orbit) {
        const index=indices[0],{id,position}=source.atoms[index];
        candidates.push({host,index,id,position:position.slice(),orbit,indices});
    }
    for (const [orbit,indices] of groups) {
        if (source.atoms[orbit].element!==host) continue;
        hostCount+=indices.length;
        if (conservative) for (const index of indices) append([index],orbit);
        else append(indices,orbit);
    }
    candidates.sort((a,b)=>a.index-b.index);
    return {source,kind,host,dopant,symmetry,hostCount,conservative,candidates};
}

export function defectFrame(result,index) {
    const {source,kind,host,dopant,candidates}=result;
    const item=candidates[index];
    if (!Number.isSafeInteger(index) || !item || source.atoms[item.index]?.id!==item.id ||
        source.atoms[item.index].element!==host) throw invalidOrbit();
    const base=kind==='substitution' ? substituteSites(source,host,dopant,[item.index]) : source;
    const {symmetry,standardization,energy,stress,forceUnit,momentUnit,step,time,...model}=base;
    const losses=new Set(base.losses ?? []);
    if (source.atoms.some(a=>a.force!=null || a.moment!=null))
        losses.add('结构成分变化后，原计算的力和磁矩已清除。');
    const atoms=[];
    for (const [i,atom] of base.atoms.entries()) {
        if (kind==='vacancy' && i===item.index) continue;
        const {force,moment,...rest}=atom;
        if (kind==='substitution' && i===item.index) {
            delete rest.spin; delete rest.oxidationState; delete rest.isotope;
        }
        atoms.push({...rest,position:rest.position.slice(),...(rest.movable && {movable:rest.movable.slice()})});
    }
    return {...model,atoms,speciesChanged:true,losses:[...losses]};
}

function outputIds(atoms,format) {
    if (format==='extxyz') return atoms.map(a=>a.id);
    // writePoscar groups species in first-occurrence order.
    const groups=new Map();
    for (const {element,id} of atoms) {
        if (!groups.has(element)) groups.set(element,[]);
        groups.get(element).push(id);
    }
    return [...groups.values()].flat();
}

export async function packDefects(result,indices,{format='poscar',constraintBasis,precision,signal}={}) {
    signal?.throwIfAborted();
    if (!['poscar','extxyz'].includes(format) || !Array.isArray(indices) || !indices.length ||
        new Set(indices).size!==indices.length || indices.some(i=>!Number.isSafeInteger(i) || !result.candidates[i]))
        throw Error('请选择有效构型及导出格式。');
    if (indices.length>100) throw Error('一次最多导出 100 个缺陷构型，请分批勾选。');
    const {source,host,kind,dopant,symmetry,conservative}=result;
    if (source.atoms.some(a=>a.movable?.some(Boolean) && a.movable.includes(false)) &&
        !['cartesian','lattice'].includes(constraintBasis)) throw Error('请先确认部分固定约束的坐标基。');
    const entries=[],models=[],warnings=new Set(),encoder=new TextEncoder();
    let size=0,nextYield=performance.now()+16;
    function append(name,text) {
        size+=encoder.encode(text).length+name.length*2+76;
        if (size>24*1024*1024) throw Error('构型包超过 24 MiB，请分批勾选。');
        entries.push({name,text});
    }
    for (const index of indices) {
        signal?.throwIfAborted();
        const item=result.candidates[index],model=defectFrame(result,index);
        const {text,warnings:notes}=exportStructure({...model,units:'angstrom'},format,{constraintBasis,precision});
        const file=String(index+1).padStart(5,'0')+'/'+(format==='poscar' ? 'POSCAR' : 'structure.extxyz');
        append(file,text);
        for (const warning of notes) warnings.add(warning);
        models.push({file,representativeId:item.id,originalOrdinal:item.index+1,originalPosition:item.position,
            geometricOrbitAtomId:source.atoms[item.orbit].id,multiplicity:item.indices.length,
            equivalentIds:item.indices.map(i=>source.atoms[i].id),outputAtomIds:outputIds(model.atoms,format)});
        if (performance.now()>=nextYield) {await pause();nextYield=performance.now()+16;}
    }
    signal?.throwIfAborted();
    append('manifest.json',JSON.stringify({kind,host,dopant,symmetry,conservative,constraintBasis,format,
        units:'angstrom',hostCount:result.hostCount,candidateCount:result.candidates.length,
        note:'One defect per original cell. Unrelaxed structures only; no charge states, energies or calculations. Verify species, constraints and POTCAR order.',
        warnings:[...warnings],models},null,2)+'\n');
    const bytes=await batchArchive(entries).arrayBuffer();
    signal?.throwIfAborted();
    return {name:host+(dopant ? '-to-'+dopant : '-vacancy')+'-defects.zip',bytes};
}
