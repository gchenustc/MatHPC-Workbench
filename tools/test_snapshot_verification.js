import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readLammpsLog} from '../web/structure/lammps-source.mjs';
import {collectAnchorHashes,compareSnapshot} from '../web/structure/range-index-cache.mjs';

test('LAMMPS refresh catches a changed old row even when the file also grows',async()=>{
    const rows=['Step Temp PotEng',...Array.from({length:5000},(_,i)=>i+' 300.00 -10.0')];
    let bytes=Buffer.from(rows.join('\n')+'\n');
    const rpc=async (action,p)=>action==='structureStat'?{size:bytes.length,source:'test',mtime:1}:
        action==='structureChunk'?{base64:bytes.subarray(p.offset,p.offset+p.length).toString('base64')}:{};
    const opts={rpc,path:'/demo/log.lammps',server:'demo',signal:new AbortController().signal};
    const first=await readLammpsLog(opts);
    assert.equal((await readLammpsLog({...opts,previous:first})).mode,'cached');
    rows[351]='350 900.00 -10.0';
    rows.push('5000 300.00 -10.0');
    bytes=Buffer.from(rows.join('\n')+'\n');
    const next=await readLammpsLog({...opts,previous:first});
    assert.equal(next.mode,'replace');
    assert.equal(next.text,bytes.toString());
    rows[351]='350 100.00 -10.0';
    bytes=Buffer.from(rows.join('\n')+'\n');
    const sameSize=await readLammpsLog({...opts,previous:next});
    assert.equal(sameSize.mode,'replace');
    assert.equal(sameSize.text,bytes.toString());
});

test('large index verification covers the entire old prefix with or without remote SHA-256',async()=>{
    for (const remote of [true,false]) {
        const size=3*1024*1024+10,bytes=Buffer.alloc(size+100,65);
        let reads=0;
        const read=async(offset,n)=>{reads++;assert.ok(n<=1024*1024);return bytes.subarray(offset,offset+n);};
        read.prefixDigest=async n=>remote ? createHash('sha256').update(bytes.subarray(0,n)).digest() : new ArrayBuffer(0);
        const prev={size,mtime:5,anchors:await collectAnchorHashes(read,size)};
        const now={size:bytes.length,mtime:6};
        assert.equal(await compareSnapshot(prev,now,read),'append');
        assert.equal(await compareSnapshot({...prev,anchors:[{...prev.anchors[0],length:2048}]},now,read),'replace');
        bytes[392675]++;
        assert.equal(await compareSnapshot(prev,now,read),'replace');
        assert.equal(reads,remote ? 0 : 16);
    }
});
