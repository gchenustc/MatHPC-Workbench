'use strict';

// The plot-style flow already records SVG preview blobs. The only substitute
// here is the final file picker, so we can reopen the exported bytes in place.
module.exports=async function plotAxisLive({assert,click,press,field,lang,exec,wait,no}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(key,prop='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[p],key,prop);
    const open=k=>click(root+' [data-rs="'+k+'"] > summary');
    const ready=()=>wait('axes preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    const loaded=async()=>{
        await ready();
        return exec(async()=>{const img=document.querySelector('.rs-studio img');await img.decode();return window.plotPreviewBlobs.get(img.src).text();});
    };
    const issue=async pattern=>{
        await wait('invalid axis','document.querySelector(".rs-studio img").hidden && document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        assert.match(await read('problem','textContent'),pattern);
        assert.equal(await read('save-provenance','disabled'),true);
    };
    for(const language of ['zh-CN','en']){
        await lang(language);
        const en=language==='en';
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.axisSaved={};
            showNumericTable(document,'samples.csv',{text:'time,amplitude\n1,0.1\n10,1\n100,10\n'},result=>{window.axisSaved[result.format]=result;});
        });
        await ready();assert.equal(await read('axes','open'),false);
        await open('axes');await open('x-axis-more');await open('y-axis-more');
        assert.equal(await read('xScale'),'linear');assert.equal(await read('xDigits','disabled'),true);
        await set('xstep',16.5);await set('xScale','log10');
        assert.equal(await read('xstep'),'');
        assert.equal(await read('xstep','ariaLabel'),en?'X Decades':'X 间隔（级）');
        await set('xstep',.5);await issue(en?/whole interval/:/整数/);
        await set('xstep',1);await ready();
        await set('xScale','linear');assert.equal(await read('xstep'),'16.5');
        await set('xScale','log10');assert.equal(await read('xstep'),'1');
        await set('xmin',0);await issue(en?/X has nonpositive/:/X 轴有非正值/);
        await set('xmin',1);await ready();
        await set('yScale','log10');await set('xReverse',true);await set('yReverse',true);
        await set('xFormat','scientific');assert.equal(await read('xDigits','disabled'),false);
        await set('xDigits',1);await set('yFormat','fixed');await set('yDigits',0);
        await issue(en?/Y tick labels/:/Y 轴刻度/);
        await set('yDigits',3);
        const svg=await loaded();
        assert.ok(svg.includes('>1.0e+1</text>')&&svg.includes('>0.100</text>'));
        const geometry=await exec(svg=>{
            const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
            const path=doc.querySelector('[clip-path] path').getAttribute('d');
            const points=path.match(/-?[\d.]+/g).map(Number);
            const overflow=[...document.querySelectorAll('.rs-studio :is(.rs-plot-controls,.rs-card,.rs-more,.rs-plot-grid,.rs-range-row,.rs-axis-options summary)')]
                .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className);
            return {points,overflow};
        },svg);
        const [x1,y1,x2,y2,x3,y3]=geometry.points;
        assert.deepEqual(geometry.overflow,[]);
        assert.ok(x1>x2&&x2>x3&&y1<y2&&y2<y3);
        assert.ok(Math.abs(x1+x3-2*x2)<.03&&Math.abs(y1+y3-2*y2)<.03);
        await tap('open-styles');await set('style-name','Axes test');await set('include-range',true);await tap('save-style');
        await set('xScale','linear');await set('yFormat','auto');await set('xReverse',false);
        await tap('apply-style');assert.equal(await loaded(),svg);
        assert.equal(await read('xstep'),'1');assert.equal(await read('yDigits'),'3');
        await tap('delete-style');await tap('save-provenance');
        await wait('axes provenance','!!window.axisSaved.json');
        const {filters}=await exec(()=>JSON.parse(window.axisSaved.json.text));
        assert.equal(filters.x.scale,'log10');assert.equal(filters.y.reverse,true);
        assert.deepEqual(filters.x.range,{min:1,max:100});
        await set('format','svg');await tap('save-figure');
        await wait('axes SVG','!!window.axisSaved.svg');
        assert.equal(await exec(()=>window.axisSaved.svg.text),svg);
        await set('format','zip');await tap('save-figure');
        await wait('axes ZIP','!!window.axisSaved.zip');
        await tap('close');await no(root);
        const rows=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=await readPlotArchive(await window.axisSaved.zip.blob.arrayBuffer());
            showFigureStudio(document,model,()=>{},document.body,settings);
            delete window.axisSaved;
            return Array.from(model.curves[0].x);
        });
        assert.deepEqual(rows,[1,10,100]);assert.equal(await loaded(),svg);
        assert.equal(await read('xReverse','checked'),true);assert.equal(await read('yScale'),'log10');
        await tap('auto');assert.equal(await read('xstep'),'');assert.equal(await read('xScale'),'log10');
        await tap('reset-plot');assert.equal(await loaded(),svg);
        await tap('close');await no(root);
    }
    console.log('PASS independent linear/log step drafts, reversed geometry, precision guard, presets, SVG, provenance and v4 package in both languages');
};
