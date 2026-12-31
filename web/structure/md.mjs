// Text geometry I/O only. Box vectors are rows; positions are absolute Cartesian
// coordinates. No force-field reconstruction or unit assumptions for LAMMPS files.
import {decimalFormatter, vectorColumns} from './precision.mjs';
import {velocityScale,lammpsVelocityScale,velocityClockConflict,completeVelocities} from './potential-velocity.mjs';
import {createLammpsTimeline} from './lammps-timeline.mjs';
import {clockRecord,createNetworkIndex} from './trajectory-clock.mjs';
import {DUMP_COORDINATES, resolveDumpColumns} from './lammps-columns.mjs';
import {fileBondPlan,parseFileBonds,MAX_FILE_BONDS} from './lammps-topology.mjs';

const SYMBOLS = ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' ');
const ELEMENTS = new Set(SYMBOLS);
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const INTEGER = /^[+-]?\d+$/;
const DUMP_GEOMETRY = Object.values(DUMP_COORDINATES).flat().concat('id','type','typelabel','element','ix','iy','iz','mol','proc','procp1');
const MAX_ATOMS = 100_000;
const MAX_FRAMES = 100_000;
const MAX_TEXT = 64 * 1024 * 1024;
const words = (line) => line.match(/\S+/g) ?? [];
const linesOf = (text) => {
  if (typeof text !== 'string') throw new TypeError('Structure input must be text.');
  if (text.length > MAX_TEXT) throw new RangeError('Structure text exceeds the 64 Mi code-unit limit.');
  return text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
};
const error = (line, message) => new Error(`Line ${line + 1}: ${message}`);
class Incomplete extends Error {}

function dumpScalar(token) {
  if (!DECIMAL.test(token ?? '')) return NaN;
  const value = Number(token);
  // Only a Fortran exponent needs a replacement after the decimal grammar passes.
  return Number.isNaN(value) ? Number(token.replace(/[dD]/, 'e')) : value;
}
function real(token, line, field) {
  const value = dumpScalar(token);
  if (!Number.isFinite(value)) throw error(line, `Invalid ${field}: ${token ?? 'missing'}.`);
  return value;
}
function optionalDumpReal(token, line, field) {
  const value=dumpScalar(token);
  if (Number.isFinite(value)) return value;
  if (!Number.isNaN(value) || /^[+-]?(?:nan|inf(?:inity)?)$/i.test(token)) return undefined;
  throw error(line, `Invalid ${field}: ${token ?? 'missing'}.`);
}
function integer(token, line, field, min = 0) {
  const value = INTEGER.test(token ?? '') ? Number(token) : NaN;
  if (!Number.isSafeInteger(value) || value < min) throw error(line, `Invalid ${field}: ${token ?? 'missing'}.`);
  return value;
}
function atomCount(token, line) {
  const n = integer(token, line, 'atom count');
  if (n > MAX_ATOMS) throw error(line, `Atom count exceeds the ${MAX_ATOMS} atom per-frame limit.`);
  return n;
}
function atomId(token, line, field = 'atom ID') {
  if (!/^\+?\d+$/.test(token ?? '')) throw error(line, `Invalid ${field}: ${token ?? 'missing'}.`);
  const exact = token[0] === '+' || token[0] === '0' ? token.replace(/^\+?0+(?=\d)|^\+/, '') : token;
  const n = Number(exact);
  return Number.isSafeInteger(n) ? n : exact;
}
function typeValue(token, line) {
  return INTEGER.test(token) ? integer(token, line, 'atom type', 1) : token;
}
function finiteVector(tokens, size, line, name) {
  if (tokens.length !== size) throw error(line, `${name} requires ${size} numbers.`);
  return tokens.map((n) => real(n, line, name));
}
function logical(token, line, field) {
  if (/^(?:t|true|1)$/i.test(token ?? '')) return true;
  if (/^(?:f|false|0)$/i.test(token ?? '')) return false;
  throw error(line, `Invalid ${field} flag: ${token ?? 'missing'}.`);
}
function validateCell(cell, line, rightHanded = false) {
  // Normalize rows before computing the scalar triple product to avoid overflow.
  const normalized = cell.map((row) => {
    const scale = Math.max(...row.map(Math.abs));
    return row.map((n) => n / scale);
  });
  const [[a, b, c], [d, e, f], [g, h, i]] = normalized;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || det === 0 || (rightHanded && det < 0)) {
    throw error(line, rightHanded ? 'Invalid box: expected a nonsingular right-handed cell.' : 'Invalid lattice: expected a nonsingular cell.');
  }
  return cell;
}
function skipBlank(lines, i) {
  while (i < lines.length && !lines[i].trim()) i++;
  return i;
}
function unitInfo(sourceUnits, lammps) {
  const value = sourceUnits?.toLowerCase();
  const angstrom = value ? /^(?:angstroms?|\u00e5ngstr\u00f6ms?|\u00e5)$/.test(value) || (lammps && /^(?:real|metal)$/.test(value)) : !lammps;
  const units = angstrom ? 'angstrom' : 'native';
  const warning = angstrom ? null : sourceUnits
    ? `Coordinates remain in declared native units (${sourceUnits}), not established angstroms; angstrom-based export is disabled.`
    : 'LAMMPS length units are not specified; coordinates remain in native units and angstrom-based export is disabled.';
  return { units, ...(sourceUnits && { sourceUnits: value }), warning };
}
function geometry({ cell = null, origin = [0, 0, 0], pbc = [false, false, false], pbcKnown, lammps, step, time, title, unit, warnings, losses,
    atomStyle,forceUnit,momentUnit }) {
  const { warning, ...units } = unit;
  return { cell, origin, pbc, ...(lammps && { lammps: true, pbcKnown: pbcKnown ?? [false, false, false] }),
    ...(step !== undefined && { step }), ...(title && { title }),...(atomStyle && {atomStyle}),...(forceUnit && {forceUnit}),
    ...(time !== undefined && {time}), ...(momentUnit && {momentUnit}), ...units,
    warnings: [...new Set([...(warning ? [warning] : []), ...warnings])], ...(losses.length && { losses }) };
}
function parser(format, title, frames, warnings, totalFrameCount) {
  const count = frames.length;
  const units = frames.every((f) => f.meta.units === 'angstrom') ? 'angstrom' : 'native';
  const sourceUnits = frames[0].meta.sourceUnits;
  return {
    format, title, count, trajectory: totalFrameCount > 1, units,
    ...(sourceUnits && frames.every((f) => f.meta.sourceUnits === sourceUnits) && { sourceUnits }),
    ...(frames.every((f) => f.meta.lammps) && { lammps: true }),
    ...(frames[0].explicitIds !== undefined && { explicitIds: frames.every((f) => f.explicitIds) }),
    ...(count === 1 && frames[0].meta.step !== undefined && { step: frames[0].meta.step }),
    ...(count === 1 && frames[0].meta.time !== undefined && { time: frames[0].meta.time }),
    ...(count === 1 && frames[0].meta.title !== undefined && { frameTitle: frames[0].meta.title }),
    warnings: [...new Set([...frames.flatMap((f) => f.meta.warnings), ...warnings])],
    stepAt(index) { return frames[index]?.meta.step; },
    clockAt(index) {
      if (Number.isInteger(index) && frames[index]) return clockRecord(frames[index].meta);
    },
    getFrame(index, {dumpFields} = {}) {
      if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError(`Frame index must be between 0 and ${count - 1}.`);
      const { meta, readAtoms, explicitIds, coordinateKind, lammpsProperties } = frames[index];
      const atoms=readAtoms(false,dumpFields);
      const unreadVelocity=lammpsProperties?.some(name=>/^v[xyz]$/.test(name))&&atoms.some(a=>!a.velocity);
      return { ...meta, atoms, ...(unreadVelocity&&{unreadVelocity:true}), cell: meta.cell?.map((v) => [...v]) ?? null, origin: [...meta.origin],
        ...(lammpsProperties && {lammpsProperties:[...lammpsProperties]}),
        ...(explicitIds !== undefined && {explicitIds}), ...(coordinateKind && {coordinateKind}),
        pbc: [...meta.pbc], ...(meta.pbcKnown && { pbcKnown: [...meta.pbcKnown] }),
        warnings: [...meta.warnings], ...(meta.losses && { losses: [...meta.losses] }) };
    },
  };
}
function readRows(lines, start, count, read, { sort = false } = {}) {
  return (validateOnly = false, options) => {
    const atoms = [];
    const ids = new Set();
    for (let row = 0; row < count; row++) {
      const i = start + row;
      const atom = read(lines[i], i, row, options, validateOnly);
      if (ids.has(atom.id)) throw error(i, `Duplicate atom ID ${atom.id}.`);
      ids.add(atom.id);
      if (!validateOnly) atoms.push(atom);
    }
    if (sort && !validateOnly) atoms.sort((a, b) => {
      if (typeof a.id === 'number' && typeof b.id === 'number') return a.id - b.id;
      const x = String(a.id), y = String(b.id);
      return x.length - y.length || (x < y ? -1 : x !== y ? 1 : 0);
    });
    return atoms;
  };
}
function scanFrames(lines, read, label, singleRead) {
  const frames = [], warnings = [];
  let i = skipBlank(lines, 0);
  if (i === lines.length) throw new Error(`Empty ${label} input.`);
  while (i < lines.length) {
    try {
      const { frame, end } = read(i);
      if (singleRead && !frames.length) {
        // The byte reader needs this frame immediately. Validate and collect its
        // atoms together, without retaining an atom cache on an indexed source.
        const atoms = frame.readAtoms(false, singleRead.dumpFields);
        frame.readAtoms = () => atoms;
      } else frame.readAtoms(true);
      if (frames.length >= MAX_FRAMES) throw new RangeError('Structure exceeds the 100000 frame limit.');
      frames.push(frame);
      i = skipBlank(lines, end);
    } catch (e) {
      if (!(e instanceof Incomplete)) throw e;
      const message = `Incomplete trailing ${label} frame at line ${i + 1}: ${e.message}`;
      if (!frames.length) throw new Error(message);
      warnings.push(`${message} Only complete frames are available.`);
      break;
    }
  }
  return { frames, warnings, total: frames.length + Number(warnings.length > 0) };
}
const lastUnterminated = (lines, i) => i === lines.length - 1;
function rowWidth(fields, expected, lines, i, description) {
  if (fields.length === expected) return;
  if (fields.length < expected && lastUnterminated(lines, i)) throw new Incomplete(`partial ${description} row`);
  throw error(i, `${description} row has ${fields.length} columns; expected ${expected}.`);
}
function ensureRows(start, count, last, description) {
  if (count > last - start + 1) throw new Incomplete(`expected ${count} ${description} rows`);
}
export function normalizeElementSymbol(text) {
  if (typeof text !== 'string' || !/^[A-Za-z]{1,2}$/.test(text.trim())) return null;
  const value = text.trim();
  const normalized = value[0].toUpperCase() + value.slice(1).toLowerCase();
  return ELEMENTS.has(normalized) ? normalized : null;
}
const symbol = (text) => normalizeElementSymbol(text) ?? 'X';
function unquote(text, line) {
  if (!text.includes('\\')) return text;
  // The extxyz escape syntax permits an escaped literal, plus \n, \r, \t.
  if (/(?:^|[^\\])(?:\\\\)*\\$/.test(text)) throw error(line, 'Dangling ExtXYZ escape.');
  return text.replace(/\\(.)/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c);
}
const extendedXyz = attrs => attrs.has('properties') || attrs.has('lattice') || attrs.has('origin') || attrs.has('pbc');
// Only a quote/bracket immediately after an assignment opens a quoted
// value. A free apostrophe in a name must not hide a later unit declaration.
function xyzValue(line, pattern, key, i, commaSeparated = false) {
  const start = pattern.lastIndex;
  const close = ({ '"': '"', "'": "'", '[': ']', '{': '}' })[line[start]];
  if (close) {
    let stop = start + 1;
    for (; stop < line.length && line[stop] !== close; stop++) if (line[stop] === '\\') stop++;
    // A decoded free-text title may contain an unmatched bracket. The
    // actual ExtXYZ header still goes through strict delimiter checks.
    if (stop >= line.length && commaSeparated) return '';
    if (stop >= line.length) throw error(i, 'Unclosed ExtXYZ value for '+key+'.');
    pattern.lastIndex = stop + 1;
    return unquote(line.slice(start + 1, stop), i);
  }
  const delimiters = commaSeparated ? /[\s,]/ : /\s/;
  let stop = start;
  while (stop < line.length && !delimiters.test(line[stop])) stop++;
  pattern.lastIndex = stop;
  return line.slice(start, stop);
}

// Inspect every declaration, including repeats, without treating fields inside
// quoted comments as metadata. Plain CP2K XYZ also uses commas as separators.
function* xyzDeclarations(header, accepts, i = 0) {
  // Only unit declarations use a colon. In "Velocity: unit=...", the
  // first word is prose. Skip other assignments only for delimited values.
  const pattern = /(?:^|[\s,])(velocity\s+units?|[A-Za-z_][\w.-]*)\s*([:=])/ig;
  for (let m; (m = pattern.exec(header));) {
    const key = m[1].toLowerCase();
    const relevant = accepts(key,m[2]);
    if (!relevant && m[2] !== '=') continue;
    let start = pattern.lastIndex;
    while (start < header.length && /\s/.test(header[start])) start++;
    if (!relevant && !/["'{\[]/.test(header[start])) continue;
    pattern.lastIndex = start;
    const value = xyzValue(header, pattern, key, i, true);
    if (relevant) yield [key,value];
  }
}
const isXyzClock = (key,sep) => sep==='=' && /^(?:i|step|timestep|time|time_fs)$/.test(key);
// Keep the complete token for companion validation. A malformed clock
// must not become an integer by dropping its fractional part or suffix.
const lammpsXyzStep = title => /^\s*Atoms\.\s+Timestep:\s*([^\s,]*)/i.exec(title)?.[1];
export function* xyzClockFields(header) {
  const native=lammpsXyzStep(header);
  if (native!==undefined) yield ['lammps',native];
  yield* xyzDeclarations(header,isXyzClock);
}

// Coordinates in ExtXYZ may have a separate length unit. In plain companion
// XYZ, the three columns are velocities so the bare unit is relevant too.
export function xyzVelocityUnitsDisagree(header, unit, columns, i = 0) {
  const factor = velocityScale(unit);
  const accepts = key => /^velocity(?:_|\s+)?units?$/.test(key) || !columns && /^units?$/.test(key);
  for (const [,value] of xyzDeclarations(header,accepts,i)) {
    if (velocityScale(value) !== factor) return true;
  }
  return false;
}
function xyzHeader(line, i, strict = false) {
  const attrs = new Map();
  let duplicateTime = false;
  const pattern = /(?:^|\s)([A-Za-z_][\w.-]*)\s*=\s*/g;
  for (let m; (m = pattern.exec(line));) {
    const key = m[1].toLowerCase();
    if (strict && attrs.has(key)) throw error(i, 'Duplicate ExtXYZ metadata key.');
    if (key==='time_fs' && attrs.has(key)) duplicateTime=true;
    const value=xyzValue(line,pattern,m[1],i);
    if ((key==='properties'||key==='title') && attrs.has(key) && attrs.get(key)!==value)
      throw error(i,'Conflicting ExtXYZ '+(key==='title'?'Title':'Properties')+' declarations.');
    if (key==='step' || key==='timestep') {
      const prior=attrs.get('step') ?? attrs.get('timestep');
      if (prior!==undefined && integer(prior,i,'timestep',Number.MIN_SAFE_INTEGER)!==integer(value,i,'timestep',Number.MIN_SAFE_INTEGER))
        throw Object.assign(error(i,'Conflicting ExtXYZ step declarations.'),{code:'EXTXYZ_STEP_CONFLICT'});
    }
    attrs.set(key,value);
  }
  if (duplicateTime && extendedXyz(attrs)) throw error(i,'Duplicate ExtXYZ time_fs.');
  return attrs;
}
function xyzProperties(schema, i) {
  const definitions = schema.split(':');
  if (definitions.length % 3 !== 0) throw error(i, 'Properties must contain name:type:width triplets.');
  const props = new Map();
  let width = 0;
  for (let j = 0; j < definitions.length; j += 3) {
    const name = definitions[j].toLowerCase();
    const kind = definitions[j + 1];
    const size = integer(definitions[j + 2], i, 'property width', 1);
    if (!name || props.has(name) || !/^[SRIL]$/.test(kind)) throw error(i, `Invalid or repeated ExtXYZ property ${name}.`);
    props.set(name, { name, kind, size, start: width });
    width += size;
    if (!Number.isSafeInteger(width)) throw error(i, 'Properties column count is too large.');
  }
  function property(names, kinds, sizes) {
    const prop = names.map((name) => props.get(name)).find(Boolean);
    if (prop && (!kinds.includes(prop.kind) || !sizes.includes(prop.size))) throw error(i, `Invalid schema for ExtXYZ property ${prop.name}.`);
    return prop;
  }
  const species = property(['species', 'element'], 'S', [1]);
  const z = property(['z'], 'I', [1]);
  const pos = property(['pos', 'positions'], 'RI', [3]);
  const id = property(['id', 'atom_id'], 'I', [1]);
  const movable = property(['move_mask', 'movable'], 'LI', [1, 3]);
  const type = property(['type'], 'SI', [1]);
  const label = property(['label'], 'S', [1]);
  const mass=property(['mass','masses'],'RI',[1]);
  const force=property(['forces','force'],'RI',[3]);
  const velocity=props.get('velocity');
  const moment=property(['magmom','magmoms','magnetic_moment','magnetic_moments'],'RI',[1,3]);
  if (!pos || !(species || z)) throw error(i, 'ExtXYZ Properties must declare species (or Z) and a three-column pos field.');
  const used=new Set([species,z,pos,id,movable,type,label,mass,force,moment]);
  return {species,z,pos,id,movable,type,label,mass,force,moment,velocity,width,unused:[...props.values()].filter(p => !used.has(p)).map(p => p.name)};
}
function xyzTokens(line, i) {
  if (!line.includes('"') && !line.includes("'")) return words(line);
  const tokens = [];
  const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s"']+)(?=\s|$)/gy;
  let pos = 0;
  while (pos < line.length) {
    if (/\s/.test(line[pos])) { pos++; continue; }
    re.lastIndex = pos;
    const m = re.exec(line);
    if (!m || (re.lastIndex < line.length && !/\s/.test(line[re.lastIndex]))) throw error(i, 'Invalid quoted ExtXYZ atom field.');
    tokens.push(m[3] ?? unquote(m[1] ?? m[2], i));
    pos = re.lastIndex;
  }
  return tokens;
}

export function parseXyz(text, options) {
  return xyzParser(linesOf(text), options);
}
function xyzParser(lines, options, singleRead) {
  let last = lines.length - 1;
  while (last >= 0 && !lines[last].trim()) last--;
  const scan = scanFrames(lines, (i) => {
    const n = atomCount(lines[i].trim(), i);
    const h = i + 1, start = i + 2;
    // A terminal newline after the count does not itself supply a comment line.
    if (h >= lines.length || (h === lines.length - 1 && lines[h] === '')) throw new Incomplete('missing comment line');
    ensureRows(start, n, last, 'atom');
    const title = lines[h].trim();
    const attrs = xyzHeader(title, h, options?.strictMetadata);
    const extended = extendedXyz(attrs);
    options?.onHeader?.(new Map(attrs),extended,title);
    const origin = attrs.has('origin') ? finiteVector(words(attrs.get('origin')), 3, h, 'Origin') : undefined;
    let cell = null;
    if (attrs.has('lattice')) {
      const v = finiteVector(words(attrs.get('lattice')), 9, h, 'Lattice');
      cell = validateCell([v.slice(0, 3), v.slice(3, 6), v.slice(6)], h);
    }
    const warnings = [], losses = [];
    const lammps = /^Atoms\.\s+Timestep:/i.test(title) || /^LAMMPS\b/i.test(attrs.get('creator') ?? '');
    let pbc;
    if (attrs.has('pbc')) {
      const v = words(attrs.get('pbc'));
      if (v.length !== 3) throw error(h, 'pbc requires three logical values.');
      pbc = v.map((value) => logical(value, h, 'pbc'));
      if (pbc.some(Boolean) && !cell) throw error(h, 'Periodic ExtXYZ requires a Lattice.');
    } else if (cell && !lammps) {
      pbc = [true, true, true];
      warnings.push('ExtXYZ pbc is absent; a supplied Lattice defaults to periodic on all axes.');
    } else if (lammps) warnings.push('LAMMPS XYZ has no boundary flags; periodicity is unknown and not assumed.');
    const sourceUnits = attrs.get('units') || attrs.get('length_units');
    const unit = unitInfo(sourceUnits, lammps);
    const cp2kStep=/^i\s*=\s*(\d+)\s*,\s*(?:time\s*=\s*[^,]+,\s*)?E\s*=/i.exec(title.trim())?.[1];
    const nativeStep = lammpsXyzStep(title);
    const stepText = attrs.get('step') ?? attrs.get('timestep') ?? (/^[+-]?\d+$/.test(nativeStep) ? nativeStep : cp2kStep);
    const step = stepText === undefined ? undefined : integer(stepText, h, 'timestep', Number.MIN_SAFE_INTEGER);
    const props = attrs.has('properties') ? xyzProperties(attrs.get('properties'), h) : null;
    // time_fs is a frame timestamp. It is independent of optional velocity columns.
    const velocityUnit=attrs.get('velocity_units');
    const velocityUnitConflict=props?.velocity && Number.isFinite(velocityScale(velocityUnit)) &&
      (xyzVelocityUnitsDisagree(title,velocityUnit,true,h) ||
       attrs.has('title') && xyzVelocityUnitsDisagree(attrs.get('title'),velocityUnit,true,h));
    const readVelocity=!velocityUnitConflict&&props?.velocity?.size===3&&props.velocity.kind==='R'&&/^Angstrom\/(fs|ps)$/i.test(velocityUnit);
    if(readVelocity)props.unused=props.unused.filter(k=>k!==props.velocity.name);
    const timeFs=extended&&attrs.has('time_fs')?real(attrs.get('time_fs'),h,'time_fs'):undefined;
    if (props?.unused.length) losses.push(`ExtXYZ properties not modeled: ${props.unused.join(', ')}.`);
    if (extended && !props) warnings.push('ExtXYZ Properties is absent; atom rows are read as species x y z.');
    const omitted = [...attrs.keys()].filter((key) => !['properties', 'lattice', 'origin', 'pbc', 'units', 'length_units', 'step','timestep','title','force_units','moment_units',
      'time_fs',...(readVelocity?['velocity_units']:[])].includes(key));
    if (extended && omitted.length) losses.push(`ExtXYZ metadata not modeled: ${omitted.join(', ')}.`);
    if (n && !props && words(lines[start]).length > 4) losses.push('Plain XYZ columns after species x y z are not modeled.');
    const readAtoms = readRows(lines, start, n, (line, j, row) => {
      const f = props ? xyzTokens(line, j) : words(line);
      if (props) rowWidth(f, props.width, lines, j, 'ExtXYZ atom');
      else if (f.length < 4) rowWidth(f, 4, lines, j, 'XYZ atom');
      const z = props?.z ? integer(f[props.z.start], j, 'atomic number', 0) : null;
      if (z !== null && z > SYMBOLS.length) throw error(j, `Unknown atomic number ${z}.`);
      const raw = props ? (props.species ? f[props.species.start] : null) : f[0];
      const kind=raw&&options?.kinds?.get(raw.toUpperCase());
      const element = raw ? kind??symbol(raw) : (SYMBOLS[z - 1] ?? 'X');
      if (raw && z !== null && element !== (SYMBOLS[z - 1] ?? 'X')) throw error(j, 'ExtXYZ species and atomic number disagree.');
      const start = props?.pos.start ?? 1;
      const atom = { id: props?.id ? atomId(f[props.id.start], j) : row + 1, element,
        position: finiteVector(f.slice(start, start + 3), 3, j, 'Cartesian position') };
      if (raw && (element === 'X' || kind) && raw !== element) atom.label = raw;
      if (props?.type) atom.type = props.type.kind === 'I' ? integer(f[props.type.start], j, 'atom type', Number.MIN_SAFE_INTEGER) : f[props.type.start];
      // Plain LAMMPS XYZ uses its first column for type IDs (or supplied names).
      // Keep an unresolved first-column token as a type key, not a chemical element.
      else if (lammps && !props && raw && element === 'X') atom.type = raw;
      if (props?.label) atom.label = f[props.label.start];
      if (props?.mass) atom.mass=real(f[props.mass.start],j,'mass');
      if (props?.force) atom.force=finiteVector(f.slice(props.force.start,props.force.start+3),3,j,'force');
      if (readVelocity) atom.velocity=finiteVector(f.slice(props.velocity.start,props.velocity.start+3),3,j,'velocity');
      if (props?.moment) {
        const {start,size}=props.moment;
        atom.moment=size===1 ? real(f[start],j,'magnetic moment') : finiteVector(f.slice(start,start+3),3,j,'magnetic moment');
      }
      if (props?.movable) {
        const { start, size } = props.movable;
        const mask = f.slice(start, start + size).map((x) => logical(x, j, 'move_mask'));
        atom.movable = size === 1 ? Array(3).fill(mask[0]) : mask;
      }
      return atom;
    });
    const pbcKnown = Array(3).fill(attrs.has('pbc'));
    const meta=geometry({ title: attrs.get('title') ?? title, cell, origin, pbc, pbcKnown, lammps, step, unit,warnings,losses,forceUnit:attrs.get('force_units'),momentUnit:attrs.get('moment_units')});
    if(readVelocity)meta.velocityUnit=velocityUnit.toLowerCase();
    if(velocityUnitConflict && props?.velocity)meta.velocityUnitSource='conflict';
    if(props?.unused.some(name=>/^(?:vel|velo|velocity|velocities)$/i.test(name)))
      meta.unreadVelocity=true;
    if(timeFs!==undefined)meta.timeFs=timeFs;
    return {frame:{readAtoms,extended,explicitIds:Boolean(props?.id),meta},end:start+n};
  }, 'XYZ', singleRead);
  if (options?.strictMetadata && scan.warnings.length) throw Error(scan.warnings[0]);
  const ext = scan.frames.some((f) => f.extended);
  if (scan.total > 1) {
    for (const frame of scan.frames) {
      if (!frame.explicitIds) frame.meta.warnings.push('XYZ has no explicit atom IDs; generated row IDs do not establish identity across frames.');
    }
  }
  const source=parser(ext ? 'extxyz' : 'xyz', scan.frames[0].meta.title ?? (ext ? 'Extended XYZ' : 'XYZ'), scan.frames, scan.warnings, scan.total);
  function addHeaders(index){
    for(const frame of scan.frames) index.append(frame.meta,frame.explicitIds);
  }
  if(options?.networkIndex)addHeaders(options.networkIndex);
  else if(!singleRead){
    let snapshot;
    source.getNetworkSegments=()=>{
      if(!snapshot){
        const index=createNetworkIndex();
        addHeaders(index);
        snapshot=index.snapshot();
      }
      return snapshot();
    };
  }
  return source;
}

function boxFromBounds(lo, hi, tilt, i) {
  const [x, y, z] = hi.map((n, axis) => n - lo[axis]);
  if (![x, y, z].every((n) => n > 0 && Number.isFinite(n))) throw error(i, 'LAMMPS box bounds must give positive finite lengths.');
  const [xy, xz, yz] = tilt;
  return { origin: lo, cell: [[x, 0, 0], [xy, y, 0], [xz, yz, z]] };
}
function readDumpBox(tokens, rows, i, warnings) {
  const style = tokens.slice(0, 3).join(' ');
  const restricted = style === 'xy xz yz';
  const general = tokens.slice(0, 2).join(' ') === 'abc origin';
  const flags = tokens.slice(restricted ? 3 : general ? 2 : 0);
  if (flags.length && (flags.length !== 3 || !flags.every((f) => /^(?:pp|[fsm]{2})$/.test(f)))) {
    throw error(i, 'Invalid LAMMPS BOX BOUNDS flags.');
  }
  if (!flags.length) warnings.push('LAMMPS dump has no boundary flags; periodicity is unknown and not assumed.');
  const pbc = flags.length ? flags.map((f) => f === 'pp') : [false, false, false];
  const pbcKnown = Array(3).fill(flags.length > 0);
  const v = rows.map((line, j) => finiteVector(words(line), general ? 4 : restricted ? 3 : 2, i + j + 1, 'BOX BOUNDS'));
  if (general) return { cell: validateCell(v.map((row) => row.slice(0, 3)), i, true), origin: v.map((row) => row[3]), pbc, pbcKnown };
  const lo = v.map((row) => row[0]), hi = v.map((row) => row[1]);
  const tilt = restricted ? v.map((row) => row[2]) : [0, 0, 0];
  if (restricted) {
    // Dump limits enclose the tilted box, unlike xlo/xhi in a LAMMPS data header.
    const [xy, xz, yz] = tilt;
    lo[0] -= Math.min(0, xy, xz, xy + xz); hi[0] -= Math.max(0, xy, xz, xy + xz);
    lo[1] -= Math.min(0, yz); hi[1] -= Math.max(0, yz);
  }
  return { ...boxFromBounds(lo, hi, tilt, i), pbc, pbcKnown };
}
function items(line) {
  return /^ITEM:\s*(.*)$/.exec(line.trim())?.[1] ?? null;
}
function dumpParser(lines, mappings, singleRead) {
  let last = lines.length - 1;
  while (last >= 0 && !lines[last].trim()) last--;
  let sourceUnits;
  const scan = scanFrames(lines, (start) => {
    let i = start;
    const next = (expect) => {
      if (i > last) throw new Incomplete(`missing ${expect}`);
      const line = lines[i++].trim();
      if (!line) throw error(i - 1, `Expected ${expect}.`);
      return line;
    };
    const requireItem = (key, withTail = false) => {
      const line = next(`ITEM: ${key}`);
      const value = items(line);
      if (value === key || (withTail && value?.startsWith(`${key} `))) return value.slice(key.length).trim();
      if (lastUnterminated(lines, i - 1) && `ITEM: ${key}`.startsWith(line)) throw new Incomplete(`partial ITEM: ${key}`);
      throw error(i - 1, `Expected ITEM: ${key}.`);
    };
    const warnings = [], losses = [];
    let time, ownUnits=false;
    while (i <= last) {
      const key = items(lines[i]);
      if (key === 'UNITS') {
        i++;
        const units = next('unit style');
        if (!/^[A-Za-z][\w-]*$/.test(units)) throw error(i - 1, 'Invalid LAMMPS unit style.');
        if (ownUnits && sourceUnits.toLowerCase()!==units.toLowerCase())
          throw error(i - 1,'Conflicting LAMMPS dump unit declarations.');
        sourceUnits=units;
        ownUnits=true;
      } else if (key === 'TIME') {
        i++;
        if (time !== undefined) throw error(i - 1, 'Duplicate simulation time before timestep.');
        time = real(next('simulation time'), i - 1, 'simulation time');
      } else break;
    }
    requireItem('TIMESTEP');
    const step = integer(next('timestep'), i - 1, 'timestep', Number.MIN_SAFE_INTEGER);
    requireItem('NUMBER OF ATOMS');
    const n = atomCount(next('atom count'), i - 1);
    const bounds = words(requireItem('BOX BOUNDS', true));
    const boxLine = i - 1;
    const box = readDumpBox(bounds, Array.from({ length: 3 }, () => next('box bounds')), boxLine, warnings);
    const columns = words(requireItem('ATOMS', true));
    const columnsLine = i - 1;
    if (new Set(columns).size !== columns.length) throw error(columnsLine, 'Duplicate LAMMPS atom columns.');
    ensureRows(i, n, last, 'atom');
    const mapping=resolveDumpColumns(columns,mappings);
    if (!mapping) throw Object.assign(error(columnsLine, 'LAMMPS dump requires a complete x/y/z, xs/ys/zs, xu/yu/zu, or xsu/ysu/zsu triplet.'),{dumpColumns:columns});
    const {mode,position:keys}=mapping;
    const scaled = mode==='scaled' || mode==='scaledUnwrapped';
    const unwrapped = mode==='unwrapped' || mode==='scaledUnwrapped';
    // A name selected by the user has one role, even if it happens to look
    // like a standard velocity, force, image flag or scalar column.
    const assigned=new Set([...keys,mapping.id,mapping.type,mapping.element,...(mapping.images||[])]);
    const automatic=name=>assigned.has(name)?-1:columns.indexOf(name);
    const imageNames=mapping.images || ['ix','iy','iz'];
    const imageIndices = imageNames.map(name => mapping.images ? columns.indexOf(name) : automatic(name));
    const imageFlags = !unwrapped && imageIndices.every(index => index >= 0);
    const id=columns.indexOf(mapping.id),type=columns.indexOf(mapping.type),element=columns.indexOf(mapping.element);
    const label=automatic('typelabel'),mass=automatic('mass');
    const forceIndices=['fx','fy','fz'].map(automatic);
    const forceAvailable=forceIndices.every(index=>index>=0);
    const velocityIndices = ['vx','vy','vz'].map(automatic);
    const velocityAvailable = velocityIndices.every(index => index >= 0);
    const charge = automatic('q'), molecule = automatic('mol');
    if (id < 0) warnings.push('LAMMPS dump has no atom IDs; generated row IDs do not establish identity across frames.');
    if (element < 0) warnings.push('LAMMPS dump has no element column; atom types/labels are not inferred to be chemical elements.');
    const retained = new Set([...assigned, 'typelabel', ...(imageFlags ? imageNames : [])]);
    if (mass>=0) retained.add('mass');
    if (charge >= 0) retained.add('q');
    if (molecule >= 0) retained.add('mol');
    if (velocityAvailable) for (const key of ['vx','vy','vz']) retained.add(key);
    if (forceAvailable) for (const key of ['fx','fy','fz']) retained.add(key);
    const omitted = columns.filter((name) => !retained.has(name));
    if (omitted.length) losses.push(`LAMMPS dump columns outside the structure model: ${omitted.join(', ')}.`);
    const structuralFields = new Set([...DUMP_GEOMETRY,...assigned]);
    const lammpsProperties = columns.filter(name => !structuralFields.has(name));
    const coord = keys.map((key) => columns.indexOf(key));
    const readAtoms = readRows(lines, i, n, (line, j, row, fields, validateOnly) => {
      if (line.includes('ITEM:') && items(line) !== null) throw error(j, 'Unexpected ITEM before the declared number of atoms.');
      const f = words(line);
      rowWidth(f, columns.length, lines, j, 'LAMMPS atom');
      const value = coord.map((index) => real(f[index], j, 'position'));
      const position = scaled ? box.origin.map((o, axis) => {
        const x = o + value.reduce((sum, factor, v) => sum + factor * box.cell[v][axis], 0);
        if (!Number.isFinite(x)) throw error(j, 'Scaled position overflows Cartesian coordinates.');
        return x;
      }) : value;
      const atom = { id: id < 0 ? row + 1 : atomId(f[id], j), element: validateOnly || element < 0 ? 'X' : symbol(f[element]), position };
      if (imageFlags) {
        const images = imageIndices.map(index => integer(f[index],j,'image flag',Number.MIN_SAFE_INTEGER));
        // Zero image flags cannot overflow. During indexing there is no reason
        // to construct another coordinate array just to discard it.
        if (!validateOnly || images[0] || images[1] || images[2]) {
          atom.imageFlags=images;
          atom.unwrappedPosition = position.map((n,k) => n + box.cell.reduce((sum,row,i) => sum + images[i]*row[k],0));
          if (!atom.unwrappedPosition.every(Number.isFinite)) throw error(j,'Unwrapped position overflows Cartesian coordinates.');
        }
      }
      if (type >= 0) atom.type = typeValue(f[type], j);
      if (mass>=0) {
        const value=optionalDumpReal(f[mass],j,'mass');
        if (value!==undefined) atom.mass=value;
      }
      if (charge >= 0) {
        const value=optionalDumpReal(f[charge],j,'charge');
        if (value!==undefined) atom.charge=value;
      }
      if (molecule >= 0) atom.moleculeId = atomId(f[molecule], j, 'molecule ID');
      if (velocityAvailable) {
        const vector=velocityIndices.map(index => optionalDumpReal(f[index],j,'velocity'));
        if (vector.every(Number.isFinite)) atom.velocity=vector;
      }
      if (forceAvailable) {
        const vector=forceIndices.map(index => optionalDumpReal(f[index],j,'force'));
        if (vector.every(Number.isFinite)) atom.force=vector;
      }
      if (label >= 0) atom.typeLabel = atom.label = f[label];
      else if (element >= 0 && atom.element === 'X' && f[element] !== 'X') atom.label = f[element];
      if (fields) atom.dumpValues=fields.map(index => dumpScalar(f[index]));
      return atom;
    }, { sort: id >= 0 });
    return { frame: { readAtoms:(validateOnly, fields) => readAtoms(validateOnly,fields?.map(name =>
      lammpsProperties.includes(name) ? columns.indexOf(name) : -1)), ownUnits, columns, lammpsProperties,
      explicitIds:id >= 0, coordinateKind:unwrapped ? 'unwrapped' : imageFlags ? 'image' : 'wrapped',
      meta: geometry({ ...box, lammps: true, step, time, unit:unitInfo(sourceUnits,true),warnings,losses,forceUnit:sourceUnits?.toLowerCase()==='metal' ? 'eV/Å' :
          sourceUnits?.toLowerCase()==='real' ? 'kcal/(mol·Å)' : undefined})},end:i+n};
  }, 'LAMMPS dump', singleRead);
  const source = parser('lammps-dump', 'LAMMPS dump', scan.frames, scan.warnings, scan.total);
  // Streaming uses this parser to validate individual frames. Only build a text
  // source's own search index when a caller actually requests a match.
  let timeline;
  function index() {
    if (!timeline) {
      const records = createLammpsTimeline();
      for (const {meta,ownUnits,explicitIds} of scan.frames) {
        records.append(meta.step,meta.time,meta.sourceUnits,ownUnits,{pbc:meta.pbc,pbcKnown:meta.pbcKnown,explicitIds});
      }
      timeline = records.snapshot();
    }
    return timeline;
  }
  return {...source, dumpColumns:scan.frames[0].columns,
    ...(scan.frames.length===1 && {dumpPbc:scan.frames[0].meta.pbc.slice(),dumpPbcKnown:scan.frames[0].meta.pbcKnown.slice()}),
    getLammpsSegments:() => index().getLammpsSegments(),
    matchLammpsRecord:(segmentId, record) => index().matchLammpsRecord(segmentId, record)};
}

const DATA_STYLES = {
  atomic: [5, 1, 2], charge: [6, 1, 3], full: [7, 2, 4],
  molecular: [6, 2, 3], bond: [6, 2, 3], angle: [6, 2, 3],
};
const SECTION = /^(?:Atoms|Masses|Velocities|Bonds|Angles|Dihedrals|Impropers|Ellipsoids|Lines|Triangles|Bodies|[A-Z][A-Za-z0-9]* Type Labels|[A-Z][A-Za-z0-9]* Coeffs)$/;
const UNIT_TAG = /(?:^|[\s#,;])units(?:\s*([:=])\s*|\s+)([\w\u00c5\u00e5-]+)(?=[\s#,;]|$)/ig;
function dataParser(lines) {
  const title = lines[0].trim();
  let sourceUnits;
  const readUnitTags=(text,i)=>{
    for (const match of text.matchAll(UNIT_TAG)) {
      const [,separator,tag]=match;
      // Keep bare tags such as "units metal at t=1" in the title, but
      // never turn "units are metal" or "units in ..." into a style.
      if (!separator && !/^\s*(?:$|[#,;]|units\b)/i.test(text.slice(match.index+match[0].length)) &&
          (i || !/^(?:real|metal|lj|si|cgs|electron|micro|nano|angstroms?|å)$/i.test(tag))) continue;
      if (sourceUnits && tag.toLowerCase()!==sourceUnits.toLowerCase())
        throw error(i,'Conflicting LAMMPS data unit declarations.');
      sourceUnits ??= tag;
    }
  };
  readUnitTags(title,0);
  let n, style, section = null, sawAtoms = false;
  const warnings = ['LAMMPS data does not declare periodic boundary conditions; periodicity is unknown and not assumed.'];
  const losses = [], skipped = new Set();
  const bounds = new Map(), general = new Map();
  let tilt;
  const atomRows = [], labels = new Map(), typeIds = new Map(), elements = new Map();
  const massRows = [],velocityRows=[],masses=new Map(),velocities=new Map();
  const topology={rows:[],labels:[]};
  for (let i = 1; i < lines.length; i++) {
    const hash = lines[i].indexOf('#');
    const body = (hash < 0 ? lines[i] : lines[i].slice(0, hash)).trim();
    const comment = hash < 0 ? '' : lines[i].slice(hash + 1).trim();
    if (!section && /^units\b/i.test(comment)) readUnitTags(comment,i);
    if (!body) continue;
    if (SECTION.test(body)) {
      section = body;
      if (section === 'Atoms') {
        if (sawAtoms) throw error(i, 'Repeated LAMMPS Atoms section.');
        sawAtoms = true;
        style = words(comment)[0]?.toLowerCase();
        if (style && !Object.hasOwn(DATA_STYLES, style)) throw error(i, `Unsupported LAMMPS atom_style ${style}.`);
      } else if (section==='Bonds'){
        if(topology.seen)topology.problem=true;
        topology.seen=true;
      } else if (!['Masses','Atom Type Labels','Velocities','Bond Type Labels'].includes(section)) skipped.add(section);
      continue;
    }
    const f = words(body);
    if (!section) {
      const tail = f.slice(-2).join(' ');
      const m = /^(x|y|z)lo \1hi$/.exec(tail);
      const vector = f.at(-1);
      if (f.length === 2 && vector === 'atoms') {
        if (n !== undefined) throw error(i, 'Repeated LAMMPS atom count.');
        n = atomCount(f[0], i);
      } else if (/^\S+ (?:bonds|bond types)$/.test(f.join(' '))){
        const key=f.length===2?'expected':'types',value=Number(f[0]);
        if(topology[key]!==undefined || !/^\d+$/.test(f[0]) || !Number.isSafeInteger(value) || value>1000000)topology.problem=true;
        topology[key]=value;
      } else if (m) {
        if (bounds.has(m[1])) throw error(i, `Repeated ${m[1]} box bounds.`);
        bounds.set(m[1], finiteVector(f.slice(0, -2), 2, i, 'box bounds'));
      } else if (f.slice(-3).join(' ') === 'xy xz yz') {
        if (tilt) throw error(i, 'Repeated box tilt factors.');
        tilt = finiteVector(f.slice(0, -3), 3, i, 'box tilt');
      } else if (/^[abc]vec$/.test(vector) || tail === 'abc origin') {
        const key = tail === 'abc origin' ? 'origin' : vector;
        if (general.has(key)) throw error(i, `Repeated ${key} for general triclinic box.`);
        general.set(key, finiteVector(f.slice(0, key === 'origin' ? -2 : -1), 3, i, key));
      } else if (/^(?:\d+\s+(?:bonds|angles|dihedrals|impropers|ellipsoids|lines|triangles|bodies|(?:atom|bond|angle|dihedral|improper) types)|\d+\s+extra(?:[ /].+))$/.test(body)) {
        // Non-geometric header data; actual section contents are noted in losses.
      } else throw error(i, `Unsupported LAMMPS data header entry: ${body}.`);
    } else if (section==='Atoms') atomRows.push([f,i,comment]);
    else if (section === 'Atom Type Labels') {
      if (f.length !== 2) throw error(i, 'Atom Type Labels requires ID and label columns.');
      const type = integer(f[0], i, 'atom type', 1);
      if (labels.has(type) || typeIds.has(f[1])) throw error(i, 'Repeated atom type ID or label.');
      labels.set(type, f[1]);
      typeIds.set(f[1], type);
    } else if (section === 'Masses') massRows.push([f, comment, i]);
    else if (section==='Velocities') velocityRows.push([f,i]);
    else if (section==='Bonds') {
      if(topology.rows.length<MAX_FILE_BONDS)topology.rows.push([f,i]);else topology.problem=true;
    } else if(section==='Bond Type Labels')topology.labels.push([f,i]);
  }
  if (n === undefined || (!sawAtoms && n !== 0)) throw new Error('LAMMPS data requires an atom count and an Atoms section.');
  if (atomRows.length !== n) throw new Error(`LAMMPS data declares ${n} atoms but contains ${atomRows.length} rows (incomplete or invalid file).`);
  if (!style) {
    if (atomRows.some(([f]) => f.length !== 5)) throw new Error('LAMMPS Atoms layout is ambiguous without an atom_style comment (for example Atoms # full).');
    style = 'atomic';
    if (n) warnings.push('LAMMPS atom_style is not specified; five-column Atoms rows use the atomic layout.');
  }
  let box;
  if (general.size) {
    if (bounds.size || tilt) throw new Error('LAMMPS data mixes general triclinic vectors with restricted box bounds.');
    const cell = ['avec', 'bvec', 'cvec'].map((key, j) => general.get(key) ?? [0, 1, 2].map((k) => Number(k === j)));
    box = { cell: validateCell(cell, 0, true), origin: general.get('origin') ?? [0, 0, 0] };
    if (general.size !== 4) warnings.push('Missing general triclinic vectors/origin use LAMMPS 3D defaults.');
  } else {
    const v = [...'xyz'].map((axis) => bounds.get(axis) ?? [-0.5, 0.5]);
    box = boxFromBounds(v.map((row) => row[0]), v.map((row) => row[1]), tilt ?? [0, 0, 0], 0);
    if (bounds.size !== 3) warnings.push('Missing LAMMPS data box limits use the documented [-0.5, 0.5] defaults.');
  }
  for (const [f, comment, i] of massRows) {
    if (f.length !== 2) throw error(i, 'Masses requires type and mass columns.');
    const raw=typeValue(f[0],i),type=typeIds.get(raw) ?? raw,mass=real(f[1],i,'mass');
    if (!(mass>0) || masses.has(type)) throw error(i,'Masses requires unique positive masses.');
    masses.set(type,mass);
    // A bare canonical element as a Masses comment gives an explicit hint.
    // Never infer chemistry from mass or arbitrary force-field labels.
    if (ELEMENTS.has(comment)) elements.set(type,comment);
  }
  for (const [f,i] of velocityRows) {
    if (f.length!==4) throw error(i,'Velocities requires ID and three components.');
    const id=atomId(f[0],i);
    if (velocities.has(id)) throw error(i,'Duplicate velocity ID.');
    velocities.set(id,finiteVector(f.slice(1),3,i,'velocity'));
  }
  if (skipped.size) losses.push(`LAMMPS data sections not modeled: ${[...skipped].join(', ')}.`);
  const [width, typeIndex, xyz] = DATA_STYLES[style];
  let hasUnknown = false;
  const readAtoms = () => {
    const ids = new Set();
    const flagged = atomRows[0]?.[0].length === width + 3;
    return atomRows.map(([f,i,comment])=>{
      if (f.length !== width + (flagged ? 3 : 0)) throw error(i, `Invalid Atoms # ${style} row width or inconsistent image flags.`);
      const imageFlags=flagged ? f.slice(width).map(flag=>integer(flag,i,'image flag',Number.MIN_SAFE_INTEGER)) : undefined;
      const id = atomId(f[0], i);
      if (ids.has(id)) throw error(i, `Duplicate atom ID ${id}.`);
      ids.add(id);
      const raw = typeValue(f[typeIndex], i);
      const type = typeIds.get(raw) ?? raw;
      const label = labels.get(type) ?? (typeof raw === 'string' ? raw : undefined);
      const declared=/^element\s*=\s*([A-Z][a-z]?)$/i.exec(comment || '')?.[1];
      const explicit=declared && symbol(declared);
      const element=ELEMENTS.has(explicit) ? explicit : elements.get(type) ?? 'X';
      if (element === 'X') hasUnknown = true;
      const position=finiteVector(f.slice(xyz,xyz+3),3,i,'position');
      const atom={id,type,element,...(label && {label}),position};
      if (masses.has(type)) atom.mass=masses.get(type);
      if (velocities.has(id)) atom.velocity=[...velocities.get(id)];
      if (['charge','full'].includes(style)) atom.charge=real(f[style==='full' ? 3 : 2],i,'charge');
      if (typeIndex===2) atom.moleculeId=atomId(f[1],i,'molecule ID');
      if (imageFlags) {
        atom.imageFlags=imageFlags;
        atom.unwrappedPosition=position.map((n,k)=>n+box.cell.reduce((sum,row,j)=>sum+imageFlags[j]*row[k],0));
        if (!atom.unwrappedPosition.every(Number.isFinite)) throw error(i,'Unwrapped position overflows Cartesian coordinates.');
      }
      return atom;
    });
  };
  const validated=new Set(readAtoms().map(atom=>atom.id));
  if ([...velocities.keys()].some(id=>!validated.has(id))) throw Error('Velocities refers to an absent atom ID.');
  if (hasUnknown) warnings.push('Some LAMMPS data atom types do not have explicit element annotations; they are displayed as X.');
  const meta = geometry({ ...box, lammps: true, title, atomStyle:style,unit:unitInfo(sourceUnits,true),warnings,losses });
  if(topology.seen || topology.expected!==undefined || topology.types!==undefined || topology.labels.length || topology.problem){
    try{
      Object.assign(meta,parseFileBonds(topology,validated,atomId));
      if(meta.lammpsBonds.length)meta.losses=[...(meta.losses||[]),'Bonds 仅随 LAMMPS data 保存，其他拓扑和力场系数需另行提供。'];
    }catch(e){
      meta.lammpsBondIssue=e.message;
      meta.warnings.push('Bonds 未通过校验，已暂停文件成键。',e.message);
      meta.losses=[...(meta.losses||[]),'无效的 Bonds 不会导出。'];
    }
  }
  return parser('lammps-data',title || 'LAMMPS data',[{readAtoms,meta,explicitIds:true,
    coordinateKind:atomRows[0]?.[0].length===width+3 ? 'image' : 'wrapped'}],[],1);
}

/** Decode a single byte-indexed range. The temporary source never escapes this call. */
export function readMdFrame(text, {dump, dumpMappings, kinds, dumpFields}) {
  const lines = linesOf(text);
  const parsed = dump
    ? dumpParser(lines, dumpMappings, {dumpFields})
    : xyzParser(lines, {kinds}, {dumpFields});
  if (parsed.count !== 1 || parsed.trajectory) {
    throw error(0, 'Expected exactly one complete ' + (dump ? 'LAMMPS dump' : 'XYZ') + ' frame.');
  }
  return parsed.getFrame(0);
}

export function parseLammps(text, format, {dumpMappings}={}) {
  const lines = linesOf(text);
  const resolved = format ?? (items(lines[skipBlank(lines, 0)] ?? '') !== null ? 'lammps-dump' : 'lammps-data');
  if (resolved === 'lammps-dump') return dumpParser(lines,dumpMappings);
  if (resolved === 'lammps-data') return dataParser(lines);
  throw new Error(`Unsupported LAMMPS format: ${format}.`);
}

const outputVector = (v, field, format = String) => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new Error(`Expected three finite numbers for ${field}.`);
  return v.map(format).join(' ');
};
const quoted = (value) => `"${String(value).replace(/[\\"\n\r\t]/g, (c) => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t' })[c] ?? `\\${c}`)}"`;
const field = (value) => /^[^\s"'\\]+$/.test(String(value)) ? String(value) : quoted(value);

export function lammpsWritePlan(frame) {
  const atoms=frame.atoms, charge=atoms.some(atom=>atom.charge!==undefined), molecule=atoms.some(atom=>atom.moleculeId!==undefined),hasBonds=!!(frame.lammpsBonds?.length || frame.lammpsBondTypes>0);
  if (charge && !atoms.every(atom=>Number.isFinite(atom.charge))) throw Error('请补齐每个原子的电荷，或先用其他格式保存结构。');
  if (molecule && !atoms.every(atom=>/^(?:0|[1-9]\d*)$/.test(String(atom.moleculeId)))) throw Error('请补齐每个原子的分子 ID。');
  const style=hasBonds&&!molecule ? (charge?'full':'molecular') : charge ? (molecule ? 'full' : 'charge') : molecule ? (['angle','bond','molecular'].includes(frame.atomStyle) ? frame.atomStyle : 'molecular') : 'atomic';
  const anyImage=atoms.some(atom=>atom.imageFlags),anyVelocity=atoms.some(atom=>atom.velocity);
  const images=atoms.every(atom=>Array.isArray(atom.imageFlags)&&atom.imageFlags.length===3&&atom.imageFlags.every(Number.isSafeInteger));
  const velocities=completeVelocities(frame);
  const unused=new Set(atoms.map(atom=>atom.type).filter(type=>Number.isSafeInteger(type)&&type>0&&type<=100000));
  const byType=new Map(),assigned=new Set(),rows=[];let next=1;
  for (const atom of atoms) {
    const key=JSON.stringify([atom.type ?? null,atom.element]),mass=atom.mass;
    let group=byType.get(key);
    if (!group) {
      let id=atom.type;
      if (!Number.isSafeInteger(id) || id<1 || id>100000 || assigned.has(id)) {
        while (unused.has(next)) next++;
        id=next++;unused.add(id);
      }
      const label=typeof atom.type==='string' ? atom.type : frame.lammps ? atom.label : undefined;
      group={id,mass,symbol:atom.element,label};byType.set(key,group);assigned.add(id);
    } else if (mass!==undefined && group.mass!==undefined && Math.abs(mass-group.mass)>1e-10)
      throw Error('同一个 LAMMPS 原子类型有不同质量，请分配为不同类型。');
    else if (mass!==undefined) group.mass=mass;
    rows.push(group);
  }
  if (byType.size>100000) throw Error('LAMMPS 原子类型数量过多。');
  const groups=[...byType.values()].sort((a,b)=>a.id-b.id);
  const contiguous=groups.every((group,i)=>group.id===i+1);
  const masses=contiguous && groups.every(group=>Number.isFinite(group.mass)&&group.mass>0);
  const labels=contiguous && groups.every(group=>typeof group.label==='string' && /^[A-Za-z_][\w.+-]*$/.test(group.label)) &&
    new Set(groups.map(group=>group.label)).size===groups.length;
  const idsOk=atoms.every(atom=>/^[1-9]\d*$/.test(String(atom.id))) && new Set(atoms.map(atom=>String(atom.id))).size===atoms.length;
  const topology=fileBondPlan(frame,idsOk);
  return {style,charge,molecule:molecule||hasBonds,groups,rows,images,velocities,masses,labels,idsOk,topology,
    warnings:[...(hasBonds&&!molecule?['文件含 Bonds，未提供分子 ID，导出时填 0。']:[]),
      ...(topology?.removed?['仅保留两端原子均存在的 Bonds，键编号重新连续排列。']:[]),
      ...(frame.lammpsBondLabels&&!topology?.labels?['部分键类型缺少标签，Bonds 使用数字类型。']:[]),
      ...(anyImage&&!images ? ['镜像标记只出现在部分原子上，本次未写入。'] : []),
      ...(anyVelocity&&!velocities ? ['速度只出现在部分原子上，本次未写入。'] : []),
      ...(!masses ? ['Masses 需要覆盖全部声明类型。本次省略该节，请在 LAMMPS 输入中为各类型设置质量。'] : []),
      ...(!labels && groups.some(group=>group.label) ? ['类型标签未覆盖全部声明类型或标签不唯一。本次保留数字类型。'] : []),
      ...(!idsOk ? ['原子 ID 将重新按 1 开始编号。'] : [])]};
}

// Native LAMMPS vectors carry no separate clock. A workbench frame can,
// however, carry explicit Cartesian speeds in a different time unit.
function outputVelocityRatio(frame,style) {
  if (frame.unreadVelocity || frame.velocityUnitSource==='conflict' || velocityClockConflict(frame))
    throw Error('源速度不完整或单位冲突，请核对文件。');
  if (!frame.velocityUnit) return 1;
  const source=velocityScale(frame.velocityUnit), target=lammpsVelocityScale(style);
  if (!Number.isFinite(source) || style==='lj')
    throw Error('无法确认速度单位。请先换算，或明确选择重新赋速。');
  if (!Number.isFinite(target)) {
    if (style && !['angstrom','angstroms'].includes(style)) throw Error('无法确认目标速度单位。');
    return 1;
  }
  return source/target;
}

export function writeLammps(frame,{precision}={}) {
  const atoms=frame.atoms, ratio=frame.lammpsExportScale ?? (frame.lammpsLengthScale || 1);
  const native=vector=>vector.map(value=>value/ratio);
  const cell=frame.cell?.map(native),origin=native(frame.origin || [0,0,0]);
  if (!cell) throw Error('LAMMPS data 导出需要晶胞或模拟盒。');
  if (atoms.some(atom=>atom.occupancy!==undefined&&Math.abs(atom.occupancy-1)>1e-8))
    throw Error('请先处理部分占有率位点，再导出用于 LAMMPS 的有序结构。');
  const plan=lammpsWritePlan(frame), num=precision===undefined ? String : decimalFormatter(precision);
  const rounded=cell.map(row=>row.map(n=>Number(num(n))));
  validateCell(rounded,0,true);
  const declared=frame.lammpsExportUnits ?? frame.sourceUnits;
  const units=declared && /^[A-Za-z]+$/.test(declared) ? declared : frame.units==='angstrom' && ratio===1 ? 'angstrom' : '';
  const ntypes=plan.groups.at(-1)?.id;
  const entries=['LAMMPS data from RemoteDrive-Term'+(units ? ' # units: '+units : ''),'',atoms.length+' atoms', ntypes+' atom types',''];
  if(plan.topology)
    entries.splice(-1,0,plan.topology.rows.length+' bonds',plan.topology.types+' bond types');
  const restricted=Math.abs(rounded[0][1])+Math.abs(rounded[0][2])+Math.abs(rounded[1][2])===0
    && [0,1,2].every(i=>rounded[i][i]>0);
  if (restricted) {
    const bounds=origin.map((lo,i)=>[num(lo),num(lo+cell[i][i])]);
    for (const [i,[lo,hi]] of bounds.entries()) {
      const length=Number(hi)-Number(lo);
      if (!(length>0) || !Number.isFinite(length))
        throw Error('LAMMPS 晶胞边界无法在当前精度下写出有效长度，请检查原点和晶胞或提高小数位数。');
      const a='xyz'[i];
      entries.push(lo+' '+hi+' '+a+'lo '+a+'hi');
    }
    if ([rounded[1][0],rounded[2][0],rounded[2][1]].some(Boolean))
      entries.push([cell[1][0],cell[2][0],cell[2][1]].map(num).join(' ')+' xy xz yz');
  } else {
    for (const [i,row] of cell.entries()) entries.push(outputVector(row,'cell vector',num)+' '+'abc'[i]+'vec');
    entries.push(outputVector(origin,'origin',num)+' abc origin');
  }
  if (plan.labels) {
    entries.push('','Atom Type Labels','');
    for (const group of plan.groups) entries.push(group.id+' '+group.label);
  }
  if(plan.topology?.labels?.length){
    entries.push('','Bond Type Labels','');
    for(const [type,label] of plan.topology.labels)entries.push(type+' '+label);
  }
  if (plan.masses) {
    entries.push('','Masses','');
    for (const group of plan.groups)
      entries.push(group.id+' '+group.mass+(ELEMENTS.has(group.symbol) ? ' # '+group.symbol : ''));
  }
  entries.push('','Atoms # '+plan.style,'');
  const id=(atom,i)=>plan.idsOk ? atom.id : i+1;
  for (const [i,atom] of atoms.entries()) {
    entries.push([id(atom,i),...(plan.molecule ? [atom.moleculeId??0] : []),plan.rows[i].id,...(plan.charge ? [atom.charge] : []),
      outputVector(native(atom.position),'position',num),...(plan.images ? atom.imageFlags : [])].join(' ')+
      (ELEMENTS.has(atom.element) ? ' # element='+atom.element : ''));
  }
  if (plan.velocities) {
    entries.push('','Velocities','');
    const factor=outputVelocityRatio(frame,units);
    for (const [i,atom] of atoms.entries()) {
      const v=factor===1 ? atom.velocity : atom.velocity.map(x=>x*factor);
      if (v.some((x,k)=>!Number.isFinite(x)||(!x&&atom.velocity[k]))) throw Error('速度换算超出有效范围。');
      entries.push(id(atom,i)+' '+outputVector(v,'velocity'));
    }
  }
  if(plan.topology?.rows.length){
    entries.push('','Bonds','');
    for(const [i,b] of plan.topology.rows.entries())entries.push([plan.topology.renumber?i+1:b.id,b.type,b.a,b.b].join(' '));
  }
  return entries.concat('').join('\n');
}

export function canWriteXyzVelocities(frame) {
  return !frame.unreadVelocity&&frame.velocityUnitSource!=='conflict'&&!velocityClockConflict(frame)&&
    ['angstrom/fs','angstrom/ps'].includes(frame.velocityUnit)&&frame.atoms.length>0&&
    completeVelocities(frame);
}

export function writeXyz(frame, format = 'xyz', {precision} = {}) {
  if (format !== 'xyz' && format !== 'extxyz') throw new Error(`Unsupported XYZ export format: ${format}.`);
  if (frame.units !== undefined && frame.units !== 'angstrom') throw new Error('Cannot export XYZ: angstrom length units are not established.');
  if (!Array.isArray(frame.atoms)) throw new Error('Cannot export XYZ without atoms.');
  const ext = format === 'extxyz';
  const number = precision === undefined ? String : decimalFormatter(precision);
  const title = String(frame.title ?? 'Structure').replace(/[\r\n]/g, ' ');
  const type = ext && frame.atoms.length > 0 && frame.atoms.every((a) => a.type !== undefined && a.type !== null);
  const typeKind = type && frame.atoms.every((a) => Number.isSafeInteger(a.type)) ? 'I' : 'S';
  const label = ext && frame.atoms.length > 0 && frame.atoms.every((a) => a.label !== undefined && a.label !== null);
  const movable = ext && frame.atoms.some((a) => a.movable !== undefined);
  const mass = ext && frame.atoms.every(a => a.mass !== undefined);
  const force=ext && frame.atoms.every(atom=>Array.isArray(atom.force)&&atom.force.length===3&&atom.force.every(Number.isFinite));
  const velocity=ext&&canWriteXyzVelocities(frame);
  const momentSize=ext && frame.atoms.length ? (frame.atoms.every(atom=>Number.isFinite(atom.moment)) ? 1 :
    frame.atoms.every(atom=>Array.isArray(atom.moment)&&atom.moment.length===3&&atom.moment.every(Number.isFinite)) ? 3 : 0) : 0;
  const props = `species:S:1:pos:R:3:id:I:1${type ? `:type:${typeKind}:1` : ''}${label ? ':label:S:1' : ''}${movable ? ':move_mask:L:3' : ''}${mass ? ':mass:R:1' : ''}${force ? ':forces:R:3' : ''}${velocity ? ':velocity:R:3' : ''}${momentSize ? ':magmom:R:'+momentSize : ''}`;
  // A source without an explicit title can carry its entire ExtXYZ header
  // here. Never reactivate a column schema, cell, units or step in plain XYZ.
  let header = /(?:^|\s)[A-Za-z_][\w.-]*\s*=|^\s*Atoms\.\s+Timestep:/i.test(title) ? 'Structure' : title;
  if (ext) {
    const origin = frame.origin ?? [0, 0, 0];
    const pbc = frame.pbc ?? [false, false, false];
    if (!Array.isArray(pbc) || pbc.length !== 3 || !pbc.every((v) => typeof v === 'boolean')) throw new Error('Expected three Boolean pbc flags.');
    if (pbc.some(Boolean) && !frame.cell) throw new Error('Periodic ExtXYZ export requires a cell.');
    header = `Properties=${props} pbc="${pbc.map((x) => x ? 'T' : 'F').join(' ')}" title=${quoted(title)}`;
    if (frame.cell) {
      if (!Array.isArray(frame.cell) || frame.cell.length !== 3) throw new Error('Expected three cell vectors.');
      const lattice = frame.cell.map((v) => outputVector(v, 'cell vector',number)).join(' ');
      validateCell(precision === undefined ? frame.cell : frame.cell.map(v => v.map(n => Number(number(n)))), 1);
      header += ` Lattice="${lattice}"`;
    }
    if (force && frame.forceUnit) header+=' force_units='+quoted(frame.forceUnit);
    if (velocity) header+=' velocity_units='+quoted(frame.velocityUnit);
    if (Number.isFinite(frame.timeFs)) header+=' time_fs='+frame.timeFs;
    if (momentSize && frame.momentUnit) header+=' moment_units='+quoted(frame.momentUnit);
    const originText=outputVector(origin,'cell origin',number);
    if (origin.some((x) => x !== 0)) header += ` Origin="${originText}"`;
    if (frame.step !== undefined) {
      if (!Number.isSafeInteger(frame.step)) throw new Error('Expected a safe integer timestep.');
      header += ` step=${frame.step}`;
    }
  }
  const ids = new Set();
  const positions = precision === undefined ? null : vectorColumns(frame.atoms.map(a => a.position),number,true);
  const elementWidth = positions ? frame.atoms.reduce((width,a) => Math.max(width,a.element?.length ?? 0),0) : 0;
  const rows = frame.atoms.map((atom, i) => {
    if (!atom.element || !/^[^\s"'\\]+$/.test(atom.element)) throw new Error(`Invalid element on atom ${i + 1}.`);
    if (positions) outputVector(atom.position,'atom position');
    let row = `${atom.element.padEnd(elementWidth)} ${positions?.[i] ?? outputVector(atom.position, 'atom position')}`;
    if (!ext) return row;
    const id = atomId(String(atom.id ?? i + 1), i + 2);
    if (ids.has(id)) throw new Error(`Duplicate atom ID ${id}.`);
    ids.add(id);
    row += ` ${id}`;
    if (type) row += ` ${field(atom.type)}`;
    if (label) row += ` ${field(atom.label)}`;
    if (movable) {
      const values = atom.movable ?? [true, true, true];
      if (!Array.isArray(values) || values.length !== 3 || !values.every((x) => typeof x === 'boolean')) throw new Error('Expected three Boolean move_mask flags.');
      row += ` ${values.map((x) => x ? 'T' : 'F').join(' ')}`;
    }
    if (mass) {
      if (!Number.isFinite(atom.mass)) throw new Error('Cannot export a non-finite mass.');
      row += ` ${atom.mass}`;
    }
    if (force) row+=' '+outputVector(atom.force,'force',number);
    if (velocity) row+=' '+outputVector(atom.velocity,'velocity',number);
    if (momentSize) row+=' '+(momentSize===1 ? number(atom.moment) : outputVector(atom.moment,'magnetic moment',number));
    return row;
  });
  return `${[rows.length, header, ...rows].join('\n')}\n`;
}
