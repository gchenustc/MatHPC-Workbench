import test from 'node:test';
import assert from 'node:assert/strict';
import {upstreamRecord,releaseLine,releaseNotes,queryReleases} from '../web/structure/potential-upstream.mjs';

const groups={
  nep:['nep89'],matter:['mattersim','ms5'],mace:['macemp','macempa','maceomat','macematpes'],
  csp:['csp6','csp12','csp24'],dpa:['dpa33omat','dpa33csp','dpa32omat','dpa32csp'],
  chg:['chgnet'],tuga:['tuga3d','tuga','tugamp'],orb:['orbmpa','orbomat','orbmol']
};
const ids=Object.values(groups).flat();
const recordText={
  zenodo:JSON.stringify({hits:{hits:[{conceptrecid:'19440423',id:'19536370'},{conceptrecid:'other',id:'19536371'}]}}),
  matter:'MatterSim mattersim-v1.0.0-1m mattersim-v1.0.0-5m unrelated-v9.9.9-9m',
  mace:'<id>tag:github.com,2008:Repository/741903654/mace_mp_0</id><id>tag:github.com,2008:Repository/741903654/mace_omat_0</id>',
  csp:JSON.stringify({id:'Carrotkingdom/OpenCSP-models',sha:'0123456789abcdef0123456789abcdef01234567'}),
  dpa:JSON.stringify([{id:'deepmodelingcommunity/DPA-3.3-1M'},{id:'deepmodelingcommunity/DPA-3.2-5M'},{id:'other/DPA-9-9M'}]),
  chg:'"0.3.0": "../pretrained/0.3.0/chgnet_x"\n"0.4.0": "../pretrained/0.4.0/chgnet_y"',
  tuga:'v1-matpes-all v1-matpes-3d v1-mp v2-mp',
  orb:'/forcefields/orb-v3/orb-v3-conservative-inf-mpa-20250404.ckpt /forcefields/orb-v3-conservative-omol-20250820.ckpt'
};
const textFor=id=>{
  const kind=Object.keys(groups).find(k=>groups[k].includes(id));
  return recordText[kind];
};
function response(body,{status=200,length}={}){
  const bytes=new TextEncoder().encode(body);
  let sent=false,cancelled=false;
  return {status,headers:{get:name=>name==='content-length'&&length!==undefined?String(length):null},
    body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel:async()=>{cancelled=true;}})},
    wasCancelled:()=>cancelled};
}
const fetchFor=(body,options={})=>async(_url,_init)=>response(body,options);

test('every catalog identifier has a fixed upstream and all eight families parse offline fixtures',()=>{
  for(const id of ids)assert.match(upstreamRecord(id),/^https:\/\//,id);
  assert.equal(new Set(ids).size,ids.length);
  for(const [kind,family] of Object.entries(groups)){
    const fixture=kind==='nep'?recordText.zenodo:recordText[kind];
    const result=releaseNotes(family[0],fixture);
    assert.equal(result.ok,true,kind);
    assert.equal(result.kind,kind==='nep'?'zenodo':kind);
    assert.ok(result.entries.length>0,kind);
  }
  assert.deepEqual(releaseNotes('csp6',recordText.csp).entries,[{version:'0123456789abcdef0123456789abcdef01234567',scope:'revision'}]);
});

test('known aliases, false identifiers, and malformed upstream records are rejected safely',()=>{
  for(const id of ['unknown','../nep89','NEP89','nep89?x','dpa32','matter',''])assert.equal(upstreamRecord(id),null,id);
  assert.deepEqual(releaseNotes('unknown','{}'),{ok:false,error:'missing'});
  assert.equal(releaseNotes('nep89','not json').error,'format');
  assert.equal(releaseNotes('csp6',JSON.stringify({id:'attacker/repo',sha:'0123456789abcdef0123456789abcdef01234567'})).error,'format');
  assert.equal(releaseNotes('orbmol','unrelated.ckpt').error,'format');
});

test('DPA release lines keep same-head pairs grouped and do not upgrade across heads or model sizes',()=>{
  assert.deepEqual(releaseLine('dpa32omat'),['dpa32omat','dpa33omat']);
  assert.deepEqual(releaseLine('dpa32csp'),['dpa32csp','dpa33csp']);
  assert.deepEqual(releaseLine('dpa33omat'),['dpa32omat','dpa33omat']);
  assert.deepEqual(releaseLine('dpa33csp'),['dpa32csp','dpa33csp']);
  for(const id of ['dpa32omat','dpa33omat'])assert.ok(!releaseLine(id).includes('dpa32csp'));
  assert.deepEqual(releaseLine('ms5'),['ms5']);
  assert.deepEqual(releaseLine('csp6'),['csp6']);
  const dpa=releaseNotes('dpa33omat',recordText.dpa);
  assert.equal(dpa.entries.find(x=>x.version==='DPA-3.3-1M').scope,'listed');
  assert.equal(dpa.entries.find(x=>x.version==='DPA-3.2-5M').scope,'catalog');
  const other=releaseNotes('mattersim',recordText.matter);
  assert.equal(other.entries.find(x=>x.version==='mattersim-v1.0.0-5m').scope,'catalog');
});

test('query is opt-in, uses only the fixed URL, and passes restrictive fetch options',async()=>{
  let calls=0,got;
  const fetcher=async(url,init)=>{calls++;got={url,init};return response(recordText.matter);};
  assert.equal(calls,0,'manual loading alone must not trigger a query');
  const signal=new AbortController().signal;
  const result=await queryReleases('mattersim',fetcher,signal);
  assert.equal(result.ok,true);assert.equal(calls,1);
  assert.equal(got.url,upstreamRecord('mattersim'));
  assert.deepEqual({...got.init,signal:undefined},{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',headers:{Accept:'application/json, application/atom+xml, text/plain, */*'},signal:undefined});
  assert.equal(got.init.signal,signal);
  assert.equal((await queryReleases('../evil',async()=>{throw Error('must not call');})).error,'missing');
});

test('oversize headers and streamed bodies are rejected before parsing; reader is cancelled',async()=>{
  const header=await queryReleases('nep89',fetchFor(recordText.nep,{length:512*1024+1}));
  assert.deepEqual(header,{ok:false,error:'limit'});
  const huge=new Uint8Array(512*1024+1);
  let cancelled=false;
  const streamed=await queryReleases('nep89',async()=>({status:200,headers:{get:()=>null},body:{getReader:()=>({read:async()=>({done:false,value:huge}),cancel:async()=>{cancelled=true;}})}}));
  assert.deepEqual(streamed,{ok:false,error:'limit'});assert.equal(cancelled,true);
});

test('offline failures and cancellation never become a version result',async()=>{
  assert.deepEqual(await queryReleases('nep89',async()=>{throw Error('offline');}),{ok:false,error:'network'});
  const controller=new AbortController();
  const cancelled=await queryReleases('nep89',async()=>{controller.abort();return response(recordText.zenodo);},controller.signal);
  assert.deepEqual(cancelled,{ok:false,error:'cancelled'});
});

test('HTTP status and invalid UTF-8 are contained as network/format errors',async()=>{
  const status=await queryReleases('nep89',async()=>({status:503,body:{getReader(){throw Error('not read');}}}));
  assert.deepEqual(status,{ok:false,error:'network'});
  const bad=await queryReleases('nep89',async()=>({status:200,headers:{get:()=>null},body:{getReader:()=>({read:async()=>({done:false,value:new Uint8Array([0xff])}),cancel:async()=>{}})}}));
  assert.deepEqual(bad,{ok:false,error:'network'});
});
