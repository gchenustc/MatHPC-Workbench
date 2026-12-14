'use strict';
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,field})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    await cdp.eval(`(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const atoms=[{id:1,element:'Si',position:[0,0,0]},{id:2,element:'O',position:[1.9,0,0]}];
        fixture.styleAtoms=atoms;fixture.styleOriginal=JSON.stringify(atoms);
        fixture.openCutoff=units=>{
            fixture.closeCutoff?.();
            fixture.closeCutoff=mountWorkbench(host,{path:'cutoffs.xyz',sessionKey:'cutoff-'+units,
                source:{format:'xyz',count:1,getFrame:async()=>({atoms,units,cell:null})},onClose(){}});
        };
        const {parseXyz}=await import('/structure/md.mjs');
        fixture.openDeclared=unit=>{
            fixture.closeCutoff?.();
            const source=parseXyz('2\\nunits='+unit+'\\nO 0 0 0\\nSi 0.19 0 0\\n');
            fixture.closeCutoff=mountWorkbench(host,{path:'declared-'+unit+'.xyz',sessionKey:'declared-'+unit,
                source,onClose(){}});
        };
        fixture.openCutoff('angstrom');
    })()`);
    const tab=()=>clickText('.swb [role=tab]','显示');
    const open=async tool=>{await tab();await click('.swb-task-option[data-work-tool='+tool+']');};
    const ready=()=>wait('structure frame','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    const read=label=>cdp.eval(field(label)+'.valueAsNumber');
    async function configure(global,pair) {
        await open('cutoff');
        await set('统一成键截断',global);await button('应用统一截断');
        await set('元素 A','O');await set('元素 B','Si');
        await set('距离上限',pair);await button('应用截断');
    }
    async function expect(global,pair) {
        await open('cutoff');
        await set('元素 A','O');await set('元素 B','Si');
        assert.equal(await read('统一成键截断'),global);
        assert.equal(await read('距离上限'),pair);
    }
    await ready();await configure(2.7,0);
    await open('presets');await set('样式名称','Saved basic cutoff');await button('保存样式');
    const storage="rdt.structure.style-presets.v1";
    const preset=await cdp.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(storage)}))[0]`);
    assert.equal(preset.kind,'basic');
    assert.deepEqual(preset.style.bondCutoffs,{units:'angstrom',uniform:2.7,pairs:[['O–Si',0]]});
    await configure(3.2,2.5);
    await open('presets');await button('应用样式');
    const bondCount=()=>cdp.eval('document.querySelector(".swb-bond-status").textContent');
    await expect(2.7,0);assert.match(await bondCount(),/^0 个推断键/);
    await button('撤销');await expect(3.2,2.5);assert.match(await bondCount(),/^1 个推断键/);
    await button('重做');await expect(2.7,0);assert.match(await bondCount(),/^0 个推断键/);
    await configure(4,3.5);
    await cdp.eval(`(()=>{
        const key=${JSON.stringify(storage)};
        const [saved]=JSON.parse(localStorage.getItem(key));
        const style={...saved.style};delete style.bondCutoffs;
        localStorage.setItem(key,JSON.stringify([saved,{...saved,style,id:'legacy-basic',name:'Legacy basic'}]));
    })()`);
    await open('presets');
    await set('已保存样式','legacy-basic');await button('应用样式');
    await expect(4,3.5);
    await cdp.eval("fixture.openCutoff('native')");
    await ready();await configure(5,4.5);await open('presets');
    await set('已保存样式',preset.id);await button('应用样式');
    assert.match(await cdp.eval('document.querySelector(".swb-style-presets [role=status]").textContent'),/单位不匹配/);
    await expect(5,4.5);
    assert.equal(await cdp.eval('JSON.stringify(fixture.styleAtoms)===fixture.styleOriginal'),true);
    await cdp.eval("fixture.openDeclared('nm')");await ready();
    await configure(.27,.25);await open('presets');
    await set('样式名称','Nanometres');await button('保存样式');
    const nm=await cdp.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(storage)})).find(row=>row.name==='Nanometres')`);
    assert.equal(nm.style.bondCutoffs.units,'native:nm');
    await set('保存内容','system');await set('样式名称','System nm');await button('保存样式');
    const system=await cdp.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(storage)})).find(row=>row.name==='System nm')`);
    for (const unit of ['bohr','nanometers']) {
        await cdp.eval(`fixture.openDeclared('${unit}')`);await ready();
        await configure(3,2.5);await open('presets');
        await set('已保存样式',nm.id);await button('应用样式');
        if (unit==='bohr') {
            assert.match(await cdp.eval('document.querySelector(".swb-style-presets [role=status]").textContent'),/单位不匹配/);
            await expect(3,2.5);
        } else await expect(.27,.25);
        await configure(4,3.5);await open('presets');
        await set('已保存样式',system.id);await button('应用样式');
        if (unit==='bohr') {
            assert.match(await cdp.eval('document.querySelector(".swb-style-presets [role=status]").textContent'),/体系样式需要/);
            await expect(4,3.5);
        } else await expect(.27,.25);
    }
    console.log('PASS basic and system styles: cutoffs, undo/redo, legacy preset, unknown units and parsed XYZ nm vs bohr and nanometers');
};
