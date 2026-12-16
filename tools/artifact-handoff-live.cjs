'use strict';
// RDT_ARTIFACT_HANDOFF_ONLY=1 node tools/test_structure_live.js <Edge>
// Exercise the real local workspace and ZIP path, with synthetic File objects.
// No server, file picker, native write, shell, installation, or job submission.
module.exports=async ({cdp,f,wait,nav,assert})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('本地');
    await wait('input tools','!!document.getElementById("localInputsTools")?.offsetWidth');
    const initial=f.calls.length;
    const setup=()=>{
        window.ah=id=>document.querySelector('[data-rs=artifact-'+id+']');
        window.ahText='demo\n1\n4 0 0\n0 4 0\n0 0 4\nSi O\n1 1\nDirect\n0 0 0\n.5 .5 .5\n';
        window.ahPick=(id,name,text)=>{
            const drag=new DataTransfer();
            drag.items.add(new File([text],name));
            ah(id).files=drag.files;
            ah(id).dispatchEvent(new Event('change',{bubbles:true}));
        };
        fixture.handoff=[];
        window.rdtNative.saveCp2kArchive=async (name,bytes,kind)=>{
            const file=new TextDecoder().decode(bytes);
            fixture.handoff.push({name,kind,zip:file.startsWith('PK'),static:file.includes('static/POSCAR'),
                dos:file.includes('dos/CHGCAR'),manifest:file.includes('handoff.json')});
            return {path:'/fixture/'+name};
        };
    };
    await cdp.eval('('+setup+')()');
    const open=async()=>{
        await cdp.eval('document.getElementById("localInputsTools").click()');
        await wait('local handoff button','!!document.getElementById("localArtifactHandoff")?.offsetWidth');
        await cdp.eval('document.getElementById("localArtifactHandoff").click()');
        await wait('local handoff dialog','!!document.querySelector("dialog.rs-artifact-handoff[open]")');
        assert.ok(await cdp.eval('ah("save").disabled && ah("check").disabled && ah("confirm").disabled'));
    };
    const submit=async n=>{
        await cdp.eval('ah("check").click()');
        await wait('verified local preflight','!ah("confirm").disabled && !ah("preview").hidden');
        assert.match(await cdp.eval('ah("preview").innerText'),/SHA-256: [0-9a-f]{64}/);
        assert.equal(await cdp.eval('ah("save").disabled'),true);
        assert.equal(await cdp.eval('fixture.handoff.length'),n-1);
        await cdp.eval('ah("confirm").click();ah("save").click()');
        await wait('archive saved','fixture.handoff.length==='+n+' && ah("status").textContent.includes("/fixture/")');
        assert.equal(await cdp.eval('ah("save").disabled'),true);
        assert.ok(await cdp.eval('document.querySelector(".rs-artifact-handoff .rs-main").scrollWidth <= document.querySelector(".rs-artifact-handoff .rs-main").clientWidth+1'));
    };
    await open();
    await cdp.eval('ahPick("source","CONTCAR",ahText);ahPick("reference","POSCAR",ahText.replace("Si O","O Si"));ah("check").click()');
    await wait('mismatch blocked','ah("status").textContent.includes("元素顺序") && ah("save").disabled');
    await cdp.eval('ahPick("reference","POSCAR",ahText);ah("check").click()');
    await wait('preview ready','!ah("confirm").disabled');
    await cdp.eval('ah("confirm").click();ah("folder").value="static";ah("folder").dispatchEvent(new Event("input"))');
    assert.ok(await cdp.eval('ah("save").disabled && !ah("confirm").checked && ah("preview").hidden'));
    await submit(1);
    await cdp.eval('document.querySelector("dialog.rs-artifact-handoff").close();window.rdtLocale.setLanguage("en")');
    await wait('previous dialog disposed','!document.querySelector(".rs-artifact-handoff")');
    await open();
    await cdp.eval('ah("route").value="scf-dos";ah("route").dispatchEvent(new Event("change"));'+
        'ahPick("source","CHGCAR",ahText+"\\n2 1 1\\n1.0 2.0\\n");ahPick("reference","POSCAR",ahText)');
    await submit(2);
    assert.doesNotMatch(await cdp.eval('document.querySelector(".rs-artifact-handoff").innerText'),/[\u4e00-\u9fff]/);
    const outputs=await cdp.eval('fixture.handoff');
    assert.ok(outputs.every(x=>x.kind==='handoff' && x.zip && x.manifest));
    assert.ok(outputs[0].static&&!outputs[0].dos&&outputs[1].dos&&!outputs[1].static);
    assert.deepEqual(f.calls.slice(initial).filter(x=>!['pollWatches','favoriteStatus','transferHistorySnapshot'].includes(x.action)),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS local artifact handoff: both routes, mismatch, preview reset, explicit save, ZIP contents and bilingual dialog.');
};
