import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auditHandoffZip} from '../web/structure/handoff-audit.mjs';

// Entirely in memory. Deliberately do not import the product ZIP writer,
// checksum helpers, example manifests, or either handoff export module.
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const size=data=>Buffer.byteLength(data);
function crc32(bytes) {
    let r=-1;
    for (const byte of bytes) {
        r^=byte;
        for (let j=0;j<8;j++) r=(r>>>1) ^ (r&1 ? 0xedb88320 : 0);
    }
    return (~r)>>>0;
}
function stored(entries,edit) {
    const locals=[],directory=[];
    let offset=0;
    for (const [name,value] of entries) {
        const path=Buffer.from(name), bytes=Buffer.from(value);
        const shared=Buffer.alloc(26);
        shared.writeUInt16LE(20);
        shared.writeUInt16LE(0x800,2);
        shared.writeUInt16LE(33,8);
        shared.writeUInt32LE(crc32(bytes),10);
        shared.writeUInt32LE(bytes.length,14);
        shared.writeUInt32LE(bytes.length,18);
        shared.writeUInt16LE(path.length,22);
        const local=Buffer.concat([Buffer.from('504b0304','hex'),shared,path,bytes]);
        const record=Buffer.concat([Buffer.from('504b01021400','hex'),shared,Buffer.alloc(14),path]);
        record.writeUInt32LE(offset,42);
        edit?.(name,local,record);
        locals.push(local);directory.push(record);
        offset+=local.length;
    }
    const central=Buffer.concat(directory),end=Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    for(const index of [8,10]) end.writeUInt16LE(entries.length,index);
    end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);
    return new Blob([...locals,central,end],{type:'application/zip'});
}
const description=(name,bytes)=>({name,bytes:size(bytes),sha256:sha(bytes)});
function research(){
    const report='Synthetic Ω · 自建数据\r\n',table='run\tstep\tenergy\n1\t2\t-3.14\n';
    const files=[description('report.txt',report),description('results.tsv',table)];
    const manifest=JSON.stringify({schema:'mathpc.handoff.v1',tables:[{run:1,step:2}],files})+'\n';
    const sums=[...files,description('manifest.json',manifest)].map(x=>x.sha256+'  '+x.name+'\n').join('');
    return [['report.txt',report],['results.tsv',table],['manifest.json',manifest],['SHA256SUMS',sums]];
}
function artifact(){
    const body='offline fixture\r\n1\r\n3 0 0\r\n0 3 0\r\n0 0 3\r\nSi\r\n1\r\nDirect\r\n0 0 0\r\n';
    const targetPath='静态_02/POSCAR',source={name:'CONTCAR',size:size(body),sha256:sha(body)};
    const reference={...source,name:'POSCAR'};
    const manifest={schema:'mathpc-vasp-handoff/1',mapping:'relax-static',source,reference,targetPath,
        size:source.size,sha256:source.sha256,atoms:1,order:'Si:1',archiveName:'VASP-relax-static-'+source.sha256.slice(0,12)+'.zip'};
    return [[targetPath,body],['handoff.json',JSON.stringify(manifest)]];
}
const inspect=(entries,edit)=>auditHandoffZip(stored(entries,edit));
const blocked=async (entries,edit)=>assert.rejects(inspect(entries,edit),e=>!!e?.code);

test('independent ZIP32, byte lengths and published CRC/SHA check vectors agree',async()=>{
    assert.equal(crc32(Buffer.from('123456789')),0xcbf43926);
    assert.equal(sha('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const [make,kind] of [[research,'research'],[artifact,'artifact']]) {
        const input=stored(make()),before=sha(Buffer.from(await input.arrayBuffer()));
        const result=await auditHandoffZip(input);
        assert.equal(result.kind,kind);
        assert.equal(result.status,'verified');
        assert.ok(result.counts.verified>0);
        for (const key of ['changed','unverified','missing','extra']) assert.equal(result.counts[key],0);
        assert.equal(sha(Buffer.from(await input.arrayBuffer())),before);
        assert.doesNotMatch(JSON.stringify(result),/offline fixture|自建数据/);
    }
});

test('same-length payload edit with freshly computed CRC cannot pass the independent SHA record',async()=>{
    for (const make of [research,artifact]) {
        const rows=make();
        rows[0][1]=rows[0][1].replace(/^./,'X');
        const result=await inspect(rows);
        assert.equal(result.status,'issues');
        assert.ok(result.counts.changed>=1);
    }
});

test('research SHA256SUMS must cover the actual manifest bytes and agree with the per-file checks',async()=>{
    const entries=research();
    entries[2][1]+=' ';
    assert.equal((await inspect(entries)).status,'issues');
    const clean=research();
    clean[3][1]='0'.repeat(64)+clean[3][1].slice(64);
    assert.equal((await inspect(clean)).status,'issues');
});

test('unsafe or ambiguous path names rejected before a report is offered',async()=>{
    for(const bad of ['../outside.txt','x/../outside.txt','x\\other.txt','/root.txt','D:/fixture.txt',
        'x//file.txt','./report.txt','nul.txt','report.txt','report.txt\0.dat']) {
        await blocked([...research(),[bad,'fixture']]);
    }
});

test('directory aliases, conflicting local names and unsupported layouts fail closed',async()=>{
    await blocked(research(),(name,local)=>{if(name==='report.txt')local[30]=88;});
    await blocked(research(),(name,local,central)=>{if(name==='results.tsv')central.writeUInt32LE(0,42);});
    await blocked(research(),(name,local,central)=>{central.writeUInt16LE(0x0314,4);central.writeUInt32LE(0xa1ff0000,38);});
    await blocked(research(),(name,local,central)=>{local.writeUInt16LE(8,8);central.writeUInt16LE(8,10);});
    await blocked(research(),(name,local,central)=>{local.writeUInt16LE(0x801,6);central.writeUInt16LE(0x801,8);});
    const zip=stored(research());
    await assert.rejects(auditHandoffZip(zip.slice(0,-1)),e=>!!e?.code);
});

test('resource limits checked with small inputs; oversized blob must not be read',async()=>{
    let read=false;
    class Large extends Blob {
        get size(){return 64*1024*1024+1;}
        async arrayBuffer(){read=true;return super.arrayBuffer();}
        slice(...args){read=true;return super.slice(...args);}
    }
    await assert.rejects(auditHandoffZip(new Large([stored(research())])),e=>!!e?.code);
    assert.equal(read,false);
    await blocked([...research(),...Array.from({length:125},(_,i)=>['extra'+i+'.txt',''])]);
    await blocked([...research(),['汉'.repeat(81),'']]);
    const entries=research();entries[2][1]+=' '.repeat(1024*1024);await blocked(entries);
    const other=research();other[3][1]+=' '.repeat(16384);await blocked(other);
});

test('never upgrade legacy metadata to a verified handoff, distinguish missing contemporary evidence',async()=>{
    const old=research().slice(0,3);
    old[2][1]=JSON.stringify({schema:'mathpc.handoff.v1',tables:[]});
    const unverified=await inspect(old);
    assert.equal(unverified.status,'unverified');
    assert.equal(unverified.counts.verified,0);
    assert.ok(unverified.counts.unverified>=1);
    const missing=await inspect(research().slice(0,3));
    assert.equal(missing.status,'issues');
    assert.ok(missing.counts.missing>0);
    const mismatch=await inspect([...research().slice(1),['extra.txt','out of scope']]);
    assert.equal(mismatch.status,'issues');
    assert.equal(mismatch.counts.extra,1);
    assert.ok(mismatch.counts.missing>0);
});

test('CRC corruption of payload vs control files is distinguished from recomputed CRC',async()=>{
    const altered=name=>(path,local)=>{if(path===name)local[local.length-1]^=1;};
    const result=await inspect(research(),altered('report.txt'));
    assert.equal(result.status,'issues');
    assert.equal(result.counts.changed,1);
    await blocked(research(),altered('manifest.json'));
    await blocked(research(),altered('SHA256SUMS'));
});

test('no recognized handoff, two manifests, unknown schema or duplicate JSON keys cannot be verified',async()=>{
    await blocked([['figure.json','{}']]);
    await blocked([...research(),...artifact()]);
    await blocked([['manifest.json',JSON.stringify({schema:'mathpc.handoff.future'})]]);
    const rows=artifact();
    rows[1][1]=rows[1][1].replace(/^\{/,'{"s\\u0069ze":0,');
    await blocked(rows);
});
