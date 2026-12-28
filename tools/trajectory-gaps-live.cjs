'use strict';
// Synthetic 6-frame parser + workbench exercise. One absent timestamp must
// neither suppress a later reset nor become zero. An abandoned read must
// neither publish old results nor release a newer hydrogen-bond scan.
module.exports=async({cdp,wait,assert,click,button,set})=>{
 const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
 await call(async()=>{
   const {mountWorkbench}=await import('/structure/workbench.mjs');
   const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
   const q=fixture.gap={exports:[],errors:[]};
   q.onError=e=>q.errors.push(e.reason?.message??'unhandled');
   window.addEventListener('unhandledrejection',q.onError);
   const text=[10,' ',0,1,2,3].map((time,i)=>'5\ni = '+i+', time = '+time+', E = -1\nNa 0 0 0\nO '+([4,4,2,2,4,4][i])+' 0 0\nO 0 10 0\nH 1 10 0\nO 2.8 10 0\n').join('');
   q.worker=structureWorker();const {request}=q.worker;
   const info=await request('open',{format:'xyz',text});
   const pause=()=>new Promise((resolve,reject)=>{q.resolve=resolve;q.reject=reject;});
   q.close=mountWorkbench(host,{path:'gaps.xyz',initialFocus:{kind:'catalog',featureId:'events'},onClose(){},offline:true,
    source:{format:'xyz',count:info.count,trajectory:true,
      async getLammpsSegments(){if(q.block==='segments')await pause();return [];},
      async getFrame(index){if(q.block==='frame'&&index===1)await pause();return request('frame',{index});}
    },
    onExportAnalysis:async(k,d)=>{q.exports.push(d);return {path:'only.dat'};}});
 });
 try{
   await wait('loaded','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 6")');
   await set('原子 ID（按顺序）','1 2');
   await set('进入接触 ≤（Å）','2.8');
   await set('退出接触 ≥（Å）','3.2');
   await call(()=>{const card=document.querySelector('[data-rs=event-segment]').closest('details');
     const labelled=(title)=>[...card.querySelectorAll('label')].find(l=>l.textContent.trim()===title).control;
     labelled('无显式 ID 时确认原子顺序一致').click();});
   await button('分析轨迹');
   await wait('events','document.querySelector("[data-rs=event-segment]").options.length');
   await button('导出事件和曲线 DAT');
   await wait('events DAT','fixture.gap.exports.length');
   assert.equal(await cdp.eval('document.querySelector("[data-rs=event-segment]").options.length'),2);
   const dat=await cdp.eval('fixture.gap.exports[0]');
   assert.deepEqual(dat.trim().split('\n').slice(2).map(s=>+s.split('\t')[0]),[1,2]);
   await set('轨迹段（图表与导出）',2);
   await wait('second segment','document.querySelector("[data-rs=event-location]").textContent.includes("原始帧 3")');
   await button('导出事件和曲线 DAT');
   await wait('second segment DAT','fixture.gap.exports.length===2');
   const second=await cdp.eval('fixture.gap.exports[1]');
   assert.doesNotMatch(second,/Contact entered|成键候选|断键候选/);
   assert.match(second,/\n5\t4\t5\t4\t4\t\tContact exited\t6\t2\n/);
   await click('[data-work-tool=solvent-shell]');
   await wait('shell visible','document.querySelector("[data-shell=run]")?.offsetWidth');
   await call(()=>{
     const control=k=>document.querySelector('[data-shell='+k+']');
     const set=(k,v)=>{control(k).value=v;control(k).dispatchEvent(new Event('change',{bubbles:true}));};
     set('center','1');set('clock','frame');set('metric','direct');set('filter','ids');set('ids','2');
     control('order').click();control('run').click();
   });
   await wait('shell ready','document.querySelector("[data-shell=summary]").textContent.includes("完整驻留")');
   assert.equal(await cdp.eval('document.querySelector("[data-shell=segment]").options.length'),2);
   const shell=await cdp.eval('document.querySelector("[data-shell=summary]").textContent');
   assert.match(shell,/时间重复或回退.*已确认进出 1.*完整驻留 0.*起点截断 1.*完整均值 —/);
   console.log('PASS: blank clock before reset; no cross-segment event in DAT or complete shell stay');
   await click('.swb-section-choice[data-section=interaction]');
   await click('[data-work-tool=hbond]');
   await call(()=>{
      const group=[...document.querySelectorAll('summary')].find(x=>x.textContent.includes('轨迹占据率与氢键数'));
      group.parentElement.open=true;fixture.gap.group=group.parentElement;
      group.parentElement.querySelector('input[type=checkbox]').click();
   });
   for(const block of ['segments','frame'])for(const reject of [false,true]){
     const reply=await call(async(block,reject)=>{
       const q=fixture.gap;
       const b=title=>[...q.group.querySelectorAll('button')].find(n=>n.textContent.trim()===title);
       const run=b('统计轨迹氢键'),cancel=b('取消统计'),save=b('导出轨迹氢键 DAT');
       const progress=q.group.querySelector('progress'),note=()=>progress.nextElementSibling.textContent;
       const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
       const until=async(test,why)=>{
         for(let i=0;i<100;i++){if(test())return;await tick();}
         throw Error('hydrogen '+block+': '+why);
       };
       const hold=async()=>{
         q.block=block;q.resolve=null;run.click();
         await until(()=>q.resolve,'missing delayed read');
         return {resolve:q.resolve,reject:q.reject};
       };
       const old=await hold();
       const start=performance.now();cancel.click();
       await until(()=>!run.disabled,'must cancel before I/O');
       const latency=Math.round(performance.now()-start);
       if(!note().includes('已取消')||!save.disabled||!progress.hidden)throw Error('stale cancellation state');
       const next=await hold();
       if(reject)old.reject(Error('old synthetic read'));
       else old.resolve();
       await tick();await tick();
       const locked=run.disabled&&!cancel.disabled&&save.disabled&&!progress.hidden&&!note().includes('old synthetic');
       q.block=null;next.resolve();
       await until(()=>!run.disabled&&!save.disabled,'fresh calculation');
       const offset=q.exports.length;save.click();
       await until(()=>q.exports.length>offset,'fresh export');
       return {latency,locked,errors:q.errors,dat:q.exports.at(-1)};
     },block,reject);
     assert.ok(reply.locked);
     assert.deepEqual(reply.errors,[]);
     assert.match(reply.dat,/\t100\t1\.8\t180\t4\n$/);
     console.log('PASS: hydrogen '+block+' cancel '+reply.latency+' ms; old '+(reject?'error':'success')+
       ' leaves fresh scan in charge; longest run 4');
   }
 }finally{
   await call(()=>{
     const q=fixture.gap;
     q.resolve?.();q.close();q.worker.stop();
     window.removeEventListener('unhandledrejection',q.onError);delete fixture.gap;
   });
 }
};
