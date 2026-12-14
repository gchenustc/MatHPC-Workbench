'use strict';

// RDT_VIEW_CUBE_ONLY=1. All faces are clicked by screen coordinates, never
// via element.click(): a clipped button or an overlay intercepting it must fail.
module.exports=async ({cdp,wait,nav,assert,button,set,field})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const settle=()=>call(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    const cube='.swb-view-controls .swb-view-cube',basis=cube+' select[data-view-basis]';
    const toggle=cube+' .swb-view-cube-toggle',canvas='.swb-view > .swb-canvas';
    const face=id=>cube+' button[data-view-face="'+id+'"]';
    const sides=[['right','left'],['top','bottom'],['front','back']];
    const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
    const unit=v=>v.map(x=>x/Math.hypot(...v));
    const snapshot=async()=>{
        await button('保存会话');
        return call(()=>{
            const {camera,picked,scenePicks}=JSON.parse(localStorage.getItem('rdt.structure.session.v1:'+fixture.cube.key));
            return {camera,picked,scenePicks};
        });
    };
    async function press(selector,dx=0,dy=0) {
        const {x,y,hit}=await call((selector,dx,dy)=>{
            const node=document.querySelector(selector),r=node.getBoundingClientRect();
            const x=r.left+r.width/2+dx,y=r.top+r.height/2+dy;
            return {x,y,hit:node.contains(document.elementFromPoint(x,y)) && !node.matches(':disabled')};
        },selector,dx,dy);
        assert.ok(hit,'unreachable pointer target '+selector+' at '+x+','+y);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
        await settle();
    }
    async function layout(width,height,deviceScaleFactor,language) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
        await call(language=>window.rdtLocale.setLanguage(language),language);
        await settle();
        const failures=await call((selectors,canvas,language)=>{
            const scene=document.querySelector(canvas),box=scene.getBoundingClientRect(),bad=[];
            if (box.height<100 || box.bottom>innerHeight+1 ||
                document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)!==scene) bad.push(['canvas',box.toJSON()]);
            if (document.documentElement.scrollWidth>innerWidth+1) bad.push(['page overflow']);
            for(const selector of selectors) {
                const node=document.querySelector(selector),r=node.getBoundingClientRect();
                const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
                if (r.width<22 || r.height<22 || r.left<0 || r.right>innerWidth+1 || r.top<0 || r.bottom>box.top+1 ||
                    !node.contains(hit) || node.matches('button') && node.scrollWidth>node.clientWidth+1 ||
                    language==='en' && /[\u4e00-\u9fff]/u.test(node.textContent))
                    bad.push([selector,node.textContent,r.toJSON(),node.clientWidth,node.scrollWidth]);
            }
            return bad;
        },[toggle,basis,...sides.flat().map(face)],canvas,language);
        assert.deepEqual(failures,[],language+' '+width+'x'+height+' usable controls and canvas');
    }
    // A left-handed oblique cell catches normal sign errors. In particular,
    // b cross c alone points away from the positive a half-space here.
    const skew=[[14,3,2],[4,12,-1],[2,0,-11]],cartesian=[[14,0,0],[0,12,0],[0,0,11]];
    for(const [key,cell] of [['skew',skew],['molecule',null]]) {
        const axes=cell??cartesian;
        await call(async(key,cell,axes)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const center=[7,-11,4],origin=center.map((x,i)=>x-axes.reduce((s,v)=>s+v[i]/2,0));
            const atoms=axes.flatMap((v,i)=>[1,-1].map((sign,j)=>({
                id:71+2*i+j,element:'C',position:v.map((x,k)=>center[k]+sign*.25*x)
            })));
            const frame={units:'angstrom',atoms,...(cell?{cell,origin,pbc:[true,true,true]}:{})};
            const data=fixture.cube={key:'cube-'+key,frame,initial:JSON.stringify(frame)};
            data.close=mountWorkbench(host,{path:key+(cell?'.vasp':'.xyz'),sessionKey:data.key,
                source:{format:cell?'poscar':'xyz',count:1,getFrame:async()=>frame},onClose(){}});
        },key,cell,axes);
        try {
            await wait(key+' frame','document.querySelector(".swb-frame-label")?.textContent.includes("6 个原子")');
            await set('显示模式','atoms');await settle();
            const menu=await call(selector=>{
                const node=document.querySelector(selector);
                return {value:node.value,locked:node.disabled,disabled:Object.fromEntries([...node.options].map(o=>[o.value,o.disabled]))};
            },basis);
            assert.equal(menu.value,cell?'lattice':'cartesian');
            assert.equal(menu.locked,!cell);
            const directions=field('定向观察','.swb-view-menu');
            const presets=await cdp.eval('Object.fromEntries(Array.from('+directions+'.options,o=>[o.value,o.disabled]))');
            for(const id of ['-3','-4','-5'])assert.equal(presets[id],!cell,'menu normal '+id);
            assert.deepEqual(menu.disabled,{lattice:!cell,normal:!cell,cartesian:false});
            assert.equal(await call(c=>document.querySelectorAll(c+' button[data-view-face]').length,cube),6);
            await press(toggle);
            assert.equal(await call(c=>document.querySelector(c).getClientRects().length,basis),0);
            await press(toggle);
            for(const mode of (cell?['lattice','normal','cartesian']:['cartesian'])) {
                const initial=await snapshot();
                if(cell)await call((selector,value)=>{
                    const node=document.querySelector(selector);node.value=value;
                    node.dispatchEvent(new Event('change',{bubbles:true}));
                },basis,mode);
                await settle();
                assert.deepEqual(await snapshot(),initial,'changing basis alone must not move camera or alter picks');
                for(const [i,pair] of sides.entries())for(const [j,id] of pair.entries()) {
                    const sign=j?-1:1,selector=face(id),label=key+' '+mode+' '+id;
                    const name=mode==='cartesian'?'XYZ'[i]:'abc'[i]+(mode==='normal'?'*':'');
                    const symbol=await call(s=>document.querySelector(s+' small').textContent.trim(),selector);
                    assert.equal(symbol.replace('−','-'),(j?'-':'+')+name,label);
                    const before=await snapshot();
                    await press(selector);
                    const after=await snapshot(),{camera}=after,v=camera.orientation[2];
                    assert.deepEqual(after.picked,before.picked,label+' changed atom');
                    assert.deepEqual(after.scenePicks,before.scenePicks,label+' changed selection');
                    if(mode==='normal') {
                        for(let k=0;k<3;k++)if(i!==k)assert.ok(Math.abs(dot(v,unit(cell[k])))<1e-10,label+' not perpendicular');
                        const side=sign*dot(v,unit(cell[i]));
                        assert.ok(side>0 && side<.99999,label+' must be the signed plane normal, not the direct vector');
                    } else {
                        const target=unit((mode==='lattice'?cell:cartesian)[i]);
                        assert.ok(Math.abs(dot(v,target)-sign)<1e-10,label+' wrong camera side');
                    }
                    await button('撤销');assert.deepEqual(await snapshot(),before,label+' undo');
                    await button('重做');assert.deepEqual(await snapshot(),after,label+' redo');
                    if(mode==='normal' && j===1) {
                        await button('撤销');
                        await press('.swb-view-toggle');
                        await set('定向观察','-'+(3+i),'.swb-view-menu');
                        assert.equal(await cdp.eval(directions+'.value'),'');
                        if(await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await press('.swb-view-toggle');
                        assert.deepEqual(await snapshot(),after,'menu and face disagree: '+label);
                    }
                    if(mode==='lattice' || !cell) {
                        // Opposite atoms project onto the same point: only the near one may be picked.
                        await press(canvas,camera.panX,camera.panY);
                        assert.equal((await snapshot()).picked?.id,String(71+2*i+j),label+' near-side atom');
                    }
                }
            }
            if(cell) {
                for(const locale of ['zh-CN','en'])for(const size of [[960,700,1],[480,800,1.25],[640,480,1],[430,820,1],[390,760,1.5]])
                    await layout(...size,locale);
                await layout(480,800,1.25,'zh-CN');
                await press(face('right'));
                assert.ok((await snapshot()).camera.orientation[2][0]>.99999,'narrow screen right button');
            }
            assert.equal(await cdp.eval('JSON.stringify(fixture.cube.frame)===fixture.cube.initial'),true,'source coordinates changed');
        } finally {
            await cdp.eval('fixture.cube.close();delete fixture.cube;window.rdtLocale.setLanguage("zh-CN")');
            await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS: six clicked sides, direct/normal/Cartesian bases, near-side picks, history, no cell, immutable frame and responsive layout');
};
