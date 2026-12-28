'use strict';

// Fixed desktop view and a synthetic three-frame boundary crossing.
// No server, native save dialog or user files.
module.exports=async({cdp,f,wait,nav,assert,click,button,set,field,listing,saves,sid,eventTrajectory,openAtomCriteria})=>{
    const {writeXyz}=await import('../web/structure/md.mjs');
    const n=64;
    const snapshots=[9.5,.5,1.5].map((x,i)=>writeXyz({
        step:i*5,units:'angstrom',cell:[[10,0,0],[0,24,0],[0,0,24]],pbc:[true,true,true],
        atoms:Array.from({length:n},(_,j)=>({
            id:i===2 && j===0?n+1:j+1,element:'He',position:[x,1.5*(j%16),1.5*Math.floor(j/16)]
        })).reverse()
    },'extxyz'));
    f.files.set(eventTrajectory,snapshots.join(''));
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();
    await cdp.eval('openStructure('+JSON.stringify(sid)+','+JSON.stringify(eventTrajectory)+',"extxyz")');
    const frame=i=>wait('frame '+i,'document.querySelector(".swb-frame-label")?.textContent.includes("第 '+i+' / 3 帧")');
    await frame(1);await openAtomCriteria();
    const panel='document.querySelector(".swb-particle-selection")';
    const hist=panel+'.querySelector(".swb-selection-hist")';
    const legend='document.querySelector(".swb-particle-key")';
    const result=panel+'.querySelector(".swb-displacement-result")';
    const apply=panel+' && [...'+panel+'.querySelectorAll("button")].find(b=>b.textContent==="应用原子选择条件")';
    await set('原子属性','displacement');await set('位移参考帧',2);
    await button('计算原子属性');await wait('periodic displacements','!'+hist+'.hidden && !'+legend+'.hidden');
    assert.match(await cdp.eval(legend+'.innerText'),/1–1 Å/);
    await wait('reference and actual coordinate method',result+'.innerText.includes("最小镜像 · 有效 64/64")');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('translated displacement detail',result+'.innerText.includes("Minimum image · Valid 64/64") && '+
        result+'.innerText.includes("Export displacement DAT")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('return to Chinese',result+'.innerText.includes("导出位移 DAT")');
    await cdp.eval('window.fixture.cancelNextStructure=true');
    await button('导出位移 DAT');
    await wait('cancel leaves the same result available',result+'.innerText.includes("已取消导出")');
    assert.equal((await saves()).length,0);
    await button('导出位移 DAT');await wait('save after cancel','window.fixture.saves.length===1');
    const exported=(await saves())[0];
    assert.match(exported.name,/-displacements\.dat$/);
    assert.ok(!exported.text.includes(eventTrajectory));
    assert.match(exported.text,/length_unit=Å; coordinates=mic/);
    assert.match(exported.text,/reference_frame=2; reference_step=5; current_frame=1; current_step=0; current_source=file/);
    assert.match(exported.text,/matching=explicit_id/);
    const table=text=>text.trimEnd().split('\n').filter(x=>!x.startsWith('#')).map(x=>x.split('\t'));
    const [header,...rows]=table(exported.text);
    assert.deepEqual(header,['atom_index','atom_id','element','displacement','status']);
    assert.equal(rows.length,n);
    assert.deepEqual(rows[0],['1','64','He','1','ok']);
    await cdp.eval('(()=>{const input='+field('位移参考帧')+'; input.focus();input.value="3"; input.dispatchEvent(new Event("input",{bubbles:true}));})()');
    assert.deepEqual(await cdp.eval('['+hist+'.hidden,'+legend+'.hidden,('+apply+').disabled]'),[true,true,true],
        'editing a reference before blur must not keep the old histogram, coloring and active filter');
    assert.equal(await cdp.eval(result+'.hidden && '+result+'.querySelector("button").disabled'),true);
    await set('位移参考帧',3);await button('计算原子属性');
    await wait('comparison to frame 3','!'+hist+'.hidden && '+panel+'.innerText.includes("位移以第 3 帧")');
    assert.match(await cdp.eval(legend+'.innerText'),/2–2 Å/);
    await button('下一帧');await frame(2);
    assert.deepEqual(await cdp.eval('['+hist+'.hidden,'+legend+'.hidden,('+apply+').disabled,'+panel+'.innerText.includes("位移以第 3 帧")]'),
        [true,true,true,false],'navigating without a live rule clears the previous comparison and its reference hint');
    await button('计算原子属性');await wait('new displacement results','!'+hist+'.hidden');
    assert.match(await cdp.eval(legend+'.innerText'),/1–1 Å/);
    await set('位移参考帧',1);await set('位移坐标','raw');await button('计算原子属性');
    await wait('cartesian result','!'+hist+'.hidden');
    assert.match(await cdp.eval(legend+'.innerText'),/9–9 Å/);
    await cdp.eval(field('锁定色标范围')+'.click()');
    await set('色标下限',0);await set('色标上限',10);
    await button('下一帧');await frame(3);
    await wait('locked color scale is retained after automatic refresh',
        '!'+hist+'.hidden && '+legend+'.innerText.includes("0–10 Å · 已锁定") && '+panel+'.innerText.includes("位移以第 1 帧")');
    await set('属性最小值',7.5);await button('应用原子选择条件');
    await wait('only matching atoms satisfy the threshold',panel+'.innerText.includes("当前帧匹配 63 个")');
    assert.match(await cdp.eval(result+'.innerText'),/原始坐标 · 有效 63\/64/);
    await button('导出位移 DAT');await wait('export all atoms regardless of filters','window.fixture.saves.length===2');
    const raw=(await saves())[1].text;
    assert.match(raw,/coordinates=raw/);
    assert.match(raw,/reference_frame=1; reference_step=0; current_frame=3; current_step=10/);
    const all=table(raw).slice(1);
    assert.equal(all.length,64);
    assert.deepEqual(all[0],['1','64','He','8','ok']);
    assert.deepEqual(all.at(-1),['64','65','He','NaN','unavailable']);
    await set('选择集名称','高位移');await set('保存方式','rule');await button('保存选择集');
    await wait('activate the rule, not a fixed selection',panel+'.innerText.includes("已保存选择集")');
    await button('上一帧');await frame(2);
    await wait('the rule uses freshly computed displacements',panel+'.innerText.includes("当前帧匹配 64 个")');
    // A 16 x 4 sheet with periodic y and open space above and below.
    // Each end row has three neighbors at 1.5 Å and the other two have four.
    await set('原子属性','coordination');
    const coord=panel+'.querySelector(".swb-coordination-result")';
    await button('重置属性范围');
    assert.deepEqual(await cdp.eval('['+field('着色配位截断')+'.value,'+field('配位邻居元素')+'.value]'),['3','']);
    await set('着色配位截断',1.5);
    await button('计算原子属性');
    await wait('local shell with all elements',coord+'.innerText.includes("全部元素 · ≤ 1.5 Å") && !'+hist+'.hidden');
    const edit=async(label,value)=>{
        await cdp.eval('(()=>{const input='+field(label)+'; input.focus();input.value='+JSON.stringify(value)+'; input.dispatchEvent(new Event("input",{bubbles:true}));})()');
        assert.deepEqual(await cdp.eval('['+hist+'.hidden,'+legend+'.hidden,('+apply+').disabled,'+coord+'.hidden,'+
            coord+'.querySelector("button").disabled]'),[true,true,true,true,true]);
    };
    await edit('配位邻居元素','Cl');
    await button('计算原子属性');
    await wait('missing element explained',coord+'.innerText.includes("当前帧没有 Cl")');
    await edit('着色配位截断','');
    await button('计算原子属性');
    await wait('invalid radius no stale export',panel+'.innerText.includes("配位截断必须大于零") && '+coord+'.hidden');
    await set('配位邻居元素','he');
    await set('着色配位截断',1.51);
    await button('计算原子属性');
    await wait('new shell computed',coord+'.innerText.includes("He × 64 · ≤ 1.51 Å")');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('translated coordination export',coord+'.innerText.includes("Export per-atom coordination DAT") && '+
        coord+'.querySelector(".rd-key").title.includes("Rust/Wasm")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('back to Chinese shell',coord+'.innerText.includes("导出逐原子配位数 DAT")');
    await set('属性最小值',4);await button('应用原子选择条件');
    await wait('only inside rows matched',panel+'.innerText.includes("当前帧匹配 32 个")');
    await cdp.eval('window.fixture.cancelNextStructure=true');
    await button('导出逐原子配位数 DAT');
    await wait('coordination export cancelled',coord+'.innerText.includes("已取消导出")');
    assert.equal((await saves()).length,2);
    await button('导出逐原子配位数 DAT');
    await wait('save all local counts','window.fixture.saves.length===3');
    const shell=(await saves())[2];
    assert.match(shell.name,/-atom-coordination\.dat$/);
    assert.match(shell.text,/current_frame=2; current_step=5; current_source=file; pbc=T T T/);
    assert.match(shell.text,/neighbor_element=He; neighbor_atoms_in_frame=64/);
    assert.ok(!shell.text.includes(eventTrajectory));
    const [labels,...counts]=table(shell.text);
    assert.deepEqual(labels,['atom_index','atom_id','element','coordination_number','status']);
    assert.equal(counts.length,n);
    for(const [i,row] of counts.entries())assert.deepEqual(row,[String(i+1),String(n-i),'He',i<16||i>=48?'3':'4','ok']);
    await cdp.eval('if ('+field('锁定色标范围')+'.checked) '+field('锁定色标范围')+'.click()');
    await button('下一帧');await frame(3);
    assert.deepEqual(await cdp.eval('['+coord+'.hidden,'+coord+'.querySelector("button").disabled,('+apply+').disabled,'+
        coord+'.innerText.includes("已保存")]'),[true,true,true,false]);
    await set('着色配位截断',1.49);
    await button('计算原子属性');
    await wait('zero shell not missing element','!'+coord+'.hidden && '+coord+'.innerText.includes("He × 64 · ≤ 1.49 Å")');
    await button('导出逐原子配位数 DAT');await wait('new frame saved','window.fixture.saves.length===4');
    const fresh=(await saves())[3].text;
    assert.match(fresh,/current_frame=3; current_step=10/);
    const rows3=table(fresh).slice(1);
    assert.equal(rows3.length,64);
    assert.ok(rows3.every(row=>row[3]==='0'));
    assert.deepEqual(rows3.at(-1),['64','65','He','0','ok']);
    console.log('PASS atom coordination: filter, translated count, invalidation, missing element, cancel, retry and DAT');
    const large=await cdp.eval('('+String(async()=>{
        const worker=structureWorker(),n=16385;
        try {
            const text=[9.5,.5].map((x,k)=>n+'\nLattice="10 0 0 0 10 0 0 0 10" pbc="T T T" step='+k+
                ' Properties=species:S:1:pos:R:3:id:I:1\n'+
                Array.from({length:n},(_,i)=>'He '+x+' '+(i%10)+' 0 '+(i+1)+'\n').join('')).join('');
            await worker.request('open',{text,format:'extxyz'});
            const frame=await worker.request('frame',{index:1});
            frame.atoms.reverse();
            const data=await worker.request('particleProperties',{frame,settings:{property:'displacement',reference:0,coordinates:'mic'}});
            return [data.referenceStep,data.mode,data.values.length,data.values.every(x=>x===1),data.images?.classified];
        } finally { worker.stop(); }
    })+')()');
    assert.deepEqual(large,[0,'mic',16385,true,16385]);
    console.log('PASS displacement: immediate invalidation, periodic and Cartesian, locked range, missing ID, DAT, worker and Rust');
};
