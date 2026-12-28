import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {openVaspStream} from '../web/structure/vasp-stream.mjs';
import {openCp2kPdbStream} from '../web/structure/cp2k-pdb.mjs';
import {applyLammpsSettings} from '../web/structure/lammps-settings.mjs';
import {trajectoryClock,clockRecord,clockPageSize,readClockRange} from '../web/structure/trajectory-clock.mjs';
import {observedTimeline,exactTimePairs,physicalTimeDat} from '../web/structure/trajectory-alignment.mjs';

const xyz=title=>'1\n'+title+'\nHe 0 0 0\n';
const ext=(step,t)=>xyz('Properties=species:S:1:pos:R:3 step='+step+(t===undefined?'':' time_fs='+t));
const dump=(step,time,style='')=>(style?'ITEM: UNITS\n'+style+'\n':'')+
  (time===undefined?'':'ITEM: TIME\n'+time+'\n')+'ITEM: TIMESTEP\n'+step+'\nITEM: NUMBER OF ATOMS\n1\n'+
  'ITEM: BOX BOUNDS pp pp pp\n0 8\n0 8\n0 8\nITEM: ATOMS id type x y z\n1 1 1 2 3\n';
const pdb=(step,t)=>'REMARK    Step '+step+', time = '+t+', E = -1\n'+
  'ATOM      1 H                    2.150   2.500   2.500  0.00  0.00           H\nEND\n';
const xdat='test\n1\n4 0 0\n0 4 0\n0 0 4\nSi\n1\nDirect configuration= 1\n0 0 0\nDirect configuration= 5\n0 0 0\n';
async function stream(text,format) {
  const bytes=new TextEncoder().encode(text),previews=[];
  let reads=0;
  const open=format==='cp2k-pdb'?openCp2kPdbStream:format==='xdatcar'?openVaspStream:openMdStream;
  const source=await open({format,size:bytes.length,scanRead:(i,n)=>bytes.slice(i,i+n),
    read(i,n){reads++;return bytes.slice(i,i+n);},indexed:s=>previews.push(s)});
  return {source,previews,reads:()=>reads};
}
function inspect(source,options={}) {
  return observedTimeline({side:'A',count:source.count,segments:source.getLammpsSegments?.(),
    read:()=>assert.fail('A complete clock index must not load coordinates'),
    readClocks:(i,n)=>structuredClone(readClockRange(source,i,n)),...options});
}
const cases=[
  ['extxyz',ext(0,0)+ext(5,2.5)+ext(9,4.5)],
  ['xyz',xyz('i = 1, time = 1.5D+00, E = -1')+xyz('i = 2, time = 1.75, E = -2')],
  ['lammps-dump',dump(1,.001,'metal')+dump(2,.002)+dump(3,.004)],
  ['cp2k-pdb',pdb(1,1)+pdb(2,1.75)],
  ['xdatcar',xdat]
];
for (const [format,text] of cases) test(format+' clocks agree with decoded frames and do not expose coordinates',async()=>{
  const {source,previews,reads}=await stream(text,format);
  const options=format==='xdatcar'?{clock:'step',dt:.5}:{};
  for (const s of [source,parseStructure(text,format==='cp2k-pdb'?'pdb':format)]) {
    const before=reads(),rows=readClockRange(s,0,s.count);
    const actual=await inspect(s,options);
    assert.equal(reads(),before);
    for (const [i,row] of rows.entries()) {
      const frame=await s.getFrame(i);
      assert.deepEqual(trajectoryClock(row),trajectoryClock(frame));
      assert.ok(Object.keys(row).every(k=>['step','time','timeFs','lammps','sourceUnits','units'].includes(k)));
      row.step=999;
      assert.notEqual(s.clockAt(i).step,999);
    }
    const reference=await inspect(s,{...options,readClocks:undefined,read:i=>s.getFrame(i)});
    assert.deepEqual(actual,reference);
    assert.equal(physicalTimeDat(exactTimePairs(actual,reference)),physicalTimeDat(exactTimePairs(reference,reference)));
    if (format==='xdatcar') await assert.rejects(inspect(s),/没有可用/);
  }
  for (const preview of previews) {
    assert.equal(preview.clockAt(preview.count),undefined);
    assert.throws(()=>readClockRange(preview,preview.count-1,2),RangeError);
  }
});

test('time pages are bounded, exact, immutable on return and avoid even the first preview read',async()=>{
  const count=clockPageSize*2+1,calls=[];
  const {source,reads}=await stream(Array.from({length:count},(_,i)=>ext(i,i*.25)).join(''),'extxyz');
  const before=reads();
  const a=await inspect(source,{readClocks(i,n){calls.push([i,n]);return readClockRange(source,i,n);}});
  assert.deepEqual(calls,[[0,256],[256,256],[512,1]]);
  assert.equal(a.rows.at(-1).fs,128);
  assert.equal(reads(),before);
  for (const [i,n] of [[-1,1],[1.5,2],[0,-1],[0,0],[0,Infinity],[0,257],[count,1]]) {
    assert.throws(()=>readClockRange(source,i,n),RangeError);
  }
  assert.equal(readClockRange({count:1},0,1),null);
  let requested=0;
  const fallback=await inspect(source,{readClocks(){requested++;return null;},read:i=>source.getFrame(i)});
  assert.deepEqual(fallback,a);
  assert.equal(requested,1);
  for (const value of [null,[],[{step:1}],Array(256),undefined]) {
    await assert.rejects(inspect(source,{readClocks:(i,n)=>i?value:readClockRange(source,i,n)}),/A 帧 257.*不完整/);
  }
  const stop=new AbortController();
  const pending=inspect(source,{signal:stop.signal,readClocks:()=>new Promise(()=>{})});
  stop.abort(new Error('clock test cancelled'));
  await assert.rejects(pending,/clock test cancelled/);
});

test('clock pages preserve missing samples and a frame-257 LAMMPS unit and time reset',async()=>{
  const count=260, calls=[];
  // Missing samples on either side of an otherwise continuous clock must
  // not hide a restart at the first frame of the second page.
  const crlf=frame=>Array.from({length:count},(_,i)=>frame(i)).join('').replaceAll('\n','\r\n');
  const extText=crlf(i=>ext(i,i===254 ? undefined : i));
  const {source:xyzSource,reads:xyzReads}=await stream(extText,'extxyz');
  const beforeXyz=xyzReads();
  const xyzResult=await inspect(xyzSource,{
    readClocks(i,n){calls.push([i,n]);return readClockRange(xyzSource,i,n);}
  });
  assert.deepEqual(calls,[[0,256],[256,4]]);
  assert.equal(xyzReads(),beforeXyz);
  assert.deepEqual(xyzResult.rows.slice(253,258).map(row=>[row.step,row.fs]),[
    [253,253],[254,undefined],[255,255],[256,256],[257,257]
  ]);
  assert.match(physicalTimeDat(exactTimePairs(xyzResult,xyzResult)),/A\t255\t254\t\t\t/);
  for (const index of [254,255,256,257]) {
    const indexed=readClockRange(xyzSource,index,1)[0];
    assert.deepEqual(trajectoryClock(indexed),trajectoryClock(await xyzSource.getFrame(index)));
  }

  const resetText=crlf(i=>ext(i,i===255 ? undefined : i>=256 ? i-256 : i));
  const {source:resetSource,reads:resetReads}=await stream(resetText,'extxyz');
  const beforeReset=resetReads();
  await assert.rejects(inspect(resetSource),/A 帧 257.*断点/);
  assert.equal(resetReads(),beforeReset);
  await assert.rejects(inspect(resetSource,{readClocks:undefined,read:i=>resetSource.getFrame(i)}),/A 帧 257.*断点/);

  const dumpText=crlf(i=>dump(i,i===255 ? undefined : i===256 ? 1 : i,
    i===0 ? 'metal' : i===256 ? 'real' : ''));
  const {source:dumpSource,reads:dumpReads}=await stream(dumpText,'lammps-dump');
  const beforeDump=dumpReads();
  assert.deepEqual(dumpSource.getLammpsSegments().map(({start,end,units})=>({start,end,units})),[
    {start:0,end:255,units:'metal'}, {start:256,end:259,units:'real'}
  ]);
  const dumpCalls=[];
  await assert.rejects(inspect(dumpSource,{
    readClocks(i,n){dumpCalls.push([i,n]);return readClockRange(dumpSource,i,n);}
  }),/A 帧 257.*断点/);
  assert.deepEqual(dumpCalls,[[0,256],[256,4]]);
  assert.equal(dumpReads(),beforeDump);
  assert.deepEqual(readClockRange(dumpSource,253,5).map(row=>{
    const fs=trajectoryClock(row).fs;return [row.step,Number.isFinite(fs)?fs:undefined];
  }),[
    [253,253000],[254,254000],[255,undefined],[256,1],[257,257]
  ]);
  for (const index of [254,255,256,257]) {
    const indexed=readClockRange(dumpSource,index,1)[0];
    assert.deepEqual(trajectoryClock(indexed),trajectoryClock(await dumpSource.getFrame(index)));
  }
});

test('missing times, origins, restarts and units follow the original clock rules',async()=>{
  const {source}=await stream(ext(0,0)+ext(2)+ext(3,6),'extxyz');
  assert.deepEqual((await inspect(source)).rows.map(x=>x.fs),[0,undefined,6]);
  for (const [text,reason] of [[ext(0,2)+ext(1)+ext(2,1),/断点/],
      [ext(0,0)+xyz('i = 1, time = 1, E = -1'),/来源发生变化/],
      [ext(0)+ext(1,2),/首帧/]]) {
    await assert.rejects(inspect((await stream(text,'xyz')).source,{elapsed:true}),reason);
  }
  for (const style of ['','real','metal','lj']) {
    const {source:s}=await stream(dump(0,0,style)+dump(2,1),'lammps-dump');
    const companion={units:'metal'};
    const expected=trajectoryClock(applyLammpsSettings(await s.getFrame(1),{companion}));
    assert.deepEqual(trajectoryClock(s.clockAt(1),companion.units),expected);
    if (style==='lj') await assert.rejects(inspect(s,{companionUnits:'metal'}),/没有可用/);
    else assert.equal((await inspect(s,{companionUnits:'metal'})).rows[1].fs,style==='real'?1:1000);
    if (!style) await assert.rejects(inspect(s),/没有可用/);
  }
  const restarted=(await stream(dump(1,1,'real')+dump(2,2,'real'),'lammps-dump')).source;
  await assert.rejects(inspect(restarted),/断点/);
});

test('LAMMPS adjusted and log clocks retain their fallback units and source priority',()=>{
  for (const frame of [
    {lammps:true,units:'native',time:1,lammpsTimeUnits:'metal'},
    {lammps:true,lammpsLogTime:2,lammpsLogUnits:'real'},
    {lammps:true,sourceUnits:'metal',time:.003,lammpsLogTime:10,lammpsLogUnits:'real'},
    {lammps:true,units:'angstrom',time:1,lammpsTimeUnits:'real'}
  ]) {
    for (const units of [undefined,'metal','real']) {
      assert.deepEqual(trajectoryClock(clockRecord(frame),units),trajectoryClock(frame,units));
    }
  }
});

test('worker clocks switch with the file, refuse oversized pages, and defer linked frames to the full reader',async t=>{
  const previous=globalThis.self;
  t.after(()=>{if(previous===undefined)delete globalThis.self;else globalThis.self=previous;});
  let id=0,reply;
  globalThis.self={postMessage(message){reply=structuredClone(message);}};
  await import('../web/structure/worker.mjs?clock-index');
  async function request(action,data) {
    reply=undefined;
    await self.onmessage({data:{id:++id,action,...data}});
    assert.equal(reply.id,id);
    if (reply.error) throw Error(reply.error);
    return reply.value;
  }
  const clocks=(start=0,length=2)=>request('clockRange',{start,length});
  for (const start of [5,200]) {
    const text=ext(0,start)+ext(2,start+1);
    assert.equal((await request('open',{format:'extxyz',text})).count,2);
    assert.deepEqual(await clocks(),[{step:0,timeFs:start},{step:2,timeFs:start+1}]);
    assert.deepEqual(await clocks(1,1),[{step:2,timeFs:start+1}]);
    await assert.rejects(clocks(0,257),/Invalid trajectory clock range/);
    await assert.rejects(clocks(1,2),/Invalid trajectory clock range/);
  }
  const text=xyz('i = 0, time = 1, E = -1')+xyz('i = 2, time = 2, E = -2');
  await request('open',{format:'xyz',text,cellFocus:{ordinal:0,step:0}});
  assert.equal(await clocks(),null);
  assert.deepEqual(await request('networkSegments'),[]);
  assert.equal((await request('frame',{index:1})).atoms.length,1);
  await request('open',{format:'xyz',text});
  const [run]=await request('networkSegments');
  assert.deepEqual([run.start,run.end,run.continuityBreaks],[0,1,[]]);
  assert.deepEqual(await clocks(),[{step:0,time:1},{step:2,time:2}]);
});
