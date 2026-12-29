'use strict';

// Keep full names for analyses, original units and user-imported data.
module.exports=async function legendLive({exec,assert,lang,wait,no,field,press}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(k,p='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')?.[p],k,p);
    const toggle=k=>exec(k=>document.querySelector('.rs-studio [data-rs="'+k+'"]').click(),k);
    const warning=async active=>wait('legend warning '+active,'!!document.querySelector(".rs-studio [data-rs=legend-warning]")==='+active);
    for(const language of ['zh-CN','en']){
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.legendSaved=undefined;
            showNumericTable(document,'samples.csv',{text:'Time,A,B\n1,2,0.2\n2,5,0.1\n3,3,0.2'},async({blob})=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                window.legendSaved=await readPlotArchive(await blob.arrayBuffer());
            });
            document.querySelectorAll('.rs-studio [data-rs=series-visible]')[1].click();
        });
        assert.equal(await read('legend-more','open'),false);
        assert.equal(await read('legend-name'),'A');
        await set('legend-title','Bath <K>');
        await set('legend-name','B');await warning(true);
        assert.equal(await read('series-name'),'A');
        assert.match(await read('legend-warning','textContent'),language==='en'?/Repeated/:/重名/);
        await tap('legend-warning');
        assert.equal(await read('legend-more','open'),true);
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'legend-name');
        await set('legend-name','500');await warning(false);
        await set('series-name','original');
        assert.equal(await read('legend-name'),'500');
        await set('legend-name','');
        await tap('plot-undo');assert.equal(await read('legend-name'),'500');
        await tap('plot-redo');assert.equal(await read('legend-name'),'original');
        await set('series-name','A');assert.equal(await read('legend-name'),'A');
        await set('legend-name','500');
        await set('legend-title','长'.repeat(160));await warning(true);
        await tap('legend-warning');assert.equal(await exec(()=>document.activeElement.dataset.rs),'legend-title');
        await set('legend-title','Bath <K>');await warning(false);
        await toggle('legend-down');assert.equal(await read('legend-name'),'B');
        await set('format','zip');await tap('save-figure');
        await wait('legend package','!!window.legendSaved');
        assert.deepEqual(await exec(()=>{const {model}=window.legendSaved;
            return [model.legendTitle,model.curves.map(c=>[c.label,c.legendLabel||'',c.y[1]])];
        }),['Bath <K>',[['A','500',5],['B','',.1]]]);
        await tap('close');await no(root);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=window.legendSaved;
            showFigureStudio(document,model,undefined,document.body,settings);
            delete window.legendSaved;
        });
        await wait('legend package reopened','document.querySelector(".rs-studio img")?.naturalWidth>0');
        assert.equal(await read('legend-title'),'Bath <K>');
        assert.equal(await read('series-name'),'A');
        const svg=await exec(()=>window.plotPreviewBlobs.get(document.querySelector('.rs-studio img').src).text());
        assert.ok(svg.includes('Bath &lt;K&gt;')&&svg.indexOf('>B<')<svg.indexOf('>500<'));
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS independent legend aliases, title, rename, undo, conflict links, sorting and ZIP restoration');
};
