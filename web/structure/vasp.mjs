// Geometry-only I/O. Coordinates in the frame model are Cartesian 脜; cell vectors are rows.
// File titles, trajectory histories, generated row IDs and arbitrary source metadata are not
// portable through a single-frame export. Critical unsupported geometry is rejected instead.
import {checkCifMultiplicity, expandCifSites, hasCoincidentCifSites, validateCifOperations} from './cif-symmetry.mjs';
import {decimalFormatter, vectorColumns} from './precision.mjs';

const MAX_TEXT = 64 * 1024 * 1024;
const MAX_ATOMS = 100_000;
const MAX_FRAMES = 100_000;
// Bound the aggregate retained cell/species metadata for variable-header files.
const MAX_HEADER_COST = 64 * 1024 * 1024;
const MAX_LINE = 65_536;
const MAX_CIF_COLUMNS = 256;
const PERIODIC = [true, true, true];
const ORIGIN = [0, 0, 0];
const SYMBOLS = new Map(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' ').map(s => [s.toLowerCase(), s]));
const NUM = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const CIF_NUM = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:\([0-9]+\))?([eE][+-]?\d+)?$/;
const UINT = /^\d+$/;
const FLAG = /^[tf]$/i;
const CONFIG = /^(direct|d|cartesian|cart|c|kpoints|k)\s+configuration\s*=\s*([+-]?\d+)$/i;
const CONFIG_START = /^(direct|d|cartesian|cart|c|kpoints|k)\s+(configur[a-z]*)(?=\s|=|$)/i;
const MODE = /^(direct|d|cartesian|cart|c|kpoints|k)$/i;
const SELECTIVE = /^s(?:elective(?:\s+dynamics)?)?$/i;
class UnexpectedEof extends Error {}

function checkedText(text) {
    if (typeof text !== 'string') throw new TypeError('Structure input must be a string');
    if (text.length > MAX_TEXT) throw new RangeError(`Structure text exceeds the ${MAX_TEXT} character limit`);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function lexNumber(token, where) {
    if (!NUM.test(token)) throw new Error(`Invalid number in ${where}`);
    const n = Number(token.replace(/[dD]/, 'e'));
    if (!Number.isFinite(n)) throw new Error(`Non-finite number in ${where}`);
    return n;
}

function cifNumber(token, where) {
    const m = CIF_NUM.exec(token);
    if (!m) throw new Error(`Invalid CIF number for ${where}`);
    return lexNumber(m[1] + (m[2] || ''), where);
}

function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function determinant([a, b, c]) { return dot(a, cross(b, c)); }
function finite3(v) { return Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x)); }
function geometry(cell, where) {
    if (!Array.isArray(cell) || cell.length !== 3 || !cell.every(finite3)) throw new Error(`Invalid ${where} lattice`);
    const det = determinant(cell);
    const normVolume = cell.reduce((v, r) => v * Math.hypot(...r), 1);
    if (!Number.isFinite(det) || !Number.isFinite(normVolume) || !(Math.abs(det) > 1e-12 * normVolume) || det === 0) {
        throw new Error(`Singular or unsupported ${where} lattice`);
    }
    return det;
}
function toCart(v, cell) {
    return [0, 1, 2].map(j => v[0] * cell[0][j] + v[1] * cell[1][j] + v[2] * cell[2][j]);
}
function reciprocal(cell, det) {
    const [a, b, c] = cell;
    return [cross(b, c), cross(c, a), cross(a, b)].map(v => v.map(x => x / det));
}
function toFrac(v, inverse) {
    const f = inverse.map(r => dot(v, r));
    if (!finite3(f)) throw new Error('Cartesian coordinates cannot be converted to finite fractional coordinates');
    return f;
}

// The small-text path uses UTF-16 offsets. The shared XDATCAR grammar also
// accepts rows with byte offsets from the streaming reader.
class Lines {
    constructor(text, offset = 0, number = 1) { this.text = text; this.offset = offset; this.number = number; }
    next() {
        if (this.offset >= this.text.length) return null;
        const offset = this.offset, number = this.number++;
        const newline = this.text.indexOf('\n', offset);
        const end = newline === -1 ? this.text.length : newline;
        this.offset = newline === -1 ? end : end + 1;
        if (end - offset > MAX_LINE) throw new RangeError(`Line ${number} exceeds the VASP line limit`);
        const text = this.text.slice(offset, end).replace(/\r$/, '');
        if (text.includes('\0')) throw new Error(`Unexpected NUL in VASP text at line ${number}`);
        return { offset, end: this.offset, number, text, unterminated: newline === -1 };
    }
    significant() {
        let row;
        while ((row = this.next())) if (code(row)) return row;
        return null;
    }
}
function code(row) { return row.text.replace(/[!#].*$/, '').trim(); }
function words(row) { const s = code(row); return s ? s.split(/\s+/) : []; }
function need(lines, what) {
    const row = lines.significant();
    if (!row) throw new UnexpectedEof(`Unexpected EOF while reading ${what}`);
    return row;
}
function lineWhere(row, what) { return `${what} (line ${row.number})`; }
function requireTriplet(row, what, tailAllowed = false) {
    const t = words(row);
    if (tailAllowed && cutNumericLine(row, t, 3)) throw new UnexpectedEof(`Incomplete ${what} at EOF (line ${row.number})`);
    if (t.length !== 3) throw new Error(`Expected three components in ${lineWhere(row, what)}`);
    return t.map(v => lexNumber(v, lineWhere(row, what)));
}
// A synchronous grammar driven by either string lines or a buffered byte reader.
// Yield asks for exactly one raw line; only a null row denotes actual EOF.
function* significant() {
    let row;
    while ((row = yield)) if (code(row)) return row;
    return null;
}
function* required(what) {
    const row = yield* significant();
    if (!row) throw new UnexpectedEof(`Unexpected EOF while reading ${what}`);
    return row;
}
function driveText(parser, lines) {
    let state = parser.next();
    while (!state.done) state = parser.next(lines.next());
    return state.value;
}
function* cellHeader(titleRow, tailAllowed = false, firstScale) {
    if (!titleRow) throw new UnexpectedEof('Unexpected EOF while reading the VASP title');
    const scaleRow = firstScale || (yield* required('VASP scale')), scaleTokens = words(scaleRow);
    if (tailAllowed && cutScale(scaleRow, scaleTokens)) throw new UnexpectedEof(`Incomplete VASP scale at EOF (line ${scaleRow.number})`);
    if (scaleTokens.length !== 1 && scaleTokens.length !== 3) throw new Error(`Expected one or three values in ${lineWhere(scaleRow, 'VASP scale')}`);
    const s = scaleTokens.map(t => lexNumber(t, lineWhere(scaleRow, 'VASP scale')));
    if ((s.length === 1 && s[0] === 0) || (s.length === 3 && s.some(x => x <= 0))) throw new Error('Invalid VASP scale factors');
    const raw = [];
    for (let i = 0; i < 3; i++) raw.push(requireTriplet(yield* required('lattice vector'), 'lattice vector', tailAllowed));
    const det = geometry(raw, 'unscaled VASP');
    const factor = s.length === 3 ? s : Array(3).fill(s[0] > 0 ? s[0] : Math.cbrt(-s[0] / Math.abs(det)));
    const cell = raw.map(v => v.map((x, j) => x * factor[j]));
    geometry(cell, 'scaled VASP');
    const speciesRow = yield* required('species or counts');
    const list = words(speciesRow);
    const isVasp4 = list.every(t => UINT.test(t));
    // Validate a species row before asking for counts so that malformed data
    // followed by EOF is not confused with an interrupted, valid header.
    if (!isVasp4 && list.some(t => !/^[A-Za-z][A-Za-z0-9_.+\-]*$/.test(t))) {
        throw new Error(`Invalid species or counts at line ${speciesRow.number}`);
    }
    const countRow = isVasp4 ? speciesRow : (yield* required('species counts'));
    const countTokens = isVasp4 ? list : words(countRow);
    if (!countTokens.every(t => UINT.test(t)) || (!isVasp4 && list.length !== countTokens.length)) {
        if (tailAllowed && countRow.unterminated && !/[!#]/.test(countRow.text) && countTokens.length < list.length &&
            countTokens.every(t => UINT.test(t) && Number(t) <= MAX_ATOMS)) {
            throw new UnexpectedEof(`Incomplete species counts at EOF (line ${countRow.number})`);
        }
        throw new Error(`Invalid species or counts at line ${countRow.number}`);
    }
    const counts = countTokens.map(Number);
    const atomCount = counts.reduce((n, k) => n + k, 0);
    if (!Number.isSafeInteger(atomCount) || atomCount > MAX_ATOMS) throw new RangeError(`VASP atom count exceeds the ${MAX_ATOMS} atom limit`);
    if (atomCount < 1) throw new Error('VASP atom count must be positive');
    const groups = counts.map((count, i) => ({ count, name: isVasp4 ? null : list[i], element: isVasp4 ? null : SYMBOLS.get(list[i].toLowerCase()) ?? null })).filter(g => g.count);
    const unknown = groups.some(g => g.element === null);
    const duplicates = new Set();
    const seen = new Set();
    for (const g of groups) {
        if (g.element && seen.has(g.element)) duplicates.add(g.element);
        seen.add(g.element);
    }
    groups.forEach((g, i) => { if (g.element === null || duplicates.has(g.element)) g.type = i + 1; });
    const warning = unknown ? (isVasp4 ? 'VASP species are unresolved: no element header (VASP 4).' : 'VASP species are unresolved: an element header token is not a supported element symbol.') : null;
    return { title: titleRow.text.trim(), cell, factor, groups, atomCount, warning, emptyGroup: counts.includes(0) };
}

function poscarMode(lines) {
    let row = need(lines, 'POSCAR coordinate mode');
    const selective = SELECTIVE.test(code(row));
    if (selective) row = need(lines, 'POSCAR coordinate mode after selective dynamics');
    const value = code(row);
    if (!MODE.test(value)) throw new Error(`Invalid POSCAR coordinate mode at line ${row.number}`);
    return { direct: /^d/i.test(value), selective };
}

function mayBeCutNumber(t) {
    return /^[+-]?(?:\.|)$/.test(t) || /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[dDeE][+-]?$/.test(t);
}
function cutNumericLine(row, parts, expected) {
    if (!row.unterminated || /[!#]/.test(row.text) || parts.length < 1 || parts.length > expected) return false;
    const last = parts.length - 1;
    // Do not hide an already-invalid numeric value (e.g. positive overflow).
    const finiteNumber = t => NUM.test(t) && Number.isFinite(Number(t.replace(/[dD]/, 'e')));
    return parts.slice(0, last).every(finiteNumber) &&
        ((!/\s$/.test(row.text) && mayBeCutNumber(parts[last])) || (parts.length < expected && finiteNumber(parts[last])));
}
function cutScale(row, parts) {
    // A complete scalar satisfies the one-number alternative. In the three-
    // component alternative, already-complete components must be positive.
    if (parts.length === 1 && NUM.test(parts[0])) return false;
    return cutNumericLine(row, parts, 3) && parts.every((t, i) =>
        (i === parts.length - 1 && mayBeCutNumber(t)) || Number(t.replace(/[dD]/, 'e')) > 0);
}
function* readPositions(h, mode, makeAtoms, tailAllowed) {
    const atoms = makeAtoms ? [] : null;
    let index = 0, first, last;
    for (const group of h.groups) {
        for (let i = 0; i < group.count; i++) {
            const row = yield* significant();
            if (!row) throw new UnexpectedEof(`Unexpected EOF while reading atom position ${index + 1} of ${h.atomCount}`);
            first ??= row;
            last = row;
            if (isConfigurationLine(row)) {
                throw new Error(`Expected atom position ${index + 1} of ${h.atomCount}, found an XDATCAR configuration marker at line ${row.number}`);
            }
            const parts = words(row);
            if (tailAllowed && cutNumericLine(row, parts, 3)) throw new UnexpectedEof(`Incomplete atom position at EOF (line ${row.number})`);
            const min = mode.selective ? 6 : 3;
            if (parts.length < min || parts.length > (mode.labels ? min + 1 : min)) throw new Error(`Malformed atom position at line ${row.number}`);
            const where = lineWhere(row, 'atom position');
            const p = parts.slice(0, 3).map(t => lexNumber(t, where));
            if (mode.selective && !parts.slice(3, 6).every(f => FLAG.test(f))) throw new Error(`Invalid selective dynamics flags at line ${row.number}`);
            const position = mode.direct ? toCart(p, h.cell) : p.map((x, j) => x * h.factor[j]);
            if (!finite3(position)) throw new Error(`Non-finite scaled atom position at line ${row.number}`);
            index++;
            if (!makeAtoms) continue;
            const atom = { id: index, element: group.element, position };
            if (group.type !== undefined) atom.type = group.type;
            if (mode.selective) atom.movable = parts.slice(3, 6).map(f => /^t$/i.test(f));
            if (parts.length > min) atom.label = parts[min];
            else if (group.element === null && group.name !== null) atom.label = group.name;
            atoms.push(atom);
        }
    }
    return { atoms, offset:first.offset, end:last.end, number:first.number,
        nextNumber:last.number+1, terminated:!last.unterminated };
}

function watchPoscarTail(lines, atomCount, warnings, velocities, restart) {
    const offset = lines.offset;
    let row = lines.significant();
    if (!row) return;
    if (/^lattice velocities(?: and vectors)?$/i.test(code(row))) {
        const state = need(lines, 'CONTCAR lattice velocity state');
        if (!UINT.test(code(state))) throw new Error(`Invalid CONTCAR lattice velocity state at line ${state.number}`);
        for (let i = 0; i < 6; i++) requireTriplet(need(lines, 'CONTCAR lattice velocities and vectors'), 'CONTCAR lattice velocities and vectors');
        if (restart) restart.latticeVelocities = true;
        warnings.push('CONTCAR lattice velocities and vectors were not imported.');
        const nextOffset = lines.offset;
        row = lines.significant();
        if (!row) return;
        if (!MODE.test(code(row)) && nextOffset === row.offset) throw new Error(`Unexpected CONTCAR data at line ${row.number}`);
    } else if (!MODE.test(code(row)) && offset === row.offset) {
        throw new Error(`Unexpected POSCAR data at line ${row.number}`);
    }
    if (velocities) velocities.unit = MODE.test(code(row)) && /^d/i.test(code(row)) ? 'direct/step' : 'angstrom/fs';
    if (MODE.test(code(row))) row = need(lines, 'ion velocity');
    for (let i = 0; i < atomCount; i++) {
        const vector = requireTriplet(row, 'ion velocity');
        if (velocities) velocities.rows.push(vector);
        if (i + 1 < atomCount) row = need(lines, 'ion velocity');
    }
    if (!velocities) warnings.push('VASP ion velocities were not imported; export contains geometry only.');
    row = lines.significant();
    if (!row) return;
    if (!UINT.test(code(row))) throw new Error(`Unexpected POSCAR data at line ${row.number}`);
    const dt = need(lines, 'CONTCAR predictor-corrector time step');
    const timeStep = lexNumber(code(dt), 'CONTCAR predictor-corrector time step');
    if (restart) restart.predictorDt = timeStep;
    const thermostat = words(need(lines, 'CONTCAR predictor-corrector thermostat'));
    if (thermostat.length !== 3 && thermostat.length !== 4) throw new Error('Invalid CONTCAR predictor-corrector thermostat');
    thermostat.forEach(t => lexNumber(t, 'CONTCAR predictor-corrector thermostat'));
    for (let i = 0; i < 3 * atomCount; i++) requireTriplet(need(lines, 'CONTCAR predictor-corrector coordinates'), 'CONTCAR predictor-corrector coordinates');
    if ((row = lines.significant())) throw new Error(`Unexpected CONTCAR data at line ${row.number}`);
    warnings.push('CONTCAR predictor-corrector restart data were not imported.');
}

function source(format, title, count, trajectory, warnings, get) {
    return { format, title, count, trajectory, warnings, getFrame(index) {
        if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError(`Frame index ${index} outside [0, ${count})`);
        return get(index);
    } };
}
function frameOf(atoms, cell, warnings, step) {
    const f = { atoms, cell: cell.map(v => v.slice()), origin: ORIGIN.slice(), pbc: PERIODIC.slice(), units: 'angstrom' };
    if (step !== undefined) f.step = step;
    if (warnings.length) f.warnings = warnings.slice();
    return f;
}

function isConfigurationLine(row) {
    const line = code(row);
    return CONFIG.test(line) || CONFIG_START.test(line);
}
function readConfiguration(row) {
    const line = code(row), marker = CONFIG.exec(line);
    if (!marker) {
        const match = CONFIG_START.exec(line);
        if (row.unterminated && !/[!#]/.test(row.text) && match) {
            const keyword = match[2].toLowerCase();
            const rest = line.slice(match[0].length);
            if (('configuration'.startsWith(keyword) && keyword !== 'configuration' && !rest && !/\s$/.test(row.text)) ||
                (keyword === 'configuration' && /^\s*(?:=\s*[+-]?)?$/.test(rest) &&
                    !(/[+-]$/.test(rest) && /\s$/.test(row.text)))) {
                throw new UnexpectedEof(`Incomplete XDATCAR configuration marker at EOF (line ${row.number})`);
            }
        }
        throw new Error(`Invalid XDATCAR configuration marker at line ${row.number}`);
    }
    const step = Number(marker[2]);
    if (!Number.isSafeInteger(step)) throw new RangeError(`Invalid XDATCAR configuration identifier at line ${row.number}`);
    return { step, mode: { direct: /^d/i.test(marker[1]), selective: false, labels: false } };
}

const REFERENCE_HELP = 'Headerless XDATCAR requires a compatible POSCAR/CONTCAR reference and explicit confirmation that every frame shares its cell, VASP scale, and atom order.';
function referenceError(message, cause) {
    const error = new Error(message, { cause });
    error.cellLayout = 'missing-header';
    error.code = 'XDATCAR_REFERENCE_REQUIRED';
    return error;
}
function referenceHeader(reference) {
    if (typeof reference?.text !== 'string' || reference.confirmSharedCell !== true) throw referenceError(REFERENCE_HELP);
    try {
        const meta = parsePoscarText(checkedText(reference.text), 'poscar', true);
        if (meta.warning) throw new Error('Reference POSCAR/CONTCAR must resolve every element');
        return meta;
    } catch (err) {
        throw referenceError(`Invalid XDATCAR reference: ${err.message}. ${REFERENCE_HELP}`, err);
    }
}

function sameGroups(a, b) {
    return a.length === b.length && a.every((g, i) => {
        const h = b[i];
        return g.count === h.count && g.name === h.name && g.element === h.element && g.type === h.type;
    });
}

// Shared grammar/index for the synchronous small text and asynchronous byte paths.
// Retain cell/species metadata and each frame's offset range and step ID,
// not any coordinate rows. Identical adjacent species lists share one group array.
function* scanXdatcar(reference, indexed, resume) {
    const first = yield;
    let row = first, firstScale;
    if (row && !code(row)) {
        row = yield* significant();
        firstScale = row;
    }
    const checkpoint=resume?.checkpoint;
    const headerless=checkpoint ? checkpoint.headerless : Boolean(row && isConfigurationLine(row));
    const initial=checkpoint?.initial || (headerless ? referenceHeader(reference) : (yield* cellHeader(first,false,firstScale)));
    if (!checkpoint && !headerless) row = yield* significant();
    const index=resume?.index.slice(0,checkpoint.count) || [], steps=new Map(), warnings=checkpoint?.warnings.slice() || [];
    for (const [i,item] of index.entries()) if (!steps.has(item.step)) steps.set(item.step,i);
    const warn = msg => { if (!warnings.includes(msg)) warnings.push(msg); };
    if (headerless) warn('XDATCAR has no cell/species header; using the user-confirmed shared POSCAR/CONTCAR reference.');
    let current=checkpoint?.current || initial, retained=index.at(-1)?.h || null, headerCost=checkpoint?.headerCost || 0;
    let cellLayout=checkpoint?.cellLayout || (headerless ? 'missing-header' : 'shared'), boundary=checkpoint;
    while (row) {
        // Catch only grammar EOF. Exceptions from the reader itself occur outside
        // this generator so that transport failures never look like truncation.
        try {
            let pendingHeader = false;
            if (!isConfigurationLine(row) && index.length) {
                if (headerless) {
                    const err = new Error(`Expected XDATCAR configuration marker at line ${row.number}; check reference atom count and that all frames share its cell, scale, and atom order`);
                    err.cellLayout = 'missing-header';
                    throw err;
                }
                const title = row.text.trim();
                const knownTitle = title === current.title || title === initial.title;
                const scaleRow = yield* significant();
                const scale = scaleRow ? words(scaleRow) : [];
                const hasScale = (scale.length === 1 || scale.length === 3) && scale.every(t => NUM.test(t));
                // A numeric-looking row can be a free-form title, but could be
                // an excess atom row. Require a known title or scalar scale.
                if ((!hasScale && !(scaleRow && cutScale(scaleRow, scale)) && !knownTitle) ||
                    (/^[+\-.\d]/.test(code(row)) && scale.length !== 1 && !knownTitle)) {
                    throw new Error(`Unexpected XDATCAR data at line ${row.number}`);
                }
                if (!scaleRow) throw new UnexpectedEof('Unexpected EOF while reading VASP scale');
                current = yield* cellHeader(row, true, scaleRow);
                pendingHeader = true;
                row = yield* required('XDATCAR configuration marker');
            }
            const { step, mode } = readConfiguration(row);
            if (index.length >= MAX_FRAMES) throw new RangeError(`XDATCAR frame count exceeds the ${MAX_FRAMES} frame limit`);
            const {offset,end,number,atoms,nextNumber,terminated}=yield* readPositions(current,mode,Boolean(indexed && !index.length),true);
            if (pendingHeader) cellLayout = 'per-frame';
            if (!retained || pendingHeader) {
                const groups = retained && sameGroups(retained.groups, current.groups) ? retained.groups : current.groups;
                const groupCost = groups === retained?.groups ? 0 : groups.reduce((n, g) => n + 128 + (g.name?.length ?? 0) * 2, 0);
                headerCost += 512 + groupCost;
                if (headerCost > MAX_HEADER_COST) throw new RangeError('XDATCAR cell/species metadata exceeds the indexing limit');
                retained = { cell: current.cell, groups, factor: current.factor, atomCount: current.atomCount };
            }
            if (!steps.has(step)) steps.set(step, index.length);
            index.push({ offset, end, number, h: retained, mode, step });
            if (current.warning) warn(current.warning);
            if (terminated) boundary={offset:end,number:nextNumber,count:index.length,initial,current,headerless,
                cellLayout,headerCost,warnings:warnings.slice()};
            indexed?.({index,steps,warnings,title:initial.title,cellLayout,checkpoint:boundary},atoms);
        } catch (err) {
            if (!(err instanceof UnexpectedEof) || !index.length) throw err;
            warn(`Ignored incomplete final XDATCAR frame at EOF: ${err.message}`);
            break;
        }
        row = yield* significant();
    }
    if (!index.length) throw new Error('No complete XDATCAR frames');
    return {index,steps,warnings,title:initial.title,cellLayout,checkpoint:boundary};
}

function xdatcarSource({index, steps, warnings, title, cellLayout}, get) {
    // Streaming previews share append-only offsets. Keep lookups within the
    // same published frame count as getFrame, including a resumed scan.
    const count = index.length;
    const trajectory = source('xdatcar', title, count, true, warnings, i => get(index[i], warnings));
    trajectory.cellLayout = cellLayout;
    trajectory.stepAt = i => Number.isInteger(i) && i >= 0 && i < count ? index[i].step : undefined;
    trajectory.clockAt = i => Number.isInteger(i) && i >= 0 && i < count ? {step:index[i].step} : undefined;
    trajectory.findStep = step => {
        const value = /^[+-]?\d+$/.test(String(step)) ? Number(step) : NaN;
        const at = Number.isSafeInteger(value) ? steps.get(value) : undefined;
        return at < count ? at : -1;
    };
    return trajectory;
}

function parsePoscarText(text, format, referenceOnly = false, readVelocities = false, restart) {
    const lines = new Lines(text);
    const initial = driveText(cellHeader(lines.next()), lines);
    const warnings = initial.warning ? [initial.warning] : [];
    const mode = { ...poscarMode(lines), labels: true };
    const { offset, number } = driveText(readPositions(initial, mode, false, false), lines);
    const velocities = readVelocities ? {rows: []} : null;
    watchPoscarTail(lines, initial.atomCount, warnings, velocities, restart);
    if (restart && initial.emptyGroup) restart.emptyGroup = true;
    if (referenceOnly) return initial;
    return source(format, initial.title, 1, false, warnings, () => {
        const { atoms } = driveText(readPositions(initial, mode, true, false), new Lines(text, offset, number));
        const frame = frameOf(atoms, initial.cell, warnings);
        if (velocities?.unit) {
            frame.velocityUnit = velocities.unit;
            // Direct velocities encode displacements in the input lattice.
            // Changing the display cell or replicating sites must not rescale them.
            if (velocities.unit === 'direct/step') frame.velocityCell = initial.cell.map(v=>v.slice());
            frame.velocitySource = 'vasp';
            atoms.forEach((a,i) => { a.velocity = velocities.rows[i].slice(); });
        }
        return frame;
    });
}

/** Parse POSCAR, CONTCAR, or XDATCAR into a synchronous, zero-based frame source. */
// Retain only evidence for a manual MD handoff. Do not transfer the original
// lattice dynamics, predictor-corrector arrays or thermostat into a new run.
export function readVaspRestart(input) {
    const restart = {};
    const source = parsePoscarText(checkedText(input), 'contcar', false, true, restart);
    return { frame: source.getFrame(0), ...restart };
}

export function parseVasp(input, format = 'poscar', {reference,readVelocities=false} = {}) {
    format = String(format).toLowerCase();
    if (format !== 'poscar' && format !== 'contcar' && format !== 'xdatcar') throw new Error(`Unsupported VASP format: ${format}`);
    const text = checkedText(input);
    if (format !== 'xdatcar') return parsePoscarText(text, format, false, readVelocities);
    const scan = driveText(scanXdatcar(reference), new Lines(text));
    return xdatcarSource(scan, ({offset, number, h, mode, step}, warnings) => {
        const { atoms } = driveText(readPositions(h, mode, true, false), new Lines(text, offset, number));
        return frameOf(atoms, h.cell, warnings, step);
    });
}

// Internal bridge: keep the text and streamed paths on the same VASP grammar.
export const xdatcarGrammar = { MAX_LINE, scanXdatcar, readPositions, xdatcarSource, frameOf, UnexpectedEof };

// Read CIF 1.0 tokens with their quoting state so metadata strings cannot
// accidentally terminate loops or introduce tags.
function cifTokens(text) {
    const out = []; let i = 0, line = 1;
    const push = (value, quoted = false) => out.push({value, quoted, line});
    while (i < text.length) {
        const c = text[i];
        if (c === '\n') { line++; i++; continue; }
        if (/\s/.test(c)) { i++; continue; }
        if (c === '#') { while (i < text.length && text[i] !== '\n') i++; continue; }
        if (c === ';' && (i === 0 || text[i - 1] === '\n')) {
            const startLine = line; i++; let value = '', closed = false;
            while (i < text.length) {
                if (text[i] === '\n') { line++; i++; if (text[i] === ';') { i++; while (i < text.length && text[i] !== '\n') i++; closed = true; break; } value += '\n'; }
                else value += text[i++];
            }
            if (!closed) throw new Error(`Unterminated CIF text field at line ${startLine}`);
            push(value, true); continue;
        }
        if (c === '\'' || c === '"') {
            const quote = c, startLine = line; i++; let value = '', closed = false;
            while (i < text.length) {
                if (text[i] === '\n') line++;
                if (text[i] === quote && (i + 1 === text.length || /\s|#/.test(text[i + 1]))) { i++; closed = true; break; }
                value += text[i++];
            }
            if (!closed) throw new Error(`Unterminated CIF quoted value at line ${startLine}`);
            push(value, true); continue;
        }
        const start = i; while (i < text.length && !/\s/.test(text[i]) && text[i] !== '#') i++;
        push(text.slice(start, i));
    }
    return out;
}
export function cellFromParameters(a, b, c, alpha, beta, gamma) {
    const rad = Math.PI / 180, ca = Math.cos(alpha * rad), cb = Math.cos(beta * rad), cg = Math.cos(gamma * rad), sg = Math.sin(gamma * rad);
    if (!(a > 0 && b > 0 && c > 0) || ![alpha, beta, gamma].every(angle => angle > 0 && angle < 180) ||
        Math.abs(sg) < 1e-12) throw new Error('Invalid CIF unit-cell parameters');
    const cx = c * cb, cy = c * (ca - cb * cg) / sg, cz2 = c*c - cx*cx - cy*cy;
    if (!(cz2 > 1e-20 * c*c)) throw new Error('Singular CIF unit cell');
    const clean = x => Math.abs(x) < 1e-14 * Math.max(a, b, c) ? 0 : x;
    return [[a,0,0],[clean(b*cg),clean(b*sg),0],[clean(cx),clean(cy),Math.sqrt(cz2)]];
}
function cifSymbol(raw) {
    const m = /^([A-Za-z]{1,2})(?:(?:\d{1,2}(?:\.\d{1,4})?)?[+-]|[+-]\d{1,2})?$/.exec(raw || '');
    if (!m) throw new Error(`Unsupported CIF element symbol: ${raw}`);
    const s = SYMBOLS.get(m[1].toLowerCase());
    if (!s) throw new Error(`Unsupported CIF element symbol: ${raw}`);
    return s;
}
const cifMatch = (token, pattern) => token && !token.quoted && pattern.test(token.value);
const cifTag = token => token.value.toLowerCase().replace('.', '_');
const cifDelimiter = /^(?:_|data_|save_|global_$|loop_$|stop_$)/i;
const cifPresent = value => value !== undefined && value !== '.' && value !== '?';
const CIF_OPERATION = ['_space_group_symop_operation_xyz', '_symmetry_equiv_pos_as_xyz'];
const CIF_OPERATION_ID = ['_space_group_symop_id', '_symmetry_equiv_pos_site_id', '_symmetry_equiv_id'];

function readCifBlock(ts) {
    if (!cifMatch(ts[0], /^data_/i)) throw new Error('CIF must begin with a data_ block');
    const scalars = new Map(), loops = []; let i = 1;
    while (i < ts.length) {
        const t = ts[i];
        if (cifMatch(t, /^data_/i)) throw new Error('Only one CIF data block is supported');
        if (cifMatch(t, /^loop_$/i)) {
            i++; const headers = [];
            while (cifMatch(ts[i], /^_/)) headers.push(cifTag(ts[i++]));
            if (!headers.length || headers.length > MAX_CIF_COLUMNS || new Set(headers).size !== headers.length) throw new Error('Invalid CIF loop column list');
            const values = [];
            while (i < ts.length && !cifMatch(ts[i], cifDelimiter)) values.push(ts[i++].value);
            if (values.length % headers.length) throw new Error('CIF loop has an incomplete row');
            loops.push({headers, values});
            if (cifMatch(ts[i], /^stop_$/i)) i++;
            continue;
        }
        if (cifMatch(t, /^_/)) {
            const key = cifTag(t); i++;
            if (!ts[i] || cifMatch(ts[i], cifDelimiter)) throw new Error(`Missing CIF value for ${key}`);
            if (scalars.has(key)) throw new Error(`Duplicate CIF item ${key}`);
            scalars.set(key, ts[i++].value); continue;
        }
        throw new Error(`Unsupported CIF construct at line ${t.line}`);
    }
    return {scalars, loops};
}

function cifGroup(scalars) {
    const values = keys => keys.map(key => scalars.get(key)).filter(cifPresent).map(value => value.trim());
    const hm = values(['_space_group_name_h-m_alt', '_space_group_name_h-m_full', '_space_group_name_h-m', '_symmetry_space_group_name_h-m']);
    const hall = values(['_space_group_name_hall', '_symmetry_space_group_name_hall']);
    const numbers = values(['_space_group_it_number', '_symmetry_int_tables_number'])
        .map(value => {
            const number = Number(value);
            if (!UINT.test(value) || number < 1 || number > 230) throw new Error(`Invalid CIF space-group number: ${value}`);
            return number;
        });
    const compact = name => name.replace(/\s+/g, '').toUpperCase();
    const hints = [...numbers, ...hm.map(name => ({P1:1, 'P-1':2})[compact(name)] ?? 0),
        ...hall.map(name => ({P1:1, '-P1':2})[compact(name)] ?? 0)];
    const identity = hints.includes(1), inversion = hints.includes(2), nonIdentity = hints.some(n => n !== 1);
    if (new Set(numbers).size > 1 || identity && nonIdentity || inversion && hints.some(n => n !== 2)) {
        throw new Error('Conflicting CIF symmetry declarations (space-group names or numbers)');
    }
    const centring = (hall[0] ?? hm[0] ?? '').toUpperCase().match(/^-?([PABCIFR])/)?.[1];
    const [declaredCount] = values(['_space_group_multiplicity']);
    const count = declaredCount === undefined ? undefined : cifNumber(declaredCount, 'space-group multiplicity');
    if (count !== undefined && (!Number.isSafeInteger(count) || count < 1 || identity && count !== 1)) {
        throw new Error('Invalid or conflicting CIF space-group multiplicity');
    }
    return {identity, nonIdentity, inversion, centring, count,
        label:hm[0] ?? hall[0] ?? (numbers[0] ? `No. ${numbers[0]}` : '')};
}

function cifOperations(scalars, loops) {
    const columns = headers => headers.filter(tag => CIF_OPERATION.includes(tag));
    const scalarOps = columns([...scalars.keys()]);
    const groups = loops.filter(loop => columns(loop.headers).length);
    if (groups.length + scalarOps.length > 1 || groups.some(loop => columns(loop.headers).length !== 1)) {
        throw new Error('CIF has more than one symmetry operation list');
    }
    if (scalarOps.length) {
        return [{id:'1', value:scalars.get(scalarOps[0])}];
    }
    if (!groups.length) return null;
    const {headers, values} = groups[0];
    const stride = headers.length, opIndex = headers.indexOf(columns(headers)[0]);
    const idIndex = headers.findIndex(tag => CIF_OPERATION_ID.includes(tag));
    const seen = new Set(), operations = [];
    for (let i = 0; i < values.length; i += stride) {
        const id = idIndex < 0 ? String(operations.length + 1) : values[i + idIndex];
        if (!cifPresent(id) || !id.trim() || seen.has(id)) throw new Error(`Invalid or duplicate CIF symmetry operation ID: ${id}`);
        seen.add(id);
        operations.push({id, value:values[i + opIndex]});
    }
    return operations;
}

function cifSites(loops, scalars) {
    const candidates = loops.filter(loop => loop.headers.some(tag => /^_atom_site_(?:fract|cartn)_[xyz]$/.test(tag)));
    if (candidates.length !== 1 || !candidates[0].headers.includes('_atom_site_fract_x')) {
        throw new Error('CIF requires one fractional atom-site loop');
    }
    const {headers, values} = candidates[0], stride = headers.length;
    const required = key => {
        const column = headers.indexOf(key);
        if (column < 0) throw new Error(`CIF atom loop requires ${key}`);
        return column;
    };
    const elementCol = headers.indexOf('_atom_site_type_symbol');
    const componentCol = headers.indexOf('_atom_site_label_component_0');
    const coordinates = ['x', 'y', 'z'].map(axis => required(`_atom_site_fract_${axis}`));
    const labelCol=headers.indexOf('_atom_site_label'),occupancyCol=headers.indexOf('_atom_site_occupancy');
    // An occupancy outside this loop cannot safely be assigned by row number.
    const unmatchedOccupancy = scalars.has('_atom_site_occupancy') ||
        loops.some(loop => loop !== candidates[0] && loop.headers.includes('_atom_site_occupancy'));
    const bCol=headers.indexOf('_atom_site_b_iso_or_equiv'),uCol=headers.indexOf('_atom_site_u_iso_or_equiv');
    const symmetryColumns = [['multiplicity', '_atom_site_site_symmetry_multiplicity'],
        ['order', '_atom_site_site_symmetry_order'], ['legacyMultiplicity', '_atom_site_symmetry_multiplicity']]
        .map(([field, tag]) => [field, headers.indexOf(tag)]).filter(([, column]) => column >= 0);
    const disorderCols = headers.map((tag, i) => /^_atom_site_(?:disorder|assembly)/.test(tag) ? i : -1).filter(i => i >= 0);
    if (!values.length || values.length / stride > MAX_ATOMS) throw new RangeError(`CIF requires 1 to ${MAX_ATOMS} source atom sites`);
    const sites = [];
    for (let i = 0; i < values.length; i += stride) {
        const label = labelCol >= 0 && cifPresent(values[i + labelCol]) ? values[i + labelCol] : undefined;
        const name = label ?? String(sites.length + 1);
        if (disorderCols.some(column => cifPresent(values[i + column]))) {
            throw new Error(`Disordered CIF site ${name} is not supported`);
        }
        if (occupancyCol>=0 && cifPresent(values[i+occupancyCol])) {
            const occupancy=cifNumber(values[i+occupancyCol],`occupancy at site ${name}`);
            if (Math.abs(occupancy - 1) > 1e-8) throw new Error(`Partial CIF site occupancy (${occupancy}) is not supported at site ${name}`);
        }
        const elementCode = elementCol >= 0 && cifPresent(values[i + elementCol]) ? values[i + elementCol]
            : componentCol >= 0 && cifPresent(values[i + componentCol]) ? values[i + componentCol]
            : /^([A-Z][a-z]?)(?=\d|_|$)/.exec(label ?? '')?.[1];
        if (!elementCode) throw new Error(`CIF site ${name} needs a type symbol or an element-prefixed label`);
        const site = {element:cifSymbol(elementCode),label,name,
            fractional:coordinates.map(column=>cifNumber(values[i+column],`site ${name}`))};
        // null is explicit but unresolved; undefined keeps legacy files without this column unchanged.
        if (unmatchedOccupancy || (occupancyCol >= 0 && !cifPresent(values[i+occupancyCol]))) site.occupancy = null;
        if (bCol>=0 && cifPresent(values[i+bCol])) site.temperature=cifNumber(values[i+bCol],`B factor at site ${name}`);
        else if (uCol>=0 && cifPresent(values[i+uCol])) site.temperature=8*Math.PI**2*cifNumber(values[i+uCol],`U factor at site ${name}`);
        for (const [field, column] of symmetryColumns) {
            if (!cifPresent(values[i + column])) continue;
            const count = cifNumber(values[i + column], `${field} at site ${name}`);
            if (!Number.isSafeInteger(count) || count < 1) throw new Error(`Invalid CIF ${field} at site ${name}`);
            site[field] = count;
        }
        sites.push(site);
    }
    return sites;
}

/** Read one CIF block for source attribution and stricter import checks, without expanding geometry. */
export function readCifRecords(input) {
    const ts = cifTokens(checkedText(input).replace(/\r\n?/g, '\n'));
    return {...readCifBlock(ts), id:ts[0].value.slice(5)};
}

export const cifOverlapWarning = '原始 P1 CIF 中有位点在周期边界下重合（各分数坐标容差 2×10⁻⁶）。未合并或移动原子，请在计算前核对。';

/** Parse ordered CIF geometry using the explicit symmetry operations of the supplied cell setting. */
export function parseCif(input) {
    const text = checkedText(input).replace(/\r\n?/g, '\n'), ts = cifTokens(text);
    const {scalars, loops} = readCifBlock(ts);
    const tags = [...scalars.keys(), ...loops.flatMap(loop => loop.headers)];
    if (tags.some(tag => /^(?:_space_group_(?:symop_)?magn|_space_group_symop_ssg|_symmetry_equiv_pos_as_xyz_magn)/.test(tag))) {
        throw new Error('Magnetic or superspace CIF symmetry is not supported');
    }
    const get = key => {
        const value = scalars.get(key);
        if (!cifPresent(value)) throw new Error(`Missing CIF ${key}`);
        return cifNumber(value, key);
    };
    const cell = cellFromParameters(get('_cell_length_a'), get('_cell_length_b'), get('_cell_length_c'),
        get('_cell_angle_alpha'), get('_cell_angle_beta'), get('_cell_angle_gamma'));
    geometry(cell, 'CIF');
    const group = cifGroup(scalars), explicit = cifOperations(scalars, loops);
    if (!explicit && tags.includes('_space_group_symop_generator_xyz')) {
        throw new Error('CIF symmetry generators need a complete symmetry operation list');
    }
    if (!explicit && !group.identity) {
        throw new Error('CIF requires an explicitly declared P1 group or a complete symmetry operation list for the file’s cell setting');
    }
    const operations = explicit ? validateCifOperations(explicit, cell, group) : null;
    const sites = cifSites(loops, scalars), expanded = operations?.length > 1;
    const images = expanded ? expandCifSites(sites, operations, MAX_ATOMS) : sites.map(site => {
        checkCifMultiplicity(site, 1);
        return {site, fractional:site.fractional};
    });
    const atoms = images.map(({site, fractional, operation}, i) => {
        const position = toCart(fractional, cell);
        if (!finite3(position)) throw new Error(`CIF site ${site.name} has a non-finite Cartesian position`);
        return {id:i+1,element:site.element,position,...(site.label && {label:site.label}),
            ...(site.occupancy === null && {occupancy:null}),
            ...(Number.isFinite(site.temperature) && {temperature:site.temperature}),
            ...(expanded && {cifSite:site.name, cifOperation:operation})};
    });
    const warnings=['CIF 保留晶胞、元素、位点标签及已记录的各向同性热参数。衍射数据和各向异性热参数未导入。'];
    if (!expanded && hasCoincidentCifSites(sites)) warnings.unshift(cifOverlapWarning);
    if (sites.some(site => site.occupancy === null)) warnings.unshift('CIF 中有位点的占有率未知或无法对应。仅供查看几何，请先核对源文件。');
    if (expanded) warnings.unshift(`CIF${group.label ? ' ' + group.label : ''} 对称展开：${sites.length} 个位点 → ${atoms.length} 个晶胞原子（${operations.length} 个操作）。`);
    return source('cif', ts[0].value.slice(5), 1, false, warnings,
        () => frameOf(atoms.map(atom => ({...atom, position:[...atom.position]})), cell, warnings));
}

function exportAtoms(frame) {
    if (!frame || !Array.isArray(frame.atoms) || !frame.atoms.length || frame.atoms.length > MAX_ATOMS) throw new Error('Export requires 1鈥?00000 atoms');
    if (frame.units && frame.units !== 'angstrom') throw new Error('Structure units must be angstroms');
    const cell = frame.cell;
    geometry(cell, 'export');
    for (const atom of frame.atoms) {
        if (!atom || !SYMBOLS.has(String(atom.element || '').toLowerCase())) throw new Error('Export cannot use unknown or unresolved element symbols');
        if (!finite3(atom.position)) throw new Error('Export requires finite Cartesian positions');
        if (atom.occupancy !== undefined && Math.abs(atom.occupancy - 1) > 1e-8) throw new Error('Partial occupancy or disorder cannot be exported as an ordered structure');
    }
    return cell;
}
function fmt(x) { if (!Number.isFinite(x)) throw new Error('Cannot export non-finite geometry'); return Number(x.toFixed(10)).toString(); }
/** Write a geometry-only POSCAR, grouping atoms by element in first-seen order. */
export function writePoscar(frame, {precision,includeVelocities=false} = {}) {
    const cell = exportAtoms(frame);
    const number = precision === undefined ? fmt : decimalFormatter(precision);
    if (precision !== undefined && geometry(cell.map(v => v.map(n => Number(number(n)))), 'rounded POSCAR cell') < 0) {
        throw new Error('当前精度会改变晶胞手性，请提高导出精度。');
    }
    if (frame.pbc?.length === 3 && frame.pbc.some(v => !v)) throw new Error('POSCAR assumes three-dimensional periodicity; convert only after checking nonperiodic axes.');
    if (frame.origin?.length === 3 && frame.origin.some(v => Math.abs(v) > 1e-10)) throw new Error('POSCAR does not preserve a nonzero cell origin.');
    if (frame.atoms.some(a => a.movable !== undefined && (!Array.isArray(a.movable) || a.movable.length !== 3 || a.movable.some(v => typeof v !== 'boolean')))) throw new Error('Selective dynamics flags must be three booleans.');
    const groups = [], byElement = new Map();
    for (const a of frame.atoms) { let g = byElement.get(a.element); if (!g) { g = {element:a.element, atoms:[]}; byElement.set(a.element,g); groups.push(g); } g.atoms.push(a); }
    const det = geometry(cell, 'POSCAR export');
    if (det < 0) throw new Error('POSCAR export requires a right-handed lattice');
    const inverse = reciprocal(cell, det);
    const selective = frame.atoms.some(a => a.movable !== undefined);
    const lines = ['Generated by structure workbench', '1.0', ...vectorColumns(cell,number,precision !== undefined), groups.map(g=>g.element).join(' '), groups.map(g=>g.atoms.length).join(' '), ...(selective ? ['Selective dynamics'] : []), 'Direct'];
    const ordered = groups.flatMap(g => g.atoms);
    const positions = vectorColumns(ordered.map(atom => toFrac(atom.position,inverse)),number,precision !== undefined);
    for (const [i,a] of ordered.entries()) {
        const flags = a.movable ?? [true, true, true];
        lines.push(positions[i] + (selective ? ' ' + flags.map(v => v ? 'T' : 'F').join(' ') : ''));
    }
    if (includeVelocities) {
        if (frame.velocityUnit!=='angstrom/fs' || !ordered.every(a=>Array.isArray(a.velocity)&&a.velocity.length===3&&a.velocity.every(Number.isFinite)))
            throw Error('POSCAR requires complete Cartesian ion velocities in Å/fs.');
        // A blank line selects Cartesian velocities. They do not use the lattice scale.
        lines.push('', ...ordered.map(a=>a.velocity.join(' ')));
    }
    return lines.join('\n') + '\n';
}
/** Write a P1 CIF; handedness is normalized by reflecting the third basis axis. */
export function writeCif(frame,{precision,allowConstraintLoss=false}={}) {
    const cell0 = exportAtoms(frame);
    const number = precision === undefined ? fmt : decimalFormatter(precision);
    if (frame.pbc?.length === 3 && frame.pbc.some(v => !v)) throw new Error('CIF export in this workbench requires fully periodic 3D input.');
    if (frame.origin?.length === 3 && frame.origin.some(v => Math.abs(v) > 1e-10)) throw new Error('CIF cannot preserve a nonzero cell origin.');
    if (!allowConstraintLoss && frame.atoms.some(a=>a.movable!==undefined && a.movable.some(v=>!v))) throw Error('CIF does not preserve per-atom selective dynamics constraints.');
    const det = geometry(cell0, 'CIF export');
    if (Math.abs(det) < 1e-12) throw new Error('CIF export requires a nonsingular lattice');
    const cell = cell0.map(v=>v.slice()), warnings = [];
    if (det < 0) { cell[2] = cell[2].map(x=>-x); warnings.push('Left-handed cell reoriented to a right-handed CIF basis; fractional z coordinates were reflected.'); }
    const inv = reciprocal(cell, Math.abs(det));
    // reciprocal() assumes positive determinant; det after reorientation must be positive.
    const params = [Math.hypot(...cell[0]),Math.hypot(...cell[1]),Math.hypot(...cell[2])];
    const angle = (a,b) => Math.acos(Math.max(-1,Math.min(1,dot(a,b)/(Math.hypot(...a)*Math.hypot(...b)))))*180/Math.PI;
    const safeName = s => String(s || 'structure').replace(/[^A-Za-z0-9_.-]/g,'_');
    const [a,b,c,alpha,beta,gamma] = [...params,angle(cell[1],cell[2]),angle(cell[0],cell[2]),angle(cell[0],cell[1])].map(number);
    if (precision !== undefined) cellFromParameters(...[a,b,c,alpha,beta,gamma].map(Number));
    const lines = [`data_${safeName(frame.title)}`, ...(warnings.length ? ['# WARNING: left-handed input cell reoriented to a right-handed CIF basis; fractional z was reflected.'] : []), '_audit_creation_method "structure workbench"', '_cell_length_a '+a, '_cell_length_b '+b, '_cell_length_c '+c, '_cell_angle_alpha '+alpha, '_cell_angle_beta '+beta, '_cell_angle_gamma '+gamma, "_space_group_name_H-M_alt 'P 1'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z'];
    const positions = vectorColumns(frame.atoms.map(atom => toFrac(atom.position,inv)),number,precision !== undefined);
    const original=frame.atoms.map(atom=>String(atom.label || '')),counts=new Map();
    for (const label of original) if (label) counts.set(label,(counts.get(label)||0)+1);
    const kept=new Set();
    const labelToken=value=>/^[A-Za-z][A-Za-z0-9_.+\-]*$/.test(value) && !/^(?:loop_|stop_|global_|data_|save_)/i.test(value);
    const labels=original.map(label=>{
        if (!labelToken(label) || counts.get(label)!==1) return '';
        kept.add(label);return label;
    });
    for (const [i,atom] of frame.atoms.entries()) if (!labels[i]) {
        let label=atom.element+String(i+1);
        while (kept.has(label)) label+='_';
        labels[i]=label;kept.add(label);
    }
    const temperature=frame.atoms.some(atom=>Number.isFinite(atom.temperature));
    if (temperature) lines.push('_atom_site_B_iso_or_equiv');
    const labelWidth = precision === undefined ? 0 : labels.reduce((width,label) => Math.max(width,label.length),0);
    frame.atoms.forEach((atom,i) => lines.push(`${labels[i].padEnd(labelWidth)} ${atom.element.padEnd(precision === undefined ? 0 : 2)} ${positions[i]}${temperature ? ' '+(Number.isFinite(atom.temperature) ? number(atom.temperature) : '.') : ''}`));
    return lines.join('\n')+'\n';
}
