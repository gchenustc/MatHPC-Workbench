'use strict';
module.exports=async({exec,sid,wait,assert,click,cdp,seen,no,fit,field,press,lang,screenshot})=>{
    const data=await exec(async id=>{
        await loadDir(id,'/fixture');
        const original=rpc,room=window.directoryQA={applied:0,plans:new Map(),
            data:{L:{source:'one',both:'local','job.inp':'&GLOBAL\nRUN_TYPE ENERGY\n&END','self':'same',sub:null,'sub/data':'nested','.notes':'private','bad?':'rejected'},
                R:{result:'available',both:'other','job.inp':'&GLOBAL\nRUN_TYPE ENERGY_FORCE\n&END','self':'same',sub:null,'sub/data':'nested'}}};
        const root=(key,local=false)=>({root:key==='L'?'C:/demo':'/fixture',id:key,local,server:local?'':id});
        const list=({root,sub,recursive})=>Object.entries(room.data[root]).filter(([path])=>
            (!sub||path.startsWith(sub+'/'))&&(recursive||parent('/'+path)===(sub?'/'+sub:'/')))
            .map(([p,value])=>({path:p.slice(sub?sub.length+1:0),kind:value===null?'folder':'file',size:value?.length||0,modified:p==='job.inp'&&root==='R'?12000:2000}));
        const digest=async(v)=>v==null?'':Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),k=>k.toString(16).padStart(2,'0')).join('');
        rpc=async(action,p,...rest)=>{
            if(action==='syncOpen')return root('R');
            if(action==='syncPick')return root('L',true);
            if(action==='syncList')return {entries:list(p)};
            if(action==='syncText')return {text:room.data[p.root][p.path]};
            if(['syncDigest','syncPreview'].includes(action)){
                const items=[];
                for(const step of p.steps){
                    const way=step.way||'right',a=way==='right'?'L':'R',b=a==='L'?'R':'L';
                    const path=step.path,sourceHash=await digest(room.data[a][path]),targetHash=await digest(room.data[b][path]);
                    items.push({path,way,sourceHash,targetHash,size:room.data[a][path]?.length||0,action:!targetHash?'add':sourceHash===targetHash?'same':'replace'});
                }
                const plan=crypto.randomUUID();room.plans.set(plan,items);
                return {items,plan};
            }
            if(action==='syncApply'){
                const tasks=room.plans.get(p.plan);
                for(const [i,t] of tasks.entries()){
                    if(room.stopAfter===i)return {completed:tasks.slice(0,i),stoppedAt:t.path,reason:'Fixture write failed'};
                    const a=t.way==='right'?'L':'R',b=a==='L'?'R':'L';
                    room.data[b][t.path]=room.data[a][t.path];room.applied++;
                }
                if(room.afterCopy)room.data.L['job.inp']=room.data.R['job.inp']='changed again';
                return {completed:tasks};
            }
            if(action.startsWith('sync'))return {};
            return original(action,p,...rest);
        };
        return page;
    },sid);
    assert.equal(data,'files');
    const tap=k=>press('sync-'+k);
    const finish=()=>wait('operation finished','document.querySelector("[data-rs=sync-refresh]")?.disabled===false');
    const enter=async()=>{
        await click('#dualFiles');await seen('.sc-sync');await finish();await tap('left-open');await finish();
    };
    try{
        await enter();await tap('hash');await finish();
        assert.deepEqual(await exec(()=>['both','job.inp','self','bad?'].map(k=>document.querySelector('[data-item="'+k+'"]').dataset.kind)),['conflict','rightNewer','same','unsafe']);
        await click('[data-item="job.inp"] .ds-kind');await seen('.ed-compare');await click('.ed-compare #edClose');await no('.ed-compare');
        await click('[data-item="sub"] button.ds-file');await finish();
        assert.ok(await exec(()=>document.querySelector('[data-rs=sync-right-where]').innerText.endsWith('/sub')));
        await tap('left-up');await finish();
        await field('sync-tree',true);await finish();await seen('[data-item="sub/data"]');
        await tap('hash');await finish();await tap('select');
        await click('[data-item="both"] [data-rs=sync-to-left]');
        await fit('.sc-sync');await screenshot('sync-zh','.sc-sync',true);
        await tap('preview');await seen('.ds-review');await fit('.ds-review');
        assert.equal(await exec(()=>document.querySelector('[data-rs=sync-apply]').disabled),true);
        assert.equal(await exec(()=>document.querySelectorAll('.ds-delta').length),3);
        await screenshot('sync-review-zh','.ds-review',true);
        await field('sync-allow',true);await tap('apply');await no('.ds-review');await finish();
        assert.deepEqual(await exec(()=>[directoryQA.applied,directoryQA.data.L.both,directoryQA.data.R.source,directoryQA.data.L.result,directoryQA.data.R['.notes']??null]),[3,'other','one','available',null]);
        assert.match(await exec(()=>document.querySelector('[data-rs=sync-status]').innerText),/同步完成/);
        await exec(()=>directoryQA.afterCopy=true);
        await click('[data-item="job.inp"] [data-rs=sync-to-right]');
        await tap('preview');await seen('.ds-review');await field('sync-allow',true);await tap('apply');await no('.ds-review');await finish();
        assert.match(await exec(()=>document.querySelector('[data-rs=sync-status]').innerText),/未通过复核.*内容再次变化/);
        await press('close','.sc-sync');await no('.sc-sync');await seen('#dualFiles');
        if(process.env.RDT_DOC_SCREENSHOTS)await exec(()=>{directoryQA.data.L['job.inp']='&GLOBAL\nRUN_TYPE MD\n&END';});
        await lang('en');await enter();await screenshot('sync-en','.sc-sync',true);
        assert.doesNotMatch(await exec(()=>document.querySelector('.sc-sync').innerText),/[\u4e00-\u9fff]/);
        if(process.env.RDT_DOC_SCREENSHOTS){
            await click('[data-item="job.inp"] [data-rs=sync-to-right]');await tap('preview');await seen('.ds-review');
            await fit('.ds-review');await screenshot('sync-review-en','.ds-review',true);
            await press('close','.ds-review');await no('.ds-review');
        }
        await press('close','.sc-sync');await no('.sc-sync');
        if(!process.env.RDT_DOC_SCREENSHOTS){
            await exec(()=>{
                const q=directoryQA;
                q.data.L.first='new';q.data.L.second='source';q.data.R.second='old';q.data.L.third='newer';
                q.stopAfter=1;q.afterCopy=false;
            });
            await enter();
            for(const name of ['first','second','third'])await click('[data-item="'+name+'"] [data-rs=sync-to-right]');
            await tap('preview');await seen('.ds-review');await field('sync-allow',true);await tap('apply');await no('.ds-review');await finish();
            await press('close','.sc-sync');await no('.sc-sync');
            await enter();await tap('report');await seen('[data-rs=sync-results]');
            assert.deepEqual(await exec(()=>[...document.querySelectorAll('[data-rs=sync-results] [data-status]')].map(r=>r.dataset.status)),
                ['completed','failed','unstarted']);
            await fit('.ds-review');
            await tap('reselect');await no('.ds-review');await finish();
            assert.deepEqual(await exec(()=>[...document.querySelectorAll('.ds-marked')].map(n=>n.dataset.item)),['second','third']);
            await tap('preview');await seen('.ds-review');
            assert.equal(await exec(()=>document.querySelector('[data-rs=sync-apply]').disabled),true);
            await exec(()=>{delete directoryQA.stopAfter;});
            await field('sync-allow',true);await tap('apply');await no('.ds-review');await finish();
            await tap('report');await seen('[data-rs=sync-results]');
            assert.equal(await exec(()=>document.querySelectorAll('[data-rs=sync-results] [data-status=completed]').length),3);
            assert.equal(await exec(()=>document.querySelector('[data-rs=sync-reselect]').disabled),true);
            await press('close','.ds-review');await no('.ds-review');
            await press('close','.sc-sync');await no('.sc-sync');
            console.log('PASS interrupted sync report across reopen, rescan, retry only unfinished and require overwrite approval again');
            await require('./file-continuity-live.cjs')({exec,sid,wait,assert,click,seen,settle:()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')});
        }
        console.log('PASS two-pane UI, linked navigation, conflict and name filters, text compare, recursive selection, approved replacements, responsive bilingual layouts');
    }catch(e){console.error(await exec(()=>document.querySelector('.sc-sync')?.innerText.slice(-660)??document.body.innerText.slice(-400)));throw e;}
};
