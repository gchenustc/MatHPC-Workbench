import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchLocalReopen,compareLocalInput} from '../web/structure/local-reopen.mjs';

const frame={server:'local:case',path:'/POSCAR',size:70,hash:'a'.repeat(64)};
function flow() {
    const shown=[],routed=[],retries=[],pending=[];
    let active=true;
    const view=watchLocalReopen({
        active:()=>active,retry:focus=>retries.push(focus),show:s=>shown.push(s),
        reveal:focus=>routed.push(focus),check:()=>new Promise(resolve=>pending.push(resolve))
    });
    return {shown,routed,retries,pending,view,close(){active=false;}};
}
test('failed loads retry once; overlapping intents while opening use the latest',async()=>{
    const {view,retries,pending}=flow();
    view.request('first');view.request('second');
    assert.ok(view.pending());assert.deepEqual(retries,[]);
    await view.settle('failed');
    await view.request('retired');
    assert.deepEqual(retries,['second']);assert.equal(pending.length,0);
    const manual=flow();await manual.view.settle('failed');await manual.view.request();
    assert.deepEqual(manual.retries,[undefined]);
});
test('mounted local copies: last intent wins even if an old digest succeeds',async()=>{
    const {view,shown,routed,retries,pending}=flow();
    await view.settle('mounted');
    const done=view.request('old');
    view.request('obsolete');view.request('last');
    assert.equal(pending.length,1);
    pending.shift()('same');await Promise.resolve();
    assert.deepEqual(routed,[]);assert.equal(pending.length,1);
    pending.shift()('changed');await done;
    assert.deepEqual(shown,['checking','checking','changed']);
    assert.deepEqual(routed,[]);assert.deepEqual(retries,[]);
    const restored=view.request('latest');pending.shift()('same');await restored;
    assert.deepEqual(routed,['latest']);assert.equal(shown.at(-1),'same');
});
test('closing a detached view while checking discards both old and pending work',async()=>{
    const {view,close,shown,pending,routed}=flow();
    view.request('during load');const done=view.settle('mounted');
    view.request('late');close();pending.shift()('same');await done;
    assert.deepEqual(shown,['checking']);assert.deepEqual(routed,[]);assert.equal(pending.length,0);
});
test('normal streams keep their existing live controls and skip byte reads',async()=>{
    const {view,routed,pending}=flow();
    view.request('first');await view.settle('stream');await view.request('again');
    assert.deepEqual(routed,['first','again']);assert.deepEqual(pending,[]);
});
test('only same-file complete bytes allow reuse; all owned stat handles are released',async()=>{
    for(const mode of ['same','contents','length','read error','missing hash']){
        const seen=[];
        const rpc=async(action,args)=>{
            seen.push(action);
            if(action==='structureClose'){
                assert.deepEqual(args,{source:'local-source:fresh'});return;
            }
            assert.equal(args.server,frame.server);assert.equal(args.path,frame.path);
            if(action==='structureStat')return {size:mode==='length'?65:70,source:'local-source:fresh',mtime:1};
            assert.equal(action,'structureDigest');assert.equal(args.length,frame.size);
            if(mode==='read error')throw Error('source changed');
            return {hash:mode==='contents'?'b'.repeat(64):mode==='same'?frame.hash:null};
        };
        const result=await compareLocalInput(frame,rpc);
        assert.equal(result,mode==='same'?'same':['read error','missing hash'].includes(mode)?'unknown':'changed');
        assert.deepEqual(seen,mode==='length'?['structureStat','structureClose']:
            ['structureStat','structureDigest','structureClose']);
    }
});
test('foreign and unmeasured inputs are never read by the local recheck',async()=>{
    let calls=0;
    for(const patch of [{server:'remote'},{size:0},{size:64*1024*1024+1},{hash:undefined}]){
        assert.equal(await compareLocalInput({...frame,...patch},()=>{calls++;}),'unknown');
    }
    assert.equal(calls,0);
});
