'use strict';
// RDT_ENERGY_ONLY=1. Actual workbench, module Worker and both packaged weights.
// The file picker and save bridge capture only synthetic text in memory.
module.exports=async({cdp,wait,nav,assert,screenshot,click,clickText,listing,openSource,frame,saves})=>{
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const field=key=>'.ec-dialog [data-rs="'+key+'"]';
  const quickField=key=>'.pw-workbench[open] [data-rs="'+key+'"]';
  const value=(key,prop='value')=>call((s,p)=>document.querySelector(s)[p],field(key),prop);
  const push=key=>click(field(key));
  const edit=async(key,input)=>call((s,v)=>{
    const x=document.querySelector(s);
    if(x.disabled)throw Error('disabled '+s);
    x.value=v;
    if(x.value!==v)throw Error('invalid '+s+' '+v);
    for(const key of ['input','change'])x.dispatchEvent(new Event(key,{bubbles:true}));
  },field(key),String(input));
  const upload=text=>call((s,text)=>{
    const x=document.querySelector(s),d=new DataTransfer();
    d.items.add(new File([text],'parameters.json',{type:'application/json'}));
    x.files=d.files;x.dispatchEvent(new Event('change',{bubbles:true}));
  },field('settings-file'),text);
  const opening=async()=>{
    await click('.swb-energy-open');
    await wait('quick energy workbench','!!document.querySelector(".pw-workbench[open]")');
    const tasks=await call(()=>[...document.querySelectorAll('.pw-workbench[open] [data-rs=task] option')].filter(x=>x.value).map(x=>x.value));
    assert.deepEqual(tasks,['single','relax']);
    await click('.pw-workbench[open] [data-rs=legacyCalculator]');
    await wait('energy dialog','!!document.querySelector(".ec-dialog[open]")');
  };
  const complete=async()=>{
    assert.equal(await value('run','disabled'),false,await value('status','textContent'));
    await push('run');
    await wait('worker returns','document.querySelector(".ec-dialog progress").hidden',90000);
    assert.equal(await value('results','hidden'),false,await value('status','textContent'));
    assert.ok(await value('force-canvas','width')>0);
    assert.ok(await call(()=>document.querySelector('.ec-dialog .ec-sites tbody tr')!==null));
  };
  const layout=async()=>{
    const fit=await call(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      return [...document.querySelectorAll('.ec-dialog,.ec-dialog :is(.rs-main,.ec-layout,.rs-card,.ec-grid2,.ec-grid3,.ec-metric)')]
        .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2)
        .map(n=>[n.className,n.clientWidth,n.scrollWidth]);
    });
    assert.deepEqual(fit,[]);
  };
  const escape=async()=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait('calculator closed','!document.querySelector(".ec-dialog")');
  };
  await wait('homepage','!!document.querySelector("#downloadsHome")');
  await require('./potential-fixture.cjs')(cdp);
  await nav('文件');await wait('server','!!document.querySelector("#serverChoices button")');
  await click('#serverChoices button');await listing();await openSource();await frame(1,4);
  await clickText('.swb [role=tab]','分析');
  await click('.swb-section-choice[data-section=structure]');
  await click('[data-work-tool=energy]');
  await opening();
  assert.equal(await value('preset'),'quick');
  assert.match(await value('identity','textContent'),/OSi/);
  await complete();
  await push('pin');
  await edit('preset','pressure');
  assert.equal(await value('pressure'),'100');
  await edit('model','both');await edit('steps',3);
  await call(()=>{for(const s of ['run','cancel'])document.querySelector('.ec-dialog [data-rs='+s+']').click();});
  assert.equal(await value('results','hidden'),true);
  assert.match(await value('status','textContent'),/取消/);
  await complete();
  assert.match(await value('reference','textContent'),/ΔE = 0 /);
  assert.match(await value('difference','textContent'),/ΔP/);
  await push('diff-site');await edit('order','difference');
  await edit('result-model',1);
  assert.doesNotMatch(await value('reference','textContent'),/ΔE/);
  await edit('plot-field','enthalpy');
  await push('point-1');
  assert.equal(await value('point'),'1');
  assert.equal(await call(()=>document.querySelectorAll('.ec-dialog svg[data-rs=scan-plot] circle').length),6);
  await push('site-1');assert.match(await value('atom','textContent'),/^#2 O/);
  await push('show-arrows');
  assert.equal(await call(()=>document.querySelector('.ec-dialog canvas').dataset.vectors),'0');
  await push('show-arrows');await push('fit');
  for(const k of ['point-dat','xyz','scan-dat','save-settings'])await push(k);
  const files=await saves();
  assert.deepEqual(files.map(x=>x.name.split('energy-').at(-1)),['forces.dat','forces-xyz.extxyz','volume.dat','settings.json']);
  assert.match(files[0].text,/MatterSim_1M_v1.0.0/);assert.match(files[1].text,/forces:R:3/);
  assert.match(files[2].text,/two_model_difference/);
  await edit('steps',2);
  assert.equal(await value('run','disabled'),true);
  assert.equal(await value('results','hidden'),true);
  await push('reset');await upload(files[3].text);
  await wait('imported','document.querySelector(".ec-dialog [data-rs=steps]").value==="3"');
  assert.equal(await value('model'),'both');
  assert.match(await value('model-description','textContent'),/绝对能量|absolute energies/i);
  await edit('mode','nve');
  assert.equal(await value('model'),'');
  assert.equal(await value('run','disabled'),true);
  assert.ok(await call(()=>document.querySelector('.ec-dialog [data-rs=model] option[value=both]').hidden));
  await edit('mode','scan');
  assert.equal(await value('model'),'both');
  assert.equal(await value('run','disabled'),false);
  assert.equal(await value('steps'),'3');
  await push('open-pbc');assert.equal(await value('run','disabled'),true);
  assert.equal(await value('pressure'),'100');
  await push('reset');
  await upload('{"format":"X"}');
  await wait('invalid settings','document.querySelector(".ec-dialog [data-rs=status]").classList.contains("rs-problem")');
  await edit('mode','nve');await edit('evolution-steps',2);await edit('evolution-dt',.2);
  await complete();
  for(const k of ['trajectory-xyz','trajectory-dat','save-settings','point-dat','xyz'])await push(k);
  const track=(await saves()).slice(-5);
  assert.deepEqual(track.map(f=>f.name.split('energy-').at(-1)),['trajectory-xyz.extxyz','nve.dat','settings.json','forces.dat','forces-xyz.extxyz']);
  assert.equal(track[0].text.match(/velocity_units=/g).length,3);
  assert.match(track[1].text,/energy_drift_eV/);
  assert.match(track[3].text,/# step 2/);assert.match(track[4].text,/time_fs=0\.4/);
  await push('reset');await upload(track[2].text);
  await wait('NVE settings restored','document.querySelector(".ec-dialog [data-rs=mode]").value==="nve"');
  assert.equal(await value('evolution-dt'),'0.2');
  assert.equal(await value('evolution-steps'),'2');
  await edit('evolution-dt',0);
  assert.equal(await value('run','disabled'),true);
  await edit('mode','relax');assert.equal(await value('run','disabled'),false);
  await escape();
  for(const [lang,theme] of [['zh-CN','light'],['en','dark']]){
    await size(1360,1330);
    await call(async(lang,theme)=>{
      document.documentElement.dataset.theme=theme;
      await window.rdtLocale.setLanguage(lang);
      const {showEnergyCalculator}=await import('/structure/energy-calculator-view.mjs');
      const pos=[[0,0,0],[.25,.25,.25],[0,.5,.5],[.25,.75,.75],[.5,0,.5],[.75,.25,.75],[.5,.5,0],[.75,.75,.25]];
      const f={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
        atoms:pos.map((r,i)=>({id:i+1,element:'Si',position:r.map(x=>5.43*x)}))};
      const edit=structuredClone(f);edit.atoms[1].position[1]+=.22;
      showEnergyCalculator({doc:document,frame:edit,original:f,sourceLabel:lang==='en'?'Working copy':'当前工作副本',
        save:async()=>({cancelled:true})});
    },lang,theme);
    await layout();
    await edit('mode','relax');await edit('evolution-steps',3);await edit('evolution-tolerance',.00001);
    await complete();await layout();
    assert.match(await value('evolution-state','innerText'),/未收敛|not converged/);
    assert.equal(await value('step'),'3');
    assert.equal(await value('trajectory','hidden'),false);
    assert.equal(await value('jump-scan','hidden'),true);
    const lastMetrics=await value('metrics','textContent');
    await edit('step',0);assert.notEqual(await value('metrics','textContent'),lastMetrics);
    await push('play');
    await wait('playback to final step','document.querySelector(".ec-dialog [data-rs=step]").value==="3"');
    assert.equal(await value('metrics','textContent'),lastMetrics);
    await edit('mode','nve');await edit('model','mattersim');await edit('evolution-steps',2);
    await edit('evolution-temperature',300);
    await complete();
    assert.match(await value('metrics','textContent'),/总能量漂移|Energy drift/);
    assert.doesNotMatch(await value('metrics','textContent'),/静态焓|Static H/);
    if(lang==='en')assert.doesNotMatch(await value('results','innerText'),/[\u4e00-\u9fff]/);
    await size(1420,1020);await layout();
    await call(()=>{document.querySelector('.ec-dialog .rs-main').scrollTop=0;});
    if(lang==='zh-CN')await screenshot('11-potential-nve');
    for(const [w,h] of [[960,700],[390,640]]){await size(w,h);await layout();}
    await push('play');await edit('evolution-steps',0);
    assert.equal(await value('results','hidden'),true);assert.equal(await value('run','disabled'),true);
    await size(1360,1330);await push('reset');
    await edit('preset','pressure');await edit('model','both');
    await complete();
    const name=lang==='en'?'en':'zh';
    await layout();
    const content=await call(()=>document.querySelector('.ec-dialog').innerText);
    if(lang==='en')assert.doesNotMatch(content,/[\u4e00-\u9fff]/);
    else assert.match(content,/静态焓/);
    await edit('point',4);await edit('result-model',1);
    await push('jump-scan');
    assert.ok(await call(()=>!!document.activeElement.querySelector('[data-rs=scan-plot]')));
    await call(()=>{document.activeElement.blur();document.querySelector('.ec-dialog .rs-main').scrollTop=0;});
    await screenshot('energy-pressure-'+name,'.ec-dialog .ec-line-key');
    await edit('preset','compare');await complete();
    await push('point-dat');assert.match(await value('export-status','textContent'),/取消|cancelled/i);
    await push('pin');
    await edit('source',1);assert.equal(await value('results','hidden'),true);
    await complete();assert.match(await value('reference','textContent'),/ΔE/);
    await edit('source',0);await complete();
    await push('unpin');
    assert.ok(await value('jump-scan','hidden'));
    await push('jump-forces');
    assert.ok(await call(()=>!!document.activeElement.querySelector('[data-rs=sites]')));
    await call(()=>document.activeElement.blur());
    await screenshot('energy-forces-'+name);
    assert.equal(await value('pressure-review','hidden'),true);
    await edit('preset','extreme');await edit('model','both');await complete();
    assert.match(await value('warnings','textContent'),/Pressure rises|内压随体积/);
    await edit('result-model',1);
    await size(390,640);await layout();
    await push('review-rise-0');
    assert.equal(await value('result-model'),'0');assert.equal(await value('point'),'0');
    assert.match(await value('pressure-review','textContent'),/Pressure rises|内压也升高/);
    assert.ok(await call(()=>document.activeElement.dataset.rs==='pressure-review'));
    await push('rise-end-1');assert.equal(await value('point'),'1');
    await push('max-pressure-gap');assert.equal(await value('point'),'0');
    await layout();
    for(const [w,h] of [[960,700],[720,540],[390,640]]){
      await size(w,h);await layout();
      await edit('preset','volume');await complete();await layout();
      assert.equal(await value('pressure-review','hidden'),true);
      assert.equal(await call(()=>!!document.querySelector('.ec-dialog [data-rs=max-pressure-gap],.ec-dialog [data-rs=review-rise-0]')),false);
    }
    await escape();
  }
  // The shortcut opens the constrained quick flow; applying its final relax
  // frame edits a workbench copy and can be undone back to the original frame.
  await click('.swb-energy-open');
  await wait('quick apply workbench','!!document.querySelector(".pw-workbench[open]")');
  const quickTasks=await call(()=>[...document.querySelectorAll('.pw-workbench[open] [data-rs=task] option')].filter(x=>x.value).map(x=>x.value));
  assert.deepEqual(quickTasks,['single','relax']);
  const qset=async(key,v)=>call((s,v)=>{
    const x=document.querySelector(s);x.value=String(v);
    x.dispatchEvent(new Event(x.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },quickField(key),v);
  const baseline=await call(()=>document.querySelector('.swb-canvas').toDataURL());
  const undoState=()=>call(()=>{
    const b=[...document.querySelectorAll('.swb button')].find(x=>/^(Undo|撤销)$/.test(x.textContent.trim()));
    return b?{disabled:b.disabled,text:b.textContent.trim()}:null;
  });
  await qset('task','relax');await qset('cellMode','volume');await qset('pressureGPa',1);await qset('steps',2);
  await click(quickField('calculate'));
  await wait('quick relaxation result','!!document.querySelector(".pw-workbench[open] [data-rs=applyResult]")',120000);
  await click('.pw-workbench[open] [data-rs=applyResult]');
  await wait('relaxation applied','!document.querySelector(".pw-workbench[open]")');
  const appliedUndo=await undoState();
  assert.ok(appliedUndo&&!appliedUndo.disabled,'apply must add a reversible workbench edit');
  const appliedFrame=await call(()=>document.querySelector('.swb-canvas').toDataURL());
  assert.notEqual(appliedFrame,baseline,'applied final relaxation frame must change the working copy');
  await clickText('.swb button',appliedUndo.text);
  await wait('workbench edit undone','[...document.querySelectorAll(".swb button")].some(x=>/^(Undo|撤销)$/.test(x.textContent.trim())&&x.disabled)');
  assert.equal(await call(()=>document.querySelector('.swb-canvas').toDataURL()),baseline,'undo must restore the original working-copy frame');
  await size(1360,900);
  await click('.swb-inspector-shell .rdt-pane-tabs [role=tab]:nth-of-type(3)');
  assert.equal(await call(()=>!!document.querySelector('.swb-feedback')),false);
  const ready=async()=>{
    await wait('live energy','["ready","error"].includes(document.querySelector(".swb-feedback")?.dataset.phase)',90000);
    const [phase,content,values]=await call(()=>{
      const p=document.querySelector('.swb-feedback');
      return [p.dataset.phase,p.innerText,[...p.querySelectorAll('strong')].map(x=>Number(x.textContent))];
    });
    assert.equal(phase,'ready',content);assert.equal(values.length,2);assert.ok(values.every(Number.isFinite));
    return values;
  };
  const chooseModel=id=>call(id=>{
    const s=document.querySelector('.swb-feedback-model');s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));
    return [s.value,document.querySelectorAll('.swb-feedback-output strong').length];
  },id);
  const currentImage=()=>call(()=>document.querySelector('.swb-canvas').toDataURL());
  const preFeedback=await currentImage();
  await click('.swb-feedback-toggle');
  const original=await ready();
  assert.equal(await currentImage(),preFeedback,'reading energy must not alter the canvas');
  assert.doesNotMatch(await call(()=>document.querySelector('.swb-feedback').innerText),/[\u4e00-\u9fff]/);
  await clickText('.swb button','Redo');
  const revised=await ready();
  assert.notDeepEqual(original,revised);
  await clickText('.swb button','Undo');assert.deepEqual(await ready(),original);
  assert.deepEqual(await chooseModel('mattersim'),['mattersim',0]);
  assert.notDeepEqual(await ready(),original);
  assert.deepEqual(await chooseModel(''),['',0]);
  assert.equal(await call(()=>document.querySelector('.swb-feedback').dataset.phase),'empty');
  await chooseModel('nep89');assert.deepEqual(await ready(),original);
  await call(async()=>{await window.rdtLocale.setLanguage('zh-CN');window.setThemePreference('light');});
  await wait('Chinese feedback','document.querySelector(".swb-feedback").textContent.includes("最大力")');
  await screenshot('80-editor-energy','.swb-feedback');
  await size(390,720);
  await call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  if(!await call(()=>document.querySelector('.swb-feedback').clientWidth))await click('.swb-find-tools');
  await wait('live editor visible on mobile','!!document.querySelector(".swb-feedback")?.clientWidth');
  await call(()=>{
    document.querySelector('.swb-feedback-more').open=true;
    document.querySelector('.swb-feedback-model').focus({preventScroll:true});
  });
  await screenshot('81-editor-phone','.swb-feedback');
  assert.deepEqual(await call(()=>[...document.querySelectorAll('.swb-feedback,.swb-feedback>*')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.className)),[]);
  await click('.swb-feedback-locate');
  await wait('located atom','!!document.querySelector(".swb-feedback-locate")&&document.querySelector(".swb-feedback").dataset.phase==="ready"');
  await chooseModel('mattersim');await click('.swb-feedback-toggle');
  assert.equal(await call(()=>!!document.querySelector('.swb-feedback')),false);
  console.log('Live energy feedback with real NEP89 and MatterSim: undo, redo, view, locale, model swap and cancel OK');
  console.log('Offline energy, forces, relaxation, NVE, playback, cancel, settings, exports, 2 models, 2 languages and narrow layouts OK');
};
