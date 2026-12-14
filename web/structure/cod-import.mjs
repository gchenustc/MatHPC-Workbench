import {coordinateTransform} from './geometry-edit.mjs';
import {buildNewStructure,MAX_NEW_SITES} from './new-structure.mjs';

// CIF implementations may expand a source setting using explicit symmetry operations.
// Do not guess a Hall setting from the displayed space group. Keep the expanded
// indexed coordinates by using an explicitly P1 working copy.
export function codEditorModel(frame,source,tr=(zh,en)=>en){
    if(typeof source?.id!=='string'||!/^\d{7}$/.test(source.id))
        throw Error(tr('COD 编号无效。','Invalid COD identifier.'));
    if(!Array.isArray(frame?.atoms)||!frame.atoms.length||frame.atoms.length>MAX_NEW_SITES)
        throw Error(tr('超过编辑器位点上限，或没有可用位点；可以另存原始 CIF。','Too many sites for the editor, or none available. Save the original CIF instead.'));
    const cell=frame.cell;
    if(!Array.isArray(cell)||cell.length!==3||cell.some(row=>!Array.isArray(row)||row.length!==3||row.some(x=>!Number.isFinite(x))))
        throw Error(tr('CIF 缺少完整晶胞。','The CIF has no valid unit cell.'));
    const lengths=cell.map(row=>Math.hypot(...row));
    if(lengths.some(x=>!(x>0)))throw Error(tr('晶胞退化。','Degenerate cell.'));
    const dot=(u,v)=>u.reduce((s,x,i)=>s+x*v[i],0);
    const angles=[[1,2],[0,2],[0,1]].map(([a,b])=>Math.acos(Math.max(-1,Math.min(1,dot(cell[a],cell[b])/lengths[a]/lengths[b])))*180/Math.PI);
    const det=dot(cell[0],[cell[1][1]*cell[2][2]-cell[1][2]*cell[2][1],cell[1][2]*cell[2][0]-cell[1][0]*cell[2][2],cell[1][0]*cell[2][1]-cell[1][1]*cell[2][0]]);
    if(!(det>0))throw Error(tr('晶胞退化或为左手系，未导入。','Degenerate or left-handed cell; not imported.'));
    const {toFractional}=coordinateTransform(cell,frame.origin);
    const sites=frame.atoms.map(atom=>{
        if(!Array.isArray(atom.position)||atom.position.length!==3||atom.position.some(x=>!Number.isFinite(x))||
            (atom.occupancy!==undefined&&atom.occupancy!==1))
            throw Error(tr('有无效或非满占位位点，请另存原始 CIF。','Invalid or partially occupied site. Save the original CIF instead.'));
        return {element:atom.element,position:toFractional(atom.position),occupancy:1};
    });
    const model={lengths,angles,group:1,basis:'fractional',sites};
    const result=buildNewStructure(model,tr);
    if(result.frame.atoms.length!==sites.length||result.partial||result.duplicates.length)
        throw Error(tr('有重合或部分占位，未自动修改结构。','Overlapping or partially occupied sites; nothing was changed.'));
    return model;
}