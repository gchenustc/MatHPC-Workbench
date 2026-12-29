'use strict';

module.exports=async function tickRecovery({exec,assert,lang,wait,no,field,press}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(k,prop='value')=>exec((k,prop)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')?.[prop],k,prop);
    const ready=()=>wait('tick preview ready','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    const issue=async pattern=>{
        await wait('invalid ticks block preview and both exports','!!document.querySelector(".rs-studio [data-rs=auto-ticks]:enabled") && document.querySelector(".rs-studio img").hidden && ["save-figure","save-provenance"].every(k=>document.querySelector(".rs-studio [data-rs="+k+"]").disabled)');
        assert.match(await read('auto-ticks','textContent'),pattern);
    };
    for(const language of ['zh-CN','en']){
        await lang(language);
        const en=language==='en';
        const interval=en?/Auto X interval/:/X 轴改用自动间隔/;
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.ticksSaved=undefined;
            showNumericTable(document,'steps.csv',{text:'# units: ps,K,GPa\nTime,Temperature,Pressure\n3,300,.001\n6,310,.002\n9,290,.003'},async({blob})=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                window.ticksSaved=await readPlotArchive(await blob.arrayBuffer());
            });
            document.querySelectorAll('.rs-studio [data-rs=series-visible]')[1].click();
        });
        await tap('split-axes');await ready();
        assert.equal(await exec(()=>!!document.querySelector('.rs-studio [data-rs=xTickMode]')),false);
        await set('ymin',270);await set('ymax',330);await set('ystep',10);
        await set('xmin',3);await set('xmax',9);await set('xReverse',true);
        await set('xstep',1.5);await set('xScale','log10');await set('xstep',1);
        await issue(interval);await tap('edit-ticks');
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'xstep');
        await tap('auto-ticks');await ready();
        assert.equal(await read('xstep'),'');assert.equal(await read('xmin'),'3');assert.equal(await read('xmax'),'9');
        assert.equal(await read('xScale'),'log10');assert.equal(await read('xReverse','checked'),true);
        await tap('plot-undo');await issue(interval);assert.equal(await read('xstep'),'1');
        await tap('plot-redo');await ready();assert.equal(await read('xstep'),'');
        await set('xScale','linear');assert.equal(await read('xstep'),'1.5');
        await set('rstep',.000001);await issue(en?/Auto Right Y interval/:/右 Y 轴改用自动间隔/);
        await tap('auto-ticks');await ready();assert.equal(await read('rstep'),'');
        await set('rstep',.001);await set('rFormat','fixed');await set('rDigits',0);
        await issue(en?/Auto Right Y format/:/右 Y 轴改用自动格式/);
        await tap('edit-ticks');assert.equal(await exec(()=>document.activeElement.dataset.rs),'rDigits');
        assert.equal(await read('r-axis-more','open'),true);
        await tap('auto-ticks');await ready();
        assert.equal(await read('rFormat'),'auto');assert.equal(await read('rDigits','disabled'),true);
        assert.equal(await read('rstep'),'0.001');assert.equal(await read('ystep'),'10');
        await set('ystep',0);await issue(en?/Auto Left Y interval/:/左 Y 轴改用自动间隔/);
        await exec(()=>{
            const el=k=>document.querySelector('.rs-studio [data-rs="'+k+'"]');
            const stale=el('auto-ticks');
            el('ystep').value='15';el('ystep').dispatchEvent(new Event('input',{bubbles:true}));
            stale.click();
        });
        await ready();assert.equal(await read('ystep'),'15');
        await set('format','zip');await tap('save-figure');
        await wait('tick settings saved','!!window.ticksSaved');
        assert.deepEqual(await exec(()=>{const s=window.ticksSaved.settings;
            return [s.xmin,s.xmax,s.xReverse,s.xstep,s.ymin,s.ymax,s.ystep,s.rstep,s.rFormat];
        }),[3,9,true,1.5,270,330,15,.001,'auto']);
        await exec(()=>{delete window.ticksSaved;});
        await tap('close');await no(root);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            showFigureStudio(document,{
                axisAnnotations:{xTicks:[{value:0,label:'Γ'},{value:10,label:'L'},{value:.01,label:'K'}]},
                curves:[{label:'Band',x:[0,.01,10],y:[1,2,3]}]
            },async file=>{
                if(file.format==='zip'){
                    const {readPlotArchive}=await import('/structure/plot-package.mjs');
                    window.numericChart=await readPlotArchive(await file.blob.arrayBuffer());
                }else window.ticksSaved=file.text;
                return true;
            });
        });
        const namedError=()=>wait('overlapping named labels block export',
            'document.querySelector(".rs-studio [data-rs=edit-ticks]:enabled") && document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        await namedError();
        assert.match(await read('problem','textContent'),en?/X labels overlap/:/X 轴标签重叠/);
        assert.match(await read('numeric-ticks','textContent'),en?/Use numbers/:/改用数字刻度/);
        await tap('numeric-ticks');await ready();
        assert.equal(await read('xTickMode'),'numeric');
        assert.equal(await read('xstep'),'');
        await tap('plot-undo');await namedError();
        await tap('plot-redo');await ready();
        await set('format','zip');await tap('save-figure');
        await wait('editable source labels kept behind numeric mode','!!window.numericChart');
        assert.deepEqual(await exec(()=>[window.numericChart.settings.xTickMode,
            window.numericChart.model.axisAnnotations.xTicks.map(t=>t.label)]),['numeric',['Γ','K','L']]);
        await set('format','svg');
        await exec(()=>{document.querySelector('.rs-studio [data-rs=x-axis-more]').open=true;});
        await tap('xTickMode');await namedError();
        assert.equal(await read('xTickMode'),'source');
        await tap('edit-ticks');
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'xstep');
        assert.match(await read('xstep','title'),en?/numeric ticks only/:/只看数字刻度/);
        await set('xstep',2);await ready();
        await tap('plot-undo');await namedError();await tap('plot-redo');await ready();
        assert.match(await read('x-tick-status','textContent'),en?/manual step/:/手动间隔/);
        await tap('xTickMode');await namedError();
        assert.equal(await read('xstep'),'');
        await tap('plot-undo');await ready();assert.equal(await read('xstep'),'2');
        await set('xReverse',true);await set('xmin',.01);await set('xmax',5);await set('xstep','');
        await wait('restore visible X name after zoom','!document.querySelector(".rs-studio [data-rs=problem]").textContent && document.querySelector(".rs-studio [data-rs=preview]").naturalWidth');
        await tap('save-figure');await wait('zoomed path saved','!!window.ticksSaved');
        const svg=await exec(()=>window.ticksSaved);
        assert.match(svg,/>K<\/text>/);
        assert.doesNotMatch(svg,/>(?:Γ|L)<\/text>/);
        const labels=[...svg.matchAll(/<text x="([^"]+)" y="[^"]+" text-anchor="middle" >([^<]+)<\/text>/g)];
        assert.deepEqual(labels.map(m=>m[2]),['K','0.51','1.01','1.51','2.01','2.51','3.01','3.51','4.01','4.51']);
        assert.ok(labels.every((m,i)=>!i||+m[1]<+labels[i-1][1]));
        await exec(()=>{delete window.ticksSaved;});
        await tap('xTickMode');await ready();
        assert.equal(await read('xTickMode'),'numeric');
        await set('xstep',.5);await set('xstep','');await ready();
        assert.match(await read('x-tick-status','textContent'),en?/auto step/:/自动间隔/);
        await tap('save-figure');await wait('numeric-only SVG','!!window.ticksSaved');
        assert.doesNotMatch(await exec(()=>window.ticksSaved),/>(?:K|Γ|L)<\/text>/);
        await exec(()=>{delete window.ticksSaved;});
        await tap('close');await no(root);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=window.numericChart;
            showFigureStudio(document,model,()=>true,document.body,settings);
            delete window.numericChart;
        });
        await ready();
        assert.equal(await read('xTickMode'),'numeric');
        await exec(()=>{document.querySelector('.rs-studio [data-rs=x-axis-more]').open=true;});
        await tap('xTickMode');await namedError();
        await tap('numeric-ticks');await ready();
        await tap('reset-plot');await ready();
        assert.equal(await read('xTickMode'),'numeric');
        await tap('close');await no(root);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const curves=Array.from({length:21},(_,i)=>({label:'Run '+i+' · '+'Thermal expansion '.repeat(6)+' (K)',
                x:[0,1,2],y:[1,1.5,2.5]}));
            window.ticksSaved=undefined;
            showFigureStudio(document,{curves,initialAxes:{ymin:1,ymax:2.5}},async({blob})=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                window.ticksSaved=await readPlotArchive(await blob.arrayBuffer());
            });
        });
        await ready();
        const legendText=()=>exec(()=>document.querySelector('.rs-studio [data-rs=legendColumns]').options[0].textContent);
        const redraw=async(key,value)=>{
            const previous=await read('preview','src');
            await set(key,value);
            await wait('new plot after '+key,'document.querySelector(".rs-studio img").src!=='+JSON.stringify(previous));
            await ready();
        };
        assert.match(await legendText(),en?/Auto · 2 cols/:/自动 · 2 列/);
        await redraw('legendColumns',1);
        assert.equal(await read('ystep'),'');
        await set('ystep',.2);await issue(en?/Auto Y interval/:/Y 轴改用自动间隔/);
        await tap('auto-ticks');await ready();
        assert.equal(await read('legendColumns'),'1');
        await tap('plot-undo');await issue(en?/Auto Y interval/:/Y 轴改用自动间隔/);
        await tap('plot-redo');await ready();
        await set('height',780);
        const overflow=()=>wait('pinned legend overflow','document.querySelector(".rs-studio [data-rs=auto-legend]:enabled") && document.querySelector(".rs-studio img").hidden');
        await overflow();await tap('auto-legend');await ready();
        assert.equal(await read('legendColumns'),'0');
        assert.equal(await read('height'),'780');
        await tap('plot-undo');await overflow();await tap('plot-redo');await ready();
        await redraw('height',900);await redraw('legend','bottom');
        assert.match(await legendText(),en?/Auto · 2 cols/:/自动 · 2 列/);
        await set('format','zip');await tap('save-figure');await wait('tall legend ZIP','!!window.ticksSaved');
        assert.deepEqual(await exec(()=>{
            const {settings,model}=window.ticksSaved;delete window.ticksSaved;
            return [settings.legendColumns,settings.legend,settings.ystep,model.curves.length];
        }),[0,'bottom','',21]);
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS targeted tick interval and precision recovery, manual focus, stale click, undo, separate scale drafts, dual-axis ZIP');
    console.log('PASS tall outside legend, actual automatic column count, fixed column, manual Y recovery, undo and figure package');
    console.log('PASS unordered path collision, manual numerical ticks, undo and single landmark with numbers in reverse zoom');
    console.log('PASS named X labels, automatic numbers, explicit intervals, collisions, undo, SVG, editable package reopen and reset');
};
