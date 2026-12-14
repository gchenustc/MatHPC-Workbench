'use strict';

// RDT_MEASUREMENT_SCOPE_ONLY=1. Hit the actual painted atoms, including after
// inspector resizes, without calling the workbench's pick or history methods.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await evaluate(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',pbc:[false,false,false],
            atoms:[-6,0,6].map((x,i)=>({id:101+i,element:'C',position:[x,0,0]}))};
        const original=JSON.stringify(frame);
        const stop=mountWorkbench(host,{path:'measurement-scope.xyz',sessionKey:'measurement-scope',
            source:{format:'xyz',count:1,getFrame:()=>frame},onClose(){}});
        const ctx=host.querySelector('.swb-canvas').getContext('2d');
        const paint=ctx.fillText,clear=ctx.clearRect;
        ctx.clearRect=function(...args){fixture.measurePoints={};return clear.apply(this,args);};
        ctx.fillText=function(text,x,y,...args){
            if(this.textAlign==='center'&&/^[123]$/.test(text))fixture.measurePoints[text]={x,y};
            return paint.call(this,text,x,y,...args);
        };
        fixture.measureCleanup=()=>{stop();return original===JSON.stringify(frame);};
    });
    await wait('synthetic structure','document.querySelector(".swb-frame-label")?.textContent.includes("个原子")');
    await click('[data-work-tool=atoms]');
    await evaluate(()=>{
        const mode=document.querySelector('[data-rs=atom-number-mode]');
        mode.value='global';mode.dispatchEvent(new Event('change',{bubbles:true}));
    });
    const pick=async n=>{
        await wait('rendered atom numbers','Object.keys(fixture.measurePoints||{}).length===3');
        const p=await evaluate(async n=>{
            await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
            const c=document.querySelector('.swb-canvas'),r=c.getBoundingClientRect(),point=fixture.measurePoints[n];
            const x=r.left+point.x*r.width/c.clientWidth,y=r.top+point.y*r.height/c.clientHeight;
            if(document.elementFromPoint(x,y)!==c)throw Error('atom #'+n+' is covered');
            return {x,y};
        },n);
        for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])
            await cdp.send('Input.dispatchMouseEvent',{type,button:'left',buttons,clickCount:1,...p});
        await selected(n);
    };
    const selected=async n=>assert.equal(await cdp.eval(field('原子序号（从 1 开始）')+'.value'),String(n),
        'canvas selection should still focus atom #'+n);
    const output=()=>cdp.eval('document.querySelector("[data-work-panel=measure] [role=status]").textContent');
    const expect=async (value,where)=>assert.equal(await output(),value,where+' must preserve measurement points');
    const overlay=visible=>wait('measurement overlay '+(visible?'resumes':'pauses'),
        'document.querySelector(".swb-measure-overlay").hidden==='+!visible,2500);
    const enter=async()=>{
        await click('[data-work-tool=measure]');
        await wait('measurement visible',field('测量方式')+'?.getClientRects().length');
        if(await cdp.eval(field('测量方式')+'.value!=="0"'))await overlay(true);
    };
    const display=()=>clickText('.swb [role=tab]','显示');
    const shortcut=async key=>{
        await cdp.eval('document.querySelector(".swb-canvas").focus()');
        for(const type of ['rawKeyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',
            {type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0),modifiers:2});
    };
    await enter();await set('测量方式',2);await overlay(true);await pick(1);
    const half=await output();assert.match(half,/#1 .*已选择 1 \/ 2/);
    await click('[data-work-tool=atoms]');await overlay(false);await pick(2);await expect(half,'other display tool');
    await enter();await atomTableTab();await overlay(false);await pick(3);await expect(half,'atom table');
    await shortcut('z');await selected(2);await expect(half,'undo outside measurement');
    await shortcut('y');await selected(3);await expect(half,'redo outside measurement');
    await display();await enter();await button('操作历史');await overlay(false);await pick(2);await expect(half,'history');
    await button('返回工具');await enter();await click('.swb-toggle-inspector');
    await overlay(false);await pick(3);await expect(half,'collapsed inspector');
    await click('.swb-toggle-inspector');await enter();await pick(2);
    const full=await output();assert.match(full,/#1 → #2：6 Å/);
    await atomTableTab();await overlay(false);await pick(1);await expect(full,'completed distance outside measurement');
    await display();await enter();await pick(3);
    assert.match(await output(),/#3 .*已选择 1 \/ 2/,'an intentional new pick starts the next distance');
    for(const mode of [3,4]){
        await set('测量方式',mode);await pick(1);
        const first=await output();assert.ok(first.includes('#1')&&first.includes('1 / '+mode),first);
        await atomTableTab();await overlay(false);await pick(2);await expect(first,'inactive mode '+mode);
        await display();await enter();await pick(3);
        const next=await output();assert.ok(next.includes('#1 → #3')&&next.includes('2 / '+mode),next);
    }
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:600,height:900,deviceScaleFactor:1,mobile:false});
    try{
        await wait('narrow tools drawer','document.querySelector(".swb-find-tools")?.getClientRects().length');
        await click('.swb-find-tools');await enter();await set('测量方式',2);
        const add=async n=>{
            await set('测量原子序号',n);await button('加入测量');
        };
        await add(1);await expect(half,'drawer numeric entry');
        await click('.swb-back-to-view');
        await wait('drawer closed','!document.querySelector(".swb-inspector-shell").getClientRects().length');
        await overlay(false);await pick(3);await expect(half,'narrow canvas with drawer closed');
        await click('.swb-find-tools');await enter();await add(2);await expect(full,'drawer numeric completion');
    }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
    assert.equal(await cdp.eval('fixture.measureCleanup()'),true,'source geometry was not edited');
    console.log('PASS measurement scope: display, table, history, collapse, undo/redo, explicit resume and narrow drawer.');
};
