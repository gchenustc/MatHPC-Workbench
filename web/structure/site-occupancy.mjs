// Only a declared occupancy is evidence. Do not infer it from an atom's
// alternate-site label or an unrelated charge in a trajectory record.
export function nonUnitOccupancy(atom) {
    const value=atom?.occupancy;
    return value!==undefined && (!Number.isFinite(value) || Math.abs(value-1)>1e-8);
}

export function requireCp2kOccupancy(frame) {
    if (frame.atoms.some(nonUnitOccupancy)) throw Error('CP2K 输入需要完整占位。请核对占有率字段并先构建有序结构。');
}

export const xyzOccupancyWarning='当前结构含非完整占位。此处导出 XYZ 或 ExtXYZ 会丢失占有率，每个位点都会写成一个完整原子。要保留占有率，请改用 PDB。';
