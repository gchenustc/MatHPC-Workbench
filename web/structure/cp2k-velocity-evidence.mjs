// Native CP2K 9.1 and 2026.2: md_energies.F uses md_ener%epot for velocity XMOL.
// motion_utils.F prints XYZ time/energy as F*.3/F*.10 and .ener as F*.6/F*.9.
// https://github.com/cp2k/cp2k/blob/v9.1.0/src/motion/md_energies.F#L354-L403
// https://github.com/cp2k/cp2k/blob/v9.1.0/src/motion_utils.F#L374-L385
export function cp2kFixedDecimal(token,places) {
  if (typeof token!=='string' || token.length>40) return null;
  const parts=/^([+-]?)(\d+)\.(\d+)$/.exec(token);
  if (!parts || parts[3].length!==places) return null;
  return BigInt((parts[1]==='-' ? '-' : '')+parts[2]+parts[3]);
}

export function cp2kNativeVelocityPair(xyz,ener) {
  const a=cp2kFixedDecimal(xyz?.time,3), b=cp2kFixedDecimal(ener?.time,6),
    c=cp2kFixedDecimal(xyz?.potential,10), d=cp2kFixedDecimal(ener?.potential,9);
  if ([a,b,c,d].some(n=>n===null)) return 'unknown';
  // Compare original rounding intervals at twice the finer printed scale.
  // At most (0.5*10^-3 + 0.5*10^-6) fs or (0.5*10^-10 + 0.5*10^-9) Ha.
  const time=2n*(1000n*a-b),energy=2n*(c-10n*d);
  if (time>1001n || time< -1001n) return 'time';
  if (energy>11n || energy< -11n) return 'energy';
  return 'ener';
}

export function cp2kNativeVelocityFormat(xyz,ener) {
  return cp2kFixedDecimal(xyz?.time,3)!==null && cp2kFixedDecimal(ener?.time,6)!==null;
}
