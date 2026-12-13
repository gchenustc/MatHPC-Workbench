import assert from 'node:assert/strict';
import test from 'node:test';
import {comparePairs,canCopy,pairKind,pickDirection,filterPairs,stepFor,bindHashes,unsupportedLocal} from '../web/structure/sync-pairs.mjs';
const item=(path,kind='file',modified=5000,size=20)=>({path,kind,size,modified});
test('Windows aliases and incompatible types block whole subtrees',()=>{
    const one=[item('Run','folder'),item('Run/job.in'),item('CON.txt'),item('misc','folder'),item('misc/extra')];
    const other=[item('run','folder'),item('run/other'),item('misc'),item('link','link')];
    const all=comparePairs(one,other,true);
    assert.equal(all.filter(p=>pairKind(p)!=='unsafe').length,0);
    assert.equal(comparePairs(one,other,false).filter(p=>pairKind(p)!=='unsafe').length,5);
    for(const s of ['a/b.','AUX.ext','x:y','a/../bb','LPT1.2','a|x','Nul'])assert.equal(unsupportedLocal(s),true);
    for(const s of ['a/b.ext','含空格 X','Å.dat','NULX'])assert.equal(unsupportedLocal(s),false);
});
test('metadata equality is provisional and never selected as newer',()=>{
    const all=comparePairs([item('a'),item('b'),item('extra'),item('snap','file',6123)],[item('a'),item('b','file',5000,10),item('snap','file',6000)]);
    const index=new Map(all.map(p=>[p.path,p]));
    assert.equal(pairKind(index.get('a')),'unverified');
    assert.equal(pairKind(index.get('snap')),'unverified');
    assert.equal(pairKind(index.get('b')),'conflict');
    assert.equal(pickDirection(index.get('b'),'newer'),'');
    assert.equal(pickDirection(index.get('extra'),'add'),'right');
    const chosen=new Map([['a','right'],['snap','left']]);
    const h='a'.repeat(64);
    bindHashes(index,[{path:'a',way:'right',sourceHash:h,targetHash:h},{path:'snap',way:'left',sourceHash:h,targetHash:'b'.repeat(64)}],chosen);
    assert.deepEqual([...chosen.keys()],['snap']);assert.equal(pairKind(index.get('snap')),'conflict');
    assert.equal(stepFor(index.get('snap'),'left').rightHash,h);
    assert.equal(canCopy(index.get('a'),'left'),false);
    assert.equal(filterPairs(all,'problem','sn',chosen).length,1);
});
test('copy direction follows selected source and unsupported paths cannot be copied',()=>{
    const [p]=comparePairs([item('note','file',5000)],[item('note','file',1000)]);
    assert.equal(pickDirection(p,'newer'),'right');
    assert.equal(pickDirection(p,'left'),'left');
    assert.throws(()=>stepFor({...p,unsafe:true},'right'));
    assert.throws(()=>stepFor({...p,left:undefined},'right'));
});
