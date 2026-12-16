import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureInputSnapshot,inputSnapshotFiles,inputSnapshotDiff,inputSnapshotFilter,inputSnapshotMatchRows} from '../web/structure/input-guide.mjs';

const files=(rows,engine='cp2k')=>captureInputSnapshot(rows,engine).files;
const f=(name,text)=>({name,text});

test('WB08 F07 independent retained generations and validated limits',()=>{
    const input=[f('POTCAR.spec','Si\n'),f('INCAR','ENCUT = 500\n')];
    const a=files(input,'vasp');
    input[1].text='ENCUT = 510\n';
    const b=files(input,'vasp');
    input[1].text='ENCUT = 520\n';
    const now=files(input,'vasp');
    assert.deepEqual([a,b,now].map(m=>m.get('INCAR')),['ENCUT = 500\n','ENCUT = 510\n','ENCUT = 520\n']);
    const forbidden={name:'POTCAR',get text(){throw Error('should not read proprietary potential content');}};
    assert.equal(captureInputSnapshot([...input,forbidden],'vasp').error,'invalid');
    assert.equal(captureInputSnapshot([f('INCAR','x'.repeat(2_000_001))],'vasp').error,'over-limit');
    assert.equal(captureInputSnapshot(Array.from({length:17},(_,i)=>f('file'+i,''))).error,'over-limit');
    assert.equal(captureInputSnapshot([f('INCAR','x'.repeat(2_000_000))],'vasp').files.size,1);
    assert.equal(captureInputSnapshot([f('../POSCAR','bad')],'vasp').error,'invalid');
});

test('WB08 F08 filter enumerates added, removed, modified and unchanged without touching text',()=>{
    const a=files([f('in.workbench','old'),f('structure.data','same'),f('former','x')]);
    const b=files([f('in.workbench','new'),f('structure.data','same'),f('in.continue','y')]);
    const report=inputSnapshotFiles(a,b);
    for(const [kind,names] of [['all',['in.workbench','structure.data','former','in.continue']],
        ['changed',['in.workbench']],['added',['in.continue']],['removed',['former']],['same',['structure.data']]]){
        assert.deepEqual(inputSnapshotFilter(report,kind).map(r=>r.name),names);
    }
    assert.deepEqual(inputSnapshotFilter(report.filter(r=>r.kind!=='added'),'added'),[]);
});

test('WB08 F08 literal query spans more than one page, searches complete changed lines only',()=>{
    const before='unchanged: hidden .*\n'+'former number\n'.repeat(70)+'changed xyz\n';
    const after='unchanged: hidden .*\n'+'newer [xy]+\n'.repeat(80)+'newer [xy]+\n';
    const d=inputSnapshotDiff(before,after);
    assert.deepEqual(inputSnapshotMatchRows(d,'[xy]+'),Array.from({length:81},(_,i)=>71+i));
    assert.deepEqual(inputSnapshotMatchRows(d,'[XY]+'),[]);
    assert.deepEqual(inputSnapshotMatchRows(d,'.*'),[]);
    assert.deepEqual(inputSnapshotMatchRows(d,''),[]);
    assert.deepEqual(inputSnapshotMatchRows(d,'x'.repeat(129)),[]);
    assert.equal(inputSnapshotDiff('long\n'.repeat(40001),'short\n'),null);
    assert.deepEqual(inputSnapshotMatchRows(inputSnapshotDiff('x'.repeat(65537),'short'),'short'),[]);
});
