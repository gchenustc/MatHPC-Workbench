'use strict';
// A periodic square straddles x=0. A separate dimer forms twice and its one-frame
// dropout must not be reported as an additional bond event with persistence 2.
module.exports=async function evolution(ctx){
    const {assert,click,open,wait,screenshot,clickText,demo,fs,path,exec,settle,lang,press,seen,no,cdp,field,fit}=ctx;
    const total=150;
    const xyz=Array.from({length:total},(_,i)=>{
        const together=(i>=9 && i<66 && i!==21) || i>=93;
        return ['6','Lattice="8 0 0 0 8 0 0 0 8" Properties=species:S:1:pos:R:3 pbc="T T T" step='+i*10,
            'C 7.5 0 0','C 0.5 0 0','C 0.5 1 0','C 7.5 1 0','N 4 4 4','N '+(together?'5':'6')+' 4 4',''].join('\n');
    }).join('');
    const ener=['# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]',
        ...Array.from({length:total},(_,i)=>[i*10,i*5,1,300+Math.max(30-i,0)*8+3*Math.cos(i*1.38),
            -4+.2*Math.sin(i*2.19),-3+Math.max(30-i,0)*.04+.017*Math.sin(i*1.49),.12].join(' ')),''].join('\n');
    await fs.writeFile(path.join(demo,'networks.xyz'),xyz);
    await fs.writeFile(path.join(demo,'run-1.ener'),ener);
    await fs.writeFile(path.join(demo,'run-01.out'),ctx.cp2k.replace(' **** PROGRAM ENDED',
        ' MD| Step number    3\n MD| Time [fs]    1.5\n MD| Potential energy [hartree]    -2.85   -2.9\n MD| *******\n **** PROGRAM ENDED'));
    await click('#localFolder');await seen('.local-name[title="networks.xyz"]');
    for(const [name,key] of [['OUTCAR','vasp'],['log.lammps','lammps'],['run-01.out','cp2k']]){
        await open(name);
        const button='[data-md-log="'+key+'"]:enabled';
        try{
            await seen(button);await click(button);await seen('[data-rs=md-summary] strong');
            await press('md-dat');await wait('MD data for '+name,'window.fixture.saves.at(-1)?.text.includes('+JSON.stringify(name)+')');
            await press('md-locate');await no('.ne-study');
        }catch(e){console.error(name,await exec(()=>document.querySelector('.ne-study,.vout-status,.la-message,.cp2k-note')?.innerText));throw e;}
        await cdp.eval('leaveStructure()');
        await wait('return to local files','document.querySelector(\'.local-name[title="networks.xyz"]\')?.offsetWidth && !document.querySelector(".local-desk").inert');
    }
    await open('networks.xyz');await seen('.swb-canvas');
    const site=k=>'.swb [data-net="'+k+'"]';
    const tap=k=>click(site(k));
    const set=(k,v)=>exec((s,value)=>{
        const node=document.querySelector(s);
        if(!node || node.disabled)throw Error('Unavailable '+s);
        if(typeof value==='boolean')node.checked=value;
        else node.value=String(value);
        if(typeof value!=='boolean' && node.value!==String(value))throw Error('Unknown option '+s+' '+value);
        node.dispatchEvent(new Event('input',{bubbles:true}));
        node.dispatchEvent(new Event('change',{bubbles:true}));
    },site(k),v);
    const txt=k=>exec(s=>document.querySelector(s)?.innerText,site(k));
    const fold=k=>exec(s=>{let n=document.querySelector(s);while(n){if(n.tagName==='DETAILS')n.open=true;n=n.parentElement;}},site(k));
    const done=async()=>{
        await tap('run');
        await wait('network results','document.querySelector(".ne-result")?.offsetWidth && !document.querySelector(".ne-result").inert && document.querySelector(".ne-inspect")?.offsetWidth',10000);
    };
    const at=n=>wait('sample at frame '+n,'document.querySelector(".ne-inspect").offsetWidth && document.querySelector(".ne-title").textContent.startsWith("帧 '+n+' ·")');
    const saved=label=>wait('DAT '+label,'window.fixture.saves.at(-1)?.text?.includes('+JSON.stringify(label)+')');
    const scroll=async name=>{await exec(s=>document.querySelector(s).scrollIntoView({block:'start'}),name);await settle();};
    try{
        await clickText('.swb [role=tab]','分析');await click('.swb-section-choice[data-section=structure]');
        await click('[data-work-tool=network]');await seen(site('cutoff'));
        await set('cutoff','uniform');await set('distance',1.14);
        await done();
        assert.match(await txt('counts'),/总键数\s*4\b/);assert.match(await txt('counts'),/最短路径环\s*1/);
        await set('color','rings');await set('example','0');
        assert.match(await txt('ring-info'),/1 个环.*#/);assert.match(await txt('legend'),/4/);
        await tap('select');await seen('.ne-badge');
        await scroll('.ne-title');await screenshot('network-zh','.swb',true);
        await set('color','cluster');await set('formula','C4');
        assert.match(await txt('legend'),/C4/);
        await fold('sites');await tap('sites');await saved('translation rank');
        await tap('bonds');await saved('site_b');
        await tap('off');assert.ok(await exec(()=>document.querySelector('.ne-badge').hidden));
        await fold('mode');await set('mode','scan');await set('last',total);
        await tap('run');assert.match(await txt('status'),/ID/);await set('order',true);
        await exec(()=>{document.querySelector('[data-net=run]').click();document.querySelector('[data-net=cancel]').click();});
        await wait('network cancelled','document.querySelector("[data-net=status]").innerText.includes("取消")');
        await done();
        assert.match(await txt('samples'),/150 帧.*3 次变化/);
        await tap('show-events');await tap('next-event');await at(10);
        assert.match(await txt('event-info'),/\+ #5–#6/);
        await tap('next-event');await at(67);assert.match(await txt('event-info'),/− #5–#6/);
        await tap('prev-event');await at(10);
        await set('event-type','broken');await tap('events-dat');await saved('confirmed_frame');
        const count=await exec(()=>window.fixture.saves.at(-1).text.trim().split('\n').filter(r=>!r.startsWith('#')).length);
        assert.equal(count,1);
        await tap('lifetimes');await saved('left_censored');
        await set('event-type','all');
        await fold('log-load');await tap('log-list');await seen(site('log-files'));
        await set('log-files','run-1.ener');await tap('log-load');await seen(site('log-confirm'));
        await tap('log-apply');assert.match(await txt('log-info'),/确认/);
        await set('log-confirm',true);await tap('log-apply');await seen(site('log-summary'));
        assert.match(await txt('log-summary'),/150 \/ 150/);assert.match(await txt('lifetime'),/285/);
        await scroll('[data-net=log-summary]');await screenshot('evolution-zh','.swb',true);
        await set('cursor',93);await at(94);
        await fold('summary-dat');await tap('summary-dat');await saved('temperature');
        await tap('species-dat');await saved('label\tcount');
        await tap('plot');await seen('.rs-studio img');await press('close','.rs-studio');await no('.rs-studio');
        await tap('md');await seen('[data-rs=md-summary] strong');
        await screenshot('equilibration-zh','.ne-study',true);await fit('.ne-study');
        await field('md-view','acf');await press('md-dat');await saved('lag_samples');
        await field('md-view','blocks');await press('md-dat');await saved('block_mean');
        await field('md-view','raw');await press('md-dat');await saved('trailing_mean');
        await press('md-plot');await seen('.rs-studio img');await press('close','.rs-studio');await no('.rs-studio');
        await press('close','.ne-study');await no('.ne-study');
        await lang('en');await wait('localized network','document.querySelector(".ne-title").innerText.startsWith("Frame")');
        assert.match(await txt('log-summary'),/Matched 150 .*run 1/);
        await wait('current network available','!!document.querySelector("[data-net=counts]")?.innerText.trim()');
        await scroll('.ne-title');await screenshot('network-en','.swb',true);
        await scroll('[data-net=log-summary]');await screenshot('evolution-en','.swb',true);
        await tap('md');await seen('[data-rs=md-summary] strong');
        await screenshot('equilibration-en','.ne-study',true);
        await fit('.ne-study');await press('close','.ne-study');await no('.ne-study');
        await fold('log-load');await fold('axis');await fold('mode');
        for(const [width,height,deviceScaleFactor] of [[1360,830,1],[960,700,1.25],[720,540,1],[390,694,1.5]]){
            await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});await settle();
            const overflow=await exec(()=>[...document.querySelectorAll('.swb-network,.ne-fold,.ne-stats,.ne-inspect,.ne-row,.ne-chart,.ne-section,.ne-lanes,.ne-result,.ne-overview')].filter(n=>n.offsetWidth && n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth,n.innerText.slice(0,65)]));
            assert.deepEqual(overflow,[],JSON.stringify({width,overflow}));
        }
        await cdp.send('Emulation.clearDeviceMetricsOverride');await settle();
        await lang('zh-CN');await set('stride',3);assert.ok(await exec(()=>document.querySelector('.ne-result').hidden));
        await done();assert.match(await txt('samples'),/50 帧/);
        await exec(()=>{
            const s=document.querySelector('input[aria-label="轨迹帧序号"]');
            s.value=5;s.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await seen(site('restore'));assert.ok(await exec(()=>document.querySelector('.ne-badge').hidden));
        await tap('restore');await seen('.ne-inspect');
        await exec(async()=>{
            const slider=document.querySelector('[data-net=cursor]');
            for(const value of [20,30,2,0,16,47,48,0,7]){
                slider.value=value;slider.dispatchEvent(new Event('input',{bubbles:true}));
                await new Promise(done=>requestAnimationFrame(()=>done()));
            }
        });
        await at(22);
        assert.equal(await exec(()=>document.querySelector('[data-net=cursor]').value),'7');
        await tap('clear');assert.ok(await exec(()=>document.querySelector('.ne-badge').hidden));
        await set('mode','single');await click('.swb-analysis-back');
        await click('.swb-section-choice[data-section=motion]');await click('[data-work-tool=network-trajectory]');
        await seen(site('first'));assert.equal(await exec(()=>document.querySelector('[data-net=mode]').value),'scan');
        await click('.swb-analysis-back');
        assert.equal(await exec(()=>document.activeElement.dataset.workTool),'network-trajectory');
    }catch(e){
        console.error(await exec(()=>JSON.stringify({summary:document.querySelector('.swb-network')?.innerText?.slice(-920),
            study:document.querySelector('.ne-study')?.innerText?.slice(-400),last:window.fixture.saves.at(-1)?.text?.slice(0,220)})));
        throw e;
    }
    console.log('PASS networks, rings, clusters, trajectory events, lifetimes, log links, MD statistics, figures, DAT and bilingual layouts');
};
