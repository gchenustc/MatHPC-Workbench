'use strict';

// RDT_ATOM_NUMBERS_ONLY=1. Read the labels actually painted on the isolated
// workbench canvas, not a duplicate model of its visibility rules.
module.exports=async ({cdp,wait,nav,assert,click,clickText,button,set,field,atomTableTab})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')( ...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const proto=CanvasRenderingContext2D.prototype,clear=proto.clearRect,paint=proto.fillText;
        proto.clearRect=function(...args){
            if(this.canvas.matches('.swb-canvas'))fixture.labels=[];
            return clear.apply(this,args);
        };
        proto.fillText=function(value,x,y,...args){
            if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^(?:[OH])?\d+$/.test(value))
                fixture.labels.push({value,x,y:y-4});
            return paint.call(this,value,x,y,...args);
        };
        const frames=[['O','H','O','H'],['H','O','H','O']].map((elements,step)=>({
            step,units:'angstrom',cell:[[15,0,0],[0,15,0],[0,0,15]],pbc:[true,true,true],origin:[0,0,0],
            atoms:elements.map((element,i)=>({id:i+101,element,position:[i%2?12:3,i<2?3:12,6]}))
        }));
        fixture.initial=JSON.stringify(frames);
        fixture.frames=frames;
        fixture.closeNumbers=mountWorkbench(host,{path:'numbering.xyz',sessionKey:'numbering-fixture',
            source:{format:'xyz',trajectory:true,count:frames.length,async getFrame(i){return frames[i];}},
            onClose(){},async onExportImage({format,blob}){fixture.numberExport={format,text:await blob.text()};return {path:'fixture.svg'};}});
    });
    await wait('workbench frame','!!document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 2 帧")');
    await click('[data-work-tool=atoms]');
    await wait('numbering controls','!!document.querySelector("[data-rs=atom-number-mode]")?.offsetWidth && !!fixture.labels');
    assert.equal(await cdp.eval(field('显示原子序号')+'.value'),'off');
    assert.deepEqual(await cdp.eval('fixture.labels'),[]);
    const expect=async labels=>wait('painted labels '+labels,
        'fixture.labels.map(p=>p.value).sort().join(",")==='+JSON.stringify(labels.slice().sort().join(',')));
    await set('显示原子序号','global');await expect(['1','2','3','4']);
    await set('显示原子序号','element');await expect(['O1','H1','O2','H2']);
    await set('编号元素','O');await expect(['O1','O2']);
    async function pickOxygen(index){
        const point=await call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const r=document.querySelector('.swb-canvas').getBoundingClientRect();
            const p=fixture.labels.find(p=>p.value==='O2');
            resolve({x:r.left+p.x,y:r.top+p.y});
        }))));
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
        await wait('picking O2 selects source row '+index,field('原子序号（从 1 开始）')+'.valueAsNumber==='+index);
    }
    await pickOxygen(3);
    const history=()=>cdp.eval("Array.from(document.querySelectorAll('.swb-history-step'),n=>n.textContent)");
    const pressHistory=(which)=>call(which=>{
        const label=['撤销','重做','操作历史'][which-1];
        const b=[...document.querySelectorAll('.swb button')].find(n=>n.textContent.trim()===label);
        if (!b || b.disabled) throw Error(label+' unavailable');
        b.click();
    },which);
    const atomIndex=()=>cdp.eval(field('原子序号（从 1 开始）')+'.value');
    await pressHistory(3);
    assert.match((await history()).at(-1),/选择原子/);
    const shortcut=async key=>{
        await cdp.eval('document.querySelector(".swb-canvas").focus()');
        const code=key.toUpperCase().charCodeAt(0);
        for (const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:code,modifiers:2});
    };
    await shortcut('z');assert.equal(await atomIndex(),'');
    await shortcut('y');assert.equal(await atomIndex(),'3');
    const current=await history();
    const clickInside=label=>call(label=>{
        const b=[...document.querySelectorAll('.swb-particle-selection button')].find(n=>n.textContent.trim()===label);
        if (!b || b.disabled) throw Error(label+' unavailable');
        b.click();
    },label);
    // Enter without dispatching change so the Apply button itself creates exactly one history row.
    await call(()=>{document.querySelector('.swb-particle-selection input[placeholder*="Li"]').value='O';});
    await clickInside('应用原子选择条件');
    assert.equal((await history()).length,current.length+1);
    assert.match((await history()).at(-1),/应用原子选择条件/);
    const status=()=>cdp.eval("document.querySelector('.swb-particle-selection [role=status]').textContent");
    assert.match(await status(),/匹配 2 个原子/);
    await clickInside('清空当前选择');
    assert.match(await status(),/选择集为空/);
    await pressHistory(1);assert.match(await status(),/匹配 2 个原子/);
    await pressHistory(1);assert.match(await status(),/选择集为空/);
    await pressHistory(2);assert.match(await status(),/匹配 2 个原子/);
    await pressHistory(2);assert.match(await status(),/选择集为空/);
    await cdp.eval("document.querySelector('.swb-history-pane header button').click()");
    await atomTableTab();
    await button('全不选');assert.equal(await atomIndex(),'');
    await shortcut('z');assert.equal(await atomIndex(),'3');
    await click('.swb-atom-table button[aria-label="隐藏原子 ID 101"]');await expect(['O2']);
    await click('.swb-atom-table button[aria-label="还原原子 ID 101"]');await expect(['O1','O2']);
    await call(()=>{const slider=document.querySelector('.swb-timeline input[type=range]');
        slider.value=2;slider.dispatchEvent(new Event('change'));});
    await wait('new frame','document.querySelector(".swb-frame-label").textContent.includes("第 2 / 2 帧")');
    await expect(['O1','O2']);
    await pickOxygen(4);
    await clickText('.swb [role=tab]','导出');
    await click('[data-work-tool=image]');
    await set('图片格式','svg');await button('保存图片');
    await wait('SVG export','fixture.numberExport?.format==="svg"');
    const svg=await cdp.eval('fixture.numberExport.text');
    assert.match(svg,/>O1<\/text>/);assert.match(svg,/>O2<\/text>/);
    assert.doesNotMatch(svg,/>H[12]<\/text>/);
    await clickText('.swb [role=tab]','显示');
    await click('[data-work-tool=periodic]');
    await click('.swb-boundary-form input[type=checkbox]');
    await call(()=>{document.querySelector('.swb-boundary-form input[type=number]').value='.25';});
    await button('应用边缘阈值');await button('适应窗口');
    await expect(['O1','O2','O1','O2']);
    await click('[data-work-tool=atoms]');
    await set('显示原子序号','off');await expect([]);
    assert.equal(await cdp.eval('JSON.stringify(fixture.frames)===fixture.initial'),true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English number controls','document.querySelector("[data-rs=atom-number-mode]")?.labels[0]?.innerText.includes("Atom numbers")');
    const translated=await call(()=>({
        tool:document.querySelector('[data-work-tool=atoms]').textContent.trim(),
        labels:Array.from(document.querySelector('[data-rs=atom-number-mode]').options,o=>o.textContent)
    }));
    assert.deepEqual(translated.labels,['Off','Overall index','Index within element']);
    console.log('Display tool:',translated.tool);
    await cdp.eval('fixture.closeNumbers()');
    console.log('PASS atom numbering: global / per element, hide, pick, frame, SVG, images and original source.');
};
