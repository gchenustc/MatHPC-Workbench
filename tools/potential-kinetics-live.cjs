'use strict';
// Run through test_structure_live.js with RDT_PHASE3_ONLY=1, RDT_FLOWS_ONLY=kinetics.
// NEP89 is imported into a disposable profile. Save targets are in-memory only.
const path=require('node:path');
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,show,push,prop,set,fit,library,upload,exists}=require('./potential-live-driver.cjs')(driver);
  const picker=k=>'dialog.pw-method-dialog[open] [data-rs="'+k+'"]';
  const inspect=()=>call(()=>document.querySelector('dialog.pw-workbench[open] .rs-main')?.innerText.slice(-750));
  const edit=async values=>{
    for(const [key,value] of Object.entries(values)){
      const id='research-'+key;
      await call(s=>{const d=document.querySelector(s)?.closest('details');if(d)d.open=true;},selector(id));
      if(typeof value==='boolean'){
        if(await prop(id,'checked')!==value)await push(id);
      }else await set(id,value);
    }
  };
  const open=async language=>{
    await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
    await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
    await show(selector('task'));
  };
  const task=async id=>{
    await push('pw-home');await show(selector('task'));await set('task',id);
  };
  const follow=async id=>{
    await push('continueFrom');await show(picker('methodQuery'));
    await call((s,v)=>{const n=document.querySelector(s);n.value=v;n.dispatchEvent(new Event('input'));},picker('methodQuery'),id);
    await show(picker('method-'+id));await click(picker('method-'+id));await show(selector('task'));
    assert.equal(await prop('task'),id);
  };
  const loadSource=async(mode,valid)=>{
    // Keep the archive envelope readable while changing just one physical
    // input. A bad recovery must not leave the previous basis selectable.
    await call(async(s,mode,valid)=>{
      const {resultArchive}=await import('/structure/potential-results.mjs');
      const p=structuredClone(window.kineticSources[mode]),input=document.querySelector(s);
      if(!valid){
        if(mode==='qha')p.tables.vectors.rows.pop();
        if(mode==='harmonicRate')p.tables.htst_rates.rows[0][5]*=2;
        if(mode==='nvt')p.initial.atoms.reverse();
      }
      const dt=new DataTransfer();
      dt.items.add(new File([await resultArchive(p)],mode+(valid?'':'-bad')+'.mhresult'));
      input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector('researchFile'),mode,valid);
    await wait(mode+' preflight '+valid,'document.querySelector('+q(selector('calculate'))+').disabled==='+!valid,15000);
  };
  const run=async key=>{
    if(await prop('calculate','disabled'))throw Error(key+' blocked '+await inspect());
    await fit('');
    await call(s=>{const n=document.querySelector(s);if(n)n.dataset.was='1';},selector('saveResult'));
    const recent=selector('saveResult')+':not([data-was])';
    await push('calculate');
    try{await wait(key,exists(recent)+'||'+exists('.pw-workbench .pw-jobs-list [data-rs=job-error]'),90000);}
    catch(e){throw Error(e.message+' '+await inspect());}
    const keys=await call((s,r)=>document.querySelector(r)?.getClientRects().length?
      [...document.querySelector(s)?.options||[]].map(o=>o.value):[],selector('dataKey'),recent);
    if(!keys.includes(key))throw Error(key+' missing from '+keys.join(',')+' '+await inspect());
    await fit('');
    await call(()=>{window.kineticResult=null;});await push('saveResult');
    await wait('reopen saved '+key,'!!window.kineticResult',10000);
    const saved=await call(()=>window.kineticResult);
    assert.equal(saved.kind,'potential-result');assert.match(saved.name,/\.mhresult$/);
    console.log('Kinetics',saved.mode,keys.join(','));return saved;
  };
  await driver.nav('概览');await wait('home','!!document.querySelector("#homePotential")');
  await size(1360,870);await open('zh-CN');
  await push('library');await show(library('import-nep89'));
  await upload('nep89',path.resolve(process.env.RDT_MODEL_FIXTURES||path.resolve(__dirname,'fixtures/potentials'),'nep89-weights.mjs'));
  await click(library('use-nep89'));await show(selector('task'));
  await call(()=>{
    window.rdtNative??={};
    window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
      const {openResult}=await import('/structure/potential-results.mjs');
      const p=await openResult(new Blob([bytes]));
      window.kineticSources??={};
      window.kineticSources[p.settings.mode]=p;
      const summary=Object.fromEntries(Object.entries(p.tables).map(([key,t])=>[key,t.rows]));
      window.kineticResult={name,kind,id:p.id,source:p.settings.packetId,mode:p.settings.mode,summary,
        rows:p.rows.map(r=>[r.index,r.step,r.energy]),warnings:p.rows[0].warnings};
      return {ok:true};
    };
  });
  await set('task','single');await run('thermo');
  await follow('harmonicRate');await edit({spectra:'manual',energyModes:'0 2 3 4\n0.5 -1 3 4\n0 2 3 4'});
  assert.ok(await prop('calculate','disabled'));await edit({verified:true});
  assert.equal(await cdp.eval(exists(selector('model'))),false);
  const rates=await run('htst_rates');
  assert.ok(Math.abs(rates.summary.htst_rates[0][5]-7968.924)<.01);
  await follow('jumpNetwork');await edit({networkMode:'chain',walkers:32});
  await loadSource('harmonicRate',false);
  await wait('divergent HTST data','document.querySelector('+q(selector('taskCheck'))+').textContent.includes("自洽")');
  await loadSource('harmonicRate',true);
  const walk=await run('kmc_diffusion');
  assert.equal(walk.source,rates.id);assert.equal(walk.summary.kmc_edges.length,4);
  await task('committor');await push('demo-nep89');
  await edit({lowerA:0,upperB:15,steps:3,shots:8});
  const shot=await run('shooting_summary');
  assert.deepEqual(shot.summary.shooting_summary[0].slice(0,3),[0,0,8]);
  assert.ok(shot.warnings.includes('shoot_unresolved'));
  await task('modeSoftening');await edit({points:4});assert.ok(await prop('calculate','disabled'));
  await edit({points:3});const modes=await run('mode_tracks');
  assert.equal(modes.summary.mode_checks.length,3);
  await task('qha');
  for(const [k,v] of Object.entries({minPercent:98,maxPercent:102,points:5,mesh:2}))await set(k,v);
  const qha=await run('qha');await follow('modeSoftening');
  assert.equal(await prop('research-volumeInput'),'qha');
  for(const k of ['model','research-points','research-qPoint','research-displacement'])
    assert.equal(await cdp.eval(exists(selector(k))),false,k);
  assert.equal(await prop('calculate','disabled'),false,await inspect());
  await size(960,700);await fit('wb30-kinetics-qha-zh');
  await loadSource('qha',false);await wait('incomplete QHA diagnosis','document.querySelector('+q(selector('taskCheck'))+').textContent.includes("Γ")');
  await loadSource('qha',true);
  const tracked=await run('mode_tracks');
  assert.equal(tracked.source,qha.id);
  assert.equal(tracked.summary.mode_checks.length,5);
  const internal=qha.summary.modes.filter(row=>row[5]===0).map(r=>r[2]);
  assert.deepEqual(tracked.summary.mode_tracks.map(r=>r[5]),internal);
  assert.match(await prop('resultCurve'),/^mode_(clusters|tracks|checks)\./);
  await fit('wb30-kinetics-replay-zh');
  await size(1360,870);await task('md');await push('demo-nep89');await set('ensemble','nvt');await set('steps',12);
  const nvt=await run('thermo');
  await follow('freeEnergyCorrection');
  const rows=nvt.rows.slice(1).map(([i,s,e])=>[i,s,e,e+.35].join(' '));
  await edit({targetRows:rows.slice().reverse().join('\n'),verified:true});assert.ok(await prop('calculate','disabled'));
  await edit({targetRows:rows.join('\n')});
  await loadSource('nvt',false);
  await wait('incorrect NVT reference sites','document.querySelector('+q(selector('taskCheck'))+').textContent.includes("NVT")');
  await loadSource('nvt',true);
  const fe=await run('fep_summary');
  assert.ok(Math.abs(fe.summary.fep_summary[0][7]-.35)<1e-9);assert.equal(fe.source,nvt.id);
  await size(390,695);await fit('wb30-kinetics-fep-zh');await push('close');
  await cdp.eval('setThemePreference("dark")');await open('en');
  for(const id of ['harmonicRate','committor','jumpNetwork','modeSoftening','freeEnergyCorrection']){
    await set('task',id);await fit('');
    assert.ok(!/[\u3400-\u9fff]/.test(await call(()=>document.querySelector('.pw-workbench .pw-method-fields').innerText)));
  }
  await set('task','committor');await edit({lowerA:0,upperB:15,steps:3,shots:4});
  const en=await run('shooting_summary');
  assert.equal(en.summary.shooting_summary[0][2],4);
  await fit('wb30-kinetics-shoot-en');await size(320,610);await fit('');await push('close');
  await cdp.eval('setThemePreference("light")');
  assert.deepEqual(cdp.errors,[]);
  console.log('PASS: rates, chain, shooting, volume scan, QHA, NVT + synthetic offset, bilingual views and invalid/valid HTST, QHA, NVT archives');
};
