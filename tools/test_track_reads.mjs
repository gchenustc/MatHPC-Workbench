import {test} from 'node:test';
import assert from 'node:assert/strict';
import {computePaths,atomDisplacements} from '../web/structure/particle-analysis.mjs';
import {computeLammpsProperties} from '../web/structure/lammps-properties.mjs';

const base={start:0,end:1,stride:1};
const paths={...base,coordinates:'raw',items:[{id:'7',index:0,element:'He'}],explicit:true};
const properties={...base,keys:['7'],mode:'atom',property:'column:c_he',timeBasis:'frames'};
const runs=()=>[{start:0,end:1}];
function frame(i){
    return {step:i,units:'angstrom',explicitIds:true,lammpsProperties:['c_he'],
        atoms:[{id:'7',element:'He',position:[i,0,0],dumpValues:[1+i]}]};
}

for(const [name,compute,params] of [['paths',computePaths,paths],['properties',computeLammpsProperties,properties]]){
    for(const phase of ['first','segment','next']){
        test(name+' cancels a pending '+phase+' request without closing a shared reader',async()=>{
            const controller=new AbortController(),reason=new Error('cancel '+phase);
            let enter,fail;
            const entered=new Promise(resolve=>{enter=resolve;});
            const pending=new Promise((_,reject)=>{fail=reject;});
            const hold=()=>{enter();return pending;};
            const calls=[];
            const source={format:'lammps-dump',count:2,getLammpsSegments(){
                calls.push('segments');
                return phase==='segment' ? hold() : runs();
            },getFrame(i,options){
                calls.push(i);
                if(name==='properties') assert.deepEqual(options.dumpFields,['c_he']);
                return phase===(i?'next':'first') ? hold() : frame(i);
            }};
            const result=compute(source,params,{signal:controller.signal}).then(()=>null,e=>e);
            await Promise.race([entered,result]);
            const before=calls.slice();
            controller.abort(reason);
            const outcome=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))]);
            // Restart immediately using the same source, before stale I/O settles.
            source.getFrame=frame;
            source.getLammpsSegments=runs;
            const retry=await compute(source,params);
            fail(new Error('late read error'));
            await result;
            assert.equal(retry.end,1);
            assert.equal(outcome,reason);
            assert.deepEqual(calls,before);
        });
    }
    test(name+' does not open a cancelled source, even for segment lookup',async()=>{
        const controller=new AbortController(),reason=new Error('pre-cancelled');
        controller.abort(reason);
        const unexpected=()=>assert.fail('opened source');
        await assert.rejects(compute({format:'lammps-dump',count:2,getFrame:unexpected,getLammpsSegments:unexpected},
            params,{signal:controller.signal}),e=>e===reason);
    });
    test(name+' reads asynchronously provided runs',async()=>{
        const source={format:'lammps-dump',count:2,getLammpsSegments:async()=>runs(),getFrame:async i=>frame(i)};
        const result=await compute(source,params);
        assert.equal(result.end,1);
    });
}

for(const row of [0,1])for(const id of [undefined,'  ',NaN,Infinity]){
    test('invalid explicit ID at frame '+(row+1)+' ('+String(id)+') cannot enter path or displacement matching',async()=>{
        const frames=[frame(0),frame(1)];
        frames[row].atoms.push({id,position:[0,1,0],element:'He'});
        const source={format:'lammps-dump',count:2,getLammpsSegments:runs,getFrame:i=>frames[i]};
        await assert.rejects(computePaths(source,paths),new RegExp('第 '+(row+1)+' 帧.*无效的原子 ID'));
        assert.throws(()=>atomDisplacements(frames[1],frames[0],{coordinates:'raw',reference:0}),
            /无效的原子 ID/);
    });
}
for(const mode of ['atom','selection']){
    test('property '+mode+' rejects a repeated selected ID across numeric and textual forms',async()=>{
        const source={format:'lammps-dump',count:2,getLammpsSegments:runs,getFrame(i){
            const current=frame(i);
            if(i===1)current.atoms.push({...current.atoms[0],id:7,dumpValues:[80]});
            return current;
        }};
        await assert.rejects(computeLammpsProperties(source,{...properties,mode}),/第 2 帧.*重复.*原子 ID.*7/);
    });
}
