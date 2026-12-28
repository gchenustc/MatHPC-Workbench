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
    await close();await lang('en');await click('#localFolder');await seen('.local-name[title="failed.mathpc.zip"]');
    await open('failed.mathpc.zip');await wait('digest failure','document.querySelector(".local-status").innerText.includes("checksums")');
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
    const remove=i=>exec(idx=>document.querySelectorAll('.rs-series-item')[idx].querySelector('[data-rs=remove-series]').click(),i);
    await overlay('Fresh');
    assert.equal(await prop('error-kind'),'keep');
    await set('error-cap',7);await tap('error-apply');
    assert.equal(await prop('error-kind'),'keep');
    await overlay('Test');
    await set('error-target',3);await set('error-kind','bounds');await set('error-low',4);await set('error-high',5);
    await tap('error-apply');assert.equal(await prop('error-kind'),'bounds');
    await exec(()=>{
        const node=document.querySelectorAll('.rs-series-item [data-rs=series-name]')[4];
        node.value='Updated low';
        for(const e of ['input','change'])node.dispatchEvent(new Event(e,{bubbles:true}));
    });
    assert.equal(await prop('error-low'),'4');
    await remove(1);assert.equal(await prop('error-target'),'2');
    assert.equal(await prop('error-low'),'3');assert.equal(await prop('error-high'),'4');
    await remove(4);assert.equal(await prop('error-kind'),'keep');
    await remove(2);assert.equal(await prop('error-target'),'');
    assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=error-apply]').disabled),true);
    await close();
    console.log('PASS uncertainty columns, replicate mean, saved and reopened figure, SVG identity, PNG, digest failure and responsive layout');
};
