'use strict';
// Exercise a real result while crossing the workbench's drawer breakpoint.
// A dialog can match :modal while its ancestor has display:none.
module.exports=async({cdp,wait,assert,click,clickText,button,set,listing,openSource,frame,screenshot})=>{
    const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const inspect=async(name,selector)=>{
        await wait(name+' open','document.querySelector('+JSON.stringify(selector)+')?.matches(":modal")');
        await settle();
        const report=await cdp.eval('('+((selector)=>{
            const d=document.querySelector(selector),r=d.getBoundingClientRect();
            const close=d.querySelector('button'),b=close?.getBoundingClientRect();
            return {width:r.width,height:r.height,overflow:d.scrollWidth-d.clientWidth,
                rendered:d.checkVisibility()&&r.width>0&&r.height>0,
                hit:!!b&&close.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),
                fits:r.x>=-1&&r.y>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1};
        })+')('+JSON.stringify(selector)+')');
        assert.ok(report.rendered&&report.fits&&report.hit&&report.overflow<=2,name+' '+JSON.stringify(report));
    };
    const compact=async(name,selector)=>{
        await inspect(name+' wide',selector);
        await size(390,744);await inspect(name+' narrow',selector);
        await screenshot('32-'+name+'-narrow',selector);
        assert.equal(await cdp.eval('document.querySelector(".swb-find-tools").getAttribute("aria-expanded")'),'true');
        await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await wait('dismiss '+name,'!document.querySelector(".swb dialog:modal")');
        await click('.swb-back-to-view');
        await wait('recover keyboard focus','document.activeElement.matches(".swb-find-tools")&&!document.querySelector(".swb-view")?.inert');
        await size(1240,810);await settle();
    };
    await size(1240,810);
    await wait('workspace home','!!document.querySelector("#resumeFiles")?.onclick');
    await click('#resumeFiles');
    await wait('files','!!document.querySelector("#serverChoices button")||!!document.querySelector("#fileList")');
    if(await cdp.eval('!!document.querySelector("#serverChoices button")'))await click('#serverChoices button');
    await listing();await openSource();await frame(1,4);
    await clickText('.swb summary','均方位移 (MSD)');
    await button('计算 MSD');
    await wait('MSD plot','document.querySelector(".swb-msd-status").textContent.includes("条曲线")');
    await button('查看曲线');await compact('msd','.swb-msd dialog[open]');
    await clickText('.swb summary','径向分布与配位统计 (RDF)');
    await set('元素对（中心–邻居）','Si-O');await set('最大半径',3.6);await set('配位截断',2.5);
    await button('计算 RDF');
    await wait('RDF plot','document.querySelector(".swb-rdf dialog[open] .swb-fit-result")?.textContent.includes("平均配位数")');
    assert.match(await cdp.eval('document.querySelector(".swb-rdf dialog[open] .swb-fit-result").textContent'),/平均配位数 0\.6667 · 3 个中心样本/);
    await compact('rdf','.swb-rdf dialog[open]');
    // Resolve the worker only after leaving this task. A hidden modal here
    // makes the whole workbench inert even though no dialog is rendered.
    const runAway=async(control)=>{
        const during=await cdp.eval('('+((control)=>{
            const start=document.querySelector('.swb-rdf button[type=submit]');
            const leave=document.querySelector(control);
            if(!start.checkVisibility()||!leave.checkVisibility())return 'inaccessible trigger';
            start.click();leave.click();
            return {running:start.disabled,hidden:!start.checkVisibility()};
        })+')('+JSON.stringify(control)+')');
        assert.deepEqual(during,{running:true,hidden:true});
        await wait('RDF completed in background','!document.querySelector(".swb-rdf button[type=submit]").disabled');
        await settle();
        assert.equal(await cdp.eval('!!document.querySelector(".swb dialog:modal")'),false,'RDF took focus after '+control);
    };
    await cdp.eval(`(()=>{
        document.querySelector('.swb-rdf button[type=submit]').click();
        const d=document.createElement('dialog');d.id='other-dialog';
        d.innerHTML='<button>Return</button>';document.body.append(d);d.showModal();
    })()`);
    await wait('RDF finished behind another dialog','!document.querySelector(".swb-rdf button[type=submit]").disabled');
    await settle();
    assert.equal(await cdp.eval('document.querySelectorAll("dialog:modal").length===1&&document.activeElement.matches("#other-dialog button")'),true);
    await cdp.eval('document.getElementById("other-dialog").remove()');
    await runAway('.swb-analysis-back');
    await button('RDF 与配位统计');
    await button('查看 RDF 图表');await inspect('RDF reopen','.swb-rdf dialog[open]');
    await cdp.eval('document.querySelector(".swb-rdf dialog[open]").close()');
    await size(390,744);await settle();await click('.swb-find-tools');await settle();
    await runAway('.swb-back-to-view');
    assert.equal(await cdp.eval('document.querySelector(".swb-find-tools").getAttribute("aria-expanded")'),'false');
    await size(1240,810);await settle();
    await button('查看 RDF 图表');await inspect('RDF after drawer close','.swb-rdf dialog[open]');
    await cdp.eval('document.querySelector(".swb-rdf dialog[open]").close()');
    await clickText('.swb summary','空间群与标准晶胞');await button('识别空间群');
    await compact('symmetry','.swb-standard-dialog[open]');
    await button('关闭工作台');await listing();
    await wait('release parsers','fixture.activeWorkers===0');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS MSD, RDF and symmetry modal visibility, hit-testing, Escape, background results and drawer focus after resize');
};
