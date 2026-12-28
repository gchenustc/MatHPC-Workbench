import test from 'node:test';
import assert from 'node:assert/strict';
import {readCases,retryCases,arrayPackage} from '../web/structure/slurm-array.mjs';

test('readCases parses numbered folders and parameters',()=>{
    assert.deepEqual(readCases('0|case A|温度=300\n1|case B|压力=2'),[
        {index:0,folder:'case A',parameter:'温度=300'},
        {index:1,folder:'case B',parameter:'压力=2'}
    ]);
});

test('readCases rejects duplicate indexes and duplicate folders',()=>{
    assert.throws(()=>readCases('0|case A|温度=300\n0|case B|温度=400'));
    assert.throws(()=>readCases('0|case A|温度=300\n1|case A|温度=400'));
});

test('readCases rejects absolute and parent-traversing folder paths',()=>{
    assert.throws(()=>readCases('0|/tmp/case|温度=300'));
    assert.throws(()=>readCases('0|../case|温度=300'));
});

test('readCases rejects non-integer indexes',()=>{
    assert.throws(()=>readCases('0.5|case A|温度=300'));
    assert.throws(()=>readCases('x|case A|温度=300'));
});

test('retryCases returns only failed, cancelled, and timed-out tasks for this array',()=>{
    const cases=readCases('0|case A|温度=300\n1|case B|温度=400\n2|case C|温度=500\n3|case D|温度=600');
    const rows=[['351_0','COMPLETED','0:0'],['351_1','FAILED','1:0'],
        ['351_2','CANCELLED','0:15'],['351_3','TIMEOUT','0:15']];
    assert.deepEqual(retryCases(cases,'351',rows),cases.slice(1));
});

test('retryCases excludes running, unknown, foreign, and conflicting task records',()=>{
    const cases=readCases('0|case A|温度=300\n1|case B|温度=400\n2|case C|温度=500\n3|case D|温度=600\n4|case E|温度=700');
    const rows=[['351_0','RUNNING','0:15'],['351_1','MYSTERY','0:15'],
        ['999_2','FAILED','1:0'],['351_3','FAILED','1:0'],['351_3','COMPLETED','0:0'],
        ['351_4','COMPLETED','0:0']];
    assert.deepEqual(retryCases(cases,'351',rows),[]);
});

test('arrayPackage emits array/dependency directives, task lookup, and a plain JSON map',()=>{
    const cases=readCases('0|case A|温度=300\n1|case B|温度=400');
    const result=arrayPackage({cases,script:'run.sh',parallel:2,after:'123',hours:1,tasks:4,partition:'cpu'});
    assert.equal(typeof result.script,'string');
    assert.match(result.script,/#SBATCH --array=/);
    assert.match(result.script,/#SBATCH --dependency=afterok:123/);
    assert.match(result.script,/SLURM_ARRAY_TASK_ID/);
    assert.equal(typeof result.map,'object');
    assert.equal(Array.isArray(result.map),false);
    assert.deepEqual(result.map.cases,cases);
});

test('retry mapping survives JSON and rejects an attempt to widen the case set',async()=>{
    const {loadArrayMap}=await import('../web/structure/slurm-array.mjs');
    const cases=readCases("4|one\n9|O'Brien|$HOME $(echo test)");
    const run=arrayPackage({cases},[cases[1]]);
    assert.deepEqual(loadArrayMap(JSON.stringify(run.map)),run.map);
    assert.deepEqual(run.map.submittedIndices,[9]);
    assert.throws(()=>loadArrayMap(JSON.stringify({...run.map,submittedIndices:[99]})));
    assert.throws(()=>arrayPackage({cases,script:'a; touch b'}));
    assert.throws(()=>arrayPackage({cases,partition:'cpu\n#SBATCH --qos=other'}));
    assert.throws(()=>arrayPackage({cases,after:'1:2;3'}));
    assert.throws(()=>arrayPackage({cases:[{...cases[0],parameter:'bad\nparameter'}]}));
});
