'use strict';

// RDT_PHASE3_ONLY=1 RDT_FEATURE_INTENT_ONLY=1 node tools/test_structure_live.js <Edge>
// Use the fixture's real Local workspace with its synthetic XDATCAR. Intercept
// the desktop handoff to check the payload, then use the in-page renderer.
module.exports=async({assert,cdp,click,wait,open,screenshot})=>{
    const q=JSON.stringify;
    const visible=s=>wait(s,'!!document.querySelector('+q(s)+')?.offsetWidth');
    const listed=n=>wait('local list '+n,'document.querySelectorAll(".local-row").length==='+n+' && !document.querySelector(".local-desk")?.inert');
    const key=async(key,code,modifiers=0)=>{
        for (const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:code});
    };
    const find=async text=>{
        await cdp.eval('document.activeElement.blur()');
        await key('k',75,2);
        await visible('.rdt-quick[open] input');
        await cdp.send('Input.insertText',{text});
        await visible('#quickOptions .rdt-quick-item[aria-selected=true]');
    };
    const xrd='.swb-powder-xrd.is-current-task[open]';
    const close=async()=>{
        await cdp.eval('leaveStructure()');
        await visible('#localFiles');
        await wait('worker released','fixture.activeWorkers===0');
    };
    await cdp.eval('('+(()=>{
        const {pickLocal,readLocal}=window.rdtNative;
        fixture.opened=[];fixture.picks=[];fixture.choice='one';
        Object.assign(window.rdtNative,{
            pickLocal:kind=>{
                fixture.picks.push(kind);
                return fixture.choice==='cancel' ? Promise.resolve({cancelled:true}) : pickLocal(kind);
            },
            readLocal:async(action,data)=>{
                const result=await readLocal(action,data);
                if(action==='list' && fixture.choice==='one')result.entries=result.entries.filter(e=>e.name==='XDATCAR');
                return result;
            },
            openStructureWindow:async(_server,path,mode,focus)=>{fixture.opened.push([path,mode,focus]);return false;}
        });
    })+')()');
    await find('XRD');
    assert.deepEqual(await cdp.eval('fixture.picks'),[]);
    assert.match(await cdp.eval('document.querySelector("#quickOptions strong").textContent'),/XRD/);
    const capture=async language=>{
        if(!process.env.RDT_DOC_SCREENSHOTS)return;
        await cdp.eval('Promise.all(document.querySelector(".rdt-quick").getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})))');
        await screenshot('feature-intent-'+language,'.rdt-quick');
    };
    await capture('zh');
    await key('Enter',13);
    await visible(xrd);
    assert.deepEqual(await cdp.eval('fixture.opened'),[['/XDATCAR','structure',{kind:'catalog',featureId:'powder-xrd'}]]);
    assert.equal(await cdp.eval('document.querySelector(".swb-xrd-results")?.hidden'),true);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    await close();
    await cdp.eval('fixture.choice="cancel"');
    await find('MSD');await key('Enter',13);
    await wait('cancelled chooser','fixture.picks.length===2');
    await listed(2);
    assert.equal(await cdp.eval('fixture.opened.length'),1);
    assert.equal(await cdp.eval('!!document.querySelector("[data-local-feature]")'),false);
    await open('XDATCAR');
    await visible('.swb-frame-label');
    assert.equal(await cdp.eval('fixture.opened.at(-1)[2]'),undefined);
    assert.equal(await cdp.eval('!!document.querySelector("[data-work-panel=msd].is-current-task")'),false);
    await close();
    await cdp.eval('fixture.choice="many"');
    await click('#sidebar [data-nav=features]');
    await visible('[data-feature=powder-xrd] summary');
    await click('[data-feature=powder-xrd] summary');
    await click('[data-feature=powder-xrd] button');
    await visible('[data-local-feature=powder-xrd]');
    await listed(2);
    assert.equal(await cdp.eval('fixture.opened.length'),2);
    await open('XDATCAR');await visible(xrd);await close();
    await cdp.eval('fixture.choice="one"');
    await find('per-atom history');await key('Enter',13);
    await wait('LAMMPS prerequisite','document.querySelector(".swb-status")?.textContent.includes("LAMMPS dump")');
    await close();
    await cdp.eval('fixture.choice="many";window.rdtLocale.setLanguage("en")');
    await click('#sidebar [data-nav=home]');
    await visible('#downloadsHome');
    await click('#sidebar [data-nav=local]');
    await wait('English local actions','document.querySelector("#localArtifactHandoff")?.textContent.includes("Calculation file handoff")');
    await listed(2);
    await find('XRD');
    await wait('English palette','document.querySelector("#quickOptions strong")?.textContent==="Powder XRD comparison"');
    await capture('en');
    await key('Escape',27);
    await wait('palette closed','!document.querySelector(".rdt-quick")');
    await find('effective mass');await key('Enter',13);
    await visible('[data-local-feature=bands]');
    assert.match(await cdp.eval('document.querySelector("[data-local-feature=bands]").textContent'),/EIGENVAL/);
    assert.deepEqual(await cdp.eval('fixture.picks'),['files','files','files','files','folder']);
    assert.equal(await cdp.eval('fixture.opened.length'),4);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    console.log('Feature intent: first open, cancel, unrelated open, catalog multi-file, English folder guidance passed.');
};
