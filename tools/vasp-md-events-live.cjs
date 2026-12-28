'use strict';
// Synthetic motion below the geometric tolerance. The two possible frame
// interpretations coincide spatially but have distinct ionic step labels.
// RDT_OUTPUT_CHECK_ONLY=vasp-md node tools/test_structure_live.js <Edge>
module.exports=async({cdp,files,wait,assert,click,button,clickText,set,openAtomCriteria,outcarStep,sid,screenshot,saves})=>{
    const out='/fixture/OUTCAR',xd='/fixture/XDATCAR.link';
    const temperatures=[375,375.02,525,524.97];
    const fixture=(steps,block=2,smass=-1)=>[
        'vasp.5.4.4.18Apr17',' NIONS = 2 IBRION = 0 NSW = '+steps,
        ' POTIM = 0.01 NELM = 4 ISIF = 2 NBLOCK = '+block+'; KBLOCK = 1',
        ' TEBEG = 300.0; TEEND = 600.0 SMASS = '+smass,' VRHFIN =Si: s2p2',' VRHFIN =O: s2p4',' ions per type = 1 1',
        ...Array.from({length:steps},(_,i)=>outcarStep(i+1,true,temperatures[i]||600)
            .replace(' 0 0 0  1.0',' '+((i+1)*.0004)+' 0 0  1.0')),
        ' General timing and accounting informations for this job:',''
    ].join('\n');
    files.set(out,fixture(4));
    files.set(xd,['Linked','1','8 0 0','0 8 0','0 0 8','Si O','1 1',
        'Direct configuration= 2','.0001 0 0','.125 .125 .125',
        'Direct configuration= 4','.0002 0 0','.125 .125 .125',''].join('\n'));
    const q=JSON.stringify,view='.vout',modal='.vout-scale-dialog[open]',trigger='[data-vasp-rescale]';
    const vbutton=label=>clickText(view+' button',label);
    const input=label=>'([...document.querySelectorAll(".vout label")].find(n=>n.firstElementChild?.textContent==='+q(label)+')?.control)';
    const vset=(label,value)=>cdp.eval('(()=>{const n='+input(label)+';n.value='+q(String(value))+';n.dispatchEvent(new Event("change",{bubbles:true}))})()');
    const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const ready=()=>wait('complete OUTCAR read','!!document.querySelector(".vout .vout-columns:not([hidden])") && document.querySelector(".vout-status")?.innerText.includes("已读取")');
    const open=async()=>{
        await cdp.eval('openVaspOutput('+q(sid)+','+q(out)+')');
        await ready();
        await vbutton('MD 热力学');
    };
    const dialog=async()=>{
        await click(trigger);
        await wait('rescale table visible','!!document.querySelector('+q(modal)+')');
    };
    const save=async(selector,label,suffix)=>{
        const n=(await saves()).length;
        await clickText(selector+' button',label);
        await wait('new DAT saved','window.fixture.saves.length>'+n);
        const file=(await saves()).at(-1);
        assert.ok(file.name.endsWith(suffix),file.name);
        return file.text.split('\n');
    };
    const lang=async en=>{
        await cdp.eval('document.documentElement.dataset.theme='+q(en?'dark':'light')+';window.rdtLocale.setLanguage('+q(en?'en':'zh-CN')+')');
        await wait('rescale label translated','document.querySelector('+q(trigger)+')?.textContent==='+q(en?'Rescaling & frames':'缩放与轨迹'));
    };
    const dom=expr=>cdp.eval('(()=>{const d=document.querySelector('+q(modal)+');return '+expr+'})()');
    await wait('home','!!document.querySelector("#downloadsHome")');
    await size(1360,900);await open();
    assert.equal(await cdp.eval('document.querySelectorAll(".vout-legend input:checked").length'),2);
    const dat=await save('.vout-export-tools','导出 DAT','-vasp-temperature.dat');
    assert.equal(dat[0],'time_ps\tionic_step\ttemperature_K\testimated_rescale_target_K');
    assert.deepEqual(dat.slice(1,5),['0\t1\t375\t375','0.00001\t2\t375.02\t','0.00002\t3\t525\t525','0.00003\t4\t524.97\t']);
    const box='.vout .vout-export-tools .rdt-figure-export';
    const setFigure=type=>cdp.eval('(()=>{const el=document.querySelector('+q(box)+');el.open=true;el.querySelector("select").value='+q(type)+'})()');
    await setFigure('svg');await click(box+' button');
    await wait('event SVG ready','window.fixture.saves.at(-1)?.name.endsWith(".svg")');
    const svg=(await saves()).at(-1).text;
    assert.equal((svg.match(/<circle [^>]*fill="none" stroke="#228f75"/g)||[]).length,3,'two hollow events and a legend symbol');
    assert.doesNotMatch(svg,/<(?:path|line) [^>]*stroke="#228f75"|NaN|undefined/);
    const index=await cdp.eval('window.fixture.images.length');
    await wait('SVG button enabled','!document.querySelector('+q(box+' button')+').disabled');
    await setFigure('png');await click(box+' button');
    await wait('event PNG downloaded','window.fixture.images.length==='+String(index+1));
    const png=await cdp.eval('window.fixture.images.at(-1)');
    assert.deepEqual([png.width,png.height],[1600,940]);
    await cdp.eval('document.querySelector('+q(box)+').open=false');
    await click(view+' .vout-export-tools .rs-studio-open');
    await wait('studio rendered','document.querySelector(".rs-studio img")?.naturalWidth>0');
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".rs-studio .rs-series-item")].map(n=>[!!n.querySelector("[data-rs=series-points]"),n.innerText.includes("独立散点，无连线")])'),[[true,false],[false,true]]);
    await click('.rs-studio [data-rs=close]');
    await wait('studio closed','!document.querySelector(".rs-studio")');
    await dialog();
    assert.deepEqual(await dom('[...d.querySelectorAll("tbody tr")].map(tr=>[...tr.cells].map(c=>c.textContent))'),
        [['1','375','375','2'],['3','525','525','4']]);
    const report=await save(modal,'导出整段 DAT','-vasp-rescale.dat');
    assert.equal(report[0],'ionic_step\testimated_rescale_target_K\ttemperature_K\ttemperature_source\tplanned_xdatcar_step');
    assert.deepEqual(report.slice(1,3),['1\t375\t375\tOUTCAR\t2','3\t525\t525\tOUTCAR\t4']);
    await click(modal+' button[data-ionic-step="3"]');
    assert.equal(await cdp.eval(input('定位离子步')+'.value'),'3');
    assert.ok(await cdp.eval('document.querySelector(".vout-record").innerText.includes("525 K")'));
    for(const en of [false,true]){
        await lang(en);
        for(const [width,height] of [[1360,900],[390,700],[320,600]]){
            await size(width,height);
            const name='45-'+width+'-'+(en?'en':'zh');
            await cdp.eval('document.querySelector(".vout-top").scrollIntoView({block:"start"})');
            if(width===1360){
                const contrast=await cdp.eval("(()=>{const t=document.querySelector('.vout-aside [role=tab][aria-selected=true]'),s=getComputedStyle(t);return [s.color,s.backgroundColor];})()");
                const luma=css=>css.match(/[0-9.]+/g).slice(0,3).reduce((total,v,i)=>{
                    const u=Number(v)/255;
                    return total+[.2126,.7152,.0722][i]*(u<=.04045?u/12.92:((u+.055)/1.055)**2.4);
                },.05);
                const [a,b]=contrast.map(luma);
                assert.ok(Math.max(a,b)/Math.min(a,b)>=4.5,'selected sidebar tab contrast '+contrast.join(' / '));
                await screenshot(name+'-plot');
            }
            await dialog();
            await click(modal+' summary');
            await wait('localized event explanation', 'document.querySelector('+q(modal+' details')+').innerText.includes('+q(en?'fixed-cell':'固定晶胞')+')');
            assert.ok(await dom('d.scrollWidth<=d.clientWidth+1&&[...d.querySelectorAll("td,th,button")].every(el=>el.scrollWidth<=el.clientWidth+1)'),name);
            if(en)assert.doesNotMatch(await dom('d.innerText'),/[\u4e00-\u9fff]/);
            await dom('Promise.all(d.getAnimations().map(a=>a.finished)).then(()=>true)');
            if(width!==320)await screenshot(name+'-events');
            await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
            await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
            await wait('escape returns focus to the opener','!document.querySelector('+q(modal)+') && document.activeElement.matches('+q(trigger)+')');
        }
    }
    await lang(false);await size(1360,900);
    await dialog();await click(modal+' button[data-ionic-step="4"]');
    assert.equal(await cdp.eval(input('定位离子步')+'.value'),'4');
    await cdp.eval('document.querySelector(".vout .vout-link").open=true');
    await vset('轨迹路径','XDATCAR.link');await vbutton('定位到轨迹');
    await wait('slow motion step 4 links only to frame 4','document.querySelector(".swb-status")?.textContent.includes("已匹配 OUTCAR 第 4 步 · XDATCAR 配置 4")',24000);
    await set('帧序号（从 1 开始）',1);await button('跳转');
    await wait('select configuration 2','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 2 帧 · 原始步号 2")');
    await openAtomCriteria();await set('原子属性','force');await button('计算原子属性');
    await wait('matching force source for similar geometries','document.querySelector(".swb")?.innerText.includes("/fixture/OUTCAR · 第 1 段 · 离子步 2")');
    await set('原子属性','none');
    await clickText('.swb [role=tab]','显示');
    await button('查看此帧 VASP 数据');
    await wait('configuration 2 links uniquely to step 2','document.querySelector(".vout-status")?.textContent.includes("已匹配 XDATCAR 配置 2 · OUTCAR 第 2 步")',24000);
    if(await cdp.eval('!!document.querySelector(".vout-geometry-dialog[open]")'))await vbutton('关闭结构预览');
    files.set(out,fixture(20));await open();await dialog();
    assert.equal(await dom('d.querySelectorAll("tbody tr").length'),8);
    await clickText(modal+' button','下一页');
    assert.equal(await dom('d.querySelectorAll("tbody tr").length'),2);
    await click(modal+' button[data-ionic-step="20"]');
    assert.equal(await cdp.eval(input('定位离子步')+'.value'),'20');
    files.set(out,fixture(4,2,-3));await open();
    assert.equal(await cdp.eval('!!document.querySelector('+q(trigger)+')'),false);
    assert.equal((await save('.vout-export-tools','导出 DAT','-vasp-temperature.dat'))[0],'time_ps\tionic_step\ttemperature_K');
    // No POTIM and no second temperature in OUTCAR. Pair only that measured
    // point, then inspect samples 2–5, never the hollow target markers.
    files.set(out,fixture(6).replace(' POTIM = 0.01','').replace(' kin. lattice EKIN_LAT=0.0 (temperature 375.02 K)',''));
    files.set('/fixture/OSZICAR',' 1 T= 375 F= -41 E0= -41\n 2 T= 378.25 F= -42 E0= -42\n 3 T= 525 F= -43 E0= -43\n');
    await open();
    await vbutton('补读同目录 OSZICAR');
    await wait('paired temperature from OSZICAR','document.querySelector(".vout-meta").textContent.includes("OSZICAR 核对 3 步")');
    await vset('横坐标','fs');await vset('步长 (fs/step)',.5);
    await vset('范围起点',.5);await vset('范围终点',2);
    const study='.ne-study[open]';
    const checkRange=async(start,stop)=>{
        await wait('MD summary','!!document.querySelector(".ne-study[open] [data-rs=md-summary] strong")?.offsetWidth');
        assert.deepEqual(await cdp.eval('["md-first","md-last","md-channel"].map(k=>document.querySelector(".ne-study [data-rs="+k+"]").value)'),
            [String(start),String(stop),'temperature']);
    };
    await click('[data-md-log=vasp]');
    await checkRange(2,5);
    assert.match(await cdp.eval('document.querySelector("[data-rs=md-notice]").innerText'),/OSZICAR 补值 1 \/ 4/);
    const n=(await saves()).length;
    await click(study+' [data-rs=md-dat]');
    await wait('MD measurement saved','window.fixture.saves.length>'+n);
    const raw=(await saves()).at(-1).text;
    assert.match(raw,/axis=manualStep unit=fs/);
    assert.match(raw,/sample_range=2\.\.5 valid=4 skipped=0/);
    const body=raw.trim().split('\n').filter(s=>!s.startsWith('#')).map(s=>s.split('\t').map(Number));
    assert.deepEqual(body.map(r=>[r[0],r[1],r[2],...r.slice(-2)]),
        [[2,.5,378.25,2,2],[3,1,525,3,0],[4,1.5,524.97,4,0],[5,2,600,5,0]]);
    await click(study+' [data-rs=md-locate]');
    assert.equal(await cdp.eval(input('定位离子步')+'.value'),'2');
    assert.equal(await cdp.eval(input('范围起点')+'.valueAsNumber'),.5);
    await vset('范围终点',1);
    await click('[data-md-log=vasp]');
    await wait('short selection cannot export','document.querySelector("[data-rs=md-status]")?.innerText.includes("3 个有效")');
    assert.ok(await cdp.eval('document.querySelector("[data-rs=md-dat]").disabled'));
    await click(study+' [data-rs=md-reset]');await checkRange(1,6);
    await click(study+' [data-rs=close]');
    await vset('范围起点',8);
    await click('[data-md-log=vasp]');
    await wait('no widening empty range','!document.querySelector(".ne-study")&&document.querySelector(".vout-status").innerText.includes("没有记录")');
    console.log('VASP MD study · manual clock, paired values, selection, reset and step return passed');
    console.log('VASP MD · sparse targets, full-run DAT, paging, slow links and forces, NVE, light/dark, 320–1360 passed');
};
module.exports.files={};
