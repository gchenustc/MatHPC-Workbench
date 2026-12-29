'use strict';

// Uses synthetic numbers and captures only the in-memory ZIP returned by the editor.
module.exports=async function historyLive({exec,assert,lang,cdp,wait,no,field,press}){
    const root='.rs-studio';
    const tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(k,p='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')?.[p],k,p);
    const toggle=k=>exec(k=>document.querySelector('.rs-studio [data-rs="'+k+'"]').click(),k);
    const undo=()=>tap('plot-undo'),redo=()=>tap('plot-redo');
    const svg=async()=>{
        await wait('history preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden');
        return exec(()=>window.plotPreviewBlobs.get(document.querySelector('.rs-studio img').src).text());
    };
    const key=async(key,code,modifiers=2)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:code,modifiers});
    };
    const fresh=async()=>{
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.historyArchive=undefined;
            showNumericTable(document,'trial.csv',{text:'Time,A,B\n1,2,0.2\n2,5,0.1\n3,3,0.2'},async({blob})=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                window.historyArchive=await readPlotArchive(await blob.arrayBuffer());
            });
        });
        await svg();
        assert.equal(await read('plot-undo','disabled'),true);
        assert.equal(await read('plot-redo','disabled'),true);
    };
    for(const language of ['zh-CN','en']){
        await lang(language);await fresh();
        const original=await svg();
        assert.equal(await read('plot-undo','textContent'),language==='en'?'Undo':'撤销');
        assert.equal(await read('plot-redo','textContent'),language==='en'?'Redo':'重做');
        await set('title','T');await set('title','Test');
        await undo();assert.equal(await read('title'),'trial.csv');
        await redo();assert.equal(await read('title'),'Test');
        await exec(()=>document.querySelector('.rs-studio img').focus());
        await key('z',90);assert.equal(await read('title'),'trial.csv');
        await key('y',89);assert.equal(await read('title'),'Test');
        await key('z',90);await key('Z',90,10);assert.equal(await read('title'),'Test');
        await exec(()=>{
            document.querySelector('.rs-studio [data-rs=captions]').open=true;
            document.querySelector('.rs-studio [data-rs=title]').focus();
        });
        await cdp.send('Input.insertText',{text:'123'});await key('z',90);
        assert.equal(await read('title'),'Test');
        await set('xstep',.5);await set('xScale','log10');await set('xstep',1);
        await toggle('band-add');await set('reference-lo','1.2');await set('reference-hi','2.6');
        await set('reference-label','selected');await set('reference-show',false);
        await set('error-target','0');await set('error-low','1');await toggle('error-apply');
        assert.equal(await read('error-clear','disabled'),false);
        await set('units',true);await toggle('paste-overlay');
        await wait('paste focused','document.activeElement?.dataset.rs==="paste-text"');
        await cdp.send('Input.insertText',{text:'Time,C\n1,1\n2,2\n3,1'});
        await press('paste-apply','.rs-plot-paste');await no('.rs-plot-paste');
        await exec(()=>[...document.querySelectorAll('.rs-studio [data-rs=series-axis]')].at(-1).click());
        await set('rLabel','Right');
        const prior=await read('preview','src');
        await set('rReverse',true);
        await wait('new preview','document.querySelector(".rs-studio img").src!== '+JSON.stringify(prior));
        const before=await svg();
        assert.match(before,/>Right<\/text>/);
        await toggle('remove-series');assert.equal(await read('remove-series','disabled'),undefined);
        await undo();assert.equal(await svg(),before);
        assert.equal(await read('rLabel'),'Right');assert.equal(await read('rReverse','checked'),true);
        assert.equal(await read('units','checked'),false);
        assert.equal(await read('import','disabled'),true);
        await redo();await undo();
        await tap('reset-plot');assert.equal(await svg(),original);
        await undo();assert.equal(await svg(),before);
        assert.equal(await read('error-low'),'1');
        assert.equal(await read('reference-label'),'selected');
        assert.equal(await read('reference-show','checked'),false);
        assert.equal(await read('reference-hi'),'2.6');
        await set('format','zip');await tap('save-figure');
        await wait('saved current plot','!!window.historyArchive');
        assert.deepEqual(await exec(()=>{const {model,settings}=window.historyArchive;
            return [model.curves.map(c=>c.label),model.curves[0].errors.y.minus[1],model.references?.length||0,settings.rReverse];
        }),[['A','C'],.1,0,true]);
        assert.equal(await read('plot-redo','disabled'),false);
        await redo();assert.equal(await svg(),original);await undo();
        await set('xScale','linear');assert.equal(await read('xstep'),'0.5');
        assert.equal(await read('plot-redo','disabled'),true);
        await toggle('reference-show');await set('reference-lo',9);
        await wait('invalid active interval','document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        await undo();await svg();assert.equal(await read('reference-lo'),'1.2');
        await toggle('reset-plot');
        await set('table-axis',1);assert.equal(await read('table-axis'),'1');
        await undo();assert.equal(await read('table-axis'),'0');
        await redo();assert.equal(await read('table-axis'),'1');
        await tap('close');await no(root);
        await fresh();await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS plot history, text editing, grouped edits, redo branch, axes, table projection, errors, overlays, bands, reset and current-only ZIP');
};
