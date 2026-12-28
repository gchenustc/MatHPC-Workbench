'use strict';
// Hand-checkable synthetic trajectory, never an external sample or job.
module.exports=async({cdp,wait,assert,click,button})=>{
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const open=async(kind)=>{
        await call(async kind=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {computeMsd}=await import('/structure/msd.mjs');
            const {computeRdfWindows}=await import('/structure/rdf.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            const source={format:'xyz',count:7,trajectory:true,getFrame(i){
                const atom=(id,element,x)=>({id,element,position:[x,0,0]});
                const frame={step:i,explicitIds:true,units:'angstrom'};
                return kind==='rdf' ? {...frame,pbc:[true,true,true],cell:[[10,0,0],[0,10,0],[0,0,10]],
                    atoms:[atom(1,'He',0),atom(2,'Ne',[1,1,3,3,1,1,3][i])]}
                    : {...frame,pbc:[false,false,false],atoms:[atom(1,'He',i)]};
            },computeMsd:settings=>computeMsd(source,settings),computeRdf:settings=>computeRdfWindows(source,settings)};
            const save=async data=>{fixture.windowDat=data;};
            fixture.windowDat='';
            fixture.disposeWindow=mountWorkbench(host,{source,path:'synthetic-'+kind+'.xyz',sessionKey:'window-'+kind,
                initialFocus:{kind:'catalog',featureId:kind},onClose(){},onExportMsd:save,onExportAnalysis:(name,data)=>save(data)});
        },kind);
        await wait('seven frames for '+kind,'document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 7")');
        await wait('visible '+kind+' calculation','!!document.querySelector(".swb-'+kind+'[open] button[type=submit]")?.getClientRects().length');
    };
    const set=(selector,value)=>call((selector,value)=>{
        const node=document.querySelector(selector);
        node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));
    },selector,value);
    const text=selector=>call(s=>document.querySelector(s).textContent,selector);
    const language=language=>call(value=>window.rdtLocale.setLanguage(value),language);
    const narrow=async()=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:760,deviceScaleFactor:1,mobile:false});
        await call(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(1)))));
        return call(()=>{const body=document.querySelector('dialog[open] .rdt-result-body');return body.scrollWidth-body.clientWidth;});
    };
    const close=async()=>{
        await call(()=>{fixture.disposeWindow?.();delete fixture.disposeWindow;delete fixture.windowDat;});
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await language('zh-CN');
    };
    try {
        await open('rdf');
        await set('.swb-rdf input[placeholder="Li-O, Li-Li"]','He-Ne');
        await click('[data-rs=rdf-thirds]');
        await button('计算 RDF');
        await wait('RDF thirds','!!document.querySelector(".swb-rdf dialog[open] [data-rs=rdf-segment-stats] table")');
        const rdf='[data-rs=rdf-segment-stats]';
        assert.match(await text(rdf),/第一壳配位.*三段配位极差 0\.66667/);
        assert.deepEqual(await call(()=>[...document.querySelectorAll('[data-rs=rdf-segment-stats] tbody tr')]
            .map(row=>row.lastElementChild.textContent)),['0.57143','1','0.33333','0.5']);
        await button('导出 RDF DAT');
        assert.match(await cdp.eval('fixture.windowDat'),/segment CN span=0\.66/);
        await language('en');
        assert.match(await text(rdf),/not independent-sample errors.*First-shell CN.*Early.*Middle.*Late/);
        assert.match(await text('.swb-rdf dialog .swb-msd-selection'),/Overall.*Early.*Middle.*Late/);
        assert.ok(await narrow()<=1,'narrow RDF should not widen result body');
        await language('zh-CN');
        await call(()=>document.querySelector('.swb-rdf dialog').close());
        await call(()=>{
            const n=document.querySelectorAll('.swb-rdf form input[type=number]')[1];
            n.value='3';n.dispatchEvent(new Event('input',{bubbles:true}));
        });
        await button('计算 RDF');
        await wait('RDF insufficient','document.querySelector(".swb-rdf dialog[open] [data-rs=rdf-segment-stats]")?.textContent.includes("样本不足")');
        assert.doesNotMatch(await text(rdf),/三段配位极差/);
    } finally {await close();}
    try {
        await open('msd');
        await button('计算 MSD');
        await wait('MSD result','document.querySelector(".swb-msd-status")?.textContent.includes("1 条曲线")');
        await button('查看曲线');
        await click('[data-rs=msd-windows] summary');
        await call(()=>{const node=document.querySelectorAll('.swb-fit-controls input')[1];
            node.value='2';node.dispatchEvent(new Event('input',{bubbles:true}));});
        await set('[data-rs=msd-B-start]',2);await set('[data-rs=msd-B-end]',4);
        await set('[data-rs=msd-C-start]',4);await set('[data-rs=msd-C-end]',6);
        await button('比较斜率和残差');
        const msd='[data-rs=msd-window-stats]';
        assert.match(await text(msd),/斜率极差 8 .*对窗口敏感/);
        assert.deepEqual(await call(()=>[...document.querySelectorAll('[data-rs=msd-window-stats] tbody tr')]
            .map(row=>[...row.cells].map(cell=>cell.textContent))),[['A','3','2','0.4714'],['B','3','6','0.4714'],['C','3','10','0.4714']]);
        await button('导出选中曲线 DAT');
        const dat=await cdp.eval('fixture.windowDat');
        assert.match(dat,/C: 4 to 6 fs; n=3; origins=1 to 1; slope=10; RMSE=0\.47/);
        assert.doesNotMatch(dat,/D=|synthetic-msd/);
        await language('en');
        assert.match(await text(msd),/Window-sensitive/);
        assert.ok(await narrow()<=1,'narrow MSD should not widen result body');
        await set('[data-rs=msd-C-start]',5);
        assert.equal(await text(msd),'');
        await button('Compare slopes and residuals');
        assert.match(await text(msd),/C: Insufficient samples/);
    } finally {await close();}
    console.log('PASS: hand fixtures, bilingual narrow RDF thirds/first shell and manual MSD windows, slopes, residuals and DAT');
};
