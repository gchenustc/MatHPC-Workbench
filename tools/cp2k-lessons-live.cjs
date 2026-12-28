'use strict';
// RDT_CP2K_LESSONS_ONLY=1. Both CP2K editors, synthetic system, in-memory exports.
module.exports=async ({cdp,wait,nav,assert})=>{
  await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
  await nav('概览');
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const tab=name=>call(name=>{
    const button=[...document.querySelectorAll('dialog[open] [role=tab]')].find(node=>node.textContent===name);
    if(button.closest('.cp2k-other')) button.closest('.cp2k-builder-config').querySelector(':scope > .rdt-pane-tabs button:last-child').click();
    if(!button.getClientRects().length) throw Error('Hidden tab '+name);
    button.click();return button.getAttribute('aria-selected');
  },name);
  const choose=id=>call(id=>{
    const picker=document.querySelector('[data-engine=cp2k] [data-rs=ig-select]');
    picker.value=id;picker.dispatchEvent(new Event('change',{bubbles:true}));
    return document.querySelector('[data-engine=cp2k] [data-lesson]').dataset.lesson;
  },id);
  const preview=()=>cdp.eval('document.querySelector(".cp2k-builder-preview").value');
  const close=async()=>{
    await cdp.eval('document.querySelector("dialog.cp2k-builder[open]")?.close();true');
    await wait('CP2K editor cleanup','!document.querySelector("dialog.cp2k-builder")');
  };
  const original=await call(async()=>{
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const {cp2kInitialSource,readCp2kInput}=await import('/structure/cp2k-input.mjs');
    const frame=cp2kInitialSource(readCp2kInput('&CELL\nABC 8 9 10\nPERIODIC XYZ\n&END CELL\n&COORD\nH 1 1 1\nH 2 1 1\n&END COORD')).getFrame(0);
    fixture.cp2kLessons=[];
    openCp2kBuilder({parent:document.querySelector('#app'),frame,sourceName:'sample',
      save:async data=>fixture.cp2kLessons.push(data)});
    return document.querySelector('.cp2k-builder-preview').value;
  });
  try {
    assert.match(original,/CUTOFF.*350/);
    assert.equal(await tab('参数教学'),'true');
    assert.equal(await choose('cutoff'),'cutoff');
    assert.match(await cdp.eval('document.querySelector("[data-lesson=cutoff]").textContent'),/280 Ry/);
    const tooltip=await call(()=>{
      const title=document.querySelector('.ig-title');
      title.focus({preventScroll:true});
      const text=document.querySelector('dialog [role=tooltip]')?.textContent;
      title.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      return [text,!!document.querySelector('dialog[open]'),!!document.querySelector('[role=tooltip]')];
    });
    assert.match(tooltip[0],/CP2K 9\.1/);
    assert.deepEqual(tooltip.slice(1),[true,false]);
    assert.equal(await choose('externalPressure'),'externalPressure');
    assert.match(await call(()=>{
      document.querySelector('[data-rs=ig-locate]').click();
      return document.querySelector('[data-cp2k-lessons] > [role=status]').textContent;
    }),/输入未改动/);
    assert.equal(await preview(),original);
    assert.equal(await choose('relativeCutoff'),'relativeCutoff');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.match(await cdp.eval('document.querySelector("[data-lesson=relativeCutoff]").innerText'),/How to verify/);
    assert.equal(await call(()=>{
      document.querySelector('[data-rs=ig-locate]').click();
      return document.activeElement.value;
    }),'50');
    await cdp.eval('window.rdtLocale.setLanguage("zh")');
    assert.equal(await preview(),original);
    await call(()=>[...document.querySelectorAll('dialog button')].find(n=>n.textContent==='导出 .inp').click());
    assert.equal(await cdp.eval('fixture.cp2kLessons[0].text'),original);
  } finally {await close();}
  const source=original.replace(/\r?\n/g,'\r\n')+'! retained trailing comment\r\n';
  await call(async text=>{
    const {readCp2kEditableProject}=await import('/structure/cp2k-workflows.mjs');
    const {openCp2kProjectEditor,loadSchema}=await import('/structure/cp2k-project-view.mjs');
    await loadSchema();
    const read=async()=>text,project=await readCp2kEditableProject('/sample/job.inp',read);
    openCp2kProjectEditor({parent:document.querySelector('#app'),project,read,save:async data=>fixture.cp2kLessons.push(data)});
  },source);
  try {
    assert.equal(await call(()=>{
      const input=document.querySelector('.cp2k-project-tree-side input');
      input.value='MGRID CUTOFF';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      const link=document.querySelector('.cp2k-project-keyword-head button');
      if (link.hidden) return;
      link.click();
      return document.querySelector('.cp2k-project-pane.is-active [data-lesson]').dataset.lesson;
    }),'cutoff');
    assert.equal(await tab('原文'),'true');
    const draft=await call(()=>{
      const input=document.querySelector('.cp2k-project-source');
      input.value+='\n! 未暂存\n&INCOMPLETE\n';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.setSelectionRange(2,11);
      return input.value;
    });
    assert.match(draft,/retained trailing comment/);
    assert.equal(await tab('参数教学'),'true');
    assert.equal(await choose('u'),'u');
    assert.equal(await choose('trajectoryFormat'),'trajectoryFormat');
    assert.equal(await choose('printVelocity'),'printVelocity');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await cdp.eval('window.rdtLocale.setLanguage("zh")');
    assert.equal(await tab('原文'),'true');
    assert.deepEqual(await call(()=>{
      const input=document.querySelector('.cp2k-project-source');
      return [input.value,input.selectionStart,input.selectionEnd,document.querySelector('.cp2k-draft-status').dataset.state,
        fixture.cp2kLessons.length];
    }),[draft,2,11,'editing',1]);
  } finally {await close();await cdp.eval('delete fixture.cp2kLessons');}
  await verifyOutputs({cdp,call,assert,preview,close,tab,choose});
  await verifyMdStages({cdp,call,assert,preview,close,tab});
  console.log('PASS: bilingual CP2K lessons, tooltip, locate, byte-identical generated input and retained raw draft.');
};

// Synthetic H2. Tests generated input and file roles, not engine output or MD physics.
async function verifyOutputs({cdp,call,assert,preview,close,tab,choose}) {
  const open=text=>call(async text=>{
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const {cp2kInitialSource,readCp2kInput}=await import('/structure/cp2k-input.mjs');
    const model=readCp2kInput(text || '&CELL\nABC 8 9 10\nPERIODIC XYZ\n&END CELL\n&COORD\nH 1 1 1\nH 2 1 1\n&END COORD');
    fixture.cp2kOutputs={};
    openCp2kBuilder({parent:document.querySelector('#app'),frame:cp2kInitialSource(model).getFrame(0),
      settings:text ? model.settings : undefined,sourceName:'sample',preflight:undefined,
      save:async data=>{fixture.cp2kOutputs.text=data.text;},
      saveArchive:async(name,files)=>{fixture.cp2kOutputs.files=files.map(f=>f.name);}});
    return document.querySelector('.cp2k-builder-preview').value;
  },text);
  const change=(selector,value)=>call(async(selector,value)=>{
    const dialog=document.querySelector('dialog.cp2k-builder[open]');
    const node=selector==='run' ? dialog.querySelector('option[value=ENERGY_FORCE]').parentElement : dialog.querySelector(selector);
    if (node.type==='checkbox') node.checked=value;
    else node.value=value;
    node.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(requestAnimationFrame);
    return dialog.querySelector('.cp2k-builder-preview').value;
  },selector,value);
  const velocity='[data-cp2k-output=VELOCITIES]',interval='[data-cp2k-interval=VELOCITIES]',format='[data-cp2k-format]';
  const row=key=>call(key=>document.querySelector('.is-active [data-cp2k-key="'+key+'"]')?.textContent || '',key);
  const locate=async id=>{
    await tab('参数教学');
    await choose(id);
    return call(()=>{
      document.querySelector('[data-rs=ig-locate]').click();
      return {...document.activeElement.dataset};
    });
  };
  const button=label=>call(label=>[...document.querySelectorAll('dialog.cp2k-builder button')].find(n=>n.textContent===label).click(),label);
  const theme=await cdp.eval('document.documentElement.dataset.theme || ""');
  const baseline=await open();
  try {
    await tab('输出');
    assert.match(baseline,/RUN_TYPE ENERGY_FORCE/);
    const md=await change('run','MD');
    assert.doesNotMatch(md,/&VELOCITIES\b/);
    assert.ok(Object.hasOwn(await locate('trajectoryFormat'),'cp2kFormat'));
    assert.equal((await locate('printVelocity')).cp2kOutput,'VELOCITIES');
    assert.match(await change(format,'PDB'),/&TRAJECTORY ON\s+FORMAT PDB/);
    assert.match(await row('TRAJECTORY'),/\.pdb.*PDB.*angstrom/);
    await change(velocity,true);
    assert.equal((await locate('printVelocity')).cp2kInterval,'VELOCITIES');
    assert.match(await row('VELOCITIES'),/EACH MD 10/);
    const custom=await change(interval,5);
    assert.match(custom,/&VELOCITIES ON\s+&EACH\s+MD 5\b/);
    assert.doesNotMatch(custom,/RESTART_VEL TRUE/);
    assert.match(await row('VELOCITIES'),/bohr\*au_t\^-1.*EACH MD 5/);
    assert.equal(await change('run','ENERGY_FORCE'),baseline);
    assert.equal(await row('VELOCITIES'),'');
    assert.equal(await row('TRAJECTORY'),'');
    assert.equal(await call((...selectors)=>selectors.every(s=>!document.querySelector(s).getClientRects().length),velocity,interval,format),true);
    assert.equal(await change('run','MD'),custom);
    for (const [width,height] of [[390,640],[960,700],[1360,900]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      for (const mode of ['dark','light']) for (const lang of ['zh','en']) {
        const result=await call(async(mode,lang)=>{
          document.documentElement.dataset.theme=mode;
          window.rdtLocale.setLanguage(lang);
          await new Promise(requestAnimationFrame);
          const pane=document.querySelector('dialog.cp2k-builder .rdt-pane.is-active');
          const summary=pane.querySelector('.ig-output-summary');
          const nodes=[pane.parentElement,...pane.querySelectorAll('.cp2k-output-rows,.ig-output-group,.ig-output-summary')];
          return {overflow:nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className),
            roles:[...summary.children].map(n=>n.dataset.cp2kRole),text:summary.innerText,
            names:pane.querySelector('.cp2k-output-rows').innerText};
        },mode,lang);
        assert.deepEqual(result.overflow,[],[width,height,mode,lang].join('/'));
        assert.deepEqual(result.roles,['export','runtime','dependencies']);
        assert.match(result.names,lang==='zh' ? /速度轨迹间隔/ : /Velocities interval/);
        assert.match(result.text,lang==='zh' ? /未核验/ : /not verified/);
        assert.match(result.text,/BASIS_MOLOPT/);
        if (lang==='en') assert.doesNotMatch(result.text+result.names,/\p{Script=Han}/u);
        assert.equal(await preview(),custom);
      }
    }
    for (const bad of [0,-1,1.5,10000001]) {
      assert.equal(await change(interval,bad),'');
      assert.equal(await row('VELOCITIES'),'');
      assert.deepEqual(await call(selector=>{
        const dialog=document.querySelector('dialog.cp2k-builder');
        return [dialog.querySelector(selector).getAttribute('aria-invalid'),
          [...dialog.querySelectorAll('.cp2k-builder-footer-actions button,.cp2k-builder-pane button.primary')].every(n=>n.disabled),
          dialog.querySelector('.cp2k-builder-status').innerText];
      },interval),['true',true,'VELOCITIES interval must be an integer from 1 to 10000000.']);
    }
    assert.equal(await change(interval,5),custom);
    await cdp.eval('window.rdtLocale.setLanguage("zh")');
    await tab('项目导出');
    const names=await cdp.eval('document.querySelector(".is-active [data-cp2k-role=export] code").textContent.split(" · ")');
    assert.ok(names.includes('structure.inc') && names.includes('manifest.json') && names.includes('README.txt'));
    await button('导出完整项目 ZIP');
    assert.deepEqual(await cdp.eval('fixture.cp2kOutputs.files'),names);
    assert.doesNotMatch(names.join(' '),/\.(pdb|xyz|ener|cell|restart)|BASIS_MOLOPT/);
    await tab('输出');
    assert.doesNotMatch(await change(velocity,false),/&VELOCITIES ON/);
    assert.equal(await row('VELOCITIES'),'');
    await change(format,'XMOL');
    assert.match(await row('TRAJECTORY'),/\.xyz.*XMOL/);
    assert.equal(await change(format,'inherit'),md);
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await call(theme=>{
      if (theme) document.documentElement.dataset.theme=theme;
      else delete document.documentElement.dataset.theme;
      window.rdtLocale.setLanguage('zh');
    },theme);
    await close();
  }
  const imported=baseline.replace('RUN_TYPE ENERGY_FORCE','RUN_TYPE MD')+[
    '&MOTION','&MD','ENSEMBLE NVT','&END MD','&PRINT',
    '&TRAJECTORY ON','FORMAT PDB','ADD_LAST NUMERIC','&EACH','MD 0','&END EACH','&END TRAJECTORY',
    '&VELOCITIES ON','FILENAME =vel.xyz','&EACH','MD 5','&END EACH','&END VELOCITIES',
    '&END PRINT','&END MOTION',''].join('\n');
  const roundTrip=await open(imported);
  try {
    await tab('输出');
    assert.match(roundTrip,/&TRAJECTORY ON\s+FORMAT PDB\s+ADD_LAST NUMERIC\s+&EACH\s+MD 0/);
    assert.match(roundTrip,/&VELOCITIES ON\s+FILENAME =vel\.xyz\s+&EACH\s+MD 5/);
    assert.match(await row('VELOCITIES'),/=vel\.xyz.*EACH MD 5/);
    assert.match(await row('TRAJECTORY'),/PDB.*EACH MD 0.*常规输出关闭.*ADD_LAST NUMERIC.*不保证/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.match(await row('TRAJECTORY'),/EACH MD 0.*regular output off.*not guaranteed/);
    await cdp.eval('window.rdtLocale.setLanguage("zh")');
    await button('导出 .inp');
    assert.equal(await cdp.eval('fixture.cp2kOutputs.text'),roundTrip);
    await change('[data-cp2k-output=TRAJECTORY]',true);
    assert.match(await row('TRAJECTORY'),/EACH MD 1\b/);
    assert.match(await row('VELOCITIES'),/=vel\.xyz.*EACH MD 5/);
  } finally {await close();await cdp.eval('delete fixture.cp2kOutputs');}
  console.log('PASS: CP2K output roles, ZIP, MD/static, invalid intervals, imported velocity and final-only position (12 synthetic layouts).');
}

async function verifyMdStages({cdp,call,assert,preview,close,tab}) {
  const change=(selector,value)=>call(async(selector,value)=>{
    const d=document.querySelector('dialog.cp2k-builder[open]'),node=d.querySelector(selector);
    node.value=value;
    node.dispatchEvent(new Event('input',{bubbles:true}));
    node.dispatchEvent(new Event('change',{bubbles:true}));
    await new Promise(requestAnimationFrame);
    return d.querySelector('.cp2k-builder-preview').value;
  },selector,value);
  const panel='[data-cp2k-md-stages]',velocity='[data-cp2k-field=initialVelocity]',potim='[data-cp2k-field=velocityPotim]';
  const stageState=()=>call(panel=>{
    const p=document.querySelector(panel);
    return {disabled:p.querySelector('[data-export-stages]').disabled,
      content:p.querySelector('pre').textContent,status:p.querySelector('[role=status]').textContent,
      timing:p.querySelector('[data-md-stage-timing]').textContent,
      total:p.querySelector('[data-md-stage-summary]').textContent,
      estimate:p.querySelector('[data-output-budget=cp2k-stages]')?.textContent,
      count:p.querySelectorAll('[data-md-stage-row]').length};
  },panel);
  const shot=async name=>{
    const root=process.env.RDT_MD_STAGE_SHOTS || process.env.RDT_CP2K_MD_SHOTS;
    if (!root) return;
    // Let the theme transition settle for this optional screenshot.
    await new Promise(resolve=>setTimeout(resolve,350));
    const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});
    require('node:fs').writeFileSync(require('node:path').join(root,(process.env.RDT_MD_STAGE_SHOTS?'43-cp2k-':'30-cp2k-md-')+name+'.png'),Buffer.from(data,'base64'));
  };
  const theme=await cdp.eval('document.documentElement.dataset.theme || ""');
  await call(async()=>{
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const frame={units:'angstrom',cell:[[8,0,0],[0,9,0],[0,0,10]],pbc:[true,true,true],velocityUnit:'direct/step',
      atoms:[{id:31,element:'H',position:[1,1,1],velocity:[.00025,0,-.0001]},
        {id:11,element:'H',position:[2,1,1],velocity:[-.00025,0,.0001]}]};
    fixture.cp2kMd={};
    openCp2kBuilder({parent:document.querySelector('#app'),frame,sourceName:'pair',
      initialInput:{run:'MD',steps:20,timestep:.5},save:async data=>{fixture.cp2kMd=data;},
      saveArchive:async(name,files)=>{fixture.cp2kMd={name,files};}});
  });
  const exportOne=label=>call(async label=>{
    const button=[...document.querySelectorAll('dialog.cp2k-builder button')].find(b=>b.textContent===label);
    if (!button.getClientRects().length || button.disabled) throw Error('Disabled or hidden '+label);
    fixture.cp2kMd=null;
    button.click();
    await new Promise(requestAnimationFrame);
    return fixture.cp2kMd;
  },label);
  try {
    await tab('计算参数');
    const ordinary=await preview();
    assert.doesNotMatch(ordinary,/&VELOCITY\b/);
    assert.deepEqual(await call((selector,velocity,potim)=>{
      const p=document.querySelector(selector);
      return [p.open,!!p.getClientRects().length,document.querySelector(velocity).value,
        !!document.querySelector(potim).getClientRects().length];
    },panel,velocity,potim),[false,true,'default',false]);
    assert.equal(await change(velocity,'frame'),'');
    assert.match(await cdp.eval('document.querySelector(".cp2k-builder-status").textContent'),/POTIM/);
    const active=await change(potim,'2');
    assert.match(active,/&VELOCITY\b/);
    assert.match(await cdp.eval('document.querySelector("[data-cp2k-initial]").textContent'),/2 个位点.*Direct.*bohr\/au_t/);
    await tab('项目导出');
    const project=await exportOne('导出完整项目 ZIP');
    assert.equal(project.name,'pair-project.zip');
    assert.match(project.files.find(f=>f.name==='structure.inc').text,/&VELOCITY\b/);
    assert.doesNotMatch(JSON.stringify(project),/pair-md0|stages\.json/);
    await tab('计算参数');
    await call(async selector=>{
      const p=document.querySelector(selector);
      const opened=new Promise(resolve=>p.addEventListener('toggle',resolve,{once:true}));
      p.querySelector('summary').click();
      await opened;
    },panel);
    const initial=await stageState();
    assert.equal(initial.disabled,false,initial.status);
    assert.match(initial.content,/RESTART_FILE_NAME pair-md01\.restart/);
    assert.match(initial.status,/STEP_START_VAL 20/);
    assert.equal(await change('[data-cp2k-field=restartMode]','manual'),'');
    assert.deepEqual([(await stageState()).disabled,(await stageState()).content],[true,'']);
    assert.equal(await change('[data-cp2k-field=restartMode]','fresh'),active);
    assert.equal(await change('[data-md-stage-row] input',0),active);
    const invalid=await stageState();
    assert.equal(invalid.estimate,'');
    assert.equal(invalid.timing,'');assert.equal(invalid.total,'');
    assert.equal(invalid.disabled,true);assert.equal(invalid.content,'');assert.match(invalid.status,/第 2 段/);
    assert.equal((await exportOne('导出 .inp')).text,active);
    await change('[data-md-stage-row] input',40);
    await change('[data-md-stage-row] label:nth-child(3) input',450);
    await call(()=>document.querySelector('[data-add-stage]').click());
    await change('[data-md-stage-row]:last-child select','NVE');
    assert.equal((await stageState()).count,2);
    const selectedStage=()=>call(selector=>document.querySelector(selector+' > label select').value,panel);
    assert.equal(await selectedStage(),'pair-md03.inp','preview follows the newly added stage');
    assert.match((await stageState()).content,/ENSEMBLE NVE/);
    await change('[data-md-stage-row]:last-child input','');
    assert.equal((await stageState()).disabled,true);
    assert.equal((await stageState()).content,'');
    await change('[data-md-stage-row]:last-child input',20);
    assert.equal(await selectedStage(),'pair-md03.inp','correcting an invalid row keeps its preview');
    await change('[data-md-stage-row] input',40);
    assert.equal(await selectedStage(),'pair-md02.inp','preview follows the edited stage');
    assert.match((await stageState()).estimate,/第 1 段.*第 2 段.*第 3 段/s);
    const row=n=>'[data-md-stage-row]:nth-child('+(n-1)+')';
    const action=(n,key)=>row(n)+' [data-md-stage-action='+key+']';
    const act=(n,key)=>call(s=>document.querySelector(s).click(),action(n,key));
    const blocked=(n,key)=>call(s=>document.querySelector(s).disabled,action(n,key));
    assert.ok(await blocked(2,'earlier'));
    assert.ok(await blocked(3,'later'));
    await call(s=>document.querySelector(s).focus(),action(2,'duplicate'));
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
      type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
    assert.equal((await stageState()).count,3);
    assert.ok(await call(s=>document.activeElement===document.querySelector(s),row(3)+' select'));
    assert.equal(await selectedStage(),'pair-md03.inp');
    await change(row(3)+' input',8);
    await change(row(3)+' label:nth-child(3) input',525);
    assert.match((await stageState()).timing,/30–34 fs/);
    assert.match((await stageState()).content,/TEMPERATURE \[K\] 525/);
    await act(3,'earlier');
    assert.equal(await selectedStage(),'pair-md02.inp');
    assert.match((await stageState()).timing,/10–14 fs/);
    assert.match((await stageState()).content,/RESTART_FILE_NAME pair-md01\.restart/);
    await act(2,'later');await act(3,'later');
    assert.equal(await selectedStage(),'pair-md04.inp');
    assert.match((await stageState()).timing,/40–44 fs/);
    assert.match((await stageState()).status,/pair-md03\.restart.*STEP_START_VAL 20/);
    assert.match((await stageState()).content,/RESTART_FILE_NAME pair-md03\.restart/);
    assert.ok(await blocked(4,'later'));
    await act(4,'remove');
    assert.equal(await selectedStage(),'pair-md03.inp');
    await change(row(2)+' input','');
    await act(2,'duplicate');
    assert.equal(await call(s=>document.querySelector(s).value,row(3)+' input'),'');
    assert.ok((await stageState()).disabled);
    assert.equal(await call(()=>document.querySelector('.cp2k-stage-period').textContent),'');
    await act(3,'remove');
    await change(row(2)+' input',40);
    assert.equal(await preview(),active);
    for(let n=4;n<=8;n++)await act(n-1,'duplicate');
    assert.ok(await call(()=>document.querySelector('[data-add-stage]').disabled));
    assert.ok(await blocked(2,'duplicate'));assert.ok(await blocked(8,'duplicate'));
    assert.equal(await selectedStage(),'pair-md08.inp');
    assert.equal((await stageState()).count,7);
    for(let n=8;n>=4;n--)await act(n,'remove');
    assert.equal((await stageState()).count,2);
    assert.equal(await blocked(2,'duplicate'),false);
    for (const [width,height] of [[320,640],[390,640],[960,700],[1360,900]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      for (const mode of ['dark','light']) for (const lang of ['zh','en']) {
        const info=await call(async(selector,mode,lang)=>{
          document.documentElement.dataset.theme=mode;
          window.rdtLocale.setLanguage(lang);
          await new Promise(requestAnimationFrame);
          const p=document.querySelector(selector);
          p.scrollIntoView({block:'start'});
          const nodes=[p,p.parentElement,...p.querySelectorAll('.cp2k-builder-grid,.cp2k-stage-actions,.cp2k-stage-actions button,[role=status],pre')];
          return {overflow:nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className),
            text:p.innerText,velocity:document.querySelector('[data-cp2k-initial]').innerText,
            single:document.querySelector('.cp2k-builder-raw h3').textContent,
            policy:document.querySelector('[data-parameter-policy=cp2k] > summary').textContent};
        },panel,mode,lang);
        assert.deepEqual(info.overflow,[],[width,height,mode,lang].join('/'));
        assert.match(info.text,/40 fs.*NVT 300 K.*NVT 450 K.*NVE/);
        assert.equal(info.single,lang==='zh'?'单段输入预览':'Single-run input preview');
        assert.match(info.policy,lang==='zh'?/参数来源.*所列文本/:/Parameter sources.*Listed text/);
        assert.match(info.velocity,lang==='zh' ? /最大速率/ : /Max speed/);
        if (lang==='en') assert.doesNotMatch(info.text,/\p{Script=Han}/u);
        assert.equal(await preview(),active);
        if (width===1360 && mode==='light' && lang==='zh' || width===390 && mode==='dark' && lang==='en')
          await shot(width+'-'+lang);
      }
    }
    await call(s=>document.querySelector(s).click(),row(2)+' .cp2k-stage-period');
    assert.equal(await selectedStage(),'pair-md02.inp');
    assert.ok(await call(s=>document.activeElement===document.querySelector(s),panel+' > label select'));
    assert.match((await stageState()).timing,/10–30 fs/);
    await call(()=>document.querySelector('[data-md-stage-back]').click());
    assert.ok(await call(s=>document.activeElement===document.querySelector(s),row(2)+' select'));
    await change(panel+' > label select','pair-md01.inp');
    assert.ok(await call(()=>document.querySelector('[data-md-stage-back]').hidden));
    await change(panel+' > label select','pair-md03.inp');
    const last=await stageState();
    if (process.env.RDT_MD_STAGE_SHOTS) {
      await call(s=>document.querySelector(s).click(),row(3)+' .cp2k-stage-period');
      await shot('preview');
    }
    assert.match(last.timing,/30–40 fs.*0–20.*10 fs/);
    assert.match(last.total,/80 steps · 40 fs/);
    assert.match(last.status,/pair-md02\.restart.*STEP_START_VAL 40/);
    assert.match(last.content,/ENSEMBLE NVE/);
    assert.doesNotMatch(last.content,/&THERMOSTAT|&VELOCITY\b/);
    const archive=await call(async()=>{
      document.querySelector('[data-export-stages]').click();
      await new Promise(requestAnimationFrame);
      return fixture.cp2kMd;
    });
    assert.equal(archive.name,'pair-md-stages.zip');
    assert.deepEqual(archive.files.map(f=>f.name),['pair-md01.inp','pair-md02.inp','pair-md03.inp','stages.json','README.txt']);
    assert.match(archive.files[0].text,/&VELOCITY\b/);
    assert.match(archive.files[1].text,/TEMPERATURE \[K\] 450/);
    assert.equal(archive.files[2].text,last.content);
    await cdp.eval('window.rdtLocale.setLanguage("zh")');
    assert.equal((await exportOne('导出 .inp')).text,active);
    await tab('项目导出');
    assert.deepEqual(await exportOne('导出完整项目 ZIP'),project);
    await tab('计算参数');
    assert.equal((await stageState()).content,last.content);
    assert.equal(await change(velocity,'default'),ordinary);
    await call(()=>document.querySelector('[data-md-stage-row]:last-child [data-md-stage-action=remove]').click());
    assert.equal((await stageState()).count,1);
    const togglePlan=()=>call(async selector=>{
      const p=document.querySelector(selector);
      const toggled=new Promise(resolve=>p.addEventListener('toggle',resolve,{once:true}));
      p.querySelector('summary').click();await toggled;
    },panel);
    const field=key=>'[data-cp2k-field='+key+']';
    const bath='[data-input-group=bath]';
    const visible=s=>call(s=>!!document.querySelector(s).getClientRects().length,s);
    const readStages=()=>call(async()=>{
      const {batchArchive,readStoredArchive}=await import('/structure/batch.mjs');
      const button=document.querySelector('[data-export-stages]');
      if (!button.getClientRects().length || button.disabled) throw Error('Cannot save plan');
      fixture.cp2kMd=null;
      button.click();
      await new Promise(requestAnimationFrame);
      const zip=batchArchive(fixture.cp2kMd.files);
      const files=readStoredArchive(new Uint8Array(await zip.arrayBuffer()));
      return Object.fromEntries([...files].map(([name,bytes])=>[name,new TextDecoder().decode(bytes)]));
    });
    await call(s=>document.querySelector(s+' summary').click(),bath);
    await change(field('thermostatTime'),0);
    await change(field('thermostatType'),'NOSE');
    await change(field('noseMts'),3);
    await change(field('noseTime'),123);
    const standalone=await change(field('ensemble'),'NVE');
    assert.doesNotMatch(standalone,/&THERMOSTAT|NOSE/);
    assert.match(await call(s=>document.querySelector(s+' summary').textContent,bath),/后续 NVT/);
    assert.ok(await visible(field('noseMts')));
    const mixed=await readStages();
    assert.doesNotMatch(mixed['pair-md01.inp'],/&THERMOSTAT|NOSE/);
    assert.match(mixed['pair-md02.inp'],/TYPE NOSE\s+&NOSE\s+LENGTH \d+\s+MTS 3\s+TIMECON \[fs\] 123/);
    assert.equal(JSON.parse(mixed['stages.json']).stages[1].thermostat,'NOSE');
    assert.equal(await change(field('noseMts'),0),standalone);
    const broken=await stageState();
    assert.ok(broken.disabled);assert.equal(broken.content,'');assert.match(broken.status,/MTS/);
    assert.ok(await visible(field('noseMts')+'[aria-invalid=true]'));
    assert.equal((await exportOne('导出 .inp')).text,standalone);
    await change(row(2)+' select','NVE');
    assert.equal(await visible(bath),false);
    assert.equal(await call(s=>document.querySelector(s).hasAttribute('aria-invalid'),field('noseMts')),false);
    assert.doesNotMatch((await readStages())['pair-md02.inp'],/&THERMOSTAT|NOSE/);
    await call(()=>document.querySelector('[data-add-stage]').click());
    assert.ok(await visible(field('noseMts')));assert.ok((await stageState()).disabled);
    await call(s=>document.querySelector(s).click(),action(3,'remove'));
    assert.equal(await visible(bath),false);assert.equal((await stageState()).disabled,false);
    await change(row(2)+' select','NVT');
    await change(field('noseMts'),3);
    assert.deepEqual(await readStages(),mixed);
    await change(field('thermostatType'),'CSVR');
    assert.ok(await visible(field('thermostatTime')));assert.ok((await stageState()).disabled);
    await change(field('thermostatTime'),42);
    assert.match((await readStages())['pair-md02.inp'],/TYPE CSVR\s+&CSVR\s+TIMECON \[fs\] 42/);
    await togglePlan();assert.equal(await visible(bath),false);
    await togglePlan();assert.ok(await visible(field('thermostatTime')));
    await change(field('thermostatType'),'NOSE');
    assert.deepEqual(await readStages(),mixed);
    await togglePlan();
    assert.equal(await cdp.eval('document.querySelector(".cp2k-builder-raw h3").textContent'),'输入预览');
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await call(theme=>{
      if (theme) document.documentElement.dataset.theme=theme;
      else delete document.documentElement.dataset.theme;
      window.rdtLocale.setLanguage('zh');
      delete fixture.cp2kMd;
    },theme);
    await close();
  }
  console.log('PASS: CP2K frame velocity, missing POTIM, restart conflict, stage inputs and independent archive (16 layouts, in-memory save).');
}
