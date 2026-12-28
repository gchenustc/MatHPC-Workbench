import test from 'node:test';
import assert from 'node:assert/strict';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';
import {localStrain,fitStrain,strainFields} from '../web/structure/local-strain.mjs';
import {cleanConfig,createEnvironment,localSeriesTable,localSiteTable} from '../web/structure/local-environment.mjs';

const unit=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const open=[false,false,false],pbc=[true,true,true],axes10=[[10,0,0],[0,10,0],[0,0,10]];
const close=(a,b,tolerance=1e-13)=>assert.ok(Math.abs(a-b)<tolerance,a+' != '+b);

// Isolate the fit from changes in the target neighbor count. One fixed
// reference neighborhood and a varying target, with unconnected filler sites.
function evaluate(vectors,now,{kernel,axes=open,cell=axes10,mode='open',n=64}={}){
    const frame=positions=>({cell,atoms:Array.from({length:n},(_,i)=>({position:positions[i-1]??[0,0,0]}))});
    const list=vectors.map(([x,y,z],i)=>({x,y,z,j:i+1}));
    const shell=i=>i===0?list:[];
    const metrics={},match=Int32Array.from({length:n},(_,i)=>i);
    const data=localStrain(frame(vectors),frame(now),axes,{shell},2,match,mode,null,{kernel,metrics});
    const fit=Object.fromEntries(strainFields.map(k=>[k,data[k][0]]));
    return {fit,metrics,data};
}
function pair(vectors,now,options){
    const result=evaluate(vectors,now,options);
    const exact=evaluate(vectors,now,{...options,kernel:null});
    assert.deepEqual(result.data,exact.data);
    return result;
}

test('a single displaced neighbor leaves two residuals, with an unnormalized D²min',async()=>{
    const kernel=await createDistanceKernel();
    const now=[[1,.3,0],...unit.slice(1)];
    const {fit,metrics}=pair(unit,now,{kernel});
    // For ±x the normal xx is 2. F_yx=.3/2 and E_xy=F_yx/2.
    close(fit.exy,.075);close(fit.exx,.01125);close(fit.hydro,.00375);
    close(fit.d2,2*.15**2);assert.equal(fit.volume,0);assert.equal(metrics.fits,1);
    assert.deepEqual(fit,fitStrain(unit,now));
    const expanded=unit.map(([x,y,z])=>[x*(1+1e-8),y,z]);
    const tiny=pair(unit,expanded,{kernel}).fit;
    close(tiny.exx,1.000000005e-8,3e-16);close(tiny.volume,1e-8,3e-16);close(tiny.d2,0);
});

test('coplanar, reflected and nearly singular sites never gain a spurious zero-strain fit',async()=>{
    const kernel=await createDistanceKernel();
    for(const [vectors,now] of [[unit.slice(0,4),unit.slice(0,4)],[unit,unit.map(([x,y,z])=>[-x,y,z])],
        [unit,unit.map(([x,y,z])=>[x,y,z*1e-11])],[unit.slice(0,2),unit.slice(0,2)]]){
        const {metrics,fit}=pair(vectors,now,{kernel});
        assert.equal(metrics.fits,0);assert.ok(Object.values(fit).every(Number.isNaN));
    }
    for(const z of [.999999e-6,1e-6,1.000001e-6]){
        const v=unit.map(([x,y,a])=>[x,y,a*z]);
        const {metrics,fit}=pair(v,v,{kernel});
        assert.equal(Number.isFinite(fit.d2),z>1e-6);
        assert.equal(metrics.fits,Number(z>1e-6));
    }
});

test('partial periodicity, reversed axes and ambiguous half boxes preserve the signed MIC choice',async()=>{
    const kernel=await createDistanceKernel();
    for(const a of [-10,10]){
        const cell=[[a,0,0],...axes10.slice(1)],axes=[true,false,false];
        for(const dx of [-20,-10,-5,0,5,10,20]){
            const now=[[1+dx,0,0],...unit.slice(1)];
            const {fit,metrics}=pair(unit,now,{kernel,cell,axes,mode:'mic'});
            if(dx%10===0){assert.equal(fit.d2,0);assert.equal(fit.volume,0);}
            assert.equal(metrics.fits,Number(Math.abs(dx)===10||dx===0));
        }
        const now=[[1,0,10],...unit.slice(1)];
        const {fit}=pair(unit,now,{kernel,cell,axes,mode:'mic'});
        assert.equal(fit.d2,50);assert.equal(fit.exz,2.5);
    }
});

test('reversed atom IDs, changing cells and wrapped or explicit motion preserve all fields and exports',async()=>{
    const kernel=await createDistanceKernel();
    for(const kind of ['direct','image','unwrapped','tilted','open','film']){
        const ref={cell:[[8,0,0],[kind==='tilted'?.875:0,8,0],[0,0,8]],units:'angstrom',
            pbc:kind==='open'?open:kind==='film'?[true,true,false]:pbc,
            explicitIds:true,step:0,coordinateKind:kind,atoms:Array.from({length:64},(_,i)=>{
                const position=[i%4*2,(i>>2)%4*2,(i>>4)*2];
                return {id:100+i,element:'Si',position,unwrappedPosition:position.slice()};
            })};
        const settings=cleanConfig({cutoff:2.3,strainCutoff:3.1,compare:true});
        const target=structuredClone(ref);target.atoms.reverse();target.step=1;
        target.cell[2][2]*=1.05;
        for(const a of target.atoms){
            a.position[0]+=.08*Math.cos(7*a.id);
            a.position[2]*=1.05;
            a.unwrappedPosition=a.position.slice();
            if(a.position[0]<0 && ref.pbc[0] && kind!=='unwrapped')a.position[0]+=8;
        }
        if(kind==='tilted')target.atoms[3].position[1]-=8;
        const prior=structuredClone([ref,target]);
        const a=createEnvironment(ref,settings,null,{kernel}),b=createEnvironment(ref,settings),rows=[],control=[];
        for(const [i,f] of [null,target].entries()){
            const metrics={};
            const one=a(f,i,{metrics}),two=b(f,i);
            assert.ok(metrics.fits>=60,kind+' accelerated '+metrics.fits);
            assert.deepEqual(one,two);
            assert.equal(localSiteTable(settings,one),localSiteTable(settings,two));
            rows.push(one.stats);control.push(two.stats);
            assert.equal(localSeriesTable(settings,one,rows),localSeriesTable(settings,two,control));
        }
        assert.deepEqual([ref,target],prior);
    }
});

test('traps and invalid outputs replay the full, intact reference shell',async()=>{
    const real=await createDistanceKernel();
    for(const n of [0,1,2,121,2**32+4,3.1])assert.equal(real.localStrain(n),0);
    for(const omitted of [22,25,31,32,35]){
        pair(unit,unit,{kernel:real});
        const kernel={...real,localStrain(n){
            const stale=real.xyz[omitted],status=real.localStrain(n);
            real.xyz[omitted]=stale;
            return status;
        }};
        const {fit,metrics}=pair(unit,[[1,.3,0],...unit.slice(1)],{kernel});
        assert.equal(metrics.fits,0);close(fit.d2,.045);
    }
    for(const bad of ['trap','truncated','nan','negative','jacobian','overflow']){
        const kernel={...real,localStrain(n){
            const status=real.localStrain(n);
            if(bad==='trap')throw Error('deliberate trap');
            if(bad==='truncated')return 0;
            if(bad==='nan')real.xyz[28]=NaN;
            if(bad==='negative')real.xyz[25]=-1;
            if(bad==='jacobian')real.xyz[34]=-1;
            if(bad==='overflow')real.xyz[22]=Infinity;
            return status;
        }};
        const {fit,metrics}=pair(unit,[[1,.3,0],...unit.slice(1)],{kernel});
        assert.equal(metrics.fits,0);close(fit.d2,.045);
    }
    assert.equal(pair(unit,unit,{kernel:real,n:63}).metrics.fits,0);
    assert.equal(pair(unit,unit,{kernel:real,n:64}).metrics.fits,1);
});

test('large, skew and almost flat neighborhoods keep the original finite and missing-value decisions',async()=>{
    const kernel=await createDistanceKernel();
    let seed=20261228;
    const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32-.5)*2;
    for(let i=0;i<160;i++){
        const n=[3,4,6,12,14,18,120,121][i%8],scale=10**(random()*3),z=i%5===0?1e-6:1;
        const ref=Array.from({length:n},()=>[random()*scale,random()*scale,random()*scale*z]);
        const now=ref.map(([x,y,z])=>[x+.1*y,y+z,z+.01*scale*random()]);
        const skew=i%3===0,cell=[[10,0,0],[skew?-1.3:0,10,0],[0,0,10]];
        const {metrics}=pair(ref,now,{kernel,cell,axes:pbc,mode:'mic',n:Math.max(64,n+1)});
        if(n>120)assert.equal(metrics.fits,0);
    }
});
