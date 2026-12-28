// The same geometry and site order go to every potential. Reference forces,
// provenance labels and energy zeros stay out of the model input.
import {parseXyz} from './md.mjs';
import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {firstMismatch} from './potential-model-match.mjs';
import {det3} from './lattice-geometry.mjs';
import {validateGridSize} from './potential-regions.mjs';
import {fail,formula} from './potential-study.mjs';

function scalar(value,key){
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(value.trim())||
      !Number.isFinite(+value)||Math.abs(+value)>1e18)
    fail('参考数据有无效数值，请核对 '+key+'。','Invalid reference value for '+key+'.');
  return +value;
}
function verifyUnits(h){
  const check=(k,pattern)=>{
    if(h.has(k)&&!pattern.test(h.get(k).trim()))fail('请先转换参考单位 '+k+'。','Convert reference units first ('+k+').');
  };
  check('units',/^(?:angstrom|Å|ang)$/i);
  check('length_units',/^(?:angstrom|Å|ang)$/i);
  check('energy_units',/^eV$/i);
  check('force_units',/^eV\/(?:angstrom|Å|ang)$/i);
  check('stress_units',/^eV\/(?:angstrom|Å|ang)(?:\^?3|³)$/i);
  check('virial_units',/^eV$/i);
  check('pressure_units',/^GPa$/i);
  // Never reinterpret an explicit sign convention as the default one.
  for(const [name,expected,zh] of [['stress','tension','拉伸'],['virial','compression','压缩'],['pressure','compression','压缩']]){
    const key=name+'_sign';
    if(h.has(key)&&h.get(key).trim().toLowerCase()!==expected)
      fail('请按'+zh+'为正换算 '+name+'，并使用 '+key+'='+expected+'。',
        'Convert '+name+' to positive '+expected+' and set '+key+'='+expected+'.');
  }
}
function label(h,raw){
  verifyUnits(h);
  if(!raw.cell||raw.atoms.some(a=>!a.force?.every(Number.isFinite)||a.force.length!==3))
    fail('每帧需要晶胞、元素、笛卡尔位置和逐原子三分力。','Every frame requires a cell, species, Cartesian coordinates and three force components per atom.');
  const energy=h.has('energy')?scalar(h.get('energy'),'energy'):null;
  const forces=raw.atoms.map(a=>a.force);
  if(h.has('virial')&&h.has('stress'))fail('请只给 stress 或 virial 其中一个。','Provide either stress or virial, not both.');
  let stress=null,pressure=h.has('pressure_gpa')?scalar(h.get('pressure_gpa'),'pressure_GPa'):null;
  if(h.has('stress')||h.has('virial')){
    const virial=h.has('virial'),factor=virial?-1/Math.abs(det3(raw.cell)):1;
    stress=h.get(virial?'virial':'stress').trim().split(/\s+/).map(v=>scalar(v,'stress/virial')*factor*pressureFactor);
    if(stress.length!==9||!stress.every(Number.isFinite)||
        [[1,3],[2,6],[5,7]].some(([i,j])=>Math.abs(stress[i]-stress[j])>1e-4+1e-5*Math.max(Math.abs(stress[i]),Math.abs(stress[j]))))
      fail('需要 3 × 3 对称应力或位力张量。','Use a symmetric 3 × 3 stress or virial tensor.');
    const p=-(stress[0]+stress[4]+stress[8])/3;
    if(pressure!==null&&Math.abs(p-pressure)>.001+.001*Math.abs(p))
      fail('张量与 pressure_GPa 不一致，请检查符号和单位。','Tensor and pressure_GPa disagree. Check sign and units.');
    pressure??=p;
  }
  return {energy,forces,stress,pressure};
}
function conditions(h,ref,raw,i){
  if(!raw.pbc?.every(Boolean)||!Number.isFinite(ref.pressure)||!h.has('temperature_k'))
    fail('第 '+(i+1)+' 帧需要三维周期晶胞、参考压力和 temperature_K。','Frame '+(i+1)+' needs 3D periodicity, reference pressure and temperature_K.');
  ref.temperature=scalar(h.get('temperature_k'),'temperature_K');
  if(ref.temperature<0||h.has('temperature_units')&&!/^(?:K|kelvin)$/i.test(h.get('temperature_units').trim()))
    fail('参考温度应为非负开尔文数值。','Reference temperatures must be nonnegative in K.');
}
function reader(data,regions){
  const headers=[];
  let xyz;
  try{xyz=parseXyz(data,{strictMetadata:true,onHeader:h=>headers.push(h)});}
  catch(e){fail('参考 ExtXYZ 读入失败，请核对完整帧、字段和单位。'+e.message,'Cannot read reference ExtXYZ. Check frames, fields and units. '+e.message);}
  if(xyz.format!=='extxyz'||xyz.count!==headers.length)fail('需要带有元数据的 ExtXYZ。','Expected ExtXYZ with metadata.');
  return {count:xyz.count,get:i=>{
    const raw=xyz.getFrame(i),h=headers[i],group=h.get('config_type')?.trim()||'';
    const frame=calculatorFrame(raw),reference=label(h,raw);
    if(regions)conditions(h,reference,frame,i);
    return {frame,group,reference};
  },group:i=>headers[i].get('config_type')?.trim()||''};
}
function packetReader(packet,index){
  const seg=packet?.segments?.[index-1];
  if(!Number.isSafeInteger(seg?.start)||seg.start<0||!Number.isSafeInteger(seg.count)||seg.count<1||
    !Array.isArray(packet.rows)||seg.start+seg.count>packet.rows.length)
    fail('来源段号不存在，请检查结果包。','Input segment not found. Check the result package.');
  return {count:seg.count,get:i=>({frame:calculatorFrame(packet.rows[seg.start+i].frame),group:''})};
}
function selectedRows(s){
  const regions=s.mode==='referenceRegions',calibrate=regions||s.mode==='modelCalibration',models=regions?[s.model]:[s.model,s.partner,...(s.third==='none'?[]:[s.third])];
  const input=calibrate?reader(s.payload,regions):packetReader(s.payload,s.segment);
  const rows=[],groups=new Map(),compositions=new Map();
  let sites=0;
  for(let i=s.skip;i<input.count&&(!s.take||rows.length<s.take);i+=s.stride){
    if(rows.length>=2000)fail('一次最多复核 2000 个构型。','Select up to 2000 configurations at a time.');
    const {frame,group,reference}=input.get(i);
    if((sites+=frame.atoms.length)*models.length>150000)fail('对照总原子数超限，请增加取样间隔。','Too many sites across the committee. Increase the stride.');
    const species=formula(frame);
    if(!groups.has(group))groups.set(group,groups.size+1);
    if(!compositions.has(species))compositions.set(species,compositions.size+1);
    rows.push({frame,ordinal:i+1,reference,group:groups.get(group),composition:compositions.get(species),
      held:!!s.holdoutGroup&&group===s.holdoutGroup});
  }
  if(!rows.length||s.take&&s.take>rows.length)fail('指定范围内构型不足。','Not enough configurations in the requested range.');
  if(s.holdoutGroup){
    let count=0;
    for(let i=0;i<input.count;i++)if(input.group(i)===s.holdoutGroup)count++;
    if(!count||count===rows.length||rows.filter(r=>r.held).length!==count||groups.has(''))
      fail('留出必须包含该来源的全部构型，并保留另一来源作对照。各帧须标注 config_type。','Include all members of the held-out source and another source for comparison. Label each frame with config_type.');
  }
  if(regions)validateGridSize(compositions.size,s);
  return {rows,models};
}

function validateSample(s,rows){
  const error=firstMismatch(s,rows.map(r=>r.frame),rows.map(r=>r.ordinal));
  if(error)throw error;
}
export function selection(s){
  const sample=selectedRows(s);
  validateSample(s,sample.rows);
  return sample;
}

// For the current dialog only. Parsing a large reference set on every keypress
// would make tuning alert thresholds or switching model heads unnecessarily slow.
// The worker independently decodes and validates the original payload at launch.
export function referencePreflight(){
  let previous,rows;
  return s=>{
    const signature=[s.payload,s.mode,s.segment,s.skip,s.take,s.stride,s.holdoutGroup,s.third==='none',s.pCuts,s.tCuts];
    if(!previous||signature.some((value,i)=>value!==previous[i])){
      const selected=selectedRows(s);
      rows=selected.rows.map(({ordinal,frame:{atoms,pbc}})=>({ordinal,
        frame:{pbc,atoms:atoms.map(({element})=>({element}))}}));
      previous=signature;
    }
    validateSample(s,rows);
  };
}
