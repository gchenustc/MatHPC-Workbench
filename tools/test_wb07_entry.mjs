import test from 'node:test';
import assert from 'node:assert/strict';
import {calculationInputFeatures,searchFeatures,featureEntryId} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';

// Search terms resolve existing structure actions, never independent commands.
for(const [engine,control,queries] of [
    ['cp2k','cp2kBuilderButton',[
        ['网格层数','NGRIDS PROGRESSION_FACTOR'],['积分筛选','EPS_PGF_ORB EPS_GVG_RSPACE'],
        ['线搜索','MINIMIZER LINESEARCH'],['预条件器 能隙','PRECONDITIONER ENERGY_GAP'],
        ['外层自洽','OUTER_SCF'],['对角化 混合','Pulay Broyden'],['恒温链','NVT NOSE']
    ]],
    ['vasp','vaspButton',[
        ['元素顺序 在位相互作用','DFT+U LDAUU'],['薄层 偶极修正','LDIPOL IDIPOL'],
        ['静电势','LOCPOT LVHAR'],['全电子密度','LAECHG AECCAR'],['电子局域函数','LELF ELFCAR'],
        ['光学 光谱','LOPTICS NBANDS'],['电子续算','ISTART ICHARG']
    ]],
    ['lammps','lammpsButton',[
        ['类型混合','LJ pair_modify'],['长程库仑','PPPM KSPACE'],['邻居表 重建','neigh_modify'],
        ['限步 最小化','min_style min_modify'],['热浴','NVE Langevin'],
        ['压力坡道 各向异性','NPT pressure ramp'],['径向分布函数','RDF ave/time']
    ]]
])test(engine+': seven input topics in both languages share the real generator',()=>{
    const row=calculationInputFeatures.find(item=>item.id===engine+'-input');
    assert.equal(row.target,'structure');
    assert.equal(catalogPanel(row.id),control);
    assert.match(row.pickerHint[0],/先导出.*结构稍后添加/);
    assert.match(row.pickerHint[1],/Export .* first.*Optional structure/);
    assert.match(row.steps[0],/快照/);assert.match(row.steps[1],/snapshot/);
    for(const query of queries.flat()){
        const matches=searchFeatures(engine+' '+query,'runs').flatMap(group=>group.items);
        // Both tools read these INCAR tags. Keep the generator first and
        // the separate case-timeline preview on its own folder route.
        if(engine==='vasp'&&query==='ISTART ICHARG'){
            assert.equal(matches[0],row);
            assert.deepEqual(matches.map(item=>[featureEntryId(item),item.target]),
                [['vasp-input','structure'],['restart','folder']]);
        }else{
            assert.deepEqual(matches.filter(item=>!item.capability),[row],query);
            assert.ok(matches.every(item=>featureEntryId(item)===row.id),query);
        }
        const keywords=row.aliases.toLowerCase();
        for(const word of query.toLowerCase().split(' '))assert.ok(keywords.includes(word),query);
    }
});

test('snapshot discovery returns the three distinct generators in their established order',()=>{
    for(const query of ['预览快照','逐行差异','preview snapshot','pin diff']){
        assert.deepEqual(searchFeatures(query,'runs').flatMap(group=>group.items),calculationInputFeatures,query);
    }
});
