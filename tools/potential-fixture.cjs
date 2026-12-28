'use strict';
// Seed only the disposable Edge profile created by test_structure_live.js.
// The bytes come from the checked-in offline fixtures, are SHA-256 checked,
// pass the real calculator worker, and are then read back from IndexedDB.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');

const models=[
  ['mattersim','mattersim-weights.mjs'],
  ['nep89','nep89-weights.mjs']
];

module.exports=async function seedPotentialFixture(cdp){
  const installed=[];
  for(const [id,filename] of models){
    const file=path.resolve(__dirname,'fixtures','potentials',filename);
    const bytes=await fs.readFile(file);
    const digest=crypto.createHash('sha256').update(bytes).digest('hex');
    const expected=await cdp.eval(`import('/structure/potential-sources.mjs').then(({sourceFor})=>sourceFor(${JSON.stringify(id)}))`);
    assert.equal(bytes.length,expected.bytes,`${id} offline fixture byte length`);
    assert.equal(digest,expected.sha256,`${id} offline fixture SHA-256`);

    await cdp.eval(`(()=>{let input=document.getElementById('rdt-test-potential-seed');if(!input){input=document.createElement('input');input.type='file';input.id='rdt-test-potential-seed';input.hidden=true;document.body.append(input)}return true})()`);
    const {root}=await cdp.send('DOM.getDocument',{depth:0});
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#rdt-test-potential-seed'});
    assert.ok(nodeId,'temporary model file input exists');
    await cdp.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    const seeded=await cdp.eval(`(async()=>{
      const id=${JSON.stringify(id)},input=document.getElementById('rdt-test-potential-seed'),blob=input.files?.[0];
      if(!blob)throw Error(id+' offline fixture was not selected');
      const {sourceFor}=await import('/structure/potential-sources.mjs');
      const source=sourceFor(id),raw=await blob.arrayBuffer();
      const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
      if(blob.size!==source.bytes||hex!==source.sha256)throw Error(id+' browser SHA-256/size mismatch');
      const {installPotential}=await import('/structure/potential-library.mjs');
      await installPotential(id,{blob});
      const {knownVersions,readModelFile}=await import('/structure/potential-files.mjs');
      if(!(await knownVersions()).has(id))throw Error(id+' was not written to IndexedDB');
      const stored=await readModelFile(id),storedHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',stored)),x=>x.toString(16).padStart(2,'0')).join('');
      if(stored.byteLength!==source.bytes||storedHash!==source.sha256)throw Error(id+' IndexedDB readback mismatch');
      return {id,bytes:stored.byteLength,sha256:storedHash,indexedDB:true};
    })()`);
    assert.deepEqual(seeded,{id,bytes:expected.bytes,sha256:expected.sha256,indexedDB:true});
    installed.push(seeded);
  }
  await cdp.eval(`document.getElementById('rdt-test-potential-seed')?.remove()`);
  console.log('PASS offline potential seeds · '+installed.map(x=>`${x.id} ${x.bytes} B SHA-256 ${x.sha256} IndexedDB`).join(' · '));
  return installed;
};
