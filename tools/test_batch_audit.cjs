'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {createHash}=require('node:crypto');
const native=require('../electron/structure-batch.js');
const name='sample-1.vasp',body='原始帧\n';
const record={name,bytes:Buffer.byteLength(body),sha256:createHash('sha256').update(body).digest('hex')};
function folder(t) {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-batch-audit-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const dir=path.join(root,'output');fs.mkdirSync(dir);return dir;
}
test('real local batch: SHA-256, equal-size changes, absent, no digest, duplicate link and invalid basenames',async t=>{
    const dir=folder(t),file=path.join(dir,name);
    const id=await native.batchDirectoryIdentity(dir);
    const check=async (row=record)=>(await native.auditStructureBatchFile(dir,id,row)).status;
    assert.equal(await check(),'missing');
    assert.equal((await native.writeStructureBatch(dir,[{name,text:body}],id)).count,1);
    assert.equal(await check(),'verified');
    fs.writeFileSync(file,'修改帧\n');
    assert.equal(fs.statSync(file).size,record.bytes);
    assert.equal(await check(),'modified');
    assert.equal(await check({name}),'unverified');
    assert.equal(await check({...record,name:'../'+name}),'unverified');
    fs.linkSync(file,path.join(dir,'another'));
    assert.equal(await check(),'unverified');
    assert.ok((await native.writeStructureBatch(dir,[{name,text:body}],id)).error);
    assert.equal(fs.readFileSync(file,'utf8'),'修改帧\n');
});
test('recreated directory at same path and redirected directories fail closed',async t=>{
    const dir=folder(t),id=await native.batchDirectoryIdentity(dir);
    const other=path.join(path.dirname(dir),'other');
    fs.renameSync(dir,other);fs.mkdirSync(dir);
    assert.equal((await native.auditStructureBatchFile(dir,id,record)).status,'unverified');
    assert.ok((await native.writeStructureBatch(dir,[{name,text:body}],id)).error);
    assert.deepEqual(fs.readdirSync(dir),[]);
    const alias=path.join(path.dirname(dir),'alias');
    fs.symlinkSync(other,alias,process.platform==='win32'?'junction':'dir');
    await assert.rejects(native.batchDirectoryIdentity(alias));
});
test('native picker and real preload: sender-bound read-only auditing, one query per approved file, no cross-window access',async t=>{
    const dir=folder(t);
    fs.writeFileSync(path.join(dir,name),body);
    const source=file=>fs.readFileSync(path.join(__dirname,'../electron',file),'utf8');
    const main=source('main.js'),start=main.indexOf("ipcMain.handle('rdt-structure-batch-begin'"),end=main.indexOf("ipcMain.handle('rdt-save-structure-movie'");
    assert.ok(start>0 && end>start);
    const handlers=new Map(),structureBatches=new Map(),owner={isDestroyed:()=>false},sender=new EventEmitter();
    sender.id=41;
    let api;
    vm.runInNewContext(main.slice(start,end),{...native,fs,structureBatches,isAppFrame:()=>false,structureContext:()=>({win:owner}),label:s=>s,
        ipcMain:{handle:(key,fn)=>handlers.set(key,fn)},app:{getPath:()=>dir},
        dialog:{showOpenDialog:async (win,opts)=>{
            assert.equal(win,owner);assert.equal(opts.properties.includes('createDirectory'),false);
            return {filePaths:[dir]};
        }}});
    const electron={contextBridge:{exposeInMainWorld:(_,obj)=>{api=obj;}},
        ipcRenderer:{invoke:(name,...args)=>handlers.get(name)({sender},...args)}};
    const preload=protocol=>vm.runInNewContext(source('preload.js'),{location:{protocol},require:key=>{
        assert.equal(key,'electron');return electron;
    }});
    preload('about:');
    assert.equal(api,undefined,'blank windows have no desktop bridge');
    preload('http:');
    assert.equal((await api.auditStructureBatchFile(record)).status,'unverified');
    assert.equal((await api.beginStructureBatch([name],{audit:true})).directory,dir);
    assert.ok((await api.writeStructureBatchFile({name,text:'unexpected'})).error);
    assert.equal((await handlers.get('rdt-structure-batch-audit')({sender:{id:1}},record)).status,'unverified');
    assert.equal((await api.auditStructureBatchFile({...record,name:'another-1.vasp'})).status,'unverified');
    assert.equal((await api.auditStructureBatchFile(record)).status,'verified');
    assert.equal((await api.auditStructureBatchFile(record)).status,'unverified');
    await api.endStructureBatch();
    assert.equal(structureBatches.size,0);assert.equal(fs.readFileSync(path.join(dir,name),'utf8'),body);
});
test('renderer proof, missing-only eligibility, stale receipts, chooser cancellation and source drift',async()=>{
    const {frameReceipt,auditLocalBatch,assertRepairJournal,checkBatchSource,auditReport,sameReceipt}=await import('../web/structure/batch-audit.mjs');
    const entry={name,index:0},saved=await frameReceipt(entry,'poscar',{text:body,step:0});
    assert.equal(saved.step,'0');assert.equal(saved.frame,1);assert.equal(saved.sha256,record.sha256);assert.equal(saved.bytes,record.bytes);
    const snapshot={plan:{entries:[entry],stem:'sample',id:'task',fingerprint:'1:1',format:'poscar',directory:'X',destination:'local'},
        records:[{...record,...saved,job:'task',status:'written'}]};
    const signal=new AbortController().signal;
    let closed=0;
    const api={beginStructureBatch:async()=>({directory:'X'}),endStructureBatch:async()=>closed++,
        auditStructureBatchFile:async()=>({status:'missing'})};
    const result=await auditLocalBatch(api,snapshot,signal);
    assert.equal(closed,1);assert.equal(result.missing.length,1);assert.ok(auditReport(result,true).includes('Missing'));
    assertRepairJournal(result,snapshot);
    const legacy={...snapshot,records:[{...record,status:'skipped'}]};
    assert.equal((await auditLocalBatch(api,legacy,signal)).missing.length,0);
    assert.throws(()=>assertRepairJournal(result,legacy));
    assert.equal(sameReceipt(saved,{...saved,step:'1'}),false);
    await assert.rejects(checkBatchSource(snapshot.plan,{fingerprint:'1:1',readBatchFingerprint:async()=>'1:2'}));
    api.beginStructureBatch=async()=>({cancelled:true});
    assert.equal(await auditLocalBatch(api,snapshot,signal),null);
    assert.equal(closed,2);
});

test('bound and abort trajectory proof; no fallback downloads; do not resume legacy plans',async()=>{
    const {readBatchDigest,captureBatchSource,batchResumeIssue,verifyBatchSource}=await import('../web/structure/batch-audit.mjs');
    const controller=new AbortController(),signal=controller.signal,limit=64*1024*1024;
    const calls=[],closed=[];
    const rpc=async(action,args)=>{
        calls.push(action);
        if(action==='structureStat')return {size:limit,mtime:7,source:'fresh'};
        assert.deepEqual(args,{size:limit,mtime:7,source:'fresh',length:limit,allowGrowth:false});
        throw Error('digest is unavailable');
    };
    const read=(fp,signal)=>readBatchDigest(rpc,{},fp,t=>closed.push(t),signal);
    const source={format:'xdatcar',fingerprint:(limit+1)+':7',readBatchDigest:read,openedBatchDigest:()=>'c'.repeat(64)};
    const large={fingerprint:source.fingerprint};
    await captureBatchSource(large,source,signal);
    assert.match(batchResumeIssue(large,source),/64 MiB/);
    await assert.rejects(verifyBatchSource(large,source,signal),/64 MiB/);
    assert.deepEqual(calls,[]);
    source.fingerprint=limit+':7';
    const plan={fingerprint:source.fingerprint};
    await captureBatchSource(plan,source,signal);
    assert.match(batchResumeIssue(plan,source),/没有完整/);
    await assert.rejects(verifyBatchSource({fingerprint:source.fingerprint},source,signal),/没有完整/);
    assert.deepEqual(calls,['structureStat','structureDigest']);
    assert.deepEqual(closed,['fresh']);
    plan.sourceSha256='c'.repeat(64);
    await assert.rejects(verifyBatchSource(plan,{...source,dumpMappingKey:'different'},signal),/已变化/);
    await assert.rejects(verifyBatchSource(plan,{...source,format:'xyz'},signal),/已变化/);
    await assert.rejects(verifyBatchSource(plan,source,signal),/无法核验/);
    controller.abort();
    await assert.rejects(verifyBatchSource(plan,source,signal),{name:'AbortError'});
    assert.deepEqual(calls,['structureStat','structureDigest','structureStat','structureDigest']);
    assert.deepEqual(closed,['fresh','fresh']);
});
test('bounded native read: independently verify exactly 64 MiB in a private synthetic selection',async t=>{
    const {createLocalWorkspace}=require('../electron/local-workspace.js');
    const {readBatchDigest}=await import('../web/structure/batch-audit.mjs');
    const file=path.join(folder(t),'XDATCAR');
    const block=Buffer.alloc(1024*1024,0x41),expected=createHash('sha256');
    for(let i=0;i<64;i++){block[0]=32+i;fs.appendFileSync(file,block);expected.update(block);}
    const room=createLocalWorkspace(),{server}=await room.select([file],'files');
    const args={server,path:'/XDATCAR'},signal=new AbortController().signal;
    const stat=fs.statSync(file),fp=stat.size+':'+Math.trunc(stat.mtimeMs);
    const rpc=(action,data)=>room.read(action,data,3);
    const start=performance.now();
    const actual=await readBatchDigest(rpc,args,fp,source=>rpc('structureClose',{source}),signal);
    t.diagnostic('64 MiB local stat + streaming SHA-256: '+(performance.now()-start).toFixed(1)+' ms');
    assert.equal(actual,expected.digest('hex'));
    room.release(3);
});
