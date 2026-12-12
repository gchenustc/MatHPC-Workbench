// Indexed by atomic number. Covalent distances follow Cordero et al., doi:10.1039/B801115J.
const symbols = ('X H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
  'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
  'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt ' +
  'Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' ');
const colors = (`FF1493 FFFFFF D9FFFF CC80FF C2FF00 FFB5B5 909090 3050F8 FF0D0D 90E050 B3E3F5
AB5CF2 8AFF00 BFA6A6 F0C8A0 FF8000 FFFF30 1FF01F 80D1E3 8F40D4 3DFF00 E6E6E6 BFC2C7 A6A6AB 8A99C7 9C7AC7 E06633 F090A0 50D050 C88033 7D80B0 C28F8F 668F8F BD80E3 FFA100 A62929 5CB8D1
702EB0 00FF00 94FFFF 94E0E0 73C2C9 54B5B5 3B9E9E 248F8F 0A7D8C 006985 C0C0C0 FFD98F A67573 668080 9E63B5 D47A00 940094 429EB0
57178F 00C900 70D4FF FFFFC7 D9FFC7 C7FFC7 A3FFC7 8FFFC7 61FFC7 45FFC7 30FFC7 1FFFC7 00FF9C 00E675 00D452 00BF38 00AB24
4DC2FF 4DA6FF 2194D6 267DAB 266696 175487 D0D0E0 FFD123 B8B8D0 A6544D 575961 9E4FB5 AB5C00 754F45 428296
420066 007D00 70ABFA 00BAFF 00A1FF 008FFF 0080FF 006BFF 545CF2 785CE3 8A4FE3 A136D4 B31FD4 B31FBA B30DA6 BD0D87 C70066 CC0059 D1004F D90045 E00038 E6002E EB0026`).split(/\s+/);
const covalent = [null, .31,.28,1.28,.96,.84,.76,.71,.66,.57,.58,
  1.66,1.41,1.21,1.11,1.07,1.05,1.02,1.06,2.03,1.76,1.70,1.60,1.53,1.39,1.39,1.32,1.26,1.24,1.32,1.22,1.22,1.20,1.19,1.20,1.20,1.16,
  2.20,1.95,1.90,1.75,1.64,1.54,1.47,1.46,1.42,1.39,1.45,1.44,1.42,1.39,1.39,1.38,1.39,1.40,
  2.44,2.15,2.07,2.04,2.03,2.01,1.99,1.98,1.98,1.96,1.94,1.92,1.92,1.89,1.90,1.87,1.87,
  1.75,1.70,1.62,1.51,1.44,1.41,1.36,1.36,1.32,1.45,1.46,1.48,1.40,1.50,1.50,2.60,2.21,2.15,2.06,2.00,1.96,1.90,1.87,1.80,1.69];
const vdw = [null,1.20,1.40,1.82,1.53,1.92,1.70,1.55,1.52,1.47,1.54,2.27,1.73,1.84,2.10,1.80,1.80,1.75,1.88,2.75,2.31,
  null,null,null,null,null,null,null,1.63,1.40,1.39,1.87,2.11,1.85,1.90,1.85,2.02,3.03,2.49,null,null,null,null,null,null,null,1.63,1.72,1.58,1.93,2.17,2.06,2.06,1.98,2.16,3.43,2.68];
const extraVdw = {Pt:1.75,Au:1.66,Hg:1.55,Tl:1.96,Pb:2.02,Bi:2.07,Po:1.97,At:2.02,Rn:2.20,Fr:3.48,Ra:2.83,U:1.86};
const table = new Map(symbols.map((symbol, z) => [symbol, Object.freeze({symbol, z, color:'#' + (colors[z] ?? colors[0]),
  covalent:covalent[z] ?? null, vdw:vdw[z] ?? extraVdw[symbol] ?? null})]));

export function elementStyle(label) {
  const symbol = typeof label === 'string' ? label.slice(0, 1).toUpperCase() + label.slice(1).toLowerCase() : 'X';
  return table.get(symbol) ?? table.get('X');
}
export const elementSymbol=number=>symbols[number] ?? 'X';

export function displayRadius(element, mode, profile='balanced') {
  const style = elementStyle(element);
  // Fallbacks are visual only; missing radii never cause automatic bond inference.
  if (mode === 'spacefill') return style.vdw ?? (style.covalent == null ? 1.5 : style.covalent * 1.25);
  const ballStick = mode === 'ball-stick';
  // Visual scales only. Keep C/N/O distinguishable, compress the upper end
  // gently and leave room for a bond next to H. Preserve the He/Ne floor.
  if (profile!=='classic') {
    const cov=style.covalent ?? .8, lightNoble=style.z===2 || style.z===10;
    const scaled=ballStick ? .52*Math.min(.8,cov)+.355*Math.max(0,cov-.8)
      : .67*Math.min(.8,cov)+.54*Math.max(0,cov-.8);
    const floor=ballStick ? (lightNoble ? .22 : .19) : (lightNoble ? .30 : .26);
    return Math.max(scaled,floor*(style.vdw ?? 0));
  }
  // Keep light noble gases legible in ball mode using a fraction of their
  // van der Waals radius. The covalent radii used for bond inference stay intact.
  return Math.max((ballStick ? .42 : .60) * (style.covalent ?? .8), (ballStick ? .22 : .30) * (style.vdw ?? 0));
}

export const CONSTRAINTS = Object.freeze({fixed:'固定', partial:'部分固定', free:'自由', unknown:'未记录'});
export const FIXED_OUTLINE_COLOR = '#fbbf24';

export function hasFixedAxis(atom) {
  const state = constraintState(atom);
  return state === 'fixed' || state === 'partial';
}

export function constraintState(atom) {
  const flags = atom?.movable;
  if (!Array.isArray(flags) || flags.length !== 3 || flags.some(flag => typeof flag !== 'boolean')) return 'unknown';
  return flags.every(Boolean) ? 'free' : flags.some(Boolean) ? 'partial' : 'fixed';
}

export function matchingAtoms(atoms, {element = '', constraint = ''} = {}) {
  const result = [];
  atoms.forEach((atom, i) => {
    if ((!element || atom.element === element) && (!constraint || constraintState(atom) === constraint)) result.push(i);
  });
  return result;
}

export function editConstraints(atoms, indices, flags) {
  let edited = 0;
  const next = atoms.slice();
  for (const i of indices) {
    const atom = next[i];
    if (!atom || (flags ? atom.movable?.length === 3 && flags.every((flag, axis) => flag === atom.movable[axis]) : !Object.hasOwn(atom, 'movable'))) continue;
    const copy = {...atom};
    if (flags) copy.movable = flags.slice(); else delete copy.movable;
    next[i] = copy;
    edited++;
  }
  return {atoms:edited ? next : atoms, edited};
}
