'use strict';

// Runs in the temporary upgrades fixture, after the successful join. Capture
// the JSON locally and do not allow the synthetic files to reach Downloads.
module.exports=async ({call,click,wait,assert,cdp,dump,get})=>{
    const choose=async (a,b)=>{
        await click('[data-rs=stitch-clear]');
        await call((first,second)=>{
            const data=new DataTransfer();
            data.items.add(new File([first],'source.dump'));
            data.items.add(new File([second],'restart.dump'));
            fixture.inputs=Array.from(data.files);
            const input=document.querySelector('[data-rs=stitch-files]');
            input.files=data.files;
            input.dispatchEvent(new Event('change',{bubbles:true}));
        },a,b);
        await click('[data-rs=stitch-preview]');
        await wait('detailed conflict','!!document.querySelector("[data-rs=stitch-conflict]")');
        assert.equal(await call(()=>document.querySelector('[data-rs=stitch-export]').disabled),true);
    };
    const first=dump(0)+dump(10);
    const second=dump(10).replace('1 1 1 0 0','1 1 1.000004 0 0')+dump(20);
    await choose(first,second);
    assert.match(await get('[data-rs=stitch-source-left]'),/source\.dump.*第 2 帧.*步 10.*原子 ID 1/);
    assert.match(await get('[data-rs=stitch-source-right]'),/restart\.dump.*第 1 帧.*步 10.*原子 ID 1/);
    assert.match(await get('[data-rs=stitch-source-right]'),/x=1\.000004 · 笛卡尔坐标 \(1\.000004, 0, 0\)/);
    assert.match(await get('[data-rs=stitch-rule]'),/笛卡尔距离 .* > 容差 0\.000001/);
    await click('[data-rs=stitch-source-right] summary');
    assert.match(await get('[data-rs=stitch-source-right] pre'),/ITEM: ATOMS id type x y z\n1 1 1\.000004 0 0/);
    for(const side of ['right','left']){
        await click('[data-rs=stitch-locate-'+side+']');
        const current=await call(()=>document.querySelector('.rs-stitch tr[aria-current=true]')===document.activeElement
            ? document.activeElement.cells[1].textContent : '');
        assert.equal(current,side==='left'?'source.dump':'restart.dump');
    }
    assert.equal(await call(()=>document.querySelector('[data-rs=stitch-tolerance]').valueAsNumber),1e-6);
    assert.deepEqual(await call(()=>Promise.all(fixture.inputs.map(file=>file.text()))),[first,second]);
    await call(()=>{
        const create=URL.createObjectURL,blobs=new Map();
        URL.createObjectURL=blob=>{
            const url=create.call(URL,blob);blobs.set(url,blob);return url;
        };
        document.addEventListener('click',function capture(e){
            const link=e.target.closest('a[download]');
            if(!link)return;
            e.preventDefault();document.removeEventListener('click',capture,true);URL.createObjectURL=create;
            blobs.get(link.href).text().then(text=>fixture.stitchReport=JSON.parse(text));
        },true);
    });
    await click('[data-rs=stitch-report]');
    await wait('JSON report captured','!!fixture.stitchReport');
    const report=await call(()=>fixture.stitchReport);
    assert.equal(report.complete,false);
    assert.equal(report.conflict.comparison.column,'x');
    assert.equal(report.conflict.comparison.left.frame,2);
    assert.equal(report.conflict.comparison.right.frame,1);
    assert.doesNotMatch(JSON.stringify(report),/ITEM: ATOMS id|1 1 1\.000004 0 0/);
    await click('.rs-stitch tbody tr:nth-child(2) [data-rs=stitch-up]');
    assert.ok(await call(()=>!document.querySelector('[data-rs=stitch-conflict]')&&
        document.querySelector('[data-rs=stitch-export]').disabled&&document.querySelector('[data-rs=stitch-report]').disabled));
    const custom=value=>dump(10).replace('id type x y z','id type x y z c_phase')
        .replace('1 1 1 0 0','1 1 1 0 0 '+value).replace('2 1 2 2 2','2 1 2 2 2 stable');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    try{
        await choose(custom('stable'),custom('<em>changed</em>'));
        assert.match(await get('[data-rs=stitch-conflict]'),/Column c_phase/);
        assert.equal(await get('[data-rs=stitch-rule]'),'Tokens must match verbatim');
        assert.equal(await call(()=>!!document.querySelector('[data-rs=stitch-conflict] em')),false);
        await call(()=>{
            const input=document.querySelector('[data-rs=stitch-stride]');
            input.value='10';input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        assert.equal(await call(()=>!!document.querySelector('[data-rs=stitch-conflict]')),false);
    }finally{
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    }
    console.log('PASS stitch conflict: source frames and lines, safe JSON, exact tokens, locate and invalidate.');
};
