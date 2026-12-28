'use strict';

// Actual Features → CP2K input route with isolated fixture state. No writes
// to user data or exports; a local synthetic fixture supplies the structure.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,screenshot})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  const q=JSON.stringify,query=s=>'document.querySelector('+q(s)+')';
  const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
  const dialog='dialog.cp2k-builder[open]',preview=dialog+' .cp2k-builder-preview';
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

  await fs.writeFile(path.join(demo,'WB10-B-molecule.xyz'),'3\nSynthetic water\nO 0 0 0\nH .757 .586 0\nH -.757 .586 0\n',{flag:'wx'});
  await fs.writeFile(path.join(demo,'WB10-OHH-pair.xyz'),'6\nWater pair\nO 0 0 0\nH .757 .586 0\nH -.757 .586 0\nO 0 0 3\nH .757 .586 3\nH -.757 .586 3\n',{flag:'wx'});
  await fs.writeFile(path.join(demo,'WB10-B-slab.vasp'),'Polar synthetic slab\n1\n8 0 0\n0 8 0\n0 0 24\nSi O\n1 2\nCartesian\n1 1 10\n3 3 12\n6 6 11\n',{flag:'wx'});
  const launch='[data-work-panel=calculation] button[data-engine=cp2k]',row='[data-feature=cp2k-input]';
  const previewText=()=>cdp.eval(query(preview)+'?.value');
  const prepare=async file=>{
    await localTaskSelection([file]);
    await click('#sidebar [data-nav=features]');await set('#featureSearch','CP2K');
    await mouse(row+' summary');await mouse(row+' button.primary');
    await mouse('.input-start[open] [data-start-input=workbench]');
    await mouse(launch);await visible(preview);
  };
  const finish=async()=>{
    await actual('Escape',27);await wait('closed CP2K','!'+query(dialog));
    await wait('original launcher focused',query(launch)+'===document.activeElement');
    await click('[data-action=close-workbench]');await visible('#localFiles');
  };
  const open=async key=>{const title=dialog+' [data-cp2k-'+key+'] > summary';await selectTab(title);await mouse(title);return title;};
  const invalid=async key=>wait('identified invalid '+key,query(field(key))+'?.getAttribute("aria-invalid")==="true" && '+query(preview)+'?.value===""');
  const label=async s=>run(s=>document.querySelector(s).textContent,s);
  for(const language of ['zh-CN','en']){
    const en=language==='en';
    await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
    await wait('locale','document.documentElement.lang==='+q(language));
    if(en) await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:700,deviceScaleFactor:1,mobile:false});
    try{
      await prepare('WB10-B-molecule.xyz');
      const initial=await previewText();
      const title=await open('gapw');assert.equal(await label(title),en?'All-electron GAPW single point':'GAPW 全电子单点');
      await focus(field('gapw'));await actual(' ',32);
      await encoded(preview,/METHOD GAPW[^]*POTENTIAL ALL/);
      await encoded(preview,/GTH-PBE/,true);
      await mouse(field('gapw'));
      await encoded(preview,/METHOD GPW/);
      assert.equal(await previewText(),initial);
      if(screenshot) await screenshot(en?'wb10-cp2k-b-gapw-en-390':'wb10-cp2k-b-gapw-zh',dialog);
      await finish();

      await prepare('WB10-B-molecule.xyz');
      const ldos=await open('ldos');assert.equal(await label(ldos),en?'Local DOS by atom group':'按原子分组的局域态密度');
      await focus(field('ldos'));await actual(' ',32);await invalid('ldosGroups');
      await set(field('ldosGroups'),'1\n2 3\n1 2 3');
      await encoded(preview,/&PDOS ON\s+NLUMO -1\s+&LDOS\s+LIST 1\s+&END LDOS/);
      await mouse(field('ldosComponents'));await encoded(preview,/LIST 2 3\s+COMPONENTS TRUE/);
      await set(field('ldosSyntax'),'2026.2');await encoded(preview,/&DOS ON\s+NLUMO -1\s+&PDOS\s+&END PDOS\s+&LDOS/);
      await set(field('ldosGroups'),'1 4');await invalid('ldosGroups');
      await set(field('ldosGroups'),'1\n2 3');await encoded(preview,/LIST 2 3\s+COMPONENTS TRUE/);
      if(screenshot)await screenshot(en?'wb10-ldos-en':'wb10-ldos-zh',dialog);
      await mouse(field('ldos'));await encoded(preview,/&LDOS/,true);
      await selectTab(field('run'));await chooseTask('cp2k','ENERGY');
      await open('tddfpt');await mouse(field('tddfpt'));
      await set(field('tddfptStates'),'0');await invalid('tddfptStates');
      await set(field('tddfptStates'),'2');await encoded(preview,/&TDDFPT\s+NSTATES 2/);
      await mouse(field('tddfpt'));await selectTab(field('run'));await chooseTask('cp2k','GEO_OPT');
      await selectTab(field('optimizer'));await set(field('optimizer'),'CG');
      await open('dimer');await mouse(field('dimer'));await invalid('dimerVector');
      await set(field('dimerVector'),'0 0 0\n.2 0 0\n-.2 0 0');
      await encoded(preview,/&ROT_OPT\s+OPTIMIZER CG\s+&CG\s+&LINE_SEARCH\s+TYPE 2PNT/);
      await finish();

      await prepare('WB10-OHH-pair.xyz');
      await selectTab(field('run'));await chooseTask('cp2k','BSSE');
      await open('bsse');
      await set(field('bsseA'),'1 2 3');await set(field('bsseB'),'3 4 5 6');
      await mouse(field('bsseNeutral'));await wait('no preview for overlap',query(preview)+'?.value===""');
      await set(field('bsseB'),'4 5 6');await encoded(preview,/RUN_TYPE BSSE[^]*GLB_CONF 1 1[^]*SUB_CONF 1 1/);
      await finish();

      await prepare('WB10-B-slab.vasp');
      const periodic=await previewText();
      await selectTab(field('run'));await chooseTask('cp2k','ENERGY');
      const sccs=await open('sccs');assert.equal(await label(sccs),en?'SCCS implicit solvent':'SCCS 隐式溶剂');
      await mouse(field('sccs'));await encoded(preview,/&SCCS ON[^]*RELATIVE_PERMITTIVITY 78.36/);
      await set(field('sccsPermittivity'),101);await invalid('sccsPermittivity');
      await set(field('sccsPermittivity'),78.36);await encoded(preview,/RELATIVE_PERMITTIVITY 78.36/);
      await mouse(field('sccs'));
      await selectTab(field('run'));await chooseTask('cp2k','ENERGY_FORCE');await encoded(preview,/RUN_TYPE ENERGY_FORCE/);
      const slab=await open('slab-dipole');assert.equal(await label(slab),en?'Asymmetric slab dipole correction':'非对称薄膜偶极修正');
      await mouse(field('slabDipole'));await invalid('slabConfirm');
      await mouse(field('slabConfirm'));await encoded(preview,/SURFACE_DIPOLE_CORRECTION TRUE\s+SURF_DIP_DIR Z/);
      await set(field('slabAxis'),'X');await invalid('slabAxis');
      await set(field('slabAxis'),'Z');await encoded(preview,/SURF_DIP_DIR Z/);
      await mouse(field('slabDipole'));await encoded(preview,/SURF_DIP_DIR/,true);
      assert.equal(await previewText(),periodic);
      const dos=await open('total-dos');assert.equal(await label(dos),en?'k-mesh total density of states':'k 网格总态密度');
      await mouse(field('totalDos'));await invalid('totalDos');
      const mesh=dialog+' .cp2k-builder-tuple:has(legend) input';
      const kp=await run(s=>{
        const dialog=document.querySelector(s);
        const box=[...dialog.querySelectorAll('fieldset')].find(e=>e.querySelector('legend')?.textContent.toLowerCase().includes('k'));
        if(!box)return null;
        const pane=box.closest('.cp2k-builder-pane');
        pane.dataset.wb10KTest='';
        box.dataset.wb10KMesh='';
        return pane.id;
      },dialog);
      assert.ok(kp,mesh);
      await mouse(dialog+' [role=tab][aria-controls='+q(kp)+']');
      const k=dialog+' [data-wb10-k-mesh] input:first-child';
      await run(s=>{const box=document.querySelector(s);for(const input of box.querySelectorAll('input')){
        input.value='2';input.dispatchEvent(new Event('input',{bubbles:true}));}
      },dialog+' [data-wb10-k-mesh]');
      await encoded(preview,/MONKHORST-PACK 2 2 2[^]*&DOS ON\s+DELTA_E 0.001/);
      await encoded(preview,/&PDOS|ADDED_MOS/,true);
      await selectTab(dos);await visible(k.replace(' [data-wb10-k-mesh] input:first-child',' [data-cp2k-total-dos] > summary'));
      assert.equal(await run(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return e.scrollWidth<=e.clientWidth+3 && r.right<=innerWidth+1;},dialog),true);
      if(screenshot) await screenshot(en?'wb10-cp2k-b-dos-en-390':'wb10-cp2k-b-dos-zh',dialog);
      await finish();
      console.log('WB10 CP2K B real entry '+language+': GAPW, SCCS, slab, k-total DOS, grouped PDOS, TDDFPT, Dimer, BSSE and recovery');
    } finally {
      if(en) await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
  }
  assert.deepEqual(cdp.errors,[]);
  assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
};
