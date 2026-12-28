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

function searchGrid(atoms, axes, cell, maximum) {
  const origin = atoms[0].position;
  const transform = axes.some(Boolean) ? coordinateTransform(cell, origin) : null;
  const widths = transform ? transform.fractionalReach(maximum) : Array(3).fill(maximum);
  const bins = axes.map((periodic, i) => periodic ? Math.max(1, Math.min(1e7, Math.floor(1 / widths[i]))) : 0);
  // A periodic cell fits a dense integer key even though occupancy is sparse.
  // Preserve the string key for open axes and very large products.
  const keyOf = bins.every(Boolean) && Number.isSafeInteger(bins[0]*bins[1]*bins[2])
    ? (a,b,c)=>(a*bins[1]+b)*bins[2]+c
    : (a,b,c)=>a+','+b+','+c;
  const buckets = new Map();
  const indices = atoms.map((atom, i) => {
    const point = transform ? transform.toFractional(atom.position) : sub(atom.position, origin);
    const entry = point.map((n, axis) => bins[axis]
      ? Math.min(bins[axis] - 1, Math.floor((n - Math.floor(n)) * bins[axis])) : Math.floor(n / widths[axis]));
    if (entry.some(n => !Number.isSafeInteger(n))) throw new Error('Invalid bond search bin');
    const key = keyOf(entry[0],entry[1],entry[2]);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
    return entry;
  });
  // Deduplicate per axis before taking the Cartesian product. Keep the
  // former first-seen (-1, 0, +1) order even for one or two periodic bins.
  function neighbors(i,size) {
    if (!size) return [i-1,i,i+1];
    if (size===1) return [0];
    if (size===2) return [1-i,i];
    return [i===0?size-1:i-1,i,i+1===size?0:i+1];
  }
  function adjacent(entry) {
    const x=neighbors(entry[0],bins[0]), y=neighbors(entry[1],bins[1]), z=neighbors(entry[2],bins[2]);
    const found=[];
    for (const a of x) for (const b of y) for (const c of z) {
      const list=buckets.get(keyOf(a,b,c));
      if (list) found.push(list);
    }
    return found;
  }
  return {indices,buckets,adjacent};
}

export function* nearbyPairs(atoms, axes, cell, maximum) {
  if (!atoms.length) return;
  const {indices,adjacent}=searchGrid(atoms,axes,cell,maximum);
  for (const [i,entry] of indices.entries()) {
    for (const list of adjacent(entry)) for (const j of list) if (j > i) yield [i,j];
  }
}

// Hot paths consume candidates synchronously. Keep the exact same ordering
// without allocating and suspending a generator for every visited pair.
export function visitNearbyPairs(atoms, axes, cell, maximum, visit) {
  if (!atoms.length) return;
  const {indices,adjacent}=searchGrid(atoms,axes,cell,maximum);
  for (let i=0;i<indices.length;i++) {
    for (const list of adjacent(indices[i])) for (const j of list) if (j>i) visit(i,j);
  }
}

// Same candidates, unordered. Each occupied bucket pair occurs only once,
// even if the periodic grid has just one or two buckets along an axis.
export function* nearbyPairBlocks(atoms, axes, cell, maximum) {
  if (!atoms.length) return;
  const {indices,buckets,adjacent}=searchGrid(atoms,axes,cell,maximum);
  for (const left of buckets.values()) {
    for (const right of adjacent(indices[left[0]])) {
      if (right[0]>=left[0]) yield [left,right];
    }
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
