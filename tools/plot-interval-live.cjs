'use strict';

module.exports=async function intervalLive({assert,lang,exec,wait,no,press,cdp}){
    const root='.rs-studio',child='.rs-interval';
    const click=k=>press(k,root),sub=k=>press('interval-'+k,child);
    const get=(k,attr='textContent')=>exec((k,attr)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[attr],k,attr);
    const ready=()=>wait('interval plot ready','document.querySelector(".rs-interval[open] img")?.naturalWidth>0');
    async function apply(o,invalid=false){
        const src=await exec(o=>{
            const old=document.querySelector('.rs-studio img').src;
            for(const [k,v] of Object.entries(o)){
                const input=document.querySelector('.rs-studio [data-rs="'+k+'"]');
                if(input.type==='checkbox')input.checked=v;
                else input.value=v;
                input.dispatchEvent(new Event('input',{bubbles:true}));
                input.dispatchEvent(new Event('change',{bubbles:true}));
            }
            return old;
        },o);
        const image='document.querySelector(".rs-studio img")';
        await wait('interval re-render',invalid?image+'.hidden':'!'+image+'.hidden&&'+image+'.src!=='+JSON.stringify(src));
    }
    async function selectSeries(value){
        await exec(value=>{
            const s=document.querySelector('.rs-interval [data-rs=interval-series]');
            s.value=value;s.dispatchEvent(new Event('change',{bubbles:true}));
        },value);
    }
    async function svg(selector){
        return exec(async selector=>{
            const img=document.querySelector(selector+' img');
            await img.decode();
            return window.plotPreviewBlobs.get(img.src).text();
        },selector);
    }
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.intervalSaved={};
            const text='# units: ps,K,GPa,eV\nTime,T,P,E\n0,300,2,1\n1,320,4,2\n2,312,6,3\n3,310,8,4\n2,314,3,5\n1,304,2,6\n0,310,1,7\n';
            showNumericTable(document,'interval.csv',{text},result=>{
                window.intervalSaved[result.format]=result;
                if(window.intervalReceipt)return window.intervalReceipt;
                return {cancelled:result.format==='dat'&&window.intervalCancel};
            });
            const p=document.querySelector('.rs-studio');
            p.querySelectorAll('[data-rs=series-visible]')[1].click();
            p.querySelector('[data-rs=references]').open=true;
        });
        await click('split-axes');await click('band-add');
        await apply({'reference-lo':0,'reference-hi':3,rmin:2,rmax:7});
        const original=await svg(root);
        await click('band-stats');await ready();
        assert.equal(await get('interval-series','length'),2);
        assert.equal(await get('interval-n'),'7');assert.equal(await get('interval-runs'),'2');
        assert.equal(await get('interval-fit','hidden'),true);
        assert.equal(await get('interval-errors','hidden'),true);
        assert.match(await get('interval-reason'),en?/Inspect runs/:/逐段查看/);
        await selectSeries(1);await ready();
        assert.equal(await get('interval-side'),en?'Right Y':'右轴');
        assert.equal((await get('interval-series')).match(/GPa/g)?.length,1);
        assert.equal(await get('interval-max'),'8');assert.equal(await get('interval-min'),'1');
        assert.doesNotMatch(await svg(child),/Linear fit|线性拟合/);
        await sub('save');
        const whole=await exec(async()=>{
            const {readPlotTable}=await import('/structure/plot-data.mjs');
            const {text,blob,kind}=window.intervalSaved.dat;
            const result=readPlotTable(text);
            return [kind,text===await blob.text(),Array.from(result.hard),result.names,result.units.slice(0,2)];
        });
        assert.deepEqual(whole,['plot-interval',true,[0,0,0,0,1,0,0],['x','y','break_before','sample','run'],['ps','GPa']]);
        await sub('scope');await ready();
        assert.equal(await get('interval-n'),'4');
        assert.equal(await get('interval-slope'),'2 GPa / ps');assert.equal(await get('interval-r2'),'1');
        assert.equal(await get('interval-errors','open'),false);
        await sub('errors-toggle');
        await wait('expanded fit errors','!!document.querySelector(".rs-interval [data-rs=interval-rmse]")');
        assert.equal(await get('interval-rmse'),'0 GPa');
        assert.equal(await get('interval-slope-se'),'0 GPa / ps');
        assert.equal(await get('interval-df'),'2');
        assert.match(await svg(child),en?/Linear fit/:/线性拟合/);
        await sub('next');await ready();
        assert.equal(await get('interval-slope'),'1 GPa / ps');assert.equal(await get('interval-n'),'3');
        assert.equal(await get('interval-df'),'1');
        assert.equal(await get('interval-next','disabled'),true);
        await sub('residual');await ready();
        assert.match(await svg(child),en?/Residual/:/残差/);
        assert.equal(await get('interval-locate','hidden'),true);
        assert.equal(await get('interval-point','hidden'),true);
        await exec(()=>{window.intervalCancel=true;});await sub('save');
        await wait('interval cancellation','/Cancel|取消/.test(document.querySelector("[data-rs=interval-status]").textContent)');
        assert.match(await exec(()=>window.intervalSaved.dat.text),/linear_fit\tresidual\n2\t3\t0\t5\t2\t3\t0/);
        assert.equal(await get('interval-save','disabled'),false);
        for(const [receipt,pattern] of [[{canceled:true},en?/Cancelled/:/取消/],[{error:'full'},en?/Export failed/:/导出失败/],
            [{downloadRequested:true,path:'run.svg'},en?/browser/:/浏览器/],[{path:'run.svg'},en?/figure saved/:/已保存区间图/]]){
            await exec(receipt=>{window.intervalReceipt=receipt;},receipt);
            await sub('svg');assert.match(await get('interval-status'),pattern);
            assert.equal(await get('interval-save','disabled'),false);
        }
        await exec(()=>{delete window.intervalReceipt;});
        const overflow=await exec(()=>[...document.querySelectorAll('.rs-interval,.rs-interval .rs-main,.rs-interval .rs-head,.rs-interval-layout,.rs-interval-summary')]
            .filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className));
        assert.deepEqual(overflow,[]);
        await sub('prev');await sub('scope');
        assert.equal(await get('interval-runs'),'2');
        assert.equal(await get('interval-errors','open'),false);
        assert.equal(await exec(()=>!!document.querySelector('.rs-interval [data-rs=interval-df]')),false);
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await no(child);assert.equal(await svg(root),original);
        await apply({'reference-axis':'y'});assert.equal(await get('band-stats','hidden'),true);
        await apply({'reference-axis':'x','reference-show':false});
        assert.equal(await get('band-stats','disabled'),true);
        await apply({'reference-show':true,'reference-lo':4,'reference-hi':3},true);
        assert.equal(await get('band-stats','disabled'),true);
        // The button must recover on the keystroke, before the 90 ms preview.
        assert.equal(await exec(()=>{
            const panel=document.querySelector('.rs-studio');
            const n=panel.querySelector('[data-rs=reference-lo]');
            n.value='1.25';n.dispatchEvent(new Event('input',{bubbles:true}));
            return panel.querySelector('[data-rs=band-stats]').disabled;
        }),false);
        await apply({'reference-lo':1.25,'reference-hi':1.75});await click('band-stats');
        assert.equal(await get('interval-n'),'0');assert.equal(await get('interval-save','disabled'),true);
        assert.equal(await get('interval-chart','hidden'),true);
        await press('close',child);await no(child);
        await apply({'reference-lo':0,'reference-hi':3});
        await exec(()=>{document.querySelector('.rs-studio [data-rs=format]').value='zip';});
        await click('save-figure');await wait('archive ready','!!window.intervalSaved.zip');
        await click('close');await no(root);
        await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const {model,settings}=await readPlotArchive(await window.intervalSaved.zip.blob.arrayBuffer());
            const p=showFigureStudio(document,model,null,document.body,settings);
            p.querySelector('[data-rs=references]').open=true;
            p.querySelector('[data-rs=reference]').open=true;
            delete window.intervalSaved;delete window.intervalCancel;
        });
        await click('band-stats');await ready();
        assert.equal(await get('interval-save','disabled'),true);
        assert.equal(await get('interval-n'),'7');assert.equal(await get('interval-runs'),'2');
        await press('close',child);await no(child);await click('close');await no(root);

        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='# units: ps,GPa\nTime,Pressure\n-2,-3\n-1,-2\n0,2\n1,4\n2,9';
            showNumericTable(document,'trend.csv',{text},r=>{window.fitSaved=r;return true;});
            document.querySelector('.rs-studio [data-rs=references]').open=true;
        });
        await click('band-add');await apply({'reference-lo':-2,'reference-hi':2});
        await click('band-stats');await ready();await sub('errors-toggle');
        await wait('fit diagnostic values','!!document.querySelector(".rs-interval [data-rs=interval-slope-se]")');
        assert.equal(await get('interval-errors-toggle'),en?'Fit errors':'拟合误差');
        assert.equal(await get('interval-rmse'),'0.8944272 GPa');
        assert.equal(await get('interval-residual-sd'),'1.154701 GPa');
        assert.equal(await get('interval-slope-se'),'0.3651484 GPa / ps');
        assert.equal(await get('interval-df'),'3');
        assert.match(await get('interval-errors'),en?/equal variance/:/方差相同/);
        await sub('save');
        assert.match(await exec(()=>window.fitSaved.text),/# residual_df=3 rmse=0\.8944\S+ residual_sd=1\.1547\S+ slope_se=0\.36514/);
        await sub('residual');await ready();
        assert.equal(await get('interval-errors','open'),true);
        const plain=await svg(child);
        assert.equal(await get('interval-locate','hidden'),false);
        assert.equal(await get('interval-point','hidden'),true);
        await sub('locate');await ready();
        assert.equal(await get('interval-point','hidden'),false);
        assert.match(await get('interval-values'),/#1X  -2 \(ps\)Y  -3 \(GPa\).*\+1 \(GPa\)/);
        assert.match(await get('interval-tie'),/1\/4/);
        const located=await svg(child);
        assert.match(located,en?/Sample #1/:/样本 #1/);
        await sub('svg');
        assert.equal(await exec(()=>window.fitSaved.text),located);
        await sub('tie');await ready();
        assert.match(await get('interval-values'),/#2X  -1 \(ps\)Y  -2 \(GPa\).*-1 \(GPa\)/);
        assert.match(await svg(child),en?/Sample #2/:/样本 #2/);
        await sub('save');
        assert.match(await exec(()=>window.fitSaved.text),/# max_abs_residual_sample=2 signed_residual=-\S+ tied_samples=4/);
        await sub('locate');await ready();
        assert.equal(await svg(child),plain);
        await sub('locate');await sub('residual');await ready();
        assert.equal(await get('interval-point','hidden'),true);
        assert.equal(await get('interval-locate','hidden'),true);
        await sub('save');
        assert.doesNotMatch(await exec(()=>window.fitSaved.text),/max_abs_residual/);
        await sub('errors-toggle');
        assert.equal(await get('interval-errors','open'),false);
        await press('close',child);await no(child);await click('close');await no(root);
        await exec(()=>{delete window.fitSaved;});

        // A seven-digit X origin can move the fitted line by an entire
        // sample. Use the same band to compare a near-cancelling integral.
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='# units: ps,GPa,GPa\nTime,Trend,Signal\n100000000,0,2\n100000001,1,1\n100000002,3,1e-12\n100000003,5,-1\n100000004,9,2';
            showNumericTable(document,'offset.csv',{text},r=>{window.fitSaved=r;return true;});
            const p=document.querySelector('.rs-studio');
            p.querySelectorAll('[data-rs=series-visible]')[1].click();
            p.querySelector('[data-rs=references]').open=true;
        });
        await click('band-add');await apply({'reference-lo':100000001,'reference-hi':100000003});
        await click('band-stats');await ready();
        assert.equal(await get('interval-n'),'3');
        assert.equal(await get('interval-formula'),'Y ≈ 1 + 2 × (X − 100000001)');
        await sub('save');
        assert.match(await exec(()=>window.fitSaved.text),/x0=100000001 a=1 b=2 R2=1/);
        await sub('svg');
        const trend=await svg(child);
        assert.equal(await exec(()=>window.fitSaved.text),trend);
        assert.match(trend,en?/Linear fit/:/线性拟合/);
        await selectSeries(1);await sub('area');await ready();
        assert.equal(await get('area-net','title'),'1e-12');
        await sub('save');
        assert.match(await exec(()=>window.fitSaved.text),/100000003\t-1\t0\t4\t1\t0\t-1\t1e-12\n$/);
        await sub('svg');
        assert.match(await exec(()=>window.fitSaved.text),/1e-12 GPa · ps/);
        await press('close',child);await no(child);await click('close');await no(root);
        await exec(()=>{delete window.fitSaved;});

        // A short return contributes two points. Both need to survive as one
        // measured run before and after reopening the exported figure.
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='row,y,sweep\n1,0,0\n2,1,1\n3,2,2\n4,3,1\n5,4,0\n6,5,1\n7,6,2';
            showNumericTable(document,'short-sweeps.csv',{text},r=>{window.sweepSaved=r;return true;});
            document.querySelector('.rs-studio [data-rs=references]').open=true;
        });
        // Reuse the visible Y style, but get draw breaks from the new X.
        await apply({'table-axis':2});
        assert.equal(await get('table-axis','value'),'2');
        await click('band-add');await apply({'reference-lo':-1,'reference-hi':3});
        for(const reopened of [false,true]){
            await click('band-stats');await ready();
            assert.equal(await get('interval-n'),'7');
            assert.equal(await get('interval-runs'),'3');
            const turn=()=>exec(()=>{
                const c=document.querySelector('.rs-interval [data-rs=interval-share-turn]');
                return [!!c.getClientRects().length,c.checked,c.parentElement.textContent];
            });
            assert.deepEqual((await turn()).slice(0,2),[false,false]);
            await sub('scope');await ready();
            assert.equal(await get('interval-n'),'3');
            assert.deepEqual((await turn()).slice(0,2),[false,false]);
            await sub('next');await ready();
            assert.equal(await get('interval-n'),'2');
            assert.equal(await get('interval-mean'),'3.5');
            assert.equal(await get('interval-fit','hidden'),true);
            assert.match(await get('interval-reason'),en?/three points/:/3 个点/);
            assert.deepEqual(await turn(),[true,false,en?'Include turn #3':'计入折返点 #3']);
            await sub('share-turn');await ready();
            assert.equal(await get('interval-n'),'3');
            assert.equal(await get('interval-slope'),'-1');
            assert.equal(await get('interval-mean'),'3');
            assert.match(await get('interval-observed'),en?/Includes turn #3/:/含折返点 #3/);
            assert.match(await svg(child),en?/Includes turn #3/:/含折返点 #3/);
            await sub('residual');await ready();
            assert.match(await svg(child),en?/Includes turn #3/:/含折返点 #3/);
            if(!reopened){
                await sub('save');
                const dat=await exec(()=>window.sweepSaved.text);
                assert.match(dat,/# shared_turn_sample=3 from_run=1/);
                assert.deepEqual(dat.trim().split('\n').filter(l=>!l.startsWith('#')).map(l=>l.split('\t').map(Number)),
                    [[2,2,0,3,2,2,0],[1,3,0,4,2,3,0],[0,4,0,5,2,4,0]]);
            }
            await sub('area');await ready();
            assert.equal(await get('area-net'),'6');
            await sub('share-turn');await ready();
            assert.equal(await get('area-net'),'3.5');
            await sub('stats');await ready();
            assert.equal(await get('interval-n'),'2');
            await sub('share-turn');await ready();
            await sub('next');await ready();
            assert.deepEqual(await turn(),[true,false,en?'Include turn #5':'计入折返点 #5']);
            assert.equal(await get('interval-mean'),'5.5');
            assert.equal(await get('interval-next','disabled'),true);
            await sub('share-turn');await ready();
            assert.equal(await get('interval-slope'),'1');
            await sub('scope');await ready();
            assert.equal(await get('interval-n'),'7');
            assert.equal(await get('interval-mean'),'3');
            assert.deepEqual((await turn()).slice(0,2),[false,false]);
            await press('close',child);await no(child);
            if(!reopened){
                await exec(()=>{document.querySelector('.rs-studio [data-rs=format]').value='zip';});
                await click('save-figure');await wait('sweep archive','window.sweepSaved?.format==="zip"');
            }
            await click('close');await no(root);
            if(!reopened)assert.deepEqual(await exec(async()=>{
                const {readPlotArchive}=await import('/structure/plot-package.mjs');
                const {showFigureStudio}=await import('/structure/figure-studio.mjs');
                const {model,settings}=await readPlotArchive(await window.sweepSaved.blob.arrayBuffer());
                delete window.sweepSaved;
                const panel=showFigureStudio(document,model,null,document.body,settings);
                panel.querySelector('[data-rs=references]').open=true;
                panel.querySelector('[data-rs=reference]').open=true;
                const [{x,y,gaps}]=model.curves;
                return [[...x],[...y],[...gaps]];
            }),[[0,1,2,1,0,1,2],[0,1,2,3,4,5,6],[0,0,0,1,0,1,0]]);
        }
    }
    console.log('PASS two-step forward and return scans, optional shared turns, slope, area, DAT, SVG and exact ZIP reopen');
    console.log('PASS interval stats, fitted runs, residuals, dual axes, DAT, cancellation, Escape, clipped and empty bands, ZIP reopen in both languages');
};
