import {elementStyle} from './elements.mjs';
import {coordinateTransform, knownPeriodicAxes} from '../geometry-edit.mjs';
export {knownPeriodicAxes};

import {add,sub,isAngstrom,nearestImageSolver} from '../periodic-distance.mjs';
export {add,sub,norm,dot,cross,isAngstrom,nearestImageSolver,imagesWithinSolver} from '../periodic-distance.mjs';
import {drawFileBonds} from '../lammps-topology.mjs';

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

export function findBonds(frame, overrides = new Map(), mic = true, uniform = 0, mode = 'auto') {
  const atoms = frame?.atoms ?? [], bonds = [];
  if (atoms.length > ATOM_BOND_LIMIT) return {bonds, issue:'atom-limit'};
  if (mode!=='distance' && frame?.lammpsBondIssue) return {bonds,issue:'topology',file:true};
  if (mode!=='distance' && Array.isArray(frame?.lammpsBonds))
    return drawFileBonds(frame,mic ? knownPeriodicAxes(frame) : [],MAX_BONDS);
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
  return measurementGeometry(frame,marks,mic)?.points ?? null;
}

// Keep the actual lattice translations chosen by the solver, including the
// accumulated translation along a torsion. No Cartesian-to-cell rounding.
export function measurementGeometry(frame, marks, mic) {
  const points = marks.map(mark=>typeof mark==='number' ? frame.atoms[mark].position : imagePosition(frame,mark.index,mark.shift));
  const shifts = marks.map(mark=>mark.shift ? [...mark.shift] : [0,0,0]);
  if (!mic || points.length < 2) return {points,shifts};
  const solve = nearestImageSolver(frame.cell, knownPeriodicAxes(frame));
  const pivot = points.length === 3 ? 1 : 0, result = points.slice();
  function extend(from,to) {
    const image = solve(sub(points[to], points[from]));
    if (!image) return false;
    result[to] = add(result[from], image.delta);
    shifts[to] = shifts[to].map((n,axis)=>n+image.shift[axis]+shifts[from][axis]-(marks[from].shift?.[axis] ?? 0));
    return shifts[to].every(Number.isSafeInteger);
  }
  for (let k=pivot;k>0;k--) if (!extend(k,k-1)) return null;
  for (let k=pivot;k<points.length-1;k++) if (!extend(k,k+1)) return null;
  return {points:result,shifts};
}
