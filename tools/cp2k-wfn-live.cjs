'use strict';

// Four runs of the same synthetic project. Only the first fell back, even
// though it subsequently converged. The timing report is run-level evidence.
module.exports=async function({cdp,f,wait,assert,click,clickText,set,sid,root,cp2kFiles,saves}) {
  const start=[' **** PROGRAM STARTED AT 2026-10-09',' CP2K| version string: CP2K version 2026.2',
    ' GLOBAL| Run type ENERGY',' GLOBAL| Project name 检查'];
  const ask=' SCF PARAMETERS           Density guess:             RESTART';
  const warning=[
    ' *** WARNING in qs_initial_guess.F:308 :: User requested to restart the  ***',
    ' *** wavefunction from the file named:                                  ***',
    ' ***       private/早期.wfn. This file does not exist. Please check      ***',
    ' *** the value of the keyword WFN_RESTART_FILE_NAME. Calculation continues ***',
    ' *** using ATOMIC GUESS.                                                ***'];
  const scf=[' SCF WAVEFUNCTION OPTIMIZATION',' Step     Update method      Time    Convergence         Total energy    Change',
    ' -------------------------------------------',' 1 NoMix/Diag. 0.15E+00  0.1  1e-7  -3  -1e-4',
    ' *** SCF run converged in 1 steps ***',' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -3'];
  const end=' **** PROGRAM ENDED AT 2026-10-09';
  const calls=[' SUBROUTINE                CALLS ASD  SELF TIME   TOTAL TIME',' read_mo_set_from_restart  1  6.0  0.1  0.1  0.2  0.2'];
  const log=root+'/wfn-check.out';
  const md=[1,2].flatMap(i=>[...scf,' MD| Step number    '+i,' MD| Time [fs]    '+i,
    ' MD| Potential energy [hartree]    -3   -3',' MD| *******']);
  const all=[[...start.map(line=>line.replace('type ENERGY','type MD')),ask,...warning,...md,end],[...start,ask,...scf,...calls,end],
    [...start,ask,...scf,end],[...start,ask.replace('RESTART','ATOMIC'),...scf,end]];
  const write=lines=>{cp2kFiles[log]=[...lines,''].join('\r\n');f.files.set(log,cp2kFiles[log]);};
  write(all.flat());
  const side=root+'/wfn-readback.ener';
  cp2kFiles[side]='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n1 1 .25 303 -3 -2.71 1\n2 2 .24 305 -3 -2.63 1\n';
  f.files.set(side,cp2kFiles[side]);
  const main='.cp2k-output',card=main+' .cp2k-wfn',q=JSON.stringify;
  const view='document.querySelector('+q(card)+')';
  const txt=selector=>cdp.eval('document.querySelector('+q(selector)+').textContent');
  const ready=()=>wait('CP2K WFN analysis ready','!!document.querySelector(".cp2k-output .review-results:enabled")');
  const has=(label,scope=card)=>wait(label,'document.querySelector('+q(scope)+')?.textContent.includes('+q(label)+')');
  const dat=async label=>{
    const before=(await saves()).length;
    await clickText(main+' button',label);
    await wait(label,'fixture.saves.length>'+before);
    return (await saves()).at(-1).text;
  };
  const segment=async i=>{await set('运行段',i,main);await ready();};
  const plain=async()=>{
    assert.ok(await cdp.eval(view+'.hidden'));
    assert.equal(await txt(card),'');
    assert.doesNotMatch(await dat('导出全部列 DAT'),/WFN run evidence/);
  };
  await wait('overview','!!document.querySelector("#downloadsHome")');
  await cdp.eval('openDir('+q(sid)+','+q(root)+',false)');
  await wait('synthetic log','[...document.querySelectorAll("#fileList .fileName")].some(n=>n.textContent==="wfn-check.out")');
  await cdp.eval('[...document.querySelectorAll("#fileList .file")].find(n=>n.querySelector(".fileName").textContent==="wfn-check.out").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))');
  await click('#cp2kFile');await ready();
  await has('已改用原子初猜',card+' summary');
  assert.equal(await cdp.eval(view+'.open'),false);
  assert.equal(await cdp.eval(view+'.querySelectorAll("pre").length'),0);
  await cdp.eval(view+'.querySelector("summary").focus()');
  for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'&&{text:'\r'})});
  await has('private/早期.wfn');await has('Density guess:');await has('第 6–10 行');
  assert.equal(await cdp.eval(view+'.dataset.status'),'warn');
  assert.equal(await cdp.eval(view+'.querySelector("pre").textContent.replaceAll("\\r","")'),warning.join('\n'));
  await cdp.eval('window.rdtLocale.setLanguage("en")');
  await has('Fell back to an atomic guess');await has('Lines 6–10');await has('private/早期.wfn');
  await click(main+' .review-results');
  await has('Wavefunction restart','.result-review');
  assert.match(await txt('.result-review'),/Unconverged SCF results 0 \/ 2/);
  await click('.result-review button');
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await has('第 6–10 行');
  for (const label of ['导出全部列 DAT','导出当前曲线 DAT','导出可见区间 DAT']) {
    if (label==='导出可见区间 DAT') {
      const rect=await cdp.eval('(()=>{const c=document.querySelector(".cp2k-output .vout-chart > canvas");c.scrollIntoView({block:"center"});return c.getBoundingClientRect().toJSON()})()');
      const drag=(type,x,buttons)=>cdp.send('Input.dispatchMouseEvent',{type,x,y:rect.y+Math.min(65,rect.height/2),button:'left',buttons,clickCount:1});
      await drag('mousePressed',rect.x+rect.width*.58,1);
      await drag('mouseMoved',rect.x+35,1);
      await drag('mouseReleased',rect.x+35,0);
    }
    const raw=await dat(label);
    if (label==='导出可见区间 DAT') assert.match(raw,/^# visible /m);
    assert.match(raw,/^# .*atomic_fallback first lines 6-10 count 1/m);
    assert.doesNotMatch(raw,/早期|\.wfn|read_mo_set_from_restart/);
  }
  await click(main+' .cp2k-scf-inspector summary');
  await has('1 次迭代',main+' .cp2k-scf-inspector');
  const raw=await dat('导出 SCF DAT');
  assert.match(raw,/# primary segment 1\n# WFN run evidence restart_requested line 5/);
  assert.match(raw,/# WFN run evidence atomic_fallback first lines 6-10 count 1/);
  assert.match(raw,/\n1\t1\tNoMix/);assert.doesNotMatch(raw,/早期|\.wfn/);
  await set('同目录文件','wfn-readback.ener',main);
  await clickText(main+' button','读取配套文件');await ready();
  const companion=await cdp.eval('[...document.querySelectorAll(".cp2k-output .vout-chart-head option")].find(o=>o.textContent==="wfn-readback.ener")?.value');
  assert.match(companion,/^file:/);
  await set('数据组',companion,main);await plain();
  await set('数据组','steps',main);await has('已改用原子初猜');
  await click(card+' summary');await has('private/早期.wfn');
  await segment(1);await has('已记录波函数读取调用');
  assert.equal(await cdp.eval(view+'.open'),false);
  assert.doesNotMatch(await txt(card),/早期|改用原子初猜/);
  await click(card+' summary');await has('read_mo_set_from_restart');
  assert.equal(await cdp.eval(view+'.dataset.status'),'info');
  const called=await dat('导出全部列 DAT');
  assert.match(called,/read_mo_set_from_restart/);assert.doesNotMatch(called,/atomic_fallback|早期/);
  await segment(2);await has('仅见波函数重启请求');
  assert.doesNotMatch(await dat('导出全部列 DAT'),/read_mo_set_from_restart|atomic_fallback/);
  await segment(3);await plain();
  // Simulate a slow warning read, then change runs before the read resolves.
  await segment(0);
  const reads=()=>f.calls.filter(c=>c.action==='structureChunk' && c.args.path===log).length;
  const before=reads();f.deferRpc('structureChunk',log);
  try {
    await click(card+' summary');await has('正在读取原文');
    for(let i=0;i<100 && reads()===before;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(reads()>before,'the delayed source request reached the fixture');
    await segment(1);await has('已记录波函数读取调用');
    assert.equal(await cdp.eval(view+'.open'),false);
  } finally {f.releaseRpc();}
  await click(card+' summary');await has('read_mo_set_from_restart');
  assert.doesNotMatch(await txt(card),/早期|ATOMIC GUESS/);
  await segment(0);await has('已改用原子初猜');
  await click(card+' summary');await has('private/早期.wfn');
  write(all[3]);
  await clickText(main+' button','刷新');await ready();
  await plain();
  console.log('CP2K WFN · 4 runs, keyboard, bilingual source, review, SCF and curve DAT, separate companion, delayed read, replaced log verified');
};
