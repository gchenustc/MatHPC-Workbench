import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLammps} from '../web/structure/md.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {computeLammpsProperties,lammpsPropertyChoices,lammpsPropertyData} from '../web/structure/lammps-properties.mjs';
import {computeMsd} from '../web/structure/msd.mjs';
import {computeRdf,rdfData} from '../web/structure/rdf.mjs';

const big='9007199254740993';
const dump=(step,rows,{time,columns='id type element mol x y z fx fy fz c_local[1]'}={})=>[
    ...(time!==undefined ? ['ITEM: TIME',time] : []),'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',rows.length,
    'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8','ITEM: ATOMS '+columns,...rows,''
].join('\n');
const initial=['98 B O 3 2 1 1 0 3 4 -2', '2 A-1 O 3 1 1 1 0 3 4 -4',
    `${big} A-1 O ${big} 3 1 1 3 4 0 2`, '4 B O 0 4 1 1 3 nan 0 nan'];
const input='ITEM: UNITS\nmetal\n'+dump(10,initial,{time:2})+
    dump(20,initial.toReversed().map(row=>row.split(' ').slice(0,-1).join(' ')),
        {time:2.3,columns:'id type element mol x y z fx fy fz'})+
    dump(40,['2 B O 3 1 1 1 0 3 4 8', `${big} A-1 O ${big} 3 1 1 3 4 0 6`, '4 B O 0 4 1 1 3 nan 0 inf'],{time:2.6})+
    dump(0,initial,{time:0});
const settings={start:0,end:2,stride:1,property:'column:c_local[1]',mode:'type',keys:['A-1','B']};

test('streamed and in-memory dumps read only requested scalars, retaining sparse values and identity evidence',async()=>{
    const bytes=new TextEncoder().encode(input);
    const streamed=await openMdStream({format:'lammps-dump',size:bytes.length,read:async (offset,length)=>bytes.slice(offset,offset+length)});
    for (const source of [parseLammps(input,'lammps-dump'),streamed]) {
        const frame=await source.getFrame(0);
        assert.equal(frame.atoms.find(atom=>String(atom.id)===big).moleculeId,big);
        assert.ok(frame.atoms.every(atom=>!Object.hasOwn(atom,'dumpValues')));
        assert.deepEqual(lammpsPropertyChoices(frame.lammpsProperties).map(([id])=>id),
            ['vector:force','column:fx','column:fy','column:fz','column:c_local[1]']);
        const requested=await source.getFrame(0,{dumpFields:['c_local[1]','fy','missing']});
        assert.deepEqual(requested.atoms.find(atom=>atom.id===4).dumpValues,[NaN,NaN,NaN]);
        assert.deepEqual(requested.atoms.find(atom=>atom.id===2).dumpValues,[-4,3,NaN]);
        const progress=[];
        const result=await computeLammpsProperties(source,settings,{progress:(done,total)=>progress.push([done,total])});
        assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
        assert.deepEqual([...result.steps],[10,20,40]);
        assert.deepEqual([...result.x].map(Math.round),[0,300,600]);
        assert.equal(result.xSource,'dump');
        assert.equal(result.seenField,2);
        assert.deepEqual([...result.series[0].values],[-1,NaN,6]);
        assert.deepEqual([...result.series[1].values],[-2,NaN,8]);
        assert.deepEqual([...result.series[1].members],[2,2,2]);
        assert.deepEqual([...result.series[1].valid],[1,0,1]);
        const data=lammpsPropertyData(result,new Set(['B']));
        assert.match(data,/frame\tstep\telapsed_time_fs\ttype:B\ttype:B:n_valid\ttype:B:n_members/);
        assert.match(data,/^2\t20\t[^\t]+\tNaN\t0\t2$/m);
        assert.doesNotMatch(data,/type:A-1/);
        const selection=await computeLammpsProperties(source,{...settings,mode:'selection',keys:['2',big],statistic:'max'});
        assert.deepEqual([...selection.series[0].values],[2,NaN,6]);
        assert.equal(selection.identityConflicts,1);
        const molecule=await computeLammpsProperties(source,{...settings,mode:'molecule',keys:['3',big],property:'vector:force',statistic:'rms'});
        assert.equal(molecule.unit,'eV/Å');
        assert.deepEqual([...molecule.series[0].values],[5,5,5]);
        assert.deepEqual([...molecule.series[1].valid],[1,1,1]);
        await assert.rejects(computeLammpsProperties(source,{...settings,end:3}),/一个 LAMMPS 轨迹段/);
    }
});

test('type cohorts can be counted without atom IDs while ID plots require explicit identity',async()=>{
    const opts={columns:'typelabel x y z v_score'};
    const text=dump(3,['salt-A 1 1 1 1d-2'],opts)+dump(3,['salt-A 2 1 1 0.04'],opts);
    const source=parseLammps(text,'lammps-dump');
    const local={...settings,end:1,property:'column:v_score',keys:['salt-A'],unit:'user units'};
    const data=await computeLammpsProperties(source,local);
    assert.deepEqual([...data.series[0].values],[.01,.04]);
    assert.deepEqual([...data.x],[1,2]);
    assert.equal(data.xSource,'frame');
    assert.equal(data.unitSource,'user');
    await assert.rejects(computeLammpsProperties(source,{...local,mode:'atom',keys:['1']}),/显式 id/);
    await assert.rejects(computeLammpsProperties(source,{...local,timeBasis:'log'}),/已核对日志时间/);
    const cancel=new AbortController();
    await assert.rejects(computeLammpsProperties(source,local,{signal:cancel.signal,progress:()=>cancel.abort()}),{name:'AbortError'});
});

test('typed RDF keeps center/neighbor direction and MSD uses stable LAMMPS cohorts',async()=>{
    const opts={columns:'id type element mol x y z'};
    const source=parseLammps('ITEM: UNITS\nmetal\n'+dump(0,['5 A-1 O 7 1 1 1','6 A-1 O 7 3 1 1','9 B-2 O 10 2 1 1'],opts)+
        dump(2,['9 B-2 O 10 2 1 1','6 A-1 O 7 4 1 1','5 A-1 O 7 2 1 1'],opts),'lammps-dump');
    const rdf=await computeRdf(source,{start:0,end:0,stride:1,bins:8,range:3,cutoff:1.5,mode:'bulk',basis:'type',
        pairs:[['A-1','B-2'],['B-2','A-1']]});
    assert.deepEqual(rdf.series.map(curve=>[curve.label,curve.average]),[['A-1 / B-2',1],['B-2 / A-1',2]]);
    assert.match(rdfData(rdf,true),/B-2 \/ A-1\t2\t1\t1/);
    const config={start:0,end:1,dt:.5,stepsPerFrame:1,timeBasis:'steps',coordinates:'raw',
        groups:['type','molecule'],directions:['x'],types:['A-1'],molecules:['7'],elements:[],ids:[]};
    const msd=await computeMsd(source,config);
    assert.deepEqual(msd.channels.map(curve=>[curve.key,curve.values[1]]),[['type:A-1:x',1],['molecule:7:x',1]]);
    const changed=parseLammps('ITEM: UNITS\nmetal\n'+dump(0,['5 A-1 O 7 1 1 1'],opts)+
        dump(2,['5 B-2 O 7 2 1 1'],opts),'lammps-dump');
    await assert.rejects(computeMsd(changed,{...config,molecules:[],groups:['type'],types:['A-1']}),/归属变化/);
});
