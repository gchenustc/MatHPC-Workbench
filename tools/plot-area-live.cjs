'use strict';

module.exports=async function areaLive({assert,lang,exec,wait,no,press}){
    const parent='.rs-studio',child='.rs-interval';
    const main=k=>press(k,parent),sub=k=>press('interval-'+k,child);
    const get=(k,prop='textContent')=>exec((k,prop)=>document.querySelector('.rs-interval [data-rs="'+k+'"]')[prop],k,prop);
    const change=(key,value)=>exec((key,value)=>{
        const n=document.querySelector('[data-rs="'+key+'"]');
        n.value=value;
        for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));
    },key,value);
    const chart=(root=child)=>exec(async root=>{
        const img=document.querySelector(root+' img');
        await img.decode();
        return window.plotPreviewBlobs.get(img.src).text();
    },root);
    async function areas(expected){
        assert.deepEqual(await exec(()=>['net','positive','negative','absolute'].map(key=>
            Number(document.querySelector('[data-rs=area-'+key+']').title))),expected);
    }
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='# units: ps,GPa,K\nTime,P,T\n0,1,320\n2,0,320\n5,4,320\n5,4,320\n2,0,320\n0,1,320\n';
            window.areaSaved={};
            showNumericTable(document,'area.csv',{text},payload=>{
                window.areaSaved[payload.format]=payload;
                return {cancelled:!!window.areaCancel};
            });
            const p=document.querySelector('.rs-studio');
            p.querySelectorAll('[data-rs=series-visible]')[1].click();
            p.querySelector('[data-rs=references]').open=true;
        });
        await main('split-axes');await main('band-add');
        await change('reference-lo',0);await change('reference-hi',5);
        await wait('ready to measure','!document.querySelector("[data-rs=band-stats]").disabled');
        await main('band-stats');await sub('area');
        assert.equal(await get('interval-runs'),'2');
        assert.match(await get('area-warning'),en?/Inspect runs/:/逐段查看/);
        assert.equal(await get('interval-save','disabled'),true);
        assert.equal(await get('interval-svg','disabled'),true);
        assert.doesNotMatch(await chart(),/data-area=/);
        await sub('scope');await areas([7,7,0,7]);
        await sub('peak');await change('measure-baseline','fixed');await change('measure-value',1);
        await sub('area');await areas([2,3.375,-1.375,4.75]);
        const svg=await chart();
        assert.match(svg,/data-area="positive"/);assert.match(svg,/data-area="negative"/);
        assert.match(svg,/2 GPa · ps/);
        await sub('svg');
        assert.deepEqual(await exec(async()=>{
            const r=window.areaSaved.svg;
            return [r.kind,r.text===await r.blob.text(),r.text];
        }),['plot-area',true,svg]);
        await sub('next');await areas([2,3.375,-1.375,4.75]);
        assert.match(await get('area-direction'),en?/descending/:/降序/);
        await change('area-view','cumulative');
        const integral=await chart();
        assert.doesNotMatch(integral,/data-area=/);
        assert.match(integral,en?/Cumulative area \(GPa · ps\)/:/累计积分 \(GPa · ps\)/);
        await sub('svg');assert.equal(await exec(()=>window.areaSaved.svg.kind),'plot-cumulative');
        await exec(()=>window.areaCancel=true);await sub('save');
        assert.match(await get('interval-status'),en?/Cancelled/:/取消/);
        await exec(()=>window.areaCancel=false);await sub('save');
        const exported=await exec(async()=>{
            const {readPlotTable}=await import('/structure/plot-data.mjs');
            const r=window.areaSaved.dat;
            const {names,columns,units}=readPlotTable(r.text);
            return [r.kind,r.analysis,r.text===await r.blob.text(),names[7],units[7],
                ...[0,3,4,5,6,7].map(k=>Array.from(columns[k]))];
        });
        assert.deepEqual(exported,['plot-interval','area',true,'cumulative_area','GPa · ps',
            [5,2,0],[4,5,6],[2,2,2],[1,1,1],[3,-1,0],[2,-1,0]]);
        await change('measure-value','');
        assert.equal(await get('interval-save','disabled'),true);
        assert.equal(await get('interval-svg','disabled'),true);
        assert.equal(await exec(()=>!!document.querySelector('[data-rs=area-net]')),false);
        assert.doesNotMatch(await chart(),/Cumulative area|累计积分|data-area=/);
        await change('measure-value',1);await areas([2,3.375,-1.375,4.75]);
        await change('interval-series',1);
        assert.equal(await get('measure-baseline','value'),'zero');
        assert.equal(await get('area-view','value'),'area');
        assert.equal(await get('interval-side'),en?'Right Y':'右轴');
        await sub('scope');await areas([1600,1600,0,1600]);
        await change('measure-baseline','ends');await areas([0,0,0,0]);
        assert.doesNotMatch(await chart(),/data-area=/);
        await sub('stats');assert.equal(await get('interval-n'),'3');
        await sub('area');await areas([0,0,0,0]);
        const overflow=await exec(()=>[...document.querySelectorAll('.rs-interval :is(.rs-main,.rs-interval-options,.rs-row,.rs-peak-readout,.rs-card)')]
            .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className));
        assert.deepEqual(overflow,[]);
        await press('close',child);await no(child);
        await main('close');await no(parent);
        await exec(()=>{delete window.areaSaved;delete window.areaCancel;});
    }
    console.log('PASS integration, separate scans, signed shading, baseline sharing, cumulative SVG, source-order DAT, cancellation and right Y reset in both languages');
};
