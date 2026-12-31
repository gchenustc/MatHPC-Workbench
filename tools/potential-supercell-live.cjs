'use strict';
// Only the synthetic crystal, molecule and local test weights are used.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,screenshot,click}=driver;
  const {call,size,selector,show,push,prop,set,library,upload}=require('./potential-live-driver.cjs')(driver);
  const modal='dialog.pw-supercell[open]',key=k=>modal+' [data-rs="'+k+'"]';
  const read=(k,p='textContent')=>call((s,p)=>document.querySelector(s)[p],key(k),p);
  const axis=(k,v)=>call((s,v)=>{
    const x=document.querySelector(s);if(!x||x.disabled)throw Error('Cannot set '+s);
    x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));
  },key('repeat-'+k),v);
  const edit=async()=>{await push('supercell');await show(key('applySupercell'));};
  const apply=async()=>{await click(key('applySupercell'));await wait('close after apply','!document.querySelector("dialog.pw-supercell[open]")');};
  const caption=()=>call(()=>document.querySelector('dialog.pw-workbench[open] .pw-caption').innerText);
  await wait('home','!!document.querySelector("#homePotential")');
  await size(1440,875);
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  assert.match(await call(()=>document.querySelector('#homePotential').title),/配对初速度/);
  await click('#homePotential');await show(selector('demo-nep89'));
  await push('demo-nep89');await edit();
  assert.ok(await read('applySupercell','disabled'));
  for(const v of ['',0,1.5,5001]){
    await axis('a',v);assert.ok(await read('applySupercell','disabled'));
    assert.ok(await read('supercellError'));assert.equal(await read('supercellSummary'),'');
  }
  await axis('a',2);await axis('b',2);
  assert.match(await read('supercellSummary'),/2 → 8 个原子/);
  assert.ok(await read('supercellError','hidden'));
  await screenshot('supercell-setup',modal);
  await apply();assert.match(await caption(),/8 个原子/);
  assert.match(await prop('supercell','textContent'),/2×2×1/);
  await screenshot('supercell-preview','dialog.pw-workbench[open]');
  await edit();await axis('a',1);await click(key('close'));
  assert.match(await caption(),/8 个原子/);
  await edit();assert.equal(await read('repeat-a','value'),'2');await axis('a',1);await apply();
  assert.match(await caption(),/4 个原子/);
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await click(library('use-nep89'));await wait('ready','document.querySelector("[data-rs=calculate]")?.disabled===false');
  await push('calculate');await show(selector('saveResult'),90000);
  const result=await call(async()=>{
    const {potentialQueue}=await import('./structure/potential-queue.mjs');
    const {resultArchive,openResult}=await import('./structure/potential-results.mjs');
    const packet=potentialQueue.jobs.find(j=>j.packet).packet;
    const copy=await openResult(await resultArchive(packet));
    return [copy.rows[0].frame.atoms.length,copy.rows[0].frame.cell,copy.initial.atoms.length];
  });
  assert.deepEqual(result,[4,[[0,2.2,2.2],[4.4,0,4.4],[2.2,2.2,0]],4]);
  await push('pw-home');await set('task','relax');
  await click(selector('constraintSettings')+' >summary');await click('.pw-raw-rules >summary');
  await set('fixed','1 z');await edit();await click(key('supercellReset'));
  assert.ok(await read('applySupercell','disabled'),'a manual rule requires confirmation');
  await click(key('close'));assert.equal(await prop('fixed'),'1 z');
  await edit();await click(key('supercellReset'));await click(key('clearCellConstraints'));
  assert.equal(await read('applySupercell','disabled'),false);await apply();
  assert.equal(await prop('fixed'),'');
  assert.match(await caption(),/2 个原子/);
  await call(s=>{
    const input=document.querySelector(s),d=new DataTransfer();
    for(const a of [5.4,5.5])d.items.add(new File([['Si','1',a+' 0 0','0 5.4 0','0 0 5.4','Si','2','Direct','0 0 0','.25 .25 .25',''].join('\n')],'Si'+a+'.POSCAR'));
    input.files=d.files;input.dispatchEvent(new Event('change'));
  },selector('potentialInput'));
  await wait('two inputs','document.querySelector(".pw-workbench [data-rs=task]")?.value==="batch"');
  await edit();await axis('b',2);assert.match(await read('supercellSummary'),/2 份同步扩胞/);await apply();
  await call(()=>{const x=document.querySelectorAll('dialog.pw-workbench[open] [data-rs=moveSource]');x[1].click();});
  assert.match(await caption(),/4 个原子/);
  await edit();assert.match(await read('supercellSummary'),/5\.5 × 10\.8/);await click(key('close'));
  await push('clearStructure');
  const trajectory=()=>call(s=>{
    const x=document.querySelector(s),dt=new DataTransfer();
    const text=[6,7].map(a=>'2\nLattice="'+a+' 0 0 0 6 0 0 0 6" pbc="T T T"\nSi 1 1 1\nSi 2 2 3\n').join('');
    dt.items.add(new File([text],'test.xyz'));x.files=dt.files;x.dispatchEvent(new Event('change'));
  },selector('potentialInput'));
  await trajectory();await show(selector('inputFrame'));await show(selector('structurePreview'));
  await edit();await axis('a',2);await apply();
  await set('inputFrame',3);await show(selector('structureStatus')+'.rs-problem');
  assert.ok(await prop('calculate','disabled'));
  await set('inputFrame',2);await show(selector('structurePreview'));assert.match(await caption(),/4 个原子/);
  await edit();assert.match(await read('supercellSummary'),/14 × 6 × 6/);await click(key('close'));
  await trajectory();await show(selector('structurePreview'));assert.match(await caption(),/2 个原子/);
  // A new selection starts at 1×1×1. Adding an endpoint or changing how
  // the current files are read must keep the chosen repeat counts.
  const send=(texts,id='potentialInput',name='same.vasp')=>call((s,texts,name)=>{
    const input=document.querySelector(s),dt=new DataTransfer();
    for(const text of texts)dt.items.add(new File([text],name));
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  },selector(id),texts,name);
  const pos='SiC\n1\n12 0 0\n0 12 0\n0 0 12\nSi C\n1 1\nCartesian\n1 1 1\n2 2 2\n';
  const end=pos.replace('2 2 2','2.1 2 2');
  const pairReady=()=>wait('pair loaded','!document.querySelector('+JSON.stringify(selector('swapEnds'))+').disabled');
  const expanded=async()=>{
    assert.match(await prop('supercell','textContent'),/2×1×1/);
    assert.match(await caption(),/4 个原子/);
  };
  await send([pos]);await show(selector('structurePreview'));await set('task','neb');
  await edit();await axis('a',2);await apply();
  await send([end],'secondInput');await pairReady();await expanded();
  await show(selector('dropEndpoint'));
  await push('swapEnds');await expanded();await push('swapEnds');
  await call(s=>{document.querySelector(s).open=true;},selector('endpointDetails'));
  await set('endpointPotim','1.5');await push('applyEndpointInfo');await pairReady();await expanded();
  assert.equal(await prop('calculate','disabled'),false);
  await set('steps',1);await set('images',3);
  await push('calculate');
  await wait('expanded band calculated','import("./structure/potential-queue.mjs").then(m=>m.potentialQueue.jobs.some(j=>j.mode==="neb"&&j.packet))',30000);
  const band=await call(async()=>{
    const {potentialQueue}=await import('./structure/potential-queue.mjs');
    const {resultArchive,openResult}=await import('./structure/potential-results.mjs');
    const packet=potentialQueue.jobs.find(j=>j.mode==='neb').packet;
    const copy=await openResult(await resultArchive(packet));
    return copy.rows.map(({frame})=>[frame.atoms.length,frame.cell[0][0],frame.atoms[1].position[0]]);
  });
  assert.equal(band.length,3);
  assert.deepEqual(band.map(v=>v.slice(0,2)),[[4,24],[4,24],[4,24]]);
  assert.ok(Math.abs(band[0][2]-2)<1e-8&&Math.abs(band[2][2]-2.1)<1e-8,JSON.stringify(band));
  await push('pw-home');await show(selector('dropEndpoint'));
  await push('dropEndpoint');await expanded();assert.ok(await prop('calculate','disabled'));
  await send(['broken'],'secondInput');await show(selector('structureStatus')+'.rs-problem');
  await expanded();await push('dropEndpoint');await expanded();
  await send(['2\nmolecule\nSi 1 1 1\nC 2 2 2\n'],'secondInput','molecule.xyz');
  await pairReady();assert.ok(await prop('calculate','disabled'));
  assert.match(await prop('structureStatus','textContent'),/2×1×1.*超胞/);
  assert.match(await caption(),/4 个原子/);
  await push('dropEndpoint');await expanded();
  await call(s=>{document.querySelector(s).open=true;},selector('structureDetails'));
  await set('structurePotim','1.5');await push('applyStructureInfo');await show(selector('structurePreview'));
  await expanded();
  await send(['2\nmolecule\nSi 1 1 1\nC 2 2 2\n'],'secondInput','molecule.xyz');
  await pairReady();await push('swapEnds');assert.match(await prop('structureStatus','textContent'),/2×1×1.*原胞/);
  await edit();await click(key('supercellReset'));
  assert.equal(await read('applySupercell','disabled'),false,await read('supercellError'));
  await apply();assert.ok(await prop('supercell','hidden'));assert.ok(await prop('structureStatus','hidden'));
  await push('swapEnds');await push('dropEndpoint');assert.match(await caption(),/2 个原子/);
  await edit();await axis('a',2);await apply();await expanded();
  await send([pos]);await show(selector('structurePreview'));assert.match(await caption(),/2 个原子/);
  await push('clearStructure');await push('demo-orbmol');
  assert.ok(await prop('supercell','hidden'));await push('close');
  await cdp.eval('window.rdtLocale.setLanguage("en")');
  assert.match(await call(()=>document.querySelector('#homePotential').title),/attach velocities/);
  await click('#homePotential');await show(selector('demo-nep89'));
  await push('demo-nep89');await edit();await axis('c',3);
  assert.match(await read('supercellSummary'),/2 → 6 atoms/);
  await apply();assert.match(await caption(),/6 atoms/);
  const coordinates='2\npositions\nSi 0 0 0\nSi 2 0 0\n';
  const speeds=(first,second)=>'2\nProperties=species:S:1:pos:R:3:id:I:1:velocity:R:3 velocity_units="Angstrom/fs"\nSi 0 0 0 '+first+' .01 0 0\nSi 2 0 0 '+second+' .02 0 0\n';
  await send([coordinates],'potentialInput','positions.xyz');await show(selector('structurePreview'));
  await call(s=>{document.querySelector(s).open=true;},selector('structureDetails'));
  await send([speeds(2,1)],'velocityFile','companion.xyz');await set('sideUnit','angstrom/fs');
  await push('applyStructureInfo');await show(selector('structureStatus')+'.rs-problem');
  assert.match(await prop('structureStatus','textContent'),/IDs.*row numbers/);
  assert.ok(await prop('calculate','disabled'));assert.ok(await prop('structurePreview','hidden'));
  for(const header of ['Properties=species:S:1:pos:R:3','Lattice="6 0 0 0 6 0 0 0 6" Title="positions"']){
    await send([coordinates.replace('positions',header)],'velocityFile','companion.xyz');
    await push('applyStructureInfo');await show(selector('structureStatus')+'.rs-problem');
    assert.match(await prop('structureStatus','textContent'),/velocity:R:3/);
    assert.ok(await prop('calculate','disabled'));assert.ok(await prop('structurePreview','hidden'));
  }
  await send([speeds(1,2)],'velocityFile','companion.xyz');await push('applyStructureInfo');
  await show(selector('structurePreview'));await show(selector('useVelocities'));
  assert.ok(await prop('structureStatus','hidden'));
  // Adding a second file does not replace the first frame. A constraint
  // bound to the same expanded A must remain when returning to relaxation.
  await send([pos]);await show(selector('structurePreview'));await set('task','relax');
  await edit();await axis('a',2);await apply();
  await click(selector('constraintSettings')+' >summary');await click('.pw-raw-rules >summary');
  await set('fixed','4 z');await set('task','neb');
  await edit();assert.equal(await read('clearCellConstraints','checked'),false);await click(key('close'));
  await send([end],'secondInput');await pairReady();
  await send(['2\nmolecule\nSi 1 1 1\nC 2 2 2\n'],'secondInput','molecule.xyz');
  await pairReady();assert.ok(await prop('calculate','disabled'));
  await send([end],'secondInput');await pairReady();
  await call(s=>{document.querySelector(s).open=true;},selector('endpointDetails'));
  await set('endpointPotim','1.5');await push('applyEndpointInfo');await pairReady();
  await push('dropEndpoint');await set('task','relax');
  assert.equal(await prop('fixed'),'4 z','unchanged A must retain its manual rules');
  await push('close');
  const keypress=async(key,code,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode:code,modifiers});
  };
  const emptyWorkbench=async()=>{
    await show(selector('demo-nep89'));assert.ok(await prop('calculate','disabled'));await push('close');
  };
  await click('#sidebar [data-nav=local]');await show('[data-task=structure] .local-launch');
  await click('[data-task=structure] .local-launch');await show('#localPotentialWorkbench');
  assert.match(await call(()=>document.querySelector('#localPotentialWorkbenchHint').innerText),/attach velocities/);
  await click('#localPotentialWorkbench');await emptyWorkbench();
  await click('#sidebar [data-nav=features]');await show('#featureSearch');
  await call(()=>document.querySelector('#featureSearch').focus());await cdp.send('Input.insertText',{text:'endpoint repeats'});
  const card='[data-feature=energy-calculator]';
  await show(card+' summary');
  if(!await call(s=>document.querySelector(s).open,card))await click(card+' summary');
  await show(card+' button[data-target]');await click(card+' button[data-target]');await emptyWorkbench();
  for(const [lang,query,pattern] of [['en','attach velocities',/supercell and velocities/],['zh-CN','终点扩胞',/超胞与初速度/]]){
    await call(l=>{window.rdtLocale.setLanguage(l);document.activeElement.blur();},lang);
    await keypress('k',75,2);await show('.rdt-quick[open] input');await cdp.send('Input.insertText',{text:query});
    const first='#quickOptions [aria-selected=true]';
    await wait('quick match '+query,'('+pattern+').test(document.querySelector('+JSON.stringify(first)+')?.innerText)');
    await keypress('Enter',13);await emptyWorkbench();
  }
};
