'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os');
const {createHash}=require('node:crypto');
const {registerReleaseUpdates}=require('../electron/update-release.js');
// Deterministic requests and synthetic package bytes. No sockets or installation.
const repo='gchenustc/MatHPC-Workbench',base='https://github.com/'+repo+'/releases';
const api='https://api.github.com/repos/'+repo+'/releases/latest',page=base+'/latest';
const tag='v2.8.0',filename='MatHPC-Workbench-2.8.0-Windows-x64.zip';
const url=base+'/download/'+tag+'/'+filename,sideUrl=url+'.sha256';
const body=Buffer.alloc(300);body.writeUInt32LE(0x04034b50);
const hash=createHash('sha256').update(body).digest('hex');
const side=hash+'  '+filename+'\n';
const metadata=(changes={},file={})=>({tag_name:tag,html_url:base+'/tag/'+tag,draft:false,prerelease:false,body:'## Official notes\n- Review changes',
  assets:[{name:filename,size:body.length,state:'uploaded',browser_download_url:url,digest:'sha256:'+hash,...file}],...changes});
const metaSide=()=>{const x=metadata({},{digest:null});x.assets.push({name:filename+'.sha256',size:Buffer.byteLength(side),state:'uploaded',browser_download_url:sideUrl});return x;};
const NOW=Date.UTC(2026,11,18,2,5,0), AFTER=60000;
const rate=(code=429,headers={'Retry-After':'60'})=>new Response(null,{status:code,headers});
const ordinary=()=>Response.json({message:'Forbidden'},{status:403,headers:{'x-ratelimit-remaining':'12','x-ratelimit-reset':String(NOW/1000+470)}});
const gotTag=()=>new Response(null,{status:302,headers:{Location:base+'/tag/'+tag}});
const ok=(x=metadata())=>Response.json(x);
async function fixture(t,script,{localName=filename,localBytes=body}={}){
  const start=Date.now;
  let now=NOW;
  Date.now=()=>now;
  t.after(()=>{Date.now=start;});
  const root=await fs.realpath(os.tmpdir());
  const id=await fs.realpath(await fs.mkdtemp(path.join(root,'mathpc-wb13-updater-')));
  a.equal(path.dirname(id),root);
  const stage=path.join(id,'stage'),selected=path.join(id,'selected');
  await fs.mkdir(stage);await fs.mkdir(selected);
  const local=path.join(selected,localName);
  await fs.writeFile(local,localBytes);const savedStat=await fs.stat(local);
  const handlers={},requests=[],opens=[],picks=[],plans=[],invoked=[],unexpected=[];
  const event={sender:{send(){}}};
  registerReleaseUpdates({ipcMain:{handle(k,v){handlers[k]=v;}},app:{getVersion:()=>'2.7.0',getPath:key=>{a.equal(key,'temp');return stage;}},
    shell:{openExternal:async u=>{opens.push(u);}},isAppFrame:e=>e===event,
    pickPackage:async(e,q)=>{a.equal(e,event);a.equal(q.name,filename);picks.push(q);return {canceled:false,filePaths:[local]};},
    updater:{installation:async()=>({mode:'portable'}),isSafe:async()=>true,
      prepare:async p=>{
        plans.push(p);
        const relative=path.relative(stage,p.target);
        a.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
        a.notEqual(p.target,local);a.equal(p.hash,hash);
        a.deepEqual(await fs.readFile(p.target),body);
        return async()=>{invoked.push(p);return false;}; // never install or terminate.
      }},
    request:async (u,opts)=>{
      const expected=script[requests.length];
      if(expected?.[0]!==u){
        unexpected.push({u,expected:expected?.[0]});
        throw Error('unexpected fixture request');
      }
      a.equal(opts.credentials,'omit');
      requests.push(u);
      return expected[1]();
    }});
  t.after(async()=>{
    a.deepEqual(unexpected,[]);
    a.equal(requests.length,script.length,'exercised the full requested sequence');
    const after=await fs.stat(local);
    a.equal(after.size,savedStat.size);a.equal(after.mtimeMs,savedStat.mtimeMs);
    a.deepEqual(await fs.readFile(local),localBytes);
    for(const entry of await fs.readdir(stage,{withFileTypes:true})){
      a.ok(entry.isDirectory()&&entry.name.startsWith('MatHPC-Workbench-'));
      await fs.rmdir(path.join(stage,entry.name));
    }
    await fs.rmdir(stage);
    await fs.unlink(local);await fs.rmdir(selected);await fs.rmdir(id);
  });
  return {call:(m,...args)=>handlers['rdt-release-'+m](event,...args),outsider:(m,...args)=>handlers['rdt-release-'+m]({},...args),
    requests,opens,picks,plans,invoked,stage,now:v=>{now=v;}};
}
function offer(result,{p='ready',n='available',total=300,notes=metadata().body}={}){
  a.deepEqual([result.status,result.tag,result.packageStatus,result.notesStatus,result.total,result.notes],['available',tag,p,n,total,notes]);
}
function backoff(x){
  a.deepEqual([x.status,x.stage,x.reason,x.retryAt],['failed','download','limited',NOW+AFTER]);
}
test('HTTP 200 exact version metadata + package + notes; open actions explicitly gated',async t=>{
  const f=await fixture(t,[[api,()=>ok()],[url,()=>new Response(body)]]);
  offer(await f.call('check'));
  a.equal(await f.outsider('open'),false);a.equal(await f.call('open',tag+'-pre'),false);a.equal(await f.call('open',null),false);
  a.equal(await f.call('open'),true);a.equal(await f.call('open',tag),true);
  a.deepEqual(f.opens.map(u=>u.replace(/\/$/,'')),[base,base+'/tag/'+tag]);
  a.equal((await f.call('apply',tag)).status,'blocked');
  a.equal(f.plans.length,1);a.equal(f.invoked.length,1);
});
test('200 explicit empty notes independent from valid asset metadata',async t=>{
  const f=await fixture(t,[[api,()=>ok(metadata({body:'  \n\t '}))]]);
  offer(await f.call('check'),{n:'empty',notes:''});
});
test('200 invalid digest metadata independent from valid notes',async t=>{
  const f=await fixture(t,[[api,()=>ok(metadata({},{digest:'sha256:invalid'}))]]);
  offer(await f.call('check'),{p:'unavailable',total:0});
  a.equal((await f.call('apply-local',tag)).status,'unavailable');
  a.equal(f.picks.length,0);a.equal(f.plans.length,0);
});
test('metadata 429 proof and redirect are tag-only until exact retry deadline',async t=>{
  const f=await fixture(t,[[api,()=>rate()],[page,gotTag],[api,()=>ok()]]);
  const slow=await f.call('check');offer(slow,{p:'unknown',n:'unknown',total:0,notes:''});
  a.equal(slow.source,'github-latest');a.equal(slow.retryAt,NOW+AFTER);
  a.equal((await f.call('apply',tag)).status,'unavailable');
  a.equal((await f.call('apply-local',tag)).status,'unavailable');
  f.now(NOW+AFTER-1);a.deepEqual(await f.call('check'),slow);a.equal(f.requests.length,2);
  f.now(NOW+AFTER);offer(await f.call('check'));a.equal(f.requests.length,3);
  a.equal(f.picks.length,0);a.equal(f.plans.length,0);
});
test('rate-evidenced 403 remains distinct from ordinary forbidden on metadata',async t=>{
  const f=await fixture(t,[[api,()=>rate(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String((NOW+AFTER)/1000)})],[page,()=>rate(429)]]);
  const limited=await f.call('check');a.equal(limited.status,'limited');a.equal(limited.retryAt,NOW+AFTER);
  a.equal(await f.call('open',tag),false);
});
test('ordinary 403 never calls release fallback; uses 60-second defensive debounce, not the 470-second header',async t=>{
  const f=await fixture(t,[[api,ordinary]]);
  const x=await f.call('check');a.equal(x.status,'forbidden');a.equal(x.retryAt,NOW+AFTER);
  a.equal(await f.call('open',tag),false);
});
test('asset 429 caches only network path, metadata unaffected; trusted local digest stays usable',async t=>{
  const f=await fixture(t,[[api,()=>ok()],[url,()=>rate()],[api,()=>ok()],[url,()=>new Response(body)]]);
  offer(await f.call('check'));
  backoff(await f.call('apply',tag));a.deepEqual(await fs.readdir(f.stage),[]);
  f.now(NOW+AFTER-1);
  backoff(await f.call('apply',tag));a.equal(f.requests.length,2);a.equal(f.plans.length,0);
  offer(await f.call('check'));a.equal(f.requests.length,3,'metadata not blocked by asset limits');
  a.equal((await f.call('apply-local',tag)).status,'blocked');a.equal(f.requests.length,3);
  a.equal(f.picks.length,1);a.equal(f.plans.length,1);
  backoff(await f.call('apply',tag));a.equal(f.requests.length,3);
  f.now(NOW+AFTER);
  a.equal((await f.call('apply',tag)).status,'blocked');
  a.equal(f.requests.length,4);a.equal(f.plans.length,2);
});
test('sidecar-dependent local selection does not open while asset network is in cooldown',async t=>{
  const f=await fixture(t,[[api,()=>ok(metaSide())],[sideUrl,()=>rate()],[sideUrl,()=>new Response(side)]]);
  offer(await f.call('check'));
  backoff(await f.call('apply',tag));a.deepEqual(await fs.readdir(f.stage),[]);
  f.now(NOW+AFTER-1);
  backoff(await f.call('apply-local',tag));a.equal(f.picks.length,0);a.equal(f.plans.length,0);
  f.now(NOW+AFTER);
  a.equal((await f.call('apply-local',tag)).status,'blocked');
  a.equal(f.picks.length,1);a.equal(f.plans.length,1);
});
test('ordinary asset 403 not classified as rate limit',async t=>{
  const f=await fixture(t,[[api,()=>ok()],[url,ordinary]]);
  offer(await f.call('check'));
  const x=await f.call('apply',tag);
  a.deepEqual([x.status,x.stage,x.reason],['failed','download','forbidden']);a.equal(x.retryAt,NOW+AFTER);
  a.deepEqual(await fs.readdir(f.stage),[]);a.equal(f.plans.length,0);
});
test('same length wrong SHA-256 is a verification failure and cannot stage',async t=>{
  const wrong=Buffer.from(body);wrong[299]=1;
  const f=await fixture(t,[[api,()=>ok()],[url,()=>new Response(wrong)]]);
  offer(await f.call('check'));
  const x=await f.call('apply',tag);a.deepEqual([x.status,x.stage,x.reason],['failed','verify','checksum']);
  a.deepEqual(await fs.readdir(f.stage),[]);a.equal(f.plans.length,0);
});
test('named checksum sidecar must actually name the approved payload; mismatch never downloads',async t=>{
  const bad=side.replace('2.8.0','2.8.9');
  const f=await fixture(t,[[api,()=>ok(metaSide())],[sideUrl,()=>new Response(bad)]]);
  offer(await f.call('check'));
  const x=await f.call('apply',tag);a.deepEqual([x.status,x.stage,x.reason],['failed','verify','checksum']);
  a.deepEqual(await fs.readdir(f.stage),[]);a.equal(f.plans.length,0);
});
for(const [kind,name,contents,reportedDigest,reason] of [
    ['other release name','MatHPC-Workbench-2.8.9-Windows-x64.zip',body,'sha256:'+hash,'wrong-package'],
    ['incorrect size',filename,body.subarray(0,299),'sha256:'+hash,'wrong-package'],
    ['wrong signature despite matching digest',filename,Buffer.alloc(body.length,2),
        'sha256:'+createHash('sha256').update(Buffer.alloc(body.length,2)).digest('hex'),'checksum'],
    ['digest mismatch at same size and ZIP signature',filename,Buffer.concat([body.subarray(0,299),Buffer.from([1])]),
        'sha256:'+hash,'checksum']
]){
    test('trusted digest manual selection refuses '+kind,async t=>{
      const f=await fixture(t,[[api,()=>ok(metadata({},{digest:reportedDigest}))]],{localName:name,localBytes:contents});
      offer(await f.call('check'));
      const x=await f.call('apply-local',tag);
      a.deepEqual([x.status,x.stage,x.reason],['failed','verify',reason]);
      a.equal(f.picks.length,1);a.equal(f.plans.length,0);a.equal(f.invoked.length,0);
      a.deepEqual(await fs.readdir(f.stage),[]);
      a.doesNotMatch(JSON.stringify(x),/mathpc-wb13-updater-|[A-Za-z]:/);
    });
}
