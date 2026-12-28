import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {createLammpsTimeline} from '../web/structure/lammps-timeline.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {trajectoryEvents} from '../web/structure/trajectory-events.mjs';
import {applyLammpsSettings} from '../web/structure/lammps-settings.mjs';
import {computePaths,atomDisplacements} from '../web/structure/particle-analysis.mjs';
import {hydrogenBondStats,hydrogenDefaults,hydrogenBondsDat} from '../web/structure/hydrogen-bonds.mjs';

const trajectory=[9,9.5,.5,1];
const lammps=parseStructure(trajectory.map((x,i)=>(i%2?'':'ITEM: UNITS\nmetal\n')+
    'ITEM: TIME\n'+i*.001+'\nITEM: TIMESTEP\n'+i+
    '\nITEM: NUMBER OF ATOMS\n4\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
    'ITEM: ATOMS id element x y z\n1 O 0 0 0\n2 H 1 0 0\n3 O 2.8 0 0\n4 Li '+x+' 2 0\n').join(''),'lammps-dump');
const cp2k=times=>parseStructure(trajectory.map((x,i)=>
    '4\ni = '+i+', time = '+times[i]+', E = -1\nO 0 0 0\nH 1 0 0\nO 2.8 0 0\nLi '+x+' 2 0\n').join(''),'xyz');
const range={start:0,end:3,stride:1,assumeOrder:true};
const path={...range,items:[{id:'4',index:3,element:'Li'}],explicit:false,coordinates:'auto'};
const msd={...range,dt:1,stepsPerFrame:1,timeBasis:'auto',coordinates:'auto',
    groups:['all'],elements:['Li'],ids:[],directions:['total']};
const occupancy=(source,params={})=>hydrogenBondStats(i=>source.getFrame(i),hydrogenDefaults,
    {...range,segments:source.getLammpsSegments?.(),...params});

for(const [name,source] of [['new LAMMPS header',lammps],['CP2K time rollback',cp2k([0,1,0,1])],['CP2K duplicate time',cp2k([0,1,1,2])]]){
    test(name+': pool occupancy, separate streaks, reject one joined path and MSD',async()=>{
        const history=await occupancy(source);
        assert.deepEqual(history.histories.map(r=>[r.segment,r.breakBefore]),[[1,false],[1,false],[2,true],[2,false]]);
        assert.equal(history.clockReset,true);
        assert.equal(history.occupancy.length,1);
        const {percent,ha,angle,longest}=history.occupancy[0];
        assert.equal(percent,100);assert.ok(Math.abs(ha-1.8)<1e-12);assert.equal(angle,180);assert.equal(longest,2);
        const dat=hydrogenBondsDat({history,settings:hydrogenDefaults});
        assert.match(dat,/sampled_segment/);assert.match(dat,/\t100\t1\.8\t180\t2\n$/);
        const explicit=source===lammps;
        await assert.rejects(computePaths(source,{...path,explicit}),/同一运行段/);
        for(const timeBasis of ['auto','frames'])
            await assert.rejects(computeMsd(source,{...msd,timeBasis}),/同一/);
        for(const start of [0,2]){
            const window={start,end:start+1};
            const local=await computePaths(source,{...path,...window,explicit});
            assert.deepEqual([...local.tracks[0].points].filter((_,i)=>i%3===0),trajectory.slice(start,start+2));
            const result=await computeMsd(source,{...msd,...window});
            assert.deepEqual([...result.channels[0].values],[0,.25]);
        }
    });
}

test('stride cannot bridge an unsampled reset even when endpoint clocks are increasing',async()=>{
    for(const source of [lammps,cp2k([0,2,1,3])]){
        const history=await occupancy(source,{stride:3});
        assert.deepEqual(history.histories.map(r=>[r.frame,r.segment]),[[1,1],[4,2]]);
        assert.equal(history.occupancy[0].longest,1);
        await assert.rejects(computePaths(source,{...path,explicit:source===lammps,coordinates:'raw',stride:3}),/同一运行段/);
    }
});

test('LAMMPS ExtXYZ style changes cannot join a path, MSD or hydrogen-bond streak across a skipped frame',async()=>{
    const read=styles=>parseStructure(trajectory.map((x,i)=>
        '4\nProperties=species:S:1:pos:R:3:id:I:1 creator=LAMMPS units='+styles[i]+
        ' step='+i+' Lattice="10 0 0 0 10 0 0 0 10" pbc="T T T"\n'+
        'O 0 0 0 1\nH 1 0 0 2\nO 2.8 0 0 3\nLi '+x+' 2 0 4\n').join(''),'xyz');
    const same=read(['metal','metal','metal','metal']);
    const mixed=read(['metal','metal','real','real']);
    const pulse=read(['metal','metal','real','metal']);
    for(const stride of [1,3]){
        for(const src of [mixed,pulse]){
            const history=await occupancy(src,{stride});
            assert.equal(history.occupancy[0].longest,stride===1?2:1);
            assert.equal(history.histories.at(-1).breakBefore,src===pulse||stride===3);
            await assert.rejects(computePaths(src,{...path,explicit:true,stride}),/同一运行段/);
            await assert.rejects(computeMsd(src,{...msd,timeBasis:'steps',dt:.1,stride}),/同一/);
        }
        assert.equal((await occupancy(same,{stride})).occupancy[0].longest,stride===1?4:2);
        await computePaths(same,{...path,explicit:true,stride});
        await computeMsd(same,{...msd,timeBasis:'steps',dt:.1,stride});
    }
    for(const start of [0,2]){
        const w={start,end:start+1};
        await computePaths(mixed,{...path,explicit:true,...w});
        const m=await computeMsd(mixed,{...msd,timeBasis:'steps',dt:.1,...w});
        assert.deepEqual([...m.times],[0,.1]);
        assert.deepEqual([...m.channels[0].values],[0,.25]);
    }
});

test('large sparse ranges use compact index including ties; unindexed gaps fail before an unbounded scan',async()=>{
    const index=createLammpsTimeline(),end=50000;
    for(let i=0;i<=end;i++)index.append(i,i===33000?32999:i,'metal');
    const sampled=[];
    const source={count:end+1,getFrame:i=>{
        sampled.push(i);return {...lammps.getFrame(0),step:i,time:i};
    },...index.snapshot()};
    const settings={end,stride:5000,explicit:true};
    assert.deepEqual(source.getLammpsSegments()[0].continuityBreaks,[33000]);
    const history=await occupancy(source,settings);
    assert.equal(history.occupancy[0].longest,7);
    assert.equal(sampled.length,11);
    assert.ok(sampled.every(i=>i%5000===0));
    await assert.rejects(computePaths(source,{...path,...settings,coordinates:'raw'}),/同一运行段/);
    const count=sampled.length;
    delete source.getLammpsSegments;
    await assert.rejects(occupancy(source,settings),/4096/);
    await assert.rejects(computePaths(source,{...path,...settings,coordinates:'raw'}),/4096/);
    assert.ok(sampled.length-count<=1);
});

test('one continuous tilted cell unwraps a real crossing without creating a false restart',async()=>{
    // Reuse the public NIST SPC/E case-4 cell in test_solvent_shell.mjs:
    // |a|=|b|=|c|=36 A, beta=60 deg. Li positions are synthetic.
    const c=[18,0,18*Math.sqrt(3)],scale=[.95,.975,0,.025];
    const source={count:4,getFrame:i=>({step:i,units:'angstrom',explicitIds:true,pbc:[true,true,true],
        cell:[[36,0,0],[0,36,0],c],atoms:[{id:4,element:'Li',position:c.map(v=>v*scale[i])}]})};
    const result=await computePaths(source,{...path,explicit:true,stride:3});
    const vector=result.tracks[0].points;
    assert.ok(Math.abs(Math.hypot(...[0,1,2].map(i=>vector[3+i]-vector[i]))-2.7)<1e-11);
    const curve=await computeMsd(source,msd);
    for(const [i,value] of curve.channels[0].values.entries())assert.ok(Math.abs(value-(.9*i)**2)<1e-10);
});

// Synthetic change_box boundary control; geometry below is analytical, not a
// published simulation. Only x toggles, with no change to positions or step order.
// https://docs.lammps.org/dump.html  https://docs.lammps.org/change_box.html
const boxText=(flags,length=()=>10)=>'ITEM: UNITS\nmetal\n'+flags.map((pbc,i)=>
    'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS '+pbc+
    '\n0 '+length(i)+'\n0 10\n0 10\nITEM: ATOMS id element x y z\n1 O 0.1 0 0\n2 H 9.1 0 0\n3 O 7.3 0 0\n').join('');
const boxSeries=(...args)=>parseStructure(boxText(...args),'lammps-dump');
const streamDump=(text,indexed)=>{
    const bytes=new TextEncoder().encode(text.replaceAll('\n','\r\n'));
    return openMdStream({format:'lammps-dump',size:bytes.length,read:(i,n)=>bytes.slice(i,i+n),indexed});
};
const xyzPbc='pp pp pp',yzPbc='ff pp pp';
const eventSettings={...range,kind:'distance',ids:['1','2'],clock:'frame',periodic:true,near:1.25,far:1.55,dwell:1};
const distances=(source,options={})=>trajectoryEvents(i=>source.getFrame(i),{...eventSettings,...options},
    {segments:source.getLammpsSegments?.()});

test('changed periodic axes cannot masquerade as a change in bonding or occupancy',async()=>{
    const source=boxSeries([xyzPbc,xyzPbc,yzPbc,yzPbc]);
    assert.equal(source.getLammpsSegments().length,1);
    for(const [kind,ids] of [['distance',['1','2']],['transfer',['1','2','3']],['angle',['1','2','3']],['coordination',['1']]]){
        await assert.rejects(distances(source,{kind,ids,cutoff:1.25}),/第 3 帧的周期轴/);
    }
    await assert.rejects(occupancy(source),/第 3 帧的周期轴/);
    const direct=await distances(source,{periodic:false});
    assert.deepEqual(direct.rows.map(r=>r.distanceA),[9,9,9,9]);
    assert.equal(direct.events.length,0);
    const h=await hydrogenBondStats(i=>source.getFrame(i),{...hydrogenDefaults,periodic:false},range);
    assert.deepEqual(h.histories.map(r=>r.bonds),[0,0,0,0]);
    const first=await occupancy(source,{end:1}),last=await occupancy(source,{start:2});
    assert.equal(first.occupancy[0].percent,100);
    assert.equal(first.occupancy[0].angle,180);
    assert.ok(Math.abs(first.occupancy[0].ha-1.8)<1e-12);
    assert.equal(last.occupancy.length,0);
    // Use the adjusted flags the user explicitly chose, not raw dump flags.
    const fixed={getFrame:i=>applyLammpsSettings(source.getFrame(i),{pbc:[true,null,null]})};
    assert.deepEqual((await distances(fixed)).rows.map(r=>r.distanceA),[1,1,1,1]);
    assert.equal((await occupancy(fixed)).occupancy[0].percent,100);
    assert.equal(source.getFrame(2).pbc[0],false);
});

test('a deforming box with consistent periodic axes and unchanged sampled identity remains usable',async()=>{
    const source=boxSeries(Array(4).fill(xyzPbc),i=>10+i*.05);
    const result=await distances(source);
    assert.equal(result.events.length,0);
    for(const [i,row] of result.rows.entries())assert.ok(Math.abs(row.distanceA-(1+.05*i))<1e-12);
    assert.equal((await occupancy(source)).occupancy[0].percent,100);
});

test('sparse H-bond checks catch temporary axis changes while direct distances still skip gaps',async()=>{
    const source=boxSeries([xyzPbc,yzPbc,xyzPbc,xyzPbc]);
    const reads=[],read=i=>{reads.push(i);return source.getFrame(i);};
    await assert.rejects(hydrogenBondStats(read,hydrogenDefaults,{...range,stride:3}),/第 2 帧的周期轴/);
    assert.deepEqual(reads,[0,1]);
    reads.length=0;
    const opts={...range,stride:3,segments:source.getLammpsSegments()};
    await assert.rejects(hydrogenBondStats(read,hydrogenDefaults,opts),/第 2 帧的周期轴/);
    assert.deepEqual(reads,[0,1]);
    reads.length=0;
    const direct=await hydrogenBondStats(read,{...hydrogenDefaults,periodic:false},opts);
    assert.deepEqual(direct.histories.map(h=>h.bonds),[0,0]);
    assert.deepEqual(reads,[0,3]);
});

test('only changing frames are checked across a page seam, honoring overrides, cancellation and sampling bounds',async()=>{
    const flags=Array(260).fill(xyzPbc);
    flags[256]=flags[259]=yzPbc;
    const text=boxText(flags);
    let preview;
    const stream=await streamDump(text,s=>{preview??=s;});
    assert.equal(preview.count,1);
    assert.equal(preview.getLammpsSegments()[0].periodicChanges,undefined);
    for(const source of [parseStructure(text,'lammps-dump'),stream]){
        const segments=source.getLammpsSegments();
        assert.equal(segments.length,1);
        assert.deepEqual(segments[0].periodicChanges,[256,257,259]);
        assert.deepEqual(segments[0].continuityBreaks,[]);
        assert.equal(source.matchLammpsRecord(0,{step:256}).index,256);
        const opts={...range,end:259,stride:129,segments};
        await assert.rejects(occupancy(source,opts),/第 257 帧的周期轴/);
        const reads=[],progress=[];
        const fixed=async i=>{
            reads.push(i);
            return applyLammpsSettings(await source.getFrame(i),{pbc:[true,null,null]});
        };
        const history=await hydrogenBondStats(fixed,hydrogenDefaults,{...opts,onProgress:(n,total)=>progress.push([n,total])});
        assert.deepEqual(reads,[0,129,256,257,258]);
        assert.deepEqual(history.histories.map(h=>h.frame),[1,130,259]);
        assert.deepEqual(progress.at(-1),[3,3]);
        assert.equal(history.occupancy[0].percent,100);
        assert.equal(history.occupancy[0].longest,3);
        assert.equal(history.occupancy[0].frames,3);
        assert.equal(history.clockReset,false);
        // Exclude a change before the start and one after the last actual sample.
        assert.equal((await occupancy(source,{start:257,end:259,stride:3})).histories.length,1);
        const controller=new AbortController();
        reads.length=0;
        await assert.rejects(hydrogenBondStats(i=>{
            if(i===256) controller.abort(Error('cancelled in boundary check'));
            return fixed(i);
        },hydrogenDefaults,{...opts,signal:controller.signal}),/cancelled in boundary check/);
        assert.deepEqual(reads,[0,129,256]);
    }
});

// Same file-row order and coordinates throughout. LAMMPS frames containing
// explicit IDs are sorted by ID on import; row numbers must never be joined to
// them, even if both O atoms have the same label. Synthetic, not a simulation.
const identityText=flags=>'ITEM: UNITS\nmetal\n'+flags.map((flag,i)=>
    'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS '+
    (flag?'id element x y z\n3 O 4 0 0\n2 H 1 0 0\n1 O 0 0 0\n':'element x y z\nO 4 0 0\nH 1 0 0\nO 0 0 0\n')).join('');
const identitySeries=flags=>parseStructure(identityText(flags),'lammps-dump');
const oxygenPath={...path,items:[{id:'1',index:0,element:'O'}]};

for(const explicit of [false,true]){
    test('a transient change of ID mode cannot join sparse samples starting with '+(explicit?'IDs':'rows'),async()=>{
        const text=identityText([explicit,!explicit,explicit,explicit]);
        let preview;
        const stream=await streamDump(text,s=>{preview??=s;});
        assert.equal(preview.getLammpsSegments()[0].identityChanges,undefined);
        for(const source of [parseStructure(text,'lammps-dump'),stream]){
            const segments=source.getLammpsSegments();
            assert.deepEqual(segments[0].identityChanges,[1,2]);
            segments[0].identityChanges.length=0;
            assert.deepEqual(source.getLammpsSegments()[0].identityChanges,[1,2]);
            const error=/第 2 帧.*显式原子 ID.*行号/;
            await assert.rejects(occupancy(source,{stride:3}),error);
            await assert.rejects(occupancy(source,{stride:3,segments:undefined}),error);
            await assert.rejects(computePaths(source,{...oxygenPath,explicit,coordinates:'raw',stride:3}),error);
            await assert.rejects(occupancy(source,{start:1,stride:2}),/第 3 帧.*显式原子 ID/);
            assert.equal((await occupancy(source,{start:2})).histories.length,2);
            assert.equal((await occupancy(source,{end:2,stride:3})).histories.length,1);
        }
    });
    test('cannot mix row numbers and explicit IDs, starting with '+(explicit?'IDs':'rows'),async()=>{
        const source=identitySeries([explicit,explicit,!explicit,!explicit]);
        const first=source.getFrame(0),last=source.getFrame(3);
        assert.equal(first.atoms[0].position[0],explicit?0:4);
        assert.equal(last.atoms[0].position[0],explicit?4:0);
        assert.deepEqual(first.atoms.map(a=>a.element),last.atoms.map(a=>a.element));
        await assert.rejects(distances(source),/第 3 帧.*显式原子 ID.*行号/);
        await assert.rejects(computePaths(source,{...oxygenPath,explicit}),/第 3 帧.*显式原子 ID.*行号/);
        // The selection itself can have been created outside the requested range.
        await assert.rejects(computePaths(source,{...oxygenPath,explicit,start:2}),/第 3 帧.*显式原子 ID.*行号/);
        assert.throws(()=>atomDisplacements(first,last,{assumeOrder:true,reference:3}),/第 4 帧.*显式原子 ID.*行号/);
        assert.throws(()=>atomDisplacements(first,last,{assumeOrder:true}),/显式原子 ID.*行号/);
        for(const start of [0,2]){
            const window={start,end:start+1},frame=source.getFrame(start),next=source.getFrame(start+1);
            const events=await distances(source,window);
            assert.deepEqual(events.events,[]);
            const x=frame.explicitIds?0:4;
            assert.deepEqual(events.rows.map(row=>row.value),[Math.abs(x-1),Math.abs(x-1)]);
            const local=await computePaths(source,{...oxygenPath,...window,explicit:!!frame.explicitIds});
            assert.deepEqual([...local.tracks[0].points],[x,0,0,x,0,0]);
            assert.deepEqual([...atomDisplacements(frame,next,{assumeOrder:true}).values],[0,0,0]);
            if(!frame.explicitIds){
                await assert.rejects(distances(source,{...window,assumeOrder:false}),/顺序一致/);
                await assert.rejects(computePaths(source,{...oxygenPath,...window,assumeOrder:false}),/顺序始终一致/);
                assert.throws(()=>atomDisplacements(frame,next),/顺序始终一致/);
            }
        }
    });
}
