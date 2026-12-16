import test from 'node:test';
import assert from 'node:assert/strict';
import {captureInputSnapshot,inputSnapshotDiff,inputSnapshotFiles} from '../web/structure/input-guide.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';

const file=(name,text)=>({name,text});
const snapshot=(files,engine)=>captureInputSnapshot(files,engine).files;

test('The baseline copies only generated name/text. Invalid previews, paths and duplicated names are not partial snapshots',()=>{
    const input=[file('INCAR','ENCUT = 520\n'),file('POTCAR.spec','Fe O\n')];
    const pinned=snapshot(input,'vasp');
    input[0].text='ENCUT = 700\n';input.pop();
    assert.deepEqual([...pinned],[['INCAR','ENCUT = 520\n'],['POTCAR.spec','Fe O\n']]);
    for(const invalid of [null,[],[null],['INCAR'],[file('bad',5)],[file('INCAR','A\0B')],
        [file('INCAR','a'),file('INCAR','b')],[file('..','bad')],[file('C:\\data','bad')],[file('../x','bad')]]){
        assert.equal(captureInputSnapshot(invalid,'vasp').error,'invalid');
    }
    for(const name of ['POTCAR','potcar','POTCAR.gz','POTCAR.spec.old']){
        const forbidden={name,get text(){throw Error('Do not dereference a potential');}};
        assert.equal(captureInputSnapshot([...input,forbidden],'VASP').error,'invalid');
    }
});

test('Empty, removed, added, renamed and reordered generated files are distinct',()=>{
    const a=snapshot([file('A',''),file('B','two'),file('C','3'),file('D','4')]);
    const b=snapshot([file('D','4'),file('E','3'),file('B','2'),file('F','')]);
    assert.deepEqual(inputSnapshotFiles(a,b),[
        {name:'A',kind:'removed'},{name:'B',kind:'changed'},{name:'C',kind:'removed'},
        {name:'D',kind:'same'},{name:'E',kind:'added'},{name:'F',kind:'added'}
    ]);
    const reordered=snapshot([...a].reverse().map(([name,text])=>file(name,text)));
    assert.ok(inputSnapshotFiles(a,reordered).every(x=>x.kind==='same'));
    assert.equal(inputSnapshotDiff('','').rows.length,0);
    assert.deepEqual(inputSnapshotDiff('','\n').rows,[{change:'add',text:'\n',line:1}]);
    assert.deepEqual(inputSnapshotDiff('a\n','').rows,[{change:'remove',text:'a\n',line:1}]);
});

test('Line positions are one-based in their own file, with no normalization of spaces or terminators',()=>{
    const diff=inputSnapshotDiff('x\r\ny\nz\nstop','x\r\nnew\ny\nz \rstop\n');
    assert.deepEqual(diff.rows,[
        {change:'add',line:2,text:'new\n'},
        {change:'remove',line:3,text:'z\n'},{change:'remove',line:4,text:'stop'},
        {change:'add',line:4,text:'z \r'},{change:'add',line:5,text:'stop\n'}
    ]);
    assert.equal(diff.removed,2);assert.equal(diff.added,3);
    for(const [left,right] of [['β\r\n','β\n'],['Fe\t1','Fe 1'],['line','line\n'],['\r','\n']]){
        const result=inputSnapshotDiff(left,right);
        assert.deepEqual(result.rows.map(r=>r.text),[left,right]);
    }
});

test('Repeated records, insertions and shifts: changed rows reconstruct both inputs and common rows agree',()=>{
    const variants=[''];
    for(let i=0;i<5;i++){
        for(const v of variants.filter(t=>t.length===2*i))variants.push(v+'x\n',v+'y\n');
    }
    for(const before of variants)for(const after of variants){
        const old=before.match(/.\n/g)||[],now=after.match(/.\n/g)||[];
        const diff=inputSnapshotDiff(before,after);
        const changes=(lines,kind)=>{
            const indices=new Set();
            for(const change of diff.rows.filter(r=>r.change===kind)){
                assert.equal(lines[change.line-1],change.text);
                assert.ok(!indices.has(change.line));
                indices.add(change.line);
            }
            return lines.filter((_,i)=>!indices.has(i+1));
        };
        assert.deepEqual(changes(old,'remove'),changes(now,'add'));
    }
    const middle='same\n'.repeat(16);
    assert.equal(inputSnapshotDiff('A\n'+middle+'B\n','C\nA\n'+middle).rows.length,2);
});

test('Complete previews, not a prefix: tail changes survive truncation in the CP2K display',()=>{
    const head='  Si 1.000 2.000 3.000\n'.repeat(7000);
    const f=text=>snapshot([file('silicon.inp',head+text)],'cp2k');
    const before=f('&END\n'),after=f('&END COORD\n');
    assert.ok(head.length>120000);
    const [{kind,name}]=inputSnapshotFiles(before,after);
    assert.equal(kind,'changed');
    assert.deepEqual(inputSnapshotDiff(before.get(name),after.get(name)).rows.map(r=>r.line),[7001,7001]);
});

test('Snapshot and diff limits are explicit; long shifts fall back to linear accounting without a false match',()=>{
    const many=Array.from({length:17},(_,i)=>file('file'+i,''));
    assert.equal(captureInputSnapshot(many).error,'over-limit');
    assert.equal(snapshot(many.slice(0,16)).size,16);
    const complete=[file('A','a'.repeat(1_000_000)),file('B','b'.repeat(1_000_000))];
    assert.equal(snapshot(complete).size,2);
    assert.equal(captureInputSnapshot([...complete,file('C','!')]).error,'over-limit');
    assert.equal(inputSnapshotDiff('x'.repeat(65537),''),null);
    assert.equal(inputSnapshotDiff('','\n'.repeat(40001)),null);
    assert.equal(inputSnapshotDiff('','x'.repeat(2_000_001)),null);
    const values='  Fe 1.0 0.0 2.0\n'.repeat(35000);
    const a='format A\n'+values+'END A',b='format B\n'+values+'END B';
    const result=inputSnapshotDiff(a,b);
    assert.equal(result.coarse,true);
    assert.deepEqual(result.rows.map(x=>x.text),['format A\n','format B\n','END A','END B']);
    assert.equal(inputSnapshotDiff('x\n'.repeat(1000),'y\n'.repeat(1000)).coarse,false);
});

test('Three actual generators: changed CP2K cutoff, VASP INCAR only and optional LAMMPS continuation script',()=>{
    const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
        atoms:[{id:1,element:'Si',mass:28.085,position:[1,1,1]},{id:2,element:'Si',mass:28.085,position:[2,2,2]}]};
    const cp=cutoff=>snapshot([file('Si.inp',buildCp2kInput(frame,{...defaultCp2kOptions(frame,'Si'),cutoff}).text)],'cp2k');
    const {rows}=inputSnapshotDiff(cp(350).get('Si.inp'),cp(430).get('Si.inp'));
    assert.ok(rows.some(r=>r.change==='add'&&/CUTOFF.*430/.test(r.text)));
    const v=encut=>snapshot(buildVaspProject(frame,{encut}).files,'vasp');
    const changed=inputSnapshotFiles(v(520),v(600)).filter(r=>r.kind!=='same');
    assert.deepEqual(changed,[{name:'INCAR',kind:'changed'}]);
    const l=restart=>snapshot(buildLammpsProject(frame,{job:'nve',units:'metal',restart}).files,'lammps');
    const a=l(0),b=l(100);
    assert.ok(inputSnapshotFiles(a,b).some(r=>r.name==='in.continue'&&r.kind==='added'));
    assert.ok(inputSnapshotFiles(b,a).some(r=>r.name==='in.continue'&&r.kind==='removed'));
    assert.equal(a.get('structure.data'),b.get('structure.data'));
});
