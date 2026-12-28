'use strict';
// RDT_AXIS_RANGE_ONLY=1. Synthetic Cartesian cell, local in-memory exports.
module.exports=async({cdp,wait,nav,assert,button,click,clickText,set})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const tab=label=>clickText('.swb [role=tab]',label);
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',cell:[[4,0,0],[0,4,0],[0,0,8]],origin:[0,0,0],
            pbc:[true,true,true],pbcKnown:[true,true,true],
            atoms:[.5,1,3,5,6.5].map((z,i)=>({element:'H',position:[2,2,z],id:i+1}))};
        const state=fixture.axisRange={frame,original:JSON.stringify(frame),labels:[],strokes:[],images:[],files:[]};
        const proto=CanvasRenderingContext2D.prototype,{clearRect,fillText,stroke}=proto;
        proto.clearRect=function(...args){
            if(this.canvas.matches('.swb-canvas')){state.labels=[];state.strokes=[];}
            return clearRect.apply(this,args);
        };
        proto.fillText=function(text,x,y,...args){
            if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^[1-5]$/.test(text))
                state.labels.push(Number(text));
            return fillText.call(this,text,x,y,...args);
        };
        proto.stroke=function(...args){
            if(this.canvas.matches('.swb-canvas')&&this.strokeStyle==='#a030b0')
                state.strokes.push({width:this.lineWidth,dash:this.getLineDash()});
            return stroke.apply(this,args);
        };
        state.restore=()=>Object.assign(proto,{clearRect,fillText,stroke});
        state.close=mountWorkbench(host,{path:'axis-range.vasp',offline:true,sessionKey:'axis-range-test',
            source:{format:'poscar',count:1,getFrame:async()=>frame},onClose(){},
            onExport:async data=>{state.files.push(data);return {path:'memory.vasp'};},
            onExportImage:async({blob})=>{state.images.push(await blob.text());return {path:'memory.svg'};}});
    });
    const control=name=>'[data-ink="'+name+'"]';
    const enter=async()=>{await tab('显示');await click('[data-work-tool=section]');};
    const change=(name,value)=>call((name,value)=>{
        const field=document.querySelector('[data-ink="'+name+'"]');
        field.value=String(value);field.dispatchEvent(new Event('change',{bubbles:true}));
    },name,value);
    const labels=ids=>wait('visible atom labels: '+ids.join(','),
        'JSON.stringify([...new Set(fixture.axisRange.labels)].sort((a,b)=>a-b))==='+JSON.stringify(JSON.stringify(ids)));
    const svgHeight=async()=>{
        await tab('导出');await click('[data-work-tool=image]');await set('图片格式','svg');
        const before=await cdp.eval('fixture.axisRange.images.length');
        await button('保存图片');await wait('SVG ready','fixture.axisRange.images.length==='+String(before+1));
        return call(()=>{
            const doc=new DOMParser().parseFromString(fixture.axisRange.images.at(-1),'image/svg+xml');
            const heights=[];
            for(const path of doc.querySelectorAll('path[stroke]')){
                for(const hit of path.getAttribute('d').matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)){
                    const [x,y,u,v]=hit.slice(1).map(Number);
                    if(Math.abs(x-u)<.001)heights.push(Math.abs(v-y));
                }
            }
            return Math.max(0,...heights);
        });
    };
    const structure=async()=>{
        await tab('导出');await click('[data-work-tool=frame]');await set('格式','poscar','.swb-export');
        const before=await cdp.eval('fixture.axisRange.files.length');
        await clickText('.swb-export button','导出');
        if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
        await wait('structure in RAM','fixture.axisRange.files.length==='+String(before+1));
        return cdp.eval('fixture.axisRange.files.at(-1).text');
    };
    try{
        await wait('mount 5 atoms','document.querySelector(".swb-frame-label")?.textContent.includes("5 个原子")');
        await tab('显示');await click('[data-work-tool=atoms]');await set('显示原子序号','global');
        await set('投影','orthographic');await set('从哪边看','1');await cdp.eval('document.querySelector("[data-apply-view]").click()');await button('适应窗口');
        await labels([1,2,3,4,5]);
        const original=await structure(),baseHeight=await svgHeight();
        assert.ok(baseHeight>10,'full unit-cell outline');
        await enter();
        await change('basis','axis-range');
        assert.ok(await cdp.eval('!!document.querySelector(\'[data-ink="range-min"]\').offsetWidth'));
        assert.ok(await cdp.eval('document.querySelector(\'[data-ink="offset"]\').offsetWidth===0'));
        await change('range-axis','z');await change('range-min',1);await change('range-max',5);
        await click(control('guide'));await click(control('enabled'));
        await labels([2,3,4]);
        const cutHeight=await svgHeight();
        assert.ok(Math.abs(cutHeight/baseHeight-.5)<.015,'4/8 Å edge ratio, actual '+cutHeight/baseHeight);
        await enter();
        await click(control('guide'));await click(control('guide-custom-color'));
        await change('guide-color','#a030b0');await change('guide-line','dot');await change('guide-width',3);
        await change('guide-opacity',0);
        await wait('custom canvas outline','fixture.axisRange.strokes.some(s=>s.width===3&&s.dash.join()==="1,4")');
        await svgHeight();
        const svgStyle=()=>call(()=>{
            const d=new DOMParser().parseFromString(fixture.axisRange.images.at(-1),'image/svg+xml');
            return {paths:[...d.querySelectorAll('path[stroke="#a030b0"]')].map(p=>[p.getAttribute('stroke-width'),p.getAttribute('stroke-dasharray')]),
                fills:[...d.querySelectorAll('path[fill="#a030b0"]')].map(p=>p.getAttribute('opacity')??p.getAttribute('fill-opacity'))};
        });
        const outline=await svgStyle();
        assert.deepEqual(outline,{paths:[['3','1 4'],['3','1 4']],fills:[]});
        await enter();
        await change('guide-line','solid');await change('guide-opacity',35);
        await svgHeight();
        assert.deepEqual(await svgStyle(),{paths:[['3',null],['3',null]],fills:['0.35','0.35']});
        assert.equal(await structure(),original,'structure export unaffected');
        await enter();await change('range-min',5);
        await wait('invalid interval keeps old view','document.querySelector(\'[data-ink="cut-status"]\').textContent.includes("下限必须小于上限")');
        await labels([2,3,4]);
        await click(control('enabled'));
        await labels([1,2,3,4,5]);
        assert.equal(await structure(),original,'full export still unchanged');
    }finally{
        assert.ok(await call(()=>{
            const state=fixture.axisRange;state.restore();state.close();
            delete fixture.axisRange;return state.original===JSON.stringify(state.frame);
        }));
    }
    console.log('PASS: Cartesian Z 1–5 Å clips view and SVG cell wires; boundaries, invalid input and restore; POSCAR unchanged.');
};
