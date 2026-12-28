import test from 'node:test';
import designatedNew from './test_wb11_flow_ids.cjs';
import assert from 'node:assert/strict';
import {inputCapabilities} from '../web/interface/input-capabilities.mjs';
import {featureEntryId,featureGroups,featureAccess,searchFeatures} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';

const rows=featureGroups.flatMap(g=>g.items), additions=rows.filter(row=>row.capability);
const available={nativePicker:true,nativeCod:true,remoteConfigured:true,remoteSelected:true};
const missing={nativePicker:false,nativeCod:false,remoteConfigured:false,remoteSelected:false};

test('WB10 capabilities coexist with all 94 current base entries in the intended order',()=>{
    const newer=[...designatedNew,'energy-calculator','potential-jobs','potential-results'];
    const isOriginal=row=>!row.capability&&!newer.includes(row.id);
    for(const id of newer)assert.equal(rows.filter(row=>row.id===id&&!row.capability).length,1,id);
    const original=rows.filter(isOriginal);
    assert.equal(featureGroups.length,8);assert.equal(original.length,94);
    assert.deepEqual(featureGroups.map(g=>g.items.filter(isOriginal).map(r=>r.id).join(' ')),[
        'overview local new-structure cod-import structure output-checks results-tools inputs-tools plots-tools feature-favorites feature-filters feature-comparison feature-views folder add-server remote job-array queue terminal',
        'recipes water preflight surface adsorption interface defects doping atoms atom-coordination symmetry measure appearance recovery export',
        'stitch compare displacement paths events network rdf hbond solvent-shell msd strain per-atom md-checks',
        'cp2k-input vasp-input lammps-input neb thermal batch batch-results summary phase timeline restart reaction-free-energy adsorption-energy handoff',
        'vasp-output cp2k-output lammps-output bands kpath vaspkit density multiwfn elastic work-function cohp powder-xrd phonon-movie phonon qha',
        'plots panels slice image movie',
        'transfer sync editor progress safe-restart walltime-risk handoff-audit artifact-handoff usage',
        'about language alerts backup'
    ]);
    assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
    for(const row of original) for(const q of row.title)
        assert.ok(searchFeatures(q).some(g=>g.items.includes(row)),row.id);
});

test('each confirmed input capability has a bilingual searchable card and a safe real first step',()=>{
    assert.deepEqual(inputCapabilities.map(c=>c.number), Array.from({length:85},(_,i)=>i+1));
    assert.equal(additions.length,inputCapabilities.length);
    for(const feature of inputCapabilities){
        assert.ok(Object.isFrozen(feature));
        const row=additions.find(row=>row.id===feature.id);
        assert.strictEqual(row?.capability,feature);
        for(const q of feature.title)assert.ok(searchFeatures(q).some(g=>g.items.includes(row)),feature.id);
        for(const pair of [feature.title,feature.steps,feature.requirements]){
            assert.equal(pair.length,2);assert.ok(pair.every(s=>s.trim() && !s.includes('\uFFFD')),feature.id);
        }
        assert.ok(row.guide[0].length>20 && row.guide[1].length>20,feature.id);
        assert.equal(row.target,feature.entryId?'structure':'inputsHub',feature.id);
        assert.equal(featureEntryId(row),feature.entryId || feature.id);
        assert.equal(featureEntryId({...row,entryId:'unsafe'}),null);
        assert.equal(featureEntryId(null),null);
        if(feature.entryId){
            assert.ok(catalogPanel(feature.entryId),feature.id);
            assert.equal(featureAccess(row,available).ready,true,feature.id);
            assert.equal(featureAccess(row,missing).ready,true,feature.id);
            assert.equal(featureAccess(row,missing).picker,false,feature.id);
            assert.equal(row.inputEngine,feature.entryId.split('-')[0],feature.id);
            assert.equal(featureAccess(row,missing,false).ready,false,feature.id);
        }else{
            assert.equal(featureAccess(row,available).ready,true,feature.id);
            assert.match(featureAccess(row,available).condition[1],/Open Local input tools first/);
        }
    }
});
