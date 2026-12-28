import {buildCp2kInput} from './cp2k-builder.mjs';
import {cp2kPackagePlan,cp2kPrintSource} from './cp2k-delivery.mjs';
import {checkMdAxes,cp2kFreshMd} from './cp2k-md-velocity.mjs';
import {cp2kArchivePath} from './cp2k-workflows.mjs';

const fail=(message,english)=>{throw Object.assign(Error(message),{english});};
const ensembles=['NVT','NVE'];
export const maxMdStages=8;

function checkOutputs(o) {
  if (!o.printRestart)
    fail('请先在「输出」中开启最新重启文件。','Enable the latest restart file in Output first.');
  const source=cp2kPrintSource(o);
  if (!source) return;
  for (const group of [source.motion,source.main,source.population]) {
    for (const block of Object.values(group)) {
      if (block?.rows.some(([key])=>key.toUpperCase()==='FILENAME'))
        fail('原输入指定了输出文件名，可能跨段覆盖。请在「输出」中勾选「使用默认输出名」，或用单段项目保留原文件名。',
          'An imported FILENAME may overwrite another stage. Select “Use default output names” in Output or keep the names in a single run.');
    }
  }
  const latest=source.motion.RESTART;
  if (latest && (latest.rows.some(([key,value])=>!['BACKUP_COPIES','LOG_PRINT_KEY'].includes(key.toUpperCase()) &&
      !(key.toUpperCase()==='ADD_LAST' && value?.toUpperCase()==='NUMERIC')) ||
      latest.each.some(([key])=>key.toUpperCase()!=='MD')))
    fail('重启输出有自定义选项，无法确认末步文件。请保留单段输入。',
      'Custom restart settings prevent a reliable final checkpoint. Use a single run.');
}

function stageSettings(row,n) {
  const name='第 '+n+' 段',en='Stage '+n;
  if (!row || !ensembles.includes(row.ensemble) ||
      Object.keys(row).some(key=>!['ensemble','steps','temperature'].includes(key)) ||
      (row.ensemble==='NVE' && row.temperature!=null))
    fail(name+'仅支持 NVE 步数或 NVT 步数与目标温度。',en+' accepts steps for NVE or steps and target temperature for NVT.');
  const steps=row.steps,temperature=row.temperature;
  if (!Number.isSafeInteger(steps) || steps<1 || steps>1e8)
    fail(name+'步数须为 1 至 100000000 的整数。',en+' needs an integer step count from 1 to 100000000.');
  if (row.ensemble==='NVT' && (!Number.isFinite(temperature) || temperature<1 || temperature>1e6))
    fail(name+'目标温度须在 1 至 1000000 K。',en+' needs a target temperature from 1 to 1000000 K.');
  return {ensemble:row.ensemble,steps,...(row.ensemble==='NVT' && {temperature})};
}

// Route the checkpoint request through the same PRINT generator and
// schedule as a normal input. Keep imported EACH / backup settings.
function stageOutputs(o,project) {
  const source=cp2kPrintSource(o);
  const latest=source?.motion.RESTART ?? {level:'ON',rows:[],each:[]};
  const rows=[['FILENAME','='+project+'.restart'],...latest.rows];
  if (!rows.some(([key])=>key.toUpperCase()==='ADD_LAST')) rows.push(['ADD_LAST','NUMERIC']);
  // Imported names were already filtered. Keep the generated restart name.
  return {sourceRun:'MD',defaultOutputNames:false,sourceOutputs:{main:{},population:{},...source,
    motion:{...source?.motion,RESTART:{...latest,rows}}},
    ...(!source && {mainForce:o.printForce,mainStress:o.printStress})};
}

// The user sees a single time axis, but CP2K resets its counters in each
// new input. Derive cumulative time from the shared step size only once
// per boundary, without adding rounded durations or changing the manifest.
function stageTiming(stages) {
  const at=step=>Number((step*stages[0].timestepFs).toPrecision(15));
  let steps=0;
  const spans=stages.map((stage,i)=>{
    const startFs=at(steps);
    steps+=stage.steps;
    return {startFs,endFs:at(steps),previousSteps:stages[i-1]?.steps ?? null};
  });
  return {steps,durationFs:at(steps),spans};
}

// Each file is a *new* MD run. We name only the checkpoint that the
// preceding run is requested to write. No synthetic restart, history or
// thermostat state is created, copied from the draft, or marked verified.
export function cp2kMdStages(frame,o,following,{constraintBasis,attachments=new Map()}={}) {
  if (o.run!=='MD' || !ensembles.includes(o.ensemble) || !cp2kFreshMd(o) || o.wavefunction)
    fail('首段需用当前结构新建 NVT 或 NVE，不能继承重启文件或波函数。',
      'Start with a fresh NVT or NVE run using the current structure, without a restart or wavefunction file.');
  if (!Array.isArray(following) || !following.length || following.length>=maxMdStages)
    fail('分段计划需要 2 至 '+maxMdStages+' 段。','A plan needs 2 to '+maxMdStages+' stages.');
  if (o.project.length>59 || !cp2kArchivePath(o.project+'.inp'))
    fail('为分段编号预留空间，请使用最多 59 个字符的有效项目名。',
      'Use a valid project name of up to 59 characters to leave room for stage numbers.');
  checkMdAxes(frame,o);
  checkOutputs(o);
  const specs=[{ensemble:o.ensemble,steps:Number(o.steps),temperature:Number(o.temperature)},
    ...following.map((row,i)=>stageSettings(row,i+2))];
  const files=[],stages=[],printSchedules=[],encoder=new TextEncoder();
  let bytes=0,dependencies=[];
  function add(file) {
    bytes+=file.bytes?.byteLength ?? encoder.encode(file.text).byteLength;
    if (bytes>60*1024*1024)
      fail('分段包超过 60 MiB，请减少分段或附件。','The plan exceeds 60 MiB. Reduce stages or attachments.');
    files.push(file);
  }
  for (const [i,spec] of specs.entries()) {
    const project=o.project+'-md'+String(i+1).padStart(2,'0');
    const previous=stages.at(-1);
    // Apply the shared NVT draft only to NVT, including after an NVE start.
    const current={...o,...spec,project,...stageOutputs(o,project),
      ...(spec.ensemble==='NVE' && {thermostatType:'CSVR'}),...(previous && {
      initialVelocity:'default',restartMode:'manual',restartFile:previous.checkpoint,restartInfo:undefined,
      restartPositions:true,restartCell:true,restartVelocities:true
    })};
    const built=buildCp2kInput(frame,current,{constraintBasis});
    if (!i) {
      const plan=cp2kPackagePlan(built,project,attachments);
      dependencies=plan.dependencies;
      const packed=plan.files.filter(f=>f.bytes);
      if (packed.length!==attachments.size)
        fail('有附件不再被当前输入引用，请清除或重新选择配套文件。',
          'Some attachments are no longer referenced. Clear or reselect the supporting files.');
      const prefix=(o.project+'-md').toLowerCase();
      for (const {path} of dependencies) {
        const root=path.split('/')[0].toLowerCase();
        if (root.startsWith(prefix) || ['stages.json','readme.txt'].includes(root))
          fail('配套文件与分段文件可能重名。请更换项目名或配套文件路径。',
            'A dependency may collide with a stage file. Change the project name or dependency path.');
      }
      packed.forEach(add);
    }
    const input=project+'.inp';
    const stage={project,input,checkpoint:project+'.restart',steps:Number(current.steps),
      timestepFs:Number(o.timestep),durationFs:Number((Number(current.steps)*Number(o.timestep)).toPrecision(15)),ensemble:current.ensemble,
      ...(current.ensemble==='NVT' && {targetK:Number(current.temperature),thermostat:current.thermostatType}),
      ...(previous ? {requires:previous.checkpoint,inherit:['POS','CELL','VEL']} :
        {initialVelocity:built.initialVelocity ? 'frame' : 'default'})};
    stages.push(stage);
    printSchedules.push(built.outputSchedule);
    add({name:input,text:built.text});
  }
  const manifest={format:'MatHPC Workbench CP2K MD stages v1',stages,dependencies};
  add({name:'stages.json',text:JSON.stringify(manifest,null,2)+'\n'});
  add({name:'README.txt',text:[
    'CP2K MD · 分段计划 / Stage plan',
    '解压至空目录，在同一目录逐段手动运行。按 stages.json 准备依赖，核对输出间隔。包内没有生成的重启文件。',
    'Extract to an empty directory. Prepare dependencies in stages.json and check output intervals. Run each input manually here. No checkpoint is supplied.',
    '上段未正常退出、SCF 未收敛、.restart 缺失或过期、STEP_START_VAL 不等于上段步数时停止。继续前核对重启文件的项目名、晶胞、位点顺序和速度。',
    'Stop on abnormal termination, unconverged SCF, a missing or stale .restart, or STEP_START_VAL unequal to the completed stage length. Verify the checkpoint project, cell, site order and velocities before advancing.',
    '新段仅接收上段末步坐标、晶胞和速度。步号与时间归零，热浴重新初始化，不传递波函数或随机数状态。NVT 目标按段切换，NVE 不控温。请用实际轨迹判断平衡。',
    'Each new stage takes only final positions, cell and velocities. Step and time restart at zero. Baths initialize anew. Wavefunction and RNG state are not transferred. NVT targets change in steps. NVE has no thermostat. Check equilibration in the trajectory.',
    '',...stages.flatMap(s=>[s.input+' · '+s.ensemble+' · '+s.steps+' × '+s.timestepFs+' fs'+
      (s.targetK ? ' · '+s.targetK+' K' : ''), '  '+(s.requires ?? 'START')+' -> '+s.checkpoint,
      '  cp2k -i '+s.input+' -o '+s.project+'.out',''])
  ].join('\n')});
  return {name:o.project+'-md-stages.zip',files,stages,dependencies,printSchedules,timing:stageTiming(stages)};
}
