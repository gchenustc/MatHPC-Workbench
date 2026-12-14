'use strict';
// Executed by reaction-free-energy-live.cjs on the isolated loopback page.
// Use the real electronic editor and its handlers, with no remote readers.
module.exports=async function analysisRecoveryLive({assert,call}){
    const result=await call(async()=>{
        const {mountElectronic}=await import('/structure/vasp-electronic-view.mjs');
        const host=document.createElement('div');document.body.append(host);
        const failing=new Set(['/C/OUTCAR']),reads=[];
        let saved;
        async function load(type,path){
            if(type==='kpoints')return {kind:'grid'};
            if(type==='dos')return {nions:1,spin:1,energy:[-1,0,1],density:[[1,2,1]],fermi:0};
            if(type==='fermi'){
                reads.push(path);
                if(failing.has(path))throw Error('Unavailable: '+path);
                return {fermi:path==='/A/OUTCAR'?0:.2,mode:-1};
            }
            throw Error('Optional fixture absent: '+type);
        }
        const dispose=mountElectronic(host,{folder:'/A',initial:{dos:'/A/DOSCAR'},resolve:path=>path,
            load,close:()=>{},saveData:async(name,text)=>{saved=text;},saveChart:async()=>{}});
        const get=s=>host.querySelector(s),all=s=>[...host.querySelectorAll(s)];
        const status=()=>get('.vout-status').textContent;
        const button=label=>all('button').find(node=>node.textContent===label);
        const reload=button('读取数据');
        const wait=async test=>{
            for(let n=0;n<200;n++){
                if(test())return;
                await new Promise(resolve=>setTimeout(resolve,15));
            }
            throw Error('Electronic view timeout: '+status());
        };
        const change=(node,value)=>{node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));};
        const run=async node=>{node.click();await wait(()=>!reload.disabled);};
        const save=async()=>{
            saved=undefined;button('导出 DOS DAT').click();
            await wait(()=>Boolean(saved));return saved;
        };
        try{
            await wait(()=>!reload.disabled);
            get('.electronic-files textarea').value='/B/DOSCAR\n/C/DOSCAR';
            await run(reload);
            change(get('option[value="case"]').parentNode,'case');
            await wait(()=>!get('.electronic-case-alignment').hidden);
            const cards=all('.electronic-case-reference');
            for(const [index,card] of cards.entries())
                change(card.querySelector('input[type=text]'),'/'+['A','B','C'][index]+'/OUTCAR');
            const refresh=button('读取各算例参考');
            await run(refresh);
            const first=status();
            failing.add('/B/OUTCAR');await run(refresh);
            const partial=status(),excluded=await save();
            const accept=cards[1].querySelector('[data-rs=reference-accept]');
            const retry=cards[1].querySelector('[data-rs=reference-retry]');
            if(accept.hidden||retry.hidden)throw Error('Missing recovery controls');
            accept.click();
            const accepted=await save();
            reads.length=0;await run(retry);
            const reset=await save(),retried=reads.slice();
            failing.clear();
            await run(retry);
            await run(cards[2].querySelector('[data-rs=reference-retry]'));
            const recovered=status(),ok=accept.hidden&&retry.hidden;
            change(get('option[value="case"]').parentNode,'file');
            const readFile=button('读取费米能');
            await wait(()=>!readFile.hidden);
            const filePath=readFile.parentNode.querySelector('input[type=text]');
            change(filePath,'/A/OUTCAR');
            await run(readFile);
            const loaded=!button('导出 DOS DAT').disabled;
            failing.add('/A/OUTCAR');await run(readFile);
            const blocked=button('导出 DOS DAT').disabled&&get('.electronic-preview').hidden;
            const fileWarning=host.textContent.includes('旧值未使用：0 eV');
            failing.clear();await run(readFile);
            const reopened=!button('导出 DOS DAT').disabled;
            return {first,partial,excluded,accepted,reset,retried,recovered,ok,loaded,blocked,fileWarning,reopened};
        }finally{dispose();host.remove();}
    });
    assert.match(result.first,/就绪 2 .*旧值 0.*缺失 1/);
    assert.doesNotMatch(result.first,/各算例参考已核对/);
    assert.match(result.partial,/就绪 1 .*旧值 1.*缺失 1 .*未使用 2/);
    assert.match(result.excluded,/case_reference_status=stale_excluded; inputs=\/B\/DOSCAR/);
    assert.match(result.excluded,/^\/A\/DOSCAR\t/m);
    assert.doesNotMatch(result.excluded,/^\/[BC]\/DOSCAR\t/m);
    assert.match(result.accepted,/case_reference_status=stale_accepted; inputs=\/B\/DOSCAR/);
    assert.match(result.accepted,/^\/B\/DOSCAR\t/m);
    assert.doesNotMatch(result.reset,/^\/B\/DOSCAR\t/m);
    assert.deepEqual(result.retried,['/B/OUTCAR']);
    assert.match(result.recovered,/各算例参考已核对/);
    assert.ok(result.ok);
    assert.ok(result.loaded&&result.blocked&&result.fileWarning&&result.reopened,'shared reference cannot reuse a failed offset');
    console.log('Pass: local draft close/Escape, JSON, conflict; DOS partial failure, stale consent, retry, exports.');
};
