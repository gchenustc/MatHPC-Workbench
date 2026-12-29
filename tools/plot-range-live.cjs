'use strict';

module.exports=async function rangeLive({assert,lang,exec,wait,no,press,cdp}){
    const main='.rs-studio',sub='.rs-interval';
    const tap=k=>press(k,main);
    const close=async()=>{await press('close',sub);await no(sub);};
    const get=(k,prop='value')=>exec((k,prop)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[prop],k,prop);
    const escape=async()=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    };
    const edit=async(o,invalid=false)=>{
        const src=await exec(o=>{
            const old=document.querySelector('.rs-studio img').src;
            for(const [k,v] of Object.entries(o)){
                const n=document.querySelector('.rs-studio [data-rs="'+k+'"]');
                if(n.type==='checkbox')n.checked=v;else n.value=v;
                for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));
            }
            return old;
        },o);
        const image='document.querySelector(".rs-studio img")';
        await wait('range refresh',invalid?image+'.hidden':image+'.naturalWidth&&'+image+'.src!=='+JSON.stringify(src));
    };
    async function arm(key='plot-range'){
        await tap(key);
        await wait('selection enabled','!document.querySelector(".rs-range-layer").hidden');
        // Derive pixels independently from the rendered SVG and real image,
        // never from the inverse transform under test.
        const {x,y,w}=await exec(async()=>{
            const img=document.querySelector('.rs-studio img');
            await img.decode();
            const svg=new DOMParser().parseFromString(await window.plotPreviewBlobs.get(img.src).text(),'image/svg+xml');
            const rect=img.getBoundingClientRect(),v=svg.documentElement.viewBox.baseVal;
            const frame=svg.querySelector('clipPath rect');
            const scale=Math.min(rect.width/v.width,rect.height/v.height);
            return {x:rect.left+(rect.width-scale*v.width)/2+scale*frame.x.baseVal.value,
                y:rect.top+(rect.height-scale*v.height)/2+scale*(frame.y.baseVal.value+frame.height.baseVal.value/2),
                w:scale*frame.width.baseVal.value};
        });
        return (type,t,alt=false)=>cdp.send('Input.dispatchMouseEvent',{type,x:x+w*t,y,button:'left',
            buttons:type==='mouseReleased'?0:1,modifiers:alt?1:0,clickCount:1});
    }
    const count=()=>exec(()=>document.querySelectorAll('.rs-studio [data-rs=reference]').length);
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            showNumericTable(document,'range.csv',{text:'x,y\n1,4\n10,8\n100,7\n1000,6\n'},p=>{window.rangeSaved=p;});
        });
        await edit({xScale:'log10',xReverse:true,xmin:1,xmax:1000});
        let mouse=await arm();
        assert.match(await get('range-hint','textContent'),en?/Drag across X/:/横向拖选/);
        await mouse('mousePressed',-.02);await mouse('mouseReleased',.5);
        assert.equal(await count(),0);
        await mouse('mousePressed',.25);await mouse('mouseReleased',.251);
        assert.equal(await count(),0);
        await mouse('mousePressed',.3);await mouse('mouseMoved',.7);
        assert.equal(await get('range-values','hidden'),false);
        await escape();await mouse('mouseReleased',.7);
        assert.equal(await count(),0);assert.equal(await get('range-layer','hidden'),true);
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'plot-range');
        mouse=await arm();
        await mouse('mousePressed',2/3);await mouse('mouseMoved',1/3);await mouse('mouseReleased',1/3);
        await wait('drag selection statistics','document.querySelector(".rs-interval[open] img")?.naturalWidth>0');
        assert.equal(await get('interval-n','textContent'),'2');
        assert.equal(await get('reference-lo'),'10');assert.equal(await get('reference-hi'),'100');
        await close();
        await edit({'reference-label':'Window A','reference-color':'#896710','reference-opacity':32});
        mouse=await arm('band-reselect');
        await mouse('mousePressed',1/3);await mouse('mouseMoved',.9);await escape();await mouse('mouseReleased',.9);
        assert.equal(await get('reference-hi'),'100');assert.equal(await get('reference-lo'),'10');
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'band-reselect');
        mouse=await arm('band-reselect');
        await mouse('mousePressed',1/3);await mouse('mouseMoved',1.12);await mouse('mouseReleased',1.12);
        await wait('reselected range','!!document.querySelector(".rs-interval[open]")');
        assert.equal(await get('interval-n','textContent'),'3');await close();assert.equal(await count(),1);
        assert.equal(await get('reference-lo'),'1');assert.equal(await get('reference-hi'),'100');
        await exec(()=>{
            const format=document.querySelector('.rs-studio [data-rs=format]');
            format.value='zip';format.dispatchEvent(new Event('change'));
        });
        await tap('save-figure');await wait('saved range ZIP','window.rangeSaved?.format==="zip"');
        const saved=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {model}=await readPlotArchive(await window.rangeSaved.blob.arrayBuffer());
            delete window.rangeSaved;
            return model.references;
        });
        assert.deepEqual(saved,[{kind:'band',axis:'x',lo:1,hi:100,label:'Window A',color:'#896710',opacity:32}]);
        // Release just inside the measured 100, within one pixel. Alt keeps
        // the fractional pointer bounds instead of selecting the nearby point.
        mouse=await arm('band-reselect');
        await mouse('mousePressed',1/3+.00065,true);await mouse('mouseReleased',.8,true);
        await wait('unsnapped range','!!document.querySelector(".rs-interval[open]")');
        assert.equal(await get('interval-n','textContent'),'1');
        await close();
        const upper=await get('reference-hi','valueAsNumber');
        assert.ok(upper<100&&upper>99,upper);
        mouse=await arm('band-reselect');
        await mouse('mousePressed',.3);await mouse('mouseMoved',.6);
        await exec(()=>window.dispatchEvent(new Event('blur')));
        await mouse('mouseReleased',.6);
        assert.equal(await get('range-layer','hidden'),true);
        assert.equal(await get('reference-hi','valueAsNumber'),upper);
        await edit({'reference-axis':'y'});assert.equal(await get('band-reselect','hidden'),true);
        await edit({'reference-axis':'x'});await edit({'reference-lo':101},true);
        assert.equal(await get('plot-range','disabled'),true);
        await edit({'reference-lo':1});assert.equal(await get('plot-range','disabled'),false);
        await exec(()=>{for(let i=1;i<16;i++)document.querySelector('[data-rs=reference-add]').click();});
        assert.equal(await count(),16);assert.equal(await get('plot-range','disabled'),true);
        await exec(()=>{document.querySelector('[data-rs=reference]').open=true;});
        mouse=await arm('band-reselect');
        await mouse('mousePressed',.2);await mouse('mouseReleased',.8);
        await wait('reselect despite limit','!!document.querySelector(".rs-interval[open]")');
        await close();assert.equal(await count(),16);assert.equal(await get('plot-range','disabled'),true);
        await tap('close');await no(main);
    }
    console.log('PASS X range drag, cancel, reversed log bounds, sample snapping, reselect, limit, label/color and ZIP');
    await require('./plot-zoom-live.cjs')({assert,lang,exec,wait,no,press,tap,get,escape,edit,arm,count});
};
