import {coordinateTransform,crystalLayer,knownPeriodicAxes,replicaAtom,wrapPeriodic} from './geometry-edit.mjs';
import {add,cross,dot,norm,sub} from './visual/bonds.mjs';
import {tileFileBonds,cutFileBonds} from './lammps-topology.mjs';

const identity = [[1,0,0],[0,1,0],[0,0,1]];
const zero = [0,0,0];
const scale = (v,n) => v.map(x => x*n);
const residue = (n,m) => (n%m+m)%m;
const fractional = x => Math.abs(x-Math.round(x)) < 1e-9 ? 0 : x-Math.floor(x);
const maxAtoms = 100000;

function checkedMatrix(matrix) {
    if (!Array.isArray(matrix) || matrix.length !== 3 || matrix.some(row => !Array.isArray(row) || row.length !== 3 ||
        row.some(n => !Number.isSafeInteger(n) || Math.abs(n) > 10000))) throw Error('请输入 3 × 3 整数矩阵，每项绝对值不超过 10000。');
    const dual = [cross(matrix[1],matrix[2]),cross(matrix[2],matrix[0]),cross(matrix[0],matrix[1])];
    const determinant = dot(matrix[0],dual[0]);
    if (!determinant) throw Error('变换矩阵的行列式为零，无法生成晶胞。');
    return {dual,determinant};
}

function cosets(dual,count) {
    const shifts = [zero], used = new Set(['0,0,0']);
    for (let i=0;i<shifts.length && shifts.length<count;i++) for (const axis of identity) {
        const point = add(shifts[i],axis), key = dual.map(row => residue(dot(row,point),count)).join(',');
        if (used.has(key)) continue;
        used.add(key); shifts.push(point);
    }
    if (shifts.length !== count) throw Error('无法确定整数矩阵的完整晶格平移。');
    return shifts;
}

function remapMasks(atoms,oldBasis,newCell,constraintBasis,dropAmbiguous) {
    const matrix = constraintBasis === 'lattice' ? newCell.map(v => oldBasis.toFractional(v)) : identity;
    const support = matrix.map(row => {
        const threshold = Math.max(...row.map(Math.abs))*1e-10;
        return row.map(value => Math.abs(value)>threshold);
    });
    let dropped = 0, remapped = 0;
    const updated = atoms.map(atom => {
        const mask = atom.movable;
        if (!Array.isArray(mask) || mask.every(flag => flag === mask[0])) return atom;
        const flags = support.map(row => row.every((nonzero,i) => !nonzero || mask[i]));
        if (flags.filter(Boolean).length === mask.filter(Boolean).length) {
            if (flags.some((flag,i)=>flag !== mask[i])) remapped++;
            return {...atom,movable:flags};
        }
        dropped++;
        const {movable,...copy} = atom;
        return copy;
    });
    if (dropped && !dropAmbiguous)
        throw Error('有 '+dropped+' 个原子的部分固定方向无法用新晶胞的三轴表示。可选择清除这些约束后重新预览。');
    return {atoms:updated,dropped,remapped};
}

/** Integer rows describe the new lattice vectors in the original lattice basis. */
export function matrixSupercell(frame,matrix,options = {}) {
    const {dual,determinant} = checkedMatrix(matrix);
    const atoms = frame?.atoms;
    const count = Math.abs(determinant);
    if (!atoms?.length || count*atoms.length > maxAtoms) throw Error('目标晶胞须包含 1–100,000 个原子。');
    const periodic = knownPeriodicAxes(frame);
    for (let i=0;i<3;i++) if (!periodic[i] && matrix.some((row,j) => row[i] !== (i === j ? 1 : 0) ||
        j === i && row.some((value,k) => value !== (i === k ? 1 : 0))))
        throw Error('非周期或未知边界轴需保持原向量。矩阵变换可在已确认的周期轴之间进行。');
    const originalOrigin = frame.origin || zero;
    const nextOrigin = options.origin || originalOrigin;
    const basis = coordinateTransform(frame.cell);
    const cell = matrix.map(row => basis.toCartesian(row));
    const next = coordinateTransform(cell,nextOrigin);
    const shifts = cosets(dual,count);
    const {atoms:prepared,dropped,remapped} = options.remap === false ? {atoms,dropped:0,remapped:0}
        : remapMasks(atoms,basis,cell,options.constraintBasis,options.dropAmbiguous);
    const allIds = new Set(prepared.map(atom => String(atom.id)));
    // Deleted sites may still be restored; assign final IDs before replicating file bonds.
    for (const reserved of options.reservedIds ?? []) allIds.add(String(reserved));
    let id = 1;
    const origins = prepared.map(atom => next.toFractional(atom.position));
    const output = [];
    for (const [image,shift] of shifts.entries()) {
        const offsets = dual.map(row => dot(row,shift)/determinant);
        for (const [i,atom] of prepared.entries()) {
            const target = add(origins[i],offsets).map((value,axis) => periodic[axis] ? fractional(value) : value);
            const copy = replicaAtom(atom,atom.id);
            copy.position = next.toCartesian(target);
            if (image) {
                while (allIds.has(String(id))) id++;
                copy.id = id++;
            }
            delete copy.unwrappedPosition;
            delete copy.imageFlags;
            output.push(copy);
        }
    }
    const transformed = {...frame,atoms:output,cell,origin:[...nextOrigin]};
    delete transformed.coordinateKind;
    tileFileBonds(frame,transformed,matrix,periodic,basis);
    return {frame:transformed,determinant,dropped:dropped*count,remapped:remapped*count,added:output.length-atoms.length};
}

function extendedGcd(a,b) {
    let r = Math.abs(a), next = Math.abs(b), x = 1, u = 0, y = 0, v = 1;
    while (next) {
        const q = Math.floor(r/next);
        [r,next] = [next,r-q*next]; [x,u] = [u,x-q*u]; [y,v] = [v,y-q*v];
    }
    return [r,x*(a<0?-1:1),y*(b<0?-1:1)];
}

function orientedBasis(indices,cartesian) {
    const [g,p,q] = extendedGcd(indices[0],indices[1]);
    const [all,b,s] = extendedGcd(g,indices[2]);
    const [h,k,l] = indices.map(n => n/all);
    const inPlane = g === 0 ? [[1,0,0],[0,l,0],[0,0,l]]
        : [[-indices[1]/g,indices[0]/g,0],[-l*p,-l*q,g/all],[b*p,b*q,s]];
    let [a,c,w] = inPlane;
    for (let i=0;i<20;i++) {
        const A = cartesian(a), C = cartesian(c);
        if (norm(C) < norm(A)*(1-1e-12)) { [a,c] = [c,scale(a,-1)]; continue; }
        const n = Math.round(dot(A,C)/dot(A,A));
        if (!n) break;
        c = sub(c,scale(a,n));
    }
    return {basis:[a,c,w],indices:[h,k,l]};
}

const composition = atoms => Object.entries(atoms.reduce((counts,atom) => {
    const symbol = atom.element || 'X';
    counts[symbol] = (counts[symbol] || 0)+1;
    return counts;
},Object.create(null))).sort(([a],[b])=>a.localeCompare(b));

function slabInputs(frame,indices) {
    if (!Array.isArray(indices) || indices.length !== 3 || !indices.some(Boolean) ||
        indices.some(n => !Number.isSafeInteger(n) || Math.abs(n)>100)) throw Error('h、k、l 须为 −100 至 100 的整数，且至少一个非零。');
    if (frame?.units !== 'angstrom' || !knownPeriodicAxes(frame).every(Boolean))
        throw Error('晶面切 slab 需要 Å 坐标和三维周期晶胞。');
    return coordinateTransform(frame.cell);
}

// Group only after moving the cut. A single representative of a slightly
// buckled plane loses both its true extremum and the sites on either side of
// the periodic seam. Use the same physical tolerance as the slab builder.
const planeTolerance=spacing=>Math.max(1e-6,1e-5*spacing);

function faceAt(planes,index,direction,tolerance,wrap) {
    const totals=Object.create(null);
    for (let step=0;step<planes.length;step++) {
        const at=index+direction*step;
        if (!wrap && (at<0 || at>=planes.length)) break;
        const plane=planes[residue(at,planes.length)];
        const distance=direction*(plane.phase-planes[index].phase)+Number(at<0 || at>=planes.length);
        if (distance>tolerance) break;
        for (const [el,n] of plane.composition) totals[el]=(totals[el] ?? 0)+n;
    }
    return Object.entries(totals).sort(([a],[b])=>a.localeCompare(b));
}

export function slabPlaneFamily(frame,indices) {
    const transform = slabInputs(frame,indices);
    const {indices:reduced} = orientedBasis(indices,transform.toCartesian);
    const origin = frame.origin || zero;
    const phases = frame.atoms.map(atom=>{
        const z=dot(reduced,transform.toFractional(sub(atom.position,origin)));
        return {phase:z-Math.floor(z),atom};
    }).sort((a,b)=>a.phase-b.phase);
    const groups = [];
    for (const {phase,atom} of phases) {
        const last = groups.at(-1);
        if (last && phase===last.phase) last.atoms.push(atom);
        else groups.push({phase,atoms:[atom]});
    }
    const {spacing} = crystalLayer({...frame,atoms:[]},{indices:reduced,level:0,lower:0,upper:0});
    const planes=groups.map(({phase,atoms})=>({phase,composition:composition(atoms)}));
    const tolerance=planeTolerance(spacing)/spacing;
    const gaps=planes.map(({phase},i)=>{
        const next=(i+1)%planes.length;
        const width=planes[next].phase+Number(next===0)-phase;
        return {i,next,width,offset:fractional(phase+width/2)};
    });
    // Offer midpoints of real gaps, never the space between two group
    // representatives that could still contain another site.
    const cuts=gaps.filter(g=>g.width>tolerance);
    if (!cuts.length && gaps.length) cuts.push(gaps.reduce((a,b)=>a.width>=b.width?a:b));
    const options=cuts.map(({i,next,width,offset})=>({offset,gap:width*spacing,
        bottom:faceAt(planes,next,1,tolerance,true),top:faceAt(planes,i,-1,tolerance,true)}))
        .sort((a,b)=>a.offset-b.offset);
    return {options,spacing,planes};
}

export function slabTerminations(frame,indices) {return slabPlaneFamily(frame,indices).options;}

/** Project the selected cut and the proposed slab independently of 3D construction. */
export function slabCandidateProfile(family,{layers,vacuum,vacuumSide,termination}) {
    checkTermination(termination);
    if (!Number.isSafeInteger(layers) || layers<1 || layers>500 || !Number.isFinite(vacuum) || vacuum<0 || vacuum>10000)
        throw Error('请填写有效的重复层数和真空厚度。');
    const {spacing,planes}=family;
    if (!planes.length) throw Error('当前结构没有可用于定位切面的原子层。');
    const share={split:.5,lower:1,upper:0}[vacuumSide];
    if (share===undefined) throw Error('请选择有效的真空层位置。');
    const tolerance=planeTolerance(spacing)/spacing;
    const repeat=planes.map(plane=>{
        const z=plane.phase-termination;
        return {phase:z-Math.floor(z),composition:plane.composition};
    }).sort((a,b)=>a.phase-b.phase);
    // matrixSupercell snaps only the two boundaries of the entire supercell,
    // not every repeated plane near a manually entered cut.
    const snap=1e-9*layers;
    const near=repeat.filter(p=>p.phase<snap || 1-p.phase<snap);
    const start=near.length ? [...near.map(p=>({...p,phase:0})),
        ...repeat.filter(p=>p.phase>=snap && (layers>1 || 1-p.phase>=snap))] : repeat;
    const end=near.length ? repeat.filter(p=>1-p.phase>=snap) : repeat;
    const blocks=[];
    let previous=-Infinity,count=0,lastBlock;
    for (let i=0;i<layers;i++) {
        const sites=i===0 ? start : i===layers-1 ? end : repeat;
        if (!sites.length) continue;
        lastBlock={sites,i};
        // A hand-entered cut may split a layer. Its two parts reunite at
        // interior seams. Cache identical repeats instead of expanding N × L.
        let first=0;
        while (first<sites.length && i+sites[first].phase-previous<=tolerance) first++;
        const prior=blocks.at(-1);
        let heights;
        if (prior?.sites===sites && prior.first===first) heights=prior.heights;
        else {
            heights=[];
            for (let j=first;j<sites.length;j++) {
                if (!heights.length || sites[j].phase-heights.at(-1)>tolerance) heights.push(sites[j].phase);
            }
        }
        if (heights.length) previous=i+heights.at(-1);
        blocks.push({sites,i,first,heights});
        count+=heights.length;
    }
    const bulk=layers*spacing;
    const lo=start[0].phase*spacing,hi=(lastBlock.i+lastBlock.sites.at(-1).phase)*spacing,thickness=hi-lo;
    const offset=vacuum>0 ? lo-vacuum*share : 0;
    const height=vacuum>0 ? thickness+vacuum : bulk;
    const step=Math.ceil(count/720),layerHeights=[];
    let cursor=0;
    for (const {i,heights} of blocks) {
        for (let j=residue(-cursor,step);j<heights.length;j+=step) layerHeights.push((i+heights[j])*spacing-offset);
        cursor+=heights.length;
    }
    if ((count-1)%step) layerHeights.push(previous*spacing-offset);
    const before=hi-bulk;
    return {spacing,height,span:bulk+vacuum,thickness,planes:count,layerHeights,
        reference:repeat.map(plane=>plane.phase*spacing),before,after:lo,gap:lo-before,
        lowerGap:lo-offset,upperGap:height-hi+offset,bottom:faceAt(start,0,1,tolerance,false),
        top:faceAt(lastBlock.sites,lastBlock.sites.length-1,-1,tolerance,false)};
}

/** Show the member of the cut-plane family nearest the center of the original cell. */
export function slabCutPlane(frame,indices,termination) {
    const transform = slabInputs(frame,indices);
    checkTermination(termination);
    const {indices:reduced} = orientedBasis(indices,transform.toCartesian);
    const center = reduced.reduce((sum,index)=>sum+index/2,0);
    const level = termination+Math.round(center-termination);
    return crystalLayer({...frame,atoms:[]},{indices:reduced,level,lower:0,upper:0});
}

function checkTermination(termination) {
    if (!Number.isFinite(termination) || termination < 0 || termination >= 1) throw Error('切面偏移须在 [0,1) 内。');
}

export function buildSlab(frame,{indices,layers,vacuum,vacuumSide = 'split',termination = 0,constraintBasis,dropAmbiguous = false,reservedIds}) {
    const transform = slabInputs(frame,indices), origin = frame.origin || zero;
    if (!Number.isSafeInteger(layers) || layers < 1 || layers > 500) throw Error('重复层数须为 1–500。');
    if (!Number.isFinite(vacuum) || vacuum < 0 || vacuum > 10000) throw Error('总真空厚度须为 0–10000 Å。');
    checkTermination(termination);
    const lowerShare = {split:.5,lower:1,upper:0}[vacuumSide];
    if (typeof lowerShare !== 'number') throw Error('请选择有效的真空层位置。');
    const {basis,indices:reduced} = orientedBasis(indices,transform.toCartesian);
    const step = transform.toCartesian(basis[2]);
    const cutOrigin = add(origin,scale(step,termination));
    const {frame:oriented} = matrixSupercell(frame,[basis[0],basis[1],scale(basis[2],layers)],{origin:cutOrigin,remap:false,reservedIds});
    cutFileBonds(oriented,2);
    let [a,b,c] = oriented.cell;
    let normal = cross(a,b);
    normal = scale(normal,1/norm(normal));
    if (dot(normal,c)<0) { b = scale(b,-1); normal = scale(normal,-1); }
    const heights = oriented.atoms.map(atom => dot(sub(atom.position,cutOrigin),normal));
    let lo = Infinity, hi = -Infinity;
    for (const height of heights) { lo = Math.min(lo,height); hi = Math.max(hi,height); }
    const thickness = hi-lo, bulkHeight = dot(c,normal);
    const height = vacuum > 0 ? thickness+vacuum : bulkHeight;
    const offset = vacuum > 0 ? lo-vacuum*lowerShare : 0;
    c = scale(normal,height);
    const cell = [a,b,c];
    const masks = remapMasks(oriented.atoms,transform,cell,constraintBasis,dropAmbiguous);
    const built = wrapPeriodic({...oriented,atoms:masks.atoms,cell,origin:add(cutOrigin,scale(normal,offset)),
        pbc:[true,true,false],pbcKnown:[true,true,true]}).frame;
    const tolerance = planeTolerance(bulkHeight/layers);
    const sorted = [...heights].sort((a,b) => a-b);
    const layerHeights = [];
    let previous = -Infinity;
    for (const h of sorted) if (h-previous>tolerance) { layerHeights.push(h-offset); previous=h; }
    built.slab = {indices:reduced,vacuum:height-thickness};
    return {frame:built,indices:reduced,spacing:bulkHeight/layers,planes:layerHeights.length,layerHeights,
        lowerGap:lo-offset,upperGap:height-hi+offset,thickness,height,gap:height-thickness,
        composition:composition(built.atoms),
        bottom:composition(built.atoms.filter((_,i) => heights[i]-lo <= tolerance)),
        top:composition(built.atoms.filter((_,i) => hi-heights[i] <= tolerance)),dropped:masks.dropped,remapped:masks.remapped};
}
