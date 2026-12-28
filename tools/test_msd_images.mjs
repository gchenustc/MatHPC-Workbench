import test from 'node:test';
import assert from 'node:assert/strict';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';
import {computeMsd,msdData,fitDiffusion} from '../web/structure/msd.mjs';

const skew=[[10,0,0],[8,6,0],[0,0,12]], diagonal=[[10,0,0],[0,6,0],[0,0,12]];
const base={start:0,dt:1,stepsPerFrame:1,timeBasis:'frames',coordinates:'mic',elements:[],ids:[],
    groups:['all'],directions:['total','x','y','z']};

function trajectory(cell,pbc,frames,n=256){
    const rows=frames.map((point,step)=>{
        const atoms=Array.from({length:n},(_,i)=>({id:i+1,element:i%2?'O':'Li',
            position:point.map((d,j)=>d+(j===2?i/1024:0))}));
        if(step%2)atoms.reverse();
        return {units:'angstrom',explicitIds:true,step,cell,pbc,atoms};
    });
    return {count:rows.length,getFrame:i=>rows[i]};
}

const config=(s,extra={})=>({...base,end:s.count-1,...extra});
const curves=result=>result.channels.map(c=>Array.from(c.values));
const select=result=>new Set(result.channels.map(c=>c.key));
const xyz=[true,true,true];

test('MSD crosses two lattice faces with reordered IDs and preserves the nonperiodic component',async()=>{
    const source=trajectory(skew,[true,true,false],[[17,5,1],[0,0,11],[1,1,10],[2,2,9]]);
    const result=await computeMsd(source,config(source));
    // The first increment is (-17,-5,+10)+a+b=(1,1,+10). Do not wrap z.
    assert.deepEqual(curves(result),[[0,102,89,82],[0,1,4,9],[0,1,4,9],[0,100,81,64]]);
    const chosen=select(result),fit=fitDiffusion(result,chosen,0,3);
    assert.equal(fit.fits.length,4);
    assert.match(msdData(result,chosen,fit),/Diffusion fit: 0–3 fs/);
    const drift=await computeMsd(source,config(source,{drift:'mean'}));
    for(const values of curves(drift))assert.deepEqual(values,[0,0,0,0]);
});

test('MSD retains the exact half-cell tie direction and multi-box steps',async()=>{
    const frames=[[0,0,0],[5,0,0],[6,0,0],[-23,0,0]];
    const source=trajectory(diagonal,xyz,frames);
    const result=await computeMsd(source,config(source));
    assert.deepEqual(curves(result)[1],[0,25,16,9]);
    const reverse=trajectory(diagonal,xyz,frames.map(row=>row.map(x=>-x)));
    const negative=await computeMsd(reverse,config(reverse));
    assert.deepEqual(curves(negative)[1],[0,25,36,49]);
});

test('MSD finds the closest tilted image even when rounding the fractional axes would fail',async()=>{
    // f=(.45,.45,0), but subtracting b gives (.1,-3.3,0).
    const source=trajectory(skew,xyz,[[0,0,0],[8.1,2.7,0],[8.2,2.8,0]]);
    const result=await computeMsd(source,config(source));
    assert.ok(Math.abs(result.channels[0].values[1]-10.9)<1e-11);
    assert.ok(Math.abs(result.channels[0].values[2]-10.28)<1e-11);
});

async function check(source,extra={},runtime){
    const settings=config(source,extra);
    const exact=await computeMsd(source,settings,{loadKernel:null});
    const actual=await computeMsd(source,settings,runtime);
    const {images,...payload}=actual;
    assert.deepEqual(payload,exact);
    const exportData=r=>msdData(r,select(r),fitDiffusion(r,select(r),0,r.times.length-1));
    assert.equal(exportData(actual),exportData(exact));
    return images;
}

test('MSD certifies only unique short steps and keeps exact long, tied and multi-box steps',async()=>{
    const rows=[[9,0,0],[0,0,0],[5,0,0],[36,0,0],[37,1,0]];
    const source=trajectory(diagonal,xyz,rows);
    assert.deepEqual(await check(source),{classified:512,total:1024});
    const skewed=trajectory(skew,[true,true,false],[[17,5,1],[0,0,1],[1,1,1],[2,2,1]]);
    // A different velocity per species, repeated face crossings and shuffled rows.
    for(let i=0;i<skewed.count;i++)for(const atom of skewed.getFrame(i).atoms){
        if(atom.id%2===0)atom.position[2]-=i/4;
    }
    for(const drift of ['none','mean','mass']){
        const extra={averageOrigins:true,drift,groups:['all','element']};
        assert.deepEqual(await check(skewed,extra),{classified:768,total:768});
        const selected=await check(skewed,{...extra,elements:['Li']});
        if(drift==='none')assert.equal(selected,undefined);
        else assert.deepEqual(selected,{classified:768,total:768});
    }
});

test('MSD splits at the scratch boundary and resets partial writes between tiles',async()=>{
    const n=8187,source=trajectory(diagonal,xyz,[[9,5,11],[0,0,0],[1,1,1]],n);
    const k=await createDistanceKernel(),run=k.motionShifts,calls=[];
    k.motionShifts=(count,...args)=>{
        calls.push(count);
        if(calls.length===2)return true;
        return run(count,...args);
    };
    const images=await check(source,{}, {loadKernel:()=>k});
    assert.deepEqual(calls,[8184,3,8184,3]);
    assert.deepEqual(images,{classified:2*n-3,total:2*n});
    assert.equal(run(8185,7,1),false);
    assert.equal(run(1,0,1),false);
    for(const range of [NaN,Infinity,0,-1,1e93])assert.equal(run(1,7,range),false);
});

test('MSD recovers from corrupt, forbidden and plausible but wrong shifts before accumulation',async()=>{
    const source=trajectory(skew,[true,true,false],[[17,5,1],[0,0,1],[17,5,1]]);
    for(const failure of ['reserved','axis','truncated','large','wrong','throws','false']){
        const kernel=await createDistanceKernel(),run=kernel.motionShifts;
        kernel.motionShifts=(n,...args)=>{
            if(failure==='throws')throw new WebAssembly.RuntimeError('trap');
            if(failure==='false')return false;
            if(failure==='wrong'){kernel.bands.fill(0,0,n);return true;}
            if(failure==='truncated')return run(n-1,...args);
            const ok=run(n,...args);
            kernel.bands[n-1]={reserved:3,axis:16,large:43}[failure];
            return ok;
        };
        assert.deepEqual(await check(source,{}, {loadKernel:()=>kernel}),{classified:0,total:512},failure);
    }
    assert.equal(await check(source,{}, {loadKernel:()=>{throw Error('unavailable');}}),undefined);
});

test('MSD leaves raw, image, nonperiodic, tiny and degenerate cases on their original paths',async()=>{
    const points=[[9,0,0],[0,0,0],[1,0,0]];
    const source=trajectory(diagonal,xyz,points);
    let loads=0;
    const runtime={loadKernel(){loads++;return createDistanceKernel();}};
    assert.equal(await check(source,{coordinates:'raw'},runtime),undefined);
    for(let i=0;i<source.count;i++){
        const frame=source.getFrame(i);
        frame.coordinateKind='image';
        for(const atom of frame.atoms)atom.unwrappedPosition=[9+i,0,atom.position[2]];
    }
    assert.equal(await check(source,{coordinates:'auto'},runtime),undefined);
    assert.equal(await check(trajectory(diagonal,[false,false,false],points),{},runtime),undefined);
    assert.equal(await check(trajectory(diagonal,xyz,points,60),{},runtime),undefined);
    assert.equal(loads,0);
    const flat=trajectory([[10,0,0],[0,6,0],[0,0,0]],[true,true,false],points);
    assert.equal(await check(flat,{},runtime),undefined);
    assert.equal((await computeMsd(flat,config(flat))).channels[0].values[2],4);
});

test('MSD still rejects discontinuities and propagates cancellation while the kernel loads',async()=>{
    const source=trajectory(diagonal,xyz,[[9,0,0],[0,0,0],[1,0,0]]);
    const controller=new AbortController(),reason=Error('cancel during load');
    await assert.rejects(computeMsd(source,config(source),{
        signal:controller.signal,loadKernel:()=>{controller.abort(reason);throw Error('unavailable');}
    }),error=>error===reason);
    source.getFrame(2).cell=skew;
    await assert.rejects(computeMsd(source,config(source)),/第 3 帧.*晶胞/);
    source.getFrame(2).cell=diagonal;
    source.getFrame(2).atoms[5].id=1;
    await assert.rejects(computeMsd(source,config(source)),/第 3 帧.*重复/);
    source.getFrame(2).atoms[5].id=6;
    source.getFrame(2).atoms[3].position[0]=NaN;
    await assert.rejects(computeMsd(source,config(source)),/缺少可用的原子坐标/);
});

test('MSD respects every periodic mask at different scales, including a reversed cell axis',async()=>{
    for(const scale of [1e-7,1,1e7])for(let mask=1;mask<8;mask++){
        const axes=xyz.map((_,i)=>Boolean(mask & (1<<i)));
        const cell=[[-10,0,0],[7,6,0],[1,2,12]].map(v=>v.map(x=>x*scale));
        const frames=Array.from({length:5},(_,s)=>{
            const f=axes.map((on,i)=>on?(s%2 ? .01+.01*i : .99-.01*i):0);
            return xyz.map((_,j)=>f.reduce((sum,x,i)=>sum+x*cell[i][j],0));
        });
        const source=trajectory(cell,axes,frames,128);
        assert.deepEqual(await check(source,{coordinates:'auto'}),{classified:512,total:512});
    }
});

test('MSD checks explicit identities in the chosen first frame, including filtered-out atoms',async()=>{
    const source=trajectory(diagonal,xyz,[[9,0,0],[0,0,0],[1,0,0],[2,0,0]]);
    const options=config(source,{start:1});
    const first=source.getFrame(1).atoms;
    first[2].id=String(first[0].id);
    let attempts=0;
    for(const extra of [{},{coordinates:'raw'},{ids:['1']}]){
        await assert.rejects(computeMsd(source,{...options,...extra},{
            loadKernel:()=>{attempts++;return createDistanceKernel();}
        }),/第 2 帧含有重复原子 ID/);
    }
    assert.equal(attempts,0);
    first[2].id=254;
    const expected=await check(source,{start:1});
    assert.deepEqual(expected,{classified:512,total:512});
});

test('MSD reports blank IDs at either end of a selection and still accepts ID zero',async()=>{
    const source=trajectory(diagonal,xyz,[[9,0,0],[0,0,0],[1,0,0]],4);
    const settings=config(source,{ids:['0']});
    for(let row=0;row<source.count;row++)source.getFrame(row).atoms.find(a=>a.id===1).id=0;
    assert.deepEqual(curves(await computeMsd(source,settings))[0],[0,1,4]);
    for(const row of [0,2]){
        const atom=source.getFrame(row).atoms[1],saved=atom.id;
        for(const invalid of [null,undefined,'','  ',NaN,Infinity]){
            atom.id=invalid;
            await assert.rejects(computeMsd(source,settings),new RegExp('第 '+(row+1)+' 帧.*无效的原子 ID'));
        }
        atom.id=saved;
    }
});
