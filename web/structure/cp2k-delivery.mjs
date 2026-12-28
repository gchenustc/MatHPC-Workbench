import {cp2kArchivePath,cp2kDependencies} from './cp2k-workflows.mjs';

export const cp2kMotionPrintKeys=[
  ['printTraj','TRAJECTORY','位置轨迹','*-pos-*.xyz'],
  ['printVelocity','VELOCITIES','速度轨迹','*-vel-*.xyz'],
  ['printEnergy','ENERGY','热力学数据','*.ener'],
  ['printCell','CELL','逐帧晶胞','*.cell'],
  ['printForce','FORCES','力轨迹','*-frc-*.xyz'],
  ['printStress','STRESS','应力轨迹','*.stress'],
  ['printRestart','RESTART','最新重启文件','*.restart'],
  ['printRestartHistory','RESTART_HISTORY','历史重启快照','*_<step>.restart']
];

export const cp2kPrintLevels=['SILENT','LOW','MEDIUM','HIGH','DEBUG'];

// Keep the imported tree intact. This projection is shared by the writer,
// the expected-files preview and multistage preflight.
export function cp2kPrintSource(options) {
  const source=options.sourceRun===options.run ? options.sourceOutputs : undefined;
  if (!source || !options.defaultOutputNames) return source;
  return Object.fromEntries(Object.entries(source).map(([group,blocks])=>[group,
    Object.fromEntries(Object.entries(blocks).map(([key,block])=>[key,block && {...block,quotedExactName:false,
      rows:block.rows.filter(([name])=>name.toUpperCase()!=='FILENAME')}]))]));
}

// CP2K =name requests a literal file, unlike an ordinary project prefix.
// Compare paths lexically. Do not resolve links or read any user files.
function outputPath(raw) {
  const path=raw.replaceAll('\\','/').toLowerCase();
  const parts=[];
  for (const part of path.split('/')) {
    if (!part || part==='.') continue;
    if (part==='..' && parts.length && parts.at(-1)!=='..') parts.pop();
    else parts.push(part);
  }
  return (path.startsWith('/') ? '/' : '')+parts.join('/');
}

export function checkCp2kOutputNames(outputs,protectedFiles,{isolated=false}={}) {
  if (!outputs?.length) return;
  const used=protectedFiles.map(outputPath);
  for (const {key,name} of outputs) {
    const path=outputPath(name);
    const outside=isolated && /^(?:\.\.(?:\/|$)|\/|[a-z]:)/.test(path);
    // A directory component cannot itself be an input or output file.
    if (outside || used.some(file=>path===file || path.startsWith(file+'/') || file.startsWith(path+'/'))) {
      const label=key+' · FILENAME ='+name;
      const zh=outside?'输出必须留在本算例目录内。':'与输入、配套文件或其他输出重名。';
      const en=outside?'Keep the output inside this case directory.':'This name conflicts with an input, dependency or other output.';
      throw Object.assign(Error(label+' '+zh+'请在「输出」中使用默认输出名，或修改原文件名。'),
        {code:'cp2kOutputConflict',english:label+' · '+en+' Select “Use default output names” in Output or edit the original name.'});
    }
    used.push(path);
  }
}

// Common first files from a fresh Quickstep calculation in an empty directory.
// MD can write step zero even when its stride exceeds the number of steps.
// Derive names from the print settings, independently of the UI's wildcards.
const streamSuffix={ENERGY:'ener',CELL:'cell',STRESS:'stress',RESTART:'restart'};
const xyzLabels={TRAJECTORY:'pos',VELOCITIES:'vel',FORCES:'frc'};
export function cp2kDefaultOutputFiles(project,schedule) {
  const files=[project+'-RESTART.wfn'];
  for (const {key,filename,enabled,addLast,format} of schedule) {
    if (filename || !(enabled || addLast)) continue;
    if (streamSuffix[key]) files.push(project+'-1.'+streamSuffix[key]);
    else if (xyzLabels[key] && (!format || ['XMOL','XYZ','PDB'].includes(format)))
      files.push(project+'-'+xyzLabels[key]+'-1.'+(format==='PDB'?'pdb':'xyz'));
  }
  return files;
}

// CP2K 9.1 defaults for bare MOTION print sections, distinct from explicit ON.
const thresholds={TRAJECTORY:'LOW',VELOCITIES:'HIGH',CELL:'HIGH',ENERGY:'LOW',FORCES:'HIGH',
  STRESS:'HIGH',RESTART:'SILENT',RESTART_HISTORY:'LOW'};
export function cp2kPrintActive(block,level,key) {
  if (!block) return false;
  const threshold=block.level || thresholds[key];
  return cp2kPrintLevels.includes(threshold) ? cp2kPrintLevels.indexOf(level)>=cp2kPrintLevels.indexOf(threshold)
    : !/^(?:OFF|F|FALSE|NO|0|\.FALSE\.)$/.test(threshold);
}

export function cp2kMotionOutputs(options) {
  if (!['MD','GEO_OPT','CELL_OPT'].includes(options.run)) return [];
  const selected=options.trajectoryFormat ?? 'inherit';
  if (!['inherit','XMOL','PDB'].includes(selected)) throw Error('位置轨迹格式仅支持继承、XMOL 或 PDB。');
  const motion=cp2kPrintSource(options)?.motion;
  return cp2kMotionPrintKeys.filter(([,key])=>options.run==='MD' || !['ENERGY','VELOCITIES'].includes(key))
    .map(([flag,key,label,pattern])=>{
      const source=motion?.[key];
      // At HIGH and DEBUG a legacy MD input may rely on the implicit velocity
      // key (EACH MD 1). Preserve this rather than inserting an opt-out.
      const velocityDefault=key==='VELOCITIES' && !source && ['HIGH','DEBUG'].includes(options.print);
      const legacy=velocityDefault && options[flag]===undefined;
      const enabled=legacy || Boolean(options[flag]);
      const value=name=>source?.rows.findLast(row=>row[0].toUpperCase()===name)?.[1];
      const defaults=key==='TRAJECTORY' ? 'angstrom' : key==='VELOCITIES' ? 'bohr*au_t^-1' : undefined;
      const filename=value('FILENAME'), unit=value('UNIT') ?? defaults;
      const format=key==='TRAJECTORY' && selected!=='inherit' ? selected :
        value('FORMAT')?.toUpperCase() ?? (defaults ? 'XMOL' : undefined);
      if (filename) pattern='FILENAME '+filename;
      else if (format==='PDB') pattern=pattern.replace(/\.xyz$/,'.pdb');
      else if (format && !['XMOL','XYZ'].includes(format)) pattern='FORMAT '+format;
      // The positive fallback shown on re-enable must not replace an imported
      // EACH 0 in the preview. ADD_LAST requests a write; it cannot promise one.
      const zero=!enabled && /^0+$/.test(source?.each.findLast(row=>row[0].toUpperCase()===options.run)?.[1]);
      const interval=legacy ? 1 : options.printIntervals?.[flag];
      const implicit=key==='VELOCITIES' && !source && (enabled ?
        legacy || (velocityDefault && !!motion && interval===1) : !velocityDefault);
      const last=value('ADD_LAST')?.toUpperCase() ?? (key==='RESTART' ? 'NUMERIC' : 'NO');
      const addLast=(enabled || (zero && cp2kPrintActive(source,options.print,key))) && ['NUMERIC','SYMBOLIC'].includes(last);
      return {flag,key,label,pattern,enabled,implicit,filename,format,unit,last,addLast,iteration:options.run,
        interval:zero ? 0 : interval===undefined || interval==='' ? options.stride : interval};
    });
}

const transition=new Set('Sc Ti V Cr Mn Fe Co Ni Cu Zn Y Zr Nb Mo Tc Ru Rh Pd Ag Cd Hf Ta W Re Os Ir Pt Au Hg'.split(' '));
const innerTransition=new Set('La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr'.split(' '));
const compactValence=new Set(['O','F','Ne']);
const semicoreValence={Li:1,Na:1,K:1,Rb:1,Cs:1,Be:2,Mg:2,Ca:2,Sr:2,Ba:2,
  Sc:3,Ti:4,V:5,Cr:6,Mn:7,Fe:8,Co:9,Ni:10,Cu:11,Zn:12,Y:3,Zr:4,Nb:5,Mo:6,
  Tc:7,Ru:8,Rh:9,Pd:10,Ag:11,Cd:12,Hf:4,Ta:5,W:6,Re:7,Os:8,Ir:9,Pt:10,Au:11,Hg:12};

export function cp2kGridAdvice(kinds) {
  const rows=kinds.map(({name,element,basis,potential,valence})=>{
    const q=valence ?? Number(/-q(\d+)$/i.exec(potential ?? '')?.[1]);
    const gth=/^GTH-/i.test(potential ?? '');
    const supported=gth && /MOLOPT/i.test(basis ?? '');
    if (!supported) return {name,element,basis,potential,reason:'自定义基组或赝势，缺少可核对的初值经验'};
    const semicore=q>semicoreValence[element];
    const hard=innerTransition.has(element) || semicore;
    const dense=transition.has(element) || compactValence.has(element) || /^TZ/i.test(basis);
    return {name,element,basis,potential,cutoff:hard ? 600 : dense ? 450 : 350,
      relative:hard ? 70 : dense ? 60 : 50,reason:innerTransition.has(element) ? '镧系或锕系' :
        semicore ? '含半芯价电子的赝势' : transition.has(element) ? '过渡金属' :
          compactValence.has(element) ? '较紧的价层' : /^TZ/i.test(basis) ? '三重 ζ 基组' : '常规 MOLOPT/GTH'};
  });
  const supported=rows.filter(row=>row.cutoff);
  return {rows,complete:supported.length===rows.length,
    cutoff:supported.length ? Math.max(...supported.map(row=>row.cutoff)) : null,
    relative:supported.length ? Math.max(...supported.map(row=>row.relative)) : null};
}

export function parseCp2kBandPath(text,periodic) {
  const groups=String(text ?? '').trim().split(/\r?\n\s*\r?\n/u);
  const path=[];
  for (const group of groups) {
    const points=group.split(/\r?\n/u).map((line)=>{
      const [label,...xyz]=line.trim().split(/\s+/u);
      if (!/^(?:[A-Za-z][A-Za-z0-9_-]{0,15}|[Γγ])$/u.test(label) || xyz.length!==3 ||
          xyz.some((value,i)=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?$/.test(value) ||
            !Number.isFinite(Number(value)) || !periodic.includes('XYZ'[i]) && Number(value)!==0))
        throw Error('能带路径每行填写标签和三个倒格分数坐标，非周期方向填 0。');
      return [/^[Γγ]$/u.test(label) ? 'GAMMA' : label,...xyz.map(Number)];
    });
    if (points.length<2) throw Error('每条能带路径至少需要两个端点。');
    for (let i=1;i<points.length;i++) {
      if (points[i].slice(1).every((value,j)=>value===points[i-1][j+1])) throw Error('相邻能带端点的坐标重复。');
      path.push([points[i-1],points[i]]);
    }
  }
  if (path.length>64) throw Error('能带路径最多 64 段。');
  return path;
}

const restartFields=[
  ['restartPositions','坐标','atoms'],['restartCell','晶胞','hasCell'],
  ['restartVelocities','速度','hasVelocities'],['restartCounters','计步与时间','step'],
  ['restartThermostat','恒温器状态','thermostatState'],['restartBarostat','恒压器状态','barostatState']
];

export function cp2kRestartInfo(path,model) {
  return {path,atoms:model.atoms.length,kinds:model.atoms.map(atom=>atom.label || atom.element),
    positions:model.atoms.map(atom=>atom.position),
    hasCell:Boolean(model.cell?.cell),hasVelocities:model.hasVelocities,replicated:model.replicated,
    run:model.settings.runType?.toUpperCase(),ensemble:model.settings.ensemble?.toUpperCase(),
    thermostatType:model.settings.thermostatType?.toUpperCase(),step:model.settings.stepStart,time:model.settings.timeStart,
    thermostatState:model.settings.thermostatState,barostatState:model.settings.barostatState};
}

export function cp2kRestartReview(options,frame) {
  const path=options.restartFile?.trim(), info=options.restartInfo?.path===path ? options.restartInfo : undefined;
  const fields=restartFields.filter(([key])=>path && options[key]).map(([,label,property])=>({
    label,available:info ? property==='step' ? Number.isSafeInteger(info.step) : Boolean(info[property]) : undefined
  }));
  const warnings=[];
  const orderMatches=info?.kinds.length===frame.atoms.length && frame.atoms.every((atom,i)=>
    (atom.label || atom.element).toUpperCase()===info.kinds[i].toUpperCase());
  let error;
  if (path && !info) warnings.push('尚未读取重启文件，继承内容以实际 CP2K 文件为准。');
  if (path && info) {
    if (fields.some(row=>row.available===false)) error='重启文件缺少已勾选的继承数据。';
    if ((options.restartPositions || options.restartVelocities) && (!orderMatches || info.replicated))
      error='重启文件与当前结构的原子数或 KIND 顺序不匹配，无法继承坐标或速度。';
    if (options.restartPositions && orderMatches && info.positions?.some((point,i)=>
      point.some((coordinate,j)=>Math.abs(coordinate-frame.atoms[i].position[j])>1e-5)))
      warnings.push('重启坐标与当前预览不同，请核对固定原子和其他索引约束所对应的位点。');
  }
  if (options.restartMode==='continue' && (!info || info.run!=='MD' || options.run!=='MD' ||
      info.ensemble!==options.ensemble || !options.restartPositions || !options.restartVelocities ||
      !options.restartCounters || (options.ensemble!=='NVE' && info.thermostatType!=='CSVR') ||
      (options.ensemble.startsWith('NPT_') && !options.restartCell)))
    error='继续原 MD 需要已核对的重启文件、原系综和恒温器，以及坐标、速度和计步。变胞续跑还需继承晶胞。';
  if (path && options.restartCounters && info && !Number.isFinite(info.time))
    warnings.push('重启文件未明确写出起始时间，请核对续跑时间轴。');
  if (path && (options.restartPositions || options.restartCell)) warnings.push('CP2K 会用重启文件中的已选坐标或晶胞覆盖当前预览中的对应结构。');
  if (options.wavefunction) warnings.push('波函数用于 SCF 初猜，请核对基组、自旋、k 点和波函数文件是否匹配。');
  return {fields,info,warnings,error};
}

export function cp2kPackagePlan(result,project,attachments=new Map()) {
  const main=project+'.inp';
  if (!cp2kArchivePath(main) || main.includes('/')) throw Error('项目名称不能用作 Windows 项目文件名。');
  let text=result.text;
  const files=[];
  for (const {name,lines,indent} of result.fragments) {
    const fragment=lines.map(line=>' '.repeat(indent)+line).join('\n')+'\n';
    const start=text.indexOf(fragment);
    if (start<0 || text.indexOf(fragment,start+1)>=0) throw Error('无法唯一定位项目片段：'+name);
    text=text.slice(0,start)+' '.repeat(indent)+'@INCLUDE "'+name+'"\n'+text.slice(start+fragment.length);
    files.push({name,text:fragment});
  }
  files.unshift({name:main,text});
  const names=new Set([main,'manifest.json','README.txt',...files.map(file=>file.name)].map(name=>name.toLowerCase()));
  const packed=new Set();
  const dependencies=cp2kDependencies(result.text,{detailed:true}).map(dependency=>{
    const {value,data}=dependency;
    const path=value.replace(/^(?:\.\/)+/,'');
    const portable=cp2kArchivePath(path);
    const attachment=portable && attachments.get(path);
    if (attachment && !packed.has(path)) {
      if (names.has(path.toLowerCase())) throw Error('配套文件与项目中的文件重名：'+path);
      names.add(path.toLowerCase());packed.add(path);
      files.push({name:path,bytes:attachment});
    }
    return {...dependency,path,status:attachment ? 'packed' : portable && data && !value.includes('/') ? 'target-data' :
      portable ? 'missing' : 'external'};
  });
  checkCp2kOutputNames(result.exactOutputs,[...names]);
  return {main,files,dependencies};
}

export function cp2kPackageFiles(plan) {
  const manifest={format:'MatHPC Workbench CP2K project v1',main:plan.main,
    files:plan.files.map(file=>file.name),dependencies:plan.dependencies};
  return [...plan.files,{name:'manifest.json',text:JSON.stringify(manifest,null,2)+'\n'},
    {name:'README.txt',text:'Run CP2K 9.1 from the extracted project directory.\n主输入：'+plan.main+
      '\nSee manifest.json for packed files and external dependencies.\n'}];
}
