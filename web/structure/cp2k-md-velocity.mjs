import {atomicSpeed,velocityScale,velocityRows,normalizedVelocities} from './potential-velocity.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

const fail=(message,english,cp2kField='initialVelocity')=>{
  throw Object.assign(Error(message),{english,cp2kField});
};
const axes=[0,1,2];
const triple=v=>Array.isArray(v) && v.length===3 && axes.every(i=>Number.isFinite(v[i]));
export const cp2kFreshMd=o=>(!o.restartMode || o.restartMode==='fresh') && !o.restartFile &&
  !o.restartPositions && !o.restartCell && !o.restartVelocities && !o.restartCounters &&
  !o.restartThermostat && !o.restartBarostat;

// FIXED_ATOMS is documented in fractional axes. In an MD run with CP2K
// 2026.2 a fixed X also zeroes Cartesian vx at step 0. Accept a partial
// mask only when fixed and free directions do not mix in either basis.
export function checkMdAxes(frame,o) {
  if (o.collective?.some(item=>item.spring===''))
    fail('刚性集体约束可能改变速度。请改用默认初速和单段输入，或在项目编辑器核对约束。',
      'Rigid collective constraints can change velocities. Use a single run with default initialization or check the constraints in the project editor.');
  for (const [i,{movable}] of frame.atoms.entries()) {
    if (movable==null) continue;
    if (!Array.isArray(movable) || movable.length!==3 || !axes.every(k=>typeof movable[k]==='boolean'))
      fail('第 '+(i+1)+' 行的固定轴标记不完整。','Incomplete fixed-axis flags on row '+(i+1)+'.');
    if (movable.includes(true) && movable.includes(false) && (o.ensemble==='NPT_F' ||
        frame.cell?.some((row,j)=>row.some((v,k)=>movable[j]!==movable[k] && v!==0)))) {
      const fixed=axes.filter(k=>!movable[k]).map(k=>'XYZ'[k]).join('');
      fail('第 '+(i+1)+' 行的固定轴 '+fixed+' 与自由轴可能耦合。请核对晶胞方向，或改用默认初速和单段输入。',
        'Fixed '+fixed+' and free axes may be coupled on row '+(i+1)+'. Check the cell orientation or use a single run with default initialization.');
    }
  }
}

function velocityUnit(frame) {
  if (frame.atoms.some(atom=>atom.velocity!=null)) {
    const declared=frame.velocityUnit,style=frame.sourceUnits;
    if (declared!=null && typeof declared!=='string')
      fail('速度单位无效。','Invalid velocity units.');
    // A length override alone says nothing about the source clock. Only
    // accept an unambiguous original / companion LAMMPS unit style.
    if (frame.lammps && style && !normalizedVelocities(frame)) {
      const expected=style==='real' ? 'angstrom/fs' : style==='metal' ? 'angstrom/ps' : null;
      if (!expected || (frame.lammpsExportUnits && frame.lammpsExportUnits!==style) ||
          (declared && velocityScale(declared)!==velocityScale(expected)))
        fail('请核对 LAMMPS 源单位。仅支持一致的 real 或 metal 速度。',
          'Check LAMMPS source units. Only consistent real or metal velocities are supported.');
      return expected;
    }
    if (declared) return declared;
    fail('未确认源速度单位。请提供长度和时间单位，或使用默认初速。',
      'Unknown velocity units. Supply both length and time units or use default initialization.');
  }
  fail('当前帧没有可用速度。请使用默认初速，或加载含逐原子速度的结构。',
    'No usable frame velocities. Use default initialization or load a structure with per-atom velocities.');
}

// COORD is emitted without sorting. Translation to the box origin must
// never be applied to a vector. CP2K MD VELOCITY takes three Cartesian
// numbers per site in atomic units, independent of PRINT / VELOCITIES.
export function cp2kMdVelocity(frame,o) {
  if (o.run!=='MD' || o.initialVelocity==null || o.initialVelocity==='default') return null;
  if (o.initialVelocity!=='frame') fail('请选择初速度来源。','Select an initial velocity source.');
  if (!cp2kFreshMd(o))
    fail('当前帧初速仅适用于新计算。请在「体系」中改用当前结构，或在此恢复默认初速。',
      'Frame velocities require a fresh MD run. Start from the current structure in System, or restore default initialization here.');
  try {frame=velocityRows(frame);} catch(e) {fail(e.message,e.english);}
  const unit=velocityUnit(frame);
  const direct=unit==='direct/step';
  let convert;
  if (direct) {
    const value=o.velocityPotim;
    const dt=typeof value==='number' ? value : typeof value==='string' && /^\s*\+?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(value) ? Number(value) : NaN;
    const sourceCell=frame.velocityCell??frame.cell;
    if (!Number.isFinite(dt) || dt<=0 || !sourceCell)
      fail('Direct 速度需要源晶胞和原始 POTIM（fs），不能借用目标 MD 步长。',
        'Direct velocities require the source cell and original POTIM (fs). The new MD time step cannot substitute for it.','velocityPotim');
    const {toCartesian}=coordinateTransform(sourceCell);
    convert=v=>toCartesian(v).map(x=>x/dt/atomicSpeed);
  } else {
    const factor=velocityScale(unit)/atomicSpeed;
    if (!Number.isFinite(factor) || !(factor>0))
      fail('无法换算源速度单位。请核对长度与时间单位。','Unsupported velocity units. Check both length and time.');
    convert=v=>v.map(x=>x*factor);
  }
  checkMdAxes(frame,o);
  const ids=frame.atoms.some(a=>a.id!=null) && new Set();
  let maximum=0;
  const rows=frame.atoms.map((a,i)=>{
    const index=i+1, v=a.velocity;
    if (ids) {
      const id=String(a.id??'').trim();
      if (!id || ids.has(id)) fail('第 '+index+' 行的原子编号缺失或重复。','Missing or duplicate site ID on row '+index+'.');
      ids.add(id);
    }
    if (!triple(v))
      fail('第 '+index+' 行缺少完整的三分量速度。请核对位点顺序，或改用默认初速。',
        'Missing or invalid velocity triple on row '+index+'. Check site order or use default initialization.');
    const values=convert(v);
    if (!triple(values) || (!direct && values.some((x,j)=>x===0 && v[j]!==0)) ||
        (direct && values.every(x=>x===0) && v.some(x=>x!==0)) ||
        !Number.isFinite(Math.hypot(...values)))
      fail('第 '+index+' 行的速度换算超出有效范围。','Velocity conversion out of range on row '+index+'.');
    const blocked=axes.filter(k=>a.movable?.[k]===false && values[k]!==0).map(k=>'XYZ'[k]).join('');
    if (blocked)
      fail('第 '+index+' 行的固定轴 '+blocked+' 速度非零。请核对源速度或选择默认初速。',
        'Nonzero velocity on fixed axis '+blocked+' at row '+index+'. Check the source or use default initialization.');
    maximum=Math.max(maximum,Math.hypot(...values));
    return values.join(' ');
  });
  return {rows,unit,maximum,...(direct && {potim:Number(o.velocityPotim)})};
}
