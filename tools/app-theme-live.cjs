'use strict';
// RDT_APP_THEME_ONLY=1 node tools/test_structure_live.js <Edge>
// Isolated user profile, synthetic files and servers, real Chromium layout.
module.exports=async ({cdp,wait,assert,screenshot,listing,sid,root,openSource,frame,canvasImage,files,click,noCellPath})=>{
  const q=JSON.stringify,call=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
  const key=async(key,windowsVirtualKeyCode,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode,modifiers});
  };
  const visible=s=>wait(s,'!!document.querySelector('+q(s)+')?.getClientRects().length');
  const tick=()=>cdp.eval('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))');
  const resize=async(width,height,deviceScaleFactor=1)=>{
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
    await tick();
  };
  const setView=async(w,h,lang,theme)=>{
    await resize(w,h);
    await cdp.eval('rdtLocale.setLanguage('+q(lang)+');setThemePreference('+q(theme)+')');
    await tick();
  };
  const pages=[
    ['home','#homeWorkspaceTools'],['local','#local-title-structure'],['features','.fc-card'],
    ['jobs','#jobQueryHint'],['terminal','#termHolder'],['transfers','#trBody'],['settings','#uiLanguage'],['files','#fileList .open']
  ];
  const snapshot=async(id)=>{
    const result=await call(()=>{
      const shown=n=>n.checkVisibility({visibilityProperty:true})&&n.getBoundingClientRect().width>0;
      const root=document.querySelector('.swb')||document.querySelector('#app');
      const unique=list=>Array.from(new Set(list));
      return {
        overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
        width:innerWidth,
        clipped:[...document.querySelectorAll('#sidebar button,#nav button,#app button,.swb button,.rdt-home-title h1')]
          .filter(n=>shown(n)&&n.scrollWidth>n.clientWidth+3&&getComputedStyle(n).textOverflow!=='ellipsis')
          .map(n=>[n.id||n.className,n.textContent.trim().slice(0,48),n.clientWidth,n.scrollWidth]).slice(0,10),
        classes:unique([...root.querySelectorAll('*')].filter(n=>shown(n)&&typeof n.className==='string'&&n.className)
          .flatMap(n=>Array.from(n.classList))).join(' ')
      };
    });
    if(process.env.RDT_THEME_AUDIT)console.log('Layout',id,JSON.stringify(result));
    assert.ok(result.overflow<=1,id+' page exceeded viewport by '+result.overflow+'px');
    assert.deepEqual(result.clipped,[],id+' clipped button labels');
    await screenshot(id);
  };
  await wait('home','!!document.querySelector("#homePotential")');
  await cdp.eval("Object.assign(window.rdtNative,{pickLocal:async()=>({cancelled:true}),readLocal:async()=>{throw Error('Unexpected read')}});document.documentElement.dataset.motion='reduce'");
  const mode=process.env.RDT_APP_SAMPLE||'all';
  const scenarios=[[1360,850,'zh-CN','light'],[390,720,'en','dark'],[1060,740,'en','light'],[960,750,'zh-CN','dark'],[320,640,'zh-CN','light']];
  for(const [w,h,lang,theme] of scenarios.slice(0,mode==='all'?5:mode==='sample'?2:1)){
    await setView(w,h,lang,theme);
    for(const [id,s] of pages){
      if(mode==='structure'||mode==='access')break;
      if(id==='files'){
        await cdp.eval('openDir('+q(sid)+','+q(root)+')');await listing();
      }else await cdp.eval('navigateAppPage('+q(id)+')');
      await visible(s);await tick();
      if(id==='home'){
        const labels=await call(()=>['homeCalculationInputs','homePotential'].map(id=>document.getElementById(id).innerText.trim()));
        assert.deepEqual(labels,lang==='en'?['Calculation inputs','ML potentials']:['计算输入','通用势计算']);
        assert.match(await cdp.eval('document.querySelector("#homeCalculationInputs").title'),lang==='en'?/snapshot/i:/快照/);
      }
      await snapshot(id+'-'+w);
      if(id==='home'){
        await key('k',75,2);await visible('.rdt-quick[open] input');
        await cdp.send('Input.insertText',{text:'CP2K'});await visible('#quickOptions [aria-selected=true]');await tick();
        await screenshot('quick-'+w);
        await key('Escape',27);await wait('command palette closes','!document.querySelector(".rdt-quick[open]")');
        if(w>=960){
          await click('#railToggle');await tick();
          assert.ok(await cdp.eval("document.body.classList.contains('rdt-rail-compact')"));await screenshot('folded-'+w);
          await click('#railToggle');await tick();
        }
      }
    }
  }
  // The Electron bridge is a fixture here. Exercise the real preference,
  // then reproduce its CSS viewport and device pixels in Chromium.
  const zoom=async(percent)=>{
    await cdp.eval("navigateAppPage('settings')");await visible('#uiScale');
    await call(percent=>{
      const select=document.querySelector('#uiScale');
      select.value=String(percent);select.dispatchEvent(new Event('change',{bubbles:true}));
    },percent);
    await wait('scale stored '+percent,'readUiScale()==='+percent+' && !document.querySelector("#uiScale").disabled');
    await resize(Math.floor(1360*100/percent),Math.floor(850*100/percent),percent/100);
    assert.equal(await cdp.eval('devicePixelRatio'),Math.fround(percent/100));
  };
  if(mode==='all'||mode==='access'){
    for(const pct of [125,150,85,100]){
      await zoom(pct);
      await snapshot('settings-zoom-'+pct);
      await cdp.eval("navigateAppPage('home')");await visible('#homePotential');await tick();
      await snapshot('home-zoom-'+pct);
      await cdp.eval("document.querySelector('#homePotential').focus()");
      await key('Tab',9);await key('Tab',9,8);await tick();
      assert.ok(await cdp.eval("document.activeElement===document.querySelector('#homePotential') && document.activeElement.matches(':focus-visible') && parseFloat(getComputedStyle(document.activeElement).outlineWidth)>0"),'Keyboard focus ring at '+pct);
    }
    const media=async forced=>{await cdp.send('Emulation.setEmulatedMedia',{features:[
      {name:'forced-colors',value:forced},{name:'prefers-reduced-motion',value:'reduce'}
    ]});await tick();};
    const golden=()=>cdp.eval("getComputedStyle(document.documentElement).getPropertyValue('--ui-sun').trim()");
    assert.ok(await golden());
    await media('active');
    assert.equal(await golden(),'','Use system colors in forced-colors mode');
    assert.ok(await cdp.eval("matchMedia('(forced-colors: active)').matches && matchMedia('(prefers-reduced-motion: reduce)').matches"));
    await snapshot('home-contrast');
    await key('k',75,2);await visible('.rdt-quick[open] input');
    await key('Escape',27);await wait('forced colors quick search closes','!document.querySelector(".rdt-quick[open]")');
    await media('none');assert.ok(await golden());
    await cdp.send('Emulation.setEmulatedMedia',{features:[]});
    console.log('PASS scale preference and viewport emulation, focus rings, reduced motion and forced system colors.');
  }
  await setView(1360,850,'zh-CN','light');
  await cdp.eval('openDir('+q(sid)+','+q(root)+')');await listing();await openSource();await frame(1,4);
  await visible('.swb-canvas');await tick();
  await snapshot('structure-1360');
  const inspect=['display','table','edit','analysis','export'];
  const tabs='.swb-inspector-shell .rdt-pane-tabs [role=tab]';
  for(const [index,name] of inspect.entries()){
    await click(tabs+':nth-of-type('+(index+1)+')');await tick();
    assert.equal(await call(s=>document.querySelector(s).getAttribute('aria-selected'),tabs+':nth-of-type('+(index+1)+')'),'true');
    if(index)await snapshot('structure-'+name);
  }
  await click(tabs+':first-of-type');await tick();
  await key('k',75,2);await visible('.swb-search-body input[type=search]');await tick();
  await cdp.send('Input.insertText',{text:'原子'});await tick();await snapshot('structure-search');
  await key('Escape',27);await wait('workbench search closed','!document.querySelector(".swb-feature-guide[open]")');
  await click('.swb-header-actions button[data-icon=sessions]');await visible('.swb-session-dialog[open]');await tick();
  await screenshot('structure-session');await key('Escape',27);await wait('session dialog closed','!document.querySelector(".swb-session-dialog[open]")');
  // Compare canvas bytes with the new CSS on and off. A rendered bonded
  // molecule checks more than an empty region or a skeleton loader.
  const path=noCellPath;
  files.set(path,'5\nMethane\nC 0 0 0\nH .63 .63 .63\nH -.63 -.63 .63\nH .63 -.63 -.63\nH -.63 .63 -.63\n');
  await cdp.eval('openStructure('+q(sid)+','+q(path)+',"xyz")');
  await wait('all atoms and four bonds','document.querySelector(".swb-bond-status")?.innerText.includes("4 个推断键")');
  const style=async enabled=>{
    const count=await call(v=>{
      const sheets=[...document.querySelectorAll('link[data-workbench-theme]')];
      sheets.forEach(n=>n.disabled=!v);
      return sheets.length;
    },enabled);
    assert.ok(count>0);await tick();await tick();
    return call(()=>{
      const c=document.querySelector('.swb-canvas'),s=getComputedStyle(c),b=c.getBoundingClientRect();
      return [c.width,c.height,b.width,b.height,s.backgroundColor,s.filter,s.opacity,s.pointerEvents,s.touchAction];
    });
  };
  for(const [w,h,theme,dpr=1] of [[1360,850,'light'],[960,750,'dark'],[390,720,'light'],[906,566,'dark',1.5]]){
    await setView(w,h,'zh-CN',theme);
    if(dpr!==1)await resize(w,h,dpr);
    const original=await style(false),a=await canvasImage(),updated=await style(true),b=await canvasImage();
    assert.ok(a.length>2500,'rendered canvas');
    assert.deepEqual(updated,original,'3D canvas geometry or CSS changed at '+w);
    assert.ok(a===b,'atom or bond pixels changed at '+w);
    await screenshot('bonds-'+w);
  }
  console.log('PASS desktop views, navigation, quick search, unchanged structure canvas and four bonds.');
};
