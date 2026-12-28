// Some VASP 5.4.4 runs print the EDIFF marker on a NELM exit even when
// both changes are large. A forced fixed iteration count is not convergence.
// https://www.vasp.at/wiki/index.php/EDIFF
export const vaspFailure=/electronic (?:self-consistency|minimization)\s+(?:(?:was |has )?not (?:been )?(?:achieved|reached|converged)|(?:has )?failed)|SCF (?:run )?(?:NOT converged|failed)|(?:EDDDAV|EDDRMM|EDDIAG|ZHEGV|ZPOTRF):\s*(?:Error|failed)|Error (?:in|with) (?:EDDDAV|EDDRMM|EDDIAG|ZHEGV|ZPOTRF)/i;
export const vaspLimit=/aborting loop because (?:NELM|maximum number)/i;
const numeric=s=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][-+]?\d+)?$/.test(s)?Number(s.replace(/[dD]/,'e')):NaN;
export function ediffSetting(line,previous){
  let result=previous;
  for(const match of line.matchAll(/\bEDIFF\s*=\s*([^;,\s!#]*)/gi)){
    const value=numeric(match[1]);
    result=result===undefined||value===result?value:NaN;
  }
  return result;
}

export function scfChange(line){
  if(!/^\s*total\s+energy-change\b/i.test(line))return;
  const pair=/^\s*total\s+energy-change\s*\(2\.\s*order\)\s*:\s*([^\s(]+)\s*\(\s*([^\s)]+)\s*\)/i.exec(line);
  if(!pair)return null;
  const values=pair.slice(1).map(numeric);
  return values.every(Number.isFinite)?values:null;
}

// Call only for an explicit marker in this electronic iteration. Short OUTCAR
// excerpts can omit diagnostics. At the limit only the two changes suffice.
export function confirmedScf(ediff,max,iteration,changes){
  if(ediff!==undefined&&!(Number.isFinite(ediff)&&ediff>0))return false;
  if(changes===null||max>0&&iteration>max)return false;
  if(changes&&ediff!==undefined)return changes.every(x=>Math.abs(x)<ediff);
  return !(max>0&&(iteration>=max||!iteration&&max===1));
}

export function confirmedBlock(block,header){
  const max=Number(/\bNELM\s*=\s*(\d+)/i.exec(header)?.[1]);
  const tolerance=ediffSetting(header);
  let iteration,changes,confirmed=false;
  for(const line of block){
    const match=/^\s*-*\s*Iteration\s+\d+\s*\(\s*(\d+)\s*\)/i.exec(line);
    if(match){iteration=+match[1];changes=undefined;confirmed=false;}
    if(vaspLimit.test(line)||vaspFailure.test(line))return false;
    const value=scfChange(line);
    if(value!==undefined)changes=value;
    if(/\baborting loop because EDIFF is reached\b/i.test(line))
      confirmed=confirmedScf(tolerance,max,iteration,changes);
  }
  return confirmed;
}
