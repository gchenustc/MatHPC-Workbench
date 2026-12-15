'use strict';
// RDT_SELECTION_UNIFIED_ONLY=1. Real workbench and pointer events on a
// synthetic slab, then a two-frame trajectory with explicitly numbered sites.
module.exports=async({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const tab=name=>clickText('.swb [role=tab]',name);
    const scope='.swb-atom-table .swb-particle-selection';
    const criteria=async()=>{
        await atomTableTab();
        if(!await cdp.eval('document.querySelector("'+scope+'")?.open'))await click(scope+' > summary');
        await wait('atom table criteria are visible','!!document.querySelector("'+scope+' [role=status]")?.offsetWidth');
    };
    const color=async()=>{
        await tab('显示');await click('[data-work-tool=atom-colors]');
        await wait('manual color controls in Display','!!document.querySelector(".swb-atom-color-overrides input[type=color]")?.offsetWidth');
    };
    const selected=async rows=>{
        await ready();
        assert.deepEqual(await call(()=>[...document.querySelectorAll('.swb-atom-table [data-atom-check]:checked')].map(n=>Number(n.dataset.atomCheck)+1)),rows);
    };
    const check=n=>click('[data-atom-check="'+(n-1)+'"]');
    const status=()=>cdp.eval('document.querySelector(".swb-selection-status").innerText');
    const group=()=>cdp.eval('document.querySelector(".swb-particle-selection [role=status]").textContent');
    const step=async()=>{
        await button('操作历史');
        const current=await call(()=>document.querySelector('.swb-history-list [aria-current=true]').textContent);
        await button('返回工具');
        return parseInt(current,10);
    };
    const oneStep=async(action,before,after)=>{
        const i=await step();
        await action();await selected(after);
        assert.equal(await step(),i+1,'one history entry for '+before+' → '+after);
        await button('撤销');await selected(before);
        await button('重做');await selected(after);
    };
    const pointer=async(type,pt,add=false)=>cdp.send('Input.dispatchMouseEvent',{
        type,...pt,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,modifiers:add?8:0});
    const pick=async(n,add=false,copy=0)=>{
        await ready();
        const point=await call((n,copy)=>{
            const canvas=document.querySelector('.swb-canvas'),r=canvas.getBoundingClientRect();
            const label=fixture.unified.labels.filter(p=>p.n===n).sort((a,b)=>a.x-b.x)[copy];
            if(!label)throw Error('missing atom label '+n+' / '+copy);
            const x=r.left+label.x*r.width/canvas.clientWidth,y=r.top+label.y*r.height/canvas.clientHeight;
            if(document.elementFromPoint(x,y)!==canvas)throw Error('atom is covered by another control');
            return {x,y};
        },n,copy);
        await pointer('mousePressed',point,add);await pointer('mouseReleased',point,add);
    };
    // Sample real ball pixels below the labels. Neither saved selection data
    // nor a success message would establish which atoms were actually colored.
    const pixels=async()=>{
        await ready();
        return call(()=>{
            const c=document.querySelector('.swb-canvas'),ctx=c.getContext('2d'),sx=c.width/c.clientWidth,sy=c.height/c.clientHeight;
            return fixture.unified.labels.slice().sort((a,b)=>a.n-b.n).map(({x,y})=>
                [...ctx.getImageData(Math.round(x*sx)-2,Math.round((y+6)*sy),5,3).data].join(','));
        });
    };
    const mount=async trajectory=>{
        await call(async trajectory=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {measuredAtomProperty}=await import('/structure/particle-analysis.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frames=(trajectory?[[0,5,10],[10,0,5]]:[[0,0]]).map((forces,step)=>({
                units:'angstrom',origin:[0,0,0],cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],
                explicitIds:true,forceUnit:'eV/Å',step,
                atoms:forces.map((value,i)=>({id:31+i,element:i===1?'O':'C',position:[[.35,3,5],[5.2,7,5],[8,3,5]][i],force:[value,0,0]}))
            }));
            const state=fixture.unified={frames,original:JSON.stringify(frames),labels:[]};
            const proto=CanvasRenderingContext2D.prototype,{clearRect,fillText}=proto;
            proto.clearRect=function(...args){
                if(this.canvas.matches('.swb-canvas'))state.labels=[];
                return clearRect.apply(this,args);
            };
            proto.fillText=function(text,x,y,...rest){
                if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^[1-4]$/.test(text))
                    state.labels.push({n:Number(text),x,y:y-4});
                return fillText.call(this,text,x,y,...rest);
            };
            state.close=mountWorkbench(host,{path:trajectory?'forces.xyz':'copies.vasp',sessionKey:trajectory?'forces-unified':'copies-unified',
                source:{format:trajectory?'extxyz':'poscar',count:frames.length,trajectory,getFrame:async i=>frames[i],
                    computeParticleProperties:(frame,settings)=>measuredAtomProperty(frame,settings.property,settings.component)},onClose(){}});
            state.restore=()=>Object.assign(proto,{clearRect,fillText});
        },trajectory);
        await wait('synthetic atoms','document.querySelector(".swb-frame-label")?.textContent.includes("'+(trajectory?3:2)+' 个原子")');
        await click('[data-work-tool=atoms]');await set('显示原子序号','global');await set('投影','orthographic');
    };
    const close=async()=>{
        const unchanged=await call(()=>{
            const state=fixture.unified;
            state.restore();state.close();delete fixture.unified;
            return JSON.stringify(state.frames)===state.original;
        });
        assert.ok(unchanged,'selection and display operations never mutate the input');
    };
    await mount(false);
    try{
        await click('[data-work-tool=periodic]');await setRanges([[0,2],[0,1],[0,1]]);
        await wait('two supercell copies','document.querySelector(".swb-frame-label").textContent.includes("4 个原子")');
        await button('适应窗口');await atomTableTab();await selected([]);
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table .swb-particle-selection").length'),1);
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-particle-selection .swb-atom-color-overrides").length'),0);
        const reference=await pixels();
        assert.equal(reference.length,4);
        await oneStep(()=>pick(1),[],[1]); // its physical copy #3 is only a hint
        await oneStep(()=>pick(2),[1],[2]);
        await oneStep(()=>pick(1,true),[2],[1,2]);
        await oneStep(()=>pick(2,true),[1,2],[1]);
        await oneStep(()=>check(4),[1],[1,4]);
        await criteria();assert.match(await group(),/当前帧匹配 2 个原子/);
        await oneStep(async()=>{
            await set('选择元素','O');await selected([1,4]);await button('应用原子选择条件');
        },[1,4],[2,4]);
        const index=await step();await button('应用原子选择条件');
        assert.equal(await step(),index,'no duplicate step for the same condition');
        await oneStep(async()=>{await set('选择元素','Xe');await selected([2,4]);await button('应用原子选择条件');},[2,4],[]);
        await oneStep(()=>pick(1),[],[1]);await oneStep(()=>check(4),[1],[1,4]);
        await color();
        const beforeColor=await pixels();
        await set('自定义原子颜色','#1c57ea');await button('应用到选中原子');
        await atomTableTab();await selected([1,4]);
        const coloredSelection=await pixels();
        assert.notDeepEqual(coloredSelection,beforeColor);
        await button('撤销');await selected([1,4]);assert.deepEqual(await pixels(),beforeColor);
        await button('重做');await selected([1,4]);assert.deepEqual(await pixels(),coloredSelection);
        await oneStep(()=>button('全不选'),[1,4],[]);
        const painted=await pixels();
        assert.deepEqual(painted.map((s,i)=>s!==reference[i]),[true,false,false,true],
            'selected #1 and #4 retain color after clearing, same-source #3 and #2 are unchanged');
        await color();
        assert.ok(await call(()=>[...document.querySelectorAll('.swb-atom-color-overrides button')]
            .some(n=>n.textContent==='应用到选中原子'&&n.disabled)));
        await atomTableTab();await check(1);await color();await button('清除选中原子颜色');
        await atomTableTab();await button('全不选');
        assert.deepEqual(await pixels(),[...reference.slice(0,3),painted[3]],'selective clear preserves the other colored member');
        await color();await button('清除全部自定义着色');await atomTableTab();
        assert.deepEqual(await pixels(),reference);
        await tab('显示');await click('[data-work-tool=periodic]');
        await set('晶胞外原子样式','solid');await click('.swb-boundary-form input[type=checkbox]');
        await set('a 轴阈值',.05);await button('应用边缘阈值');await button('适应窗口');await criteria();
        await oneStep(()=>pick(1,false,1),[],[1]);
        assert.match(await status(),/晶胞外原子/);
        assert.match(await group(),/当前帧匹配 1 个原子/);
        await oneStep(()=>button('清空当前选择'),[1],[]);
        assert.doesNotMatch(await status(),/晶胞外原子/);
        console.log('PASS unified: table, real canvas, Shift, criteria, one-step history, exact rendered colors, supercell copies and outside-cell picks.');
    }finally{await close();}
    await mount(true);
    try{
        await criteria();await check(1);await selected([1]);
        await set('原子属性','force');await button('计算原子属性');
        await wait('real per-atom force histogram','!!document.querySelector(".swb-selection-chart").offsetWidth');
        await selected([1]); // compute and color alone must not replace the selection
        await set('属性最小值',3);await set('属性最大值',7);await selected([1]);
        const brush=async()=>{
            const coords=await call(async()=>{
                const chart=document.querySelector('.swb-selection-chart');
                chart.scrollIntoView({block:'center',behavior:'instant'});
                await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                const r=chart.getBoundingClientRect(),y=r.top+r.height/2;
                // Domain 0..10 eV/Å. Drag across the central bar at 5.
                return [.4,.6].map(f=>{
                    const x=r.left+36+(chart.clientWidth-56)*f;
                    if(document.elementFromPoint(x,y)!==chart)throw Error('histogram is covered');
                    return {x,y};
                });
            });
            await pointer('mousePressed',coords[0]);await pointer('mouseMoved',coords[1]);await pointer('mouseReleased',coords[1]);
        };
        await oneStep(brush,[1],[2]);
        assert.match(await group(),/当前帧匹配 1 个原子/);
        const save=async(name,kind)=>{
            await set('选择集名称',name);await set('保存方式',kind);await button('保存选择集');
            await wait('saved '+name,'document.querySelector(".swb-particle-selection [role=status]").textContent.includes("已保存选择集")');
        };
        const load=async name=>{await set('已保存选择集',name);await button('载入选择集');};
        const rule=async n=>{
            await wait('automatic force rule selects #'+n,'document.querySelector(".swb-particle-selection [role=status]").textContent.includes("随帧筛选") && document.querySelector("[data-atom-check=\\"'+(n-1)+'\\"]")?.checked');
            await selected([n]);
        };
        await save('fixed-O','fixed');await save('near-5','rule');
        await color();await set('自定义原子颜色','#3e6f8c');await button('应用到选中原子');
        await button('撤销');await criteria();await selected([2]); // undo display only; rule stays active
        await button('下一帧');await rule(3);
        await pick(1);await selected([1]);
        assert.doesNotMatch(await group(),/随帧筛选/,'manual picks suspend the live condition');
        await load('fixed-O');await selected([2]);
        await load('near-5');await rule(3);
        await button('上一帧');await rule(2);
        await button('清空当前选择');await selected([]);
        await button('下一帧');
        await wait('frame advanced after clear','document.querySelector(".swb-frame-label").textContent.includes("2")');
        await selected([]);
        await load('near-5');await rule(3);
        console.log('PASS unified: real histogram brush replaces picks; stored fixed and per-frame selections, pause/restore and clear.');
        assert.deepEqual(cdp.errors,[]);
    }finally{await close();}
};
