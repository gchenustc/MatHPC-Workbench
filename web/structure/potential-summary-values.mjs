// Present only typed, recorded values. Archived tables can reorder their columns.
export const bounded=(n,min=1,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
export const recorded=(n,unit)=>Number.isFinite(n)?Number(n.toPrecision(10))+' '+unit:null;
export const preview=(xs,n)=>xs.slice(0,n).join(' · ')+(xs.length>n?' … +'+(xs.length-n):'');

export function columnsOf(table,keys){
  const {columns,rows}=table??{};
  if(!Array.isArray(columns)||!Array.isArray(rows)||rows.length!==1||
      !Array.isArray(rows[0])||rows[0].length!==columns.length||new Set(columns).size!==columns.length)return [];
  return keys.map(key=>rows[0][columns.indexOf(key)]);
}
