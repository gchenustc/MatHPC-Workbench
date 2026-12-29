'use strict';
module.exports=async function campaign(ctx){
    const {assert,click,open,wait,screenshot,button,clickText,back,f,demo,fs,path,exec,settle,lang,press,field,fit,seen,no}=ctx;
    const start=f.calls.length;
    const plan='.rs-plan',results='.rs-batch-results';
    async function build(){
        await press('batch-build',plan);
        try{await wait('planned rows','!!document.querySelector("[data-rs=batch-tasks] tr td")',5000);}
        catch(e){console.error(await exec(()=>document.querySelector('.rs-plan')?.innerText.slice(0,820)));throw e;}
    }
    await open('silicon.inp');await seen('.swb-canvas');
    await button('生成 CP2K 输入');await seen('.cp2k-builder-preview');
    await clickText('.cp2k-builder button','批量计算与收敛测试');
    await seen(plan);await field('batch-axis','REL_CUTOFF');await build();
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-code]').textContent.includes('REL_CUTOFF [Ry] 40')));
    await press('close',plan);await no(plan);
    await exec(()=>document.querySelector('.cp2k-builder').close());
    await clickText('.swb [role=tab]','导出');
    if(process.env.RDT_DOC_SCREENSHOTS){
        await lang('en');await button('Batch calculations and convergence');await seen(plan);
        await field('batch-engine','VASP');await field('batch-values','300, 350, 400, 450, 500');
        await field('batch-nodes',2);await field('batch-ranks',16);await field('batch-minutes',90);
        await field('batch-command','srun vasp_std > vasp.stdout');await build();await fit(plan);
        assert.doesNotMatch(await exec(()=>document.querySelector('.rs-plan').innerText),/[\u4e00-\u9fff]/);
        await screenshot('batch-plan-en',plan,true);await press('close',plan);await no(plan);await lang('zh-CN');
    }
    await button('批量计算与收敛测试');await seen(plan);
    await field('batch-engine','VASP');
    await field('batch-values','300, 300');await press('batch-build');
    await seen('[data-rs=batch-status].rs-problem');
    await field('batch-values','300, 350, 400, 450, 500');
    await field('batch-nodes',2);await field('batch-ranks',16);await field('batch-minutes',90);
    await field('batch-command','srun vasp_std > vasp.stdout');
    await build();await fit(plan);
    await screenshot('batch-plan-zh',plan,true);
    assert.equal(await exec(()=>document.querySelectorAll('[data-rs=batch-tasks] tbody tr').length),5);
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-write]').hidden));
    await exec(()=>window.rdtNative.saveCp2kArchive=async (name,bytes,kind)=>{
        const files={},arr=new Uint8Array(bytes),d=new DataView(bytes),decode=new TextDecoder();
        for(let p=0;d.getUint32(p,true)===0x04034b50;){
            const n=d.getUint16(p+26,true),size=d.getUint32(p+18,true),key=decode.decode(arr.slice(p+30,p+30+n));
            p+=30+n+d.getUint16(p+28,true);
            files[key]=decode.decode(arr.slice(p,p+size));p+=size;
        }
        window.batchFiles={name,kind,files};return {path:name};
    });
    await press('batch-zip');
    await wait('saved zip','!!window.batchFiles');
    const {name,kind,files}=await exec(()=>window.batchFiles);
    assert.equal(kind,'campaign');assert.equal(name,'cutoff.zip');
    const m=JSON.parse(files['mathpc-batch.json']);
    assert.equal(m.tasks.length,5);
    assert.match(files['cutoff-001/run.sh'],/--nodes=2/);
    assert.match(files['cutoff-005/INCAR'],/ENCUT = 500/);
    await field('batch-nodes',3);
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-zip]').disabled));
    await press('close',plan);await no(plan);

    await clickText('.swb summary','晶面建模与矩阵超胞');
    await button('终止层批量计算');await seen(plan);
    await field('batch-values','450');await press('batch-build');await seen('[data-rs=batch-status].rs-problem');
    await field('batch-periodic',true);await build();
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-tasks]').innerText.includes('Δ')));
    await press('close',plan);await no(plan);
    await click('[data-work-tool=doping]');
    await exec(()=>{
        const set=(k,v)=>{
            const node=[...document.querySelectorAll('.swb-doping label')].find(n=>n.firstElementChild.textContent===k).control;
            node.value=v;node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
        };
        set('掺杂元素','Ge');set('生成方案数','3');
    });
    await clickText('.swb-doping button','生成掺杂预览');await seen('.swb-doping-results');
    await clickText('.swb-doping button','掺杂方案批量计算');await seen(plan);await build();
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-tasks]').innerText.includes('Si → Ge')));
    await press('close',plan);await no(plan);
    await clickText('.swb-edit-review button','取消预览');
    await back();
    const target=path.join(demo,'cutoff');
    await fs.mkdir(target);for(const task of m.tasks)await fs.mkdir(path.join(target,task.id));
    for(const [name,text] of Object.entries(files))await fs.writeFile(path.join(target,name),text);
    for(const [i,t] of m.tasks.entries()){
        const dir=path.join(target,t.id);
        await fs.writeFile(path.join(dir,'POTCAR'),'test fixture, no real data\n');
        const energy=[-10.3,-10.48,-10.5002,-10.5006,-10.5008][i];
        const log=['vasp.5.4.4.18Apr17',' NIONS = '+t.atoms+' IBRION = -1 NSW = 0',' ENCUT = '+t.value,
            '--- Iteration 1( 1) ---',' free energy TOTEN = '+energy+' eV',
            '--- aborting loop because EDIFF is reached ---',' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
            ' free energy TOTEN = '+energy+' eV',' energy without entropy = '+energy+' energy(sigma->0) = '+energy,
            ' General timing and accounting informations for this job:', ''].join('\n');
        await fs.writeFile(path.join(dir,'OUTCAR'),log);
    }
    await click('#localFolder');await seen('.local-name[title=cutoff]');await open('cutoff');
    await seen('.rs-open-batch');await click('.rs-open-batch');
    async function finish(){
        try{await wait('read batch','!!document.querySelector("[data-rs=batch-timestamp]")?.textContent',10000);}
        catch(e){console.error(await exec(()=>document.querySelector('.rs-batch-results')?.innerText));throw e;}
        return exec(()=>document.querySelector('[data-rs=batch-recommendations]').innerText);
    }
    const checked=await finish();
    if(!checked.includes('400'))console.log(await exec(()=>document.querySelector('.rs-batch-results')?.innerText));
    assert.match(checked,/400/);
    await fit(results);await screenshot('batch-results-zh',results,true);
    await press('batch-plot');await seen('.rs-studio [data-rs=preview]');
    await require('./check-plot-units.cjs')(ctx,'eV','meV/atom');
    await press('close','.rs-studio');await no('.rs-studio');
    await press('batch-case');await seen('.rs-timeline');await press('close','.rs-timeline');await no('.rs-timeline');
    await press('close',results);await no(results);
    await lang('en');await click('.rs-open-batch');await finish();await fit(results);
    await screenshot('batch-results-en',results,true);
    await fs.appendFile(path.join(target,'cutoff-005','INCAR'),'ISPIN = 2\n');
    await press('batch-refresh');
    await wait('changed input excludes recommendation','document.querySelector("[data-rs=batch-results]")?.innerText.includes("Inputs missing or changed")');
    assert.equal(await exec(()=>document.querySelectorAll('[data-recommended=true]').length),0);
    await press('close',results);await no(results);await lang('zh-CN');
    // A strictly in-memory scheduler checks the review gate and lost-reply guard.
    await exec(async()=>{
        const module=await import('/structure/campaign-results.mjs');
        const {files}=window.batchFiles;
        const m=JSON.parse(files['mathpc-batch.json']);
        const data=new Map(Object.entries(files).map(([k,v])=>['/set/'+k,v]));
        for(const t of m.tasks)data.set('/set/'+t.id+'/POTCAR','mock only');
        const enc=new TextEncoder();
        const jobs=window.testSent=[];
        const server='mock-batch',storage=window.sessionStorage;
        const rpc=async (op,{path,offset,length})=>{
            const bytes=enc.encode(data.get(path) || '');
            switch(op){
            case 'list':
                return {path,entries:path==='/set'?m.tasks.map(t=>({name:t.id,dir:true})):
                    Array.from(data.keys()).filter(p=>p.slice(0,p.lastIndexOf('/'))===path).map(p=>({
                        name:p.split('/').at(-1),size:enc.encode(data.get(p)).length,modified:5000}))};
            case 'structureStat':return {mtime:5,size:bytes.length,source:'test'};
            case 'structureChunk':return {bytes:bytes.slice(offset,offset+length)};
            case 'structureClose':return {};
            case 'structureDigest':return {};
            case 'submitJob':
                jobs.push(path);
                if(jobs.length===2)throw Error('simulated lost response');
                if(jobs.length===3){
                    await new Promise(resolve=>window.releaseBatchReply=resolve);
                    return {text:'Submitted batch job 306'};
                }
                return {text:'Submitted batch job 141'};
            default:throw Error('Unexpected test action '+op);
            }
        };
        window.reopenBatch=()=>module.showCampaignResults(document,{rpc,storage,server,folder:'/set',title:'In-memory scheduler',
            join:(p,f)=>p+'/'+f,active:()=>true,local:false});
        window.reopenBatch();
    });
    await finish();await field('batch-all',true);await press('batch-review');
    await seen('[data-rs=batch-approve]');
    assert.deepEqual(await exec(()=>window.testSent),[]);
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-submit]').disabled));
    await fit(results);await screenshot('batch-review',results,true);
    await field('batch-approve',true);await press('batch-submit');
    await seen('[data-rs=batch-uncertain]');
    assert.deepEqual(await exec(()=>window.testSent),['/set/cutoff-001/run.sh','/set/cutoff-002/run.sh']);
    assert.deepEqual(await exec(()=>[...document.querySelectorAll('[data-rs=batch-select]')].map(c=>c.disabled)),[true,true,false,false,false]);
    // The second RPC really ended without a receipt. Decline first; then
    // explicitly release only that attempt and submit it again after review.
    await exec(()=>{
        window.priorBatchConfirm=window.confirm;
        window.batchPrompts=[];
        window.confirm=message=>{window.batchPrompts.push(message);return window.batchPrompts.length>1;};
    });
    const acknowledge=async()=>{
        await press('batch-uncertain');
        await wait('local guard check finished','!document.querySelector("[data-rs=batch-refresh]").disabled');
    };
    await acknowledge();
    await seen('[data-rs=batch-uncertain]');
    await acknowledge();
    await no('[data-rs=batch-uncertain]');
    assert.deepEqual(await exec(()=>window.batchPrompts.map(m=>m.split('\n').at(-1))),['cutoff-002','cutoff-002']);
    assert.equal(await exec(()=>window.testSent.length),2);
    await field('batch-all',false);
    await click('[data-rs=batch-select][aria-label="cutoff-002"]');
    await press('batch-review');await seen('[data-rs=batch-approve]');
    await field('batch-approve',true);await press('batch-submit');
    await wait('pending mock submission','!!window.releaseBatchReply');
    await press('close',results);await no(results);
    await exec(()=>{window.reopenBatch();});
    await finish();await seen('[data-rs=batch-uncertain]');
    const second=()=>exec(()=>JSON.parse(sessionStorage.getItem('rdt.task.dispatch.v1:'+JSON.stringify(['mock-batch','/set','cutoff-002']))));
    const pending=await second();
    assert.equal(pending.uncertain,true);
    await acknowledge();
    assert.deepEqual(await second(),pending);
    assert.match(await exec(()=>document.querySelector('[data-rs=batch-status]').textContent),/正在提交/);
    // Reuse the stale button after the first dialog's successful late reply.
    await exec(()=>window.releaseBatchReply());
    await wait('late receipt stored','Object.keys(sessionStorage).some(k=>k.startsWith("rdt.task.dispatch.v1:") && JSON.parse(sessionStorage[k]).job==="306")');
    await acknowledge();
    await no('[data-rs=batch-uncertain]');
    assert.equal((await second()).job,'306');
    assert.ok(await exec(()=>document.querySelector('[data-rs=batch-results]').innerText.includes('#306')));
    assert.equal(await exec(()=>document.querySelector('[data-rs=batch-select][aria-label="cutoff-002"]').disabled),true);
    assert.match(await exec(()=>document.querySelector('[data-rs=batch-status]').textContent),/记录已变化/);
    assert.equal(await exec(()=>window.batchPrompts.length),2);
    assert.deepEqual(await exec(()=>window.testSent),['/set/cutoff-001/run.sh','/set/cutoff-002/run.sh','/set/cutoff-002/run.sh']);
    await exec(()=>{window.confirm=window.priorBatchConfirm;});
    await press('close',results);await no(results);
    assert.equal(f.calls.slice(start).some(c=>c.args?.server || /^structure/.test(c.action)),false);
    console.log('PASS: batch UI, CP2K form, VASP ZIP, static results, plot, timeline, stale inputs, EN/ZH, 4 window sizes');
}
