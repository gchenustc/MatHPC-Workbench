import test from 'node:test';
import assert from 'node:assert/strict';
import {createCp2kIndexer,parseCp2k,readCp2kAtoms,readCp2kGeometry} from '../web/structure/cp2k-output.mjs';
import {cp2kView,cp2kDat,foundCurves,cp2kSameObservation} from '../web/structure/cp2k-series.mjs';
import {cp2kTimeline,cp2kTimelineDat,cp2kCoverage} from '../web/structure/cp2k-timeline.mjs';
import {cp2kOutputSchedule} from '../web/structure/cp2k-input.mjs';
import {normalizeVelocityUnit,velocityCadence} from '../web/structure/cp2k-velocity.mjs';

// Entirely synthetic, hand-computable helium vectors. NOT an actual CP2K run.
// https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/PRINT/VELOCITIES.html
const format='velocity-xyz';
function input(text) {
  const bytes=Buffer.from(text);
  return {size:bytes.length,read:async(at,n)=>bytes.subarray(at,at+n)};
}
const frame=(step=5,tail=', time = 2.5, E = -1',a='3 4 0',b='0 0 0')=>
  ['2','i = '+step+tail,'He '+a,'He '+b,''].join('\n');
const velocity=(text=frame(),velocityUnit)=>parseCp2k({...input(text),format,velocityUnit});
const file=(data,key='vel.xyz')=>({key,name:key,run:0,data});
const reference=(rows,kind='log',meta={})=>file({kind,runs:[{rows,meta}]},kind);
const sample={step:5,time:5*.5,potential:-1,atomCount:2};
const log=reference([sample]);
const mdHeader=[' **** PROGRAM STARTED AT TEST',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type MD',
  ' - Atoms: 2',' MD_PAR| Velocities    5  vel.xyz',' MD_PAR| Time step [fs]   0.5',''];
const mdRows=[' MD| Step number   5',' MD| Time [fs]   2.5',' MD| Potential energy [hartree]   -1.0   -1.0',' MD| ********',''];
const energies='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n5 2.5 0.1 25 -1 -0.9 1\n';

test('explicit role; per-atom RMS is sqrt((25+0)/2), not a component average',async()=>{
  const source=input(frame().replaceAll('\n','\r\n'));
  const data=await parseCp2k({...source,format,velocityUnit:'bohr/au_time',forceUnit:'Ha/bohr'});
  assert.deepEqual([data.kind,data.velocityUnit,data.velocityUnitSource,data.forceUnit],[format,'bohr/au_time','user',undefined]);
  const [row]=data.runs[0].rows;
  assert.deepEqual([row.step,row.time,row.maxSpeed,row.rmsSpeed,row.atomCount],[5,2.5,5,Math.sqrt(12.5),2]);
  assert.equal(row.velocityEnergy,-1);
  assert.deepEqual(Object.keys(row.refs),['velocity']);
  for (const key of ['maxForce','maxFileForce','trajectoryIndex','trajectoryRef','trajectoryEnergy']) assert.ok(!(key in row));
  const ref=row.refs.velocity;
  assert.deepEqual([ref.start,ref.end,ref.line,ref.count,ref.kind],[0,source.size,1,2,format]);
  const atoms=await readCp2kAtoms(source.read,ref,undefined,{all:true});
  assert.deepEqual(atoms.map(atom=>atom.vector),[[3,4,0],[0,0,0]]);
  await assert.rejects(readCp2kGeometry(source.read,ref),/速度不是坐标/);
  await assert.rejects(parseCp2k(source));
  for (const other of ['force-xyz','trajectory']) {
    const alternate=await parseCp2k({...source,format:other});
    const item=alternate.runs[0].rows[0];
    assert.equal(item.maxSpeed,undefined);
    assert.equal(cp2kSameObservation(row,item),false);
  }
  for (const text of [mdHeader.join('\n')+mdRows.join('\n'),energies,'&VELOCITY\n 3 4 0\n&END VELOCITY\n',
    '2\npositions\nHe 1 0 0\nHe 0 0 0\n',frame(5,', time=2.5, E=-1, unit=Ha/bohr')])
    await assert.rejects(velocity(text),/速度 XYZ/);
  await assert.rejects(velocity(frame(),'Ha/bohr'));
});

test('explicit user, unknown, header and mixed units never silently convert or combine',async()=>{
  assert.deepEqual(['bohr*au_t^-1','angstrom*fs^-1','Å/ps','m/s','Ha/bohr'].map(normalizeVelocityUnit),
    ['bohr/au_time','Å/fs','Å/ps','m/s','unknown']);
  const raw=await velocity();
  assert.deepEqual([raw.velocityUnit,raw.velocityUnitSource],['unknown','unknown']);
  const rawView=cp2kView(file(raw),[log],0);
  assert.equal(rawView.rows[0].potential,undefined);
  assert.equal(foundCurves(rawView.rows)[0].curves[0].unit,'单位未确认');
  const text=frame(5,', time=2.5, E=-1, unit=angstrom*fs^-1');
  const marked=await velocity(text);
  assert.deepEqual([marked.velocityUnit,marked.velocityUnitSource],['Å/fs','header']);
  const conflict=await velocity(text,'m/s');
  assert.equal(conflict.velocityUnitSource,'conflict');
  assert.equal(conflict.velocityIssues.unitConflict,1);
  const rejected=cp2kView(log,[file(conflict)],0);
  assert.equal(rejected.matches.get('vel.xyz').issues.unit,1);
  assert.equal(rejected.rows[0].maxSpeed,undefined);
  const mixed=await velocity(text+frame(6,', time=3, E=-1, velocity_unit=m/s'));
  assert.equal(mixed.velocityUnitSource,'conflict');
  assert.deepEqual(mixed.runs[0].rows.map(row=>row.velocityUnit),['Å/fs','m/s']);
  assert.equal(foundCurves(mixed.runs[0].rows).length,0);
  assert.deepEqual(mixed.runs[0].rows.map(row=>row.maxSpeed),[5,5]);
});

test('documented length/time aliases preserve explicit original evidence without coercion',async()=>{
  assert.deepEqual(['nm/ps','nm*ps^-1','[nm*ps^-1]','pm/fs','angstrom*au_t^-1','bohr/ps','m*fs^-1']
    .map(normalizeVelocityUnit),['nm/ps','nm/ps','nm/ps','pm/fs','Å/au_time','bohr/ps','m/fs']);
  const nm=frame(5,', time=2.5, E=-1, velocity_unit=nm/ps');
  const alt=frame(6,', time=3, E=-1, velocity_unit=[nm*ps^-1]');
  const data=await velocity(nm+alt,'nm/ps');
  const side=file(data);
  assert.deepEqual([data.velocityUnit,data.velocityUnitSource,data.velocityIssues.unsupportedUnit],['nm/ps','header',0]);
  assert.deepEqual(data.runs[0].rows.map(row=>[row.maxSpeed,row.rmsSpeed,row.refs.velocity.declaredUnit]),
    [[5,Math.sqrt(12.5),'nm/ps'],[5,Math.sqrt(12.5),'[nm*ps^-1]']]);
  assert.equal(foundCurves(data.runs[0].rows)[0].curves[0].unit,'nm/ps');

  const matched=cp2kView(log,[side],0);
  assert.deepEqual(matched.matches.get(side.key).matchCodes,['log','noStep']);
  assert.equal(matched.rows[0].maxSpeed,5);
  assert.equal(matched.detached[0],side);
  const independent=cp2kView(side,[log],0);
  assert.equal(independent.rows[1].maxSpeed,5);
  assert.equal(independent.rows[1].velocityUnit,'nm/ps');
  assert.equal(independent.rows[1].refs.velocity.line,5);
  const [raw]=readDat(cp2kDat(independent.rows,foundCurves(independent.rows)[0].curves,{segment:1}));
  assert.equal(raw['maxSpeed [nm/ps]'],'5');

  const result=cp2kTimeline([{caseName:'A',files:[log]},{caseName:'A',files:[side],offset:0}]);
  assert.deepEqual(result.rows.filter(row=>row.role===format).map(row=>row.velocityMatch),['noStep','noStep']);
  const paired=cp2kTimeline([{caseName:'A',files:[log,side]}]);
  assert.deepEqual(paired.rows.filter(row=>row.role===format).map(row=>row.velocityMatch),['log','noStep']);
  const disagreement=file(await velocity(nm,'m/s'));
  const pair=cp2kView(log,[disagreement],0);
  assert.deepEqual(pair.matches.get(disagreement.key).matchCodes,['unit']);
  assert.equal(pair.rows[0].maxSpeed,undefined);
  const mixed=file(await velocity(nm+frame(6,', time=3, velocity_unit=Å/fs')));
  assert.equal(cp2kView(log,[mixed],0).matches.get(mixed.key).issues.unit,2);
  assert.equal(foundCurves(cp2kView(mixed,[],0).rows).length,0);
});

test('unsupported explicit unit is reported separately from undeclared raw values',async()=>{
  const bad=['Ha/bohr','Å','force','X/ps','nm^2/ps','s/nm','nm/ps^2','NM/ps'];
  const frames=bad.map((unit,i)=>frame(i+10,', time=3, velocity_unit='+unit));
  for (const [i,text] of frames.entries()) {
    assert.equal(normalizeVelocityUnit(bad[i]),'unknown');
    await assert.rejects(velocity(text),/帧头单位不受支持或与速度量纲不符/);
  }
  const data=await velocity(frame()+frames.join(''));
  assert.deepEqual([data.velocityUnitSource,data.velocityIssues.unsupportedUnit,data.velocityIssues.invalid],
    ['unknown',bad.length,0]);
  assert.deepEqual(data.runs[0].rows.map(row=>[row.step,row.maxSpeed,row.velocityUnit]),[[5,5,'unknown']]);
  const view=cp2kView(file(data),[],0);
  const [raw]=readDat(cp2kDat(view.rows,foundCurves(view.rows)[0].curves,{segment:1}));
  assert.equal(raw['maxSpeed [单位未确认]'],'5');
  assert.equal(raw.velocity_unit_source,'unknown');
});

test('strict finite vectors, labels and counts; resync after bad frames; stable extreme RMS',async()=>{
  const bad=[frame(1,', time=1','NaN 4 0'),frame(2,', time=1','1e309 0 0'),frame(3,', time=1','1 2 3 4'),
    frame(4,', time=1').replace('He','2'),frame(5,', time=NaN'),frame(6,', E=1e309'),frame('9007199254740993'),
    '100001\ni = 8, time = 1\nHe 1 2 3\n','0\n','2\ni=9, E=-1\nHe 3 4 0\n'];
  const valid=frame(10,', time=1','3D+200 4E+200 0')+frame(11,', time=2','3e-200 4e-200 0')+frame(12,', time=3','0 0 0');
  const data=await velocity(bad.join('')+valid);
  const rows=data.runs[0].rows;
  assert.deepEqual(rows.map(row=>row.step),[10,11,12]);
  assert.equal(data.velocityIssues.invalid,bad.length);
  for (const [i,scale] of [1e200,1e-200].entries())
    assert.ok(Math.abs(rows[i].rmsSpeed/scale-Math.sqrt(12.5))<1e-12);
  assert.equal(rows[2].rmsSpeed,0);
  assert.equal(rows[2].velocityEnergy,undefined);
});

test('scan only complete records, preserve UTF-8 byte offsets and append a split CRLF exactly once',async()=>{
  const index=createCp2kIndexer({format});
  const prefix=frame(5,', time=2.5, unit=Å/fs').replaceAll('\n','\r\n');
  const second=frame(6,', time=3.0, unit=Å/fs').replaceAll('\n','\r\n');
  const first=await index.scan(input(prefix.slice(0,-1)));
  assert.equal(first.runs[0].rows.length,1);
  const partial=await index.scan(input(prefix+second.slice(0,-2)));
  assert.equal(partial.velocityIssues.incomplete,1);
  assert.equal(partial.runs[0].rows.length,1);
  const source=input(prefix+second);
  const full=await index.scan(source),ref=full.runs[0].rows[1].refs.velocity;
  assert.equal(first.runs[0].rows.length,1);
  assert.deepEqual([full.velocityIssues.incomplete,ref.line,ref.start,ref.end],[0,5,Buffer.byteLength(prefix),source.size]);
  assert.deepEqual((await readCp2kAtoms(source.read,ref,2))[0].vector,[0,0,0]);
  assert.deepEqual((await index.scan(source)).runs,full.runs);
  await assert.rejects(index.scan(input(prefix)),/截短/);
  const fresh=createCp2kIndexer({format});
  await assert.rejects(fresh.scan(input(second.slice(0,-4))),/速度 XYZ/);
  assert.equal((await fresh.scan(input(second))).runs[0].rows.length,1);
});

test('log stride and .ener fallback: measured times only, no position or force alias',async()=>{
  const md=file(await parseCp2k(input(mdHeader.join('\n')+mdRows.join('\n'))),'md.out');
  const side=file(await velocity(frame(),'m/s')),energy=file(await parseCp2k(input(energies)),'a.ener');
  const meta=md.data.runs[0].meta;
  assert.deepEqual([meta.files.velocities,meta.outputStride.velocities,meta.timestep],['vel.xyz',5,.5]);
  const snapshot=structuredClone(md);
  for (const [main,attached,kind] of [[md,[side,energy],'log'],[energy,[side],'ener'],
    [file(await parseCp2k(input(mdHeader.join('\n'))),'quiet'),[side,energy],'ener']]) {
    const result=cp2kView(main,attached,0);
    const [row]=result.rows;
    assert.deepEqual([row.maxSpeed,row.rmsSpeed,row.refs.velocity.source,row.velocityMatch],[5,Math.sqrt(12.5),side.key,kind]);
    assert.equal(result.columnSource(row,'maxSpeed'),side.name);
    assert.equal(result.matches.get(side.key).matched,1);
    assert.equal(result.velocityUnit,'m/s');
    assert.equal(result.forceUnit,undefined);
    assert.equal(row.trajectorySource,undefined);
    assert.equal(row.trajectoryEnergy,undefined);
  }
  assert.deepEqual(md,snapshot);
});

test('step uniqueness precedes nearest-time or energy selection on either side',async()=>{
  const side=file(await velocity());
  for (const [rows,code] of [
    [[{...sample,step:4}],'noStep'],[[{...sample,time:undefined}],'missingTime'],
    [[{...sample,time:2.501}],'time'],[[{...sample,potential:-1.1}],'energy'],[[{...sample,atomCount:3}],'atoms'],
    [[sample,{...sample,time:20}],'ambiguous']
  ]) {
    const main=reference(rows);
    const result=cp2kView(main,[side],0),status=result.matches.get(side.key);
    assert.deepEqual([status.matched,status.issues[code],status.matchCodes],[0,1,[code]],code);
    assert.equal(result.detached[0],side);
    assert.ok(result.rows.every(row=>!row.refs?.velocity));
    const timeline=cp2kTimeline([{caseName:'same',files:[side,main]}]);
    assert.equal(timeline.rows.find(row=>row.role===format).velocityMatch,code);
    assert.equal(timeline.sources[0].issues[code],1);
  }
  for (const [text,code,count] of [[frame(5,', E=-1'),'missingTime',1],
    [frame()+frame(5,', time=20, E=-1'),'ambiguous',2],[frame()+frame(2,', time=1, E=-1'),'segment',2]]) {
    const result=cp2kView(log,[file(await velocity(text))],0);
    assert.equal(result.matches.get(side.key).issues[code],count);
    assert.equal(result.rows[0].maxSpeed,undefined);
  }
  const merged=cp2kView(reference([{...sample,time:undefined}]),[reference([sample],'ener'),side],0);
  assert.equal(merged.matches.get(side.key).issues.missingTime,1,'must not borrow a time merged from .ener');
  const conflicting=reference([{...sample,potential:-2}],'ener');
  assert.equal(cp2kView(log,[conflicting,side],0).matches.get(side.key).issues.energy,1);
  const boundary=reference([{...sample,time:2.5005,potential:-1.00000019}]);
  assert.equal(cp2kView(boundary,[side],0).matches.get(side.key).matched,1);
  assert.equal(cp2kView(log,[{...side,run:1}],0).rows[0].maxSpeed,undefined);
});

function readDat(text) {
  const [header,...lines]=text.trimEnd().split('\n').filter(line=>!line.startsWith('#'));
  const fields=header.split('\t');
  return lines.map(line=>Object.fromEntries(line.split('\t').map((v,i)=>[fields[i],v])));
}
test('timeline keeps separate rows by segment, original clock and raw speed units in DAT',async()=>{
  const side=file(await velocity(frame()+frame(10,', time=5')+frame(15,', time=7.5')+frame(25,', E=-1'),'Å/fs'));
  const coverage=cp2kCoverage(side.data.runs[0].rows);
  assert.deepEqual([coverage.count,coverage.timed,coverage.cadence,coverage.missingWindows],[4,3,5,1]);
  const result=cp2kTimeline([{caseName:'A',files:[log,side]},{caseName:'A',files:[side]},
    {caseName:'B',files:[side,reference([sample],'ener')],offset:100}]);
  const speedRows=result.rows.filter(row=>row.role===format);
  assert.equal(speedRows.length,12);
  assert.deepEqual(speedRows.filter(row=>row.step===5).map(row=>row.velocityMatch),['log','noStep','ener']);
  assert.ok(speedRows.every(row=>row.trajectoryIndex===undefined));
  const rows=readDat(cp2kTimelineDat(result,['maxSpeed','rmsSpeed']));
  const third=rows.find(row=>row.segment==='3' && row.source_kind===format && row.step==='5');
  assert.deepEqual([third.raw_time_fs,third.timeline_fs,third.velocity_unit,third.velocity_unit_source,third.velocity_match,
    third.velocity_line,third.maxSpeed,+third.rmsSpeed],['2.5','102.5','Å/fs','user','ener','1','5',Math.sqrt(12.5)]);
  assert.equal(rows.find(row=>row.source_kind==='log').maxSpeed,'');
  assert.equal(rows.find(row=>row.step==='25').raw_time_fs,'');
  const view=cp2kView(log,[side],0);
  const curves=foundCurves(view.rows,view.forceUnit,view.velocityUnit).find(group=>group.key==='velocity').curves;
  const [data]=readDat(cp2kDat(view.rows,curves,{segment:1,mode:'steps'}));
  assert.deepEqual([data['maxSpeed [Å/fs]'],data.velocity_unit,data.velocity_match,data.velocity_line],['5','Å/fs','log','1']);
  assert.doesNotMatch(cp2kDat([sample],[{key:'potential'}]),/velocity_unit/);
  assert.doesNotMatch(cp2kTimelineDat(cp2kTimeline([{caseName:'legacy',files:[log]}]),['potential']),/velocity_unit/);
});

test('worker same-byte role/unit change replaces cached interpretation; append refresh is idempotent',async t=>{
  const old=globalThis.self;
  t.after(()=>{if (old) globalThis.self=old;else delete globalThis.self;});
  let bytes=Buffer.from(frame()),reply;
  globalThis.self={postMessage(message) {
    if ('chunk' in message) {
      const {offset,length,chunk}=message;
      queueMicrotask(()=>self.onmessage({data:{chunk,buffer:bytes.subarray(offset,offset+length)}}));
    } else if ('id' in message) reply=message;
  }};
  await import('../web/structure/cp2k-output-worker.mjs');
  const request=async(action,options)=>{
    reply=undefined;
    await self.onmessage({data:{action,id:1,size:bytes.length,mtime:1,...options}});
    return reply;
  };
  const initial=await request('open',{format:'trajectory'});
  const position=initial.value.data.runs[0].rows[0].trajectoryRef;
  const opts={format,velocityUnit:'m/s'};
  const next=await request('open',opts);
  assert.equal(next.value.mode,'replace');
  assert.equal(next.value.data.kind,format);
  assert.match((await request('geometry',{ref:position})).error,/速度不是坐标/);
  assert.equal((await request('open',opts)).value.mode,'cached');
  const changed=await request('open',{...opts,velocityUnit:'Å/ps'});
  assert.deepEqual([changed.value.mode,changed.value.data.velocityUnit],['replace','Å/ps']);
  bytes=Buffer.from(frame()+frame(6,', time=3.0').slice(0,-1));
  const partial=await request('open',{...opts,velocityUnit:'Å/ps'});
  assert.deepEqual([partial.value.mode,partial.value.data.velocityIssues.incomplete],['append',1]);
  bytes=Buffer.concat([bytes,Buffer.from('\n')]);
  const complete=await request('open',{...opts,velocityUnit:'Å/ps'});
  assert.deepEqual(complete.value.data.runs[0].rows.map(row=>row.step),[5,6]);

  const prefix=frame(5,', time=2.5, unit=m/s')+frame(10,', unit=m/s');
  const nextRun=frame(15,', time=1, unit=nm/ps');
  bytes=Buffer.from(prefix+nextRun.slice(0,-1));
  const pending=await request('open',{format});
  assert.deepEqual([pending.value.mode,pending.value.data.velocityIssues.incomplete],['replace',1]);
  bytes=Buffer.from(prefix+nextRun);
  const appended=await request('open',{format});
  const cached=await request('open',{format});
  const parsed=await velocity(prefix+nextRun);
  assert.deepEqual([appended.value.mode,cached.value.mode],['append','cached']);
  assert.deepEqual(appended.value.data,parsed);
  assert.deepEqual(cached.value.data,parsed);
  assert.equal(pending.value.data.runs.length,1);
  for (const n of [0,1,0]) {
    const view=cp2kView(file(cached.value.data),[],n);
    assert.equal(view.velocityUnit,n ? 'nm/ps' : 'm/s');
    assert.equal(view.fileUnitConflict,true);
  }
});

// Synthetic restart: an absent time cannot erase the last accepted clock.
test('velocity: last valid time survives missing clocks, append, cached scans and genuine restarts',async()=>{
  const at=(step,time,unit='m/s')=>frame(step,(time==null ? '' : ', time='+time)+', E=-1, unit='+unit);
  const target=reference([{...sample,step:15,time:1}]);
  for (const mid of [5,undefined]) {
    const prefix=at(5,2.5)+at(10,mid),last=at(15,1);
    const data=await velocity(prefix+last);
    assert.deepEqual(data.runs.map(run=>run.rows.map(row=>row.step)),[[5,10],[15]]);
    assert.equal(data.runs[0].rows[1].time,mid);
    assert.equal(data.runs[1].rows[0].refs.velocity.line,9);
    const view=cp2kView(target,[file(data)],0);
    assert.deepEqual(view.matches.get('vel.xyz').matchCodes,['segment','segment','segment']);
    assert.equal(view.rows[0].maxSpeed,undefined);
    const index=createCp2kIndexer({format});
    const prev=await index.scan(input(prefix+last.slice(0,-1)));
    assert.equal(prev.velocityIssues.incomplete,1);
    const source=input(prefix+last);
    assert.deepEqual(await index.scan(source),data);
    assert.deepEqual(await index.scan(source),data);
    assert.equal(prev.runs.length,1);
  }
  const allowed=await velocity(at(1,5)+at(2)+at(3)+at(4,5)+at(0)+at(1,1));
  assert.deepEqual(allowed.runs.map(run=>run.rows.map(row=>row.step)),[[1,2,3,4],[0,1]]);
  const multiple=await velocity(at(1,5)+at(2)+at(3)+at(4,2)+at(5,3));
  assert.deepEqual(multiple.runs.map(run=>run.rows.map(row=>row.step)),[[1,2,3],[4,5]]);
});

test('velocity: explicit selected-run evidence is distinct from whole-file diagnostics and automatic matching',async()=>{
  const at=(step,unit)=>frame(step,', time='+step/2+', E=-1'+(unit ? ', unit='+unit : ''));
  const main=reference([0,5,10].map(step=>({...sample,step,time:step/2})));
  const timeline=source=>cp2kTimeline([{caseName:'A',files:[main,source]}]);
  for (const unit of ['nm/ps','m/s',undefined]) {
    const first=at(5,'m/s')+at(10,'m/s'),second=at(0,unit)+at(5,unit);
    const data=await velocity(first+second),before=structuredClone(data);
    const idx=createCp2kIndexer({format});
    const one=await idx.scan(input(first));
    await idx.scan(input(first+second.slice(0,-2)));
    assert.deepEqual(await idx.scan(input(first+second)),data);
    assert.equal(one.velocityUnitSource,'header');
    assert.equal(data.velocityUnitSource,unit==='m/s' ? 'header' : 'conflict');
    const auto=cp2kView(main,[file(data)],0);
    assert.deepEqual(auto.matches.get('vel.xyz').matchCodes,Array(4).fill('segment'));
    assert.ok(auto.rows.every(row=>row.maxSpeed===undefined));
    const implicit=timeline(file(data)).sources[1];
    assert.deepEqual([implicit.matched,implicit.issues.segment],[0,2]);
    for (const n of [0,1,0]) {
      const side={...file(data),segment:n},expectedUnit=n ? unit ?? 'unknown' : 'm/s';
      const independent=cp2kView(side,[],n),result=timeline(side),source=result.sources[1];
      for (const entry of [independent,source]) {
        assert.equal(entry.velocityUnit,expectedUnit);
        assert.equal(entry.velocityUnitSource,expectedUnit==='unknown' ? 'unknown' : 'header');
        assert.equal(entry.fileUnitConflict,unit!=='m/s');
        assert.deepEqual(entry.fileVelocityIssues,data.velocityIssues);
        assert.equal(entry.velocityIssues.unitConflict,0);
      }
      const curves=foundCurves(independent.rows,undefined,independent.velocityUnit)[0].curves;
      assert.ok(curves.every(curve=>curve.unit===(expectedUnit==='unknown' ? '单位未确认' : expectedUnit)));
      const raw=readDat(cp2kDat(independent.rows,curves,{segment:n+1}));
      const dat=readDat(cp2kTimelineDat(result,['maxSpeed'])).filter(row=>row.source_kind===format);
      assert.equal(source.matched,2);
      assert.deepEqual(dat.map(row=>row.velocity_match),['log','log']);
      for (const group of [raw,dat]) {
        assert.deepEqual(group.map(row=>row.velocity_line),n ? ['9','13'] : ['1','5']);
        assert.ok(group.every(row=>row.velocity_unit===expectedUnit && row.velocity_unit_source===source.velocityUnitSource));
      }
    }
    assert.deepEqual(data,before);
  }
  for (const data of [await velocity(at(5,'nm/ps')+at(10,'m/s')),await velocity(at(5,'nm/ps')+at(10,'nm/ps'),'m/s'),
    await velocity(at(5,'m/s')+at(10))]) {
    const side={...file(data),segment:0};
    assert.equal(timeline(side).sources[1].issues.unit,2);
    assert.equal(cp2kView(main,[side],0).matches.get('vel.xyz').issues.unit,2);
  }
  const repeated=await velocity(at(5,'m/s')+at(5,'m/s')+at(0,'nm/ps'));
  assert.equal(timeline({...file(repeated),segment:0}).sources[1].issues.ambiguous,2);
  const unselected={...main,data:{kind:'log',runs:[...main.data.runs,...main.data.runs]}};
  const side=file(await velocity(at(5,'m/s')));
  assert.equal(cp2kTimeline([{files:[unselected,side]}]).sources[1].issues.segment,1);
});

const steps=(...values)=>values.map((step,i)=>({step,refs:{velocity:{line:1+4*i}}}));
const mdPlan=(stride,last='NO',level='HIGH')=>cp2kOutputSchedule(
  ['&MOTION',' &PRINT','  &VELOCITIES '+level,'   ADD_LAST '+last,'   &EACH','    MD '+stride,'   &END EACH',
   '  &END VELOCITIES',' &END PRINT','&END MOTION',''].join('\n')).find(item=>item.name==='速度轨迹');
test('velocity cadence uses actual original lines and compact intervals without inventing missing frames',()=>{
  const plan=mdPlan(5);
  const check=velocityCadence(steps(0,5,10,25,30),{plan});
  assert.deepEqual([check.source,check.declared,check.observed,check.stride,check.missingWindows,check.missingPoints],
    ['declared',5,5,5,1,2]);
  assert.deepEqual(check.anomalies,[{reason:'gap',fromStep:10,toStep:25,fromLine:9,toLine:13,delta:15,
    firstMissing:15,lastMissing:20,missingPoints:2}]);
  const giant=velocityCadence(steps(5,500000000005),{plan});
  assert.equal(giant.missingPoints,99999999999);
  assert.equal(giant.anomalies.length,1);
  assert.deepEqual(velocityCadence(steps(40,45,50),{plan}).anomalies,[]);
  const measured=velocityCadence(steps(0,5,10,25,30));
  assert.deepEqual([measured.source,measured.observed,measured.missingPoints],['observed',5,2]);
  for (const values of [[],[5],[1,30],[0,5,15],[0,5,10,20,30]]) {
    const report=velocityCadence(steps(...values));
    assert.deepEqual([report.source,report.missingPoints],['insufficient',0]);
  }
});

test('velocity cadence separates duplicate, nonmultiple, optional last, disabled and conflicting evidence',()=>{
  const plan=mdPlan(5);
  const cases=[
    [steps(0,5,10,10,15),plan,'duplicate'],
    [steps(0,5,10,15,22),plan,'irregular'],
    [steps(0,5,10,15,21),mdPlan(5,'SYMBOLIC'),'addLast'],
    [steps(0,5,10,12),mdPlan(5,'NUMERIC'),'addLast'],
    [steps(0,5,7,10),mdPlan(5,'NUMERIC'),'irregular'],
    [steps(0,5,10,0,5),plan,'reset'],
    [steps(0,5,NaN,10),plan,'invalid']
  ];
  for (const [rows,selected,reason] of cases) {
    const result=velocityCadence(rows,{plan:selected});
    assert.equal(result.anomalies[0].reason,reason);
    assert.deepEqual([result.missingWindows,result.missingPoints],[0,0]);
  }
  for (const [selected,reason] of [[mdPlan(5,'NO','OFF'),'off'],[mdPlan(0,'NUMERIC'),'zero'],
    [{each:[...plan.each,...mdPlan(10).each]},'conflict'],[mdPlan(10),'conflict'],[{each:[{kind:'MD',steps:1.5}]},'invalid']]) {
    const result=velocityCadence(steps(0,5,10,25,30),{plan:selected});
    assert.deepEqual([result.reason,result.missingPoints,result.stride],[reason,0,null]);
  }
  const rows=steps(0,5,20,25);
  rows.forEach((row,i)=>row.segment=i<2 ? 1 : 2);
  assert.deepEqual(velocityCadence(rows,{plan}).anomalies.map(item=>item.reason),['reset']);
  const rollback=steps(0,5,20);
  rollback[0].time=1;rollback[1].time=null;rollback[2].time=.5;
  assert.deepEqual(velocityCadence(rollback,{plan}).anomalies.map(item=>item.reason),['reset']);
});

test('switching from the log to .ener retains the same original velocity evidence, including DAT',async()=>{
  const vel=file(await velocity(frame(),'m/s')),ener=file(await parseCp2k(input(energies)),'series.ener');
  const chart=[{key:'maxSpeed',unit:'m/s'}];
  for(const [rows,code,meta] of [
    [[sample],'log'],[[{...sample,time:undefined}],'missingTime'],[[sample,sample],'ambiguous'],
    [[{...sample,time:5}],'time'],[[{...sample,potential:2}],'energy'],[[sample],'atoms',{conflictingHeader:true}]
  ]){
    const main=reference(rows,'log',meta),before=structuredClone([main,ener,vel]);
    const timeline=cp2kTimeline([{caseName:'sources',files:[main,ener,vel]}]);
    assert.equal(timeline.rows.find(r=>r.role===format).velocityMatch,code);
    for(const view of [cp2kView(main,[ener,vel],0),cp2kView(ener,[vel,main],0)]){
      const status=view.matches.get(vel.key);
      assert.deepEqual(status.matchCodes,[code]);
      const dat=cp2kDat(view.rows,chart,{segment:1});
      const [header,...data]=dat.split('\n').filter(s=>s&&!s.startsWith('#')).map(s=>s.split('\t'));
      for(const record of data){
        const fields=['maxSpeed [m/s]','velocity_match','velocity_line'].map(k=>record[header.indexOf(k)]);
        assert.deepEqual(fields,code==='log'?['5','log','1']:['','','']);
      }
      assert.equal(view.rows[0].maxSpeed,code==='log'?5:undefined);
      assert.equal(view.rows[0].refs?.velocity?.line,code==='log'?1:undefined);
    }
    assert.deepEqual([main,ener,vel],before);
  }
  assert.deepEqual(cp2kView(ener,[vel],0).matches.get(vel.key).matchCodes,['ener']);
});
test('an unresolved companion run cannot bypass a conflict, irrespective of the display order',async()=>{
  const vel=file(await velocity(frame(),'m/s'));
  const split=file(await parseCp2k(input(energies+'5 9 0.1 25 -1 -0.9 1\n')),'split.ener');
  assert.equal(split.data.runs.length,2);
  for(const [segment,code] of [[undefined,'segment'],[0,'log'],[1,'time'],[99,'segment']]){
    const source={...split,segment};
    const view=cp2kView(log,[source,vel],0);
    const timeline=cp2kTimeline([{caseName:'runs',files:[log,source,vel]}]);
    assert.equal(timeline.rows.find(row=>row.role===format).velocityMatch,code);
    assert.deepEqual(view.matches.get(vel.key).matchCodes,[code]);
    assert.equal(view.rows[0].maxSpeed,code==='log'?5:undefined);
    if(segment===0||segment===1){
      const swapped=cp2kView(split,[{...log,run:segment},{...vel,run:segment}],segment);
      assert.deepEqual(swapped.matches.get(vel.key).matchCodes,[code]);
    }
  }
  assert.equal(cp2kView(log,[{...split,run:1},vel],0).rows[0].maxSpeed,5);
  const other={...split,data:{...split.data,kind:'cell'}};
  assert.equal(cp2kView(log,[other,vel],0).rows[0].maxSpeed,5);
});
