'use strict';

// Isolated workbench; observe the exported DAT, camera history and actual
// canvas path independently of the calculator. No user files or clipboard.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',pbc:[true,true,true],cell:[[10,0,0],[0,10,0],[0,0,10]],
            atoms:[[1,1,2],[3,1,2],[1,3,2],[2,2,9],[2,2,7],[4,1,2]]
                .map((position,i)=>({position,id:41+i,element:'Si'}))};
        const t=fixture.height={frame,initial:JSON.stringify(frame),letters:[],guides:[]};
        t.stop=mountWorkbench(host,{path:'local-plane.xyz',sessionKey:'height-live',
            source:{format:'xyz',count:1,getFrame:async()=>frame},onClose(){},
            onExportAnalysis:async (kind,text)=>{t.dat=text;return {path:kind+'.dat'};},
            onExportImage:async ({blob})=>{t.svg=await blob.text();return {path:'plane.svg'};}});
        const ctx=host.querySelector('.swb-canvas').getContext('2d');
        const {clearRect,fillText,moveTo,lineTo}=ctx;
        ctx.clearRect=function(...args){t.letters=[];t.guides=[];return clearRect.apply(this,args);};
        ctx.fillText=function(s,...args){
            if (/^[ABCDF]$/.test(s) && this.textBaseline==='middle') t.letters.push(s);
            return fillText.call(this,s,...args);
        };
        ctx.moveTo=function(x,y){t.prev=[x,y];return moveTo.call(this,x,y);};
        ctx.lineTo=function(x,y){
            if (t.prev && this.getLineDash().join(',')==='5,3') t.guides.push([t.prev,[x,y]]);
            return lineTo.call(this,x,y);
        };
    });
    try{
        await wait('six atoms','document.querySelector(".swb-frame-label")?.textContent.includes("6 个原子")');
        const enter=async()=>{await clickText('.swb [role=tab]','显示');await click('[data-work-tool=measure]');};
        const look='[data-local-plane=look]',add='[data-pin=add]';
        const disabled=s=>cdp.eval('document.querySelector("'+s+'").disabled');
        const output=()=>cdp.eval('document.querySelector(".swb-measure-overlay").textContent');
        const detail=()=>cdp.eval('document.querySelector("[data-local-plane=details]").textContent');
        const draw=()=>call(async()=>{
            await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
            return {letters:fixture.height.letters.join(''),guides:fixture.height.guides};
        });
        const pick=async(...sites)=>{
            for (const i of sites) {await set('测量原子序号',i);await button('加入测量');}
        };
        const camera=async()=>{
            await button('保存会话');
            return call(()=>JSON.parse(localStorage.getItem('rdt.structure.session.v1:height-live')).camera);
        };
        await enter();await set('测量方式','5');await set('测量坐标','direct');
        await pick(1,2);assert.ok(await disabled(look));await pick(3);
        assert.equal(await disabled(look),false);assert.ok(await disabled(add));
        assert.equal((await draw()).letters,'ABC');
        assert.match(await detail(),/n = \[0, 0, 1\]/);
        await pick(4);assert.match(await output(),/h = \+7 Å/);
        const drawing=await draw();
        assert.equal(drawing.letters,'ABCDF');
        assert.ok(drawing.guides.some(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1])>1));
        assert.match(await detail(),/垂足 F = \[2, 2, 2\] Å/);
        const before=await camera();await click(look);
        const after=await camera();
        assert.ok(Math.abs(after.orientation[2][2]-1)<1e-10);
        assert.notDeepEqual(before,after);
        await button('撤销');assert.deepEqual(await camera(),before);
        await button('重做');assert.deepEqual(await camera(),after);
        await set('测量坐标','mic');assert.match(await output(),/h = -3 Å · MIC/);
        assert.match(await detail(),/\[0,0,-1\]/);
        await click(add);await click('[data-pin=export]');
        const dat=await cdp.eval('fixture.height.dat');
        assert.match(dat,/plane-height\tMIC\t-3\tÅ/);
        assert.ok(dat.trim().endsWith('\t[0,0,1]\t[2,2,2]'));
        await pick(1,3,2,4);assert.match(await output(),/h = \+3 Å · MIC/);
        await pick(1,2,3,5);assert.match(await output(),/不唯一/);
        assert.ok(await disabled(add));assert.ok(await disabled(look));
        await set('测量坐标','direct');assert.match(await output(),/h = \+5 Å/);
        await pick(1,2,6);assert.match(await output(),/共线/);
        assert.ok(await disabled(look));assert.ok(await disabled(add));
        await button('清除点');await pick(1,2,3,4);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await detail(),/Foot F/);
        assert.equal(await cdp.eval('document.querySelector("[data-local-plane=look]").textContent'),'View along local normal');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await atomTableTab();assert.equal((await draw()).letters,'');
        await enter();assert.equal((await draw()).letters,'ABCDF');
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=image]');
        await set('图片格式','svg');await button('保存图片');
        await wait('SVG saved','fixture.height.svg?.includes("<svg")');
        assert.doesNotMatch(await cdp.eval('fixture.height.svg'),/>F<\/text>|M1 · /);
        assert.equal(await cdp.eval('fixture.height.initial===JSON.stringify(fixture.height.frame)'),true);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS local plane: ordered signed height, projected foot, MIC ties, normal view history, pins/DAT, locale, SVG isolation');
    } finally {await cdp.eval('fixture.height.stop();delete fixture.height;true');}
};
