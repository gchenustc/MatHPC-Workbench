'use strict';
// Real worker and result container. Intercept only the two user-initiated saves.
module.exports=async function potentialStart(ctx){
  const {exec,click,assert,lang,settle,no,wait,cdp}=ctx;
  const {size,push,prop,set,selector,show,fit,library,upload}=require('./potential-live-driver.cjs')(ctx);
  const modal='dialog.pw-velocity-start[open]';
  const detail=k=>modal+' [data-rs="'+k+'"]';
  const read=(k,p='textContent')=>exec((s,p)=>document.querySelector(s)?.[p],detail(k),p);
  const selectSnapshot=async value=>exec((s,v)=>{
    const sel=document.querySelector(s);sel.value=v;sel.dispatchEvent(new Event('change'));
  },detail('velocitySnapshot'),value);
  const close=async()=>{await push('close');await no('dialog.pw-workbench[open]');};
  const key=async(key,code=key)=>{
    for(const type of ['keyDown','keyUp'])
      await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:key==='Escape'?27:13,
        ...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
    await settle();
  };
  const start=async()=>{
    await push('velocityStartInfo');await show(detail('velocityComponents'));await settle();
  };
  const old=await exec(()=>document.documentElement.dataset.theme||'');
  await lang('zh-CN');await size(1280,850);
  await exec(async()=>{
    const {openPotentialWorkbench}=await import('/structure/potential-workbench.mjs');
    const {checkFrame}=await import('/structure/potential-check.mjs');
    const f=checkFrame('nep89');
    f.velocityUnit='angstrom/fs';
    f.atoms.forEach((a,i)=>{a.velocity=[(i+1)*.001,-.002,.003];});
    const qa=window.startQA={f,before:JSON.stringify(f),text:[],archives:[],bridge:window.rdtNative,
      open:frame=>openPotentialWorkbench({frame,initialTask:'md',initialModel:'nep89',
        saveText:(name,text)=>{qa.text.push({name,text});}})};
    document.documentElement.dataset.theme='light';
    window.rdtNative={...qa.bridge,saveCp2kArchive:async(name,bytes,kind)=>{
      qa.archives.push(new File([bytes],name));return {ok:true};
    }};
    qa.open(f);
  });
  try{
    await show(selector('library'));await push('library');await show(library('import-nep89'));
    await upload('nep89',require('node:path').resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
    await click(library('use-nep89'));await show(selector('velocityStart'));
    await set('ensemble','nve');await set('velocityStart','velocities');await set('steps',3);
    if(!await prop('removeDrift','checked'))await push('removeDrift');
    const run=async count=>{
      assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
      await push('calculate');await show(selector('saveResult'),60000);await settle();
      await push('saveResult');await wait('archive '+count,'window.startQA.archives.length==='+count);
      return await exec(async()=>{
        const {openResult}=await import('/structure/potential-results.mjs');
        const p=await openResult(window.startQA.archives.at(-1));
        return {source:p.settings.start,drift:p.settings.removeDrift,parent:p.settings.parents?.[0],
          input:p.tables.input_velocities?.rows.map(a=>a.slice(1)),used:p.rows[0].frame.atoms.map(a=>a.velocity)};
      });
    };
    const first=await run(1);
    assert.deepEqual(first.input,[[.001,-.002,.003],[.002,-.002,.003]]);
    assert.notDeepEqual(first.input,first.used);
    assert.match(await prop('velocityStartInfo','textContent'),/导入/);
    await push('exportSelection');
    const panel='dialog.pw-output-dialog[open]';
    await show(panel);
    const options=await exec(s=>{
      const d=document.querySelector(s),control=k=>d.querySelector('[data-rs="'+k+'"]');
      function set(k,v){
        const c=control(k);
        if(c.type==='checkbox')c.checked=v;else c.value=v;
        c.dispatchEvent(new Event('change',{bubbles:true}));
      }
      set('outputLevel','custom');
      const raw=control('outTable-input_velocities').closest('details');
      raw.parentElement.open=true;raw.open=true;
      const state=()=>[!!raw.offsetWidth,!control('exportZip').disabled];
      const log=[state()];
      for(const c of raw.querySelectorAll('[data-rs^=outColumn-]'))set(c.dataset.rs,false);
      log.push(state());
      set('outVelocity',false);log.push(state());
      set('outVelocity',true);log.push(state());
      set('outScope','final');log.push(state());
      set('outScope','all');log.push(state());
      set('outProperties',false);log.push(state());
      return log;
    },panel);
    assert.deepEqual(options,[[true,true],[true,false],[false,true],[true,false],[false,true],[true,false],[false,true]]);
    // One key must not dismiss the complete workbench, even for a
    // programmatically opened child with no fresh user activation.
    await exec(s=>document.querySelector(s).addEventListener('cancel',e=>e.preventDefault(),{once:true}),panel);
    await key('Escape');
    assert.ok(await exec(s=>!!document.querySelector(s),panel),'respect a child close veto');
    await key('Escape');await no(panel);
    assert.ok(await exec(s=>!!document.querySelector(s),selector('velocityStartInfo')),'escape must leave results open');
    await exec(s=>{document.querySelector(s).focus();},selector('velocityStartInfo'));
    assert.equal(await exec(()=>document.activeElement?.dataset.rs),'velocityStartInfo');
    await key('Enter');await show(detail('velocityComponents'),3500);
    assert.match(await read('velocityTreatment'),/质心/);
    assert.match(await read('velocityIdentity'),/^Si/);
    await click(detail('nextVelocity'));assert.match(await read('velocityIdentity'),/^C/);
    assert.ok(await read('nextVelocity','disabled'));
    await click(detail('previousVelocity'));
    await fit('33-start-zh');
    await exec(s=>{
      const atom=document.querySelector(s);
      atom.focus();atom.value=100;atom.dispatchEvent(new Event('input'));
    },detail('velocitySite'));
    assert.equal(await exec(s=>document.querySelector(s).tBodies[0].rows.length,detail('velocityComponents')),0);
    await exec(s=>document.querySelector(s).blur(),detail('velocitySite'));
    assert.equal(await read('velocitySite','value'),'1');
    assert.equal(await exec(s=>document.querySelector(s).tBodies[0].rows.length,detail('velocityComponents')),4);
    await size(320,480);await fit();await size(1280,850);
    await click(detail('saveVelocityStart'));
    await selectSnapshot('input');await click(detail('peakVelocity'));
    assert.equal(await read('velocitySite','value'),'2');
    await click(detail('saveVelocityStart'));
    const exported=await exec(async()=>{
      const {potentialInputFrame}=await import('/structure/potential-structure-io.mjs');
      return window.startQA.text.map(({name,text})=>{
        const f=potentialInputFrame(name,text).frame;
        return {name,unit:f.velocityUnit,v:f.atoms.map(a=>a.velocity),forces:f.atoms.some(a=>a.force!=null)};
      });
    });
    assert.equal(exported.length,2);
    assert.match(exported[0].name,/-step-0\.extxyz$/);assert.match(exported[1].name,/-imported\.extxyz$/);
    exported.forEach(({unit,v,forces},j)=>{
      assert.equal(unit,'angstrom/fs');assert.equal(forces,false);
      const expected=j?first.input:first.used;
      assert.equal(v.length,expected.length);
      v.forEach((a,i)=>a.forEach((x,k)=>assert.ok(Math.abs(x-expected[i][k])<1e-10)));
    });
    await key('Escape');await no(modal);
    assert.equal(await exec(()=>document.activeElement?.dataset.rs),'velocityStartInfo');
    await start();await selectSnapshot('input');
    await click(detail('reuseVelocityStart'));await no(modal);await show(selector('removeDrift'));
    assert.equal(await prop('velocityStart'),'velocities');
    assert.equal(await prop('removeDrift','checked'),true);
    await set('ensemble','nve');await set('steps',2);
    const second=await run(2);
    assert.deepEqual(second.input,first.input);assert.deepEqual(second.used,first.used);
    assert.equal(second.parent?.scope,'input',JSON.stringify(second.parent));
    await close();await lang('en');await size(390,700);
    await exec(()=>{
      document.documentElement.dataset.theme='dark';
      window.startQA.open();
      const dt=new DataTransfer();dt.items.add(window.startQA.archives[0]);
      const input=document.querySelector('dialog.pw-workbench[open] [data-rs=openResultFile]');
      input.files=dt.files;input.dispatchEvent(new Event('change'));
    });
    await show(selector('velocityStartInfo'));await start();
    assert.match(await read('velocityTreatment'),/drift removed/);
    await fit('33-start-en');
    await click(detail('reuseVelocityStart'));await no(modal);await show(selector('removeDrift'));
    assert.equal(await prop('velocityStart'),'velocities');
    assert.equal(await prop('removeDrift','checked'),false);
    await set('ensemble','nve');await set('steps',2);
    const third=await run(3);
    assert.deepEqual(third.input,first.used);assert.deepEqual(third.used,first.used);
    assert.equal(third.parent?.scope,'frame');
    assert.ok(await exec(()=>window.startQA.before===JSON.stringify(window.startQA.f)));
    await close();
    console.log('PASS MD imported vs step-0 velocities, archive reopen, two extXYZ round trips, two new MD starts, keyboard, zh/en');
  }finally{
    await exec(old=>{
      window.rdtNative=window.startQA.bridge;delete window.startQA;
      if(old)document.documentElement.dataset.theme=old;else delete document.documentElement.dataset.theme;
    },old);
    await cdp.send('Emulation.clearDeviceMetricsOverride');await lang('zh-CN');
  }
};
