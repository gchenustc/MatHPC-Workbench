// Keep summary and calculation on the same grammar for recorded q points,
// including Fortran exponents. Never echo the original free-form input.
export const numberToken=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/;
export function phononTriples(text,min,max,integer=false){
  if(typeof text!=='string'||text.length>2048)return null;
  const rows=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(rows.length<min||rows.length>max)return null;
  const result=[];
  for(const row of rows){
    const v=row.split(/[\s,]+/).map(x=>numberToken.test(x)?Number(x.replace(/[dD]/,'e')):NaN);
    if(v.length!==3||v.some(x=>!Number.isFinite(x)||Math.abs(x)>100||integer&&!Number.isInteger(x)))return null;
    result.push(v);
  }
  return result;
}

export function uniqueAtomRows(text,n){
  if(typeof text!=='string'||text.length>2048)return null;
  const ids=text?text.split(/[\s,]+/).map(x=>/^\d+$/.test(x)?Number(x):NaN):[];
  return new Set(ids).size===ids.length&&ids.every(i=>Number.isInteger(i)&&i>=1&&i<=n)?ids:null;
}
