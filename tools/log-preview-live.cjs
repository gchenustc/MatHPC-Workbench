'use strict';
// RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=logs node tools/test_structure_live.js <Edge>
// A real temporary local workspace and a renderer-only remote watch fixture.
module.exports=async({exec,wait,seen,no,fit,lang,click,open,sid,assert,fs,demo,path})=>{
    const sample=path.join(demo,'notes.txt');
    const body='initial <b>plain</b>\n'+'line 12345\n'.repeat(53000)+'tail [晶] 🧪\n';
    await fs.writeFile(sample,body);
    await open('notes.txt');await seen('.local-log pre');
    const local=action=>click('.local-log [data-log="'+action+'"]');
    const localReady=()=>wait('segment ready','document.querySelector(".local-log [data-log=end]")?.parentElement.inert===false');
    const view=()=>exec(()=>document.querySelector('.local-log pre').textContent.slice(0,60));
    const actual=()=>exec(()=>document.querySelector('.local-log [role=status]').textContent);
    assert.match(await view(),/^initial <b>/);
    assert.equal(await exec(()=>!!document.querySelector('.local-log pre b')),false);
    await exec(()=>{
        const field=document.querySelector('.local-log input');
        field.value='[晶]';field.dispatchEvent(new Event('input'));
    });
    await local('find');
    assert.match(await exec(()=>document.querySelector('.local-log [role=status]:last-child')?.textContent||''),/本段未找到/);
    await local('next');await localReady();
    assert.doesNotMatch(await view(),/^initial/);
    await local('previous');await localReady();assert.match(await view(),/^initial/);
    await local('end');await localReady();
    await local('find');
    assert.equal(await exec(()=>document.querySelector('.local-log pre mark')?.textContent),'[晶]');
    assert.equal(await exec(()=>document.querySelector('.local-log [data-log=next]').disabled),true);
    await fit('.local-log',[[1200,900,1],[820,640,1.25],[390,720,1]]);
    await fs.writeFile(sample,'new run');
    await local('refresh');await localReady();
    assert.equal(await view(),'new run');assert.match(await actual(),/截断/);
    await fs.writeFile(sample,'\0binary');
    await local('refresh');await localReady();
    assert.equal(await view(),'new run');assert.match(await actual(),/上次片段/);
    await click('.local-log header button');await no('.local-log');
    await fs.writeFile(sample,'English fresh segment');
    await lang('en');await open('notes.txt');await seen('.local-log pre');
    assert.doesNotMatch(await exec(()=>document.querySelector('.local-log').innerText),/[\u3400-\u9fff]/);
    await click('.local-log header button');await no('.local-log');
    console.log('PASS read-only local log paging, UTF-8 tail, segment-only literal search, truncation, failed refresh and bilingual controls');

    await exec(async server=>{
        const room=window.logQA={original:rpc,events:[],next:'baseline',size:20,origin:20};
        rpc=async(action,p,...args)=>{
            if(action!=='read'||p.path!=='/fixture/user-log.log')return room.original(action,p,...args);
            const regular=text=>({offset:0,text,size:room.size,length:new TextEncoder().encode(text).length,modified:1234});
            if(!p.follow)return regular(p.position==='start'?'start':'previous log');
            if(!p.watch)throw Error('expected watch');
            room.events.push(p);
            const status=room.next;
            if(status==='error')throw Error('fixture disconnected');
            if(status==='legacy')return regular('ordinary tail on old backend');
            if(status==='hold')return new Promise(resolve=>{room.release=()=>resolve(regular('late update'));});
            if(!p.newOnly)return regular('previous log');
            if(status==='baseline')room.origin=room.size;
            if(status==='growth')room.size+=4;
            if(status==='truncated')room.size=3;
            if(status==='gap')room.size+=70000;
            const reset=['gap','truncated','replaced'].includes(status);
            const line=status==='growth'?'run\n':'';
            return {offset:reset?room.size:room.origin,text:line,size:room.size,length:reset?0:room.size-room.origin,modified:1234,
                pageOffset:reset?room.size:room.origin,watchStatus:status,watchOrigin:room.origin,watchProof:'bound-'+room.events.length,
                delta:['growth','stable'].includes(status)};
        };
        await loadFile(server,'/fixture/user-log.log');
    },sid);
    const segment=()=>exec(()=>document.querySelector('#content').textContent);
    const state=()=>exec(()=>document.querySelector('#readNotice').dataset.state);
    const step=event=>exec(async event=>{logQA.next=event;await refreshRead('end',0,true);},event);
    const start=async()=>{
        await exec(()=>{logQA.next='baseline';});await click('#followNew');
        await wait('new-only cursor established','follow && followCursor && !readerRead && document.querySelector("#readNotice").dataset.state==="new"');
        assert.equal(await segment(),'');
    };
    try{
        assert.equal(await exec(()=>logQA.events.length),0);
        await exec(()=>{document.querySelector('#searchText').value='log';});await click('#searchNext');
        await click('#follow');await wait('ordinary follow active','logQA.events.length===1 && !readerRead');
        assert.equal(await exec(()=>document.querySelector('#content mark')?.textContent),'log');
        await click('#follow');assert.equal(await state(),'paused');
        await start();await step('growth');await step('stable');await step('growth');
        assert.equal(await segment(),'run\nrun\n');
        assert.equal(await exec(()=>logQA.events.at(-1).watchSize),24);
        await step('replaced');assert.equal(await state(),'replaced');assert.equal(await segment(),'');
        assert.equal(await exec(()=>follow),false);
        await start();await step('growth');await step('truncated');
        assert.equal(await state(),'truncated');assert.equal(await segment(),'');
        await start();await step('gap');assert.equal(await state(),'gap');assert.equal(await segment(),'');
        await start();await step('growth');await step('error');
        assert.equal(await state(),'error');assert.equal(await segment(),'run\n');
        assert.equal(await exec(()=>follow),false);
        await exec(()=>{logQA.next='legacy';});await click('#followNew');
        await wait('old backend cannot present tail as new','!follow && document.querySelector("#readNotice").textContent.includes("unavailable")');
        assert.equal(await segment(),'run\n');
        await start();
        await exec(()=>{logQA.next='hold';logQA.held=refreshRead('end',0,true);});
        await click('#start');await wait('manual start loaded','document.querySelector("#content").textContent==="start"');
        await exec(async()=>{logQA.release();await logQA.held;});
        assert.equal(await segment(),'start');
        assert.equal(await exec(()=>follow),false);
        assert.doesNotMatch(await exec(()=>document.querySelector('.rdt-read-paging').innerText),/[\u3400-\u9fff]/);
        console.log('PASS opt-in remote tail and verified deltas, pause, replacement, truncation, gap, read failure and late reply isolation');
    }finally{
        await exec(()=>{stopFollow();rpc=logQA.original;});
    }
};
