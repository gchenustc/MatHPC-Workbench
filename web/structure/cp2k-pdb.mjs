import {scanLines} from './md-stream.mjs';
import {cp2kPdbObservation,parsePdb,parsePdbAtom,parsePdbCell} from './pdb.mjs';

const blockSize=1024*1024;

export function pdbTrajectoryHeader(line) {
  return /^(?:MODEL\s+\d+|CRYST1\s+|(?:ATOM  |HETATM)\s*\d|TITLE\s+PDB file created by CP2K)/i.test(line) ||
    Boolean(cp2kPdbObservation(line));
}

/** Index explicitly closed coordinate frames without treating PDB model numbering as CP2K step evidence. */
export function createCp2kPdbFramer(save) {
  let pending,globalCell,ordinal=0,lastObservation;
  const begin=start=>({start,ids:new Set()});
  return (line,at,end,lineNumber)=>{
    const record=line.slice(0,6).trim();
    const observation=record==='REMARK' && cp2kPdbObservation(line);
    if (observation) {
      pending={...begin(at),observation};
      return;
    }
    if (record==='MODEL') {
      if (!pending || pending.ids.size) pending=begin(at);
      pending.model=true;
      return;
    }
    if (record==='CRYST1') {
      pending ??= begin(at);
      try {parsePdbCell(line);}
      catch (_) {pending.invalid=true;return;}
      pending.cellRecord=line;
      if (!pending.observation && !pending.model) globalCell=line;
      return;
    }
    if (record==='ATOM' || record==='HETATM') {
      pending ??= begin(at);
      if (pending.invalid) return;
      try {
        const {id}=parsePdbAtom(line,lineNumber,{cp2k:Boolean(pending.observation)});
        if (pending.ids.has(id)) pending.invalid=true;
        else pending.ids.add(id);
      } catch (_) {pending.invalid=true;}
      return;
    }
    if (record!=='END' && record!=='ENDMDL') return;
    if (pending?.ids.size && !pending.invalid) {
      const {start,observation}=pending;
      const restarted=observation && lastObservation &&
        (observation.step<=lastObservation.step || observation.time<lastObservation.time);
      if (observation) lastObservation=observation;
      if (ordinal>=100_000) throw Error('PDB 轨迹超过 100,000 帧，请拆分后读取。');
      const ref={kind:'pdb-trajectory',start,end,count:pending.ids.size,observation,
        ...(globalCell && !pending.cellRecord && !observation && {inheritedCell:globalCell})};
      save({step:observation?.step,time:observation?.time,trajectoryEnergy:observation?.energy,
        trajectoryIndex:ordinal++,atomCount:ref.count,trajectoryRef:ref},restarted);
    }
    pending=undefined;
    if (record==='END') globalCell=undefined;
  };
}

export async function readCp2kPdbFrame(read,{start,end,inheritedCell,observation}) {
  if (end<=start || end-start>64*blockSize) throw Error('单个 PDB 帧超过读取上限或范围无效。');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const parts=[];
  if (inheritedCell) parts.push(inheritedCell+'\n');
  for (let offset=start;offset<end;) {
    const count=Math.min(blockSize,end-offset),bytes=await read(offset,count);
    if (bytes.length!==count) throw Error('PDB 帧已变化或读取不完整。');
    parts.push(decoder.decode(bytes,{stream:true}));offset+=count;
  }
  parts.push(decoder.decode());
  const source=parsePdb(parts.join(''));
  if (source.count!==1) throw Error('坐标范围包含多个 PDB 模型。');
  const frame=source.getFrame(0);
  return {...frame,step:observation?.step,time:observation?.time,energy:observation?.energy,
    title:observation ? 'CP2K PDB · 步 '+observation.step : frame.title};
}

export function cp2kCoordinatesInAngstrom(frame,unit,{scaleCell=true}={}) {
  if (unit!=='bohr') return frame;
  const scale=vector=>vector.map(n=>n*.529177210903);
  return {...frame,atoms:frame.atoms.map(atom=>({...atom,position:scale(atom.position)})),
    cell:scaleCell && frame.cell ? frame.cell.map(scale) : frame.cell};
}

export async function openCp2kPdbStream({size,read,scanRead=read,progress,indexed,coordinateUnit}) {
  const refs=[],steps=new Map(),repeatedAt=new Map();
  let allObserved=true;
  const accept=createCp2kPdbFramer(row=>{
    const {step,trajectoryRef}=row;
    allObserved &&= Boolean(trajectoryRef.observation);
    if (step!==undefined) {
      if (!steps.has(step)) steps.set(step,refs.length);
      else if (!repeatedAt.has(step)) repeatedAt.set(step,refs.length);
    }
    refs.push(trajectoryRef);
  });
  function source() {
    // A restart can make a step ambiguous only in previews that include it.
    const count=refs.length;
    const visible=i=>Number.isInteger(i) && i>=0 && i<count;
    return {format:'pdb',title:'CP2K PDB',trajectory:count>1,count,
      units:'angstrom',explicitIds:true,warnings:[],
      stepAt:index=>visible(index) ? refs[index].observation?.step : undefined,
      // Plain PDB titles can carry additional information. In mixed streams
      // keep the original frame reader instead of assuming absent clocks.
      clockAt:allObserved ? index=>{
        if (!visible(index)) return;
        const {step,time}=refs[index].observation;
        return {step,time};
      } : undefined,
      findStep(step) {
        const key=Number(step),at=steps.get(key);
        return visible(at) && !visible(repeatedAt.get(key)) ? at : -1;
      },
      async getFrame(index) {
        if (!visible(index)) throw RangeError('PDB 轨迹帧超出范围。');
        return cp2kCoordinatesInAngstrom(await readCp2kPdbFrame(read,refs[index]),coordinateUnit);
      }};
  }
  let lastReport=0;
  await scanLines(size,scanRead,(line,at,end,lineNumber)=>accept(line,at,end,lineNumber),(loaded,total)=>{
    progress?.(loaded,total);
    if (refs.length && Date.now()-lastReport>500) {lastReport=Date.now();indexed?.(source());}
  });
  if (!refs.length) throw Error('PDB 中没有以 END 或 ENDMDL 结束的完整坐标帧。');
  return source();
}
