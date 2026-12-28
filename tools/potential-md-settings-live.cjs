'use strict';
const path=require('node:path');

// Run real controls in an empty profile with the local test weights. Do not
// install anything in the desktop profile or depend on a model download.
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,exists,show,push,prop,set,fit,library,upload}=require('./potential-live-driver.cjs')(driver);
  const picker='dialog.pw-md-picker[open]',plan='dialog.pw-schedule-dialog[open]';
  const work='dialog.pw-workbench[open]';
  const ready=()=>wait('ready for MD','document.querySelector('+q(selector('calculate'))+')?.disabled===false');
  const shown=k=>cdp.eval(exists(selector(k)));
  const key=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
  const top=async(label,target)=>{
    await call(target=>{
      document.activeElement?.blur();
      if(target)document.querySelector(target).scrollIntoView({block:'center',behavior:'instant'});
      else document.querySelector('.pw-workbench[open] .rs-main').scrollTop=0;
    },target);
    await fit(label);
  };
  const stage=(i,k)=>'.pw-stage-list > .pw-protocol-stage:nth-child('+i+') [data-rs="potentialStage-'+k+'"]';
  const value=(i,k,attr='value')=>call((s,a)=>document.querySelector(s)?.[a],stage(i,k),attr);
  const change=(i,k,v)=>call((s,v)=>{
    const x=document.querySelector(s);
    if(!x?.getClientRects().length||x.disabled||x.readOnly)throw Error('Stage control not editable '+s);
    x.value=v;
    x.dispatchEvent(new Event(x.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },stage(i,k),v);
  const fold=async i=>click('.pw-stage-list > .pw-protocol-stage:nth-child('+i+') > summary');
  const pick=async k=>{await push('chooseDynamics');await show(picker);await click(picker+' [data-rs="mdTask-'+k+'"]');};
  await wait('home','!!document.querySelector("#homePotential")');
  await size(1440,990);
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN");document.documentElement.dataset.theme="light"');
  await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await click(library('use-nep89'));await ready();
  const list=await call(s=>[...document.querySelector(s).options].map(o=>o.value),selector('task'));
  assert.ok(list.includes('md'));
  for(const key of ['ensembleRun','ramp','anneal','protocol','load','quench'])assert.ok(!list.includes(key));
  await set('task','md');await set('initialK',300);await set('dt',.4);await set('steps',100);
  assert.equal(await shown('temperature'),false);
  await set('ensemble','npt');await set('temperature',600);await set('pressureGPa',2);await ready();
  assert.equal(await prop('endTemperature'),'600');assert.equal(await prop('endPressure'),'2');
  await top('57-md-single');
  await set('endTemperature',300);await set('endPressure',5);
  await set('temperature',800);await set('pressureGPa',1);
  assert.equal(await prop('endTemperature'),'300');assert.equal(await prop('endPressure'),'5');
  await push('showSchedule');await show(plan);
  const single=await call(s=>document.querySelector(s).innerText,plan);
  assert.match(single,/800 → 300 K/);assert.match(single,/1 → 5 GPa/);
  assert.equal(await call(s=>document.querySelectorAll(s+' .pw-plan-profile').length,plan),2);
  await fit('57-md-single-ramp');await click(plan+' [data-rs=close]');
  await set('endTemperature','');assert.equal(await prop('calculate','disabled'),true);
  await set('ensemble','nve');await ready();
  for(const k of ['temperature','endTemperature','pressureGPa','endPressure'])assert.ok(!await shown(k));
  await set('ensemble','nvt');assert.equal(await prop('endTemperature'),'');
  await set('endTemperature',600);await push('showSchedule');await show(plan);
  assert.match(await call(s=>document.querySelector(s).innerText,plan),/800 → 600 K/);
  await click(plan+' [data-rs=planEdit-1]');assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'endTemperature');
  await set('ensemble','npt');await set('temperature',600);await set('pressureGPa',2);await set('endPressure',2);
  await ready();
  assert.equal(await prop('mdSampling','textContent'),'系综采样');
  await call(s=>document.querySelector(s).focus(),selector('chooseDynamics'));await key('Enter',13);await show(picker);
  assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'mdTask-md');
  assert.equal(await call(s=>document.querySelectorAll(s+' .pw-md-choices button').length,picker),5);
  await fit('57-md-picker');
  await key('ArrowRight',39);assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'mdTask-protocol');
  for(const expected of ['seedReplicas','seedReplicas']){
    await key('ArrowDown',40);assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'mdTask-'+expected);
  }
  await key('ArrowUp',38);assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'mdTask-protocol');
  await key('Escape',27);
  await wait('picker returns focus','document.activeElement===document.querySelector('+q(selector('chooseDynamics'))+')');
  assert.equal(await prop('steps'),'100');assert.equal(await prop('task'),'md');
  await push('runControls');await set('tauFs',75);await set('barostatInterval',4);await set('volumeStep',.5);
  await push('runControls');
  await push('mdSampling');assert.equal(await prop('task'),'ensembleRun');
  assert.ok(await call(s=>[...document.querySelector(s).options].some(o=>o.value==='resume'&&o.text.includes('精确续算')),selector('research-start')));
  assert.equal(await prop('research-dt'),'0.4');assert.equal(await prop('research-initialK'),'300');
  assert.equal(await prop('research-ensemble'),'npt');assert.equal(await prop('research-steps'),'100');
  assert.equal(await prop('research-temperature'),'600');assert.equal(await prop('research-pressureGPa'),'2');
  assert.equal(await prop('research-volumeStep'),'0.5');
  assert.match(await prop('samplingControls','textContent'),/温浴 75 fs.*每 4 步.*0\.5%/);
  await set('research-ensemble','npt');await set('research-barostat','scr');await set('research-initialK',240);
  await set('research-temperature',500);await set('research-pressureGPa',1);
  await push('samplingControls');await set('research-tauFs',60);await set('research-tauPFs',800);
  await ready();await top('57-md-baths',selector('samplingControls'));
  await set('research-start','resume');
  for(const k of ['dt','ensemble','initialK','temperature','barostat','tauPFs'])assert.ok(!await shown('research-'+k),k);
  await push('mdBasic');assert.equal(await prop('steps'),'100');assert.equal(await prop('temperature'),'600');
  await push('mdSampling');assert.equal(await prop('research-start'),'resume');
  await set('research-start','fresh');
  assert.equal(await prop('research-temperature'),'500');assert.equal(await prop('research-pressureGPa'),'1');
  await set('research-initialK',250);await pick('protocol');await set('stageTemplate','anneal');
  assert.equal(await prop('initialK'),'250');assert.equal(await prop('dt'),'0.4');
  assert.ok(!await shown('mdSampling'));assert.equal(await prop('programEnsemble'),'nvt');
  await set('programEnsemble','npt');await set('pressureGPa',2);
  await set('steps',40);await set('holdSteps',20);await set('coolSteps',60);
  await set('temperature',300);await set('peakTemperature',900);await set('endTemperature',300);
  await ready();await top('57-md-anneal');
  await push('showSchedule');await show(plan);
  const text=await call(s=>document.querySelector(s).innerText,plan);
  assert.match(text,/300 → 900 K/);assert.match(text,/900 → 300 K/);
  assert.match(text,/按 250 K 生成初速/);
  const profile=()=>call(s=>[...document.querySelectorAll(s+' .pw-plan-profile[data-target=bath] .pw-plan-segment')].map(e=>[
    Number(e.style.flexGrow),e.querySelector('path:last-child')?.getAttribute('d')??null]),plan);
  assert.deepEqual(await profile(),[[40,'M0 60 L100 4'],[20,'M0 4 L100 4'],[60,'M0 4 L100 60']]);
  assert.equal(text.match(/NPT/g).length,3);assert.match(text,/2 GPa/);
  await fit('57-md-anneal-plan');await click(plan+' [data-rs=planEdit-2]');
  assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'holdSteps');
  await set('holdSteps',2);assert.equal(await prop('barostatInterval'),'2');
  await set('programEnsemble','nvt');assert.ok(!await shown('pressureGPa'));await ready();
  await set('stageTemplate','protocol');assert.equal(await prop('initialK'),'250');
  await set('initialK',300);await set('dt',.5);
  await change(1,'endTemperature',900);await change(1,'steps',50);
  assert.equal(await value(2,'temperature'),'900');assert.ok(await value(2,'temperature','readOnly'));
  await fold(2);await click(stage(2,'holdT'));await push('potentialStageAdd');
  await click(stage(3,'holdT'));await change(3,'endTemperature',300);await change(3,'steps',60);
  await change(1,'endTemperature',950);
  assert.deepEqual(await Promise.all([value(2,'temperature'),value(2,'endTemperature'),value(3,'temperature')]),['950','950','950']);
  await click(stage(2,'linkT'));await change(2,'temperature',850);await change(1,'endTemperature',900);
  assert.equal(await value(3,'temperature'),'850');await click(stage(2,'linkT'));assert.equal(await value(3,'temperature'),'900');
  await change(1,'endTemperature','');assert.equal(await prop('showSchedule','disabled'),true);
  assert.equal(await prop('calculate','disabled'),true);assert.equal(await value(3,'temperature'),'');
  await change(1,'endTemperature',900);await ready();
  await fold(1);await fold(3);await top('57-md-stages','.pw-stage-list');
  await push('showSchedule');await show(plan);await fit('57-md-stage-plan');await click(plan+' [data-rs=close]');
  await fold(1);await fold(3);
  await change(2,'ensemble','nve');assert.equal(await value(2,'temperature'),undefined);
  assert.equal(await value(3,'temperature','readOnly'),false);
  await push('showSchedule');await show(plan);
  assert.deepEqual((await profile())[1],[25,null]);
  await fit('57-md-nve-plan');await click(plan+' [data-rs=close]');
  await change(1,'ensemble','npt');await change(2,'ensemble','npt');await change(1,'endPressure',2);
  assert.equal(await value(2,'startPressure'),'2');assert.ok(await value(2,'startPressure','readOnly'));
  await click(stage(2,'holdP'));assert.equal(await value(2,'endPressure'),'2');
  await click(stage(2,'localBath'));await change(2,'tauFs',30);await change(2,'barostatInterval',30);
  assert.equal(await prop('calculate','disabled'),true);
  await change(2,'barostatInterval',5);await ready();
  await top('57-md-stage-override',stage(2,'holdP'));
  await change(3,'ensemble','npt');
  assert.equal(await value(3,'startPressure'),'2');assert.ok(await value(3,'endPressure','readOnly'));
  await click(stage(3,'holdP'));await change(3,'endPressure',0);
  await change(1,'endPressure',4);
  assert.deepEqual(await Promise.all([value(2,'startPressure'),value(2,'endPressure'),value(3,'startPressure'),value(3,'endPressure')]),['4','4','4','0']);
  await change(1,'endPressure',2);await ready();
  await push('showSchedule');await show(plan);
  const pressurePlan=await call(s=>[...document.querySelectorAll(s+' .pw-schedule-item')].map(e=>e.innerText),plan);
  assert.match(pressurePlan[0],/压力目标 0 → 2 GPa/);assert.match(pressurePlan[1],/压力目标 2 GPa/);assert.match(pressurePlan[2],/压力目标 2 → 0 GPa/);
  assert.equal(await call(s=>document.querySelectorAll(s+' [data-target=pressure] .pw-plan-segment').length,plan),3);
  await fit('57-md-pressure-plan');await click(plan+' [data-rs=close]');
  await change(3,'ensemble','nvt');
  await change(1,'steps',2);await change(2,'steps',2);await change(2,'barostatInterval',1);await change(3,'steps',2);
  await click(selector('outputSettings')+'>summary');await set('outputLevel','custom');
  await set('outScope','stageEnds');
  assert.ok(!await shown('outEvery')&&!await shown('outThermalEvery'));
  await ready();await push('calculate');await show(selector('resultSeek'),90000);
  assert.equal(await prop('resultSeek','max'),'6');
  const out='dialog.pw-output-dialog[open] ';
  await push('exportSelection');await show(out+'[data-rs=outScope]');
  assert.deepEqual(await call(sel=>{
    const dlg=document.querySelector(sel);
    return [dlg.querySelector('[data-rs=outScope]').value,
      dlg.querySelector('[data-rs=exportSummary]').textContent.includes('3 个结构帧')];
  },out),['stageEnds',true]);
  await call(()=>{
    window.rdtNative??={};
    window.rdtNative.saveCp2kArchive=async(_name,bytes)=>{
      const {readStoredArchive}=await import('/structure/batch.mjs');
      const files=readStoredArchive(new Uint8Array(bytes));
      const read=n=>new TextDecoder().decode(files.get(n));
      const m=JSON.parse(read('export.json'));
      window.stageExport=[m.structureFrames,m.statisticsFrames,
        read('frames.dat').trim().split('\n').slice(1).map(r=>Number(r.split('\t')[0]))];
      return {ok:true};
    };
  });
  await click(out+'[data-rs=exportZip]');await wait('actual stage ends','!!window.stageExport');
  assert.deepEqual(await cdp.eval('window.stageExport'),[[2,4,6],[2,4,6],[2,4,6]]);
  await push('pw-home');await show(selector('chooseDynamics'));
  await set('task','md');assert.equal(await prop('steps'),'100');assert.equal(await prop('dt'),'0.5');
  assert.equal(await prop('outScope'),'all');
  assert.ok(await call(s=>document.querySelector(s).querySelector('option[value=stageEnds]').disabled,selector('outScope')));
  await set('task','anneal');await set('programEnsemble','npt');await set('holdSteps',20);
  assert.equal(await prop('outScope'),'stageEnds');
  await push('expandTemplate');await show('.pw-stage-confirm[open]');
  await click('.pw-stage-confirm[open] [data-rs=keepCustomStages]');assert.equal(await prop('task'),'anneal');
  await set('stageTemplate','protocol');assert.equal(await value(1,'steps'),'2');
  await set('stageTemplate','anneal');await push('expandTemplate');
  await click('.pw-stage-confirm[open] [data-rs=replaceCustomStages]');
  assert.equal(await prop('task'),'protocol');
  assert.deepEqual(await Promise.all([value(1,'steps'),value(2,'steps'),value(3,'steps')]),['40','20','60']);
  assert.equal(await value(1,'startPressure'),'2');assert.equal(await value(3,'endTemperature'),'300');
  await ready();
  // Passing through another task while a start option is hidden must not
  // undo the latest edit when that option is made visible again.
  const roundTrip=async()=>{await pick('protocol');await pick('md');};
  await pick('md');await set('initialK',250);await roundTrip();
  await set('initialK',480);await set('velocityStart','velocities');await roundTrip();
  await set('velocityStart','fresh');assert.equal(await prop('initialK'),'480');
  // The height scan also has a "start" setting, unrelated to velocities.
  await set('dt',.35);await set('task','adsorb');await set('task','md');
  assert.equal(await prop('dt'),'0.35');assert.equal(await prop('initialK'),'480');
  await set('velocityStart','velocities');await push('removeDrift');await roundTrip();
  assert.equal(await prop('removeDrift','checked'),true);
  await push('removeDrift');await set('velocityStart','fresh');await roundTrip();
  await set('velocityStart','velocities');assert.equal(await prop('removeDrift','checked'),false);
  await set('velocityStart','fresh');await push('mdSampling');
  await set('research-dt',3);await set('research-initialK',5001);await push('samplingControls');
  await set('research-seed',42.5);assert.equal(await prop('calculate','disabled'),true);
  await roundTrip();await ready();await push('mdSampling');
  assert.equal(await prop('research-dt'),'3');assert.equal(await prop('research-initialK'),'5001');
  assert.equal(await prop('research-seed'),'42.5');
  await set('research-dt',.3);await set('research-initialK',420);
  assert.equal(await prop('calculate','disabled'),true);
  await push('samplingControls');await set('research-seed',42);await ready();
  await pick('protocol');await ready();
  assert.equal(await prop('dt'),'0.3');assert.equal(await prop('initialK'),'420');assert.equal(await prop('seed'),'42');
  // Sampling an NVE trajectory with imported velocities needs no random seed.
  await pick('md');await push('mdSampling');await set('research-ensemble','nve');await set('research-start','velocities');
  await push('mdBasic');if(!await shown('seed'))await push('runControls');
  await set('seed',77);await push('mdSampling');assert.ok(!await shown('samplingControls'));
  await set('research-start','fresh');assert.equal(await prop('research-seed'),'42');await ready();
  await push('close');await wait('closed','!document.querySelector('+q(work)+')');
  if(process.env.RDT_MD_CURRENT_DESKTOP_ONLY==='1'){
    console.log('PASS MD settings · current desktop only · picker, drafts, thermal targets, stage overrides and NPT run');
    return;
  }
  for(const [lang,theme] of [['zh-CN','dark'],['en','light'],['en','dark'],['zh-CN','light']]){
    await call((l,t)=>{window.rdtLocale.setLanguage(l);document.documentElement.dataset.theme=t;},lang,theme);
    await size(1360,870);await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
    await set('task','md');await set('ensemble','nvt');await set('temperature',600);await push('chooseDynamics');await show(picker);
    const suffix=(lang==='en'?'en':'zh')+'-'+theme;
    for(const [w,h] of [[1360,870],[960,700],[840,650],[390,695],[320,600]]){
      await size(w,h);await fit(w===390||w===1360?'57-md-picker-'+suffix+'-'+w:'');
      const bad=await call(s=>[...document.querySelectorAll(s+' button')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.dataset.rs),picker);
      assert.deepEqual(bad,[],suffix+' picker overflow '+w);
    }
    await click(picker+' [data-rs="mdTask-protocol"]');
    await change(1,'ensemble','npt');await click(stage(1,'localBath'));
    for(const [w,h] of [[320,600],[390,695],[840,650],[960,700],[1360,870]]){
      await size(w,h);await top(w===390||w===1360?'57-md-override-'+suffix+'-'+w:'',stage(1,'localBath'));
    }
    await push('close');await wait('closed','!document.querySelector('+q(work)+')');
  }
  console.log('PASS MD settings · task picker, keyboard, drafts, thermal targets, stage links and overrides, NPT run, 2 languages × 2 themes × 5 sizes');
};
