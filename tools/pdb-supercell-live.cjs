'use strict';
// In-memory PDBs only. Open and export via the workbench; read the bytes back.
module.exports=async ({cdp,wait,assert,button,clickText,set})=>{
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const base='CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n'+
    'HETATM    1  C   MOL     1       9.400   4.000   4.000  1.00  0.00           C  \n'+
    'HETATM    2  O   MOL     1      10.600   4.000   4.000  1.00  0.00           O  \nCONECT    1    2\nEND\n';

  for(const mode of ['normal','matrix','slab','cut','alternate','unlinked']){
    const text=mode==='alternate' ? base.replace(' O   MOL',' O  AMOL').replace('10.600   4.000   4.000  1.00','10.600   4.000   4.000  0.70')
      .replace('CONECT    1    2','HETATM    3  O  BMOL     1      10.700   4.000   4.000  0.30  0.00           O  \nCONECT    1    3') :
      mode==='unlinked' ? base.replace('CONECT    1    2\n','') : base;
    await call(async (text,mode)=>{
      const {mountWorkbench}=await import('/structure/workbench.mjs');
      const {parseStructure}=await import('/structure/index.mjs');
      const host=document.createElement('div');
      document.querySelector('#app').replaceChildren(host);
      const source=parseStructure(text,'pdb');
      const state=fixture.bondPdb={saves:[],source,parseStructure};
      state.close=mountWorkbench(host,{path:'fixture.pdb',sessionKey:'pdb-'+mode,source,
          onClose(){},onExport:x=>{state.saves.push(x);return true;}});
    },text,mode);
    try{
       await wait('opened','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
       if(['normal','alternate','unlinked'].includes(mode)){
          await clickText('.swb [role=tab]','显示');await clickText('.swb [data-work-tool=periodic]','周期镜像');
          await set('a 轴终点',2);
       }else{
          await clickText('.swb summary','晶面建模与矩阵超胞');
          if(mode==='matrix'){
            await set('构建方式','matrix');await set('a′ 中的 a',2);await button('预览矩阵超胞');
          }else{
            await set('切面 h',mode==='cut'?1:0);await set('切面 k',0);await set('切面 l',mode==='cut'?0:1);
            await set('切面偏移（0–1）',0);
            await set('重复层数（晶面周期）',2);await set('总真空厚度 (Å)',8);
            await button('预览 slab');
          }
          await button('应用修改');
       }
       await wait('expanded','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
       if(mode==='normal'){
         await button('撤销');await wait('back to original','fixture.bondPdb.close.currentFrame().atoms.length===2');
         await button('重做');await wait('expanded again','fixture.bondPdb.close.currentFrame().atoms.length===4');
       }
       await clickText('.swb [role=tab]','导出');await set('格式','pdb');await button('导出');
       if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
       await wait('saved','fixture.bondPdb.saves.at(-1)?.format==="pdb"');
       const data=await call(()=>{
         const st=fixture.bondPdb,{text}=st.saves.at(-1),f=st.parseStructure(text,'pdb').getFrame(0);
         const pos=id=>f.atoms.find(a=>a.id===id).position;
         return {original:st.source.getFrame(0).pdbBonds,atoms:f.atoms.length,alt:f.atoms.filter(a=>a.pdb.alt).map(a=>[a.pdb.alt,a.occupancy]),
             links:f.pdbBonds,lengths:f.pdbBonds.map(([i,j])=>Math.hypot(...pos(i).map((x,k)=>{
                 const d=x-pos(j)[k],l=f.cell[k][k];return d-Math.round(d/l)*l;
             })))};
       });
       assert.deepEqual(data.original,mode==='unlinked'?[]:[[1,2]],mode);
       assert.equal(data.atoms,4,mode);
       assert.equal(data.links.length,mode==='unlinked'?0:mode==='cut'?1:2,mode);
       assert.equal(new Set(data.links.flat()).size,2*data.links.length,mode);
       if(mode==='normal')assert.deepEqual(data.links,[[1,4],[2,3]]);
       if(mode==='alternate')assert.deepEqual(data.alt,[['A',.7],['A',.7]]);
       for(const d of data.lengths)assert.ok(Math.abs(d-1.2)<1e-8,mode+' '+d);
       console.log('PASS PDB '+mode+': '+data.atoms+' atoms, '+data.links.length+' explicit links');
    }finally{await cdp.eval('fixture.bondPdb.close();delete fixture.bondPdb;true');}
  }
};
