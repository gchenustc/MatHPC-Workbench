'use strict';

// Part of the synthetic xrd flow in research-extension-live.cjs. All saves use
// the fixture bridge; these are invented samples, not diffraction or charge data.
module.exports=async function compare({assert,cdp,call,seen,click,text,edit,save,wait,disabled}) {
    const stack='.swb-xrd-stack',charge='.swb-charge-compare';
    const a=name=>'[data-action=xrd-stack-'+name+']';
    const s=name=>'[name=xrdStack'+name+']';
    const lang=code=>cdp.eval('window.rdtLocale.setLanguage('+JSON.stringify(code)+')');
    const narrow=async selector=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:420,height:740,deviceScaleFactor:1,mobile:false});
        try {
            await seen('.swb-find-tools');
            if (await cdp.eval('!document.querySelector(".swb-inspector-shell").offsetWidth')) await click('.swb-find-tools');
            await seen(selector);
            const result=await call(async q=>{
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                const node=document.querySelector(q);
                const clipped=[...node.querySelectorAll('input,select,textarea,button,img')].filter(n=>{
                    const b=n.getBoundingClientRect(),outer=node.getBoundingClientRect();
                    return b.width && (b.left<outer.left-1 || b.right>outer.right+1);
                });
                return {visible:!!node.offsetWidth,overflow:Math.max(0,node.scrollWidth-node.clientWidth-1),
                    clipped:clipped.map(n=>n.name || n.textContent)};
            },selector);
            assert.deepEqual(result,{visible:true,overflow:0,clipped:[]});
        } finally {
            if (await cdp.eval('document.querySelector(".swb-back-to-view")?.offsetWidth')) await click('.swb-back-to-view');
            await cdp.send('Emulation.clearDeviceMetricsOverride');
            await seen(selector);
        }
    };
    const upload=async traces=>call((bodies)=>{
        const dt=new DataTransfer();
        for (const [i,data] of bodies.entries()) dt.items.add(new File([data],'private-test.'+i+'.txt'));
        const field=document.querySelector('[name=xrdStackFiles]');
        field.files=dt.files;field.dispatchEvent(new Event('change',{bubbles:true}));
    },traces);
    await click(stack+' > summary');
    await seen(a('pin'));
    assert.ok(await disabled(a('pin')),'stale single-trace result must not be pinned');
    await click('[data-action=simulate-xrd]');
    await seen(a('pin')+':enabled');
    await click(a('pin'));
    await seen(stack+' [data-role=peak-T1]');
    await edit('[name=xrdWavelength]',1.5);
    assert.ok(await disabled(a('pin')));
    await click('[data-action=simulate-xrd]');
    await click(a('pin'));
    assert.match(await text(stack+' [data-role=peak-T2]'),/波长不同/);
    await upload(['40 1\n42 80\n44 1','40 2\n42.25 120\n44 1']);
    await seen(s('XT4'));
    await edit(s('Base'),'T3');await edit(s('Low'),40);await edit(s('High'),44);
    await edit(s('XT4'),-0.25);await edit(s('YT4'),5);
    assert.match(await text(stack+' [data-role=peak-T4]'),/Δ 0\.25°/);
    await wait('four traces in preview','document.querySelector(".swb-xrd-stack img")?.naturalWidth>0');
    const receipts=require('./analysis-table-receipts.cjs');
    await receipts({assert,cdp,wait},stack,a('export'),{native:true});
    const normalized=await save(a('export'));
    await narrow(stack);
    assert.match(normalized.name,/powder-xrd-comparison.dat$/);
    assert.match(normalized.text,/^T4\tmeasured\t42\.25\t120\t42\t105$/m);
    assert.match(normalized.text,/T1 simulated.*λ=1\.6 Å.*T2 simulated.*λ=1\.5 Å/);
    await lang('en');await edit(s('Scale'),'source');
    assert.match(await text(stack+' > summary'),/Multiple traces/);
    assert.match((await save(a('export'))).text,/^T4\tmeasured\t42\.25\t120\t42\t125$/m);
    await upload(['20 1\n21 2','# theta,y\n20 1\n21 2']);
    await wait('rejected batch preserved existing stack','document.querySelector(".swb-xrd-stack").innerText.includes("Batch not added")');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-xrd-stack [data-role^=peak-]").length'),4);
    await click(stack+' .rdt-figure-export > summary');
    await edit(stack+' .rdt-figure-controls select','svg');
    const svg=await save(stack+' .rdt-figure-controls button');
    assert.match(svg.text,/T4 measured dx=-0\.25 dy=5 Δraw=0\.25/);
    await click(a('remove-T3'));
    assert.equal(await cdp.eval('document.querySelector("[name=xrdStackBase]").value'),'T1');
    await click(a('clear'));assert.ok(await disabled(a('export')));
    await click('.swb-section-choice[data-section=interaction]');
    await click('.swb-task-option[data-work-tool=electronic]');
    await seen(charge+' > summary');
    await click(charge+' > summary');
    assert.match(await text(charge+' > summary'),/Charge comparison/);
    await click('[data-action=charge-example]');
    await seen('[data-role=charge-groups]');
    await receipts({assert,cdp,wait},charge,'[data-action=charge-export]',{native:true,en:true});
    const exported=await save('[data-action=charge-export]');
    await narrow(charge);
    assert.match(exported.text,/Synthetic hand example/);
    assert.match(exported.name,/charge-comparison.dat$/);
    assert.match(exported.text,/^Demo\t1\tsurface\t2\t-0.6\t-0.3\t-0.4\t-0.2\t\t2.5$/m);
    assert.match(exported.text,/^Demo\t1\t1\tO\tterminal\|surface\t\t2\tO\t6\t-0.5\tO\t6\t-0.3\taligned$/m);
    await lang('zh-CN');
    assert.match(await text(charge+' > summary'),/电荷对照/);
    const source='[name=swb-compare-bader]';
    const bader=await cdp.eval('document.querySelector("[name=swb-compare-bader]").value');
    await edit(source,bader.replace('1,O,6','1,O,8'));
    assert.ok(!(await call(q=>document.querySelector(q).offsetWidth,charge+' [data-action=charge-export]')));
    await click('[data-action=charge-compare]');
    assert.match(await text('[data-role=charge-status]'),/中性参考不符/);
    await seen('[data-role=charge-sites]');
    assert.doesNotMatch((await save('[data-action=charge-export]')).text,/^Demo\t1\tsurface/m);
    await edit(source,bader.replace('bader_net_e','electrons'));
    await click('[data-action=charge-compare]');
    assert.match(await text('[data-role=charge-status]'),/bader_net_e/);
    console.log('PASS: synthetic charge and multi-XRD comparison, ZH/EN, no mutation or upload');
};
