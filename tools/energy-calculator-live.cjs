'use strict';
// RDT_ENERGY_ONLY=1. Actual workbench, module Worker and both packaged weights.
// The file picker and save bridge capture only synthetic text in memory.
module.exports=async({cdp,wait,nav,assert,screenshot,click,clickText,listing,openSource,frame,saves})=>{
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const field=key=>'.ec-dialog [data-rs="'+key+'"]';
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
  await push('open-pbc');assert.equal(await value('run','disabled'),true);
  assert.equal(await value('pressure'),'100');
  await push('reset');
  await upload('{"format":"X"}');
  await wait('invalid settings','document.querySelector(".ec-dialog [data-rs=status]").classList.contains("rs-problem")');
  await escape();
  for(const [lang,theme] of [['zh-CN','light'],['en','dark']]){
    await size(1360,1330);
    await call(async(lang,theme)=>{
      document.documentElement.dataset.theme=theme;
      window.rdtLocale.setLanguage(lang);
      const {showEnergyCalculator}=await import('/structure/energy-calculator-view.mjs');
      const pos=[[0,0,0],[.25,.25,.25],[0,.5,.5],[.25,.75,.75],[.5,0,.5],[.75,.25,.75],[.5,.5,0],[.75,.75,.25]];
      const f={units:'angstrom',cell:[[5.43,0,0],[0,5.43,0],[0,0,5.43]],pbc:[true,true,true],
        atoms:pos.map((r,i)=>({id:i+1,element:'Si',position:r.map(x=>5.43*x)}))};
      const edit=structuredClone(f);edit.atoms[1].position[1]+=.22;
      showEnergyCalculator({doc:document,frame:edit,original:f,sourceLabel:lang==='en'?'Working copy':'当前工作副本',
        save:async()=>({cancelled:true})});
    },lang,theme);
    await layout();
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
  console.log('Offline energy and forces: live trajectory, cancel, inputs, 4 exports, 2 models, 2 languages, 4 viewports OK');
};
