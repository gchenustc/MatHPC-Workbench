import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {estimateWaterLayer,waterLayerCandidates,buildWaterLayer} from '../web/structure/water-layer.mjs';
import fixture from './next-modeling/modeling-acceptance-fixtures.cjs';

const dry=()=>parseStructure(fixture.slab,'poscar').getFrame(0);
const request={confirmSlab:true,thickness:4,gap:2.4,targetDensity:1,targetSalt:1};
const solve=(options={},source=dry())=>waterLayerCandidates(source,{...request,...options});
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11,actual+' != '+expected);
const avogadro=6.02214076e23;

test('a skew slab uses cross-product area; 1 M falls strictly between zero and one NaCl pair',()=>{
    const slab=dry(),before=structuredClone(slab),p=solve({},slab);
    assert.equal(p.volumeA3,576);assert.equal(p.areaA2,144);
    close(p.stepMolPerL,1e27/(avogadro*576));
    assert.equal(p.exact,false);assert.equal(p.concentrationExact,false);
    assert.deepEqual(p.candidates.map(c=>[c.waterCount,c.saltPairs]),[[19,0],[20,0],[16,1],[17,1]]);
    for(const c of p.candidates){
        const mass=18.015*c.waterCount+58.44*c.saltPairs;
        close(c.massU,mass);close(c.densityGcm3,mass*1e24/(avogadro*576));
        close(c.saltMolPerL,c.saltPairs*1e27/(avogadro*576));
        close(c.densityDeltaGcm3,c.densityGcm3-1);close(c.saltDeltaMolPerL,c.saltMolPerL-1);
    }
    assert.deepEqual(slab,before);
});

test('integer round trips do not add spurious neighbors; exact zero is not a trace-salt request',()=>{
    for(const [waterCount,saltPairs,thickness] of [[1,0,4],[16,1,4],[35,16,16],[120,0,16]]){
        const {densityGcm3:targetDensity,saltMolPerL:targetSalt}=estimateWaterLayer(144,thickness,waterCount,saltPairs);
        const p=solve({thickness,targetDensity,targetSalt});
        assert.equal(p.exact,true);
        assert.deepEqual(p.candidates.map(c=>[c.waterCount,c.saltPairs]),[[waterCount,saltPairs]]);
    }
    const pure=solve({targetSalt:0});
    assert.ok(pure.concentrationExact&&!pure.exact&&pure.candidates.every(c=>c.saltPairs===0));
    const trace=solve({targetSalt:1e-12});
    assert.equal(trace.concentrationExact,false);
    assert.deepEqual([...new Set(trace.candidates.map(c=>c.saltPairs))],[0,1]);
});

test('thickness and capacity limits are reported without silently substituting remote counts',()=>{
    const p=solve({targetSalt:.25});
    close(p.singlePairVolumeA3,1e27/(avogadro*.25));
    close(p.singlePairThicknessA,p.singlePairVolumeA3/144);close(p.maxThicknessA,18.6);
    assert.ok(p.singlePairThicknessA>p.maxThicknessA);
    const salts=solve({targetSalt:15,thickness:16});
    assert.equal(salts.candidates.length,0);assert.ok(salts.rejected.includes('pairLimit'));
    const big=dry();big.cell[0][0]=100;
    const waters=solve({targetSalt:0},big);
    assert.equal(waters.candidates.length,0);assert.ok(waters.rejected.includes('waterLimit'));
    const tiny=dry();tiny.cell[0]=[3,0,0];tiny.cell[1]=[0,3,0];
    const capped=solve({thickness:2,targetSalt:0},tiny);
    assert.ok(capped.rejected.includes('densityCap'));assert.equal(capped.candidates.length,0);
});

test('inverse planning preserves source validation and rejects bad dimensions, mass targets and vacuum',()=>{
    for(const option of [{targetDensity:NaN},{targetDensity:0},{targetDensity:1.60001},{targetSalt:-1},{targetSalt:Infinity},
        {targetDensity:.5,targetSalt:10},{confirmSlab:false},{thickness:1.999},{gap:1},{thickness:19}])
        assert.throws(()=>solve(option));
    assert.throws(()=>solve({},Object.assign(dry(),{waterLayer:{}})));
});

test('selected counts use the existing deterministic, reserved-ID and periodic-contact guards',()=>{
    const frame=dry(),before=structuredClone(frame),p=solve({},frame);
    const c=p.candidates.find(v=>v.saltPairs===1&&v.waterCount===16);
    const settings={...request,waterCount:c.waterCount,saltPairs:c.saltPairs,seed:42,reservedIds:[5,7]};
    const {report,frame:wet}=buildWaterLayer(frame,settings);
    close(report.densityGcm3,c.densityGcm3);close(report.saltMolPerL,c.saltMolPerL);
    assert.equal(report.counts.addedAtoms,50);
    assert.ok(wet.atoms.every(a=>![5,7].includes(a.id)));
    assert.deepEqual(wet,buildWaterLayer(frame,settings).frame);
    assert.throws(()=>buildWaterLayer(frame,{...settings,seed:-1}));
    assert.deepEqual(frame,before);
});
