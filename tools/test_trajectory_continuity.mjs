import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {createLammpsTimeline} from '../web/structure/lammps-timeline.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {computePaths} from '../web/structure/particle-analysis.mjs';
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
        await assert.rejects(computePaths(source,{...path,coordinates:'raw',stride:3}),/同一运行段/);
    }
});

test('large sparse ranges use compact index including ties; unindexed gaps fail before an unbounded scan',async()=>{
    const index=createLammpsTimeline(),end=50000;
    for(let i=0;i<=end;i++)index.append(i,i===33000?32999:i,'metal');
    const sampled=[];
    const source={count:end+1,getFrame:i=>{
        sampled.push(i);return {...lammps.getFrame(0),step:i,time:i};
    },...index.snapshot()};
    const settings={end,stride:5000};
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
