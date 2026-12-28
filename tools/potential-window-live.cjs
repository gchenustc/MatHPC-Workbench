'use strict';
// Deliberately stagger the two recording grids. The time bounds overlap,
// but stage 1 has no common recorded step and stage 3 no common span.
module.exports=async function testWindows(driver){
  const {click,wait,assert}=driver;
  const {call,size,fit,show}=require('./potential-live-driver.cjs')(driver);
  const q=k=>'.pw-overlay[open] [data-rs="'+k+'"]';
  const prop=(k,p='value')=>call((s,p)=>document.querySelector(s)[p],q(k),p);
  const set=(k,v)=>call((s,v)=>{
    const x=document.querySelector(s);
    if(x.disabled||!x.getClientRects().length)throw Error('Hidden '+s);
    x.value=v;
    x.dispatchEvent(new Event(x.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },q(k),v);
  const toggle=()=>click(q('windowToggle'));
  const write=()=>click(q('windowSave'));
  await call(async()=>{
    const {researchUI}=await import('/structure/research-ui.mjs');
    const {showOverlay}=await import('/structure/potential-comparison-plot.mjs');
    const ui=researchUI(document),mode='protocol';
    const models=['A','B'].map((id,i)=>({id,name:'Model '+id,version:'v1',sha256:String(i+1).repeat(64)}));
    const stages=[{mode:'nvt',steps:5,temperature:250,endTemperature:350},{mode:'nve',steps:5},{mode:'nve',steps:4}];
    const entries=[[0,1,3,5,6,7,8,9,10,12],[0,2,4,6,8,10,13]].map((steps,i)=>{
      const modelId=models[i].id,frame={atoms:[{element:'Si',id:1,position:[0,0,0]}],
        origin:[0,0,0],cell:[[5,0,0],[0,5,0],[0,0,5]],pbc:[true,true,true]};
      const rows=steps.map((step,index)=>({index,modelId,segment:0,step,timeFs:step*.5,stage:step<=5?1:step<=10?2:3,
        frame,forces:[[step,0,0]],energy:step*.01-i,temperature:200+step*5+100*i,pressure:i===0&&step===3?null:step-i}));
      const settings={mode,stages,seed:42,dt:.5};
      return {state:'done',packet:{settings,rows,segments:[{segment:0,start:0,count:rows.length,modelId}]}};
    });
    const batch={entries,group:{mode,models}};
    const f=window.windowFixture={state:{metric:'temperature'},saves:[]};
    f.removeOrigin=()=>{
      const p=batch.entries[1].packet;
      p.rows.shift();
      p.rows.forEach((r,i)=>r.index=i);
      p.segments[0].count--;
    };
    f.open=()=>showOverlay(ui,batch,{
      state:f.state,segments:[0],showMember:(packet,index,trace)=>{f.pick=[packet.rows[index].modelId,index,trace.key];},
      saveText:(name,body)=>new Promise(resolve=>{f.complete=resolve;f.saves.push({name,body});})
    });
    f.open();
  });
  await show(q('windowToggle'));
  const step=async key=>{
    await call((s,key)=>document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key,cancelable:true})),q('groupPlot'),key);
    return prop('groupPlot-readout','textContent');
  };
  await step('ArrowRight');
  assert.match(await step('ArrowRight'),/Model A.*帧 3.*1\.5 /);
  assert.match(await step('ArrowDown'),/Model B.*帧 2.*1 .*最近.*1\.5/);
  assert.match(await step('ArrowUp'),/Model A.*帧 3.*1\.5 /);
  await step('ArrowDown');
  await click(q('traceFrame'));
  assert.deepEqual(await call(()=>window.windowFixture.pick),['B',1,'temperature']);
  await call(()=>window.windowFixture.open());await show(q('groupPlot'));
  assert.match(await prop('groupPlot-readout','textContent'),/Model B.*帧 2.*最近.*1\.5/);
  assert.match(await step('ArrowUp'),/Model A.*帧 3.*1\.5 /);
  await step('ArrowRight');
  assert.match(await step('ArrowRight'),/Model A.*帧 5.*3 /);
  assert.match(await step('ArrowDown'),/Model B.*帧 4.*3 /);
  assert.match(await step('ArrowUp'),/Model A.*帧 5.*3 /);
  await set('traceMetric','pressure');
  assert.match(await step('ArrowRight'),/Model A.*帧 2/);
  assert.match(await step('ArrowRight'),/Model A.*帧 4.*跨.*断点/);
  assert.match(await step('ArrowDown'),/Model B.*帧 3/);
  assert.match(await step('ArrowUp'),/Model A.*帧 4/);
  assert.match(await step('ArrowLeft'),/Model A.*帧 2.*跨.*断点/);
  await set('traceMetric','temperature');await toggle();await show(q('windowStage'));
  assert.equal(await prop('windowStage'),'0');
  assert.equal(await prop('windowStart'),'1');assert.equal(await prop('windowEnd'),'2');
  assert.match(await prop('windowMessage','innerText'),/各自采样/);
  assert.ok(await prop('windowSave','disabled'));
  await set('windowSampling','all');await show(q('window-min-0'));
  assert.match(await prop('windowMessage','innerText'),/共同采样点 0.*变温或变压/);
  assert.match(await prop('windowMember-0','innerText'),/1\/1/);
  assert.match(await prop('windowMember-1','innerText'),/2\/2/);
  await write();assert.ok(await prop('windowSave','disabled'));
  await set('windowStage',1);
  await call(()=>window.windowFixture.complete({ok:true}));
  assert.equal(await prop('windowSaveStatus','textContent'),'');
  assert.equal(await prop('windowSave','disabled'),false);
  assert.equal(await prop('windowStart'),'3');assert.equal(await prop('windowEnd'),'5');
  await set('windowSampling','paired');
  assert.match(await prop('windowMember-0','innerText'),/3\/5/);
  assert.match(await prop('windowMember-1','innerText'),/3\/3/);
  assert.match(await prop('windowMessage','innerText'),/共同采样点 3.*已排除/);
  await set('windowStart',3.5);await set('traceMetric','pressure');
  assert.equal(await prop('windowStart'),'3.5');
  assert.equal(await prop('windowStage'),'1');
  assert.match(await prop('windowTitle','innerText'),/阶段 2.*NVE.*GPa/);
  await write();await call(()=>window.windowFixture.complete({cancelled:true}));
  assert.match(await prop('windowSaveStatus','textContent'),/取消/);
  const [old,newer]=await call(()=>window.windowFixture.saves);
  assert.match(old.name,/temperature-run1-stage1-summary/);
  assert.match(newer.name,/pressure-run1-stage2-summary/);
  assert.ok(newer.body.includes('static_pressure_GPa'));
  await set('windowStage',2);
  assert.equal(await prop('windowSaveStatus','textContent'),'');
  assert.equal(await prop('windowModels','childElementCount'),0);
  assert.ok(await prop('windowStart','disabled')&&await prop('windowSave','disabled'));
  assert.match(await prop('windowMessage','innerText'),/共同时间范围/);
  await set('windowStage',1);await set('windowEnd',4);await size(320,600);
  await fit('49-stages-zh');await toggle();await wait('close window statistics','!document.querySelector(".pw-window[open]")');
  await toggle();await show(q('window-max-1'));
  assert.equal(await prop('windowEnd'),'4');
  await click(q('window-max-1'));
  assert.deepEqual(await call(()=>window.windowFixture.pick),['B',4,'pressure']);
  await call(()=>window.windowFixture.open());await show(q('window-max-1'));
  assert.equal(await prop('windowEnd'),'4');
  assert.match(await prop('groupPlot-readout','textContent'),/Model B.*帧 5.*GPa/);
  await click(q('close'));
  await call(()=>{const f=window.windowFixture;f.removeOrigin();f.open();});await show(q('groupPlot'));
  assert.match(await prop('traceNote','textContent'),/缺少共同起点/);
  assert.ok(await prop('timeWindow','hidden'));
  assert.ok(await prop('windowSave','disabled'));
  const remaining=await call(s=>Array.from(document.querySelector(s).options,o=>o.value),q('traceMetric'));
  assert.ok(remaining.includes('temperature')&&!remaining.includes('delta')&&!remaining.includes('drift'));
  await set('traceMetric','temperature');await step('ArrowRight');
  assert.match(await prop('groupPlot-readout','textContent'),/Model [AB].*K/);
  await click(q('close'));await call(()=>{delete window.windowFixture;});
  console.log('PASS: multi-stage comparison, staggered samples, stale and cancelled writes, reopening and extreme location.');
};
