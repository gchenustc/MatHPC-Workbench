import {evolutionSettings,isEvolution} from './energy-evolution.mjs';
import {prettyNumber} from './research-ui.mjs';

export function evolutionControls(ui,onEdit){
  const {el,tr:t,input,field,ref}=ui;
  const area=ref(el('div','ec-stack'),'evolution-settings');
  const number=(key,min,max,step='any')=>input('number','evolution-'+key,{min,max,step,required:true});
  const fields={steps:number('steps',1,500,1),tolerance:number('tolerance',.00001,10),maxStep:number('max-step',.0001,1),
    dt:number('dt',.001,2),temperature:number('temperature',0,5000),seed:number('seed',0,4294967295,1)};
  const grid=el('div','ec-grid2'),more=el('details','ec-details');
  const steps=field('',fields.steps),tolerance=field(t('最大力 (eV/Å)','Max force (eV/Å)'),fields.tolerance);
  const dt=field(t('步长 (fs)','Time step (fs)'),fields.dt),temperature=field(t('初温 (K)','Initial T (K)'),fields.temperature);
  grid.append(steps,tolerance,dt,temperature);
  const maxStep=field(t('单步位移上限 (Å)','Max step (Å)'),fields.maxStep);
  const seed=field(t('随机种子','Random seed'),fields.seed);
  const hint=el('p','rs-note'),method=el('p','rs-note');
  more.append(el('summary','',t('高级设置','Advanced settings')),maxStep,seed,method,
    el('p','rs-note',t('限 128 个原子、500 步，含初始帧共 25,000 个原子记录。暂不支持固定原子或固定轴。',
      'Up to 128 atoms, 500 steps and 25,000 atom records including the initial frame. Fixed atoms or axes are unsupported.')));
  area.append(grid,hint,more);
  function show(mode){
    area.hidden=!isEvolution(mode);
    if(area.hidden)return;
    const md=mode==='nve';
    steps.firstElementChild.textContent=md?t('步数','Steps'):t('最大步数','Max steps');
    tolerance.hidden=maxStep.hidden=md;
    dt.hidden=temperature.hidden=seed.hidden=!md;
    hint.textContent=md?t('固定晶胞 · 按初温重新赋速，不沿用已有速度。运行中不控温。请检查能量漂移。',
      'Fixed cell. Reinitialize velocities at the chosen temperature. No thermostat. Check energy drift.'):
      t('固定晶胞 · 只移动原子。所有原子的力都不超过阈值时收敛。','Fixed cell. Move atoms until every force magnitude is at or below the threshold.');
    method.textContent=md?t('采用元素平均原子量、去除质心运动并重标初温，使用速度 Verlet 积分。轻元素建议缩短步长。',
      'Standard atomic weights, zero center-of-mass motion, rescaled initial temperature and velocity Verlet integration. Try a smaller step for light elements.'):
      t('沿受力方向下降。若势能没有降低，逐次将步长减半。无法继续下降时保留上一个有效构型。',
        'Follow the forces and halve the step until energy decreases. If the search stalls, keep the last accepted geometry.');
  }
  function fill(settings=evolutionSettings({steps:25})){
    for(const [key,input] of Object.entries(fields))input.value=settings[key];
  }
  function read(mode,model){
    const keys=mode==='nve'?['steps','dt','temperature','seed']:['steps','tolerance','maxStep'];
    return evolutionSettings({mode,model,...Object.fromEntries(keys.map(k=>[k,fields[k].valueAsNumber]))});
  }
  for(const input of Object.values(fields))input.oninput=onEdit;
  fill();
  return {area,read,show,fill};
}

export function evolutionViewer(ui,selectStep,saveSeries,saveXyz){
  const {el,win,btn,row,ref,tr:t,input}=ui;
  const section=ref(el('div','ec-stack ec-playback'),'trajectory');
  const state=ref(el('strong'),'evolution-state');
  const label=ref(el('span','rs-note'),'evolution-frame');
  const slider=input('range','step',{min:0,step:1,value:0});
  slider.setAttribute('aria-label',t('轨迹步号','Trajectory step'));
  const play=btn(t('播放','Play'),'play',toggle,'plain');
  const xyz=btn(t('轨迹 ExtXYZ','Trajectory ExtXYZ'),'trajectory-xyz',()=>{pause();saveXyz();},'plain');
  const dat=btn(t('逐步数据 DAT','Step data DAT'),'trajectory-dat',()=>{pause();saveSeries();},'plain');
  dat.disabled=!saveSeries;xyz.disabled=!saveXyz;
  const context=el('p','rs-note');
  const timeline=row(play,slider,label);
  timeline.classList.add('ec-timeline');
  section.append(state,row(xyz,dat),context);
  let timer;
  function pause(){
    win.clearInterval(timer);timer=null;
    play.textContent=t('播放','Play');play.setAttribute('aria-pressed','false');
  }
  function toggle(){
    if(timer!=null)return pause();
    if(slider.valueAsNumber>=Number(slider.max))selectStep(0);
    play.textContent=t('暂停','Pause');play.setAttribute('aria-pressed','true');
    timer=win.setInterval(()=>{
      const next=slider.valueAsNumber+1;
      if(next<=Number(slider.max))selectStep(next);
      if(next>=Number(slider.max))pause();
    },250);
  }
  slider.oninput=()=>{pause();selectStep(slider.valueAsNumber);};
  function show(run){
    pause();
    section.hidden=timeline.hidden=!run.evolution;
    if(section.hidden)return;
    const {status}=run.evolution,steps=run.samples.length-1;
    slider.max=steps;
    play.disabled=slider.disabled=steps===0;
    const messages={converged:t('力已收敛','Forces converged'),'step-limit':t('已达步数上限，力未收敛','Step limit reached. Forces have not converged.'),
      stalled:t('未找到更低势能，力未收敛','No lower energy found. Forces have not converged.'),completed:t('NVE 短程试算完成','Short NVE run complete')};
    state.classList.toggle('rs-problem',status==='stalled'||status==='step-limit');
    state.textContent=messages[status]+' · '+steps+t(' 步',' steps');
    context.textContent=run.settings.mode==='nve'?
      t('轨迹含初始帧和速度 (Å/fs)。总能量漂移相对第 0 步，若持续增大请缩短步长。','Trajectory includes step zero and velocities (Å/fs). Drift is relative to step zero. Reduce the time step if drift grows.'):
      t('第 0 步为原结构，只保留势能下降的步骤。可另存当前构型，再从结构工作台打开。','Step zero is the input. Only downhill steps are retained. Save the selected geometry to open it in Structure.');
  }
  function update(sample){
    slider.value=sample.step;
    label.textContent=sample.step+' / '+slider.max+(sample.timeFs!=null?' · '+prettyNumber(sample.timeFs,7)+' fs':'');
    slider.setAttribute('aria-valuetext',label.textContent);
  }
  return {section,timeline,pause,show,update};
}
