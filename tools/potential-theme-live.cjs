'use strict';
// Run in a fresh Edge profile. Only the potential workspace should receive
// the new palette, including the nested model browser and task picker.
module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,size,selector,q,show,push,prop,fit,set,library}=require('./potential-live-driver.cjs')(driver);
  const gone=s=>wait('closed '+s,'!document.querySelector('+q(s)+')?.getClientRects().length');
  const settle=()=>cdp.eval('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))');
  // Use actual pointer events to activate native nested dialog close watchers.
  const activate=async s=>{
    const point=await call(async s=>{
      const n=document.querySelector(s);n.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(r=>requestAnimationFrame(r));
      const box=n.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
      if(!n.contains(document.elementFromPoint(x,y)))throw Error('Covered target '+s);
      return {x,y};
    },s);
    for(const type of ['mouseMoved','mousePressed','mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent',{type,...point,button:type==='mouseMoved'?'none':'left',clickCount:type==='mouseMoved'?0:1});
  };
  const key=async(key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});
  };
  const check=async(label,dialogSelector='dialog.pw-workbench[open]')=>{
    await settle();
    const errors=await call(sel=>{
      const root=document.querySelector(sel),head=root.querySelector('.rs-head'),errors=[];
      const nav=root.querySelector('nav.pw-nav');
      if(nav&&nav.clientWidth){
        const style=getComputedStyle(nav),scroll=getComputedStyle(nav.closest('.rs-main'));
        const padding=parseFloat(scroll.scrollPaddingTop);
        if(style.position==='sticky'&&(/rgba\(|transparent/.test(style.backgroundColor)||!(padding>=nav.clientHeight)))
          errors.push(['content behind sticky tabs',style.backgroundColor,nav.clientHeight,padding]);
      }
      const r=root.getBoundingClientRect();
      if(r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5)errors.push('outside viewport');
      for(const n of root.querySelectorAll('.rs-head,.rs-heading,.rs-head h2,.rs-head .rs-row,.pw-nav button,.pw-method-list button,.pw-profile,.rs-field.rs-check,.pw-filters,.pw-run button')){
        if(!n.clientWidth)continue;
        // The banner intentionally clips decorative CSS arcs. Test the actual controls and title inside it.
        if(n!==head&&(n.scrollWidth>n.clientWidth+2||n.scrollHeight>n.clientHeight+3))
          errors.push([n.className,n.dataset.rs,n.scrollWidth,n.clientWidth,n.scrollHeight,n.clientHeight]);
        if(n.closest('.rs-head')){
          const box=n.getBoundingClientRect(),rect=head.getBoundingClientRect();
          if(box.right>rect.right+1||box.left<rect.left-1||box.top<rect.top-1||box.bottom>rect.bottom+1)errors.push(['header clipped',n.className]);
        }
      }
      for(const main of document.querySelectorAll('dialog.pw[open] .rs-main')){
        if(main.scrollWidth<=main.clientWidth+2)continue;
        const bound=main.getBoundingClientRect().right;
        const over=[...main.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>bound+1)
          .slice(0,6).map(n=>[n.className||n.tagName,n.dataset.rs,n.clientWidth]);
        errors.push([main.closest('dialog').className,main.scrollWidth,main.clientWidth,over]);
      }
      const close=head.querySelector('[data-rs=close]');
      if(!(close.textContent.trim()||close.ariaLabel))errors.push('close without name');
      for(const n of root.querySelectorAll('.pw-config :is([data-rs=keepJob],[data-rs=compare])')){
        if(!n.clientWidth)continue;
        const t=n.getBoundingClientRect(),caption=n.nextElementSibling?.getBoundingClientRect();
        if(t.width<33||t.height<19||t.right>caption.left)errors.push(['switch overlap',t.width,t.height]);
      }
      return errors;
    },dialogSelector);
    assert.deepEqual(errors,[],label+' '+JSON.stringify(errors));
  };
  const outside=()=>call(()=>{
    const root=document.querySelector('#homePotential'),s=getComputedStyle(root);
    return [s.getPropertyValue('--pw-sun'),s.getPropertyValue('--pw-ready'),s.color,s.backgroundImage,s.borderRadius,s.fontFamily];
  });
  await wait('home','!!document.querySelector("#homePotential")');
  for(const [lang,theme] of [['zh-CN','light'],['en','dark'],['zh-CN','dark'],['en','light']]){
    await call((l,t)=>{window.rdtLocale.setLanguage(l);document.documentElement.dataset.theme=t;},lang,theme);
    await size(1360,870);await settle();
    const pageScroll=()=>cdp.eval('getComputedStyle(document.documentElement).overflowY');
    const beforeScroll=await pageScroll();
    const shell=await outside();assert.deepEqual(shell.slice(0,2),['','']);
    await click('#homePotential');await show(selector('demo-nep89'));
    await wait('illustration rendered','document.querySelector(".pw-lattice")?.naturalWidth>0');
    assert.deepEqual(await outside(),shell);
    const isEnglish=lang==='en',dark=theme==='dark';
    const matrix=[[1360,870],[960,700],[840,650],[390,695],[320,600]];
    const form=async(label,shoot)=>{
      for(const [width,height] of matrix){
        await size(width,height);await check([lang,label,width].join(' '));
        await fit(shoot?.[width]||'');
      }
    };
    await form('empty',dark?(isEnglish?{1360:'49-potential-dark',390:'50-potential-phone-en'}:{1360:'54-potential-zh-dark'}):
      isEnglish?{1360:'55-potential-en-light'}:{390:'51-potential-phone'});
    await size(390,695);assert.equal(await pageScroll(),'hidden');await activate(selector('modelProfile'));await show('dialog.pw-info[open] .pw-profile');
    await check('scope','dialog.pw-info[open]');
    const readiness=await call(()=>{
      const area=document.querySelector('.pw-info[open] .pw-readiness');
      return [area.querySelector('.pw-unmet')?.textContent,area.querySelectorAll('.pw-pending').length,area.querySelectorAll('.pw-pass').length];
    });
    assert.deepEqual(readiness,[isEnglish?'× Not installed':'× 尚未安装',3,1]);
    const lines=await call(()=>[...document.querySelectorAll('.pw-info[open] .pw-check-line')].map(n=>n.innerText));
    assert.equal(lines.length,3);
    assert.match(lines[0],isEnglish?/89 elements/:/89 种元素/);
    assert.match(lines[1],/10000/);
    assert.match(lines[2],isEnglish?/periodic axes/:/周期方向/);
    await fit(isEnglish&&dark?'52-scope-dark-phone':'');
    await key('Escape',27);await gone('dialog.pw-info[open]');
    await show(selector('library'));await activate(selector('library'));await show(library('modelFilter'));
    await click('.pw-library .pw-how summary');await show('.pw-tips');
    await check('chooser','dialog.pw-library[open]');await fit('');
    await click(library('close'));await gone('dialog.pw-library[open]');
    await push('demo-nep89');await set('task','md');await set('ensemble','npt');
    assert.match(await prop('previewFit','textContent'),isEnglish?/Fit to window/:/适配窗口/);
    await activate(selector('modelProfile'));await show('dialog.pw-info[open] .pw-profile');
    assert.match(await call(()=>document.querySelector('.pw-info[open] [data-rs=scope-task]').parentElement.innerText),isEnglish?/3D periodicity/:/三轴周期/);
    await check('scope preview','dialog.pw-info[open]');
    await fit(!isEnglish&&!dark?'57-model-scope-md':'');
    await key('Escape',27);await gone('dialog.pw-info[open]');
    await form('dynamics',dark?(isEnglish?{1360:'53-dynamics-dark'}:{1360:'56-dynamics-zh-dark'}):{});
    await size(390,695);await activate(selector('browseMethods'));await show('.pw-method-dialog select[data-rs="methodGroup"]');
    await check('task chooser','dialog.pw-method-dialog[open]');
    await key('Escape',27);await gone('dialog.pw-method-dialog[open]');
    assert.equal(await prop('task'),'md');assert.equal(await prop('ensemble'),'npt');
    await push('pw-jobs');await show(selector('pw-page-jobs'));await fit('');
    await push('pw-results');await show(selector('pw-page-results'));await fit('');
    await push('pw-home');await show(selector('pw-page-home'));assert.equal(await prop('task'),'md');
    await size(1360,870);await push('close');await gone('dialog.pw-workbench[open]');await settle();
    assert.deepEqual(await outside(),shell);
    assert.equal(await cdp.eval('document.querySelectorAll("dialog.pw[open]").length'),0);
    assert.equal(await pageScroll(),beforeScroll);
  }
  console.log('PASS potential window · scoped colors, illustration, header, controls, picker, dialogs, NPT state and tabs at five sizes in two languages and themes');
};
