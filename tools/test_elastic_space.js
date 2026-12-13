'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const {stiffness}=require('./native-fixtures.cjs');
const m={},close=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const dot=(u,v)=>u.reduce((s,x,i)=>s+x*v[i],0);
let S;
before(async()=>{
    for(const f of ['elastic-tensor','elastic-space','elastic-globe'])Object.assign(m,await import('../web/structure/'+f+'.mjs'));
    const c=stiffness.map(row=>row.slice());
    c[0][5]=c[5][0]=-13;c[1][4]=c[4][1]=7;c[3][4]=c[4][3]=6;
    S=m.elasticProperties(c).S;
});
test('Sphere directions are welded, antipodal, and include Cartesian and cubic symmetry directions',()=>{
    for(const d of m.divisions){
        const {points:p,triangles:t}=m.directionGrid(d),set=new Set();
        assert.equal(p.length,3*(6*d*d+2));assert.equal(t.length,36*d*d);
        for(let i=0;i<p.length;i+=3){const v=p.slice(i,i+3);close(dot(v,v),1);set.add(v.join(','));}
        assert.equal(set.size,p.length/3);
        for(let i=0;i<p.length;i+=3)assert.ok(set.has(p.slice(i,i+3).map(x=>-x).join(',')));
        assert.ok(set.has('0,0,1'));
        const edges=new Map();
        for(let i=0;i<t.length;i+=3)for(let j=0;j<3;j++){
            const a=t[i+j],b=t[i+(j+1)%3],key=Math.min(a,b)+','+Math.max(a,b);
            edges.set(key,(edges.get(key)||0)+(a>b?1:-1));
        }
        assert.equal(edges.size,t.length/2);assert.ok([...edges.values()].every(v=>v===0));
    }
    assert.throws(()=>m.directionGrid(50000),{problem:'limits'});
});
test('Exact transverse envelopes bound arbitrary directions and return different shear and lateral extrema',()=>{
    const d=m.transverseEnvelope(S,[2,3,-7]),D=m.transverseEnvelope(S,[-2,-3,7]);
    assert.ok(Math.abs(dot(d.directions.Gmin,d.directions.numin))<.999);
    for(const key of m.fields3D){
        close(d[key],D[key]);
        const axis=d.directions[key];
        if(!axis)continue;
        close(dot(axis,d.n),0);close(dot(axis,axis),1);
        close(m.directionElastic(S,d.n,axis)[key[0]==='G'?'G':'nu'],d[key]);
    }
    for(let i=0;i<=1440;i++){
        const a=Math.PI*i/1440;
        const v=d.directions.Gmin.map((x,j)=>x*Math.cos(a)+d.directions.Gmax[j]*Math.sin(a));
        const {G,nu}=m.directionElastic(S,d.n,v);
        assert.ok(G>=d.Gmin-1e-10&&G<=d.Gmax+1e-10&&nu>=d.numin-1e-10&&nu<=d.numax+1e-10);
    }
    assert.throws(()=>m.transverseEnvelope(S,[0,0,0]),{problem:'elasticVector'});
    assert.throws(()=>m.transverseEnvelope(null,[1,0,0]),{problem:'elasticScale'});
});
test('An isotropic solid gives the same envelope everywhere, including in a repeated eigenspace',()=>{
    const c=stiffness.map((row,i)=>row.map((_,j)=>i<3&&j<3?i===j?160:60:i===j?50:0));
    const mesh=m.elasticSurface(m.elasticProperties(c).S,12);
    for(const key of m.fields3D)for(const v of mesh.values[key])close(v,mesh.values[key][0]);
    close(mesh.values.Gmax[5],50);close(mesh.values.numin[10],60/220);
    assert.ok(m.globeGeometry(mesh,'numax',false).scale.flat);
});
test('A negative transverse response stays signed in the surface and all DAT outputs carry separate m vectors',()=>{
    const c=stiffness.map(row=>row.slice());c[0][1]=c[1][0]=-16;
    const result=m.elasticProperties(c),mesh=m.elasticSurface(result.S,12);
    const {lo,hi}=mesh.bounds.numin;
    assert.ok(mesh.values.numin[lo]<0&&mesh.values.numin[hi]>0);
    const g=m.globeGeometry(mesh,'numin',false);
    assert.ok(g.scale.start<0&&g.scale.end>0);close(g.scale.code(0),128);
    for(const [type,count,width] of [['surface',866,21],['direction',1,21],['extrema',12,9]]){
        const dat=m.surfaceDat('synthetic',{kind:'total',line:10,run:2},mesh,type,m.transverseEnvelope(result.S,[2,-1,0]));
        assert.match(dat,/zero initial stress/);assert.match(dat,/sampled, not guaranteed global/);
        const rows=dat.trim().split('\n').filter(s=>!s.startsWith('#'));
        assert.equal(rows.length,count);assert.ok(rows.every(s=>s.split('\t').length===width));
    }
});
test('Software picking sees the front and rotates with the camera, with no holes at cube seams',()=>{
    const mesh=m.elasticSurface(S,12);
    for(const [yaw,pitch] of [[0,0],[1.1,.2],[-1.2,Math.PI/2],[-.7,-1.1]]){
        const axes=m.cameraAxes(yaw,pitch),r=m.rasterSurface(m.globeGeometry(mesh,'E',false),axes,100);
        close(dot(r.pick(0,0),axes[2]),1,.00005);assert.equal(r.pick(.9,.9),undefined);
        for(let i=0;i<360;i++){
            const a=i*Math.PI/180,n=r.pick(.88*Math.cos(a),.88*Math.sin(a));
            assert.ok(n&&dot(n,axes[2])>0);
        }
    }
});

test('Grid refinement compares each extremum against an independently generated coarse grid',()=>{
    const coarse=m.elasticSurface(S,12),mesh=m.elasticSurface(S,24);
    assert.equal(mesh.check.size,coarse.size);
    for(const key of m.fields3D){
        const c=mesh.check[key];
        close(c.lo,Math.min(...coarse.values[key]));close(c.hi,Math.max(...coarse.values[key]));
        assert.ok(c.deltaLo<=0&&c.deltaHi>=0);
        close(c.deltaLo,Math.min(...mesh.values[key])-c.lo);
        close(c.deltaHi,Math.max(...mesh.values[key])-c.hi);
    }
    const dat=m.surfaceDat('synthetic',{kind:'matrix',line:1,run:1},mesh,'sampling');
    assert.equal(dat.split('\n').filter(r=>r.includes('\t866\t3458\t')).length,6);
    assert.match(dat,/do not provide an error bound/);
});
