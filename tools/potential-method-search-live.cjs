'use strict';
// RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=methods. Synthetic empty workspace, no model files.
module.exports=async driver=>{
  const {cdp,nav,exec,lang,assert,click,settle,seen,no,wait,screenshot}=driver;
  const {titles}=await import('../web/interface/potential-method-titles.mjs');
  const {groups,tasks}=await import('../web/structure/potential-tasks.mjs');
  const bar='dialog.rdt-quick[open]',panel='dialog.pw-workbench[open]';
  const row=panel+' [data-rs=task]',card='[data-feature=energy-calculator]';
  const key=async(key,code,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode:code,modifiers});
    await settle();
  };
  const insert=async text=>{await cdp.send('Input.insertText',{text});await settle();};
  const size=async(width,height)=>{
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await settle();
  };
  const selected=async id=>{
    await seen(row);
    const active=await exec(key=>{
      const field=document.querySelector(key);
      return [field.value,field.title,field.closest('dialog').querySelector('[data-rs=calculate]').disabled,field.selectedOptions[0]?.dataset.group];
    },row);
    assert.equal(active[0],id,'initial selection '+id);
    assert.equal(active[3],tasks[id][0]);
    assert.ok(titles.find(t=>t[0]===id)?.slice(1).some(t=>active[1].endsWith(' · '+t)),active[1]);
    assert.equal(active[2],true,'no silent calculation on an empty structure');
  };
  const close=async()=>{await click(panel+' [data-rs=close]');await no(panel);};
  const first='#quickOptions [aria-selected=true]';
  const enterMethod=async(text,id,capture)=>{
    await exec(()=>document.activeElement.blur());
    await key('k',75,2);await seen(bar+' input');await insert(text);
    await wait('method '+id,'document.querySelector("'+first+'")?.dataset.potentialTask==='+JSON.stringify(id));
    if(capture&&process.env.RDT_DOC_SCREENSHOTS)await screenshot(capture,bar);
    await key('Enter',13);await no(bar);await selected(id);
  };
  const counts=()=>exec(()=>[fixture.picks.length,fixture.saves.length,fixture.archives.length]);
  const checkWidth=async sel=>assert.deepEqual(await exec(s=>{
    const box=document.querySelector(s),r=box.getBoundingClientRect();
    return r.left < -1||r.right>innerWidth+1||box.scrollWidth>box.clientWidth+2?[r.left,r.right,box.scrollWidth,box.clientWidth]:[];
  },sel),[],sel);
  await nav('概览');await lang('zh-CN');await seen('#homePotential');
  await exec(()=>{
    const native=window.rdtNative;
    fixture.picks=[];
    for(const method of ['pickLocal','readLocal']){
      const prior=native[method];
      if(typeof prior==='function')native[method]=function(...args){fixture.picks.push(method);return prior.apply(this,args);};
    }
  });
  const before=await counts();
  try{
    await size(1360,850);
    await enterMethod('通用势 扰动再优化','search');await close();
    await enterMethod('多种子','seedReplicas','30-quick-seeds');
    await click(panel+' [data-rs=browseMethods]');
    await seen('.pw-method-dialog[open] [data-rs=methodQuery]');await insert('Zwanzig');
    await seen('[data-rs=method-freeEnergyCorrection]');
    await exec(()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));
    await seen('.pw-method-dialog[open]');
    await key('ArrowDown',40);assert.equal(await exec(()=>document.activeElement.dataset.rs),'method-freeEnergyCorrection');
    await key('ArrowUp',38);assert.equal(await exec(()=>document.activeElement.dataset.rs),'methodQuery');
    await key('Enter',13);
    await no('.pw-method-dialog[open]');await selected('freeEnergyCorrection');
    await close();
    await click('#quickAccess');await seen(bar+' input');await insert('XRD');
    await seen('#quickOptions [data-potential-task=scattering]');
    assert.equal(await exec(s=>document.querySelector(s).hasAttribute('data-potential-task'),first),false,'preserve the legacy XRD shortcut');
    await key('Escape',27);await no(bar);
    await enterMethod('通用势：XRD','scattering');await close();
    await size(390,700);await lang('en');await exec(()=>setDarkMode(true));
    await enterMethod('ML potential: finite differences','derivativeCheck','30-quick-force-en');
    await checkWidth(panel);await close();
    await click('#sidebar [data-nav=features]');await seen('#featureSearch');
    await exec(()=>document.querySelector('#featureSearch').focus());await insert('well-tempered MetaD');
    await seen(card+' summary');
    if(!await exec(sel=>document.querySelector(sel).open,card))await click(card+' summary');
    const link=card+' [data-potential-task=biasMeta]';
    await seen(link);await checkWidth(card);await checkWidth(link);
    if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('30-methods-catalog-en',card);
    await click(link);await selected('biasMeta');
    await click(panel+' [data-rs=browseMethods]');await seen('.pw-method-dialog[open] [data-rs=methodQuery]');
    await insert('ML potential: well-tempered MetaD');
    assert.equal(await exec(()=>document.querySelector('.pw-method-list button')?.dataset.rs),'method-biasMeta');
    await key('Escape',27);
    assert.equal(await exec(()=>document.querySelector('.pw-method-dialog[open] [data-rs=methodQuery]')?.value),'','first Escape clears the search');
    await key('Escape',27);await no('.pw-method-dialog[open]');await selected('biasMeta');
    await click(panel+' [data-rs=library]');
    const library='.pw-library[open]',search=library+' [data-rs=modelSearch]';
    await seen(search);
    await exec(s=>document.querySelector(s).focus(),search);await insert('no-such-model-zz');
    assert.equal(await exec(s=>document.querySelectorAll(s+' .pw-model').length,library),0);
    await key('Escape',27);await seen(library+' .pw-model');
    assert.equal(await exec(s=>document.activeElement===document.querySelector(s)&&!document.activeElement.value,search),true);
    await key('Escape',27);await no(library);await selected('biasMeta');
    for(const [locale,width] of [['en',390],['zh-CN',320]]){
      if(locale==='zh-CN'){
        await close();await lang(locale);await size(width,680);await enterMethod('通用势 MD','md');
      }
      const scan=await exec((sel,expected,categories)=>{
        const field=document.querySelector(sel),dialog=field.closest('dialog'),errors=[];
        if(field.options.length!==categories.length)errors.push(['count',field.options.length]);
        for(const [id,title,category] of expected){
          dialog.querySelector('[data-rs=browseMethods]').click();
          const picker=document.querySelector('dialog.pw-method-dialog[open]');
          const query=picker.querySelector('[data-rs=methodQuery]');
          query.value=id;query.dispatchEvent(new Event('input',{bubbles:true}));
          const match=picker.querySelector('[data-rs="method-'+id+'"]');
          if(match?.querySelector('strong')?.textContent!==title)errors.push([id,'lost search title']);
          if(!match){picker.close();continue;}
          match.click();
          const active=field.selectedOptions[0];
          if(field.value!==id||active?.dataset.group!==category||
            field.title!==active.textContent+' · '+title)errors.push([id,'lost selection']);
          if(!dialog.querySelector('[data-rs=calculate]').disabled)errors.push([id,'ready without source']);
          const main=dialog.querySelector('.rs-main');
          if(main.scrollWidth>main.clientWidth+2)errors.push([id,'overflow',main.scrollWidth,main.clientWidth]);
        }
        return {total:errors.length,examples:errors.slice(0,7)};
      },row,titles.map(t=>[t[0],t[locale==='en'?2:1],tasks[t[0]][0]]),groups);
      assert.equal(scan.total,0,JSON.stringify({locale,width,scan}));
    }
    await close();assert.deepEqual(await counts(),before,'search and editing cannot open files or write data');
    console.log('PASS quick method search, catalog, picker, XRD fallback, '+titles.length+' empty editors × 2 languages at 320/390 px');
  }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
};
