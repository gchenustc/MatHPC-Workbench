'use strict';
// Disposable browser profile. All structures, settings and files are local fixtures.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,show,push,prop,set,fit,library,upload}=require('./potential-live-driver.cjs')(driver);
  const ready=()=>wait('valid task','document.querySelector('+q(selector('calculate'))+')?.disabled===false');
  const locate=key=>call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector(key));
  const print=key=>prop(key,'textContent');
  const openSection=key=>call(s=>{for(let e=document.querySelector(s);e;e=e.parentElement)if(e.tagName==='DETAILS')e.open=true;},selector(key));
  const load=async(name,body)=>{
    await call((s,name,body)=>{
      const data=new DataTransfer(),input=document.querySelector(s);
      data.items.add(new File([body],name));
      input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector('potentialInput'),name,body);
    await show(selector('pickConstraints'));
  };
  await wait('home','!!document.querySelector("#homePotential")');
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await size(1360,870);
  await click('#homePotential');await show(selector('demo-nep89'));
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await click(library('use-nep89'));await show(selector('demo-nep89'));
  await load('Si.xyz','1\nSite\nSi 0 0 0\n');
  await push('pickConstraints');await show(selector('ruleRows'));
  assert.equal(await prop('task'),'relax');
  assert.ok(await prop('calculate','disabled'));
  await locate('structurePreview');await fit('');
  const {x,y}=await call(s=>{const r=document.querySelector(s).getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};},selector('structurePreview'));
  const pick=async()=>{
    for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',
      {type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
  };
  await pick();assert.equal(await prop('ruleRows'),'1');assert.match(await print('pickedConstraintRows'),/Si 1/);
  await pick();assert.equal(await prop('ruleRows'),'');
  await push('ruleCancel');
  await openSection('fixed');await set('fixed','1 z');await set('internalLocks','1 2');
  await push('clearStructure');await push('demo-nep89');await ready();
  assert.equal(await prop('fixed'),'');assert.equal(await prop('internalLocks'),'');
  await push('pickConstraints');await show(selector('ruleKind'));
  assert.equal(await prop('ruleKind','length'),16);
  await set('ruleKind','groupGap');await set('ruleRows','1');await set('ruleOther','1');
  await push('ruleSave');assert.ok(await print('ruleError'));
  await set('ruleOther','2');assert.match(await print('ruleValue'),/1\.905/);
  await set('ruleMode','spring');await set('ruleTarget','1.9');await set('ruleK','-1');
  await push('ruleSave');assert.ok(await print('ruleError'));
  await set('ruleK','1');await push('ruleSave');await ready();
  await push('ruleEdit');assert.equal(await prop('ruleOther'),'2');await push('ruleCancel');
  await set('task','md');await set('ensemble','npt');assert.ok(await prop('calculate','disabled'));
  assert.match(await print('taskCheck'),/NVE.*NVT/);
  await set('task','relax');await push('ruleDelete');await push('ruleAdd');
  await set('ruleKind','combo');await set('ruleFormula','window.prompt(1)');
  await push('ruleSave');assert.ok(await print('ruleError'));
  await set('ruleFormula','d(2,1)');assert.match(await print('ruleValue'),/1\.905/);
  await set('ruleKind','distance');await set('ruleRows','2 1');await set('ruleMode','scan');
  assert.match(await print('pickedConstraintRows'),/C 2 → Si 1/);
  await set('ruleLo','1.91');await set('ruleHi','1.9');await set('rulePoints','3');await set('steps','3');
  await locate('ruleDraft');await fit('27-potential-constraint');
  await size(390,700);await locate('ruleDraft');await fit('28-potential-constraint-phone');
  await size(1080,760);await push('ruleSave');await ready();await push('calculate');
  await show(selector('saveResult'),90000);await openSection('dataKey');
  assert.match(await prop('resultCurve'),/^constraint_scan\.[35]$/);
  await set('resultCurve','constraint_a.3');
  await openSection('studyTable');await set('studyTable','constraint_scan');
  await push('jumpFrame');
  await fit('30-potential-scan');
  await set('dataKey','constraint_scan');await push('saveDat');
  await wait('constraint scan DAT','fixture.saves.at(-1)?.text.includes("target_A")');
  await push('pw-home');await push('ruleAdd');
  await set('ruleRows','1');await push('ruleContinue');
  assert.equal(await prop('ruleRows'),'');
  await set('ruleKind','distance');await set('ruleRows','1, 2');await push('ruleSave');
  assert.equal(await prop('calculate','disabled'),true);
  assert.match(await print('taskCheck'),/#1.*#3/);
  const third=selector('ruleList')+' .pw-rule-item:nth-child(3) ';
  await click(third+'[data-rs=ruleEnabled]');await ready();
  assert.match(await print('ruleCount'),/2 \/ 3/);
  await click(third+'[data-rs=ruleEdit]');await set('ruleMode','spring');
  await set('ruleTarget','1.905');await set('ruleK','2');await push('ruleSave');
  assert.equal(await call(s=>document.querySelector(s).checked,third+'[data-rs=ruleEnabled]'),false);
  await click(third+'[data-rs=ruleEnabled]');await ready();
  assert.match(await print('ruleCount'),/3 \/ 3/);
  await locate('ruleList');await fit('31-potential-multi');
  await push('calculate');await show(selector('saveResult'),90000);
  await openSection('dataKey');
  await push('showConditions');
  const conditions='dialog.pw-run-details[open]',raw=conditions+' [data-rs=rawSettings]';
  await show(conditions+' [data-rs=runConditions]');
  const summary=await call(s=>Object.fromEntries([...document.querySelectorAll(s+' dt')].map(n=>[n.textContent,n.nextElementSibling.textContent])),conditions);
  assert.equal(summary['自定义规则'],'3');
  await fit('34-constraints-zh');
  const detail=conditions+' [data-rs=constraintDetails]',copy=detail+' [data-rs=copyConstraints]';
  assert.equal(await call(s=>document.querySelector(s).open,detail),false);
  await call(s=>document.querySelector(s+'>summary').focus(),detail);
  for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32});
  assert.equal(await call(s=>document.querySelector(s).open,detail),true);
  await show(copy);
  const records=await call(s=>[...document.querySelectorAll(s+' dl>div')].map(row=>[row.firstChild.textContent,row.lastChild.textContent]),detail);
  assert.deepEqual(records.map(row=>row[0]),['#1 距离','#2 固定位置或分量','#3 距离']);
  assert.match(records[0][1],/原子 2 → 1.*1\.91 → 1\.9 Å.*3 点/);
  assert.match(records[1][1],/原子 1.*结构 XYZ.*保持当前/);
  assert.match(records[2][1],/原子 1 → 2.*1\.905 Å.*2 eV\/Å²/);
  await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),detail);
  await fit('35-constraints-zh');
  // Never touch the system clipboard. Exercise both successful and denied writes.
  await call(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async value=>{window.ruleCopy=value;}
  }})&&true);
  await click(copy);
  await wait('copied constraint text','!!window.ruleCopy');
  const expected=['自定义规则',...records.map(row=>row.join(' · '))].join('\n');
  assert.equal(await cdp.eval('window.ruleCopy'),expected);
  await call(()=>{navigator.clipboard.writeText=async()=>{throw Error('fixture denial');};});
  await size(390,690);
  await click(copy);
  const manual=detail+' [data-rs=constraintCopyText]';
  await show(manual);
  const selected=await call(s=>{
    const area=document.querySelector(s);
    return [area.readOnly,document.activeElement===area,area.value.slice(area.selectionStart,area.selectionEnd)];
  },manual);
  assert.deepEqual(selected,[true,true,expected]);
  await fit('35-constraints-manual');
  await call(()=>{delete navigator.clipboard;delete window.ruleCopy;});
  await size(1080,760);
  await click(detail+'>summary');
  await click(raw+'>summary');await show(raw+' pre.pw-code');
  const activeRules=await call(s=>JSON.parse(document.querySelector(s+' pre.pw-code').textContent).rules,raw);
  assert.deepEqual(activeRules.map(x=>x.mode),['scan','hold','spring']);
  await click(conditions+' [data-rs=closeConditions]');await show(selector('dataKey'));
  const offline=require('./potential-offline-settings-live.cjs'),html=await offline.capture(driver);
  await set('dataKey','restraint_forces');await push('saveDat');
  await wait('additive forces','fixture.saves.at(-1)?.text.includes("fx_eV_A")');
  await push('pw-home');await push('clearStructure');await push('demo-nep89');
  assert.equal(await print('ruleList'),'');
  // A fresh two-site NEP89 NVE run. Use the exported values as an independent
  // reference for the diagnostic and distinguish it from the raw thermo series.
  await set('task','md');await set('ensemble','nve');await set('steps',8);await set('dt',.25);await set('initialK',300);
  await push('pickConstraints');await show(selector('ruleKind'));
  await set('ruleKind','distance');await set('ruleRows','1, 2');await set('ruleMode','spring');
  await set('ruleTarget','1.7');await set('ruleK',4);await push('ruleSave');await ready();
  await push('calculate');await show(selector('saveResult'),90000);await openSection('dataKey');
  const readDat=async key=>{
    const n=await cdp.eval('fixture.saves.length');
    await set('dataKey',key);await push('saveDat');
    await wait(key+' DAT','fixture.saves.length>'+n);
    const [header,...rows]=(await cdp.eval('fixture.saves.at(-1).text')).trim().split('\n');
    const columns=header.slice(2).split('\t');
    assert.equal(rows.length,9);
    return rows.map(row=>Object.fromEntries(row.split('\t').map((v,i)=>[columns[i],Number(v)])));
  };
  const rawMd=await readDat('thermo'),rattle=await readDat('rattle');
  const extended=rattle.map((r,i)=>{
    assert.equal(r.frame,i);assert.equal(rawMd[i].frame,i);
    const total=rawMd[i].total_eV+r.restraint_eV;
    assert.ok(Math.abs(total-r.extended_total_eV)<1e-10);
    return total;
  });
  const offsets=extended.map(v=>500*Math.abs(v-extended[0])); // eV to meV per site
  const peak=Math.max(...offsets),rawPeak=Math.max(...rawMd.map(r=>500*Math.abs(r.change_eV)));
  assert.ok(peak>0&&peak<rawPeak/2,JSON.stringify({peak,rawPeak}));
  const curves=await call(s=>Object.fromEntries([...document.querySelector(s).options].map(o=>[o.value,o.text])),selector('resultCurve'));
  assert.match(curves.totalEnergy,/不含约束能/);assert.match(curves.energyDrift,/不含约束能/);
  for(const [label,value] of [['含约束能的总能量',extended[1]],['含约束能的能量变化',extended[1]-extended[0]]]){
    const key=Object.keys(curves).find(k=>curves[k].includes(label));
    assert.ok(key,label);await set('resultCurve',key);
    assert.equal(await prop('resultCurve'),key);
    await show(selector('potentialPlot'));
    await call(s=>document.querySelector(s).focus(),selector('potentialPlot'));
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    assert.equal(await prop('resultSeek'),'1');
    const readout=await print('potentialPlot-readout');
    assert.equal(Number(readout.split(' · ').at(-1)),Number(value.toPrecision(8)),readout);
  }
  await push('stabilityCheck');
  const check=k=>'.pw-checks[open] [data-rs="'+k+'"]';
  const checkText=k=>call(s=>document.querySelector(s).textContent,check(k));
  await show(check('metric-energy'));
  assert.match(await checkText('metric-energy'),/NVE 最大偏移（含约束能）.*meV\/atom/);
  const limit=value=>call((s,v)=>{const node=document.querySelector(s);node.value=v;node.dispatchEvent(new Event('input'));},check('limit-energy'),value);
  await limit(peak/2);assert.match(await checkText('state-energy'),/超限/);
  await limit((peak+rawPeak)/2);assert.match(await checkText('state-energy'),/限内.*9\/9/);
  await click(check('extreme-energy-high'));assert.equal(+await prop('resultSeek'),offsets.indexOf(peak));
  const springHtml=await offline.capture(driver);
  assert.match(springHtml,/<figcaption>含约束能的总能量 /);
  assert.match(springHtml,/<figcaption>含约束能的能量变化 /);
  console.log('PASS restrained NVE stability limits, peak frame, raw and extended curves and report.',{peak,rawPeak});
  await push('close');await cdp.eval('window.rdtLocale.setLanguage("en")');
  await call(async()=>{
    const {showQuickPotential}=await import('./structure/potential-quick.mjs');
    const {checkFrame}=await import('./structure/potential-check.mjs');
    const frame=checkFrame('nep89');frame.atoms[1].movable=[true,true,false];
    window.initialConstraintSource=frame;
    window.constraintsBefore=JSON.stringify(frame);
    showQuickPotential({doc:document,frame,selectedIndices:[1,0],lockBasis:'lattice',
      onApply:copy=>{window.constraintOutput=copy;}});
  });
  await show(selector('pickConstraints'));await push('pickConstraints');await show(selector('ruleKind'));
  assert.equal(await prop('ruleRows'),'2, 1');
  assert.equal(await prop('lockBasis'),'lattice');
  assert.equal(await call(s=>document.querySelector(s+' option[value=scan]').disabled,selector('ruleMode')),true);
  await set('ruleKind','distance');await locate('ruleDraft');await fit('29-potential-constraint-en');
  await push('ruleSave');await set('steps','3');await ready();
  // A retry creates a new standalone job. Only this editor should be able to
  // apply that result. Cancel in the enqueue turn so this never races a worker.
  await call(()=>{
    const active=document.querySelector('.pw-workbench[open]');
    active.querySelector('[data-rs=calculate]').click();
    active.querySelector('[data-rs=job-queued] [data-rs=cancelJob]').click();
  });
  await show(selector('resumeJob'));await push('resumeJob');
  await show(selector('saveResult'),90000);
  assert.equal(await call(s=>!!document.querySelector(s)?.getClientRects().length,selector('applyResult')),true,'retry can return a copy to its calling editor');
  await push('showConditions');await show(detail+'>summary');await click(detail+'>summary');
  await size(390,690);
  await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),detail);
  const result=await call(s=>document.querySelector(s).innerText,detail);
  assert.match(result,/Sites 2 → 1/);
  assert.match(result,/Fractional c/);
  await fit('35-constraints-en');
  await click(conditions+' [data-rs=closeConditions]');await size(1080,760);
  await push('applyResult');
  await wait('applied copy','!!window.constraintOutput');
  assert.equal(await cdp.eval('window.initialConstraintSource!==window.constraintOutput && window.constraintOutput.atoms[1].movable[2]===false'),true);
  assert.equal(await cdp.eval('JSON.stringify(window.initialConstraintSource)===window.constraintsBefore'),true);
  if(await cdp.eval('!!document.querySelector(\'dialog.pw-workbench[open]\')'))await push('close');
  // Even an identical structure in a new editor cannot inherit a different
  // editor's apply callback, including when it restarts the old cancelled job.
  await call(async()=>{
    const {showQuickPotential}=await import('./structure/potential-quick.mjs');
    showQuickPotential({doc:document,frame:structuredClone(window.initialConstraintSource),
      onApply:()=>{throw Error('unexpected cross-editor apply');}});
  });
  await show(selector('pw-jobs'));await push('pw-jobs');
  await show(selector('resumeJob'));await push('resumeJob');await show(selector('saveResult'),90000);
  assert.equal(await call(s=>!!document.querySelector(s),selector('applyResult')),false);
  await push('close');
  await offline.verify(driver,html,{constraints:true});
  console.log('PASS ordered 3D picks, constraints, validation, reset, worker scan, quick selection, bilingual layout.');
};
