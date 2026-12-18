'use strict';
// Read-only synthetic local workspace with a real Edge renderer. The Electron
// native file picker is fixture-backed by test_structure_live, not asserted.
module.exports=async({assert,cdp,click,wait,fs,path,demo,localTaskSelection})=>{
    const loc=value=>JSON.stringify(value);
    const elem=s=>'document.querySelector('+loc(s)+')';
    const visible=s=>wait(s,'!!'+elem(s)+'?.getClientRects().length');
    const notice=s=>cdp.eval(elem(s)+'?.textContent');
    const key=async(key,code,modifiers=0,text)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,modifiers,
            windowsVirtualKeyCode:key==='Enter'?13:key==='k'?75:key==='Escape'?27:0,
            ...(type==='keyDown'&&text?{text,unmodifiedText:text}:{})});
    };
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:false});
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await click('#localInputWorkflows');
    await visible('[data-input-workflows="true"]');
    for(const id of ['optimization','electronic','dynamics','specialty','shared'])await visible('#fc-group-'+id);
    assert.equal(await cdp.eval('document.querySelectorAll("[data-input-capability]").length'),30);
    assert.match(await notice('#fc-group-dynamics'),/Dynamics/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('same task group update',elem('#fc-group-dynamics')+'.textContent.includes("动力学")');
    await click('#sidebar [data-nav=local]');await visible('#localResultsTools');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await key('k','KeyK',2);await visible('.rdt-quick[open]');
    await cdp.send('Input.insertText',{text:'Check results against input'});
    const visibleQuick='document.getElementById(document.querySelector(".rdt-quick input")?.getAttribute("aria-activedescendant"))';
    await wait('receipt action highlighted',visibleQuick+'?.textContent.includes("Check results against input")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('same receipt action highlighted after language change',visibleQuick+'?.textContent.includes("从输入核对结果")');
    await key('Enter','Enter',0,'\r');
    const sheet='[data-wb11-flow=receipt][open]';
    await visible(sheet);
    assert.match(await notice(sheet+' h2'),/从输入核对结果/);
    assert.equal(await cdp.eval('document.activeElement.closest("[data-wb11-flow]")?.dataset.wb11Flow'),'receipt');
    const receipt={format:'mathpc-run-receipt',schema:1,engine:'vasp',runId:'01'.repeat(16),inputs:['INCAR'],requirements:['POTCAR'],outputs:['OUTCAR']};
    const manifest=path.join(demo,'wb11-receipt.json');
    await fs.writeFile(manifest,JSON.stringify(receipt),{flag:'wx'});
    await cdp.send('DOM.enable');
    const root=(await cdp.send('DOM.getDocument')).root.nodeId;
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root,selector:sheet+' input[type=file]'});
    await cdp.send('DOM.setFileInputFiles',{nodeId,files:[manifest]});
    await wait('receipt loaded',elem(sheet)+'?.textContent.includes('+loc(receipt.runId)+')');
    await localTaskSelection(['OUTCAR']);
    await cdp.eval('Array.from('+elem(sheet)+'.querySelectorAll("button")).find(x=>x.textContent==="选择结果文件…").click()');
    await visible(sheet+' [data-receipt-status]');
    assert.ok(['recognized','incomplete'].includes(await cdp.eval(elem(sheet+' [data-receipt-status]')+'.dataset.receiptStatus')));
    assert.match(await notice(sheet),/不能确认同源/);
    assert.equal(await cdp.eval('document.querySelector("[data-feature=wb11-result-audit]")===null'),true);
    assert.equal(await cdp.eval('document.querySelector(".rs-main")===null'),true,'read-only result check does not automatically launch analysis');
    await cdp.eval(elem(sheet)+'.close()');
    await wait('result dialog closed and listing settled','!document.querySelector("[data-wb11-flow=receipt]") && !document.querySelector(".local-desk").inert');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await key('k','KeyK',2);await visible('.rdt-quick[open]');
    await cdp.send('Input.insertText',{text:'Compare output across directories'});
    await wait('compare action selected',visibleQuick+'?.textContent.includes("Compare output across directories")');
    await key('Enter','Enter',0,'\r');
    await visible('[data-wb11-flow=batch][open]');
    assert.match(await notice('[data-wb11-flow=batch] h2'),/Compare output across directories/);
    assert.equal(await cdp.eval('[...document.querySelectorAll("[data-wb11-flow=batch] button")].every(b=>b.getBoundingClientRect().right<=innerWidth)'),true);
    await cdp.eval(elem('[data-wb11-flow=batch]')+'.close()');
    console.log('WB11 task hierarchy, 390 px bilingual actual keyboard destinations, and synthetic receipt read-only audit passed');
};
