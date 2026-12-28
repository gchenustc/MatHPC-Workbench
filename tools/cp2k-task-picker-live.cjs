'use strict';

// RDT_CP2K_TASK_PICKER_ONLY=1. Synthetic H2 pair, renderer only, in-memory saves.
module.exports=async ({cdp,wait,nav,assert,screenshot})=>{
  await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
  await nav('概览');
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const dialog='dialog.cp2k-builder[open]',picker='dialog.pw-task-picker[open]';
  const trigger=dialog+' [data-rs=cp2k-chooseTask]',card=id=>picker+' [data-rs=cp2k-task-'+id+']';
  const field=id=>dialog+' [data-cp2k-field='+id+']';
  const section=id=>dialog+' details:has([data-cp2k-field='+id+']) > summary';
  const tasks=['ENERGY','ENERGY_FORCE','GEO_OPT','CELL_OPT','MD','VIBRATIONAL_ANALYSIS','BSSE'];
  const variant=dialog+' [data-rs=cp2k-variant]';
  const group=id=>require('./input-job-driver.cjs').taskGroup('cp2k',id);
  const query=s=>'document.querySelector('+JSON.stringify(s)+')';
  // Chromium can report a layout rectangle for a descendant of closed details.
  const visible=s=>call(s=>{
    const node=document.querySelector(s);
    return !!node?.checkVisibility({visibilityProperty:true}) && !!node.getClientRects().length;
  },s);
  const preview=()=>cdp.eval(query(dialog+' .cp2k-builder-preview')+'.value');
  const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',
      {type,key,code:key===' '?'Space':key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,
        ...(key==='Enter' && type==='keyDown'?{text:'\r',unmodifiedText:'\r'}:{})});
  };
  const click=async s=>{
    const point=await call(s=>{
      const node=document.querySelector(s);
      if (!node?.checkVisibility({visibilityProperty:true}) || !node.getClientRects().length || node.disabled)
        throw Error('Unavailable control '+s);
      node.scrollIntoView({block:'center',behavior:'instant'});
      const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      if (!node.contains(document.elementFromPoint(x,y))) throw Error('Obscured control '+s);
      return {x,y};
    },s);
    for (const type of ['mousePressed','mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    await settle();
  };
  const tab=async id=>{
    const pane=await call(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,field(id));
    await click(dialog+' [role=tab][aria-controls="'+pane+'"]');
  };
  const setValue=async(selector,value)=>{
    assert.ok(await visible(selector),selector+' is available');
    await call((s,value)=>{
      const node=document.querySelector(s);
      if (node.disabled) throw Error('Disabled control '+s);
      node.value=value;
      if (node.tagName==='SELECT' && node.value!==value) throw Error('Unavailable option '+value);
      for (const type of ['input','change']) node.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,value);
    await settle();
  };
  const set=(id,value)=>setValue(field(id),value);
  const open=async(periodic,source,initialInput,expectedTasks=tasks)=>call(async (periodic,source,tasks,initialInput)=>{
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const {readCp2kInput,cp2kInitialSource}=await import('/structure/cp2k-input.mjs');
    const {defaultCp2kOptions,buildCp2kInput}=await import('/structure/cp2k-builder.mjs');
    const model=readCp2kInput(source || '&CELL\nABC 12 12 12\nPERIODIC '+periodic+'\n&END CELL\n'+
      '&COORD\nH 1 1 1\nH 1.75 1 1\nH 4 4 4\nH 4.75 4 4\n&END COORD');
    const frame=cp2kInitialSource(model).getFrame(0),settings=source?model.settings:undefined;
    const options={...defaultCp2kOptions(frame,'pair',settings),...initialInput},expected={};
    for (const run of tasks) {
      if (run==='CELL_OPT' && periodic!=='XYZ' || run==='BSSE' && periodic!=='NONE') continue;
      const printForce=run===options.sourceRun ? options.printForce : run==='ENERGY_FORCE';
      expected[run]=buildCp2kInput(frame,{...options,run,printForce,bsseA:'1 2',bsseB:'3 4',bsseNeutral:true}).text;
    }
    fixture.cp2kPicker={events:[],saves:[]};
    openCp2kBuilder({parent:document.querySelector('#app'),frame,settings,initialInput,sourceName:'pair',localOnly:true,
      save:async item=>fixture.cp2kPicker.saves.push(item),saveArchive:async(name,files)=>{fixture.cp2kPicker.files=files;},
      onCampaign:item=>{fixture.cp2kPicker.campaign=item.options;}});
    const control=document.querySelector('[data-cp2k-field=run]');
    for (const type of ['input','change']) control.parentElement.addEventListener(type,e=>{
      if (e.target===control) fixture.cp2kPicker.events.push([type,control.value]);
    });
    return expected;
  },periodic,source,expectedTasks,initialInput);
  const close=async()=>{
    await cdp.eval(query(picker)+'?.close();'+query(dialog)+'?.close()');
    await wait('CP2K cleanup','!document.querySelector("dialog.cp2k-builder,dialog.pw-task-picker")');
  };
  const choose=async id=>{
    await tab('run');
    const before=await cdp.eval(query(field('run'))+'.value');
    await cdp.eval('fixture.cp2kPicker.events=[]');
    await click(trigger);
    assert.equal(await cdp.eval(query(card(group(before)))+'?.getAttribute("aria-current")'),'true');
    const label=await cdp.eval(query(card(group(id))+' strong')+'.textContent');
    await click(card(group(id)));
    assert.equal(await visible(picker),false);
    assert.equal(await cdp.eval('document.activeElement==='+query(trigger)),true);
    assert.equal(await cdp.eval(query(trigger+' strong')+'.textContent'),label);
    const selected=await cdp.eval(query(field('run'))+'.value');
    assert.equal(group(selected),group(id));
    const events=before===selected?[]:[['input',selected],['change',selected]];
    if(selected!==id){
      if(group(id)==='ENERGY')await click(variant);
      else await setValue(variant,id);
      events.push(['input',id],['change',id]);
    }
    assert.equal(await cdp.eval(query(field('run'))+'.value'),id);
    assert.deepEqual(await cdp.eval('fixture.cp2kPicker.events'),events);
    assert.equal(await visible(variant),['ENERGY','GEO_OPT'].includes(group(id)));
  };
  const originalTheme=await cdp.eval('document.documentElement.dataset.theme || ""');
  try {
    const expected=await open('XYZ');
    assert.equal(await preview(),expected.ENERGY_FORCE);
    assert.equal(await visible(field('run')),false);
    assert.equal(await cdp.eval(query(field('poisson'))+'.closest("details").open'),false);
    assert.equal(await visible(field('poisson')),false);
    assert.equal(await cdp.eval(query(field('run'))+'.closest("label").control==='+query(trigger)),true);
    assert.doesNotMatch(await cdp.eval(query(dialog)+'.innerText'),/导出到远程/);
    let layouts=0;
    for (const [width,height] of [[320,570],[390,640],[720,540],[960,700],[1440,990]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      for (const [language,theme] of [['en','dark'],['en','light'],['zh-CN','dark'],['zh-CN','light']]) {
        await call((language,theme)=>{
          document.documentElement.dataset.theme=theme;
          return window.rdtLocale.setLanguage(language);
        },language,theme);
        await settle();
        assert.match(await cdp.eval(query(trigger)+'.textContent'),language==='en'?/Single point/:/单点计算/);
        assert.match(await cdp.eval(query(variant)+'.closest("label").textContent'),language==='en'?/Calculate atomic forces/:/计算原子受力/);
        await click(trigger);
        const view=await call((picker,trigger)=>{
          const panel=document.querySelector(picker),opener=document.querySelector(trigger);
          const cards=[...panel.querySelectorAll('[data-rs^=cp2k-task-]')];
          return {keys:cards.map(n=>n.dataset.rs.slice('cp2k-task-'.length)),text:panel.innerText,
            active:document.activeElement.dataset.rs,current:cards.filter(n=>n.getAttribute('aria-current')==='true').length,
            groups:[...panel.querySelectorAll('section')].map(n=>n.querySelectorAll('button').length),
            overflow:[panel,panel.querySelector('.rs-main'),opener.closest('dialog'),opener.closest('.cp2k-builder-forms'),
              opener.closest('.cp2k-builder-pane'),opener,...cards].filter(n=>n.scrollWidth>n.clientWidth+1)
              .map(n=>n.dataset.rs||n.className)};
        },picker,trigger);
        assert.deepEqual(view.keys,['ENERGY','GEO_OPT','MD','VIBRATIONAL_ANALYSIS','BSSE']);
        assert.deepEqual(view.groups,[3,2]);
        assert.doesNotMatch(view.text,/单点能量|ENERGY_FORCE|Single-point energy|原子受力/);
        assert.equal(view.current,1);
        assert.equal(view.active,'cp2k-task-ENERGY');
        assert.deepEqual(view.overflow,[],width+' '+language+' '+theme);
        if (language==='en') assert.doesNotMatch(view.text,/\p{Script=Han}/u);
        if (width===390 && language==='en' && theme==='dark') await screenshot('57-cp2k-picker-narrow-en');
        if (width===1440 && language==='zh-CN' && theme==='light') await screenshot('57-cp2k-picker');
        await key('ArrowRight',39);
        assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'cp2k-task-GEO_OPT');
        await key('End',35);
        assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'cp2k-task-BSSE');
        await key('Escape',27);
        await wait('only the picker closed','!'+query(picker)+' && document.activeElement==='+query(trigger));
        assert.equal(await preview(),expected.ENERGY_FORCE);
        layouts++;
      }
    }
    await screenshot('57-cp2k-system');
    await key(' ',32);
    await wait('keyboard opens picker','!!'+query(picker));
    await key('Home',36);
    assert.equal(await cdp.eval('document.activeElement.dataset.rs'),'cp2k-task-ENERGY');
    await key('Enter',13);
    await settle();
    assert.equal(await cdp.eval('document.activeElement==='+query(trigger)),true);
    assert.equal(await preview(),expected.ENERGY_FORCE);
    assert.equal(await cdp.eval(query(variant)+'.checked'),true);
    assert.match(await preview(),/&FORCES ON/);
    await tab('printForce');
    assert.equal(await visible(field('printForce')),true);
    assert.match(await cdp.eval(query(field('printForce'))+'.closest("label").textContent'),/输出原子力表/);
    await click(field('printForce'));
    assert.match(await preview(),/RUN_TYPE ENERGY_FORCE/);
    assert.doesNotMatch(await preview(),/&FORCES ON/);
    await choose('ENERGY');
    await tab('printForce');
    assert.equal(await visible(field('printForce')),false);
    await choose('ENERGY_FORCE');
    assert.doesNotMatch(await preview(),/&FORCES ON/);
    await tab('printForce');
    await click(field('printForce'));
    assert.equal(await preview(),expected.ENERGY_FORCE);
    await tab('run');
    await click(variant);
    assert.equal(await cdp.eval('document.activeElement==='+query(variant)),true);
    assert.equal(await preview(),expected.ENERGY);
    await choose('ENERGY');
    await click(section('poisson'));
    await set('poisson','MULTIPOLE');
    assert.equal(await preview(),'');
    assert.equal(await cdp.eval(query(field('poisson'))+'.getAttribute("aria-invalid")'),'true');
    await set('poisson','AUTO');
    assert.equal(await cdp.eval(query(field('poisson'))+'.hasAttribute("aria-invalid")'),false);
    assert.equal(await preview(),expected.ENERGY);
    await tab('solver');
    const kmesh=dialog+' .cp2k-builder-pane:has([data-cp2k-field=solver]) fieldset.cp2k-builder-tuple';
    for (const id of ['slabDipole','sccs','smearing']) assert.ok(await visible(section(id)),id);
    for (const id of ['gapw','tddfpt','otMinimizer']) assert.equal(await visible(section(id)),false,id);
    assert.ok(await visible(kmesh));
    await setValue(kmesh+' input',2);
    assert.match(await preview(),/MONKHORST-PACK 2 1 1/);
    await set('solver','ot');
    assert.ok(await visible(section('otMinimizer')));
    for (const id of ['slabDipole','sccs']) assert.equal(await visible(section(id)),false,id);
    assert.equal(await preview(),'');
    assert.equal(await cdp.eval(query(kmesh+' input')+'.value'),'2');
    await setValue(kmesh+' input',1);
    assert.match(await preview(),/&OT\b/);
    assert.equal(await visible(kmesh),false);
    assert.equal(await visible(section('smearing')),false);
    await set('solver','diagonalization');
    assert.equal(await preview(),expected.ENERGY);
    await click(section('sccs'));
    await click(field('sccs'));
    assert.match(await preview(),/&SCCS ON/);
    await tab('run');
    await set('periodic','NONE');
    assert.equal(await preview(),'');
    await tab('solver');
    assert.equal(await cdp.eval(query(field('sccs'))+'.checked'),true);
    await click(field('sccs'));
    assert.equal(await visible(section('sccs')),false);
    await tab('run');
    await set('periodic','XYZ');
    assert.equal(await preview(),expected.ENERGY);
    await choose('GEO_OPT');
    assert.equal(await preview(),expected.GEO_OPT);
    await tab('optimizer');
    assert.ok(await visible(field('optimizer')));
    for (const id of ['pressure','cellConstraint','timestep','bfgsTrustRadius']) assert.equal(await visible(field(id)),false,id);
    assert.equal(await visible(section('dimer')),false);
    await click(section('bfgsTrustRadius'));
    await set('bfgsTrustRadius',0);
    assert.equal(await preview(),'');
    assert.equal(await cdp.eval(query(dialog+' .cp2k-builder-footer-actions button.primary')+'.disabled'),true);
    await set('bfgsTrustRadius','');
    await set('optimizer','LBFGS');
    assert.ok(await visible(field('lbfgsHistory')));
    assert.equal(await visible(field('bfgsTrustRadius')),false);
    await set('optimizer','BFGS');
    await choose('CELL_OPT');
    assert.equal(await preview(),expected.CELL_OPT);
    await tab('pressure');
    assert.ok(await visible(field('pressure')));
    assert.equal(await visible(field('cellConstraint')),false);
    await click(dialog+' [data-input-group=cell] > summary');
    await set('cellConstraint','XY');
    assert.match(await preview(),/CONSTRAINT XY/);
    const optimized=await preview();
    await choose('VIBRATIONAL_ANALYSIS');
    assert.equal(await preview(),expected.VIBRATIONAL_ANALYSIS);
    await tab('vibrationDx');
    assert.ok(await visible(field('vibrationDx')));
    assert.equal(await visible(field('vibrationIr')),false);
    await choose('CELL_OPT');
    assert.equal(await preview(),optimized);
    await tab('run');
    await click(trigger);await click(card('ENERGY'));
    assert.equal(await preview(),expected.ENERGY,'returning to single point remembers force selection');
    await click(trigger);await click(card('GEO_OPT'));
    assert.equal(await preview(),optimized,'returning to relaxation remembers the chosen cell mode');
    await choose('MD');
    assert.equal(await preview(),expected.MD);
    await tab('ensemble');
    await set('ensemble','NVE');
    assert.equal(await visible(field('pressure')),false);
    assert.equal(await visible(section('thermostatType')),false);
    assert.doesNotMatch(await preview(),/&THERMOSTAT|&BAROSTAT/);
    await set('ensemble','NPT_I');
    assert.ok(await visible(section('thermostatType')));
    await set('pressure',25);
    assert.match(await preview(),/PRESSURE \[bar\] 25/);
    await screenshot('57-cp2k-motion');
    const md=await preview();
    await choose('ENERGY_FORCE');
    assert.equal(await preview(),expected.ENERGY_FORCE);
    await choose('MD');
    assert.equal(await preview(),md);
    await close();
    const imported=await open('XYZ',md);
    assert.equal(await preview(),imported.MD);
    assert.match(await preview(),/PRESSURE \[bar\] 25/);
    assert.match(await cdp.eval(query(trigger)+'.textContent'),/分子动力学/);
    await choose('ENERGY_FORCE');
    assert.match(await preview(),/&FORCES ON/);
    await click(section('restartMode'));
    await set('restartMode','continue');
    assert.match(await cdp.eval(query(trigger)+'.textContent'),/分子动力学/);
    await close();
    const preset=await open('XYZ',null,{run:'MD',ensemble:'NVT',steps:123,timestep:.25,temperature:450,cutoff:430});
    assert.equal(await preview(),preset.MD);
    assert.match(await cdp.eval(query(trigger)+'.textContent'),/分子动力学/);
    await tab('steps');
    await click(section('thermostatType'));
    await set('thermostatType','NOSE');
    assert.ok(await visible(field('noseTime')));
    assert.equal(await visible(field('thermostatTime')),false);
    const saveButton=dialog+' .cp2k-builder-footer-actions button.primary';
    const exportInput=async()=>{
      const text=await preview(),index=await cdp.eval('fixture.cp2kPicker.saves.length');
      await click(saveButton);
      assert.deepEqual(await cdp.eval('fixture.cp2kPicker.saves['+index+']'),{name:'pair.inp',destination:'local',text});
      return text;
    };
    await set('noseLength',4);await set('noseMts',3);await set('noseTime',123);
    await click(section('thermostatType'));
    const nose=await exportInput();
    assert.match(nose,/TYPE NOSE\s+&NOSE\s+LENGTH 4\s+MTS 3\s+TIMECON \[fs\] 123/);
    await set('ensemble','NVE');
    assert.doesNotMatch(await exportInput(),/NOSE|&THERMOSTAT|&BAROSTAT/);
    await set('ensemble','NVT');
    assert.equal(await exportInput(),nose);
    // Invalid chain settings block only NVT and must still be editable on return.
    await click(section('thermostatType'));
    await set('noseMts',0);
    assert.equal(await preview(),'');assert.equal(await cdp.eval(query(saveButton)+'.disabled'),true);
    await set('ensemble','NPT_I');
    const npt=await exportInput();
    assert.match(npt,/TYPE CSVR/);assert.doesNotMatch(npt,/NOSE/);
    await set('ensemble','NVT');
    assert.equal(await preview(),'');assert.equal(await cdp.eval(query(saveButton)+'.disabled'),true);
    assert.equal(await cdp.eval(query(field('noseMts'))+'.value'),'0');
    await set('noseMts',3);assert.equal(await exportInput(),nose);
    await choose('ENERGY');
    await choose('MD');
    assert.match(await preview(),/STEPS 123[^]*TYPE NOSE/);
    await close();
    const reopened=await open('XYZ',nose,null,['MD']);
    await tab('ensemble');await set('ensemble','NPT_F');await set('ensemble','NVT');
    assert.equal(await exportInput(),reopened.MD);
    await close();
    // Build with the real generator, reopen the exported text, and ensure that
    // a temporary task change drops only the fields that do not apply to it.
    const bandPath='GAMMA 0 0 0\nX 0.5 0 0\nM 0.5 0.5 0\n\nR 0.5 0.5 0.5\nGAMMA 0 0 0';
    const sp=await open('XYZ',null,{run:'ENERGY',band:true,bandPath,bandMos:7,bandPoints:13,
      solver:'diagonalization',pdos:true,cube:true,espCube:true,cubeStride:4},['ENERGY']);
    await close();
    await open('XYZ',sp.ENERGY,null,['ENERGY']);
    assert.equal(await preview(),sp.ENERGY);
    assert.equal(await cdp.eval(query(field('poisson'))+'.value'),'PERIODIC');
    await tab('band');
    for (const id of ['pdos','band','cube','espCube']) assert.equal(await cdp.eval(query(field(id))+'.checked'),true,id);
    for (const [id,value] of [['bandPoints','13'],['bandMos','7'],['cubeStride','4']])
      assert.equal(await cdp.eval(query(field(id))+'.value'),value,id);
    assert.equal(await cdp.eval(query(field('band'))+'.closest("details").querySelector("textarea").value'),bandPath);
    assert.ok(await visible(field('ldosSyntax')));
    assert.equal(await cdp.eval(query(field('ldosSyntax'))+'.value'),'9.1');
    await set('ldosSyntax','2026.2');
    const modern=await preview();
    assert.match(modern,/&DOS ON\s+NLUMO -1\s+&PDOS\s+&END PDOS\s+&END DOS/);
    assert.doesNotMatch(modern,/&PDOS ON|&KPOINTS/);
    await tab('solver');
    await setValue(kmesh+' input',2);
    assert.equal(await preview(),'');
    assert.equal(await cdp.eval(query(field('pdos'))+'.getAttribute("aria-invalid")'),'true');
    assert.equal(await cdp.eval(query(dialog+' .cp2k-builder-footer-actions button.primary')+'.disabled'),true);
    await setValue(kmesh+' input',1);
    assert.equal(await preview(),modern);
    await close();
    await open('XYZ',modern,null,['ENERGY']);
    await tab('pdos');
    assert.equal(await cdp.eval(query(field('ldosSyntax'))+'.value'),'2026.2');
    assert.equal(await preview(),modern);
    await set('ldosSyntax','9.1');
    assert.equal(await preview(),sp.ENERGY);
    await choose('MD');
    assert.match(await preview(),/RUN_TYPE MD[^]*&E_DENSITY_CUBE ON/);
    assert.doesNotMatch(await preview(),/BAND_STRUCTURE|SPECIAL_POINT/);
    assert.equal(await cdp.eval('!!'+query(field('band'))+'.closest("[hidden]")'),true);
    await click(dialog+' .cp2k-builder-footer-actions button.primary');
    assert.equal(await cdp.eval('fixture.cp2kPicker.saves[0].text'),await preview());
    const batch=dialog+' .cp2k-builder-pane button';
    await call(selector=>{
      const button=Array.from(document.querySelectorAll(selector)).find(b=>b.textContent==='批量计算与收敛测试');
      if(!button)throw Error('Missing campaign transfer');
      button.click();
    },batch);
    assert.equal(await cdp.eval('fixture.cp2kPicker.campaign.band'),false);
    await choose('ENERGY');
    assert.equal(await preview(),sp.ENERGY);
    await close();
    const opt=await open('XYZ',null,{run:'GEO_OPT',collective:[
      {type:'DISTANCE',indices:[0,1],target:0.75,spring:''},
      {type:'ANGLE',indices:[0,1,2],target:100,spring:0.02}]},['GEO_OPT']);
    await close();
    await open('XYZ',opt.GEO_OPT,null,['GEO_OPT']);
    const constraints=dialog+' [data-cp2k-constraints]';
    assert.equal(await preview(),opt.GEO_OPT);
    assert.match(await cdp.eval(query(constraints+' ul')+'.textContent'),/1–2 · 0\.75 Å · 刚性[^]*1–2–3 · 100° · K = 0\.02/);
    await choose('ENERGY');
    assert.equal(await cdp.eval(query(constraints)+'.hidden'),true);
    assert.match(await preview(),/RUN_TYPE ENERGY\b/);
    assert.doesNotMatch(await preview(),/COLVAR|COLLECTIVE|RESTRAINT/);
    await choose('GEO_OPT');
    assert.equal(await preview(),opt.GEO_OPT);
    await close();
    // A single point can request forces without a force table. Reopening,
    // switching tasks and exporting a grid sweep must preserve that choice.
    for(const enabled of [false,true]){
      const source=expected.ENERGY_FORCE.replace('&FORCES ON','&FORCES '+(enabled?'ON':'OFF')+'\n      FILENAME =pair.dat');
      const old=await open('XYZ',source);
      assert.equal(await cdp.eval(query(variant)+'.checked'),true);
      await choose('ENERGY');
      assert.doesNotMatch(await preview(),/FILENAME =pair\.dat/);
      await choose('ENERGY_FORCE');
      assert.equal(await preview(),old.ENERGY_FORCE);
      assert.match(await preview(),enabled?/&FORCES ON\s+FILENAME =pair\.dat/:/&FORCES OFF\s+FILENAME =pair\.dat/);
      await tab('printForce');
      assert.equal(await cdp.eval(query(field('printForce'))+'.checked'),enabled);
      const scan=dialog+' input[placeholder="例如 300, 400, 500"]';
      const panes=await call(s=>{
        const pane=document.querySelector(s).closest('.cp2k-builder-pane');
        return [pane.closest('.cp2k-other').id,pane.id];
      },scan);
      for(const pane of panes)await click(dialog+' [role=tab][aria-controls="'+pane+'"]');
      await click(dialog+' details:has(input[placeholder="例如 300, 400, 500"]) > summary');
      const scope=dialog+' [data-rs=cp2k-scanCoverage]';
      assert.equal(await visible(scope),true);
      assert.match(await cdp.eval(query(scope)+'.textContent'),enabled?/另存到文件/:/原子力表已关闭/);
      await setValue(scan,'300,400');
      await click(dialog+' details:has(input[placeholder="例如 300, 400, 500"]) button');
      const inputs=await cdp.eval('fixture.cp2kPicker.files.filter(f=>f.name.endsWith("/input.inp")).map(f=>f.text)');
      assert.equal(inputs.length,2);
      for(const input of inputs){
        assert.match(input,/RUN_TYPE ENERGY_FORCE/);
        assert.match(input,enabled?/&FORCES ON\s+FILENAME =pair\.dat/:/&FORCES OFF\s+FILENAME =pair\.dat/);
      }
      await close();
    }
    // An imported exact name can alias the input itself or just a sweep log.
    // The opt-in recovery must not change the original print frequency or task.
    const withName=name=>expected.ENERGY_FORCE.replace('&FORCES ON','&FORCES ON\n      FILENAME ='+name);
    const resetNames=field('defaultOutputNames');
    const issue=dialog+' .cp2k-builder-status';
    const conflictingMD=expected.MD.replace('&TRAJECTORY ON','&TRAJECTORY ON\n      FILENAME =pair-1.ener');
    assert.notEqual(conflictingMD,expected.MD);
    await open('XYZ',conflictingMD,undefined,[]);
    await settle();
    assert.equal(await preview(),'');
    assert.match(await cdp.eval(query(issue)+'.textContent'),/FILENAME =pair-1\.ener.*重名/);
    await tab('defaultOutputNames');
    await click(resetNames);
    assert.match(await preview(),/RUN_TYPE MD/);
    assert.doesNotMatch(await preview(),/FILENAME =pair-1\.ener/);
    await close();
    await open('XYZ',withName('out/force.dat'));
    await settle();
    assert.match(await preview(),/FILENAME =out\/force\.dat/);
    assert.match(await cdp.eval(query(issue+' + .cp2k-builder-warnings')+'.textContent'),/输出目录/);
    await close();
    await open('XYZ',withName('pair.inp'),undefined,[]);
    await settle();
    assert.equal(await preview(),'');
    assert.match(await cdp.eval(query(issue)+'.textContent'),/FILENAME =pair\.inp.*重名/);
    await tab('defaultOutputNames');
    assert.ok(await visible(resetNames));
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await settle();
    assert.match(await cdp.eval(query(issue)+'.textContent'),/FILENAME =pair\.inp.*conflict/);
    assert.match(await cdp.eval(query(resetNames)+'.closest("label").textContent'),/Use default output names/);
    await click(resetNames);
    assert.match(await preview(),/RUN_TYPE ENERGY_FORCE/);
    assert.doesNotMatch(await preview(),/FILENAME =pair\.inp/);
    await click(resetNames);
    assert.equal(await preview(),'');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await close();
    await open('XYZ',withName('cp2k.out'));
    await settle();
    assert.match(await preview(),/FILENAME =cp2k\.out/);
    const cutoff=dialog+' input[placeholder="例如 300, 400, 500"]';
    const scanButton=dialog+' details:has(input[placeholder="例如 300, 400, 500"]) button';
    const scanPanes=await call(s=>{
      const pane=document.querySelector(s).closest('.cp2k-builder-pane');
      return [pane.closest('.cp2k-other').id,pane.id];
    },cutoff);
    const toScan=async()=>{for(const pane of scanPanes)await click(dialog+' [role=tab][aria-controls="'+pane+'"]');};
    await toScan();
    await click(dialog+' details:has(input[placeholder="例如 300, 400, 500"]) > summary');
    await setValue(cutoff,'300,400');
    await click(scanButton);
    assert.equal(await cdp.eval('!!fixture.cp2kPicker.files'),false);
    assert.match(await cdp.eval(query(cutoff)+'.closest("details").textContent'),/FILENAME =cp2k\.out.*重名/);
    const scanStatus=dialog+' [data-rs=cp2k-scanCoverage] ~ [role=status]';
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await settle();
    assert.match(await cdp.eval(query(scanStatus)+'.textContent'),/FILENAME =cp2k\.out.*conflict/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await settle();
    await tab('defaultOutputNames');
    await click(resetNames);
    await toScan();
    assert.doesNotMatch(await cdp.eval(query(scanStatus)+'.textContent'),/FILENAME/);
    await click(scanButton);
    const recovered=await cdp.eval('fixture.cp2kPicker.files.filter(f=>f.name.endsWith("/input.inp")).map(f=>f.text)');
    assert.equal(recovered.length,2);
    for(const inp of recovered)assert.doesNotMatch(inp,/FILENAME =cp2k\.out/);
    await close();
    const isolated=await open('NONE');
    await tab('defaultOutputNames');
    assert.equal(await visible(resetNames),false);
    await tab('run');
    await choose('ENERGY');
    await tab('solver');
    assert.equal(await visible(kmesh),false);
    for (const id of ['slabDipole','sccs']) assert.equal(await visible(section(id)),false,id);
    for (const id of ['gapw','tddfpt']) assert.ok(await visible(section(id)),id);
    await choose('GEO_OPT');
    await tab('optimizer');
    assert.ok(await visible(section('dimer')));
    await choose('BSSE');
    assert.equal(await preview(),'');
    await tab('bsseA');
    await set('bsseA','1 2');
    await set('bsseB','3 4');
    await click(field('bsseNeutral'));
    assert.equal(await preview(),isolated.BSSE);
    await choose('VIBRATIONAL_ANALYSIS');
    await tab('vibrationDx');
    assert.ok(await visible(field('vibrationIr')));
    await choose('MD');
    await tab('steps');
    await set('steps',123);
    const saved=await preview();
    await click(dialog+' .cp2k-builder-footer-actions button.primary');
    assert.match(await cdp.eval('fixture.cp2kPicker.saves[0].text'),/RUN_TYPE MD[^]*STEPS 123/);
    assert.deepEqual(await cdp.eval('fixture.cp2kPicker.saves'),[{name:'pair.inp',text:saved,destination:'local'}]);
    console.log('PASS: CP2K task cards, 7 RUN_TYPEs, keyboard and focus, '+layouts+' layouts, boundary and solver filters, presets, imported MD, validation and local save.');
  } finally {
    await close();
    await call(theme=>{document.documentElement.dataset.theme=theme;window.rdtLocale.setLanguage('zh-CN');},originalTheme);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
  }
};
