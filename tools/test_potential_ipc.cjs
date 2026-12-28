'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {registerPotentialIpc}=require('../electron/cod-client.js');

function harness({sources={nep89:{url:'https://models.example/nep89.bin',bytes:4}},fetchFile,checkPublications}={}){
    const handlers=new Map(),ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
    const calls=[];
    registerPotentialIpc({ipcMain,checkPublications,trusted:ev=>ev.allowed===true,loadSources:async()=>sources,
        fetchFile:fetchFile||((url,options)=>{
            calls.push({url,options});
            const bytes=Uint8Array.of(1,2,3,4);let sent=false;
            return Promise.resolve({status:200,headers:{get:n=>n==='content-length'?'4':n==='etag'?'"fixture"':null},
                body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel(){}})}});
        })});
    return {invoke:(ev,payload)=>handlers.get('rdt-potential')(ev,payload),calls};
}
function sender(){const e=new EventEmitter();e.id=Math.random();return e;}
const event=(who,allowed=true)=>({sender:who,allowed});

test('start/read streams <=1 MiB chunks and binds token to sender and id',async()=>{
    const data=new Uint8Array(1024*1024+7);data.fill(23);
    let sent=false;
    const h=harness({sources:{nep89:{url:'https://models.example/a',bytes:data.length}},fetchFile:async()=>({status:200,
        headers:{get:n=>n==='content-length'?String(data.length):null},body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:data}),cancel(){}})}})});
    const a=sender(),b=sender(),started=await h.invoke(event(a),{action:'start',id:'nep89'});
    assert.equal(started.ok,true);assert.equal((await h.invoke(event(b),{action:'read',id:'nep89',token:started.token})).error,'invalid');
    assert.equal((await h.invoke(event(a),{action:'read',id:'other',token:started.token})).error,'invalid');
    const first=await h.invoke(event(a),{action:'read',id:'nep89',token:started.token});
    const second=await h.invoke(event(a),{action:'read',id:'nep89',token:started.token});
    assert.equal(first.chunk.byteLength,1024*1024);assert.equal(second.chunk.byteLength,7);
    assert.equal((await h.invoke(event(a),{action:'read',id:'nep89',token:started.token})).done,true);
    assert.equal((await h.invoke(event(a),{action:'read',id:'nep89',token:started.token})).error,'invalid');
});

test('head returns only bounded metadata; source URL and arbitrary headers never reach renderer',async()=>{
    const h=harness({fetchFile:async(url,options)=>({status:200,headers:{get:n=>({"content-length":"4",etag:'tag',"last-modified":'date'}[n]||null)}})});
    const result=await h.invoke(event(sender()),{action:'head',id:'nep89'});
    assert.deepEqual(result,{ok:true,bytes:4,etag:'tag',modified:'date'});
    assert.equal(JSON.stringify(result).includes('https://'),false);
    assert.equal((await h.invoke(event(sender()),{action:'head',id:'nep89',url:'https://evil'})).error,'invalid');
});

test('rejects untrusted sender, unknown id, non-HTTPS source, excessive quota and size mismatch',async()=>{
    const h=harness();
    assert.equal((await h.invoke(event(sender(),false),{action:'start',id:'nep89'})).error,'denied');
    assert.equal((await h.invoke(event(sender()),{action:'start',id:'unknown'})).error,'missing');
    const bad=harness({sources:{evil:{url:'http://models.example/a',bytes:4},huge:{url:'https://models.example/a',bytes:1024**3+1}}});
    assert.equal((await bad.invoke(event(sender()),{action:'start',id:'evil'})).error,'invalid');
    assert.equal((await bad.invoke(event(sender()),{action:'start',id:'huge'})).error,'invalid');
    const mismatch=harness({fetchFile:async()=>({status:200,headers:{get:n=>n==='content-length'?'3':null},body:{getReader(){throw Error('unreachable')}}})});
    assert.equal((await mismatch.invoke(event(sender()),{action:'start',id:'nep89'})).error,'invalid');
});

test('limits each sender to one active transfer and cancellation releases the slot',async()=>{
    const h=harness({fetchFile:(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))}),a=sender();
    const pending=h.invoke(event(a),{action:'start',id:'nep89'});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal((await h.invoke(event(a),{action:'start',id:'nep89'})).error,'busy');
    a.emit('destroyed');assert.equal((await pending).error,'cancelled');
});

test('rejects redirects and cancels a live reader',async()=>{
    const redirected=harness({fetchFile:async()=>({status:302,headers:{get:()=>null}})});
    assert.equal((await redirected.invoke(event(sender()),{action:'start',id:'nep89'})).error,'network');
    let cancelled=false,finishRead;
    const h=harness({fetchFile:async()=>({status:200,headers:{get:n=>n==='content-length'?'4':null},body:{getReader:()=>({read:async()=>new Promise((resolve,reject)=>{finishRead=()=>reject(Error('cancelled'));}),cancel(){cancelled=true;finishRead?.();}})}})});
    const a=sender(),started=await h.invoke(event(a),{action:'start',id:'nep89'});
    const read=h.invoke(event(a),{action:'read',id:'nep89',token:started.token});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal((await h.invoke(event(a),{action:'cancel',id:'nep89',token:started.token})).error,'cancelled');
    assert.equal(cancelled,true);assert.equal((await read).error,'cancelled');
});

test('idle timeout releases the sender slot',async()=>{
    const old=setTimeout;let expire;
    global.setTimeout=(fn,ms,...args)=>ms===120000?(expire=fn,{unref(){}}):old(fn,ms,...args);
    try{
        const h=harness({fetchFile:async()=>({status:200,headers:{get:n=>n==='content-length'?'4':null},body:{getReader:()=>({read:async()=>new Promise(()=>{}),cancel(){}})}})});
        const a=sender(),start=await h.invoke(event(a),{action:'start',id:'nep89'});
        const read=h.invoke(event(a),{action:'read',id:'nep89',token:start.token});expire();
        assert.equal((await read).error,'cancelled');
        assert.equal((await h.invoke(event(a),{action:'start',id:'nep89'})).ok,true);
    }finally{global.setTimeout=old;}
});

test('concurrent first starts from one sender reserve only one transfer',async()=>{
    let release,fetches=0;
    const gate=new Promise(resolve=>{release=resolve;});
    const h=harness({fetchFile:async()=>{
        fetches++;await gate;
        let sent=false;const bytes=Uint8Array.of(1,2,3,4);
        return {status:200,headers:{get:n=>n==='content-length'?'4':null},body:{getReader:()=>({
            read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel(){}})}};
    }});
    const a=sender(),first=h.invoke(event(a),{action:'start',id:'nep89'}),second=h.invoke(event(a),{action:'start',id:'nep89'});
    release();const results=await Promise.all([first,second]);
    assert.equal(results.filter(x=>x.ok).length,1);
    assert.equal(results.filter(x=>x.error==='busy').length,1);
    assert.equal(fetches,1);
    const started=results.find(x=>x.ok);
    await h.invoke(event(a),{action:'cancel',id:'nep89',token:started.token});
});

test('reader failure releases the sender slot for a later start',async()=>{
    let fetches=0;
    const h=harness({fetchFile:async()=>{
        fetches++;
        if(fetches===1)return {status:200,headers:{get:n=>n==='content-length'?'4':null},body:{getReader:()=>({
            read:async()=>{throw Error('fixture reader error');},cancel(){}})}};
        let sent=false;const bytes=Uint8Array.of(1,2,3,4);
        return {status:200,headers:{get:n=>n==='content-length'?'4':null},body:{getReader:()=>({
            read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel(){}})}};
    }});
    const a=sender(),first=await h.invoke(event(a),{action:'start',id:'nep89'});
    assert.equal(first.ok,true);
    assert.equal((await h.invoke(event(a),{action:'read',id:'nep89',token:first.token})).error,'network');
    const next=await h.invoke(event(a),{action:'start',id:'nep89'});
    assert.equal(next.ok,true);assert.equal(fetches,2);
    await h.invoke(event(a),{action:'cancel',id:'nep89',token:next.token});
});

function delivery(targets,method='GET'){
    const net={request(opts){
        const req=Object.assign(new EventEmitter(),{
            setHeader(){},abort(){this.emit('abort');},
            end(){this.next();},followRedirect(){net.count++;this.next();},
            next(){
                const target=targets.shift();
                if(target)return this.emit('redirect',302,method,target);
                const res=require('node:stream').Readable.from([Buffer.from('data')],{objectMode:false});
                this.emit('response',Object.assign(res,{statusCode:200,headers:{'content-length':['4']}}));
            }
        });
        assert.equal(opts.credentials,'omit');
        assert.equal(opts.useSessionCookies,false);
        assert.equal(opts.redirect,'manual');
        return req;
    },count:0};
    return net;
}
const {fetchPotentialFile}=require('../electron/cod-client.js');
const asset='https://release-assets.githubusercontent.com/github-production-release-asset/741903654/a12e-fa12?signature=opaque';
for(const method of ['GET','HEAD']){
    test('model '+method+' accepts one pinned delivery hop only',async()=>{
        const {sourceFor}=await import('../web/structure/potential-sources.mjs');
        for(const [model,target] of [['macemp',asset],['dpa32omat','https://us.aws.cdn.hf.co/xet-bridge-us/abc/123']]){
            const net=delivery([target],method);
            const res=await fetchPotentialFile(net,sourceFor(model).url,{method,signal:new AbortController().signal,headers:{}});
            assert.equal(net.count,1);assert.equal(res.headers.get('content-length'),'4');
            if(method==='GET')assert.equal(await new Response(res.body).text(),'data');
        }
    });
}
test('rejects a second hop, different repo, credentials, path, origin, port or method',async()=>{
    const {sourceFor}=await import('../web/structure/potential-sources.mjs');
    const bad=[
        [asset,asset],[asset.replace('741903654','42')],[asset.replace('https:','http:')],
        [asset.replace('https://','https://person@')],[asset.replace('.com/','.com.evil.example/')],
        [asset.replace('.com/','.com:8443/')],['https://us.aws.cdn.hf.co/xet-bridge-us/abc/123'],
        ['https://release-assets.githubusercontent.com/other'],['not a URL'],[asset+'#fragment']
    ];
    for(const targets of bad){
        const expected=targets.length-1,net=delivery(targets);
        await assert.rejects(fetchPotentialFile(net,sourceFor('macemp').url,{method:'GET',signal:new AbortController().signal,headers:{}}));
        assert.equal(net.count,expected);
    }
    await assert.rejects(fetchPotentialFile(delivery([asset],'POST'),sourceFor('macemp').url,{method:'GET',signal:new AbortController().signal,headers:{}}));
});

test('alternate host is catalogued, cannot be supplied by renderer, and pins its object path',async()=>{
    const {sources}=await import('../web/structure/potential-sources.mjs');
    const a=sender(),h=harness({sources}),id='dpa33omat',s=sources[id];
    assert.equal((await h.invoke(event(a),{action:'start-alt',id:'nep89'})).error,'invalid');
    assert.equal((await h.invoke(event(a),{action:'start-alt',id,url:s.alternate})).error,'invalid');
    assert.equal(h.calls.length,0);
    assert.equal((await h.invoke(event(a),{action:'start-alt',id})).error,'invalid'); // wrong length
    assert.equal(h.calls[0].url,s.alternate);
    const opts={method:'GET',headers:{},signal:new AbortController().signal};
    const key=s.sha256,path=key.slice(0,2)+'/'+key.slice(2,4)+'/'+key.slice(4);
    const target='https://cdn-lfs-cn-1.modelscope.cn/prod/lfs-objects/'+path+'?expires=1';
    const good=await fetchPotentialFile(delivery([target]),s.alternate,opts,key);
    assert.equal(await new Response(good.body).text(),'data');
    await assert.rejects(fetchPotentialFile(delivery([target]),s.alternate,opts,sources.dpa32omat.sha256));
});

test('version records only accept a catalog id, isolate the sender and never return download rights',async()=>{
    const calls=[],who=sender(),ev=event(who);
    let release;
    const h=harness({checkPublications:async(id,signal)=>{
        calls.push({id,signal});return new Promise(resolve=>{release=resolve;});
    }});
    const action={id:'nep89',action:'publications'};
    assert.equal((await h.invoke(event(who,false),action)).error,'denied');
    for(const extra of [{url:'https://bad.example'},{token:'x'},{id:'not-an-id'},{id:'constructor'}])
        assert.ok(!(await h.invoke(ev,{...action,...extra})).ok);
    assert.equal(calls.length,0);
    const pending=h.invoke(ev,action);
    await new Promise(f=>setImmediate(f));
    assert.equal((await h.invoke(ev,action)).error,'busy');
    assert.equal(calls[0].id,'nep89');
    who.emit('destroyed');assert.ok(calls[0].signal.aborted);
    release({ok:false,error:'cancelled'});assert.equal((await pending).error,'cancelled');
    assert.equal(who.listenerCount('destroyed'),0);
    assert.equal(h.calls.length,0);
    const check=h.invoke(ev,action);
    await new Promise(f=>setImmediate(f));
    release({ok:true,entries:[{version:'5.0',scope:'listed'}]});
    assert.equal((await check).entries[0].version,'5.0');
    assert.equal(who.listenerCount('destroyed'),0);
});
