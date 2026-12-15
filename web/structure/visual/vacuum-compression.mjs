// Read-only rendering transform. The normal is the reciprocal-axis direction,
// not the potentially tilted direct lattice vector. Distances are in angstroms.
import {coordinateTransform,knownPeriodicAxes} from '../geometry-edit.mjs';
import {cross,dot,isAngstrom,norm} from '../periodic-distance.mjs';

const axes=[0,1,2];
const minGap=8;
const owners=new WeakMap();

// As in preflight.inspectGap: the gap is between atom centres. Also keep
// the second-largest separation, so two slabs aren't mistaken for one.
function gapProfile(values,height,periodic) {
    values.sort();
    const first=values[0],last=values.at(-1);
    if (!periodic && (first < -1e-9 || last > 1+1e-9)) return null;
    let start=last, gap=1+first-last, runnerUp=0;
    for (let i=1;i<values.length;i++) {
        const d=values[i]-values[i-1];
        if (periodic && d>gap) {
            runnerUp=gap;gap=d;start=values[i-1];
        } else runnerUp=Math.max(runnerUp,d);
    }
    return {start:start*height,original:gap*height,runnerUp:runnerUp*height};
}

export function detectSlabVacuum(frame) {
    if (!isAngstrom(frame) || !frame.cell || !Array.isArray(frame.atoms) || !frame.atoms.length ||
        !axes.every(i=>typeof frame.pbc?.[i]==='boolean' && (frame.pbcKnown?.[i] ?? !frame.lammps))) return null;
    const pbc=knownPeriodicAxes(frame), open=axes.filter(i=>!pbc[i]);
    if (open.length>1) return null;
    const slab=frame.slab;
    const declared=slab?.axis ?? (slab?.indices || Number.isFinite(slab?.vacuum) ? 2 : undefined);
    if (declared!==undefined && !axes.includes(declared)) return null;
    try {
        const origin=frame.origin?.slice() ?? [0,0,0];
        const transform=coordinateTransform(frame.cell,origin);
        const heights=transform.fractionalReach(1).map(inverse=>1/inverse);
        if (!heights.every(h=>Number.isFinite(h)&&h>0) || Math.max(...heights)<minGap) return null;
        const offsets=axes.map(()=>new Float64Array(frame.atoms.length));
        for (let j=0;j<frame.atoms.length;j++) {
            const f=transform.toFractional(frame.atoms[j].position);
            for (const i of axes) {
                if (Math.abs(f[i])>1e9) return null;
                offsets[i][j]=pbc[i] ? f[i]-Math.floor(f[i]) : f[i];
            }
        }
        const gaps=axes.map(i=>gapProfile(offsets[i],heights[i],pbc[i]));
        const candidates=axes.filter(i=>gaps[i]?.original>=minGap-1e-9);
        if (candidates.length!==1) return null;
        const [axis]=candidates,period=heights[axis];
        if (open.length && open[0]!==axis || declared!==undefined && declared!==axis) return null;
        const {start,original,runnerUp}=gaps[axis];
        // A second substantial void, an unmarked single site, or a pore-like
        // transverse separation does not provide reliable slab evidence.
        if (runnerUp>6+1e-9 || runnerUp>=original/2-1e-9 ||
            axes.some(i=>i!==axis && gaps[i].original>6+1e-9) ||
            !open.length && declared===undefined && frame.atoms.length<2) return null;
        const v=cross(frame.cell[(axis+1)%3],frame.cell[(axis+2)%3]);
        const signedLength=norm(v)*Math.sign(dot(v,frame.cell[axis]));
        if (!Number.isFinite(signedLength) || signedLength===0) return null;
        const normal=Object.freeze(v.map(n=>n/signedLength));
        const result=Object.freeze({axis,normal,origin:Object.freeze(origin),period,original,start,periodic:pbc[axis]});
        owners.set(result,frame);
        return result;
    } catch {return null;}
}

export function vacuumCompression(frame,target,detected=detectSlabVacuum(frame)) {
    if (!detected || owners.get(detected)!==frame ||
        !Number.isFinite(target) || target<=0 || target>=detected.original-1e-9) return null;
    const {origin,normal,period,original,start}=detected;
    const fraction=1-target/original;
    const height=p=>(p[0]-origin[0])*normal[0]+(p[1]-origin[1])*normal[1]+(p[2]-origin[2])*normal[2];
    // Integral of the periodic gap indicator. Subtract its value at the
    // origin to anchor the cell even when the gap straddles the boundary.
    function vacuum(z) {
        const x=z-start,n=Math.floor(x/period);
        return n*original+Math.min(original,x-n*period);
    }
    const offset=vacuum(0);
    function mapPoint(p) {
        const shift=(vacuum(height(p))-offset)*fraction;
        return [p[0]-normal[0]*shift,p[1]-normal[1]*shift,p[2]-normal[2]*shift];
    }
    function splitEdge(a,b) {
        const from=height(a),to=height(b),dz=to-from;
        const eps=1e-10*period;
        if (Math.abs(dz)<=eps) return [{a:mapPoint(a),b:mapPoint(b),dashed:false}];
        // Intersect in the original coordinates; never compress the output
        // a second time. A regular cell edge spans at most one period.
        const lo=Math.min(from,to),hi=Math.max(from,to);
        const first=Math.floor((lo-start)/period),last=Math.floor((hi-start)/period);
        if (!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||last-first>4096) return [];
        const cuts=[0,1];
        for (let k=first;k<=last;k++) {
            const z=start+k*period;
            for (const end of [z,z+original]) if (end>lo+eps && end<hi-eps) cuts.push((end-from)/dz);
        }
        cuts.sort((x,y)=>x-y);
        const result=[];
        let p=mapPoint(a);
        for (let i=1;i<cuts.length;i++) {
            const u=cuts[i],mid=from+dz*(u+cuts[i-1])/2-start;
            const q=mapPoint(u===1 ? b : a.map((v,j)=>v+(b[j]-v)*u));
            const dashed=mid-Math.floor(mid/period)*period<original;
            result.push({a:p,b:q,dashed});p=q;
        }
        return result;
    }
    return {...detected,target,mapPoint,splitEdge};
}
