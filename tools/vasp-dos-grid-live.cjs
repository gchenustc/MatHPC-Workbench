'use strict';
// Hand-checkable synthetic DOSCAR files only. No solver, account or licensed input.
// RDT_OUTPUT_CHECK_ONLY=vasp node tools/test_structure_live.js <Edge>
const header=['1 1 1 2','1 1 1 1 1','300','CAR','synthetic grid check'];
const text=(...lines)=>[...header,...lines,''].join('\n');
const mesh='fixture\n0\nGamma\n1 1 1\n0 0 0\n';
const files={
    '/fixture/DOSCAR':text('5 -5 4 1.5 1','-2 1 2 0 0','','-1 1 2 1 2','1 1 2 3 6','2 1 2 4 8'),
    '/fixture/DOSCAR.second':text('4 0 3 1 1','0 2 0','2 2 4','4 2 8').replace(/^1 1 /,'2 2 '),
    '/fixture/DOSCAR.bad':text('5 -5 2 0 1','0 2 0','0 2 0'),
    '/fixture/DOSCAR.dense':text('6.5 -6.5 13001 0 1',
        ...Array.from({length:13001},(_,i)=>[(i-6500)/1000,i===6501?80:0,i===6501?40:0,0,0].join(' '))),
    '/fixture/EIGENVAL':text('2 2 2','','0 0 0 0.5','1 -1 -1 1 1','2 1 1 0 0','','0.5 0 0 0.5','1 -1 -1 1 1','2 1 1 0 0')
};

for (const suffix of ['', '.second','.bad','.dense']) {
    files['/fixture/POSCAR'+suffix]='synthetic\n1\n3 0 0\n0 3 0\n0 0 3\nSi\n1\nDirect\n0 0 0\n';
    if (suffix==='.second') files['/fixture/POSCAR.second']=files['/fixture/POSCAR.second'].replace('Si\n1\n','Si\n2\n')+'.5 .5 .5\n';
    files['/fixture/INCAR'+suffix]='IBRION = -1\nISPIN = '+(suffix==='' || suffix==='.dense'?2:1)+'\n';
    files['/fixture/KPOINTS'+suffix]=mesh;
}
module.exports=async({cdp,f,files:live,wait,until,click,clickText,assert,sid,screenshot})=>{
    const q=JSON.stringify;
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const panel='.electronic-dos-grid',card=panel+' .output-check-item',save=panel+' [data-rs="dos-grid-save"]';
    const saveWindow=panel+' [data-rs="dos-window-save"]',detail=card+' .electronic-window-check';
    const button=name=>clickText('.electronic button',name);
    const select=(label,value)=>run((label,value)=>{
        const control=[...document.querySelectorAll('.electronic label')].find(l=>l.firstElementChild?.textContent===label)?.control;
        if(!control || control.disabled)throw Error('Control unavailable: '+label);
        if(typeof value==='boolean')control.checked=value;else control.value=value;
        control.dispatchEvent(new Event('input',{bubbles:true}));
        control.dispatchEvent(new Event('change',{bubbles:true}));
    },label,value);
    const read=()=>cdp.eval('document.querySelector('+q(panel)+').innerText');
    const ready=()=>wait('grid export available','document.querySelector('+q(save)+')?.disabled===false');
    const coverage=states=>wait('grid coverage '+states,
        '[...document.querySelectorAll('+q(card)+')].map(c=>c.dataset.coverage).join(",")==='+q(states));
    const range=async(low,high)=>{
        await select('起始能量 (eV)',String(low));await select('结束能量 (eV)',String(high));
    };
    const report=async(selector=save,suffix='-dos-grid.dat')=>{
        await ready();
        const before=await cdp.eval('window.fixture.saves.length');
        await click(selector);
        await wait('DOS grid DAT saved','window.fixture.saves.length>'+before);
        const {name,text}=await cdp.eval('window.fixture.saves.at(-1)');
        assert.ok(name.endsWith(suffix),name);
        const lines=text.trimEnd().split('\n');
        const keys=lines.find(x=>x.startsWith('# source\t')).slice(2).split('\t');
        return lines.filter(x=>!x.startsWith('#')).map(line=>{
            const values=line.split('\t');
            assert.equal(values.length,keys.length);
            return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
        });
    };
    const comparison=()=>report(saveWindow,'-dos-window.dat');
    const checkCleared=async()=>{
        assert.ok(await cdp.eval('document.querySelector('+q(saveWindow)+').disabled && !document.querySelector('+q(card+' [data-spin]')+')'));
        assert.ok(await cdp.eval('document.querySelector(".electronic-integrals").hidden && !document.querySelector(".electronic-integrals tbody tr") && document.querySelector(".electronic-integrals > button:last-child").disabled'));
    };
    await wait('home','!!document.querySelector("#downloadsHome")');
    await cdp.eval('openCase('+q(sid)+',"/fixture")');
    await wait('case electronic entry','[...document.querySelectorAll(".rdt-case button")].some(b=>b.textContent==="能带与态密度")');
    await clickText('.rdt-case button','能带与态密度');
    await coverage('full');await ready();
    await click('.electronic-integrals summary');
    await wait('joint SVG and integral table','document.querySelector(".electronic-preview")?.naturalWidth>0 && !!document.querySelector(".electronic-integrals table")');
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".electronic-integrals tbody tr")].map(x=>parseFloat(x.cells[3].textContent))'),[4,8]);
    const checks=await comparison();
    assert.deepEqual(checks.map(r=>[r.spin,r.trapezoid,r.delta_IDOS,r.difference,r.reason,r.first_line,r.last_line,r.unit]),
        [['up','4','4','0','ok','7','11','states/cell'],['down','8','8','0','ok','7','11','states/cell']]);
    const [a]=await report();
    assert.deepEqual([a.source,a.reference_mode,a.EMIN_eV,a.EMAX_eV,a.NEDOS,a.EF_eV,a.raw_first_eV,a.raw_last_eV,
        a.own_E_EF_first_eV,a.own_E_EF_last_eV,a.min_step_eV,a.max_step_eV,a.matched,a.first_line,a.last_line,a.warnings],
        ['/fixture/DOSCAR','raw','-5','5','4','1.5','-2','2','-3.5','0.5','1','2','4','7','11','endpoint-mismatch']);
    assert.match(await read(),/声明与实采端点不同/);
    const exportsState=()=>run(()=>{
        const footer=document.querySelector('.electronic-chart > .rdt-result-footer');
        return [...footer.querySelectorAll('button')].map(node=>node.disabled || !!node.closest('[hidden]'));
    });
    const noMainExports=async reason=>assert.deepEqual(await exportsState(),[true,true,true,true],reason);
    assert.deepEqual(await exportsState(),[false,false,false,false]);
    await select('态密度文件','DOSCAR.second');
    await noMainExports('Selecting an unread DOSCAR must not export the previous series as the current result');
    await checkCleared();
    const hint='.electronic-preview-note';
    assert.match(await cdp.eval('document.querySelector('+q(hint)+').textContent'),/读取数据/);
    const previous=await cdp.eval('document.querySelector(".electronic-plot img").src');
    const before=f.calls.length;
    f.deferRead('/fixture/DOSCAR.second');
    try {
        await button('读取数据');
        await until('new DOSCAR read actually pending',()=>f.calls.slice(before).some(x=>x.action==='structureStat' && x.args.path==='/fixture/DOSCAR.second'));
        await select('态密度文件','DOSCAR.dense');
        await noMainExports('A pending read must not make old results available');
    } finally {f.releaseRead();}
    await wait('an older read never replaces the plot after editing the source',
        '!document.querySelector(".electronic .vout-header .primary").disabled && document.querySelector(".electronic .vout-status").textContent.includes("取消")');
    assert.equal(await cdp.eval('document.querySelector(".electronic-plot img").src'),previous);
    await noMainExports('Late replies must not unlock the plot');
    await checkCleared();
    await select('态密度文件','/fixture/DOSCAR');
    await button('读取数据');await ready();
    assert.deepEqual(await report(),[a]);
    for(const [field,value,original] of [['能带文件','EIGENVAL.other','/fixture/EIGENVAL'],['对比能带文件','EIGENVAL.peer','']]) {
        await select(field,value);await noMainExports(field);
        await select(field,original);await ready();
    }
    assert.deepEqual(await run(()=>{
        const control=document.querySelector('.electronic-toolbar input[type=number]');
        control.value='-1';control.dispatchEvent(new Event('change',{bubbles:true}));
        return [...document.querySelectorAll('.electronic-chart > .rdt-result-footer button')].map(n=>n.disabled||!!n.closest('[hidden]'));
    }),[true,true,true,true],'Even a click in the same event turn must not export the previous energy range');
    await ready();
    assert.equal((await report())[0].matched,'3');
    await button('重置能量范围');await ready();
    assert.deepEqual(await report(),[a]);
    console.log('PASS VASP pending path edits abort the reader, keep the old image, and gate DAT, Origin and chart exports');
    const focus=selector=>run(s=>{document.querySelector(s).focus();return document.activeElement.matches(s);},selector);
    const key=async(key,code,virtual)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,text:type==='keyDown'&&key==='Enter'?'\r':''});
    };
    const guide=panel+' .output-check-head [data-rd-help=details]';
    assert.ok(await focus(guide));await key('Enter','Enter',13);
    await wait('Grid interpretation details','document.querySelector(".rd-reading-dialog[open]")?.innerText.includes("插值不会增加命中点数")');
    await key('Escape','Escape',27);
    await wait('Return to grid without closing DOS','!document.querySelector(".rd-reading-dialog")&&document.activeElement.matches('+q(guide)+')');
    assert.match(await read(),/声明与实采端点不同/);
    assert.ok(await focus(detail+' summary'));
    await key('Enter','Enter',13);
    await wait('open native comparison details','document.querySelector('+q(detail)+').open');
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll('+q(detail+' td')+')].map(n=>n.textContent)'),
        ['4','4','4','4','0','0','8','8','8','8','0','0']);
    await key('Escape','Escape',27);
    assert.ok(await cdp.eval('!document.querySelector('+q(detail)+').open && document.activeElement.matches('+q(detail+' summary')+')'));
    assert.ok(await focus(card+' input'));
    await key('ArrowUp','ArrowUp',38);
    await wait('blank line retained in original record','document.querySelector(".electronic-grid-record").textContent.includes("原文件行 9")');
    assert.match(await read(),/DOS \(↑, ↓\) = 1, 2/);
    assert.ok(await focus(card+' button:last-child'));
    await key('Enter','Enter',13);
    assert.match(await read(),/原文件行 11/);
    await select('镜像显示自旋下',false);
    assert.deepEqual(await report(),[a]);
    assert.deepEqual(await comparison(),checks);
    await select('DOS 自旋','down');
    assert.deepEqual(await comparison(),[checks[1]]);
    await select('DOS 自旋','all');
    await select('镜像显示自旋下',true);
    await select('图表','dos');await select('能量参考','dos');
    await coverage('full');
    const [own]=await report();
    assert.deepEqual([own.current_first_eV,own.current_last_eV,own.offset_eV],['-3.5','0.5','1.5']);
    await range(-4,0);await coverage('partial');
    const [partial]=await report();
    assert.deepEqual([partial.matched,partial.last_sample,partial.last_line,partial.covered_last_eV],['3','3','10','-0.5']);
    const [clip]=await comparison();
    assert.deepEqual([clip.window_low_eV,clip.window_high_eV,clip.overlap_low_eV,clip.overlap_high_eV,clip.covered_first_eV,
        clip.covered_last_eV,clip.partial,clip.trapezoid,clip.delta_IDOS],['-4','0','-3.5','0','-3.5','-0.5','true','3','3']);
    await range(-3,-2);await coverage('single');
    const [single]=await report();
    assert.deepEqual([single.matched,single.first_line,single.last_line],['1','9','9']);
    const [one]=await comparison();
    assert.deepEqual([one.reason,one.trapezoid,one.raw_delta_IDOS,one.interpolation_only],['single-sample','NA','NA','false']);
    await range(-2,-1);await coverage('none');
    const [none]=await report();
    assert.deepEqual([none.matched,none.first_sample,none.last_line,none.covered_first_eV],['0','NA','NA','NA']);
    const [gap]=await comparison();
    assert.deepEqual([gap.reason,gap.overlap_low_eV,gap.overlap_high_eV,gap.interpolation_only,gap.first_line,gap.difference],
        ['no-samples','-2','-1','true','NA','NA']);
    assert.match(await read(),/仅靠插值/);
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".electronic-integrals tbody tr")].map(x=>[parseFloat(x.cells[3].textContent),x.cells[5].textContent])'),[[1,'0'],[2,'0']]);
    await range(1,2);await coverage('none');
    const [outside]=await comparison();
    assert.deepEqual([outside.overlap_low_eV,outside.interpolation_only,outside.difference],['NA','false','NA']);
    await range(2,-1);await coverage('invalid-window');
    assert.ok(await cdp.eval('document.querySelector('+q(save)+').disabled'));
    await checkCleared();
    await range(-4,4);await coverage('partial');
    await select('能量参考','manual');await select('参考能量 (eV)','0.5');
    assert.equal((await report())[0].current_first_eV,'-2.5');
    await select('参考能量 (eV)','');await coverage('missing-reference');
    await noMainExports('Missing manual zero must not export raw energies as aligned');
    assert.ok(await cdp.eval('document.querySelector('+q(save)+').disabled'));
    await checkCleared();
    assert.ok(await cdp.eval('document.querySelector(".electronic-integrals").hidden'),
        'Do not retain the old DOS integration or DAT with an invalid manual reference.');
    await select('能量参考','raw');await ready();
    await select('能量参考','file');await select('参考文件','/fixture/DOSCAR.second');
    await coverage('missing-reference');
    await button('读取费米能');await coverage('partial');
    assert.equal((await report())[0].offset_eV,'1');
    live.set('/fixture/DOSCAR.second',text('4 0 3 ***** 1','0 2 0'));
    await button('读取费米能');await coverage('missing-reference');
    assert.ok(await cdp.eval('document.querySelector('+q(save)+').disabled'));
    await checkCleared();
    live.set('/fixture/DOSCAR.second',files['/fixture/DOSCAR.second']);
    await button('读取费米能');await coverage('partial');
    assert.equal((await report())[0].offset_eV,'1');
    await select('能量参考','raw');await ready();
    console.log('PASS VASP synthetic grid: joint, raw/own/manual offsets, blank lines, mirrored spins, keyboard, 4 coverage states, invalid inputs');

    await select('叠加其他 DOS','DOSCAR.second');
    await noMainExports('An unread overlay must not be omitted silently');
    const reload=async()=>{
        await button('读取数据');
        await wait('electronic read finished','!document.querySelector(".electronic .vout-header .primary").disabled');
    };
    await reload();
    await coverage('partial,partial');
    await select('能量参考','case');
    await coverage('missing-reference,missing-reference');
    await button('读取各算例参考');
    await coverage('partial,partial');
    const both=await report();
    const split=await comparison();
    assert.deepEqual(split.map(r=>[r.spin,r.source,r.offset_eV,r.divisor,r.trapezoid]),
        [['up','/fixture/DOSCAR','1.5','1','4'],['down','/fixture/DOSCAR','1.5','1','8'],['total','/fixture/DOSCAR.second','1','1','8']]);
    for (const [basis,unit] of [['atom','states/atom'],['formula','states/formula-unit']]) {
        await select('DOS 归一化',basis);
        const row=(await comparison())[2];
        assert.deepEqual([row.basis,row.unit,row.divisor,row.trapezoid,row.delta_IDOS,row.raw_trapezoid,row.raw_delta_IDOS],[basis,unit,'2','4','4','8','8']);
    }
    await select('DOS 归一化','cell');
    assert.deepEqual(await comparison(),split);
    assert.deepEqual(both.map(r=>[r.source,r.offset_eV,r.current_first_eV,r.current_last_eV,r.count]),
        [['/fixture/DOSCAR','1.5','-3.5','0.5','4'],['/fixture/DOSCAR.second','1','-1','3','3']]);
    await run(()=>{
        const node=document.querySelectorAll('.electronic-case-reference')[1].querySelector('select');
        node.value='manual';node.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await coverage('partial,missing-reference');
    const blocked=await report(),last=(await comparison()).at(-1);
    assert.deepEqual([last.source,last.reason,last.offset_eV,last.spin,last.trapezoid,last.raw_difference],
        ['/fixture/DOSCAR.second','missing-reference','NA','NA','NA','NA']);
    assert.equal(blocked[0].offset_eV,'1.5');
    assert.deepEqual([blocked[1].state,blocked[1].offset_eV,blocked[1].matched],['missing-reference','NA','NA']);
    await run(()=>{
        const node=document.querySelectorAll('.electronic-case-reference')[1].querySelector('input[type=number]');
        node.value='2';node.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await coverage('partial,partial');
    assert.equal((await report())[1].current_first_eV,'-2');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    await run(s=>{for(const d of document.querySelectorAll(s)) d.open=true;},detail);
    assert.ok(await focus(detail+' summary'));
    for(const language of ['en','zh']) {
        await run(l=>window.rdtLocale.setLanguage(l),language);
        await settle();
        assert.ok(await cdp.eval('document.activeElement.matches('+q(detail+' summary')+') && document.querySelector('+q(detail)+').open'));
        if(language==='en') {
            assert.match(await read(),/DOS grid check/);
            assert.match(await read(),/Trapezoid and ΔIDOS details/);
            assert.doesNotMatch(await read(),/[\u4e00-\u9fff]/);
        } else assert.match(await read(),/DOS 网格核对/);
        for(const theme of ['dark','light']) {
            await run(t=>document.documentElement.dataset.theme=t,theme);
            for(const [width,height,deviceScaleFactor] of [[1360,900,1],[960,700,1.25],[720,540,1],[390,640,1.5]]) {
                await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
                await settle();
                const overflow=await run(selector=>{
                    const grid=document.querySelector(selector),rect=grid.getBoundingClientRect();
                    if(!grid.offsetWidth || rect.left< -1 || rect.right>innerWidth+1)return ['viewport',rect.left,rect.right];
                    return [grid,...grid.querySelectorAll('div,section,dl,dd,dt,p,button,details,summary,table,th,td')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2)
                        .map(n=>[n.className,n.scrollWidth,n.clientWidth]);
                },panel);
                assert.deepEqual(overflow,[],JSON.stringify({width,language,theme,overflow}));
                if(width===390 && theme==='dark')await screenshot('dos-grid-'+language,panel);
            }
        }
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride');await settle();
    console.log('PASS VASP independent offsets, excluded source, report readback, responsive zh/en light/dark 1360×900, 960×700, 720×540, 390×640');
    await run(()=>{
        const second=document.querySelectorAll('.electronic-dos-curve')[1];
        second.open=true;second.querySelector('button').click();
    });
    await coverage('partial');
    assert.deepEqual((await report()).map(r=>r.source),['/fixture/DOSCAR']);
    assert.deepEqual((await comparison()).map(r=>r.spin),['up','down']);
    await select('能量参考','raw');await ready();
    await run(()=>{
        document.querySelector('.electronic .vout-header .primary').click();
        [...document.querySelectorAll('.electronic .vout-header button')].find(b=>b.textContent==='取消读取').click();
    });
    await wait('read cancelled','!document.querySelector(".electronic .vout-header .primary").disabled && document.querySelector(".electronic .vout-status").textContent.includes("取消")');
    await checkCleared();
    await select('叠加其他 DOS','');
    await select('态密度文件','DOSCAR.bad');
    await reload();
    await wait('failed read retains previous plot, no old grid report',
        'document.querySelector(".electronic .vout-status").textContent.includes("保留上次成功读取的图") && document.querySelector(".electronic-dos-grid").hidden');
    assert.ok(await cdp.eval('document.querySelector('+q(save)+').disabled'));
    await checkCleared();
    await noMainExports('Failed reread leaves only a preview');
    await screenshot('40-vasp','.electronic .vout-header',true);
    await select('态密度文件','DOSCAR.dense');
    await reload();await coverage('full');
    await range(0,.002);await coverage('full');
    const [dense]=await report();
    assert.deepEqual([dense.count,dense.matched,dense.first_sample,dense.last_sample,dense.first_line,dense.last_line],
        ['13001','3','6501','6503','6507','6509']);
    const spikes=await comparison();
    assert.deepEqual(spikes.map(r=>[r.spin,r.trapezoid,r.delta_IDOS,r.difference,r.first_line,r.last_line]),
        [['up','0.08','0','0.08','6507','6509'],['down','0.04','0','0.04','6507','6509']]);
    await button('保存电子分析会话');
    await range(2,3);await coverage('full');
    assert.equal((await comparison())[0].difference,'0');
    await button('恢复已保存会话');await coverage('full');
    assert.deepEqual(await comparison(),spikes);
    await button('导出 DOS DAT');
    await wait('existing DAT saved','window.fixture.saves.at(-1)?.name.endsWith("-dos.dat")');
    const dat=await cdp.eval('window.fixture.saves.at(-1).text');
    assert.match(dat,/\tup\t0\.001\t0\.001\t80\t80\t/);
    assert.match(dat,/\tdown\t0\.001\t0\.001\t40\t-40\t/);
    await select('图表','band');
    await wait('band-only has no grid evidence','document.querySelector(".electronic-dos-grid").hidden');
    await select('图表','joint');await coverage('full');
    assert.deepEqual(await report(),[dense]);
    await select('图表','dos');
    await select('能量参考','dos');
    await select('叠加其他 DOS','DOSCAR.second');
    await reload();await ready();
    await button('保存电子分析会话');
    await button('关闭电子结构');
    await wait('case before primary fails','!!document.querySelector(".rdt-case")');
    live.set('/fixture/DOSCAR.dense',files['/fixture/DOSCAR.bad']);
    await clickText('.rdt-case button','能带与态密度');
    await coverage('missing-reference');
    await noMainExports('Failed primary DOSCAR must not promote the overlay to the shared Fermi level');
    await select('能量参考','raw');await ready();
    assert.deepEqual((await report()).map(r=>[r.source,r.offset_eV]),[['/fixture/DOSCAR.second','0']]);
    console.log('PASS VASP failed primary DOSCAR never substitutes an overlay Fermi level; explicit raw recovery uses the surviving file');
    console.log('PASS VASP spin checks, normalization, no extrapolation, cancelled read, session restore, removal, failed read, recovery, 13,001-point narrow grid, unchanged mirrored DAT and joint view');
};
module.exports.files=files;
