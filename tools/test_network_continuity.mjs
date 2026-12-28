import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {visitNetworkSamples} from '../web/structure/evolution-runner.mjs';
import {networkScan,networkInput} from '../web/structure/network-series.mjs';
import {applyLammpsSettings} from '../web/structure/lammps-settings.mjs';
import {scanAxis} from '../web/structure/evolution-thermo.mjs';
import {contactDat,evolutionDat,populationsDat,rateInfo} from '../web/structure/evolution-data.mjs';
import {axisValue} from '../web/structure/evolution-chart.mjs';

const positions=[4,4,1,1,1];
const xyz=(times,x=positions)=>x.map((d,i)=>
    '2\nProperties=species:S:1:pos:R:3:id:I:1 step='+i+(times[i]==null?'':' time_fs='+times[i])+
    '\nN 0 0 0 1\nN '+d+' 0 0 2\n').join('');
function dump({flags='pp pp pp',steps=[],times=[],units='metal',headers=[],boxes=[],noId=[],x=positions}={}){
    return x.map((d,i)=>{
        const ids=!noId.includes(i);
        return (i===0||headers.includes(i)?'ITEM: UNITS\n'+units+'\n':'')+
            (times[i]==null?'':'ITEM: TIME\n'+times[i]+'\n')+
            'ITEM: TIMESTEP\n'+(steps[i]??i)+'\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS '+
            (boxes[i]??flags)+'\n0 10\n0 10\n0 10\nITEM: ATOMS '+(ids?'id ':'')+'element x y z\n'+
            (ids?'1 ':'')+'N 0 0 0\n'+(ids?'2 ':'')+'N '+d+' 0 0\n';
    }).join('');
}
async function sources(text,format='lammps-dump'){
    const bytes=new TextEncoder().encode(text.replaceAll('\n','\r\n'));
    return [parseStructure(text,format),await openMdStream({format,size:bytes.length,read:(i,n)=>bytes.slice(i,i+n)})];
}
const cfg={uniform:1.2,persistence:2,assumeOrder:true,boundary:'frame'};
async function scan(source,{indices=[0,2,4],boundary='frame',pbc,reads=[],progress,signal=new AbortController().signal}={}){
    const settings={...cfg,boundary},run=networkScan(settings);
    await visitNetworkSamples(signal,settings,indices,async index=>{
        reads.push(index);
        const frame=await source.getFrame(index);
        return pbc?applyLammpsSettings(frame,{pbc}):frame;
    },(index,f)=>run.append(f,index),progress,source.getNetworkSegments??source.getLammpsSegments);
    return run.finish();
}
function failsAt(index,pattern){
    return error=>{
        assert.equal(error.failedIndex,index,error.message);
        assert.match(error.message,pattern);
        return true;
    };
}

test('a sparse bond scan rejects skipped restart headers, repeated clocks and resets at the actual frame',async()=>{
    for(const [options,at] of [[{headers:[1]},1],[{steps:[0,0]},1],[{steps:[0,10]},2],
        [{times:[0,0,2,3,4]},1],[{times:[1,null,0,3,4]},2]]){
        for(const source of await sources(dump(options))){
            const reads=[];
            await assert.rejects(scan(source,{reads}),failsAt(at,/运行段|回退/));
            assert.deepEqual(reads,[],'a known clock break does not require graph or coordinate reads');
            await assert.rejects(scan(source,{indices:[0,1,2,3,4]}),failsAt(at,/运行段|回退/));
            const valid=await scan(source,{indices:[2,3,4]});
            assert.equal(valid.events.length,0);
        }
    }
    for(const source of await sources(dump({noId:[1]}))){
        await assert.rejects(scan(source),failsAt(1,/ID/));
        await assert.rejects(scan(source,{boundary:'open'}),failsAt(1,/ID/));
    }
});

test('open, unknown and periodic axes differ; apply explicit overrides before comparing effective axes',async()=>{
    for(const [options,error] of [[{boxes:[null,'ff pp pp']},/随帧改变/],
        [{flags:'ff ff ff',boxes:[null,'']},/核对周期边界/]]){
        for(const source of await sources(dump(options))){
            assert.deepEqual(source.getLammpsSegments()[0].periodicChanges,[1,2]);
            await assert.rejects(scan(source),failsAt(1,error));
            for(const boundary of ['open','periodic']){
                const reads=[],series=await scan(source,{boundary,reads});
                assert.deepEqual(reads,[0,2,4]);
                assert.deepEqual(series.axes,Array(3).fill(boundary==='periodic'));
            }
            const reads=[],series=await scan(source,{pbc:[true,true,true],reads});
            assert.deepEqual(reads,[0,1,2,4]);
            assert.deepEqual(series.rows.map(r=>r.frame),[1,3,5]);
            assert.deepEqual(series.events.map(e=>[e.formed,series.rows[e.k].frame]),[[true,3]]);
            assert.equal(series.intervals[0].seen,2);
        }
    }
});

test('only samples and indexed axis transitions are loaded, through a 256-frame seam and a partial final stride',async()=>{
    const boxes=[],x=Array(260).fill(4);
    boxes[256]='ff pp pp';boxes[259]='ff pp pp';
    for(const source of await sources(dump({x,boxes,headers:[259],noId:[259]}))){
        const indices=[0,129,258],reads=[],done=[];
        await assert.rejects(scan(source,{indices}),failsAt(256,/周期边界/));
        const res=await scan(source,{indices,reads,pbc:[true,null,null],progress:(k,n,i)=>done.push([k,n,i])});
        assert.deepEqual(reads,[0,129,256,257,258]);
        assert.deepEqual(res.rows.map(r=>r.index),indices);
        assert.deepEqual(done.at(-1),[3,3,258]);
    }
});

test('ExtXYZ time_fs supplies the physical time axis and confirmed bond lifetime, never a quoted CP2K energy',async()=>{
    const x=[4,4,1,1,1,1,4,4,4],times=[0,.5,2,3,5,6,9,11,15];
    for(const source of await sources(xyz(times,x),'extxyz')){
        const series=await scan(source,{indices:[0,2,4,6,8]});
        assert.deepEqual(series.rows.map(r=>r.time),[0,2,5,9,15]);
        const axis=scanAxis(series.rows);
        assert.equal(axis.unit,'fs');
        assert.equal(axis.basis,'file');
        const records=s=>s.trim().split(/\r?\n/).filter(line=>!line.startsWith('#')).map(s=>s.split('\t'));
        assert.deepEqual(records(contactDat(series,axis,null,null,true)).map(r=>[r[0],...r.slice(-4)]),
            [['formed','3','2','2','5'],['broken','7','6','9','9']]);
        const life=contactDat(series,axis);
        assert.match(life,/lifetime\[fs\]/);
        assert.deepEqual(records(life)[0].slice(-7),['3','5','7','2','0','0','7']);
        const f=networkInput({...await source.getFrame(2),title:'i = 2, time = 100, E = -900',energy:-200});
        assert.equal(f.time,2);
        assert.equal(f.cp2kEnergy,undefined);
    }
});

test('a missing clock cannot mask a reset or repeat; incomplete sampled times fall back to steps',async()=>{
    for(const times of [[1,3,2,4,5],[1,null,1,3,4],[1,null,0,3,4]]){
        for(const source of await sources(xyz(times),'extxyz')){
            await assert.rejects(scan(source),failsAt(2,/回退/));
            const worker=networkScan(cfg);
            worker.append(networkInput(await source.getFrame(0)),0);
            worker.append(networkInput(await source.getFrame(1)),1);
            const sourceFrame=await source.getFrame(2);
            assert.throws(()=>worker.append(networkInput(sourceFrame),2),/回退/);
        }
    }
    for(const source of await sources(xyz([0,1,null,3,4]),'extxyz')){
        const r=await scan(source);
        assert.equal(scanAxis(r.rows).unit,'step');
        assert.deepEqual(r.rows.map(row=>row.time),[0,undefined,4]);
    }
    for(const [units,unit,expected] of [['metal','fs',2000],['real','fs',2],['lj','τ',2]]){
        const source=parseStructure(dump({times:[0,1,2,3,4],units}),'lammps-dump');
        const r=await scan(source),axis=scanAxis(r.rows);
        assert.equal(axis.unit,unit);
        assert.equal(axis.x[1],expected);
    }
});

test('long XYZ validates skipped headers once and loads only the three requested samples',async()=>{
    const x=Array(5003).fill(4),times=x.map((_,i)=>i);
    const indices=[0,2501,5002];
    for(const source of await sources(xyz(times,x),'extxyz')){
        const reads=[],result=await scan(source,{indices,reads});
        assert.deepEqual(reads,indices);
        assert.deepEqual(result.rows.map(row=>row.index),indices);
        assert.deepEqual(source.getNetworkSegments()[0].continuityBreaks,[]);
        await assert.rejects(scan({getFrame:source.getFrame},{indices}),/4096/);
    }
    times[2306]=null;times[2307]=1;
    for(const source of await sources(xyz(times,x),'extxyz')){
        const reads=[];
        await assert.rejects(scan(source,{indices,reads}),failsAt(2307,/回退/));
        assert.deepEqual(reads,[]);
        assert.deepEqual(source.getNetworkSegments()[0].continuityBreaks,[2307]);
        await scan(source,{indices:[2307,3607,4907]});
    }
});

test('XYZ header cuts survive hidden changes, frozen previews, truncated tails and independent snapshots',async()=>{
    const text=xyz([0,1,2,3,4]);
    const split=text.split(/(?=^2\n)/m);
    const changed=transform=>split.map((row,i)=>i===1?transform(row):row).join('');
    const box=' Lattice="8 0 0 0 8 0 0 0 8" pbc="T F F"';
    const variants=[
        ['unitChanges',changed(row=>row.replace(' step=',' units=bohr step=')),/长度单位/],
        ['identityChanges',changed(row=>row.replace(':id:I:1','').replace(/ [12]$/gm,'')),/ID/],
        ['periodicChanges',changed(row=>row.replace(' step=',box+' step=')),/周期边界/]
    ];
    for(const [key,input,error] of variants){
        const data=new TextEncoder().encode(input+'2\nstep=0\nN 0 0 0\n');
        let preview;
        const streamed=await openMdStream({format:'xyz',size:data.length,read:(i,n)=>data.slice(i,i+n),indexed:s=>preview??=s});
        assert.equal(preview.count,1);
        assert.equal(preview.getNetworkSegments()[0].end,0);
        assert.deepEqual(preview.getNetworkSegments()[0][key],[]);
        for(const source of [streamed,parseStructure(input,'xyz')]){
            const [seg]=source.getNetworkSegments();
            assert.equal(seg.end,4);
            assert.deepEqual(seg[key],[1,2]);
            seg[key].pop();
            assert.deepEqual(source.getNetworkSegments()[0][key],[1,2]);
            await assert.rejects(scan(source),failsAt(1,error));
            if(key==='periodicChanges'){
                const reads=[];
                await scan(source,{boundary:'open',reads});
                assert.deepEqual(reads,[0,2,4]);
            }else await assert.rejects(scan(source,{boundary:'open'}),failsAt(1,error));
            await scan(source,{indices:[2,3,4]});
        }
    }
    const cp2k=[1,3,2,4,5].map((time,i)=>'2\ni = '+i+', time = '+time+', E = -3\nN 0 0 0\nN 2 0 0\n').join('');
    for(const source of await sources(cp2k,'xyz'))await assert.rejects(scan(source),failsAt(2,/回退/));
    const native=changed(row=>row.replace(' step=',' creator=LAMMPS step='));
    for(const source of await sources(native,'xyz'))assert.deepEqual(source.getNetworkSegments(),[]);
});

test('cancel during segment lookup or an extra frame read stops the wait and ignores late failures',async()=>{
    for(const lookup of [true,false]){
        const pending=Promise.withResolvers(),ready=Promise.withResolvers(),job=new AbortController(),reads=[];
        const delay=()=>{ready.resolve();return pending.promise;};
        const src=parseStructure(xyz([0,1,2,3,4]),'extxyz');
        const work=scan({getLammpsSegments:lookup?delay:undefined,getFrame:i=>i===1?delay():src.getFrame(i)},
            {reads,signal:job.signal});
        await ready.promise;
        job.abort();
        await assert.rejects(work,{name:'AbortError'});
        pending.reject(Error('late read error'));
        await new Promise(resolve=>setImmediate(resolve));
        assert.deepEqual(reads,lookup?[]:[0,1]);
    }
});

test('long-run times and step keys survive chart labels, events, lifetimes, species and table round trips',async()=>{
    const times=positions.map((_,i)=>1e12+i*.1),steps=positions.map((_,i)=>1e12+i);
    const text=xyz(times,[4,1,1,4,4]).replace(/ step=(\d+)/g,(_,i)=>' step='+steps[i]);
    const source=parseStructure(text,'extxyz'),series=await scan(source,{indices:[0,1,2,3,4]});
    const axis=scanAxis(series.rows);
    const rows=s=>s.trim().split(/\r?\n/).filter(s=>!s.startsWith('#')).map(s=>s.split('\t'));
    assert.deepEqual([...axis.x],times);
    assert.deepEqual(times.map((_,k)=>Number(axisValue(axis.x,k,8))),times);
    assert.equal(rateInfo(series,axis).mean,.2);
    assert.equal(rateInfo(series,axis).formationRate,2.5);
    assert.equal(rows(contactDat(series,axis))[0].at(-1),'0.2');
    assert.deepEqual(rows(contactDat(series,axis,null,null,true)).map(r=>r.slice(5,7).map(Number)),
        [[steps[1],times[1]],[steps[3],times[3]]]);
    const data=evolutionDat(series,axis,null,[{id:'bonds',value:r=>r.bonds}]);
    for(const table of [data,populationsDat(series,axis)]){
        const values=rows(table);
        assert.deepEqual([...new Set(values.map(r=>+r[1]))],steps);
        assert.deepEqual([...new Set(values.map(r=>+r[2]))],times);
    }
    // Arbitrary representable deltas must not be turned into a decimal grid.
    const next=1e12+0.0001;
    axis.x.set([1e12,next]);
    assert.deepEqual(rows(evolutionDat(series,axis,null,[{id:'n',value:r=>r.n}])).slice(0,2).map(r=>+r[2]),[1e12,next]);
});
