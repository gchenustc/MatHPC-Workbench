'use strict';

// Test the real editor, preview, board and exporter with synthetic local rows.
// Capture the final save payload instead of opening an OS dialog.
module.exports=async function plotReferencesLive({assert,click,press,field,lang,exec,wait,no,cdp}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(key,prop='value',i=0)=>exec((k,p,i)=>document.querySelectorAll('.rs-studio [data-rs="'+k+'"]')[i][p],key,prop,i);
    const ready=()=>wait('reference preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    async function preview(){
        await ready();
        return exec(async()=>{
            const img=document.querySelector('.rs-studio img');
            await img.decode();
            return window.plotPreviewBlobs.get(img.src).text();
        });
    }
    async function edit(values,index=0){
        const old=await exec((values,index)=>{
            const old=document.querySelector('.rs-studio img').src;
            for(const [k,v] of Object.entries(values)){
                const n=document.querySelectorAll('.rs-studio [data-rs=reference]')[index].querySelector('[data-rs="reference-'+k+'"]');
                if(n.type==='checkbox')n.checked=v;
                else n.value=v;
                n.dispatchEvent(new Event('input',{bubbles:true}));
                n.dispatchEvent(new Event('change',{bubbles:true}));
            }
            return old;
        },values,index);
        await wait('updated reference','document.querySelector(".rs-studio img").hidden || document.querySelector(".rs-studio img").src!=='+JSON.stringify(old));
    }
    async function invalid(pattern){
        await wait('hidden preview and disabled exports','document.querySelector(".rs-studio img").hidden && ["save-figure","save-provenance"].every(k=>document.querySelector(".rs-studio [data-rs="+k+"]").disabled)');
        assert.match(await read('problem','textContent'),pattern);
    }
    for(const language of ['zh-CN','en']){
        await lang(language);
        const en=language==='en';
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.referencesSaved={};
            showNumericTable(document,'test.csv',{text:'Time,Temp,Step\n1,290,1\n10,315,2\n100,295,3\n'},
                result=>{window.referencesSaved[result.format]=result;});
        });
        await ready();
        assert.equal(await read('references','open'),false);
        await click('.rs-studio [data-rs=references]>summary');
        await tap('reference-add');
        assert.equal(await read('reference-axis'),'y');
        await edit({value:300,label:'Target <&>',width:3,style:'dotted',color:'#bb3300'});
        assert.match(await preview(),/Target &lt;&amp;&gt;/);
        await edit({value:''});await invalid(en?/position/:/参考线位置/);
        await edit({value:300});await ready();
        await edit({width:0});await invalid(en?/width/:/线宽/);
        await edit({width:3});await ready();
        await tap('band-add');
        assert.equal(await read('reference-axis','value',1),'x');
        await edit({lo:20,hi:15},1);await invalid(en?/lower value/:/下限/);
        await edit({lo:5,hi:15,label:'Sampling',opacity:24},1);await ready();
        await edit({opacity:1.5},1);await invalid(en?/opacity/:/不透明度/);
        await edit({opacity:24},1);await ready();
        const initial=await preview();
        assert.match(initial,/fill-opacity="0.24"/);assert.match(initial,/stroke="#bb3300" stroke-width="3" stroke-dasharray="2 4"/);
        assert.match(initial,/>Sampling</);
        await edit({axis:'y'},1);
        assert.ok(Number(await read('reference-lo'))>280);
        await edit({axis:'x'},1);
        assert.equal(await preview(),initial);
        await edit({show:false},1);
        assert.doesNotMatch(await preview(),/Sampling/);
        await edit({show:true},1);
        await set('table-axis','2');
        assert.doesNotMatch(await preview(),/Sampling/);
        assert.match(await read('reference-issue','textContent',1),en?/Other column/:/暂存/);
        await set('table-axis','0');
        assert.equal(await preview(),initial);
        await edit({value:1000});
        assert.doesNotMatch(await preview(),/Target/);
        assert.match(await read('reference-issue','textContent'),en?/Outside/:/图外/);
        await edit({lo:-5},1);
        assert.match(await read('reference-issue','textContent',1),en?/Partly/:/部分/);
        await tap('board');
        await wait('group preflight','document.querySelector(".sc-board [data-rs=board-image]")?.naturalWidth && !document.querySelector("[data-rs=board-preflight]").hidden');
        const notes=await read('board-preflight','textContent');
        assert.match(notes,en?/outside the plot/:/在图外/);
        assert.match(notes,en?/partially visible/:/部分可见/);
        await press('close','.sc-board');await no('.sc-board');
        await edit({value:300});
        await edit({lo:5},1);
        assert.equal(await preview(),initial);
        const {x,y}=await exec(async()=>{
            const img=document.querySelector('.rs-studio img'),rect=img.getBoundingClientRect();
            const svg=new DOMParser().parseFromString(await window.plotPreviewBlobs.get(img.src).text(),'image/svg+xml');
            const tag=[...svg.querySelectorAll('[clip-path] text')].find(n=>n.textContent.startsWith('Target'));
            const s=Math.min(rect.width/img.naturalWidth,rect.height/img.naturalHeight);
            return {x:rect.left+rect.width/2+s*(Number(tag.getAttribute('x'))-img.naturalWidth/2),
                y:rect.top+rect.height/2+s*(Number(tag.getAttribute('y'))-6-img.naturalHeight/2)};
        });
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'reference-value');
        const overflow=await exec(()=>[...document.querySelectorAll('.rs-studio :is(.rs-plot-controls,.rs-card,.rs-more,.rs-plot-grid,.rs-ref summary)')]
            .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className));
        assert.deepEqual(overflow,[]);
        await tap('open-styles');await set('style-name','Ref QA');await tap('save-style');
        assert.doesNotMatch(await exec(()=>localStorage.getItem('rdt.research.plotStyles.v1')),/Target|Sampling|references/);
        await tap('delete-style');await tap('save-provenance');
        await wait('separate source note','!!window.referencesSaved.json');
        assert.doesNotMatch(await exec(()=>window.referencesSaved.json.text),/Target|Sampling/);
        for(const fmt of ['svg','png','zip']){
            await set('format',fmt);await tap('save-figure');
            await wait('save '+fmt,'!!window.referencesSaved.'+fmt);
        }
        assert.equal(await exec(()=>window.referencesSaved.svg.text),initial);
        const png=await exec(async()=>{
            const bmp=await createImageBitmap(window.referencesSaved.png.blob);
            const ctx=new OffscreenCanvas(bmp.width,bmp.height).getContext('2d');
            ctx.drawImage(bmp,0,0);bmp.close();
            const p=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
            let red=0,teal=0;
            for(let i=0;i<p.length;i+=4){
                if(p[i]===187&&p[i+1]===51&&p[i+2]===0)red++;
                if(p[i]>=200&&p[i]<208&&p[i+1]>220&&p[i+2]>220)teal++;
            }
            return {red,teal};
        });
        assert.ok(png.red>100&&png.teal>10000,JSON.stringify(png));
        await tap('reference-remove');
        assert.doesNotMatch(await preview(),/Target/);
        await tap('reset-plot');
        assert.doesNotMatch(await preview(),/Sampling/);
        await tap('close');await no(root);
        const references=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=await readPlotArchive(await window.referencesSaved.zip.blob.arrayBuffer());
            showFigureStudio(document,model,()=>{},document.body,settings);
            delete window.referencesSaved;
            return model.references;
        });
        assert.equal(references.length,2);assert.equal(references[0].value,300);assert.equal(references[1].opacity,24);
        assert.equal(await preview(),initial);
        await tap('reset-plot');assert.equal(await preview(),initial);
        await tap('close');await no(root);
    }
    console.log('PASS editable references, column changes, validation, hit targets, board warnings, SVG and PNG pixels, v5 ZIP and reset in both languages');
};
