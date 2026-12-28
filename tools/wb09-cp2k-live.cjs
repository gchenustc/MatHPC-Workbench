'use strict';

// Actual Features → CP2K input route with isolated fixture state. No writes
// to user data or exports; a local synthetic fixture supplies the structure.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
  const q=JSON.stringify,query=s=>'document.querySelector('+q(s)+')';
  const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
  const dialog='dialog.cp2k-builder[open]',preview=dialog+' .cp2k-builder-preview';
  const realSpace=dialog+' [data-cp2k-real-space]',title=realSpace+' summary';
  const field=id=>dialog+' [data-cp2k-field='+id+']';
  const visible=s=>wait(s,'!!'+query(s)+'?.getClientRects().length');
  const encoded=(s,re,fail=false)=>wait((fail?'absent ':'present ')+re,
    (fail?'!':'')+'new RegExp('+q(re.source)+','+q(re.flags)+').test('+query(s)+'?.value||"")');
  const actual=async (key,code=0)=>{
    for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',
      {type,key,code:key===' '?'Space':key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code});
  };
  const mouse=async(s)=> {
    await visible(s);
    const pt=await run(s=>{
      const el=document.querySelector(s);
      el.scrollIntoView({block:'center',behavior:'instant'});
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2,y=r.top+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Obscured: '+s);
      return {x,y};
    },s);
    for(const type of ['mousePressed','mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent',{type,...pt,button:'left',clickCount:1});
  };
  const set=async (s,value)=>{
    await visible(s);
    await run((s,value)=>{
      const el=document.querySelector(s);
      el.value=value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    },s,String(value));
  };
  const selectTab=async s=>{
    const pane=await run(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,s);
    await mouse(dialog+' [role=tab][aria-controls="'+pane+'"]');
  };
  const focus=async s=>{
    await visible(s);
    await run(s=>{
      document.querySelector(s).scrollIntoView({block:'center',behavior:'instant'});
      return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },s);
    const state=await run(s=>{
      const node=document.querySelector(s);node.focus({preventScroll:true});
      return {focused:document.activeElement===node,active:document.activeElement?.outerHTML.slice(0,160),
        type:node.type,disabled:node.disabled,tabIndex:node.tabIndex,hidden:node.closest('[hidden]')?.className};
    },s);
    assert.equal(state.focused,true,'Focus '+s+' '+JSON.stringify(state));
  };
  await fs.writeFile(path.join(demo,'WB09-water.xyz'),'3\nWB09 synthetic H2O\nO 0 0 0\nH .757 .586 0\nH -.757 .586 0\n',{flag:'wx'});
  await localTaskSelection(['WB09-water.xyz']);
  const launch='[data-work-panel=calculation] button[data-engine=cp2k]',row='[data-feature=cp2k-input]';
  const fromCall=f.calls.length;
  for (const lang of ['zh-CN','en']) {
    const en=lang==='en';
    await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
    await wait('locale changed','document.documentElement.lang==='+q(lang));
    if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:680,deviceScaleFactor:1.5,mobile:false});
    try{
      await click('#sidebar [data-nav=features]');
      await set('#featureSearch','CP2K');
      await mouse(row+' summary');
      await mouse(row+' button.primary');
      await mouse('.input-start[open] [data-start-input=workbench]');
      await visible(launch);
      assert.equal(await cdp.eval('!!'+query(dialog)),false,'Opening a feature must not run the generator in the picker');
      await mouse(launch);await visible(preview);
      await encoded(preview,/&(?:ELF_CUBE|MO_CUBES) ON/,true);
      await selectTab(title);await visible(title);
      assert.match(await run(s=>document.querySelector(s).textContent,title),en?/Real-space analysis CUBEs/:/实空间分析 CUBE/);
      await focus(title);
      await wait('compatibility appears for keyboard focus',query(dialog+' .ig-tooltip')+'?.textContent.includes("CP2K 9.1")');
      await actual('Escape',27);
      await wait('only compatibility tip closes','!!'+query(dialog)+'&&!'+query(dialog+' .ig-tooltip'));
      await mouse(title);
      await wait('real-space details open',query(realSpace)+'?.open===true');
      await visible(field('moCubes'));
      await focus(field('moCubes'));
      await actual(' ',32);
      await encoded(preview,/&MO_CUBES ON\s+NHOMO 1\s+NLUMO 1/);
      await set(field('moLumo'),2);
      await set(field('moStrideY'),3);
      await encoded(preview,/NHOMO 1\s+NLUMO 2\s+STRIDE 2 3 2/);
      await set(field('moAddedMos'),1);
      await wait('invalid virtual count detected',query(field('moAddedMos'))+'?.getAttribute("aria-invalid")==="true"');
      await wait('invalid preview blank',query(preview)+'?.value===""');
      await set(field('moAddedMos'),2);
      await encoded(preview,/ADDED_MOS 2/);
      await actual('Tab',9);
      await mouse(field('elfCube'));
      await set(field('elfStrideZ'),6);
      await set(field('elfDensityCutoff'),'2e-8');
      await encoded(preview,/&ELF_CUBE ON\s+STRIDE 2 2 6\s+DENSITY_CUTOFF 2e-8/);
      const runtime=dialog+' [data-cp2k-role=runtime]';
      await wait('distinct expected patterns',query(runtime)+'?.textContent.includes("WFN_")&&'+query(runtime)+'?.textContent.includes("ELF_S")');
      const originalText=await cdp.eval(query(preview)+'.value');
      await cdp.eval('window.rdtLocale.setLanguage('+q(en?'zh-CN':'en')+')');
      await wait('existing dialog translates without a rebuild',query(title)+'?.textContent.includes('+q(en?'实空间分析 CUBE':'Real-space analysis CUBEs')+')');
      assert.equal(await cdp.eval(query(preview)+'.value'),originalText);
      await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
      await wait('language restored','document.documentElement.lang==='+q(lang));
      const side=await run(s=>{const n=document.querySelector(s);return {w:n.clientWidth,scroll:n.scrollWidth};},dialog);
      assert.ok(side.scroll<=side.w+3,'No horizontal overflow in the builder: '+JSON.stringify(side));
      await selectTab(field('run'));await chooseTask('cp2k','GEO_OPT');
      await encoded(preview,/RUN_TYPE GEO_OPT/);
      await encoded(preview,/&(?:ELF_CUBE|MO_CUBES) ON|ADDED_MOS/,true);
      await selectTab(title);
      assert.equal(await run(s=>document.querySelector(s).disabled,field('moCubes')),true);
      await selectTab(field('run'));await chooseTask('cp2k','ENERGY_FORCE');
      await encoded(preview,/&MO_CUBES ON\s+NHOMO 1\s+NLUMO 2/);
      await selectTab(title);
      await mouse(field('moCubes'));
      await encoded(preview,/&MO_CUBES ON|ADDED_MOS/,true);
      await encoded(preview,/&ELF_CUBE ON/);
      await mouse(field('elfCube'));
      await encoded(preview,/&ELF_CUBE ON/,true);
      await actual('Escape',27);await wait('builder closes','!'+query(dialog));
      await wait('focus restored to user launcher',query(launch)+'===document.activeElement');
      await click('[data-action=close-workbench]');await visible('#localFiles');
      console.log('WB09 F01/F02 actual Feature card → builder: keyboard, validation, output preview, task isolation, no writes, '+lang);
    }finally{
      if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
  }
  assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
  assert.deepEqual(f.calls.slice(fromCall).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
  assert.deepEqual(cdp.errors,[]);
};
