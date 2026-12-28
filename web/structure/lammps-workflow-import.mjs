import {buildLammpsProject,lammpsDefaults,singleJobModules} from './lammps-project.mjs';
import {isDynamics,normalizeWorkflow} from './lammps-workflow.mjs';
import {drawDefaults} from './lammps-velocity.mjs';
import {fail} from './lammps-values.mjs';

// Only active settings matter. The single-job editor retains hidden controls
// when the job changes, e.g. an NVE bath while the user is editing NVT.
function checkTransfer(c,out){
    const stop=(key,zh,en)=>fail('singleTransfer',key,zh,en);
    if(out.restart)stop('restart',
        '段末检查点无法替代周期重启和 in.continue。请保留单项，或将重启间隔设为 0。',
        'Stage checkpoints cannot replace periodic restarts and in.continue. Keep the single job or set the restart interval to 0.');
    if(c.job==='minimize'&&c.limitMove)stop('limitMove',
        '组合最小化不支持 min_modify dmax。请保留单项或取消位移限制。',
        'Workflow minimization lacks min_modify dmax. Keep the single job or disable the move limit.');
    if(c.job==='nve'&&c.langevin)stop('langevin',
        '组合 Langevin 会改变随机力设置和种子来源。请保留单项，或单独配置热浴段。',
        'Workflow Langevin changes the random-force settings and seed source. Keep the single job or configure a bath stage separately.');
    if(out.slab)stop('slabEnabled',
        '组合模拟不能保留 PPPM 薄膜修正。请保留单项。',
        'Workflows cannot preserve the PPPM slab correction. Keep the single job.');
    if(out.adaptive)stop('adaptiveEnabled',
        '组合模拟不能保留 dt/reset 自适应预段。请保留单项。',
        'Workflows cannot preserve the dt/reset preparation. Keep the single job.');
    if(out.equilibrate)stop('equilibrateEnabled',
        '恒温预段与生产段无法合为一段。请保留单项，或分别设置 NVT 和 NVE。',
        'Equilibration and production need separate stages. Keep the single job or set up NVT followed by NVE.');
    if(out.density)stop('densityEnabled',
        '组合剖面不能保留单项密度分块平均。请保留单项或关闭密度剖面。',
        'Workflow profiles cannot preserve density block averages. Keep the single job or disable the density profile.');
    if(out.msd||out.vacf)stop(out.msd?'msdEnabled':'vacfEnabled',
        '组合 MSD/VACF 文件缺少参考步与滞后时间列。请保留单项或关闭相应统计。',
        'Workflow MSD/VACF files omit reference step and lag time. Keep the single job or disable the corresponding sampling.');
    if(out.rdf&&(out.rdf.repeat!==1||out.rdf.every!==out.rdf.frequency))stop('rdfEnabled',
        '组合 RDF 只支持单次采样。请保留单项，或设 Nrepeat = 1 且 Nevery = Nfreq。',
        'Workflow RDF uses single samples. Keep the single job or set Nrepeat = 1 and Nevery = Nfreq.');
}

function importPressure(s,c,note){
    s.pressureMode=c.pressureMode;
    s.p0=Number(c.pressure);
    s.p1=c.pressureRamp?Number(c.endPressure):s.p0;
    s.pdamp=Number(c.pdamp);
    if(s.pressureMode!=='xyz')return;
    if(['Y','Z'].some(a=>Number(c['pressure'+a])!==s.p0||c.pressureRamp&&Number(c['endPressure'+a])!==s.p1))
        fail('singleTransfer','pressureMode',
            '组合 NPT 的各轴共用起止目标。要保留不同的分轴压力，请继续使用单项。',
            'Workflow NPT shares targets across axes. Keep the single job for different axis pressures.');
    s.pressureMode='aniso';
    note('三轴目标相同，使用 aniso 各轴独立控压。','Equal XYZ targets use aniso with independent axis control.');
}

function importModules(s,out){
    const {boxRelax:box,shake,heat,rdf}=out;
    if(box){
        Object.assign(s,{boxRelax:true,boxMode:box.mode,boxTarget:box.targets[0],boxVmax:box.vmax,structure:!!box.file});
        if(box.mode==='axes')[s.boxTargetY,s.boxTargetZ]=box.targets.slice(1);
    }
    if(shake)Object.assign(s,{shake:true,shakeTolerance:shake.tolerance,shakeIterations:shake.iterations,shakeStats:shake.stats});
    if(heat)Object.assign(s,{heat:true,heatEvery:heat.every,heatLagCount:heat.lags,heatFrequency:heat.frequency});
    if(rdf){
        Object.assign(s,{rdf:true,rdfBins:rdf.bins,sample:rdf.every,rdfPartial:!!rdf.types.length});
        if(s.rdfPartial)[s.rdfTypeI,s.rdfTypeJ]=rdf.types;
    }
}

// Keep the frame, units, source POTIM, force field and build settings in
// the shared form. Only the validated stage recipe replaces the draft.
export function workflowFromSingle(config,frame){
    if(!config||typeof config!=='object'||Array.isArray(config)||config.workflow!=null)
        fail('singleTransfer','job','请选择一项单项计算。','Select a single job.');
    const source=buildLammpsProject(frame,config);
    const c={...lammpsDefaults(config.job,config.units),...config},out=source.outputSchedule;
    checkTransfer(c,out);
    const notices=[],note=(zh,en)=>notices.push({zh,en});
    const s={kind:c.job,thermo:out.thermo,dump:out.dump,snapshot:false};
    const recipe={velocity:c.velocity,stages:[s]};
    if(c.job==='minimize'){
        s.minStyle=c.minStyle;
        for(const key of ['etol','ftol','maxiter','maxeval'])s[key]=Number(c[key]);
        if(['fire','quickmin'].includes(c.minStyle))s.dt=Number(c.minDt);
    }else if(isDynamics(c.job)){
        s.dt=Number(c.dt);
        s.steps=Number(c.steps);
        for(const key of Object.keys(drawDefaults))recipe[key]=c[key];
        if(Number(c.seed)>0)recipe.seed=Number(c.seed);
        if(Number(c.temperature)>0)recipe.initialTemp=Number(c.temperature);
        if(c.job==='nvt'||c.job==='npt'){
            s.t0=recipe.initialTemp;
            s.t1=Number(c.endTemperature);
            s.tdamp=Number(c.tdamp);
        }
        if(c.job==='npt')importPressure(s,c,note);
        if(s.dump)Object.assign(s,{coords:c.dumpCoords,dumpVelocity:c.dumpVelocity,dumpForce:c.dumpForce,dumpStress:!!out.atomStress});
    }
    importModules(s,out);
    const workflow=normalizeWorkflow(recipe,c.units);
    const settings={...c,workflow};
    for(const key of singleJobModules)settings[key]=false;
    const target=buildLammpsProject(frame,settings);
    if(target.data!==source.data)fail('singleTransfer','structure',
        '转换后结构或速度不一致。请保留单项并核对源数据。',
        'Structure or velocity data changed. Keep the single job and check the source.');
    const extra=target.outputSchedule.thermoColumns.filter(k=>!out.thermoColumns.includes(k));
    if(extra.length)note('热力学日志增加 '+extra.join(' ')+'。','Thermo adds '+extra.join(' ')+'.');
    const [stage]=target.outputSchedule.workflow.stages;
    if(stage.outputs.length)note('运行输出按阶段命名：'+stage.outputs.join('、'),'Stage output files: '+stage.outputs.join(', '));
    if(s.dump&&!out.dumpFrameUnits){
        const wrap=s.coords!=='unwrapped';
        note('轨迹改用 16 位有效数字'+(wrap?'，按周期边界回卷坐标':'')+'。',
            'Trajectory values use 16 significant digits'+(wrap?' and periodic coordinates are wrapped':'')+'.');
    }
    if(s.dump&&c.pair==='reaxff')note('轨迹增加电荷列 q。','The trajectory adds charge column q.');
    if(s.dumpStress)note('维里应力列改用阶段编号。','Virial stress column names include the stage number.');
    return {workflow,notices};
}
