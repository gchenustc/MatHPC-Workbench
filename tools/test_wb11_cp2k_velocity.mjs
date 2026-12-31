import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCp2k,readCp2kAtoms} from '../web/structure/cp2k-output.mjs';
import {cp2kView} from '../web/structure/cp2k-series.mjs';
import {cp2kTimeline} from '../web/structure/cp2k-timeline.mjs';

const source=text=>{
  const bytes=Buffer.from(text);
  return {size:bytes.length,read:async (at,n)=>bytes.subarray(at,at+n)};
};
// Hand-computable decimal-print fixture; not solver output or an inferred role.
const header='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n';
const row=(time='3.125400',pot='-12.345678901')=>'7 '+time+' 0.112 42 '+pot+' -12.233 0.003\n';
const xyz=(step=7,time='3.125',E='-12.3456789014',unit='bohr/au_t')=>
  '1\ni = '+step+', time = '+time+', E = '+E+(unit?' velocity_unit='+unit:'')+'\nHe 3 4 0\n';
const read=async(text,key,format='auto',more={})=>({
  ...(source(text)),key,name:key,run:0,data:await parseCp2k({...source(text),format}),...more
});
const make=async({energy=header+row(),vel=xyz(),profile='9.1'}={})=>[
  await read(energy,'test.ener'),await read(vel,'test-vel.xyz','velocity-xyz',{velocityPrintProfile:profile})
];
const view=(e,v)=>cp2kView(e,[v],0), time=(e,v)=>cp2kTimeline([{caseName:'evidence',files:[e,v]}]);
test('confirmed CP2K 9.1 rounds raw XYZ time/energy against .ener Time/Pot. through the real view and indexing path',async()=>{
  const [e,v]=await make();
  const result=view(e,v),summary=result.matches.get(v.key),[matched]=result.rows,[proof]=summary.matchEvidence;
  assert.deepEqual([matched.step,matched.time,matched.maxSpeed], [7,3.1254,5]);
  assert.deepEqual([proof.result,proof.segment,proof.rule,proof.ener.line,proof.ener.time,proof.ener.potential],
    ['ener',1,'native-rounded',2,'3.125400','-12.345678901']);
  assert.deepEqual(matched.velocityPrint,{time:'3.125',potential:'-12.3456789014'});
  assert.equal(Buffer.from(await e.read(proof.ener.ref.start,proof.ener.ref.end-proof.ener.ref.start)).toString().trimEnd(),row().trimEnd());
  assert.deepEqual((await readCp2kAtoms(v.read,matched.refs.velocity,undefined,{all:true})).map(a=>a.vector),[[3,4,0]]);
  const out=time(e,v), raw=out.rows.find(r=>r.role==='velocity-xyz');
  assert.equal(raw.rawTime,3.125);
  assert.equal(raw.velocityPair.ener.potential,'-12.345678901');
  assert.equal(raw.velocityMatch,'ener');
});
test('explicit 2026.2 profile accepts the native precision in both views and respects source conflicts',async()=>{
  const [e,v]=await make({profile:'2026.2'});
  const log=version=>read(' CP2K| version string: CP2K version '+version+'\n GLOBAL| Run type MD\n','md.out');
  const summary=cp2kView(await log('2026.2'),[e,v],0).matches.get(v.key);
  assert.deepEqual(summary.matchCodes,['ener']);
  assert.equal(summary.matchEvidence[0].profile,'2026.2');
  const raw=time(e,v).rows.find(r=>r.role==='velocity-xyz');
  assert.deepEqual([raw.velocityMatch,raw.velocityPair.profile,raw.rawTime],['ener','2026.2',3.125]);
  assert.equal(cp2kView(await log('9.1'),[e,v],0).matches.get(v.key).matched,0);
  assert.equal(cp2kView(e,[await log('9.1'),v],0).matches.get(v.key).matched,0);
  assert.equal(cp2kView(e,[await log('2026.2'),v],0).matches.get(v.key).matched,1);
  for(const [opts,reason] of [[{profile:'2026.3'},'time'],[{energy:header+row('3.125400','-12.345678902')},'energy'],
    [{vel:xyz(7,'3.125','-12.3456789014','')},'unit'],[{energy:header+row('3.1254')},'unknown']]){
    const [ener,vel]=await make({profile:'2026.2',...opts});
    assert.deepEqual(view(ener,vel).matches.get(vel.key).matchCodes,[reason]);
    assert.equal(time(ener,vel).rows.find(r=>r.role==='velocity-xyz').velocityMatch,reason);
  }
});
test('wrong time, wrong Pot., missing precision, unknown velocity unit, and lack of profile do not merge 9.1 rounded values',async()=>{
  for(const [label,opts,reason] of [
    ['time',{energy:header+row('3.126000')},'time'],
    ['wrong potential (Kin. still differs)',{energy:header+row('3.125400','-12.345678902')},'energy'],
    ['unrecognized format',{energy:header+row('3.1254')},'unknown'],
    ['unknown velocity unit',{vel:xyz(7,'3.125','-12.3456789014','')},'unit'],
    ['unknown profile',{profile:null},'time']
  ]){
    const [e,v]=await make(opts);
    const result=view(e,v),summary=result.matches.get(v.key);
    assert.deepEqual([summary.matched,...summary.matchCodes],[0,reason],label);
    assert.equal(result.rows[0].maxSpeed,undefined);
    assert.equal(time(e,v).rows.find(r=>r.role==='velocity-xyz').velocityMatch,reason);
  }
});
test('native velocity and energy at different strides retain the independent frame and explain the gap',async()=>{
  const [ener,vel]=await make({profile:'2026.2',vel:xyz(4,'2.000')+xyz(7),energy:header+row()});
  const log=await read(' CP2K| version string: CP2K version 2026.2\n GLOBAL| Run type MD\n'+
    ' MD| Step number   4\n MD| Time [fs]   2.0\n MD| Potential energy [hartree]   -12.3456789014   -12.34\n MD| ********\n'+
    ' MD| Step number   7\n MD| Time [fs]   3.1254\n MD| Potential energy [hartree]   -12.3456789014   -12.34\n MD| ********\n','md.out');
  const result=cp2kView(log,[ener,vel],0),match=result.matches.get(vel.key);
  assert.deepEqual(match.matchCodes,['missingEner','log']);
  assert.equal(match.issues.missingEner,1);
  assert.deepEqual(result.rows.map(r=>r.maxSpeed),[undefined,5]);
  const timeline=cp2kTimeline([{caseName:'sparse',files:[log,ener,vel]}]);
  assert.deepEqual(timeline.rows.filter(r=>r.role==='velocity-xyz').map(r=>[r.step,r.maxSpeed,r.velocityMatch]),
    [[4,5,'missingEner'],[7,5,'log']]);
});
test('ambiguity, cross-restart, and incompatible log version never select a nearest match',async()=>{
  let [ener,vel]=await make({vel:xyz()+xyz()});
  assert.deepEqual(view(ener,vel).matches.get(vel.key).matchCodes,['ambiguous','ambiguous']);
  [ener,vel]=await make({vel:xyz(7)+xyz(0,'0.000')});
  assert.deepEqual(view(ener,vel).matches.get(vel.key).matchCodes,['segment','segment']);
  assert.equal(time(ener,vel).sources.find(s=>s.role==='velocity-xyz').matched,0);
  [ener,vel]=await make();
  const unrelated=cp2kTimeline([{caseName:'A',files:[ener]},{caseName:'A',files:[vel],offset:0.0004}]);
  assert.equal(unrelated.rows.find(r=>r.role==='velocity-xyz').velocityMatch,'noStep');
  const otherVersion=await read(' CP2K| version string: CP2K version 2026.2\n GLOBAL| Run type MD\n','md.out');
  assert.equal(cp2kView(otherVersion,[ener,vel],0).matches.get(vel.key).matchCodes[0],'time');
});

test('Native 9.1 NVE short water trajectory keeps different 3/6 decimal clocks and paired Pot.',
 {skip:process.env.WB11_CP2K_NATIVE_MD91?false:'No native 9.1 short MD sample directory specified'},async()=>{
    const {readFileSync}=await import('node:fs');
    const {join}=await import('node:path');
    const dir=process.env.WB11_CP2K_NATIVE_MD91;
    const run=await read(readFileSync(join(dir,'case.out'),'utf8'),'case.out');
    const ener=await read(readFileSync(join(dir,'wb11-md-1.ener'),'utf8'),'wb11-md-1.ener');
    // The input leaves the 9.1 default bohr/au_time, confirmed against its tagged manual.
    const contents=source(readFileSync(join(dir,'wb11-md-vel-1.xyz'),'utf8'));
    const vel={...contents,key:'wb11-md-vel-1.xyz',name:'wb11-md-vel-1.xyz',run:0,velocityPrintProfile:'9.1',
      data:await parseCp2k({...contents,format:'velocity-xyz',velocityUnit:'bohr/au_time'})};
    assert.equal(run.data.runs[0].meta.version,'9.1');
    const check=cp2kView(run,[ener,vel],0);
    const frame=vel.data.runs[0].rows.find(item=>item.step===7),row=check.rows.find(item=>item.step===7);
    const proof=row.velocityPair;
    assert.deepEqual([frame.velocityPrint.time,proof.ener.time,row.velocityMatch],['3.125','3.125400','log']);
    assert.match(frame.velocityPrint.potential,/^-?\d+\.\d{10}$/);
    assert.match(proof.ener.potential,/^-?\d+\.\d{9}$/);
    const actual=ener.data.runs[0].rows.find(item=>item.step===7);
    assert.notEqual(actual.kinetic,actual.potential);
    assert.notEqual(actual.conserved,actual.potential);
    assert.ok(Math.abs(frame.velocityEnergy-actual.potential)<=5.5001e-10);
    assert.ok(Number.isFinite(row.maxSpeed));
    assert.equal(row.velocityUnitSource,'user');
 });

test('a native profile conflicting with a log cannot fall back to legacy matching at gaps in .ener',async()=>{
  const log=await read(' CP2K| version string: CP2K version 9.1\n GLOBAL| Run type MD\n - Atoms: 1\n MD| Step number   7\n MD| Time [fs]   2.5\n MD| Potential energy [hartree]   -1.0   -1.0\n MD| ********\n','md.out');
  for(const energy of [header+row('2.500000','-1.000000000'),header+row('2.5','-1.000000000'),header+row('2.500000','-1.000000000').replace(/^7 /,'4 '),null]){
    const [e,v]=await make({profile:'2026.2',energy:energy??header+row(),vel:xyz(7,'2.500','-1.0000000000','m/s')});
    const attached=energy?[e,v]:[v];
    const result=cp2kView(log,attached,0),pair=result.matches.get(v.key).matchEvidence[0];
    assert.equal(result.rows[0].maxSpeed,undefined);
    assert.deepEqual([pair.result,pair.rule],['unknown','native-unconfirmed']);
    const raw=cp2kTimeline([{caseName:'gap',files:[log,...attached]}]).rows.find(r=>r.role==='velocity-xyz');
    assert.deepEqual([raw.maxSpeed,raw.velocityMatch],[5,'unknown']);
    if(!energy)assert.equal(cp2kView(log,[{...v,velocityPrintProfile:undefined}],0).rows[0].maxSpeed,5);
  }
});
