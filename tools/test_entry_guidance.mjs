// Offline synthetic states: test the same catalog and shortcut plan as the desktop.
// No file selection, RPC, solver or real trajectory is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures} from '../web/interface/feature-catalog.mjs';
import {workbenchEntryPlan as plan} from '../web/structure/workbench-entry-guidance.mjs';

test('Preparation hints are bilingual and searchable within the original feature group',()=>{
    for(const group of featureGroups){
        const guided=group.items.filter(item=>item.guide);
        assert.ok(guided.length,group.id);
        for(const {id,guide} of guided){
            assert.ok(Object.isFrozen(guide),id);
            assert.equal(guide.length,2,id);
            assert.match(guide[0],/[\u4e00-\u9fff]/u,id);
            assert.match(guide[1],/[a-z]/iu,id);
            assert.doesNotMatch(guide[1],/[\u4e00-\u9fff]/u,id);
        }
    }
    for(const [query,group,id,target] of [
        ['ＴｉＯ２','start','cod-import','cod'],
        ['正整数 原子','trajectory','stitch','stitch'],
        ['多时间起点','trajectory','msd','trajectory'],
        ['TOTEN','runs','adsorption-energy','folder'],
        ['IBRION','remote-tools','safe-restart','job'],
        ['2θ intensity','results','powder-xrd','structure'],
        ['ＣＯＨＰＣＡＲ','results','cohp','folder']
    ]){
        const results=searchFeatures(query,group).flatMap(g=>g.items);
        assert.ok(results.some(row=>row.id===id&&row.target===target),query);
    }
    assert.deepEqual(searchFeatures('IBRION','model'),[]);
});

const crystal={format:'poscar',frame:{cell:[[4,0,0],[0,4,0],[0,0,4]],atoms:[{element:'Si'}],pbc:[true,true,true]},
    latticeConstraints:true,draftView:true,trajectory:false,count:1,angstrom:true};
const original={...crystal,format:'xdatcar',count:3,trajectory:true,draftView:false,canTrack:true,canMsd:true,canBatch:true};
const copy={...original,draftView:true};
const ids=(state,key='analysis')=>plan(state)[key].slice(1);

test('Suggest XRD only for a confirmed 3D cell in Å within the supported atom count',()=>{
    const withFrame=fields=>({...crystal,frame:{...crystal.frame,...fields}});
    const atoms=Array(2048).fill({element:'Si'});
    assert.ok(ids(withFrame({atoms})).includes('powder-xrd'));
    for(const fields of [{cell:null},{pbc:[true,true,false]},{pbcKnown:[true,true,null]},{atoms:[...atoms,atoms[0]]}])
        assert.ok(!ids(withFrame(fields)).includes('powder-xrd'));
    assert.ok(!ids({...crystal,angstrom:false}).includes('powder-xrd'));
    assert.deepEqual(ids({...crystal,lammps:true}),['metadata','selection']);
    assert.deepEqual(ids({...crystal,lammps:true,angstrom:false},'edit'),['metadata']);
});

test('Original-only paths, MSD and batch shortcuts never target a draft or a changed source',()=>{
    assert.deepEqual(ids(original),['paths','msd']);
    assert.deepEqual(ids(original,'export'),['preflight','batch']);
    assert.match(plan(original).edit[0],/复制当前帧/);
    assert.deepEqual(ids(copy),['coordination','powder-xrd']);
    assert.match(plan(copy).export[0],/副本.*只读取原始轨迹/);
    for(const state of [copy,{...original,count:1},{...original,changed:true}]){
        assert.ok(!ids(state).some(id=>['paths','msd','events'].includes(id)));
        assert.deepEqual(ids(state,'export'),['preflight']);
    }
    assert.deepEqual(ids({...original,canMsd:false,canTrack:false}),['events','coordination']);
    assert.deepEqual(ids({...original,canBatch:false},'export'),['preflight']);
    assert.deepEqual(plan({...original,frame:null}),{});
    for(const key of ['analysis','edit','export'])assert.deepEqual(ids({...copy,review:true},key),[]);
});

test('Constraint basis and export guidance distinguish absent cell, POSCAR and CP2K fragments',()=>{
    const xyz={...crystal,format:'xyz',latticeConstraints:false,frame:{atoms:crystal.frame.atoms}};
    assert.match(plan(xyz).edit[0],/没有晶胞/);
    assert.deepEqual(ids(xyz,'export'),['preflight','edit-cell']);
    assert.match(plan(crystal).edit[0],/a\/b\/c/);
    assert.match(plan({...crystal,edited:true}).export[0],/修改后的副本/);
    const cp2k=plan({...crystal,format:'cp2k-input',latticeConstraints:false});
    assert.match(cp2k.edit[0],/X\/Y\/Z/);
    assert.match(cp2k.export[0],/不是完整输入文件/);
});

test('analysis entry guidance names evidence, caveats and the separate DAT exports',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    for(const [id,zh,en] of [
        ['lammps-output',[/压力/,/极差/,/张量|分量/],[/pressure/i,/span|spread|range/i,/tensor|component/i]],
        ['bands',[/实[采点]|采样点/,/积分/,/插值/],[/sampl/i,/integra/i,/interpolat/i]],
        ['cp2k-output',[/速度/,/EACH MD/,/实测步距/,/疑缺|疑似缺/,/跨段|段对应不明确.*不自动配对/],
            [/velocity/i,/EACH MD/,/observed stride|sampling interval/i,/potential|suspect|possible/i,/segment.*(?:not|ambiguous)|(?:not|ambiguous).*segment/i]]
    ]){
        const row=catalog.find(row=>row.id===id);
        assert.ok(row?.guide?.length===2,id+' has no bilingual result guidance');
        for (const [idx,patterns] of [[0,zh],[1,en]]) {
            const text=row.steps[idx]+' '+row.guide[idx];
            for(const pattern of [...patterns,/\bDAT\b/,idx ? /source|original|file line/i : /原文|原行|文件行/])
                assert.match(text,pattern,id);
            if(idx)assert.doesNotMatch(text,/[\u4e00-\u9fff]/u,id);
        }
    }
});
