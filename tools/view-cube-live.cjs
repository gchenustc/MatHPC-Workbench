'use strict';

// RDT_VIEW_CUBE_ONLY=1. All turns are clicked by screen coordinates, never
// via element.click(): a clipped button or an overlay intercepting it must fail.
module.exports=async ({cdp,wait,nav,assert,button,set,screenshot})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const settle=()=>call(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    const cube='.swb-view-controls .swb-view-cube',basis=cube+' .swb-turn-step select';
    const toggle=cube+' .swb-view-cube-toggle',canvas='.swb-view > .swb-canvas';
    const turn=(axis,sign)=>cube+' button[data-turn-axis="'+axis+'"][data-turn-sign="'+sign+'"]';
    const turns=[[1,-1],[0,1],[2,1],[1,1],[2,-1],[0,-1]];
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
                    language==='en' && /[\u4e00-\u9fff]/u.test(node.textContent) ||
                    node.matches('[data-turn-axis]') && (!node.title || node.getAttribute('aria-label')!==node.title ||
                        language==='en' && /[\u4e00-\u9fff]/u.test(node.title)))
                    bad.push([selector,node.textContent,node.title,r.toJSON(),node.clientWidth,node.scrollWidth]);
            }
            return bad;
        },[toggle,basis,...turns.map(pair=>turn(...pair))],canvas,language);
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

            const menu='.swb-view-menu',side=menu+' [data-view-side]',up=menu+' [data-view-up]';
            const open=async()=>{if(!await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await press('.swb-view-toggle');};
            const shut=async()=>{if(await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await press('.swb-view-toggle');};
            const presets=await call(s=>Object.fromEntries(Array.from(document.querySelector(s).options,o=>[o.value,o.disabled])),side);
            for(const id of ['-3','-4','-5','0','-a','1','-b','2','-c','3','4','5','uvw','hkl'])
                assert.equal(presets[id],!cell,'uses cell '+id);
            for(const id of ['X','-X','Y','-Y','Z','-Z','xyz'])assert.equal(presets[id],false,'no cell needed '+id);
            assert.equal(await call(c=>document.querySelectorAll(c+' button[data-turn-axis]').length,cube),6);
            await press(toggle);
            assert.equal(await call(c=>document.querySelector(c).getClientRects().length,basis),0);
            await press(toggle);
            if(cell)await screenshot('12-screen-turns',null,true);
            await button('＋');
            await call(()=>{
                const c=document.querySelector('.swb-canvas');c.focus();
                for(const key of ['ArrowRight','ArrowUp'])c.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey:true,bubbles:true,cancelable:true}));
            });
            const initial=await snapshot();
            assert.ok(initial.camera.zoom!==1&&initial.camera.panX!==0&&initial.camera.panY!==0);
            for(const [axis,sign] of turns){
                const before=await snapshot();
                await press(turn(axis,sign));
                const after=await snapshot();
                const {orientation:a,...rest}=before.camera,{orientation:b,...next}=after.camera;
                assert.deepEqual(next,rest,'preserves pan, zoom, extent and origin');
                assert.deepEqual(after.picked,before.picked);
                assert.deepEqual(after.scenePicks,before.scenePicks);
                for(let i=0;i<3;i++)for(let k=0;k<3;k++){
                    const index=(i-axis+3)%3;
                    const expected=index===0?a[i][k]:index===1?-sign*a[(i+1)%3][k]:sign*a[(i+2)%3][k];
                    assert.ok(Math.abs(b[i][k]-expected)<1e-10,'screen-relative turn '+[axis,sign,i,k]);
                }
                await button('撤销');assert.deepEqual(await snapshot(),before,'undo turn');
                await button('重做');assert.deepEqual(await snapshot(),after,'redo turn');
            }
            await call(s=>{
                const a=document.querySelector(s);a.value='custom';a.dispatchEvent(new Event('change'));
                a.previousElementSibling.value='22.5';
            },basis);
            const prior=await snapshot();
            await press(turn(2,-1));
            const custom=await snapshot();
            assert.ok(Math.abs(dot(prior.camera.orientation[0],custom.camera.orientation[0])-Math.cos(Math.PI/8))<1e-10);
            await call(s=>{const a=document.querySelector(s);a.value='45';a.dispatchEvent(new Event('change'));},basis);
            await button('适应窗口');
            for(const mode of (cell?['lattice','normal','cartesian']:['cartesian'])) {
                for(let i=0;i<3;i++)for(const sign of [1,-1]) {
                    const id=mode==='normal'?String(sign*(i+3)):mode==='lattice'&&sign>0?String(i):
                        (sign<0?'-':'')+(mode==='lattice'?'abc':'XYZ')[i],label=key+' '+mode+' '+id;
                    const before=await snapshot();
                    await open();
                    await set('从哪边看',id,menu);
                    const draft=await snapshot();
                    assert.deepEqual(draft,before,'preview must not move the structure');
                    if(cell&&i===2&&sign===1&&mode==='lattice'){
                        await set('画面向上','1',menu);
                        await settle();await screenshot('13-directed-view',null,true);
                        await press('.swb-index-compare summary');
                        assert.match(await cdp.eval('document.querySelector(".swb-index-compare").innerText'),/晶面间距/);
                        await screenshot('13a-plane-direction',null,true);
                        await press('[data-aim-hkl]');
                        assert.equal(await call(s=>document.querySelector(s).value,side),'hkl');
                        assert.deepEqual(await snapshot(),before);
                        await press('[data-aim-uvw]');
                        assert.equal(await call(s=>document.querySelector(s).value,side),'uvw');
                        await press('.swb-index-compare summary');
                        await set('从哪边看',id,menu);
                    }
                    await press('[data-apply-view]');await shut();
                    const after=await snapshot(),{camera}=after,v=camera.orientation[2];
                    assert.deepEqual(after.picked,before.picked,label+' changed atom');
                    assert.deepEqual(after.scenePicks,before.scenePicks,label+' changed selection');
                    if(mode==='normal') {
                        for(let k=0;k<3;k++)if(i!==k)assert.ok(Math.abs(dot(v,unit(cell[k])))<1e-10,label+' not perpendicular');
                        const side=sign*dot(v,unit(cell[i]));
                        assert.ok(side>0 && side<.99999,label+' wrong half-space');
                    } else {
                        const target=unit((mode==='lattice'?cell:cartesian)[i]);
                        assert.ok(Math.abs(dot(v,target)-sign)<1e-10,label+' wrong camera side');
                    }
                    await button('撤销');assert.deepEqual(await snapshot(),before,label+' undo');
                    await button('重做');assert.deepEqual(await snapshot(),after,label+' redo');
                    if(mode==='lattice' || !cell) {
                        await press(canvas,camera.panX,camera.panY);
                        assert.equal((await snapshot()).picked?.id,String(71+2*i+Number(sign<0)),label+' near-side atom');
                    }
                }
            }
            if(cell) {
                for(const locale of ['zh-CN','en'])for(const size of [[960,700,1],[480,800,1.25],[640,480,1],[430,820,1],[390,760,1.5]])
                    await layout(...size,locale);
                for(const language of ['en','zh-CN']){
                    await layout(390,760,1,language);
                    await open();
                    await call(()=>document.querySelector('.swb-axis-guide').scrollIntoView({block:'nearest'}));await settle();
                    await press('.swb-axis-guide');
                    const note=await cdp.eval('document.querySelector("dialog.rd-reading-dialog[open]").innerText');
                    assert.match(note,language==='en'?/Screen X always points right/:/屏幕 X 始终向右/);
                    assert.ok(note.includes('+c')&&note.includes('−a')&&note.includes('a*'));
                    if(language==='en')assert.doesNotMatch(note,/[\u4e00-\u9fff]/u);
                    assert.ok(await call(()=>{
                        const panel=document.querySelector('dialog.rd-reading-dialog[open] .rd-reading-body');
                        const pictures=panel.querySelectorAll('.swb-axis-examples svg');
                        return pictures.length===2&&pictures[0].getBoundingClientRect().width>100
                          &&pictures[1].getAttribute('aria-label').includes('−a')
                          &&panel.scrollWidth<=panel.clientWidth+1;
                    }));
                    await screenshot('47-axes-'+language);
                    await press('.rd-reading-close');
                    await wait('orientation button focus','document.activeElement.matches(".swb-axis-guide")');
                    assert.ok(await cdp.eval('document.querySelector(".swb-view-menu.is-open").scrollWidth<=document.querySelector(".swb-view-menu").clientWidth+1'));
                    await call(()=>{document.querySelector('.swb-view-menu').scrollTop=0;});
                    await settle();
                    const visible=await call(s=>document.querySelector(s).innerText,menu);
                    if(language==='en')assert.doesNotMatch(visible,/[\u4e00-\u9fff]/u);
                    await shut();
                }
                await layout(480,800,1.25,'zh-CN');
                await open();await set('从哪边看','X',menu);await press('[data-apply-view]');
                assert.ok((await snapshot()).camera.orientation[2][0]>.99999,'narrow screen right direction');
                await shut();
            }
            assert.equal(await cdp.eval('JSON.stringify(fixture.cube.frame)===fixture.cube.initial'),true,'source coordinates changed');
        } finally {
            await cdp.eval('fixture.cube.close();delete fixture.cube;window.rdtLocale.setLanguage("zh-CN")');
            await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS: six relative rotations and signed views, bilingual tooltips, direct/normal/Cartesian bases, near-side picks, history, no cell, immutable frame and responsive layout');
};
