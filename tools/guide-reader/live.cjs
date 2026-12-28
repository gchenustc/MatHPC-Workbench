'use strict';
// Build the guide first, then set RDT_GUIDE_READER_ONLY=1 and RDT_GUIDE_DIR
// before running node tools/test_structure_live.js <Chromium>.
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

module.exports=async function checkReader(cdp,until) {
    const dir=process.env.RDT_GUIDE_DIR, captures=process.env.RDT_DOC_SCREENSHOTS;
    assert.ok(dir,'set RDT_GUIDE_DIR to the generated offline handbook');
    const evaluate=expr=>cdp.eval(expr);
    const wait=expr=>until(expr,()=>evaluate(expr));
    const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    const key=async (key,code=key)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:key==='Enter'?13:27,
                ...(key==='Enter'&&type==='keyDown'?{text:'\r',unmodifiedText:'\r'}:{})});
    };
    async function viewport(width,height) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await evaluate('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))');
    }
    async function open(lang,id) {
        const href='#'+lang+'/'+id;
        await evaluate('location.hash='+JSON.stringify(href));
        await wait('active==='+JSON.stringify(id)+'&&lang==='+JSON.stringify(lang));
    }
    async function snap(label) {
        if(!captures)return;
        const {data}=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        await fs.mkdir(captures,{recursive:true});
        await fs.writeFile(path.join(captures,'guide-'+label+'.png'),Buffer.from(data,'base64'));
    }
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    const ids=['calculation-input-builders','energy-290','compare','view','calculation-review-281','terminal'];
    const route='workbench-256';
    for(const [lang,name] of [['zh','中文手册.html'],['en','English.html']]) {
        const file=path.resolve(dir,name);
        await fs.access(file);
        await cdp.send('Page.navigate',{url:pathToFileURL(file).href});
        await wait('location.hash==="#'+lang+'/'+route+'"&&document.querySelectorAll(".atlas-card").length===6');
        await evaluate('document.fonts.ready.then(()=>true)');
        assert.deepEqual(await evaluate('[...document.querySelectorAll(".atlas-go")].map(a=>a.hash.split("/")[1])'),ids);
        assert.equal(await evaluate('document.querySelectorAll(".steps tbody tr").length'),4);
        for(const [w,h] of [[1440,940],[1024,768],[720,540],[390,844],[320,620]]) {
            await viewport(w,h);
            assert.deepEqual(await evaluate(`[...document.querySelectorAll('html,.atlas-go,.atlas-hero,.atlas-card,.bar')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className||x.nodeName)`),[],lang+' atlas fits '+w);
            if(w===1440||w===390)await snap(lang+'-'+w);
        }
        await viewport(1280,850);
        await evaluate('document.querySelector(".atlas-check summary").focus()');
        assert.equal(await evaluate('document.activeElement.matches(".atlas-check summary")'),true);
        await key('Enter');
        await wait('document.querySelector(".atlas-check").open');
        await key('Enter');
        await wait('!document.querySelector(".atlas-check").open');
        for(const id of ids) {
            await click('.atlas-go[href="#'+lang+'/'+id+'"]');
            await wait('active==="'+id+'"&&!!document.querySelector("#content h1")');
            await open(lang,'task-atlas');
        }
        await click('#lang');
        await wait('lang!=="'+lang+'"&&active==="task-atlas"');
        await click('#lang');
        await wait('lang==="'+lang+'"&&active==="task-atlas"');
        await click('#find');
        await evaluate('var inputField=document.getElementById("query");inputField.value="τT";inputField.dispatchEvent(new Event("input"));true');
        await wait('!!document.querySelector(\'#matches a[href$="/potential-md-guide"]\')');
        await click('#matches a[href$="/potential-md-guide"]');
        await wait('active==="potential-md-guide"&&!document.querySelector("dialog[open]")');
        await open(lang,'potential-checks');
        assert.equal(await evaluate('document.querySelectorAll(".barline").length'),4);
        await open(lang,'potential-legacy-guide');
        await evaluate('Promise.all([...document.querySelectorAll("article img")].map(img=>{img.loading="eager";return img.decode()})).then(()=>true)');
        assert.equal(await evaluate('document.querySelectorAll("article img").length'),2);
        await click('article .view');
        await wait('document.getElementById("photoDialog").open');
        await key('Escape');
        await wait('!document.getElementById("photoDialog").open');
        assert.deepEqual(await evaluate('performance.getEntriesByType("resource").filter(x=>/^https?:/.test(x.name)).map(x=>x.name)'),[]);
        console.log('Offline guide',lang,'passed both launch and navigation checks');
    }
    assert.deepEqual(cdp.errors,[]);
};