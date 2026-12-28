import {test} from 'node:test';
import assert from 'node:assert/strict';
import {phaseComparison} from '../web/structure/potential-phases.mjs';

const eVForCrossingAt5 = 0.12483018148921526;
const sample = (phase,frame,pressure,energy,volume,composition={Si:2},converged=true) =>
  ({phase,frame,pressure,energy,volume,composition,converged});

test('Si phases compare E+PV per atom and report only the global lower-envelope crossing',()=>{
  const result=phaseComparison([
    sample(0,0,0,0,10), sample(0,1,10,0,10),
    sample(1,2,0,eVForCrossingAt5*2,12,{Si:4}), sample(1,3,10,eVForCrossingAt5,6,{Si:2})
  ]).tables;
  assert.deepEqual(result.phases.columns,
    ['frame','composition_id','phase','pressure_GPa','energy_eV','volume_A3','atoms',
      'enthalpy_eV_atom','relative_eV_atom','converged','comparison_status']);
  const relative=result.phases.rows.map(row=>row[8]);
  assert.ok(Math.abs(relative[0])<1e-12 && Math.abs(relative[1]-0.0624150907446076)<1e-12 &&
    Math.abs(relative[2]-0.0624150907446076)<1e-12 && Math.abs(relative[3])<1e-12);
  assert.equal(result.crossings.rows.length,1);
  const crossing=result.crossings.rows[0];
  assert.equal(crossing[0],0); // frame is the first column for linked views
  assert.equal(crossing[2],0); assert.equal(crossing[3],1);
  assert.ok(Math.abs(crossing[4]-5)<1e-10);
  assert.equal(crossing[6],1); // bracketed, not a guessed pairwise crossing
  for(const table of Object.values(result)) for(const row of table.rows)
    assert.ok(row.every(value=>value===null || typeof value==='number'&&Number.isFinite(value)));
});

test('an exact grid-point degeneracy is kept as a sampled event without a duplicate bracket',()=>{
  const result=phaseComparison([
    sample(0,0,0,0,10),sample(0,1,5,0,10),sample(0,2,10,0,10),
    sample(1,3,0,eVForCrossingAt5,6),sample(1,4,5,eVForCrossingAt5,6),sample(1,5,10,eVForCrossingAt5,6)
  ]).tables;
  assert.equal(result.crossings.rows.length,1);
  assert.equal(result.crossings.rows[0][4],5);
  assert.equal(result.crossings.rows[0][6],2);
});

test('missing and unconverged phase samples are explicit and block interpolation',()=>{
  const missing=phaseComparison([
    sample(0,0,0,0,10),sample(1,1,0,eVForCrossingAt5,6),sample(0,2,10,0,10)
  ]).tables;
  assert.deepEqual(missing.phases.rows.map(row=>[row[2],row[3],row[10]]),[
    [0,0,0],[1,0,0],[0,10,4],[1,10,1]
  ]);
  assert.equal(missing.crossings.rows.length,0);
  const unconverged=phaseComparison([
    sample(0,0,0,0,10),sample(1,1,0,eVForCrossingAt5,6),
    sample(0,2,10,0,10),sample(1,3,10,eVForCrossingAt5,6,{Si:2},false)
  ]).tables;
  assert.equal(unconverged.phases.rows.at(-1)[10],2);
  assert.equal(unconverged.phases.rows.at(-1)[9],0);
  assert.equal(unconverged.crossings.rows.length,0);
});

test('duplicate phase-pressure rows are ambiguous and invalid rows cannot create evidence',()=>{
  const result=phaseComparison([
    sample(0,0,0,0,10),sample(0,1,0,0,10),sample(1,2,0,1,9),
    sample(0,3,10,0,10),sample(1,4,10,1,9),
    {...sample(2,5,20,0,10),volume:0},
  ]).tables;
  assert.equal(result.phases.rows[0][10],3);
  assert.equal(result.phases.rows[1][10],4); // valid but incomparable to the duplicate
  assert.equal(result.phases.rows.at(-1)[3],10); // invalid P=20 row was discarded
  assert.equal(result.crossings.rows.length,0);
});

test('different reduced compositions are never compared, and no extrapolation occurs',()=>{
  const result=phaseComparison([
    sample(0,0,0,0,10,{Si:2}),sample(0,1,10,0,10,{Si:2}),
    sample(1,2,0,0,10,{O:2}),sample(1,3,10,0,10,{O:2})
  ]).tables;
  assert.equal(new Set(result.phases.rows.map(row=>row[1])).size,2);
  assert.equal(result.crossings.rows.length,0);
});

test('crossings above a third phase are not reported as phase-transition candidates',()=>{
  const result=phaseComparison([
    sample(0,0,0,0,10,{Si:1}), sample(0,1,10,0,10,{Si:1}),
    sample(1,2,0,2,10,{Si:1}), sample(1,3,10,-2,10,{Si:1}),
    sample(2,4,0,-4,10,{Si:1}), sample(2,5,10,-4,10,{Si:1})
  ]).tables;
  // Phases 0 and 1 cross at 5 GPa, but phase 2 is the lower envelope throughout.
  assert.equal(result.crossings.rows.length,0);
});
