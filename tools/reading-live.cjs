'use strict';
// RDT_READING_ONLY=1 node tools/test_structure_live.js <Chromium or Edge>
module.exports=async ({cdp,wait,click,nav,assert,screenshot,listing,sid,root}) => {
    const q=JSON.stringify;
    const visible=selector=>wait(selector,'!!document.querySelector('+q(selector)+')?.offsetWidth');
    const gone=selector=>wait('removed '+selector,'!document.querySelector('+q(selector)+')');
    const key=async(key,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
    };
    const resize=async(width,height)=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await tick();
    };
    const tick=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const locale=async(lang,theme)=>{
        await cdp.eval('rdtLocale.setLanguage('+q(lang)+')');
        await cdp.eval('document.documentElement.dataset.theme='+q(theme));
        await tick();
    };
    const mouse=async selector=>{
        const xy=await cdp.eval(`(()=>{const n=document.querySelector(${q(selector)});n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',...xy});
    };
    const fits=async selector=>assert.ok(await cdp.eval(`(()=>{const r=document.querySelector(${q(selector)}).getBoundingClientRect();
        return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1})()`),selector+' fits');
    const tip='.rd-reading-tip',dialog='dialog.rd-reading-dialog[open]';
    const escape=()=>key('Escape',27);
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await resize(390,640);
    await cdp.eval(`(()=>{
        const d=document.createElement('dialog'); d.id='readHost';
        const a=rdtReading.hint('Step','A short definition that can wrap in a narrow space.');
        const b=rdtReading.details('How it works','Detailed help',[
          {label:'Input',text:'<img src=x onerror=throw> is just text.'},{label:'Output',text:'One file per frame.'}]);
        a.id='readTip';a.setAttribute('aria-describedby','before');b.id='readOpen';
        d.append(a,b);document.body.append(d);d.showModal();b.focus();
    })()`);
    await mouse('#readTip');await visible(tip);await fits(tip);
    assert.match(await cdp.eval("readTip.getAttribute('aria-describedby')"),/^before rd-reading-tip-/);
    await escape();await gone(tip);await visible('#readHost[open]');
    assert.equal(await cdp.eval("readTip.getAttribute('aria-describedby')"),'before');
    await cdp.eval('readTip.focus()');await visible(tip);
    await key('Tab',9);await gone(tip);assert.equal(await cdp.eval("document.activeElement?.id"),'readOpen');await key('Enter',13);await visible(dialog);await fits(dialog);
    assert.equal(await cdp.eval("document.querySelector('.rd-reading-body img')"),null);
    assert.equal(await cdp.eval("document.querySelectorAll('.rd-reading-body h3').length"),2);
    await escape();await gone(dialog);await wait('restore detail focus','document.activeElement===readOpen');
    // A transient hint may be showing or still waiting for its hover delay
    // when a labelled command opens a panel (e.g. the input task wizard).
    await cdp.eval(`(()=>{
        const b=rdtReading.bind(document.createElement('button'),'Delayed explanation');
        b.id='readToggle';b.textContent='Actions';b.setAttribute('aria-expanded','false');
        b.onclick=()=>{b.setAttribute('aria-expanded','true');readOpen.focus()};
        readHost.append(b);
    })()`);
    await mouse('#readToggle');await visible(tip);
    await click('#readToggle');await gone(tip);
    await mouse('#readOpen');await mouse('#readToggle');
    await cdp.eval('new Promise(resolve=>setTimeout(resolve,350))');
    assert.equal(await cdp.eval('document.querySelector(".rd-reading-tip")===null && document.activeElement===readOpen'),true);
    await cdp.eval("readToggle.setAttribute('aria-expanded','false')");
    await mouse('#readOpen');await mouse('#readToggle');
    await cdp.eval('readToggle.click()');
    await cdp.eval('new Promise(resolve=>setTimeout(resolve,350))');
    assert.equal(await cdp.eval('document.querySelector(".rd-reading-tip")'),null);
    await click('#readTip');await visible(tip);
    await cdp.eval("document.querySelector('#readHost').close()");await gone(tip);
    await cdp.eval('document.querySelector("#readHost").remove()');
    await cdp.eval("document.body.append(rdtReading.hint('Value','Temporary hint'));document.body.lastElementChild.click()");
    await visible(tip);
    await cdp.eval("document.querySelector('body > [data-rd-help=tip]').remove()");
    await gone(tip);
    await resize(1360,850);await locale('zh-CN','light');
    await cdp.eval("navigateAppPage('settings')");await visible('#uiLanguage');
    await screenshot('42-preferences');
    const details='.rdt-preference button[data-rd-help=details]';
    await visible(details);
    assert.equal(await cdp.eval("document.querySelectorAll('.rdt-preference button[data-rd-help=details]').length"),3);
    await click(details);await visible(dialog);
    await wait('reminder detail','document.querySelector(".rd-reading-body").innerText.includes("7 天")');
    await screenshot('43-reminders');await escape();await gone(dialog);
    await resize(390,664);await locale('en','dark');
    await click(details);await visible(dialog);await fits(dialog);await tick();
    assert.doesNotMatch(await cdp.eval('document.querySelector(".rd-reading-dialog").innerText'),/[一-龥]/);
    await screenshot('44-reminders-mobile');await click('.rd-reading-close');await gone(dialog);
    assert.ok(await cdp.eval('document.documentElement.scrollWidth<=innerWidth+1'));
    await resize(1360,850);await locale('zh-CN','light');
    await cdp.eval(`Object.assign(window.rdtNative,{pickLocal:async()=>({cancelled:true}),readLocal:async()=>{throw Error('Unexpected read')}});
        document.documentElement.dataset.motion='reduce'`);
    const pages=[['home','#homeWorkspaceTools'],['local','#local-title-structure'],['features','.fc-card'],['transfers','#trBody'],['jobs','#jobQueryHint'],['terminal','#termHolder'],['settings','#uiLanguage']];
    const layout=async (id,selector,width)=>{
        await cdp.eval("navigateAppPage("+q(id)+")");await visible(selector);await tick();
        const review=await cdp.eval(`(()=>{
            const prose=[...document.querySelectorAll('#app p,#app .muted,#app .local-task-hint,#app .fc-intro,#app small')]
               .filter(v=>v.getBoundingClientRect().width && v.innerText.trim().length>23 && !v.closest('[hidden],.xterm,code,pre'))
               .map(v=>[v.className,v.innerText.trim()]);
            return {overflow:document.documentElement.scrollWidth-innerWidth,prose};
        })()`);
        if (process.env.RDT_READING_AUDIT)console.log('LAYOUT',id,width,JSON.stringify(review));
        assert.ok(review.overflow<=1,id+' at '+width+'px overflows by '+review.overflow);
    };
    for(const [w,h,lang,theme] of [[1360,850,'zh-CN','light'],[390,700,'en','dark']]){
        await resize(w,h);await locale(lang,theme);
        for(const [id,selector] of pages) {
            await layout(id,selector,w);
            if(w===1360&&id!=='settings')await screenshot('45-'+id);
        }
    }
    // Open the real controls with the fixture transport. Nothing is saved.
    const prose=selector=>cdp.eval('document.querySelector('+q(selector)+').innerText');
    const explain=async (control,expected)=>{
        await visible(control);await click(control);await visible(dialog);await fits(dialog);
        assert.match(await prose(dialog),expected);
        await escape();await gone(dialog);
    };
    for(const [lang,mode,w] of [['zh-CN','light',1360],['en','dark',390]]){
        const en=lang==='en';
        await resize(w,en?700:850);await locale(lang,mode);
        await layout('features','#featureSearch',w);
        assert.equal(await cdp.eval("document.querySelector('#featureFilterPanel').hidden"),true);
        await click('[data-feature-filters]');await visible('#featureAccess');await click('[data-category=model]');
        await click('[data-feature-filters]');await tick();
        assert.ok((await prose('[data-feature-filters]')).includes(await cdp.eval("document.querySelector('[data-category=model]').textContent")));
        await visible('[data-feature-reset]');await click('[data-feature-reset]');
        await layout('local','#localStructureTools',w);
        await click('#localStructureTools');await visible('#localStructureHub[open]');
        await explain('#localStructureHub .rd-reading-link',/\.mhresult/);
        await visible('#localStructureHub[open]');await click('#localStructureHub header button');
        await layout('jobs','#jobQueryHint',w);
        await explain('.rdt-job-usage [data-rd-help]',/CPUTime/);
        await layout('transfers','#trBody',w);await click('[data-ttab=download]');
        await click('#trBody [data-rd-help]');await visible(tip);
        assert.match(await prose(tip),en?/number/i:/编号/);await escape();await gone(tip);
        await layout('settings','#addSettings',w);await click('#addSettings');await visible('#mode');
        await cdp.eval("document.querySelector('#mode').value='key'; document.querySelector('#mode').dispatchEvent(new Event('change'))");
        await visible('#keyFields [data-rd-help]');await tick();
        if(en)assert.doesNotMatch(await prose('#keyFields'),/[一-龥]/);
        await click('#keyFields [data-rd-help]');await visible(tip);await fits(tip);
        await escape();await gone(tip);await visible('#keyFields');await click('#closeSheet');
        await cdp.eval("openDir("+q(sid)+","+q(root)+")");await listing();await tick();
        assert.ok(await cdp.eval("document.documentElement.scrollWidth<=innerWidth+1"));
        if(!en)await screenshot('46-files');
        await cdp.eval("rdtReader.compare({path:'/fixture/A'},{path:'/fixture/B'},'A\\n1','A\\n2')");
        await visible('#diffResult');await click('.rdt-diff-actions [data-rd-help]');await visible(tip);await fits(tip);
        assert.match(await prose(tip),en?/delete|remov/i:/删除/);
        await escape();await gone(tip);await visible('#diffResult');
        await click('#diffSide');await visible('.ed-compare');await tick();
        await escape();await visible('#diffResult');await click('#closeSheet');
    }
    console.log('PASS hover, keyboard, click, Escape, focus restoration, safe text and stacked dialogs');
};
