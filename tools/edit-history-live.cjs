'use strict';

// Hand-countable fixture only: 4 Si in 2 (001) planes. No live server or installed profile.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab,setRanges})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    await cdp.eval(`(async()=>{
        const {parseStructure}=await import('/structure/index.mjs');
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const {generateDoping}=await import('/structure/doping.mjs');
        const text=['Synthetic Si','1','4 0 0','0 4 0','0 0 4','Si','4','Direct',
            '0 0 0','.5 .5 0','0 .5 .5','.5 0 .5',''].join('\\n');
        const source=parseStructure(text,'poscar');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        fixture.hist=mountWorkbench(host,{path:'Si.vasp',sessionKey:'history-si',onClose(){},
            source:{...source,computeDoping:(frame,settings,progress,signal)=>generateDoping(frame,settings,{progress:(done,total)=>progress({done,total}),signal})}});
    })()`);
    const snapshot=()=>cdp.eval('fixture.hist.currentFrame().atoms');
    const status=()=>cdp.eval('document.querySelector(".swb-status").textContent');
    const rows=()=>cdp.eval('[...document.querySelectorAll(".swb-history-step")].map(n=>n.textContent)');
    const lang=language=>cdp.eval('rdtLocale.setLanguage('+JSON.stringify(language)+')');
    const shortcut=async(key,shift=false)=>{
        const code=key.toUpperCase();
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:'Key'+code,windowsVirtualKeyCode:code.charCodeAt(0),modifiers:shift?10:2});
        assert.equal(await cdp.eval('document.activeElement.matches(\'.swb-history-step[aria-current="true"]\')'),true);
    };
    const open=()=>button('操作历史');
    const back=()=>button('返回工具');
    const apply=()=>button('应用修改');
    const task=async name=>{
        await clickText('.swb [role=tab]','编辑');
        await click('[data-work-tool='+name+']');
        await wait('visible '+name,'!!document.querySelector("[data-work-panel='+name+'].is-current-task")?.offsetWidth');
    };
    try {
        await wait('opened','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        const first=await snapshot();
        await task('doping');
        await set('掺杂元素','Ge');await set('替换位点数',2);
        await cdp.eval(`(()=>{const s=[...document.querySelectorAll('.swb-doping label')]
            .find(l=>l.firstElementChild.textContent==='晶体对称去重').control;if(s.checked)s.click();})()`);
        await button('生成掺杂预览');
        await wait('two-site preview','document.querySelector(".swb-edit-review:not([hidden])")?.textContent.includes("Si → Ge")');
        await button('取消预览');assert.deepEqual(await snapshot(),first);
        await button('在画布预览');await apply();
        const doped=await snapshot();
        assert.equal(doped.filter(a=>a.element==='Ge').length,2);
        await open();
        assert.equal((await rows()).filter(text=>text.includes('替位')).length,1);
        assert.match((await rows()).at(-1),/替位 · Si → Ge · 2 个原子/);
        await shortcut('z');assert.deepEqual(await snapshot(),first);
        assert.match(await status(),/已撤销替位 · Ge → Si · 2 个原子/);
        await lang('en');
        assert.match(await status(),/Undid substitution · Ge → Si · 2 atoms/);
        assert.match((await rows()).at(-1),/Substitution · Si → Ge · 2 atoms/);
        await shortcut('z',true);assert.deepEqual(await snapshot(),doped);
        assert.match(await status(),/Redid substitution · Si → Ge · 2 atoms/);
        await lang('zh-CN');await back();

        await atomTableTab();
        await button('全不选');
        await click('[data-atom-check="0"]');await click('[data-atom-check="1"]');
        await button('删除选中原子 (2)');
        assert.deepEqual(await snapshot(),doped.slice(2));
        await open();assert.match((await rows()).at(-1),/删除原子 · 2 个原子/);
        await shortcut('z');assert.deepEqual(await snapshot(),doped);
        assert.match(await status(),/已撤销删除原子 · 恢复 2 个原子/);
        await lang('en');assert.match(await status(),/Undid deletion · Restored 2 atoms/);
        await shortcut('y');assert.deepEqual(await snapshot(),doped.slice(2));
        assert.match(await status(),/Redid deletion · 2 atoms/);
        await shortcut('z');await lang('zh-CN');await back();

        // Branching at the earlier step drops deletion's redo, never its restored atoms.
        await setRanges([[0,2],[0,1],[0,1]]);
        assert.equal((await snapshot()).length,8);
        await open();assert.match((await rows()).at(-1),/设定超胞范围 2 × 1 × 1 · 4 → 8 个原子/);
        assert.ok(!(await rows()).some(row=>row.includes('删除原子')));
        await shortcut('z');assert.deepEqual(await snapshot(),doped);
        await lang('en');assert.match(await status(),/Undid supercell range 2 × 1 × 1 · 8 → 4 atoms/);
        await lang('zh-CN');await back();
        await task('slab');
        await set('重复层数（晶面周期）',2);
        await button('预览 slab');await apply();
        assert.equal((await snapshot()).length,8);
        await open();assert.match((await rows()).at(-1),/构建表面 \(0 0 1\) · 4 个原子平面 · 4 → 8 个原子/);
        await lang('en');await shortcut('z');
        assert.match(await status(),/Undid slab \(0 0 1\) · 4 planes · 8 → 4 atoms/);
        assert.deepEqual(await snapshot(),doped);
        await lang('zh-CN');await back();
        await set('构建方式','matrix');
        await set('a′ 中的 b',1);await set('b′ 中的 a',-1);
        await button('预览矩阵超胞');await apply();
        const matrix=await snapshot();assert.equal(matrix.length,8);
        await open();assert.match((await rows()).at(-1),/矩阵超胞 \(det = 2\) · 4 → 8 个原子/);
        await lang('en');await shortcut('z');await shortcut('y');
        assert.match(await status(),/Redid matrix supercell \(det = 2\) · 4 → 8 atoms/);
        assert.deepEqual(await snapshot(),matrix);
        await click('.swb-history-list li:first-child button');assert.deepEqual(await snapshot(),first);
        await click('.swb-history-list li:last-child button');assert.deepEqual(await snapshot(),matrix);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS: synthetic Si4 bilingual edit history, previews, branch, shortcuts, focus and jumps');
    } catch (error) {
        console.error(await cdp.eval('[...document.querySelectorAll(".swb-frame-label,.swb-status,.swb-doping [role=status],.swb-edit-review,.swb-history-step")].map(n=>n.textContent)'));
        throw error;
    } finally {await lang('zh-CN');await cdp.eval('fixture.hist()');}
};
