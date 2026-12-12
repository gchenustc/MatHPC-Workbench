// Runs inside test_sftp_writes' isolated Java child process and in-memory SFTP server.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function testResume({temp,rpc,wait,files,leaf,clients,directories,streamChecks:io,reboot}){
    const source=randomBytes(8*1024*1024+7931),expected=createHash('sha256').update(source).digest('hex');
    io.active=true;io.total=source.length;
    const remote='/case/large source.dat',dest=path.join(temp,'big.dat'),local=path.join(temp,'native-upload.dat');
    files.set(remote,leaf(source));await fs.writeFile(dest,'original');await fs.writeFile(local,source);
    const snapshot=async()=> (await rpc('transferSnapshot')).value;
    const paused=id=>wait(async()=> (await snapshot()).paused.find(t=>t.id===id));
    const history=async(direction,id)=>(await rpc('transferHistorySnapshot')).value[direction+'History'].find(t=>t.id===id);
    const clear=id=>wait(async()=>{const s=await snapshot();return ![...s.live,...s.paused].some(t=>t.id===id);});
    const parts=async()=> (await fs.readdir(temp)).filter(f=>/^\.rdt-download-.*\.part$/.test(f));
    const remoteParts=()=>[...files.keys()].filter(k=>k.includes('/.rdt-write-'));
    const hold=direction=>{
        io.replies=[];io.reads.length=0;io.writes.length=0;
        if(direction==='upload')io.writeAt=350000;else io.readAt=350000;
    };
    const release=()=>{
        io.writeAt=io.readAt=null;
        for(const reply of io.replies.splice(0))reply();
    };
    const start=async direction=>{
        hold(direction);
        const response=direction==='upload' ? await rpc('upload',{files:[local],path:'/case',background:true,policy:'overwrite'}):
            await rpc('download',{path:remote,target:dest,replaceConfirmed:true});
        assert.ok(!response.error,response.error);
        const id=response.value.id || response.value.ids[0];
        try{await wait(()=>io.replies.length);}
        catch(e){console.error(id,await snapshot());throw e;}
        const job=(await snapshot()).live.find(t=>t.id===id);
        assert.equal(job.phase,'copy');assert.equal(job.canPause,true);
        return id;
    };
    async function pause(direction){
        const id=await start(direction);
        try{assert.ok((await rpc('pauseTransfer',{id})).value);}
        finally{release();}
        const p=await paused(id);
        assert.ok(p.done>0 && p.done<p.total,JSON.stringify(p));assert.equal(p.sha256,expected);
        return p;
    }
    const resume=async id=>{
        const reply=await rpc('resumeTransfer',{id});
        assert.equal(reply.value?.id,id,reply.error);
    };
    const discard=async id=>{
        assert.equal((await rpc('discardTransfer',{id})).value?.removed,true);
        await clear(id);
    };

    const d=await pause('download');
    assert.equal(await fs.readFile(dest,'utf8'),'original');
    assert.equal((await parts()).length,1);
    assert.equal((await fs.stat(path.join(temp,(await parts())[0]))).size,d.done);
    assert.ok(!(await history('download',d.id)));
    assert.ok((await rpc('resumeTransfer',{id:d.id,server:'another'})).error);
    await reboot();
    assert.equal((await paused(d.id)).done,d.done);
    io.reads.length=0;
    await resume(d.id);
    await clear(d.id);
    assert.equal(io.reads[0],d.done,'starts at the real partial length');
    assert.equal((await history('download',d.id)).sha256,expected);
    assert.equal(await fs.readFile(dest,'utf8'),'original','never reuse replacement consent after restart');
    assert.ok((await fs.readFile(path.join(temp,'big (1).dat'))).equals(source));
    assert.deepEqual(await parts(),[]);
    console.log('Verified large-download offset, full digest, no overwrite and checkpoint persistence across restart');

    const bad=await pause('download');
    const part=path.join(temp,(await parts())[0]);
    const handle=await fs.open(part,'r+');
    try{await handle.write(Buffer.from([source[0]^1]),0,1,0);}finally{await handle.close();}
    await resume(bad.id);
    assert.match((await paused(bad.id)).error,/SHA-256/);
    assert.equal(await fs.readFile(dest,'utf8'),'original');await discard(bad.id);
    assert.deepEqual(await parts(),[]);
    const changed=await pause('download');
    files.get(remote).bytes[source.length-3]^=1;
    await resume(changed.id);
    assert.match((await paused(changed.id)).error,/源文件已变化/);
    files.get(remote).bytes[source.length-3]^=1;await discard(changed.id);
    assert.deepEqual(await parts(),[]);
    console.log('Rejected changed source with unchanged size/time and rejected a modified partial file');

    const target='/case/native-upload.dat';
    files.set(target,leaf('older version'));
    const u=await pause('upload');
    assert.equal(files.get(target).bytes.toString(),'older version');
    assert.equal(remoteParts().length,1);
    assert.equal(files.get(remoteParts()[0]).bytes.length,u.done);
    io.writes.length=0;await resume(u.id);await clear(u.id);
    assert.equal(io.writes[0],u.done);
    assert.equal((await history('upload',u.id)).sha256,expected);
    assert.equal(files.get(target).bytes.toString(),'older version');
    assert.ok(files.get(target+' (1)').bytes.equals(source));
    assert.deepEqual(remoteParts(),[]);
    const corrupt=await pause('upload');
    files.get(remoteParts()[0]).bytes[0]^=1;
    await resume(corrupt.id);assert.match((await paused(corrupt.id)).error,/SHA-256/);
    await discard(corrupt.id);assert.deepEqual(remoteParts(),[]);
    console.log('Verified native upload offset and SHA-256, kept the previous name and blocked a corrupted SFTP part');

    for(const direction of ['upload','download']){
        const id=await start(direction);
        try{assert.ok((await rpc(direction==='upload'?'cancelUpload':'cancelDownload',{id})).value);}
        finally{release();}
        await clear(id);assert.deepEqual(await parts(),[]);assert.deepEqual(remoteParts(),[]);
    }
    const changedDuring=await start('download');
    files.get(remote).bytes[source.length-5]^=1;
    release();
    assert.match((await paused(changedDuring)).error,/SHA-256/);
    assert.equal(await fs.readFile(dest,'utf8'),'original');
    files.get(remote).bytes[source.length-5]^=1;
    await discard(changedDuring);

    const userFile=await pause('download');
    const staged=path.join(temp,(await parts())[0]);
    await fs.rename(staged,staged+'.old');
    await fs.writeFile(staged,'a different file');
    assert.match((await rpc('discardTransfer',{id:userFile.id})).error,/替换/);
    assert.equal(await fs.readFile(staged,'utf8'),'a different file');
    await fs.unlink(staged);await fs.rename(staged+'.old',staged);
    await discard(userFile.id);
    const partialUpload=await pause('upload');
    const pendingRemote=remoteParts()[0],previous=files.get(pendingRemote).mode;
    files.get(pendingRemote).mode=0o120777;
    assert.match((await rpc('discardTransfer',{id:partialUpload.id})).error,/替换/);
    files.get(pendingRemote).mode=previous;
    await discard(partialUpload.id);
    console.log('Rejected mutated final data, refused cleanup after a local file replacement or a remote symlink');

    const lost=await start('download');
    for(const client of clients)client.end();
    io.readAt=null;io.replies=[];
    assert.ok((await paused(lost)).done>0);
    await resume(lost);await clear(lost);
    assert.equal((await history('download',lost)).sha256,expected);
    io.noExec=true;
    const only=(await rpc('download',{path:remote,target:dest})).value.id;
    await clear(only);
    assert.equal((await history('download',only)).sha256,expected);
    assert.deepEqual(await parts(),[]);assert.deepEqual(remoteParts(),[]);
    assert.ok(![...directories].some(k=>k.includes('.rdt-write-')));
    assert.deepEqual(await fs.readdir(path.join(temp,'data','transfer-checkpoints')),[]);
    console.log('Verified cancellation cleanup, unexpected network loss, reconnection and SFTP-only hashing');
}
