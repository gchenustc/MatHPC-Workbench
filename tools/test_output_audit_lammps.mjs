import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditChunk} from '../web/structure/output-audit-chunk.mjs';
import {auditStress,stressOptions} from '../web/structure/output-audit-stress.mjs';

const sample=file=>readFileSync(new URL('./fixtures/wb30-'+file,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const chunk=sample('chunk.dat'),dump=sample('stress.dump.txt'),log=sample('stress.log.txt');
const total=log.replace(/^compute wbStress all stress\/atom NULL virial/m,'compute wbStress all stress/atom NULL');
// Trimmed text excerpts from a synthetic two-site LJ box in LAMMPS 30 Sep 2026 U2.
// 10×10×10 Å, xy = 2, xz = -1, yz = -1.5 Å. Counts and both global references
// are independent thermo output, not recalculated from per-atom values.
const pDump=sample('prism.dump.txt'),pLog=sample('prism.thermo.txt');
test('fix ave/chunk keeps empty bins apart from measured zeros and records changed grids',()=>{
    const p=auditChunk(chunk);
    assert.equal(p.changes,1);assert.equal(p.rows.length,9);assert.equal(p.empty,3);
    assert.equal(p.frames[0].bins[1].temp,null);assert.equal(p.frames[1].bins[3].mass,.020);
    assert.equal(p.frames[1].bins[3].line,13);assert.equal(p.units.temp,null);
    const q=auditChunk(chunk.replace('2 300','2 0'),{style:'metal',axis:'z',metric:'mass',position:'box'});
    assert.equal(q.rows[0].temp,0);assert.equal(q.units.mass,'g/cm³');assert.equal(q.units.position,'Å');
    assert.match(q.dat,/100\t2\t3\.75\t0\t4\tNA\tNA\tNA\t1\t0\t6/);
});
test('fix ave/chunk supports 1D conventional and Workbench headers, no mixing restarts',()=>{
    const real=auditChunk(sample('prism.dat'),{style:'metal',position:'reduced',axis:'y'});
    assert.deepEqual(real.frames.map(f=>f.step),[0,1,2,3]);
    assert.equal(real.empty,12);assert.equal(real.frames[0].bins[1].temp,25.8968);
    assert.equal(real.frames[0].bins[1].number,0.008);assert.equal(real.frames[0].bins[1].mass,.37309);
    const scripted=chunk.replace('Chunk Coord1D Ncount Temp Density/number Density/mass','Bin Fraction Ncount T NumberDensity MassDensity');
    const q=auditChunk(chunk+'\n'+scripted,{run:1,style:'lj'});
    assert.equal(q.runs.length,2);assert.equal(q.units.position,'fraction');assert.equal(q.units.temp,'ε/kB');
    assert.throws(()=>auditChunk(scripted,{position:'box'}),/Fraction/);
    assert.equal(auditChunk(chunk.replace('200 5','50 5')).runs.length,2);
});
test('fix ave/chunk rejects partial blocks, multiple axes, non-finite samples and duplicate bins',()=>{
    for(const bad of [chunk.trim().split('\n').slice(0,-1).join('\n'),chunk.replace('Coord1D','Coord1 Coord2'),
        chunk.replace('2 300','2 NaN'),chunk.replace('2 3.75','1 3.75'),chunk.replace('4 8.75','4 4.75')]){
        assert.throws(()=>auditChunk(bad));
    }
});
test('two-dimensional layer units reflect the actual mass conversion and preserve averages',()=>{
    // Two atoms of 28.085 u over 25 Å², both real and metal, LAMMPS 30 Sep 2026 U2.
    const text='# Chunk OrigID Coord1 Ncount density/mass density/number\r\n0 1 4\r\n1 2 .375 2 3.7309 0.08\r\n';
    for(const style of ['metal','real']){
        const r=auditChunk(text,{style,axis:'y',dimension:2});
        assert.equal(r.units.mass,'10⁻⁸ g/cm²');
        assert.ok(Math.abs(r.rows[0].mass-2*28.085/25/.602214129)<.00001);
        assert.equal(r.units.number,'1/Å²');
        assert.equal(r.rows[0].total,4);assert.equal(r.nonAdditive,1);
        assert.match(r.dat,/1e-8/);
    }
    assert.throws(()=>auditChunk(text,{dimension:2,axis:'z'}),/2D/);
    assert.throws(()=>auditChunk(text.replace('3.7309','-1')),/density/);
});
test('atom stress requires compatible kinetic terms and independent count evidence',()=>{
    assert.throws(()=>auditStress(dump,log),/Kinetic/);
    assert.throws(()=>auditStress(dump,total.replace('with 2 atoms','with 3 atoms')),/count/);
    assert.throws(()=>auditStress(dump,total.split('Loop time')[0]),/count/);
    assert.throws(()=>auditStress(dump,total.replace('units metal','units real')),/units/);
    assert.throws(()=>auditStress(dump,total.replaceAll('all stress/atom','subset stress/atom')),/all group/);
    assert.throws(()=>auditStress(dump,total.replace('thermo 100','thermo_modify temp biased')),/bias/);
    assert.throws(()=>auditStress(dump,total.replace('thermo 100','pair_modify tail yes')),/tail/);
});
test('atom stress sign, 6 named components, changed Pxx and independent DAT columns',()=>{
    const p=auditStress(dump,total);
    assert.deepEqual(p.rows[0].derived,[-3,-3,-3,-0,-.2,-.4]);
    assert.equal(p.rows[0].delta,0);
    assert.equal(p.rows[1].differences[0],-2);
    assert.ok(Math.abs(p.rows[1].delta+2/3)<1e-12);
    assert.equal(p.peak,2);assert.equal(p.unit,'bar');
    const dat=p.dat.trim().split('\n');
    assert.equal(dat.at(-1).split('\t').length,dat.at(-3).split('\t').length);
    const reordered=dump.replaceAll('c_wbStress[5] c_wbStress[6]','c_wbStress[6] c_wbStress[5]');
    assert.equal(auditStress(reordered,total).rows[0].derived[4],-.4);
});
test('LAMMPS real triclinic printout reconciles total and virial against distinct pressure computes',()=>{
    const opt=stressOptions(pDump,pLog);
    assert.deepEqual(opt.ids,['a','c']);assert.deepEqual(opt.pressures,['thermo','c_b']);
    for(const settings of [{atomId:'a'},{atomId:'c',pressureId:'c_b'}]){
        const q=auditStress(pDump,pLog,settings);
        assert.equal(q.rows.length,4);assert.ok(q.rows.every(r=>r.volume===1000));
        assert.ok(q.peak<2e-10);assert.equal(q.mode,settings.atomId==='c'?'virial':'full');
    }
    assert.throws(()=>auditStress(pDump,pLog,{atomId:'c'}),/Kinetic/);
    assert.throws(()=>auditStress(pDump,pLog,{atomId:'a',pressureId:'c_b'}),/Kinetic/);
    const virial=log.replace('thermo 100',
        'compute pc all pressure NULL virial\nthermo_modify press pc');
    assert.equal(auditStress(dump,virial).mode,'virial');
});
test('atom stress rejects missing/duplicate atoms, bad box, component, step or dimensionality',()=>{
    for(const bad of [dump.replace('2 2000','1 2000'),dump.replace('2 2000','2 ****'),dump.replace('0 10','0 0'),
        dump.replace('[4]','[7]'),dump.replace('STEP\n100','STEP\n200'),dump.replace(/^2 2000.*$/m,'')]){
        assert.throws(()=>auditStress(bad,total));
    }
    assert.throws(()=>auditStress(pDump,pLog.replace('dimension 3','dimension 2')),/3D/);
    assert.throws(()=>auditStress(pDump,pLog.replace('1000 51.79','1001 51.79')),/volumes/);
    assert.throws(()=>auditStress(pDump,pLog.replace('compute a all','uncompute a\n# '),{atomId:'a'}),/compute ID/);
});
test('atom stress tracks pressure temperature overrides in order and refuses unverifiable provenance',()=>{
    const custom=total.replace('thermo 100','compute pc all pressure thermo_temp\ncompute flow all temp/profile 1 1 0 x 2\nthermo_modify ');
    assert.throws(()=>auditStress(dump,custom.replace('thermo_modify ','thermo_modify press pc temp flow')),/bias/);
    assert.equal(auditStress(dump,custom.replace('thermo_modify ','thermo_modify temp flow press pc')).pressureId,'pc');
    for(const [cmd,match] of [
        ['compute_modify thermo_temp extra/dof 0',/bias/],
        ['compute_modify thermo_press extra/dof 0',/modified/],
        ['thermo_modify triclinic/general yes',/rotation/],
        ['dump_modify out colname 2 c_wbStress[1]',/unrenamed/],
        ['fix f all deposit 10 1 1 1111',/count/]
    ])assert.throws(()=>auditStress(dump,total.replace('thermo 100',cmd)),match);
    assert.throws(()=>auditStress(pDump,pLog.replace('with 2 atoms','with 3 atoms')),/counts conflict/);
    assert.throws(()=>auditStress(dump,total.slice(total.indexOf('Step Temp'))),/compute ID/);
});
test('scalar-only reference stays scalar, incomplete tensor and cross-run steps are not repaired',()=>{
    const scalar=total.replace(/ press pxx.*/,' press').replace(/ Press Pxx.*/,' Press').replace(/(-3) -3 .*/g,'$1');
    const q=auditStress(dump,scalar);
    assert.equal(q.tensor,false);assert.equal(q.rows[0].reference,null);
    assert.match(q.dat,/scalar only/);
    assert.throws(()=>auditStress(dump,total.replace('Pyz','c_x')),/Incomplete reference/);
    assert.throws(()=>auditStress(dump,total.replace('200 310','50 310')),/count|step/);
});


test('T30 the first unusable log segment cannot hide a later valid 3D segment',()=>{
    const log=pLog.replace('dimension 3','dimension 2')+'\n'+pLog;
    assert.equal(stressOptions(pDump,log).segments.length,2);
    assert.throws(()=>auditStress(pDump,log),/3D/);
    assert.ok(auditStress(pDump,log,{segment:1}).peak<2e-10);
});
