'use strict';
// Reproduce translation of the same 2.8 A pair and a real positive offset
// through both the RDF dialog and the in-memory coordination DAT. The first
// read stays pending through Cancel and the whole second calculation.
module.exports=async({cdp,wait,assert,button})=>{
 const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
 await call(async()=>{
   const {mountWorkbench}=await import('/structure/workbench.mjs');
   const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
   const text='ITEM: UNITS\nmetal\n'+[[0,2.8],[.3,3.1],[.3,3.1000000001]].map(([x,y],i)=>
      'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS id element x y z c_load\n1 Li '+x+' 0 0 '+(i+1)+'\n2 O '+y+' 0 0 '+(10+i)+'\n').join('');

   const bytes=new TextEncoder().encode(text);
   let release,block=false,busy=false,final;
   const held=new Promise(resolve=>{release=resolve;});
   const worker=structureWorker({indexing:info=>{final=info;},read:async(offset,length)=>{
     if(block){block=false;busy=true;await held;}
     return bytes.buffer.slice(offset,offset+length);
   }}),{request}=worker,format='lammps-dump',info=await request('openStream',{format,size:bytes.byteLength});
   if(info.indexing){
     const limit=performance.now()+4000;
     while(final?.indexing!==false){
       if(performance.now()>limit){worker.stop();throw Error('RDF fixture did not finish indexing');}
       await new Promise(resolve=>setTimeout(resolve,10));
     }
   }
   const q=fixture.rdfProbe={worker,dat:[],release,get busy(){return busy;}};
   q.close=mountWorkbench(host,{path:'probe.dump',initialFocus:{kind:'catalog',featureId:'rdf'},offline:true,onClose(){},
     source:{format,count:final?.count??info.count,trajectory:true,getFrame:index=>request('frame',{index}),
       getLammpsSegments:()=>request('lammpsSegments'),
       computeLammpsProperties:(settings,progress)=>request('lammpsProperties',{settings},progress),
       cancelLammpsProperties:()=>request('cancelLammpsProperties'),
       cancelRdf:()=>request('cancelRdf'),computeRdf:(settings,lammpsSettings,progress)=>{if(!busy)block=true;return request('rdf',{settings,lammpsSettings},progress);}},
     onExportAnalysis:async(k,d)=>{
       if(fixture.tableProbe)return fixture.tableProbe.write(k,d);
       q.dat.push(d);return {path:'example.dat'};
     }});
 });
 try{
   await wait('loaded','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 3")');
   await wait('RDF input visible','!!document.querySelector(".swb-rdf[open] [type=submit]")?.getClientRects().length');
   await call(()=>{
      const f=document.querySelector('.swb-rdf form');
      const set=(field,value)=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
      set(f.querySelector('input[placeholder="Li-O, Li-Li"]'),'Li-O');
      const nums=f.querySelectorAll('input[type=number]');
      set(nums[4],'40');set(nums[5],'2.8');
      const windows=f.querySelector('textarea');windows.closest('details').open=true;
      set(windows,'initial: 1-1\ntranslated: 2-2\noutside: 3-3');
   });
   await button('计算 RDF');
   await wait('delayed row','fixture.rdfProbe.busy');
   await button('取消 RDF');
   await wait('RDF available while first read is still pending',
     '!document.querySelector(".swb-rdf [type=submit]").disabled && document.querySelector(".swb-rdf .swb-measure").textContent.includes("已取消")');
   await button('计算 RDF');
   await wait('result','document.querySelector(".swb-rdf dialog[open] .swb-fit-result")?.textContent.includes("平均配位数")');
   const summary=await cdp.eval('document.querySelector(".swb-rdf dialog[open] .swb-fit-result").textContent');
   await button('导出配位统计 DAT');
   await wait('DAT','fixture.rdfProbe.dat.length===1');
   const dat=await cdp.eval('fixture.rdfProbe.dat[0]');
   assert.match(summary,/initial .*平均配位数 1\.000.*translated .*平均配位数 1\.000.*outside .*平均配位数 0\.000/);
   assert.deepEqual(dat.trim().split('\n').slice(-3),['initial\tLi-O\t1\t1\t1','translated\tLi-O\t1\t1\t1','outside\tLi-O\t0\t1\t1']);
   assert.match(dat,/frames 1–1, 2–2, 3–3 .*coordination histogram \/ center samples/);
   assert.doesNotMatch(dat,/probe\.dump/);
   const receipt=await cdp.eval('document.querySelector(".swb-rdf .swb-analysis-receipt").textContent');
   assert.match(receipt,/probe\.dump.*1–1, 2–2, 3–3.*rc=2\.8/);
   await call(()=>fixture.rdfProbe.release());
   await call(()=>fixture.rdfProbe.worker.request('frame',{index:1}).then(result=>result.step));
   assert.equal(await cdp.eval('document.querySelector(".swb-rdf dialog[open] .swb-fit-result").textContent'),summary);
   console.log('PASS: RDF dialog canceled and restarted during pending read; translated ties and true offset give 1, 1, 0 in result and DAT');
   const receipts=require('./analysis-table-receipts.cjs');
   const rdf='.swb-rdf dialog[open]',atom='.swb-lammps-properties dialog[open]';
   const notice=scope=>call(s=>document.querySelector(s+' .swb-table-save')?.textContent,scope);
   const language=lang=>call(l=>{window.rdtLocale.setLanguage(l);},lang);
   const toggle=scope=>call(s=>{
       const legend=document.querySelector(s+' .swb-msd-selection');
       (legend.querySelector('input:checked')||legend.querySelector('input')).click();
   },scope);
   await receipts({cdp,wait,assert},rdf,()=>button('导出 RDF DAT'));
   await language('en');
   await wait('actual basename retained in English','document.querySelector(".swb-rdf .swb-table-save")?.textContent.includes("Saved")');
   assert.match(await notice(rdf),/late\.dat/);
   await receipts({cdp,wait,assert},rdf,rdf+' [data-rs=coordination-dat]',{en:true});
   await toggle(rdf);
   assert.equal(await notice(rdf),'');
   await toggle(rdf);await toggle(rdf);
   assert.equal(await call(s=>document.querySelectorAll(s+' [data-rs$="-dat"]:disabled').length,rdf),2);
   await toggle(rdf);
   assert.equal(await call(s=>document.querySelectorAll(s+' [data-rs$="-dat"]:disabled').length,rdf),0);
   await language('zh-CN');
   await button('关闭 RDF 图表');
   await call(()=>fixture.rdfProbe.close.revealFeature('per-atom'));
   await wait('raw dump column available','!!document.querySelector(".swb-lammps-properties[open] option[value=\\"column:c_load\\"]")');
   await call(()=>{
      const form=document.querySelector('.swb-lammps-properties form');
      const property=form.querySelector('select');
      property.value='column:c_load';property.dispatchEvent(new Event('change',{bubbles:true}));
      const ids=form.querySelector('input[placeholder="例如 1, 4, 12"]');
      ids.value='1,2';ids.dispatchEvent(new Event('input',{bubbles:true}));
      form.requestSubmit();
   });
   await wait('worker returned both histories','document.querySelectorAll(".swb-lammps-properties dialog[open] .swb-msd-selection input").length===2');
   await button('导出属性 DAT');
   await wait('properties table','fixture.rdfProbe.dat.length===2');
   assert.match(await cdp.eval('fixture.rdfProbe.dat[1]'),/^3\t2\t2\t3\t1\t1\t12\t1\t1$/m);
   await receipts({cdp,wait,assert},atom,()=>button('导出属性 DAT'));
   await language('en');
   await wait('property export status translated','document.querySelector(".swb-lammps-properties .swb-table-save")?.textContent.includes("Saved")');
   await toggle(atom);
   assert.equal(await notice(atom),'');
   await receipts({cdp,wait,assert},atom,atom+' [data-rs=property-dat]',{en:true,edit:()=>toggle(atom)});
   assert.match(await notice(atom),/Later edits are not included/);
   assert.equal(await call(s=>document.querySelector(s+' [data-rs=property-dat]').disabled,atom),true);
   await toggle(atom);
   assert.equal(await notice(atom),'');
   await language('zh-CN');
   console.log('PASS RDF, coordination and LAMMPS per-atom exports, real dump worker, late replies, selection changes and translation');
 }finally{
   await call(()=>{fixture.rdfProbe.release();fixture.rdfProbe.close();fixture.rdfProbe.worker.stop();delete fixture.rdfProbe;});
 }
};
