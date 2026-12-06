import {visibilityAtomKey} from './periodic-visibility.mjs';

const zero=[0,0,0];
const validShift=shift=>Array.isArray(shift) && shift.length===3 && shift.every(Number.isSafeInteger);
const sameShift=(a,b)=>a.every((n,i)=>n===b?.[i]);
const atomIdentity=(atoms,index)=>visibilityAtomKey(atoms[index]);

function bondIdentity(atoms,{i,j,shift}) {
  const left=atomIdentity(atoms,i), right=atomIdentity(atoms,j);
  // Use the same endpoint as the lattice origin even if atom order changes.
  return left<=right ? {key:JSON.stringify([left,right,...shift]),offset:zero} :
    {key:JSON.stringify([right,left,...shift.map(n=>-n)]),offset:shift};
}

export function saveScenePicks(atoms,mirrors,bonds,{mirror,bond,bondImage}) {
  const saved={mirrors:[],bonds:[]};
  for (const {index,shift} of mirrors) {
    if (mirror?.index===index && sameShift(shift,mirror.shift)) saved.focus=['mirror',saved.mirrors.length];
    saved.mirrors.push([atomIdentity(atoms,index),shift]);
  }
  for (const entry of bonds) {
    const {key,offset}=bondIdentity(atoms,entry.bond);
    if (entry.bond===bond && sameShift(entry.shift,bondImage)) saved.focus=['bond',saved.bonds.length];
    saved.bonds.push([key,entry.shift.map((n,i)=>n+offset[i])]);
  }
  return saved;
}

export function readScenePicks(atoms,saved,bonds) {
  const mirrors=[], edges=[];
  const result={mirrors,edges};
  function locate(rows,lookup,onMatch) {
    if (!Array.isArray(rows)) return;
    for (const [position,row] of rows.entries()) {
      if (!Array.isArray(row) || !validShift(row[1])) continue;
      const location=lookup.get(row[0]);
      if (location!=null) onMatch(location,row[1],position);
    }
  }
  if (saved?.mirrors?.length) {
    const lookup=new Map();
    for (const [i,atom] of atoms.entries()) {
      const key=visibilityAtomKey(atom);
      lookup.set(key,lookup.has(key) ? null : i);
    }
    locate(saved.mirrors,lookup,(index,shift,position)=>{
      if (!shift.some(Boolean)) return;
      const entry={index,shift};
      mirrors.push(entry);
      if (saved.focus?.[0]==='mirror' && saved.focus[1]===position) result.mirror=entry;
    });
  }
  if (saved?.bonds?.length) {
    const lookup=new Map();
    for (const bond of bonds()) {
      const {key,offset}=bondIdentity(atoms,bond);
      lookup.set(key,lookup.has(key) ? null : {bond,offset});
    }
    locate(saved.bonds,lookup,({bond,offset},canonicalShift,position)=>{
      const shift=canonicalShift.map((n,i)=>n-offset[i]);
      if (!validShift(shift)) return;
      const entry={bond,shift};
      edges.push(entry);
      if (saved.focus?.[0]==='bond' && saved.focus[1]===position) result.edge=entry;
    });
  }
  return result;
}
