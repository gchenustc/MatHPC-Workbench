// Offline regression using the public 300 K TDEP silicon snapshot set and
// original on-demand model weights. The two time blocks share one trajectory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {run,settings} from '../web/structure/potential-reference.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const fixtures=process.env.RDT_PHONON_FIXTURES;
const skip=!fixtures||!process.env.RDT_MODEL_FIXTURES;
test('Si 300 K · independent TDEP force labels, temporal split, fresh two-model scoring and archive replay',{skip},async()=>{
  const read=n=>readFileSync(join(fixtures,'infile.'+n),'utf8').trim().split(/\r?\n/);
  const [n,frames]=read('meta').slice(0,2).map(Number);
  assert.equal(n,64);assert.equal(frames,7554);
  const a=2*Number(read('ssposcar')[1]),xyz=read('positions'),force=read('forces');
  const picks=[0,1510,3021,4532,6043,7553],references=[];
  const triples=line=>line.trim().split(/\s+/).map(Number);
  const data=picks.map(i=>{
    const samples=Array.from({length:n},(_,j)=>triples(force[i*n+j]));
    references.push(samples);
    return [n,'Lattice="'+[a,0,0,0,a,0,0,0,a].join(' ')+'" Properties=species:S:1:pos:R:3:forces:R:3 config_type='+(i<6043?'early':'late'),
      ...samples.map((ref,j)=>['Si',...triples(xyz[i*n+j]).map(x=>x*a),...ref].join(' '))].join('\n');
  }).join('\n');
  const anchor={units:'angstrom',pbc:[true,true,true],cell:[[a,0,0],[0,a,0],[0,0,a]],atoms:[{element:'Si',id:1,position:[0,0,0]}]};
  const s=settings(anchor,{task:'modelCalibration',model:'nep89',partner:'mattersim',holdoutGroup:'late',verified:true},{data});
  const packet=await openResult(await resultArchive(resultFromRun(await run(anchor,s),anchor)));
  assert.equal(packet.rows.length,12);
  assert.deepEqual(packet.tables.review_groups.rows.map(r=>r.slice(0,3)),[[1,0,4],[2,1,2]]);
  const dist=(a,b)=>Math.sqrt((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2);
  const ranks=packet.tables.review_rank.rows;
  console.log('Si snapshots [input, spread, max primary error] eV/A',ranks.map(r=>[r[1],r[7],r[11]]));
  for(const [i,ref] of references.entries()){
    const [p,q]=[packet.rows[i],packet.rows[i+picks.length]];
    const e=Math.max(...ref.map((f,j)=>dist(f,p.forces[j])));
    const d=Math.max(...ref.map((_,j)=>dist(p.forces[j],q.forces[j])));
    const r=ranks.find(row=>row[0]===i);
    assert.ok(Math.abs(e-r[11])<1e-10&&Math.abs(d-r[7])<1e-10&&d>1e-5&&e>1e-5);
    for(const m of packet.tables.review_models.rows.filter(row=>row[1]===i+1)){
      assert.equal(m[7],null);assert.equal(m[8],null);
    }
    const relative=packet.tables.review_models.rows.filter(row=>row[1]===i+1).map(m=>m[6]);
    assert.ok(Math.abs(r[10]-Math.abs(relative[1]-relative[0]))<1e-10);
    assert.equal(r[4],+(i>=4));
    assert.equal(r[14],+(d<.25&&e>=.25));
    assert.equal(r[15],+(d>=.25&&e<.25));
  }
  const replay=settings(anchor,{task:'modelSpread',model:'mattersim',partner:'nep89',segment:2,stride:3},{packet});
  const review=resultFromRun(await run(anchor,replay),anchor);
  for(const r of review.tables.review_rank.rows)
    assert.ok(Math.abs(r[7]-ranks.find(t=>t[1]===r[1])[7])<1e-8);
});
