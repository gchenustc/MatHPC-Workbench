'use strict';
// Disposable profile and synthetic cells only. The first preview runs before
// either local model has been imported into the model library.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,exists,show,push,prop,set,fit,library,upload}=require('./potential-live-driver.cjs')(driver);
  const poscar=(rows,names,counts,points)=>['Synthetic','1',...rows,names,counts,'Direct',...points,''].join('\n');
  const metal=(a,names,counts)=>poscar([a+' 0 0','0 '+a+' 0','0 0 '+a],names,counts,
    ['0 0 0','0 .5 .5','.5 0 .5','.5 .5 0']);
  const Al=metal(4.05,'Al','4'),Ni=metal(3.52,'Ni','4'),alloy=metal(3.6,'Al Ni','1 3');
  const diamond=poscar(['0 2.715 2.715','2.715 0 2.715','2.715 2.715 0'],'Si','2',['0 0 0','.25 .25 .25']);
  const beta=poscar(['4.7 0 0','0 4.7 0','0 0 2.6'],'Si','4',['0 0 0','.5 .5 .5','0 .5 .25','.5 0 .75']);
  const shape={symmetry:'cubic',planes:'1 0 0 1\n1 1 1 1.2',environment:'vacuum'};
  const tasks=[
    ['minimaHopping','low_candidates',[Al],{steps:15,hops:2,escapeSteps:3,kick:450}],
    ['pressureHull','hull_phases',[Al,Ni,alloy],{steps:24,pressureGPa:3,expected:'AlNi AlNi3',cellMode:'volume'}],
    ['phaseBracket','pressure_gaps',[diamond,beta],{steps:24,pressures:'0 15 40',width:1,rounds:5}],
    ['coexistenceLine','clapeyron_samples',[Al,Al],{steps:12,burn:4,block:2,barostatInterval:1,volumeFloor:2,verified:true}],
    ['defectConvergence','size_series',[Al],{steps:16,sizes:'1 1 1\n2 1 1'}],
    ['vacancyBinding','binding_pairs',[Al],{steps:16,element:'Mg',shells:1}],
    ['wulffShape','wulff_families',[Al],shape],
    ['slipBarrier','fault_line',[Al],{points:5}]
  ];
  const send=async(files,field='potentialInput')=>{
    await call((s,files)=>{
      const input=document.querySelector(s),d=new DataTransfer();
      files.forEach((f,i)=>d.items.add(new File([f],'example-'+i+'.POSCAR',{type:'text/plain'})));
      input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector(field),files);
    const ready=selector(field==='secondInput'?'swapEnds':'replaceStructure');
    await wait('read synthetic structures',exists(selector('clearStructure'))+' && !document.querySelector('+q(ready)+').disabled');
  };
  const inputs=async values=>{
    for(const [key,value] of Object.entries(values)){
      const k='research-'+key;
      await call(s=>{const d=document.querySelector(s)?.closest('details');if(d)d.open=true;},selector(k));
      if(typeof value==='boolean'){
        if(await prop(k,'checked')!==value)await push(k);
      }else await set(k,value);
    }
  };
  const open=async lang=>{
    await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
    await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
    await show(selector('task'));
  };
  const scene=async s=>{
    await show(s+' svg polygon');
    const test=await call(s=>{
      const root=document.querySelector(s),svg=root.querySelector('svg'),key=root.querySelector('button[data-family]');
      const points=()=>svg.querySelector('polygon')?.getAttribute('points');
      const before=points(),press=arrow=>svg.dispatchEvent(new KeyboardEvent('keydown',{key:arrow,bubbles:true}));
      svg.focus();press('ArrowRight');const changed=before!==points();
      key.click();const active=key.getAttribute('aria-pressed');press('Home');
      return [changed,active,before===points(),key.getAttribute('aria-pressed'),root.scrollWidth<=root.clientWidth+2];
    },s);
    assert.deepEqual(test,[true,'true',true,'false',true]);
  };
  const preview=async english=>{
    await set('task','wulffShape');await send([Al]);
    await inputs({symmetry:'opposite',planes:'1 0 0 1'});
    await show(selector('previewWulff'));await push('previewWulff');
    const s='dialog.pw-crystal[open] [data-rs=wulffPreview]';
    assert.ok(!await cdp.eval(exists(s)));
    await inputs(shape);await push('previewWulff');await scene(s);
    const note=await call(s=>document.querySelector(s).innerText,s);
    assert.match(note,english?/14 exposed facets/:/14 个外露面/);
    assert.match(note,english?/No model was run/:/未调用模型/);
    await fit(english?'wb30-materials-preview-en':'wb30-materials-preview-zh');
    await click('dialog.pw-crystal[open] [data-rs=closeWulff]');
    await wait('shape preview closed','!'+exists(s));
    assert.ok(!await cdp.eval(exists(selector('saveResult'))));
  };
  const diag=()=>call(()=>[document.querySelector('.pw-workbench [data-rs=taskCheck]')?.textContent,
    document.querySelector('.pw-workbench [data-rs=structureStatus]')?.textContent,
    document.querySelector('.pw-workbench .rs-main')?.innerText.slice(-600)]);
  const primary={minimaHopping:'escape_attempts',pressureHull:'hull_phases',phaseBracket:'pressure_gaps',
    coexistenceLine:'coexistence_line',defectConvergence:'size_series',vacancyBinding:'binding_pairs',
    wulffShape:'wulff_families',slipBarrier:'fault_line'};
  const checkResult=async(task,key,english)=>{
    const curve=await prop('resultCurve');
    assert.ok(curve.startsWith(primary[task]+'.'),task+' '+curve);
    assert.equal(await prop('plotStudio','disabled'),false);
    await call(s=>{document.querySelector(s).closest('details').open=true;},selector('studyTable'));
    await show(selector('studyTable'));await set('studyTable',key);
    const state=await call(s=>{
      const body=document.querySelector(s+' tbody'),rows=body.querySelectorAll('tr');
      const b=rows[rows.length-1].querySelector('button');
      b.click();
      return [rows.length,Number(b.textContent.slice(1))];
    },selector('studyData'));
    assert.ok(state[0]>0&&state[1]>0);
    assert.ok((await prop('frameLabel','textContent')).includes(state[1]+' / '));
    const notices=await prop('resultWarnings','innerText');
    assert.ok(notices.trim(),task);
    if(english)assert.doesNotMatch(notices,/[一-龯]/,task);
    if(task==='wulffShape')await scene(selector('wulffShape'));
  };
  const capture=async task=>{
    // Keep the actual .mhresult bytes, replacing only the system save dialog.
    await call(()=>{
      const previous=window.rdtNative;
      window.rdtNative={...previous,async saveCp2kArchive(name,body,kind){
        window.rdtNative=previous;
        if(kind!=='potential-result')throw Error('unexpected archive type');
        (window.wb30MaterialsFiles??={})[name.split('-')[1]]=new File([body],name);
        return {ok:true};
      }};
    });
    await push('saveResult');
    await wait('saved '+task,'window.wb30MaterialsFiles?.['+q(task)+']?.size > 0');
  };
  const run=async([task,key,files,values])=>{
    await push('pw-home');await show(selector('task'));await set('task',task);
    if(task==='phaseBracket'){
      await send(files.slice(0,1));await show(selector('chooseEnd'));
      assert.match(await prop('chooseEnd','textContent'),/第二相/);
      await send(files.slice(1),'secondInput');await show(selector('swapEnds'));
      await push('swapEnds');await push('swapEnds');
    }else await send(files);
    await inputs(values);
    if(task==='coexistenceLine'){
      await inputs({verified:false});assert.ok(await prop('calculate','disabled'));await inputs({verified:true});
    }
    if(task==='slipBarrier'){
      await inputs({direction:'0 0 1'});assert.ok(await prop('calculate','disabled'));await inputs({direction:'1 0 0'});
    }
    if(await prop('calculate','disabled'))throw Error(task+' blocked '+JSON.stringify(await diag()));
    await fit('');
    await call(s=>{const n=document.querySelector(s);if(n)n.dataset.was='1';},selector('saveResult'));
    const recent=selector('saveResult')+':not([data-was])';
    await push('calculate');
    try{await wait(task,exists(recent)+'||'+exists('.pw-workbench .pw-jobs-list [data-rs=job-error]'),110000);}
    catch(e){throw Error(e.message+' '+JSON.stringify(await diag()));}
    const keys=await call((s,r)=>document.querySelector(r)?.getClientRects().length?
      [...document.querySelector(s)?.options||[]].map(o=>o.value):[],selector('dataKey'),recent);
    if(!keys.includes(key))throw Error(task+' missing '+key+' / '+keys.join(',')+' '+JSON.stringify(await diag()));
    if(task==='pressureHull')assert.ok(keys.includes('hull_missing'));
    if(task==='phaseBracket')assert.ok(keys.includes('pressure_bounds'));
    await checkResult(task,key,false);
    await capture(task);
    await fit('');
    console.log('Materials',task,keys.join(','));
  };
  await driver.nav('概览');await wait('home','!!document.querySelector("#homePotential")');
  await size(1360,885);await open('zh-CN');await preview(false);
  await push('library');await show(library('import-nep89'));
  for(const id of ['nep89','mattersim'])await upload(id,path.resolve(__dirname,'fixtures/potentials/'+id+'-weights.mjs'));
  await click(library('use-nep89'));await show(selector('task'));
  for(const job of tasks)await run(job);
  await size(390,695);await fit('wb30-materials-slip-zh');await push('close');
  await open('en');await preview(true);
  for(const [task] of tasks){
    await set('task',task);
    const summary=await call(()=>{
      const details=document.querySelector('dialog.pw-workbench[open] .pw-method-fields .pw-method-info').closest('details');
      details.open=true;return details.innerText;
    });
    assert.match(summary,/Method & limitations/);
    assert.doesNotMatch(summary,/[一-龯]/);
    await fit('');
  }
  await push('pw-results');await show(selector('readResult'));
  for(const [task,key] of tasks){
    await call((s,k)=>{
      const d=new DataTransfer(),input=document.querySelector(s);
      d.items.add(window.wb30MaterialsFiles[k]);
      input.files=d.files;input.dispatchEvent(new Event('change'));
    },selector('openResultFile'),task);
    await show(selector('resultCurve'));
    await checkResult(task,key,true);await fit('');
    await push('openAnother');await show(selector('readResult'));
  }
  await call(()=>{delete window.wb30MaterialsFiles;});
  console.log('Materials offline replay',tasks.length,'results, narrow English, frame links and plots');
  await push('close');
};
