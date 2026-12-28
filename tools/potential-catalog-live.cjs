'use strict';
// Real local import and worker verification. Only the fixture folder is accessed.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,exists,show,push,prop,set,fit,library,upload}=require('./potential-live-driver.cjs')(driver);
  const {sources}=await import('../web/structure/potential-sources.mjs');
  const data=process.env.RDT_MODEL_FIXTURES;
  assert.ok(data,'Set RDT_MODEL_FIXTURES to the approved model files');
  const ids=process.env.RDT_CATALOG_IDS?.split(',')??Object.keys(sources);
  const change=async(k,v)=>call((s,v)=>{
    const e=document.querySelector(s);e.value=v;
    for(const type of ['input','change'])e.dispatchEvent(new Event(type,{bubbles:true}));
  },library(k),v);
  const run=async()=>{
    const key=selector('saveResult');
    await call(s=>{const el=document.querySelector(s);if(el)el.dataset.was='1';},key);
    await wait('ready','!document.querySelector('+q(selector('calculate'))+').disabled',10000);
    await push('calculate');
    try{await wait('calculated',exists(key+':not([data-was])')+' || '+exists('.pw-workbench [data-rs=job-error]'),160000);
      assert.ok(await cdp.eval(exists(key+':not([data-was])')));
    }catch(e){throw Error(e.message+' '+await call(()=>document.querySelector('.pw-workbench .rs-main')?.innerText.slice(-700)));}
  };
  await wait('home','!!document.querySelector("#homePotential")');
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await size(1360,885);await click('#homePotential');await show(selector('demo-nep89'));
  await push('library');await show(library('import-nep89'));
  assert.equal(await call(()=>document.querySelectorAll('.pw-library[open] .pw-model').length),Object.keys(sources).length);
  await click('.pw-library .pw-how > summary');
  assert.match(await call(()=>document.querySelector('.pw-library .pw-how[open]').textContent),/训练/);
  await click('.pw-library .pw-how > summary');
  const hashes=new Set();
  for(const id of ids){
    if(hashes.has(sources[id].sha256)){
      await show(library('reuse-'+id));await click(library('reuse-'+id));
      await show(library('use-'+id),90000);
    }else await upload(id,path.resolve(data,sources[id].fixture));
    hashes.add(sources[id].sha256);
    await wait('installed '+id,'!document.querySelector('+q(library('use-'+id))+').disabled');
    console.log('Verified local worker',id,sources[id].version);
  }
  await change('modelFilter','installed');
  assert.equal(await call(()=>document.querySelectorAll('.pw-library[open] .pw-model').length),ids.length);
  await change('modelSearch','CHGNet');await show(library('details-chgnet'));
  assert.equal(await call(()=>document.querySelectorAll('.pw-library[open] .pw-model').length),1);
  await click(library('details-chgnet'));await show('.pw-info[open] .pw-readiness');
  const about=await call(()=>document.querySelector('.pw-info[open]').innerText);
  for(const label of ['温度与压力','优势','局限','依据','磁矩','计算就绪度'])assert.ok(about.includes(label),label);
  await fit('22-potential-model-details');
  await call(()=>document.querySelector('.pw-info[open]').close());
  await change('modelSearch','');await show(library('use-nep89'));
  await fit('23-potential-library');
  await click(library('use-nep89'));await push('demo-nep89');
  if(ids.includes('dpa32omat')&&ids.includes('dpa33omat')){
    const v=k=>'.pw-versions[open] [data-rs="'+k+'"]';
    await set('model','dpa32omat');
    await call(()=>{
      window.versionRequests=[];window.priorBridge=window.rdtNative;
      window.rdtNative={...window.rdtNative,potentialRequest:async msg=>{
        window.versionRequests.push(msg);
        if(msg.action!=='publications')throw Error('unexpected download');
        return window.versionRequests.length===1?{ok:false,error:'limited'}:
          {ok:true,kind:'dpa',entries:[{version:'DPA-3.3-1M',scope:'catalog'},{version:'DPA-9.0-1M',scope:'unverified'}]};
      }};
    });
    await push('library');await show(library('versions'));await click(library('versions'));
    await show(v('activate-dpa33omat'));await show(v('activate-dpa32omat'));
    assert.equal(await call(()=>window.versionRequests.length),0);
    await click(v('inspectVersions'));await show(v('versionStatus'));
    assert.match(await call(s=>document.querySelector(s)?.innerText,v('versionStatus')),/限制/);
    await click(v('inspectVersions'));await show(v('upstreamReport')+' .pw-version-tag');
    assert.equal(await call(s=>document.querySelector(s).querySelectorAll('button,a').length,v('upstreamReport')),0);
    assert.match(await call(s=>document.querySelector(s).innerText,v('upstreamReport')),/仅资料/);
    assert.deepEqual(await call(()=>window.versionRequests),Array(2).fill({id:'dpa32omat',action:'publications'}));
    assert.equal(await call(()=>document.querySelectorAll('.pw-versions .pw-version-row').length),2);
    await fit('59-potential-versions');
    await click(v('activate-dpa33omat'));
    await wait('DPA revision upgraded','document.querySelector('+q(selector('model'))+').value==="dpa33omat" && !document.querySelector(".pw-library[open]")',90000);
    await size(390,680);await push('library');await click(library('versions'));await show(v('activate-dpa32omat'));
    assert.match(await call(s=>document.querySelector(s).innerText,v('activate-dpa32omat')),/换回/);
    await fit('60-potential-rollback');await click(v('activate-dpa32omat'));
    await wait('DPA revision rollback','document.querySelector('+q(selector('model'))+').value==="dpa32omat" && !document.querySelector(".pw-library[open]")',90000);
    await call(()=>{window.rdtNative=window.priorBridge;delete window.priorBridge;delete window.versionRequests;});
    await size(1360,885);await set('model','nep89');
  }
  if(ids.includes('mattersim'))await require('./potential-group-live.cjs')(driver);
  await set('task','magnetic');assert.equal(await prop('model'),'chgnet');
  await run();await show(selector('pickedAtom'));
  assert.match(await prop('pickedAtom','textContent'),/\|m\| .*μB/);
  const key=async key=>call((s,key)=>document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true})),selector('potentialPlot'),key);
  await key('ArrowRight');await key('ArrowRight');
  assert.match(await prop('pickedAtom','textContent'),/#2/);
  await fit('24-potential-moments');
  await push('pw-home');await set('task','single');assert.equal(await prop('model'),'nep89');
  await push('compare');await set('secondModel','nep89');
  assert.ok(await prop('calculate','disabled'));assert.match(await prop('compatibleModels','textContent'),/对照势/);
  await push('compatibleModels');await show(library('use-chgnet'));
  assert.equal(await call(s=>!!document.querySelector(s),library('use-nep89')),false);
  await click(library('use-chgnet'));
  assert.equal(await prop('model'),'nep89');assert.equal(await prop('secondModel'),'chgnet');
  await run();await show(selector('forceCompare'));
  assert.match(await prop('forceCompare','textContent'),/RMS .*eV\/Å/);await fit('25-potential-compare');
  await push('pw-home');await push('compare');await push('clearStructure');await push('demo-orbmol');
  await set('model','orbmol');await set('task','molecular');await run();
  await show(selector('modePanel'));await click(selector('modePanel')+' > summary');
  await fit('26-potential-molecule');
  await push('pw-home');await push('library');await show(library('remove-chgnet'));
  await call(()=>{window.confirm=()=>true;});await click(library('remove-chgnet'));
  await wait('model removed','!document.querySelector('+q(library('remove-chgnet'))+') && '+exists(library('import-chgnet')+':enabled'));
  await upload('chgnet',path.resolve(data,sources.chgnet.fixture));await show(library('remove-chgnet'));
  if(ids.includes('csp6')&&ids.includes('csp12')){
    await click(library('remove-csp6'));await show(library('reuse-csp6'));
    await click(library('import-csp12'));
    await wait('shared layer verified',exists(library('use-csp12')+':enabled')+' && '+exists(library('reuse-csp6')+':enabled'),90000);
    await click(library('reuse-csp6'));await show(library('use-csp6'),90000);
  }
  await size(390,650);await fit('27-potential-library-mobile');
  console.log('Model catalog, magnetic selection, comparison, molecular modes and reinstallation passed.');
};
