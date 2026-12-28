import {nearestImageSolver} from './visual/bonds.mjs';
import {usesIonicNumbers} from './vasp-md-evidence.mjs';

const tolerance=0.002;
export function trajectoryStepCandidates(ionic,block,run,sampling) {
    if (usesIonicNumbers(run,sampling)) return ionic>0 && ionic<=run.count && ionic%sampling.stride===0 ? [ionic] : [];
    const steps=[ionic];
    if (Number.isSafeInteger(block) && block>1 && ionic%block===0) steps.push(ionic/block);
    return steps;
}
export function ionicStepCandidates(configuration,block,run,sampling) {
    if (usesIonicNumbers(run,sampling)) return configuration>0 && configuration<=run.count && configuration%sampling.stride===0 ? [configuration] : [];
    const steps=[configuration];
    if (Number.isSafeInteger(block) && block>1 && Number.isSafeInteger(configuration*block)) steps.push(configuration*block);
    return steps;
}

export function framesMatch(a,b) {
    if (!a?.atoms?.length || a.atoms.length!==b?.atoms?.length || !a.cell || !b.cell ||
        a.cell.length!==3 || b.cell.length!==3 ||
        !a.cell.every((axis,i)=>axis.length===3 && b.cell[i].length===3 && axis.every((n,j)=>
            Number.isFinite(n) && Number.isFinite(b.cell[i][j]) && Math.abs(n-b.cell[i][j])<=tolerance))) return false;
    let mic;
    for (const [i,atom] of a.atoms.entries()) {
        const other=b.atoms[i];
        if (!atom.element || atom.element==='X' || atom.element!==other.element || atom.id!==other.id) return false;
        const delta=atom.position.map((n,j)=>n-other.position[j]);
        if (Math.hypot(...delta)<=tolerance) continue;
        mic ||= nearestImageSolver(a.cell,[true,true,true]);
        if (!(mic(delta)?.length<=tolerance)) return false;
    }
    return true;
}

export async function findVerifiedLink(candidates,target,frame,signal) {
    if (candidates.length>24) throw Error('步号重复过多，请先选择单独的计算输出段或轨迹文件。');
    let found;
    for (const candidate of candidates) {
        signal?.throwIfAborted();
        if (!framesMatch(target,await frame(candidate))) continue;
        if (found!==undefined) throw Error('找到多个坐标一致的候选步，请选择能唯一对应的运行段。');
        found=candidate;
    }
    signal?.throwIfAborted();
    if (found===undefined) throw Error('当前步的晶胞、原子顺序或坐标未匹配。可核对两个文件及输出间隔。');
    return found;
}
