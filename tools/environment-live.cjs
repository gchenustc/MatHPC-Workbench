'use strict';
module.exports=async function localEnvironment(ctx){
    const {assert,click,open,wait,screenshot,clickText,demo,fs,path,exec,settle,lang,press,seen,no,cdp}=ctx;
    const header=['4','Lattice="4 0 0 0 4 0 0 0 4" Properties=species:S:1:pos:R:3 pbc="T T T"'];
    const body=['Pt 0 0 0','Pt 0 2 2','Pt 2 0 2','Pt 2 2 0'];
    const same=[...header,...body].join('\n')+'\n';
    const changed=same.replace('Pt 0 0 0','Pt 0.95 0 0');
    await fs.writeFile(path.join(demo,'order.xyz'),same+changed+changed+same);
    await fs.writeFile(path.join(demo,'short.xyz'),same+same+'4\nMissing end\nPt 0 0 0\n');
    await click('#localFolder');await seen('.local-name[title="order.xyz"]');
    await open('order.xyz');await seen('.swb-canvas');
    await wait('localized row ID caution','document.querySelector(".swb-warnings").innerText.includes("XYZ 未提供原子 ID")');
    const site=k=>'.swb [data-local="'+k+'"]';
    const tap=k=>click(site(k));
    const set=(k,v)=>exec((s,value)=>{
        const node=document.querySelector(s);
        if(!node || node.disabled)throw Error('Unavailable '+s);
        if(typeof value==='boolean')node.checked=value;
        else node.value=String(value);
        node.dispatchEvent(new Event('input',{bubbles:true}));
        node.dispatchEvent(new Event('change',{bubbles:true}));
    },site(k),v);
    const txt=k=>exec(s=>document.querySelector(s)?.innerText,site(k));
    const done=async()=>{
        await tap('run');
        try{await wait('local environment results','document.querySelector(".le-result")?.offsetWidth && !document.querySelector(".le-result").inert',6000);}
        catch(e){console.error(await exec(()=>document.querySelector('.swb-environment')?.innerText));throw e;}
    };
    await clickText('.swb [role=tab]','分析');await click('.swb-section-choice[data-section=structure]');
    await click('[data-work-tool=environment]');await seen(site('cutoff'));
    await set('cutoff',3.4);await done();
    assert.match(await txt('stats'),/0.19094/);assert.match(await txt('legend'),/FCC · 4/);
    await tap('category');assert.match(await txt('picked'),/FCC/);
    await set('mode','scan');await set('last',4);await tap('run');
    await wait('row identity safeguard','document.querySelector("[data-local=status]").innerText.includes("ID")');
    await set('order',true);
    await exec(()=>{document.querySelector('[data-local=run]').click();document.querySelector('[data-local=cancel]').click();});
    await wait('worker stopped','document.querySelector("[data-local=status]").innerText.includes("取消")');
    await done();
    assert.match(await txt('jumps'),/2 \/ 3/);
    await set('color','shear');await seen('.le-ramp');
    await tap('seek');
    await wait('seeks first changed frame','document.querySelector(".le-heading").innerText.startsWith("帧 2") && !document.querySelector(".le-result").inert');
    await tap('sites');await wait('site DAT','window.fixture.saves.at(-1)?.text.includes("exx")');
    await tap('series-dat');await wait('summary DAT','window.fixture.saves.at(-1)?.text.includes("transitionPct")');
    const counts=await exec(()=>window.fixture.saves.at(-1).text.trim().split('\n').filter(row=>!row.startsWith('#')).length);
    assert.equal(counts,4);
    await tap('plot');await seen('.rs-studio img');await press('close','.rs-studio');await no('.rs-studio');
    await exec(()=>document.querySelector('.le-heading').scrollIntoView({block:'start'}));
    await settle();await screenshot('local-order-zh','.swb',true);
    await lang('en');await wait('analysis localized','document.querySelector(".le-heading").innerText.includes("Reference")');
    await wait('English row ID caution','document.querySelector(".swb-warnings").innerText.includes("Row numbers cannot verify")');
    for(const [width,height,deviceScaleFactor] of [[1360,830,1],[960,700,1.25],[720,540,1],[390,694,1.5]]){
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});await settle();
        await exec(()=>document.querySelector('.le-heading').scrollIntoView({block:'start'}));await settle();
        const overflow=await exec(()=>[...document.querySelectorAll('.swb-environment,.le-result,.le-stats,.le-series,.le-input')].filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
        assert.deepEqual(overflow,[],JSON.stringify({width,overflow}));
        if(width===960)await screenshot('local-order-en','.swb',true);
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride');await settle();
    await set('cutoff',2.4);assert.ok(await exec(()=>document.querySelector('.le-result').hidden));
    await done();assert.match(await txt('warning'),/Failed fits/);
    await tap('clear');assert.ok(await exec(()=>document.querySelector('.le-badge').hidden));
    await lang('zh-CN');await ctx.button('关闭工作台');await no('.swb-canvas');
    await wait('local list restored','!!document.querySelector(\'.local-name[title="short.xyz"]\')?.offsetWidth && !document.querySelector(".local-desk").inert');
    await open('short.xyz');await seen('.swb-canvas');await seen('.swb-notice-info');
    await click('.swb-notice-info > summary');
    const warning=await exec(()=>document.querySelector('.swb-notice-info > div').textContent);
    assert.match(warning,/Only (?:complete frames|the validated prefix)/);
    await lang('en');
    assert.equal(await exec(()=>document.querySelector('.swb-notice-info > div').innerText),warning);
    assert.ok(await exec(()=>document.querySelector('.swb-notice-info > summary').innerText.includes('Expand')));
    console.log('PASS local order, strain, atom selection, progress, cancel, frame search, DAT, plot, bilingual layouts');
};
