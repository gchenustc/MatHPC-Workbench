'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const load=Promise.all(['case-comparability','calculation-summary','campaign'].map(f=>import('../web/structure/'+f+'.mjs')));
const scan=async(engine,lines)=>{
    const [,summary]=await load;
    const bytes=Buffer.from(lines.join('\n')+'\n');
    return (await summary.summarizeCalculation(engine,{size:bytes.length,read:async(i,n)=>bytes.slice(i,i+n)}))[0];
};
const row=(p=0)=>({engine:'VASP',mode:'static',count:1,atoms:2,cutoff:500,version:'6.1',electrons:8,
    phaseData:{target:p,targetSource:'PSTRESS',species:[{element:'Si',count:2}],method:'PE',potentials:'PAW_PBE Si',
        mesh:'2×2×2',spin:1,noncollinear:false,ediff:1e-6,smear:0,sigma:0.1},
    metrics:{energy:{quantity:'TOTEN',unit:'eV',value:-10}}});

test('absolute pressure span, not transitive clustering; targets differ from measured values',async()=>{
    const [{groupComparisons,pressureEvidence,samePressure}]=await load;
    const rows=[row(.018),row(.009),row(0),row(.010)];
    const measured=row();delete measured.phaseData.target;
    measured.metrics.pressure={quantity:'Pext',unit:'kbar',value:0};
    const report=groupComparisons([...rows,measured],'energy');
    assert.deepEqual(report.groups.map(g=>g.rows.length),[3,1,1]);
    assert.equal(pressureEvidence(measured).source,'measured');
    assert.equal(samePressure(100,100.01),true);
    assert.equal(samePressure(100,100.0101),false);
    measured.metrics.pressure.unit='?';
    assert.equal(pressureEvidence(measured),undefined);
});

test('basis, units, physical quantities and settings stay separate; raw DAT retains excluded rows',async()=>{
    const [{groupComparisons,groupDifferences,comparisonMetric},{resultsDat}]=await load;
    const a=row(),b=row(),c=row(),d=row(),e=row(),f=row();
    b.metrics.energy.unit='Ha';
    c.metrics.energy.unit='eV/atom';
    d.phaseData.species=[{element:'C',count:2}];
    e.cutoff=400;
    f.metrics.energy.quantity='Epot';
    const rows=[a,b,c,d,e,f],report=groupComparisons(rows,'energy');
    assert.equal(comparisonMetric(b,'energy').factor,27.211386245988);
    assert.equal(report.groups.length,3);
    assert.equal(report.entries.get(a).group,report.entries.get(b).group);
    for(const r of [c,f])assert.deepEqual(report.entries.get(r).issues,['metric']);
    assert.deepEqual(groupDifferences(report.entries.get(d),report.groups[0]),['composition']);
    assert.deepEqual(groupDifferences(report.entries.get(e),report.groups[0]),['settings']);
    const dat=resultsDat(rows,report);
    assert.match(dat,/plot_group\tcomparison_issues/);
    assert.match(dat,/\t-\tmetric\t/);
    assert.equal(dat.trim().split('\n').length,rows.length+2);
    assert.match(dat,/\t-10\tTOTEN\tHa\t/);
});

test('unknowns are not a group, even when repeated; zero target is real evidence',async()=>{
    const [{groupComparisons}]=await load;
    const rows=[row(),row(),row(),row(),row(),row()];
    delete rows[1].version; delete rows[2].phaseData.mesh;delete rows[3].phaseData.target;
    rows[4].atoms=3;rows[5].conflictingHeader=true;
    const report=groupComparisons(rows,'energy');
    assert.equal(report.groups.length,1);
    assert.deepEqual(rows.map(r=>report.entries.get(r).issues),[[],['engine'],['vasp'],['pressure'],['composition'],['record']]);
});

test('LAMMPS log requires explicit atom count, normalization and model, never a path',async()=>{
    const [{groupComparisons}]=await load;
    const parts=['LAMMPS (2 Aug 2023)','units metal','dimension 3','create_box 1 box','labelmap atom 1 Si',
        'mass 1 28.085','pair_style lj/cut 4','pair_coeff * * 1 2','timestep 0.01','thermo_modify norm yes','run 2',
        'Step Atoms Temp PotEng Press','0 2 300 -2 100','1 2 300 -1 100','Loop time of 1 on 1 procs for 2 steps with 2 atoms'];
    const normal=await scan('LAMMPS',parts);
    const changed=await scan('LAMMPS',parts.map(t=>t.replace('1 2 300','1 3 300')));
    const external=await scan('LAMMPS',parts.map(t=>t.replace('1 2','/local/model')));
    const total=await scan('LAMMPS',parts.map(t=>t.replace('norm yes','norm no')));
    const report=groupComparisons([normal,changed,external,total],'energy');
    assert.deepEqual(report.entries.get(normal).issues,[]);
    assert.equal(report.entries.get(normal).metric.unit,'eV/atom');
    assert.equal(report.entries.get(normal).p.value,0.01);
    assert.ok(report.entries.get(changed).issues.includes('atoms'));
    assert.ok(report.entries.get(external).issues.includes('lammps'));
    assert.doesNotMatch(JSON.stringify(external),/local\/model/);
    assert.equal(report.groups.length,2);
});

test('CP2K requires a complete sequential coordinate order to establish composition',async()=>{
    const [{fullFormula}]=await load;
    const lines=['CP2K| version string: CP2K version 9.1','GLOBAL| Run type ENERGY','- Atoms: 2',
        'Atom Kind Element X Y Z','1 1 Si 14 0 0 0','2 1 Si 14 1 0 0','SCF run converged in 5 steps',
        'ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -2','PROGRAM ENDED AT 2026-12-01'];
    const cp=await scan('CP2K',lines);
    assert.equal(fullFormula(cp.species,cp.atoms),'Si2');
    assert.equal((await scan('CP2K',lines.filter(s=>!s.startsWith('2 1 Si')))).species,undefined);
});

test('batch: wrong pressure or non-axis setting creates a gap and blocks recommendations',async()=>{
    const [,,{assessCampaign,campaignCurves}]=await load;
    const rows=[300,400,500,600,700].map(value=>({
        task:{atoms:2,variant:1,group:'same-input',formula:'Si2',value,label:'Si'},
        comparisonPlan:{engine:'VASP',axis:'ENCUT'},output:{...row(),cutoff:value}}));
    rows[1].output.phaseData.target=1;
    rows[2].output.phaseData.mesh='4×4×4';
    const assessed=assessCampaign(rows,1);
    assert.equal(assessed[0].status,'blocked');
    assert.deepEqual(assessed[1].issues,['pressureMismatch']);
    assert.deepEqual(assessed[2].issues,['settingsMismatch']);
    assert.equal(assessed.some(r=>r.recommended),false);
    const [curve]=campaignCurves(assessed);
    assert.ok(Number.isNaN(curve.y[1]) && Number.isNaN(curve.y[2]) && curve.gaps[3]);
    delete rows[1].output.phaseData.target;
    assert.deepEqual(assessCampaign(rows,1)[1].issues,['pressureMissing']);
    delete rows[1].comparisonPlan;
    assert.ok(assessCampaign(rows,1)[1].issues.includes('unverifiedInputs'));
});


test('does not substitute a Pulay correction for target or measured pressure',async()=>{
    const [{pressureEvidence,groupComparisons}]=await load;
    const a=row(0.2);a.phaseData.targetSource='Pulay';
    assert.equal(pressureEvidence(a),undefined);
    assert.ok(groupComparisons([a],'energy').entries.get(a).issues.includes('pressure'));
    a.metrics.pressure={quantity:'Pext',unit:'kbar',value:3};
    const measured=pressureEvidence(a);
    assert.equal(measured.source,'measured');
    assert.ok(Math.abs(measured.value-.3)<1e-9);
});
