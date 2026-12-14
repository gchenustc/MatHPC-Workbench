'use strict';
// Node 22+, local synthetic files only. No native bridge, login, filesystem writes or jobs.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const api=import('../web/structure/artifact-handoff.mjs');
const hash=data=>createHash('sha256').update(data).digest('hex');
const pos='synthetic title\n1\n4 0 0\n0 4 0\n0 0 4\nSi O\n1 2\nDirect\n0 0 0\n.5 .5 0\n.5 0 .5\n';
const relaxed=pos.replace('4 0 0','4.1 0 0').replace('.5 .5 0','.51 .49 0').replaceAll('\n','\r\n');
const grid='\n2 1 2\n1D+0 2e0 3.0 -4.3\n';
const aux=[1,2,3].map(i=>'augmentation occupancies '+i+' 2\n1.0 2.0\n').join('');
const charge=pos+grid+aux+grid+aux;
const file=(name,text)=>new File([text],name);
const parameters=(mapping='relax-static')=>({
    mapping,reference:file('POSCAR',pos),
    source:mapping==='scf-dos'?file('CHGCAR',charge):file('CONTCAR',relaxed)
});
const named=handoff=>e=>e.handoff===handoff;
async function unzip(blob){
    const buf=Buffer.from(await blob.arrayBuffer()),files=new Map();
    let at=0;
    while(buf.readUInt32LE(at)===0x04034b50){
        assert.equal(buf.readUInt16LE(at+8),0);
        const width=buf.readUInt16LE(at+26),size=buf.readUInt32LE(at+18);
        const name=buf.toString('utf8',at+30,at+30+width);
        const start=at+30+width+buf.readUInt16LE(at+28);
        assert.ok(!files.has(name));
        files.set(name,buf.subarray(start,start+size));at=start+size;
    }
    assert.equal(buf.readUInt32LE(at),0x02014b50);
    assert.equal(buf.readUInt16LE(buf.length-12),files.size);
    return files;
}
for(const [mapping,target,text] of [['relax-static','static/POSCAR',relaxed],['scf-dos','dos/CHGCAR',charge]]){
    test(mapping+' preserves all source bytes, records checksums and excludes the reference file',async()=>{
        const {previewArtifactHandoff:preview,exportArtifactHandoff:save}=await api;
        const args=parameters(mapping);
        const p=await preview(args);
        assert.equal(p.order,'Si × 1 · O × 2');
        assert.equal(p.targetPath,target);assert.equal(p.size,Buffer.byteLength(text));
        assert.equal(p.sha256,hash(text));assert.equal(p.reference.sha256,hash(pos));
        if(mapping==='scf-dos'){assert.equal(p.grid,'2 × 1 × 2');assert.equal(p.blocks,2);}
        let exported;
        const write=async(name,blob)=>{assert.match(name,/^VASP-[a-z-]+-[0-9a-f]{12}\.zip$/);exported=await unzip(blob);return {path:name};};
        await assert.rejects(save(p,{confirmed:false,saveZip:write}),named('confirm'));
        await assert.rejects(save({...p,targetPath:'../POSCAR'},{confirmed:true,saveZip:write}),named('confirm'));
        assert.equal(exported,undefined);
        assert.throws(()=>{p.source.sha256='fake';});
        await save(p,{confirmed:true,saveZip:write});
        assert.deepEqual([...exported.keys()],[target,'handoff.json']);
        assert.deepEqual(exported.get(target),Buffer.from(text));
        const manifest=JSON.parse(exported.get('handoff.json'));
        assert.equal(manifest.sha256,hash(exported.get(target)));
        assert.equal(manifest.reference.sha256,hash(pos));
        assert.ok(!JSON.stringify(manifest).includes('synthetic title'));
        await assert.rejects(save(p,{confirmed:true,saveZip:write}),named('confirm'));
    });
}
test('reject unsupported mappings, ambiguous names, unsafe ZIP folders and oversize files before reading',async()=>{
    const {previewArtifactHandoff:preview}=await api;
    const p=parameters();
    for(const mapping of ['__proto__','constructor','relax-dos','bands'])await assert.rejects(preview({...p,mapping}),named('route'));
    for(const folder of ['','CON','../dos','C:\\temp','/root','dos/.','dos/next','a:b','COM4','a\nx','a'.repeat(49)])
        await assert.rejects(preview({...p,folder}),named('folder'));
    for(const name of ['CHGCAR','POTCAR','CONTCAR.gz','../CONTCAR','POSCAR'])
        await assert.rejects(preview({...p,source:file(name,pos)}),named('name'));
    for(const size of [0,NaN,64*1024*1024])await assert.rejects(preview({...p,source:{name:'CONTCAR',size,arrayBuffer(){assert.fail();}}}),named('size'));
    assert.equal((await preview({...p,folder:'静态_02'})).targetPath,'静态_02/POSCAR');
});
test('block unlabelled, malformed or reordered species; relaxation can change the geometry',async()=>{
    const {previewArtifactHandoff:preview}=await api;
    for(const text of [pos.replace('Si O\n',''),pos.replace('Si','Xx'),pos.replace('1 2','0 3'),pos.slice(0,-9),'not a structure'])
        await assert.rejects(preview({...parameters(),reference:file('POSCAR',text)}),named('geometry'));
    for(const text of [pos.replace('Si O','O Si'),pos.replace('1 2','2 1')])
        await assert.rejects(preview({...parameters(),reference:file('POSCAR',text)}),named('order'));
    await preview(parameters());
});
test('DOS checks cell and positions in Cartesian space even for mixed coordinate modes',async()=>{
    const {previewArtifactHandoff:preview}=await api;
    const p=parameters('scf-dos');
    for(const text of [pos.replace('4 0 0','4.2 0 0'),pos.replace('.5 .5 0','.5 .4 0')])
        await assert.rejects(preview({...p,reference:file('POSCAR',text)}),named('mismatch'));
    const cart=pos.replace('Direct','Cartesian').replaceAll('.5','2');
    await preview({...p,reference:file('POSCAR',cart)});
});
test('reject missing, malformed or truncated charge grids, including an incomplete later spin/augmentation block',async()=>{
    const {previewArtifactHandoff:preview}=await api;
    for(const tail of ['',grid.replace('1D+0','NaN'),grid.replace('-4.3',''),grid+'0\n',grid+aux+grid.slice(0,-6),
        grid+aux.slice(0,-5),grid+grid.replace('2 1 2','2 2 1'),grid.repeat(3),grid+'arbitrary text'])
        await assert.rejects(preview({...parameters('scf-dos'),source:file('CHGCAR',pos+tail)}),named('grid'));
});
test('a same-size change to either selected file invalidates the confirmed preview',async()=>{
    const {previewArtifactHandoff:preview,exportArtifactHandoff:save}=await api;
    for(const role of ['source','reference']){
        const args=parameters(),f=args[role],bytes=await f.arrayBuffer();
        args[role]={name:f.name,size:f.size,arrayBuffer:async()=>bytes.slice(0)};
        const p=await preview(args);
        new Uint8Array(bytes)[0]^=1;
        await assert.rejects(save(p,{confirmed:true,saveZip:assert.fail}),named('changed'));
        await assert.rejects(save(p,{confirmed:true,saveZip:assert.fail}),named('confirm'));
    }
});
test('abort, native cancellation, retry and concurrent double export are fail-safe',async()=>{
    const {previewArtifactHandoff:preview,exportArtifactHandoff:save}=await api;
    const signal=AbortSignal.abort();
    await assert.rejects(preview({...parameters(),signal}),{name:'AbortError'});
    const p=await preview(parameters());
    await assert.rejects(save(p,{confirmed:true,saveZip:assert.fail,signal}),{name:'AbortError'});
    const first=save(p,{confirmed:true,saveZip:()=>({cancelled:true})});
    await assert.rejects(save(p,{confirmed:true,saveZip:assert.fail}),named('confirm'));
    assert.deepEqual(await first,{cancelled:true});
    const saved=await save(p,{confirmed:true,saveZip:name=>({path:name})});
    assert.equal(saved.path,p.archiveName);
});
