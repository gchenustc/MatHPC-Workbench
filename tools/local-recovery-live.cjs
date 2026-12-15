'use strict';

// RDT_LOCAL_ONLY=1 RDT_LOCAL_RECOVERY_ONLY=1 node tools/test_structure_live.js <Edge>
// The temporary eight-entry fixture is real. A disappearing folder and an
// optional batch manifest are synthetic bridge responses, not user files.
module.exports=async({assert,cdp,click,open,wait,screenshot})=>{
    const refresh='.local-file-actions [data-glyph=refresh]',retry='.local-recovery button';
    const listed=n=>wait('refreshed list '+n,'!document.querySelector(".local-desk").inert && document.querySelectorAll(".local-row").length==='+n);
    const fail=()=>wait('failed listing','!document.querySelector(".local-desk").inert && !!document.querySelector(".local-status.issue")');
    const language=code=>cdp.eval('window.rdtLocale.setLanguage('+JSON.stringify(code)+')');
    await cdp.eval('('+(()=>{
        const read=window.rdtNative.readLocal;
        fixture.lists=[];fixture.missing=false;
        window.rdtNative.readLocal=async(action,data)=>{
            if(action!=='list')return read(action,data);
            fixture.lists.push(data.path);
            if(fixture.missing && data.path==='/reference')return {error:'Folder unavailable (synthetic fixture)'};
            const result=await read(action,data);
            if(fixture.batch && data.path==='/')result.entries.push({name:'mathpc-batch.json',dir:false,size:2});
            return result;
        };
    })+')()');
    await open('reference');await listed(1);
    await cdp.eval('('+(()=>{
        const mode=document.querySelector('.local-row select');
        mode.value='preview';mode.onchange();
        const input=document.querySelector('.local-controls input');
        input.value='SrTi';input.oninput();fixture.missing=true;
    })+')()');
    await click(refresh);await fail();
    assert.deepEqual(await cdp.eval('fixture.lists'),['/reference','/reference'],'no implicit folder switch');
    assert.equal(await cdp.eval('document.querySelectorAll(".local-trail button").length'),2,'keep folder trail after refresh fails');
    assert.equal(await cdp.eval('!!document.querySelector(".local-row,.local-controls")'),false,'no stale files or actions');
    await language('en');
    assert.equal(await cdp.eval('document.querySelector(".local-recovery button").textContent'),'Retry');
    await click(retry);await fail();
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference');
    if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('local-retry-en','.local-desk',true);
    await language('zh-CN');
    assert.equal(await cdp.eval('document.querySelector(".local-recovery button").textContent'),'重试');
    await cdp.eval('fixture.missing=false');await click(retry);await listed(1);
    assert.deepEqual(await cdp.eval('[document.querySelector(".local-controls input").value,document.querySelector(".local-row select").value]'),['SrTi','preview']);
    await cdp.eval('fixture.missing=true');await click(refresh);await fail();
    await click('.local-trail button');await listed(8);
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/');
    assert.equal(await cdp.eval('!!document.querySelector(".local-controls .rs-open-batch")'),false);
    // A failed first visit has a different requested and last successful path.
    await open('reference');await fail();
    await cdp.eval('fixture.missing=false');await click(retry);await listed(1);
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference');
    await cdp.eval('fixture.batch=true');await click('.local-trail button');await listed(9);
    for(const code of ['zh-CN','en']){
        await language(code);
        const layout=await cdp.eval('('+(()=>{
            const bar=document.querySelector('.local-controls'),host=bar.closest('.local-space'),old=host.style.width;
            const faults=[],buttons=bar.querySelectorAll('.local-case-actions[role=group] button');
            try{
                for(const width of [320,510,640,866,1160]){
                    host.style.width=width+'px';
                    const bounds=bar.getBoundingClientRect();
                    for(const n of bar.querySelectorAll('input,select,span,strong,button')){
                        const r=n.getBoundingClientRect();
                        if(!r.width||r.left<bounds.left-1||r.right>bounds.right+1||n.scrollWidth>n.clientWidth+1)
                            faults.push([width,n.className||n.tagName]);
                    }
                }
            }finally{host.style.width=old;}
            return {faults,filter:bar.querySelector('.local-filter-row')?.getAttribute('aria-label'),
                scope:bar.querySelector('.local-case-actions strong')?.textContent,
                actions:[...buttons].map(b=>b.className)};
        })+')()');
        assert.deepEqual(layout,{faults:[],filter:code==='en'?'Filter this directory':'筛选当前目录',
            scope:code==='en'?'Current Directory':'当前目录',actions:['rs-open-timeline','rs-open-materials','rs-open-batch','case-summary-open']});
        if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('local-analysis-'+code,'.local-controls',true);
    }
    console.log('PASS Local: missing folder, retry, root escape, preserved choice, scope groups, 5 widths × 2 locales.');
};
