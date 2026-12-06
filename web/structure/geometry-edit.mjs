const MAX_ATOMS = 100_000;
const MAX_CONDITION = 1e10;
const AXES = [0, 1, 2];
const ZERO = [0, 0, 0];

function isVector(v) {
  return Array.isArray(v) && v.length === 3 && AXES.every(i => Number.isFinite(v[i]));
}
function requireVector(v, name) {
  if (!isVector(v)) throw new TypeError(`${name} must contain three finite numbers.`);
  return v;
}
function sameVector(a, b) {
  return AXES.every(i => a[i] === b[i]);
}
function cross(a, b) {
  return [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
}
function dot(a, b) {
  return a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
}

function prepareTransform(cell, origin) {
  if (!Array.isArray(cell) || cell.length !== 3 || !AXES.every(i => isVector(cell[i]))) {
    throw new TypeError('Invalid cell: expected three lattice vectors with finite components.');
  }
  const rows = cell.map(row => [...row]);
  const offset = [...requireVector(origin, 'Origin')];
  // Use a common scale so the determinant/condition check is independent of units.
  const scale = Math.max(...rows.flat().map(Math.abs));
  if (scale === 0) throw new RangeError('Singular cell.');
  const scaled = rows.map(row => row.map(value => value / scale));
  const [a, b, c] = scaled;
  const dual = [cross(b, c), cross(c, a), cross(a, b)];
  const det = dot(a, dual[0]);
  if (det === 0) throw new RangeError('Singular cell.');
  // Cartesian = (matrix of lattice vectors as columns) * fractional + origin.
  // The reciprocal lattice vectors are the rows of its inverse.
  const inverse = dual.map(row => row.map(value => value / det));
  const axisNorms = AXES.map(i => Math.abs(a[i]) + Math.abs(b[i]) + Math.abs(c[i]));
  const matrixNorm = Math.max(...axisNorms);
  const inverseNorm = Math.max(...inverse.map(row => Math.abs(row[0]) + Math.abs(row[1]) + Math.abs(row[2])));
  if (!(matrixNorm * inverseNorm <= MAX_CONDITION)) throw new RangeError('Ill-conditioned cell.');

  function faceTolerance(fractional, axis, unwrappedAxes) {
    // Estimate face noise in the primary image, including reciprocal-axis
    // sensitivity, the origin, and coordinates on the nonperiodic axes.
    // Do not scale this by the periodic image number: that could swallow real
    // offsets far away that would exceed the tolerance after the translation.
    let sensitivity = 0;
    for (const j of AXES) {
      const coefficient = Math.abs(inverse[axis][j]);
      if (!coefficient) continue;
      let magnitude = Math.abs(offset[j]) / scale + axisNorms[j];
      for (const i of unwrappedAxes) magnitude += Math.abs(scaled[i][j] * fractional[i]);
      sensitivity += coefficient * magnitude;
    }
    return Math.min(1e-5, 8 * Number.EPSILON * Math.max(1, sensitivity));
  }

  function translate(position, f) {
    const result = AXES.map(i => {
      const delta = rows[0][i]*f[0] + rows[1][i]*f[1] + rows[2][i]*f[2];
      // A very large local coordinate can overflow before cancellation with the origin.
      return Number.isFinite(delta) ? position[i] + delta
        : (position[i] / scale + scaled[0][i]*f[0] + scaled[1][i]*f[1] + scaled[2][i]*f[2]) * scale;
    });
    return requireVector(result, 'Calculated Cartesian position');
  }
  return {
    inverse, scale, scaled,
    faceTolerance,
    translate,
    toCartesian(fractional) {
      return translate(offset, requireVector(fractional, 'Fractional position'));
    },
    toFractional(position) {
      requireVector(position, 'Cartesian position');
      const relative = AXES.map(i => {
        const delta = position[i] - offset[i];
        return Number.isFinite(delta) ? delta / scale : position[i] / scale - offset[i] / scale;
      });
      return requireVector(inverse.map(row => dot(row, relative)), 'Calculated fractional position');
    },
  };
}

/** Convert points using row lattice vectors and a Cartesian origin. */
export function coordinateTransform(cell, origin = ZERO) {
  const {toFractional, toCartesian, inverse, scale} = prepareTransform(cell, origin);
  return {toFractional, toCartesian, fractionalReach(distance) {
    return inverse.map(row => Math.hypot(...row) * (distance / scale));
  }};
}

function planeSection(indices, level, normal, scaled, toCartesian) {
  const corners = Array.from({length:8}, (_, mask) => AXES.map(i => (mask >> i) & 1));
  const values = corners.map(point => dot(indices, point) - level);
  const points = corners.filter((_, i) => values[i] === 0);
  for (const [i, first] of corners.entries()) for (const axis of AXES) {
    const bit = 1 << axis;
    if (i & bit) continue;
    const a = values[i], b = values[i | bit];
    if (!(a < 0 && b > 0 || a > 0 && b < 0)) continue;
    const point = first.slice();
    point[axis] = a / (a - b);
    if (point[axis] > 0 && point[axis] < 1) points.push(point);
  }
  if (points.length > 2) {
    const axis = AXES.reduce((best, i) => Math.abs(normal[i]) < Math.abs(normal[best]) ? i : best, 0);
    const tangent = cross(normal, AXES.map(i => Number(i === axis)));
    const bitangent = cross(normal, tangent);
    const center = AXES.map(i => points.reduce((sum, point) => sum + point[i], 0) / points.length);
    const ordered = points.map(point => {
      const relative = point.map((n, i) => n - center[i]);
      const vector = AXES.map(i => relative[0]*scaled[0][i] + relative[1]*scaled[1][i] + relative[2]*scaled[2][i]);
      return {point, angle:Math.atan2(dot(bitangent, vector), dot(tangent, vector))};
    }).sort((a, b) => a.angle - b.angle);
    return ordered.map(({point}) => toCartesian(point));
  }
  return points.map(toCartesian);
}

/** Intersect h*u + k*v + l*w = level with the primary cell and select a signed-distance band. */
export function crystalLayer(frame, {indices, level, lower, upper}) {
  if (!isVector(indices) || !indices.every(Number.isSafeInteger) || !indices.some(Boolean)) {
    throw new RangeError('h、k、l 须为整数，且至少一个非零。');
  }
  if (!Number.isFinite(level)) throw new RangeError('请输入有限的晶面位置 t。');
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
    throw new RangeError('请输入有效的法向距离范围，下限不能大于上限。');
  }
  const origin = frame.origin ?? ZERO;
  let cell;
  try { cell = prepareTransform(frame.cell, origin); }
  catch { throw new RangeError('当前晶胞无法用于计算晶面。'); }
  const {inverse, scale, scaled, toCartesian} = cell;
  const reciprocal = AXES.map(i => indices[0]*inverse[0][i] + indices[1]*inverse[1][i] + indices[2]*inverse[2][i]);
  const length = Math.hypot(...reciprocal);
  const spacing = scale / length, offset = level * spacing;
  if (!(spacing > 0) || !Number.isFinite(offset)) throw new RangeError('指定晶面的法向距离超出可计算范围。');
  const normal = reciprocal.map(n => n / length);
  const polygon = planeSection(indices, level, normal, scaled, toCartesian);
  function contains(position) {
    const components = AXES.map(i => {
      const delta = position[i] - origin[i];
      return Number.isFinite(delta) ? normal[i] * delta : normal[i]*position[i] - normal[i]*origin[i];
    });
    let distance = components[0] + components[1] + components[2] - offset;
    const magnitude = Math.max(spacing, Math.abs(offset), ...components.map(Math.abs));
    if (!Number.isFinite(distance) && Number.isFinite(magnitude)) {
      distance = (components[0]/magnitude + components[1]/magnitude + components[2]/magnitude - offset/magnitude) * magnitude;
    }
    if (!Number.isFinite(distance)) return false;
    const roundoff = 16 * Number.EPSILON * magnitude;
    return (distance >= lower || lower - distance <= roundoff) && (distance <= upper || distance - upper <= roundoff);
  }
  const matching = new Set();
  for (const [i, atom] of frame.atoms.entries()) if (contains(atom.position)) matching.add(i);
  return {normal, spacing, offset, polygon, contains, matching};
}

function requireAtoms(frame) {
  const atoms = frame?.atoms;
  if (!Array.isArray(atoms)) throw new TypeError('Expected a frame with an atom array.');
  if (atoms.length > MAX_ATOMS) throw new RangeError('Geometry editing is limited to 100000 atoms.');
  for (let i = 0; i < atoms.length; i++) {
    if (!isVector(atoms[i]?.position)) throw new TypeError(`Atom ${i + 1} position must contain three finite numbers.`);
  }
  return atoms;
}

export function knownPeriodicAxes(frame) {
  return AXES.map(i => frame?.pbc?.[i] === true && (frame.pbcKnown?.[i] ?? !frame.lammps));
}

function hasImageHistory(frame) {
  return frame.coordinateKind==='image' || frame.atoms.some(atom=>atom.imageFlags || atom.unwrappedPosition);
}

function imageFlagsFor(atom,transform) {
  if (atom.imageFlags) return atom.imageFlags;
  if (!atom.unwrappedPosition) return ZERO;
  if (!transform) throw new Error('缺少原晶胞，无法恢复镜像标记。');
  const wrapped=transform.toFractional(atom.position), unwrapped=transform.toFractional(atom.unwrappedPosition);
  return unwrapped.map((value,i)=>{
    const difference=value-wrapped[i],flag=Math.round(difference);
    const tolerance=Math.min(.125,Math.max(1e-6,16*Number.EPSILON*Math.max(Math.abs(value),Math.abs(wrapped[i]))));
    if (!Number.isSafeInteger(flag) || Math.abs(difference-flag)>tolerance)
      throw new Error('无法从已有坐标恢复整数镜像标记，请重新打开源文件。');
    return flag===0 ? 0 : flag;
  });
}

function setImagePosition(atom,position,flags,transform) {
  if (flags.length!==3 || !flags.every(Number.isSafeInteger))
    throw new RangeError('镜像标记须为三个安全整数。');
  const unwrappedPosition=transform.translate(position,flags);
  return {...atom,position,imageFlags:[...flags],unwrappedPosition};
}

export function moveAtom(frame,atom,position) {
  requireVector(position,'Cartesian position');
  if (!frame.cell || sameVector(position,atom.position) || !(frame.coordinateKind==='image' || atom.imageFlags || atom.unwrappedPosition))
    return {...atom,position};
  const transform=prepareTransform(frame.cell,frame.origin ?? ZERO);
  return setImagePosition(atom,position,imageFlagsFor(atom,transform),transform);
}

/** Return the edited frame and the number of atoms whose Cartesian positions changed. */
export function transformCell(frame, {cell, origin, preserve}) {
  if (preserve !== 'cartesian' && preserve !== 'fractional') {
    throw new TypeError('Preserve must be either cartesian or fractional.');
  }
  const atoms = requireAtoms(frame);
  const oldOrigin = frame.origin ?? ZERO;
  const nextOrigin = origin === undefined ? oldOrigin : origin;
  const next=prepareTransform(cell,nextOrigin), trackImages=hasImageHistory(frame);
  const result={...frame,cell:cell.map(row=>[...row]),origin:[...nextOrigin]};
  if (preserve==='cartesian' && !trackImages) return {frame:result,moved:0};
  const old=preserve==='fractional' || frame.cell ? prepareTransform(frame.cell,oldOrigin) : undefined;
  if (old && sameVector(oldOrigin,nextOrigin) && AXES.every(i=>sameVector(frame.cell[i],cell[i])))
    return {frame:result,moved:0};
  let moved=0;
  const updated=atoms.map(atom=>{
    const position=preserve==='fractional' ? next.toCartesian(old.toFractional(atom.position)) : atom.position;
    const changed=!sameVector(position,atom.position);
    if (changed) moved++;
    if (trackImages) return setImagePosition(atom,position,imageFlagsFor(atom,old),next);
    return changed ? {...atom,position} : atom;
  });
  if (moved || trackImages) result.atoms=updated;
  if (trackImages) result.coordinateKind='image';
  return {frame:result, moved};
}

/** Wrap confirmed periodic axes while preserving the unwrapped coordinates when available. */
export function wrapPeriodic(frame) {
  const atoms = requireAtoms(frame);
  const periodic = knownPeriodicAxes(frame);
  const axes = AXES.filter(i => periodic[i]);
  if (!axes.length) return {frame, moved:0};
  return wrapAxes(frame,atoms,axes,prepareTransform(frame.cell,frame.origin ?? ZERO));
}

function wrapAxes(frame,atoms,axes,transform) {
  const {toFractional,faceTolerance,translate}=transform;
  const unwrappedAxes=AXES.filter(i=>!axes.includes(i));
  const trackImages=frame.coordinateKind==='unwrapped' || hasImageHistory(frame);
  let moved = 0;
  const updated = atoms.map(atom => {
    const f = toFractional(atom.position);
    const shift = [0, 0, 0];
    for (const i of axes) {
      const nearest = Math.round(f[i]);
      shift[i] = -(Math.abs(f[i] - nearest) <= faceTolerance(f, i, unwrappedAxes) ? nearest : Math.floor(f[i]));
    }
    // Apply only lattice translations so untouched fractional axes are not reprojected.
    const position=shift.some(Boolean) ? translate(atom.position,shift) : atom.position;
    const changed=!sameVector(position,atom.position);
    if (changed) moved++;
    if (trackImages) {
      const flags=imageFlagsFor(atom,transform).map((flag,i)=>flag-shift[i]);
      return setImagePosition(atom,position,flags,transform);
    }
    return changed ? {...atom,position} : atom;
  });
  return {frame:moved ? {...frame,atoms:updated,...(trackImages && {coordinateKind:'image'})} : frame,moved};
}

function latticeImages(minimum, maximum) {
  const shifts = [];
  for (let a = minimum[0]; a <= maximum[0]; a++) {
    for (let b = minimum[1]; b <= maximum[1]; b++) {
      for (let c = minimum[2]; c <= maximum[2]; c++) shifts.push([a, b, c]);
    }
  }
  return shifts;
}

/** Build an independent, diagonal supercell from the current frame. */
export function buildSupercell(frame, repeats) {
  const atoms = requireAtoms(frame);
  requireVector(repeats, '扩胞倍数');
  if (repeats.some(n => !Number.isSafeInteger(n) || n < 1)) throw new RangeError('扩胞倍数须为正整数。');
  const axes = AXES.filter(i => repeats[i] > 1);
  if (!axes.length) return {frame, wrapped:0};
  const periodic = knownPeriodicAxes(frame);
  if (axes.some(i => !periodic[i])) throw new RangeError('只可沿已确认的周期轴扩胞。');
  const copies = repeats.reduce((total, n) => total * n, 1);
  if (!atoms.length || copies > Math.floor(MAX_ATOMS / atoms.length)) throw new RangeError('超胞须包含 1 至 100,000 个原子。');
  const origin = frame.origin ?? ZERO;
  const transform = prepareTransform(frame.cell, origin);
  const cell = frame.cell.map((row, i) => row.map(value => value * repeats[i]));
  const expanded=prepareTransform(cell,origin);
  const {frame:wrapped,moved}=wrapAxes(frame,atoms,axes,transform);
  const trackImages=wrapped.coordinateKind==='unwrapped' || hasImageHistory(wrapped);
  const histories=trackImages ? wrapped.atoms.map(atom=>imageFlagsFor(atom,transform).map((flag,axis)=>{
    const size=repeats[axis],remainder=flag%size;
    const quotient=(flag-remainder)/size;
    return remainder<0 ? {offset:remainder+size,cell:quotient-1} : {offset:remainder,cell:quotient};
  })) : null;
  const ids = new Set(atoms.map(atom => String(atom.id)));
  let nextId = atoms.length + 1;
  const generated = [];
  for (const shift of latticeImages(ZERO, repeats.map(n => n - 1))) {
    const base = shift.every(n => n === 0);
    for (const [index,atom] of wrapped.atoms.entries()) {
      let id = atom.id;
      if (!base) {
        while (ids.has(String(nextId))) nextId++;
        id = nextId++;
      }
      let copy={...atom,id};
      if (histories) {
        // Move the original ID and each replica to its representative in the new cell.
        const offset=histories[index].map((image,i)=>image.offset+shift[i]);
        const flags=histories[index].map((image,i)=>image.cell+Math.floor(offset[i]/repeats[i]));
        const position=transform.translate(atom.position,offset.map((value,i)=>value%repeats[i]));
        copy=setImagePosition(copy,position,flags,expanded);
      } else copy.position=base ? [...atom.position] : transform.translate(atom.position,shift);
      if (Array.isArray(atom.movable)) copy.movable=[...atom.movable];
      generated.push(copy);
    }
  }
  return {frame:{...frame,cell,origin:[...origin],atoms:generated,...(trackImages && {coordinateKind:'image'})},wrapped:moved};
}

/** Return only translations for the viewport; the structure stays intact. */
export function periodicDisplayImages(frame, radius) {
  requireVector(radius, '镜像范围');
  if (radius.some(n => !Number.isInteger(n) || n < 0 || n > 2)) throw new RangeError('每侧可显示 0 至 2 个镜像晶胞。');
  const periodic = knownPeriodicAxes(frame);
  const bounds = radius.map((value, i) => periodic[i] ? value : 0);
  const extra = bounds.reduce((total, n) => total * (2*n + 1), 1) - 1;
  if (!extra) return [];
  const {translate} = prepareTransform(frame.cell, frame.origin ?? ZERO);
  return latticeImages(bounds.map(n => n === 0 ? 0 : -n), bounds).filter(shift => shift.some(Boolean))
    .map(shift => ({shift, delta:translate(ZERO, shift)}));
}

/** Use the same representative positions in every image while bounding the drawing work. */
export function mirrorAtomSample(atomCount, imageCount, visible, selected) {
  const eligible = visible?.size ?? atomCount;
  if (!imageCount || eligible * imageCount <= 24_000) return null;
  const capacity = Math.floor(24_000 / imageCount);
  const candidates = visible ? [...visible] : null;
  const indices = new Set(Array.from({length:capacity}, (_, i) => {
    const index = Math.floor((i + .5) * eligible / capacity);
    return candidates ? candidates[index] : index;
  }));
  if (selected >= 0 && (visible ? visible.has(selected) : selected < atomCount) && !indices.has(selected)) {
    indices.delete(indices.values().next().value);
    indices.add(selected);
  }
  return indices;
}
