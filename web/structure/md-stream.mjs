import {parseXyz, parseLammps, readMdFrame} from './md.mjs';
import {xyzKindMap} from './cp2k-coordinate-source.mjs';
import {createLammpsTimeline} from './lammps-timeline.mjs';
import {createNetworkIndex} from './trajectory-clock.mjs';

const CHUNK = 1024 * 1024;
const MAX_LINE = CHUNK;
const MAX_FRAME = 64 * CHUNK;
// Match the text parser's atom and index limits; do not allocate from an unchecked count.
const MAX_ATOMS = 100_000;
const MAX_FRAMES = 100_000;
const ROW_IDS = 'XYZ has no explicit atom IDs; generated row IDs do not establish identity across frames.';
const integer = (text) => /^[+-]?\d+$/.test(text) ? Number(text) : NaN;
const item = (text) => /^ITEM:\s*(.*)$/.exec(text)?.[1] ?? null;
const lineError = (line, message) => new Error(`Line ${line}: ${message}`);
const utf8 = () => new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

async function readExact(read, offset, length) {
  const bytes = await read(offset, length);
  if (!(bytes instanceof Uint8Array) || bytes.length !== length) {
    throw new Error(`Expected exactly ${length} source bytes at offset ${offset}.`);
  }
  return bytes;
}

// Physical lines with byte ranges (not UTF-16 offsets). Keep only the unfinished
// line between chunks. CR is deferred at a boundary so a split CRLF is one line.
export async function scanLines(size, read, accept, progress, maxLine=MAX_LINE) {
  let start = 0, number = 1, carry, pendingCR = false;
  const decoder = utf8();
  function append(part) {
    if (part.length + (carry?.length ?? 0) > maxLine) {
      throw new RangeError(`Line ${number} exceeds the ${maxLine/CHUNK} MiB text line limit.`);
    }
    if (!carry?.length) return part;
    if (!part.length) return carry;
    const joined = new Uint8Array(carry.length + part.length);
    joined.set(carry);
    joined.set(part, carry.length);
    return joined;
  }
  function emit(part, end, terminated) {
    let text = decoder.decode(append(part));
    if (start === 0) text = text.replace(/^\uFEFF/, '');
    if (text.includes('\0')) throw lineError(number, 'NUL character in source text.');
    accept(text, start, end, number++, terminated);
    start = end;
    carry = undefined;
  }
  const empty = new Uint8Array(0);
  for (let offset = 0; offset < size;) {
    const bytes = await readExact(read, offset, Math.min(CHUNK, size - offset));
    let from = 0;
    if (pendingCR) {
      from = Number(bytes[0] === 10);
      emit(empty, offset + from, true);
      pendingCR = false;
    }
    for (let i = from; i < bytes.length; i++) {
      const sep = bytes[i];
      if (sep !== 10 && sep !== 13) continue;
      if (sep === 13 && i === bytes.length - 1) {
        pendingCR = true;
        break;
      }
      const after = sep === 13 && bytes[i + 1] === 10 ? i + 2 : i + 1;
      emit(bytes.subarray(from, i), offset + after, true);
      from = after;
      i = after - 1;
    }
    // The source may recycle its read buffer when the next read starts.
    carry = append(bytes.subarray(from, pendingCR ? bytes.length - 1 : bytes.length)).slice();
    offset += bytes.length;
    if (offset < size) progress?.(offset, size);
  }
  if (pendingCR || carry?.length) emit(empty, size, pendingCR);
}

async function readText(read, start, end) {
  const decoder = utf8(), parts = [];
  for (let offset = start; offset < end;) {
    const bytes = await readExact(read, offset, Math.min(CHUNK, end - offset));
    const text = decoder.decode(bytes, {stream: true});
    if (text.includes('\0')) throw new Error(`NUL character in MD text at byte offset ${offset}.`);
    parts.push(text);
    offset += bytes.length;
  }
  parts.push(decoder.decode());
  return parts.join('');
}

function copyPreview({atoms, ...metadata}) {
  // Dump and XYZ atom records contain scalar fields and flat numeric/boolean
  // vectors. Keep the general deep copy for the much smaller nested metadata.
  const frame = structuredClone(metadata);
  frame.atoms = atoms.map(atom => {
    const copy = {...atom};
    for (const field of Object.keys(atom)) {
      if (Array.isArray(atom[field])) copy[field] = atom[field].slice();
    }
    return copy;
  });
  return frame;
}

function parseFrame(text, dump, line, inheritedUnits, dumpMappings, kinds, singleRead, networkIndex) {
  const hasPrefix = inheritedUnits !== undefined;
  try {
    if (hasPrefix) text = `ITEM: UNITS\n${inheritedUnits}\n${text}`;
    if (singleRead) return readMdFrame(text, {dump, dumpMappings, kinds, dumpFields:singleRead.dumpFields});
    return dump
      ? parseLammps(text, 'lammps-dump', {dumpMappings})
      : parseXyz(text,{kinds,networkIndex});
  } catch (err) {
    const message = err.message.replace(/^(Line |Incomplete trailing (?:XYZ|LAMMPS dump) frame at line )(\d+):/,
      (_, intro, n) => `${intro}${intro === 'Line ' ? Math.max(line, Number(n) + line - 1 - (hasPrefix ? 2 : 0)) : line}:`);
    if (message === err.message) throw err;
    throw Object.assign(new (err instanceof RangeError ? RangeError : Error)(message, {cause: err}),{dumpColumns:err.dumpColumns});
  }
}

/** Index a stable UTF-8 byte source; progress(bytesRead, size) is for indexing only.
 * Accepts xyz, extxyz, or lammps-dump. getFrame(index) re-reads and validates one
 * frame, with at most 1 MiB per read (64 MiB cap on the entire frame).
 */
export async function openMdStream({size, read, scanRead=read, format, progress, indexed, requireTerminatedDump=false,recoverDumpPrefix=false,dumpMappings,reference}) {
  if (!Number.isSafeInteger(size) || size < 0 || typeof read !== 'function') throw new TypeError('Invalid MD byte source.');
  if (!['xyz', 'extxyz', 'lammps-dump'].includes(format)) throw new Error(`Unsupported streaming MD format: ${format}.`);
  const dump = format === 'lammps-dump';
  const kinds=dump?undefined:xyzKindMap(reference);
  const timeline = dump ? createLammpsTimeline() : null;
  const networkIndex = dump ? null : createNetworkIndex();
  const label = dump ? 'LAMMPS dump' : 'XYZ';
  const frames = [], steps = new Map(), warnings = new Set();
  let current, unitRange, unitText, firstTitle, sourceUnits, allAngstrom = true, allLammps = true;
  let extended = false, allIds = true, trailing = false, moreWarnings = false;
  let firstFrame, firstExplicitIds, firstColumns, stopped, published = 0;
  function publish() {
    if (!indexed || !frames.length || frames.length === published) return;
    published = frames.length;
    indexed(makeSource(true));
  }
  function warn(message) {
    const short = message.length <= 512 ? message : `${message.slice(0, 511)}…`;
    if (warnings.size < 128) warnings.add(short);
    else if (!warnings.has(short)) moreWarnings = true;
  }
  function incomplete(message) {
    if (!frames.length) throw new Error(message);
    trailing = true;
    current = undefined;
    warnings.add(`${message} Only complete frames are available.`);
  }
  function closeFrame(end, terminated) {
    const {text, start, line, ownUnits} = current;
    const inherited = dump && ownUnits === undefined ? unitRange : undefined;
    let parsed;
    try {
      parsed = parseFrame(text.join('\n') + (terminated ? '\n' : ''), dump, line, inherited && unitText,dumpMappings,kinds,undefined,networkIndex);
    } catch (err) {
      if (!terminated && /^Incomplete trailing /.test(err.message)) {
        incomplete(err.message);
        return;
      }
      throw err;
    }
    if (parsed.count !== 1 || parsed.trajectory) throw lineError(line, `Expected exactly one complete ${label} frame.`);
    if (frames.length >= MAX_FRAMES) throw new RangeError(`Structure exceeds the ${MAX_FRAMES} frame limit.`);
    if (ownUnits !== undefined) {
      unitRange = ownUnits.range;
      unitText = ownUnits.text;
    }
    if (!frames.length) {
      firstTitle = parsed.frameTitle;
      firstColumns = parsed.dumpColumns;
      sourceUnits = parsed.sourceUnits;
      if (indexed) { firstFrame = parsed.getFrame(0); firstExplicitIds = parsed.explicitIds; }
    } else if (sourceUnits !== parsed.sourceUnits) sourceUnits = undefined;
    allAngstrom &&= parsed.units === 'angstrom';
    allLammps &&= !!parsed.lammps;
    extended ||= parsed.format === 'extxyz';
    allIds &&= !!parsed.explicitIds;
    for (const warning of parsed.warnings) warn(warning);
    if (parsed.step !== undefined && !steps.has(parsed.step)) steps.set(parsed.step, frames.length);
    timeline?.append(parsed.step,parsed.time,parsed.sourceUnits,ownUnits !== undefined,
      {pbc:parsed.dumpPbc,pbcKnown:parsed.dumpPbcKnown,explicitIds:parsed.explicitIds});
    // Retain the clock extracted by the validating parser, never the title,
    // coordinates or the parser itself. Step lookups use the original index.
    frames.push({start, end, line, inherited, step: parsed.step, clock:parsed.clockAt(0)});
    current = undefined;
    if (frames.length === 1) publish();
  }
  const expect = {
    xyzComment: 'comment line', units: 'unit style', time: 'simulation time', step: 'timestep',
    countItem: 'ITEM: NUMBER OF ATOMS', count: 'atom count', boxItem: 'ITEM: BOX BOUNDS',
    box: 'box bounds', atomsItem: 'ITEM: ATOMS', prefix: 'ITEM: TIMESTEP', atoms: 'atom rows',
  };
  function count(text, line) {
    const n = integer(text);
    if (!Number.isSafeInteger(n) || n < 0) throw lineError(line, 'Invalid atom count.');
    if (n > MAX_ATOMS) throw lineError(line, `Atom count exceeds the ${MAX_ATOMS} atom per-frame limit.`);
    return n;
  }
  function accept(raw, start, end, line, terminated) {
    const text = raw.trim();
    if (!current) {
      if (!text) return;
      current = {start, line, text: [], state: dump ? 'prefix' : 'xyzCount'};
    }
    const frame = current;
    if (dump && requireTerminatedDump && !terminated) {
      incomplete(`Incomplete trailing LAMMPS dump frame at line ${frame.line}: final line has not ended.`);
      return;
    }
    if (end - frame.start > MAX_FRAME) throw new RangeError(`MD frame at line ${frame.line} exceeds the 64 MiB frame limit.`);
    const state = frame.state;
    // Trailing blank lines may be whitespace after a truncated frame, but blank
    // atom rows/header fields anywhere before more content are malformed.
    if (!text && state !== 'xyzComment') {
      frame.blankLine ??= line;
      return;
    }
    if (frame.blankLine !== undefined) throw lineError(frame.blankLine, `Expected ${expect[state]}.`);
    frame.text.push(raw);
    const section = dump ? item(text) : null;
    function need(key, next, tail = false) {
      if (section === key || (tail && section?.startsWith(`${key} `))) frame.state = next;
      else if (!terminated && (`ITEM: ${key}`.startsWith(text) || (section !== null && key.startsWith(section)))) {
        incomplete(`Incomplete trailing ${label} frame at line ${frame.line}: partial ITEM: ${key}.`);
      } else throw lineError(line, `Expected ITEM: ${key}.`);
    }
    switch (state) {
      case 'xyzCount': frame.left = count(text, line); frame.state = 'xyzComment'; break;
      case 'xyzComment':
        if (frame.left === 0) closeFrame(end, terminated);
        else frame.state = 'atoms';
        break;
      case 'prefix':
        if (section === 'UNITS') frame.state = 'units';
        else if (section === 'TIME') frame.state = 'time';
        else if (!terminated && section !== 'TIMESTEP' && (section !== null && ['UNITS', 'TIME'].some(k => k.startsWith(section)))) {
          incomplete(`Incomplete trailing ${label} frame at line ${frame.line}: partial ITEM header.`);
        } else need('TIMESTEP', 'step');
        break;
      case 'units':
        if (!/^[A-Za-z][\w-]*$/.test(text)) throw lineError(line, 'Invalid LAMMPS unit style.');
        frame.ownUnits = {range: {start, end}, text};
        frame.state = 'prefix';
        break;
      case 'time': case 'step': case 'box':
        if (section !== null) throw lineError(line, `Expected ${expect[state]} before ${text}.`);
        if (state === 'time') frame.state = 'prefix';
        else if (state === 'step') frame.state = 'countItem';
        else if (--frame.boxLeft === 0) frame.state = 'atomsItem';
        break;
      case 'countItem': need('NUMBER OF ATOMS', 'count'); break;
      case 'count': frame.left = count(text, line); frame.state = 'boxItem'; break;
      case 'boxItem': need('BOX BOUNDS', 'box', true); frame.boxLeft = 3; break;
      case 'atomsItem':
        need('ATOMS', 'atoms', true);
        if (current && frame.left === 0) closeFrame(end, terminated);
        break;
      case 'atoms':
        if (section !== null) throw lineError(line, 'Unexpected ITEM before the declared number of atoms.');
        if (--frame.left === 0) closeFrame(end, terminated);
        break;
    }
  }
  let formatError;
  try {
    await scanLines(size, scanRead, (...row)=>{
      try {accept(...row);}
      catch (error) {formatError=error;throw error;}
    }, (loaded, size) => { progress?.(loaded, size); publish(); });
  } catch (error) {
    if (!dump || !recoverDumpPrefix || !frames.length || error!==formatError) throw error;
    stopped=error;
    current=undefined;
    warn(error.message+' Only the validated prefix is available.');
  }
  if (current) incomplete(`Incomplete trailing ${label} frame at line ${current.line}: missing ${expect[current.state]}.`);
  if (!frames.length) throw new Error(`Empty ${label} input.`);
  progress?.(size, size);
  if (moreWarnings) warnings.add('Additional distinct MD frame warnings omitted from the trajectory summary.');
  return makeSource(false);
  function makeSource(pending) {
  const trajectory = pending || frames.length > 1 || trailing || Boolean(stopped);
  const summary = [...warnings];
  if (!dump && trajectory && !allIds && !summary.includes(ROW_IDS)) summary.push(ROW_IDS);
  const count = frames.length;
  // The returned closures depend only on compact byte ranges and validated metadata.
  return {
    format: dump ? 'lammps-dump' : extended ? 'extxyz' : 'xyz',
    title: dump ? label : firstTitle ?? (extended ? 'Extended XYZ' : 'XYZ'),
    count, trajectory, units: allAngstrom ? 'angstrom' : 'native',
    ...(sourceUnits && {sourceUnits}), ...(allLammps && {lammps: true}), ...(!dump && {explicitIds: allIds}),
    ...(count === 1 && frames[0].step !== undefined && {step: frames[0].step}), warnings:summary,
    ...(dump && {dumpColumns:firstColumns.slice(), unmappedDumpColumns:stopped?.dumpColumns?.slice(),indexError:stopped?.message}),
    ...(timeline && timeline.snapshot()),
    ...(networkIndex && {getNetworkSegments:networkIndex.snapshot()}),
    stepAt(index) { return Number.isInteger(index) && index >= 0 && index < count ? frames[index].step : undefined; },
    clockAt(index) {
      if (Number.isInteger(index) && index >= 0 && index < count) return {...frames[index].clock};
    },
    findStep(step) {
      const n = integer(String(step));
      const index = steps.get(n);
      return index < count ? index : -1;
    },
    async getFrame(index, options) {
      if (!Number.isInteger(index) || index < 0 || index >= count) {
        throw new RangeError(`Frame index must be between 0 and ${count - 1}.`);
      }
      if (index === 0 && firstFrame && !options?.dumpFields) {
        // Both the early preview and the final index can serve this frame.
        // Never hand a caller the cached atom, cell or per-property arrays.
        const frame = copyPreview(firstFrame);
        if (!dump && trajectory && !firstExplicitIds && !frame.warnings.includes(ROW_IDS)) frame.warnings.push(ROW_IDS);
        return frame;
      }
      const {start, end, line, inherited} = frames[index];
      const prefix = inherited && (await readText(read, inherited.start, inherited.end)).trim();
      const frame = parseFrame(await readText(read, start, end), dump, line, prefix, dumpMappings, kinds, options ?? {});
      if (!dump && trajectory && !frame.explicitIds) frame.warnings.push(ROW_IDS);
      return frame;
    },
  };
  }
}
