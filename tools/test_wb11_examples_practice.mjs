import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openMultiwfnSample} from '../web/structure/multiwfn-samples.mjs';
import {checkMultiwfnPractice,multiwfnPractice} from '../web/structure/multiwfn-wb11-practice.mjs';

const bytes=f=>f.bytes??new TextEncoder().encode(f.text);
const fingerprint=files=>files.map(f=>[f.name,createHash('sha256').update(bytes(f)).digest('hex')]);
for(const id of ['water','igmh','nci','clf3','polyyne']){
    test('bundled Multiwfn source fields and unchanged payload '+id,async()=>{
        const sample=await openMultiwfnSample(id),prior=fingerprint(sample.files);
        const evidence=checkMultiwfnPractice(sample);
        assert.equal(evidence.ok,true);
        assert.ok(multiwfnPractice(id).file.length);
        assert.deepEqual(fingerprint(sample.files),prior);
        const fresh=await openMultiwfnSample(id);
        assert.deepEqual(fingerprint(fresh.files),prior);
        assert.equal(fresh.files.some(f=>f.name.includes('practice')),false);
        if(id==='water')assert.ok(Math.abs(evidence.chargeSum)<1e-6);
        if(id==='nci')assert.equal(evidence.isovalue,0.5);
        if(id==='igmh')assert.equal(evidence.isovalue,0.01);
    });
}
test('unknown example is not a passing exercise',()=>assert.equal(checkMultiwfnPractice({id:'unknown'}).ok,false));
