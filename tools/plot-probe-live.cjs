'use strict';

// Locate markers from the rendered SVG. The reader must agree even when
// the right and bottom axes run backwards on logarithmic scales.
module.exports=async function probeLive({assert,exec,lang,wait,press,field,no,cdp}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const get=(k,prop='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[p],k,prop);
    const key=async(key,code)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
    };
    const click=async({x,y})=>{
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',
            {type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
    };
    const ready=()=>wait('read point ready','document.querySelector(".rs-studio img")?.naturalWidth&&!document.querySelector(".rs-studio [data-rs=plot-probe]").disabled');
    for(const language of ['zh-CN','en']){
        await lang(language);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const x=[1,10,100,1000],curves=[
                {label:'E',x,y:[2,NaN,6,7],markers:true,xUnit:'ps',unit:'eV'},
                {label:'T',x,y:[300,400,500,800],yAxis:'right',markers:true,xUnit:'ps',unit:'K'}
            ];
            window.probeSaved=[];
            showFigureStudio(document,{kind:'data',title:'Read point',curves},r=>window.probeSaved.push(r),
                document.body,{xReverse:true,xScale:'log10',rReverse:true,rScale:'log10',legend:'none'});
        });
        await ready();await tap('plot-probe');
        const marks=await exec(async()=>{
            const img=document.querySelector('.rs-studio img');
            await img.decode();
            window.probeSvg=await window.plotPreviewBlobs.get(img.src).text();
            const plot=new DOMParser().parseFromString(window.probeSvg,'image/svg+xml');
            const v=plot.documentElement.viewBox.baseVal,b=img.getBoundingClientRect();
            const scale=Math.min(b.width/v.width,b.height/v.height);
            return Array.from(plot.querySelectorAll('[clip-path] circle'),node=>({
                x:b.left+(b.width-v.width*scale)/2+scale*node.cx.baseVal.value,
                y:b.top+(b.height-v.height*scale)/2+scale*node.cy.baseVal.value
            }));
        });
        assert.equal(marks.length,7);
        assert(marks[3].x>marks[4].x&&marks[3].y<marks[4].y);
        await click(marks[4]);
        assert.equal(await get('probe-row'),'2');
        assert.equal(await get('probe-x','textContent'),'X = 10 ps');
        assert.equal(await get('probe-y','textContent'),language==='en'?'Right Y = 400 K':'右 Y = 400 K');
        const offset=await exec(({x,y})=>{
            const b=document.querySelector('[data-rs=probe-point]').getBoundingClientRect();
            return Math.hypot(b.left+b.width/2-x,b.top+b.height/2-y);
        },marks[4]);
        assert(offset<1,'the guide must land on the rendered data marker');
        // A and B refer to raw values, not the screen slope on the reversed log axes.
        await key('a',65);assert(await get('probe-series','disabled'));
        assert.equal(await get('probe-series'),'1');
        assert.equal(await get('probe-anchor','hidden'),false);
        assert.equal(await get('delta-copy','disabled'),true);
        await key('ArrowRight',39);assert.equal(await get('probe-row'),'3');
        assert.equal(await get('probe-dx','textContent'),'ΔX = 90 ps');
        assert.equal(await get('probe-dy','textContent'),'ΔY = 100 K');
        assert.match(await get('probe-slope','textContent'),/= 1\.1111111 K \/ ps/);
        assert.equal(await get('probe-b','hidden'),false);
        await key('Home',36);
        assert.equal(await get('probe-dx','textContent'),'ΔX = -9 ps');
        assert.equal(await get('probe-dy','textContent'),'ΔY = -100 K');
        await key('ArrowRight',39);await key('ArrowRight',39);
        await key('a',65);
        assert.equal(await get('probe-series','disabled'),false);
        assert.equal(await get('probe-series'),'');
        assert(await get('probe-difference','hidden'));
        await set('probe-series','0');assert.equal(await get('probe-row'),'3');
        assert.match(await get('probe-y','textContent'),/6 eV/);
        await tap('probe-prev');assert.equal(await get('probe-row'),'1');
        await set('probe-row',2);
        assert(await get('probe-copy','disabled'));
        assert(await exec(()=>document.querySelector('.rs-probe-guide').hidden));
        await set('probe-row',3);assert.equal(await get('probe-copy','disabled'),false);
        // A local stub keeps both branches away from the user's clipboard.
        await exec(()=>{
            window.probeOriginal=Object.getOwnPropertyDescriptor(navigator,'clipboard');
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(v){window.probeCopy=v;}}});
        });
        try{
            await tap('probe-copy');assert.equal(await exec(()=>window.probeCopy),'100\t6');
            await tap('probe-pin');await key('Home',36);
            assert.match(await get('probe-slope','textContent'),language==='en'?/Missing data/:/有缺测/);
            await tap('delta-copy');assert.equal(await exec(()=>window.probeCopy),'-99\t-4\t');
            await set('probe-row',2);
            assert(await get('delta-copy','disabled'));assert(await get('probe-b','hidden'));
            assert.equal(await get('probe-anchor','hidden'),false);
            await set('probe-row',4);
            await tap('delta-copy');assert.equal(await exec(()=>window.probeCopy),'900\t1\t'+1/900);
            await exec(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied');};});
            await tap('delta-copy');assert.equal(await get('delta-manual'),'900\t1\t'+1/900);
            await tap('probe-pin');await set('probe-row',3);
            await tap('probe-copy');assert.equal(await get('probe-manual'),'100\t6');
            assert.equal(await exec(()=>document.activeElement.dataset.rs),'probe-manual');
        }finally{
            await exec(()=>{
                if(window.probeOriginal)Object.defineProperty(navigator,'clipboard',window.probeOriginal);
                else delete navigator.clipboard;
            });
        }
        await click(marks[4]); // A point on the unselected series must not leak through.
        assert.equal(await get('probe-row'),'');assert(await get('probe-copy','disabled'));
        await key('End',35);assert.equal(await get('probe-row'),'4');
        await key('ArrowLeft',37);assert.equal(await get('probe-row'),'3');
        await key('Home',36);assert.equal(await get('probe-row'),'1');
        await key('Escape',27);assert(await get('probe-bar','hidden'));
        await tap('plot-range');await tap('plot-probe');
        assert(await exec(()=>document.querySelector('.rs-range-layer').hidden&&!document.querySelector('.rs-probe-layer').hidden));
        await tap('plot-range');
        assert(await exec(()=>!document.querySelector('.rs-range-layer').hidden&&document.querySelector('.rs-probe-layer').hidden));
        await tap('plot-probe');await key('Home',36);
        assert.equal(await get('probe-row'),'1');
        await tap('probe-pin');await key('End',35);
        assert.equal(await get('probe-difference','hidden'),false);
        await tap('save-figure');await wait('saved SVG','window.probeSaved.length===1');
        assert(await exec(()=>window.probeSaved[0].format==='svg'&&window.probeSaved[0].text===window.probeSvg));
        assert(await get('probe-difference','hidden'));assert(await get('probe-anchor','hidden'));
        await ready();await tap('plot-probe');await key('End',35);await tap('probe-pin');await set('xmin',0);
        await wait('invalid log stops probe','document.querySelector(".rs-studio img").hidden');
        assert(await get('probe-bar','hidden'));assert(await get('plot-probe','disabled'));
        assert(await get('probe-difference','hidden'));assert(await get('probe-anchor','hidden'));
        await tap('close');await no(root);
    }
    await exec(()=>{for(const k of ['probeSaved','probeOriginal','probeCopy','probeSvg'])delete window[k];});
    await lang('zh-CN');
    console.log('PASS measured cursor, pin, deltas, reversed log Y, gaps, clipboard fallback and clean SVG in both languages');
};
