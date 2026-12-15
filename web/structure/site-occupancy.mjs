// Only a declared occupancy is evidence. Do not infer it from an atom's
// alternate-site label or an unrelated charge in a trajectory record.
export function nonUnitOccupancy(atom) {
    const value=atom?.occupancy;
    return value!==undefined && (!Number.isFinite(value) || Math.abs(value-1)>1e-8);
}

// Element-only symmetry and model builders cannot resolve disorder. Check
// before constructing a new frame, while explicit unknowns are still present.
export function requireOrderedOccupancy(frame,tr=zh=>zh) {
    if (frame.atoms.some(nonUnitOccupancy))
        throw Error(tr('位点为部分占位或占有率未知。请核对源文件，先构建满占位的有序结构。',
            'Some site occupancies are partial or unknown. Check the source file and build an ordered, fully occupied structure first.'));
}

export function requireCp2kOccupancy(frame) {
    if (frame.atoms.some(nonUnitOccupancy)) throw Error('CP2K 输入需要完整占位。请核对占有率字段并先构建有序结构。');
}

export const unknownOccupancyIssue='位点占有率未知，不能按完整占位导出。请先核对源文件。';
export const xyzOccupancyWarning='导出 XYZ 或 ExtXYZ 会丢失占有率，每个位点都会写成一个完整原子，仅供查看几何。已知的部分占有率可用 PDB 保留；未知值请核对源文件。';
