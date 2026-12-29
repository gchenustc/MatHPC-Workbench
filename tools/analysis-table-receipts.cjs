'use strict';
// Intercept only the save reply. The workbench still creates the actual data.
// Never open a system dialog or use a real destination.
module.exports=async({cdp,assert,wait},scope,trigger,{en=false,native=false,reset,edit,format='dat'}={})=>{
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const activate=typeof trigger==='function'?trigger:()=>call(q=>document.querySelector(q).click(),trigger);
    const bridge=format==='png'?'saveStructureImage':'saveStructure';
    await call((native,bridge,format)=>{
        const q=fixture.tableProbe={calls:0};
        q.write=(name,data,bytes)=>{
            if(!name)throw Error('No filename');
            if(format==='png'){
                if(data!=='png'||new Uint8Array(bytes).subarray(0,8).join()!=='137,80,78,71,13,10,26,10')throw Error('Invalid PNG');
            }else if(typeof data!=='string'||!data.includes('\n'))throw Error('No table or field payload');
            if(native&&!name.toLowerCase().endsWith('.'+format))throw Error('Wrong filename '+name);
            q.calls++;
            if(q.delay)return new Promise(resolve=>{q.resolve=resolve;});
            return q.reply;
        };
        if(native){q.previous=window.rdtNative[bridge];window.rdtNative[bridge]=q.write;}
    },native,bridge,format);
    const read=()=>call(scope=>{
        const root=document.querySelector(scope);
        return root.querySelector('.swb-table-save')?.textContent??root.textContent.slice(-180);
    },scope);
    try{
        for(const [reply,match] of [
            [{downloadRequested:true,path:'browser.dat'},en?/Download requested/:/已请求下载/],
            [{},en?/not confirmed/:/未确认写入/],
            [false,en?/cancelled/i:/已取消导出/],
            [{canceled:true},en?/cancelled/i:/已取消导出/],
            [{error:'synthetic write failure'},/synthetic write failure/],
            [{path:'temporary/private/renamed.'+format},new RegExp((en?'Saved':'已保存')+'.*renamed[.]'+format)]
        ]){
            const n=await call(reply=>{fixture.tableProbe.reply=reply;return fixture.tableProbe.calls;},reply);
            await activate();
            await wait('analysis reached the save bridge','fixture.tableProbe.calls==='+String(n+1));
            const label=await read();
            assert.match(label,match,scope+' · '+label);
            assert.doesNotMatch(label,/private|browser\.dat/);
        }
        const n=await call(()=>{fixture.tableProbe.delay=true;return fixture.tableProbe.calls;});
        await activate();await wait('save bridge held','!!fixture.tableProbe.resolve');
        await activate();
        assert.equal(await cdp.eval('fixture.tableProbe.calls'),n+1,'one save dialog at a time');
        if(reset)await reset();
        if(edit)await edit();
        await call(format=>fixture.tableProbe.resolve({path:'private/late.'+format}),format);
        assert.equal((await read()).includes('late.'+format),!reset);
        console.log('PASS',format,'receipt, browser, cancellation, failure, rename and held reply',scope);
    }finally{
        await call((native,bridge)=>{
            if(native){
                if(fixture.tableProbe.previous)window.rdtNative[bridge]=fixture.tableProbe.previous;
                else delete window.rdtNative[bridge];
            }
            delete fixture.tableProbe;
        },native,bridge);
    }
};
