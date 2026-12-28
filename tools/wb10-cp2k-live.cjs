'use strict';

// Actual Features → CP2K input route with isolated fixture state. No writes
// to user data or exports; a local synthetic fixture supplies the structure.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,screenshot})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  const q=JSON.stringify,query=s=>'document.querySelector('+q(s)+')';
  const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
  const dialog='dialog.cp2k-builder[open]',preview=dialog+' .cp2k-builder-preview';
  const momentTitle=dialog+' [data-cp2k-prints-multipoles] summary',moldenTitle=dialog+' [data-cp2k-prints-mo-molden] summary';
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

  await fs.writeFile(path.join(demo,'WB10-water.xyz'),'3\nWB10 synthetic H2O\nO 0 0 0\nH .757 .586 0\nH -.757 .586 0\n',{flag:'wx'});
  await localTaskSelection(['WB10-water.xyz']);
  const launch='[data-work-panel=calculation] button[data-engine=cp2k]',row='[data-feature=cp2k-input]';
  const before=f.calls.length,text=()=>cdp.eval(query(preview)+'?.value');
  for(const lang of ['zh-CN','en']) {
    const en=lang==='en';
    if(en) await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:700,deviceScaleFactor:1,mobile:false});
    try{
      await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
      await wait('locale','document.documentElement.lang==='+q(lang));
      await click('#sidebar [data-nav=features]');
      await set('#featureSearch','CP2K');
      await mouse(row+' summary');
      await mouse(row+' button.primary');
      await mouse('.input-start[open] [data-start-input=workbench]');
      await visible(launch);
      await mouse(launch);await visible(preview);
      const initial=await text();
      const wizard=dialog+' [data-input-task-wizard=cp2k]',inventory=dialog+' [data-input-package-summary=cp2k]';
      {
        await visible(wizard);
        const open=wizard+' [data-task-wizard-action=open]',task=wizard+' [data-task-wizard-field=task]';
        const apply=wizard+' [data-task-wizard-action=apply]';
        const carry=await run(s=>Object.fromEntries([...document.querySelector(s).querySelectorAll('[data-cp2k-field]')]
          .map(e=>[e.dataset.cp2kField,e.type==='checkbox'?e.checked:e.value])),dialog);
        await mouse(open);await set(task,'ENERGY');
        await focus(task);await actual('Escape',27);
        await wait('wizard only closed',query(open)+'?.getAttribute("aria-expanded")==="false"');
        assert.equal(await text(),initial,'Wizard cancel preserves complete baseline bytes');
        await mouse(open);await set(task,'ENERGY');await mouse(apply);
        await encoded(preview,/RUN_TYPE ENERGY$/m);
        const after=await run(s=>Object.fromEntries([...document.querySelector(s).querySelectorAll('[data-cp2k-field]')]
          .map(e=>[e.dataset.cp2kField,e.type==='checkbox'?e.checked:e.value])),dialog);
        assert.equal(carry.printForce,true,'a fresh single point with forces prints its table');
        assert.deepEqual(after,{...carry,run:'ENERGY',printForce:false},'energy-only mode clears just the inactive force table');
        assert.doesNotMatch(await text(),/&FORCES ON/);
        await chooseTask('cp2k','ENERGY_FORCE');
        await encoded(preview,/RUN_TYPE ENERGY_FORCE/);
        assert.equal(await text(),initial);
        await visible(inventory);
        await wait('confirmed current generated file',query(inventory)+'?.dataset.state==="ready" && '+
          query(inventory+' [data-package-group=generated]')+'?.textContent.includes(".inp")');
      }
      await selectTab(momentTitle);
      const label=async s=>run(s=>document.querySelector(s).textContent,s);
      assert.equal(await label(momentTitle),en?'Isolated molecular electric multipoles':'孤立分子电多极矩');
      assert.equal(await label(moldenTitle),en?'Electronic wavefunction (Molden)':'电子波函数 Molden');
      await focus(momentTitle);
      await wait('compatibility shown by focus',query(dialog+' .ig-tooltip')+'?.textContent.includes("CP2K 9.1")');
      await actual('Escape',27);
      await wait('only tip closes','!!'+query(dialog)+'&&!'+query(dialog+' .ig-tooltip'));
      await mouse(momentTitle);await focus(field('multipoles'));await actual(' ',32);
      await set(field('momentOrder'),'2');await set(field('momentReference'),'COM');
      await encoded(preview,/&MOMENTS ON\s+PERIODIC FALSE\s+MAX_MOMENT 2\s+REFERENCE COM/);
      await mouse(moldenTitle);await focus(field('moMolden'));await actual(' ',32);
      await encoded(preview,/&MO_MOLDEN ON\s+GTO_KIND SPHERICAL\s+NDIGITS 9/);
      await focus(field('moldenDigits'));await set(field('moldenDigits'),99);
      await wait('invalid -> preview/exports blocked',query(field('moldenDigits'))+'?.getAttribute("aria-invalid")==="true" && '+query(preview)+'?.value==="" && !'+query(dialog+' .cp2k-builder-footer-actions button.primary:enabled'));
      assert.equal(await run(s=>document.activeElement===document.querySelector(s),field('moldenDigits')),true);
      if(await cdp.eval('!!'+query(inventory))){
        await wait('shared manifest removes stale data',query(inventory)+'?.dataset.state==="invalid" && !'+
          query(inventory+' [data-package-entry]'));
      }
      await set(field('moldenDigits'),10);
      await encoded(preview,/NDIGITS 10/);
      await encoded(preview,/ADDED_MOS|MOLDEN_VIB/,true);
      const valid=await text();
      const expected=dialog+' [data-cp2k-role=runtime]';
      await wait('only expected at runtime',query(expected)+'?.textContent.includes("MOS") && '+query(expected)+'?.textContent.includes("Debye")');
      if(await cdp.eval('!!'+query(inventory))){
        await wait('runtime artifacts are not promised generated files',query(inventory+' [data-package-group=expected]')+
          '?.textContent.includes(".molden") && !'+query(inventory+' [data-package-group=generated]')+'?.textContent.includes(".molden")');
      }
      await cdp.eval('window.rdtLocale.setLanguage('+q(en?'zh-CN':'en')+')');
      await wait('dialog relocalizes',query(moldenTitle)+'?.textContent==='+q(en?'电子波函数 Molden':'Electronic wavefunction (Molden)'));
      assert.equal(await text(),valid);
      await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
      await wait('language restored','document.documentElement.lang==='+q(lang));
      assert.equal(await run(s=>{const el=document.querySelector(s),r=el.getBoundingClientRect();
        return el.scrollWidth<=el.clientWidth+3 && r.right<=innerWidth+1 && r.left>=-1;},dialog),true,'Builder fits viewport');
      if(screenshot) await screenshot(en?'wb10-cp2k-a-en-390':'wb10-cp2k-a-zh',dialog);
      await selectTab(field('run'));await chooseTask('cp2k','GEO_OPT');
      await encoded(preview,/RUN_TYPE GEO_OPT/);await encoded(preview,/&MO_MOLDEN ON|&MOMENTS ON/,true);
      await selectTab(momentTitle);
      assert.equal(await run(s=>document.querySelector(s).disabled,field('multipoles')),true);
      await selectTab(field('run'));await chooseTask('cp2k','ENERGY_FORCE');
      await encoded(preview,/&MO_MOLDEN ON/);
      assert.equal(await text(),valid,'Returning to the same task recovers both drafts');
      await selectTab(momentTitle);await mouse(field('multipoles'));await mouse(field('moMolden'));
      await encoded(preview,/&MO_MOLDEN ON|&MOMENTS ON/,true);
      assert.equal(await text(),initial,'Checkbox opt-out restores exact original input');
      await actual('Escape',27);await wait('builder closed','!'+query(dialog));
      await wait('launcher focus restored',query(launch)+'===document.activeElement');
      await click('[data-action=close-workbench]');await visible('#localFiles');
      console.log('WB10 #4/#5 actual CP2K entry: '+lang+', keyboard, rendering, invalid recovery, opt-out bytes and focus restoration');
    }finally{
      if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
  }
  {
    const ext='Lattice="8 0 0 0 8 0 0 0 18" Properties=species:S:1:pos:R:3';
    for(const [file,input,category] of [
      ['WB10-unmarked.extxyz','2\n'+ext+'\nSi 1 1 1\nO 3 3 1\n','unknown'],
      ['WB10-slab.extxyz','2\n'+ext+' pbc="T T F"\nSi 1 1 1\nO 3 3 1\n','slab'],
      ['WB10-3d.vasp','WB10 synthetic\n1\n8 0 0\n0 8 0\n0 0 8\nSi O\n1 1\nDirect\n.125 .125 .125\n.5 .5 .5\n','3d']
    ]){
      await fs.writeFile(path.join(demo,file),input,{flag:'wx'});
      await localTaskSelection([file]);
      await click('#sidebar [data-nav=features]');await set('#featureSearch','CP2K');
      await mouse(row+' summary');await mouse(row+' button.primary');
      await mouse('.input-start[open] [data-start-input=workbench]');
      await mouse(launch);
      const wizard=dialog+' [data-input-task-wizard=cp2k]';
      await mouse(wizard+' [data-task-wizard-action=open]');
      const pick=wizard+' [data-task-wizard-field=system]';
      await visible(pick);
      assert.equal(await run(s=>document.querySelector(s).value,pick),category,file);
      assert.equal(await run(s=>document.querySelector(s).disabled,pick),category!=='unknown');
      const initial=await text();
      if(category==='unknown') await set(pick,'3d');
      assert.equal(await text(),initial,'Assumptions cannot change data or preview');
      await mouse(wizard+' [data-task-wizard-action=cancel]');
      await actual('Escape',27);await wait('builder closed','!'+query(dialog));
      await click('[data-action=close-workbench]');await visible('#localFiles');
    }
    console.log('WB10 #1 provenance: unmarked ExtXYZ unknown, explicit ExtXYZ slab, POSCAR 3d; no geometry edits');
  }
  assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
  assert.deepEqual(f.calls.slice(before).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
  assert.deepEqual(cdp.errors,[]);
};
