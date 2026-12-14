'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {empty,validResult}=require('../web/interface/directory-search.js');
const en=(_zh,en)=>en;
const request={path:'/samples',query:'Cu',hidden:false};
const item={name:'cu.001',dir:false,link:false};
const full={path:'/samples',entries:[item],scanned:20001,truncated:false,reason:''};

test('filter scope: partial, complete, hidden and selected-only are distinct',()=>{
    assert.match(empty(en,{query:'a',partial:true}),/subset/);
    assert.match(empty(en,{partial:true}),/subset/);
    assert.match(empty(en,{query:'a',hidden:false}),/hidden/);
    assert.equal(empty(en,{query:'a',hidden:true}),'No matches in this folder.');
    assert.equal(empty(en,{hidden:true}),'This folder is empty.');
    assert.match(empty(en,{only:true,partial:true}),/selected/);
});
test('reports cannot silently convert missing fields, invalid scope or partial scans to a full miss',()=>{
    assert.equal(validResult(full,request),true);
    for (const patch of [{path:'/other'},{scanned:-1},{scanned:100001},{entries:null},{truncated:undefined},
        {reason:'scan'},{reason:'maybe',truncated:true},{reason:'matches',truncated:true},{entries:[item,item]}])
        assert.equal(validResult({...full,...patch},request),false);
    assert.equal(validResult({...full,entries:[],scanned:100000,truncated:true,reason:'scan'},request),true);
    assert.equal(validResult({...full,truncated:true,reason:'time'},request),true);
});
test('search opens only named children in scope, never hidden or unrequested paths',()=>{
    for (const name of ['../cu','/cu','folder/cu','cu\0file','.cu','other','.','..',''])
        assert.equal(validResult({...full,entries:[{...item,name}]},request),false,name);
    assert.equal(validResult({...full,entries:[{...item,name:'.cu'}]},{...request,hidden:true}),true);
    assert.equal(validResult({...full,entries:[{...item,name:'Cu <button> [123]'}]},request),true);
});
