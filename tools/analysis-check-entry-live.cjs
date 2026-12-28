'use strict';
// Real local-workspace fixture + exact selected file. No remote calls or sibling reads.
module.exports=async({cdp,exec,assert,open,wait,press,seen,no,click,back,settle,fit,lang,testOutcar,cp2k,lammps})=>{
    const root='.rs-output-audit',button='.rs-open-output-audit';
    const active='[data-rs=oa-active]';
    const read=async()=>exec(()=>window.checkTrace.calls);
    const attach=async()=>exec(()=>{
        const {readLocal}=window.rdtNative;
        // Pre-existing source tokens belong to the analysis page's lazy charts.
        const fresh=new Set(),trace=window.checkTrace={calls:[],mode:'normal'};
        window.rdtNative.readLocal=async(a,p)=>{
            const raw=await readLocal(a,p);
            if(a==='structureStat')fresh.add(raw?.source);
            if(p.source&&!fresh.has(p.source))return raw;
            trace.calls.push([a,p.path,p.source,raw?.source,p.offset,p.length]);
            if(a==='structureStat'&&trace.mode==='large')return {...raw,size:24*1024*1024+1};
            if(a==='structureChunk'&&trace.mode==='defer')await new Promise(r=>trace.release=r);
            return raw;
        };
        trace.restore=()=>{window.rdtNative.readLocal=readLocal;};
    });
    const source=(id,prop='value')=>exec((i,p)=>document.querySelector('[data-rs=oa-'+i+']')?.[p],id,prop);
    const load=async()=>{
        await click(active);
        await wait('active settled','!document.querySelector("[data-rs=oa-active]").disabled && !!document.querySelector("[data-rs=oa-note]").textContent.trim()');
    };
    for(const [filename,ready,text,slot] of [
        ['OUTCAR','.vout .review-results:enabled',testOutcar,'main'],
        ['run-01.out','.cp2k-output .review-results:enabled',cp2k,'main'],
        ['log.lammps','.la-plot',lammps,'other']
    ]){
        console.log('Analysis checks · opening',filename);
        await open(filename);
        await seen(ready);await seen(button);
        if(filename==='OUTCAR')await wait('OUTCAR index finished','document.querySelector(".vout-status")?.textContent.includes("已读取")');
        await settle();
        console.log('Analysis checks · index ready',filename);
        await attach();
        await click(button);await seen(root+'[open]');await seen(active);await settle();
        assert.equal(await source('active','title'),filename);
        assert.equal(await source(slot),'');
        assert.deepEqual(await read(),[],'no implicit source read');
        await load();
        assert.equal(await source(slot),text.replace(/\r\n/g,'\n'),await source('note','textContent'));
        const calls=await read();
        const bytes=Buffer.byteLength(text),block=1024*1024;
        const chunks=Math.ceil(bytes/block);
        assert.deepEqual(calls.map(c=>c[0]),['structureStat',...Array(chunks).fill('structureChunk'),'structureClose']);
        assert.ok(calls[0][1].endsWith('/'+filename));
        for(const [i,c] of calls.slice(1,-1).entries()){
            assert.equal(c[1],calls[0][1]);
            assert.equal(c[2],calls[0][3]);
            assert.equal(c[4],i*block);
            assert.equal(c[5],Math.min(bytes-i*block,block));
        }
        assert.equal(calls.at(-1)[2],calls[0][3]);
        console.log('Analysis checks · read and close verified',filename);
        await fit(root,[[720,540,1],[390,640,1.25]]);
        await exec(()=>{checkTrace.calls=[];checkTrace.mode='large';});
        await load();
        assert.match(await source('note','textContent'),/24 MiB/);
        assert.equal(await source('save','disabled'),true);
        assert.deepEqual((await read()).map(c=>c[0]),['structureStat','structureClose']);
        await exec(()=>{checkTrace.calls=[];checkTrace.mode='defer';});
        await click(active);
        await wait('reading before close','!!window.checkTrace.release');
        console.log('Analysis checks · cancelling pending read',filename);
        await press('close',root);await no(root);
        await click(button);await seen(active);
        await exec(()=>checkTrace.release());
        await wait('source returned','window.checkTrace.calls.some(c=>c[0]==="structureClose")');
        await settle();
        assert.equal(await source(slot),'','late result reached another dialog');
        assert.equal(await source('note','textContent'),'');
        await exec(()=>checkTrace.restore());
        await lang('en');await settle();
        assert.equal(await source('active','textContent'),'Load current output');
        await press('close',root);await no(root);
        await lang('zh-CN');await back();
    }
    console.log('PASS analysis check entry · all engines, explicit reads, limits, cancellation and language');
};
