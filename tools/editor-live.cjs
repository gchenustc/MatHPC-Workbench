'use strict';
module.exports=async({cdp,assert,f,sid,click,wait,seen,no,lang,exec,fit,screenshot})=>{
    const name='/fixture/edit-qa.inp';
    const original='&FORCE_EVAL\r\n  &DFT\r\n    &MGRID\r\n      CUTOFF 500\r\n      REL_CUTOFF 60\r\n    &END MGRID\r\n  &END DFT\r\n&END FORCE_EVAL\r\n# <img src=fake>\r\n';
    const patch=(a,b)=>original.replace('500',String(a)).replace('60',String(b));
    const set=val=>exec(v=>{
        const n=document.querySelector('#editArea');n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}));
    },val);
    const activate=async()=>{
        await cdp.eval('openEditor('+JSON.stringify(sid)+','+JSON.stringify(name)+')');
        await seen('#editArea');
    };
    f.files.set(name,original);
    const before=f.calls.length;
    try{
        await activate();
        assert.equal(await exec(()=>document.querySelector('#editMode').value),'cp2k');
        assert.equal(await exec(()=>!!document.querySelector('#editSyntax .ed-key')&&!document.querySelector('#editSyntax img')),true);
        assert.equal(await exec(()=>{
            const f=document.querySelector('#editKey');f.value='REL_CUTOFF';f.dispatchEvent(new Event('input'));
            f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
            const n=document.querySelector('#editArea');return n.value.slice(n.selectionStart,n.selectionEnd);
        }),'REL_CUTOFF');
        await set(patch(650,60));await click('#editDiff');await seen('.ed-compare');
        assert.equal(await exec(()=>document.querySelector('.ed-right code:last-child').textContent.trim()),'CUTOFF 650');
        await fit('.ed-compare');await screenshot('editor-diff-zh','.ed-compare',true);await click('.ed-compare #edClose');await no('.ed-compare');
        f.files.set(name,patch(500,70));
        await click('#editCheck');await seen('#editMerge');
        assert.equal(await exec(()=>document.querySelector('#editSave').disabled),true);
        await screenshot('editor-zh','.sheet',true);
        await click('#editMerge');await seen('#edApply');await click('#edReview');await seen('.ed-compare');await click('.ed-compare #edClose');await no('.ed-compare');
        await click('#edApply');await no('.ed-merge');
        assert.equal(await exec(()=>document.querySelector('#editArea').value),patch(650,70).replaceAll('\r',''));
        f.files.set(name,patch(680,70));
        await click('#editSave');await seen('#editMerge');
        assert.equal(f.calls.slice(before).filter(c=>c.action==='editorSave').length,0);
        await click('#editMerge');await seen('#edPick-draft');
        assert.equal(await exec(()=>document.querySelector('#edApply').disabled),true);
        await click('#edPick-draft');await fit('.ed-merge');await screenshot('editor-conflict-zh','.ed-merge',true);await click('#edApply');await no('.ed-merge');
        await click('#editSave');await wait('saved draft','document.querySelector("#editNotice").textContent.includes("已保存")');
        assert.equal(f.files.get(name),patch(650,70));
        await click('#closeSheet');await no('#editArea');await lang('en');await activate();
        await exec(()=>Promise.all(document.querySelector('.sheet').getAnimations().map(a=>a.finished)).then(()=>true));
        await screenshot('editor-en','.sheet',true);await fit('.sheet');
        await exec(()=>{void askPassword('structure-fixture');});await seen('#pwInput');await click('.ed-auth #edClose');await no('.ed-auth');
        assert.equal(await exec(()=>document.querySelector('#editArea').value),patch(650,70).replaceAll('\r',''));
        if(process.env.RDT_DOC_SCREENSHOTS){
            await set(patch(720,70));await click('#editDiff');await seen('.ed-compare');
            await fit('.ed-compare');await screenshot('editor-diff-en','.ed-compare',true);await click('.ed-compare #edClose');await no('.ed-compare');
            f.files.set(name,patch(760,70));await click('#editSave');await seen('#editMerge');
            await click('#editMerge');await seen('#edPick-draft');await click('#edPick-draft');
            await fit('.ed-merge');await screenshot('editor-conflict-en','.ed-merge',true);await click('#edApply');await no('.ed-merge');
            await click('#editSave');await wait('saved English draft','document.querySelector("#editNotice").textContent.toLowerCase().includes("saved")');
        }
        await click('#closeSheet');await no('#editArea');
        console.log('PASS remote editor syntax, jump, compare, repeated conflicts, guarded save, reauthentication and responsive layouts');
    }catch(e){console.error(await exec(()=>document.querySelector('#modal')?.innerText.slice(-680)));throw e;}
};
