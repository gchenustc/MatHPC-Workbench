'use strict';
// Hand-checkable stationary O/H/O: x=4,1,0 in every file frame. The last
// two add IDs 3,2,1, triggering sorting by the actual LAMMPS parser.
module.exports=async({cdp,wait,assert,click,button,set})=>{
 const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
 const selection=async()=>{
   await call(()=>[...document.querySelectorAll('.swb [role=tab]')].find(n=>n.textContent.trim()==='原子表').click());
   if(!await call(()=>document.querySelector('.swb-particle-selection').open))
     await click('.swb-particle-selection > summary');
   await wait('selection controls','document.querySelector(".swb-particle-selection[open] input")?.offsetWidth');
 };
 await call(async()=>{
   const {mountWorkbench}=await import('/structure/workbench.mjs');
   const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
   const q=fixture.idProbe={exports:[]};
   const text='ITEM: UNITS\nmetal\n'+[0,0,1,1].map((flag,i)=>
    'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS '+
    (flag?'id element x y z\n3 O 4 0 0\n2 H 1 0 0\n1 O 0 0 0\n':'element x y z\nO 4 0 0\nH 1 0 0\nO 0 0 0\n')).join('');
   q.worker=structureWorker();const {request}=q.worker;
   const format='lammps-dump',info=await request('open',{format,text});
   q.close=mountWorkbench(host,{path:'same-order.dump',initialFocus:{kind:'catalog',featureId:'events'},onClose(){},offline:true,
       source:{format,count:info.count,trajectory:true,
         getLammpsSegments:()=>request('lammpsSegments'),
         computePaths:(settings,lammpsSettings,progress)=>request('paths',{settings,lammpsSettings},progress),
         computeParticleProperties:async(frame,settings,lammpsSettings)=>{
             const res=await request('particleProperties',{frame,settings,lammpsSettings});
             q.values=[...res.values];return res;
         },
         getFrame:index=>request('frame',{index})},
       onExportAnalysis:async(k,d)=>{q.exports.push(d);return {path:'only.dat'};}});
   q.check=(card,label)=>{const input=[...card.querySelectorAll('label')].find(l=>l.textContent.trim()===label).control;if(!input.checked)input.click();};
 });
 try{
   await wait('loaded','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 4")');
   await set('原子 ID（按顺序）','1 2');
   await call(()=>{
     const q=fixture.idProbe;
     q.group=document.querySelector('[data-rs=event-segment]').closest('details');
     q.check(q.group,'无显式 ID 时确认原子顺序一致');
   });
   await button('分析轨迹');
   await wait('event identity mismatch','fixture.idProbe.group.querySelector("[role=status]").textContent.includes("第 3 帧的原子标识不匹配")');
   const english=await call(async()=>{
     const panel=fixture.idProbe.group,lookup=await window.rdtLocale.englishLookup();
     if([...panel.querySelectorAll('button')].some(b=>b.textContent.includes('导出事件')&&!b.disabled))
       throw Error('cannot export mismatched event');
     return lookup(panel.querySelector('[role=status]').textContent);
   });
   assert.match(english,/frame 3.*atom IDs and row numbers/);
   await set('事件结束帧',2);
   await button('分析轨迹');
   await wait('stationary events','fixture.idProbe.group.querySelector("[role=status]").textContent.includes("2 帧 · 0 个候选事件")');
   await button('导出事件和曲线 DAT');
   await wait('event DAT','fixture.idProbe.exports.length===1');
   const events=await cdp.eval('fixture.idProbe.exports[0]');
   assert.deepEqual(events.trim().split('\n').slice(2).map(row=>Number(row.split('\t')[3])),[3,3]);
   await selection();
   await set('选择元素','O');
   await button('应用原子选择条件');
   await button('将选择集用于轨迹线');
   await wait('path open','document.querySelector(".swb-trajectory-paths[open]")');
   await call(()=>fixture.idProbe.check(document.querySelector('.swb-trajectory-paths'),'确认轨迹原子按顺序对应'));
   await button('绘制迁移轨迹');
   await wait('path identity mismatch','document.querySelector(".swb-trajectory-paths [role=status]").textContent.includes("第 3 帧的原子标识不匹配")');
   assert.ok(await call(()=>[...document.querySelectorAll('.swb-trajectory-paths button')].find(b=>b.textContent==='导出轨迹 DAT').hidden));
   await set('轨迹结束帧',2);
   await button('绘制迁移轨迹');
   await wait('two stationary paths','document.querySelector(".swb-trajectory-paths [role=status]").textContent.includes("2 个原子 · 2 个采样帧")');
   await button('导出轨迹 DAT');
   await wait('path DAT','fixture.idProbe.exports.length===2');
   const paths=await cdp.eval('fixture.idProbe.exports[1]');
   assert.deepEqual(paths.trim().split('\n').slice(3).map(row=>Number(row.split('\t')[4])),[4,0,4,0]);
   await selection();
   await set('原子属性','displacement');
   await set('位移参考帧',4);
   await call(()=>fixture.idProbe.check(document.querySelector('.swb-particle-selection'),'确认参考帧原子顺序一致'));
   await button('计算原子属性');
   await wait('reference identity mismatch','document.querySelector(".swb-particle-selection").innerText.includes("第 4 帧的原子标识不匹配")');
   assert.ok(await cdp.eval('!fixture.idProbe.values'));
   await set('位移参考帧',2);
   await button('计算原子属性');
   await wait('stationary displacement','document.querySelector(".swb-particle-selection").innerText.includes("位移以第 2 帧为参考")');
   assert.deepEqual(await cdp.eval('fixture.idProbe.values'),[0,0,0]);
   console.log('PASS: reject mixed IDs/row indices for events, paths and displacement; local retries give 3 Å, stationary O tracks and zero displacement');
 }finally{
   await call(()=>{fixture.idProbe.close();fixture.idProbe.worker.stop();delete fixture.idProbe;});
 }
};
