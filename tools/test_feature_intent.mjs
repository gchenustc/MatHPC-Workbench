import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures,calculationInputFeatures,featureEntryId} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';
import {revealWorkbenchPanel} from '../web/structure/workbench-guide.mjs';

test('2.4.2 search terms in both languages reveal the existing structure tools',()=>{
    for(const [id,target,zh,en] of [
        ['recipes','recipes','核对源结构','source mismatch'],
        ['water','waterLayer','目标名义密度','target density'],
        ['appearance','appearance','元素内序号','atom numbering']
    ]){
        for(const query of [zh,en]){
            const row=searchFeatures(query).flatMap(group=>group.items).find(item=>item.id===id);
            assert.equal(row?.target,'structure',query);
            assert.equal(catalogPanel(row.id),target,query);
            assert.ok([...row.title,row.aliases].join(' ').toLowerCase().includes(query),query);
        }
    }
});

test('every structural catalog row has a fixed panel; unknown and nonstructural commands never dispatch',()=>{
    for (const row of featureGroups.flatMap(g=>g.items)) {
        const panel=catalogPanel(featureEntryId(row));
        if (row.target==='structure'||row.target==='trajectory') assert.ok(panel,row.id);
        else assert.equal(panel,null,row.id);
    }
    assert.equal(catalogPanel('powder-xrd'),'powderXrd');
    assert.equal(catalogPanel('surface'),'modeling');
    for (const fake of ['__proto__','constructor','submit','openSessions','exportFrame',{},null]) assert.equal(catalogPanel(fake),null);
});

test('navigation opens containing panels without clicking controls or running actions',()=>{
    const outer={tagName:'DETAILS',open:false},events=[];
    const target={tagName:'BUTTON',parentElement:outer,isConnected:true,
        click(){assert.fail('unexpected activation');},focus(){events.push('focus');},scrollIntoView(){events.push('scroll');}};
    const reveal=node=>{assert.equal(node,target);events.push('reveal');};
    assert.equal(revealWorkbenchPanel(target,reveal),true);
    assert.equal(outer.open,true);
    assert.deepEqual(events,['reveal','focus','scroll']);
    target.hidden=true;
    assert.equal(revealWorkbenchPanel(target,reveal),false);
    assert.equal(revealWorkbenchPanel(null,reveal),false);
    assert.equal(events.length,3);
});

test('three direct generators retain the alternative structure workbench route',()=>{
    const indexed=featureGroups.find(g=>g.id==='runs').items;
    assert.deepEqual(calculationInputFeatures.map(({id})=>id),['cp2k-input','vasp-input','lammps-input']);
    for(const [id,control,zh,en] of [
        ['cp2k-input','cp2kBuilderButton','生成 CP2K 输入','INP cutoff'],
        ['vasp-input','vaspButton','生成 VASP 输入','5.4.4 POTCAR.spec'],
        ['lammps-input','lammpsButton','生成 LAMMPS 输入','LAMMPS read_data']
    ]){
        const row=calculationInputFeatures.find(item=>item.id===id);
        assert.equal(row.target,'structure');assert.equal(catalogPanel(id),control);
        assert.ok(indexed.includes(row));
        for(const q of [zh,en])assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        assert.equal(row.inputEngine,id.split('-')[0]);
        if(id==='lammps-input')for(const q of ['LAMMPS 单位制','metal real pressure','GPa atm bar','约化单位'])
            assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        assert.match(row.steps[0],/计算输入与算例.*导出控制文件.*导出 → 计算输入/);
        assert.match(row.steps[1],/Export → Calculation input/);
    }
});

test('result-analysis terms select the existing folder entries in either language',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    for(const [id,zh,en] of [
        ['lammps-output','主压力 极差','principal pressure'],
        ['bands','DOS 实点 积分核对','DOS samples integration'],
        ['cp2k-output','速度采样间隔','velocity sampling cadence']
    ]){
        const originals=catalog.filter(row=>row.id===id);
        assert.equal(originals.length,1,id+' must not have duplicate entries');
        const [row]=originals;
        assert.equal(row.target,'folder');
        assert.equal(catalogPanel(id),null,'result shortcut must not dispatch a structure action');
        for(const query of [zh,en]){
            assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(row),query+' → '+id);
            const palette=[...row.title,row.aliases,row.id].join(' ').normalize('NFKC').toLowerCase();
            assert.ok(query.toLowerCase().split(' ').every(word=>palette.includes(word)),
                query+' requires real Ctrl+K index aliases, not just catalog narration');
        }
    }
});
