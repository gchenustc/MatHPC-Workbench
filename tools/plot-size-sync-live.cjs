'use strict';

// A mix of lines, unweighted and weighted scatter, and hidden series.
// Exercise the same action in both languages, including a real package reload.
module.exports=async function sizeSyncLive({exec,assert,click,wait,press,field,lang,no}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(k,p)=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[p],k,p);
    const values=k=>exec(k=>[...document.querySelectorAll('.rs-studio [data-rs="'+k+'"]')].map(n=>n.value),k);
    const expand=async()=>{
        if(!await read('sync-sizes','open'))await click(root+' [data-rs=sync-sizes] summary');
    };
    const preview=async()=>{
        await wait('style preview loaded','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        return exec(async()=>{
            const img=document.querySelector('.rs-studio img');
            await img.decode();return window.plotPreviewBlobs.get(img.src).text();
        });
    };
    for(const code of ['zh-CN','en']){
        await lang(code);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const curves=[
                {label:'A',strokeWidth:3.25,markers:true,pointSize:9},
                {label:'B',strokeWidth:1.5,markers:true,pointSize:4,pointShape:'diamond',color:'#bb0155',lineStyle:'dashed',yAxis:'right'},
                {label:'C',strokeWidth:2,pointSize:3,markers:false},
                {label:'D',lineStyle:'none',pointSize:6,strokeWidth:1},
                {label:'E',pointsOnly:true,radii:[3,2,4]},
                {label:'F',markers:true,visible:false,strokeWidth:4,pointSize:7}
            ].map((c,i)=>({...c,x:[0,1,2],y:[1+i,2+i,1+i]}));
            window.sizeFixture={curves,initial:JSON.stringify(curves)};
            showFigureStudio(document,{title:'Six series',curves},data=>{window.sizeFixture.saved=data;return {path:'test.zip'};});
        });
        const original=await preview();
        await expand();
        assert.match(await read('sync-width','textContent'),/2/);
        assert.match(await read('sync-size','textContent'),/2/);
        assert.equal(await exec(()=>{const n=document.querySelector('.rs-studio [data-rs=sync-sizes]');return n.offsetWidth>0&&n.scrollWidth<=n.clientWidth+1;}),true);
        const colors=await values('series-color');
        await tap('sync-width');
        assert.match(await read('status','textContent'),code==='en'?/Line width.*2 series/:/2 条曲线的线宽/);
        // Independent weighted scatter has neither a width nor a size input.
        assert.deepEqual(await values('series-width'),['3.25','3.25','3.25','1','4']);
        assert.equal(await read('sync-width','disabled'),true);
        const widths=await preview();assert.notEqual(widths,original);
        await tap('plot-undo');assert.equal(await preview(),original);
        await tap('plot-redo');assert.equal(await preview(),widths);
        await expand();await tap('sync-size');
        assert.deepEqual(await values('series-size'),['9','9','3','9','7']);
        assert.deepEqual(await values('series-color'),colors);
        const both=await preview();assert.notEqual(both,widths);
        await tap('plot-undo');assert.equal(await preview(),widths);
        await tap('plot-redo');assert.equal(await preview(),both);
        await set('format','zip');await tap('save-figure');
        await wait('size archive','window.sizeFixture.saved?.format==="zip"');
        await tap('close');await no(root);
        const state=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {curves,initial,saved}=window.sizeFixture;
            delete window.sizeFixture;
            const {model,settings}=await readPlotArchive(await saved.blob.arrayBuffer());
            showFigureStudio(document,model,()=>{},document.body,settings);
            const b=model.curves[1];
            return {unchanged:JSON.stringify(curves)===initial,count:model.curves.length,
                b:[b.yAxis,b.color,b.lineStyle,b.pointShape,b.strokeWidth,b.pointSize],weights:Array.from(model.curves[4].radii)};
        });
        assert.deepEqual(state,{unchanged:true,count:5,b:['right','#bb0155','dashed','diamond',3.25,9],weights:[3,2,4]});
        assert.equal(await preview(),both);
        await set('series-width',25);
        assert.equal(await read('sync-width','disabled'),true);
        await set('series-width',4);await expand();
        assert.equal(await read('sync-width','disabled'),false);
        await exec(()=>document.querySelector('.rs-studio [data-rs=series-visible]').click());
        assert.equal(await read('sync-sizes','hidden'),true);
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS batch sizes for visible lines and markers, undo, redo, weighted scatter, right Y, ZIP and bilingual controls');
};
