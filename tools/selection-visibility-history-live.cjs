'use strict';
// RDT_SELECTION_VISIBILITY_HISTORY_ONLY=1. Exercise actual canvas hit tests and
// toolbar history with a primary cell, two virtual copies and one C-C bond.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',origin:[0,0,0],cell:[[10,0,0],[0,8,0],[0,0,8]],pbc:[true,false,false],
            atoms:[[3,3,4],[4.5,3,4],[7,5.5,4]].map((position,i)=>({id:31+i,element:i===2?'O':'C',position}))};
        const state=fixture.visibility={frame,initial:JSON.stringify(frame),points:[],key:'visibility-history'};
        const proto=CanvasRenderingContext2D.prototype,{clearRect,fillText}=proto;
        proto.clearRect=function(...args){
            if(this.canvas.matches('.swb-canvas'))state.points=[];
            return clearRect.apply(this,args);
        };
        proto.fillText=function(text,x,y,...rest){
            if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^[123]$/.test(text))
                state.points.push({n:Number(text),x,y:y-4});
            return fillText.call(this,text,x,y,...rest);
        };
        state.restore=()=>Object.assign(proto,{clearRect,fillText});
        state.close=mountWorkbench(host,{path:'visibility.vasp',sessionKey:state.key,onClose(){},
            source:{format:'poscar',count:1,getFrame:async()=>frame}});
    });
    const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const display=()=>clickText('.swb [role=tab]','显示');
    const periodic=async()=>{await display();await click('[data-work-tool=periodic]');};
    const measure=async()=>{await display();await click('[data-work-tool=measure]');};
    const output=()=>cdp.eval('document.querySelector("[data-work-panel=measure] [role=status]").textContent');
    const selection=()=>call(()=>({
        status:document.querySelector('.swb-selection-status').innerText,
        inactive:document.querySelector('.swb-selection-status button[aria-keyshortcuts=Delete]').hidden,
        checks:Array.from(document.querySelectorAll('.swb-atom-table [data-atom-check]:checked'),n=>+n.dataset.atomCheck)
    }));
    const empty=async()=>{
        const state=await selection();
        assert.ok(state.inactive,JSON.stringify(state));
        await atomTableTab();assert.deepEqual((await selection()).checks,[]);
    };
    const pick=async(n,copy=0,add=false)=>{
        await ready();
        const point=await call((n,copy)=>{
            const c=document.querySelector('.swb-canvas'),rect=c.getBoundingClientRect();
            const locate=i=>{
                const positions=fixture.visibility.points.filter(p=>p.n===i).sort((a,b)=>a.x-b.x);
                if(!positions[copy])throw Error('missing hit '+i+' '+copy+': '+JSON.stringify(fixture.visibility.points));
                return positions[copy];
            };
            const a=locate(n||1),b=n?a:locate(2);
            return {x:rect.left+(a.x+b.x)/2*rect.width/c.clientWidth,y:rect.top+(a.y+b.y)/2*rect.height/c.clientHeight};
        },n,copy);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{
            type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1,modifiers:add?8:0});
    };
    const history=()=>call(()=>Array.from(document.querySelectorAll('.swb-history-list li'),li=>({
        kind:li.querySelector('.swb-history-kind')?.textContent,
        step:li.querySelector('button').textContent,
        current:li.querySelector('button').getAttribute('aria-current')==='true'
    })));
    const camera=async()=>{
        await button('保存会话');
        return call(()=>JSON.parse(localStorage.getItem('rdt.structure.session.v1:'+fixture.visibility.key)).camera);
    };
    const jump=index=>click('.swb-history-list li:nth-child('+(index+1)+') button');
    try{
        await wait('three atoms','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
        await click('[data-work-tool=atoms]');await set('显示原子序号','global');
        await set('投影','orthographic');await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()');
        await periodic();await set('晶胞外原子样式','solid');await button('显示周围一圈');await button('适应窗口');
        await pick(1,2);
        const mirror=await selection();assert.match(mirror.status,/晶胞外原子/);
        const framing=await camera();
        await button('显示周围一圈');await empty();
        await button('撤销');assert.equal((await selection()).status,mirror.status);
        assert.deepEqual((await selection()).checks,[0]);assert.deepEqual(await camera(),framing);
        await button('重做');await empty();
        await button('操作历史');
        const rows=await history(),last=rows.length-1;
        assert.equal(rows[last-1].kind,'选区');assert.equal(rows[last].kind,'显示');
        assert.match(rows[last].step,/隐藏周围一圈/);
        await jump(last-2);assert.ok((await selection()).inactive);
        await jump(last-1);assert.equal((await selection()).status,mirror.status);
        await jump(last);assert.ok((await selection()).inactive);
        assert.deepEqual(await history(),rows,'jump neither duplicates nor drops steps');
        await button('返回工具');await periodic();
        await button('显示周围一圈');await empty(); // Explicit re-show does not silently reselect.
        await periodic();await button('显示周围一圈');await button('适应窗口');
        await atomTableTab();await pick(1);await pick(0,0,true);
        const both=await selection();assert.match(both.status,/1 个原子、1 条键/);assert.deepEqual(both.checks,[0]);
        await set('按元素筛选','O');await empty();
        await button('撤销');assert.deepEqual(await selection(),both);
        await button('重做');await empty();await button('撤销');
        await set('显示模式','atoms');assert.deepEqual((await selection()).checks,[0]);
        assert.doesNotMatch((await selection()).status,/1 条键/);
        await button('撤销');assert.deepEqual(await selection(),both);
        await button('重做');await button('撤销');
        await measure();await set('测量方式','2');await pick(1);await pick(2);
        const measured=await output();assert.match(measured,/#1 → #2/);
        await atomTableTab();await set('按原子 ID 筛选','33');await empty();
        await button('撤销');assert.equal(await output(),measured);
        await button('重做');await measure();await set('测量方式','3');
        await button('撤销');assert.doesNotMatch(await output(),/#1/,'do not revive distance points in angle mode');
        await pick(1);assert.match(await output(),/#1/);
        await set('投影','perspective');await button('清除点');
        await button('撤销');assert.doesNotMatch(await output(),/#1/,'explicit clear starts a fresh measurement');
        await button('重做');assert.doesNotMatch(await output(),/#1/);
        await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
        await empty();await button('撤销');assert.deepEqual((await selection()).checks,[0]);
        await button('重做');await empty();
        assert.equal(await call(()=>JSON.stringify(fixture.visibility.frame)===fixture.visibility.initial),true);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS selection before visibility changes: periodic crop/undo/redo/jump, table filter, bond mode, gated marks, camera and source.');
    }finally{
        await cdp.eval('fixture.visibility.close();fixture.visibility.restore();delete fixture.visibility;true');
    }
};
