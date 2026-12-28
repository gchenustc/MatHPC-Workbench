'use strict';
// A fresh Edge profile. Select only bundled test fixtures. Never access a user model library.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,screenshot,click}=driver;
  const {call,size,selector,q,exists,show,push,prop,set,fit,library,choose,upload}=
    require('./potential-live-driver.cjs')(driver);
  await wait('home','!!document.querySelector("#homePotential")');
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await size(1360,870);
  await click('#homePotential');await show(selector('demo-nep89'));
  await fit('12-potential-start');
  const schedule='dialog.pw-schedule-dialog[open]';
  await set('task','protocol');
  assert.match(await prop('scheduleTotal','textContent'),/2 段 · 50 步 · 25 fs/);
  assert.ok(await prop('calculate','disabled'),'a plan preview does not supply a structure');
  await set('dt','');
  assert.ok(await prop('showSchedule','disabled'));
  assert.doesNotMatch(await prop('scheduleTotal','textContent'),/25 fs|NaN/);
  await set('dt',.25);
  assert.match(await prop('scheduleTotal','textContent'),/12\.5 fs/);
  await push('showSchedule');await show(schedule);
  assert.match(await call(s=>document.querySelector(s).innerText,schedule),/第 2 段[\s\S]*26–50[\s\S]*6\.25 → 12\.5 fs[\s\S]*沿用第 1 段末速度/);
  await click(schedule+' [data-rs=planEdit-2]');
  await wait('focus on stage 2', "document.activeElement===document.querySelectorAll('.pw-stage-summary')[1]",3000);
  await set('dt',.5);await set('task','single');
  assert.ok(await prop('schedulePreview','hidden'));
  await push('demo-nep89');
  assert.equal(await prop('calculate','disabled'),true);
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await fit('13-model-library');
  await click(library('details-nep89'));await show('.pw-info .pw-readiness');
  assert.equal(await cdp.eval('document.querySelectorAll(".pw-info .pw-readiness .pw-pass").length'),5);
  assert.match(await cdp.eval('document.querySelector(".pw-info .pw-readiness").textContent'),/已安装并试算/);
  await fit('14-model-info');
  await click('.pw-info[open] [data-rs=close]');
  await click(library('use-nep89'));
  await wait('installed','document.querySelector('+q(selector('calculate'))+')?.disabled===false');
  await set('task','md');await set('ensemble','npt');
  await set('steps','8');await set('pressureGPa','3');
  assert.match(await prop('scheduleTotal','textContent'),/调压试探 1 次 · 8 步 · 4 fs/);
  assert.ok(await prop('scheduleNote','hidden'),'no lost pressure target for a constant bath');
  await push('showSchedule');await show(schedule);
  assert.match(await call(s=>document.querySelector(s).innerText,schedule),/末次在第 5 步，目标 3 GPa/);
  await click(schedule+' [data-rs=planEdit-1]');
  assert.ok(await call(s=>document.activeElement===document.querySelector(s),selector('barostatInterval')));
  await set('barostatInterval',2);
  assert.match(await prop('scheduleTotal','textContent'),/调压试探 4 次/);
  await set('barostatInterval',5);await push('runControls');
  await set('ensemble','nvt');assert.ok(await prop('schedulePreview','hidden'));
  await set('ensemble','npt');
  await push('showSchedule');await show(schedule);await fit('42-pressure');
  await click(schedule+' [data-rs=close]');
  // The molecular model cannot run this bulk NPT cell. Fix just the model,
  // preserving the inputs. No download is started by a rejected selection.
  await set('model','orbmol');
  assert.ok(await prop('calculate','disabled'));assert.ok(await prop('fetchModel','hidden'));
  assert.match(await prop('taskCheck','textContent'),/非周期分子/);
  await fit('57-model-mismatch');await push('compatibleModels');
  await show(library('use-nep89'));
  assert.equal(await call(s=>document.querySelector(s).value,library('modelFilter')),'match');
  assert.equal(await cdp.eval(exists(library('model-orbmol'))),false);
  await fit('58-model-options');await click(library('use-nep89'));
  for(const [field,expected] of Object.entries({task:'md',ensemble:'npt',steps:'8',pressureGPa:'3',model:'nep89'}))
    assert.equal(await prop(field),expected,field);
  assert.equal(await prop('calculate','disabled'),false);
  await push('keepJob');await fit('15-potential-dynamics');
  await push('calculate');
  try{await show(selector('resultSeek'),90000);}catch(e){throw Error(e.message+' '+await cdp.eval('document.querySelector(".pw-workbench .rs-main").innerText.slice(-500)'));}
  assert.equal(+await prop('resultSeek','max'),8);
  await set('resultCurve','temperature');await set('resultSeek','4');
  assert.match(await prop('frameLabel','textContent'),/5 \/ 9/);
  await fit('16-potential-result');
  await push('saveResult');await wait('result save','!!fixture.archives.at(-1)?.name.endsWith(".mhresult")');
  await push('saveDat');await wait('thermo metadata','fixture.saves.at(-1)?.text.includes("P_target_GPa")');
  await size(390,700);await fit('');
  await push('pw-home');await fit('');
  await push('modelProfile');await show('dialog.pw-info[open] [data-rs=close]');
  assert.match(await call(()=>document.querySelector('dialog.pw-info[open]').innerText),/NEP89/);
  await click('dialog.pw-info[open] [data-rs=close]');await show(selector('library'));
  await push('library');await show(library('use-nep89'));await fit('');
  await click(library('close'));await size(1080,720);
  await set('task','single');
  assert.equal(await prop('dt'),undefined);
  await call(s=>{const f=document.querySelector(s),d=new DataTransfer();d.items.add(new File(['bad'],'broken.txt'));f.files=d.files;f.dispatchEvent(new Event('change'));},selector('potentialInput'));
  await wait('failed source','document.querySelector("[data-rs=structureStatus]").classList.contains("rs-problem")');
  assert.ok(await prop('calculate','disabled'));
  await push('demo-nep89');await push('calculate');await show(selector('saveResult'));
  await push('close');
  await cdp.eval('window.rdtLocale.setLanguage("en")');
  await click('#homePotential');await show(selector('task'));
  await set('task','protocol');
  const theme=await call(()=>document.documentElement.dataset.theme);
  await call(()=>{document.documentElement.dataset.theme='dark';});
  await size(320,640);
  await set('potentialStage-ensemble','npt');await set('potentialStage-steps','7');await set('potentialStage-endPressure','14');
  await push('potentialStage-copy-0');
  const stageValues=()=>call(()=>[...document.querySelectorAll('.pw-protocol-stage')].map(f=>[
    ...['ensemble','steps','endPressure'].map(k=>f.querySelector('[data-rs=potentialStage-'+k+']')?.value??null)
  ]));
  assert.deepEqual(await stageValues(),[['npt','7','14'],['npt','7','14'],['nvt','25',null]]);
  await set('potentialStage-steps','11');await set('potentialStage-endPressure','-8');
  assert.deepEqual(await stageValues(),[['npt','11','-8'],['npt','7','14'],['nvt','25',null]]);
  await push('potentialStage-up-1');
  assert.deepEqual(await stageValues(),[['npt','7','14'],['npt','11','-8'],['nvt','25',null]]);
  await call(()=>document.querySelector('.pw-protocol-stage').scrollIntoView({block:'center'}));
  await fit('42-copy');
  await push('showSchedule');await show(schedule);
  const englishPlan=await call(s=>document.querySelector(s).innerText,schedule);
  assert.match(englishPlan,/3 stages · 43 steps · 21\.5 fs/);
  assert.match(englishPlan,/Stage 2[\s\S]*Velocities from stage 1[\s\S]*Last at step 17/);
  assert.doesNotMatch(englishPlan,/[\u4e00-\u9fff]|NaN|undefined/);
  await fit('42-english');
  await click(schedule+' [data-rs=planEdit-2]');
  await set('potentialStage-steps','');
  await push('potentialStage-copy-0');
  assert.deepEqual((await stageValues()).map(row=>row[1]),['','','11','25']);
  assert.ok(await prop('showSchedule','disabled'));
  await set('potentialStage-steps','1');
  await push('potentialStage-remove-1');
  await call(s=>{for(let i=0;i<11;i++)document.querySelector(s).click();},selector('potentialStage-copy-0'));
  assert.equal((await stageValues()).length,12);
  assert.ok(await prop('potentialStageAdd','disabled'));
  assert.ok(await call(()=>[...document.querySelectorAll('[data-rs^=potentialStage-copy-]')].every(x=>x.disabled)));
  await fit('');
  await push('showSchedule');await show(schedule);await click(schedule+' [data-rs=planEdit-12]');
  assert.ok(await call(()=>document.activeElement===document.querySelectorAll('.pw-stage-summary')[11]));
  await push('potentialStage-remove-11');assert.equal(await prop('potentialStage-copy-0','disabled'),false);
  await call(t=>{if(t)document.documentElement.dataset.theme=t;else delete document.documentElement.dataset.theme;},theme);
  await size(1080,720);
  await push('pw-jobs');await show(selector('viewJob'));
  await fit('');await push('viewJob');await show(selector('saveResult'));
  await fit('');await push('close');
  // Re-enter after the original smoke flow. These cases use only tiny
  // synthetic structures and low step/sample counts in the real browser worker.
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await click('#homePotential');await show(selector('task'));
  const siA=['Synthetic Si A','1','5.43 0 0','0 5.43 0','0 0 5.43','Si','2','Direct','0 0 0','.25 .25 .25',''].join('\n');
  const siB=['Synthetic Si B','1','5.50 0 0','0 5.50 0','0 0 5.50','Si','2','Direct','0 0 0','.25 .25 .25',''].join('\n');
  const loadPair=async()=>{
    await push('pw-home');await show(selector('task'));
    await call((s,a,b)=>{const input=document.querySelector(s),d=new DataTransfer();
      d.items.add(new File([a],'synthetic-si-a.POSCAR',{type:'text/plain'}));
      d.items.add(new File([b],'synthetic-si-b.POSCAR',{type:'text/plain'}));
      input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector('potentialInput'),siA,siB);
    await wait('two synthetic Si inputs','document.querySelector(".pw-workbench [data-rs=calculate]")?.disabled===false');
  };
  const loadOne=async()=>{
    await push('pw-home');await show(selector('task'));
    await call((s,a)=>{const input=document.querySelector(s),d=new DataTransfer();
      d.items.add(new File([a],'synthetic-si-a.POSCAR',{type:'text/plain'}));
      input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector('potentialInput'),siA);
    await wait('one synthetic Si input','document.querySelector(".pw-workbench [data-rs=calculate]")?.disabled===false');
  };
  const inspectStudy=async(task,key,columns,minRows=1)=>{
    const state=await call((s,k)=>{const select=document.querySelector(s),details=select.closest('details');
      details.open=true;const options=[...select.options].map(o=>o.value);
      if(!options.includes(k))return {options,headers:[],rows:[],jumps:0};
      select.value=k;select.dispatchEvent(new Event('change',{bubbles:true}));
      const table=details.querySelector('table');return {options:[...select.options].map(o=>o.value),
        headers:[...table.querySelectorAll('thead th')].map(x=>x.textContent),
        rows:[...table.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(c=>c.textContent.trim())),
        jumps:table.querySelectorAll('[data-rs=jumpFrame]').length,jumpTarget:table.querySelector('[data-rs=jumpFrame]')?.textContent};
    },selector('studyTable'),key);
    assert.ok(state.options.includes(key),task+' fresh result table selector '+JSON.stringify(state.options)+' · label='+await prop('frameLabel','textContent')+' · jobs='+JSON.stringify(await call(()=>[...document.querySelectorAll('.pw-jobs-list .pw-job')].map(x=>({rs:x.dataset.rs,text:x.innerText.slice(0,100)})))));
    assert.deepEqual(state.headers,columns,task+' '+key+' title row');
    assert.ok(state.rows.length>=minRows,task+' '+key+' data rows');
    assert.ok(state.rows.some(row=>row.some(v=>v!==''&&v!=='—')),task+' '+key+' nonempty data');
    assert.ok(state.jumps>0,task+' '+key+' frame links');
    // Several result studies can remain in the open workbench. Click the link
    // in the selected table's details element instead of the first global link.
    await call(s=>{
      const select=document.querySelector(s),link=select?.closest('details')?.querySelector('[data-rs="jumpFrame"]');
      if(!link)throw Error('Missing frame link in selected study table');
      link.click();
    },selector('studyTable'));
    assert.match(await prop('frameLabel','textContent'),new RegExp('帧\\s*'+state.jumpTarget.replace('#','')+'\\s*\\/|Frame\\s*'+state.jumpTarget.replace('#','')+'\\s*\\/'),task+' jumpFrame selects referenced frame');
  };
  const recentResult='dialog.pw-workbench[open] [data-rs="saveResult"]:not([data-was])';
  const runTask=async(task,configure,key,columns,minRows=1)=>{
    await push('pw-home');await show(selector('task'));
    await set('task',task);await configure();
    assert.equal(await prop('calculate','disabled'),false,task+' calculable');
    const before=await call(()=>document.querySelectorAll('.pw-jobs-list .pw-job').length);
    await call(s=>{const button=document.querySelector(s);if(button)button.dataset.was='1';},selector('saveResult'));
    await push('calculate');
    await wait(task+' queued','document.querySelectorAll(".pw-jobs-list .pw-job").length>'+before);
    try{
      await wait(task+' finished',exists(recentResult)+' || '+exists('.pw-workbench .pw-jobs-list [data-rs=job-error]'),100000);
    }catch(error){
      const jobs=await call(()=>[...document.querySelectorAll('.pw-jobs-list .pw-job')].map(x=>({rs:x.dataset.rs,text:x.innerText.slice(0,240)})));
      throw Error(error.message+' · '+task+' jobs='+JSON.stringify(jobs));
    }
    if(!await call(s=>!!document.querySelector(s),recentResult)){
      const jobs=await call(()=>[...document.querySelectorAll('.pw-jobs-list .pw-job')].map(x=>({rs:x.dataset.rs,text:x.innerText.slice(0,240)})));
      throw Error(task+' did not produce a result · jobs='+JSON.stringify(jobs));
    }
    const keys=await call((s,r)=>document.querySelector(r)?.getClientRects().length?
      [...document.querySelector(s)?.options||[]].map(o=>o.value):[],selector('studyTable'),recentResult);
    assert.ok(keys.includes(key),task+' fresh result table selector '+JSON.stringify(keys));
    await inspectStudy(task,key,columns,minRows);
  };
  await push('demo-nep89');
  const stagesColumns=['帧索引','阶段','起始步','结束步','时间 (fs)','平均温度 (K)','平均瞬时压力 (GPa)','体积试探接受率'];
  const displacementColumns=['帧索引','时间 (fs)','均方位移 (Å²)','阶段','热浴温度 (K)','目标压力 (GPa)'];
  const dynamicsTables=async(task,stageRows)=>{await inspectStudy(task,'stages',stagesColumns,stageRows);await inspectStudy(task,'displacement',displacementColumns,2);};
  await runTask('ramp',async()=>{await set('steps','3');await set('temperature','300');await set('endTemperature','420');await set('dt','.5');},'stages',stagesColumns,1);
  await dynamicsTables('ramp',1);
  await show(selector('tableGuide'));
  await call(s=>document.querySelector(s).focus(),selector('tableGuide'));
  const press=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
  await press('Enter',13);
  await show('dialog.rd-reading-dialog[open]');
  assert.match(await call(()=>document.querySelector('dialog.rd-reading-dialog[open]').innerText),/短轨迹不能判定相变/);
  await press('Escape',27);
  await wait('guide restores focus','document.activeElement===document.querySelector('+q(selector('tableGuide'))+')');
  assert.equal(await prop('studyTable'),'displacement');
  await runTask('anneal',async()=>{await set('steps','2');await set('holdSteps','2');await set('coolSteps','2');await set('temperature','300');await set('peakTemperature','500');await set('endTemperature','300');await set('dt','.5');},'stages',stagesColumns,3);
  await dynamicsTables('anneal',3);
  await runTask('load',async()=>{
    await set('steps',7);await set('temperature',300);await set('startPressure',14);await set('endPressure',0);await set('dt',.5);
    assert.match(await prop('scheduleNote','textContent'),/末次试探在第 5 步，目标 4 GPa，未用到末压 0 GPa/);
    await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector('schedulePreview'));
    await fit('42-load');
    await push('showSchedule');await show(schedule);await click(schedule+' [data-rs=planEdit-1]');
    await set('barostatInterval',8);
    assert.ok(await prop('calculate','disabled'));assert.ok(await prop('showSchedule','disabled'));
    assert.ok(await prop('scheduleNote','hidden'));
    await set('barostatInterval',1);
    assert.ok(await prop('scheduleNote','hidden'));assert.equal(await prop('showSchedule','disabled'),false);
    await set('steps',3);await set('startPressure',0);await set('endPressure',1);
    assert.equal(await prop('barostatInterval'),'1');assert.match(await prop('scheduleTotal','textContent'),/调压试探 3 次/);
    await push('runControls');
  },'stages',stagesColumns,1);
  await dynamicsTables('load',1);
  const pressureHeaders=['帧索引','阶段','段内步号','时间 (fs)','目标压力 (GPa)','瞬时压力 (GPa)','试探'];
  await inspectStudy('load','barostat_trials',pressureHeaders,3);
  const trialBody=await call(s=>[...document.querySelector(s).querySelectorAll('tbody tr')].map(r=>[...r.cells].map(c=>c.innerText)),selector('studyData'));
  assert.deepEqual(trialBody.map(r=>r.slice(0,4)),[['#2','1','1','0.5'],['#3','1','2','1'],['#4','1','3','1.5']]);
  assert.ok(trialBody.every(r=>r[6]==='接受'||r[6]==='拒绝'));
  await set('resultCurve','barostat_trials.4');
  await call(s=>document.querySelector(s).focus(),selector('potentialPlot'));
  await press('ArrowLeft',37);assert.equal(await prop('resultSeek'),'1');
  await press('ArrowRight',39);assert.equal(await prop('resultSeek'),'2');
  await size(1360,950);
  await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector('studyData'));
  await fit('42-trials');await size(390,700);await fit('');await size(1360,870);
  await call(s=>{const x=document.querySelector(s);x.closest('details').open=true;},selector('dataKey'));
  await set('dataKey','barostat_trials');await push('saveDat');
  await wait('DAT of observed trials','fixture.saves.at(-1)?.text.includes("instant_GPa")');
  const dat=await call(()=>fixture.saves.at(-1).text.trim().split('\n').map(s=>s.split('\t')));
  assert.deepEqual(dat[0],['# frame','stage','local_step','time_fs','target_GPa','instant_GPa','accepted']);
  assert.deepEqual(dat.slice(1).map(r=>[r[0],r[6]]),trialBody.map((r,i)=>[String(i+1),r[6]==='接受'?'1':'0']));
  await runTask('quench',async()=>{await set('steps','2');await set('holdSteps','2');await set('coolSteps','2');await set('temperature','300');await set('peakTemperature','500');await set('endTemperature','300');await set('dt','.5');},'stages',stagesColumns,3);
  await dynamicsTables('quench',3);
  await runTask('protocol',async()=>{
    const stepKey='potentialStage-steps';
    const inspect=async()=>call(()=>[...document.querySelectorAll('.pw-stages details')].map(d=>({
      open:d.open,h:d.offsetHeight,text:d.querySelector('summary').textContent,steps:d.querySelector('[data-rs=potentialStage-steps]').value
    })));
    const old=await inspect(),blocked=[];
    await set(stepKey,7);await set('potentialStage-ensemble','npt');
    await set('potentialStage-endPressure',14);
    assert.match(await prop('scheduleNote','textContent'),/第 1 段未在末步尝试调压/);
    assert.match(await prop('scheduleTotal','textContent'),/32 步 · 16 fs/);
    await call(s=>document.querySelector(s).focus(),selector('showSchedule'));
    await press('Enter',13);await show(schedule);
    const text=await call(s=>document.querySelector(s).innerText,schedule);
    assert.match(text,/1–7[\s\S]*0 → 3\.5 fs[\s\S]*试探 1 次 · 末次在第 5 步，目标 10 GPa/);
    assert.match(text,/8–32[\s\S]*3\.5 → 16 fs/);
    await fit('42-schedule');await size(390,700);await fit('42-narrow');
    await press('Escape',27);
    await wait('schedule restores focus','document.activeElement===document.querySelector('+q(selector('showSchedule'))+')');
    await size(1360,870);await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector('showSchedule'));
    await fit('42-summary');
    await call(s=>document.querySelector(s).focus(),selector('potentialStage-copy-0'));
    await press('Enter',13);
    await wait('copied stage gets focus','document.activeElement===document.querySelectorAll(".pw-stage-summary")[1]');
    assert.deepEqual((await inspect()).map(row=>row.steps),['7','7','25']);
    await push('potentialStage-remove-1');
    await set('potentialStage-endPressure',0);
    assert.ok(await prop('scheduleNote','hidden'));
    await set('potentialStage-ensemble','nvt');
    for(const x of ['',1.5,0,501]){
      await set(stepKey,x);
      blocked.push(await prop('calculate','disabled'));
      assert.ok(await prop('showSchedule','disabled'));
      assert.doesNotMatch(await prop('scheduleTotal','textContent'),/fs|NaN/);
    }
    await set(stepKey,2);await set('potentialStage-temperature','');
    blocked.push(await prop('calculate','disabled'));
    await set('potentialStage-temperature',300);await set('potentialStage-ensemble','npt');
    assert.equal(await prop('barostatInterval'),'2');
    await set('potentialStage-startPressure','');
    blocked.push(await prop('calculate','disabled'));
    assert.deepEqual(blocked,[true,true,true,true,true,true]);
    assert.ok(old[1].h<90,'a closed stage must fit in a compact row, height='+old[1].h);
    assert.match(await prop('taskCheck','textContent'),/第 1 段/);
    await set('potentialStage-startPressure',0);
    await push('potentialStageAdd');
    let rows=await inspect();assert.ok(rows[2].open);
    await call(()=>{const x=document.querySelectorAll('[data-rs=potentialStage-ensemble]')[2];x.focus();x.value='npt';x.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(await call(()=>document.activeElement===document.querySelectorAll('[data-rs=potentialStage-ensemble]')[2]),true);
    const changeThird=async v=>call(v=>{
      const x=document.querySelectorAll('[data-rs=potentialStage-steps]')[2];
      x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));
    },v);
    await changeThird(1);assert.equal(await prop('barostatInterval'),'1');
    await changeThird(12);assert.equal(await prop('barostatInterval'),'2');
    await changeThird('');
    assert.equal(await prop('calculate','disabled'),true);
    assert.match(await prop('taskCheck','textContent'),/第 3 段/);
    await push('potentialStage-up-2');
    rows=await inspect();assert.equal(rows[1].steps,'');assert.equal(rows[1].open,true);
    assert.match(await prop('taskCheck','textContent'),/第 2 段/);
    assert.doesNotMatch(rows[1].text,/NaN|undefined/);
    await call(()=>document.querySelectorAll('.pw-stages details')[1].scrollIntoView({block:'center'}));
    await fit('41-stages-error');
    assert.ok(await call(()=>{
      const rect=s=>document.querySelector('.pw-workbench '+s).getBoundingClientRect();
      const preview=rect('.pw-preview');
      return preview.top>=rect('.pw-nav').bottom-5&&preview.bottom<=rect('.rs-main').bottom+1;
    }),'stage editing keeps the structure preview in view');
    await push('potentialStage-remove-1');
    assert.equal(await prop('calculate','disabled'),false);
    await call(()=>document.querySelector('.pw-stages').scrollIntoView({block:'center'}));
    await fit('41-stages');
    await size(390,700);await call(()=>document.querySelector('.pw-stages').scrollIntoView({block:'center'}));
    await fit('41-stages-narrow');await size(1360,870);
    await set('potentialStage-ensemble','nve');await set('velocityStart','velocities');
    assert.equal(await call(s=>document.querySelector('.pw-stages details').querySelector(s)===null,'[data-rs=potentialStage-temperature]'),true);
    await set('velocityStart','fresh');await set('potentialStage-ensemble','nvt');
    await call(s=>document.querySelectorAll(s).forEach(x=>{x.value='2';x.dispatchEvent(new Event('input',{bubbles:true}));}),selector('potentialStage-steps'));
    await call(s=>{const x=document.querySelectorAll(s)[1];x.value='nve';x.dispatchEvent(new Event('change',{bubbles:true}));},selector('potentialStage-ensemble'));
  },'stages',stagesColumns,2);
  await dynamicsTables('protocol',2);
  await runTask('protocol',async()=>{
    await call(s=>{const x=document.querySelectorAll(s)[0];x.value='nve';x.dispatchEvent(new Event('change',{bubbles:true}));},selector('potentialStage-ensemble'));
    await call(s=>{const x=document.querySelectorAll(s)[1];x.value='nve';x.dispatchEvent(new Event('change',{bubbles:true}));},selector('potentialStage-ensemble'));
    await call(s=>document.querySelectorAll(s).forEach(x=>{x.value='2';x.dispatchEvent(new Event('input',{bubbles:true}));}),selector('potentialStage-steps'));
  },'stages',stagesColumns,2);
  await dynamicsTables('protocol',2);
  await push('pw-home');await show(selector('task'));await set('task','single');
  assert.equal(await prop('calculate','disabled'),false,'single calculable');
  const singleBefore=await call(()=>document.querySelectorAll('.pw-jobs-list .pw-job').length);
  await call(s=>{const button=document.querySelector(s);if(button)button.dataset.was='1';},selector('saveResult'));
  await push('calculate');
  await wait('single queued','document.querySelectorAll(".pw-jobs-list .pw-job").length>'+singleBefore);
  try{
    await wait('single finished',exists(recentResult)+' || '+exists('.pw-workbench .pw-jobs-list [data-rs=job-error]'),100000);
  }catch(error){
    const jobs=await call(()=>[...document.querySelectorAll('.pw-jobs-list .pw-job')].map(x=>({rs:x.dataset.rs,text:x.innerText.slice(0,240)})));
    throw Error(error.message+' · single jobs='+JSON.stringify(jobs));
  }
  assert.equal(await call(s=>!!document.querySelector(s),recentResult),true,'single fresh result');
  const singleState=await call(s=>({
    max:document.querySelector(s)?.max,
    frame:document.querySelector('.pw-workbench [data-rs=frameLabel]')?.textContent,
    studyTables:document.querySelectorAll('.pw-workbench [data-rs=studyTable]').length,
    extensionTables:document.querySelectorAll('.pw-workbench table').length
  }),selector('resultSeek'));
  assert.equal(+singleState.max,0,'single has one frame');
  assert.match(singleState.frame,/1\s*\/\s*1|帧\s*1\s*\/\s*1/,'single frame label');
  assert.equal(singleState.studyTables,0,'single has no extended study selector');
  assert.equal(singleState.extensionTables,0,'single has no extended tables');
  await loadPair();
  await runTask('batch',async()=>{},'ranking',['frame','candidate','group','atoms','energy eV atom','objective eV atom','delta eV atom','rank','eligible'],2);
  await loadOne();
  const verifyPressure=async(start,end,branch)=>{
    await runTask('pressure',async()=>{await set('startPressure',String(start));await set('endPressure',String(end));await set('points','2');await set('steps','1');await set('tolerance','10');},
      'lattice',['frame','target GPa','candidate','branch','volume A3 atom','a A','b A','c A','alpha deg','beta deg','gamma deg','pressure GPa','coord min','coord mean','coord max','shortest A','converged'],2);
    const points=await call(s=>[...document.querySelector(s).querySelectorAll('tbody tr')].map(r=>[1,3].map(i=>Number(r.cells[i].textContent))),selector('studyData'));
    assert.deepEqual(points,[[start,branch],[end,branch]],'pressure endpoints follow the requested direction');
  };
  await verifyPressure(0,1,1);
  await loadOne();
  await verifyPressure(1,0,-1);
  await loadPair();
  await runTask('phases',async()=>{await set('startPressure','0');await set('endPressure','1');await set('points','2');await set('steps','1');await set('tolerance','10');},
    'phases',['frame','composition id','phase','pressure GPa','energy eV','volume A3','atoms','enthalpy eV atom','relative eV atom','converged','comparison status'],4);
  await loadPair();
  await runTask('screen',async()=>{await set('pressureGPa','1');await set('steps','1');await set('tolerance','10');},
    'ranking',['frame','candidate','group','atoms','energy eV atom','objective eV atom','delta eV atom','rank','eligible'],2);
  await push('close');
  console.log('PASS ML potential workbench · install, ramps/anneal/load/quench, NVT+NVE protocol, batch/pressure/phases/screen tables and frame jumps');
};
