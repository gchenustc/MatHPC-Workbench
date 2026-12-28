'use strict';
module.exports=async driver=>{
  const {click,assert,wait}=driver;
  const {call,show,push,selector,prop,set,size,fit}=require('./potential-live-driver.cjs')(driver);
  const pick=k=>'.pw-model-pick[open] [data-rs="'+k+'"]';
  await push('groupPicker');await show(pick('include-nep89'));
  const disabled=s=>call(s=>document.querySelector(s).disabled,s);
  assert.ok(await disabled(pick('include-nep89')));
  assert.ok(await disabled(pick('include-orbmol')));
  assert.ok(await disabled(pick('applyGroup')));
  await click(pick('include-mattersim'));await click(pick('include-chgnet'));
  assert.equal(await disabled(pick('applyGroup')),false);
  await call(s=>document.querySelector(s).focus(),pick('groupQuery'));
  await driver.cdp.send('Input.insertText',{text:'zzz-no-model'});
  assert.equal(await call(s=>!!document.querySelector(s),pick('include-orbmol')),false);
  assert.equal(await call(s=>document.querySelector(s).checked,pick('include-mattersim')),true,'selected models stay visible');
  for(const type of ['keyDown','keyUp'])await driver.cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',windowsVirtualKeyCode:27});
  await show(pick('include-orbmol'));
  assert.equal(await call(s=>document.querySelector(s).checked,pick('include-mattersim')),true);
  assert.equal(await call(s=>document.querySelector(s).checked,pick('include-chgnet')),true);
  assert.equal(await call(s=>document.activeElement===document.querySelector(s)&&!document.activeElement.value,pick('groupQuery')),true);
  await fit('63-compare-pick');
  await click(pick('applyGroup'));
  assert.match(await prop('calculate','textContent'),/3/);
  await set('model','chgnet');assert.match(await prop('groupLabel','textContent'),/^CHGNet.*MatterSim.*NEP89/i);
  await set('model','nep89');
  await push('calculate');
  await show(selector('groupResults'),120000);
  const entries=()=>call(()=>[...document.querySelectorAll('.pw-comp-item')].map(n=>n.innerText));
  const rows=await entries();console.log('Comparison',rows);
  assert.equal(rows.length,3);
  assert.equal(await call(()=>document.querySelectorAll('.pw-comp-item button').length),3,rows.join(' '));
  assert.equal(await prop('comparisonMetric'),'initialForceRms');
  const width=await call(()=>[...document.querySelectorAll('.pw-comp-fill')].map(n=>n.getBoundingClientRect().width));
  assert.ok(width.every(n=>n<1),'round-off should not fill the chart');
  await set('comparisonMetric','pressure');
  await fit('64-compare-summary');
  async function checkCard(metric,key,member,frame,unit){
    await set('comparisonMetric',metric);
    const from='viewMember-'+member;
    const original=Number(await call(i=>document.querySelectorAll('.pw-comp-measure strong')[i].textContent,member));
    assert.ok(Number.isFinite(original),metric);
    const hint=await prop(from,'title');
    assert.ok(hint.endsWith(' '+frame)&&hint.includes(unit),hint);
    await push(from);await show(selector('saveResult'));
    assert.equal(await prop('resultSeek'),String(frame-1),metric);
    assert.equal(await prop('resultCurve'),key,metric);
    const reading=await prop('potentialPlot-readout','textContent');
    assert.ok(reading.endsWith(' '+unit),reading);
    const val=Number(reading.split(' ').at(-2));
    assert.ok(Math.abs(val-original)<=Math.max(1.e-18,Math.abs(original)*1.e-5),metric+' '+original+' '+reading);
    await push('backGroup');await show(selector('groupResults'));
    assert.equal(await prop('comparisonMetric'),metric);
    assert.equal(await call(()=>document.activeElement.dataset.rs),from);
  }
  await checkCard('lastMaxForce','maxForce',1,1,'eV/Å');
  await checkCard('pressure','pressure',1,1,'GPa');
  await push('pw-jobs');await push('viewComparison');await show(selector('groupResults'));
  await set('comparisonMetric','pressure');
  await size(390,680);await fit('65-compare-phone');
  await size(1360,885);await push('pw-home');await push('groupPicker');await click(pick('clearGroup'));
  assert.ok(await prop('groupLabel','hidden'));
  await set('task','md');await set('ensemble','nve');await set('steps',4);
  await push('groupPicker');await click(pick('include-mattersim'));await click(pick('include-chgnet'));
  await click(pick('applyGroup'));await push('calculate');await show(selector('groupResults'),120000);
  assert.equal((await entries()).length,3);
  assert.equal(await prop('comparisonMetric'),'deltaPerAtom');
  assert.match(await prop('groupResults','textContent'),/零时刻速度.*3 份/);
  await fit('66-compare-md');
  const overlay=k=>'.pw-overlay[open] [data-rs="'+k+'"]';
  const plot=async(metric='delta',picked=false)=>{
    await push('overlayGroup');await show(overlay('groupPlot'));
    assert.equal(await call(s=>document.querySelector(s).value,overlay('traceMetric')),metric);
    assert.equal(await call(()=>document.querySelectorAll('.pw-overlay[open] .ne-key').length),3);
    assert.equal(await disabled(overlay('traceFrame')),!picked);
  };
  const point=async key=>call((s,key)=>document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key})),overlay('groupPlot'),key);
  await plot();
  await point('ArrowRight');await point('ArrowDown');
  assert.match(await call(s=>document.querySelector(s).textContent,overlay('groupPlot-readout')),/MatterSim.*帧 2.*0\.5.*meV/);
  await fit('72-compare-md-plot');
  const editWindow=(k,v)=>call((s,v)=>{
    const control=document.querySelector(s);
    if(!control.getClientRects().length||control.disabled)throw Error('Hidden '+s);
    control.value=v;
    control.dispatchEvent(new Event(control.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },overlay(k),v);
  const windowProp=(k,p='value')=>call((s,p)=>document.querySelector(s)[p],overlay(k),p);
  async function windowCheck(name){
    await click(overlay('windowToggle'));await show(overlay('window-min-0'));
    assert.equal(await windowProp('windowModels','childElementCount'),3);
    assert.equal(await windowProp('windowStart'),'0.5');assert.equal(await windowProp('windowEnd'),'2');
    assert.equal(await windowProp('windowSampling'),'paired');
    assert.match(await windowProp('windowMember-0','innerText'),/4\/4/);
    assert.equal(await disabled(overlay('windowSave')),false);
    await fit(name);
    const wide=await call(()=>[...document.querySelectorAll('.pw-overlay .pw-window, .pw-overlay .pw-window :is(article,button,div,small,b)')]
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    assert.deepEqual(wide,[]);
  }
  async function saveWindow(samples){
    await editWindow('windowFormat',samples?'samples':'summary');
    const n=await driver.cdp.eval('fixture.saves.length');
    await click(overlay('windowSave'));await wait('saved window','fixture.saves.length>'+n);
    const result=await call(()=>fixture.saves.at(-1));
    assert.match(result.name,samples?/samples\.tsv$/:/summary\.tsv$/);
    const [keys,...rows]=result.text.trim().split('\n').map(s=>s.split('\t'));
    return rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]])));
  }
  await windowCheck('49-window-zh');
  await editWindow('windowStart','');
  assert.equal(await windowProp('windowStart','ariaInvalid'),'true');
  assert.ok(await disabled(overlay('windowSave')));assert.equal(await windowProp('windowModels','childElementCount'),0);
  await editWindow('windowStart',1.5);await editWindow('windowEnd',1);
  assert.ok(await disabled(overlay('windowSave')));assert.equal(await windowProp('windowModels','childElementCount'),0);
  await editWindow('windowEnd',1.5);
  assert.match(await windowProp('windowMessage','innerText'),/单点无标准差/);
  await editWindow('windowStart',1);await editWindow('windowSampling','all');
  const sampleRows=await saveWindow(true),statRows=await saveWindow(false);
  assert.equal(statRows.length,3);assert.equal(sampleRows.length,6);
  for(const m of statRows){
    assert.equal(m.sampling,'all_saved');assert.equal(m.used,'2');assert.equal(m.reference_frame,'1');assert.equal(m.unit,'meV/atom');
    const points=sampleRows.filter(r=>r.member===m.member);
    assert.deepEqual(points.map(p=>p.frame),['3','4']);
    const [a,b]=points.map(p=>Number(p.value));
    assert.ok(Math.abs((a+b)/2-m.mean)<1e-10);assert.ok(Math.abs(Math.abs(a-b)/Math.SQRT2-m.sample_sd)<1e-10);
  }
  await click(overlay('windowReset'));assert.equal(await windowProp('windowStart'),'0.5');
  assert.equal(await windowProp('windowEnd'),'2');
  await click(overlay('traceFrame'));await show(selector('saveResult'));assert.equal(await prop('resultSeek'),'1');
  assert.equal(await prop('resultCurve'),'comparison.delta');
  assert.match(await prop('potentialPlot-readout','textContent'),/MatterSim.*帧 2.*meV\/atom/);
  async function checkMemberSeries(model,metric='temperature'){
    assert.equal(await prop('resultCurve'),metric);
    await push('mdPotential');
    const panel='.ne-study[open]';
    await show(panel+' [data-rs=md-summary] strong');
    const [title,count,channel]=await call(s=>{
      const p=document.querySelector(s);
      return [p.querySelector('.rs-heading .rs-sub').textContent,p.querySelector('[data-rs=md-summary] strong').textContent,p.querySelector('[data-rs=md-channel]').value];
    },panel);
    assert.ok(title.includes(model),title);assert.equal(count,'4 / 0');assert.equal(channel,metric);
    await click(panel+' [data-rs=close]');await show(selector('stabilityCheck'));
  }
  await checkMemberSeries('MatterSim','comparison.delta');
  await set('resultCurve','temperature');
  await checkMemberSeries('MatterSim');
  await push('stabilityCheck');
  const checks=k=>'.pw-checks[open] [data-rs="'+k+'"]';
  await show(checks('metric-energy'));
  const limit=value=>call((s,v)=>{const node=document.querySelector(s);node.value=v;node.dispatchEvent(new Event('input'));},checks('limit-energy'),value);
  await limit(-1);assert.match(await call(s=>document.querySelector(s).textContent,checks('checksLimits')),/检查限值/);
  await limit(0);assert.match(await call(s=>document.querySelector(s).textContent,checks('checksLimits')),/超限 1/);
  await limit(.01);await fit('77-stability');
  const orig=await call(s=>document.querySelector(s).textContent,checks('extreme-energy-high'));
  await click(checks('extreme-energy-high'));assert.equal(+await prop('resultSeek')+1,+orig.slice(1));
  const next=k=>'.pw-method-dialog[open] [data-rs="next-'+k+'"]';
  await push('continueFrom');await show(next('velocity'));await fit('78-next-step');
  await size(390,680);await fit('79-next-phone');await click(next('velocity'));
  await show(selector('calculate'));
  assert.equal(await prop('velocityStart'),'velocities');assert.equal(await prop('model'),'mattersim');
  assert.equal(await prop('groupLabel','hidden'),true);
  assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
  await size(1360,885);await set('steps',2);await push('calculate');
  await show(selector('parentResults'),120000);
  const continued=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const derived=q.jobs.find(j=>!j.group&&j.packet?.settings?.parents?.[0]?.model==='mattersim');
    const parent=derived.packet.settings.parents[0];
    const original=q.jobs.find(j=>j.id===parent.job).packet.rows[parent.frame-1];
    const velocities=r=>r.frame.atoms.flatMap(a=>a.velocity);
    const initial=velocities(derived.packet.rows[0]),prior=velocities(original);
    return {model:parent.model,frame:parent.frame,n:initial.length,delta:Math.max(...initial.map((x,i)=>Math.abs(x-prior[i])))};
  });
  assert.equal(continued.model,'mattersim');assert.equal(continued.frame,+orig.slice(1));
  assert.ok(continued.n>0&&continued.delta<1e-10,JSON.stringify(continued));
  await push('pw-jobs');await push('viewComparison');await show(selector('groupResults'));
  await push('pw-home');
  await set('task','single');await push('pw-results');
  const ex=k=>'.pw-export-group[open] [data-rs="'+k+'"]';
  await push('exportGroup');await show(ex('groupTree'));
  await fit('67-compare-export');
  const capture=()=>call(()=>{
    window.previousBridge=window.rdtNative;
    window.rdtNative={...window.rdtNative,saveCp2kArchive:async(name,body,kind)=>{
      const {readStoredArchive}=await import('/structure/batch.mjs');
      const files=readStoredArchive(new Uint8Array(body),{maxEntries:1000});
      const summary=new TextDecoder().decode(files.get('comparison.tsv'));
      window.comparisonFixture={name,kind,paths:[...files.keys()],summary,file:new File([body],name)};
      return {ok:true};
    }};
  });
  await capture();
  await click(ex('saveGroup'));await wait('group archive','!!window.comparisonFixture',45000);
  const info=await call(()=>{const {file,...rest}=window.comparisonFixture;return rest;});
  assert.equal(info.kind,'potential-output');assert.match(info.name,/MatHPC-compare-nve-.*\.zip$/);
  assert.equal(info.paths.filter(p=>p.endsWith('/result.mhresult')).length,3);
  assert.equal(info.paths.filter(p=>p.endsWith('/output/thermo.dat')).length,3);
  assert.ok(info.paths.includes('shared/velocities.dat'));
  assert.match(info.summary,/mattersim/);
  if(process.env.RDT_COMPARISON_SAMPLE){
    const data=await call(async()=>new Uint8Array(await window.comparisonFixture.file.arrayBuffer()).toBase64());
    require('node:fs').writeFileSync(process.env.RDT_COMPARISON_SAMPLE,Buffer.from(data,'base64'));
  }
  await click(ex('close'));await push('close');
  await call(()=>{window.rdtNative=window.previousBridge;window.rdtLocale.setLanguage('en');document.documentElement.dataset.theme='dark';});
  await size(390,680);await click('#homePotential');await show(selector('pw-results'));await push('pw-results');await show(selector('readResult'));
  const upload=bad=>call((s,bad)=>{
    const d=new DataTransfer(),f=document.querySelector(s);
    d.items.add(bad?new File(['invalid'],'broken.zip'):window.comparisonFixture.file);
    f.files=d.files;f.dispatchEvent(new Event('change'));
  },selector('openResultFile'),bad);
  await upload(true);await show(selector('workbenchNote')+'.rs-problem');assert.ok(await prop('readResult','textContent'));
  await upload(false);await show(selector('groupResults'));
  assert.match(await prop('groupResults','textContent'),/Model comparison/);
  assert.equal((await entries()).length,3);
  await fit('68-compare-en-mobile');
  await plot();
  await call(s=>{const sel=document.querySelector(s);sel.value='temperature';sel.dispatchEvent(new Event('change'));},overlay('traceMetric'));
  await point('ArrowRight');await point('ArrowDown');await point('ArrowDown');
  assert.match(await call(s=>document.querySelector(s).textContent,overlay('groupPlot-readout')),/CHGNet.*Frame 2.*0\.5.*K/);
  await fit('73-compare-md-plot-mobile');
  await windowCheck('49-window-en');
  await driver.cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await driver.cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait('close overlay','!document.querySelector(".pw-overlay[open]")');
  assert.equal((await entries()).length,3);
  await push('exportGroup');await show(ex('groupTree'));await fit('69-compare-export-en');
  await click(ex('close'));await plot('temperature',true);
  assert.match(await call(s=>document.querySelector(s).textContent,overlay('groupPlot-readout')),/CHGNet.*Frame 2.*0\.5.*K/);
  await click(overlay('traceFrame'));await show(selector('saveResult'));
  assert.equal(await prop('resultSeek'),'1');
  assert.match(await prop('potentialPlot-readout','textContent'),/CHGNet.*Frame 2.*K/);
  await checkMemberSeries('CHGNet');await push('backGroup');
  await plot('temperature',true);await show(overlay('window-min-2'));
  const minFrame=Number((await windowProp('window-min-2','innerText')).match(/#(\d+)/)[1]);
  assert.ok(minFrame>=2&&minFrame<=5);
  await click(overlay('window-min-2'));await show(selector('saveResult'));
  assert.equal(await prop('resultSeek'),String(minFrame-1));assert.equal(await prop('resultCurve'),'temperature');
  const atMinimum=new RegExp('CHGNet.*Frame '+minFrame+'\\b.*K');
  assert.match(await prop('potentialPlot-readout','textContent'),atMinimum);
  await push('backGroup');await plot('temperature',true);await show(overlay('window-min-2'));
  assert.match(await windowProp('groupPlot-readout','textContent'),atMinimum);
  await click(overlay('close'));
  await push('viewMember-2');await show(selector('saveResult'));
  assert.deepEqual([await prop('resultSeek'),await prop('resultCurve')],['4','relative'],'NVE summary opens its own final energy change');
  await push('backGroup');
  await checkCard('initialForceRms','comparison.initialForceRms',2,1,'eV/Å');
  await checkCard('lastMaxForce','maxForce',1,5,'eV/Å');
  await checkCard('temperature','temperature',2,5,'K');
  await checkCard('instantPressure','instantPressure',0,5,'GPa');
  await checkCard('volumePerAtom','comparison.volume',1,5,'Å³/atom');
  await checkCard('deltaPerAtom','relative',0,5,'eV/atom');
  const frozen=k=>'.pw-frozen[open] [data-rs="'+k+'"]';
  await push('recheckGroup');await show(frozen('preparePair'));
  await click(frozen('recheckFirstB'));assert.equal(await disabled(frozen('preparePair')),true);
  await click(frozen('recheckLastB'));assert.equal(await disabled(frozen('preparePair')),false);
  await call(s=>{const node=document.querySelector(s);node.value='1';node.dispatchEvent(new Event('change'));},frozen('recheckModelB'));
  await fit('75-frozen-mobile');
  await size(1360,885);await fit('76-frozen');
  await click(frozen('preparePair'));await show(selector('calculate'));
  assert.equal(await prop('task'),'batch');assert.match(await prop('groupLabel','textContent'),/NEP89.*MatterSim.*CHGNet/);
  assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
  await push('calculate');await show(selector('pairA'),120000);
  const actual=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const newest=q.jobs.find(x=>x.mode==='batch'&&x.group);
    const {comparisonArchive,openResultOrComparison}=await import('/structure/potential-comparison-output.mjs');
    const current=await q.comparison(newest.group.id);
    const reopened=await openResultOrComparison(await comparisonArchive(current));
    const {entries,shared}=reopened;
    const {staticEnergySets,relativeEnergies}=await import('/structure/potential-comparison-energy.mjs');
    const sets=staticEnergySets(reopened);
    return {ids:shared.settings.parents.map(r=>[r.frame,r.model,r.mode]),
      same:entries.every(e=>JSON.stringify(e.packet.settings.parents)===JSON.stringify(shared.settings.parents)),
      static:entries.every(e=>e.packet.rows.every(r=>r.timeFs===null&&r.frame.atoms.every(a=>!a.velocity))),
      deltas:relativeEnergies(sets[0],0,1).map(x=>x.meV)};
  });
  console.log('Recalculated trajectory pair',actual);
  assert.deepEqual(actual.ids,[[1,'nep89','nve'],[5,'mattersim','nve']]);
  assert.equal(actual.same,true);assert.equal(actual.static,true);
  assert.equal(actual.deltas.length,3);assert.ok(actual.deltas.every(Number.isFinite));
  await push('close');await call(()=>{delete window.comparisonFixture;delete window.previousBridge;window.rdtLocale.setLanguage('zh-CN');document.documentElement.dataset.theme='light';});
  const start=async()=>{await size(1360,885);await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');};
  await start();
  // Synthetic SiC pair. The second site moves 0.10 Å along Cartesian x.
  await call(s=>{
    const files=new DataTransfer(),input=document.querySelector(s);
    for(const [k,x] of [1.1,1.2].entries()){
      const poscar=['SiC','1','0 2.2 2.2','2.2 0 2.2','2.2 2.2 0','Si C','1 1','Cartesian','0 0 0',x+' 1.1 1.1',''].join('\n');
      files.items.add(new File([poscar],(k?'B':'A')+'.vasp'));
    }
    input.files=files.files;input.dispatchEvent(new Event('change'));
  },selector('potentialInput'));
  await wait('batch pair imported','document.querySelector('+JSON.stringify(selector('task'))+').value==="batch"');
  await push('groupPicker');await click(pick('include-mattersim'));await click(pick('include-chgnet'));
  await click(pick('applyGroup'));await push('calculate');await show(selector('groupResults'),120000);
  assert.equal(await prop('comparisonMetric'),'pair',JSON.stringify(await entries()));
  const values=()=>call(()=>[...document.querySelectorAll('.pw-comp-measure strong')].map(n=>Number(n.textContent)));
  const left=await values();console.log('Matched SiC energy difference (meV/atom)',left);
  assert.equal(left.length,3);assert.ok(left.every(x=>x>0));
  await fit('70-compare-energies');
  await plot();await point('ArrowRight');await fit('74-compare-fixed-plot');
  assert.ok(await windowProp('timeWindow','hidden'));
  assert.match(await call(s=>document.querySelector(s).textContent,overlay('groupPlot-readout')),/NEP89.*帧 2.*47\.63/);
  await click(overlay('close'));
  await push('swapPair');assert.deepEqual(await values(),left.map(x=>-x));
  assert.equal(await prop('pairA'),'1');assert.equal(await prop('pairB'),'0');
  await size(390,700);await fit('71-compare-energies-mobile');
  await size(1360,885);
  await plot();await point('Enter');
  assert.match(await call(s=>document.querySelector(s).textContent,overlay('groupPlot-readout')),/NEP89.*帧 1.*-47\.63/);
  await click(overlay('traceFrame'));await show(selector('saveResult'));
  assert.equal(await prop('resultSeek'),'0');assert.equal(await prop('resultCurve'),'comparison.delta');
  assert.match(await prop('potentialPlot-readout','textContent'),/NEP89.*帧 1.*-47\.63.*meV\/atom/);
  assert.match(await call(s=>document.querySelector(s).selectedOptions[0].text,selector('resultCurve')),/参照帧 2/);
  await push('backGroup');await show(selector('pairA'));
  assert.equal(await prop('pairA'),'1');assert.equal(await prop('pairB'),'0');assert.deepEqual(await values(),left.map(x=>-x));
  await push('swapPair');
  await checkCard('pair','comparison.delta',1,2,'meV/atom');
  await push('swapPair');await checkCard('pair','comparison.delta',1,1,'meV/atom');
  await push('swapPair');await show(selector('pairA'));
  await set('comparisonMetric','initialForceRms');assert.ok(await prop('pairControls','hidden'));
  await set('comparisonMetric','pair');
  await capture();await push('exportGroup');await show(ex('groupTree'));await click(ex('saveGroup'));
  await wait('fixed pair archive','!!window.comparisonFixture',45000);
  assert.ok(await call(()=>window.comparisonFixture.paths.includes('compare/relative-energies.tsv')));
  if(process.env.RDT_COMPARISON_PAIR){
    const data=await call(async()=>new Uint8Array(await window.comparisonFixture.file.arrayBuffer()).toBase64());
    require('node:fs').writeFileSync(process.env.RDT_COMPARISON_PAIR,Buffer.from(data,'base64'));
  }
  await click(ex('close'));await push('readAnotherGroup');await show(selector('readResult'));
  await upload(false);await show(selector('pairA'));assert.deepEqual(await values(),left);
  await push('close');await call(()=>{window.rdtNative=window.previousBridge;delete window.comparisonFixture;delete window.previousBridge;});

  // Separate the as-imported vectors from the actual time-zero vectors.
  // Force a non-zero drift and an Å/ps conversion in the shared source.
  await size(1200,850);
  await call(async()=>{
    const {openPotentialWorkbench}=await import('/structure/potential-workbench.mjs');
    const {checkFrame}=await import('/structure/potential-check.mjs');
    const frame=checkFrame('nep89');
    frame.velocityUnit='angstrom/ps';
    frame.atoms.forEach((a,i)=>{a.velocity=[i+1,-2,3];});
    openPotentialWorkbench({frame,initialTask:'md',initialModel:'nep89'});
  });
  await show(selector('velocityStart'));
  await set('ensemble','nve');await set('velocityStart','velocities');await set('steps',3);
  if(!await prop('removeDrift','checked'))await push('removeDrift');
  await push('groupPicker');await click(pick('include-mattersim'));await click(pick('applyGroup'));
  await push('calculate');await show(selector('groupResults'),120000);
  const verifyStart=async(en,name)=>{
    const label=await prop('groupVelocityCheck','textContent');
    assert.match(label,en?/Imported velocities verified.*2 \/ 2/:/已核对导入速度.*2 \/ 2/);
    await call(s=>{
      const node=document.querySelector(s);
      node.closest('details').open=true;
      node.scrollIntoView({block:'center'});
    },selector('groupVelocityCheck'));
    await show(selector('groupVelocityCheck'));
    assert.match(await prop('groupResults','textContent'),en?/Time-zero velocities checked for 2/:/零时刻速度.*2 份/);
    const conditions=selector('groupResults')+' [data-rs=runConditions]';
    const check=await call(s=>{
      const view=document.querySelector(s),raw=view.querySelector('[data-rs=rawSettings]');
      view.scrollIntoView({block:'center'});
      return {text:view.innerText,heading:view.closest('details').querySelector('summary').textContent,
        lazy:!raw.open&&!raw.querySelector('pre')};
    },conditions);
    assert.ok(check.lazy);assert.match(check.text,/NVE/);
    assert.match(check.heading,en?/Shared input · 1 structure$/:/共同输入 · 1 份结构/);
    assert.match(check.text,en?/From structure/:/从结构导入/);
    assert.match(check.text,en?/3 steps/:/3 步/);
    assert.doesNotMatch(check.text,/300 K|\btauFs\b|tolerance|采样初温|热浴|Thermostat|GPa/);
    await fit(name);
    const raw=conditions+' [data-rs=rawSettings]';
    await click(raw+'>summary');await show(raw+' pre');
    const stored=await call(s=>JSON.parse(document.querySelector(s+' pre').textContent),raw);
    assert.equal(stored.mode,'nve');assert.equal(stored.steps,3);assert.equal(stored.start,'velocities');
    await click(raw+'>summary');
  };
  await verifyStart(false,'34-shared-zh');
  await push('exportGroup');await show(ex('groupTree'));await capture();await click(ex('saveGroup'));
  await wait('shared input archive','!!window.comparisonFixture',45000);
  const starts=await call(async()=>{
    const {openResultOrComparison}=await import('/structure/potential-comparison-output.mjs');
    const data=await openResultOrComparison(window.comparisonFixture.file);
    return {raw:data.shared.velocities,models:data.entries.map(e=>({
      input:e.packet.tables.input_velocities.rows.map(r=>r.slice(1)),
      applied:e.packet.rows[0].frame.atoms.map(a=>a.velocity)
    }))};
  });
  assert.deepEqual(starts.raw,[[.001,-.002,.003],[.002,-.002,.003]]);
  assert.equal(starts.models.length,2);
  for(const item of starts.models){
    assert.deepEqual(item.input,starts.raw);
    assert.notDeepEqual(item.applied,starts.raw);
    assert.deepEqual(item.applied,starts.models[0].applied);
  }
  await click(ex('close'));await push('close');
  await call(()=>{window.rdtNative=window.previousBridge;window.rdtLocale.setLanguage('en');document.documentElement.dataset.theme='dark';});
  await size(390,680);await click('#homePotential');await show(selector('pw-results'));await push('pw-results');await show(selector('readResult'));
  await upload(false);await show(selector('groupResults'));await verifyStart(true,'34-shared-en');
  await push('close');await call(()=>{
    window.rdtLocale.setLanguage('zh-CN');document.documentElement.dataset.theme='light';
    delete window.comparisonFixture;delete window.previousBridge;
  });
  console.log('Imported and projected velocities compared across two MD models, including offline reopen.');
  await start();
  await set('task','relax');await set('steps',3);
  await push('pickConstraints');await show(selector('ruleKind'));
  await set('ruleKind','distance');await set('ruleRows','2 1');await set('ruleMode','spring');
  await set('ruleK','2');await set('ruleTarget','1.905');await push('ruleSave');
  await push('groupPicker');await click(pick('include-mattersim'));await click(pick('applyGroup'));
  await push('calculate');await show(selector('groupResults'),120000);
  const detail=selector('groupResults')+' [data-rs=constraintDetails]';
  await call(s=>{document.querySelector(s).parentElement.closest('details').open=true;},detail);
  await click(detail+'>summary');
  const checked=await call(s=>{
    const view=document.querySelector(s);view.scrollIntoView({block:'center'});
    return view.innerText;
  },detail);
  assert.match(checked,/原子 2 → 1.*1\.905 Å.*k = 2 eV\/Å²/);
  assert.equal(await call(()=>document.querySelectorAll('.pw-comp-item button').length),2);
  await fit('35-shared-zh');
  await push('viewMember-1');await show(selector('saveResult'));
  await push('showConditions');await show('dialog.pw-run-details[open] [data-rs=constraintDetails]');
  await click('dialog.pw-run-details[open] [data-rs=constraintDetails]>summary');
  assert.equal(await call(()=>document.querySelector('dialog.pw-run-details[open] [data-rs=constraintDetails]').innerText),checked);
  await click('dialog.pw-run-details[open] [data-rs=closeConditions]');
  await push('close');
  await start();
  // Cancel before the queued member starts, then navigate to its exact card
  // in a queue containing older comparisons with the very same model.
  await set('task','relax');await set('steps',3);
  await push('groupPicker');await click(pick('include-mattersim'));await click(pick('applyGroup'));
  await call(async s=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    document.querySelector(s).click();
    const member=q.jobs.find(j=>j.state==='queued'&&j.group?.index===1);
    if(!member)throw Error('Expected queued comparison member');
    q.cancel(member);window.recoveryJob=member;
  },selector('calculate'));
  await show(selector('locateMember-1'),120000);
  assert.match((await entries())[1],/已取消/);
  assert.equal(await prop('comparisonMetric'),'lastMaxForce');
  await fit('36-retry-zh');
  await push('locateMember-1');
  const target=await call(()=>[document.activeElement.dataset.rs,
    document.activeElement.closest('.pw-job')?.innerText,window.recoveryJob.state]);
  assert.equal(target[0],'resumeJob');assert.match(target[1],/MatterSim/i);assert.equal(target[2],'cancelled');
  await fit('36-queue-zh');
  const focusDuringJob=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const j=window.recoveryJob,events=[],ac=new AbortController();
    const current=()=>document.activeElement.dataset.rs;
    await q.restore();events.push(current());
    const previous=new Set(q.jobs);
    const finished=new Promise(resolve=>q.subscribe(other=>{
      if(!other||other.group||previous.has(other))return;
      events.push(current());
      if(['done','failed'].includes(other.state))resolve(other);
    },ac.signal));
    const added=q.enqueue({frame:j.input.frame,settings:j.input.settings,keep:false});
    const completed=await finished;ac.abort();
    if(completed!==added)throw Error('A different job completed');
    const state=completed.state;
    return {state,n:events.length,active:[...new Set(events)]};
  });
  console.log('Focus during queue refreshes',focusDuringJob);
  assert.equal(focusDuringJob.state,'done');
  assert.ok(focusDuringJob.n>=4);
  assert.deepEqual(focusDuringJob.active,['resumeJob']);
  const staleOnRestart=await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs'),ac=new AbortController();
    const queued=new Promise(resolve=>q.subscribe(j=>{
      if(j===window.recoveryJob&&j.state==='queued')
        resolve(!!document.querySelector('dialog.pw-workbench[open] [data-rs=groupResults]'));
    },ac.signal));
    document.activeElement.click();
    const stale=await queued;ac.abort();return stale;
  });
  await show(selector('viewMember-1'),120000);
  assert.equal(await call(()=>window.recoveryJob.state),'done');
  // A valid individual result with stale controls must not enter the comparison.
  await call(()=>{
    const j=window.recoveryJob;
    j.packet={...j.packet,settings:{...j.packet.settings,steps:7}};
  });
  await push('pw-jobs');await push('viewComparison');await show(selector('locateMember-1'));
  assert.match((await entries())[1],/输入不一致/);await show(selector('viewMember-0'));
  await fit('36-mismatch-zh');
  await push('locateMember-1');assert.equal(await call(()=>document.activeElement.dataset.rs),'viewJob');
  const slow=await call(async home=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const read=q.packet,gate=Promise.withResolvers();
    let started=false;
    q.packet=async j=>{started=true;await gate.promise;return read(j);};
    try{
      document.activeElement.click();
      document.querySelector(home).click();
      gate.resolve();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return [started,document.querySelector(home).getAttribute('aria-current')];
    }finally{q.packet=read;}
  },selector('pw-home'));
  assert.deepEqual(slow,[true,'page'],'a slow job read must not override later navigation');
  await push('pw-results');
  await push('exportGroup');await show(ex('groupTree'));await capture();
  await click(ex('saveGroup'));await wait('partial archive','!!window.comparisonFixture',45000);
  assert.equal(await call(()=>window.comparisonFixture.paths.filter(p=>p.endsWith('/result.mhresult')).length),1);
  await click(ex('close'));
  await push('viewMember-0');await show(selector('backGroup'));await push('pw-jobs');
  await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const groupId=window.recoveryJob.group.id;
    await q.drop(q.jobs.find(j=>j.group&&j.group.id!==groupId&&j.model==='mattersim'));
  });
  await push('pw-results');assert.ok(await prop('backGroup','textContent'),'an unrelated removal must preserve the current result');
  await push('pw-jobs');
  await call(async()=>{const {potentialQueue:q}=await import('/structure/potential-queue.mjs');await q.drop(window.recoveryJob);});
  await push('pw-results');
  const staleOnRemoval=!!(await prop('backGroup','textContent'));
  assert.ok(await prop('saveResult','textContent'),'the selected model remains usable after its sibling is removed');
  await push('close');
  await call(()=>{window.rdtNative=window.previousBridge;window.rdtLocale.setLanguage('en');document.documentElement.dataset.theme='dark';});
  await size(390,680);await click('#homePotential');await show(selector('pw-results'));await push('pw-results');await show(selector('readResult'));
  await upload(false);await show(selector('groupResults'));
  assert.match((await entries())[1],/Status only[\s\S]*Unverified result/);
  assert.equal(await prop('comparisonMetric'),'lastMaxForce');
  assert.equal(await prop('locateMember-1','textContent'),undefined);
  await fit('36-status-en');
  await push('pw-jobs');
  await call(async()=>{
    const {potentialQueue:q}=await import('/structure/potential-queue.mjs');
    const source=q.jobs.find(j=>j.group?.id===window.recoveryJob.group.id);
    if(!source)throw Error('Missing original queue member');
    await q.drop(source);
  });
  await push('pw-results');
  const lostOffline=!(await prop('groupResults','textContent'));
  console.log('Result ownership checks',{staleOnRestart,staleOnRemoval,lostOffline});
  assert.deepEqual({staleOnRestart,staleOnRemoval,lostOffline},{staleOnRestart:false,staleOnRemoval:false,lostOffline:false});
  await push('close');await call(()=>{
    window.rdtLocale.setLanguage('zh-CN');document.documentElement.dataset.theme='light';
    delete window.comparisonFixture;delete window.previousBridge;delete window.recoveryJob;
  });
  console.log('Comparison queue navigation, restart, mismatched member exclusion and status-only offline reopen passed.');
  await start();
  async function verifyThermalPair(){
    await set('task','thermalGrid');await set('research-temperatures','200 350');
    await set('research-pressures','0 1.5');
    if(!await call(s=>!!document.querySelector(s)?.getClientRects().length,selector('research-burn')))await push('samplingControls');
    await set('research-burn',1);await set('research-block',2);await set('research-steps',4);
    await set('research-barostatInterval',2);
    await push('groupPicker');await click(pick('include-mattersim'));await click(pick('applyGroup'));
    assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
    await push('calculate');await show(selector('groupResults'),120000);
    const detail=selector('groupResults')+' [data-rs=runConditions]';
    const checkStates=async s=>call(s=>{
      const n=document.querySelector(s);
      if(!n)throw Error('Missing thermal comparison settings');
      n.closest('details').open=true;
      n.scrollIntoView({block:'center'});
      return [...n.querySelectorAll('.pw-condition-group')].map(a=>a.innerText).join(' ').replace(/\s+/g,' ');
    },s);
    const states=await checkStates(detail);
    assert.match(states,/NPT.*200 · 350 K.*0 · 1\.5 GPa.*温压点数 4.*窗口总步数 4 步.*调压间隔 2 步/);
    assert.doesNotMatch(states,/速度投影|核宽度|谐波频率个数/);
    await fit('37-group-zh');
    await size(390,680);await checkStates(detail);await fit('37-group-narrow');
    await size(1360,885);
    for(const i of [0,1]){
      await push('viewMember-'+i);await show(selector('showConditions'));await push('showConditions');
      const modal='dialog.pw-run-details[open]';
      await show(modal+' [data-rs=runConditions]');
      const actual=await call(s=>[...document.querySelectorAll(s+' .pw-condition-group')].map(a=>a.innerText).join(' ').replace(/\s+/g,' '),modal);
      assert.equal(actual,states);
      await click(modal+' [data-rs=closeConditions]');await push('backGroup');await show(selector('groupResults'));
    }
    console.log('PASS shared temperature and pressure states match both completed members');
  }
  await verifyThermalPair();
  await push('close');await start();
};
