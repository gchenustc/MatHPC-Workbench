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
            await seen(button);
            if(key==='lammps')await exec(()=>{
                for(const [k,v] of [['x-axis','step'],['y-axis','2']]){
                    const select=document.querySelector('[data-la='+k+']');
                    select.value=v;select.dispatchEvent(new Event('change',{bubbles:true}));
                }
            });
            await click(button);
            if(key==='vasp'){
                // Three ionic records but only two actual temperatures. Do not silently
                // analyze energy or a target in place of the checked series.
                await wait('two measured temperatures',`document.querySelector('[data-rs=md-status]')?.textContent.includes('3 个有效')`);
                assert.equal(await exec(()=>document.querySelector('[data-rs=md-channel]').value),'temperature');
                assert.ok(await exec(()=>document.querySelector('[data-rs=md-dat]').disabled));
                await field('md-channel','energy');
            }
            await seen('[data-rs=md-summary] strong');
            await press('md-dat');await wait('MD data for '+name,'window.fixture.saves.at(-1)?.text.includes('+JSON.stringify(name)+')');
            if(key==='lammps'){
                const text=await exec(()=>window.fixture.saves.at(-1).text);
                assert.match(text,/axis=step unit=step/);
                assert.deepEqual(text.trim().split('\n').filter(s=>!s.startsWith('#')).map(s=>s.split('\t').map(Number))
                    .map(r=>[r[1],r[2],r.at(-1)]),[[0,298.3,0],[100,303.1,100],[200,301.6,200],[300,297.9,300]]);
            }
            await press('md-locate');await no('.ne-study');
        }catch(e){console.error(name,await exec(()=>document.querySelector('.ne-study')?.innerText||document.querySelector('.vout-status,.la-message,.cp2k-note')?.innerText));throw e;}
        await cdp.eval('leaveStructure()');
        await wait('return to local files','document.querySelector(\'.local-name[title="networks.xyz"]\')?.offsetWidth && !document.querySelector(".local-desk").inert');
    }
    await checkCpRange(ctx);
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
        await set('channel','log-temperature');
        await tap('plot');await seen('.rs-studio img');
        const [temperature]=await require('./check-plot-units.cjs')(ctx,'fs','K',{samples:true});
        assert.equal(temperature[2][1],5);
        assert.equal(temperature[3][0],543);
        await press('close','.rs-studio');await no('.rs-studio');
        await tap('md');await seen('[data-rs=md-summary] strong');
        assert.equal(await exec(()=>document.querySelector('[data-rs=md-channel]').value),'log-temperature');
        await screenshot('equilibration-zh','.ne-study',true);await fit('.ne-study');
        await field('md-view','acf');await press('md-dat');await saved('lag_samples');
        await field('md-view','blocks');await press('md-dat');await saved('block_mean');
        await field('md-view','raw');await press('md-dat');await saved('trailing_mean');
        const table=await exec(()=>window.fixture.saves.at(-1).text);
        assert.match(table,/source_frame\tsource_step/);assert.match(table.trim().split('\n').at(-1),/\t150\t1490$/);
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
        // Changing the sampled frames invalidates the earlier row-order check.
        assert.equal(await exec(()=>document.querySelector('[data-net=order]').checked),false);
        await tap('run');
        await wait('new range requires row order','document.querySelector("[data-net=status]").innerText.includes("ID")');
        assert.ok(await exec(()=>document.querySelector('.ne-result').hidden));
        await set('order',true);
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

async function checkCpRange({assert,open,click,wait,exec,seen,settle,press,cdp,clickText,no,fit,lang,screenshot}){
    await open('run-1.ener');
    const button='[data-md-log=cp2k]:enabled',chart='.cp2k-output .vout-chart canvas.vout-plot';
    await seen(button);
    await exec(()=>{
        const set=(label,value)=>{
            const control=[...document.querySelectorAll('.cp2k-output label')].find(n=>n.firstElementChild?.textContent===label)?.control;
            if(!control)throw Error('Missing '+label);
            control.value=value;if(control.value!==value)throw Error(label+' cannot select '+value);
            control.dispatchEvent(new Event('change',{bubbles:true}));
        };
        set('绘图项目','temperature');set('横轴','ps');
    });
    await seen(chart);await exec(s=>document.querySelector(s).scrollIntoView({block:'center'}),chart);await settle();
    const {x,y,end}=await exec(s=>{
        const b=document.querySelector(s).getBoundingClientRect();
        return {x:b.left+b.width*.35,end:b.left+b.width*.85,y:b.top+b.height*.45};
    },chart);
    const mouse=(type,position,buttons)=>cdp.send('Input.dispatchMouseEvent',{type,x:position,y,button:'left',buttons,clickCount:1});
    await mouse('mousePressed',x,1);await mouse('mouseMoved',end,1);await mouse('mouseReleased',end,0);
    const saved=async action=>{
        const n=await exec(()=>window.fixture.saves.length);
        await action();await wait('new interval DAT','window.fixture.saves.length>'+n);
        return exec(()=>window.fixture.saves.at(-1).text);
    };
    const graph=await saved(()=>clickText('.cp2k-output button','导出可见区间 DAT'));
    const records=graph.trim().split('\n').filter(s=>s && !s.startsWith('#')).slice(1).map(s=>s.split('\t'));
    assert.ok(records.length>35 && records.length<125);
    const first=+records[0][2]/10+1,last=+records.at(-1)[2]/10+1;
    await click(button);await seen('[data-rs=md-summary] strong');
    const inputs=()=>exec(()=>['md-first','md-last','md-channel'].map(k=>document.querySelector('[data-rs='+k+']').value));
    assert.deepEqual(await inputs(),[String(first),String(last),'temperature']);
    const report=await saved(()=>press('md-dat'));
    assert.match(report,/axis=file unit=ps/);
    const rows=report.trim().split('\n').filter(s=>!s.startsWith('#')).map(s=>s.split('\t'));
    assert.equal(rows.length,records.length);
    for(const [i,r] of records.entries()){
        assert.equal(+rows[i][0],first+i);assert.equal(+rows[i].at(-1),+r[2]);
        assert.ok(Math.abs(+rows[i][1]-Number(r[3])/1000)<1e-12);
        assert.ok(Math.abs(+rows[i][2]-Number(r[6]))<1e-9);
    }
    await fit('.ne-study',[[1360,830,1],[720,540,1],[390,680,1],[320,620,1]]);
    await press('md-locate');await no('.ne-study');
    const cursor=await exec(()=>+document.querySelector('.cp2k-output .vout-chart input[type=range]').value);
    assert.equal(cursor,first-1);
    await lang('en');await seen(button);await click(button);await seen('[data-rs=md-summary] strong');
    assert.deepEqual(await inputs(),[String(first),String(last),'temperature']);
    await click('.ne-study details summary');
    assert.doesNotMatch(await exec(()=>document.querySelector('.ne-study').innerText),/[\u4e00-\u9fff]/);
    await fit('.ne-study',[[1360,830,1],[720,540,1],[390,680,1.5],[320,620,1]]);
    await click('.ne-study details summary');
    await screenshot('46-cp-range-en','.ne-study',true);
    await press('md-reset');await wait('reset MD report','document.querySelector("[data-rs=md-summary]")?.innerText.includes("150 / 0")');
    assert.deepEqual(await inputs(),['1','150','temperature']);
    await press('close','.ne-study');await no('.ne-study');await lang('zh-CN');
    await cdp.eval('leaveStructure()');
    await seen('.local-name[title="networks.xyz"]');
    console.log('CP2K MD · drag selected samples '+first+'–'+last+' of 150, all measured rows + time + return passed');
}
