// Evidence printed by Quickstep. Deliberately exclude project/path names, grid-dependent
// tables, timings, and MPI layout. A match is limited to the fields actually reported.
const fields=[
  ['version',/^CP2K\|\s+version string:/i],
  ['spin',/^DFT\|\s+(?:Spin |Number of spin states)/i],
  ['multiplicity',/^DFT\|\s+Multiplicity\s/i],
  ['charge',/^DFT\|\s+Charge\s/i],
  ['xc',/^FUNCTIONAL\|\s+\S.*:\s*$/i],
  ['dft',/^DFT\|\s+(?:XC |Cutoffs:|gradient\s|tau\s|cutoff_smoothing_range|Self-interaction)/i],
  ['dispersion',/^vdW POTENTIAL\|/i],['hybrid',/^(?:HFX|HF)\|/i],
  ['method',/^QS\|\s+Method:/i],
  ['thresholds',/^QS\|\s+(?:Number of grid levels|Grid level progression|Density plane wave|Interaction thresholds:|eps_)/i],
  ['poisson',/^POISSON\|\s+(?:Solver|Periodicity)/i],
  ['kpoints',/^(?:KPOINTS?|KPOINTS?_SET|BRILLOUIN)\|/i],
  ['kind',/^\d+\.\s+Atomic kind:/i],
  ['basis',/^(?:Orbital|Auxiliary|Auxiliary Fit)\s+Basis Set\s/i],
  ['potential',/^(?:\S+ )?Potential information for\s/i],
  ['scf',/^eps_scf\s*:/i],
  ['occupations',/^(?:Smear(?:ing)?\s+(?:method|type)|Electronic temperature|added MOs|DFT\+U\|)/i]
];
export const essential=['spin','multiplicity','charge','xc','method','kind','basis','potential','scf'];
export function collectCondition(out,line) {
  const pair=fields.find(([,rx])=>rx.test(line));
  if(!pair)return;
  const group=out[pair[0]]??=[];
  if(group.length<4096)group.push(line.replace(/\s+/g,' '));
  else out.truncated=true;
}
export function methodCheck(a={},b={},exclude=[]){
  const missing=essential.filter(key=>!exclude.includes(key)&&(!a[key]?.length||!b[key]?.length));
  const changed=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(key=>
    !exclude.includes(key)&&JSON.stringify(a[key])!==JSON.stringify(b[key]));
  if(a.truncated||b.truncated)missing.push('truncated');
  for(const k of ['basis','potential'])if(!exclude.includes(k)&&[a,b].some(x=>x[k]?.length<x.kind?.length))missing.push(k);
  return {state:changed.length?'method-mismatch':missing.length?'method-unknown':'consistent',changed,missing:[...new Set(missing)]};
}
export function printRadius(token) {
  const [,fraction,exponent]=/^(?:\d+)(?:\.(\d*))?(?:[DE]([-+]?\d+))?$/i.exec(token)??[];
  // Half a unit of the last printed digit in Ha, expressed in Ry.
  return 10**(Number(exponent||0)-(fraction?.length??0));
}
