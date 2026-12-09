import {elementStyle} from './elements.mjs';
import {coordinateTransform, knownPeriodicAxes} from '../geometry-edit.mjs';
export {knownPeriodicAxes};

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
  function translated(delta, coords) {
    const shift = [0, 0, 0];
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const term = coords[i] * transform[i][j];
      if (!Number.isSafeInteger(term)) throw issue();
      shift[axes[j]] -= term;
      if (!Number.isSafeInteger(shift[axes[j]])) throw issue();
    }
    let image = delta;
    for (const axis of axes) if (shift[axis]) image = add(image, mul(cell[axis], shift[axis]));
    if (!finite3(image)) throw issue();
    return {delta:image, shift};
  }
  return (delta, cutoff, visit, spend) => {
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
    const local = translated(delta, seed).delta.map(n => n / scale);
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
        const image = translated(delta, seed.map((n, i) => n + coords[i]));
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

export const pairKey = (a, b) => [a, b].sort().join('–');
export const DEFAULT_BOND_FACTOR = 1.2;
export const ATOM_BOND_LIMIT = 100_000;
export const MAX_BONDS = 12_000;
const MAX_PAIR_CHECKS = 500_000;

export function pairCutoff(a, b, overrides, angstrom, uniform = 0) {
  const key = pairKey(a, b);
  if (overrides?.has(key)) return overrides.get(key);
  if (uniform > 0) return uniform;
  const r1 = elementStyle(a).covalent, r2 = elementStyle(b).covalent;
  return angstrom && r1 != null && r2 != null ? DEFAULT_BOND_FACTOR * (r1 + r2) : 0;
}

function* allPairs(count) {
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) yield [i, j];
}

export function* nearbyPairs(atoms, axes, cell, maximum) {
  if (!atoms.length) return;
  const origin = atoms[0].position;
  const transform = axes.some(Boolean) ? coordinateTransform(cell, origin) : null;
  const widths = transform ? transform.fractionalReach(maximum) : Array(3).fill(maximum);
  const bins = axes.map((periodic, i) => periodic ? Math.max(1, Math.min(1e7, Math.floor(1 / widths[i]))) : 0);
  const buckets = new Map();
  const indices = atoms.map((atom, i) => {
    const point = transform ? transform.toFractional(atom.position) : sub(atom.position, origin);
    const entry = point.map((n, axis) => bins[axis]
      ? Math.min(bins[axis] - 1, Math.floor((n - Math.floor(n)) * bins[axis])) : Math.floor(n / widths[axis]));
    if (entry.some(n => !Number.isSafeInteger(n))) throw new Error('Invalid bond search bin');
    const key = entry.join(',');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
    return entry;
  });
  for (const [i, entry] of indices.entries()) {
    const neighbors = new Set();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const key = [a,b,c].map((n, axis) => {
        const index = n + entry[axis], size = bins[axis];
        return size ? (index + size) % size : index;
      }).join(',');
      neighbors.add(key);
    }
    for (const key of neighbors) for (const j of buckets.get(key) ?? []) if (j > i) yield [i,j];
  }
}

export function findBonds(frame, overrides = new Map(), mic = true, uniform = 0) {
  const atoms = frame?.atoms ?? [], bonds = [];
  if (atoms.length > ATOM_BOND_LIMIT) return {bonds, issue:'atom-limit'};
  const angstrom = isAngstrom(frame);
  if (!angstrom && !overrides.size && !(uniform > 0)) return {bonds, issue:'units'};
  const axes = mic ? knownPeriodicAxes(frame) : [];
  const solve = nearestImageSolver(frame?.cell, axes);
  let radius = 0, unknown = false;
  if (angstrom && !(uniform > 0)) for (const atom of atoms) {
    const value = elementStyle(atom.element).covalent;
    if (value == null) unknown = true;
    else radius = Math.max(radius, value);
  }
  let maximum = Math.max(radius * 2 * DEFAULT_BOND_FACTOR, uniform, 0);
  for (const value of overrides.values()) maximum = Math.max(value, maximum);
  if (!maximum) return {bonds, issue:unknown ? 'elements' : null};
  const cutoffs = new Map();
  let issue = unknown && !overrides.size ? 'elements' : null, checked = 0;
  const pairs = atoms.length <= 600 ? allPairs(atoms.length) : nearbyPairs(atoms, axes, frame.cell, maximum * (1 + 1e-10));
  try { for (const [i, j] of pairs) {
    if (++checked > MAX_PAIR_CHECKS) return {bonds, issue:'candidate-limit'};
    const a = atoms[i], b = atoms[j], key = pairKey(a.element, b.element);
    if (!cutoffs.has(key)) cutoffs.set(key, pairCutoff(a.element, b.element, overrides, angstrom, uniform));
    const cutoff = cutoffs.get(key);
    if (!(cutoff > 0)) continue;
    const image = solve(sub(b.position, a.position));
    if (!image) { issue = 'mic'; continue; }
    if (image.length <= 0 || image.length > cutoff) continue;
    if (bonds.length >= MAX_BONDS) return {bonds, issue:'bond-limit'};
    bonds.push({i, j, cutoff, ...image});
  } } catch { return {bonds, issue:'grid'}; }
  return {bonds, issue};
}

// Angles use both rays about the middle point; torsion uses consecutive bonds.
// Rebuild a continuous chain for display; the source coordinates aren't edited.
export function imagePosition(frame,index,shift) {
  const point=frame.atoms[index].position;
  return shift?.some(Boolean) && frame.cell ? point.map((n,i)=>n+shift.reduce((sum,s,j)=>sum+s*frame.cell[j][i],0)) : point;
}

export function measurementPoints(frame, marks, mic) {
  const points = marks.map(mark=>typeof mark==='number' ? frame.atoms[mark].position : imagePosition(frame,mark.index,mark.shift));
  if (!mic || points.length < 2) return points;
  const solve = nearestImageSolver(frame.cell, knownPeriodicAxes(frame));
  const pivot = points.length === 3 ? 1 : 0, result = points.slice();
  for (let k = pivot; k > 0; k--) {
    const image = solve(sub(points[k - 1], points[k]));
    if (!image) return null;
    result[k - 1] = add(result[k], image.delta);
  }
  for (let k = pivot; k < points.length - 1; k++) {
    const image = solve(sub(points[k + 1], points[k]));
    if (!image) return null;
    result[k + 1] = add(result[k], image.delta);
  }
  return result;
}
