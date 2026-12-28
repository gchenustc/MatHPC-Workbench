import test from 'node:test';
import designatedNew from './test_wb11_flow_ids.cjs';
import assert from 'node:assert/strict';
import {
    FEATURE_VIEWS_KEY,changeFeatureComparison,sanitizeFeatureViews,featureGroups,searchFeatures,featureAccess
} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';

const view=(name,more={})=>({name,category:'runs',route:'structure',access:'ready',favoritesOnly:false,...more});
test('named views persist only bounded explicit names and valid filter fields',()=>{
    assert.equal(FEATURE_VIEWS_KEY,'rdt.feature-views.v1');
    assert.deepEqual(sanitizeFeatureViews([
        view('  Ｓi examples  ',{query:'/not-saved.vasp',file:'/not-saved.vasp',remote:{}}),view('si EXAMPLES'),
        view('invalid',{route:'../path'}),view('invalid',{favoritesOnly:'true'}),view('xx\u202eVASP'),
        view('a'.repeat(41)),null,view('Input checks',{category:'all',access:'setup',favoritesOnly:true})
    ]),[view('Si examples'),view('Input checks',{category:'all',access:'setup',favoritesOnly:true})]);
    assert.deepEqual(sanitizeFeatureViews({0:view('a')}),[]);
    assert.equal(sanitizeFeatureViews(Array.from({length:20},(_,i)=>view('group '+i))).length,12);
    assert.deepEqual(sanitizeFeatureViews([view('🧪'.repeat(40))]),[view('🧪'.repeat(40))]);
});

test('comparison is ordered, removes selections and caps at 3 known feature IDs',()=>{
    const selected=[];
    const results=['thermal','cp2k-input','local','vasp-input','__proto__']
        .reduce((list,id)=>changeFeatureComparison(list,id),selected);
    assert.deepEqual(selected,[]);
    assert.deepEqual(results,['thermal','cp2k-input','local']);
    assert.deepEqual(changeFeatureComparison(results,'cp2k-input'),['thermal','local']);
    assert.strictEqual(changeFeatureComparison(results,'../remote'),results);
});

test('all 97 bilingual cards declare a real route; WB09 features are indexed without duplicate generator cards',()=>{
    const originalAndAdded=featureGroups.flatMap(group=>group.items).filter(row=>!row.capability);
    for(const id of designatedNew)assert.equal(originalAndAdded.filter(row=>row.id===id).length,1,id);
    const rows=originalAndAdded.filter(row=>!designatedNew.includes(row.id));
    const ready={nativePicker:true,nativeCod:true,remoteConfigured:true,remoteSelected:true};
    assert.equal(rows.some(row=>row.id==='workflow'),false,'retired workflow stays out of navigation');
    // This suite includes the three potential tools excluded from WB10's base count.
    const potentials=['energy-calculator','potential-jobs','potential-results'];
    assert.equal(rows.length,94+potentials.length);assert.equal(featureGroups.length,8);
    for (const id of potentials) assert.equal(rows.filter(row=>row.id===id).length,1,id);
    assert.equal(rows.length,new Set(rows.map(row=>row.id)).size);
    for(const row of rows){
        assert.ok(row.steps.every(s=>s.trim()) && row.title.every(s=>s.trim()),row.id);
        assert.ok(featureAccess(row,ready).condition.every(s=>s.trim()),row.id);
        for(const title of row.title)assert.ok(searchFeatures(title).some(g=>g.items.includes(row)),row.id+' '+title);
    }
    const topics=[
        ['output-checks','输出核查','Output checks'],
        ['job-array','作业数组','Slurm arrays'],
        ['potential-jobs','通用势任务队列','ML potential queue','历史任务','local jobs'],
        ['potential-results','.mhresult','通用势结果','ML potential results'],
        ['energy-calculator','NEP89','MatterSim','能量与力计算器','Energy & force calculator'],
        ['feature-comparison','compare feature entries','功能并排对照'],
        ['feature-views','named filter views','命名筛选视图'],
        ['cp2k-input','MO_CUBES','前线轨道','ELF_CUBE','电子局域函数'],
        ['vasp-input','PARCHG','能带分波电荷','LEPSILON','静态介电'],
        ['lammps-input','runtime MSD','运行时 MSD','VACF','速度自相关'],
        ...['cp2k-input','vasp-input','lammps-input'].map(id=>[id,'compare A → B','比较 A → B','changed-line context','差异行上下文'])
    ];
    for(const [id,...queries] of topics)for(const query of queries){
        const hits=searchFeatures(query).flatMap(g=>g.items);
        assert.ok(hits.some(row=>row.id===id),id+' '+query);
        if(id.endsWith('-input'))assert.ok(catalogPanel(id),id);
    }
});
