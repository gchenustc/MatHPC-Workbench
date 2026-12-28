'use strict';
// RDT_POTENTIAL_MD_STUDY_ONLY=1. Build synthetic NEP89 archives in memory
// and load them through the same workbench file input as a saved job.
module.exports=async driver=>{
  const {cdp,wait,assert,click,screenshot}=driver;
  const {call,size,selector,show,push,prop,set,fit}=require('./potential-live-driver.cjs')(driver);
  const {readTask}=await import('../web/structure/potential-tasks.mjs');
  const {methodSettings}=await import('../web/structure/potential-research.mjs');
  const {runPotentialTask}=await import('../web/structure/potential-engine.mjs');
  const {resultFromRun,resultArchive}=await import('../web/structure/potential-results.mjs');
  const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
    atoms:[{position:[0,0,0],element:'Si'},{position:[1.35,1.35,1.35],element:'Si'}]};
  const archive=async(values,modify)=>{
    const opt={model:'nep89',dt:.25,seed:21,temperature:300,steps:8,...values};
    const s=['seedReplicas','ensembleRun'].includes(opt.task)?methodSettings(frame,opt):readTask(opt,frame);
    const p=resultFromRun(await runPotentialTask(frame,s),frame);
    modify?.(p);
    const bytes=Buffer.from(await (await resultArchive(p)).arrayBuffer()).toString('base64');
    return {p,bytes};
  };
  const load=async({bytes})=>{
    await call((selector,bytes)=>{
      const d=new DataTransfer(),f=document.querySelector(selector);
      d.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'sampling.mhresult'));
      f.files=d.files;f.dispatchEvent(new Event('change'));
    },selector('openResultFile'),bytes);
    await show(selector('saveResult'));
  };
  const panel='dialog.ne-study[open]';
  const ready=()=>wait('diagnostics ready','!!document.querySelector("dialog.ne-study[open] [data-rs=md-summary] strong") && !document.querySelector("[data-rs=md-run]").disabled');
  const close=async()=>{
    await click(panel+' [data-rs=close]');
    await wait('close diagnostics','!document.querySelector("dialog.ne-study[open]")');
  };
  async function open(language,theme,width,height,job){
    await size(width,height);
    await call((language,theme)=>{window.rdtLocale.setLanguage(language);document.documentElement.dataset.theme=theme;},language,theme);
    await click('#homePotential');await show(selector('pw-results'));await push('pw-results');await show(selector('readResult'));
    await load(job);await fit('');
  }
  const capture=async()=>{
    const i=await cdp.eval('fixture.saves.length');
    await push('md-dat');await wait('saved MD diagnostics','fixture.saves.length>'+i);
    return call(()=>fixture.saves.at(-1));
  };
  const rows=text=>text.trim().split('\n').filter(line=>!line.startsWith('#')).map(line=>line.split('\t').map(Number));
  const check=async(label='')=>{
    await fit('');
    const overflow=await call(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('.ne-study,.ne-study :is(.rs-main,.rs-head,.ne-study-settings,.ne-study-form,.ne-sheet,.rs-row)')]
        .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
    });
    assert.deepEqual(overflow,[],label);
    if(label)await screenshot(label);
  };
  const anneal=await archive({task:'anneal',peakTemperature:900,endTemperature:100,holdSteps:40,coolSteps:3});
  const replica=await archive({task:'seedReplicas',ensemble:'nvt',seedList:[3,41],steps:30,equilibration:8,saveEvery:4});
  const legacy=await archive({task:'seedReplicas',ensemble:'nvt',seedList:[3,41]},p=>{
    p.settings.initialK=0;
    for(const part of p.segments)for(const a of p.rows[part.start].frame.atoms)a.velocity=[0,0,0];
  });
  const single=await archive({task:'single'});
  const loaded=await archive({task:'load',initialK:0,steps:8,startPressure:0,endPressure:10,barostatInterval:2});
  const pressureTask={task:'ensembleRun',ensemble:'npt',pressureGPa:1,steps:24,equilibration:4,saveEvery:2};
  const pressure=await archive(pressureTask);
  const corrupt=await archive(pressureTask,p=>{
    const rows=p.tables.ensemble_cell.rows;
    rows[2][0]=rows[1][0];
  });
  await wait('ready for local results','!!document.querySelector("#homePotential")');
  for(const lang of ['zh-CN','en']){
    const zh=lang==='zh-CN';
    await open(lang,zh?'light':'dark',zh?1360:390,zh?860:710,loaded);
    assert.equal(await prop('velocityStartInfo','textContent'),zh?'初速 · 静止':'Velocities · at rest');
    const targetLabel=await call(()=>document.querySelector('[data-rs=resultCurve] option[value="displacement.5"]').textContent);
    assert.match(targetLabel,zh?/目标压力/:/Target pressure/);
    for(const key of ['barostat_trials.4','barostat_trials.5','displacement.5','stages.6']){
      await set('resultCurve',key);await push('mdPotential');await ready();
      assert.equal(await prop('md-channel'),'instantPressure');
      assert.equal(await prop('md-last'),'8');
      if(key.startsWith('barostat')){
        assert.match(await prop('md-notice','innerText'),zh?/含未试探步/:/including steps without a volume trial/);
        const samples=rows((await capture()).text);
        assert.equal(samples.length,8);
        for(const [i,row] of samples.entries())assert.ok(Math.abs(row[2]-loaded.p.rows[i+1].instantPressure)<1e-8);
      }
      await check();await close();
    }
    await call(s=>{document.querySelector(s).closest('details').open=true;},selector('dataKey'));
    await set('dataKey','displacement');await push('saveDat');
    await wait('target-pressure DAT','fixture.saves.at(-1)?.text.includes("target_GPa")');
    const lines=await call(()=>fixture.saves.at(-1).text.trim().split('\n'));
    assert.equal(lines[0],'# frame\ttime_fs\tMSD_A2\tstage\tbath_K\ttarget_GPa');
    assert.equal(lines.at(-1).split('\t').at(-1),'10');
    await push('close');
  }
  await open('zh-CN','light',1360,860,anneal);
  await set('resultCurve','targetTemperature');await set('resultSeek',4);await push('mdPotential');await ready();
  assert.equal(await prop('md-channel'),'temperature');
  assert.equal(await prop('md-section'),'0');
  assert.match(await prop('md-notice','innerText'),/变温或变压/);
  assert.equal(await call(()=>document.querySelector('[data-rs=md-view] option[value=acf]').disabled),true);
  assert.ok((await capture()).text.includes('recommendation=driven'));
  await set('md-first','2');await set('md-block','2');
  assert.equal(await prop('md-dat','disabled'),true);
  await set('md-section','1');await ready();
  assert.equal(await prop('md-first'),'1');assert.equal(await prop('md-last'),'40');assert.equal(await prop('md-block'),'');
  assert.match(await prop('md-range','innerText'),/帧 10.*步 9.*帧 49.*步 48/);
  assert.doesNotMatch(await prop('md-notice','innerText'),/变温或变压|undefined/);
  await check('47-anneal-zh');
  await set('md-channel','instantPressure');await ready();
  await set('md-first',3);await set('md-last',20);await push('md-run');await ready();
  const before=await call(()=>{
    window.fixture.nativeSave=window.rdtNative.saveStructure;
    window.rdtNative.saveStructure=async()=>({cancelled:true});
    return window.fixture.saves.length;
  });
  await push('md-dat');await wait('cancelled save','document.querySelector("[data-rs=md-status]").textContent.includes("已取消保存")');
  assert.equal(await call(()=>{
    window.rdtNative.saveStructure=window.fixture.nativeSave;delete window.fixture.nativeSave;
    return window.fixture.saves.length;
  }),before);
  assert.equal(await prop('md-dat','disabled'),false);
  const report=await capture();
  assert.match(report.name,/md-raw-run1-stage2-instantPressure\.dat$/);
  assert.match(report.text,/instantPressure|瞬时压力 \(GPa\)/);
  const data=rows(report.text);assert.equal(data.length,18);
  for(const [k,row] of data.entries()){
    const r=anneal.p.rows[11+k];
    assert.deepEqual(row.slice(-3),[r.index+1,r.step,r.index]);assert.equal(row[1],r.timeFs);
    assert.ok(Math.abs(row[2]-r.instantPressure)<1e-9);
  }
  await push('md-plot');await show('.rs-studio[open] img');await click('.rs-studio[open] [data-rs=close]');
  await ready();await push('md-locate');await wait('return to archive frame 11','document.querySelector("[data-rs=resultSeek]")?.value==="11"');
  assert.match(await prop('frameLabel','innerText'),/帧 12 \/ 52/);
  await push('mdPotential');await ready();assert.equal(await prop('md-section'),'1');await close();
  await set('resultCurve','displacement.2');await push('mdPotential');await ready();
  assert.equal(await prop('md-channel'),'displacement.MSD_A2');
  assert.equal(await prop('md-section'),'1');
  assert.match(await prop('md-notice','innerText'),/初始帧算起/);
  assert.doesNotMatch(await prop('md-notice','innerText'),/累计热量/);
  assert.equal(await call(()=>document.querySelector('[data-rs=md-view] option[value=acf]').disabled),true);
  const msd=await capture();assert.match(msd.text,/recommendation=cumulative/);
  const kept=rows(msd.text);assert.equal(kept.length,40);
  for(const [i,r] of kept.entries()){
    assert.equal(r.at(-1),i+9);assert.ok(Math.abs(r[2]-anneal.p.tables.displacement.rows[i+9][2])<1e-9);
  }
  await close();await push('close');
  await open('zh-CN','light',960,710,legacy);
  await set('resultSegment','1');
  assert.match(await prop('replicaOverview','innerText'),/未独立抽取初速/);
  assert.equal(await prop('velocityStartInfo','textContent'),'初速 · 静止');
  assert.doesNotMatch(await call(()=>document.querySelector('.pw-notices').innerText),/独立起跑/);
  await push('close');
  await open('en','dark',390,710,replica);
  await set('resultSegment','1');
  assert.equal(await prop('velocityStartInfo','textContent'),'Velocities · thermal');
  const velocities='dialog.pw-velocity-start[open] ';
  await push('velocityStartInfo');await show(velocities+'[data-rs=velocityComponents]');
  const components=await call(s=>[...document.querySelectorAll(s+'tbody td:last-child')].slice(0,3).map(x=>+x.title),velocities);
  assert.deepEqual(components,replica.p.rows[replica.p.segments[1].start].frame.atoms[0].velocity);
  await click(velocities+'[data-rs=closeVelocities]');await push('mdPotential');await ready();
  assert.match(await call(()=>document.querySelector('.ne-study .rs-heading').innerText),/Run 2 · Seed 41 · Production/);
  assert.match(await prop('md-notice','innerText'),/Irregular sample spacing/);
  await check('47-replica-en');
  await size(320,620);await check();await size(900,690);await check();
  await set('md-section','0');
  await wait('only two warm-up records','document.querySelector("[data-rs=md-status]")?.innerText.includes("three valid values")');
  assert.equal(await prop('md-dat','disabled'),true);assert.equal(await prop('md-plot','disabled'),true);
  assert.equal(await prop('md-summary','hidden'),true);
  await set('md-section','1');await ready();
  const rep=await capture();assert.match(rep.text,/segment=1 seed=41 stage=2/);
  assert.deepEqual(rows(rep.text).map(x=>x.at(-1)),replica.p.rows.filter(r=>r.segment===1&&r.stage===2).map(r=>r.index));
  await close();await push('close');
  await open('zh-CN','light',960,730,pressure);
  const metric=label=>call(label=>[...document.querySelector('[data-rs=resultCurve]').options].find(o=>o.textContent===label)?.value,label);
  const ext=await metric('外加压力 xx (GPa)');assert.ok(ext);
  await set('resultCurve',ext);await push('mdPotential');await ready();
  assert.equal(await prop('md-channel'),'ensemble_cell.P_xx_GPa');
  assert.match(await prop('md-notice','innerText'),/压缩为正/);
  assert.match(await prop('md-notice','innerText'),/逐帧实测/);
  const categories=await call(()=>[...document.querySelectorAll('[data-rs=md-channel] optgroup')].map(g=>g.label));
  for(const group of ['常用','晶胞','应变','应力张量','压力张量'])assert.ok(categories.includes(group),group);
  assert.equal(await call(()=>document.querySelector('[data-rs=md-channel] option[value*="external_P_"]')===null),true);
  const press=await capture();assert.match(press.text,/table=ensemble_cell column=P_xx_GPa sign=compression_positive/);
  const t=pressure.p.tables.ensemble_cell,xx=t.columns.indexOf('P_xx_GPa');
  const records=rows(press.text);assert.equal(records.length,10);
  for(const r of records)assert.ok(Math.abs(r[2]-t.rows[r.at(-1)][xx])<1e-9);
  await check('48-pressure-zh');
  await set('md-channel','stress0');await ready();assert.match(await prop('md-notice','innerText'),/拉伸为正/);
  await close();await push('close');
  await open('en','dark',390,680,pressure);
  await set('resultCurve','stress0');await push('mdPotential');await ready();
  assert.equal(await prop('md-channel'),'stress0');assert.match(await prop('md-notice','innerText'),/Tension is positive/);
  await check('48-stress-en');await size(320,600);await check();
  await set('md-channel','ensemble_trace.heat_to_atoms_eV');await ready();
  assert.match(await prop('md-notice','innerText'),/Cumulative heat/);
  assert.equal(await call(()=>document.querySelector('[data-rs=md-view] option[value=acf]').disabled),true);
  assert.match((await capture()).text,/recommendation=cumulative/);
  await set('md-channel','ensemble_cell.alpha_deg');await ready();
  assert.match((await capture()).text,/Cell angle α \(°\)/);await close();await push('close');
  await open('en','dark',960,730,corrupt);
  await set('resultCurve',await metric('Cell length a (Å)'));
  assert.equal(await prop('plotStudio','disabled'),true);assert.match(await prop('resultMessage','innerText'),/duplicate frame IDs/);
  await push('mdPotential');assert.equal(await call(()=>!!document.querySelector('dialog.ne-study[open]')),false);
  assert.match(await prop('resultMessage','innerText'),/duplicate frame IDs/);
  await set('resultCurve','temperature');assert.equal(await prop('plotStudio','disabled'),false);
  assert.equal(await prop('resultMessage','hidden'),true);
  await push('mdPotential');await ready();assert.equal(await prop('md-channel'),'temperature');
  assert.match(await prop('md-notice','innerText'),/duplicate frame IDs/);
  await close();await push('close');
  await open('zh-CN','light',960,730,single);assert.equal(await prop('mdPotential','hidden'),true);
  await push('close');
  await require('./potential-window-live.cjs')(driver);
  console.log('PASS: NEP89 result archives, MD phase boundaries, seed isolation, pressure DAT, plot and frame links, short-range recovery, two languages and 320–1360px');
};
