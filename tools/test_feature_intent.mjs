import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures} from '../web/interface/feature-catalog.mjs';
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
        const panel=catalogPanel(row.id);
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
