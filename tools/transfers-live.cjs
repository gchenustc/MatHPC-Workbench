'use strict';
module.exports=async function transferChecks({assert,cdp,wait,click,screenshot,transferEvent,activeTransfer,sid,root}){
    const job={...activeTransfer,id:'upload-test-1',name:'trajectory-01.lammpstrj',method:'regular',phase:'copy',
        canPause:true,checkpoint:true,total:310*1024*1024,done:170*1024*1024,
        path:'C:\\Example\\trajectory-01.lammpstrj',remote:'/demo/trajectory-01.lammpstrj'};
    const scope='[data-tid="upload-test-1"]';
    const pause=scope+' [data-transfer=pauseTransfer]',resume=scope+' [data-transfer=resumeTransfer]';
    const discard=scope+' [data-transfer=discardTransfer]';
    await cdp.eval('window.checkJob='+JSON.stringify(job));
    await cdp.eval('('+function(){
        const last=window.restoreTransfer={rpc,confirm,queue:window.rdtNative.queueUpload};
        window.confirm=()=>false;
        window.transfersTest=[];
        window.rdtNative.queueUpload=async (file,server,folder,policy)=>{
            window.transfersTest.push([file.name,server,folder,policy]);return {queued:1};
        };
        rpc=async(action,args)=>{
            const t=window.checkJob;
            if(action==='uploadPlan')return {existing:[]};
            if(action==='transferSnapshot')return !t?{live:[],paused:[]}:t.status==='paused'?{live:[],paused:[t]}:{live:[t],paused:[]};
            if(['pauseTransfer','resumeTransfer','discardTransfer'].includes(action)){
                if(args.id!==t.id || args.server!==t.server)throw Error('wrong transfer');
                window.transfersTest.push(action);
                if(action==='pauseTransfer')window.checkJob={...t,status:'paused',sha256:'a'.repeat(64)};
                if(action==='resumeTransfer')window.checkJob={...t,status:'running',phase:'prefix'};
                if(action==='discardTransfer')window.checkJob=null;
                return {};
            }
            return last.rpc(action,args);
        };
    }.toString()+')()');
    try{
        await cdp.eval('uploadFiles([new File(["example"],"native.data")],'+JSON.stringify({server:sid,folder:root})+')');
        await wait('a checkpoint is available','!!document.querySelector('+JSON.stringify(pause)+')');
        assert.deepEqual(await cdp.eval('window.transfersTest[0]'),['native.data',sid,root,'rename']);
        await cdp.eval('document.querySelector('+JSON.stringify(pause)+').focus()');
        await transferEvent({...job,done:job.done+1048576});
        assert.equal(await cdp.eval('document.activeElement.dataset.transfer'),'pauseTransfer');
        await click(pause);
        await wait('paused job appears','!!document.querySelector('+JSON.stringify(resume)+')');
        await screenshot('transfer-zh','#trBody',true);
        await cdp.eval('rdtLocale.setLanguage("en")');
        await wait('resume English','document.querySelector('+JSON.stringify(resume)+')?.textContent==="Verify and resume"');
        assert.doesNotMatch(await cdp.eval('document.querySelector("#trBody").innerText'),/[\u3400-\u9fff]/);
        await screenshot('transfer-en','#trBody',true);
        await click(discard);
        assert.equal(await cdp.eval('window.transfersTest.length'),2);
        await click(resume);
        await wait('verifying','document.querySelector("[data-progress-text]")?.textContent==="Verifying resume offset"');
        await click(pause);await wait('paused again','!!document.querySelector('+JSON.stringify(resume)+')');
        await cdp.eval('window.confirm=()=>true;void 0');
        await click(discard);
        await wait('discard only when approved','!document.querySelector('+JSON.stringify(scope)+')');
        assert.deepEqual(await cdp.eval('window.transfersTest.slice(1)'),['pauseTransfer','resumeTransfer','pauseTransfer','discardTransfer']);
        console.log('PASS uploads choose native queue, preserve focused controls, pause, confirm discard, restore and resume, EN and ZH');
    }finally{
        await cdp.eval('rpc=restoreTransfer.rpc;window.confirm=restoreTransfer.confirm;window.rdtNative.queueUpload=restoreTransfer.queue;void 0');
        await cdp.eval('rdtLocale.setLanguage("zh-CN")');
    }
};
