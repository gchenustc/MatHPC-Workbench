'use strict';

// RDT_SOURCE_FAMILY_HIGHLIGHT_ONLY=1. Observe the actual paint and pick paths;
// do not infer a family by element, reuse the renderer predicate or select-all.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab,setRanges})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        // Same element, two distinct sites. Only site #1 lies by the low a face.
        const frame={units:'angstrom',origin:[0,0,0],cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],
            atoms:[[.35,3,5],[5.2,7,5]].map((position,i)=>({id:31+i,element:'C',position}))};
        const data=fixture.family={frame,initial:JSON.stringify(frame),labels:[],rings:[]};
        const proto=CanvasRenderingContext2D.prototype,original={},arcs=new WeakMap();
        const tap=(method,observe)=>{
            original[method]=proto[method];
            proto[method]=function(...args){
                if(this.canvas.matches('.swb-canvas'))observe(this,...args);
                return original[method].apply(this,args);
            };
        };
        data.restore=()=>Object.assign(proto,original);
        tap('clearRect',()=>{data.labels=[];data.rings=[];});
        tap('fillText',(ctx,text,x,y)=>{
            if(ctx.textAlign==='center'&&/^\d+$/.test(text))data.labels.push({index:Number(text),x,y:y-4});
        });
        tap('beginPath',ctx=>arcs.delete(ctx));
        tap('arc',(ctx,x,y,r)=>arcs.set(ctx,{x,y,r}));
        tap('stroke',ctx=>{
            if(ctx.strokeStyle==='#0891b2'&&arcs.has(ctx))
                data.rings.push({...arcs.get(ctx),dash:ctx.getLineDash(),width:ctx.lineWidth});
        });
        data.close=mountWorkbench(host,{path:'family.vasp',sessionKey:'fixture-family-only',
            source:{format:'poscar',count:1,getFrame:async()=>frame},onClose(){},
            async onExportImage({blob}){data.svg=await blob.text();return {path:'family.svg'};}});
    });
    try {
        await wait('two source atoms','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
        await click('[data-work-tool=atoms]');
        await set('显示原子序号','global');
        await click('[data-work-tool=periodic]');
        await setRanges([[0,2],[0,1],[0,1]]);
        await wait('two physical copies','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        await button('适应窗口');
        await atomTableTab();
        const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
        // The camera faces positive a to the right. Sort by x to distinguish
        // two occurrences of ordinal 1 without reimplementing projection.
        const inspect=async(expectedRows,marked,virtual=false)=>{
            await ready();
            const snapshot=await call(()=>({
                labels:fixture.family.labels.slice().sort((a,b)=>a.x-b.x),
                rings:fixture.family.rings,
                checked:Array.from(document.querySelectorAll('.swb-atom-table [data-atom-check]:checked'),n=>Number(n.dataset.atomCheck)+1),
                status:document.querySelector('.swb-selection-status').textContent
            }));
            const {labels,rings,checked,status}=snapshot;
            assert.deepEqual(labels.map(p=>p.index),virtual?[1,2,3,4,1]:[1,2,3,4]);
            assert.deepEqual(checked,expectedRows,'only explicitly selected sites can be checked');
            assert.doesNotMatch(status,/已选 [2-9] 个原子/);
            const onScreen=rings.map(r=>{
                assert.deepEqual(r.dash,[4,3]);
                assert.equal(r.width,1.5);
                assert.ok(r.r>0);
                return labels.findIndex(p=>Math.hypot(p.x-r.x,p.y-r.y)<1);
            }).sort((a,b)=>a-b);
            assert.deepEqual(onScreen,marked,'dashed annotations must follow the exact unselected family occurrences');
            return status;
        };
        const pick=async slot=>{
            await ready();
            const point=await call(i=>{
                const canvas=document.querySelector('.swb-canvas'),r=canvas.getBoundingClientRect();
                const p=fixture.family.labels.slice().sort((a,b)=>a.x-b.x)[i];
                return {x:r.left+p.x*r.width/canvas.clientWidth,y:r.top+p.y*r.height/canvas.clientHeight};
            },slot);
            for(const type of ['mousePressed','mouseReleased'])
                await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
        };
        await inspect([],[]);
        await pick(0);await inspect([1],[2]);
        await button('撤销');await inspect([],[]);
        await button('重做');await inspect([1],[2]);
        await pick(2);await inspect([3],[0]);
        await pick(1);await inspect([2],[3]);
        await button('全不选');await inspect([],[]);

        await clickText('.swb [role=tab]','显示');
        await click('[data-work-tool=periodic]');
        await set('晶胞外原子样式','solid');
        await click('.swb-boundary-form input[type=checkbox]');
        await set('a 轴阈值',.05);await button('应用边缘阈值');
        await button('适应窗口');await atomTableTab();
        await inspect([],[],true);
        await pick(0);await inspect([1],[2,4],true);
        await pick(4);assert.match(await inspect([1],[0,2],true),/晶胞外原子/);
        await button('撤销');await inspect([1],[2,4],true);
        await button('重做');assert.match(await inspect([1],[0,2],true),/晶胞外原子/);
        // A transient family cue must not become a figure annotation.
        await clickText('.swb [role=tab]','导出');
        await click('[data-work-tool=image]');
        await set('图片格式','svg');await button('保存图片');
        await wait('SVG captured in memory','fixture.family.svg?.includes("<svg")');
        assert.doesNotMatch(await cdp.eval('fixture.family.svg'),/#0891b2/i);
        assert.equal(await cdp.eval('JSON.stringify(fixture.family.frame)===fixture.family.initial'),true);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS: physical and periodic source-family rings, single picks, undo/redo, same-element controls and clean SVG');
    } finally {
        await cdp.eval('fixture.family.restore();fixture.family.close();delete fixture.family;true');
    }
};
