'use strict';

// RDT_STRUCTURE_OVERWRITE_ONLY=1. Exercise the normal remote file-list →
// workbench → export route. The two single-file RPCs below use memory only;
// the shared server mock still forbids replacing any of its own fixtures.
module.exports=async ({cdp,f,wait,nav,assert,button,click,clickText,set,source,sid,listing,openSource,frame})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();await openSource();await frame(1,4);
    const original=f.files.get(source);
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const target='已有 模型.vasp',fresh='new.vasp',blocked='link.vasp';
    const refusals={[source.slice(source.lastIndexOf('/')+1)]:'格式不匹配','link.vasp':'拒绝覆盖符号链接','other.xyz':'格式不匹配',
        'mismatch.vasp':'无法核对远程保存目标','missing-token.vasp':'不能安全覆盖'};
    const base=source.slice(0,source.lastIndexOf('/')+1);
    await evaluate((server,source,base,target,fresh,blocked,refusals)=>{
        const request=window.fetch;
        const state=fixture.remoteSave={probes:[],writes:[],current:'before'};
        const version=()=>state.current==='before'?'a'.repeat(64):'b'.repeat(64);
        window.fetch=async(url,init)=>{
            const call=url==='/rpc'&&init?.body&&JSON.parse(init.body);
            if(!['structureExportProbe','structureExport'].includes(call?.action))return request(url,init);
            const args=JSON.parse(call.json),{name}=args,path=base+name;
            const probe=call.action==='structureExportProbe';
            (probe?state.probes:state.writes).push(args);
            if(args.server!==server||args.source!==source||![target,fresh,...refusals].includes(name))
                return Response.json({error:'unexpected target'});
            if(probe){
                if(name===fresh)return Response.json({value:{path,exists:false}});
                if(name===blocked)return Response.json({value:{path,exists:true,canReplace:false,reason:'拒绝覆盖符号链接'}});
                const value={path,exists:true,canReplace:true,size:6,mtime:1700000000,expected:version()};
                if(path===source)value.sameSource=true;
            if(name==='mismatch.vasp')value.path=base+target;
                if(name==='missing-token.vasp')delete value.expected;
                return Response.json({value});
            }
            if(name===fresh&&!args.replaceConfirmed)return Response.json({value:{path}});
            if(name!==target||args.replaceConfirmed!==true||args.expected!==version())
                return Response.json({error:'导出目标已变化，请重新检查后再确认覆盖。'});
            state.current=args.text;
            return Response.json({value:{path,replaced:true}});
        };
        fixture.stopRemoteSave=()=>{window.fetch=request;};
    },sid,source,base,target,fresh,blocked,Object.keys(refusals));
    const state=()=>cdp.eval('fixture.remoteSave');
    const status=text=>wait('export result '+text,
        'document.querySelector(".swb-status")?.textContent.includes('+JSON.stringify(text)+')');
    const start=async()=>{
        await button('导出');
        if(await cdp.eval('!document.querySelector(".swb-review").hidden'))await button('接受警告并导出');
        await wait('remote filename dialog','!!document.querySelector(".swb-export-dialog[open] #structureExportName")');
    };
    const submit=async name=>{
        await evaluate(name=>{
            const input=document.querySelector('#structureExportName');
            input.value=name;input.dispatchEvent(new Event('input',{bubbles:true}));
        },name);
        await click('.swb-export-dialog[open] button[type=submit]');
    };
    const confirmation=async()=>{
        await start();await submit(target);
        await wait('separate overwrite confirmation','!!document.querySelector(".swb-overwrite-dialog[open]")');
        assert.equal(await cdp.eval('document.querySelector(".swb-overwrite-dialog code").textContent'),base+target);
        assert.equal(await cdp.eval('document.activeElement.textContent.trim()'),'取消','Enter must not default to replacement');
    };
    const confirm=()=>clickText('.swb-overwrite-dialog button','覆盖保存');
    try{
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await set('格式','poscar');await set('保存位置','remote');
        await start();
        for(const name of ['.','..','../other.vasp','other\\file.vasp','/abs.vasp','bad\u007fname.vasp']){
            await submit(name);
            assert.ok(await cdp.eval('document.querySelector("#structureExportName")?.validationMessage'),name);
        }
        await clickText('.swb-export-dialog button','取消');await status('已取消');
        assert.deepEqual(await state(),{probes:[],writes:[],current:'before'});

        await confirmation();await clickText('.swb-overwrite-dialog button','取消');await status('已取消');
        for(const [name,reason] of Object.entries(refusals)){
            await start();await submit(name);await status(reason);
            assert.equal(await cdp.eval('!!document.querySelector(".swb-overwrite-dialog[open]")'),false,name);
        }
        assert.deepEqual((await state()).writes,[],'neither cancellation nor a blocked target can initiate a write');

        await confirmation();
        await cdp.eval('fixture.remoteSave.current="others"'); // same size and timestamp, different content
        await confirm();await status('导出目标已变化');
        const failed=await state();
        assert.equal(failed.writes.length,1,'no automatic retry');
        assert.equal(failed.current,'others');
        const text=failed.writes[0].text;
        assert.match(text,/Si\s+O/);
        const request={server:sid,source,format:'poscar',name:target,text,replaceConfirmed:true};
        assert.deepEqual(failed.writes[0],{...request,expected:'a'.repeat(64)});
        await confirmation();assert.equal((await state()).writes.length,1,'a fresh approval is mandatory');
        await confirm();await status('已导出');
        assert.equal((await state()).current,text);
        await start();await submit(fresh);await status('已导出');
        const saved=await state();
        assert.deepEqual(saved.probes,[target,...Object.keys(refusals),target,target,fresh].map(name=>({server:sid,source,name,format:'poscar'})));
        assert.deepEqual(saved.writes.slice(1),[{...request,expected:'b'.repeat(64)},{server:sid,source,format:'poscar',name:fresh,text}]);
        assert.equal(f.files.get(source),original);
        assert.deepEqual(await cdp.eval('fixture.saves'),[]);
        assert.deepEqual(f.unexpected,[]);
        console.log('PASS remote structure save: filename guards, refusal, cancellation, drift, fresh confirmation and create-only.');
    }finally{await cdp.eval('fixture.stopRemoteSave()');}
};
