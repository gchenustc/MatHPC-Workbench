'use strict';
// RDT_DENSE_ELECTRONIC_ONLY=1. Synthetic bytes, real case entry, workers and rendered SVG.
module.exports=async({cdp,f,wait,clickText,assert,sid,root,electronicFiles})=>{
 const q=JSON.stringify;
 await wait('home','!!document.querySelector("#downloadsHome")');
 for(const [name,value] of Object.entries(electronicFiles)) f.files.set(name,value);
 const header=['2 2 1 2','1 1 1 1 1','300','CAR','manual'];
 const dos=[...header,'6.5 -6.5 13001 0 1'];
 for(let i=0;i<13001;i++)dos.push([(i-6500)/1000,i===6501?80:0,i===6501?40:0,i>=6501?.08:0,i>=6501?.04:0].join(' '));
 const eig=[...header,'2 241 480'];
 const tails=Array.from({length:478},(_,j)=>[j+3,10+j/10,10+j/10,0,0].join(' ')).join('\n');
 for(let i=0;i<241;i++)eig.push('',(i/480)+' 0 0 '+1/241,'1 -1 -1.2 1 1','2 '+(i===121?0:2)+' 2.2 0 0',tails);
 f.files.set(root+'/DOSCAR',dos.join('\n')+'\n');
 f.files.set(root+'/EIGENVAL',eig.join('\n')+'\n');
 f.files.set(root+'/KPOINTS','line\n241\nline\nreciprocal\n0 0 0 ! G\n0.5 0 0 ! X\n');

 await cdp.eval('(()=>{const original=URL.createObjectURL; window.plots=new Map(); URL.createObjectURL=blob=>{const url=original(blob); if(blob.type.includes("svg")) plots.set(url,blob);return url;};})()');
 await cdp.eval('openCase('+q(sid)+','+q(root)+')');
 await wait('electronic shortcut','[...document.querySelectorAll(".rdt-case button")].some(b=>b.textContent==="能带与态密度")');
 await clickText('.rdt-case button','能带与态密度');
 const ebutton=label=>clickText('.electronic button',label);
 const efield=label=>'[...document.querySelectorAll(".electronic label")].find(n=>n.firstElementChild?.textContent==='+q(label)+')?.control';
 const eset=(label,value)=>cdp.eval('(()=>{const n='+efield(label)+';n.value='+q(String(value))+';n.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await wait('joint plot','document.querySelector(".electronic-preview")?.naturalWidth>0 && document.querySelector(".electronic-summary").textContent.includes("241")',22000);
 const preview='document.querySelector(".electronic-preview").src';
 const range=async(min,max)=>{
  const url=await cdp.eval(preview);
  await eset('起始能量 (eV)',min);await eset('结束能量 (eV)',max);
  await wait('rerender',preview+'!=='+q(url)+' && document.querySelector(".electronic-preview").naturalWidth>0');
  return await cdp.eval('('+ (async()=>{
    const svg=await plots.get(document.querySelector('.electronic-preview').src).text();
    const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
    const paths=id=>Array.from(doc.querySelectorAll('g[clip-path="url(#'+id+')"] path'),path=>path.getAttribute('d'));
    const xy=(d,i)=>[...d.matchAll(/[ML]([0-9.-]+)\s+([0-9.-]+)/g)].map(v=>Number(v[i]));
    const dos=paths('ed').map(d=>[Math.min(...xy(d,1)),Math.max(...xy(d,1))]);
    const bands=paths('eb').map(d=>[...new Set(xy(d,2))].slice(0,10));
    return {dos,bands,summary:document.querySelector('.electronic-summary').textContent};
  })+')()');
 };
 const full=await range(-1.3,2.3),narrow=await range(0,.002);
 assert.match(full.summary,/1 eV · VBM -1 eV · CBM 0 eV/);
 // 1100x700 plot, [-1.3,2.3] eV: zero maps to y=424.26 px.
 assert.ok(full.bands[0].includes(424.26),'the CBM at k122 must be on the actual band line');
 for (const pane of [full,narrow]) {
  const [up,down]=pane.dos.filter(([min])=>Number.isFinite(min));
  assert.ok(up[1]-up[0]>190 && down[1]-down[0]>95,'both spin peaks must survive zoom');
 }
 await ebutton('导出 DOS DAT');
 await wait('DOS saved','window.fixture.saves.at(-1)?.name.endsWith("-dos.dat")');
 const dat=await cdp.eval('window.fixture.saves.at(-1).text');
 assert.match(dat,/\tup\t0\.001\t0\.001\t80\t80\t/);
 assert.match(dat,/\tdown\t0\.001\t0\.001\t40\t-40\t/);
 assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
 console.log('PASS: dense VASP joint preview, CBM line, zoomed spin peaks, unmodified raw DOS DAT');

 const ref=root+'/scf/OUTCAR',original=f.files.get(ref);
 const read=async()=>{
  await ebutton('读取费米能');
  await wait('Fermi read finished','![...document.querySelectorAll(".electronic button")].find(b=>b.textContent==="读取费米能").disabled');
 };
 const exported=async()=>{
  const count=await cdp.eval('window.fixture.saves.length');
  await ebutton('导出 DOS DAT');
  await wait('DOS reference DAT','window.fixture.saves.length>'+count);
  return cdp.eval('window.fixture.saves.at(-1).text.split("\\n")[0]');
 };
 const available='![...document.querySelectorAll(".electronic button")].find(b=>b.textContent==="导出 DOS DAT").disabled';
 await eset('能量参考','file');await eset('参考文件',ref);
 await wait('reference control visible','!'+efield('参考文件')+'.parentElement.hidden');
 await read();
 assert.match(await exported(),/energy_reference_eV=0\.95; source=\/fixture\/scf\/OUTCAR · 第 3 行/);
 const broken=original+' --- Iteration 1( 2) ---\n E-fermi : ******** XC(G=0): -0.5\n';
 f.files.set(ref,broken);await read();
 assert.equal(await cdp.eval(available),false,'broken latest value must not shift or export data');
 assert.match(await cdp.eval('document.querySelector(".electronic .vout-status").textContent'),/OUTCAR.*第 5 行.*费米能/);
 assert.equal(await cdp.eval('document.querySelector(".electronic-preview").hidden'),true);
 await eset('能量参考','raw');await wait('raw reference enabled',available);
 assert.match(await exported(),/energy_reference_eV=0; source=unshifted/);
 await eset('能量参考','manual');await eset('参考能量 (eV)',.001);
 await wait('manual offset displayed','document.querySelector(".electronic").innerText.includes("E₀ = 0.001 eV")');
 assert.match(await exported(),/energy_reference_eV=0\.001; source=自定义/);
 f.files.set(ref,broken+' Fermi energy : -1.25D+00 eV\n');
 await eset('能量参考','file');
 await wait('reference control restored','!'+efield('参考文件')+'.parentElement.hidden');
 await read();
 assert.match(await exported(),/energy_reference_eV=-1\.25; source=\/fixture\/scf\/OUTCAR · 第 6 行/);
 assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
 console.log('PASS: damaged final OUTCAR Fermi record blocks alignment; raw, manual and repaired DAT provenance verified');

 // Change language with an active DOSCAR and an unsaved integration interval.
 // Check the actual SVG as well as labels, without initiating a second read.
 await clickText('.electronic summary','DOS 区间积分');
 await eset('积分区间名称','A · 窗口');await eset('积分起点 (eV)',0);await eset('积分终点 (eV)',.002);
 const switchLanguage=async lang=>{
  const before=await cdp.eval(preview);
  await cdp.eval('rdtLocale.setLanguage('+q(lang)+')');
  await wait('localized SVG '+lang,preview+'!=='+q(before)+' && document.querySelector(".electronic-preview").naturalWidth>0');
 };
 const svgText=()=>cdp.eval('plots.get('+preview+').text()');
 const reads=()=>f.calls.filter(c=>c.action==='structureChunk').length,initialReads=reads();
 await switchLanguage('en');
 assert.equal(await cdp.eval(efield('Integration start (eV)')+'?.value'),'0');
 assert.equal(await cdp.eval(efield('Integration end (eV)')+'?.value'),'0.002');
 assert.equal(await cdp.eval(efield('Integration range name')+'?.value'),'A · 窗口');
 assert.equal(await cdp.eval(efield('DOS type')+'?.querySelector("option[value=integral]").textContent'),'Integrated DOS');
 assert.match(await svgText(),/States \/ eV \/ cell/);
 await eset('DOS type','integral');
 await wait('integrated curve heading','document.querySelector(".electronic-dos-curve summary").innerText.includes("Integrated DOS")');
 assert.match(await svgText(),/>Integrated DOS</);
 assert.match(await svgText(),/States \/ cell/);
 await switchLanguage('zh-CN');
 assert.equal(await cdp.eval(efield('DOS 类型')+'.value'),'integral');
 assert.equal(await cdp.eval(efield('积分区间名称')+'.value'),'A · 窗口');
 assert.match(await svgText(),/>积分 DOS</);
 assert.equal(reads(),initialReads);
 assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
 console.log('PASS localized DOS and integrated DOS in controls and SVG, preserved interval and source');
};
