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
