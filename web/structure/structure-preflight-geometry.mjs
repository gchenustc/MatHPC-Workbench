// Inspect existing Cartesian coordinates. Never wrap, relabel, or repair the input frame.
import {coordinateTransform} from './geometry-edit.mjs';
import {nearestImageSolver, imagesWithinSolver, sub} from './periodic-distance.mjs';

const AXES=[0,1,2], ZERO=[0,0,0];
const pairLimit=50000, atomLimit=20000, exampleLimit=10;
const mod=(x,n)=>((x%n)+n)%n;

// The projection onto the normal of the other two lattice vectors is f_i / |b_i|
// with b_i the dual vector without 2π. A tilted third vector need not be normal.
export function inspectGap(frame,axis,periodic) {
    const transform=coordinateTransform(frame.cell,frame.origin??ZERO);
    const height=1/transform.fractionalReach(1)[axis];
    if(!Number.isFinite(height)||height<=0)throw new RangeError('height');
    const rows=frame.atoms.map((atom,i)=>{
        const f=transform.toFractional(atom.position)[axis];
        if(!Number.isFinite(f)||Math.abs(f)>1e9)throw new RangeError('projection');
        return {i,f:periodic?mod(f,1):f};
    }).sort((a,b)=>a.f-b.f);
    const first=rows[0],last=rows.at(-1);
    let left=last,right=first,gap=1+first.f-last.f;
    if(periodic)for(let i=1;i<rows.length;i++){
        const d=rows[i].f-rows[i-1].f;
        if(d>gap){gap=d;left=rows[i-1];right=rows[i];}
    }
    const lower=first.f*height,upper=(1-last.f)*height;
    if(![gap*height,lower,upper].every(Number.isFinite))throw new RangeError('gap');
    return {axis,height,gap:gap*height,periodic,indices:[...new Set([left.i,right.i])],
        ...(!periodic&&{lower,upper,outside:first.f < -1e-9||last.f > 1+1e-9})};
}

// Deterministic, hard-bounded sparse neighbor search. A true contact has
// |Δf_i| <= cutoff * |b_i|, so a 3×3×3 stencil suffices even in a skew cell.
// The stencil only prunes pairs; the exact minimum-image solver decides distances.
export function inspectContacts(frame,pbc,cutoff,touching) {
    const {cell,atoms}=frame, periodic=pbc.some(Boolean);
    const out={contacts:[],count:0,checked:0,visited:0,complete:false};
    function record(i,j,{length,shift}){
        if(length>=cutoff || (touching && !touching.has(i) && !touching.has(j)))return;
        out.count++;
        if(out.contacts.length===exampleLimit && length>=out.contacts.at(-1).distance)return;
        out.contacts.push({indices:[i,j],shift,distance:length});
        out.contacts.sort((a,b)=>a.distance-b.distance);
        if(out.contacts.length>exampleLimit)out.contacts.pop();
    }
    try{
        // Nonzero self replicas may collide even for one atom per cell. All
        // sites share the same lattice, so one representative is sufficient.
        if(periodic) {
            let budget=4096,shortest;
            try{
                imagesWithinSolver(cell,pbc)(ZERO,cutoff,image=>{
                    if(image.shift.some(Boolean)&&(!shortest||image.length<shortest.length))shortest=image;
                },()=>{if(--budget<0)throw new RangeError('image budget');});
            }finally{if(shortest)out.self={distance:shortest.length,shift:shortest.shift};}
        }
        const solve=nearestImageSolver(cell,pbc);
        const trans=periodic?coordinateTransform(cell,frame.origin??ZERO):null;
        const reach=trans?trans.fractionalReach(cutoff):[cutoff,cutoff,cutoff];
        if(reach.some(x=>!Number.isFinite(x)||x<=0))throw new RangeError('cutoff');
        const size=reach.map(x=>x*1.0001);
        const bins=size.map((x,k)=>pbc[k]?Math.max(1,Math.min(1e7,Math.floor(1/x))):0);
        const grid=new Map();
        for(let i=0;i<Math.min(atoms.length,atomLimit);i++){
            const pos=atoms[i].position, point=trans?trans.toFractional(pos):pos;
            if(point.some((x,k)=>!Number.isFinite(x)||Math.abs(x)/reach[k]>1e10))throw new RangeError('bin');
            const index=AXES.map(k=>bins[k]?Math.min(bins[k]-1,Math.floor(mod(point[k],1)*bins[k])):Math.floor(point[k]/size[k]));
            const keys=AXES.map(k=>{
                const n=index[k],b=bins[k];
                if(b===1)return [0];
                if(b===2)return [0,1];
                return b?[mod(n-1,b),n,mod(n+1,b)]:[n-1,n,n+1];
            });
            for(const x of keys[0])for(const y of keys[1])for(const z of keys[2]){
                const bucket=grid.get([x,y,z].join(','));
                if(!bucket)continue;
                for(const j of bucket) {
                    if(out.checked>=pairLimit)return {...out,reason:'limit'};
                    const image=solve(sub(pos,atoms[j].position));
                    if(!image)throw new RangeError('image');
                    out.checked++;
                    record(j,i,image);
                }
            }
            const key=index.join(',');
            if(!grid.has(key))grid.set(key,[]);
            grid.get(key).push(i);
            out.visited++;
        }
        if(atoms.length>atomLimit)return {...out,reason:'limit'};
        out.complete=true;
    }catch{out.reason='numeric';}
    return out;
}
