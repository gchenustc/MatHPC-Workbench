'use strict';

// RDT_BATCH_AUDIT_ONLY=1. Real file list, worker, renderer, export and journal.
// Only the OS chooser and disk are replaced. Every byte stays in this fixture.
const {createHash}=require('node:crypto');
const proof=text=>({bytes:Buffer.byteLength(text),sha256:createHash('sha256').update(text).digest('hex')});

module.exports=async({cdp,f,wait,nav,assert,button,click,clickText,set,source,listing,openSource,frame})=>{
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const snapshot=()=>cdp.eval('fixture.batchQA');
    const names=['audit-1.vasp','audit-2.vasp','audit-3.vasp'];
    const [first,second,third]=names;
    const original=f.files.get(source);
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();
    await exec(()=>{
        const native=window.rdtNative;
        const q=fixture.batchQA={dirId:'1'.repeat(64),files:{},sessions:[],writes:[],checks:[],questions:[],answer:true,dir:'C:\\fixture\\batch'};
        // Hash the actual UTF-8 payload; Node verifies the result independently.
        async function digest(text){
            const raw=new TextEncoder().encode(text);
            const hash=await crypto.subtle.digest('SHA-256',raw);
            return {bytes:raw.length,sha256:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')};
        }
        let active,remaining;
        window.confirm=message=>{q.questions.push(message);return q.answer;};
        native.beginStructureBatch=async(names,options)=>{
            if(active)throw Error('overlapping batch');
            const item={names,audit:!!options?.audit,directory:q.dir,directoryId:q.dirId,closed:false};
            q.sessions.push(item);
            if(q.cancel){q.cancel=false;item.cancelled=true;return {cancelled:true};}
            active=item;remaining=new Set(names);
            if(q.holdPicker){
                q.holdPicker=false;
                await new Promise(resolve=>{fixture.releasePicker=()=>{delete fixture.releasePicker;resolve();};});
            }
            const picked={directory:q.dir,directoryId:q.dirId};
            return item.audit?picked:{...picked,conflicts:names.filter(name=>name in q.files)};
        };
        native.auditStructureBatchFile=async item=>{
            const {name,sha256,bytes}=item;
            q.checks.push({name,sha256,bytes});
            if(!active?.audit||!remaining.delete(name))throw Error('audit outside approved batch');
            if(!sha256||!bytes)return {status:'unverified'};
            if(!(name in q.files))return {status:'missing'};
            const observed=await digest(q.files[name]);
            return {status:observed.sha256===sha256&&observed.bytes===bytes?'verified':'modified'};
        };
        native.writeStructureBatchFile=async({name,text})=>{
            q.writes.push(name);
            if(!active||active.audit||!remaining.delete(name))throw Error('unapproved write');
            if(name in q.files)return {error:'exclusive create: file exists'};
            q.files[name]=text;
            return {path:q.dir,count:1};
        };
        native.endStructureBatch=async()=>{
            if(!active)throw Error('inactive batch');
            active.closed=true;active=null;
        };
    });

    // Reopen the actual IndexedDB store, not its in-memory rendering.
    const journal=(name='',sha256=null)=>exec(async(name,sha256)=>{
        const open=indexedDB.open('rdt-structure-batches');
        const db=await new Promise((resolve,reject)=>{
            open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);
        });
        try{
            const tx=db.transaction(['plans','outcomes'],name?'readwrite':'readonly');
            const plans=tx.objectStore('plans').getAll(),store=tx.objectStore('outcomes'),rows=store.getAll();
            if(name)rows.onsuccess=()=>{
                const row=rows.result.find(r=>r.name===name);
                if(sha256)row.sha256=sha256;else delete row.sha256;
                store.put(row);
            };
            await new Promise((resolve,reject)=>{
                tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);
            });
            return {plans:plans.result,records:rows.result};
        }finally{db.close();}
    },name,sha256);
    const open=async()=>{
        await openSource();await frame(1,4);
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await set('格式','poscar');await set('保存位置','local');await click('[data-work-tool=batch]');
    };
    const close=async()=>{await button('关闭工作台');await listing();};
    const ready='!document.querySelector(".swb-batch-export button[type=submit]").disabled';
    const write=async(stem,n)=>{
        await set('文件名前缀',stem,'.swb-batch-export');
        await set('起始帧序号',1);await set('结束帧序号',3);
        await button('导出帧范围');
        await wait('review converted frames','!document.querySelector(".swb-batch-export .swb-review").hidden');
        await button('确认批量导出');
        await wait('durable export '+stem,ready+' && document.querySelector(".swb-batch-export [role=status]").textContent.includes("已导出 '+n+' 个")');
    };
    await open();await write('audit',3);
    const saved=await snapshot();
    assert.deepEqual(saved.writes,names);
    const baseline=await journal();
    assert.equal(baseline.plans.length,1);assert.equal(baseline.records.length,3);
    assert.equal(baseline.plans[0].directoryId,saved.dirId);
    // 8 Å cubic cell, Si at three independently known sites and fixed O.
    for(const [i,name] of names.entries()){
        const text=saved.files[name],lines=text.trim().split(/\r?\n/);
        assert.equal(lines.length,10);assert.match(lines[5],/^\s*Si\s+O\s*$/);
        assert.match(lines[7],/^(Direct|Cartesian)/i);
        const coords=lines.slice(8).map(line=>line.trim().split(/\s+/).map(v=>Number(v)*(/^D/i.test(lines[7])?8:1)));
        assert.deepEqual(coords,[[[1,2,3],[3,4,2],[6,3,1]][i],[5,4,3]],name);
        const {sha256,bytes,status,step,frame:ordinal,format}=baseline.records.find(row=>row.name===name);
        assert.equal(ordinal,i+1);assert.equal(step,['4','17','29'][i]);assert.equal(format,'poscar');
        assert.equal(status,'written');assert.deepEqual({sha256,bytes},proof(text),name);
    }
    console.log('PASS batch audit: real XDATCAR steps 4/17/29, POSCAR geometry and independent UTF-8 SHA-256 receipts');

    const auditSelector='[data-rs=batch-audit]',fillSelector='[data-rs=batch-fill]';
    const can=sel=>'document.querySelector("'+sel+'")?.getClientRects().length && !document.querySelector("'+sel+'").disabled';
    const idle=can(auditSelector);
    const report=()=>cdp.eval('document.querySelector("[data-rs=batch-audit-report]").textContent');
    const status=(text,name,kind)=>{
        const line=text.split('\n').find(x=>x.includes(name));
        assert.ok(line&&line.includes(kind),name+' expected '+kind+' in '+text);
    };
    const audit=async()=>{
        await wait('audit available',idle);
        const before=await snapshot();
        await click(auditSelector);
        await wait('read-only directory session closed',idle+' && fixture.batchQA.sessions.length>'+before.sessions.length+
            ' && fixture.batchQA.sessions.at(-1).closed');
        const after=await snapshot();
        assert.equal(after.sessions.at(-1).audit,true);
        assert.deepEqual(after.writes,before.writes);assert.deepEqual(after.files,before.files);
        return report();
    };
    const fill=async(options={})=>{
        const before=await snapshot();
        await exec(opts=>Object.assign(fixture.batchQA,{answer:true,cancel:false},opts),options);
        await wait('confirmed missing-only action',can(fillSelector));
        await click(fillSelector);
        await wait('confirmation opens', 'fixture.batchQA.questions.length>'+before.questions.length);
        await wait('fill released action locks',idle+' && fixture.batchQA.sessions.every(x=>x.closed||x.cancelled)');
        const after=await snapshot();
        const dialog=after.questions[before.questions.length];
        assert.match(dialog,/只补齐以下缺失文件/);assert.ok(dialog.includes(second),dialog);
        assert.ok(!dialog.includes(first)&&!dialog.includes(third),'no unrelated names: '+dialog);
        return after;
    };
    await close();await open();
    await exec((second,third)=>{
        const files=fixture.batchQA.files;
        delete files[second];
        files[third]=files[third].replace('Si','Fe'); // same UTF-8 length and name, different content
    },second,third);
    const changed=(await snapshot()).files[third];
    assert.equal(proof(changed).bytes,proof(saved.files[third]).bytes);
    assert.notEqual(proof(changed).sha256,proof(saved.files[third]).sha256);
    const result=await audit();
    status(result,first,'一致');status(result,second,'缺失');status(result,third,'已改动');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    const english=await report();
    status(english,first,'Verified');status(english,second,'Missing');status(english,third,'Modified');
    assert.ok(english.includes('SHA-256'));
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    assert.equal(await report(),result,'localization preserves the exact per-file proof');
    const reviewed=await snapshot();
    for(const name of names){
        const check=reviewed.checks.find(row=>row.name===name);
        const {bytes,sha256}=proof(saved.files[name]);
        assert.deepEqual(check,{name,sha256,bytes},'must check against original export: '+name);
        const id=names.indexOf(name);
        assert.ok(result.includes([name,id+1,[4,17,29][id],'poscar',bytes,sha256].join('\t')),result);
    }
    assert.deepEqual(await journal(),baseline,'a read-only audit never changes the original proof');
    // Another window has replaced the valid proof, not just its UI label.
    await journal(second,'b'.repeat(64));
    await click(fillSelector);
    await wait('changed journal stops before confirmation',idle+
        ' && document.querySelector(".swb-batch-export [role=status]").textContent.includes("记录已变化")');
    const blockedReceipt=await snapshot();
    assert.deepEqual(blockedReceipt.questions,reviewed.questions);
    assert.deepEqual(blockedReceipt.sessions,reviewed.sessions);
    await journal(second,proof(saved.files[second]).sha256);
    await audit();
    const beforeCancel=await snapshot();
    const refused=await fill({answer:false});
    assert.deepEqual(refused.sessions,beforeCancel.sessions,'declining cannot open another native chooser');
    assert.deepEqual(refused.writes,names);
    await audit();
    const cancelled=await fill({cancel:true});
    assert.equal(cancelled.sessions.at(-1).cancelled,true);
    assert.deepEqual(cancelled.writes,names);
    await audit();
    const wrong=await fill({dir:'C:\\fixture\\other'});
    assert.equal(wrong.sessions.at(-1).directory,'C:\\fixture\\other');
    assert.deepEqual(wrong.writes,names);assert.deepEqual(await journal(),baseline);
    await exec(dir=>{fixture.batchQA.dir=dir;},saved.dir);
    await audit();
    const rebound=await fill({dirId:'2'.repeat(64)});
    assert.deepEqual(rebound.writes,names,'same path cannot stand in for the original directory');
    assert.deepEqual(await journal(),baseline);
    await exec(id=>{fixture.batchQA.dirId=id;},saved.dirId);
    console.log('PASS batch audit: bilingual report, changed receipt, same-length replacement, cancellation, wrong/replaced directory');

    await audit();
    await exec(name=>{fixture.batchQA.files[name]='arrived after audit';},second);
    const raced=await fill();
    assert.equal(raced.files[second],'arrived after audit');
    assert.deepEqual(raced.writes,names,'do not attempt to replace a newly occupied target');
    assert.deepEqual(await journal(),baseline,'a race must not reclassify a previously written file as skipped');
    await exec(name=>{delete fixture.batchQA.files[name];},second);
    await audit();
    // Keep the synthetic directory chooser pending. A second click must not
    // launch a parallel batch, and a source change while waiting must abort it.
    const chooser=await snapshot();
    await exec(()=>{
        fixture.batchQA.holdPicker=true;
        const button=document.querySelector('[data-rs=batch-fill]');button.click();button.click();
    });
    await wait('picker pending','!!fixture.releasePicker');
    assert.equal((await snapshot()).sessions.length,chooser.sessions.length+1);
    const mark=f.calls.length;
    f.files.set(source,original+'\n');
    try{
        await exec(()=>fixture.releasePicker());
        await wait('stale source closes authorised session',idle+' && fixture.batchQA.sessions.at(-1).closed');
        assert.ok(f.calls.slice(mark).some(c=>c.action==='structureStat'&&c.args.path===source),'re-stat after picker');
        assert.deepEqual((await snapshot()).writes,names);
        assert.deepEqual(await journal(),baseline);
    }finally{f.files.set(source,original);}
    // Reopen a changed XDATCAR with exactly the old length and mtime. The
    // metadata match is not enough to authorize different generated bytes.
    await close();
    const swapped=original.replace('0.375 0.5 0.25','0.875 0.5 0.25');
    assert.notEqual(original,swapped);assert.equal(original.length,swapped.length);
    f.files.set(source,swapped);
    try{
        await open();await audit();
        const blocked=await fill();
        assert.deepEqual(blocked.writes,names,'re-rendered content must match the receipt before native write');
        assert.deepEqual(await journal(),baseline);
        await close();
    }finally{f.files.set(source,original);}
    await open();await audit();
    const repaired=await fill();
    assert.match(await cdp.eval('document.querySelector(".swb-batch-export [role=status]").textContent'),/已导出 1 个结构文件/);
    assert.deepEqual(repaired.writes,[...names,second]);
    assert.deepEqual(repaired.sessions.filter(s=>!s.audit).at(-1).names,[second]);
    assert.deepEqual(repaired.files,{...saved.files,[third]:changed});
    const after=await audit();
    status(after,first,'一致');status(after,second,'一致');status(after,third,'已改动');
    assert.ok(!await cdp.eval(can(fillSelector)),'modified files are not fill candidates');
    console.log('PASS batch audit: concurrent target wins; exactly one missing frame recreated byte for byte');

    await exec(()=>{fixture.batchQA.files['older-3.vasp']='unrelated previous result';});
    await write('older',2);
    const old=['older-1.vasp','older-2.vasp','older-3.vasp'];
    const legacy=await journal(old[0]);
    assert.equal(legacy.records.find(row=>row.name===old[2]).status,'skipped');
    await close();await open();
    const untouched=await snapshot();
    const older=await audit();
    status(older,old[0],'未核验');status(older,old[1],'一致');status(older,old[2],'未核验');
    await exec(names=>{for(const name of names)delete fixture.batchQA.files[name];},[old[0],old[2]]);
    const missing=await audit();
    for(const name of [old[0],old[2]])status(missing,name,'未核验');
    assert.ok(!await cdp.eval(can(fillSelector)),'no receipts, no fill even when a legacy or skipped file disappears');
    assert.deepEqual((await snapshot()).writes,untouched.writes);
    console.log('PASS batch audit: legacy and previously skipped files never become writable by disappearing');

    await exec(name=>{delete fixture.batchQA.files[name];},old[1]);
    const pending=await audit();
    status(pending,old[1],'缺失');
    await wait('valid deletion makes fill available',can(fillSelector));
    const beforeDrift=await snapshot(),calls=f.calls.length;
    try{
        f.files.set(source,original+'\n');
        await click(fillSelector);
        await wait('fresh source check rejects a changed trajectory',
            idle+' && document.querySelector(".swb-batch-export [role=status]").textContent.includes("来源已变化")');
        assert.ok(f.calls.slice(calls).some(c=>c.action==='structureStat'&&c.args.path===source),'fresh source metadata required');
        const drifted=await snapshot();
        assert.deepEqual(drifted.questions,beforeDrift.questions);
        assert.deepEqual(drifted.sessions,beforeDrift.sessions);
        assert.deepEqual(drifted.writes,beforeDrift.writes);
        assert.ok(!f.calls.some(c=>c.action==='structureExport'),'local recovery cannot write to remote paths');
        assert.deepEqual(f.unexpected,[]);assert.deepEqual(cdp.errors,[]);
    }finally{f.files.set(source,original);}
    console.log('PASS batch audit: source drift between inspection and fill fails closed');
};
