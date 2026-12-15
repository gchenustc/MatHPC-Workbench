// Run tools/test_structure_live.js with RDT_STUDIO_ONLY=1 and RDT_RECIPE_LANGUAGE_ONLY=1.
// Synthetic 32-atom Si/O/N UI fixture; no material calculation, file access or remote service.
module.exports=async({cdp,wait,pointer,size,settle,language,assert,screenshot})=>{
    const recipe=body=>cdp.eval(`(()=>{
        const panel=document.querySelector('.swb-model-recipes');
        const control=name=>panel.querySelector('[name="'+name+'"]');
        const json=control('recipeJson'), file=control('recipeFile');
        const edit=(field,value)=>{
            field.value=value;
            field.dispatchEvent(new Event('input',{bubbles:true}));
        };
        ${body}
    })()`);
    const open=async()=>{
        await pointer('.swb-inspector-shell [role=tab]:nth-of-type(3)');
        const selector='[data-work-tool="recipes"]';
        await cdp.eval('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"nearest"})');
        await settle();await pointer(selector);
    };
    const captions=()=>recipe(`return [...panel.querySelectorAll('summary,label>span,option,button')].map(n=>n.textContent)`);
    const state=()=>recipe(`return {
        active:document.activeElement===json && json===window.fixtureEditor,
        selection:[json.selectionStart,json.selectionEnd,json.selectionDirection],
        expanded:[panel.open,json.closest('details').open],
        values:[...panel.querySelectorAll('input,select,textarea')].map(n=>[n.name,n.value,n.checked,n.disabled]),
        file:file.files[0]?.name,
        submit:panel.querySelector('[data-action=run-recipe]').disabled,
        history:[...document.querySelectorAll('button[aria-keyshortcuts*="Control+Z"],button[aria-keyshortcuts*="Control+Y"]')].map(n=>n.disabled)
    }`);
    await open();
    await recipe(`
        edit(control('recipePlacement'),'bottom');
        edit(control('recipeRegion'),'middle');
        edit(control('recipeFixedMode'),'percent');
        edit(control('recipeFixed'),'37.5');
        json.closest('details').open=true;
        // Preserve user formatting rather than regenerating JSON on locale changes.
        edit(json,JSON.stringify(JSON.parse(json.value),null,4)+'\\n  ');
        const transfer=new DataTransfer();
        transfer.items.add(new File([json.value],'建模配方-Bottom.json',{type:'application/json'}));
        file.files=transfer.files;
        window.fixtureEditor=json;
        json.focus();json.setSelectionRange(3,17,'backward');
    `);
    await settle();
    const before=await state(),zh=await captions();
    assert.ok(before.active && before.history.length && !before.submit);
    assert.deepEqual(before.expanded,[true,true]);
    assert.equal(before.file,'建模配方-Bottom.json');
    for(const caption of ['建模配方','切面与真空','放在底部','底部','固定中间','原子比例 (%)'])assert.ok(zh.includes(caption),caption);
    await language('en');
    const en=await captions();
    for(const caption of ['Modeling recipes','Slab & vacuum','Cut offset (0–1)','Fix middle','Atom share (%)',
        'Import or edit recipe JSON','Replay & preview','Export models ZIP'])assert.ok(en.includes(caption),caption);
    assert.doesNotMatch(en.join(' '),/[\u3400-\u9fff]/u);
    assert.equal(en.filter(t=>t==='Bottom').length,2);
    assert.deepEqual(await state(),before);
    await language('zh-CN');
    assert.deepEqual(await captions(),zh);
    assert.deepEqual(await state(),before);
    await recipe(`edit(json,JSON.stringify({path:'晶面/建模配方.json',draft:'Center / 放在底部'}));json.setSelectionRange(4,19);`);
    const invalid=await state();
    assert.ok(invalid.submit && invalid.active);
    await language('en');
    assert.deepEqual(await state(),invalid);
    await recipe(`edit(json,JSON.stringify({version:1,steps:[{op:'fixBottom',mode:'atoms',count:2,tolerance:0.15}]}));`);
    assert.ok((await captions()).includes('Atoms to fix'));
    await recipe(`panel.querySelector('.swb-advanced-controls button').click();`);
    await size(390,640,2);await settle();
    if(await cdp.eval('!!document.querySelector(".swb-find-tools")?.offsetWidth'))await pointer('.swb-find-tools');
    for(const locale of ['en','zh-CN']){
        await language(locale);
        const layout=await recipe(`return {
            width:panel.clientWidth,
            excess:[panel,...panel.querySelectorAll('button,label,select,.swb-toolbar')].filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>n.tagName+':'+n.className)
        }`);
        assert.ok(layout.width>0);
        assert.deepEqual(layout.excess,[],locale);
        await recipe(`panel.querySelector('summary').scrollIntoView({block:'start'})`);
        await settle();await screenshot('recipe-labels-'+locale);
    }
    // Remount in English to cover reverse switching, duplicate captions and disposal.
    await size(1360,850);await language('en');
    await cdp.eval('window.oldRecipe=document.querySelector(".swb-model-recipes"); window.openStudio()');
    await wait('remounted recipe','document.querySelector(".swb-model-recipes")?.querySelector("summary")?.textContent==="Modeling recipes"');
    await settle();await open();
    await language('zh-CN');
    assert.ok((await captions()).includes('放在底部'));
    assert.ok((await captions()).includes('底部'));
    assert.equal(await cdp.eval('window.oldRecipe.querySelector("summary").textContent'),'Modeling recipes');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS synthetic recipe form: bilingual captions, options, active JSON selection, files, invalid drafts, undo state, 390px @2x, remount and disposal');
};
