import {xdatcarGrammar} from './vasp.mjs';

const {MAX_LINE, scanXdatcar, readPositions, xdatcarSource, frameOf} = xdatcarGrammar;
const CHUNK_SIZE = 1024 * 1024;
const NEED_BYTES = Symbol('need bytes');

// Split on LF bytes (which cannot occur inside a UTF-8 code point). Keep at
// most a chunk and one bounded partial line, preserving physical byte offsets
// even with UTF-8 titles, CRLF, a BOM, and boundaries inside a character.
class ByteLines {
    constructor(read, start, end, number, progress) {
        this.read = read;
        this.start = this.offset = start;
        this.end = end;
        this.number = number;
        this.progress = progress;
        this.chunk = new Uint8Array(0);
        this.chunkStart = start;
        this.cursor = 0;
        this.decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
        this.partial = '';
    }
    async fill() {
        const length = Math.min(CHUNK_SIZE, this.end - this.offset);
        const chunk = await this.read(this.offset, length);
        if (!(chunk instanceof Uint8Array) || chunk.byteLength !== length) {
            throw new Error(`XDATCAR read at byte ${this.offset} must return exactly ${length} bytes`);
        }
        this.chunkStart = this.offset;
        this.offset += length;
        this.chunk = chunk;
        this.cursor = 0;
    }
    next() {
        const {chunk, chunkStart, offset, end, decoder} = this;
        if (this.cursor === chunk.length) return offset < end ? NEED_BYTES : null;
        const newline = chunk.indexOf(10, this.cursor);
        const through = newline < 0 ? chunk.length : newline;
        const byteEnd = chunkStart + through;
        if (byteEnd - this.start > MAX_LINE) throw new RangeError(`Line ${this.number} exceeds the VASP line limit (${MAX_LINE} bytes)`);
        const continued = newline < 0 && offset < end;
        let fragment;
        try {
            fragment = decoder.decode(chunk.subarray(this.cursor, through), {stream: continued});
        } catch (err) {
            throw new Error(`Invalid UTF-8 in XDATCAR at line ${this.number}`, {cause: err});
        }
        this.cursor = through + (newline >= 0 ? 1 : 0);
        if (continued) {
            this.partial += fragment;
            return NEED_BYTES;
        }
        let text = (this.partial + fragment).replace(/\r$/, '');
        if (!this.start && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        if (text.includes('\0')) throw new Error(`Unexpected NUL in VASP text at line ${this.number}`);
        const row = {offset: this.start, end: chunkStart + this.cursor, number: this.number++, text, unterminated: newline < 0};
        this.partial = '';
        this.start = row.end;
        return row;
    }
}

async function driveBytes(parser, lines) {
    let state = parser.next();
    while (!state.done) {
        const row = lines.next();
        if (row === NEED_BYTES) {
            if (lines.offset > 0) lines.progress?.(lines.offset, lines.end);
            await lines.fill();
        } else {
            state = parser.next(row);
        }
    }
    lines.progress?.(lines.offset, lines.end);
    return state.value;
}

/** Index XDATCAR with exact random-access byte reads (maximum 1 MiB per request).
 *  getFrame(index) lazily materializes one zero-based frame; findStep(step)
 *  returns the first matching index or -1. Index progress is (bytesRead, size).
 *  Headerless input requires {text: POSCAR_or_CONTCAR, confirmSharedCell: true}.
 *  The confirmation covers every frame's cell, VASP scale and atom order.
 */
export async function openVaspStream({size,read,scanRead=read,reference,progress,indexed,cached,resume}) {
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('Invalid XDATCAR byte size');
    if (typeof read !== 'function') throw new TypeError('XDATCAR requires a byte reader');
    if (progress != null && typeof progress !== 'function') throw new TypeError('XDATCAR progress must be a function');
    const base=resume?.checkpoint;
    if (progress) progress(base?.offset || 0,size);
    let partial, first, published = 0;
    function makeSource(scan) {
      const source = xdatcarSource(scan, async (entry, warnings) => {
        const {offset, end, number, h, mode, step} = entry;
        if (first && entry === scan.index[0]) return frameOf(first, h.cell, warnings, step);
        const {atoms, end: parsedEnd} = await driveBytes(readPositions(h, mode, true, false), new ByteLines(read, offset, end, number));
        if (parsedEnd !== end) throw new Error(`XDATCAR frame ${step} no longer matches its indexed byte range; reopen the file`);
        return frameOf(atoms, h.cell, warnings, step);
      });
      const {getFrame} = source;
      return {...source,scan,async getFrame(index) { return getFrame(index); }};
    }
    const publish = () => {
        if (!partial || partial.index.length === published) return;
        published = partial.index.length;
        indexed(makeSource(partial));
    };
    const onFrame = indexed && ((scan, atoms) => {
        partial = scan;
        if (scan.index.length === 1) { first = atoms; publish(); }
    });
    const onProgress = (loaded, size) => { progress?.(loaded, size); if (indexed) publish(); };
    if (cached) return makeSource(cached);
    if (base && indexed) { published=base.count; indexed(makeSource({...resume,index:resume.index.slice(0,base.count)})); }
    const scan=await driveBytes(scanXdatcar(reference,onFrame,resume),new ByteLines(scanRead,base?.offset || 0,size,base?.number || 1,onProgress));
    return makeSource(scan);
}
