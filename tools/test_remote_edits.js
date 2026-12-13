'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mergeText,parameters,syntax,clean,encode,changes,tokens,sideBySide}=require('../web/interface/text-edits.js');

test('mixed endings survive insertions and CRLF changes are written as CRLF',()=>{
    assert.equal(encode('A\r\nB\nC\rD','A\nB\nX\nC\nD'),'A\r\nB\nX\r\nC\rD');
    assert.equal(encode('A\r\nB\r\n','A\nC\nB\n'),'A\r\nC\r\nB\r\n');
    assert.equal(encode('\ufeffA\rB\n','\ufeffA\nB\n'),'\ufeffA\rB\n');
});
test('independent edits preserve both peers and overlapping edits require a choice',()=>{
    const base='A\nB\nC\nD\nE';
    let p=mergeText(base,'A\nnew\nB\nC\nD\nE','A\nB\nC\nE');
    assert.deepEqual(p.conflicts,[]);assert.equal(p.resolve(),'A\nnew\nB\nC\nE');
    p=mergeText(base,'A\nX\nD\nE','A\nB\nQ\nE');
    assert.equal(p.conflicts.length,1);assert.throws(()=>p.resolve(),/unresolved/);
    assert.equal(p.resolve(['remote']),'A\nB\nQ\nE');assert.equal(p.resolve(['draft']),'A\nX\nD\nE');
    const inserts=mergeText('a\nb','a\n1\nb','a\n2\nb');
    assert.equal(inserts.conflicts.length,1);
    assert.equal(mergeText('a\nb','a\nX\nb','a\nX\nb').resolve(),'a\nX\nb');
});
test('pasted script tokens and repeated CP2K section parameters retain exact offsets',()=>{
    const data=['&FORCE_EVAL','  &DFT','    &MGRID','      CUTOFF 500 ! 1e-3','    &END MGRID','  &END','&END','&KIND Si','  BASIS_SET DZVP-MOLOPT-SR-GTH','&END KIND'];
    const result=parameters(data,'cp2k');
    assert.equal(result[3].label,'FORCE_EVAL / DFT / MGRID / CUTOFF');
    assert.equal(result.at(-1).label,'KIND / BASIS_SET');
    const vasp='ENCUT=500 ; EDIFF=1e-6 ! comment ; IBRION=1';
    assert.deepEqual(parameters([vasp],'vasp').map(x=>vasp.slice(x.offset,x.offset+x.length)),['ENCUT','EDIFF']);
    for(const s of [...data,'<script>x()</script>','😀 ! ; # ⌛','export VAR=中文;"name"','   #SBATCH --nodes=1'])
        for(const m of ['shell','cp2k','vasp','plain','lammps'])assert.equal(tokens(s,m).map(([v])=>v).join(''),s);
    assert.equal(syntax('/a/test.inp',''),'cp2k');
    assert.equal(syntax('/a/in.relax',''),'lammps');
});
test('bounded comparisons align large common regions without quadratic storage',()=>{
    const a=Array.from({length:24000},(_,i)=>'line '+i),b=[...a];
    b[2]='changed';b.splice(9000,0,'added');b.splice(22000,2);
    const p=changes(a,b);
    assert.equal(p.length,3);assert.equal(p[1].lo,9000);
    const result=sideBySide(a.join('\r\n'),b.join('\n'));
    assert.equal(result.rows.length,24001);
    assert.equal(result.starts.length,3);
    assert.throws(()=>sideBySide('a\n'.repeat(60001),'b'),/row-limit/);
});
test('random repeated rows round trip with either unchanged or identical peers',()=>{
    let seed=4788;
    const rnd=n=>((seed=(seed*48271)%2147483647)%n);
    const source=()=>Array.from({length:rnd(60)+1},()=>['x','','y','x','z'][rnd(5)]).join('\n');
    for(let i=0;i<1000;i++){
        const a=source(),b=source(),p=changes(a.split('\n'),b.split('\n')),out=a.split('\n');
        for(const r of p.reverse())out.splice(r.lo,r.hi-r.lo,...b.split('\n').slice(r.start,r.end));
        assert.equal(out.join('\n'),b);
        for(const args of [[a,b,b],[a,b,a],[a,a,b]])assert.equal(mergeText(...args).resolve(),b);
        assert.equal(clean(encode(a,b)),b);
    }
});
