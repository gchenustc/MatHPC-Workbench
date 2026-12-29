'use strict';

// The enclosing plot-style flow records preview blobs at the URL boundary.
// Drive the real plot editor and inspect its SVG and ZIP save payloads.
module.exports=async function dualAxisLive({assert,press,lang,exec,wait,no,cdp}){
    const root='.rs-studio',tap=k=>press(k,root);
    const read=(k,p='value',i=0)=>exec((k,p,i)=>document.querySelectorAll('.rs-studio [data-rs="'+k+'"]')[i][p],k,p,i);
    const ready=()=>wait('dual preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    async function preview(){
        await ready();
        return exec(async()=>{
            const img=document.querySelector('.rs-studio img');
            await img.decode();
            return window.plotPreviewBlobs.get(img.src).text();
        });
    }
    async function act(values,i=0){
        const before=await exec((values,index)=>{
            const image=document.querySelector('.rs-studio img'),old=image.src;
            for(const [k,v] of Object.entries(values)){
                const n=document.querySelectorAll('.rs-studio [data-rs="'+k+'"]')[index];
                if(v===null){n.click();continue;}
                if(n.type==='checkbox')n.checked=v;
                else n.value=v;
                n.dispatchEvent(new Event('input',{bubbles:true}));
                n.dispatchEvent(new Event('change',{bubbles:true}));
            }
            return old;
        },values,i);
        await wait('axes updated','document.querySelector(".rs-studio img").hidden || document.querySelector(".rs-studio img").src!=='+JSON.stringify(before));
    }
    async function clickText(value,expected){
        const {x,y}=await exec(async value=>{
            const img=document.querySelector('.rs-studio img'),rect=img.getBoundingClientRect();
            const svg=new DOMParser().parseFromString(await window.plotPreviewBlobs.get(img.src).text(),'image/svg+xml');
            const t=[...svg.querySelectorAll('text')].find(n=>n.textContent===value);
            if(!t)throw Error('Missing '+value);
            const ratio=Math.min(rect.width/img.naturalWidth,rect.height/img.naturalHeight);
            return {x:rect.left+rect.width/2+ratio*(Number(t.getAttribute('x'))-img.naturalWidth/2),
                y:rect.top+rect.height/2+ratio*(Number(t.getAttribute('y'))-img.naturalHeight/2)};
        },value);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
        assert.equal(await exec(()=>document.activeElement.dataset.rs),expected);
    }
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.dualSaved={};
            showNumericTable(document,'dual.csv',{text:'# units: ps,K,GPa\nTime,Temperature,Pressure\n0,300,1\n1,310,2\n2,290,3\n'},
                result=>{window.dualSaved[result.format]=result;});
        });
        await ready();
        assert.equal(await read('r-axis-more','hidden'),true);
        await act({'series-visible':null},1);
        assert.match(await read('ordinate-note','textContent'),en?/Mixed units/:/不同单位/);
        await tap('split-axes');
        assert.equal(await read('r-axis-more','hidden'),false);
        assert.equal(await read('yLabel'),'Temperature (K)');
        assert.equal(await read('rLabel'),'Pressure (GPa)');
        assert.equal(await read('tickRight','checked'),true);
        assert.match(await preview(),/→ Pressure \(GPa\)/);
        await act({ymin:270,ymax:330,ystep:10,rmin:0,rmax:4,rstep:.5,rLabel:'P (GPa)',rFormat:'fixed',rDigits:2});
        assert.match(await preview(),/>3\.50</);
        await clickText('P (GPa)','rLabel');
        await clickText('3.50','rstep');
        await act({rScale:'log10'});
        await wait('log domain blocks both exports','document.querySelector(".rs-studio img").hidden && ["save-figure","save-provenance"].every(k=>document.querySelector(".rs-studio [data-rs="+k+"]").disabled)');
        assert.match(await read('problem','textContent'),en?/Right Y/i:/右 Y/);
        await act({rScale:'linear'});
        await ready();
        assert.equal(await read('rstep'),'0.5');
        await act({'series-visible':null});
        assert.match(await read('ordinate-note','textContent'),en?/Right Y axis only/:/仅显示右/);
        assert.doesNotMatch(await preview(),/Temperature|→ /);
        await act({'series-visible':null});
        assert.equal(await read('ymin'),'270');
        await tap('merge-axes');
        assert.equal(await read('ymin'),'');
        assert.equal(await read('r-axis-more','hidden'),true);
        await act({'series-axis':null},1);
        assert.equal(await read('ymin'),'270');
        assert.equal(await read('rLabel'),'P (GPa)');
        await exec(()=>{document.querySelector('.rs-studio [data-rs=references]').open=true;});
        await tap('reference-add');
        await act({'reference-axis':'r','reference-value':3.5,'reference-label':'Pressure target'});
        const initial=await preview();
        assert.match(initial,/Pressure target/);
        await act({'series-visible':null},1);
        assert.doesNotMatch(await preview(),/Pressure target|GPa/);
        assert.match(await read('reference-issue','textContent'),en?/Axis hidden/:/轴未显示/);
        await act({'series-visible':null},1);
        assert.equal(await preview(),initial);
        await tap('open-styles');await actStyle();
        assert.doesNotMatch(await exec(()=>localStorage.getItem('rdt.research.plotStyles.v1')),/Pressure target|P \(GPa\)|yAxis/);
        await tap('delete-style');
        await tap('save-provenance');await wait('dual provenance','!!window.dualSaved.json');
        const filters=await exec(()=>JSON.parse(window.dualSaved.json.text).filters);
        assert.equal(filters.x.unit,'ps');
        assert.equal(filters.y.unit,'K');
        assert.equal(filters.yRight.unit,'GPa');
        assert.deepEqual(filters.yRight.range,{min:0,max:4});
        assert.deepEqual(filters.seriesAxes,['left','right']);
        for(const format of ['svg','zip']){
            await exec(format=>{document.querySelector('.rs-studio [data-rs=format]').value=format;},format);
            await tap('save-figure');await wait('save '+format,'!!window.dualSaved.'+format);
        }
        assert.equal(await exec(()=>window.dualSaved.svg.text),initial);
        await tap('close');await no(root);
        const values=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=await readPlotArchive(await window.dualSaved.zip.blob.arrayBuffer());
            showFigureStudio(document,model,()=>{},document.body,settings);
            delete window.dualSaved;
            return model.curves.map(c=>[c.unit,c.yAxis||'left',Array.from(c.y)]);
        });
        assert.deepEqual(values,[['K','left',[300,310,290]],['GPa','right',[1,2,3]]]);
        assert.equal(await preview(),initial);
        await tap('reset-plot');assert.equal(await preview(),initial);
        await tap('close');await no(root);
    }
    async function actStyle(){
        await exec(()=>{
            const input=document.querySelector('.rs-studio [data-rs=style-name]');
            input.value='Dual QA';input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        await tap('save-style');
    }
    console.log('PASS dual axes, unit changes, hidden drafts, click targets, provenance, original data and v6 ZIP in both languages');
};
