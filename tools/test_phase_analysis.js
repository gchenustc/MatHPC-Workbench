'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const model=import('../web/structure/equation-state.mjs'),data=import('../web/structure/phase-data.mjs');
const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,String(a)+' ≠ '+b);
const volumes=(label,e0,v0,b0,bp,values=[.83,.89,.94,1,1.06,1.13,1.18])=>values.map(r=>{
    const a=r**(-2/3)-1;
    return {phase:label,v:r*v0,e:e0+9/16*v0*b0/160.2176634*(bp*a**3+(2-4*a)*a**2)};
});

test('BM3 centered fit recovers an independently generated energy minimum, B0, derivative, pressure and enthalpy',async()=>{
    const {fitBirchMurnaghan}=await model;
    const m=fitBirchMurnaghan(volumes('cg',-543.21,6.32,212,4.67));
    close(m.eq.e0,-543.21);close(m.eq.v0,6.32);close(m.eq.b0,212);close(m.eq.derivative,4.67);
    const v=6.32*.87,r=6.32/v,p=1.5*212*(r**(7/3)-r**(5/3))*(1+.75*.67*(r**(2/3)-1));
    close(m.pressure(v),p);close(m.state(p).v,v);
    close(m.state(p).h,m.energy(v)+p*v/160.2176634);close(m.rms,0,1e-10);
    assert.equal(m.state(m.pmax+.1),undefined);assert.equal(m.state(m.pmin-.1),undefined);
    const comp=fitBirchMurnaghan(volumes('cg',-1e4,5,100,3.2,[.79,.82,.86,.89,.93]));
    assert.equal(comp.eq,null);assert.ok(comp.pmin>0);
});
test('unstable, sparse, duplicated and nonoverlapping samples fail closed',async()=>{
    const {fitBirchMurnaghan,phaseCurves}=await model;
    const a=volumes('A',-5,5,310,4.1);
    assert.throws(()=>fitBirchMurnaghan(a.slice(0,4)),/fewVolumes/);
    assert.throws(()=>fitBirchMurnaghan([...a,a[1]]),/equalVolumes/);
    assert.throws(()=>fitBirchMurnaghan(volumes('A',-5,5,-310,4)),/unstableFit/);
    const row=(phase,p)=>({phase,p,v:3,e:-4});
    assert.throws(()=>phaseCurves([row('A',0),row('A',0)]),/equalPressures/);
    assert.throws(()=>phaseCurves([row('A',0),row('A',5),row('B',6),row('B',7)]),/overlap/);
});
test('phase Studio units follow the actual per-atom samples, pressure grid and fit',async()=>{
    const {phaseCurves}=await model,{phaseChart}=await data;
    const result=phaseCurves([...volumes('A',-4,6,240,4),...volumes('B',-3.91,5,260,4)],{method:'eos',min:0,max:40});
    const energy=phaseChart(result,'ev');
    assert.deepEqual(energy.map(c=>c.kind),['fit','measure','fit','measure']);
    assert.ok(energy.every(c=>c.xUnit==='Å³/atom'&&c.unit==='eV/atom'));
    close(energy[1].x[3],6);close(energy[1].y[3],-4);
    const volume=phaseChart(result,'v'),h=phaseChart(result,'h'),delta=phaseChart(result,'delta');
    for(const [curves,unit] of [[volume,'Å³/atom'],[h,'eV/atom'],[delta,'meV/atom']]){
        assert.ok(curves.every(c=>c.xUnit==='GPa'&&c.unit===unit));
        assert.deepEqual(curves[0].x,result.grid.map(r=>r.p));
    }
    close(volume[0].y[0],6);close(h[0].y[0],-4);
    close(delta[1].y[0]-delta[0].y[0],90);
});
test('relative enthalpies use the common domain. Crossings behind a lower phase remain explicitly metastable',async()=>{
    const {phaseCurves,pressureFactor}=await model;
    const make=(phase,e,v,ps)=>ps.map(p=>({phase,p,e,v}));
    const r=phaseCurves([...make('A',-5,10,[0,16.02176634,60]),...make('B',-4.9,9,[10,20,40])],{reference:'B'});
    close(r.lo,10);close(r.hi,40);assert.equal(r.crossings.length,1);close(r.crossings[0].p,pressureFactor/10);
    assert.ok(r.crossings[0].stable);assert.equal(r.crossings[0].before,'A');close(r.crossings[0].deltaV,-1);
    close(r.grid.at(-1).states[1].delta,0);assert.ok(r.grid[0].states[0].delta<0);
    const hidden=phaseCurves([...make('A',-5,10,[0,40]),...make('B',-4.9,9,[0,40]),...make('C',-6,8,[0,40])]);
    assert.equal(hidden.crossings[0].stable,false);
    const f=phaseCurves([...volumes('A',-4,6,240,4),...volumes('B',-3.91,5,260,4)],{method:'eos',min:0,max:40});
    assert.equal(f.crossings.length,1);
    const p=f.crossings[0].p;
    close(f.models.get('A').state(p).h,f.models.get('B').state(p).h);
});
test('table import keeps explicit units, cell normalization and missing pressure; pressure is never added to a reported H',async()=>{
    const {pastePoints,assessPoints,phaseDat,composition}=await data;
    const rows=pastePoints('A 100 24 -2D0 4 N\nA 200 20 -1.8 4 N',{pressureUnit:'kbar',energyUnit:'Ha',basis:'cell'});
    const m=assessPoints(rows);
    close(m.points[0].p,10);close(m.points[0].e,-13.605693122994);close(m.points[0].v,6);
    assert.match(phaseDat((await model).phaseCurves(m.points),m),/dH_meV_A/);
    assert.throws(()=>pastePoints('A 3.4 NaN 0'),/line/);
    assert.ok(assessPoints(pastePoints('A - 6 -2')).block.includes('needPressure'));
    assert.ok(!assessPoints(pastePoints('A - 6 -2'),{method:'eos'}).block.length);
    assert.equal(composition([{element:'O',count:8},{element:'Si',count:4}]),'O2Si');
    assert.ok(assessPoints(pastePoints('B 40 4.9 -2 N\nB 50 4.8 -1 C')).block.includes('formula'));
});
async function read(engine,text){
    const {summarizeCalculation}=await import('../web/structure/calculation-summary.mjs');
    const buf=Buffer.from(text);
    const rows=await summarizeCalculation(engine,{size:buf.length,read:async(a,b)=>buf.subarray(a,a+b)});
    return {...rows.at(-1),folder:'root/alpha/P_40',name:'OUTCAR',label:'alpha/P_40'};
}
test('VASP 5.4.4 separates applied pressure, printed residual stress, raw E variants, and enthalpy line',async()=>{
    const text=['vasp.5.4.4','VRHFIN =N: s2p3','TITEL = PAW_PBE N 08Apr2002','GGA = PE',
        'ions per type = 2','NIONS = 2 NSW = 0 NELM = 80 ISIF = 3 ISPIN = 1 ENCUT = 600.0 PSTRESS = 400',
        'volume of cell : 12.65','--- Iteration 1( 1) ---','aborting loop because EDIFF is reached',
        'external pressure = 0.35 kB Pullay stress = 400.00 kB','FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
        'free energy TOTEN = -24.2 eV','energy without entropy= -24.11 energy(sigma->0) = -24.1',
        'enthalpy is TOTEN = -21.04 eV P V= 3.16','LOOP+: cpu time 1','General timing and accounting informations for this job:',''].join('\n');
    const r=await read('VASP',text);
    assert.equal(r.phaseData.formula,'N');assert.equal(r.phaseData.method,'PE');
    const {pointFromCase,assessPoints}=await data;
    const row=pointFromCase(r,0);
    assert.equal(row.phase,'alpha');close(row.p,40);close(r.phaseData.pressure,.035);
    assert.ok(row.use);const info=assessPoints([row]);
    close(info.points[0].h,-12.05+40*6.325/160.2176634);
    close(assessPoints([row],{quantity:'toten'}).points[0].e,-12.1);
    assert.ok(!pointFromCase({...r,mode:'md'},0).use);
    assert.ok(!pointFromCase({...r,scf:'limit'},0).use);
    const diff=pointFromCase({...r,phaseData:{...r.phaseData,potentials:'different'}},1);
    assert.ok(assessPoints([row,diff]).block.includes('hamiltonian'));
});
test('CP2K potential and pressure use Hartree and bar; unavailable volume never defaults to an old frame',async()=>{
    const {phaseEvidence}=await data;
    const p=phaseEvidence('CP2K',{}, {potential:-2,pressure:40000,targetPressure:38000,volume:40});
    close(p.energies.potential,-54.422772491976);close(p.pressure,4);close(p.target,3.8);
    assert.equal(phaseEvidence('CP2K',{meta:{initialCell:[]}},{}).volume,undefined);
});

test('Stationary volumes separate two enthalpy crossings within one plot interval',async()=>{
    const {phaseCurves}=await model;
    const z=phaseCurves([...volumes('A',-4+1e-8,6,120,4),...volumes('B',-4,6,300,4)],
        {method:'eos',min:-10.04,max:29.96});
    assert.equal(z.crossings.length,2);
    const [a,b]=z.crossings;
    assert.ok(a.p<0 && a.p>-.02 && b.p>0 && b.p<.02);
    for(const x of [a,b])close(z.models.get('A').state(x.p).h,z.models.get('B').state(x.p).h,1e-10);
    assert.equal(a.before,b.after);
    assert.equal(phaseCurves([...volumes('A',-4,6,120,4),...volumes('B',-4,6,300,4)],{method:'eos'}).crossings.length,0);
});
test('Stoichiometric formulae reduce consistently and a zero target is used if pressure is absent',async()=>{
    const {defaultPressure,pastePoints,assessPoints}=await data;
    assert.equal(defaultPressure({target:0}),'target');
    assert.equal(defaultPressure({target:0,pressure:.3}),'pressure');
    assert.equal(defaultPressure({target:4,pressure:.3}),'target');
    const table=pastePoints('相名 压力 体积 能量 组成\nA,0,1,-2,Si2O4\nB 0 2 -3 O2Si');
    assert.equal(assessPoints(table).block.length,0);
    assert.throws(()=>pastePoints('A 0, ,4,12'),/line/);
    assert.throws(()=>pastePoints('A,0,1,12,'),/line/);
});

test('Spreadsheet paste preserves empty tab fields and never shifts an atom count into the energy column',async()=>{
    const {pastePoints,normalized}=await data;
    const cell={basis:'cell'};
    const source='Phase\tP\tV\tE\tN\tFormula\r\nA\t\t48\t-32\t8\tN\r\nB\t0\t40\t0.5\t8\t';
    const [a,b]=pastePoints(source,cell).map(row=>normalized(row));
    assert.equal(a.p,undefined);
    assert.deepEqual([a.v,a.e,a.formula,b.p,b.v,b.e],[6,-4,'N',0,5,.0625]);
    for(const row of ['A\t20\t48\t\t8','A\t20\t  \t2\t8','\t20\t48\t-32\t8','A\t20\t48\t-32\t\tN']){
        assert.throws(()=>pastePoints('# ignore\r\n'+row,cell),e=>e.line===2 && e.message==='line');
    }
    assert.throws(()=>pastePoints('A\t20\t48\t\t8'),e=>e.line===1 && e.detail==='missing');
    assert.throws(()=>pastePoints('A\t\t6\t0.5\t8'),e=>e.line===1 && e.detail==='cellCount');
    assert.throws(()=>pastePoints('A 20 48 -32 8'),e=>e.detail==='cellCount');
    assert.equal(pastePoints('A\t 0 \t 6\t -4 \tN2')[0].formula,'N2');
    assert.equal(pastePoints('A   0    6   -4    N2')[0].energies.manual,-4);
    assert.equal(pastePoints('A,\t0,\t6,\t-4,\tN2')[0].energies.manual,-4);
    assert.throws(()=>pastePoints('A\t20\t48\t\t8, N'),e=>e.detail==='missing');
});
