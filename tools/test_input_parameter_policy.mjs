import test from 'node:test';
import assert from 'node:assert/strict';
import {parameterPolicy} from '../web/structure/input-parameter-policy.mjs';

test('manual origin survives refresh and lock, without taking over other windows',()=>{
    const first=parameterPolicy({initial:k=>k==='ediff'}),second=parameterPolicy();
    assert.equal(first.observe('ediff','0.0001').kind,'import');
    assert.equal(first.observe('ediff','0.0001','manual').kind,'manual');
    first.lock('ediff','0.0001');
    assert.deepEqual(first.observe('ediff',1e-5,'recipe'),{kind:'manual',value:'0.0001',locked:true});
    assert.equal(second.locked('ediff'),false);
    assert.equal(second.observe('ediff',1e-5).kind,'default');
    first.lock('ediff',null,false);
    assert.equal(first.observe('ediff',1e-5,'recipe').kind,'recipe');
});
test('mixed recipes fail atomically but a numeric equivalent may pass',()=>{
    const p=parameterPolicy();
    p.lock('epsScf','1e-6');
    assert.equal(p.canApply({epsScf:1e-6,maxScf:40}),true);
    assert.equal(p.canApply({maxScf:100,epsScf:1e-7}),false);
    assert.equal(p.canApply({epsScf:null}),false);
    for(const input of ['',null,undefined,'NaN',Infinity,'1e10000','  '])assert.throws(()=>p.lock('dt',input),RangeError);
    assert.equal(p.locked('dt'),false);
    p.lock('dump',0);
    assert.equal(p.canApply({dump:0}),true);
    assert.equal(p.canApply({dump:1}),false);
});
test('time units have independent histories while step counts keep one identity',()=>{
    let units='metal';
    const p=parameterPolicy({scope:key=>key==='dt'?units:''});
    p.observe('dt',.002,'manual');p.lock('dt',.002);p.lock('steps',200);
    units='real';
    assert.equal(p.locked('dt'),false);
    assert.equal(p.locked('steps'),true);
    p.observe('dt',1,'damping');p.lock('dt',1);
    units='metal';
    assert.deepEqual(p.observe('dt',9),{kind:'manual',value:'0.002',locked:true});
    p.lock('dt',null,false);
    units='real';
    assert.deepEqual(p.observe('dt',9),{kind:'damping',value:'1',locked:true});
});
