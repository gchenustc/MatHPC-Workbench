// Hand calculations only. These are not production logs, lineage proof,
// performance measurements or a simulation of scheduler completion.
import test from 'node:test';
import assert from 'node:assert/strict';
import {groupComparisons} from '../web/structure/case-comparability.mjs';
import {summarizeCalculation,resultsDat} from '../web/structure/calculation-summary.mjs';
import {caseProof} from '../web/structure/case-proof.mjs';
import {restartChain,chainDat} from '../web/structure/restart-chain.mjs';

async function log(lines){
    const data=Buffer.from(['LAMMPS (22 Jul 2025)','units metal','dimension 3','thermo_style custom step temp pe',...lines,''].join('\n'));
    return summarizeCalculation('LAMMPS',{size:data.length,read:async(i,n)=>data.subarray(i,i+n),trace:{metric:'energy',segment:'all',locate:true}});
}
const part=(steps,delta=0)=>['run 20','Step Temp PotEng',...steps.map(n=>n+' 300 '+(n/10-5+delta)),
    'Loop time of 1 on 1 procs for 20 steps with 2 atoms'];

test('hand chain: one shared 20, no interpolation of 40 and no implicit export',async()=>{
    const rows=await log([...part([0,10,20]),...part([20,30,50])]);
    const plan=restartChain(rows,'energy');
    assert.equal(plan.blocked,false);
    assert.deepEqual(plan.points.map(p=>p.step),[0,10,20,30,50]);
    assert.equal(plan.stride,10);
    assert.equal(plan.segments[1].overlap,1);
    assert.deepEqual(plan.segments[1].gaps,[[30,50]]);
    assert.throws(()=>chainDat(plan));
    assert.throws(()=>chainDat(plan,1));
    assert.match(chainDat(plan,true),/50\t0\t2\t3\t1/);
    assert.equal(restartChain(rows.toReversed(),'energy').blocked,true);
    assert.equal(rows[1].curve.x.length,3);
});
test('conflicting overlaps, resets, repeats, mixed basis and late errors cannot be confirmed away',async()=>{
    const [a,b,c]=await log([...part([0,10,20]),...part([20,30]),...part([30,50])]);
    const include=tail=>restartChain([a,tail],'energy');
    for(const row of [a,{...b,normalization:'per-atom'}, {...b,outside:[78]},{...b,failed:true},
        {...b,partial:true},{...b,curve:{...b.curve,byStep:false}},{...b,curve:{...b.curve,y:[-8,-2]}}]){
        const p=include(row);assert.equal(p.blocked,true);assert.throws(()=>chainDat(p,true));
    }
    const [reset]=await log(part([5,15]));
    assert.ok(include(reset).segments[1].issues.includes('reset'));
    const [conflict]=await log(part([20,30],1));
    assert.ok(include(conflict).segments[1].issues.includes('conflict'));
    const [suffix]=await log(part([10,20,30,50]));
    assert.equal(restartChain([a,b,suffix],'energy').segments[2].overlap,3);
    assert.ok(restartChain([a,b,{...c,mode:'minimize'}],'energy').blocked);
    assert.ok(restartChain([a,{...b,count:200000}],'energy').limit);
});
test('conflicting physical times at an otherwise identical shared value block export',async()=>{
    const [a,b]=await log([...part([0,10,20]),...part([20,30])]);
    a.curve.timeUnit=b.curve.timeUnit='ps';
    a.curve.locator.times.set([0,1,2]);
    b.curve.locator.times.set([0,1]);
    assert.ok(restartChain([a,b],'energy').segments[1].issues.includes('time'));
    b.curve.locator.times.set([2,3]);
    assert.equal(restartChain([a,b],'energy').blocked,false);
});
test('reported CP2K density cutoffs must agree even with a continuous clock and identical units',async()=>{
    // Hand fixture: two MD records per file. In the log 160 Ha = 320 Ry.
    const md=async(start,cut=160,rel=20)=>{
        const data=Buffer.from(['CP2K| version string: CP2K version 9.1','GLOBAL| Run type MD',
            'QS| Density cutoff [a.u.]: '+cut,'QS| Relative density cutoff [a.u.]: '+rel,
            ...[start,start+1].flatMap(n=>[' SCF run converged in 3 steps',
                ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -'+n,
                ' MD| Step number    '+n,' MD| Time [fs]    '+n,
                ' MD| Potential energy [hartree]    -'+n,' MD| *******']),
            ' PROGRAM ENDED AT 12:00',''].join('\n'));
        const [row]=await summarizeCalculation('CP2K',{size:data.length,read:async(i,n)=>data.subarray(i,i+n),
            trace:{metric:'energy',segments:[1],chain:true}});
        return row;
    };
    const a=await md(1),b=await md(3),cut=await md(3,240),relative=await md(3,160,30);
    assert.deepEqual([a.cutoff,cut.cutoff,relative.relativeCutoff],[320,480,60]);
    assert.equal(restartChain([a,b],'energy').blocked,false);
    for(const tail of [cut,relative]){
        const plan=restartChain([a,tail],'energy');
        assert.deepEqual(plan.segments[1].issues,['basis']);
        assert.throws(()=>chainDat(plan,true));
    }
});
test('a changing or ambiguous Atoms column cannot be silently treated as absent',async()=>{
    const [a,b]=await log([...part([0,10]),...part([10,20])]);
    assert.equal(restartChain([a,b],'energy').blocked,false);
    for(const [header,counts] of [['Atoms',['2','3']],['Atoms',['2','NaN']],['Atoms Atoms',['2 2','2 3']]]){
        const [r]=await log(['run 10','Step '+header+' PotEng','10 '+counts[0]+' -4','20 '+counts[1]+' -3']);
        const plan=restartChain([a,r],'energy');
        assert.ok(plan.segments[1].issues.includes('atoms'));
        assert.throws(()=>chainDat(plan,true));
    }
});
test('explicit LAMMPS clocks cannot fall back to step-only stitching when all times are unusable',async()=>{
    for(const [header,time] of [['Time','NaN'],['Time Time','0 0']]){
        const rows=await log([0,2].flatMap(n=>['run 1','Step '+header+' PotEng',
            n+' '+time+' -4',(n+1)+' '+time+' -5','Loop time of 1 on 1 procs for 1 steps with 2 atoms']));
        const plan=restartChain(rows,'energy');
        assert.equal(plan.segments.length,2);
        assert.ok(plan.segments.every(s=>s.issues.includes('time')));
        assert.throws(()=>chainDat(plan,true));
    }
});
test('same volume does not establish shape; threshold and unit comparisons precede sorting',async()=>{
    const a={engine:'VASP',mode:'relaxation',segment:1,metrics:{energy:{quantity:'TOTEN',unit:'eV',value:0}},
        phaseData:{volume:8,ediff:1e-6},nelm:60,ediffg:-.01,optimization:'converged',scf:'converged',
        finalCell:{values:[2,2,2,90,90,90],unit:'Å'}};
    const b={...a,metrics:{energy:{quantity:'TOTEN',unit:'Ha',value:-2}},ediffg:-.02,
        finalCell:{values:[1,2,4,90,90,90],unit:'Å'}};
    const c={...a,finalCell:undefined,nelm:undefined};
    a.folder='omitted-reference';
    const report=groupComparisons([a,b,c],'energy');
    assert.doesNotMatch(resultsDat([c,b],report),/omitted-reference/);
    assert.deepEqual(report.entries.get(b).review.differences,['unit','cell','convergence']);
    assert.deepEqual(report.entries.get(c).review.missing,['cell','convergence']);
    assert.match(resultsDat([c,b,a],report),/unit,cell,convergence/);
    const [r]=await log(['run 1','Step Temp PotEng CellA CellB CellC CellAlpha CellBeta CellGamma',
        '0 300 -5 2 3 4 90 90 90','1 300 -4 2 3 5 90 90 90']);
    assert.deepEqual(r.finalCell,{values:[2,3,5,90,90,90],unit:'Å'});
});
test('same-folder evidence handles seconds, milliseconds, truncation, timezone uncertainty and stale older results',()=>{
    const item=(name,modified,other={})=>({name,modified,size:10,...other});
    const proof=caseProof([item('INCAR',1740000001),item('OUTCAR',1740000000000),item('CONTCAR',1740000002000),
        item('POSCAR',1740003000,{link:true}),item('KPOINTS',1740002000,{dir:true}),item('../foo.in',1740009000)]);
    assert.equal(proof.latest.modified,1740000001000);
    assert.equal(proof.incomplete,false);
    assert.deepEqual(proof.older.map(f=>f.name),['OUTCAR']);
    assert.equal(proof.groups.result[0].name,'CONTCAR');
    assert.equal(caseProof([item('in.data',1740000000),item('log.lammps',1740000001)],true).incomplete,true);
    assert.equal(caseProof([item('a.inp','2026-01-02T12:00:00'),item('a.out',1740000000)]).incomplete,true);
});
