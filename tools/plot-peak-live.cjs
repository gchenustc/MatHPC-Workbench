'use strict';

module.exports=async function peakLive({assert,lang,exec,wait,no,press,cdp}){
    const root='.rs-studio',child='.rs-interval';
    const main=k=>press(k,root),sub=k=>press(k,child);
    const get=(k,attr='textContent')=>exec((k,attr)=>document.querySelector('.rs-interval [data-rs="'+k+'"]')[attr],k,attr);
    const number=async(k,v)=>assert.ok(Math.abs(Number(await get('peak-'+k,'title'))-v)<1e-11,k+' ≠ '+v);
    const change=(k,v)=>exec((k,v)=>{
        const n=document.querySelector('.rs-interval [data-rs="'+k+'"]');
        n.value=v;
        for(const ev of ['input','change'])n.dispatchEvent(new Event(ev,{bubbles:true}));
    },k,v);
    const chart=()=>exec(async()=>{
        const img=document.querySelector('.rs-interval img');
        await img.decode();
        return window.plotPreviewBlobs.get(img.src).text();
    });
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='# units: ps,K,GPa\nTime,Signal,Pressure\n0,1,10\n1,4,7\n3,9,2\n4,5,6\n7,1,10\n8,3,11\n9,1,10\n';
            window.measureSaved={};
            showNumericTable(document,'features.csv',{text},result=>{
                window.measureSaved[result.format]=result;
                if(window.delaySave)return new Promise(resolve=>window.measureResolve=resolve);
                return {cancelled:!!window.measureCancel};
            });
            const p=document.querySelector('.rs-studio');
            p.querySelectorAll('[data-rs=series-visible]')[1].click();
            p.querySelector('[data-rs=references]').open=true;
        });
        await main('split-axes');await main('band-add');
        await exec(()=>{
            for(const [key,value] of [['lo',0],['hi',9]]){
                const k=document.querySelector('[data-rs=reference-'+key+']');
                k.value=value;k.dispatchEvent(new Event('input',{bubbles:true}));
            }
        });
        await wait('band ready','!document.querySelector(".rs-studio [data-rs=band-stats]").disabled');
        await main('band-stats');await sub('interval-residual');await sub('interval-peak');
        assert.equal(await get('interval-residual','hidden'),true);
        await change('measure-baseline','fixed');await change('measure-value','1');
        await number('width',2.6);await number('height',8);await number('position',3);
        assert.match(await get('peak-left-method'),en?/Interpolated/:/线性插值/);
        assert.match(await get('peak-right-method'),en?/Measured/:/实测点/);
        const first=await chart();
        assert.match(first,/FWHM 2.6 ps/);
        assert.match(first,en?/Half height/:/半高交点/);assert.doesNotMatch(first,/Residual|残差/);
        await sub('interval-svg');
        assert.deepEqual(await exec(async()=>{
            const r=window.measureSaved.svg;
            return [r.kind,r.width,r.height,r.text===await r.blob.text(),r.text];
        }),['plot-peak',1260,730,true,first]);
        const screen=await exec(()=>{
            const b=document.querySelector('.rs-interval img').getBoundingClientRect();
            return {x:b.left+b.width*.87,y:b.top+b.height*.63};
        });
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...screen,button:'left',clickCount:1});
        await number('position',8);await number('width',1);
        assert.equal(await get('peak-next','disabled'),true);
        await change('measure-value','');assert.equal(await get('interval-save','disabled'),true);
        assert.equal(await get('interval-svg','disabled'),true);
        assert.equal(await exec(()=>!!document.querySelector('[data-rs=peak-width]')),false);
        assert.doesNotMatch(await chart(),/FWHM|Half height|半高交点/);
        assert.match(await get('peak-warning'),en?/finite/:/有限/);
        await change('measure-value',1);await number('position',8);
        await sub('interval-stats');assert.match(await chart(),en?/Residuals/:/残差/);
        await sub('interval-peak');await number('position',8);
        await sub('peak-prev');await number('position',3);await sub('peak-next');
        await change('peak-index',0);assert.equal(await get('peak-index','value'),'2');
        await change('peak-index',1);await number('position',3);
        await change('measure-baseline','ends');await number('width',2.6);
        await exec(()=>window.delaySave=true);
        await sub('interval-save');assert.equal(await get('interval-svg','disabled'),true);
        await change('interval-series',1);assert.equal(await get('measure-baseline','value'),'zero');
        await exec(()=>{window.measureResolve({cancelled:true});window.delaySave=false;});
        await wait('busy released','!document.querySelector("[data-rs=interval-save]").disabled');
        assert.equal(await get('interval-status','hidden'),true);
        assert.equal(await get('interval-side'),en?'Right Y':'右轴');
        await change('measure-baseline','fixed');await change('measure-value',10);await change('peak-polarity','valley');
        await number('width',2.6);await number('height',8);
        await exec(()=>window.measureCancel=true);
        await sub('interval-save');assert.match(await get('interval-status'),en?/Cancelled/:/取消/);
        await exec(()=>window.measureCancel=false);await sub('interval-save');
        const table=await exec(async()=>{
            const r=window.measureSaved.dat;
            const {readPlotTable}=await import('/structure/plot-data.mjs');
            const {names,columns,units}=readPlotTable(r.text);
            return [r.analysis,r.kind,r.text===await r.blob.text(),names[6],columns[0].length,units[7],columns[6][2],columns[7][3]];
        });
        assert.deepEqual(table,['peak','plot-interval',true,'corrected_y',7,'GPa',-8,6]);
        assert.match(await chart(),en?/Valley/:/谷底/);
        const overflow=await exec(()=>[...document.querySelectorAll('.rs-interval :is(.rs-main,.rs-interval-options,.rs-row,.rs-peak-readout,.rs-card)')]
            .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className));
        assert.deepEqual(overflow,[]);
        await sub('close');await no(child);
        await main('close');await no(root);
        await exec(()=>{delete window.measureSaved;delete window.measureCancel;delete window.delaySave;delete window.measureResolve;});
    }
    console.log('PASS peak & valley widths, plot selection, interpolation, residual toggle, dual axes, SVG and DAT exports, async cancellation, invalid baseline recovery in both languages');
};
