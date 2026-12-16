'use strict';
// RDT_HANDOFF_AUDIT_ONLY=1 node tools/test_structure_live.js <Edge>
// Disposable browser, real writers and in-memory File/DataTransfer objects.
module.exports=async({cdp,f,wait,nav,assert,click})=>{
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('本地');
    await wait('input tools','!!document.querySelector("#localInputsTools")?.offsetWidth');
    await click('#localInputsTools');
    await wait('local ZIP audit','!!document.querySelector("#localHandoffAudit")?.offsetWidth');
    const start=f.calls.length;
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const busyOnly=process.env.RDT_HANDOFF_BUSY_ONLY==='1';
    await call(async ordinaryOnly=>{
        const {handoffPreview}=await import('/structure/research-handoff.mjs');
        const {previewArtifactHandoff,exportArtifactHandoff}=await import('/structure/artifact-handoff.mjs');
        const {batchArchive}=await import('/structure/batch.mjs');
        const state=fixture.handoffAudit={calls:0};
        window.rdtNative.saveCp2kArchive=async()=>{state.calls++;};
        const source='SYNTHETIC_REFERENCE\n1\n4 0 0\n0 4 0\n0 0 4\nC\n1\nDirect\n0 0 0\n';
        const preview=await previewArtifactHandoff({mapping:'relax-static',source:new File([source],'CONTCAR'),reference:new File([source],'POSCAR')});
        await exportArtifactHandoff(preview,{confirmed:true,saveZip:async(name,zip)=>{state.artifact=zip;}});
        const good=await handoffPreview({runs:[{engine:'VASP',name:'OUTCAR',segment:1,step:4,metrics:{
            energy:{quantity:'TOTEN',unit:'eV',value:-12}}}]},{tables:true}).files();
        state.good=batchArchive(good);
        state.use=(kind,drop)=>{
            const transfer=new DataTransfer();
            for(const key of [].concat(kind))transfer.items.add(new File([state[key]],key+'.zip'));
            if(drop){
                const zone=document.querySelector('[data-rs=audit-drop]');
                return !zone.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
            }
            const input=document.querySelector('[data-rs=audit-file]');
            input.files=transfer.files;
            input.dispatchEvent(new Event('change',{bubbles:true}));
            return !input.value;
        };
        if(ordinaryOnly)return;
        const extra={name:'extra.js',text:'<img src=x onerror="fixture.handoffAudit.calls++">UNSAFE_TEST'};
        state.changed=batchArchive([{...good[0],text:'altered'},...good.slice(2),extra]);
        state.path=batchArchive([...good,{...extra,name:'../bad'}]);
        state.legacy=batchArchive([good[0],{name:'manifest.json',text:'{"schema":"mathpc.handoff.v1"}'}]);
    },busyOnly);
    const modal='.rs-handoff-audit';
    const open=async selector=>{
        await click(selector);
        await wait('handoff modal','!!document.querySelector(".rs-handoff-audit[open]")');
    };
    const close=async()=>{
        await click(modal+' [data-rs=close]');
        await wait('released','!document.querySelector(".rs-handoff-audit")');
    };
    const text=()=>cdp.eval('document.querySelector(".rs-handoff-audit").innerText');
    const rows=()=>cdp.eval('[...document.querySelectorAll("[data-rs=audit-entries] > section")].map(n=>n.dataset.status)');
    const check=async(kind,drop,expected)=>{
        assert.ok(await call((kind,drop)=>fixture.handoffAudit.use(kind,drop),kind,drop));
        await wait('audit '+expected,'document.querySelector("[data-rs=audit-note]").dataset.state==="'+expected+'"');
        assert.doesNotMatch(await text(),/UNSAFE_TEST|SYNTHETIC_REFERENCE/);
    };
    await open('#localHandoffAudit');
    // Two ordinary exports in one turn guarantee the second drop arrives
    // while the first File.arrayBuffer() is still pending.
    const noticed=await call(()=>{
        const use=fixture.handoffAudit.use;
        const accepted=use('good',true)&&use('artifact',true);
        return {accepted,note:document.querySelector('[data-rs=audit-note]').innerText,
            retry:document.querySelector('[data-rs=audit-retry]').innerText};
    });
    assert.ok(noticed.accepted);assert.match(noticed.note,/good\.zip/);
    assert.match(noticed.retry,/artifact\.zip.*不会排队/);
    await wait('first ZIP alone verified','document.querySelector("[data-rs=audit-note]").dataset.state==="verified"');
    assert.deepEqual(await rows(),['verified','verified']);
    assert.match(await text(),/artifact\.zip.*重新拖入/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.match(await text(),/artifact\.zip.*Drop or choose it again/);
    await check('artifact',false,'verified');
    assert.deepEqual(await rows(),['verified']);
    assert.ok(await call(()=>document.querySelector('[data-rs=audit-retry]').hidden));
    await check('artifact',false,'verified'); // chooser can retry the same name
    assert.doesNotMatch(await text(),/good\.zip|not accepted/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    console.log('PASS busy handoff: first result retained, second explicitly declined, chooser and same-file retry, no stale warning');
    if(busyOnly){
        await close();
        assert.equal(await cdp.eval('fixture.handoffAudit.calls'),0);
        assert.deepEqual(f.calls.slice(start).filter(r=>!['pollWatches','favoriteStatus','transferHistorySnapshot'].includes(r.action)),[]);
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        return;
    }
    await check('good',false,'verified');
    assert.deepEqual(await rows(),['verified','verified']);
    assert.match(await text(),/不能证明来源/);
    await click('[data-rs=audit-entries] details summary');
    assert.match(await text(),/[a-f0-9]{64}/);
    await check('changed',true,'issues');
    assert.deepEqual(await rows(),['changed','missing','extra']);
    assert.ok(!await cdp.eval('!!document.querySelector("[data-rs=audit-entries] img")'));
    await check('legacy',true,'unverified');
    assert.deepEqual(await rows(),['unverified']);
    await check('path',false,'rejected');
    assert.deepEqual(await rows(),[]);
    await check(['artifact','good'],true,'rejected');
    assert.match(await text(),/一个本机 ZIP/);
    console.log('PASS chosen and dropped research ZIPs: matched / changed / extra / missing / legacy; reject paths and multiple files');
    await check('artifact',true,'verified');
    assert.match(await text(),/static\/POSCAR/);
    assert.match(await text(),/参照 POSCAR 不随包提供/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.match(await text(),/Internal checks match/);
    assert.doesNotMatch(await text(),/\p{Script=Han}/u);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:376,height:680,deviceScaleFactor:1,mobile:true});
    try{
        await click('[data-rs=audit-entries] details summary');
        assert.ok(await call(()=>['.rs-handoff-audit','.rs-handoff-audit .rs-main'].every(s=>{
            const el=document.querySelector(s);
            return el.scrollWidth<=el.clientWidth+1;
        })));
    }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
    await close();
    await wait('localized entry','document.querySelector("#localHandoffAudit").textContent.includes("Check handoff ZIP")');
    console.log('PASS artifact ZIP, reference exclusion, live translation, narrow-screen digest details');
    await click('#localInputsTools');await click('#localArtifactHandoff');
    await wait('artifact dialog','!!document.querySelector(".rs-artifact-handoff[open]")');
    await open('.rs-artifact-handoff [data-rs=handoff-audit]');
    await check('good',true,'verified');await close();
    assert.ok(await cdp.eval('document.querySelector(".rs-artifact-handoff[open] [data-rs=artifact-save]").disabled'));
    await click('.rs-artifact-handoff [data-rs=close]');
    await call(async()=>{
        const {showResearchHandoff}=await import('/structure/research-handoff-view.mjs');
        showResearchHandoff(document,{entries:[{name:'OUTCAR'}]},()=>fixture.handoffAudit.calls++);
    });
    await open('.rs-handoff [data-rs=handoff-audit]');
    await check('artifact',false,'verified');await close();await click('.rs-handoff [data-rs=close]');
    assert.equal(await cdp.eval('fixture.handoffAudit.calls'),0);
    assert.deepEqual(f.calls.slice(start).filter(r=>!['pollWatches','favoriteStatus','transferHistorySnapshot'].includes(r.action)),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS both handoff dialogs: nested audit, no save/upload/other RPC, no renderer error');
};
