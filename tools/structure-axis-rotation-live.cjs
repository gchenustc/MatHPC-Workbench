'use strict';

// RDT_STRUCTURE_AXIS_ROTATION_ONLY=1. Use the workbench controls, saved
// camera and exported atom positions. No renderer or math helper imports.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,field})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const cell=[[12,2,1],[-3,12,2],[2,1,12]],origin=[9,-8,3];
    const pivot=origin.map((o,i)=>o+cell.reduce((s,row)=>s+row[i]/2,0));
    const basis=[[1,0,0],[0,1,0],[0,0,1]];
    const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
    const apply=(m,v)=>m.map(row=>dot(row,v));
    function turn(vector,axis,angle){
        const [x,y,z]=vector,n=axis.map(x=>x/Math.hypot(...axis)),[a,b,c]=n;
        const cross=[b*z-c*y,c*x-a*z,a*y-b*x];
        const cos=Math.cos(angle*Math.PI/180),sin=Math.sin(angle*Math.PI/180);
        return vector.map((v,i)=>v*cos+cross[i]*sin+n[i]*dot(n,vector)*(1-cos));
    }
    function close(actual,expected,reason,tolerance=1e-10){
        assert.equal(actual.length,expected.length);
        actual.forEach((x,i)=>assert.ok(Math.abs(x-expected[i])<tolerance,
            reason+': '+JSON.stringify(actual)+' vs '+JSON.stringify(expected)));
    }
    const scope='.swb-view-menu',axisField=field('旋转轴',scope),angleField=field('自定义角度 (°)',scope);
    const ready=()=>call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const axes=()=>cdp.eval('Array.from('+axisField+'.options,n=>[n.value,n.disabled])');
    const openControls=async()=>{
        if(!await cdp.eval('!!document.querySelector(".swb-view-menu.is-open")'))await click('.swb-view-toggle');
    };
    async function mount(periodic){
        await call(async(periodic,origin,cell,pivot,basis)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frame={units:'angstrom',...(periodic?{origin,cell,pbc:[true,true,true]}:{}),
                atoms:[[0,0,0],...basis].map((v,i)=>({id:21+i,element:'C',position:v.map((x,j)=>pivot[j]+2*x)}))};
            const sessionKey=periodic?'rotation-lattice':'rotation-molecule';
            const data=fixture.rotation={frame,initial:JSON.stringify(frame),sessionKey};
            data.close=mountWorkbench(host,{path:periodic?'tilted.vasp':'molecule.xyz',sessionKey,
                source:{format:periodic?'poscar':'xyz',count:1,getFrame:async()=>frame},onClose(){},
                async onExportImage({blob}){
                    const xml=new DOMParser().parseFromString(await blob.text(),'image/svg+xml');
                    data.points=Array.from(xml.querySelectorAll('circle[data-atom]'),p=>[
                        +p.getAttribute('data-atom'),+p.getAttribute('cx'),+p.getAttribute('cy')]).sort((a,b)=>a[0]-b[0]);
                    return {path:'memory.svg'};
                }});
        },periodic,origin,cell,pivot,basis);
        await wait('rotation fixture frame','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        await ready();
    }
    const cleanup=()=>cdp.eval('fixture.rotation.close();delete fixture.rotation;true');
    const unchanged=()=>cdp.eval('JSON.stringify(fixture.rotation.frame)===fixture.rotation.initial');
    async function camera(){
        await button('保存会话');
        return call(()=>JSON.parse(localStorage.getItem('rdt.structure.session.v1:'+fixture.rotation.sessionKey)).camera);
    }
    async function rotate(key,degrees,viaEnter=false){
        await openControls();
        await set('旋转轴',key,scope);await set('自定义角度 (°)',degrees,scope);
        assert.equal(await cdp.eval(axisField+'.value'),key);
        if(viaEnter)await cdp.eval(angleField+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))');
        else await button('旋转视图');
    }
    async function verify(key,axis,degrees,screen=false){
        const before=await camera();
        await rotate(key,degrees,key==='b');
        const after=await camera();
        const {orientation:previous,...oldCamera}=before,{orientation:actual,...newCamera}=after;
        assert.deepEqual(newCamera,oldCamera,'pivot, extent, zoom and pan on '+key);
        for(const v of basis){
            const expected=screen?turn(apply(previous,v),axis,degrees):apply(previous,turn(v,axis,degrees));
            close(apply(actual,v),expected,'right-handed '+key+' '+degrees);
        }
        close(apply(actual,screen?apply(previous.map((_,i)=>previous.map(row=>row[i])),axis):axis),
            screen?axis:apply(previous,axis),'fixed axis '+key);
        assert.equal(await unchanged(),true);
        await button('撤销');assert.deepEqual(await camera(),before,'undo '+key);
        if(key==='X'){
            await rotate('X',360);
            assert.deepEqual(await camera(),before,'a full turn leaves redo intact');
        }
        await button('重做');assert.deepEqual(await camera(),after,'redo '+key);
    }

    await mount(true);
    try {
        const options=Object.fromEntries(await axes());
        for(const key of ['X','Y','Z','a','b','c','0','1','2'])assert.equal(options[key],false,key+' available');
        assert.equal(await cdp.eval(axisField+'.value'),'X');
        // Start away from a preset orientation, with a nonzero pan and zoom.
        await button('＋');
        await call(()=>{
            const canvas=document.querySelector('.swb-canvas');canvas.focus();
            for(const [key,shiftKey] of [['ArrowLeft',false],['ArrowUp',false],['ArrowRight',true],['ArrowDown',true]])
                canvas.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}));
        });
        const start=await camera();
        close(start.center,pivot,'off-origin cell center');
        assert.ok(start.panX!==0&&start.panY!==0&&start.zoom!==1);
        assert.ok(start.orientation.flat().every(n=>Math.abs(n)>1e-5),'oblique start, not a principal view');

        // Direct visual oracle: +90° about world Z carries +X onto the old
        // +Y position. The atom at the pivot must not shift on screen.
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=image]');
        await set('图片格式','svg');
        const capture=async()=>{
            await ready();await cdp.eval('fixture.rotation.points=null');
            await button('保存图片');await wait('four SVG atom centers','fixture.rotation.points?.length===4');
            return cdp.eval('fixture.rotation.points.map(p=>p.slice(1))');
        };
        const original=await capture();await verify('Z',basis[2],90);
        const turned=await capture();
        close(turned[0],original[0],'fixed projected pivot',.001);
        close(turned[1],original[2],'+X rotates to +Y',.001);
        await verify('X',basis[0],-37.5);await verify('Y',basis[1],43);
        await set('投影','orthographic',scope);
        for(const [i,key] of ['a','b','c'].entries())await verify(key,cell[i],[27,-62.5,405][i]);
        for(const [i,axis] of basis.entries())await verify(String(i),axis,[31,-22,90][i],true);
        assert.equal(await unchanged(),true);
    } finally {await cleanup();}

    await mount(false);
    try {
        const options=Object.fromEntries(await axes());
        for(const key of ['a','b','c'])assert.equal(options[key],true,'no invented lattice axis '+key);
        for(const key of ['X','Y','Z','0','1','2'])assert.equal(options[key],false);
        await verify('Y',basis[1],-90);
        assert.deepEqual(cdp.errors,[]);
    } finally {await cleanup();}
    console.log('PASS: oblique world, lattice and screen rotations; handedness, SVG pivot, camera undo/redo, no-cell restrictions and original coordinates');
};
