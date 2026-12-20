import {test} from 'node:test';
import assert from 'node:assert/strict';
import {schema,water,md,noDispersion,periodic,input,main,stringOf,fromMap} from './cp2k-lab-cases.mjs';
import {spinPair,spinEvidence,kGrid,kDraft,periodicReview,orderDraft,slabGeometry,atomMapping,
  collectiveChecks,constraintReview} from '../web/structure/cp2k-lab-geometry.mjs';
import {solverChecks,solverPlan,scfExperiment,convergenceShape,gridDesign,gridDraft,
  compareRuns,admmPair} from '../web/structure/cp2k-lab-convergence.mjs';
import {frameOf,sourceGrid,only,one,value,SUB,SCF} from '../web/structure/cp2k-lab-source.mjs';
import {cp2kProbeTables} from '../web/structure/cp2k-output.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,String(a)+' vs '+b);
const sites={up:'2',down:'3',fm:3,afm:1,moment:1};
test('15 · FM and AFM split KIND without changing potential or basis, and expose reversed local spins',async()=>{
  const p=await input(water);
  assert.throws(()=>spinPair(p,{...sites,up:'2 3'}));
  const pair=spinPair(p,sites);
  for(const [f,sign] of [[pair.fm,1],[pair.afm,-1]]) {
    const copy=await fromMap(f),kinds=sourceGrid(copy,SUB+'/KIND').slice(1);
    assert.deepEqual(kinds.map(k=>k.args[0]),['H_WBA','H_WBB']);
    assert.deepEqual(kinds.map(k=>+value(one(k,'MAGNETIZATION'))),[1,sign]);
    for(const k of kinds){
      assert.equal(value(one(k,'POTENTIAL')),'GTH-PBE-q1');
      assert.equal(value(one(k,'BASIS_SET')),'DZVP-MOLOPT-SR-GTH-q1');
    }
    assert.deepEqual(frameOf(copy).atoms.map(x=>x.position),frameOf(p).atoms.map(x=>x.position));
  }
  const mock={ok:true,single:true,cell:pair.frame.cell,geometry:pair.frame.atoms.map((a,i)=>({...a,id:i+1})),mulliken:['O','H','H'].map((element,i)=>({id:i+1,element,value:[0,0.7,0.6][i]}))};
  assert.deepEqual(spinEvidence(pair,mock).map(x=>x.state),['same','flipped']);
  assert.deepEqual(spinEvidence(pair,mock,'fm').map(x=>x.state),['same','same']);
  for(const change of [{ok:false},{single:false},{cell:[]},{geometry:[]},{geometry:[mock.geometry[0],mock.geometry[2],mock.geometry[1]]},
      {mulliken:mock.mulliken.map(v=>({...v,value:NaN}))}])assert.deepEqual(spinEvidence(pair,{...mock,...change}),[]);
  mock.geometry[2].position=[0,0,0];
  assert.deepEqual(spinEvidence(pair,mock),[]);
});

const frame={cell:[[4,0,0],[0,5,0],[0,0,10]],pbc:[true,true,false],
  atoms:[{element:'H',position:[0,0,1]},{element:'H',position:[0,0,3]}]};
test('17 · normal projection is not vector length, minimum-image separation handles tilted slab',async()=>{
  const a=slabGeometry(frame,2),b=slabGeometry({...frame,cell:[[4,0,0],[0,5,0],[3,0,10]]},2);
  near(a.height,10);near(a.nearest.distance,8);
  near(b.height,10);near(b.gap,8);near(b.nearest.distance,Math.sqrt(65));
  const inconsistent=await input(periodic.replace('PERIODIC XYZ','PERIODIC XY'));
  assert.deepEqual(periodicReview(inconsistent,2).mismatches,['Z']);
  assert.deepEqual(periodicReview(await input(periodic),1).mismatches,[]);
});

const withCv=water.replace('    &CELL','    &COLVAR\n      &DISTANCE\n        ATOMS 1 2\n      &END DISTANCE\n    &END COLVAR\n    &CELL');
const frozen=withCv+`&MOTION
 &CONSTRAINT
   &FIXED_ATOMS
     COMPONENTS_TO_FIX XYZ
     LIST 1 2
   &END FIXED_ATOMS
   &COLLECTIVE
     INTERMOLECULAR TRUE
     COLVAR 1
     TARGET [angstrom] 2.0
   &END COLLECTIVE
 &END CONSTRAINT
&END MOTION
`;
test('18 · same-element permutation maps all references or refuses when ambiguous, removed or incomplete',async()=>{
  const p=await input(frozen.replace('    &QS','    &PRINT\n &PDOS\n &LDOS\n LIST 3\n &END LDOS\n &END PDOS\n &END PRINT\n    &QS')
    .replace('  &SUBSYS','  &BSSE\n &FRAGMENT\n LIST 2\n &END FRAGMENT\n &END BSSE\n  &SUBSYS'));
  const f=frameOf(p),[a,b,c]=f.atoms,newFrame={...f,atoms:[a,c,b]};
  const r=orderDraft(p,newFrame);
  assert.equal(r.mapping.state,'unique');assert.equal(r.refs.length,4);
  assert.deepEqual(r.refs.map(x=>x.next),[[2],[3],[1,3],[1,3]]);
  assert.deepEqual(frameOf(await fromMap(r.files)).atoms.map(v=>v.position),[a,c,b].map(v=>v.position));
  assert.equal(orderDraft(p,{...f,atoms:[a,c]}).files,undefined);
  assert.equal(orderDraft(p,{...f,atoms:[a,c,c]}).files,undefined);
  assert.equal(atomMapping({...f,atoms:[a,c,c]},{...f,atoms:[a,c,c]}).state,'ambiguous');
  const unknown=await input(frozen.replace('    &CELL','    &VELOCITY\n 0 0 0\n 0 0 0\n 0 0 0\n &END VELOCITY\n    &CELL'));
  assert.equal(orderDraft(unknown,newFrame).files,undefined);
  for(const source of [frozen.replace('    &CELL',' &TOPOLOGY\n CONNECTIVITY PSF\n CONN_FILE_NAME t.psf\n &END TOPOLOGY\n    &CELL'),
    frozen.replace('ATOMS 1 2','POINTS 1 2\n &POINT\n ATOMS 1 2\n &END POINT'),frozen.replace('INTERMOLECULAR TRUE','MOLNAME WAT'),
    frozen.replace('LIST 1 2','LIST 2 2'),frozen+'&EXT_RESTART\n RESTART_FILE_NAME r.restart\n&END EXT_RESTART\n'])
    assert.equal(orderDraft(await input(source),newFrame).files,undefined);
  assert.deepEqual(orderDraft(await input(frozen.replace('ATOMS 1 2','POINTS 1 2')),newFrame).refs[0].next,[1,3]);
});

test('19 · OT alternatives preserve the chosen need, keep unverified combinations provisional',async()=>{
  const p=await input(periodic.replace('    &SCF','    &KPOINTS\n SCHEME MONKHORST-PACK 2 2 2\n &END KPOINTS\n    &SCF')
    .replace('      &OT','      ADDED_MOS 4\n &SMEAR ON\n &END SMEAR\n &MIXING\n &END MIXING\n &OT'));
  assert.ok(solverChecks(p).every(x=>x.level==='review'));
  const checks=solverChecks(p,{version:'2026.2',verified:true});
  assert.ok(checks.find(x=>x.code==='ot-k'&&x.level==='conflict'));
  assert.ok(checks.find(x=>x.code==='ot-mos'&&x.level==='conflict'));
  const ot=solverPlan(p,'ot'),diag=solverPlan(p,'diag');
  assert.doesNotMatch(stringOf(ot),/DIAGONALIZATION|KPOINTS|MIXING|ADDED_MOS|SMEAR/);
  assert.match(stringOf(ot),/&OT/);
  assert.match(stringOf(diag),/&DIAGONALIZATION ON/);
  assert.match(stringOf(diag),/&SMEAR ON/);
  assert.doesNotMatch(stringOf(diag),/&OT\b/);
  for(const m of [ot,diag])assert.equal(solverChecks(await fromMap(m)).length,0);
  const special=await input(stringOf(p.files).replace('&OT\n','&OT\n ROTATION T\n ENERGIES T\n'));
  assert.ok(solverChecks(special,{version:'2026.2',verified:true}).some(x=>x.code==='ot-special' && x.level==='review'));
});

function curve(values,success=false){
  const lines=['Step Update method Time Convergence Total energy Change',
    ...values.map((r,i)=>(i+1)+' OT DIIS 0.80E-01 0.2 '+r+' -17.0090000 -0.003'),
    'SCF run '+(success?'':'NOT ')+'converged in '+values.length+' steps','ENERGY| E [hartree] -17','PROGRAM ENDED AT 10:00'];
  return cp2kProbeTables(lines.join('\r\n'));
}
test('20 · residual patterns and one-dimensional intervention with source preservation',async()=>{
  for (const [v,state] of [[[1,0.1,0.05,0.01],'falling'],[[1,2,1,2,1,2],'oscillating'],[[1,1,1.01,1],'stalled'],[[0.1,0.5],'unknown']]){
    const run=curve(v);
    assert.equal(convergenceShape(run).state,state);
    assert.equal(run.ok,false);near(run.scfSeconds,0.2*v.length);
  }
  assert.equal(convergenceShape(curve([1,0.1],true)).state,'converged');
  const p=await input(water);
  assert.equal(stringOf(scfExperiment(p,'MAX_SCF','150')),water.replace('MAX_SCF 100','MAX_SCF 150'));
  assert.throws(()=>scfExperiment(p,'ALPHA',0.2));
  assert.throws(()=>scfExperiment(p,'EPS_SCF','1.0D-6'));
  assert.equal(value(one(only(p,SCF),'MAX_SCF')),'100');
});

const sample=({energy=0,stress=0,vector=[0,0,0],seconds=1}={})=>({single:true,ok:true,energy,seconds,peak:100,
  cell:frame.cell,geometry:[{id:1,kind:1,element:'H',position:[0,0,0]}],forces:[{id:1,vector}],
  stress:[[stress,0,0],[0,0,0],[0,0,0]]});
test('21 · simultaneous thresholds, missing evidence and reference gate',async()=>{
  const runs=new Map([['C200_R50',sample()],['C100_R30',sample({energy:1e-7,stress:0.1})],
    ['C200_R30',sample({energy:-1e-7,stress:0.001})]]);
  for(const [id,r] of runs){
    const [,c,rel]=/^C(\d+)_R(\d+)$/.exec(id);
    r.grid={cutoff:+c,relative:+rel};
    r.conditions={spin:['RKS'],multiplicity:['1'],charge:['0'],xc:['PBE'],method:['GPW'],kind:['H'],basis:['DZVP'],potential:['GTH'],scf:['1e-6']};
  }
  const design=()=>gridDesign('200 100','30 50',runs,{energy:1e-6,force:0.001,stress:0.01});
  assert.equal(design().points[0].state,'over');
  assert.equal(design().recommend.id,'C200_R30');
  assert.equal(design().next[0].id,'C100_R50');
  const grid=cp2kProbeTables('QS| Density cutoff [a.u.]:   100.0\nQS| Relative density cutoff [a.u.]:   15.0\n').grid;
  assert.deepEqual(grid,{cutoff:200,relative:30});
  runs.get('C200_R30').grid=grid;
  assert.equal(design().recommend.id,'C200_R30');
  runs.get('C200_R50').grid=grid;
  assert.equal(design().anchor.state,'grid-mismatch');
  assert.equal(design().recommend,undefined);
  runs.get('C200_R50').grid={cutoff:200,relative:50};
  runs.get('C200_R30').forces[0].element='O';
  assert.equal(design().recommend,undefined);
  delete runs.get('C200_R30').forces[0].element;
  delete runs.get('C200_R30').stress;
  assert.equal(design().recommend,undefined);
  runs.get('C200_R30').stress=sample().stress;
  runs.get('C200_R50').single=false;
  assert.equal(design().recommend,undefined);
  runs.set('C200_R50',sample());delete runs.get('C200_R50').forces;
  assert.equal(design().recommend,undefined);
  const text=stringOf(gridDraft(await input(periodic),200,40,{stress:true}));
  assert.match(text,/CUTOFF \[Ry\] 200/);assert.match(text,/REL_CUTOFF \[Ry\] 40/);
  assert.match(text,/STRESS_TENSOR ANALYTICAL/);
});

test('22 · reciprocal meshes on primitive, doubled, slab and oblique cells',async()=>{
  const g=kGrid(frame,Math.PI/8);
  assert.deepEqual(g.map(x=>x.count),[4,4,1]);
  const twice=kGrid({...frame,cell:[[8,0,0],...frame.cell.slice(1)]},Math.PI/8);
  assert.equal(twice[0].count,2);near(twice[0].actual,g[0].actual);
  near(g[0].offset,0.5);near(g[2].offset,0);
  const tilted=kGrid({...frame,cell:[[4,0,0],[3,5,0],[0,0,10]]},0.4,true);
  near(tilted[0].length,2*Math.PI*Math.hypot(1/4,3/20));near(tilted[0].offset,0);
  const p=await input(periodic);
  assert.match(stringOf(kDraft(p,g)),/SCHEME MONKHORST-PACK 4 4 1/);
  if(!schema.get('FORCE_EVAL/DFT/KPOINTS').keywords.some(k=>k.name==='GAMMA_CENTERED'))assert.throws(()=>kDraft(p,g,true));
});

test('23 · rigid distance infeasible for two fixed sites, changeable cell kept under review',async()=>{
  const problem=constraintReview(await input(frozen.replace('ENERGY_FORCE','GEO_OPT')));
  assert.equal(problem.rows[0].state,'unreachable');
  assert.deepEqual(problem.rows[0].ids,[1,2]);near(problem.rows[0].current,Math.hypot(.757,.586));
  const mobile=constraintReview(await input(frozen.replace('ENERGY_FORCE','CELL_OPT')));
  assert.ok(problem.rows[0].vector);
  const missing=await input(frozen.replace('     INTERMOLECULAR TRUE','').replace('COLVAR 1',''));
  assert.deepEqual(collectiveChecks(missing).map(v=>v.code),['cv-index','cv-scope']);
  const {layeredCheck}=await import('../web/structure/cp2k-lab-target.mjs');
  assert.equal(layeredCheck(missing).find(l=>l.id==='physics').items.filter(r=>r.code.startsWith('cv-')).length,2);
  const molecule=await input(frozen.replace('INTERMOLECULAR TRUE','MOLNAME H2O'));
  assert.deepEqual(collectiveChecks(molecule),[]);
  assert.equal(constraintReview(molecule).rows[0].current,undefined);
  assert.equal(collectiveChecks(await input(frozen.replace('COLVAR 1','COLVAR 2')))[0].code,'cv-index');
  const flex=constraintReview(await input(frozen.replace('ENERGY_FORCE','CELL_OPT')
    .replace('&MOTION','&MOTION\n &CELL_OPT\n CONSTRAINT XZ\n KEEP_ANGLES T\n &END CELL_OPT')));
  assert.deepEqual(flex.kept,['KEEP_ANGLES']);
  assert.deepEqual(flex.components.map(c=>c.state),['fixed','possible','fixed']);
  const soft=constraintReview(await input(frozen.replace('ENERGY_FORCE','GEO_OPT').replace('LIST 1 2','LIST 1 2\n &RESTRAINT\n K 0.02\n &END RESTRAINT')));
  assert.equal(soft.rows[0].state,'review');
  assert.deepEqual(soft.fixed.axes,['','','']);
  assert.ok(mobile.changes);assert.equal(mobile.rows[0].state,'review');
  assert.equal(constraintReview(await input(frozen.replace('FIX XYZ','FIX XY'))).rows[0].state,'review');
});

test('24 · same-geometry HF pair and force, memory and timing deltas only for converged compatible runs',async()=>{
  const p=await input(noDispersion.replace('    &END XC\n','    &HF\n FRACTION 0.25\n &END HF\n    &END XC\n'));
  const {full,aux,entries}=admmPair(p,'cFIT3');
  assert.equal(entries.length,2);
  assert.match(stringOf(aux),/BASIS_SET AUX_FIT cFIT3/);
  assert.doesNotMatch(stringOf(full),/AUX_FIT|AUXILIARY_DENSITY/);
  assert.deepEqual(frameOf(await fromMap(full)),frameOf(await fromMap(aux)));
  assert.throws(()=>admmPair(p,'cFIT3-q5'));
  const a=sample(),b=sample({vector:[3e-5,4e-5,0],energy:1e-4,seconds:10});
  const compare=()=>compareRuns(a,b,{requireForces:true});
  near(compare().force,5e-5);near(compare().energy,1e-4);near(compare().seconds,9);
  b.geometry[0].position[2]=1.5;assert.equal(compare().state,'structure');
  b.single=false;assert.equal(compare().state,'incomplete');
});
