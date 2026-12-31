// Keep imported velocities Cartesian in Å/fs. Model forces use eV/Å independently.
import {coordinateTransform} from './geometry-edit.mjs';
import {normalizeVelocityUnit} from './cp2k-velocity.mjs';

export const atomicSpeed=0.529177210544/0.024188843265857;
const lengths={bohr:.529177210544,m:1e10,nm:10,pm:.01,Å:1};
const times={fs:1,ps:1000,s:1e15,au_time:.024188843265857};
const lammpsScales = {real:1,metal:.001,si:1e-5,cgs:1e-7,electron:.529177210544,micro:1e-5,nano:1e-5};
export const lammpsVelocityScale=style=>Object.hasOwn(lammpsScales,style)?lammpsScales[style]:NaN;
const vector=v=>Array.isArray(v)&&v.length===3&&Number.isFinite(v[0])&&Number.isFinite(v[1])&&Number.isFinite(v[2]);
const fail=(zh,english)=>{throw Object.assign(Error(zh),{english});};

export function velocityScale(unit){
  if(typeof unit!=='string')return NaN;
  const [l,t]=normalizeVelocityUnit(unit.toLowerCase()).split('/');
  return lengths[l]/times[t];
}
export const completeVelocities=f=>Boolean(f?.atoms?.length&&f.atoms.every(a=>vector(a.velocity)));
export const normalizedVelocities=f=>f.velocityUnitSource==='converted'&&f.velocityUnit==='angstrom/fs';
export const hasFrameVelocities=f=>f.atoms.some(a=>a.velocity!=null||a.cp2kVelocity!=null);

// Only an explicit consumer should turn native CP2K rows into regular velocities.
// Keep one representation, even on repeated imports from another workbench.
export function velocityRows(f){
  if(f.unreadVelocity||f.velocityUnitSource==='conflict')
    fail('当前帧的速度未完整读取或单位冲突。','Frame velocities are unread or their units conflict.');
  if(!f.atoms.some(a=>a.cp2kVelocity!=null))return f;
  if(f.atoms.some(a=>a.velocity!=null)||f.velocityUnit!=null||!Number.isFinite(velocityScale(f.cp2kVelocityUnit)))
    fail('CP2K 速度来源重复或单位不明。请只保留一组已知单位的速度。','Multiple velocity sources or unknown CP2K units. Keep one velocity source with known units.');
  const {cp2kVelocityUnit,...out}=f;
  return {...out,velocityUnit:cp2kVelocityUnit,velocitySource:'cp2k',
    atoms:f.atoms.map(({cp2kVelocity,...a})=>({...a,velocity:cp2kVelocity}))};
}

export function velocityClockConflict(f){
  if(!f.lammps||f.velocityUnitSource==='companion'||normalizedVelocities(f)||
      f.velocityUnitSource==='converted'&&f.velocityUnit==='angstrom/ps')return false;
  const style=f.lammpsExportUnits??f.sourceUnits;
  return Boolean(f.sourceUnits&&Object.hasOwn(lammpsScales,f.sourceUnits)&&style!==f.sourceUnits||
      f.velocityUnit&&Object.hasOwn(lammpsScales,style)&&velocityScale(f.velocityUnit)!==lammpsScales[style]);
}
export function velocityFrame(input,{potim}={}){
  const f=velocityRows(input);
  if(!f.atoms.some(a=>a.velocity!=null))return f;
  if(!completeVelocities(f))fail('部分原子缺少速度，请检查文件或明确选择忽略速度。','Some velocities are missing. Check the file or explicitly ignore velocities.');
  const unit=f.velocityUnit,style=f.lammpsExportUnits??f.sourceUnits;
  if(velocityClockConflict(f))
    fail('LAMMPS 速度单位与源文件声明冲突。','LAMMPS velocity units conflict with the source declaration.');
  if(normalizedVelocities(f))return f;
  let factor,convert;
  if(unit==='direct/step'){
    const dt=typeof potim==='number'?potim:
      typeof potim==='string'&&/^\s*\+?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(potim)?Number(potim):NaN;
    if(!(Number.isFinite(dt)&&dt>0))
      fail('Direct 速度需要源文件的 POTIM（fs）。请填写后重新读取，或仅使用坐标。','Direct velocities require the original POTIM (fs). Supply it and reload, or use positions only.');
    let transform;
    try {transform=coordinateTransform(f.velocityCell??f.cell);}
    catch {fail('Direct 速度需要有效的原始晶胞。请检查晶胞或仅使用坐标。','Direct velocities require a valid source cell. Check the cell or use positions only.');}
    convert=v=>transform.toCartesian(v).map(x=>x/dt);
  }else{
    factor=unit?velocityScale(unit):f.lammps?lammpsScales[style]:NaN;
    if(!Number.isFinite(factor))fail('无法确认速度的长度和时间单位。请声明单位或仅使用坐标。','Velocity length and time units are unknown. Declare them or use positions only.');
    convert=v=>v.map(x=>x*factor);
  }
  const {velocityCell,...geometry}=f;
  return {...geometry,velocityUnit:'angstrom/fs',velocityUnitSource:'converted',velocitySource:f.velocitySource??(unit||'LAMMPS '+style),
    atoms:f.atoms.map(a=>{
      const velocity=convert(a.velocity);
      if(!vector(velocity)||!Number.isFinite(Math.hypot(...velocity))||
          (unit==='direct/step'?velocity.every(x=>x===0)&&a.velocity.some(x=>x!==0):velocity.some((x,i)=>!x&&a.velocity[i])))
        fail('速度换算超出有效范围。','Non-finite velocity after conversion.');
      return {...a,velocity};
    })};
}
export function discardVelocities(f){
  // A CP2K frame may hold native vectors even before a consumer opts in.
  const {velocityUnit,velocityCell,velocitySource,velocityUnitSource,unreadVelocity,cp2kVelocityUnit,...out}=f;
  out.atoms=f.atoms.map(({velocity,cp2kVelocity,...a})=>a);
  return out;
}
export function needVelocities(f){
  if(f.unreadVelocity||f.velocityUnitSource==='conflict'||velocityClockConflict(f)||
      !completeVelocities(f)||f.velocityUnit!=='angstrom/fs')
    fail('请先导入每个原子都有速度、且单位明确的结构，或按温度生成初速度。','Load a structure with complete velocities and known units, or initialize by temperature.');
}
