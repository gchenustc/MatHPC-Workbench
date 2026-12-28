'use strict';

// RDT_SELECTION_PREVIEW_ONLY=1. Actual canvas hits and symmetry worker;
// all inputs and the simulated one-frame paint failure stay in the test page.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',origin:[0,0,0],cell:[[10,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],
            atoms:[[7,5.5,4],[3,3,4],[4.5,3,4]].map((position,i)=>({id:31+i,element:i===0?'O':'C',position}))};
        const state=fixture.previewTest={frame,initial:JSON.stringify(frame),points:[],key:'selection-preview'};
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
        state.worker=structureWorker();state.close=mountWorkbench(host,{path:'preview.vasp',sessionKey:state.key,onClose(){},
            source:{identifySymmetry:(frame,tolerance)=>state.worker.request('symmetry',{frame,tolerance}),format:'poscar',count:1,getFrame:async()=>frame}});
    });
    const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const display=()=>clickText('.swb [role=tab]','显示');
    const periodic=async()=>{await display();await click('[data-work-tool=periodic]');};
    const selection=()=>call(()=>({
        status:document.querySelector('.swb-selection-status').innerText,
        inactive:document.querySelector('.swb-selection-status button[aria-keyshortcuts=Delete]').hidden,
        checks:Array.from(document.querySelectorAll('.swb-atom-table [data-atom-check]:checked'),n=>+n.dataset.atomCheck)
    }));
    const pick=async(n,copy=0,add=false)=>{
        await ready();
        const point=await call((n,copy)=>{
            const c=document.querySelector('.swb-canvas'),rect=c.getBoundingClientRect();
            const locate=i=>{
                const positions=fixture.previewTest.points.filter(p=>p.n===i).sort((a,b)=>a.x-b.x);
                if(!positions[copy])throw Error('missing hit '+i+' '+copy+': '+JSON.stringify(fixture.previewTest.points));
                return positions[copy];
            };
            const a=locate(n||2),b=n?a:locate(3);
            return {x:rect.left+(a.x+b.x)/2*rect.width/c.clientWidth,y:rect.top+(a.y+b.y)/2*rect.height/c.clientHeight};
        },n,copy);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{
            type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1,modifiers:add?8:0});
    };
    const edit=async tool=>{await clickText('.swb [role=tab]','编辑');await click('[data-work-tool='+tool+']');};
    const cellPreview=async()=>{
        await edit('edit-cell');await set('a X',11);await set('晶胞变化时','cartesian');
        await button('预览晶胞修改');
        await wait('cell review','!!document.querySelector(".swb-edit-review:not([hidden]) .swb-primary:enabled")');
    };
    const cancel=()=>clickText('.swb-edit-review button','取消预览');
    const ids=()=>call(()=>fixture.previewTest.close.currentFrame().atoms.map(x=>x.id));
    const drawn=()=>call(()=>fixture.previewTest.points.map(x=>x.n).sort());
    try {
        await wait('three atoms','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
        await click('[data-work-tool=atoms]');await set('显示原子序号','global');
        await set('投影','orthographic');await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()');
        await atomTableTab();await pick(2);await pick(0,0,true);
        const mixed=await selection();
        assert.match(mixed.status,/1 个原子、1 条键/);
        await cellPreview();await cancel();await atomTableTab();
        assert.deepEqual(await selection(),mixed);
        await button('撤销');assert.doesNotMatch((await selection()).status,/1 条键/);
        await button('重做');assert.deepEqual(await selection(),mixed);

        // A different image of the same bond has its own pick identity.
        await periodic();await set('晶胞外原子样式','solid');
        await click('.swb-boundary-form input[type=checkbox]');await set('a 轴阈值',.49);
        await button('应用边缘阈值');await button('适应窗口');
        await pick(0);await pick(0,1,true);
        const repeated=await selection();assert.match(repeated.status,/2 条键/);
        await cellPreview();await cancel();await ready();
        assert.deepEqual(await selection(),repeated);
        await periodic();await click('.swb-boundary-form input[type=checkbox]');
        await button('应用边缘阈值');await button('适应窗口');
        await pick(0);
        const selected=await selection();assert.match(selected.status,/#2 C.*#3 C/);

        // Fail a real preview paint, not the data parser. No stale Apply target.
        await edit('edit-cell');await set('a X',12);await set('晶胞变化时','cartesian');
        await ready();
        const failed=await call(()=>{
            const ctx=document.querySelector('.swb-canvas').getContext('2d'),transform=ctx.setTransform;
            const box=document.querySelector('.swb-edit-review'),apply=box.querySelector('.swb-primary');
            let hit=false,blocked=false;
            ctx.setTransform=function(...args) {
                if(!box.hidden&&!hit){hit=true;blocked=apply.disabled;throw Error('test: failed preview paint');}
                return transform.apply(this,args);
            };
            try {
                document.querySelector('.swb-cell-feedback').closest('form').requestSubmit();
                const closed=box.hidden && apply.disabled;
                apply.click();
                return {hit,blocked,closed,a:fixture.previewTest.close.currentFrame().cell[0][0]};
            } finally {ctx.setTransform=transform;}
        });
        assert.deepEqual(failed,{hit:true,blocked:true,closed:true,a:10});
        await ready();assert.deepEqual(await selection(),selected);
        assert.deepEqual(await ids(),[31,32,33]);assert.deepEqual(await drawn(),[1,2,3]);

        // The selected endpoint #3 is beyond the two-site vacancy preview.
        await edit('defects');await set('缺陷类型','vacancy');await set('母体元素','C');await button('枚举不等价位点');
        await wait('vacancy review','!!document.querySelector(".swb-edit-review:not([hidden]) .swb-primary:enabled")');
        assert.match(await call(()=>document.querySelector('.swb-defects [role=status]').textContent),/单空位/);
        assert.deepEqual(await drawn(),[1,2]);assert.deepEqual(await ids(),[31,32,33]);
        await cancel();await ready();assert.deepEqual(await selection(),selected);
        await click('[data-action=preview-defect]');await clickText('.swb-edit-review button','应用修改');
        assert.deepEqual(await ids(),[31,33]);assert.ok((await selection()).inactive);
        await button('撤销');assert.deepEqual(await ids(),[31,32,33]);assert.deepEqual(await selection(),selected);
        await button('重做');assert.deepEqual(await ids(),[31,33]);assert.ok((await selection()).inactive);
        assert.ok(await call(()=>JSON.stringify(fixture.previewTest.frame)===fixture.previewTest.initial));
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS preview: cancel mixed and repeated bond picks, paint failure blocks Apply, vacancy shrink, undo and redo');
    }finally{
        await cdp.eval('fixture.previewTest.worker.stop();fixture.previewTest.close();fixture.previewTest.restore();delete fixture.previewTest;true');
    }
};
