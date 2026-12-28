// Node-only, no SFTP/server or fixture files: node tools/test_structure_stream.js.
const assert = require('node:assert/strict');
const MiB = 1024 * 1024;

(async () => {
    const {openVaspStream} = await import('../web/structure/vasp-stream.mjs');
    const {parseVasp} = await import('../web/structure/vasp.mjs');
    const reader = (text, options = {}) => {
        const bytes = Buffer.from(text);
        return openVaspStream({size: bytes.length, read: async (offset, length) => bytes.subarray(offset, offset + length), ...options});
    };

    const title = '含有多字节标题 🧪';
    const header = [title, '-64', '1 0 0', '0 1 0', '0 0 1', 'Na Cl', '1 1'].join('\r\n') + '\r\n';
    const block = (step, positions = '0.25 0.5 0.75\r\n0 0 0') => `Direct configuration= ${step}\r\n${positions}`;
    const common = '\ufeff' + header + block('-4') + '\r\n' + block('0010') + '\r\n' + block('0010');
    // Published sources share the append-only offsets but retain their own bounds.
    const previews=[];
    const completed=await reader(common,{indexed:source=>previews.push(source)});
    const first=previews[0];
    assert.equal(first.count,1);
    assert.equal(first.stepAt(0),-4);
    assert.equal(first.stepAt(1),undefined);
    assert.equal(first.findStep(10),-1);
    assert.equal(first.findStep(-4),0);
    await assert.rejects(first.getFrame(1),RangeError);
    assert.equal(completed.stepAt(2),10);
    assert.equal(completed.findStep(10),1);
    const single = await reader(common);
    assert.equal(single.format, 'xdatcar');
    assert.equal(single.trajectory, true);
    assert.equal(single.title, title);
    assert.equal(single.cellLayout, 'shared');
    assert.equal(parseVasp(common, 'xdatcar').cellLayout, 'shared');
    assert.equal(single.count, 3);
    assert.equal(single.findStep('+10'), 1);
    assert.equal(single.findStep('-4'), 0);
    assert.equal(single.findStep('1e1'), -1);
    assert.equal(single.findStep(999), -1);
    assert.equal((await single.getFrame(2)).step, 10);
    assert.deepEqual((await single.getFrame(0)).atoms[0].position, [1, 2, 3]);
    assert.deepEqual((await single.getFrame(0)).pbc, [true, true, true]);
    assert.deepEqual((await single.getFrame(0)).origin, [0, 0, 0]);
    assert.equal((await single.getFrame(0)).units, 'angstrom');
    for (const i of [-1, 0.5, 3]) await assert.rejects(single.getFrame(i), RangeError);

    const varying = common + '\n' + [title, '2 3 4', '2 0 0', '1 2 0', '0 0 3', 'Na Cl', '1 1',
        'Cartesian configuration= 44', '1 1 1', '   # ignore me', '2d0 2D0 2e0'].join('\n');
    const many = await reader(varying);
    const synchronous = parseVasp(varying, 'xdatcar');
    assert.equal(many.cellLayout, 'per-frame');
    assert.equal(synchronous.cellLayout, many.cellLayout);
    assert.deepEqual(many.warnings, []);
    const final = await many.getFrame(3);
    assert.deepEqual(final, synchronous.getFrame(3));
    assert.deepEqual(final.cell, [[4, 0, 0], [2, 6, 0], [0, 0, 12]]);
    assert.deepEqual(final.atoms[1].position, [4, 6, 8]);
    final.cell[0][0] = -1;
    final.atoms[1].position[0] = -1;
    assert.deepEqual(await many.getFrame(3), synchronous.getFrame(3));

    for (const tail of [
        'Direct configuration=', 'Direct configuratio', block(17, '0 0 0\r\n1 2 3e+'),
        'New title\n2e+', 'New title\n1\n1 0 0\n0 1 0\n0 0 1\nNa Cl\n1',
        [title, '1', '1 0 0', '0 1 0'].join('\n')
    ]) {
        const incomplete = await reader(common + '\n' + tail);
        assert.equal(incomplete.count, 3);
        assert.match(incomplete.warnings[0], /incomplete final XDATCAR frame/i);
        assert.equal(incomplete.cellLayout, 'shared', 'an incomplete repeated header must not become a per-frame cell');
    }
    for (const tail of [
        'Direct configuration= junk', 'Kpoints configuration= junk', 'Direct configuratio \n', 'Direct configuration= + ',
        block(17, '0 0 0\r\n1 2 3e+ '), block(17, '0 0 0\r\n1 2 3e+\n'), block(17, '0 0 0\n1e999 1'),
        'Different title\n1\n1 0 0\n0 1 0\n0 0 1\n1 Cl', 'junk', '1 2 3', '4 5 6\n5 6 7', '0 0 0\0'
    ]) await assert.rejects(reader(common + '\n' + tail));
    await assert.rejects(reader(header + 'Direct configuration= 10\r\n0 0 0'), /EOF/);
    await assert.rejects(reader(header), /No complete/);

    const invalidUtf8 = Buffer.concat([Buffer.from(common + '\n'), Buffer.from([0xc3, 0x28])]);
    await assert.rejects(reader(invalidUtf8), /invalid UTF-8/i);
    await assert.rejects(reader(header, {read: async (_, length) => new Uint8Array(length - 1)}), /exactly/);
    const readFailure = new Error('aborted reader');
    await assert.rejects(reader(header, {read: async () => { throw readFailure; }}), e => e === readFailure);
    const oversized = common + '\n#' + 'a'.repeat(65537);
    await assert.rejects(reader(oversized), /line limit/i);

    const reference = {text: header + 'Direct\r\n0 0 0\r\n0.5 0.5 0.5', confirmSharedCell: true};
    const bare = '\ufeff\n # trajectory with no header\n' + block(1) + '\r\nCartesian configuration= 7\r\n0.25 0.5 0.75\r\n0 0 0';
    const missing = e => e.code === 'XDATCAR_REFERENCE_REQUIRED' && e.cellLayout === 'missing-header' && /compatible POSCAR\/CONTCAR/.test(e.message);
    await assert.rejects(reader(bare), missing);
    await assert.rejects(reader(bare, {reference: {...reference, confirmSharedCell: false}}), missing);
    await assert.rejects(reader(bare, {reference: {...reference, text: reference.text.replace('Na Cl', 'Na fake')}}), /resolve every element/);
    assert.throws(() => parseVasp(bare, 'xdatcar'), missing);
    const withReference = await reader(bare, {reference});
    assert.equal(withReference.cellLayout, 'missing-header');
    assert.equal(parseVasp(bare, 'xdatcar', {reference}).cellLayout, 'missing-header');
    assert.match(withReference.warnings[0], /user-confirmed shared/);
    assert.deepEqual((await withReference.getFrame(0)).atoms.map(atom => atom.element), ['Na', 'Cl']);
    assert.deepEqual((await withReference.getFrame(1)).atoms[0].position, [1, 2, 3], 'Cartesian mode uses the explicit scale from the reference');
    await assert.rejects(reader(bare + '\n1 2 3', {reference}), /reference atom count/);
    await assert.rejects(reader(bare.replace('0 0 0\r\nCartesian', 'Cartesian'), {reference}), /Expected atom position/);

    // Position a multibyte comment character across the first 1 MiB boundary.
    // Every previous physical line fits under MAX_LINE; no global text decoder
    // has to be retained to locate subsequent frame coordinates correctly.
    const padLine = '#' + 'x'.repeat(65534) + '\n';
    const prefix = header + block(22) + '\n' + padLine.repeat(15);
    const padding = MiB - 1 - Buffer.byteLength(prefix);
    const boundary = await reader(prefix + '#' + 'x'.repeat(padding - 1) + '锂\r\n' + block(23));
    assert.equal(boundary.count, 2);
    assert.deepEqual((await boundary.getFrame(1)).atoms[0].position, [1, 2, 3]);

    // Virtual trajectory: >24 MiB without allocating the whole file. One frame
    // exceeds 1 MiB too. Reject any large/unexpected request in the reader.
    const atomCount = 30000, frameCount = 18;
    const largeHeader = Buffer.from(`Virtual Li trajectory\n1\n2 0 0\n0 2 0\n0 0 2\nLi\n${atomCount}\n`);
    const coordinates = Buffer.from('0.12500000000000 0.25000000000000 0.37500000000000\n'.repeat(atomCount));
    const marker = i => Buffer.from(`Direct configuration= ${String(101 + i * 3).padStart(5, '0')}\n`);
    const markerLength = marker(0).length, frameSize = markerLength + coordinates.length;
    const size = largeHeader.length + frameCount * frameSize;
    assert.ok(size > 24 * MiB);
    assert.ok(frameSize > MiB);
    let calls = [], progress = [], injected;
    const large = await openVaspStream({size, progress: (scanned, size) => progress.push([scanned, size]),
        read: async (offset, length) => {
            if (injected) throw injected;
            assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset + length <= size);
            assert.ok(length > 0 && length <= MiB);
            calls.push([offset, length]);
            const result = Buffer.allocUnsafe(length);
            let written = 0;
            while (written < length) {
                const position = offset + written;
                let segment, within;
                if (position < largeHeader.length) {
                    segment = largeHeader;
                    within = position;
                } else {
                    const relative = position - largeHeader.length;
                    within = relative % frameSize;
                    if (within < markerLength) segment = marker(Math.floor(relative / frameSize));
                    else { segment = coordinates; within -= markerLength; }
                }
                const lengthHere = Math.min(length - written, segment.length - within);
                segment.copy(result, written, within, within + lengthHere);
                written += lengthHere;
            }
            return result;
        }});
    assert.equal(large.count, frameCount);
    assert.equal(calls.length, Math.ceil(size / MiB));
    for (const [i, [offset, length]] of calls.entries()) {
        assert.equal(offset, i * MiB);
        assert.equal(length, Math.min(MiB, size - offset));
    }
    assert.deepEqual(progress[0], [0, size]);
    assert.deepEqual(progress.at(-1), [size, size]);
    assert.equal(progress.length, calls.length + 1);
    const index = 16;
    calls = [];
    const frame = await large.getFrame(index);
    assert.equal(frame.step, 101 + index * 3);
    assert.equal(large.findStep(frame.step), index);
    assert.equal(frame.atoms.length, atomCount);
    assert.deepEqual(frame.atoms.at(-1), {id: atomCount, element: 'Li', position: [0.25, 0.5, 0.75]});
    const offset = largeHeader.length + index * frameSize + markerLength;
    assert.deepEqual(calls, [[offset, MiB], [offset + MiB, coordinates.length - MiB]], 'only the requested coordinate byte range is reread');
    injected = readFailure;
    await assert.rejects(large.getFrame(0), e => e === readFailure);
    console.log(`XDATCAR streaming tests passed (${(size / MiB).toFixed(2)} MiB virtual file; reads capped at 1 MiB).`);
})().catch(error => { console.error(error); process.exitCode = 1; });
