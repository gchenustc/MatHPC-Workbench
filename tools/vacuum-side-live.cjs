'use strict';
module.exports=async({cdp,f,wait,clickText,assert,sid,root,electronicFiles})=>{
    const q=JSON.stringify;
    await wait('home','!!document.querySelector("#downloadsHome")');
    for(const [name,value] of Object.entries(electronicFiles))f.files.set(name,value);
    // Use a matching slab for the target DOS instead of the unrelated bulk fixture.
    f.files.set(root+'/POSCAR',f.files.get(root+'/scf/POSCAR'));
    await cdp.eval('openCase('+q(sid)+','+q(root)+')');
    await wait('electronic entry','[...document.querySelectorAll(".rdt-case button")].some(b=>b.textContent==="能带与态密度")');
    await clickText('.rdt-case button','能带与态密度');
    const button=label=>clickText('.electronic button',label);
    const field=label=>'[...document.querySelectorAll(".electronic label")].find(n=>n.firstElementChild?.textContent==='+q(label)+')?.control';
    const set=(label,value)=>cdp.eval('(()=>{const n='+field(label)+';n.value='+q(String(value))+';n.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await wait('electronic ready','document.querySelector(".electronic-preview")?.naturalWidth>0',15000);
    await clickText('.electronic summary','平面平均势与功函数');
    await set('LOCPOT 文件',root+'/scf/LOCPOT');
    await button('读取 LOCPOT');
    const panel='document.querySelector(".electronic-vacuum")',table=panel+'.querySelector("tbody")';
    await wait('automatic plateaus',panel+'.innerText.includes("5.25") && '+panel+'.innerText.includes("3.9")');
    const read=()=>cdp.eval('[...'+table+'.rows].map(r=>({text:r.innerText,canAlign:!!r.querySelector("button")}))');
    const manual=async(side,left,right)=>{
        await set('手动选区的表面',side);
        await set('选区起点 (Å)',left);await set('选区终点 (Å)',right);
        await button('应用手动选区');
        return read();
    };
    const dat=async()=>{
        const n=await cdp.eval('fixture.saves.length');
        await button('导出真空势 DAT');
        await wait('profile saved','fixture.saves.length==='+String(n+1));
        return cdp.eval('fixture.saves.at(-1).text');
    };
    const verified=rows=>{
        assert.ok(rows.every(row=>row.canAlign));
        assert.match(rows[0].text,/\t5\.25\t4\.3\t/);
        assert.match(rows[1].text,/\t4\.85\t3\.9\t/);
    };
    verified(await read());
    const blocked=()=>cdp.eval('(()=>{const box='+panel+';return [...box.querySelectorAll("button")].find(b=>b.textContent==="导出真空势 DAT").disabled && box.querySelector(".rdt-figure-export").hidden && !box.querySelector("tbody button:not(:disabled)") && box.querySelector(".swb-table-save").hidden;})()');
    const input=(name,value)=>cdp.eval('(()=>{const n='+field(name)+';n.value='+q(value)+';n.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await dat();
    await wait('confirmed work function receipt',panel+'.querySelector(".swb-table-save")?.textContent.includes("vacuum-potential.dat")');
    await input('功函数的 OUTCAR',root+'/scf/OUTCAR.alt');
    assert.ok(await blocked(),'Unread OUTCAR must lock the previous potential, export and alignment');
    await set('功函数的 OUTCAR','');
    await button('读取 LOCPOT');
    await wait('work function after reading current pair',panel+'.innerText.includes("5.25") && '+panel+'.innerText.includes("3.9")');
    await input('LOCPOT 文件',root+'/scf/LOCPOT.absent');
    assert.ok(await blocked(),'Editing LOCPOT must invalidate the old pair, even before blur');
    await button('读取 LOCPOT');
    const idle='!document.querySelector(".electronic .vout-header .primary").disabled';
    await wait('missing LOCPOT read completed',idle);
    assert.ok(await blocked(),'A failed read cannot unlock old results');
    const next=root+'/scf/LOCPOT.delayed';
    f.files.set(next,f.files.get(root+'/scf/LOCPOT'));
    f.deferRead(next);
    try{
        await set('LOCPOT 文件',next);
        await button('读取 LOCPOT');
        for(let i=0;i<180&&!f.calls.some(x=>x.action==='structureStat'&&x.args.path===next);i++)
            await new Promise(resolve=>setTimeout(resolve,16));
        assert.ok(f.calls.some(x=>x.action==='structureStat'&&x.args.path===next),'pending read reached the fixture');
        await input('功函数的 OUTCAR',root+'/other/OUTCAR');
        await input('功函数的 OUTCAR','');
        assert.ok(await blocked());
    }finally{f.releaseRead();}
    await wait('superseded request settled',idle);
    assert.ok(await blocked(),'The old read cannot commit after a change and undo');
    await set('LOCPOT 文件',root+'/scf/LOCPOT');
    await button('读取 LOCPOT');
    await wait('valid pair enables exports after retry',panel+'.querySelector("tbody button:not(:disabled)")');
    verified(await read());
    await input('最短平台长度 (Å)','');
    assert.ok(await blocked(),'Invalid platform settings cannot export the old potential');
    await input('最短平台长度 (Å)','2');
    await wait('restored width recalculates the read pair',panel+'.querySelector("tbody button:not(:disabled)")');
    console.log('PASS LOCPOT and OUTCAR edits, failed and stale reads, DAT, plot and vacuum-zero gating');
    for(const [side,index,lo,hi,mean] of [['plus',0,1,5,4.85],['minus',1,15,19,5.25]]) {
        const rows=await manual(side,lo,hi);
        assert.equal(rows[index].canAlign,false);
        assert.match(rows[index].text,/\t—\t—\t.*半个真空间隙/);
        assert.ok(rows[index].text.includes('均值 '+mean+' eV'));
        assert.equal(rows[1-index].canAlign,true);
        const out=await dat(),lines=out.split('\n');
        assert.ok(lines[2+index].includes('vacuum_'+side+'_eV=; work_function_eV=;'));
        assert.ok(lines[2+index].includes('average_eV='+mean+';') && lines[2+index].includes('status='));
        assert.match(lines[3-index],/mode=auto/);
        assert.ok(!lines.slice(5).some(line=>line.split('\t')[3]===side));
        await button('恢复此侧自动识别');
        verified(await read());
    }
    verified(await manual('minus',1,5));
    verified(await manual('plus',15,19));
    const correct=await dat();
    assert.match(correct,/vacuum_plus_eV=5\.25; work_function_eV=4\.3; .*mode=manual; selected_A=15,19/);
    assert.match(correct,/vacuum_minus_eV=4\.85; work_function_eV=3\.9; .*mode=manual; selected_A=1,5/);
    await cdp.eval(table+'.rows[0].querySelector("button").click()');
    await wait('verified plateau applies to electronic data','document.querySelector(".electronic-case-alignment").innerText.includes("E₀ = 5.25 eV · /fixture/scf/LOCPOT")');
    await button('读取各算例参考');
    await wait('manual bounds revalidated','document.querySelector(".electronic .vout-status").textContent.includes("各算例参考已核对")');
    await button('导出 DOS DAT');
    await wait('valid DOS DAT zero','fixture.saves.at(-1).text.includes("各算例真空能级")');
    assert.match(await cdp.eval('fixture.saves.at(-1).text'),/\t5\.25[0-9]*\t\/fixture\/scf\/LOCPOT · c \+ 法向 · 15 至 19 Å\tvacuum/);
    console.log('LOCPOT: both opposite-side windows rejected in UI and DAT; valid 4.30/3.90 eV and rechecked +5.25 eV DOS zero passed');
};
