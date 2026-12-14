import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {scanSolventShell,shellDat} from '../web/structure/solvent-shell.mjs';

const options={center:'1',element:'O',inner:2.8,outer:3.2,dwell:1,clock:'frame',periodic:false};
const frames=(distances,offset=0)=>distances.map((d,i)=>({
    units:'angstrom',explicitIds:true,step:i,time:i,
    atoms:[{id:1,element:'Na',position:[offset,0,0]},...[d].flat().map((x,j)=>({id:17+25*j,element:'O',position:[x,0,0]}))]
}));
const scan=(f,s={},o={})=>scanSolventShell(async i=>f[i],{...options,start:0,end:f.length-1,...s},o);
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-10,x+' != '+y);

test('stable ID exchange despite constant coordination and reordered atom rows',async()=>{
    const f=frames([[2.5,4],[2.6,4],[4,2.5],[4,2.6],[4,3]]);
    f[2].atoms.reverse();f[3].atoms.reverse();
    const original=structuredClone(f);
    const result=await scan(f),[run]=result.runs;
    assert.deepEqual(f,original);
    assert.deepEqual(run.rows.map(r=>r.count),[1,1,1,1,1]);
    assert.equal(run.exchanges.length,1);
    const [e]=run.exchanges;
    assert.deepEqual([e.start.index,e.end.index,e.out,e.in],[2,3,['17'],['42']]);
    assert.deepEqual(run.intervals.map(r=>[r.left,r.right,r.duration]),[[true,false,2],[false,true,2]]);
    assert.equal(run.mean,null);
    const dat=shellDat(result,run);
    assert.match(dat,/17\t42\t3\t4\t3\t4/);
    assert.match(dat,/mean_complete_only=NA/);
    const one=await scan(f,{element:'',ids:['42']});
    assert.equal(one.runs[0].exchanges.length,0);
    assert.equal(one.runs[0].events.length,1);
});

test('hysteresis interrupts unconfirmed runs; entry and exit use onset, not confirmation',async()=>{
    const f=frames([4,2.7,3,2.6,2.6,3,3.5,2.7,3.5,3.6,2.7]);
    const [r]=(await scan(f)).runs;
    assert.deepEqual(r.events.map(e=>[e.action,e.status,e.start.index,e.end.index]),[
        ['in','short',1,1],['in','confirmed',3,4],['out','short',6,6],['out','confirmed',8,9],['in','pending',10,10]]);
    assert.equal(r.complete,1);assert.equal(r.mean,5);
    assert.deepEqual(r.rows.map(row=>row.count),[0,0,0,1,1,1,1,1,0,0,0]);
});

test('segment, equal time and step resets never join pending exchanges or residence intervals',async()=>{
    const f=frames([4,2,2,2,4,2,2,4,4,2]);
    f[2].time=1;f[5].step=0;
    const result=await scan(f,{}, {segments:[{start:7}]});
    assert.deepEqual(result.runs.map(r=>r.reason),['range','time','step','segment']);
    assert.deepEqual(result.runs.map(r=>r.mean),[null,null,null,null]);
    assert.equal(result.runs[0].events[0].status,'pending');
    assert.deepEqual(result.runs[1].intervals.map(v=>[v.left,v.right]),[[true,true]]);
    assert.deepEqual(result.runs[3].events.map(v=>v.status),['pending']);
    assert.doesNotMatch(shellDat(result,result.runs[3]),/confirmed\t(in|out)/);
});

test('undecided initial band, partial intervals and asynchronous in/out do not create an exchange',async()=>{
    const f=frames([[3,4],[2.5,4],[4,4],[4,2],[2,2],[2,2],[4,2]]);
    const [r]=(await scan(f,{dwell:0})).runs;
    assert.equal(r.rows[0].unknown,1);
    assert.equal(r.exchanges.length,0);
    assert.deepEqual(r.intervals.map(e=>[e.id,e.left,e.right]),[
        ['17',true,false],['42',false,true],['17',false,false]]);
    assert.equal(r.complete,1);assert.equal(r.mean,2);
});

test('decimal thresholds are inclusive but a physically shorter dwell or crossing is not accepted',async()=>{
    const f=frames([3.4,3.4,2.7,2.7,3.3,3.3],0.1);
    f.forEach((frame,i)=>frame.time=i/10);
    const opts={clock:'recorded',dwell:0.1};
    const [r]=(await scan(f,opts)).runs;
    near(r.mean,0.2);assert.equal(r.complete,1);
    f[3].time=0.2999999;
    assert.equal((await scan(f,opts)).runs[0].complete,0);
    f[3].time=0.3;f[5].atoms[1].position[0]-=1e-10;
    assert.equal((await scan(f,opts)).runs[0].complete,0);
});

test('LAMMPS metal ps to fs; nonuniform time does not imply constant step spacing',async()=>{
    const times=[0,.001,.003,.008,.012];
    const f=frames([4,2,2,4,4]);
    f.forEach((frame,i)=>Object.assign(frame,{time:times[i],lammps:true,sourceUnits:'metal'}));
    const res=await scan(f,{clock:'recorded',dwell:1.5});
    assert.equal(res.clock,'dump:metal');assert.equal(res.unit,'fs');
    assert.equal(res.runs[0].mean,7);
    assert.equal((await scan(f,{clock:'step',dt:2})).runs[0].mean,4);
    f[1].sourceUnits='lj';
    await assert.rejects(scan(f,{clock:'recorded'}),{reason:'time'});
    await assert.rejects(scan(f,{clock:'step'}),{reason:'step'});
});

test('CP2K title with D exponents, no fabricated IDs: order must be explicitly confirmed',async()=>{
    const xyz=[4,2,2,4,4].map((x,i)=>'2\ni = '+i+', time = '+i+'D+01, E = -1\nNa 0 0 0\nO '+x+' 0 0\n').join('');
    const p=parseStructure(xyz,'xyz'),f=Array.from({length:p.count},(_,i)=>p.getFrame(i));
    await assert.rejects(scan(f,{clock:'recorded'}),{reason:'ids'});
    const result=await scan(f,{clock:'recorded',assumeOrder:true});
    assert.equal(result.runs[0].mean,20);assert.equal(result.byId,false);
    f[2].atoms.reverse();await assert.rejects(scan(f,{assumeOrder:true}),{reason:'identity'});
});

test('NIST SPC/E reference cell 4 and rigid water geometry: synthetic oxygen replacement across tilted c',async()=>{
    // https://www.nist.gov/mml/csd/chemical-informatics-group/spce-water-reference-calculations-non-cuboid-cell-10a-cutoff
    // Sections 2/7: OH 1 Å, HOH 109.47°, 36 Å edges, beta=60°. The center and
    // positions below are analytical fixtures, NOT a measured NIST exchange.
    const c=[18,0,18*Math.sqrt(3)],angle=109.47*Math.PI/180;
    const f=frames([[2,4],[2,4],[4,2],[4,2]]);
    for (const frame of f) {
        frame.cell=[[36,0,0],[0,36,0],c];frame.pbc=[true,true,true];
        const [,a,b]=frame.atoms;
        a.position=[18+a.position[0],0,c[2]];
        b.position[0]*=-1;
        for (const site of [a,b]) {
            const [x,y,z]=site.position;
            frame.atoms.push({id:site.id+1,element:'H',position:[x,y+1,z]},
                {id:site.id+2,element:'H',position:[x,y+Math.cos(angle),z+Math.sin(angle)]});
        }
    }
    const [r]=(await scan(f,{periodic:true})).runs;
    assert.equal(r.neighbors,2);assert.equal(r.exchanges.length,1);
    assert.deepEqual(r.exchanges[0].out,['17']);assert.deepEqual(r.exchanges[0].in,['42']);
    // Independent finite enumeration; no production image code supplies the expected values.
    const candidates=[];
    for (let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++)
        candidates.push(Math.hypot(22+36*i+18*k,36*j,c[2]*(1+k)));
    near(Math.min(...candidates),4);
    near(r.events.find(e=>e.action==='out').distance,Math.min(...candidates));
    assert.equal((await scan(f)).runs[0].exchanges.length,0);
    f.forEach(frame=>frame.pbc[2]=false);
    assert.equal((await scan(f,{periodic:true})).runs[0].exchanges.length,0);
});

test('skew nearest image beats fractional rounding, even though both fractions are below half',async()=>{
    const f=frames([7.7,7.7]);
    for (const frame of f) {
        frame.cell=[[10,0,0],[8,6,0],[0,0,10]];frame.pbc=[true,true,true];
        frame.atoms[1].position[1]=2.4;
    }
    // 0.45a + 0.40b minus a = (-2.3,2.4,0), length sqrt(11.05).
    const r=await scan(f,{periodic:true,inner:3.33,outer:3.5});
    assert.deepEqual(r.runs[0].rows.map(row=>row.count),[1,1]);
    f[1].pbcKnown=[true,false,true];await assert.rejects(scan(f,{periodic:true}),{reason:'pbc'});
});

test('missing/duplicate IDs, unverified units, invalid inputs and cancellation fail closed',async()=>{
    const f=frames([4,2,2]);
    await assert.rejects(scan(f,{outer:2.8}),{reason:'thresholds'});
    await assert.rejects(scan(f,{periodic:true}),{reason:'pbc'});
    await assert.rejects(scan(f,{center:'17',ids:['17'],element:''}),{reason:'selection'});
    await assert.rejects(scan(f,{center:'999'}),{reason:'missing'});
    await assert.rejects(scan(f,{}, {signal:AbortSignal.abort()}),{name:'AbortError'});
    f[2].atoms[1].id=1;await assert.rejects(scan(f),{reason:'ids'});
    f[2].atoms[1].id=9;await assert.rejects(scan(f),{reason:'identity'});
    f[2].units='native';await assert.rejects(scan(f),{reason:'unit'});
});
