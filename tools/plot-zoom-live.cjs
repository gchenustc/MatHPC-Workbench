'use strict';

// Use rangeLive's actual pointer events and independently read the SVG frame.
module.exports=async function zoomLive({assert,lang,exec,wait,no,press,tap,get,escape,edit,arm,count}){
    async function drag(key,start,end){
        const mouse=await arm(key);
        await mouse('mousePressed',start);await mouse('mouseMoved',end);
        await mouse('mouseReleased',end);
    }
    const interval='.rs-interval',root='.rs-studio';
    const axes=()=>exec(()=>Object.fromEntries(['xmin','xmax','xstep','ymin','ymax','ystep','rmin','rmax','rstep']
        .map(k=>[k,document.querySelector('.rs-studio [data-rs="'+k+'"]').value])));
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            showFigureStudio(document,{title:'Zoom',curves:[
                {label:'A',x:[1,10,100,1000],y:[1,4,3,6]},
                {label:'B',x:[1,10,100,1000],y:[10,50,65,100],yAxis:'right'}
            ]},()=>{},document.body,{xScale:'log10',xReverse:true,xmin:1,xmax:1000,xstep:1,
                ymin:0,ymax:8,ystep:2,rReverse:true,rmin:5,rmax:105,rstep:20});
        });
        const before=await axes(),magnified={...before,xmin:'10',xmax:'100',xstep:''};
        assert.equal(await get('zoom-x','textContent'),en?'Zoom X':'放大 X');
        const mouse=await arm('zoom-x');
        assert.match(await get('range-hint','textContent'),en?/zoom X/:/放大 X/);
        await mouse('mousePressed',.2);await mouse('mouseMoved',.6);
        await escape();await mouse('mouseReleased',.6);
        assert.deepEqual(await axes(),before);
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'zoom-x');
        await tap('plot-range');await tap('zoom-x');
        assert.match(await get('range-hint','textContent'),en?/zoom X/:/放大 X/);
        await tap('zoom-x');assert.equal(await get('range-layer','hidden'),true);
        await drag('zoom-x',2/3,1/3);
        assert.deepEqual(await axes(),magnified);
        assert.equal(await get('xReverse','checked'),true);assert.equal(await get('rReverse','checked'),true);
        assert.equal(await count(),0);assert.equal(await exec(()=>!!document.querySelector('.rs-interval')),false);
        assert.match(await get('clip-review','textContent'),/4/);
        await tap('plot-undo');assert.deepEqual(await axes(),before);
        await tap('plot-redo');assert.deepEqual(await axes(),magnified);
        await tap('zoom-fit-x');assert.deepEqual(await axes(),{...before,xmin:'',xmax:'',xstep:''});
        assert.equal(await get('zoom-fit-x','hidden'),true);
        await edit({xmin:1,xmax:1000,xstep:1});
        await drag('plot-range',1/3,2/3);
        await wait('statistics before zoom','!!document.querySelector(".rs-interval[open]")');
        await press('interval-zoom',interval);await no(interval);
        assert.deepEqual(await axes(),magnified);assert.equal(await count(),1);
        assert.equal(await get('reference-lo'),'10');assert.equal(await get('reference-hi'),'100');
        await tap('plot-undo');assert.deepEqual(await axes(),before);assert.equal(await count(),1);
        await edit({'reference-lo':2000,'reference-hi':3000});
        await tap('band-stats');await press('interval-zoom',interval);
        assert.match(await get('interval-status','textContent'),en?/outside the data/:/数据之外/);
        assert.deepEqual(await axes(),before);
        assert.equal(await get('preview','hidden'),false);
        await press('close',interval);await no(interval);
        await exec(()=>{for(let i=1;i<16;i++)document.querySelector('.rs-studio [data-rs=reference-add]').click();});
        assert.equal(await count(),16);assert.equal(await get('plot-range','disabled'),true);
        await drag('zoom-x',1/3,2/3);
        assert.equal(await count(),16);assert.deepEqual(await axes(),magnified);
        assert.equal(await get('plot-range','disabled'),true);
        await tap('close');await no(root);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            showFigureStudio(document,{curves:[{x:[0,5,10],y:[1,3,2]}]},()=>{},document.body,
                {xmin:0,xmax:10,xFormat:'fixed',xDigits:0});
        });
        const prior=await get('preview','src');
        await drag('zoom-x',.51,.55);
        assert.match(await get('status','textContent'),en?/precision/:/刻度无法区分/);
        assert.equal(await get('preview','src'),prior);
        assert.equal(await get('plot-undo','disabled'),true);
        assert.equal(await get('save-figure','disabled'),false);
        await tap('close');await no(root);
    }
    console.log('PASS X zoom and fit, drag or interval, no added band, preserved Y axes, full cap, rejected view keeps undo history');
};
