'use strict';

// RDT_SELECTION_BOX_HISTORY_ONLY=1. Exercise real pointer capture and rendering,
// not the workbench's internal selection/history methods.
module.exports=async ({cdp,wait,nav,assert,button,click,field})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await evaluate(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        // Repeated time, different IDs: selection history belongs to an ordinal, not a step.
        const frames=[100,900].map(base=>({
            units:'angstrom',step:42,pbc:[false,false,false],
            atoms:[-6,0,6].map((x,i)=>({id:base+i+1,element:'C',position:[x,0,0]}))
        }));
        const original=JSON.stringify(frames);
        const dispose=mountWorkbench(host,{path:'box-history.xyz',sessionKey:'box-history-fixture',
            source:{format:'xyz',trajectory:true,count:2,async getFrame(i){return frames[i];}},onClose(){}});
        const ctx=host.querySelector('.swb-canvas').getContext('2d');
        const paint=ctx.fillText,clear=ctx.clearRect;
        ctx.clearRect=function(...args){fixture.boxPoints={};return clear.apply(this,args);};
        ctx.fillText=function(text,x,y,...args){
            if(this.textAlign==='center'&&/^[123]$/.test(text))fixture.boxPoints[text]={x,y};
            return paint.call(this,text,x,y,...args);
        };
        fixture.boxCleanup=()=>{dispose();return original===JSON.stringify(frames);};
    });
    const frameReady=n=>wait('trajectory frame '+n,
        'document.querySelector(".swb-frame-label")?.textContent.includes("第 '+n+' / 2 帧")');
    await frameReady(1);
    await click('[data-work-tool=atoms]');
    await evaluate(()=>{
        const mode=document.querySelector('[data-rs=atom-number-mode]');
        mode.value='global';mode.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await button('框选');
    await button('操作历史');
    const history=()=>evaluate(()=>Array.from(document.querySelectorAll('.swb-history-step'),
        b=>({label:b.textContent,current:b.getAttribute('aria-current')==='true'})));
    const baseline=(await history()).length-1;
    const expect=async(index,total,atomId,count)=>{
        const rows=await history();
        assert.equal(rows.length,total+1,JSON.stringify(rows));
        assert.deepEqual(rows.flatMap((r,i)=>r.current?[i]:[]),[index]);
        const selected=await cdp.eval('document.querySelector(".swb-selection-status").innerText');
        const active=await cdp.eval(field('原子序号（从 1 开始）')+'.value');
        if(!count){
            assert.equal(active,'');
            assert.ok(await cdp.eval('document.querySelector(".swb-selection-status").hidden'));
        }else{
            assert.equal(active,String(atomId%100),selected);
            assert.ok(selected.includes('ID '+atomId),selected);
            if(count>1)assert.ok(selected.includes('已选 '+count+' 个原子'),selected);
            else assert.doesNotMatch(selected,/已选 [2-9] 个原子/);
        }
    };
    const box=async(n,shift=false)=>{
        await wait('three rendered atom labels','Object.keys(fixture.boxPoints||{}).length===3');
        const {x,y}=await evaluate(n=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const canvas=document.querySelector('.swb-canvas'),rect=canvas.getBoundingClientRect();
            const p=fixture.boxPoints[n];
            resolve({x:rect.left+p.x*rect.width/canvas.clientWidth,y:rect.top+p.y*rect.height/canvas.clientHeight});
        }))),n);
        const mouse=(type,offset,buttons)=>cdp.send('Input.dispatchMouseEvent',
            {type,button:'left',buttons,clickCount:1,x:x+offset,y:y+offset,modifiers:shift?8:0});
        const hidden='document.querySelector(".swb-selection-rect").hidden';
        await mouse('mousePressed',-12,1);await mouse('mouseMoved',12,1);
        assert.equal(await cdp.eval(hidden),false,'pointer drag shows a selection rectangle');
        await mouse('mouseReleased',12,0);
        assert.equal(await cdp.eval(hidden),true,'releasing the pointer closes the rectangle');
    };
    const jump=i=>click('.swb-history-list li:nth-child('+(i+1)+') button');
    const frame=async n=>{
        await evaluate(n=>{
            const slider=document.querySelector('.swb-timeline input[type=range]');
            slider.value=n;slider.dispatchEvent(new Event('change',{bubbles:true}));
        },n);
        await frameReady(n);await expect(0,0,null,0);
        assert.ok(await cdp.eval('[...document.querySelectorAll(".swb-edit-history button")].slice(0,2).every(n=>n.disabled)'));
    };
    await box(1);await expect(baseline+1,baseline+1,101,1);
    await box(3,true);await expect(baseline+2,baseline+2,101,2);
    await box(2);await expect(baseline+3,baseline+3,102,1);
    for(const row of (await history()).slice(baseline+1))assert.match(row.label,/框选原子或键/);
    await jump(baseline);await expect(baseline,baseline+3,null,0);
    await jump(baseline+2);await expect(baseline+2,baseline+3,101,2);
    await frame(2); // Both undo and redo existed on frame 1.
    await box(3);await expect(1,1,903,1);
    await jump(0);await expect(0,1,null,0);
    await jump(1);await expect(1,1,903,1);
    await frame(1);
    assert.equal(await cdp.eval('fixture.boxCleanup()'),true,'neither source frame was modified');
    console.log('PASS real canvas box/Shift selection, history jumps and frame-scoped undo/redo at equal steps.');
};
