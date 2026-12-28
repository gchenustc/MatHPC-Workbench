'use strict';
// RDT_VACUUM_DISPLAY_ONLY=1. A 4 × 4 × 26 Å orthogonal slab, viewed along b,
// has 6 Å of material and a 3 + 17 = 20 Å periodic gap. All exports stay in RAM.
module.exports=async({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const tab=label=>clickText('.swb [role=tab]',label);
    const panel='.swb-vacuum-compression',enabled=panel+' [name=vacuumEnabled]';
    const enter=async()=>{
        await tab('显示');await click('[data-work-tool=vacuum-compression]');
        await wait('vacuum controls visible','!!document.querySelector("[name=vacuumEnabled]").offsetWidth');
    };
    const status=()=>cdp.eval('document.querySelector("[data-vacuum-status]").innerText');
    const error=()=>cdp.eval('document.querySelector("[data-vacuum-error]").innerText');
    const mount=async(height,layers)=>{
        await call(async(height,layers)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frame={units:'angstrom',cell:[[4,0,0],[0,4,0],[0,0,height]],origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],
                atoms:layers.flatMap(z=>[[1,1,z],[3,3,z]]).map((position,i)=>({position,id:31+i,element:'C'}))};
            const state=fixture.slab={frame,initial:JSON.stringify(frame),images:[],exports:[],labels:[]};
            const proto=CanvasRenderingContext2D.prototype,{clearRect,fillText}=proto;
            proto.clearRect=function(...args){
                if(this.canvas.matches('.swb-canvas'))state.labels=[];
                return clearRect.apply(this,args);
            };
            proto.fillText=function(text,x,y,...rest){
                if(this.canvas.matches('.swb-canvas')&&this.textAlign==='center'&&/^[1-6]$/.test(text))
                    state.labels.push({n:Number(text),x,y:y-4});
                return fillText.call(this,text,x,y,...rest);
            };
            state.restore=()=>Object.assign(proto,{clearRect,fillText});
            state.close=mountWorkbench(host,{path:'synthetic-slab.vasp',sessionKey:'vacuum-'+height+'-'+layers.length,
                source:{format:'poscar',count:1,getFrame:async()=>frame},offline:true,onClose(){},
                onExport:async x=>{state.exports.push(x);return {path:'memory.vasp'};},
                onExportImage:async({blob})=>{state.images.push(await blob.text());return {path:'memory.svg'};}});
        },height,layers);
        await wait('synthetic slab','document.querySelector(".swb-frame-label")?.textContent.includes("'+2*layers.length+' 个原子")');
        await click('[data-work-tool=atoms]');await set('显示原子序号','global');
        await set('投影','orthographic');await set('从哪边看','1');await cdp.eval('document.querySelector("[data-apply-view]").click()');await button('适应窗口');await enter();
    };
    const close=async()=>{
        assert.ok(await call(()=>{
            const s=fixture.slab;
            s.restore();s.close();delete fixture.slab;
            return s.initial===JSON.stringify(s.frame);
        }),'source frame unchanged');
    };
    const poscar=async()=>{
        await tab('导出');await click('[data-work-tool=frame]');await set('格式','poscar','.swb-export');
        const count=await cdp.eval('fixture.slab.exports.length');
        await clickText('.swb-export button','导出');
        if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
        await wait('in-memory structure export','fixture.slab.exports.length==='+String(count+1));
        const file=await cdp.eval('fixture.slab.exports.at(-1)');
        assert.equal(file.destination,'local');assert.equal(file.format,'poscar');
        const lines=file.text.trim().split(/\r?\n/).map(s=>s.trim()),direct=lines.indexOf('Direct');
        assert.equal(Number(lines[1]),1);
        assert.deepEqual(lines.slice(2,5).map(s=>s.split(/\s+/).map(Number)),[[4,0,0],[0,4,0],[0,0,26]]);
        assert.ok(direct>0);
        const z=lines.slice(direct+1).map(line=>Math.round(26*Number(line.split(/\s+/)[2])*1e4)/1e4);
        assert.deepEqual(z,[3,3,6,6,9,9]);
        return file.text;
    };
    const inspect=async gap=>{
        await button('适应窗口');await tab('导出');await click('[data-work-tool=image]');
        const count=await cdp.eval('fixture.slab.images.length');
        await set('图片格式','svg');await button('保存图片');
        await wait('in-memory SVG','fixture.slab.images.length==='+String(count+1));
        // Read the projected wire geometry, not the application's model or its
        // caption. The two full-width rails calibrate 4 Å on this projection.
        const scene=await call(()=>{
            const svg=new DOMParser().parseFromString(fixture.slab.images.at(-1),'image/svg+xml');
            const lines=[];
            for(const path of svg.querySelectorAll('path[stroke]')){
                const dash=path.getAttribute('stroke-dasharray');
                for(const pair of path.getAttribute('d').matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)){
                    const [x,y,u,v]=pair.slice(1).map(Number);
                    if(Math.abs(u-x)<.001||Math.abs(v-y)<.001)lines.push({x,y,u,v,dash});
                }
            }
            return {lines,caption:[...svg.querySelectorAll('text')].map(n=>n.textContent).filter(s=>s.includes('Vacuum'))};
        });
        const {lines,caption}=scene;
        const widths=lines.map(l=>Math.abs(l.u-l.x)),heights=lines.map(l=>Math.abs(l.v-l.y));
        const vertical=Math.max(...heights)>Math.max(...widths);
        const unit=Math.max(...(vertical?widths:heights))/4;
        const rails=lines.filter(l=>vertical?Math.abs(l.u-l.x)<.001:Math.abs(l.v-l.y)<.001);
        const along=l=>vertical?Math.abs(l.v-l.y):Math.abs(l.u-l.x);
        const pieces=[...new Set(rails.map(l=>Math.round(1000*along(l)/unit)/1000))];
        const dashed=rails.filter(l=>l.dash==='6 4').map(l=>along(l)/unit);
        const contains=(values,n)=>values.some(v=>Math.abs(v-n)<.002);
        if(gap===20){
            assert.equal(dashed.length,0);
            assert.ok(contains(pieces,26),JSON.stringify(scene));
            assert.deepEqual(caption,[]);
        }else{
            assert.ok(contains(pieces,6),'solid 6 Å slab: '+JSON.stringify(scene));
            assert.ok(contains(dashed,gap*3/20)&&contains(dashed,gap*17/20),'dashed vacuum geometry: '+JSON.stringify(scene));
            assert.ok(caption.some(s=>s.includes('Vacuum 20 Å → '+gap+' Å (display only)')),JSON.stringify(caption));
        }
        await enter();
    };
    await mount(26,[3,6,9]);
    try{
        const off=async()=>assert.match(await status(),/实际真空 20 Å · 未压缩/);
        const on=async n=>assert.ok((await status()).includes('实际真空 20 Å → 显示真空 '+n+' Å'));
        await off();
        const initial=await poscar();await enter();await inspect(20);
        await click('[data-vacuum-preset="10"]');await off();
        await click(enabled);await on(10);await inspect(10);
        await click('[data-vacuum-preset="5"]');await on(5);await inspect(5);
        await call(()=>{
            const input=document.querySelector('[name=vacuumTarget]');
            input.scrollIntoView({block:'center',behavior:'instant'});input.focus();input.select();
        });
        await cdp.send('Input.insertText',{text:'7.5'});
        await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await on(7.5);await inspect(7.5);
        assert.equal(await poscar(),initial,'a custom compression cannot alter any exported POSCAR field');
        await atomTableTab();
        const point=await call(async()=>{
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const canvas=document.querySelector('.swb-canvas'),rect=canvas.getBoundingClientRect();
            const p=fixture.slab.labels.find(p=>p.n===5);
            if(!p)throw Error('missing projected label #5');
            return {x:rect.left+p.x*rect.width/canvas.clientWidth,y:rect.top+p.y*rect.height/canvas.clientHeight};
        });
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...point,
            button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
        await wait('compressed display still picks atom 5','document.querySelector("[data-atom-check=\\"4\\"]")?.checked');
        assert.match(await cdp.eval('document.querySelector(".swb-pick-coordinates").textContent'),/\(1, 1, 9\) Å/);
        await button('全不选');await enter();
        for(const bad of [0,-1,20,21]){
            await set('显示真空 (Å)',bad,panel);await off();
            assert.match(await error(),/大于 0 且小于实际真空/);
        }
        await inspect(20);
        await set('显示真空 (Å)',7.5,panel);await on(7.5);
        await click(enabled);await off();await inspect(20);
        assert.equal(await poscar(),initial);
        console.log('PASS vacuum: 20 → 10 / 5 / typed 7.5 Å, true SVG rail lengths and dash labels, original pick and POSCAR, invalid and off.');
    }finally{await close();}
    for(const [height,layers] of [[26,[1,3,14,16]],[10,[3,6,9]]]){
        await mount(height,layers);
        try{
            await wait('unsupported or ambiguous slab','document.querySelector("[name=vacuumEnabled]").disabled');
            assert.match(await error(),/未识别.*唯一真空层/);
            assert.ok(await call(()=>[...document.querySelectorAll('[name=vacuumTarget],[data-vacuum-preset]')].every(n=>n.disabled)));
        }finally{await close();}
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS vacuum: ambiguous equal voids and a cell without a sufficient gap stay uncompressed.');
};
