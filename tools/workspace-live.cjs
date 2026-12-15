// Exercise the same workbench entry point used by detached desktop windows.
module.exports=async({cdp,wait,click,button,clickText,field,set,screenshot,assert,canvasImage})=>{
    const size=(width,height,deviceScaleFactor=1)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    await wait('home ready','!!document.querySelector("#downloadsHome")');
    await size(1360,850);
    await cdp.eval(`(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.body.classList.add('rdt-structure-window');
        document.querySelector('#app').replaceChildren(host);
        // A synthetic open framework with bridging O and terminal N atoms.
        const atoms=[],span=3.24,pad=.56;
        function atom(element,...position){atoms.push({id:atoms.length+1,element,position});}
        for(let x=0;x<3;x++) for(let y=0;y<2;y++) for(let z=0;z<2;z++){
            const p=[pad+x*span,pad+y*span,pad+z*span];
            atom('Si',...p);
            for (let j=0;j<3;j++) if(![x,y,z][j] || !j && x===1) {
                const q=p.map((v,i)=>v+(i===j ? span/2 : 0));
                atom(j===1 ? 'N' : 'O',...q);
            }
        }
        const frame={atoms,cell:[[2*span+2*pad,0,0],[0,span+2*pad,0],[0,0,span+2*pad]],
            origin:[0,0,0],units:'angstrom',explicitIds:true,pbc:[false,false,false]};
        window.studio={frame,images:[]};
        window.openStudio=(count=1,model=frame)=>{
            window.studio.dispose?.();
            const source={format:'extxyz',count,trajectory:count>1,getFrame:async i=>({...model,step:i*10})};
            source.computeDoping=async (frame,settings,progress,signal)=>
                (await import('/structure/doping.mjs')).generateDoping(frame,settings,{progress,signal});
            source.computeMsd=async (settings,progress,signal)=>
                (await import('/structure/msd.mjs')).computeMsd(source,settings,{progress,signal});
            source.computeRdf=async (settings,progress,signal)=>
                (await import('/structure/rdf.mjs')).computeRdf(source,settings,{progress,signal});
            window.studio.dispose=mountWorkbench(host,{source,path:'examples/SiON.xyz',sessionKey:'studio',
                offline:true,onExport:async()=>{},onExportBatch:async()=>{},onExportImage:async data=>window.studio.images.push(data)});
        };
        window.openStudio();
    })()`);
    await wait('synthetic network','document.querySelector(".swb-frame-label")?.textContent.includes("32 个原子")');
    await settle();
    const pointer=async selector=>{
        const p=await cdp.eval('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n || n.disabled)return null;const r=n.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return [x,y,n.contains(hit),hit?.className]})()');
        assert.ok(p?.[2],selector+' is unreachable '+JSON.stringify(p));
        for(const type of ['mousePressed','mouseReleased']) await cdp.send('Input.dispatchMouseEvent',{type,x:p[0],y:p[1],button:'left',clickCount:1});
        await settle();
    };
    const key=async (key,modifiers=0)=>{
        for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers});
        await settle();
    };
    await button('＋');
    await screenshot('210-workspace');
    const task=id=>click('[data-work-tool="'+id+'"]');
    const tab=name=>clickText('.swb [role=tab]',name);
    const capture=async name=>{await settle();await screenshot(name);};
    const language=async name=>{await cdp.eval('window.rdtLocale.setLanguage('+JSON.stringify(name)+')');await settle();};
    if(process.env.RDT_SURFACE_COMPARE_ONLY==='1')return require('./surface-compare-live.cjs')({cdp,wait,pointer,click,button,tab,task,size,settle,language,assert,set,field,canvasImage,screenshot});
    if(process.env.RDT_ANALYSIS_RECIPE_ONLY==='1')return require('./analysis-recipes-live.cjs')({cdp,wait,key,assert,size,settle,language});
    if(process.env.RDT_RECIPE_LANGUAGE_ONLY==='1')return require('./recipe-language-live.cjs')({cdp,wait,pointer,size,settle,language,assert,screenshot});
    if(process.env.RDT_TASK_NAV_ONLY==='1'){
        return require('./task-navigation-live.cjs')({cdp,wait,pointer,key,size,settle,language,assert,screenshot});
    }
    if(process.env.RDT_INSPECTOR_ONLY==='1'){
        return require('./workspace-inspector-live.cjs')({cdp,wait,click,button,tab,task,pointer,key,size,settle,language,assert,screenshot});
    }
    await language('en');await capture('211-workspace-en');await language('zh-CN');
    await button('＋');
    await click('[data-finish=pearl]');
    await set('景深模糊 (%)',42);
    await set('清晰范围 (%)',17);
    await set('景深模糊斜率 (%)',132);
    await size(1440,980);await settle();
    await cdp.eval('document.querySelector(".swb-inspector").scrollTop=0');
    await capture('212-lighting');
    await language('en');await capture('213-lighting-en');await language('zh-CN');
    await button('撤销');
    assert.equal(await cdp.eval(field('景深模糊斜率 (%)')+'.valueAsNumber'),100);
    await button('重做');
    assert.equal(await cdp.eval(field('景深模糊斜率 (%)')+'.valueAsNumber'),132);
    await button('重置光影');
    await size(960,700);await capture('214-compact-studio');
    await language('en');await capture('215-compact-studio-en');await language('zh-CN');
    await size(1360,850);await settle();
    await tab('导出');await task('image');await set('图片格式','svg');
    await cdp.eval(field('透明背景')+'.click()');
    await capture('216-structure-vector');
    await language('en');await capture('217-structure-vector-en');await language('zh-CN');
    await button('预览矢量图');
    await wait('vector preview','document.querySelector(".swb-vector-dialog[open] img")?.naturalWidth>100');
    await capture('226-vector-preview');
    await language('en');await capture('227-vector-preview-en');await language('zh-CN');
    await button('关闭预览');
    await button('保存图片');
    await wait('vector export','window.studio.images.length===1');
    const svg=await cdp.eval('(async()=>{const s=await studio.images[0].blob.text();const d=new DOMParser().parseFromString(s,"image/svg+xml");return [d.documentElement.localName,d.querySelectorAll("circle[data-atom]").length,d.querySelectorAll("path").length,d.querySelectorAll("radialGradient").length,d.querySelectorAll("text").length,/data:image|<image|NaN|undefined|Infinity|<script/i.test(s)]})()');
    assert.equal(svg[0],'svg');assert.equal(svg[1],32);assert.ok(svg[2]>30 && svg[3]===3 && svg[4]>=3 && !svg[5],JSON.stringify(svg));
    await tab('显示');
    await pointer('[data-work-tool=atoms]');
    assert.equal(await cdp.eval('document.activeElement.dataset.workTool'),'atoms');
    await capture('220-atom-size');
    await language('en');await capture('221-atom-size-en');await language('zh-CN');
    await cdp.eval('document.documentElement.dataset.theme="dark";window.openStudio(12)');
    await wait('trajectory','document.querySelector(".swb-frame-label")?.textContent.includes("32 个原子")');
    await button('＋');
    await tab('分析');await capture('218-analysis-deck');
    await language('en');await capture('219-analysis-deck-en');await language('zh-CN');
    await tab('原子表');
    await click('[data-work-panel=selection] > summary');
    assert.ok(await cdp.eval('document.querySelector("[data-work-panel=selection]").open'));
    await tab('显示');await task('material');
    for(const [w,h,dpr] of [[1140,760,1],[960,700,1.25],[800,600,1.5],[720,540,1],[640,480,1.5],[520,720,2],[390,640,1]]) {
        await size(w,h,dpr);await settle();
        const compact=await cdp.eval('!!document.querySelector(".swb-find-tools").getClientRects().length');
        const canvas=await cdp.eval('(()=>{const r=document.querySelector(".swb-canvas").getBoundingClientRect();return [r.width,r.height,r.bottom,document.documentElement.scrollWidth]})()');
        assert.ok(canvas[0]>.5*w && canvas[1]>.42*h && canvas[2]<=h+1 && canvas[3]<=w+1,JSON.stringify({w,h,canvas}));
        await pointer('.swb-view-toggle');
        assert.ok(await cdp.eval('document.querySelector(".swb-view-menu.is-open")?.getBoundingClientRect().width>120'));
        await key('Escape');
        if (compact) {
            await pointer('.swb-find-tools');assert.ok(await cdp.eval('document.querySelector(".swb-view").inert'));
        }
        await pointer('[data-work-tool=bonds]');await pointer('[data-work-tool=material]');
        if(compact) await pointer('.swb-back-to-view');
        assert.ok(!await cdp.eval('document.querySelector(".swb-view").inert'));
    }
    await size(600,740,1.5);await settle();
    await capture('222-studio-narrow');await language('en');await capture('223-studio-narrow-en');
    await key('k',2);
    assert.ok(await cdp.eval('document.activeElement.type==="search"'));
    await cdp.eval('document.activeElement.value="SVG";document.activeElement.dispatchEvent(new Event("input"))');
    await key('Enter');
    assert.equal(await cdp.eval('document.querySelector(".swb-inspector-shell").dataset.current'),'image');
    await key('Escape');
    assert.equal(await cdp.eval('document.querySelector(".swb-view").inert'),false);
    await size(1360,850);await language('zh-CN');
    await tab('显示');await task('material');
    assert.equal(await cdp.eval('document.querySelector("[data-work-tool=material]").innerText'),'材质');
    await pointer('[data-finish=lacquer]');
    await set('渲染风格','dramatic');await set('接触阴影 (%)',70);
    await button('＋');await button('＋');await button('＋');await button('＋');
    await capture('224-studio-closeup');
    await language('en');await capture('225-studio-closeup-en');await language('zh-CN');
    await button('重置光影');await button('适应窗口');
    for (const id of ['markers','periodic','bonds','cutoff']) {
        await task(id);await capture('studio-'+id);
    }
    await tab('编辑');
    for (const id of ['edit-atom','constraints','edit-cell','slab']) {
        await task(id);await capture('studio-'+id);
    }
    await tab('原子表');await capture('228-table-dock');
    await language('en');await capture('229-table-dock-en');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS studio, lens history, swatches, SVG preview and real vector primitives',svg);
};
