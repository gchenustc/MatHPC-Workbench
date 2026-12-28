'use strict';
// Real generated FCC editor, picker File objects and parser workers. The
// simulated desktop writer remains isolated from the user's files.
module.exports=async ({cdp,f,wait,assert,click,setValue})=>{
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const press=label=>call(label=>{
        const b=[...document.querySelectorAll('.swb button')].find(b=>b.textContent.trim()===label && b.getClientRects().length && !b.disabled);
        if(!b)throw Error('Missing visible control '+label);
        b.click();
    },label);
    const events=f.calls.length;
    const workers=await cdp.eval('fixture.activeWorkers');
    await click('.swb-inspector-shell [role=tab]:nth-of-type(3)');
    await click('[data-work-tool=edit-atom]');
    await press('添加原子');
    await wait('editor has five atoms','structureSession.unmount.currentFrame().atoms.length===5');
    await click('.swb-inspector-shell [role=tab]:nth-of-type(4)');
    await click('.swb-section-choice[data-section=compare]');
    await click('[data-work-tool=compare]');
    await click('details.swb-compare button');
    await wait('new structure comparison opens','!!document.querySelector(".swb-compare-dialog[open]")');
    const sources=await call(()=>{
        const controls=document.querySelector('.swb-compare-dialog form');
        const source=[...controls.querySelectorAll('select')].find(s=>s.querySelector('option[value=local]'));
        return {choices:Array.from(source.options,o=>o.value),value:source.value,visible:source.checkVisibility()};
    });
    const chooseFile=async (filename,text)=>{
        await call((filename,text)=>{
            const dt=new DataTransfer(),input=document.querySelector('.swb-compare-dialog input[type=file]');
            dt.items.add(new File([text],filename));input.files=dt.files;
            input.dispatchEvent(new Event('change',{bubbles:true}));
        },filename,text);
        await click('.swb-compare-dialog form button[type=submit]');
        await wait('comparison settled','!!document.querySelector(".swb-compare-dialog form button[type=submit]:enabled")');
        return cdp.eval('document.querySelector(".swb-compare-dialog .swb-measure").textContent');
    };
    const si='&SUBSYS\n &CELL\n ABC 4 4 4\n &END CELL\n &COORD\n Si 0 0 0\n &END COORD\n&END SUBSYS\n';
    const sourceA='[data-rs=compare-source-a]';
    const dialog='.swb-compare-dialog',load=dialog+' form button[type=submit]';
    const status='document.querySelector(".swb-compare-dialog .swb-measure").textContent';
    const answer=await chooseFile('input.inp',si);
    assert.match(answer,/A 5 .*B 1 /,JSON.stringify({sources,answer}));
    assert.deepEqual(sources,{choices:['local'],value:'local',visible:false},'the unsaved frame has no workspace directory');
    assert.deepEqual(await call(()=>[document.querySelector('[data-rs=compare-source-a]').value,
        document.querySelector('[data-rs=comparison-link]').checkVisibility(),
        document.querySelector('.swb-compare-path').checkVisibility()]),['draft',false,false]);
    await setValue(sourceA,'source');
    assert.ok(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'));
    await click(load);await wait('back to original',status+'.includes("A 4 个原子")');
    await setValue(sourceA,'draft');
    const companion='&SUBSYS\n &TOPOLOGY\n  COORD_FILE_NAME private.xyz\n  COORD_FILE_FORMAT XYZ\n &END TOPOLOGY\n&END SUBSYS\n';
    assert.match(await chooseFile('reference.inp',companion),/配套文件/);
    assert.ok(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'));
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-index").textContent'),'');
    assert.match(await chooseFile('empty.inp','&GLOBAL\n RUN_TYPE ENERGY\n&END GLOBAL\n'),/没有可用坐标/);
    assert.match(await chooseFile('not-a-model.txt','unrelated'),/支持的结构/);
    await click(dialog+' [data-match=enabled]');
    assert.match(await chooseFile('no-cell.xyz','1\nreference\nCu 0.05 0 0\n'),/周期边界/);
    const cu='1\nLattice="3.615 0 0 0 3.615 0 0 0 3.615" pbc="T T T" Properties=species:S:1:pos:R:3\nCu ';
    const aligned=await chooseFile('other.xyz',cu+'0.05 0 0\n'+cu+'0.10 0 0\n');
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-dialog [data-match=summary]").dataset.matched'),'1',aligned);
    await press('导出位移表 DAT');
    await wait('one DAT saved','window.newStructureExports.at(-1)?.name.endsWith("-displacement.dat")');
    const dat=await cdp.eval('window.newStructureExports.pop().text');
    assert.match(dat,/A: working copy/);
    assert.match(dat,/#\tA\t5\tC\tunmatched/);
    assert.ok(Math.abs(Number(dat.split('\n').find(x=>/^\d+\t/.test(x)).split('\t')[8])-.05)<1e-9);
    assert.doesNotMatch(dat,/private|other.xyz|\.inp/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('comparison source translated','document.querySelector("[data-rs=compare-source-a] option:checked")?.textContent==="Current working copy"');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    // Make just this File resolve after dismissal. No network or live directory.
    await call(text=>{
        const dt=new DataTransfer(),input=document.querySelector('.swb-compare-dialog input[type=file]');
        dt.items.add(new File([text],'late.inp'));input.files=dt.files;
        input.files[0].text=()=>new Promise(done=>{
            window.releaseComparisonFile=()=>done(text);
        });
        input.dispatchEvent(new Event('change',{bubbles:true}));
    },si);
    await click(load);
    await wait('file read suspended','typeof window.releaseComparisonFile==="function"');
    await click(dialog+' > header button');
    await cdp.eval('window.releaseComparisonFile();delete window.releaseComparisonFile;true');
    await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    assert.ok(await cdp.eval('!document.querySelector(".swb-compare-dialog").open && document.querySelector(".swb-compare-stage").hidden'));
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-index").textContent'),'');
    await wait('comparison worker disposed','fixture.activeWorkers==='+workers);
    assert.ok(!f.calls.slice(events).some(e=>e.args?.server||e.action.startsWith('structureRead')||e.action==='structureStat'));
    await press('撤销');
    await wait('editor retains undo','structureSession.unmount.currentFrame().atoms.length===4');
    console.log('PASS generated local comparison, edited/original FCC, companion refusal, recovery, DAT, bilingual labels, no directory reads');
};
