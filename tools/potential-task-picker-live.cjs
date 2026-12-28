'use strict';
// RDT_POTENTIAL_TASK_PICKER_ONLY=1 node tools/test_structure_live.js <Chromium>
// Exercise the group options and visible task cards, independently of search.
module.exports=async driver=>{
  const {cdp,wait,assert,click,screenshot}=driver;
  const {groups,tasks,taskText}=await import('../web/structure/potential-tasks.mjs');
  const {call,size,selector,q,show,push,prop,set,fit}=require('./potential-live-driver.cjs')(driver);
  const picker='dialog.pw-task-picker[open]',opener=selector('chooseMethod');
  const card=id=>picker+' [data-rs="taskChoice-'+id+'"]';
  const focus=s=>wait('focused '+s,'document.activeElement?.matches('+q(s)+')');
  const openMethods=async()=>{
    await show(opener);
    await call(s=>document.querySelector(s).focus(),opener);
    await key('Enter',13);
    await show(picker);
  };
  const key=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,
      windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
  const openCategory=async group=>call((s,group)=>{
    const task=document.querySelector(s),option=[...task.options].find(o=>o.dataset.group===group);
    if(!option||!task.getClientRects().length||option.disabled)throw Error('Missing task category '+group);
    task.value=option.value;
    task.dispatchEvent(new Event('change',{bubbles:true}));
    return task.value;
  },selector('task'),group);
  await wait('home','!!document.querySelector("#homePotential")');
  const covered=Object.keys(tasks).filter(id=>tasks[id][0]!=='dynamics').sort();
  for(const [locale,theme] of [['zh-CN','light'],['en','dark']]){
    const en=locale==='en';
    await size(1440,990);
    await call(async(l,t)=>{await window.rdtLocale.setLanguage(l);document.documentElement.dataset.theme=t;},locale,theme);
    await click('#homePotential');await show(opener);
    assert.deepEqual(await call(s=>[...document.querySelector(s).options].map(o=>[o.dataset.group,o.text]),
      selector('task')),groups.map(g=>[g[0],g[en?2:1]]));
    await openMethods();await focus(card('single'));
    await key('End',35);await key('Home',36);await focus(card('single'));
    await key('ArrowRight',39);await focus(card('relax'));await key('Enter',13);await focus(opener);
    await set('steps','');await set('task','single');await set('task','relax');
    assert.equal(await prop('steps'),'','invalid draft must not be silently replaced');
    await set('steps',37);await openCategory('dynamics');await show(selector('chooseDynamics'));
    assert.equal(await openCategory('energy'),'relax');
    assert.equal(await prop('steps'),'37');
    const seen=[];
    for(const [group] of groups){
      if(group==='dynamics')continue;
      const initial=await openCategory(group);
      await openMethods();await focus(card(initial));
      const ids=await call(s=>Array.from(document.querySelectorAll(s+' button[data-rs^="taskChoice-"]'),
        b=>b.dataset.rs.slice('taskChoice-'.length)),picker);
      assert.deepEqual([...ids].sort(),covered.filter(id=>tasks[id][0]===group),group);
      assert.deepEqual(await call(s=>[...document.querySelectorAll(s+' [aria-current=true]')].map(b=>b.dataset.rs),picker),
        ['taskChoice-'+initial]);
      for(const [w,h] of [[390,640],[720,540],[1440,990]]){
        await size(w,h);await fit();
        const layout=await call(s=>{
          const panel=document.querySelector(s),r=panel.getBoundingClientRect();
          if(r.top< -1||r.left< -1||r.bottom>innerHeight+1||r.right>innerWidth+1)return ['bounds',r.toJSON()];
          return [...panel.querySelectorAll('button,.pw-md-label,.pw-md-choices')].filter(b=>
            b.clientWidth&&b.scrollWidth>b.clientWidth+2).map(b=>b.textContent);
        },picker);
        assert.deepEqual(layout,[],locale+' '+group+' '+w+' '+JSON.stringify(layout));
        if((!en&&['vibration','energy'].includes(group)&&w===1440)||(en&&group==='defect'&&w===720))
          await screenshot('57-methods-'+group+'-'+(en?'en':'zh'));
      }
      await key('Escape',27);await focus(opener);
      assert.equal(await prop('task'),initial);
      for(const id of ids){
        await openMethods();await show(card(id));
        const caption=await call(s=>document.querySelector(s+' strong').textContent,card(id));
        await click(card(id));await focus(opener);
        assert.equal(await prop('task'),id);
        assert.equal(await call(s=>document.querySelector(s+' strong').textContent,opener),caption);
        assert.ok((await prop('task','title')).endsWith(' · '+taskText(id,en)),id);
        assert.equal(await prop('calculate','disabled'),true,'no execution without structure '+id);
        seen.push(id);
      }
    }
    assert.deepEqual(seen.sort(),covered);
    await set('task','relax');assert.equal(await prop('steps'),'37');
    await fit();await push('close');await wait('workbench closed','!document.querySelector("dialog.pw-workbench[open]")');
    console.log('PASS '+locale+' '+seen.length+' task cards, keyboard, per-category drafts and empty input');
  }
  assert.deepEqual(cdp.errors,[]);
};
