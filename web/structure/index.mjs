import {parseVasp, parseCif, writePoscar, writeCif, cifOverlapWarning} from './vasp.mjs';
import {nonUnitOccupancy,unknownOccupancyIssue,xyzOccupancyWarning} from './site-occupancy.mjs';
import * as md from './md.mjs';
import {xyzKindMap} from './cp2k-coordinate-source.mjs';
import {velocityClockConflict} from './potential-velocity.mjs';
import {parsePdb,writePdb,pdbSerials} from './pdb.mjs';
import {cp2kInitialSource,exportCp2kPair,readCp2kInput} from './cp2k-input.mjs';
import {lammpsConversionIssue} from './lammps-settings.mjs';

export {detectStructure} from './filename.mjs';
export function parseStructure(text, format, options) {
    // A comparison can supply the already expanded input (including @INCLUDE)
    // without rereading the file or copying its raw source into the worker.
    if (format==='cp2k-input' && text===undefined && options?.reference?.cp2k?.model)
        return cp2kInitialSource(options.reference.cp2k.model,options);
    if (typeof text !== 'string' || !text.trim() || text.includes('\0')) throw Error('没有有效的文本结构');
    text = text.replace(/^\ufeff/, '');
    switch (format) {
        case 'poscar': case 'contcar': case 'xdatcar': return parseVasp(text, format, options);
        case 'cif': return parseCif(text);
        case 'pdb': return parsePdb(text);
        case 'cp2k-input': return cp2kInitialSource(options?.reference?.cp2k?.model ?? readCp2kInput(text,{allowBare:true}),options);
        case 'xyz': case 'extxyz': return md.parseXyz(text,{kinds:xyzKindMap(options?.reference),onHeader:options?.onXyzHeader});
        case 'lammps-data': case 'lammps-dump': return md.parseLammps(text, format, options);
        default: throw Error('不支持该文本结构格式');
    }
}
export const canWriteLammps = typeof md.writeLammps === 'function';

/** Validate the confirmed source metadata before using the normal structure writer. */
export function exportWorkbenchStructure(frame,format,options) {
    const issue=frame.lammps && lammpsConversionIssue(frame,format);
    if (issue) throw Error(issue);
    return exportStructure(frame,format,{allowConstraintLoss:true,...options});
}
function payload(format,text,warnings,review) {
    return {text,extension:({poscar:'.vasp',cif:'.cif',pdb:'.pdb',xyz:'.xyz',extxyz:'.extxyz','lammps-data':'.data'})[format],warnings,review};
}

function conversionReview(frame,format,constrained,plan) {
    const atoms=frame.atoms,held=constrained ? '有固定轴约束，本格式会省略' : '此结构没有固定轴约束';
    const crystal=(frame.cell ? '保留晶胞长度、夹角和晶胞内几何，采用标准晶轴；原始原点和朝向单独核对' : '此结构没有晶胞');
    const extra=atoms.some(atom=>atom.force || atom.moment!==undefined) ? '；逐原子力和磁矩不写入' : '';
    if (format==='cif') return [['晶胞',crystal+'，按三维周期 P1 写入'],['约束',held],
        ['原子属性','保留元素、坐标、合格的唯一位点标签和已有各向同性 B 因子'+extra]];
    if (format==='pdb') return [['晶胞',crystal+(frame.cell ? '，写入 CRYST1' : '')],['约束',held],
        ['原子属性','保留元素、序号或重编号、PDB 残基信息、占有率、B 因子及可匹配的 CONECT'+extra]];
    if (format==='lammps-data') {
        const kept=['原子坐标和类型',...(plan.idsOk ? ['原子 ID'] : []),...(plan.masses ? ['质量'] : []),
            ...(plan.charge ? ['电荷'] : []),...(plan.molecule ? ['分子 ID'] : []),...(plan.images ? ['镜像标记'] : []),
            ...(plan.topology?.rows.length ? ['Bonds'] : []),...(plan.velocities ? ['速度'] : []),...(plan.labels ? ['类型标签'] : [])];
        return [['晶胞','保留模拟盒、原点和倾斜量。周期边界在 LAMMPS 输入脚本中设置'],
            ['约束',held+(plan.topology?.rows.length ? '；其他拓扑和力场系数另行提供':'；拓扑和力场系数另行提供')],['原子属性','保留'+kept.join('、')+'。已知元素通过注释供工作台读回'+extra]];
    }
    return undefined;
}
const velocityOmitted='本次结构导出不含原子速度。要沿用速度，请在计算输入中选择初速度来源。';
const hasVelocities=frame=>frame.unreadVelocity||frame.atoms.some(a=>a.velocity!=null||a.cp2kVelocity!=null);
export function exportStructure(frame,format,{constraintBasis,precision,allowConstraintLoss=false,includeCell,includeFixed,includeKinds,scaled}={}) {
    const overlap = frame?.warnings?.includes(cifOverlapWarning);
    if (format==='cp2k') {
        const result=exportCp2kPair(frame,{precision,constraintBasis,includeCell,includeFixed,includeKinds,scaled});
        if (overlap) result.warnings.push(cifOverlapWarning);
        if (hasVelocities(frame)) result.warnings.push(velocityOmitted);
        return result;
    }
    if (!frame?.atoms?.length) throw Error('结构至少需要一个原子');
    if (frame.units && frame.units!=='angstrom' && !(format==='lammps-data' && frame.lammps)) throw Error('长度单位未确定，不能当作 Å 导出');
    if (!['xyz','lammps-data'].includes(format) && (frame.pbcKnown || frame.lammps) && [0, 1, 2].some(i => frame.pbcKnown?.[i] !== true)) {
        throw Error('此格式不能保留未知周期边界，请先在工作台确认各方向的边界条件，或导出不包含边界信息的普通 XYZ。');
    }
    const warnings = new Set(Array.isArray(frame.losses) ? frame.losses : []);
    if (overlap) warnings.add(cifOverlapWarning);
    if (hasVelocities(frame)) {
        if (format==='lammps-data') {
            // A structure-only export has no target clock for native CP2K or VASP velocities.
            if (frame.velocitySource==='vasp'||frame.velocityUnit==='direct/step'||frame.unreadVelocity||
                frame.velocityUnitSource==='conflict'||velocityClockConflict(frame)||
                frame.atoms.some(a=>a.cp2kVelocity!=null&&a.velocity==null)) {
                warnings.add(velocityOmitted);
                frame={...frame,atoms:frame.atoms.map(({velocity,...a})=>a)};
            }
        } else if (format!=='extxyz'||!md.canWriteXyzVelocities(frame)) warnings.add(velocityOmitted);
    }
    if (format!=='xyz' && format!=='extxyz' && frame.atoms.some(atom=>atom.occupancy===null)) throw Error(unknownOccupancyIssue);
    const atoms = frame.atoms, typed = atoms.some(a => a.type != null), labelled = atoms.some(a => a.label);
    if (format!=='lammps-data' && atoms.some(a=>!a.element || a.element==='X')) throw Error('存在未映射的原子类型，请补齐元素再导出');
    if (format !== 'extxyz' && frame.step != null) warnings.add('仅导出当前帧结构，不保存原始步号或轨迹。');
    const constrained = atoms.some(a => a.movable?.some(v => !v));
    const targetBasis = format === 'extxyz' ? 'cartesian' : format === 'poscar' ? 'lattice' : null;
    const partial = atoms.some(a => a.movable?.some(v => v === false) && a.movable.some(v => v === true));
    if (targetBasis && constraintBasis && targetBasis !== constraintBasis && partial) {
        throw Error('目标格式的固定轴使用不同的坐标基，不能直接转换部分固定约束；请选择保留原约束的格式。');
    }
    if (targetBasis && atoms.some(a => a.movable != null) && atoms.some(a => a.movable == null)) {
        warnings.add('目标格式需要为每个原子写入固定标志；没有记录约束的原子会被写为可移动。');
    }
    if ((format==='xyz' || format==='extxyz') && atoms.some(nonUnitOccupancy)) warnings.add(xyzOccupancyWarning);
    if (format === 'xyz') {
        if (frame.cell || frame.pbc?.some(Boolean)) warnings.add('普通 XYZ 不保存晶胞、原点和周期边界。');
        if (constrained) warnings.add('普通 XYZ 不保存固定约束。');
    }
    const plan=format==='lammps-data' ? md.lammpsWritePlan(frame) : undefined;
    if (plan) for (const warning of plan.warnings) warnings.add(warning);
    if (plan?.velocities && !frame.lammps) {
        if (frame.velocityUnit==='angstrom/fs') warnings.add('速度按 Å/fs 写入，适用于 LAMMPS 的 real 单位制。');
        if (frame.velocityUnit==='angstrom/ps') warnings.add('速度按 Å/ps 写入，适用于 LAMMPS 的 metal 单位制。');
    }
    if (['pdb','lammps-data','cif'].includes(format) && constrained) warnings.add('固定与部分固定标志不会写入此格式。');
    if (['pdb','lammps-data'].includes(format) && frame.cell) warnings.add(format==='pdb' ?
        'PDB 坐标最多保留 3 位小数，晶胞角保留 2 位；按标准晶轴写入。' :
        '请在 LAMMPS 输入脚本中声明 boundary 和 atom_style '+plan.style+'。');
    if (format==='pdb' && frame.cell && !frame.pbc?.every(Boolean)) warnings.add('PDB CRYST1 无法逐轴记录周期边界，读回时按三维晶胞解释。');
    if (format==='pdb' && pdbSerials(atoms).some((id,i)=>id!==atoms[i].id)) warnings.add('PDB 原子序号将重新按 1 开始编号。');
    if (format==='lammps-data' && frame.lammpsLengthScale!==undefined && frame.lammpsLengthScale!==1)
        warnings.add('LAMMPS .data 坐标和晶胞换回源长度单位，原始速度、电荷和质量保持文件单位。');
    if (format!=='extxyz' && format!=='lammps-data' && (typed || labelled)) warnings.add('目标格式不保留全部原始类型或自定义标签。');
    if (!['extxyz','pdb','lammps-data'].includes(format) && atoms.some((a,i)=>a.id!==i+1)) warnings.add('目标格式不会保存原始原子 ID。');
    if (format === 'extxyz' && (typed && atoms.some(a => a.type == null) || labelled && atoms.some(a => !a.label)))
        warnings.add('EXTXYZ 不写出只在部分原子上存在的类型或标签列。');
    if (format!=='lammps-data' && atoms.some(a=>a.mass!==undefined) && (format!=='extxyz' || atoms.some(a=>a.mass===undefined))) {
        warnings.add('本次导出不保留原子质量列。');
    }
    if (format === 'cif') warnings.add('CIF 导出为 P1，并以晶胞长度、夹角和分数坐标表达，不保留原笛卡尔轴朝向。');
    if (frame.slab && format === 'poscar') warnings.add('POSCAR 保留 slab 与真空间隔。VASP 仍按三维周期晶胞计算。');
    if (frame.slab && format === 'cif') warnings.add('CIF 保留 slab 与真空间隔；CIF 读回时按三维周期晶胞解释。');
    if (frame.slab && format === 'lammps-data') warnings.add('LAMMPS data 保留真空间隔；模拟输入需要另外设置边界。');
    if (format === 'poscar') {
        const seen = new Set();
        let previous, reordered = false;
        for (const atom of atoms) {
            const key = atom.element.toLowerCase();
            if (key !== previous && seen.has(key)) reordered = true;
            seen.add(key);
            previous = key;
        }
        if (reordered) warnings.add('POSCAR 会按元素分组，导出后的原子顺序可能变化。');
        if (typed || frame.speciesChanged || frame.vaspSpeciesChanged)
            warnings.add('POSCAR 按元素合并原子类型；作为 VASP 输入前，请核对 POTCAR 和逐元素参数顺序。');
    }
    for (const warning of frame.warnings ?? []) {
        if (/were not imported|was not imported/i.test(warning)) warnings.add(warning);
    }
    const writers={poscar:writePoscar,cif:writeCif,pdb:writePdb,xyz:(f,o)=>md.writeXyz(f,'xyz',o),
        extxyz: (f,o) => md.writeXyz(f,'extxyz',o), 'lammps-data':md.writeLammps};
    if (!Object.hasOwn(writers, format) || !writers[format]) throw Error('该格式目前仅支持读取');
    return payload(format,writers[format](frame,{precision,allowConstraintLoss}),[...warnings],conversionReview(frame,format,constrained,plan));
}
