'use strict';

module.exports=async function columnIdentity({exec,assert,lang,wait,no,field,press}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const all=(key,attr='value')=>exec((key,attr)=>Array.from(
        document.querySelectorAll('.rs-studio [data-rs="'+key+'"]'),node=>node[attr]),key,attr);
    const visible=()=>all('series-visible','checked');
    const toggle=i=>exec(i=>document.querySelectorAll('.rs-studio [data-rs=series-visible]')[i].click(),i);
    const axis=i=>set('table-axis',String(i));
    for(const language of ['zh-CN','en']){
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.columnSaved=undefined;
            showNumericTable(document,'identity.csv',{text:'Time,A,B,C\n1,10,20,30\n2,11,21,31\n3,12,22,32'},async({blob})=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                window.columnSaved=await readPlotArchive(await blob.arrayBuffer());
            });
        });
        await set('series-name','Measured A');await set('legend-name','A*');await set('series-color','#117733');
        await set('yLabel','Signal (V)');
        await axis(1);assert.deepEqual(await all('yLabel'),['Time']);
        await set('table-connect','rows');await set('ymin','0');await set('ymax','3');
        await axis(2);assert.deepEqual(await visible(),[true,false,false]);
        assert.deepEqual(await all('ymax'),['']);assert.deepEqual(await all('yLabel'),['Signal (V)']);
        await axis(0);assert.deepEqual(await visible(),[true,false,false]);
        await toggle(1);await toggle(2);
        await axis(1);assert.deepEqual(await visible(),[false,true,true]);
        await tap('plot-undo');assert.deepEqual(await visible(),[true,true,true]);
        await tap('plot-redo');assert.deepEqual(await visible(),[false,true,true]);
        await axis(0);assert.deepEqual(await visible(),[true,true,true]);
        assert.deepEqual(await all('legend-name'),['A*','B','C']);
        await toggle(1);await axis(1);await axis(0);
        assert.deepEqual(await visible(),[true,false,true]);
        await set('format','zip');await tap('save-figure');
        await wait('selected series in archive','!!window.columnSaved');
        assert.deepEqual(await exec(()=>window.columnSaved.model.curves.map(c=>[
            c.label,c.legendLabel||'',c.x[1],c.y[1]])),[['Measured A','A*',2,11],['C','',2,31]]);
        assert.equal(await exec(()=>window.columnSaved.model.curves[0].color),'#117733');
        await axis(1);await toggle(1);await axis(0);
        assert.deepEqual(await visible(),[false,true,true]);
        await tap('reset-plot');await axis(1);await axis(2);await axis(0);
        assert.deepEqual(await visible(),[true,false,false]);
        assert.deepEqual(await all('legend-name'),['A']);
        await exec(()=>{delete window.columnSaved;});
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS X cycling, temporary Y, manual choices, axis titles, limits, undo, redo and selected ZIP samples');
};
