'use strict';

// The first data row must survive numeric imports. Ask before treating an
// ambiguous record as labels, including when the table is an overlay.
module.exports=async function tableHeader({assert,click,open,wait,demo,fs,path,exec,lang,press,field,seen,no,cdp}){
    const root='.rs-studio',header='.rs-plot-header',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const names=()=>exec(()=>Array.from(document.querySelectorAll('.rs-studio [data-rs=series-name]'),n=>n.value));
    const ready=()=>wait('numeric header preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    const load=async(name,text)=>{
        await fs.writeFile(path.join(demo,name),text);
        await click('#localFolder');await seen('.local-name[title="'+name+'"]');
        await exec(filename=>{
            const select=document.querySelector('.local-name[title="'+filename+'"]').closest('.local-row').querySelector('select');
            select.value='table';select.dispatchEvent(new Event('change',{bubbles:true}));
        },name);
        await open(name);
    };
    const markers=expected=>wait('expect '+expected+' data markers','(async()=>{const img=document.querySelector(".rs-studio img");const blob=window.plotPreviewBlobs.get(img.src);if(!blob)return false;const plot=new DOMParser().parseFromString(await blob.text(),"image/svg+xml");return plot.querySelectorAll("[clip-path] circle").length==='+expected+';})()');
    const overlay=async text=>{
        await exec(text=>{
            const file=document.querySelector('.rs-studio [data-rs=import-file]'),dt=new DataTransfer();
            dt.items.add(new File([text],'extra.csv'));file.files=dt.files;window.headerRead=file.onchange();
        },text);
        await seen(header);
    };
    const close=async()=>{await tap('close');await no(root);};
    for(const language of ['zh-CN','en']){
        await lang(language);
        const name='headers-'+language+'.csv',text='# temperatures\n'+(language==='en'?'Sample code':'样品编号')+
            ',300,600\n'+Array.from({length:10},(_,i)=>[i/1e8,i,2*i].join(',')).join('\n');
        await load(name,text);await seen(header);
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'header-cancel');
        assert.deepEqual(await exec(()=>[...document.querySelectorAll('[data-rs=header-columns] strong')].map(n=>n.textContent)),
            [language==='en'?'Sample code':'样品编号','300','600']);
        assert.match(await exec(()=>document.querySelector('.rs-plot-header').textContent),language==='en'?/line 2/:/第 2 行/);
        await press('header-cancel',header);await no(header);await no(root);
        await open(name);await seen(header);await press('header-use',header);await no(header);await ready();
        assert.deepEqual(await names(),['300','600']);
        await set('xmin',-1);await set('xmax',1);await set('series-points',true);await markers(10);
        await set('series-stride',2);await markers(5);
        await set('units',true);
        const extra='Run name,200,900\n0,5,6\n1,6,7';
        await overlay(extra);
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await no(header);await exec(()=>window.headerRead);await ready();
        assert.deepEqual(await names(),['300','600']);
        assert.deepEqual(await exec(()=>['xmin','xmax','series-stride'].map(k=>
            document.querySelector('.rs-studio [data-rs="'+k+'"]').value)),['-1','1','2']);
        await markers(5);
        await overlay(extra);await press('header-use',header);await no(header);await exec(()=>window.headerRead);
        assert.deepEqual(await names(),['300','600','200','900']);
        await overlay(extra);await exec(()=>document.querySelector('.rs-studio').close());
        await no(header);await no(root);await exec(()=>window.headerRead);
        assert.equal(await fs.readFile(path.join(demo,name),'utf8'),text);
    }
    await load('numeric-first.csv','Time (ps),300,600\n0,1,2\n1,2,3');await ready();
    assert.deepEqual(await names(),['300','600']);await close();
    await exec(async()=>{
        const {showFigureStudio}=await import('/structure/figure-studio.mjs');
        const x=Float64Array.from({length:120001},(_,i)=>i),y=new Float64Array(x.length).fill(1);
        showFigureStudio(document,{kind:'data',curves:[{label:'Dense',x,y,markers:true}]},()=>{});
    });
    await seen('[data-rs=open-marker-stride]');
    assert(await exec(()=>document.querySelector('.rs-studio [data-rs=save-figure]').disabled));
    const stride=()=>exec(()=>Number(document.querySelector('.rs-studio [data-rs=series-stride]').value));
    const original=await exec(()=>{
        window.oldThinAction=document.querySelector('[data-rs=thin-line-markers]');
        return document.querySelector('.rs-studio [data-rs=problem]').textContent;
    });
    assert.match(original,/Dense.*120,001 \/ 120,001/);
    await tap('thin-line-markers');await ready();
    const step=await stride();
    assert.ok(step>1&&step<120001);
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'series-stride');
    await markers(Math.ceil(120001/step));
    await tap('plot-undo');await seen('[data-rs=thin-line-markers]');
    assert.equal(await stride(),1);
    await exec(()=>{window.oldThinAction.click();delete window.oldThinAction;});
    assert.equal(await stride(),1,'a stale suggestion must not edit restored data');
    await tap('plot-redo');await ready();
    assert.equal(await stride(),step);
    await tap('plot-undo');await seen('[data-rs=open-marker-stride]');
    await tap('open-marker-stride');
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'series-stride');
    await set('series-stride',1000);await ready();await markers(121);await close();
    await exec(async()=>{
        const {showFigureStudio}=await import('/structure/figure-studio.mjs');
        const events={label:'Events',x:[0,1,2,3],y:[NaN,5,NaN,7],lineStyle:'none',pointStride:2};
        window.skippedExports=[];
        showFigureStudio(document,{kind:'data',curves:[events]},data=>{skippedExports.push(data);return true;});
    });
    await seen('[data-rs=restore-scatter-markers]');
    assert.match(await exec(()=>document.querySelector('.rs-studio [data-rs=problem]').textContent),/Events.*2 points skipped/);
    assert(await exec(()=>['save-figure','save-provenance'].every(id=>document.querySelector('.rs-studio [data-rs='+id+']').disabled)));
    await exec(()=>{window.oldRestore=document.querySelector('[data-rs=restore-scatter-markers]');});
    await tap('restore-scatter-markers');await ready();await markers(2);
    assert.equal(await stride(),1);
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'series-stride');
    await tap('plot-undo');await seen('[data-rs=restore-scatter-markers]');
    await exec(()=>{window.oldRestore.click();delete window.oldRestore;});
    assert.equal(await stride(),2);
    await tap('plot-redo');await ready();await markers(2);
    await tap('save-figure');await wait('recovered SVG','window.skippedExports.length===1');
    assert.equal(await exec(()=>new DOMParser().parseFromString(skippedExports[0].text,'image/svg+xml').querySelectorAll('[clip-path] circle').length),2);
    await exec(()=>{delete window.skippedExports;});await close();
    await lang('zh-CN');
    await exec(async()=>{
        const {showFigureStudio}=await import('/structure/figure-studio.mjs');
        const sparse={label:'加权事件',x:[0,1,2,3],y:[0,1,2,3],pointsOnly:true,radii:[0,2,0,4],pointStride:2};
        showFigureStudio(document,{kind:'data',curves:[
            {...sparse,label:'隐藏',visible:false},{label:'曲线',x:[0,3],y:[0,3]},sparse]},()=>{});
    });
    await ready();await seen('[data-rs=restore-scatter-markers]');
    assert.match(await exec(()=>document.querySelector('.rs-studio [data-rs=counts]').textContent),/加权事件.*漏取 2 个散点/);
    await tap('open-marker-stride');
    assert.equal(await exec(()=>document.activeElement.closest('.rs-series-item').querySelector('[data-rs=series-name]').value),'加权事件');
    await tap('restore-scatter-markers');await ready();await markers(2);
    assert.deepEqual(await exec(()=>Array.from(document.querySelectorAll('.rs-studio [data-rs=series-stride]'),n=>n.value)),['2','1','1']);
    await no('[data-rs=restore-scatter-markers]');await close();
    console.log('PASS missed scatter rows, empty export prevention, visible weight recovery and undo in both languages');
    await exec(async()=>{
        const {showFigureStudio}=await import('/structure/figure-studio.mjs');
        const x=Float64Array.from({length:140000},(_,i)=>i),y=new Float64Array(x.length).fill(1);
        showFigureStudio(document,{kind:'data',curves:[
            {label:'early',x:x.subarray(0,80000),y:y.subarray(0,80000),markers:true},
            {label:'scattered',x,y,lineStyle:'none'}]},()=>{});
    });
    await seen('[data-rs=open-marker-stride]');
    assert.match(await exec(()=>document.querySelector('.rs-studio [data-rs=problem]').textContent),/scattered.*140,000 \/ 220,000/);
    assert.equal(await exec(()=>!!document.querySelector('[data-rs=thin-line-markers]')),false);
    await tap('open-marker-stride');
    assert.equal(await exec(()=>document.activeElement.closest('.rs-series-item').querySelector('[data-rs=series-name]').value),'scattered');
    await close();
    console.log('PASS line marker interval suggestion, stale action, undo, redo and manual-only scatter');
    console.log('PASS numeric series names, ambiguity confirmation and cancellation, dense exact markers and editable stride');
};
