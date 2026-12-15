'use strict';
// Offline acceptance: use the same structure, XRD and phonon modules as the UI.
// No downloads. The public reference tables and synthetic fixture are distinct.
// Source details, assumptions and tolerances: docs/ui-science-reference.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const workbench = import('../web/structure/new-structure.mjs');
const powder = import('../web/structure/powder-xrd.mjs');
const bragg = (d, lambda) => 360 / Math.PI * Math.asin(lambda / (2 * d));

function within(value, expected, tolerance, label) {
    const diff = Math.abs(value - expected);
    assert.ok(diff <= tolerance, label + ': ' + value + ' vs ' + expected + ' (tolerance ' + tolerance + ')');
    return diff;
}

test('Public NBS Cu: eight measured spacings, ideal FCC geometry and exported peak table', async t => {
    // Swanson & Tatge, NBS Circular 539, vol. I (1953), Table 5, NBS column.
    // The Cu template uses the reported 3.6150 A cell. Use the *table* wavelength.
    const {newStructureTemplate, buildNewStructure} = await workbench;
    const {simulatePowderXrd, xrdData} = await powder;
    const frame = buildNewStructure(newStructureTemplate('fcc')).frame;
    const before = structuredClone(frame);
    const wavelength = 1.5405;
    const result = simulatePowderXrd(frame, {wavelength, min:10, max:150});
    const rows = xrdData(result, 'peaks').trim().split('\n').filter(s => !s.startsWith('#'));
    assert.deepEqual(rows.shift().split('\t').slice(0, 6), ['2theta_deg','d_A','h','k','l','multiplicity']);
    const lines = [['111',2.088],['200',1.808],['220',1.278],['311',1.0900],
        ['222',1.0436],['400',0.9038],['331',0.8293],['420',0.8083]];
    assert.equal(rows.length, lines.length);
    assert.equal(result.peaks.length, lines.length);
    let maxObserved = 0, maxIdeal = 0, maxTheta = 0;
    for (const [i, [family, observed]] of lines.entries()) {
        const [angle, d, h, k, l] = rows[i].split('\t').slice(0, 5).map(Number);
        assert.equal([h,k,l].join(''), family);
        const ideal = 3.615 / Math.sqrt(h*h + k*k + l*l);
        maxObserved = Math.max(maxObserved, within(d, observed, 0.001, family + ' NBS d/A'));
        maxIdeal = Math.max(maxIdeal, within(d, ideal, 1e-12, family + ' cubic d/A'));
        maxTheta = Math.max(maxTheta, within(angle, bragg(ideal, wavelength), 1e-10, family + ' ideal 2theta/deg'));
    }
    assert.deepEqual(frame, before);
    t.diagnostic('Cu: 8 lines; max |d-NBS| A = ' + maxObserved +
        '; max |d-cubic| A = ' + maxIdeal + '; max |2theta-Bragg| deg = ' + maxTheta);
});

test('Public tenorite CuO: independent full signed hkl census and monoclinic metric', async t => {
    // Handbook of Mineralogy, Tenorite; Babkevich (2012), section 6.5.
    const {buildNewStructure} = await workbench;
    const {simulatePowderXrd} = await powder;
    const a = 4.6837, b = 3.4226, c = 5.1288, beta = 99.54, wavelength = 1.5406;
    const frame = buildNewStructure({group:15, lengths:[a,b,c], angles:[90,beta,90],
        sites:[{element:'Cu',position:[.25,.25,0]},{element:'O',position:[0,.4184,.25]}]}).frame;
    for (const element of ['Cu','O']) assert.equal(frame.atoms.filter(x => x.element === element).length, 4);
    const result = simulatePowderXrd(frame, {wavelength, min:10, max:90});
    const sin = Math.sin(beta * Math.PI / 180), cos = Math.cos(beta * Math.PI / 180);
    // Closed-form monoclinic d spacing; no calls to production geometry helpers,
    // structure factors, symmetry-expansion loop or reciprocal-vector enumeration.
    // |index| <= max(a,b,c) * 2 sin(45 deg) / lambda < 5. Enumerate both signs.
    const expected = new Map();
    for (let h=-5; h<=5; h++) for (let k=-5; k<=5; k++) for (let l=-5; l<=5; l++) {
        if (!(h || k || l) || (h+k)%2 || (k===0 && l%2)) continue;
        const invD2 = ((h/a)**2 + (l/c)**2 - 2*h*l*cos/(a*c))/(sin*sin) + (k/b)**2;
        const d = 1 / Math.sqrt(invD2);
        if (d < wavelength / 2) continue;
        const theta2 = bragg(d, wavelength);
        if (theta2 >= 10 && theta2 <= 90) expected.set([h,k,l].join(), {d, theta2});
    }
    const n = expected.size;
    const angles = new Set([...expected.values()].map(x => x.theta2.toFixed(7)));
    assert.equal(result.peaks.length, angles.size);
    let maxD = 0, maxTheta = 0;
    for (const peak of result.peaks) {
        assert.equal(peak.multiplicity, peak.hkls.length);
        for (const hkl of peak.hkls) {
            const key = hkl.join();
            assert.ok(expected.has(key), 'unexpected, extinct or duplicated hkl: ' + key);
            const {d, theta2} = expected.get(key);
            maxD = Math.max(maxD, within(peak.d, d, 1e-12, key + ' monoclinic d/A'));
            maxTheta = Math.max(maxTheta, within(peak.twoTheta, theta2, 1e-10, key + ' Bragg 2theta/deg'));
            expected.delete(key);
        }
    }
    assert.deepEqual([...expected.keys()], []);
    t.diagnostic('CuO: ' + angles.size + ' lines / ' + n + ' signed reflections; max |delta d| A = ' +
        maxD + '; max |delta 2theta| deg = ' + maxTheta);
});

test('Hand-computable fixture only: equal eigenvectors, unequal masses and missing vector guard', async t => {
    const {parsePhonopy} = await import('../web/structure/phonon-data.mjs');
    const {qParticipation} = await import('../web/structure/phonon-participation.mjs');
    const data = parsePhonopy(fs.readFileSync(path.join(__dirname, '../docs/examples/phonons/band.yaml'), 'utf8'));
    // First mode: two equal x components, masses 1 and 4. Squared displacement
    // shares are 4/5 and 1/5. PR = 1 / (2 * ((4/5)^2 + (1/5)^2)) = 25/34.
    assert.deepEqual(data.structure.points.map(p => p.mass), [1,4]);
    assert.deepEqual([...data.qs[0].modes[0].vector], [1,0,0,0,0,0,1,0,0,0,0,0]);
    const motion = qParticipation(data, 0, 'motion')[0];
    const eigen = qParticipation(data, 0, 'eigen')[0];
    within(motion.peak, 4/5, 1e-12, 'motion: largest share');
    within(motion.pr, 25/34, 1e-12, 'motion PR');
    within(eigen.pr, 1, 1e-12, 'eigenvector PR');
    assert.throws(() => qParticipation({...data, vectors:false}, 0, 'motion'), {issue:'noVectors'});
    t.diagnostic('Hand fixture only: motion PR = ' + motion.pr + '; eigenvector PR = ' + eigen.pr);
});
