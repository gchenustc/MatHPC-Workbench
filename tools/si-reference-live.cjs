'use strict';
// RDT_ROUND2_SI_ONLY=1 node tools/test_structure_live.js <Chromium>
// NIST SRM 640f public case, synthetic loopback service and in-memory saves.
module.exports = async function silicon({cdp,f,wait,nav,assert,click}) {
    const start = f.calls.length;
    const visible = s => wait(s,'!!document.querySelector('+JSON.stringify(s)+')?.offsetWidth');
    async function press(s) { await visible(s); await click(s); }
    const change = (scope,name,value) => cdp.eval('('+((selector,value) => {
        const field = document.querySelector(selector);
        if (!field?.offsetWidth || field.disabled) throw Error('Unavailable input: '+selector);
        field.value=value;
        for (const event of ['input','change']) field.dispatchEvent(new Event(event,{bubbles:true}));
        if (field.value!==String(value)) throw Error('Input changed: '+selector);
    })+')(...'+JSON.stringify([scope+' [name='+name+']',value])+')');
    await visible('#downloadsHome');
    await nav('本地');
    await press('#localStructureTools');
    await press('#localStructureHub[open] #localNewStructure');
    const editor='.swb-new-structure';
    await visible(editor+' [name=group]');
    await change(editor,'group',227);
    await change(editor,'hall',526);
    await change(editor,'a',5.431144);
    await press(editor+' [data-action=match-setting]');
    await press(editor+' [data-action=add-site]');
    await change(editor,'element','Si');
    for (const key of ['x','y','z']) await change(editor,key,'1/8');
    await press(editor+' [data-action=preview]');
    await press(editor+' [data-action=open]');
    await visible('.swb-canvas');
    await wait('8 silicon atoms','document.querySelector(".swb-frame-label")?.textContent.includes("8")');
    await press('.swb [role=tab]:nth-child(4)');
    await press('.swb-analysis-navigation [data-section=structure]');
    await press('.swb-analysis-links [data-work-tool=powder-xrd]');
    const xrd='.swb-powder-xrd';
    const run=xrd+' [data-action=simulate-xrd]';
    const rows=() => cdp.eval('[...document.querySelectorAll("[data-role=xrd-peaks] tbody tr")].map(r=>[r.dataset.hkl,r.cells[0].textContent,r.cells[3].textContent])');
    const status=() => cdp.eval('document.querySelector("[data-role=xrd-status]").textContent');
    await visible(run);
    await change(xrd,'xrdWavelength',1.5405929);
    await change(xrd,'xrdMin',25);
    await change(xrd,'xrdMax',140);
    await press(run);
    const peaks=await rows();
    assert.equal(peaks.length,11,await status());
    assert.deepEqual(peaks[6],['5,1,1','94.947','32']);
    await press(xrd+' [data-action=export-xrd]');
    await wait('peak TSV saved to mock bridge','window.fixture.saves.length===1');
    const text=await cdp.eval('window.fixture.saves[0].text');
    assert.equal(text.trim().split('\n').filter(s=>/^\d+\./.test(s)).length,11);
    assert.match(text,/\(3 3 3\)/);
    await change(xrd,'xrdMin',127.2);
    await change(xrd,'xrdMax',128.2);
    await press(run);
    assert.deepEqual(await rows(),[['6,2,0','127.535','24']],await status());
    await change(xrd,'xrdMax',128.199999);
    await press(run);
    assert.deepEqual(await rows(),[]);
    assert.match(await status(),/至少 1°|at least 1°/);
    // App startup can asynchronously prewarm the mock service (no-op in this harness).
    assert.deepEqual(f.calls.slice(start).filter(c=>c.args?.server && c.action!=='prewarm'),[]);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS SRM 640f Si: 8-atom cell, 11 lines, in-memory TSV, (620) in decimal 1 degree window and rejection below 1 degree.');
};
