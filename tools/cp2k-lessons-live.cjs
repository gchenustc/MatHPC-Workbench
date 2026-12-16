'use strict';
// RDT_CP2K_LESSONS_ONLY=1. Both CP2K editors, synthetic system, in-memory exports.
module.exports=async ({cdp,wait,nav,assert})=>{
  await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
  await nav('概览');
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const tab=name=>call(name=>{
    const button=[...document.querySelectorAll('dialog[open] [role=tab]')].find(node=>node.textContent===name);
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
    assert.match(roundTrip,/&VELOCITIES ON\s+FILENAME "?=vel.xyz"?\s+&EACH\s+MD 5/);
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
