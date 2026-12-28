'use strict';
// The driver uses a temporary browser profile. Persist synthetic jobs through
// the real journal, then open a distinct queue to simulate a fresh session.
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,show,push,fit,upload,library,set,prop}=require('./potential-live-driver.cjs')(driver);
  await wait('home','!!document.querySelector("#homePotential")');
  const saved=await call(async()=>{
    const {createQueue,jobStore}=await import('/structure/potential-queue.mjs');
    const {checkFrame}=await import('/structure/potential-check.mjs');
    const store=jobStore(),source=createQueue({store,executor:async()=>{throw Error('fixture-private-location');}});
    const add=()=>source.enqueue({frame:checkFrame('nep89'),settings:{mode:'single',model:'nep89'},keep:true});
    const one=add();source.cancel(one);await one.writing;
    const failed=new Promise(resolve=>source.subscribe(j=>{if(j?.state==='failed')resolve();}));
    add();await failed;
    const cancelled=(await store.list()).find(x=>x.state==='cancelled');
    const {id,...body}=await store.read(cancelled.id);
    for(const state of ['queued','running'])await store.put({...cancelled,id:crypto.randomUUID(),state},body);
    return (await store.list()).map(x=>x.state).sort();
  });
  assert.deepEqual(saved,['cancelled','failed','queued','running']);
  for(const [lang,width,height,label] of [['zh-CN',1280,810,'41-queue-zh'],['en',390,680,'41-queue-en']]){
    await call(l=>window.rdtLocale.setLanguage(l),lang);
    await size(width,height);
    const command=lang==='en'?'ML potential queue':'通用势任务队列';
    const key=async(key,code,modifiers=0)=>{
      for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:code});
    };
    await call(()=>document.activeElement.blur());await key('k',75,2);
    await show('.rdt-quick[open] input');await cdp.send('Input.insertText',{text:command});
    await wait('queue command','document.querySelector("#quickOptions [aria-selected=true] strong")?.textContent==='+JSON.stringify(command));
    await key('Enter',13);await show(selector('pw-jobs')+'[aria-current=page]');
    await wait('four local entries','document.querySelectorAll(".pw-workbench[open] .pw-job").length===4');
    const rows=await call(()=>[...document.querySelectorAll('dialog.pw-workbench[open] .pw-job')].map(x=>({
      state:x.dataset.rs,label:x.querySelector('.pw-chip').textContent,text:x.innerText,
      restart:!!x.querySelector('[data-rs=resumeJob]:enabled')
    })));
    assert.deepEqual(rows.map(x=>x.state).sort(),['job-cancelled','job-failed','job-interrupted','job-interrupted']);
    assert.ok(rows.every(x=>x.restart&&!/fixture-private-location|undefined/.test(x.text)));
    assert.deepEqual(rows.map(x=>x.label).sort(),(lang==='en'?['Cancelled','Failed','Interrupted','Interrupted']:['已取消','失败','已中断','已中断']).sort());
    const colors=await call(()=>new Set([...document.querySelectorAll('.pw-job .pw-chip')].map(x=>getComputedStyle(x).color)).size);
    assert.equal(colors,3);
    await fit(label);
    await set('jobStatus','done');assert.equal(await call(()=>document.querySelectorAll('.pw-job').length),0);
    await set('jobStatus','retry');await set('jobSearch',lang==='en'?'单点 nep89':'Single SiC');
    assert.match(await prop('jobCount','textContent'),/4 \/ 4/);
    await call(s=>document.querySelector(s).focus(),selector('jobSearch'));
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.equal(await prop('jobSearch'),'');assert.equal(await prop('jobStatus'),'all');
    await push('close');
  }
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await size(1280,810);
  await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
  await push('library');await show(library('import-nep89'));
  await upload('nep89',require('node:path').resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await click(library('use-nep89'));
  await wait('installed','document.querySelector("[data-rs=calculate]")?.disabled===false');
  await set('task','md');await set('steps','4');await push('calculate');await show(selector('resultSeek'));
  assert.equal(await prop('resultSeek','max'),'4');
  await push('pw-home');await set('task','single');
  // Hold just the history read until the new single-point worker has finished.
  // An explicit click on the older MD result has priority over auto-open.
  const before=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const old=q.packet,read=Promise.withResolvers(),finished=Promise.withResolvers();
    let requested;
    q.packet=async j=>{requested=j.mode;await read.promise;return old(j);};
    const stop=q.subscribe(j=>{if(j?.mode==='single'&&['failed','done'].includes(j.state))finished.resolve(j.state);});
    try{
      document.querySelector('[data-rs=calculate]').click();
      document.querySelector('[data-rs=job-done] [data-rs=viewJob]').click();
      const state=await finished.promise;
      return [state,requested,document.querySelector('.pw-nav [aria-current=page]').dataset.rs];
    }finally{q.packet=old;stop();read.resolve();}
  });
  assert.deepEqual(before,['done','nve','pw-jobs']);
  await show(selector('resultSeek'));
  assert.equal(await prop('resultSeek','max'),'4');
  await push('pw-jobs');
  // A subsequent navigation supersedes even an explicit read. It must
  // leave the previous successful result intact and not change the draft.
  await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const packet=q.packet,gate=Promise.withResolvers();
    q.packet=async j=>{await gate.promise;return packet(j);};
    try{
      const view=document.querySelector('[data-rs=job-done] [data-rs=viewJob]');
      view.click();document.querySelector('[data-rs=pw-home]').click();
      gate.resolve();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    }finally{q.packet=packet;}
  });
  assert.equal(await prop('task'),'single');
  assert.equal(await prop('pw-home','ariaCurrent'),'page');
  await push('pw-results');
  assert.equal(await prop('resultSeek','max'),'4');
  // Editing a short run digit-by-digit must not permanently change the bath.
  await push('pw-home');await set('task','md');await set('ensemble','npt');
  await push('runControls');
  const readFields=async(...keys)=>Promise.all(keys.map(k=>prop(k)));
  await set('steps',1);await set('steps',12);await set('steps',125);
  const automatic=await prop('barostatInterval');
  await set('temperature',420);await set('pressureGPa',3.5);await set('dt',0.75);
  await set('barostatInterval',8);await set('steps',2);
  const shortened=await Promise.all([prop('barostatInterval'),prop('calculate','disabled')]);
  await set('steps',125);await push('runControls');await set('task','relax');
  const freshRelax=await prop('steps');
  await set('steps',2);await set('cellMode','volume');await set('pressureGPa',7);
  await set('task','anneal');await set('steps',2);await set('holdSteps',30);
  await set('coolSteps',37);await set('endTemperature',325);
  await set('task','quench');
  const quench=await readFields('coolSteps','endTemperature','holdSteps');
  await set('task','anneal');
  const anneal=await readFields('coolSteps','endTemperature','holdSteps');
  await set('task','md');
  await push('pw-results');assert.equal(await prop('resultSeek','max'),'4');
  await push('pw-home');
  const md=await readFields('ensemble','steps','temperature','pressureGPa','dt','barostatInterval','model');
  assert.deepEqual({automatic,shortened,freshRelax,quench,anneal,md},{
    automatic:'5',shortened:['8',true],freshRelax:'25',quench:['5','300','25'],anneal:['37','325','30'],
    md:['npt','125','420','3.5','0.75','8','nep89']
  });
  assert.equal(await prop('calculate','disabled'),false);
  assert.match(await prop('runControls','textContent'),/每 8 步/);
  await fit('41-queue-retry');
  await set('task','single');await push('library');await show(library('import-mattersim'));
  await upload('mattersim',require('node:path').resolve(__dirname,'fixtures/potentials/mattersim-weights.mjs'));
  await click(library('close'));
  // Use a second queue for a real two-model run so that the panel can only
  // see these jobs through IndexedDB, never through a cached result packet.
  const group=await call(async()=>{
    const {createQueue,jobStore,potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const store=jobStore(),source=createQueue({store});
    const sample=q.jobs.find(j=>j.mode==='single'&&j.state==='done').packet;
    const pair=source.enqueueGroup({frame:sample.initial,keep:true,
      settings:['nep89','mattersim'].map(model=>({...sample.settings,model}))});
    await new Promise(resolve=>source.subscribe(()=>{
      if(pair.every(j=>['done','failed'].includes(j.state)))resolve();
    }));
    if(pair.some(j=>j.state!=='done'))throw Error(pair.map(j=>j.error?.message).join(' '));
    const metadata=(await store.list()).find(x=>x.id===pair[0].id);
    await store.put(metadata,{}); // Simulate a partial loss of this test record only.
    await q.restore();
    return q.jobs.filter(j=>j.group).map(j=>[j.state,!!j.packet]);
  });
  assert.deepEqual(group,[['done',false],['done',false]]);
  await push('pw-jobs');
  await set('jobStatus','done');await set('jobSearch','MD NVE');
  assert.equal(await call(()=>document.querySelectorAll('.pw-job').length),1);
  assert.match(await call(()=>document.querySelector('.pw-job').innerText),/NVE/);
  await set('jobSearch','matterSiM');
  assert.match(await prop('jobCount','textContent'),/1 \/ 8.*同组另 1 项/);
  assert.equal(await call(()=>document.querySelectorAll('.pw-job').length),2);
  assert.match(await call(()=>document.querySelector('.pw-job[data-related]').innerText),/NEP89/);
  await call(s=>document.querySelector(s).focus(),selector('jobSearch'));
  for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  assert.match(await call(()=>document.activeElement.innerText),/MatterSim/);
  assert.equal(await call(()=>document.activeElement.classList.contains('pw-job')),true);
  await fit('41-queue-filter');
  await size(390,680);
  await call(()=>{document.documentElement.dataset.theme='dark';});
  await fit('41-queue-dark');
  await call(()=>{document.documentElement.dataset.theme='light';});
  await size(1280,810);
  const focused=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    document.querySelector('[data-rs=viewComparison]').focus();await q.restore();
    return document.activeElement.dataset.rs;
  });
  assert.equal(focused,'viewComparison');
  await push('viewComparison');await show(selector('groupResults'));
  assert.match(await prop('groupResults','textContent'),/1 \/ 2/);
  assert.match(await prop('groupResults','textContent'),/本机结果缺失/);
  assert.equal(await prop('comparisonMetric'),'lastMaxForce');
  await show(selector('locateMember-0'));await show(selector('viewMember-1'));
  await fit('41-queue-recovery');
  // Add newer jobs while a comparison is open. Its old group is now past the first page.
  await call(async()=>{
    const {jobStore,potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const store=jobStore(),cancelled=(await store.list()).find(x=>!x.group&&x.state==='cancelled');
    const {id,...body}=await store.read(cancelled.id);
    const now=Date.now();
    for(let i=0;i<48;i++){
      await store.put({...cancelled,id:crypto.randomUUID(),created:new Date(now+i).toISOString()},body);
    }
    await q.restore();
  });
  await push('locateMember-0');
  assert.equal(await call(()=>document.activeElement.dataset.rs),'viewJob');
  assert.equal(await prop('jobSearch'),'');assert.equal(await prop('jobStatus'),'all');
  assert.match(await prop('workbenchNote','textContent'),/导出的结果包/);
  await call(()=>{document.querySelector('[data-rs=workbenchNote]').textContent='';document.activeElement.click();});
  await wait('missing body hint','document.querySelector("[data-rs=workbenchNote]")?.textContent.includes("结果包")');
  await push('viewComparison');await show(selector('viewMember-1'));await push('viewMember-1');
  await show(selector('saveResult'));
  assert.match(await call(()=>document.querySelector('.pw-results').innerText),/MatterSim/i);
  await push('pw-jobs');await set('jobSearch','MatterSim');await push('resetJobSearch');
  assert.equal(await call(()=>document.querySelectorAll('.pw-job').length),40);
  assert.match(await prop('moreJobs','textContent'),/40 \/ 56/);
  await push('moreJobs');
  assert.equal(await call(()=>document.querySelectorAll('.pw-job').length),56);
  assert.equal(await call(()=>[...document.querySelectorAll('.pw-job')].indexOf(document.activeElement)),40);
  assert.equal(await prop('moreJobs','hidden'),true);
  const fault=await call(async()=>{
    const {jobStore,potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const store=jobStore(),cancelled=(await store.list()).find(x=>!x.group&&x.state==='cancelled');
    const {id,...body}=await store.read(cancelled.id);
    await store.put({...cancelled,id:crypto.randomUUID(),created:new Date(Date.now()+500).toISOString(),sites:123},body);
    await q.restore();
    return q.jobs.length;
  });
  await set('jobSearch','SiC');await set('jobStatus','retry');
  await push('resumeJob');
  await wait('mismatched input hint','document.querySelector("[data-rs=workbenchNote]")?.textContent.includes("摘要与记录不符")');
  assert.equal(await call(async()=>(await import('/structure/potential-queue.mjs')).potentialQueue.jobs.length),fault);
  await push('close');
  console.log('PASS: two real models, missing primary body, no force reference, verified sibling still opens.');
  console.log('PASS: a selected earlier MD result wins over completion of the new single-point worker.');
  console.log('PASS: Edge IndexedDB preserves cancelled/failed and distinguishes unfinished tasks, zh/en, 390/1280 px.');
};
