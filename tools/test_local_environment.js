'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const modules=Promise.all(['local-order','local-strain','local-environment','geometry-edit'].map(n=>import('../web/structure/'+n+'.mjs')));
const I=[[1,0,0],[0,1,0],[0,0,1]];
function sample(points,cell=I){
    return {cell,pbc:[!!cell,!!cell,!!cell],units:'angstrom',explicitIds:true,
        atoms:points.map((p,i)=>({position:p,id:i+1,element:'Pt'}))};
}
const fcc=()=>sample([[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]]);
const bcc=()=>sample([[0,0,0],[.5,.5,.5]]);
const hcp=()=>sample([[0,0,0],[.5,Math.sqrt(3)/6,Math.sqrt(2/3)]],[[1,0,0],[.5,Math.sqrt(3)/2,0],[0,0,Math.sqrt(8/3)]]);
const phi=(Math.sqrt(5)+1)/2;
function ico(){
    const points=[[0,0,0]];
    for(const a of [1,-1])for(const b of [phi,-phi])points.push([0,a,b],[a,b,0],[b,0,a]);
    return sample(points,null);
}
const transform=(frame,op,add=[0,0,0])=>({...frame,cell:frame.cell?.map(op),
    atoms:frame.atoms.map(a=>({...a,position:op(a.position).map((v,i)=>v+add[i])}))});
const close=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,String(x)+' != '+String(y));
const model=async(frame,options={})=>(await modules)[2].createEnvironment(frame,{cutoff:.85,compare:true,...options});
test('CNA and Q order on primitive and conventional FCC, BCC, HCP, ICO, unknown and isolated sites',async()=>{
    const primitive=sample([[0,0,0]],[[0,.5,.5],[.5,0,.5],[.5,.5,0]]);
    for(const [frame,cutoff,count,type] of [[fcc(),.85,12,1],[primitive,.85,12,1],[bcc(),1.2,14,3],
        [hcp(),1.15,12,2],[ico(),2.2,12,4],[sample([[0,0,0]]),1.1,6,0],[sample([[0,0,0]],null),1,0,0]]){
        const {fields,stats}=(await model(frame,{cutoff,compare:false}))(null,0);
        assert.equal(fields.cn[0],count);assert.equal(fields.type[0],type);
        if(type===1){close(fields.q4[0],Math.sqrt(7/192));close(fields.q6[0],.5745242597140697);}
        if(type===2){close(fields.q4[0],.097222222);close(fields.q6[0],.484761685);}
        if(type===3){close(fields.q4[0],.036369648);close(fields.q6[0],.51068823);}
        if(count===0){assert.ok(Number.isNaN(fields.q4[0]));assert.equal(stats.ordered,0);}
        if(type!==4)assert.ok(fields.type.every(t=>t===type));
    }
});
test('rotation, translation, origin, tilted cell and ID reordering leave strain unchanged',async()=>{
    const ref=fcc(),evaluate=await model(ref);
    const rot=([x,y,z])=>[(x-y)/Math.sqrt(2),(x+y)/Math.sqrt(2),z];
    const target=transform(ref,rot,[13,-8,14]);
    target.atoms.reverse();
    // Independently wrap each atom through different cells.
    for(let i=0;i<target.atoms.length;i++)target.atoms[i].position=target.atoms[i].position.map((n,d)=>n+(i-2)*target.cell[i%3][d]);
    const {stats,fields}=evaluate(target,5);
    assert.equal(stats.valid,4);assert.equal(stats.FCC,4);assert.equal(stats.changePct,0);
    for(const key of ['shear','hydro','volume','d2','deltaQ6','exx','exy','eyz','exz'])
        for(const x of fields[key])close(x,0,1e-12);
});
test('local affine deformation recovers dilation, signed volume, shear and squared residual',async()=>{
    const ref=fcc(),evaluate=await model(ref);
    const expanded=transform(ref,v=>v.map(x=>x*1.1));
    let {fields,stats}=evaluate(expanded,1);
    close(stats.volume,.331);close(stats.hydro,.105);close(stats.shear,0);close(stats.d2,0);
    for(const v of fields.exx)close(v,.105);
    const shear=transform(ref,([x,y,z])=>[x+.2*y,y,z]);
    ({fields,stats}=evaluate(shear,2));close(stats.hydro,.02/3);close(stats.volume,0);close(stats.d2,0);
    close(fields.exy[0],.1);close(fields.eyy[0],.02);close(stats.shear,Math.sqrt(.01+.02**2/3));
    const shifted=structuredClone(ref);
    shifted.atoms[0].position[1]+=.09;
    assert.ok(evaluate(shifted,3).stats.d2>0);
    const [,{fitStrain}]=await modules;
    const vectors=[...I,[-1,0,0],[0,-1,0],[0,0,-1]];
    const noisy=structuredClone(vectors);
    noisy[0][1]+=.1;noisy[3][1]+=.1;
    close(fitStrain(vectors,noisy).d2,.02);
    assert.equal(fitStrain(vectors,vectors.map(([x,y])=>[x,y,0])),undefined);
    assert.equal(fitStrain(I,[I[1],I[0],I[2]]),undefined);
});
test('explicit image history distinguishes lattice slips from ordinary periodic wrapping',async()=>{
    const ref=fcc();ref.coordinateKind='image';
    for(const a of ref.atoms)a.unwrappedPosition=a.position.slice();
    const target=structuredClone(ref);
    target.atoms[2].unwrappedPosition[0]+=1;
    const direct=(await model(ref))(target,2);
    assert.equal(direct.stats.mode,'file');assert.ok(direct.stats.d2>0);
    close((await model(ref,{mode:'mic'}))(target,2).stats.d2,0);
    const deformed=transform(ref,([x,y,z])=>[x*1.05,y*1.05,z*1.05]);
    for(let i=0;i<4;i++){
        ref.atoms[i].unwrappedPosition[0]+=i;
        deformed.atoms[i].unwrappedPosition=ref.atoms[i].unwrappedPosition.map(x=>x*1.05);
    }
    const {stats}=(await model(ref))(deformed,2);
    close(stats.volume,1.05**3-1);close(stats.d2,0);
    delete target.atoms[0].unwrappedPosition;
    const evaluate=await model(ref);
    assert.throws(()=>evaluate(target,2),/有效/);
});
test('ambiguous frames and degenerate sites are never reported as strain-free',async()=>{
    const ref=fcc(),evalOne=await model(ref);
    for(const mutate of [f=>f.atoms.reverse().pop(),f=>f.atoms[1].id=1,f=>f.atoms[0].element='Al',
        f=>f.atoms[1].id=17,f=>f.units='raw',f=>f.pbc[0]=false,f=>f.explicitIds=false,f=>f.pbcKnown=[false,true,true]]){
        const bad=fcc();mutate(bad);assert.throws(()=>evalOne(bad,1));
    }
    const missing=fcc();missing.explicitIds=false;
    assert.equal((await model(missing,{assumeOrder:true}))(structuredClone(missing),1).stats.FCC,4);
    const planar=sample([[0,0,0]],[[1,0,0],[0,1,0],[0,0,4]]);
    planar.pbc[2]=false;
    const {stats,fields}=(await model(planar,{cutoff:1.2}))(null,0);
    assert.equal(fields.neighbors[0],4);assert.equal(stats.valid,0);
    assert.ok(Number.isNaN(fields.d2[0]) && Number.isNaN(stats.maxShear) && Number.isNaN(stats.shear));
    await assert.rejects(model(sample([[0,0,0],[1,0,0]])),/重合/);
    await assert.rejects(model(ref,{cutoff:55}),/近邻过多/);
});
test('candidate changes compare adjacent samples while site tables refer to the reference frame',async()=>{
    const [,,{localSeriesTable,localSiteTable,candidates}]=await modules;
    const ref=fcc(),options={cutoff:.85,compare:true,reference:0};
    const evaluate=await model(ref,options);
    const a=evaluate(null,0),expanded=transform(ref,v=>v.map(x=>x*1.3));
    const b=evaluate(expanded,2);evaluate(null,0,{advance:false});
    const c=evaluate(expanded,4),d=evaluate(null,6);
    const rows=[a,b,c,d].map(r=>r.stats);
    assert.equal(b.stats.lost,4);assert.equal(c.stats.transitionPct,0);assert.equal(c.stats.changePct,100);
    assert.equal(d.stats.transitionPct,100);assert.equal(d.stats.changePct,0);
    assert.deepEqual(candidates(rows,10).map(r=>r.frame),[3,7]);
    assert.match(localSiteTable(options,b),/shear\thydro\tvolume\td2/);
    assert.match(localSeriesTable(options,b,rows),/transitionPct\tvalid/);
});
