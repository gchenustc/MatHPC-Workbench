// Shared by display cutoffs, explicit bond connectivity and supercell tiling.
export const add = (a, b) => a.map((n, i) => n + b[i]);
export const sub = (a, b) => a.map((n, i) => n - b[i]);
export const dot = (a, b) => a.reduce((total, n, i) => total + n * b[i], 0);
export const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
export const norm = a => Math.hypot(...a);
const mul = (a, v) => a.map(n => n * v);
const unitAngstrom = u => /^(?:a|å|angstroms?)$/i.test(u ?? '');
export const isAngstrom = frame => unitAngstrom(frame?.units);
const finite3 = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const MAX_ENUMERATED = 2048;

// Coordination uses inclusive radii. Allow only a few relative ULPs for
// subtracting translated coordinates, taking norms and indexing RDF bins.
// Keep this local to coordination, not general bond/geometry tolerances.
export const coordinationLimit = radius => Math.min(Number.MAX_VALUE, radius * (1 + 8 * Number.EPSILON));

// Grid keys use coordinates relative to the first site. With a large
// common translation two decimal endpoints exactly one cutoff apart can
// straddle *two* bucket boundaries before the exact solver sees them.
// Pad the candidate search only. The measured radius never changes.
export function coordinationSearchRadius(radius,magnitude) {
  return Math.min(Number.MAX_VALUE,radius+Math.max(1e-10*radius,128*Number.EPSILON*magnitude));
}

// For example, 33.94465 * 1e14 lands exactly halfway between two integers.
// Math.round chooses the upper one; try the lower only if it round-trips.
function gridUnits(value,scale) {
  const scaled=value*scale, upper=Math.round(scaled);
  if (upper/scale===value) return upper;
  return upper-scaled===.5 && (upper-1)/scale===value ? upper-1 : NaN;
}

// A common offset can amplify input rounding beyond the distance's ULPs
// (132.8 - 130 is 2.8000000000000114). For cancellation-prone components,
// subtract on a decimal grid only if both coordinates round-trip unchanged.
// Leave higher-precision inputs alone; never widen the cutoff with the origin.
function coordinationComponent(a,b,d=a-b,cell,shift,axis) {
  let size=Math.max(Math.abs(a),Math.abs(b));
  if (shift) for (let j=0;j<3;j++) if (shift[j]) size=Math.max(size,Math.abs(cell[j][axis]*shift[j]));
  if (!d || Math.abs(d)*8>=size || size>=2**52) return d;
  let scale=1e15;
  while (size*scale>=2**52) scale/=10;
  let total=gridUnits(a,scale)-gridUnits(b,scale);
  if (!Number.isSafeInteger(total)) return d;
  if (shift) for (let j=0;j<3;j++) if (shift[j]) {
    const term=gridUnits(cell[j][axis],scale)*shift[j];
    if (!Number.isSafeInteger(term) || !Number.isSafeInteger(total+term)) return d;
    total+=term;
  }
  return total/scale;
}
export const coordinationDelta = (a,b) => [
  coordinationComponent(a[0],b[0]),coordinationComponent(a[1],b[1]),coordinationComponent(a[2],b[2])
];

// Wrapping may cancel large terms a second time: 0.2 - 32.8 + 34.
// Recompute the chosen image from the original inputs, not a rounded delta.
// Do not change the lattice search, general geometry or the physical cutoff.
function coordinationImage(image,shift,a,b,cell) {
  return image.map((d,i)=>coordinationComponent(a[i],b[i],d,cell,shift,i));
}

export function coordinationDistanceSolver(cell,pbc) {
  const nearest=nearestImageSolver(cell,pbc);
  return (a,b)=>{
    const result=nearest(coordinationDelta(a,b));
    if (!result || !result.shift.some(Boolean)) return result?.length;
    return norm(coordinationImage(result.delta,result.shift,a,b,cell));
  };
}

export function coordinationImagesWithinSolver(cell,pbc) {
  const enumerate=imagesWithinSolver(cell,pbc);
  return (a,b,cutoff,visit,spend)=>enumerate(coordinationDelta(a,b),cutoff,visit,spend,
    (image,shift)=>coordinationImage(image,shift,a,b,cell));
}

// Shared inclusive crossing rule for event and solvent-shell scans. The
// undecided band must survive even when the thresholds are very close.
export function insideDistanceBand(distance,inner,outer) {
  const margin=(outer-inner)/4;
  return distance-inner<=Math.min(margin,8*Number.EPSILON*inner) ? true :
    outer-distance<=Math.min(margin,8*Number.EPSILON*outer) ? false : undefined;
}

// Periodic vectors only: QR of the lattice (columns = cell rows). Reorthogonalize
// once in 3D so tilted/poorly conditioned cells don't reduce to component wrapping.
function qr(basis) {
  const m = basis.length, q = [], r = Array.from({length:m}, () => Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    let v = basis[j].slice();
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < j; i++) {
      const t = dot(q[i], v);
      r[i][j] += t; v = sub(v, mul(q[i], t));
    }
    const n = norm(v);
    if (!(n > 64 * Number.EPSILON * norm(basis[j]) && Number.isFinite(n))) return null;
    r[j][j] = n;
    q.push(v.map(x => x / n));
  }
  return {q, r};
}

// LLL size reduction of up to three periodic vectors, tracking the unimodular
// row combinations for the image shift in the original a/b/c basis.
function reduceBasis(basis) {
  const m = basis.length;
  const transform = basis.map((_, i) => basis.map((_, j) => Number(i === j)));
  let factor = qr(basis);
  if (!factor) return null;
  let k = 1;
  for (let iterations = 0; k < m && iterations < 128; iterations++) {
    for (let j = k - 1; j >= 0; j--) {
      const c = Math.round(factor.r[j][k] / factor.r[j][j]);
      if (!c) continue;
      const row = sub(transform[k], mul(transform[j], c));
      if (!row.every(Number.isSafeInteger)) return null;
      transform[k] = row;
      basis[k] = sub(basis[k], mul(basis[j], c));
      factor = qr(basis);
      if (!factor) return null;
    }
    const r = factor.r, mu = r[k - 1][k] / r[k - 1][k - 1];
    if (r[k][k] >= r[k - 1][k - 1] * Math.sqrt(Math.max(0, 0.75 - mu * mu))) k++;
    else {
      [basis[k], basis[k - 1]] = [basis[k - 1], basis[k]];
      [transform[k], transform[k - 1]] = [transform[k - 1], transform[k]];
      factor = qr(basis);
      if (!factor) return null;
      k = Math.max(1, k - 1);
    }
  }
  return k < m ? null : {...factor, transform};
}

function periodicBasis(cell, axes) {
  const periodic = axes.map(i => cell?.[i]);
  if (!periodic.every(finite3)) return null;
  const scale = Math.max(...periodic.map(norm));
  if (!(scale > 0 && Number.isFinite(scale))) return null;
  const reduced = reduceBasis(periodic.map(a => a.map(n => n / scale)));
  return reduced && {...reduced, scale};
}

// Returns the shortest displacement B + shift*cell - A, or null when a periodic
// lattice/input is not numerically usable. Finite displacements never silently
// fall back to a direct length in that case. Pass only confirmed periodic axes.
export function nearestImageSolver(cell, pbc) {
  const axes = [0, 1, 2].filter(i => pbc?.[i] === true);
  if (!axes.length) return delta => {
    const length = finite3(delta) ? norm(delta) : NaN;
    return Number.isFinite(length) ? {delta, shift:[0, 0, 0], length} : null;
  };
  const reduced = periodicBasis(cell, axes);
  if (!reduced) return () => null;
  const {q, r, transform, scale} = reduced, m = axes.length;
  return delta => {
    if (!finite3(delta)) return null;
    const d = delta.map(x => x / scale);
    const y = q.map(a => dot(a, d));
    const seed = Array(m).fill(0);
    const at = (k, coords) => {
      let rem = y[k];
      for (let j = k + 1; j < m; j++) rem -= r[k][j] * coords[j];
      return rem;
    };
    for (let k = m - 1; k >= 0; k--) seed[k] = Math.round(at(k, seed) / r[k][k]);
    if (!seed.every(Number.isSafeInteger)) return null;
    // Search offsets to the Babai seed, not the large absolute image indices.
    // Recursion enumerates the candidates within the best projected sphere.
    for (let i = 0; i < m; i++) y[i] = at(i, seed) - r[i][i] * seed[i];
    let bestSq = dot(y, y), best = Array(m).fill(0), count = 0, failed = !Number.isFinite(bestSq);
    const coords = best.slice();
    const search = (k, used) => {
      if (k < 0) { if (used < bestSq) { bestSq = used; best = coords.slice(); } return; }
      const rem = at(k, coords), center = rem / r[k][k];
      const rad = Math.sqrt(Math.max(0, bestSq - used) * (1 + 16 * Number.EPSILON)) / r[k][k];
      const near = Math.round(center);
      // Visit each side nearest-first; recompute bound after improvements.
      if (![near, Math.ceil(rad) + Math.abs(near)].every(Number.isSafeInteger)) { failed = true; return; }
      for (let i = 0; !failed; i++) {
        const low = near - i, high = near + i;
        let reached = false;
        for (const n of i ? [low, high] : [near]) {
          const error = rem - r[k][k] * n;
          const next = used + error * error;
          if (next <= bestSq * (1 + 16 * Number.EPSILON)) {
            reached = true;
            if (++count > MAX_ENUMERATED) { failed = true; return; }
            coords[k] = n;
            search(k - 1, next);
          }
        }
        if (!reached) break;
      }
    };
    if (!failed && bestSq) search(m - 1, 0);
    if (failed) return null;
    const shift = [0, 0, 0];
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) shift[axes[j]] -= (seed[i] + best[i]) * transform[i][j];
    if (!shift.every(Number.isSafeInteger)) return null;
    let result = delta.slice();
    for (const i of axes) if (shift[i]) result = add(result, mul(cell[i], shift[i]));
    const length = norm(result);
    return Number.isFinite(length) ? {delta:result, shift:shift.map(n => n || 0), length} : null;
  };
}

// Enumerate every image inside the cutoff, including ties. Spend is shared by
// the caller across atoms and can stop an exceptionally large search.
export function imagesWithinSolver(cell, pbc) {
  const axes = [0, 1, 2].filter(i => pbc?.[i] === true), m = axes.length;
  const issue = () => new RangeError('当前晶胞或坐标无法可靠计算周期邻居。');
  if (!m) return (delta, cutoff, visit) => {
    const length = norm(delta);
    if (!Number.isFinite(length)) throw issue();
    if (length <= cutoff) visit({delta, shift:[0, 0, 0], length});
  };
  const basis = periodicBasis(cell, axes);
  if (!basis) throw issue();
  const {q, r, transform, scale} = basis;
  function translated(delta, coords, refine) {
    const shift = [0, 0, 0];
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const term = coords[i] * transform[i][j];
      if (!Number.isSafeInteger(term)) throw issue();
      shift[axes[j]] -= term;
      if (!Number.isSafeInteger(shift[axes[j]])) throw issue();
    }
    let image = delta;
    for (const axis of axes) if (shift[axis]) image = add(image, mul(cell[axis], shift[axis]));
    if (refine && image !== delta) image = refine(image, shift);
    if (!finite3(image)) throw issue();
    return {delta:image, shift};
  }
  return (delta, cutoff, visit, spend, refine) => {
    if (!finite3(delta)) throw issue();
    const scaled = delta.map(n => n / scale);
    const projected = q.map(a => dot(a, scaled));
    const remainder = (y, k, coords) => {
      let rem = y[k];
      for (let j = k + 1; j < m; j++) rem -= r[k][j] * coords[j];
      return rem;
    };
    const seed = Array(m).fill(0);
    for (let k = m - 1; k >= 0; k--) seed[k] = Math.round(remainder(projected, k, seed) / r[k][k]);
    // Recenter in Cartesian coordinates before projecting to keep the search
    // small even when the input atom lies several cells outside the origin.
    const local = translated(delta, seed, refine).delta.map(n => n / scale);
    const y = q.map(a => dot(a, local));
    let perpendicular = 0;
    if (m < 3) perpendicular = norm(q.reduce((v, a, i) => sub(v, mul(a, y[i])), local));
    const radius = cutoff / scale;
    const padding = 64 * Number.EPSILON * (norm(local) + radius);
    const padded = radius + padding;
    if (!Number.isFinite(padded) || !(radius > 0)) throw issue();
    if (perpendicular > padded) return;
    const limit = Math.sqrt(padded - perpendicular) * Math.sqrt(padded + perpendicular);
    const coords = Array(m).fill(0);
    function search(k, used) {
      if (k < 0) {
        const image = translated(delta, seed.map((n, i) => n + coords[i]), refine);
        const length = norm(image.delta);
        if (length <= cutoff) visit({...image, length});
        return;
      }
      const rem = remainder(y, k, coords), center = rem / r[k][k];
      const rad = Math.sqrt(Math.max(0, limit - used)) * Math.sqrt(limit + used) / r[k][k];
      const slack = 8 * Number.EPSILON * (Math.abs(center) + rad + 1);
      const lo = Math.ceil(center - rad - slack), hi = Math.floor(center + rad + slack);
      if (![lo, hi].every(Number.isSafeInteger)) throw issue();
      for (let n = lo; n <= hi; n++) {
        spend();
        const next = Math.hypot(used, rem - r[k][k] * n);
        if (next > limit) continue;
        coords[k] = n;
        search(k - 1, next);
      }
    }
    search(m - 1, 0);
  };
}
