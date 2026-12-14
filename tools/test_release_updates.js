'use strict';
// Offline only: synthetic PE-like headers, mocked HTTPS and Electron, isolated temp directories.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {registerReleaseUpdates,parseRelease}=require('../electron/update-release.js');

const base='https://github.com/gchenustc/MatHPC-Workbench/releases/';
const endpoint='https://api.github.com/repos/gchenustc/MatHPC-Workbench/releases/latest';
const current='2.3.0',tag='v2.10.0';
const bytes=Buffer.alloc(512,0);
bytes.write('MZ');bytes.writeUInt32LE(64,60);bytes.write('PE',64);bytes.writeUInt16LE(0x14c,68);
const digest=b=>createHash('sha256').update(b).digest('hex');
const file='MatHPC-Workbench-2.10.0-Windows-x64-Setup.exe';
const url=base+'download/'+tag+'/'+file;
const cdn='https://release-assets.githubusercontent.com/github-production-release-asset/123/fake?signature=mock';
const checksum=Buffer.from(digest(bytes)+'  '+file+'\n');
const asset={name:file,size:bytes.length,state:'uploaded',browser_download_url:url,digest:'sha256:'+digest(bytes)};
const sidecar={name:file+'.sha256',size:checksum.length,state:'uploaded',browser_download_url:url+'.sha256'};
function metadata(version=tag,assets=[asset]){
    return {tag_name:version,draft:false,prerelease:false,html_url:base+'tag/'+version,assets};
}
function fixture(t,request){
    const handlers={},calls=[],progress=[],opened=[],shown=[];
    const folder=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-release-'));
    t.after(()=>{
        // Remove only the synthetic files owned by this test.
        for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
            const sub=path.join(folder,entry.name);
            if(entry.isDirectory()&&entry.name.startsWith('MatHPC-Workbench-')){
                for(const f of fs.readdirSync(sub)){
                    assert.ok([file,file+'.partial',file.replace('-Setup.exe','.zip'),'unowned'].includes(f));fs.unlinkSync(path.join(sub,f));
                }
                fs.rmdirSync(sub);
            }else{assert.equal(entry.name,file);fs.unlinkSync(sub);}
        }
        fs.rmdirSync(folder);
    });
    const event={sender:{send:(name,value)=>{assert.equal(name,'rdt-release-progress');progress.push(value);}}};
    registerReleaseUpdates({
        app:{getVersion:()=>current,getPath:key=>{assert.equal(key,'downloads');return folder;}},
        shell:{openExternal:async target=>opened.push(target),showItemInFolder:target=>shown.push(target)},
        ipcMain:{handle:(name,fn)=>{handlers[name]=fn;}},isAppFrame:ev=>ev===event,
        request:async (target,options)=>{
            calls.push(target);assert.equal(options.credentials,'omit');
            assert.equal(options.redirect,target===endpoint?'error':'manual');
            assert.equal(options.headers.Authorization,undefined);
            assert.ok(options.signal);
            return request(target,options);
        }
    });
    const invoke=(name,...args)=>handlers['rdt-release-'+name](event,...args);
    return {invoke,folder,handlers,calls,progress,opened,shown};
}
test('only strictly newer, stable, official semantic versions trigger an offer',()=>{
    const status=data=>parseRelease(data,current).status;
    for(const bad of ['2.04.0','v2.4','v2.4.0-beta','V2.4.0','v2.4.0/extra','v9.9.9\u0000','3.0.0+','3.0.0+.',null,123,'999999999999999999999.0.0'])
        assert.equal(status(metadata(bad)),'invalid');
    for(const overrides of [{prerelease:true},{draft:true},{draft:undefined},{html_url:'https://example.org/v2.10.0'}])
        assert.equal(status({...metadata(),...overrides}),'invalid');
    for(const old of ['v2.3.0','2.3.0+build10','v2.2.42','1.100.100'])assert.equal(status(metadata(old)),'current');
    for(const next of ['2.3.1','v2.10.0','v3.0.0+abc.12'])assert.equal(status(metadata(next)),'available');
    assert.equal(parseRelease(metadata(),'not-a-version').status,'invalid');
});
test('refuse missing checksum, duplicate, untrusted, oversized or malformed assets',()=>{
    for(const list of [[{...asset,digest:null}],[asset,asset],[{...asset,browser_download_url:'https://evil.invalid/'+file}],
        [{...asset,size:2**31}],[{...asset,digest:'md5:'+digest(bytes)}],[{...asset,state:'new'}],[{...asset,name:'other.exe'}]]){
        const result=parseRelease(metadata(tag,list),current);
        assert.equal(result.status,'available');assert.equal(result.file,null);
    }
});
test('only a trusted main frame can check or act; no network on registration; coalesce checks',async t=>{
    const f=fixture(t,()=>Response.json(metadata()));
    for(const handler of Object.values(f.handlers))await handler({},tag);
    assert.deepEqual(f.calls,[]);assert.deepEqual(f.opened,[]);
    const [first,second]=await Promise.all([f.invoke('check'),f.invoke('check')]);
    assert.deepEqual(first,second);assert.equal(first.total,bytes.length);
    assert.deepEqual(f.calls,[endpoint]);assert.deepEqual(f.opened,[]);
    assert.equal(await f.invoke('open','https://evil.invalid'),false);
    assert.equal(await f.invoke('open',tag),true);
    assert.deepEqual(f.opened,[base+'tag/'+tag]);
    assert.equal((await f.invoke('download','v999.1.1')).status,'failed');
    assert.deepEqual(f.calls,[endpoint]);assert.deepEqual(fs.readdirSync(f.folder),[]);
});
test('offline, malformed, rate-limited and absent releases never become available or leak errors',async t=>{
    for(const [respond,status] of [
        [()=>{throw Error('offline details');},'offline'],[()=>new Response('not-json'),'offline'],
        [()=>new Response('a'.repeat(1024*1024+1)),'offline'],
        [()=>new Response('',{status:404}),'missing'],[()=>new Response('',{status:429}),'limited'],
        [()=>new Response('',{status:403}),'limited']]){
        const f=fixture(t,respond);
        const result=await f.invoke('check');
        assert.equal(result.status,status);
        if(status==='limited'){assert.ok(result.retryAt>Date.now());assert.deepEqual(await f.invoke('check'),result);assert.equal(f.calls.length,2);}
        assert.equal(await f.invoke('open',tag),false);
    }
});
test('explicit download streams verified bytes; sidecar fallback and official CDN; never executes or overwrites',async t=>{
    for(const withChecksum of [false,true]){
        const assets=withChecksum?[{...asset,digest:null},sidecar]:[asset];
        const f=fixture(t,target=>{
            if(target===endpoint)return Response.json(metadata(tag,assets));
            if(target===url+'.sha256')return new Response(checksum);
            if(target===url)return Response.redirect(cdn,302);
            assert.equal(target,cdn);
            return new Response(new ReadableStream({start(stream){
                stream.enqueue(bytes.subarray(0,64));stream.enqueue(bytes.subarray(64));stream.close();
            }}));
        });
        const existing=path.join(f.folder,file);
        fs.writeFileSync(existing,'old');
        await f.invoke('check');
        assert.equal((await f.invoke('download',tag)).status,'saved');
        assert.deepEqual(f.calls,withChecksum?[endpoint,url+'.sha256',url,cdn]:[endpoint,url,cdn]);
        assert.equal(fs.readFileSync(existing,'utf8'),'old');
        assert.deepEqual(f.progress.map(e=>e.status),['downloading','downloading','verifying']);
        assert.equal(f.progress[0].received,64);assert.equal(f.progress[1].received,bytes.length);
        assert.equal(f.progress[1].total,bytes.length);
        assert.deepEqual(f.opened,[]);assert.deepEqual(f.shown,[]);
        assert.equal(await f.invoke('reveal'),true);
        const target=f.shown[0];
        assert.equal(path.basename(target),file);
        assert.equal(path.dirname(path.dirname(target)),f.folder);
        assert.deepEqual(fs.readFileSync(target),bytes);
        assert.deepEqual(fs.readdirSync(path.dirname(target)),[file]);
    }
});
test('bad digest, HTML payload, truncation, extra bytes, wrong sidecar and hostile redirects are cleaned up',async t=>{
    const html=Buffer.alloc(bytes.length,65);
    for(const [assets,reply] of [
        [[{...asset,digest:'sha256:'+'0'.repeat(64)}],()=>new Response(bytes)],
        [[{...asset,digest:'sha256:'+digest(html)}],()=>new Response(html)],
        [[asset],()=>new Response(bytes.subarray(0,80))],[[asset],()=>new Response(Buffer.concat([bytes,bytes]))],
        [[{...asset,digest:null},sidecar],()=>new Response(checksum.toString().replace('MatHPC','BadHPC'))],
        ...['https://evil.invalid/download',cdn.replace('https:','http:'),cdn.replace('.com/','.com.evil.invalid/'),
            cdn.replace('https://','https://user:abc@'),cdn.replace('/github-production-release-asset/','/unexpected/')].map(next=>[[asset],()=>Response.redirect(next,302)])]){
        const f=fixture(t,target=>target===endpoint?Response.json(metadata(tag,assets)):reply());
        await f.invoke('check');
        assert.equal((await f.invoke('download',tag)).status,'failed');
        assert.equal(f.calls.length,2);
        assert.deepEqual(fs.readdirSync(f.folder),[]);
        assert.equal(await f.invoke('reveal'),false);
    }
});
test('cancel aborts the active transfer, refuses races and touches only its own partial file',async t=>{
    let started;
    const waiting=new Promise(resolve=>{started=resolve;});
    const f=fixture(t,(target,{signal})=>{
        if(target===endpoint)return Response.json(metadata());
        fs.writeFileSync(path.join(f.folder,fs.readdirSync(f.folder)[0],'unowned'),'keep');
        started();
        return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('cancel'))));
    });
    await f.invoke('check');
    const done=f.invoke('download',tag);await waiting;
    assert.equal((await f.invoke('download',tag)).status,'failed');
    assert.equal((await f.invoke('check')).status,'busy');
    assert.equal(await f.invoke('cancel'),true);assert.equal((await done).status,'cancelled');
    assert.equal(await f.invoke('cancel'),false);
    const dir=path.join(f.folder,fs.readdirSync(f.folder)[0]);
    assert.deepEqual(fs.readdirSync(dir),['unowned']);
    assert.equal(fs.readFileSync(path.join(dir,'unowned'),'utf8'),'keep');
});

test('portable ZIP uses the official versioned asset, verifies bytes and never extracts it',async t=>{
    const zip=file.replace('-Setup.exe','.zip'),archive=Buffer.alloc(bytes.length);
    archive.writeUInt32LE(0x04034b50,0);
    const zipUrl=url.replace('-Setup.exe','.zip');
    const item={...asset,name:zip,browser_download_url:zipUrl,digest:'sha256:'+digest(archive)};
    const f=fixture(t,target=>target===endpoint?Response.json(metadata(tag,[asset,item])):new Response(archive));
    assert.equal((await f.invoke('check')).zipTotal,archive.length);
    assert.equal((await f.invoke('download',tag,'other')).status,'failed');
    assert.equal((await f.invoke('download',tag,'zip')).status,'saved');
    assert.deepEqual(f.calls,[endpoint,zipUrl]);
    assert.equal(await f.invoke('reveal'),true);
    assert.deepEqual(fs.readdirSync(path.dirname(f.shown[0])),[zip]);
    assert.deepEqual(fs.readFileSync(f.shown[0]),archive);
    assert.deepEqual(f.opened,[]);
});
