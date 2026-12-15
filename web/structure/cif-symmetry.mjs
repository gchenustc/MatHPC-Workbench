// CIF uses column fractional coordinates: x' = W x + w, modulo unit translations.
const AXES = [0, 1, 2];
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const ZERO = [0, 0, 0];
const TRANSLATION_TOLERANCE = 1e-6;
const SITE_TOLERANCE = 2e-6;
// Bins are wider than 2 × tolerance, so only the nearer face per axis
// can lead to a match. Three 17-bit bin indices fit exactly in a JS number.
const SITE_BINS = 2 ** 17;
const wrap = value => {
    const reduced = value - Math.floor(value);
    return reduced === 1 ? 0 : reduced;
};
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const matrixKey = matrix => matrix.flat().join(',');
const idKey = matrixKey(IDENTITY);

function closePeriodic(a, b, tolerance) {
    return AXES.every(i => {
        const delta = a[i] - b[i];
        return Math.abs(delta - Math.round(delta)) <= tolerance;
    });
}

function parseAxis(text) {
    const terms = /([+-]?)(?:(?:([1-8])\*?)?([xyz])|(\d{1,9})\/(\d{1,9})|((?:\d{1,9}(?:\.\d{1,12})?|\.\d{1,12})))/gy;
    const row = [0, 0, 0];
    let offset = 0, position = 0;
    while (position < text.length) {
        const match = terms.exec(text);
        if (!match || (position && !match[1])) throw new Error('Unsupported CIF symmetry expression');
        const [, sign, coefficient, variable, numerator, denominator, decimal] = match;
        const direction = sign === '-' ? -1 : 1;
        if (variable) row['xyz'.indexOf(variable)] += direction * Number(coefficient || 1);
        else {
            if (denominator !== undefined && Number(denominator) === 0) throw new Error('Zero denominator in CIF symmetry operation');
            const translation = denominator === undefined ? Number(decimal) : Number(numerator) / Number(denominator);
            offset += direction * wrap(translation);
        }
        position = terms.lastIndex;
    }
    if (!position || row.some(n => Math.abs(n) > 8)) throw new Error('Invalid CIF symmetry coordinate');
    return {row, offset:wrap(offset)};
}

function determinant([[a,b,c],[d,e,f],[g,h,i]]) {
    return a*(e*i - f*h) - b*(d*i - f*g) + c*(d*h - e*g);
}

function parseOperation(value) {
    if (value.length > 256) throw new RangeError('CIF symmetry operation is too long');
    const coordinates = value.toLowerCase().replace(/[\t\r\n ]/g, '').split(',');
    if (coordinates.length !== 3) throw new Error('CIF symmetry operation requires three coordinates');
    const axes = coordinates.map(parseAxis);
    const matrix = axes.map(axis => axis.row);
    if (Math.abs(determinant(matrix)) !== 1) throw new Error('CIF symmetry matrix must have determinant +1 or -1');
    return {matrix, vector:axes.map(axis => axis.offset)};
}

function checkMetric(matrix, cell) {
    const largest = Math.max(...cell.flat().map(Math.abs));
    const basis = cell.map(row => row.map(value => value / largest));
    const transformed = AXES.map(i => AXES.map(j => dot(basis.map(row => row[j]), matrix.map(row => row[i]))));
    for (const i of AXES) for (const j of AXES.slice(i)) {
        const expected = dot(basis[i], basis[j]);
        const scale = Math.sqrt(dot(basis[i], basis[i]) * dot(basis[j], basis[j]));
        if (!(Math.abs(dot(transformed[i], transformed[j]) - expected) <= 5e-4 * scale)) {
            throw new Error('CIF symmetry operation is incompatible with the declared unit cell');
        }
    }
}

const CENTRING = {
    P: [ZERO], A: [ZERO, [0, .5, .5]], B: [ZERO, [.5, 0, .5]], C: [ZERO, [.5, .5, 0]],
    I: [ZERO, [.5, .5, .5]], F: [ZERO, [0, .5, .5], [.5, 0, .5], [.5, .5, 0]]
};

export function validateCifOperations(entries, cell, declarations) {
    if (!entries.length || entries.length > 384) throw new RangeError('CIF requires 1 to 384 explicit symmetry operations');
    if (declarations.count !== undefined && entries.length !== declarations.count) {
        throw new Error(`CIF symmetry lists ${entries.length} operations but declares ${declarations.count}`);
    }
    const matrices = new Map();
    const operations = entries.map(entry => {
        let operation;
        try { operation = parseOperation(entry.value); }
        catch (error) { throw new Error(`CIF symmetry operation ${entry.id}: ${error.message}`); }
        const key = matrixKey(operation.matrix);
        if (!matrices.has(key)) {
            checkMetric(operation.matrix, cell);
            matrices.set(key, []);
        }
        const matching = matrices.get(key);
        if (matching.some(other => closePeriodic(operation.vector, other.vector, TRANSLATION_TOLERANCE))) {
            throw new Error(`Duplicate CIF symmetry operation ${entry.id}`);
        }
        const result = {...operation, id:entry.id};
        matching.push(result);
        return result;
    });
    const translations = matrices.get(idKey) ?? [];
    const identity = translations.find(op => closePeriodic(op.vector, ZERO, TRANSLATION_TOLERANCE));
    if (!identity) throw new Error('CIF symmetry operation list is missing the identity x,y,z');
    if (declarations.identity && operations.length !== 1) throw new Error('CIF symmetry operations disagree with the declared P1 space group');
    if (declarations.nonIdentity && operations.length === 1) throw new Error('CIF non-P1 symmetry operation list is incomplete');
    if (declarations.inversion && (operations.length !== 2 || !matrices.has('-1,0,0,0,-1,0,0,0,-1'))) {
        throw new Error('CIF symmetry operations disagree with the declared P-1 space group');
    }
    const centring = CENTRING[declarations.centring];
    if (centring && (translations.length !== centring.length ||
        !centring.every(shift => translations.some(op => closePeriodic(op.vector, shift, TRANSLATION_TOLERANCE))))) {
        throw new Error('CIF lattice-centring translations disagree with the declared space group');
    }
    // The CIF operation loop is a complete group. Do not expand incomplete lists as generators.
    for (const a of operations) for (const b of operations) {
        const rows = AXES.map(i => AXES.map(j => dot(a.matrix[i], b.matrix.map(row => row[j]))));
        const candidates = matrices.get(matrixKey(rows));
        const vector = AXES.map(i => dot(a.matrix[i], b.vector) + a.vector[i]);
        if (!candidates?.some(op => closePeriodic(op.vector, vector, TRANSLATION_TOLERANCE))) {
            throw new Error(`CIF symmetry operation list is not closed (operations ${a.id} and ${b.id})`);
        }
    }
    return [identity, ...operations.filter(op => op !== identity)];
}

// Both paths compare wrapped fractional coordinates with the same periodic tolerance.
// The index is disposable: P1 input coordinates are never wrapped in the source frame.
function createCifSiteIndex() {
    const bins = new Map();
    const key = (x, y, z) => (x * SITE_BINS + y) * SITE_BINS + z;
    const adjacent = n => {
        const value = n * SITE_BINS, index = Math.floor(value);
        return [index, (index + (value - index < .5 ? SITE_BINS - 1 : 1)) % SITE_BINS];
    };
    return image => {
        const {fractional} = image;
        const [xs, ys, zs] = fractional.map(adjacent);
        for (const x of xs) for (const y of ys) for (const z of zs) {
            const existing = bins.get(key(x, y, z))?.find(other => closePeriodic(other.fractional, fractional, SITE_TOLERANCE));
            if (existing) return existing;
        }
        const bin = key(xs[0], ys[0], zs[0]);
        if (!bins.has(bin)) bins.set(bin, []);
        bins.get(bin).push(image);
    };
}

export function hasCoincidentCifSites(sites) {
    const insert = createCifSiteIndex();
    return sites.some(site => insert({fractional:site.fractional.map(wrap)}));
}

/** Deduplicate special-position images within a site, and flag coincident distinct sites. */
export function expandCifSites(sites, operations, maxAtoms) {
    if (sites.length * operations.length > 16 * maxAtoms) throw new RangeError('CIF symmetry expansion exceeds the work limit');
    const insert = createCifSiteIndex(), images = [];
    for (const site of sites) {
        const before = images.length;
        const position = site.fractional.map(wrap);
        for (const op of operations) {
            const fractional = op.matrix.map((row, i) => wrap(dot(row, position) + op.vector[i]));
            const image = {site, fractional, operation:op.id};
            const existing = insert(image);
            if (existing) {
                if (existing.site !== site) throw new Error(`CIF sites ${existing.site.name} and ${site.name} overlap after symmetry expansion`);
                continue;
            }
            if (images.length >= maxAtoms) throw new RangeError(`CIF expansion exceeds the ${maxAtoms} atom limit`);
            images.push(image);
        }
        checkCifMultiplicity(site, images.length - before, operations.length);
    }
    return images;
}

export function checkCifMultiplicity(site, generated, operationCount = 1) {
    if (site.multiplicity !== undefined && site.multiplicity !== generated) {
        throw new Error(`CIF site ${site.name} declares multiplicity ${site.multiplicity} but symmetry gives ${generated} positions`);
    }
    if (site.order !== undefined && site.order * generated !== operationCount) {
        throw new Error(`CIF site ${site.name} declares a site-symmetry order that disagrees with the generated positions`);
    }
    // The old alias has also been used for site-symmetry order in deposited CIFs.
    if (site.legacyMultiplicity !== undefined && site.legacyMultiplicity !== generated &&
        site.legacyMultiplicity * generated !== operationCount) {
        throw new Error(`CIF site ${site.name} has an inconsistent legacy symmetry multiplicity`);
    }
}
