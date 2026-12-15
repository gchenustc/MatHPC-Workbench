const bohr=.529177210903;
const number=word=>word?.trim() ? Number(word.replace(/[dD]/,'e')) : NaN;
const parts=line=>line.trim().split(/\s+/);
const finite=Number.isFinite;
const frequency=token=>/[iI]$/.test(token ?? '') ? -Math.abs(number(token.slice(0,-1))) : number(token);

export function parseCp2kVibrationLog(text) {
  const groups=[];
  let current=[],last=[];
  const finish=()=>{if (current.length) groups.push(current);current=[];last=[];};
  for (const line of text.split(/\r?\n/)) {
    if (/PROGRAM STARTED AT|NORMAL MODES\s+-\s+CARTESIAN/i.test(line)) finish();
    const match=/^\s*VIB\|\s*(Frequency\s*\(cm\^-1\)|Intensities|IR int\s*\(KM\/Mole\)|Red\.Masses\s*\(a\.u\.\)|Frc consts\s*\(a\.u\.\))\s+(.+?)\s*$/i.exec(line);
    if (!match) continue;
    const tag=match[1].toLowerCase();
    if (tag.startsWith('frequency')) {
      const values=parts(match[2]).map(frequency);
      if (!values.every(finite)) {last=[];continue;}
      last=values.map((frequency,i)=>({id:current.length+i+1,frequency}));
      current.push(...last);
    } else if (last.length) {
      const key=/^(?:intens|ir int)/.test(tag) ? 'intensity' : tag.startsWith('red') ? 'mass' : 'forceConstant';
      const values=parts(match[2]).map(number);
      if (values.length===last.length && values.every(finite))
        values.forEach((value,i)=>{
          last[i][key]=value;
          if (key==='intensity') last[i].intensityUnit=tag.startsWith('ir int') ? 'km/mol' : 'source';
        });
    }
  }
  finish();
  if (!groups.length) throw Error('未读到 CP2K 的振动频率表。');
  return groups;
}

export function parseMoldenVibration(text) {
  const frequencies=[], atoms=[], vectors=[], intensities=[];
  let section='',current,header=false;
  for (const line of text.split(/\r?\n/)) {
    const raw=line.trim();
    if (!raw) continue;
    const tag=/^\[([^\]]+)\]/.exec(raw);
    if (tag) {
      section=tag[1].toUpperCase();
      header ||= section==='MOLDEN FORMAT';
      continue;
    }
    if (section==='FREQ') {
      frequencies.push(frequency(raw));
    } else if (section==='FR-COORD') {
      const [element,...p]=parts(raw),position=p.map(number);
      if (!/^[a-z]{1,3}$/i.test(element) || position.length!==3 || !position.every(finite))
        throw Error('Molden 中的振动参考坐标不完整。');
      atoms.push({id:atoms.length+1,element,position:position.map(value=>value*bohr)});
    } else if (section==='FR-NORM-COORD') {
      const next=/^vibration\s+(\d+)$/i.exec(raw);
      if (next) {
        if (+next[1]!==vectors.length+1) throw Error('Molden 模态编号不连续。');
        current=[];vectors.push(current);
      } else {
        const delta=parts(raw).map(number);
        if (!current || delta.length!==3 || !delta.every(finite)) throw Error('Molden 模态位移不完整。');
        current.push(delta);
      }
    } else if (section==='INT') intensities.push(number(parts(raw)[0]));
  }
  if (!header || !frequencies.length || !frequencies.every(finite) || !atoms.length ||
      frequencies.length!==vectors.length || !vectors.every(mode=>mode.length===atoms.length))
    throw Error('请选择含 FREQ、FR-COORD、FR-NORM-COORD 的完整 Molden 振动文件。');
  const hasIr=intensities.length===frequencies.length && intensities.every(value=>finite(value) && value>=0);
  return {frame:{atoms,units:'angstrom'},rows:frequencies.map((frequency,i)=>({id:i+1,frequency,vectors:vectors[i],
    intensity:hasIr ? intensities[i] : undefined,intensityUnit:hasIr ? 'source' : undefined}))};
}

export function joinVibrationData(molden,groups) {
  const same=groups.filter(rows=>rows.length===molden.rows.length &&
    rows.every((row,i)=>Math.abs(row.frequency-molden.rows[i].frequency)<=.08));
  if (same.length!==1) throw Error('日志和 Molden 未找到唯一、完整的频率序列匹配。');
  return {...molden,logSegment:groups.indexOf(same[0])+1,rows:molden.rows.map((row,i)=>({...same[0][i],...row,
    intensity:same[0][i].intensity ?? row.intensity,intensityUnit:same[0][i].intensityUnit ?? row.intensityUnit}))};
}

export function displacedVibration(frame,mode,amplitude,phase) {
  const max=mode.vectors.reduce((value,delta)=>Math.max(value,Math.hypot(...delta)),0);
  const ratio=max>0 ? amplitude*Math.sin(phase)/max : 0;
  return {...frame,atoms:frame.atoms.map((atom,i)=>({...atom,
    position:atom.position.map((value,j)=>value+ratio*mode.vectors[i][j])}))};
}

export function vibrationDat(rows,source,withIr,logSegment) {
  return ['# CP2K vibration · source '+source.replace(/[\r\n\t]+/g,' '),
    ...(Number.isSafeInteger(logSegment)&&logSegment>0 ? ['# log_segment '+logSegment] : []),
    'mode\tfrequency_cm^-1\timaginary\tir_intensity\tintensity_unit\treduced_mass_au\tforce_constant_au',
    ...rows.map(row=>[row.id,row.frequency,Number(row.frequency<0),withIr ? row.intensity : '',
      withIr ? row.intensityUnit : '',row.mass,row.forceConstant].join('\t')),''].join('\n');
}
