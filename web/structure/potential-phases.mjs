// Compare converged phases with the same reduced composition. Input energies
// are total eV, volumes Å^3, and pressures GPa (compression positive).
const GPaA3ToEV = 0.006241509074460763;
const TIE_EV_ATOM = 1e-10;
const finite = n => typeof n === 'number' && Number.isFinite(n);
const integer = n => Number.isSafeInteger(n) && n >= 0;

function reducedComposition(value) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return null;
  const entries = Object.entries(value);
  if (!entries.length || entries.some(([key, count]) =>
    !/^[A-Z][a-z]?$/.test(key) || !Number.isSafeInteger(count) || count <= 0)) return null;
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const divisor = entries.reduce((d, [, count]) => gcd(d, count), 0);
  const sorted = entries.sort(([a], [b]) => a.localeCompare(b));
  const atoms = sorted.reduce((sum, [, count]) => sum + count, 0);
  if (!Number.isSafeInteger(atoms)) return null;
  return { key: sorted.map(([element, count]) => `${element}:${count / divisor}`).join('|'), atoms };
}

/**
 * Build numeric phase and lower-envelope crossing tables from sampled data.
 * crossing kind: 1 = linearly bracketed between adjacent fully sampled grid
 * points; 2 = exact degeneracy at a sampled pressure. Incomplete grid points,
 * duplicate phase/pressure samples and unconverged phases never get interpolated.
 */
export function phaseComparison(samples) {
  if (!Array.isArray(samples)) throw new TypeError('samples must be an array');
  const groups = new Map();
  for (const [index, sample] of samples.entries()) {
    const reduced = reducedComposition(sample?.composition);
    if (!reduced || !integer(sample.phase) || !integer(sample.frame) || !finite(sample.pressure) ||
        !finite(sample.energy) || !finite(sample.volume) || sample.volume <= 0 ||
        typeof sample.converged !== 'boolean') continue;
    let group = groups.get(reduced.key);
    if (!group) groups.set(reduced.key, group = { phases: new Map(), pressures: new Set() });
    let list = group.phases.get(sample.phase);
    if (!list) group.phases.set(sample.phase, list = new Map());
    const atPressure = list.get(sample.pressure) ?? [];
    atPressure.push({ ...sample, atoms: reduced.atoms, source: index });
    list.set(sample.pressure, atPressure);
    group.pressures.add(sample.pressure);
  }

  const phaseRows = [], crossingRows = [];
  const phaseColumns = ['frame','composition_id','phase','pressure_GPa','energy_eV','volume_A3','atoms',
    'enthalpy_eV_atom','relative_eV_atom','converged','comparison_status'];
  const crossingColumns = ['frame','composition_id','phase_a','phase_b','pressure_GPa','enthalpy_eV_atom','kind'];

  for (const [composition, group] of groups) {
    const phases = [...group.phases.keys()].sort((a, b) => a - b);
    const pressures = [...group.pressures].sort((a, b) => a - b);
    const grid = new Map();
    for (const pressure of pressures) {
      const at = new Map();
      for (const phase of phases) {
        const items = group.phases.get(phase).get(pressure) ?? [];
        if (!items.length) { at.set(phase, { status: 1 }); continue; }
        if (items.length !== 1) { at.set(phase, { status: 3 }); continue; }
        const item = items[0];
        if (!item.converged) { at.set(phase, { status: 2, item }); continue; }
        const enthalpy = (item.energy + pressure * GPaA3ToEV * item.volume) / item.atoms;
        at.set(phase, { status: 0, item, enthalpy });
      }
      const complete = [...at.values()].every(value => value.status === 0);
      const minimum = complete ? Math.min(...[...at.values()].map(value => value.enthalpy)) : null;
      if (complete) for (const value of at.values()) value.relative = value.enthalpy - minimum;
      for (const phase of phases) {
        const value = at.get(phase);
        const item = value.item;
        phaseRows.push([item?.frame ?? null, null, phase, pressure,
          item?.energy ?? null, item?.volume ?? null, item?.atoms ?? null,
          value.enthalpy ?? null, value.relative ?? null,
          item ? (item.converged ? 1 : 0) : null,
          complete ? 0 : value.status === 0 ? 4 : value.status]);
      }
      grid.set(pressure, { at, complete, minimum });
    }

    // Formula strings are intentionally not table cells (DAT tables are numeric).
    const compositionId = [...groups.keys()].indexOf(composition);
    for (const row of phaseRows.slice(-phases.length * pressures.length)) row[1] = compositionId;

    // Exact sampled-grid ties on the global lower envelope.
    for (const pressure of pressures) {
      const point = grid.get(pressure);
      if (!point.complete) continue;
      const tied = phases.filter(phase => point.at.get(phase).relative <= TIE_EV_ATOM);
      for (let a = 0; a < tied.length; a++) for (let b = a + 1; b < tied.length; b++) {
        const left = point.at.get(tied[a]);
        crossingRows.push([left.item.frame, compositionId, tied[a], tied[b], pressure, point.minimum, 2]);
      }
    }
    // A transition is emitted only when the unique lower-envelope phase
    // changes across adjacent pressure samples and both endpoints are complete.
    for (let i = 0; i + 1 < pressures.length; i++) {
      const p0 = pressures[i], p1 = pressures[i + 1], a = grid.get(p0), b = grid.get(p1);
      if (!a.complete || !b.complete) continue;
      const winner = point => phases.filter(phase => point.at.get(phase).relative <= TIE_EV_ATOM);
      const wa = winner(a), wb = winner(b);
      if (wa.length !== 1 || wb.length !== 1 || wa[0] === wb[0]) continue;
      const phaseA = wa[0], phaseB = wb[0];
      const d0 = a.at.get(phaseA).enthalpy - a.at.get(phaseB).enthalpy;
      const d1 = b.at.get(phaseA).enthalpy - b.at.get(phaseB).enthalpy;
      if (!(d0 * d1 < 0)) continue;
      const pressure = p0 + (p1 - p0) * (-d0) / (d1 - d0);
      const hA = a.at.get(phaseA).enthalpy + (b.at.get(phaseA).enthalpy - a.at.get(phaseA).enthalpy) *
        ((pressure - p0) / (p1 - p0));
      crossingRows.push([a.at.get(phaseA).item.frame, compositionId, phaseA, phaseB, pressure, hA, 1]);
    }
  }
  return { tables: { phases: { columns: phaseColumns, rows: phaseRows },
    crossings: { columns: crossingColumns, rows: crossingRows } } };
}
