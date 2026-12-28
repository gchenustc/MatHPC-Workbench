'use strict';

// RDT_DIRECTED_VIEWS_ONLY=1. A pair of atoms lies on each axis through
// the structure center. Reversing the camera must reverse which one can
// be picked there, not just change the text of the direction selector.
module.exports=async ({cdp,wait,nav,assert,button,click,set,field})=>{
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const scope='.swb-view-menu',selector=field('从哪边看',scope);
    const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
    const unit=v=>v.map(x=>x/Math.hypot(...v));
    const close=(a,b,what)=>assert.ok(Math.abs(a-b)<1e-10,what+': '+a+' vs '+b);
    const camera=async()=>{
        await button('保存会话');
        return call(()=>JSON.parse(localStorage.getItem('rdt.structure.session.v1:'+fixture.direction.key)).camera);
    };
    const open=async()=>{
        if(!await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await click('.swb-view-toggle');
    };
    const cartesian=[[12,0,0],[0,14,0],[0,0,16]];
    const skew=[[12,2,1],[-3,12,2],[2,1,12]];
    for(const [key,cell] of [['orthogonal',cartesian],['oblique',skew],['molecule',null]]){
        const axes=cell??cartesian;
        const origin=[7,-11,4],center=origin.map((x,i)=>x+axes.reduce((s,row)=>s+row[i]/2,0));
        await call(async(key,cell,axes,origin,center)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const atoms=axes.flatMap((row,i)=>[1,-1].map((sign,j)=>({
                id:31+2*i+j,element:'C',position:row.map((v,k)=>center[k]+sign*.2*v)
            })));
            const frame={units:'angstrom',atoms,...(cell?{cell,origin,pbc:[true,true,true]}:{})};
            const data=fixture.direction={key:'direction-'+key,frame,initial:JSON.stringify(frame)};
            data.close=mountWorkbench(host,{path:key+(cell?'.vasp':'.xyz'),sessionKey:data.key,
                source:{format:cell?'poscar':'xyz',count:1,getFrame:async()=>frame},onClose(){}});
        },key,cell,axes,origin,center);
        try {
            await wait(key+' atoms','document.querySelector(".swb-frame-label")?.textContent.includes("6 个原子")');
            await ready();await open();
            assert.equal(await cdp.eval(selector+'.disabled'),false);
            const entries=await cdp.eval('Array.from('+selector+'.options,n=>[n.value,n.disabled,n.textContent.trim()])');
            const options=new Map(entries.map(([value,disabled,label])=>[value,{disabled,label}]));
            const lattice=['0','-a','1','-b','2','-c','3','4','5'];
            for(const id of lattice)assert.equal(options.get(id)?.disabled,!cell,key+' lattice control '+id);
            for(const id of ['X','-X','Y','-Y','Z','-Z'])assert.equal(options.get(id)?.disabled,false,key+' Cartesian '+id);
            await set('投影',key==='oblique'?'perspective':'orthographic',scope);
            await set('显示模式','atoms');
            const applied=async()=>{
                await click('[data-apply-view]');
                assert.equal(await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'),true,key+' apply keeps menu open');
                assert.equal(await cdp.eval(selector+'.value'),'','applied side resets to auto');
                assert.equal(await cdp.eval(field('画面向上',scope)+'.value'),'','applied up resets to auto');
                assert.equal(await cdp.eval('document.querySelector("[data-view-roll]").value'),'0','applied roll resets');
                return camera();
            };
            const orient=async id=>{
                await open();
                const before=await camera();
                await set('从哪边看',id,scope);
                assert.ok(await cdp.eval('document.querySelector(".swb-orientation-preview [aria-live=polite]")?.textContent'),'direction preview exists');
                assert.deepEqual(await camera(),before,key+' preview does not apply camera changes');
                const after=await applied();
                assert.notDeepEqual(after.orientation,before.orientation,key+' changed direction '+id);
                await button('撤销');assert.deepEqual(await camera(),before,key+' undo '+id);
                await button('重做');assert.deepEqual(await camera(),after,key+' redo '+id);
                return after;
            };
            for(let i=0;i<3;i++)for(const sign of [1,-1]){
                const name=(cell?'abc':'XYZ')[i];
                const id=sign>0?(cell?String(i):name):'-'+name;
                assert.ok(options.get(id).label.includes((sign>0?'+':'−')+name),key+' menu sign '+id);
                const view=await orient(id);
                close(dot(view.orientation[2],unit(axes[i])),sign,key+' signed axis '+id);
                view.center.forEach((x,j)=>close(x,center[j],key+' framing center'));
                if(await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await click('.swb-view-toggle');
                await ready();
                const point=await call(({panX,panY})=>{
                    const c=document.querySelector('.swb-canvas'),r=c.getBoundingClientRect();
                    return {x:r.left+r.width*(.5+panX/c.clientWidth),y:r.top+r.height*(.5+panY/c.clientHeight)};
                },view);
                for(const type of ['mousePressed','mouseReleased'])
                    await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
                const expected=2*i+(sign>0?1:2);
                assert.equal(await cdp.eval(field('原子序号（从 1 开始）')+'.valueAsNumber'),expected,key+' near atom '+id);
            }
            if(cell)for(let i=0;i<3;i++){
                const id=String(3+i),normal=(await orient(id)).orientation[2];
                assert.ok(options.get(id).label.includes(['(100)','(010)','(001)'][i]));
                for(let j=0;j<3;j++)if(i!==j)close(dot(normal,unit(cell[j])),0,key+' normal perpendicular to '+j);
                const side=dot(normal,unit(cell[i]));
                assert.ok(side>0,'normal points toward the positive half-space');
                if(key==='oblique')assert.ok(side<.99999,'a plane normal is not the direct lattice vector');
            }
            if(key==='oblique')for(const [i,id] of ['X','Y','Z'].entries()){
                const view=await orient(id);
                close(view.orientation[2][i],1,'Cartesian '+id+' must not follow a tilted cell');
            }
            await open();
            const front=cell?'2':'Z',up=cell?'-a':'-X';
            await set('从哪边看',front,scope);
            const upField=field('画面向上',scope);
            assert.equal(await cdp.eval('Array.from('+upField+'.options).find(n=>n.value==="'+front+'").disabled'),true);
            const initial=await camera();
            await set('画面向上',up,scope);
            assert.deepEqual(await camera(),initial,key+' up preview does not apply');
            await set('画面旋转 (°)',37,scope);
            const preview=await cdp.eval('document.querySelector(".swb-orientation-preview [aria-live=polite]")?.textContent');
            assert.ok(preview,key+' custom orientation preview is visible');
            await click('[data-cancel-view]');
            assert.deepEqual(await camera(),initial,key+' cancel keeps applied camera');
            assert.equal(await cdp.eval(selector+'.value'),'','cancel resets side');
            await set('从哪边看',front,scope);
            await set('画面向上',up,scope);
            const rolled=await applied(),[x,y,z]=rolled.orientation;
            close(dot(z,unit(axes[2])),1,key+' selected viewing side');
            close(dot(x,axes[0]),0,key+' requested axis is vertical on screen');
            assert.ok(dot(y,axes[0])<0);
            await click('[data-flip-up]');
            const flipped=await applied();
            close(dot(flipped.orientation[1],y),-1,key+' up reversed');
            close(dot(flipped.orientation[2],z),1,key+' roll preserves view side');
            await button('撤销');assert.deepEqual(await camera(),rolled,key+' undo roll');
            await button('重做');assert.deepEqual(await camera(),flipped,key+' redo roll');
            if(cell){
                for(const [mode,values,expected] of [
                    ['uvw',[1,1,0],unit(axes[0].map((x,k)=>x+axes[1][k]))],
                    ['hkl',[1,0,0],unit([axes[1][1]*axes[2][2]-axes[1][2]*axes[2][1],axes[1][2]*axes[2][0]-axes[1][0]*axes[2][2],axes[1][0]*axes[2][1]-axes[1][1]*axes[2][0]])],
                    ['xyz',[1,2,3],unit([1,2,3])]
                ]){
                    const before=await camera();
                    await set('从哪边看',mode,scope);
                    const labels=mode==='uvw'?['u','v','w']:mode==='hkl'?['h','k','l']:['X','Y','Z'];
                    for(const [i,value] of values.entries())await set('◉ '+labels[i],value,scope);
                    const after=await applied();
                    assert.ok(dot(after.orientation[2],expected)>1-1e-9,key+' custom '+mode+' direction');
                    await button('撤销');assert.deepEqual(await camera(),before,key+' custom '+mode+' undo');
                    await button('重做');
                }
                await set('从哪边看','Z',scope);await set('画面向上','Z',scope);
                assert.equal(await cdp.eval('document.querySelector("[data-apply-view]").disabled'),true,key+' parallel side/up rejected');
                await click('[data-cancel-view]');
            }
            await open();
            const beforeClose=await camera();
            await set('从哪边看',front,scope);
            await click('.swb-view-toggle');
            await open();
            assert.equal(await cdp.eval(selector+'.value'),'','close resets draft side');
            assert.deepEqual(await camera(),beforeClose,key+' close preserves applied view');
            assert.equal(await cdp.eval('JSON.stringify(fixture.direction.frame)===fixture.direction.initial'),true);
        } finally {await cdp.eval('fixture.direction.close();delete fixture.direction;true');}
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS: signed lattice and Cartesian views, near-side picks, distinct plane normals, no-cell restrictions, undo/redo and immutable sources');
};
