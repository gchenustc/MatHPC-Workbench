// Surface lattices use integer rows. Both slabs keep their own signed normal
// heights; only the moving slab undergoes an in-plane deformation.
import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {matrixSupercell} from './surface-builder.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {add,cross,dot,isAngstrom,norm,sub} from './periodic-distance.mjs';

const MAX_INDEX=16, MAX_ATOMS=2000, MAX_RESULTS=60;
const zero=[0,0,0], axes=[true,true,false];
const scale=(p,s)=>p.map(v=>v*s);
const unit=p=>scale(p,1/norm(p));
const area=([a,b])=>a[0]*b[1]-a[1]*b[0];
const combine=([i,j],[a,b])=>add(scale(a,i),scale(b,j));
const product=(rows,basis)=>rows.map(row=>combine(row,basis));
const finite3=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
const valid=(n,min,max)=>Number.isFinite(n) && n>=min && n<=max;
const integer=(n,min,max)=>Number.isInteger(n) && valid(n,min,max);
const partial=mask=>mask && mask.some(x=>x!==mask[0]);
const zh=str=>str;
const square=x=>x*x;

function slab(frame,name,{confirmSlabs=false,tr=zh}) {
    function fail(zh,en) { throw Error(name+' · '+tr(zh,en)); }
    if (!isAngstrom(frame) || !frame?.cell || !knownPeriodicAxes(frame).slice(0,2).every(Boolean))
        fail('需要 Å 单位、a/b 已确认周期的表面晶胞。','Use a slab in Å with confirmed periodic a and b.');
    if (!Array.isArray(frame.atoms) || !integer(frame.atoms.length,1,MAX_ATOMS))
        fail('每侧须有 1–2000 个原子。','Each slab must contain 1–2000 atoms.');
    if (frame.lammps || frame.lammpsBonds || frame.lammpsBondIssue || frame.bonds || frame.topology || frame.pdb || frame.cp2k)
        fail('不支持显式拓扑或专用输入元数据，请另用纯几何结构。','Explicit topology or engine metadata: open a geometry-only structure instead.');
    if (frame.pbc?.[2]!==false && !confirmSlabs)
        fail('请先确认两侧为含真空的独立薄层，而非体相。','Confirm isolated slabs with vacuum, not bulk cells.');
    const origin=frame.origin ?? zero;
    coordinateTransform(frame.cell,origin);
    const [a,b,c]=frame.cell, normal=unit(cross(a,b)), height=dot(c,normal);
    if (!(height>0) || norm(sub(c,scale(normal,height)))>1e-8*norm(c) || Math.max(...frame.cell.map(norm))>1e5)
        fail('请使用右手晶胞，c 须垂直于 a–b 面。','Use a right-handed cell with c normal to the a–b plane.');
    const x=unit(a),y=cross(normal,x);
    const basis=[[norm(a),0],[dot(b,x),dot(b,y)]];
    if (!(area(basis)>1e-6*norm(a)*norm(b)))
        fail('面内晶格近奇异。','Near-singular in-plane basis.');
    const ids=new Set(), levels=[], masks=new Map();
    for (const atom of frame.atoms) {
        if (!finite3(atom.position) || atom.position.some(v=>Math.abs(v)>1e7) || !atom.element ||
            normalizeElementSymbol(atom.element)!==atom.element || atom.id==null || ids.has(String(atom.id)))
            fail('需明确元素、有限坐标和唯一原子 ID。','Use resolved elements, finite positions and unique IDs.');
        if (atom.pdb || atom.imageFlags || atom.unwrappedPosition || atom.molecule!=null || atom.velocity || atom.cp2kVelocity || atom.charge!=null || atom.type!=null)
            fail('含轨迹、类型或电荷等无法合并的属性，请先转为纯几何结构。','Trajectory, species type or charge data cannot be merged. Convert to geometry only.');
        const mask=atom.movable;
        if (mask!==undefined && (!Array.isArray(mask) || mask.length!==3 || mask.some(v=>typeof v!=='boolean')))
            fail('原子约束标记无效。','Invalid constraint flags.');
        if (partial(mask)) masks.set(mask.join(),mask);
        ids.add(String(atom.id));
        levels.push(dot(sub(atom.position,origin),normal));
    }
    levels.sort((a,b)=>a-b);
    const low=levels[0],high=levels.at(-1),thickness=high-low;
    // Do not wrap the c coordinate: that would silently switch terminations.
    if (frame.pbc?.[2]!==false) {
        let largest=0;
        for (let i=1;i<levels.length;i++) largest=Math.max(largest,levels[i]-levels[i-1]);
        if (low< -1e-6 || high>height+1e-6 || height-thickness<2 || height-thickness<=largest+1e-6)
            fail('沿 c 未识别到明确的外侧真空。请先居中薄层，或明确设置 c 非周期。','No distinct outer vacuum. Center the slab first or explicitly set c nonperiodic.');
    }
    return {frame,basis,normal,low,thickness,masks:[...masks.values()]};
}

// Two-dimensional Gauss reduction using only determinant +1 row operations.
// At a half-integer tie keep the current vector, avoiding a two-cycle.
function reduce(matrix,basis) {
    let [p,q]=matrix;
    for (let k=0;k<48;k++) {
        const a=combine(p,basis),b=combine(q,basis);
        if (dot(b,b)<dot(a,a)*(1-1e-12)) { [p,q]=[q,scale(p,-1)]; continue; }
        const projection=dot(a,b)/dot(a,a);
        if (Math.abs(projection)<=.5+1e-12) return [p,q];
        q=sub(q,scale(p,Math.round(projection)));
    }
    throw Error('Unstable surface lattice.');
}

// All small proper basis changes, including 60/90/120/180-degree alternatives.
// This is a bounded search, not a proof that no other coincidence lattice exists.
const variants=[];
for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++)
    for (let k=-1;k<=1;k++) for (let l=-1;l<=1;l++)
        if (i*l-j*k===1) variants.push([[i,j],[k,l]]);

function cells(slab,maxIndex,moving) {
    const list=[];
    // Row Hermite normal form: (p,0), (r,q) with 0 <= r < p.
    for (let p=1;p<=maxIndex;p++) for (let q=1;p*q<=maxIndex;q++) for (let r=0;r<p;r++) {
        const reduced=reduce([[p,0],[r,q]],slab.basis);
        const choices=[];
        for (const matrix of moving ? variants.map(t=>product(t,reduced)) : [reduced]) {
            if (matrix.flat().some(n=>Math.abs(n)>10000)) continue;
            // A partial lattice mask is representable iff the new free axes
            // span exactly the old free subspace. c is independent throughout.
            if (slab.masks.some(mask=>matrix.filter(([i,j])=>(!i || mask[0]) && (!j || mask[1])).length!==
                    Number(mask[0])+Number(mask[1]))) continue;
            choices.push({matrix,vectors:product(matrix,slab.basis)});
        }
        if (choices.length) list.push({choices,size:p*q,area:p*q*area(slab.basis)});
    }
    return list;
}

function compareCells(target,source) {
    // Column convention F = [target vectors] [source vectors]^-1.
    const [[a,b],[c,d]]=target.vectors,[[p,q],[r,s]]=source.vectors;
    const det=p*s-q*r;
    const xx=(a*s-c*q)/det,xy=(c*p-a*r)/det,yx=(b*s-d*q)/det,yy=(d*p-b*r)/det;
    const sum=Math.hypot(xx+yy,yx-xy),diff=Math.hypot(xx-yy,yx+xy);
    // Singular values are rotation invariant. Inverting F changes the
    // denominator: mismatch is relative to the fixed side, strain to the mover.
    const high=(sum+diff)/2,low=(sum-diff)/2;
    const strain=Math.max(Math.abs(high-1),Math.abs(low-1));
    const mismatch=Math.max(Math.abs(1/high-1),Math.abs(1/low-1));
    const angle=Math.atan2(yx-xy,xx+yy)*180/Math.PI;
    return {strain,mismatch,principal:[low-1,high-1],angle};
}

const rank=(a,b)=>Math.round(a.strain*1e10)-Math.round(b.strain*1e10) ||
    a.count-b.count || Math.abs(a.angle)-Math.abs(b.angle) || a.aspect-b.aspect;

export function searchInterfaceMatches(frameA,frameB,options={}) {
    const {fixed='A',maxIndex=8,maxStrain=.05,maxAtoms=MAX_ATOMS,basis='lattice',tr=zh}=options;
    if (!['A','B'].includes(fixed) || !['lattice','cartesian'].includes(basis) ||
        !integer(maxIndex,1,MAX_INDEX) || !valid(maxStrain,0,.15) || !integer(maxAtoms,2,MAX_ATOMS))
        throw Error(tr('每侧面积倍数 1–16，最大主应变 0–15%，总原子数上限 2–2000。','Use index 1–16 per slab, principal strain 0–15%, and a 2–2000 atom cap.'));
    const A=slab(frameA,'A',options),B=slab(frameB,'B',options);
    if (basis==='cartesian' && (A.masks.length || B.masks.length))
        throw Error(tr('部分固定仅支持双方均使用晶轴约束，请先统一约束或改用全固定。','Partial constraints require lattice axes on both slabs. Use consistent axes or fully fixed atoms.'));
    const [target,source]=fixed==='A' ? [A,B] : [B,A];
    const left=cells(target,maxIndex,false),right=cells(source,maxIndex,true);
    const result=[];
    for (const a of left) for (const b of right) {
        const count=a.size*target.frame.atoms.length+b.size*source.frame.atoms.length;
        const ratio=a.area/b.area;
        if (count>maxAtoms || ratio<square(1-maxStrain)-1e-11 || ratio>square(1+maxStrain)+1e-11) continue;
        const first=a.choices[0];
        for (const second of b.choices) {
            const score=compareCells(first,second);
            if (score.strain>maxStrain+1e-11) continue;
            const [sideA,sideB]=fixed==='A' ? [first,second] : [second,first];
            result.push({...score,fixed,matrixA:sideA.matrix,matrixB:sideB.matrix,count,
                area:a.area,aspect:norm(first.vectors[1])/norm(first.vectors[0]),maxIndex,maxAtoms,maxStrain,basis});
        }
    }
    return result.sort(rank).slice(0,MAX_RESULTS);
}

function tile(side,matrix,basis) {
    const transform=[[...matrix[0],0],[...matrix[1],0],[0,0,1]];
    const {frame}=matrixSupercell({...side.frame,pbc:axes},transform,{constraintBasis:basis});
    return {frame,fraction:coordinateTransform(frame.cell,frame.origin).toFractional};
}

// Exact 2D closest image on the Gauss-reduced *fixed* cell. After rounding
// the row along b, the closest a translation costs at most |a|/2. Because
// |b_perp| >= sqrt(3)|a|/2, rows two steps away cannot improve the distance.
function checkContacts({cell:[a,b],atoms},countA,tr) {
    const length=norm(a),x=unit(a),n=unit(cross(a,b)),y=cross(n,x);
    const width=dot(b,y),tilt=dot(b,x);
    const sites=atoms.map(({position:p})=>[dot(p,x),dot(p,y),dot(p,n)]);
    let best=Infinity, pair;
    if (length<.5) throw Error(tr('面内周期镜像间距小于 0.5 Å。','In-plane periodic images are closer than 0.5 Å.'));
    for (let i=0;i<sites.length;i++) for (let j=i+1;j<sites.length;j++) {
        const across=i<countA && j>=countA;
        const dz=sites[i][2]-sites[j][2];
        if (square(dz)>=(across ? best : .25)) continue;
        const dx=sites[i][0]-sites[j][0],dy=sites[i][1]-sites[j][1];
        const row=Math.round(dy/width);
        for (let k=row-1;k<=row+1;k++) {
            const u=dx-k*tilt;
            const d2=square(u-length*Math.round(u/length))+square(dy-k*width)+square(dz);
            if (d2<.25-1e-12)
                throw Error(tr('发现小于 0.5 Å 的周期短接触，请检查两侧结构、间距或平移。','Periodic contact below 0.5 Å. Check slab geometry, gap and shift.'));
            if (across && d2<best) { best=d2;pair=[atoms[i].id,atoms[j].id]; }
        }
    }
    if (!pair) throw Error('Invalid interface geometry.');
    return {minimumDistance:Math.sqrt(best),pair};
}

export function buildInterface(frameA,frameB,candidate,options={}) {
    const {gap=2.5,vacuum=15,shift=[0,0],periodicC=false,reservedIds=[],tr=zh}=options;
    if (typeof periodicC!=='boolean' || !valid(gap,0,100) || !valid(vacuum,2,1000) || !Array.isArray(shift) || shift.length!==2 ||
        !shift.every(v=>valid(v,-1,1)))
        throw Error(tr('间距 0–100 Å，真空总厚 2–1000 Å，两个分数平移量均在 −1 至 1。','Gap 0–100 Å, vacuum 2–1000 Å and both fractional shifts from −1 to 1.'));
    const {fixed,maxIndex,maxStrain,maxAtoms,basis}=candidate ?? {};
    // Never execute a user-provided matrix without rechecking bounds, cell
    // geometry, constraint representability, strain and the atom-count budget.
    const fresh=searchInterfaceMatches(frameA,frameB,{fixed,maxIndex,maxStrain,maxAtoms,basis,...options});
    const selected=fresh.find(m=>m.fixed===fixed && m.basis===basis && m.count===candidate.count &&
        JSON.stringify(m.matrixA)===JSON.stringify(candidate.matrixA) && JSON.stringify(m.matrixB)===JSON.stringify(candidate.matrixB));
    if (!selected) throw Error(tr('候选已失效，请重新搜索。','Stale candidate. Search again.'));
    const A=slab(frameA,'A',options),B=slab(frameB,'B',options);
    const left=tile(A,selected.matrixA,basis),right=tile(B,selected.matrixB,'lattice');
    const reference=fixed==='A' ? left : right;
    const normal=(fixed==='A' ? A : B).normal;
    const height=A.thickness+B.thickness+gap+vacuum;
    const cell=[...reference.frame.cell.slice(0,2),scale(normal,height)];
    const origin=periodicC ? [...zero] : [...reference.frame.origin];
    const cart=coordinateTransform(cell,origin).toCartesian;
    const atoms=[],used=new Set([...reservedIds,...frameA.atoms.map(atom=>atom.id)].map(String));
    let id=1;
    function allocate() {
        while (used.has(String(id))) id++;
        used.add(String(id));
        return id++;
    }
    function append(side,tiled,upper,base) {
        const source=side.frame;
        for (const [index,atom] of tiled.frame.atoms.entries()) {
            const parent=source.atoms[index%source.atoms.length];
            const [u,v]=tiled.fraction(atom.position);
            const level=dot(sub(parent.position,source.origin ?? zero),side.normal)-side.low;
            const wrap=n=>Math.abs(n-Math.round(n))<1e-10 ? 0 : n-Math.floor(n);
            const position=cart([wrap(u+(upper?shift[0]:0)),wrap(v+(upper?shift[1]:0)),(base+level)/height]);
            const {force,moment,temperature,...copy}=atom;
            if (atom.movable) copy.movable=[...atom.movable];
            const keep=!upper && index<source.atoms.length;
            atoms.push({...copy,position,id:keep ? atom.id : allocate(),
                interfaceSource:{side:upper?'B':'A',id:parent.id,image:Math.floor(index/source.atoms.length)}});
        }
    }
    append(A,left,false,vacuum/2);
    append(B,right,true,vacuum/2+A.thickness+gap);
    const countA=left.frame.atoms.length,countB=right.frame.atoms.length;
    const losses=new Set([...(frameA.losses ?? []),...(frameB.losses ?? [])]);
    if ([...frameA.atoms,...frameB.atoms].some(a=>a.force || a.moment!=null || a.temperature!=null))
        losses.add(tr('界面重构后清除了原来的力、磁矩和温度。','Forces, moments and temperatures were cleared after assembly.'));
    const provenance=side=>({cell:side.frame.cell.map(v=>[...v]),origin:[...(side.frame.origin??zero)],
        indices:side.frame.slab?.indices?.slice(),thickness:side.thickness});
    const frame={atoms,origin,cell,pbc:[true,true,periodicC],pbcKnown:[true,true,true],units:'angstrom',speciesChanged:true,
        warnings:[...(frameA.warnings ?? []),...(frameB.warnings ?? [])],losses:[...losses],slab:{vacuum},
        interfaceMatch:{...selected,gap,vacuum,periodicC,shift:[...shift],countA,countB,A:provenance(A),B:provenance(B)}};
    return {frame,countA,countB,height,...checkContacts(frame,countA,tr)};
}
