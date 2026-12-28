'use strict';
// RDT_LAMMPS_TASK_PICKER_ONLY=1 node tools/test_structure_live.js <Chromium>
module.exports=async driver=>{
  const {cdp,wait,assert,click,screenshot}=driver;
  const {call,size,show,q,exists}=require('./potential-live-driver.cjs')(driver);
  const dialog='dialog.sc-lammps[open]',picker='dialog.pw-task-picker[open]';
  const field=id=>dialog+' [data-rs="lg-'+id+'"]';
  const opener=dialog+' [data-rs=lammps-chooseTask]';
  const card=id=>picker+' [data-rs=lammps-task-'+id+']';
  const focus=s=>wait('focus '+s,'document.activeElement?.matches('+q(s)+')');
  const read=(id,k='value')=>call((s,k)=>document.querySelector(s)[k],field(id),k);
  const press=async id=>{await show(field(id));await click(field(id));};
  const update=async(id,v)=>{
    await show(field(id));await call((s,v)=>{
      const n=document.querySelector(s);
      if(n.disabled||!n.checkVisibility())throw Error('Hidden field '+s);
      n.value=v;
      if(n.value!==String(v))throw Error('Invalid test value '+v);
      n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input',{bubbles:true}));
    },field(id),v);
  };
  const key=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,
      windowsVirtualKeyCode:code,...(type==='keyDown'&&key==='Enter'?{text:'\r'}:{})});
  };
  const choose=require('./input-job-driver.cjs')(cdp,wait);
  const fit=async s=>{
    const over=await call(async s=>{
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const d=document.querySelector(s),r=d.getBoundingClientRect();
      if(r.x< -1||r.y< -1||r.right>innerWidth+1||r.bottom>innerHeight+1)return ['bounds',r.toJSON()];
      return [d,...d.querySelectorAll('.rs-main,.pw-md-choices,.pw-md-label,.calc-task-trigger,.pw-md-choices button')]
        .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.dataset.rs||n.className,n.clientWidth,n.scrollWidth]);
    },s);
    assert.deepEqual(over,[],s+' '+JSON.stringify(over));
  };
  await wait('local app ready','!!window.rdtLocale && !!document.querySelector("#homePotential")');
  for(const locale of ['zh-CN','en']){
    const en=locale==='en';
    await size(1440,990);
    await call(async l=>{
      await window.rdtLocale.setLanguage(l);document.documentElement.dataset.theme=l==='en'?'dark':'light';
      const {showLammpsProject}=await import('/structure/lammps-project-view.mjs');
      const frame={cell:[[12,0,0],[0,12,0],[0,0,12]],origin:[0,0,0],pbc:[true,true,true],units:'angstrom',
        atoms:[[1,1,1],[4,5,6]].map(position=>({element:'Si',position,mass:28.085}))};
      fixture.lmpJobs=[];
      showLammpsProject({doc:document,frame,source:'test.vasp',api:{
        archive:async(name,files,kind)=>{fixture.lmpJobs.push({name,files,kind});return {cancelled:true};}
      }});
    },locale);
    await show(opener);assert.equal(await read('job'),'minimize');
    assert.equal(await cdp.eval(exists(field('job'))),false);
    await call(s=>document.querySelector(s).focus(),opener);await key('Enter',13);
    await focus(card('minimize'));
    assert.deepEqual(await call(s=>[...document.querySelectorAll(s+' .pw-md-choices button')].map(b=>b.dataset.rs.split('-').at(-1)),picker),
      ['run0','minimize','nvt']);
    assert.equal(await call(s=>document.querySelectorAll(s+' .pw-md-section h3').length,picker),0,'LAMMPS cards have no child headings');
    for(const [w,h] of [[390,640],[720,540],[1440,990]]){
      await size(w,h);await fit(picker);await fit(dialog);
      if(en?w===390:w===1440)await screenshot('57-lammps-picker-'+(en?'en':'zh'));
    }
    await key('End',35);await focus(card('nvt'));await key('Escape',27);await focus(opener);
    assert.equal(await read('job'),'minimize');
    await choose('lammps','npt');
    assert.deepEqual(await call(s=>[...document.querySelector(s).options].map(o=>o.value),dialog+' [data-rs="lammps-variant"]'),
      ['nvt','npt','nve'],'Dynamics secondary choices are visible');
    await choose('lammps','minimize');await click(opener);await click(card('nvt'));
    assert.equal(await read('job'),'npt','Dynamics choice is remembered after switching cards');
    await choose('lammps','minimize');await call(s=>document.querySelector(s).focus(),opener);
    await key('Enter',13);await focus(card('minimize'));await key('Home',36);await key('Enter',13);
    await focus(opener);assert.match(await read('preview'),/^run 0$/m);
    await press('tab-run');assert.equal(await cdp.eval(exists(field('dt'))),false);
    await choose('lammps','nve');await show(field('temperature'));
    assert.equal(await cdp.eval(exists(field('endTemperature'))),false);
    assert.match(await call(s=>document.querySelector(s).closest('label').textContent,field('temperature')),
      en?/Velocity temperature/:/初速温度/);
    await choose('lammps','nvt');await update('temperature',280);await update('endTemperature',550);
    assert.match(await read('preview'),/^fix integrate all nvt temp 280 550 /m);
    await choose('lammps','npt');await update('dt',0.002);await update('pressure',123);
    assert.match(await read('preview'),/^fix integrate all npt temp 280 550 .* iso 123 123 /m);
    await fit(dialog);if(!en)await screenshot('57-lammps-npt-zh');
    await update('dt',-1);assert.equal(await read('preview'),'');assert.equal(await read('save','disabled'),true);
    await press('locate');await focus(field('dt'));await update('dt',0.002);
    const before=await read('preview');
    await update('units','real');assert.match(await read('preview'),/^units real$/m);
    await update('units','metal');assert.equal(await read('preview'),before);
    await press('workflow');assert.equal(await cdp.eval(exists(opener)),false);
    await press('single');await show(opener);assert.equal(await read('preview'),before);
    await press('save');await wait('canceled LAMMPS save','fixture.lmpJobs.length===1');
    assert.deepEqual(await cdp.eval('fixture.lmpJobs.map(j=>[j.kind,j.name])'),[['lammps','test-lammps-npt.zip']]);
    await key('Escape',27);await wait('closed','!document.querySelector('+q(dialog)+')');
    console.log('PASS '+locale+' 5 LAMMPS jobs, unit drafts, invalid dt recovery, workflow and archive');
  }
  assert.deepEqual(cdp.errors,[]);
};
