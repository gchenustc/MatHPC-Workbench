import test from 'node:test';
import assert from 'node:assert/strict';
import {FEATURE_FAVORITES_KEY,featureGroups,featureRouteChoices,sanitizeFeatureFavorites,featureAccess,searchFeatures,featureEntryId}
    from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';

const rows=featureGroups.flatMap(group=>group.items), find=id=>rows.find(row=>row.id===id);
test('favorites accept only distinct known IDs, not file locations, selectors or objects',()=>{
    assert.equal(FEATURE_FAVORITES_KEY,'rdt.feature-favorites.v1');
    const contamination=['cp2k-input','/secret','../../file','constructor','vasp-input',
        {id:'lammps-input'},['lammps-input'],'cp2k-input','__proto__','feature-favorites'];
    assert.deepEqual(sanitizeFeatureFavorites(contamination),['cp2k-input','vasp-input','feature-favorites']);
    assert.deepEqual(sanitizeFeatureFavorites({'cp2k-input':true}),[]);
    assert.deepEqual(sanitizeFeatureFavorites([...Array(100).fill('unknown'),'cp2k-input']),[]);
});

test('every card has one real route, separate requirements and a bilingual indexed description',()=>{
    assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
    assert.equal(featureGroups.length,8);
    const ready={nativePicker:true,nativeCod:true,remoteConfigured:true,remoteSelected:true};
    for(const row of rows){
        assert.ok(row.title.every(x=>x.trim()),row.id);
        assert.ok(row.steps.every(x=>x.trim()),row.id);
        const via=featureAccess(row,ready),limited=featureAccess(row,{});
        assert.ok(featureRouteChoices.some(([id])=>id===via.route && id!=='all'),row.id);
        assert.ok(via.condition.every(x=>x.trim()),row.id);
        assert.ok(searchFeatures(row.title[1]).some(g=>g.items.includes(row)),row.id);
        if(row.inputEngine) {
            assert.equal(via.picker,false);
            assert.equal(limited.ready,true);
            assert.match(limited.condition[1],row.capability?/full generator/i:/export controls/i);
        }
        if(via.picker){
            assert.ok(via.ready && !limited.ready,row.id);
            assert.match(limited.condition[1],/desktop app/i,row.id);
        }
        if(row.id==='potential-results'||row.id==='potential-jobs'){
            assert.equal(row.potentialPage,row.id.slice('potential-'.length));assert.equal(via.route,'page');assert.equal(via.picker,false);
            assert.equal(limited.ready,true);
        }else if(row.target==='trajectory'||row.target==='structure')assert.ok(catalogPanel(featureEntryId(row)),row.id);
    }
    for(const [id,kind] of [['thermal','analysis'],['reaction-free-energy','analysis'],['vasp-output','folder'],
        ['symmetry','structure'],['cp2k-input','page'],['vasp-input','page'],['lammps-input','page'],['density','file'],['sync','remote'],['about','page']])
        assert.equal(featureAccess(find(id),ready).route,kind);
    assert.equal(featureAccess(find('remote'),{...ready,remoteSelected:false}).ready,false);
    assert.equal(featureAccess(find('queue'),{...ready,remoteSelected:false}).ready,true);
    assert.equal(featureAccess(find('progress'),ready).ready,false,'needs a job, not only a server');
    assert.equal(featureAccess(find('cp2k-input'),ready,false).ready,false,'real handler unavailable');
});

test('WB08 eight generator improvements remain discoverable in the three existing cards',()=>{
    const topics=[
        ['cp2k-input',['D3 阻尼','DFTD3 Becke-Johnson','信赖半径','TRUST_RADIUS MAX_H_RANK']],
        ['vasp-input',['对称性 容差','ISYM SYMPREC','有限差分 Γ','IBRION NFREE']],
        ['lammps-input',['异类对 覆盖','unlike-pair cross coefficient','分数坐标','fractional coordinates xs']],
        ...['cp2k-input','vasp-input','lammps-input'].map(id=>[id,['A/B 快照','A/B preview snapshot','差异筛选 查找','diff filter find']])
    ];
    for(const [id,terms] of topics)for(const term of terms){
        const hits=searchFeatures(term,'runs').flatMap(g=>g.items).map(row=>row.id);
        assert.ok(hits.includes(id),id+': '+term);
    }
});
