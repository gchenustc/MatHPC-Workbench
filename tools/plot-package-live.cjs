'use strict';
module.exports=async function archiveLive(ctx){
    const {assert,click,open,wait,screenshot,demo,fs,path,exec,settle,lang,press,field,fit,seen,no}=ctx;
    const table='Time (ps),Density,Lower,Upper,Trial 2\n'+Array.from({length:11},(_,i)=>{
        const y=Number((6+Math.sin(i*.65)*1.6+i*.08).toFixed(3));
        return [i,y,y-.2-.4*Math.sin(i)**2,y+.5+.4*Math.sin(i*.6)**2,y+.3-.65*Math.sin(i)].join(',');
    }).join('\n')+'\n';
    await fs.writeFile(path.join(demo,'mean.csv'),table);
    await click('#localFolder');await seen('.local-name[title="mean.csv"]');
    await exec(()=>{
        const mode=document.querySelector('.local-name[title="mean.csv"]').closest('.local-row').querySelector('select');
        mode.value='table';mode.dispatchEvent(new Event('change',{bubbles:true}));
        window.rdtNative.saveCp2kArchive=async (name,bytes,kind)=>{
            window.packed={name,kind,bytes:Array.from(new Uint8Array(bytes))};return {path:name};
        };
    });
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const preview=async()=>{
        try{await wait('plot loaded','document.querySelector(".rs-studio img")?.naturalWidth>0 && !document.querySelector(".rs-studio img").hidden',5000);}
        catch(e){console.error(await exec(()=>document.querySelector('.local-status')?.innerText+' '+document.querySelector('.rs-studio')?.innerText));throw e;}
    };
    const close=async()=>{await tap('close');await no(root);};
    async function numericalLimits(language){
        const proof=await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            const curves=[{label:'A',x:[0,1,2],y:[1,0,3]},{label:'B',x:[0,1,2],y:[3,Number.MIN_VALUE,1]}];
            const child=showFigureStudio(document,{curves},async()=>true);
            const get=k=>child.querySelector('[data-rs="'+k+'"]');
            try{
                child.querySelector('.rs-replicates').open=true;
                child.querySelectorAll('[data-rs=replicate-col]').forEach(n=>n.click());
                get('replicate-kind').value='sem';
                get('replicate-add').click();
                const status=get('status').textContent,n=get('error-target').length;
                get('replicate-kind').value='sd';
                get('replicate-add').click();
                return [status,n,get('error-target').length,get('mean-origin').textContent,get('preview').hidden];
            }finally{child.close();}
        });
        await no(root);
        assert.match(proof[0],language==='zh'?/第 2 行.*统一调整单位/:/out of range on row 2.*same unit/);
        assert.deepEqual(proof.slice(1,3),[2,3]);
        assert.match(proof[3],/3 \/ 3/);assert.equal(proof[4],false);
    }
    async function reviewUnits(language){
        const chip='.rs-studio [data-rs=x-unit-review]',dialog='.rs-unit-review';
        const locate=dialog+' [data-rs=x-unit-locate]';
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            window.xReviewZip=null;
            const text='# units: fs,K\nTime,First\n0,230\n500,232\n1000,236\n';
            const panel=showNumericTable(document,'time.csv',{text,size:text.length},async item=>{
                window.xReviewZip=Array.from(new Uint8Array(await item.blob.arrayBuffer()));
                return true;
            });
            panel.querySelector('[data-rs=overlay]').open=true;
        });
        await preview();await no(chip);
        const add=async (csv,n)=>{
            await set('units',true);
            await exec(text=>{
                const d=new DataTransfer(),input=document.querySelector('.rs-studio [data-rs=import-file]');
                d.items.add(new File([text],'source.csv',{type:'text/csv'}));
                input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));
            },csv);
            await wait('X overlay '+n,'document.querySelectorAll(".rs-studio [data-rs=series-name]").length==='+n);
        };
        await add('Time (ps),Free\n0,0\n1,2',2);await no(chip);
        await add('# units: ps,K\nTime,Other\n0,230\n0.5,232\n1,236',3);
        await seen(chip);
        const label=await exec(()=>document.querySelector('[data-rs=x-unit-review]').innerText);
        assert.match(label,language==='zh'?/X 轴单位不同.*fs \/ ps/:/X units differ.*fs \/ ps/);
        await click(chip);await seen(dialog);await fit(dialog);
        assert.deepEqual(await exec(()=>[...document.querySelectorAll('.rs-unit-review tbody tr')].map(n=>n.cells[1].textContent)),
            ['fs',language==='zh'?'未声明':'Not declared','ps']);
        for(const type of ['keyDown','keyUp'])await ctx.cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await no(dialog);await seen(root);
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'x-unit-review');
        await click(chip);await seen(locate);await click(dialog+' tbody tr:last-child [data-rs=x-unit-locate]');
        await no(dialog);
        assert.equal(await exec(()=>document.activeElement===document.querySelectorAll('.rs-studio [data-rs=series-visible]')[2]),true);
        await exec(()=>document.activeElement.click());await no(chip);
        await tap('plot-undo');await seen(chip);await tap('plot-redo');await no(chip);
        await tap('plot-undo');await seen(chip);
        await exec(()=>document.querySelectorAll('.rs-studio [data-rs=remove-overlay]')[1].click());
        await no(chip);await tap('plot-undo');await seen(chip);
        await set('format','zip');await tap('save-figure');
        await wait('mixed unit package','!!window.xReviewZip');
        const roundTrip=await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {model}=await readPlotArchive(Uint8Array.from(window.xReviewZip).buffer);
            return model.curves.map(c=>[c.xUnit||'',Array.from(c.x)]);
        });
        assert.deepEqual(roundTrip,[['fs',[0,500,1000]],['',[0,1]],['ps',[0,.5,1]]]);
        if(language==='zh')await fs.writeFile(path.join(demo,'mixed-x.mathpc.zip'),Buffer.from(await exec(()=>window.xReviewZip)));
        await close();
    }
    await reviewUnits('zh');
    await numericalLimits('zh');
    await open('mean.csv');await preview();await tap('open-errors');
    await set('error-kind','bounds');await set('error-low',2);await set('error-high',1);await tap('error-apply');
    assert.match(await exec(()=>document.querySelector('.rs-studio [data-rs=status]').innerText),/未包含/);
    await set('error-low',1);await set('error-high',2);await set('error-meaning','95% interval');await tap('error-apply');
    assert.ok(await exec(()=>document.querySelector('.rs-studio .rs-has-bars').innerText.includes('Y')));
    await set('error-axis','x');await set('error-kind','fixed');await set('error-amount',.12);
    await tap('error-apply');await set('series-points',true);await set('yLabel','Density (g/cm³)');
    await set('title','Density vs time');await set('error-axis','y');await set('format','zip');
    await fit(root);
    const summary='.rs-studio [data-rs=package-note]';
    assert.match(await exec(()=>document.querySelector('.rs-studio [data-rs=package-note]').innerText),/坐标范围外/);
    await click(summary+' button');await seen('.rd-reading-dialog[open]');
    assert.match(await exec(()=>document.querySelector('.rd-reading-dialog').innerText),/SVG 与校验清单/);
    await click('.rd-reading-close');await no('.rd-reading-dialog');
    await wait('focus returns to the archive note','document.activeElement.matches(".rs-studio [data-rs=package-note] button")');
    await exec(()=>document.querySelector('[data-rs=errors]').scrollIntoView({block:'start'}));await settle();
    await screenshot('plot-errors-zh',root,true);
    await tap('save-figure');await wait('archive created','!!window.packed');
    const {name,kind,bytes}=await exec(()=>window.packed);
    assert.equal(kind,'figure');assert.match(name,/\.mathpc\.zip$/);
    const zip=Buffer.from(bytes);
    assert.ok(zip.includes('95% interval') && zip.includes('class="uncertainty"'));
    await fs.writeFile(path.join(demo,name),zip);
    const changed=Buffer.from(zip);
    const at=changed.indexOf('95% interval');assert.ok(at>0);changed[at]=56;
    await fs.writeFile(path.join(demo,'failed.mathpc.zip'),changed);
    await set('format','svg');await tap('save-figure');
    await wait('svg output','window.fixture.saves.at(-1)?.text?.includes("uncertainty")');
    const saved=await exec(()=>window.fixture.saves.at(-1).text);
    await click('.rs-replicates summary');
    await exec(()=>{
        const entries=document.querySelectorAll('[data-rs=replicate-col]');
        entries[0].click();entries[3].click();
    });
    await set('replicate-kind','sem');await tap('replicate-add');
    assert.ok(await exec(()=>document.querySelectorAll('.rs-has-bars').length===2));
    const means=()=>exec(()=>{
        const get=k=>document.querySelector('.rs-studio [data-rs='+k+']');
        return {names:[...document.querySelectorAll('.rs-studio [data-rs=series-name]')].map(n=>n.value),
            disabled:[...document.querySelectorAll('.rs-studio [data-rs=replicate-col]')].map(n=>n.disabled),
            hint:get('mean-origin').textContent,sources:[...get('mean-origin').querySelectorAll('li')].map(n=>n.textContent),
            count:get('replicate-count').textContent,canAdd:!get('replicate-add').disabled};
    });
    const state=await means();
    assert.deepEqual(state.disabled,[false,false,false,false,true]);
    assert.deepEqual(state.sources,['Density','Trial 2']);
    assert.match(state.hint,/n=2.*有效行 11 \/ 11/);
    assert.equal(state.count,'已选 2');
    await tap('replicate-add');
    assert.deepEqual((await means()).names.slice(-2),['Mean ± SEM (n=2)','Mean ± SEM (n=2) · 2']);
    await tap('error-clear');
    assert.equal((await means()).names.at(-1),'Mean (n=2)');
    assert.deepEqual((await means()).disabled.slice(-2),[true,true]);
    await tap('plot-undo');assert.equal((await means()).names.at(-1),'Mean ± SEM (n=2) · 2');
    await tap('plot-redo');assert.equal((await means()).names.at(-1),'Mean (n=2)');
    await exec(()=>window.packed=null);
    await set('format','zip');await tap('save-figure');
    await wait('mean snapshot saved','!!window.packed');
    await fs.writeFile(path.join(demo,'replicate.mathpc.zip'),Buffer.from(await exec(()=>window.packed.bytes)));
    await close();await lang('en');await click('#localFolder');await seen('.local-name[title="failed.mathpc.zip"]');
    await open('failed.mathpc.zip');await wait('digest failure','document.querySelector(".local-status").innerText.includes("checksums")');
    await reviewUnits('en');
    await open('mixed-x.mathpc.zip');await preview();await seen('.rs-studio [data-rs=x-unit-review]');await close();
    console.log('PASS X-unit review, label-only control, visibility focus, undo, removal and ZIP with raw fs and ps in both languages');
    await numericalLimits('en');
    await open(name);await preview();assert.ok(await exec(()=>document.querySelector('.rs-studio [data-rs=status]').innerText.includes('SHA-256')));
    await tap('open-errors');assert.equal(await exec(()=>document.querySelector('[data-rs=error-meaning]').value),'95% interval');
    assert.equal(await exec(()=>document.querySelector('[data-rs=error-kind]').value),'keep');
    await tap('error-apply');
    await fit(root);await screenshot('plot-errors-en',root,true);
    await exec(()=>window.fixture.saves.length=0);await tap('save-figure');
    await wait('round trip SVG','window.fixture.saves.length===1');
    assert.equal(await exec(()=>window.fixture.saves.at(-1).text),saved);
    await set('format','png');await tap('save-figure');
    await wait('PNG saved','document.querySelector(".rs-studio [data-rs=status]").innerText.includes("Plot saved")');
    // Adding columns with familiar labels must not rebind a restored interval.
    await set('units',true);
    const overlay=async suffix=>{
        await exec(name=>{
            const dt=new DataTransfer();
            const csv='Time,Lower,Upper,'+name+'\n'+Array.from({length:11},(_,i)=>[i,0,20,6+i*.1].join(',')).join('\n');
            dt.items.add(new File([csv],'overlay.csv',{type:'text/csv'}));
            const input=document.querySelector('.rs-studio [data-rs=import-file]');
            input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        },suffix);
        await wait('overlay imported','[...document.querySelectorAll(".rs-studio [data-rs=series-name]")].some(x=>x.value==='+JSON.stringify(suffix)+')');
    };
    const prop=k=>exec(key=>document.querySelector('.rs-studio [data-rs='+key+']').value,k);
    const names=()=>exec(()=>[...document.querySelectorAll('.rs-studio [data-rs=series-name]')].map(n=>n.value));
    const origin=()=>exec(()=>document.querySelector('.rs-studio [data-rs=error-origin]')?.textContent||'');
    const remove=i=>exec(idx=>document.querySelectorAll('.rs-series-item')[idx].querySelector('[data-rs=remove-series]').click(),i);
    await overlay('Fresh');
    assert.equal(await prop('error-kind'),'keep');
    assert.match(await origin(),/No link/);
    assert.deepEqual((await names()).slice(1),['[1] Lower','[1] Upper','Fresh']);
    await set('error-cap',7);await tap('error-apply');
    assert.equal(await prop('error-kind'),'keep');
    await overlay('Test');
    assert.deepEqual((await names()).slice(-3),['[2] Lower','[2] Upper','Test']);
    await set('error-target',3);await set('error-kind','bounds');await set('error-low',4);await set('error-high',5);
    await tap('error-apply');assert.equal(await prop('error-kind'),'bounds');
    await exec(()=>{
        const node=document.querySelectorAll('.rs-series-item [data-rs=series-name]')[4];
        node.value='Updated low';
        for(const e of ['input','change'])node.dispatchEvent(new Event(e,{bubbles:true}));
    });
    assert.equal(await prop('error-low'),'4');
    assert.match(await origin(),/renamed/);
    const beforeDrop=await names();
    await exec(()=>document.querySelector('.rs-studio [data-rs=overlay]').open=true);
    await settle();await fit(root);
    await click('.rs-studio .rs-overlay-row:nth-child(2) [data-rs=remove-overlay]');
    assert.deepEqual(await names(),beforeDrop.slice(0,4));
    assert.equal(await prop('error-kind'),'keep');
    assert.match(await origin(),/Source removed/);
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'remove-overlay');
    await overlay('Again');
    assert.deepEqual((await names()).slice(4),['[3] Lower','[3] Upper','Again']);
    assert.equal(await prop('error-low'),'');assert.equal(await prop('error-high'),'');
    assert.match(await origin(),/Source removed/);
    await exec(()=>window.packed=null);
    await set('format','zip');await tap('save-figure');
    await wait('overlay package saved','!!window.packed');
    const {readPlotArchive}=await import('../web/structure/plot-package.mjs');
    const imported=await readPlotArchive(Uint8Array.from(await exec(()=>window.packed.bytes)));
    const interval=imported.model.curves.find(c=>c.label==='Fresh').errors.y;
    assert.deepEqual(interval.sources,['[2] Lower','[2] Upper']);
    assert.equal(interval.minus[0],6);assert.equal(interval.plus[0],14);
    assert.ok(imported.model.curves.every(c=>!c.overlayGroup));
    await tap('plot-undo');await tap('plot-undo');
    assert.deepEqual(await names(),beforeDrop);
    await tap('plot-redo');assert.deepEqual(await names(),beforeDrop.slice(0,4));
    await tap('plot-undo');await set('error-target',3);
    assert.equal(await prop('error-low'),'4');
    assert.equal(await prop('error-high'),'5');
    assert.match(await origin(),/renamed/);
    await remove(1);assert.equal(await prop('error-target'),'2');
    assert.equal(await prop('error-low'),'3');assert.equal(await prop('error-high'),'4');
    await remove(4);assert.equal(await prop('error-kind'),'keep');
    await remove(2);assert.equal(await prop('error-target'),'');
    assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=error-apply]').disabled),true);
    await close();
    await open('replicate.mathpc.zip');await preview();await tap('open-errors');
    const {names:restored}=await means();
    assert.deepEqual(restored.slice(-2),['Mean ± SEM (n=2)','Mean (n=2)']);
    await set('error-target',restored.length-1);
    assert.match((await means()).hint,/Valid rows 11 \/ 11.*No link/);
    assert.deepEqual((await means()).sources,['Density','Trial 2']);
    assert.deepEqual((await means()).disabled.slice(-2),[true,true]);
    await set('units',true);await overlay('Replica');
    await click('.rs-replicates summary');
    await exec(()=>{
        const items=document.querySelectorAll('.rs-studio [data-rs=replicate-col]');
        items[0].click();items[items.length-1].click();
    });
    await tap('replicate-add');
    const latest=await means(),last=latest.names.length-1;
    assert.deepEqual(latest.sources,['Density','Replica']);
    await exec(i=>{
        const node=document.querySelectorAll('.rs-studio [data-rs=series-name]')[i];
        node.value='Custom result';
        for(const event of ['input','change'])node.dispatchEvent(new Event(event,{bubbles:true}));
    },last);
    await tap('error-clear');assert.equal((await means()).names.at(-1),'Custom result');
    await remove(last-1);
    assert.match((await means()).hint,/Sample removed/);
    assert.equal((await means()).canAdd,false);
    await tap('plot-undo');await set('error-target',last);
    assert.doesNotMatch((await means()).hint,/Sample removed|No link/);
    await tap('plot-redo');await set('error-target',last-1);
    assert.match((await means()).hint,/Sample removed/);
    await close();
    console.log('PASS duplicate means, independent inputs only, saved mean after clearing bars, source removal and undo');
    console.log('PASS unrepresentable SEM identifies row without adding a series, recovery with SD in both languages');
    console.log('PASS uncertainty sources, independent overlay groups, undo/redo, replicate mean, reopened figure, SVG identity, PNG and digest failure');
};
