import test from 'node:test';
import assert from 'node:assert/strict';
import {readCheckText,checkTextLimit} from '../web/structure/analysis-check-source.mjs';

const active={server:'simulated',path:'/mock/样本/OUTCAR'};
function source(bytes=new Uint8Array(),opts={}){
    const calls=[],controller=new AbortController();
    const rpc=async (action,p,signal)=>{
        calls.push([action,p]);
        if(action==='structureClose'){
            assert.equal(signal,undefined);
            if(opts.closeThrows)throw Error('expired');
            return {};
        }
        assert.equal(p.server,active.server);
        assert.equal(p.path,active.path);
        assert.equal(signal,controller.signal);
        if(action==='structureStat')return {source:'bounded',size:opts.size??bytes.length,mtime:7};
        assert.equal(action,'structureChunk');
        assert.equal(p.source,'bounded');
        assert.equal(p.mtime,7);
        assert.ok(p.length<=1024*1024);
        assert.equal(p.allowGrowth,undefined);
        if(opts.interrupt)controller.abort();
        if(opts.error)throw Error(opts.error);
        const part=bytes.slice(p.offset,p.offset+p.length);
        return opts.asBase64?{base64:Buffer.from(part).toString('base64')}:{bytes:part};
    };
    return {calls,controller,read:()=>readCheckText({...active,rpc,signal:controller.signal,english:opts.english})};
}
test('one selected path, UTF-8 across two ranges and no adjacent file probe',async()=>{
    const text='x'.repeat(1024*1024-1)+'晶胞\r\nSCF done\r\n';
    for(const asBase64 of [false,true]){
        const item=source(new TextEncoder().encode(text),{asBase64});
        assert.equal(await item.read(),text);
        assert.deepEqual(item.calls.map(([action])=>action),['structureStat','structureChunk','structureChunk','structureClose']);
        assert.deepEqual(item.calls.at(-1)[1],{source:'bounded'});
    }
});
test('empty, invalid and over-budget records are refused before any content is read',async()=>{
    for(const size of [0,-1,NaN,checkTextLimit+1]){
        const item=source(undefined,{size,english:true});
        await assert.rejects(item.read(),/24 MiB|empty/);
        assert.deepEqual(item.calls.map(c=>c[0]),['structureStat','structureClose']);
    }
});
test('binary, damaged or truncated content cannot be accepted as a complete run',async()=>{
    for(const [b,opts,pattern] of [
        [[0x41,0],{},/二进制/],[[0xe4,0xb8],{},/UTF-8/],[[0x41],{size:2},/不完整/],[[0x41],{error:'changed',closeThrows:true},/changed/]
    ]){
        const item=source(Uint8Array.from(b),opts);
        await assert.rejects(item.read(),pattern);
        assert.equal(item.calls.at(-1)[0],'structureClose');
    }
});
test('leaving a check prevents stale results, even while a read is in progress',async()=>{
    const early=source();
    early.controller.abort();
    await assert.rejects(early.read(),{name:'AbortError'});
    assert.equal(early.calls.length,0);
    const late=source(new Uint8Array([65]),{interrupt:true});
    await assert.rejects(late.read(),{name:'AbortError'});
    assert.equal(late.calls.at(-1)[0],'structureClose');
});
