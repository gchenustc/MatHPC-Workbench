import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {scanSolventShell} from '../web/structure/solvent-shell.mjs';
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

test('a missing or malformed CP2K field is not zero fs; explicit ordinal mode still works',async()=>{
    for(const bad of ['','   ','0x10','+','1D','1e999']){
        const p=xyz([0,bad,.2,.3]),read=i=>p.getFrame(i);
        await assert.rejects(scanSolventShell(read,{...shell,clock:'recorded'}),e=>e.reason==='time'&&/Frame 2/.test(e.english));
        await assert.rejects(trajectoryEvents(read,{...event,clock:'cp2k'}),/第 2 帧/);
        assert.equal((await trajectoryEvents(read,event)).rows.length,4);
        assert.equal((await scanSolventShell(read,shell)).runs.length,1);
    }
});
