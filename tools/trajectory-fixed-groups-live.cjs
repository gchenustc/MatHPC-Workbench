'use strict';
// Synthetic metal-unit dump. First two frames have row numbers, then IDs.
// The two O atoms have equal labels but opposite signed x forces. Testing the
// explicit-ID range alone must not silently project row 1 to ID 1.
module.exports=async({cdp,wait,assert,click,button,set})=>{
 const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
 await call(async()=>{
   const {mountWorkbench}=await import('/structure/workbench.mjs');
   const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
   const q=fixture.fixedGroups={exports:[]};
   const text='ITEM: UNITS\nmetal\n'+[0,0,1,1].map((flag,i)=>
    'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS '+
    (flag?'id element x y z fx\n3 O 4 0 0 9\n2 H 1 0 0 0\n1 O 0 0 0 -9\n':'element x y z fx\nO 4 0 0 9\nH 1 0 0 0\nO 0 0 0 -9\n')).join('');
   q.worker=structureWorker();const {request}=q.worker;
   const format='lammps-dump',info=await request('open',{format,text});
   q.close=mountWorkbench(host,{path:'same-order.dump',sessionKey:'synthetic-fixed-groups',initialFocus:'selection',onClose(){},offline:true,
       source:{format,count:info.count,trajectory:true,
         getLammpsSegments:()=>request('lammpsSegments'),
         computeLammpsProperties:(settings,progress)=>request('lammpsProperties',{settings},progress),
         getFrame:index=>request('frame',{index})},
       onExportAnalysis:async(k,d)=>{q.exports.push(d);return {path:'only.dat'};}});
 });
 const frame=async n=>{
   await call(n=>{
     const slider=document.querySelector('.swb-timeline input[type=range]');
     slider.value=n;slider.dispatchEvent(new Event('change',{bubbles:true}));
   },n);
   await wait('frame '+n,'document.querySelector(".swb-frame-label")?.textContent.includes("第 '+n+' / 4")');
 };
 const pickTab=label=>call(name=>[...document.querySelectorAll('.swb [role=tab]')].find(n=>n.textContent.trim()===name).click(),label);
 const status=()=>cdp.eval('document.querySelector(".swb-particle-selection [role=status]").textContent');
 const select=async()=>{
   await pickTab('原子表');
   if(!await call(()=>document.querySelector('.swb-particle-selection').open))
     await click('.swb-particle-selection > summary');
   await wait('selection controls','document.querySelector(".swb-particle-selection[open] input")?.offsetWidth');
 };
 const save=async(name,mode='fixed')=>{
   await set('选择集名称',name);
   await set('保存方式',mode);
   await button('保存选择集');
   await wait('saved '+name,'document.querySelector(".swb-particle-selection [role=status]").textContent.includes("已保存选择集「'+name+'」")');
 };
 const saveFixed=async(index,name)=>{
   await pickTab('原子表');
   await wait('rows','document.querySelectorAll(".swb-atom-table input[data-atom-check]").length===3');
   await click('.swb-atom-table input[data-atom-check="'+index+'"]');
   await select();
   assert.equal(await call(()=>[...document.querySelectorAll('.swb-particle-selection button')]
     .some(b=>b.textContent.trim()==='使用画布或原子表选中的原子')),false);
   await save(name);
   const record=await call(name=>JSON.parse(localStorage.getItem('rdt.particle-sets.v1:synthetic-fixed-groups'))
     .find(group=>group.name===name),name);
   assert.equal(record.explicit,name==='x4-ids');
   assert.deepEqual(record.items,[{index,id:String(index+1),element:'O'}]);
 };
 const history=async()=>{
   await pickTab('分析');
   await click('.swb-section-choice[data-section=motion]');
   await click('[data-work-tool=atom-history]');
   await wait('history page','document.querySelector(".swb-lammps-properties[open]")');
 };
 const scope='.swb-lammps-properties';
 const loadGroup=async name=>{
   const groups=await call(()=>{
     const fields=[...document.querySelectorAll('.swb-lammps-properties label')];
     const node=fields.find(l=>l.firstElementChild?.textContent==='已保存原子组').control;
     node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));node.focus();
     return [...node.options].map(o=>o.value);
   });
   assert.ok(groups.includes(name));
   await set('已保存原子组',name,scope);
   return call(()=>{
     const fields=[...document.querySelectorAll('.swb-lammps-properties label')];
     const input=fields.find(l=>l.firstElementChild?.textContent==='编号或类型标签').control;
     return {value:input.value,missing:input.validity.valueMissing};
   });
 };
 try{
   await wait('loaded','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 4")');
   await select();
   await saveFixed(0,'x4-rows');
   await frame(2);
   assert.match(await status(),/匹配 1 个原子/);
   await frame(3);
   assert.match(await status(),/匹配 0 个原子.*显式原子 ID/);
   await history();
   await set('编号或类型标签','2',scope);
   assert.deepEqual(await loadGroup('x4-rows'),{value:'',missing:true});
   assert.ok(await cdp.eval('document.querySelector(".swb-lammps-properties [role=status]").textContent.includes("已清空编号")'));
   await saveFixed(2,'x4-ids');
   await frame(1);
   assert.match(await status(),/匹配 0 个原子.*显式原子 ID/);
   await set('选择元素','O');
   await button('应用原子选择条件');
   await save('both-O','rule');
   await frame(4);
   assert.match(await status(),/匹配 2 个原子.*随帧筛选/);
   await set('已保存选择集','x4-ids');
   await button('载入选择集');
   assert.match(await status(),/匹配 1 个原子/);
   await history();
   assert.deepEqual(await loadGroup('x4-ids'),{value:'3',missing:false});
   await set('起始帧',3,scope);
   await set('结束帧',4,scope);
   await set('属性列','column:fx',scope);
   await button('计算属性曲线');
   await wait('chart','document.querySelector(".swb-lammps-properties dialog[open]")');
   await button('导出属性 DAT');
   await wait('DAT','fixture.fixedGroups.exports.length===1');
   const dat=await cdp.eval('fixture.fixedGroups.exports[0]');
   assert.match(dat,/value_unit=eV\/Å/);
   assert.match(dat,/\tatom:3\tatom:3:n_valid/);
   assert.deepEqual(dat.trim().split('\n').slice(-2).map(row=>row.split('\t').map(Number)),[[3,2,2,9,1,1],[4,3,3,9,1,1]]);
   console.log('PASS: row and ID groups stay distinct; failed import clears old input, dynamic O rule matches both, ID 3 DAT gives +9 eV/Å');
 }finally{
   await call(()=>{fixture.fixedGroups.close();fixture.fixedGroups.worker.stop();delete fixture.fixedGroups;});
 }
};
