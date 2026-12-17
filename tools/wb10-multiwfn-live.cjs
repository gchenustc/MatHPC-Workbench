'use strict';
module.exports=async({assert,cdp,click,wait,button,set,screenshot})=>{
    const q=JSON.stringify,shown=s=>wait(s,'!!document.querySelector('+q(s)+')?.getClientRects().length');
    const key=async(key,windowsVirtualKeyCode)=>{for(const type of ['keyDown','keyUp'])
        await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});};
    await cdp.send('Page.bringToFront');
    if(process.platform==='win32')await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.eval(`(()=>{
        fixture.mw={picks:0,zips:[],prompts:[]};
        window.rdtNative.pickLocal=()=>{fixture.mw.picks++;throw Error('unexpected picker');};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            const buf=new Uint8Array(bytes), view=new DataView(buf.buffer),files=[];
            let at=0;
            while(view.getUint32(at,true)===0x04034b50){
                const size=view.getUint32(at+18,true),n=view.getUint16(at+26,true);
                files.push(new TextDecoder().decode(buf.slice(at+30,at+30+n)));
                at+=30+n+view.getUint16(at+28,true)+size;
            }
            fixture.mw.zips.push({name,kind,files});
            return {path:'C:/synthetic/'+name};
        };
        window.confirm=message=>{fixture.mw.prompts.push(message);return true;};
    })()`);
    const hub=async()=>{
        await shown('#localResultsTools');await click('#localResultsTools');
        await shown('#localMultiwfn');await click('#localMultiwfn');await shown('.mw-examples[open]');
    };
    const close='[data-action=close-workbench]';
    for (const [i,id] of ['igmh','nci','polyyne','clf3','water'].entries()) {
        const en=i===1||i===3;
        await cdp.eval('window.rdtLocale.setLanguage('+q(en?'en':'zh-CN')+')');
        const narrow=i===2;
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:narrow?390:1440,height:narrow?660:938,deviceScaleFactor:1,mobile:false});
        if(i===0){
            await hub();await key('Escape',27);await wait('dismissed','!document.querySelector(".mw-examples")');
        }
        if(i===3){
            await click('#sidebar [data-nav=features]');await shown('#featureSearch');
            await cdp.eval('(()=>{const s=document.querySelector("#featureSearch");s.value="Multiwfn";s.dispatchEvent(new Event("input",{bubbles:true}));})()');
            const card='[data-feature=multiwfn]';
            await shown(card+' summary');await click(card+' summary');
            await shown('[data-multiwfn-examples]');await click('[data-multiwfn-examples]');await shown('.mw-examples[open]');
        }else await hub();
        await wait('translated example title','document.querySelector("#mw-example-heading").textContent==='+q(en?'Multiwfn examples':'Multiwfn 示例'));
        assert.equal(await cdp.eval('document.activeElement.dataset.mwExample'),'water');
        assert.equal(await cdp.eval('document.querySelector(".mw-examples").scrollWidth>document.querySelector(".mw-examples").clientWidth+1'),false);
        if(i<2)await screenshot('wb10-examples-'+(en?'en':'zh'),'.mw-examples');
        await click('[data-mw-example='+id+']');
        const save='[data-mw-save='+id+']';
        await shown(save);
        const inspect='document.querySelector('+q(save)+').closest("details")';
        assert.ok(await cdp.eval(inspect+'.open'));
        if(i<2){
            assert.match(await cdp.eval(inspect+'.innerText'),i===0?/δg_inter/:/RDG/);
            await screenshot('wb10-grid-'+(en?'en':'zh'),null,true);
        }else assert.equal(await cdp.eval(inspect+'.querySelector("tbody").rows.length'),[16,4,3][i-2]);
        assert.equal(await cdp.eval('hasUnsavedGeneratedStructure()'),false);
        await click(save);await wait('ZIP ready','fixture.mw.zips.length==='+String(i+1));
        const result=await cdp.eval('fixture.mw.zips.at(-1)');
        assert.equal(result.kind,'materials');assert.equal(result.name,'Multiwfn-'+id+'.zip');
        assert.equal(result.files.length,[4,4,3,3,11][i]);
        assert.equal(result.files[0],id+'.xyz');assert.equal(result.files.at(-1),'README.txt');
        if(id==='water'){
            await set('原子序号（从 1 开始）',1);await button('选择');
            await set('X',.2);await button('预览原子修改');await button('应用修改');
            assert.equal(await cdp.eval('hasUnsavedGeneratedStructure()'),true);
            await click(save);await wait('unedited example archive','fixture.mw.zips.length===6');
            assert.equal(await cdp.eval('hasUnsavedGeneratedStructure()'),true);
        }
        await click(close);await wait('sample closed','!document.querySelector(".swb")');
        assert.equal(await cdp.eval('fixture.mw.prompts.length'),id==='water'?1:0);
        console.log('Multiwfn example checked',id,result.files);
    }
    assert.equal(await cdp.eval('fixture.mw.picks'),0);
};
