import {cp2kProjectionGroups} from './cp2k-input.mjs';

// Workbench selection is expressed in COORD row positions; IDs and constraints are not evidence.
export function appendCp2kLdosSelection(current,indices,atomCount) {
  if (indices==null) return {status:'unavailable'};
  if (!Array.isArray(indices) || indices.some(index=>!Number.isSafeInteger(index) || index<0 || index>=atomCount))
    return {status:'unavailable'};
  if (!indices.length) return {status:'empty'};
  const group=[...new Set(indices.map(index=>index+1))].sort((a,b)=>a-b);
  const text=String(current ?? '').trim();
  const previous=text ? cp2kProjectionGroups(text,atomCount) : [];
  if (!previous) return {status:'invalid'};
  if (group.length>128 || previous.length>=32) return {status:'limit'};
  const lines=[...previous,group].map(row=>row.join(' ')).join('\n');
  return {status:'added',text:lines,group};
}

export function cp2kLdosOverlap(groups) {
  if (!Array.isArray(groups)) return undefined;
  const seen=new Set(), overlap=new Set();
  for (const group of groups) for (const index of new Set(group))
    seen.has(index) ? overlap.add(index) : seen.add(index);
  return [...overlap].sort((a,b)=>a-b);
}

// Require a real list declaration in the parsed file header, never in a filename.
export function cp2kLdosGroup(label) {
  const match=/^list\s+(\d+)\s+of\s+(\d+)\s+atoms?,?$/i.exec(label);
  if (!match) return undefined;
  const [,rawGroup,rawCount]=match,index=Number(rawGroup),count=Number(rawCount);
  return Number.isSafeInteger(index) && index>0 && Number.isSafeInteger(count) && count>0 ? {index,count} : undefined;
}

export function cp2kPdosOrbitalIndices(block,key) {
  const all=block.orbitals.map((_,index)=>index);
  // CP2K 2026.2 includes the actual aggregate alongside its components.
  const total=block.modern ? block.orbitals.findIndex(name=>/^total$/i.test(name)) : -1;
  if (key==='all') return total>=0 ? [total] : all;
  if (key.startsWith('shell:')) return all.filter(i=>i!==total && block.orbitals[i].startsWith(key.slice(6)));
  return all.filter(i=>String(i)===key);
}
