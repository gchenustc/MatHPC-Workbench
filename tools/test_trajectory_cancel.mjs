import {test} from 'node:test';
import {getEventListeners} from 'node:events';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {scanInput} from '../web/structure/trajectory-scan-input.mjs';
import {scanSolventShell} from '../web/structure/solvent-shell.mjs';
import {trajectoryEvents} from '../web/structure/trajectory-events.mjs';
import {hydrogenBondStats,hydrogenDefaults} from '../web/structure/hydrogen-bonds.mjs';

const params={start:0,end:4,clock:'frame',dwell:1,periodic:false};
const cases=[
    ['hydrogen',(read,settings,options)=>hydrogenBondStats(read,hydrogenDefaults,{...settings,...options}),
        {...params,stride:1}],
    ['shell',scanSolventShell,{...params,center:'1',element:'O',inner:2.8,outer:3.2}],
    ['events',trajectoryEvents,{...params,kind:'distance',ids:['1','2'],near:2.8,far:3.2}]
];
const frame=i=>({step:i,explicitIds:true,units:'angstrom',atoms:[
    {id:1,element:'Na',position:[0,0,0]},{id:2,element:'O',position:[i<2?4:2,0,0]}
]});
function pending(){
    let resolve,reject;
    const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
    return {promise,resolve,reject};
}

for (const [label,analyze,settings] of cases) {
    for (const reject of [false,true]) {
        test(label+': cancel blocked frame before its late '+(reject?'rejection':'success'),{timeout:2000},async()=>{
            const ctrl=new AbortController(),source=pending(),started=pending(),progress=[],reads=[];
            const task=analyze(i=>{
                reads.push(i);
                if(i!==2)return frame(i);
                started.resolve();return source.promise;
            },settings,{signal:ctrl.signal,onProgress:n=>progress.push(n)});
            await started.promise;
            assert.equal(getEventListeners(ctrl.signal,'abort').length,1);
            const reason=Error('cancel this scan');
            ctrl.abort(reason);
            await assert.rejects(task,error=>error===reason);
            const prior=progress.slice();
            assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
            const result=await analyze(i=>frame(i),settings,{signal:new AbortController().signal});
            assert.equal((result.histories??result.runs?.[0].rows??result.rows).length,5);
            if(reject)source.reject(Error('late fixture read'));
            else source.resolve(frame(2));
            await tick();
            assert.deepEqual(reads,[0,1,2]);
            assert.deepEqual(progress,prior);
        });
    }
}

test('one canceled consumer leaves other readers of the same pending metadata intact',async()=>{
    const ctrl=new AbortController(),other=new AbortController(),source=pending();
    const one=scanInput(ctrl.signal,()=>source.promise);
    const two=scanInput(other.signal,()=>source.promise);
    ctrl.abort();await assert.rejects(one,{name:'AbortError'});
    source.resolve([{start:0}]);assert.deepEqual(await two,[{start:0}]);
    assert.equal(getEventListeners(other.signal,'abort').length,0);
});

test('listeners detach on errors, success and synchronous cancellation inside the provider',async()=>{
    const ctrl=new AbortController();
    for(let i=0;i<512;i++)assert.equal(await scanInput(ctrl.signal,async()=>i),i);
    assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
    await assert.rejects(scanInput(ctrl.signal,async()=>{throw Error('bad frame');}),/bad frame/);
    assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
    await assert.rejects(scanInput(ctrl.signal,()=>{
        ctrl.abort();return Promise.reject(Error('canceled during startup'));
    }),{name:'AbortError'});
    assert.throws(()=>scanInput(ctrl.signal,()=>assert.fail('read after cancellation')),{name:'AbortError'});
    await tick();
});
