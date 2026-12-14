'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const work=Promise.all(['handoff-audit','artifact-handoff','research-handoff','batch'].map(name=>import('../web/structure/'+name+'.mjs')));
const geometry='SYNTHETIC_ONLY\n1\n4 0 0\n0 4 0\n0 0 4\nSi\n1\nDirect\n.25 .25 .25\n';
const code=value=>e=>e.code===value;
async function research(){
    const [,,{handoffPreview}]=await work;
    return handoffPreview({runs:[{name:'OUTCAR',engine:'VASP',segment:1,step:4,
        metrics:{energy:{quantity:'TOTEN',unit:'eV',value:-7.2}}}]},{tables:true}).files();
}
test('actual artifact writer round-trips both routes; excluded reference and title are never displayed',async()=>{
    const [{auditHandoffZip},{previewArtifactHandoff,exportArtifactHandoff}]=await work;
    for(const [mapping,source,target,suffix] of [['relax-static','CONTCAR','POSCAR',''],['scf-dos','CHGCAR','CHGCAR','\n2 1 1\n-3 7\n']]){
        const preview=await previewArtifactHandoff({mapping,folder:'测试_02',
            source:new File([geometry+suffix],source),reference:new File([geometry],'POSCAR')});
        let zip;
        await exportArtifactHandoff(preview,{confirmed:true,saveZip:async(name,data)=>{zip=new File([data],name);}});
        const result=await auditHandoffZip(zip);
        assert.equal(result.kind,'artifact');assert.equal(result.status,'verified');
        assert.equal(result.entries.length,1);
        const [row]=result.entries;
        assert.equal(row.name,'测试_02/'+target);
        assert.equal(row.bytes,preview.size);assert.equal(row.sha256,preview.source.sha256);
        assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC_ONLY|Direct|reference|CONTCAR/);
    }
});
test('actual research writer: validate report and results, distinguish missing, modified and unexpected entries',async()=>{
    const [{auditHandoffZip},,,{batchArchive}]=await work;
    const files=await research();
    const audit=entries=>auditHandoffZip(batchArchive(entries));
    const good=await audit(files);
    assert.equal(good.status,'verified');assert.equal(good.counts.verified,2);
    const modified=await audit([{...files[0],text:files[0].text.replace('MatHPC','MatHPX')},...files.slice(2),
        {name:'unknown.js',text:'UNTRUSTED CONTENT'}]);
    assert.equal(modified.status,'issues');
    assert.deepEqual(modified.entries.map(e=>[e.name,e.status,e.reason]),[
        ['report.txt','changed','sha256'],['results.tsv','missing','absent'],['unknown.js','extra','unexpected']]);
    assert.doesNotMatch(JSON.stringify(modified),/UNTRUSTED CONTENT/);
    const edited=await audit(files.map((e,i)=>i?e:{...e,text:e.text+'!'}));
    assert.equal(edited.entries[0].reason,'size');
    assert.equal((await audit(files.slice(0,-1))).counts.missing,1);
    const conflicting=await audit(files.map(e=>e.name==='SHA256SUMS'?{...e,text:e.text.replace(/^[0-9a-f]{64}/,'0'.repeat(64))}:e));
    const changed=conflicting.entries.find(e=>e.status==='changed');
    assert.equal(changed.sha256,changed.expectedHash);
    assert.equal(changed.sumsHash,'0'.repeat(64));
});
test('legacy artifact or research manifests with no digest never turn green via size and CRC alone',async()=>{
    const [{auditHandoffZip},,,{batchArchive}]=await work;
    const entries=(manifest,body,index='manifest.json')=>batchArchive([body,{name:index,text:JSON.stringify(manifest)}]);
    const research={schema:'mathpc.handoff.v1',files:['report.txt']};
    const artifact={schema:'mathpc-vasp-handoff/1',mapping:'relax-static',targetPath:'static/POSCAR',size:1};
    for(const zip of [entries(research,{name:'report.txt',text:'x'}),
        entries(artifact,{name:'static/POSCAR',text:'x'},'handoff.json')]){
        const result=await auditHandoffZip(zip);
        assert.equal(result.status,'unverified');assert.equal(result.entries[0].reason,'legacy');
    }
});
test('reject inconsistent archive fields, conflicting names and untrusted declarations before use',async()=>{
    const [{auditHandoffZip},,,{batchArchive}]=await work;
    const files=await research(),audit=entries=>auditHandoffZip(batchArchive(entries));
    const malformed=manifest=>files.map(file=>file.name==='manifest.json'?{...file,text:manifest}:file);
    const m=JSON.parse(files[2].text);
    for(const fields of [[{name:'../outside'}],[m.files[0],m.files[0]],[{...m.files[0],sha256:'short'}],
        [{...m.files[0],bytes:-1}]])
        await assert.rejects(audit(malformed(JSON.stringify({...m,files:fields}))));
    await assert.rejects(audit(malformed('['.repeat(100)+'0'+']'.repeat(100))),code('limit'));
    for(const name of ['REPORT.TXT','report.txt/other','a./b','nul.dat','A:b','\ufeffsafe.txt','a\u202Etxt'])
        await assert.rejects(audit([...files,{name,text:''}]));
    const bytes=Buffer.from(await batchArchive(files).arrayBuffer());
    const central=bytes.readUInt32LE(bytes.length-6);
    for(const mutate of [
        b=>b.writeUInt16LE(8,8),
        b=>{b.writeUInt32LE(0xffffffff,22);b.writeUInt32LE(0xffffffff,central+24);},
        b=>b.writeUInt16LE(1,central+34),
        b=>b.writeUInt32LE(1,central+42),
        b=>b.writeUInt16LE(1,central+30),
        b=>b.writeUInt16LE(1,b.length-2)
    ]){
        const copy=Buffer.from(bytes);mutate(copy);
        await assert.rejects(auditHandoffZip(new Blob([copy])));
    }
});
test('selection drift, aborted inspections and interrupted reads do not produce a report',async()=>{
    const [{auditHandoffZip},,,{batchArchive}]=await work;
    const data=batchArchive(await research());
    await assert.rejects(auditHandoffZip(data,{signal:AbortSignal.abort()}),{name:'AbortError'});
    const abort=new AbortController();
    await assert.rejects(auditHandoffZip({size:data.size,arrayBuffer:()=>{abort.abort();return data.arrayBuffer();}},
        {signal:abort.signal}),{name:'AbortError'});
    await assert.rejects(auditHandoffZip({size:data.size,arrayBuffer:()=>data.slice(1).arrayBuffer()}),code('read'));
    await assert.rejects(auditHandoffZip({size:data.size,arrayBuffer:async()=>{throw Error('chosen file unavailable');}}),code('read'));
});
