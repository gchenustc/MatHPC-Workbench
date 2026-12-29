'use strict';
// Load one real synthetic run. Only the destination and the browser download
// request are intercepted, so no file chooser or user directory is touched.
module.exports=async driver=>{
  const {wait,assert,click}=driver;
  const {call,selector,show,push}=require('./potential-live-driver.cjs')(driver);
  const {readTask}=await import('../web/structure/potential-tasks.mjs');
  const {runPotentialTask}=await import('../web/structure/potential-engine.mjs');
  const {resultFromRun,resultArchive}=await import('../web/structure/potential-results.mjs');
  const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
    atoms:[{position:[0,0,0],element:'Si'},{position:[1.35,1.35,1.35],element:'Si'}]};
  const options=readTask({model:'nep89',task:'md',ensemble:'nve',steps:4,temperature:300,dt:.25,seed:21},frame);
  const packet=resultFromRun(await runPotentialTask(frame,options),frame);
  const archive=Buffer.from(await (await resultArchive(packet)).arrayBuffer()).toString('base64');
  const dialog='dialog.pw-output-dialog[open]',item=key=>dialog+' [data-rs='+key+']';
  const status=selector('resultMessage'),notice=item('exportNotice'),q=JSON.stringify;
  const settle=async (button,label=status)=>{
    await click(button);
    await wait('receipt '+button,'!document.querySelector('+q(button)+')?.disabled && !!document.querySelector('+q(label)+')?.getClientRects().length');
    return call(s=>document.querySelector(s).textContent,label);
  };
  const respond=reply=>call(reply=>{
    const save=async (name,data)=>{
      if(!(data?.byteLength||data?.length))throw Error('empty export');
      fixture.writeNames.push(name);
      return reply;
    };
    window.rdtNative.saveStructure=window.rdtNative.saveCp2kArchive=save;
  },reply);
  await wait('potential home','!!document.querySelector("#homePotential")');
  for(const lang of ['zh-CN','en']){
    const en=lang==='en',download=en?/Download requested/:/已请求下载/,cancel=en?/Cancelled/:/已取消/;
    const saved=en?/Saved/:/已保存/,absent=en?/not confirmed/:/未确认写入/;
    await call(lang=>{
      window.rdtLocale.setLanguage(lang);
      fixture.downloads=[];fixture.writeNames=[];
      fixture.nativeSave=window.rdtNative.saveStructure;
      fixture.nativeZip=window.rdtNative.saveCp2kArchive;
      delete window.rdtNative.saveStructure;
      delete window.rdtNative.saveCp2kArchive;
      fixture.anchorClick=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){
        if(!this.download||!this.href.startsWith('blob:'))throw Error('invalid download');
        fixture.downloads.push(this.download);
      };
    },lang);
    await click('#homePotential');await show(selector('pw-results'));await push('pw-results');await show(selector('readResult'));
    await call((s,b64)=>{
      const d=new DataTransfer(),f=document.querySelector(s);
      d.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'retry.mhresult'));
      f.files=d.files;f.dispatchEvent(new Event('change'));
    },selector('openResultFile'),archive);
    await show(selector('saveResult'));
    await call(s=>{document.querySelector(s).closest('details').open=true;},selector('saveDat'));
    for(const key of ['saveResult','report','saveDat','savePoint','saveAll']){
      const text=await settle(selector(key));
      assert.match(text,download);assert.doesNotMatch(text,saved);
    }
    await push('exportSelection');await show(item('exportZip'));
    for(const key of ['exportZip','exportCurrent'])assert.match(await settle(item(key),notice),download);
    const names=await call(()=>fixture.downloads);
    assert.equal(names.length,7);assert.match(names[0],/\.mhresult$/);assert.match(names[5],/\.zip$/);
    for(const [reply,expected] of [[{cancelled:true,path:'stale.zip'},cancel],[null,absent],
      [{error:'disk full',path:'stale.zip'},/disk full/],[{ok:false},en?/Save failed/:/保存失败/]]){
      await respond(reply);
      for(const key of ['exportZip','exportCurrent']){
        const text=await settle(item(key),notice);
        assert.match(text,expected);assert.doesNotMatch(text,/stale\.zip/);
        assert.equal(await call(s=>document.querySelector(s).closest('dialog').querySelector('.rs-main').inert,item(key)),false);
      }
    }
    await respond({path:'E:\\hidden\\renamed.zip'});await click(item('exportZip'));
    await wait('confirmed and closed','!document.querySelector('+q(dialog)+')');
    const msg=await call(s=>document.querySelector(s).textContent,status);
    assert.match(msg,saved);assert.match(msg,/renamed\.zip/);assert.doesNotMatch(msg,/hidden/);
    await respond(false);assert.match(await settle(selector('saveResult')),cancel);
    await respond({path:'renamed.mhresult'});assert.match(await settle(selector('saveResult')),/renamed\.mhresult/);
    // A slower earlier request cannot replace the receipt of the latest one.
    await call(()=>{window.rdtNative.saveStructure=()=>new Promise(resolve=>{fixture.finishWrite=resolve;});});
    await push('saveDat');await wait('pending DAT','!!fixture.finishWrite');
    await respond({path:'latest.xyz'});assert.match(await settle(selector('savePoint')),/latest\.xyz/);
    await call(()=>{fixture.finishWrite({path:'earlier.dat'});delete fixture.finishWrite;});
    await wait('DAT enabled','!document.querySelector('+q(selector('saveDat'))+').disabled');
    assert.match(await call(s=>document.querySelector(s).textContent,status),/latest\.xyz/);
    await push('close');
    await call(()=>{
      HTMLAnchorElement.prototype.click=fixture.anchorClick;
      window.rdtNative.saveStructure=fixture.nativeSave;
      window.rdtNative.saveCp2kArchive=fixture.nativeZip;
    });
  }
  console.log('PASS potential result, report, geometry, custom ZIP and DAT receipts · cancel, failure, retry, late reply and browser download in Chinese and English');
};
