'use strict';
// Inject only the destination callbacks. Exercise real generators, their
// draft state and an in-flight receipt without writing to the user's disk.
module.exports=async({cdp,wait,assert,click})=>{
    const q=JSON.stringify,run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const open='.input-start[open] ',b=k=>open+'[data-start-input="'+k+'"]';
    const ready=sel=>wait('enabled '+sel,'!!document.querySelector('+q(sel)+')?.getClientRects().length&&!document.querySelector('+q(sel)+').disabled');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const close=async sel=>{
        await run(s=>document.querySelector(s).close(),sel);
        await wait('close '+sel,'!document.querySelector('+q(sel)+')');
    };
    const report=sel=>run(s=>document.querySelector(s).textContent,sel);
    await wait('home','!!document.querySelector("#homeCalculationInputs")');
    for(const lang of ['zh-CN','en']){
        const en=lang==='en',download=en?/Download requested/:/已请求下载/,cancel=en?/cancelled/i:/已取消/;
        await run(async lang=>{
            window.rdtLocale.setLanguage(lang);
            const {openInputStart}=await import('/structure/input-start-view.mjs');
            const sink=(name,body)=>{
                if(!body?.length)throw Error('Empty export');
                fixture.requests.push(name);
                if(fixture.defer)return new Promise(resolve=>{fixture.finish=resolve;});
                if(fixture.reply?.throw)throw Error(fixture.reply.throw);
                return fixture.reply;
            };
            fixture.requests=[];fixture.defer=false;
            openInputStart({doc:document,save:sink,archive:sink});
        },lang);
        const check=async(sel,out,reply,expected)=>{
            await ready(sel);
            const n=await run(r=>{fixture.reply=r;return fixture.requests.length;},reply);
            await click(sel);await settle();
            assert.equal(await cdp.eval('fixture.requests.length'),n+1,sel);
            const message=await report(out);
            assert.match(message,expected,sel+' → '+message);
            assert.doesNotMatch(message,/private-folder/);
            if(!reply?.path||reply.downloadRequested||reply.error||reply.cancelled)assert.doesNotMatch(message,/已保存|saved/i);
        };
        const series=async(sel,out,extension)=>{
            const name='另存-04.'+extension;
            await check(sel,out,{path:name,downloadRequested:true},download);
            await check(sel,out,{path:'E:\\private-folder\\'+name},/另存-04\./);
            await check(sel,out,{cancelled:true},cancel);
            await check(sel,out,null,en?/not confirmed/i:/未确认/);
            await check(sel,out,{error:'EEXIST'},en?/already exists/i:/已存在/);
            await check(sel,out,{throw:'write test failed'},/write test failed/);
            await check(sel,out,{path:'/private-folder/'+name},/另存-04\./);
        };
        const status=open+'.is-status';
        await series(b('save'),status,'inp');
        await series(b('zip'),status,'zip');
        await run(s=>{
            const picker=document.querySelector(s),dt=new DataTransfer();
            const cell='Si\n1\n5.43 0 0\n0 5.43 0\n0 0 5.43\nSi\n2\nDirect\n0 0 0\n.25 .25 .25\n';
            dt.items.add(new File([cell],'POSCAR'));picker.files=dt.files;
            picker.dispatchEvent(new Event('change',{bubbles:true}));
        },open+'[data-rs=input-structure]');
        await ready(b('advanced'));
        for(const engine of ['cp2k','vasp','lammps']){
            await click(b(engine));await click(b('advanced'));
            const scope=engine==='cp2k'?'.cp2k-builder[open]':'.sc-'+engine+'[open]';
            await ready(scope+' [data-rs=input-energy]');
            if(engine==='cp2k'){
                const local=scope+' .cp2k-builder-footer-actions .primary',issue=scope+' .cp2k-builder-status';
                await series(local,issue,'inp');
                await run(()=>{fixture.defer=true;});
                await click(local);await wait('delayed receipt','typeof fixture.finish==="function"');
                const count=await cdp.eval('fixture.requests.length');
                await run(s=>document.querySelector(s).click(),local);
                assert.equal(await cdp.eval('fixture.requests.length'),count);
                const editProject=async name=>{await run(value=>{
                    const field=document.querySelector('.cp2k-builder [data-cp2k-field=project]');
                    field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));
                },name);await settle();};
                await editProject('changed');
                await run(()=>{fixture.defer=false;fixture.finish({path:'earlier.inp'});delete fixture.finish;});
                await settle();
                assert.match(await report(issue),en?/Later edits/:/未包含后续修改/);
                assert.equal(await run(s=>document.querySelector(s).disabled,local),false);
                await click(scope+' .cp2k-builder-config > .rdt-pane-tabs button:last-child');
                const projectZip=scope+' [data-cp2k-save=archive]';
                await series(projectZip,issue,'zip');
                await run(()=>{fixture.defer=true;});
                await click(projectZip);await wait('delayed ZIP','typeof fixture.finish==="function"');
                await editProject('invalid project');
                const warning=await report(issue);
                assert.equal(await run(s=>document.querySelector(s).dataset.error,issue),'true');
                assert.equal(await cdp.eval('document.querySelector(".cp2k-builder-preview").value'),'');
                await run(()=>{fixture.defer=false;fixture.finish({path:'earlier.zip'});delete fixture.finish;});
                await settle();
                assert.equal(await report(issue),warning);
                for(const control of [local,projectZip])assert.equal(await run(s=>document.querySelector(s).disabled,control),true);
                await editProject('valid_again');
                await check(projectZip,issue,{path:'corrected.zip'},/corrected\.zip/);
            }else{
                const lmp=engine==='lammps',id=lmp?'lg':'vg';
                if(lmp){await ready('[data-rs=lg-use-masses]');await click('[data-rs=lg-use-masses]');}
                await series(scope+' [data-rs='+id+'-save]',scope+' [data-rs='+(lmp?'lg-delivery':'vg-notice')+']','zip');
            }
            await close(scope);
        }
        await close('.input-start[open]');
    }
    console.log('PASS bilingual input editor save receipts, actual names, failure, duplication and later edits');
};
