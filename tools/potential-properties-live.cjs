'use strict';
// Synthetic data only. Exercise the production forms, worker, queue, and result links.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,exists,show,push,prop,set,fit,library,upload}=require('./potential-live-driver.cjs')(driver);
  const open=async k=>{
    await click(selector(k)+' > summary');
    await wait(k+' opened',exists(selector(k)+'[open]'));
  };
  const before=async()=>call(()=>{const n=document.querySelector('.pw-workbench [data-rs=saveResult]');if(n)n.dataset.was='1';});
  const recent='dialog.pw-workbench[open] [data-rs=saveResult]:not([data-was])';
  const diagnose=()=>call(()=>[document.querySelector('.pw-workbench [data-rs=taskCheck]')?.textContent,
    document.querySelector('.pw-workbench [data-rs=structureStatus]')?.textContent,
    document.querySelector('.pw-workbench .rs-main')?.innerText.slice(-600)]);
  const poscar=(a,b,c,rows)=>['Synthetic example','1',a+' 0 0','0 '+b+' 0','0 0 '+c,
    rows.map(r=>r[0]).join(' '),rows.map(()=>1).join(' '),'Cartesian',...rows.map(r=>r.slice(1).join(' ')),''].join('\n');
  const load=async(files)=>{
    await call((s,files)=>{
      const input=document.querySelector(s),d=new DataTransfer();
      files.forEach((f,i)=>d.items.add(new File([f],'example-'+i+'.POSCAR',{type:'text/plain'})));
      input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector('potentialInput'),files);
    await wait('read geometry',exists(selector('clearStructure'))+' && !document.querySelector('+q(selector('replaceStructure'))+').disabled');
  };
  async function run(task,table,{files,values={},swap=false}={}){
    await push('pw-home');await show(selector('task'));await set('task',task);
    if(files)await load(files);
    if(swap){await show(selector('swapEnds'));await push('swapEnds');}
    for(const [k,v] of Object.entries(values)){
      await call(s=>{const d=document.querySelector(s)?.closest('details');if(d)d.open=true;},selector(k));
      await set(k,v);
    }
    if(await prop('calculate','disabled'))throw Error(task+' blocked '+JSON.stringify(await diagnose()));
    await before();await push('calculate');
    try{await wait(task+' finished',exists(recent)+' || '+exists('.pw-workbench .pw-jobs-list [data-rs=job-error]'),100000);}
    catch(e){throw Error(task+' '+e.message+' '+JSON.stringify(await diagnose()));}
    const keys=await call((s,r)=>document.querySelector(r)?.getClientRects().length?
      [...document.querySelector(s)?.options||[]].map(o=>o.value):[],selector('studyTable'),recent);
    if(!keys.includes(table))throw Error(task+' missing '+table+' / '+keys.join(',')+' '+JSON.stringify(await diagnose()));
    await fit('');
    console.log('Potential properties',task,keys.join(','));
    return keys;
  }
  await wait('home','!!document.querySelector("#homePotential")');
  await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
  await size(1360,885);await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
  await click(library('use-nep89'));await wait('installed','!document.querySelector('+q(selector('calculate'))+').disabled');
  const arrow=(key,direction)=>call((s,key)=>document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true})),selector(key),direction);
  const elastic=await run('elastic','stability');
  assert.ok(elastic.includes('elasticity'));
  await open('directionPlot');await show(selector('directionPlot')+' canvas');
  await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector('directionPlot'));
  await fit('17-potential-elastic');
  const thermal=await run('thermalElastic','elastic_slopes',{values:{'research-temperatures':'300',
    'research-pressures':'0 1','research-strains':'0.25 0.5','research-burn':0,'research-block':2,'research-steps':4}});
  assert.ok(thermal.includes('elastic_stress')&&thermal.includes('elastic_tangent'));
  await show(selector('elasticComponent'));
  const count=()=>call(s=>document.querySelector(s).options.length,selector('elasticComponent'));
  assert.equal(await count(),6);
  await set('elasticComponent','2');
  await set('resultCurve','elastic_slopes.6');
  assert.equal(await count(),36);
  assert.equal(await prop('elasticComponent'),'11');
  await set('elasticComponent','21');
  await set('resultCurve','elastic_tangent.6');
  assert.equal(await prop('elasticComponent'),'21');
  assert.equal(await prop('plotStudio','disabled'),false);
  await set('resultCurve','elastic_stress.5');
  assert.equal(await prop('elasticComponent'),'2');
  await set('resultCurve','energy');
  assert.equal(await prop('elasticComponent','hidden'),true);
  await run('uniaxial','strain',{values:{points:5}});
  await run('shear','strain');
  await run('gamma','vibrational_thermo');
  const ph=await run('phonons','phonon_dos');assert.ok(ph.includes('dispersion'));
  await fit('18-potential-phonons');
  await run('qha','qha',{values:{mesh:2,points:5}});
  const unstable=poscar(3,3,3,[['Si',0,0,0]]);
  await run('phonons','dispersion',{files:[unstable]});
  await open('modePanel');await show(selector('modePlay'));
  const wave=await call(s=>[...document.querySelector(s).options].find(o=>o.value.startsWith('w'))?.value,selector('modeChoice'));
  assert.ok(wave);await set('modeChoice',wave);
  await set('modeAmplitude',0);assert.equal(await prop('modePlus','disabled'),true);
  await set('modeAmplitude',.1);await push('modePlay');assert.match(await prop('modePlay','textContent'),/暂停/);
  await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),selector('modePanel'));
  await fit('19-potential-mode');await push('modeMinus');await show(selector('task'));
  assert.equal(await prop('calculate','disabled'),false);
  const si=['Si',1,1,10],c=['C',2.5,2.5,9];
  const slab=poscar(4,4,28,[si,c]),bulk=poscar(4,4,4,[['Si',1,1,2],['C',2.5,2.5,1]]);
  await run('vacancy','defects',{files:[slab]});
  await run('substitution','defects',{values:{muHost:-4,muGuest:-2}});
  await run('interstitial','defects');
  await run('adsorb','adsorption',{values:{points:5}});
  await run('adsorb2d','adsorption',{values:{points2:4}});
  await show(selector('siteMap'));await push('mapMinimum');
  assert.match(await prop('mapValue','textContent'),/ · 0 eV$/);
  assert.equal(+await prop('resultSeek')>0,true);
  await run('surface','surface',{files:[slab,bulk]});
  await run('interface','interface',{files:[slab,poscar(4,4,28,[si]),poscar(4,4,28,[c])]});
  const end=poscar(4,4,4,[['Si',1.3,1.1,2],['C',2.6,2.5,1]]);
  await run('neb','barrier',{files:[bulk,end],values:{steps:3,images:5},swap:true});
  await run('cineb','path');
  await run('diffusion','path');
  await arrow('potentialPlot','ArrowRight');assert.equal(+await prop('resultSeek'),1);
  await push('resultPlay');await wait('frame advances','Number(document.querySelector('+q(selector('resultSeek'))+').value)>0');
  await set('resultSeek',3);assert.match(await prop('frameLabel','textContent'),/帧\s*4\s*\/\s*5/);
  await fit('20-potential-path');
  await run('dimer','dimer',{files:[bulk]});
  await run('pes1d','pes');
  await run('pes2d','pes',{values:{points:6,points2:7}});
  await show(selector('siteMap'));await arrow('siteMap','ArrowRight');assert.equal(+await prop('resultSeek'),1);
  await arrow('siteMap','ArrowUp');assert.equal(+await prop('resultSeek'),7);
  await call(s=>{const canvas=document.querySelector(s),b=canvas.getBoundingClientRect();
    const x=b.left+58+2.5*(b.width-72)/6,y=b.top+12+3.5*(b.height-56)/7;
    canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));},selector('siteMap'));
  assert.equal(+await prop('resultSeek'),20);
  await fit('21-potential-map');await set('resultCurve','energy');await show(selector('potentialPlot'));
  await set('resultCurve','map');await show(selector('siteMap'));
  await size(390,700);await fit('');await push('pw-home');await fit('');
  console.log('Potential properties passed');
};
