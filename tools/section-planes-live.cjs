'use strict';

// RDT_SECTION_PLANES_ONLY=1. Synthetic cell and in-memory workbench only.
module.exports=async({cdp,wait,nav,assert})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const click=selector=>call(selector=>{
        const node=document.querySelector(selector);if(!node)throw Error('missing click target '+selector);node.click();
    },selector);
    const clickText=(selector,text)=>call((selector,text)=>{
        const node=[...document.querySelectorAll(selector)].find(item=>item.textContent.trim()===text);
        if(!node)throw Error('missing text target '+selector+': '+text);node.click();
    },selector,text);
    const set=(label,value)=>call((label,value)=>{
        const field=[...document.querySelectorAll('.swb label')].find(item=>item.textContent.trim().startsWith(label))?.querySelector('input,select');
        if(!field)throw Error('missing labeled field '+label);
        if(field.type==='checkbox')field.checked=Boolean(value);else field.value=String(value);
        field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));
    },label,value);
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',origin:[0,0,0],cell:[[6,0,0],[0,6,0],[0,0,8]],
            pbc:[true,true,true],pbcKnown:[true,true,true],atoms:[1,3,5,7].map((z,i)=>({
                id:i+1,element:'H',position:[2,2,z]}))};
        const state=fixture.sectionPlanes={frame,original:JSON.stringify(frame),labels:[],strokes:[],paint:0};
        const proto=CanvasRenderingContext2D.prototype,{clearRect,fillText,stroke}=proto;
        proto.clearRect=function(...args){if(this.canvas.matches('.swb-canvas')){state.labels=[];state.strokes=[];state.paint++;}return clearRect.apply(this,args);};
        proto.fillText=function(text,x,y,...args){
            if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^[1-4]$/.test(String(text)))state.labels.push(String(text));
            return fillText.call(this,text,x,y,...args);
        };
        proto.stroke=function(...args){
            if(this.canvas.matches('.swb-canvas')&&this.strokeStyle==='#d02080')state.strokes.push({width:this.lineWidth,dash:this.getLineDash()});
            return stroke.apply(this,args);
        };
        state.restore=()=>Object.assign(proto,{clearRect,fillText,stroke});
        state.close=mountWorkbench(host,{path:'section-planes.vasp',offline:true,sessionKey:'section-planes-test',
            source:{format:'poscar',count:1,getFrame:async()=>frame},onClose(){}});
    });
    const control=name=>'[data-ink="'+name+'"]';
    const tab=label=>clickText('.swb [role=tab]',label);
    const change=(name,value)=>call((name,value)=>{
        const field=document.querySelector('[data-ink="'+name+'"]');
        if(!field)throw Error('missing section control '+name);
        if(field.type==='checkbox')field.checked=Boolean(value);else field.value=String(value);
        field.dispatchEvent(new Event(field.type==='checkbox'?'change':'change',{bubbles:true}));
    },name,value);
    const enter=async()=>{await tab('显示');await click('[data-work-tool=atoms]');await set('显示原子序号','global');
        await click('[data-work-tool=section]');};
    const labels=async(expected)=>{
        await wait('section plane atom labels '+expected.join(','),
            'JSON.stringify([...new Set(fixture.sectionPlanes.labels)].sort())==='+JSON.stringify(JSON.stringify(expected)));
    };
    try{
        await wait('synthetic four atom frame','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        await enter();await change('basis','normal');await change('v0',0);await change('v1',0);await change('v2',1);
        await change('offset',4);await change('guide-line','solid');await change('guide-width',4);
        await change('guide-custom-color',true);await change('guide-color','#d02080');await change('guide-opacity',70);
        await change('visual-only',true);await labels(['1','2','3','4']);
        await clickText(control('add-plane'),'添加当前面');
        await wait('one guide plane','document.querySelector("[data-ink=visual-planes]").children.length===1');
        await clickText(control('add-plane'),'添加当前面');
        await wait('duplicate plane warning','document.querySelector("[data-ink=cut-status]").textContent.includes("已经添加")');
        assert.equal(await cdp.eval('document.querySelector("[data-ink=visual-planes]").children.length'),1);
        await change('offset',5);await clickText(control('add-plane'),'添加当前面');
        await wait('two distinct planes','document.querySelector("[data-ink=visual-planes]").children.length===2');
        await wait('both styled faces painted','fixture.sectionPlanes.strokes.length===2 && fixture.sectionPlanes.strokes.every(s=>s.width===4&&s.dash.length===0)');
        await labels(['1','2','3','4']);
        await clickText(control('visual-planes')+' button','删除');
        await wait('remove one plane','document.querySelector("[data-ink=visual-planes]").children.length===1');
        // Deleting one face schedules a repaint. Inspect geometry on the cleared
        // frame itself rather than accumulating strokes across two commands.
        await wait('only the remaining face is painted','fixture.sectionPlanes.strokes.length===1');
        const oneFace=await cdp.eval('fixture.sectionPlanes.paint');
        await clickText(control('clear-planes'),'清空已添加面');
        await wait('first repaint after clearing','fixture.sectionPlanes.paint>'+oneFace);
        await wait('all added planes cleared','document.querySelector("[data-ink=visual-planes]").children.length===0 && !document.querySelector("[data-ink=cut-status]").textContent.includes("参考面")');
        await labels(['1','2','3','4']);
        await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        assert.equal(await cdp.eval('fixture.sectionPlanes.strokes.length'),0,'cleared guide planes must not revive current guide');

        await cdp.eval('(async()=>{await window.rdtLocale.setLanguage("en");window.dispatchEvent(new Event("rdt-language-change"));return true})()');
        await change('guide',true);
        await wait('re-enabling the guide paints one new face','fixture.sectionPlanes.strokes.length===1');
        await wait('English controls','document.documentElement.lang==="en" && document.querySelector(".swb-ink summary").textContent.includes("Slice and inspect") && document.querySelector("[data-ink=enabled]").parentElement.textContent.includes("Enable section")');
        const staleAddLabel=await cdp.eval('document.querySelector("[data-ink=add-plane]").textContent.trim()');
        assert.equal(staleAddLabel,'Add current plane','add-plane label must follow the selected language');
        assert.equal(await cdp.eval('document.querySelector("[data-ink=cut-status]").textContent.includes("all atoms retained")'),true);
        await cdp.eval('(async()=>{await window.rdtLocale.setLanguage("zh-CN");window.dispatchEvent(new Event("rdt-language-change"));return true})()');
        await change('guide',true);
        await wait('Chinese controls','document.documentElement.lang==="zh-CN" && document.querySelector(".swb-ink summary").textContent.includes("剖切与局部观察")');

        await change('visual-only',false);await change('side','slab');await change('offset',4);await change('width',2);await change('enabled',true);
        await labels(['2','3']);
        assert.equal(await cdp.eval('fixture.sectionPlanes.original===JSON.stringify(fixture.sectionPlanes.frame)'),true,
            'section preview must not mutate source atoms');
    }finally{
        assert.equal(await call(()=>{const s=fixture.sectionPlanes;s.restore();s.close();delete fixture.sectionPlanes;
            return s.original===JSON.stringify(s.frame);}),true);
    }
    console.log('PASS section planes: render only, duplicate guard, remove/clear without revive, all atoms retained, ordinary slab cut and bilingual controls/styles.');
};
