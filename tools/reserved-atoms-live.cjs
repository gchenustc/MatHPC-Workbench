'use strict';

// Synthetic editor + recovery fixtures, run via RDT_RESERVED_ATOMS_ONLY=1.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab})=>{
  await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
  await nav('概览');
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  for(const mode of ['matrix','slab','normal','legacy','visibility']){
    await call(async mode=>{
      const {mountWorkbench}=await import('/structure/workbench.mjs');
      const {parseStructure}=await import('/structure/index.mjs');
      const host=document.createElement('div');
      document.querySelector('#app').replaceChildren(host);
      const text='3\nLattice="10 0 0 0 10 0 0 0 10" pbc="T T T" Properties=species:S:1:pos:R:3:id:I:1\nC 1 2 1 1\nO 4 3 4 2\nN 6 5 6 3\n';
      const source=parseStructure(text,'extxyz');
      const state=fixture.ids={saves:[],source,parseStructure};
      if (mode==='legacy') {
        // Simulate a recovery point saved by a version that had reused O's ID 2 for a carbon replica.
        const {openDraftStore,sourceFrameHash}=await import('/structure/recovery.mjs');
        const {matrixSupercell}=await import('/structure/surface-builder.mjs');
        const orig=source.getFrame(0);
        const {frame}=matrixSupercell({...orig,atoms:[orig.atoms[0],orig.atoms[2]]},[[2,0,0],[0,1,0],[0,0,1]]);
        await openDraftStore(window).save('rdt.structure.session.v1:ids-legacy',{
          id:crypto.randomUUID(),frame,ordinal:0,source:source.fingerprint,saved:Date.now(),
          removed:new Map([[2,{atom:orig.atoms[1],index:1,nextId:3}]]),note:'legacy',hash:await sourceFrameHash(orig,crypto)
        });
      }
      state.close=mountWorkbench(host,{path:'fixture.extxyz',sessionKey:'ids-'+mode,source,
          onCampaign:campaign=>{state.campaign=campaign;},onClose(){},onExport:x=>{state.saves.push(x);return true;}});
    },mode);
    const atoms=()=>call(()=>fixture.ids.close.currentFrame().atoms.map(a=>a.element+'#'+a.id));
    try{
       await wait('opened','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
       if (mode==='legacy') {
         await button('会话管理');
         await wait('recoverable','[...document.querySelectorAll(".swb-session-dialog button")].some(b=>b.textContent==="恢复编辑副本"&&!b.disabled)');
         await button('恢复编辑副本');
         await wait('recovered','fixture.ids.close.currentFrame().atoms.length===4');
         await atomTableTab();
         const before=await atoms();
         assert.deepEqual(before,['C#1','N#3','C#2','N#4']);
         await click('.swb-atom-table tr[data-deleted=true] button[aria-label="还原原子 ID 2"]');
         assert.deepEqual(await atoms(),before,'Do not overwrite the live carbon or restore a duplicate.');
         assert.match(await call(()=>document.querySelector('.swb-status').textContent),/ID 2 已被占用/);
         assert.equal(await call(()=>document.querySelectorAll('.swb-atom-table tr[data-deleted=true]').length),1);
         await clickText('.swb [role=tab]','显示');await clickText('.swb [data-work-tool=periodic]','周期镜像');
         await set('a 轴终点',2);
         const beforeShrink=await atoms();
         assert.equal(beforeShrink.length,8);
         await set('a 轴起点',1);
         assert.deepEqual(await atoms(),beforeShrink,'A rejected legacy shrink must preserve all live atoms.');
         assert.match(await call(()=>document.querySelector('.swb-periodic-range [role=status]')?.textContent),/原子 ID 与已删除的位点重复/,
           'The legacy shrink must explain the atomic ID conflict.');
         await atomTableTab();
         assert.equal(await call(()=>document.querySelectorAll('.swb-atom-table tr[data-deleted=true]').length),1);
         continue;
       }
       if(mode==='visibility'){
         const hiddenReplica=()=>call(()=>[...document.querySelectorAll('.swb-atom-table tbody tr')].find(row=>row.children[1]?.textContent.trim()==='4')?.dataset.hidden);
         await clickText('.swb [role=tab]','显示');await clickText('.swb [data-work-tool=periodic]','周期镜像');
         await set('a 轴终点',2);
         await wait('positive replica created','fixture.ids.close.currentFrame().atoms.some(a=>a.id===4)');
         await atomTableTab();
         await click('.swb-atom-table button[aria-label="隐藏原子 ID 4"]');
         assert.equal(await hiddenReplica(),'true','Replica #4 is hidden.');
         await clickText('.swb [role=tab]','显示');await clickText('.swb [data-work-tool=periodic]','周期镜像');
         await set('a 轴终点',1);
         await set('a 轴起点',-1);
         await wait('negative-side replica recreated','fixture.ids.close.currentFrame().atoms.some(a=>a.id===4)');
         await atomTableTab();
         assert.equal(await hiddenReplica(),'false',
           'A newly created negative-side replica reusing ID #4 must not inherit the old replica hide.');
         assert.equal(await call(()=>fixture.ids.close.currentFrame().atoms.find(a=>a.id===4).position[0]),-9);
         await click('.swb-atom-table button[aria-label="隐藏原子 ID 4"]');
         await button('撤销');
         assert.equal(await hiddenReplica(),'false','Undo reveals replica #4.');
         await button('重做');
         assert.equal(await hiddenReplica(),'true','Redo hides replica #4.');
         console.log('PASS: hidden replica identity does not leak across shrink and opposite-side expansion; undo/redo remain local.');
         continue;
       }
       await atomTableTab();await click('.swb-atom-table button[aria-label="删除原子 ID 2"]');
       assert.deepEqual(await atoms(),['C#1','N#3']);
       if(mode==='normal'){
          await clickText('.swb [role=tab]','显示');await clickText('.swb [data-work-tool=periodic]','周期镜像');
          await set('a 轴终点',2);
       }else{
          await clickText('.swb summary','晶面建模与矩阵超胞');
          if(mode==='matrix'){
            await set('构建方式','matrix');await set('a′ 中的 a',2);await button('预览矩阵超胞');
          }else{
            await set('切面 h',0);await set('切面 k',0);await set('切面 l',1);
            await set('重复层数（晶面周期）',2);await set('总真空厚度 (Å)',8);
            await button('终止层批量计算');
            const variants=await call(()=>{
              const {campaign}=fixture.ids;
              return Array.from({length:campaign.count},(_,i)=>campaign.variant(i).frame.atoms.map(a=>a.id));
            });
            assert.deepEqual(variants,[[1,3,4,5],[1,3,4,5]],'Each termination must reserve O#2');
            await button('预览 slab');
          }
          await button('应用修改');
       }
       await wait('expanded','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
       await atomTableTab();
       const expanded=await atoms();
       assert.deepEqual(expanded,['C#1','N#3','C#4','N#5'],mode);
       await click('.swb-atom-table tr[data-deleted=true] button[aria-label="还原原子 ID 2"]');
       const restored=['C#1','O#2','N#3','C#4','N#5'];
       assert.deepEqual(await atoms(),restored,mode);
       if(mode==='normal'){
         await set('按子胞筛选','0,0,0');
         assert.equal(await call(()=>document.querySelectorAll('.swb-atom-table tbody tr:not([hidden]) button[data-table-focus^="隐藏:"]').length),3);
         assert.ok(await call(()=>[...document.querySelectorAll('.swb-atom-table tbody tr')].some(row=>
           row.children[1]?.textContent.trim()==='2' && row.children[2]?.textContent.trim()==='O')),
           'The restored O#2 must remain in the [0,0,0] subcell filter.');
       }
       await button('撤销');assert.deepEqual(await atoms(),expanded,mode);
       await button('重做');assert.deepEqual(await atoms(),restored,mode);
       await clickText('.swb [role=tab]','导出');await set('格式','extxyz');await button('导出');
       if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
       await wait('saved','fixture.ids.saves.at(-1)?.format==="extxyz"');
       const exported=await call(()=>{
          const {saves,source,parseStructure}=fixture.ids;
          const labels=f=>f.atoms.map(a=>a.element+'#'+a.id);
          return [saves.length,labels(parseStructure(saves[0].text,'extxyz').getFrame(0)),labels(source.getFrame(0))];
       });
       assert.deepEqual(exported,[1,restored,['C#1','O#2','N#3']],mode);
    }finally{await cdp.eval('fixture.ids.close();delete fixture.ids;true');}
  }
  console.log('PASS: deleted ID reservation for matrix, slab, terminations and ordinary expansion; undo, redo, ExtXYZ restore, legacy collision.');
};
