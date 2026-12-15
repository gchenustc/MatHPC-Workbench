'use strict';
// NIST SRM 640f (22.5 °C): certified lattice parameter, informational computed lines.
// https://tsapps.nist.gov/srmext/certificates/archives/640f.pdf (pp. 1, 3)
// No experimental intensities, calibration, fitting or network requests.
const test = require('node:test');
const assert = require('node:assert/strict');
const a = 5.431144, wavelength = 1.5405929; // Å
const table = [
    ['111',28.441], ['220',47.301], ['311',56.120], ['400',69.127],
    ['331',76.373], ['422',88.026], ['511',94.947], ['440',106.702],
    ['531',114.085], ['620',127.535], ['533',136.882]
];
const window = {wavelength, min:25, max:140};

async function silicon(hall=526) {
    const {buildNewStructure} = await import('../web/structure/new-structure.mjs');
    const site = hall===526 ? '1/8' : 0;
    return buildNewStructure({group:227, hall, lengths:[a,a,a], angles:[90,90,90],
        sites:[{element:'Si',position:[site,site,site]}]}).frame;
}

// Independent of the engine's structure factors and reciprocal vector search.
// For the ideal diamond basis, fcc extinctions remove mixed parity and the
// (1/4,1/4,1/4) shift cancels the even h+k+l = 4m+2 reflections.
const angle = n => Math.acos(1 - wavelength**2*n/(2*a*a))*180/Math.PI;
function signedReflections() {
    const groups = new Map(), bound = Math.ceil(2*a/wavelength);
    for (let h=-bound; h<=bound; h++) for (let k=-bound; k<=bound; k++) for (let l=-bound; l<=bound; l++) {
        const indices = [h,k,l], n = h*h+k*k+l*l;
        const allowed = indices.every(v => v%2!==0) ||
            (indices.every(v => v%2===0) && (h+k+l)%4===0);
        if (!allowed || !n || n>(2*a/wavelength)**2) continue;
        const t = angle(n);
        if (t<window.min || t>window.max) continue;
        if (!groups.has(n)) groups.set(n,new Set());
        groups.get(n).add(indices.join(' '));
    }
    return groups;
}
for (const hall of [525,526]) test('NIST 640f Si: new crystal (Hall '+hall+') to XRD and TSV', async t => {
    const {simulatePowderXrd,xrdData} = await import('../web/structure/powder-xrd.mjs');
    const frame = await silicon(hall), before = structuredClone(frame);
    assert.equal(frame.atoms.length,8);
    const calc = simulatePowderXrd(frame,window);
    const rows = xrdData(calc,'peaks').trim().split('\n')
        .filter(s => !s.startsWith('#')).slice(1).map(s => s.split('\t'));
    const groups = signedReflections();
    assert.equal(groups.size,table.length);
    assert.equal(calc.peaks.length,table.length);
    assert.equal(rows.length,table.length);
    let printedError=0, angularError=0, spacingError=0, count=0;
    for (const [i,[hkl,printed]] of table.entries()) {
        const n = [...hkl].reduce((sum,v) => sum+v*v,0);
        const theta2 = angle(n), d = a/Math.sqrt(n), expected = groups.get(n);
        const peak = calc.peaks[i], row = rows[i];
        assert.ok(expected.has([...hkl].join(' ')),hkl);
        assert.equal(peak.multiplicity,expected.size);
        assert.equal(+row[5],expected.size);
        const exported = row[7].split('; ');
        assert.equal(exported.length,expected.size);
        assert.deepEqual(new Set(peak.hkls.map(v => v.join(' '))),expected);
        assert.deepEqual(new Set(exported.map(s => s.slice(1,-1))),expected);
        count+=expected.size;
        printedError=Math.max(printedError,Math.abs(printed-peak.twoTheta),Math.abs(printed-theta2));
        angularError=Math.max(angularError,Math.abs(peak.twoTheta-theta2),Math.abs(+row[0]-theta2));
        spacingError=Math.max(spacingError,Math.abs(peak.d-d),Math.abs(+row[1]-d));
    }
    t.diagnostic(JSON.stringify({count,printedError,angularError,spacingError}));
    assert.equal(count,238);
    assert.ok(printedError<=0.0005); // half of the last printed digit, not an instrument tolerance
    assert.ok(angularError<=1e-10);
    assert.ok(spacingError<=1e-12);
    assert.deepEqual(frame,before);
});

test('Si (620): a one-degree decimal window is valid but smaller spans are not', async () => {
    const {simulatePowderXrd} = await import('../web/structure/powder-xrd.mjs');
    const frame = await silicon();
    const scan = (min,max) => simulatePowderXrd(frame,{min,max,wavelength,tr:(_,en)=>en});
    for (const [min,max] of [[127.2,128.2],[127.3,128.3],[127,128]]) {
        const calc = scan(min,max);
        assert.equal(calc.peaks.length,1);
        assert.equal(calc.profile.length,51);
        assert.ok(Math.abs(calc.peaks[0].twoTheta-angle(40))<=1e-10);
    }
    // Hand-constructed boundary inputs, not NIST measurements.
    assert.throws(() => scan(127.2,128.199999),/at least 1/);
    assert.throws(() => scan(127.2,128.1999999999999),/at least 1/);
    assert.throws(() => scan(0.1,1.099999999999),/at least 1/);
});
