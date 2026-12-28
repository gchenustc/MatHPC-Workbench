import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {trajectoryClock} from '../web/structure/trajectory-clock.mjs';
import {observedTimeline} from '../web/structure/trajectory-alignment.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {writeXyz} from '../web/structure/md.mjs';
import {continuityPlan} from '../web/structure/trajectory-continuity.mjs';
import {scanSolventShell,shellDat} from '../web/structure/solvent-shell.mjs';
import {trajectoryEvents,trajectorySegments,trajectoryEventDat,eventStructureRows} from '../web/structure/trajectory-events.mjs';

const options={start:0,end:3,clock:'frame',dwell:1,assumeOrder:true,periodic:false};
const event={...options,kind:'distance',ids:['1','2'],near:2.8,far:3.2};
const shell={...options,center:'1',element:'O',inner:2.8,outer:3.2};
const xyz=times=>parseStructure(times.map((time,i)=>
    '2\ni = '+i+', time = '+time+', E = -1\nNa 0 0 0\nO '+(i<2?4:2)+' 0 0\n').join(''),'xyz');
const dump=(distances,steps,times,starts=[])=>parseStructure(distances.map((d,i)=>
    (!i||starts.includes(i)?'ITEM: UNITS\nmetal\n':'')+
    'ITEM: TIME\n'+times[i]+'\nITEM: TIMESTEP\n'+steps[i]+
    '\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
    'ITEM: ATOMS id element x y z\n1 Na 0 0 0\n2 O '+d+' 0 0\n').join(''),'lammps-dump');

test('a new LAMMPS run cannot create a bond even with increasing steps and clocks',async()=>{
    const p=dump([4,4,2,2,4,4],[0,1,2,3,4,5],[0,.001,.002,.003,.004,.005],[2]);
    const segments=p.getLammpsSegments();
    assert.deepEqual(segments.map(s=>s.start),[0,2]);
    for(const clock of ['frame','step']){
        const result=await trajectoryEvents(i=>p.getFrame(i),{...event,end:5,clock,dt:1},{segments});
        assert.deepEqual(result.events.map(e=>[e.start.index,e.confirmed.index]),[[4,5]]);
        const [first,second]=trajectorySegments(result);
        assert.deepEqual(first.rows.map(r=>r.index),[0,1]);
        assert.deepEqual(eventStructureRows(second,second.events[0]).map(r=>r.index),[3,4,5]);
        const dat=trajectoryEventDat({...result,...second});
        assert.deepEqual(dat.trim().split('\n').slice(2).map(line=>Number(line.split('\t')[0])),[3,4,5,6]);
    }
});

test('ordinal plots split at equal steps, non-increasing physical times and explicit segment identity',async()=>{
    for(const [steps,times] of [
        [[0,1,1,2],[0,.001,.002,.003]],
        [[0,1,2,3],[0,.001,.001,.003]],
        [[0,1,2,3],[0,.001,0,.001]]
    ]){
        const p=dump([4,4,2,2],steps,times);
        const result=await trajectoryEvents(i=>p.getFrame(i),event);
        assert.deepEqual(result.rows.map(r=>r.segment),[1,1,2,2]);
        assert.equal(result.events.length,0);
    }
    const p=xyz([0,.1,.2,.3]);
    const result=await trajectoryEvents(i=>({...p.getFrame(i),segmentId:i<2?3:4}),event);
    assert.equal(result.events.length,0);
    assert.deepEqual(result.rows.map(r=>r.segment),[1,1,2,2]);
});

test('a 0.1 fs dwell at 0.2–0.3 fs is inclusive; 0.0999999 fs does not qualify',async()=>{
    for(const [last,expected] of [['3D-1',1],['0.2999999',0]]){
        const p=xyz([0,.1,.2,last]),read=i=>p.getFrame(i);
        const result=await trajectoryEvents(read,{...event,clock:'cp2k',dwell:.1});
        assert.equal(result.events.length,expected);
        if(expected)assert.deepEqual([result.events[0].start.index,result.events[0].confirmed.index],[2,3]);
        const {runs}=await scanSolventShell(read,{...shell,clock:'recorded',dwell:.1});
        assert.equal(runs[0].events.filter(e=>e.status==='confirmed').length,expected);
    }
});

test('ExtXYZ source time is independent of velocity units and never an implicit CP2K comment',async()=>{
    const ext=(t,i=0,extra='')=>'2\nProperties=species:S:1:pos:R:3 step='+i+' '+extra+
        (t==null?'':' time_fs='+t)+'\nNa 0 0 0\nO '+(i<2?4:2)+' 0 0\n';
    const p=parseStructure([0,.1,.2,'3D-1'].map((t,i)=>ext(t,i)).join(''),'xyz'),read=i=>p.getFrame(i);
    assert.deepEqual(trajectoryClock(read(3)),{step:3,raw:.3,fs:.3,origin:'ExtXYZ'});
    const result=await trajectoryEvents(read,{...event,clock:'source',dwell:.1});
    assert.deepEqual(result.rows.map(r=>r.time),[0,.1,.2,.3]);
    assert.equal(result.events.length,1);
    const cp=xyz([0,.1,.2,.3]);
    const mixed=await trajectoryEvents(i=>i===3?cp.getFrame(i):read(i),{...event,clock:'source',dwell:.1});
    assert.deepEqual(mixed.rows.map(r=>r.segment),[1,1,1,2]);
    assert.equal(mixed.events.length,0);
    await assert.rejects(trajectoryEvents(read,{...event,clock:'cp2k'}),/第 1 帧/);
    const {runs}=await scanSolventShell(read,{...shell,clock:'recorded',dwell:.1});
    assert.equal(runs[0].events.filter(e=>e.status==='confirmed').length,1);
    const quoted=parseStructure(ext(2.5,10,'title="i = 8, time = 9, E = 1"'),'xyz').getFrame(0);
    assert.deepEqual(trajectoryClock(quoted),{step:10,raw:2.5,fs:2.5,origin:'ExtXYZ'});
    for(const t of ['NaN','1e999','""','0x10','invalid'])
        assert.throws(()=>parseStructure(ext(t),'xyz'),/time_fs/);
    assert.throws(()=>parseStructure(ext(1,1,'TIME_FS=0'),'xyz'),/Duplicate ExtXYZ time_fs/);
    // The old header may survive as quoted prose, but cannot restore a removed timestamp.
    for(const t of [undefined,null,NaN]){
        const restored=parseStructure(writeXyz({...read(1),timeFs:t},'extxyz'),'xyz').getFrame(0);
        assert.equal(restored.timeFs,undefined);
        assert.equal(trajectoryClock(restored).fs,undefined);
    }
    assert.equal(trajectoryClock(parseStructure('1\ntime_fs=4\nHe 0 0 0\n','xyz').getFrame(0)).fs,undefined);
    assert.equal(trajectoryClock({...read(1),lammps:true,time:2,sourceUnits:'metal'}).fs,2000);
    const gap=parseStructure([10,null,9,11].map((t,i)=>ext(t,i)).join(''),'xyz');
    const plan=continuityPlan({start:0,end:3});
    assert.deepEqual([0,1,2,3].map(i=>plan.observe(gap.getFrame(i),i)),[undefined,null,'time',null]);
    assert.deepEqual((await trajectoryEvents(gap.getFrame,event)).rows.map(r=>r.segment),[1,1,2,2]);
});

test('a missing or malformed CP2K field is not zero fs; explicit ordinal mode still works',async()=>{
    for(const bad of ['','   ','0x10','+','1D','1e999']){
        const p=xyz([0,bad,.2,.3]),read=i=>p.getFrame(i);
        await assert.rejects(scanSolventShell(read,{...shell,clock:'recorded'}),e=>e.reason==='time'&&/Frame 2/.test(e.english));
        await assert.rejects(trajectoryEvents(read,{...event,clock:'cp2k'}),/第 2 帧/);
        assert.equal((await trajectoryEvents(read,event)).rows.length,4);
        assert.equal((await scanSolventShell(read,shell)).runs.length,1);
    }
});

test('a blank time cannot hide a reset or duplicate; measured times and source rows stay untouched',async()=>{
    for(const [next,split] of [[0,true],[10,true],[12,false]]){
        const s=parseStructure([10,' ',next,next+1,next+2,next+3].map((time,i)=>
            '2\ni = '+i+', time = '+time+', E = -1\nNa 0 0 0\nO '+[4,4,2,2,4,4][i]+' 0 0\n').join(''),'xyz');
        const read=i=>s.getFrame(i);
        const e=await trajectoryEvents(read,{...event,end:5});
        const {runs}=await scanSolventShell(read,{...shell,end:5});
        assert.equal(e.rows[1].raw,undefined);
        assert.equal(runs[0].rows[1].raw,undefined);
        assert.deepEqual(e.rows.map(row=>row.segment),split?[1,1,2,2,2,2]:[1,1,1,1,1,1]);
        assert.deepEqual(e.events.map(item=>item.start.index),split?[4]:[2,4]);
        assert.deepEqual(runs.map(run=>run.mean),split?[null,null]:[2]);
        if(split){
            assert.equal(runs[1].reason,'time');
            assert.equal(runs[1].intervals[0].left,true);
        }
        await assert.rejects(trajectoryEvents(read,{...event,clock:'cp2k'}),/第 2 帧/);
        await assert.rejects(scanSolventShell(read,{...shell,clock:'recorded'}),{reason:'time'});
    }
});

test('a prior run cannot supply evidence after a boundary; indexed LAMMPS ties survive gaps',async()=>{
    const empty=xyz([10,' ',0,1]);
    const cut={segments:[{start:0,end:0},{start:1,end:3}]};
    const first=await trajectoryEvents(i=>empty.getFrame(i),event,cut);
    assert.deepEqual(first.rows.map(r=>r.segment),[1,2,2,2]);
    const p=parseStructure([.01,null,.01,.011].map((time,i)=>(i?'':'ITEM: UNITS\nmetal\n')+
        (time===null?'':'ITEM: TIME\n'+time+'\n')+'ITEM: TIMESTEP\n'+i+
        '\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
        'ITEM: ATOMS id element x y z\n1 Na 0 0 0\n2 O '+(i<2?4:2)+' 0 0\n').join(''),'lammps-dump');
    const meta={segments:p.getLammpsSegments()},read=i=>p.getFrame(i);
    assert.deepEqual(meta.segments[0].continuityBreaks,[2]);
    // Start after the last clock sample; only the compact index knows the repeat.
    const result=await trajectoryEvents(read,{...event,start:1},meta);
    assert.deepEqual(result.rows.map(r=>r.segment),[1,2,2]);
    const {runs}=await scanSolventShell(read,{...shell,start:1},meta);
    assert.deepEqual(runs.map(run=>run.rows.length),[1,2]);
});

test('event coordination, binding and release include only numerical ties at either threshold',async()=>{
    for(const [x,y,inShell] of [[0,2.8,1],[.3,3.1,1],[.3,3.1000000001,0]]){
        const read=i=>({step:i,units:'angstrom',explicitIds:true,atoms:[
            {id:1,element:'Na',position:[x,0,0]},{id:2,element:'O',position:[i<2?4:y,0,0]}]});
        const e=await trajectoryEvents(read,event);
        const c=await trajectoryEvents(read,{...event,ids:['1'],kind:'coordination',element:'O',cutoff:2.8});
        assert.equal(e.events.length,inShell);
        assert.equal(c.rows.at(-1).value,inShell);
    }
    for(const [end,expected] of [[3.3,1],[3.2999999999,0]]){
        const read=i=>({step:i,units:'angstrom',explicitIds:true,atoms:[
            {id:1,element:'Na',position:[.1,0,0]},{id:2,element:'O',position:[i<2?2:end,0,0]}]});
        assert.equal((await trajectoryEvents(read,event)).events.length,expected);
    }
});

test('transfer checks both sides, preserving the undecided band',async()=>{
    for(const [h,expected] of [[1.2,1],[1.1999999999,0]]){
        const read=i=>({step:i,units:'angstrom',explicitIds:true,atoms:[
            {id:1,element:'O',position:[-.35,0,0]},{id:2,element:'H',position:[i<2 ? .65 : h,0,0]},
            {id:3,element:'O',position:[2.45,0,0]}]});
        const e=await trajectoryEvents(read,{...event,kind:'transfer',ids:['1','2','3'],near:1.25,far:1.55});
        assert.equal(e.events.length,expected);
        if(expected)assert.equal(e.events[0].kind,'转移到受体');
    }
    const read=i=>({step:i,units:'angstrom',explicitIds:true,atoms:[
        {id:1,element:'Na',position:[0,0,0]},{id:2,element:'O',position:[i<2?2:1+Number.EPSILON,0,0]}]});
    assert.equal((await trajectoryEvents(read,{...event,near:1,far:1+2*Number.EPSILON})).events.length,0);
});

test('public SPC/E geometry: local coordination and angle across an oblique cell',async()=>{
    // NIST SPC/E, rigid molecule and cell 4; the two placements are synthetic.
    // https://www.nist.gov/mml/csd/chemical-informatics-group/spce-water-reference-calculations-non-cuboid-cell-10a-cutoff
    const c=[18,0,18*Math.sqrt(3)],angle=109.47*Math.PI/180;
    const read=i=>({step:i,units:'angstrom',explicitIds:true,cell:[[36,0,0],[0,36,0],c],pbc:[true,true,true],atoms:[
        {id:1,element:'O',position:[0,0,0]},
        {id:2,element:'H',position:[i?18:0,1,i?c[2]:0]},
        {id:3,element:'H',position:[0,Math.cos(angle),Math.sin(angle)]}]});
    const base={...event,end:1,periodic:true};
    const cns=await trajectoryEvents(read,{...base,kind:'coordination',ids:['1'],element:'H',cutoff:1});
    const angles=await trajectoryEvents(read,{...base,kind:'angle',ids:['2','1','3']});
    assert.deepEqual(cns.rows.map(r=>r.value),[2,2]);
    for(const row of angles.rows)assert.ok(Math.abs(row.value-109.47)<1e-10);
});

const longRun=(clock=()=>'',first=1e12)=>parseStructure([4,4,2,2,4,4].map((x,i)=>
    '3\nProperties=species:S:1:pos:R:3:id:I:1 step='+(first+i)+' '+clock(i)+
    '\nNa 0 0 0 1\nO '+x+' 0 0 2\nH '+(x===4?3:.4)+' 0 0 3\n').join(''),'extxyz');
const crossings=rows=>rows.map(x=>[x.start.index,x.confirmed.index]);

test('long runs measure shell visits, sustained contacts and DAT by elapsed time, not rounded absolute times',async()=>{
    for(const [clock,dt] of [['source',.1],['step',.1],['step',.123456],['step',.3333333]]){
        const s=longRun(i=>clock==='source'?'time_fs='+(1e12+i*dt):'');
        const shared={end:5,dt:clock==='step'?dt:10,dwell:dt,clock};
        const e=await trajectoryEvents(s.getFrame,{...event,...shared,maxGap:dt});
        assert.deepEqual(crossings(e.events),[[2,3],[4,5]],clock+' '+dt);
        assert.equal(e.rows.at(-1).segment,1);
        const result=await scanSolventShell(s.getFrame,{...shell,...shared,clock:clock==='source'?'recorded':clock});
        const [run]=result.runs;
        assert.equal(run.complete,1);
        assert.equal(run.mean,2*dt);
        assert.deepEqual(run.events.map(x=>[x.start.index,x.end.index,x.status]),[[2,3,'confirmed'],[4,5,'confirmed']]);
        const dat=shellDat(result,run);
        assert.equal(Number(dat.trim().split('\n').at(-1).split('\t')[5]),2*dt);
        const rows=trajectoryEventDat(e).trim().split('\n').slice(2).map(r=>r.split('\t'));
        assert.deepEqual(rows.map(r=>+r[1]),Array.from({length:6},(_,i)=>1e12+i));
        assert.equal(new Set(rows.map(r=>r[2])).size,6);
        assert.deepEqual(rows.filter(r=>r[7]).map(r=>+r[7]),[4,6]);
        const longer={...shared,dwell:dt+1e-7};
        assert.equal((await trajectoryEvents(s.getFrame,{...event,...longer})).events.length,0);
        const out=await scanSolventShell(s.getFrame,{...shell,...longer,clock:clock==='source'?'recorded':clock});
        assert.equal(out.runs[0].mean,null);
    }
});

test('one full integration step counts equally for contact, proton transfer, jump, coordination and cluster membership',async()=>{
    const s=longRun(),dt=.123456;
    for(const settings of [
        {kind:'distance'},
        {kind:'transfer',ids:['1','3','2'],near:1.1,far:1.5},
        {kind:'jump',jump:1.5},
        {kind:'coordination',ids:['1'],cutoff:2.5,element:'O'},
        {kind:'clusters',cutoff:2.5,minimum:2}
    ]){
        const cfg={...event,...settings,clock:'step',dt,end:5,dwell:dt};
        const result=await trajectoryEvents(s.getFrame,cfg);
        assert.deepEqual(crossings(result.events),[[2,3],[4,5]],settings.kind);
        assert.equal((await trajectoryEvents(s.getFrame,{...cfg,dwell:dt+1e-7})).events.length,0);
    }
});

test('an invalid integration step cannot silently become a valid clock',async()=>{
    const s=longRun();
    for(const bad of [null,undefined,0.5,'2',Number.MAX_SAFE_INTEGER+1]){
        const read=i=>({...s.getFrame(i),step:i===1?bad:i});
        await assert.rejects(trajectoryEvents(read,{...event,clock:'step',dt:.1}),/第 2 帧/);
        await assert.rejects(scanSolventShell(read,{...shell,clock:'step',dt:.1}),{reason:'step'});
    }
});

test('metal timestamps retain sub-ps differences through fs conversion, DAT, gaps and elapsed comparisons',async()=>{
    const stamps=[0,1,2,3,4,5].map(i=>1e9+i*.0001);
    const p=dump([4,4,2,2,4,4],[0,1,2,3,4,5],stamps);
    const read=i=>p.getFrame(i);
    const times=stamps.map((_,i)=>1e12+i*.1);
    const analysis=await trajectoryEvents(read,{...event,end:5,clock:'source',dwell:.1,maxGap:.1});
    assert.deepEqual(analysis.rows.map(r=>r.time),times);
    assert.deepEqual(crossings(analysis.events),[[2,3],[4,5]]);
    const result=await scanSolventShell(read,{...shell,end:5,clock:'recorded',dwell:.1});
    assert.equal(result.runs[0].mean,.2);
    const elapsed=await observedTimeline({side:'A',count:p.count,read,elapsed:true});
    assert.deepEqual(elapsed.rows.map(r=>r.fs),[0,.1,.2,.3,.4,.5]);
    const converted=stamps.map((t,i)=>trajectoryClock({lammps:true,lammpsLogUnits:'metal',lammpsLogTime:t,step:i}).fs);
    assert.deepEqual(converted,times);
});

test('LAMMPS XYZ unit changes split unindexed events and censored visits even in ordinal and step mode',async()=>{
    const read=longRun(i=>'creator=LAMMPS units='+(i<3?'metal':'real')).getFrame;
    const control=longRun(()=>'creator=LAMMPS units=metal').getFrame;
    for(const clock of ['frame','step']){
        const shared={clock,end:5,dt:1};
        const e=await trajectoryEvents(read,{...event,...shared});
        assert.deepEqual(e.rows.map(r=>r.segment),[1,1,1,2,2,2]);
        assert.deepEqual(e.events,[]);
        const visits=await scanSolventShell(read,{...shell,...shared});
        assert.deepEqual(visits.runs.map(r=>[r.reason,r.complete,r.mean]),[['range',0,null],['segment',0,null]]);
        assert.equal(visits.runs[0].events[0].status,'pending');
        assert.equal(visits.runs[1].intervals[0].left,true);
        const again=await scanSolventShell(read,{...shell,...shared,start:3});
        assert.equal(again.runs[0].reason,'range');
        assert.equal(again.runs[0].complete,0);
        assert.equal((await scanSolventShell(control,{...shell,...shared})).runs[0].mean,2);
        assert.deepEqual(crossings((await trajectoryEvents(control,{...event,...shared})).events),[[2,3],[4,5]]);
    }
    await assert.rejects(observedTimeline({side:'A',count:6,read,clock:'step',dt:1}),/断点/);
    const plan=continuityPlan({start:0,end:5});
    assert.deepEqual([0,1,2,3,4,5].map(i=>plan.observe(read(i),i)),[undefined,null,null,'segment',null,null]);
});

test('uniform source samples stay uniform in multi-origin MSD at a large time origin',async()=>{
    const positions=[4,4,2,2,4,4],steps=positions.map((_,i)=>1e12+i);
    const stamps=steps.map((_,i)=>1e9+i*.0001);
    const source=dump(positions,steps,stamps);
    const settings={start:0,end:5,groups:['all'],directions:['total'],stepsPerFrame:1,dt:.1,
        timeBasis:'auto',coordinates:'raw',ids:[],elements:[],averageOrigins:true};
    const times=[0,.1,.2,.3,.4,.5];
    for(const timeBasis of ['auto','steps','frames','log']){
        const src=timeBasis==='log'?{count:source.count,format:source.format,getFrame:i=>({
            ...source.getFrame(i),time:undefined,lammpsLogTime:stamps[i],lammpsLogUnits:'metal'
        })}:source;
        const r=await computeMsd(src,{...settings,timeBasis});
        // Manual MSD preserves the original numerical product used for fits.
        const expected=timeBasis==='auto'||timeBasis==='log'?times:steps.map((_,i)=>i*.1);
        assert.deepEqual([...r.times],expected,timeBasis);
        assert.ok(Math.abs(r.channels[0].values[1]-.8)<1e-12);
    }
    stamps[3]=1e9+.00032;
    await assert.rejects(computeMsd(dump(positions,steps,stamps),settings),/等间隔|间隔相同|均匀/);
});

test('adjacent valid step products that round to one timestamp use labelled elapsed fs, retaining real restarts',async()=>{
    const base=9007199254740985;
    const s=longRun(()=>'',base);
    const shared={clock:'step',dt:.1,dwell:.1,end:5};
    const e=await trajectoryEvents(s.getFrame,{...event,...shared});
    assert.deepEqual(e.rows.map(r=>r.segment),[1,1,1,1,1,1]);
    assert.deepEqual(e.rows.map(r=>r.time),[0,.1,.2,.3,.4,.5]);
    assert.deepEqual(crossings(e.events),[[2,3],[4,5]]);
    assert.match(trajectoryEventDat(e),/elapsed_fs/);
    const visit=await scanSolventShell(s.getFrame,{...shell,...shared});
    assert.equal(visit.runs.length,1);
    const [run]=visit.runs;
    assert.equal(run.mean,.2);
    const dat=shellDat(visit,run);
    assert.match(dat,/origin_step=9007199254740985/);
    assert.match(dat,/elapsed_fs/);
    assert.deepEqual(run.rows.map(r=>r.time),[0,.1,.2,.3,.4,.5]);
    const times=[3,4,5,6,6,7];
    const read=i=>({...s.getFrame(i),time:times[i]});
    const split=await trajectoryEvents(read,{...event,...shared});
    assert.deepEqual(split.rows.map(r=>r.segment),[1,1,1,1,2,2]);
    assert.deepEqual(split.rows.map(r=>r.time),[0,.1,.2,.3,0,.1]);
    assert.deepEqual(crossings(split.events),[[2,3]]);
    assert.deepEqual((await scanSolventShell(read,{...shell,...shared})).runs.map(r=>r.reason),['range','time']);
});

test('a single pair below the absolute clock resolution uses elapsed time even if the products differ',async()=>{
    const source=longRun(()=>'',9007199254740985);
    const cfg={clock:'step',dt:.1,dwell:.1,end:1};
    const e=await trajectoryEvents(source.getFrame,{...event,...cfg});
    assert.deepEqual(e.rows.map(r=>r.time),[0,.1]);
    assert.match(trajectoryEventDat(e),/origin_step=first_raw_step_of_each_segment/);
    const shellRun=await scanSolventShell(source.getFrame,{...shell,...cfg});
    assert.deepEqual(shellRun.runs[0].rows.map(r=>r.time),[0,.1]);
    // An elapsed axis too wide even after rebasing must not fake a split.
    const read=i=>i===0?{...source.getFrame(0),step:0}:source.getFrame(i);
    await assert.rejects(trajectoryEvents(read,{...event,...cfg,end:5}),/步号跨度/);
    await assert.rejects(scanSolventShell(read,{...shell,...cfg,end:5}),{reason:'precision'});
});
