import {coordinateTransform,knownPeriodicAxes,moveAtom} from './geometry-edit.mjs';
import {inspectContacts} from './structure-preflight-geometry.mjs';

// Work in the stored Cartesian coordinates, never in screen space or a
// per-atom minimum image. Translating each point to its own replica would
// silently change the shape of a group crossing a periodic face.
const XYZ=['X','Y','Z'];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const length=v=>Math.hypot(...v);
function check(v) {
    if (!Array.isArray(v) || v.length!==3 || ![0,1,2].every(i=>Number.isFinite(v[i]))) throw Error('vector');
    return v;
}
function operation(frame,options) {
    const {mode,axis,angle}=options;
    if (mode==='translate') {
        const d=check(options.delta);
        if (!d.some(Boolean)) throw Error('unchanged');
        return {point:p=>p.map((x,i)=>x+d[i]),direction:v=>v};
    }
    if (mode==='directional') {
        const kind=options.directionKind;
        let vector;
        if (kind==='xyz') {
            if (!XYZ.includes(options.directionAxis)) throw Error('axis');
            vector=XYZ.map(key=>Number(key===options.directionAxis));
        } else if (kind==='abc') {
            const index={A:0,B:1,C:2}[options.directionAxis];
            if (index===undefined || !Array.isArray(frame?.cell)) throw Error('cell');
            vector=check(frame.cell[index]);
        } else if (kind==='vector') vector=check(options.directionVector);
        else if (kind==='atoms') {
            const byNumber=n=>{
                if (!Number.isSafeInteger(n) || n<1 || n>frame.atoms.length) throw Error('ordinal');
                return check(frame.atoms[n-1].position);
            };
            vector=sub(byNumber(options.directionB),byNumber(options.directionA));
        } else throw Error('axis');
        const scale=length(vector),distance=options.distance;
        if (!Number.isFinite(scale) || scale<1e-12) throw Error('axis');
        if (!Number.isFinite(distance)) throw Error('distance');
        if (distance===0) throw Error('unchanged');
        const unit=vector.map(x=>x/scale),delta=unit.map(x=>x*distance);
        if (!delta.every(Number.isFinite)) throw Error('vector');
        return {unit,delta,point:p=>p.map((x,i)=>x+delta[i]),direction:v=>v};
    }
    if (mode!=='rotate' || !Number.isFinite(angle)) throw Error('angle');
    if (!(angle%360)) throw Error('unchanged');
    const byNumber=n=>{
        if (!Number.isSafeInteger(n) || n<1 || n>frame.atoms.length) throw Error('ordinal');
        return check(frame.atoms[n-1].position);
    };
    const start=axis==='atoms'?byNumber(options.a):check(options.p);
    const end=axis==='atoms'?byNumber(options.b):axis==='points'?check(options.q):null;
    if (!end && !XYZ.includes(axis)) throw Error('axis');
    const vector=end?sub(end,start):XYZ.map(key=>Number(key===axis));
    const scale=length(vector);
    if (!Number.isFinite(scale) || scale<1e-12) throw Error('axis');
    const unit=vector.map(x=>x/scale),[u,v,w]=unit;
    const radians=(angle%360)*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians);
    function direction([x,y,z]) {
        const projection=(x*u+y*v+z*w)*(1-c),cross=[v*z-w*y,w*x-u*z,u*y-v*x];
        return [x,y,z].map((d,i)=>d*c+cross[i]*s+unit[i]*projection);
    }
    return {start,unit,direction,point:p=>direction(sub(p,start)).map((d,i)=>d+start[i])};
}

export function previewRigid(frame,selection,options={}) {
    const indices=[...new Set(selection)].sort((a,b)=>a-b);
    if (!indices.length || !frame?.atoms?.length ||
        indices.some(i=>!Number.isSafeInteger(i) || i<0 || i>=frame.atoms.length)) throw Error('selection');
    const cutoff=options.cutoff??0.7;
    if (!(Number.isFinite(cutoff) && cutoff>0)) throw Error('cutoff');
    const {point,direction,start,unit,delta}=operation(frame,options);
    const pbc=knownPeriodicAxes(frame),periodic=pbc.some(Boolean);
    const lattice=periodic ? coordinateTransform(frame.cell,frame.origin??[0,0,0]) : null;
    const lo=[Infinity,Infinity,Infinity],hi=lo.map(n=>-n);
    const atoms=frame.atoms.slice(),moved=[],fixed=[],outside=[];
    const first=check(atoms[indices[0]].position);
    let transformed;
    for (const i of indices) {
        const atom=frame.atoms[i],p=check(atom.position),candidate=check(point(p));
        // Eliminate round-off at the pivot and on-axis anchors.
        const next=options.mode==='rotate' && length(sub(p,candidate))<=
            Number.EPSILON*16*Math.max(1,length(sub(p,start))) ? p : candidate;
        transformed??=next;
        // A finite but enormous displacement can collapse nearby coordinates.
        // Compare every relative vector to its expected rotation in O(N).
        const expected=check(direction(sub(p,first))),actual=check(sub(next,transformed));
        if (length(sub(actual,expected))>1e-9*Math.max(1,length(expected))) throw Error('precision');
        if (lattice) {
            const before=lattice.toFractional(p);
            for (let j=0;j<3;j++) if (pbc[j]) {
                lo[j]=Math.min(lo[j],before[j]);hi[j]=Math.max(hi[j],before[j]);
            }
            if (lattice.toFractional(next).some((v,j)=>pbc[j] && (v<0 || v>=1))) outside.push(i);
        }
        if (next.every((x,j)=>x===p[j])) continue;
        atoms[i]=moveAtom(frame,atom,next);
        moved.push(i);
        if (atom.movable?.some(x=>x===false)) fixed.push(i);
    }
    if (!moved.length) throw Error('unchanged');
    const result={...frame,atoms};
    const contacts=inspectContacts(result,pbc,cutoff,new Set(moved));
    const split=pbc.some((yes,i)=>yes && hi[i]-lo[i]>0.5);
    const uncertain=Boolean(frame.cell && [0,1,2].some(i=>typeof frame.pbc?.[i]!=='boolean' ||
        frame.pbcKnown?.[i]===false || (frame.lammps && frame.pbcKnown?.[i]!==true)));
    return {frame:result,indices,ids:indices.map(i=>atoms[i].id??null),moved,fixed,pbc,contacts,cutoff,
        start,unit,delta,split,uncertain,outside,needsFixed:fixed.length>0,
        needsRisk:split || uncertain || !contacts.complete || contacts.count>0 || Boolean(contacts.self)};
}
