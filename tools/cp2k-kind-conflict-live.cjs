'use strict';
// RDT_CP2K_KIND_CONFLICT_ONLY=1; synthetic PDB and in-memory exports.
module.exports=async ({cdp,wait,nav,assert,button,clickText,set})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    // PDB alpha carbon and calcium: same name "CA", different element columns.
    const pdb="CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\nATOM      1  CA  ALA A   1       1.000   2.000   1.000  1.00  0.00           C  \nHETATM    2 CA    CA B   2       5.000   2.000   1.000  1.00  0.00          CA  \nEND\n";
    const mount=async text=>{
        await call(async text=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {parseStructure}=await import('/structure/index.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            const source=parseStructure(text,'pdb');
            const state=fixture.kind={saves:[],parseStructure};
            state.close=mountWorkbench(host,{path:'kinds.pdb',source,onClose(){},
                onExportAnalysis:(kind,dat)=>fixture.tableProbe.write(kind,dat),
                onExport:x=>{state.saves.push(x);return true;}});
        },text);
        await wait('two sites','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
        await clickText('.swb [role=tab]','导出');
        await set('格式','cp2k');
    };
    const close=()=>cdp.eval('fixture.kind.close();delete fixture.kind;true');
    const mapping=()=>call(()=>{
        const field=[...document.querySelectorAll('.swb label')].find(l=>l.innerText.includes('KIND 元素映射'));
        const input=field.querySelector('input');input.click();return input.checked;
    });
    const check=async()=>{
        await call(()=>document.querySelector('[data-work-tool=preflight]').click());
        await button('开始体检');
        const report='[data-rs=preflight-status]';
        const before=await call(q=>document.querySelector(q).textContent,report);
        await require('./analysis-table-receipts.cjs')({cdp,wait,assert},'[data-rs=preflight-panel]','[data-rs=preflight-save]');
        assert.equal(await call(q=>document.querySelector(q).textContent,report),before,'retain the count of required fixes');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await call(q=>document.querySelector(q).textContent,report),/Required \d+/);
        assert.match(await call(()=>document.querySelector('[data-rs=preflight-panel] .swb-table-save').textContent),/Saved.*late\.dat/);
        assert.equal(await call(()=>document.querySelector('[data-rs=preflight-run]').textContent),'Run checks');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        assert.equal(await call(q=>document.querySelector(q).textContent,report),before);
        const rows=await call(()=>[...document.querySelectorAll('[data-preflight-code="cp2k-kind"] [data-preflight-atom]')].map(b=>+b.dataset.preflightAtom));
        await call(()=>document.querySelector('[data-work-tool=frame]').click());
        return rows;
    };
    await mount(pdb);
    try{
        assert.deepEqual(await call(()=>fixture.kind.close.currentFrame().atoms.map(a=>[a.label,a.element])),[['CA','C'],['CA','Ca']]);
        for(const includeKinds of [false,true]){
            if(includeKinds)assert.equal(await mapping(),true);
            assert.deepEqual(await check(),[0,1]);
            await button('导出');
            assert.match(await call(()=>document.querySelector('.swb-status').textContent),/KIND 标签存在冲突/);
            assert.equal(await call(()=>document.querySelector('.swb-export .swb-review').hidden),true);
            assert.equal(await call(()=>fixture.kind.saves.length),0);
        }
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await call(()=>document.querySelector('.swb-status').textContent),/KIND labels conflict/);
        await cdp.eval('window.rdtLocale.setLanguage("zh")');
    }finally{await close();}
    // Rename only the label, keep its element, and include the mapping.
    await mount(pdb.replace(' CA  ALA',' C1  ALA'));
    try{
        assert.equal(await mapping(),true);
        assert.deepEqual(await check(),[]);
        await button('导出');await button('接受警告并导出');
        const reopened=await call(()=>{
            const {saves,parseStructure}=fixture.kind;
            const text=saves[0].files.filter(f=>f.suffix.endsWith('.inc')).map(f=>f.text).join('\n');
            return parseStructure('&FORCE_EVAL\n&SUBSYS\n'+text+'\n&END SUBSYS\n&END FORCE_EVAL\n','cp2k-input')
                .getFrame(0).atoms.map(a=>a.element);
        });
        assert.deepEqual(reopened,['C','Ca']);
    }finally{await close();}
    console.log('PASS: CP2K KIND preflight and write guard, mapping off/on, bilingual message, corrected labels retain both elements.');
};
