import {add, sub, dot, cross, norm, knownPeriodicAxes, imagesWithinSolver} from './bonds.mjs';
import {tiltedCellExclusion} from '../geometry-edit.mjs';

const NEIGHBOR_LIMIT = 2000;
const SEARCH_LIMIT = 750_000;
export const POLYHEDRON_LIMIT = 40;
const TOLERANCE = 1e-8;

// For a diagonal periodic box, only 0 and ±1 can be the closest translation
// along an axis inside one cell. Reject only when both distances are safely
// outside the sphere. Keep all borderline cases for the exact image search.
function boxExclusion(cell, periodic, origin, cutoff) {
  if (!periodic.every(value => value === true)) return null;
  if (!periodic.every((_, i) => cell[i].every((v, j) => i === j || v === 0))) {
    return tiltedCellExclusion(cell, origin, cutoff);
  }
  const a = Math.abs(cell[0][0]), b = Math.abs(cell[1][1]), c = Math.abs(cell[2][2]);
  const scale = Math.max(a, b, c);
  const margin = cutoff + 64 * Number.EPSILON * scale;
  if (!(cutoff / scale > 0 && 2 * margin < Math.min(a, b, c))) return null;
  const xmax = a - margin, ymax = b - margin, zmax = c - margin;
  return point => {
    if (!Array.isArray(point) || point.length !== 3) return false;
    const x = Math.abs(point[0] - origin[0]), y = Math.abs(point[1] - origin[1]), z = Math.abs(point[2] - origin[2]);
    return x <= a && y <= b && z <= c &&
      ((x > margin && x < xmax) || (y > margin && y < ymax) || (z > margin && z < zmax));
  };
}

export function findNeighbors(frame, center, {minimum, maximum, element}) {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 0 || maximum <= 0 || minimum > maximum) {
    throw new RangeError('请输入有效的距离范围。下限需非负，上限需大于零，且上限不能小于下限。');
  }
  const position = frame?.atoms[center]?.position;
  if (!position) throw new RangeError('请先选择中心原子。');
  const periodic = knownPeriodicAxes(frame);
  const findImages = imagesWithinSolver(frame.cell, periodic);
  const outside = boxExclusion(frame.cell, periodic, position, maximum);
  let work = 0;
  const spend = () => {
    if (++work > SEARCH_LIMIT) throw new RangeError('周期搜索范围过大，请缩小距离上限或筛选邻居元素。');
  };
  const neighbors = [];
  function inspect(index, atom) {
    findImages(sub(atom.position, position), maximum, image => {
      if (image.length < minimum || (index === center && !image.shift.some(Boolean))) return;
      if (neighbors.length >= NEIGHBOR_LIMIT) {
        throw new RangeError(`邻居超过 ${NEIGHBOR_LIMIT} 个，请缩小距离范围或筛选邻居元素。`);
      }
      const point = add(position, image.delta);
      if (!point.every(Number.isFinite)) throw new RangeError('邻居坐标超出可计算范围。');
      neighbors.push({...image, index, element:atom.element, position:point});
    }, spend);
  }
  for (let index = 0; index < frame.atoms.length; index++) {
    const atom = frame.atoms[index];
    if (element && element !== atom.element) continue;
    if (outside && outside(atom.position)) continue;
    inspect(index, atom);
  }
  neighbors.sort((a, b) => a.length - b.length || a.index - b.index ||
    a.shift[0] - b.shift[0] || a.shift[1] - b.shift[1] || a.shift[2] - b.shift[2]);
  return neighbors;
}

function faceHull(indices, points, first, axis, normal) {
  const axisLength = norm(axis);
  const tangent = axis.map(n => n / axisLength);
  const bitangent = cross(normal, tangent);
  const projected = indices.map(index => {
    const vector = sub(points[index].point, first);
    return {index, x:dot(vector, tangent), y:dot(vector, bitangent)};
  }).sort((a, b) => a.x - b.x || a.y - b.y);
  const half = order => {
    const hull = [];
    for (const c of order) {
      while (hull.length >= 2) {
        const a = hull[hull.length - 2], b = hull[hull.length - 1];
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (area > TOLERANCE * Math.hypot(b.x - a.x, b.y - a.y)) break;
        hull.pop();
      }
      hull.push(c);
    }
    return hull.slice(0, -1);
  };
  return [...half(projected), ...half(projected.slice().reverse())].map(({index}) => points[index].neighbor);
}

// Construct the convex hull from its supporting planes. The small input limit
// keeps enumeration bounded and allows planar facets to share one boundary.
export function coordinationPolyhedron(neighbors) {
  const empty = issue => ({faces:[], edges:[], issue});
  if (neighbors.length > POLYHEDRON_LIMIT) return empty('limit');
  const scale = Math.max(0, ...neighbors.map(({length}) => length));
  if (!scale) return empty('insufficient');
  const points = [];
  for (const [neighbor, {delta}] of neighbors.entries()) {
    const point = delta.map(n => n / scale);
    if (!points.some(candidate => norm(sub(candidate.point, point)) <= TOLERANCE)) points.push({point, neighbor});
  }
  if (points.length < 4) return empty('insufficient');
  const faces = [], planes = new Set(), edges = new Map();
  for (let i = 0; i < points.length - 2; i++) {
    const first = points[i].point;
    for (let j = i + 1; j < points.length - 1; j++) {
      const axis = sub(points[j].point, first), axisLength = norm(axis);
      for (let k = j + 1; k < points.length; k++) {
        const normal = cross(axis, sub(points[k].point, first)), length = norm(normal);
        if (length <= TOLERANCE * axisLength) continue;
        const direction = normal.map(n => n / length);
        const boundary = [];
        let positive = false, negative = false;
        for (const [index, {point}] of points.entries()) {
          const side = dot(direction, sub(point, first));
          if (side > TOLERANCE) positive = true;
          else if (side < -TOLERANCE) negative = true;
          else boundary.push(index);
          if (positive && negative) break;
        }
        if (positive === negative) continue;
        const key = boundary.join(',');
        if (planes.has(key)) continue;
        planes.add(key);
        const face = faceHull(boundary, points, first, axis, direction);
        if (face.length < 3) continue;
        faces.push(face);
        for (const [index, a] of face.entries()) {
          const b = face[(index + 1) % face.length];
          edges.set(a < b ? `${a},${b}` : `${b},${a}`, [a, b]);
        }
      }
    }
  }
  return faces.length >= 4 ? {faces, edges:[...edges.values()]} : empty('coplanar');
}
