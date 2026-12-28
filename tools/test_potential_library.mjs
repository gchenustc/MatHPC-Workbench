import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fetchPotential,modelReason} from '../web/structure/potential-library.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {readModelFile,readPackedFile,verifiedBytes,saveModel} from '../web/structure/potential-files.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {modelScope} from '../web/structure/potential-model-match.mjs';

test('scope states explain known requirements separately from installation and missing inputs',()=>{
  const bulk={cell:[[8,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],atoms:[{element:'Si'}]};
  const open={atoms:[{element:'O'},{element:'H'}]},npt={task:'md',ensemble:'npt'};
  const empty=modelScope('nep89',[],npt);
  assert.deepEqual([empty.elementFit,empty.sizeFit,empty.taskFit,empty.boundary],[null,null,null,'bulk']);
  const varying=modelScope('nep89',[bulk,open],npt);
  assert.deepEqual([varying.elementFit,varying.count,varying.largestIndex,varying.taskFit,varying.badFrame],[true,2,2,false,2]);
  assert.equal(modelScope('nep89',[open],{task:'protocol',stages:[{ensemble:'npt'}]}).taskFit,false);
  assert.equal(modelScope('nep89',[bulk],{task:'anneal',ensemble:'npt'}).taskFit,true);
  assert.equal(modelScope('nep89',[open],{task:'anneal',ensemble:'npt'}).taskFit,false);
  assert.equal(modelScope('orbmol',[],npt).taskFit,false);
  const bad=modelScope('chgnet',[{...bulk,atoms:Array(256).fill({element:'Si'})}],{task:'interstitial',element:'Rn'},Error('atom limit'));
  assert.deepEqual([bad.missing,bad.elementFit,bad.count,bad.sizeFit,bad.taskFit],[['Rn'],false,257,false,null]);
  assert.equal(modelScope('nep89',[{...bulk,lammps:true}],{task:'single'}).taskFit,null);
});

const source=sourceFor('nep89');
function streamRequest(chunks,{startError,readError,delayStart}={}){
  const calls=[];let index=0;
  const request=async payload=>{
    calls.push(payload);
    if(payload.action==='start'){
      if(delayStart)await delayStart;
      return startError?{error:startError}:{ok:true,token:'token-test',bytes:source.bytes};
    }
    if(payload.action==='cancel')return {error:'cancelled'};
    if(readError)return {error:readError};
    const next=chunks[index++];return next??{ok:true,done:true};
  };
  return {request,calls};
}
const wait=()=>new Promise(resolve=>setImmediate(resolve));

test('fetch request ordering and progress use start token then sequential bounded reads',async()=>{
  const a=new Uint8Array(3),b=new Uint8Array(source.bytes-3),progress=[];
  const {request,calls}=streamRequest([{ok:true,chunk:a,done:false},{ok:true,chunk:b,done:false},{ok:true,done:true}],{});
  const blob=await fetchPotential('nep89',request,{onProgress:v=>progress.push(v)});
  assert.equal(blob.size,source.bytes);
  assert.deepEqual(calls.map(x=>x.action),['start','read','read','read']);
  assert.ok(calls.slice(1).every(x=>x.token==='token-test'));
  assert.deepEqual(progress,[3/source.bytes,1]);
});

test('fetch maps host errors and rejects truncated, empty, excess, and out-of-order chunks',async()=>{
  for(const [code,fragment] of [['busy','已有下载'],['missing','已不在下载源'],['invalid','版本不符'],['network','未响应']]){
    const {request}=streamRequest([],{startError:code});
    await assert.rejects(fetchPotential('nep89',request),e=>e.message.includes(fragment));
  }
  const cases=[
    {chunks:[{ok:true,done:true}]},
    {chunks:[{ok:true,chunk:new Uint8Array(),done:false}]},
    {chunks:[{ok:true,chunk:new Uint8Array(source.bytes+1),done:false}]},
    {chunks:[{ok:true,chunk:new Uint8Array(source.bytes-1),done:false},{ok:true,done:true}]}
  ];
  for(const c of cases){const {request}=streamRequest(c.chunks);await assert.rejects(fetchPotential('nep89',request));}
  const {request}=streamRequest([],{readError:'network'});
  await assert.rejects(fetchPotential('nep89',request));
});

test('abort before and during transfer releases the request token',async()=>{
  const already=new AbortController();already.abort();let called=false;
  await assert.rejects(fetchPotential('nep89',async()=>{called=true;},{signal:already.signal}),{name:'AbortError'});
  assert.equal(called,false);
  const controller=new AbortController(),chunk=new Uint8Array(1);
  const {request,calls}=streamRequest([{ok:true,chunk,done:false}],{});
  await assert.rejects(fetchPotential('nep89',request,{signal:controller.signal,onProgress:()=>controller.abort()}),{name:'AbortError'});
  await wait();assert.ok(calls.some(x=>x.action==='cancel'&&x.token==='token-test'));
});

test('modelReason reports local compatibility without contacting a source',()=>{
  const frame=checkFrame('nep89');
  assert.equal(modelReason('nep89',frame),null);
  assert.equal(modelReason('nep89',null),null);
  assert.match(modelReason('not-a-model',frame).message,/本机计算内核/);
  const unsupported=structuredClone(frame);unsupported.atoms[0].element='Xx';
  assert.match(modelReason('nep89',unsupported).message,/不支持/);
});

test('potential file bytes verify against pinned fixture hash; wrong bytes and receipts reject',async()=>{
  const path=new URL(`../tools/fixtures/potentials/${source.filename}`,import.meta.url),local=new Uint8Array(await readFile(path));
  assert.equal(local.length,source.bytes);
  const verified=await verifiedBytes('nep89',local);
  assert.deepEqual(new Uint8Array(verified),local);
  assert.deepEqual(await readModelFile('nep89'),verified);
  const packed=await readPackedFile('nep89');assert.ok(packed.elements.includes('Si'));assert.ok(packed.packed.length>0);
  await assert.rejects(verifiedBytes('nep89',new Uint8Array([1])),e=>e.code==='invalid');
  const bad=new Uint8Array(source.bytes);
  await assert.rejects(verifiedBytes('nep89',bad),e=>e.code==='invalid');
  await assert.rejects(saveModel('nep89',new Blob([local]),{id:'nep89',sha256:'0'.repeat(64),bytes:source.bytes}),
    e=>e.code==='selftest');
});

test('shared archives count only once and reuse only exact bytes across heads',async()=>{
  const {installedBytes,localSibling}=await import('../web/structure/potential-files.mjs');
  const ids=new Set(['dpa33omat','dpa33csp','csp6','csp12','csp24','macemp']);
  assert.equal(installedBytes(ids),41612295+196625282+32581838);
  assert.equal(localSibling(ids,'dpa33csp'),'dpa33omat');
  assert.equal(localSibling(ids,'csp12'),'csp6');
  assert.equal(localSibling(ids,'macempa'),undefined);
  assert.equal(localSibling(ids,'dpa32omat'),undefined);
  const {request,calls}=streamRequest([],{startError:'network'});
  await assert.rejects(fetchPotential('dpa33csp',request,{alternate:true}));
  assert.deepEqual(calls,[{id:'dpa33csp',action:'start-alt'}]);
});
