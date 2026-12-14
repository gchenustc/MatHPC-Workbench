'use strict';
// Offline: no sockets, filesystem writes, installers or Electron processes.
const test=require('node:test');
const assert=require('node:assert/strict');
const {limitedRelease}=require('../electron/update-release-fallback.js');
const {parseRelease,registerReleaseUpdates}=require('../electron/update-release.js');

const now=Date.UTC(2026,11,14,5,0,0),origin='https://github.com';
const base='/gchenustc/MatHPC-Workbench/releases/',tagPath=base+'tag/',prefix=origin+tagPath;
const seconds=n=>String(now/1000+n);
const redirected=(location,status=302)=>new Response('not read',{status,headers:{Location:location}});
function run(request,headers={},local='2.3.0',parse=parseRelease){
    return limitedRelease(local,request,new Headers(headers),parse,now);
}
test('manual GET goes only to the official public latest endpoint without credentials; no body is read',async()=>{
    const calls=[];
    let cancelled=0,read=false;
    const result=await run(async(url,options)=>{
        calls.push({url,options});
        return {url,redirected:false,status:302,headers:new Headers({location:prefix+'v2.3.0'}),
            body:{cancel(){cancelled++;}},text(){read=true;},json(){read=true;}};
    });
    assert.deepEqual(result,{status:'current',tag:'v2.3.0',source:'github-latest',retryAt:now+60000});
    assert.equal(calls.length,1);assert.equal(cancelled,1);assert.equal(read,false);
    const [{url,options}]=calls;
    assert.equal(url,origin+base+'latest');
    assert.equal(options.redirect,'manual');assert.equal(options.credentials,'omit');
    assert.equal(options.method,'GET');assert.equal(options.cache,'no-store');
    assert.equal(options.referrerPolicy,'no-referrer');assert.ok(options.signal);
    assert.deepEqual(Object.keys(options.headers).sort(),['Accept','Accept-Encoding','User-Agent']);
});

test('stable comparison respects local version and build metadata; a newer tag permits only a release page',async()=>{
    for(const tag of ['v2.3.0','2.2.9','v1.300.0','2.3.0+build.1']){
        const result=await run(()=>redirected(tagPath+tag));
        assert.equal(result.status,'current');assert.equal(result.tag,tag);
    }
    for(const [i,code] of [301,302,303,307,308].entries()){
        const tag=i%2?'v2.10.0':'v3.0.0+official.2';
        const result=await run(()=>redirected(prefix+encodeURIComponent(tag),code));
        assert.deepEqual(result,{status:'available',tag,source:'github-latest',retryAt:now+60000,file:null,zip:null});
    }
    const injected=await run(()=>redirected(prefix+'v3.0.0'),{},'2.3.0',r=>{
        assert.deepEqual(r.assets,[]);
        return {status:'available',tag:'other',file:{name:'unverified.exe'},zip:{name:'unverified.zip'}};
    });
    assert.equal(injected.tag,'v3.0.0');assert.equal(injected.file,null);assert.equal(injected.zip,null);
});

test('reject foreign or ambiguous locations without following a hop or accepting non-stable versions',async()=>{
    for(const location of [
        'http://github.com'+tagPath+'v9.0.0','//github.com'+tagPath+'v9.0.0',
        'https://github.com.invalid'+tagPath+'v9.0.0','https://github.com@invalid.example'+tagPath+'v9.0.0',
        origin+'/other/MatHPC-Workbench/releases/tag/v9.0.0',origin+base+'download/v9.0.0',
        origin+base+'../releases/tag/v9.0.0',origin+base+'tag%2fv9.0.0',
        ...['v2.4.0-alpha','V2.4.0','2.04.0','v3.0','v3.0.0/','v3.0.0#readme','v3.0.0?go=/',
            'v3.0.0%2Ffile','v3.0.0%252Bbuild','v3.0.0%00','v3.0.0%0d%0a','v3.0.0%2B',
            'v3.0.0\\test','9007199254740992.0.0','v3.0.0+'+'x'.repeat(80)].map(x=>prefix+x)
    ]){
        let calls=0;
        const r=await run(()=>{calls++;return redirected(location);});
        assert.equal(calls,1);
        assert.deepEqual(r,{status:'limited',source:'rate-limit',retryAt:now+60000},location);
    }
    assert.equal((await run(()=>redirected(prefix+'v3.0.0'),{},'unknown')).status,'limited');
});

test('respect rate-limit deadlines, clock skew, secondary quotas, and safe fallback delays',async()=>{
    const date=n=>new Date(now+n*1000).toUTCString();
    for(const [headers,delay] of [
        [{'Retry-After':'17'},17],[{'Retry-After':date(43)},43],
        [{'X-RateLimit-Reset':seconds(139)},139],
        [{'Retry-After':'20','X-RateLimit-Remaining':'0','X-RateLimit-Reset':seconds(90)},90],
        [{'Retry-After':'102','X-RateLimit-Remaining':'0','X-RateLimit-Reset':seconds(90)},102],
        [{'Retry-After':'19','X-RateLimit-Remaining':'7','X-RateLimit-Reset':seconds(90)},19],
        [{'X-RateLimit-Remaining':'7','X-RateLimit-Reset':seconds(90)},60],
        [{'Date':date(-3600),'X-RateLimit-Reset':seconds(-3500)},100],
        [{'Retry-After':'1.5','X-RateLimit-Reset':seconds(-1)},60],
        [{'Retry-After':'0','X-RateLimit-Reset':'invalid'},60],
        [{'Retry-After':'9999999999999999999999999999'},60],[{},60]
    ]){
        const r=await run(()=>redirected(prefix+'v3.0.0'),headers);
        assert.equal(r.retryAt,now+delay*1000,JSON.stringify(headers));
    }
    const secondLimit=await run(()=>new Response(null,{status:429,headers:{'Retry-After':'173'}}),{'Retry-After':'70'});
    assert.deepEqual(secondLimit,{status:'limited',source:'rate-limit',retryAt:now+173000});
});

test('network errors, body text, opaque redirects and wrong response URLs are not release evidence',async()=>{
    for(const request of [
        ()=>{throw Error('private network detail');},
        ()=>new Response('<h1>v9.0.0</h1>',{status:200,headers:{location:prefix+'v9.0.0'}}),
        ()=>new Response(null,{status:302}),()=>new Response(null,{status:403}),
        ()=>({redirected:true,status:302,headers:new Headers({location:prefix+'v9.0.0'})}),
        ()=>({url:'https://invalid.example/',status:302,headers:new Headers({location:prefix+'v9.0.0'})})
    ]){
        const result=await run(request,{'Retry-After':'180'});
        assert.deepEqual(result,{status:'limited',source:'rate-limit',retryAt:now+180000});
    }
});

test('IPC backoff caches each official tag and never stages an installer from a redirect',async()=>{
    for(const [status,tag,expected] of [[403,'v2.3.0','current'],[429,'v2.10.0','available']]){
        const handlers={},event={},calls=[],opened=[];
        let prepared=0;
        registerReleaseUpdates({
            ipcMain:{handle(name,fn){handlers[name]=fn;}},isAppFrame:ev=>ev===event,
            app:{getVersion:()=>'2.3.0'},shell:{openExternal:async url=>opened.push(url)},
            updater:{installation:async()=>({mode:'installed'}),prepare:async()=>{prepared++;}},
            request:async(url,options)=>{
                calls.push(url);
                assert.equal(options.credentials,'omit');
                return url===origin+base+'latest'
                    ?redirected(prefix+tag)
                    :new Response(null,{status,headers:{'Retry-After':'184'}});
            }
        });
        const invoke=(method,...args)=>handlers['rdt-release-'+method](event,...args);
        const start=Date.now();
        const first=await invoke('check');
        assert.equal(first.status,expected);assert.equal(first.tag,tag);
        assert.equal(first.source,'github-latest');assert.ok(first.retryAt>=start+184000);
        assert.deepEqual(await invoke('check'),first);
        if(expected==='available'){
            assert.equal(first.total,0);
            assert.equal(await invoke('open',tag),true);
            assert.deepEqual(opened,[prefix+tag]);
            assert.equal(await invoke('open','v99.0.0'),false);
            assert.ok(['failed','unavailable'].includes((await invoke('apply',tag)).status));
            assert.equal((await invoke('download',tag)).status,'failed');
        }else assert.equal(await invoke('open',tag),false);
        assert.equal(prepared,0);
        assert.deepEqual(calls,['https://api.github.com/repos/gchenustc/MatHPC-Workbench/releases/latest',origin+base+'latest']);
    }
});
