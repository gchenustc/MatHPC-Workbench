import {add,sub,cross,dot,norm,knownPeriodicAxes,imagePosition,nearestImageSolver,imagesWithinSolver} from './visual/bonds.mjs';

const vector=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
const same=(a,b)=>a.every((x,i)=>x===b[i]);
const issue=error=>({error});

// A is the common reference for B, C and D. In particular, this is NOT the
// consecutive-bond unwrapping of a four-point torsion. The clicked image of
// A is fixed and every translation is expressed in the original lattice.
export function measureLocalPlane(frame,marks,mic=false) {
  if (!Array.isArray(marks) || ![3,4].includes(marks.length) || !Array.isArray(frame?.atoms)) return issue('invalid');
  const points=[],shifts=[];
  for (const mark of marks) {
    const index=mark?.index,shift=mark?.shift ?? [0,0,0];
    if (!Number.isSafeInteger(index) || index<0 || !vector(frame.atoms[index]?.position) ||
        !vector(shift) || !shift.every(Number.isSafeInteger) ||
        shift.some(Boolean) && !(frame.cell?.length===3 && frame.cell.every(vector))) return issue('invalid');
    const point=imagePosition(frame,index,shift);
    if (!vector(point)) return issue('unreliable');
    points.push([...point]);shifts.push([...shift]);
  }
  const a=points[0];
  if (mic) {
    const axes=knownPeriodicAxes(frame);
    if (!frame.cell || !axes.some(Boolean)) return issue('periodic');
    try {
      const nearest=nearestImageSolver(frame.cell,axes),within=imagesWithinSolver(frame.cell,axes);
      let budget=12000;
      const spend=()=>{if (--budget<0) throw new RangeError();};
      for (let i=1;i<points.length;i++) {
        const delta=sub(points[i],a),best=nearest(delta);
        if (!best) return issue('unreliable');
        // Check the actual skew-cell lattice, not fractional component ties.
        const tol=Math.max(best.length*1e-10,128*Number.EPSILON*Math.max(norm(delta),
          ...frame.cell.filter((_,j)=>axes[j]).map(norm)));
        let matched=false,tie=false;
        within(delta,best.length+tol,image=>{
          if (same(image.shift,best.shift)) matched=true;
          else tie=true;
        },spend);
        if (!matched) return issue('unreliable');
        if (tie) return issue('ambiguous');
        points[i]=add(a,best.delta);
        shifts[i]=add(shifts[i],best.shift);
        if (!vector(points[i]) || !shifts[i].every(Number.isSafeInteger)) return issue('unreliable');
      }
    } catch {return issue('unreliable');}
  }
  const ab=sub(points[1],a),ac=sub(points[2],a);
  const scale=Math.max(norm(ab),norm(ac),norm(sub(points[2],points[1])));
  if (!Number.isFinite(scale)) return issue('unreliable');
  if (!scale) return issue('collinear');
  // Scale the two rays first. This relative area check rejects both coincident
  // and nearly collinear triples without depending on the file's length unit.
  const area=cross(ab.map(n=>n/scale),ac.map(n=>n/scale)),size=norm(area);
  if (!(size>1e-10)) return issue('collinear');
  const normal=area.map(n=>n/size);
  const plane={points,shifts,normal};
  if (points.length===3) return plane;
  const ad=sub(points[3],a),height=dot(ad,normal);
  if (!Number.isFinite(height)) return issue('unreliable');
  const distance=Math.abs(height)<=64*Number.EPSILON*norm(ad) ? 0 : height;
  const foot=points[3].map((n,i)=>n-distance*normal[i]);
  return vector(foot) ? {...plane,distance,foot} : issue('unreliable');
}
