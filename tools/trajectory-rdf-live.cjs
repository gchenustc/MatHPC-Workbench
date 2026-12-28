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
      'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS id element x y z\n1 Li '+x+' 0 0\n2 O '+y+' 0 0\n').join('');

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
       cancelRdf:()=>request('cancelRdf'),computeRdf:(settings,lammpsSettings,progress)=>{if(!busy)block=true;return request('rdf',{settings,lammpsSettings},progress);}},
     onExportAnalysis:async(k,d)=>{q.dat.push(d);return {path:'example.dat'};}});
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
 }finally{
   await call(()=>{fixture.rdfProbe.release();fixture.rdfProbe.close();fixture.rdfProbe.worker.stop();delete fixture.rdfProbe;});
 }
};
