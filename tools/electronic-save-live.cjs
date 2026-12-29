'use strict';
// Real analysis components, synthetic spectra, controlled save replies.
module.exports=async({assert,call})=>{
    const result=await call(async()=>{
        const {mountElectronic}=await import('/structure/vasp-electronic-view.mjs');
        const host=document.createElement('div');document.body.append(host);
        const locale=window.rdtLocale,original=locale.language;
        locale.setLanguage('zh-CN');
        const get=q=>host.querySelector(q);
        const note=q=>get(q+' .swb-table-save');
        const buttons=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
        const tick=()=>new Promise(resolve=>setTimeout(resolve,12));
        const waitFor=async condition=>{
            for(let n=0;n<200;n++){if(condition())return;await tick();}
            throw Error('Waiting for DAT controls: '+get('.vout-status')?.textContent);
        };
        const writes=[];
        let reply,finish;
        const saveData=async(kind,body)=>{
            writes.push([kind,body]);
            if(reply==='hold')return new Promise(resolve=>{finish=resolve;});
            if(reply==='reject')throw Error('quota exceeded');
            return reply;
        };
        const load=async type=>{
            if(type==='kpoints')return {kind:'grid'};
            if(type==='dos')return {nions:1,spin:1,energy:[-1,0,1],density:[[1,2,1]],fermi:0};
            if(type==='band')return {spin:1,nk:3,nb:2,points:[[0,0,0,1],[.2,0,0,1],[.4,0,0,1]],
                energies:[[-1,1,-.8,.8,-1,1]],occupations:[[1,0,1,0,1,0]]};
            throw Error('Optional synthetic input absent');
        };
        const dispose=mountElectronic(host,{folder:'/receipts',initial:{dos:'/A/DOSCAR',band:'/A/EIGENVAL'},
            resolve:v=>v,load,close(){},saveData,saveChart:async()=>{}});
        const reads=()=>get('.vout-status').textContent;
        const footer='.electronic-chart > .rdt-result-footer',grid='.electronic-dos-grid';
        const save=async(button,selector,value)=>{
            const count=writes.length;
            reply=value;button.click();await tick();
            if(writes.length!==count+1)throw Error('Disabled or duplicate export: '+button.textContent+' '+reads());
            const status=note(selector);
            return {message:status?.textContent||reads(),error:!!status?.classList.contains('swb-error')};
        };
        try{
            const reload=buttons('读取数据');
            await waitFor(()=>!reload.disabled);
            const peer='.electronic-band-compare';
            get(peer+' input').value='/B/EIGENVAL';get(peer).open=true;reload.click();
            await waitFor(()=>!reload.disabled);
            const before=reads(),dos=buttons('导出 DOS DAT');
            const browser=await save(dos,footer,{downloadRequested:true,path:'never-saved.dat'});
            const after=reads(),firstBody=writes[0][1];
            const saved=await save(dos,footer,{path:'/private-folder/result.dat'});
            const identical=firstBody===writes.at(-1)[1];
            const band=await save(buttons('导出能带 DAT'),footer,{ok:false});
            const origin=await save(buttons('保存 Origin DAT'),footer,undefined);
            const compare=await save(buttons('导出能带对比 DAT'),peer,{canceled:true});
            const gridCancel=await save(get('[data-rs=dos-grid-save]'),grid,{cancelled:true});
            const gridFail=await save(get('[data-rs=dos-window-save]'),grid,'reject');
            const ranges='.electronic-integrals';
            get(ranges).open=true;
            const integralButton=buttons('导出 DOS 积分 DAT');
            await waitFor(()=>!integralButton.disabled);
            const integral=await save(integralButton,ranges,{saved:false});
            const pending=await save(dos,footer,'hold');
            const count=writes.length;
            dos.click();buttons('导出能带 DAT').click();await tick();
            const once=count===writes.length;
            const lower=get('.electronic-toolbar input[type=number]');
            lower.value='-0.4';lower.dispatchEvent(new Event('input',{bubbles:true}));
            finish({path:'snapshot.dat'});await tick();
            await waitFor(()=>!dos.disabled);
            const changed=note(footer)?.textContent;
            locale.setLanguage('en');await tick();
            const translated=note(footer)?.textContent;
            locale.setLanguage('zh-CN');await tick();
            await save(dos,footer,'hold');
            const old=finish,path=get('.electronic-files input[placeholder^="DOSCAR"]');
            path.value='/new/DOSCAR';path.dispatchEvent(new Event('input',{bubbles:true}));
            reload.click();await waitFor(()=>!reload.disabled);
            const next=await save(dos,footer,{path:'current.dat'}),current=reads();
            old({error:'late old failure'});await tick();
            const stable=reads()===current&&note(footer)?.textContent===next.message;
            return {before,after,browser,identical,saved,band,origin,compare,gridCancel,gridFail,integral,
                pending,once,changed,translated,next,stable,kinds:[...new Set(writes.map(w=>w[0]))]};
        }finally{dispose();host.remove();locale.setLanguage(original);}
    });
    assert.match(result.browser.message,/已请求下载/);
    assert.equal(result.before,result.after);
    assert.match(result.saved.message,/已保存.*result\.dat/);
    assert.doesNotMatch(JSON.stringify(result),/private-folder|never-saved|late old failure/);
    assert.ok(result.identical);
    for(const receipt of [result.integral,result.band,result.gridFail])assert.ok(receipt.error);
    assert.match(result.gridFail.message,/quota exceeded/);
    assert.match(result.origin.message,/未确认写入/);
    for(const receipt of [result.gridCancel,result.compare])assert.match(receipt.message,/已取消导出/);
    assert.ok(result.once);
    assert.match(result.pending.message,/正在导出/);
    assert.match(result.changed,/snapshot\.dat.*后续修改/);
    assert.match(result.translated,/snapshot\.dat.*Later edits/);
    assert.match(result.next.message,/current\.dat/);
    assert.ok(result.stable);
    assert.deepEqual(result.kinds,['dos','bands','dos-origin','bands-compare','dos-grid','dos-window','dos-integral']);
    console.log('PASS VASP DAT receipts, diagnostic isolation, edits, language switch and out-of-order replies');
};
