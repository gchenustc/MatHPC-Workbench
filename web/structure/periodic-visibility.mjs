import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';

const zero=[0,0,0];
const plus=(a,b)=>a.map((n,i)=>n+b[i]);
const atomKey=(atom,shift)=>JSON.stringify([String(atom.id),atom.element,...shift]);
export const visibilityAtomKey=atom=>JSON.stringify([String(atom.id),atom.element]);
const recordKey=record=>JSON.stringify(record.kind==='atom' ? record.atoms : record.atoms.slice().sort());
const validRecord=record=>['atom','bond'].includes(record?.kind) && ['keep','hide'].includes(record.state) &&
  Array.isArray(record.atoms) && record.atoms.length===(record.kind==='atom' ? 1 : 2) && record.atoms.every(key=>{
    if (typeof key!=='string' || key.length>160) return false;
    try {const row=JSON.parse(key);return Array.isArray(row) && row.length===5 && row.slice(2).every(Number.isSafeInteger);}
    catch {return false;}
  });

export function createPeriodicVisibility() {
  let frame,sourceOutside,picked,recordsCache,viewCache;
  const invalidate=()=>{recordsCache=viewCache=undefined;};
  const overrides=new Map();
  function setFrame(value) {
    if (value===frame) return;
    frame=value;sourceOutside=new Set();viewCache=undefined;
    if (!frame?.cell) return;
    try {
      const transform=coordinateTransform(frame.cell,frame.origin);
      for (const [i,atom] of frame.atoms.entries()) {
        if (transform.toFractional(atom.position).some(x=>x< -1e-6 || x>1+1e-6)) sourceOutside.add(i);
      }
    } catch { /* Skip bounds when the cell cannot be inverted. */ }
  }
  const outside=(index,shift)=>shift.some(Boolean)||sourceOutside?.has(index);
  function atom(index,shift=zero) {
    const source=frame?.atoms[index];
    if (!frame?.cell || !source || !outside(index,shift)) return undefined;
    return {kind:'atom',atoms:[atomKey(source,shift)],label:(source.element || 'X')+' · ID '+source.id+' · ['+shift.join(', ')+']'};
  }
  function bond(item,shift=zero) {
    const a=frame?.atoms[item.i],b=frame?.atoms[item.j],target=plus(shift,item.shift);
    if (!frame?.cell || !a || !b || !outside(item.i,shift) && !outside(item.j,target)) return undefined;
    return {kind:'bond',atoms:[atomKey(a,shift),atomKey(b,target)],
      label:(a.element || 'X')+' '+a.id+' ['+shift.join(', ')+'] – '+(b.element || 'X')+' '+b.id+' ['+target.join(', ')+']'};
  }
  function view(only) {
    if (viewCache?.only===only) return viewCache.view;
    const retained=new Set(),keptAtoms=new Set(),requested=new Map(),requiredIds=new Set(),periodic=knownPeriodicAxes(frame);
    for (const record of overrides.values()) if (record.state==='keep') for (const key of record.atoms) {
      retained.add(key);
      if (record.kind==='atom') keptAtoms.add(key);
      const [id,element,...shift]=JSON.parse(key);
      if (shift.some(Boolean) && shift.every((n,i)=>n===0 || periodic[i])) {
        requested.set(shift.join(','),shift);requiredIds.add(JSON.stringify([id,element]));
      }
    }
    const required=new Set(requiredIds.size ? frame.atoms.flatMap((item,i)=>requiredIds.has(JSON.stringify([String(item.id),item.element])) ? [i] : []) : []);
    const result={
      images:[...requested.values()].map(shift=>({shift,delta:[0,1,2].map(j=>shift.reduce((sum,n,i)=>sum+n*frame.cell[i][j],0))}))
        .filter(({delta})=>delta.every(Number.isFinite)),
      required,
      keptAtom(index,shift) {
        return keptAtoms.size>0 && keptAtoms.has(atomKey(frame.atoms[index],shift));
      },
      focusAtom(index,shift) {
        return picked?.kind==='atom' && picked.atoms[0]===atomKey(frame.atoms[index],shift);
      },
      atom(index,shift,retainedOnly=false) {
        const source=frame?.atoms[index];
        if (!source) return true;
        if (!overrides.size) return !outside(index,shift) || !only && !retainedOnly;
        const key=atomKey(source,shift),state=overrides.get(JSON.stringify([key]))?.state;
        if (state==='hide') return false;
        return !outside(index,shift) || !only && !retainedOnly || retained.has(key);
      },
      keptBond(item,shift) {
        const record=bond(item,shift);
        return Boolean(record && overrides.get(recordKey(record))?.state==='keep');
      },
      bond(item,shift,retainedOnly=false) {
        const record=bond(item,shift);
        if (!record) return true;
        const state=overrides.get(recordKey(record))?.state;
        return state!=='hide' && (!only && !retainedOnly || state==='keep');
      }
    };
    viewCache={only,view:result};
    return result;
  }
  function records() {
    if (recordsCache) return recordsCache;
    const entries=[...overrides.values()], primary=new Map(), mirrors=new Map();
    let keptAtoms=0, hiddenCount=0;
    for (const record of entries) {
      if (record.state==='hide') hiddenCount++;
      if (record.kind!=='atom') continue;
      if (record.state==='keep') { keptAtoms++; continue; }
      const [id,element,...shift]=JSON.parse(record.atoms[0]);
      if (shift.some(Boolean)) {
        const key=visibilityAtomKey({id,element});
        if (!mirrors.has(key)) mirrors.set(key,[]);
        mirrors.get(key).push(record);
      } else {
        if (!primary.has(id)) primary.set(id,new Set());
        primary.get(id).add(element);
      }
    }
    recordsCache={entries,primary,mirrors,keptAtoms,hiddenCount};
    return recordsCache;
  }
  function set(record,state) {
    if (!record || !['keep','hide'].includes(state)) return false;
    const key=recordKey(record);
    if (overrides.get(key)?.state===state) return false;
    overrides.set(key,{...record,state});
    invalidate();
    return true;
  }
  return {setFrame,atom,bond,view,isOutside:outside,
    select(record) {picked=record;},
    picked:()=>picked,
    entries:()=>records().entries,
    records,
    hiddenPrimaryAtom(atom) {
      if (!overrides.size) return undefined;
      const record=overrides.get(JSON.stringify([atomKey(atom,zero)]));
      return record?.state==='hide' ? record : undefined;
    },
    apply(state) { return set(picked,state); },
    set,
    remove(record) {if (overrides.delete(recordKey(record))) invalidate();},
    removeHidden(kind) {
      let count=0;
      for (const [key,record] of overrides) if (record.state==='hide' && (!kind || record.kind===kind)) {
        overrides.delete(key);
        count++;
      }
      if (count) invalidate();
      return count;
    },
    restore(rows) {
      overrides.clear();picked=undefined;
      for (const record of Array.isArray(rows) ? rows : []) if (validRecord(record)) overrides.set(recordKey(record),record);
      invalidate();
    }};
}
