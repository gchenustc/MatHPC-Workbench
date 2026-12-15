import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectGap} from '../web/structure/structure-preflight-geometry.mjs';
import {detectSlabVacuum,vacuumCompression} from '../web/structure/visual/vacuum-compression.mjs';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' != '+y);
const vec=(p,q)=>p.forEach((x,i)=>close(x,q[i]));
const plus=(p,q)=>p.map((v,i)=>v+q[i]);
const scaled=(p,x)=>p.map(v=>v*x);
const slab=(z=[3,6,9],pbc=[true,true,true])=>({
    cell:[[4,0,0],[0,4,0],[0,0,26]],origin:[0,0,0],pbc,units:'angstrom',
    atoms:z.flatMap(h=>[[0,0,h],[2,2,h]]).map((position,i)=>({id:i+1,element:'Si',position}))
});

for (const periodic of [true,false]) for (const target of [5,10]) {
    test((periodic?'periodic':'open')+' 3 + 17 Å margins compressed to '+target+' Å; material preserved',()=>{
        const frame=slab(undefined,[true,true,periodic]);
        const copy=structuredClone(frame),gap=detectSlabVacuum(frame);
        assert.equal(gap.axis,2);assert.equal(gap.periodic,periodic);
        close(gap.original,20);close(gap.original,inspectGap(frame,2,periodic).gap);
        const {mapPoint,splitEdge}=vacuumCompression(frame,target,gap);
        const low=3*target/20,total=6+target;
        for (const {position:[x,y,z]} of frame.atoms) vec(mapPoint([x,y,z]),[x,y,low+z-3]);
        const a=[4,4,0],b=[4,4,26];
        const edges=splitEdge(a,b);
        assert.deepEqual(edges.map(e=>e.dashed),[true,false,true]);
        const heights=[0,low,low+6,total];
        edges.forEach(({a,b},i)=>{
            vec(a,[4,4,heights[i]]);vec(b,[4,4,heights[i+1]]);
        });
        assert.deepEqual(splitEdge(b,a).map(e=>e.dashed),[true,false,true]);
        assert.deepEqual(splitEdge(a,[0,4,0]),[{a,b:[0,4,0],dashed:false}]);
        for (const n of [-3,-1,0,1,5]) vec(mapPoint([2,1,3+26*n]),[2,1,low+total*n]);
        assert.deepEqual(frame,copy);
    });
}

test('wrapped slab at a cell face has a single interior vacuum and unchanged periodic neighbours',()=>{
    const frame=slab([2,22,25]),plan=vacuumCompression(frame,5);
    close(plan.original,20);close(plan.start,2);
    vec(plan.mapPoint([2,2,2]),[2,2,2]);vec(plan.mapPoint([0,0,22]),[0,0,7]);
    vec(plan.mapPoint([0,0,-1]),[0,0,-1]);
    const edges=plan.splitEdge([0,0,0],[0,0,26]);
    assert.deepEqual(edges.map(x=>x.dashed),[false,true,false]);
    edges.forEach((x,i)=>close(x.b[2],[2,7,11][i]));
    const reverse=plan.splitEdge([0,0,26],[0,0,0]);
    reverse.forEach((x,i)=>vec(x.a,edges[2-i].b));
    assert.equal(vacuumCompression(slab([2,22,25],[true,true,false]),5),null);
});

test('triclinic translated cells of either hand: compress only the reciprocal-axis component',()=>{
    // The two in-plane vectors span u,v; the long vector has shear u+2v.
    const origin=[8,-3,4],u=[.8,0,-.6],v=[0,1,0],normal=[.6,0,.8],shear=plus(u,scaled(v,2));
    for (const sign of [1,-1]) for (const axis of [0,1,2]) {
        const h=scaled(normal,sign);
        const long=plus(shear,scaled(h,26));
        const cell=[long,scaled(u,4),plus(u,scaled(v,4))];
        for(let i=0;i<axis;i++)cell.unshift(cell.pop());
        const frame={...slab(),origin,cell};
        for(const atom of frame.atoms) {
            const [x,y,z]=atom.position;
            atom.position=plus(plus(plus(origin,scaled(u,x)),scaled(v,y)),scaled(h,z));
        }
        const plan=vacuumCompression(frame,5);
        assert.equal(plan.axis,axis);vec(plan.normal,h);close(plan.period,26);
        close(plan.original,inspectGap(frame,axis,true).gap);
        vec(plan.mapPoint(origin),origin);
        vec(plan.mapPoint(plus(origin,long)),plus(plus(origin,shear),scaled(h,11)));
        for(const {position} of frame.atoms)vec(plan.mapPoint(position),plus(position,scaled(h,-2.25)));
        const pieces=plan.splitEdge(origin,plus(origin,long));
        assert.deepEqual(pieces.map(x=>x.dashed),[true,false,true]);
        vec(pieces[0].b,plus(plus(origin,scaled(shear,3/26)),scaled(h,.75)));
    }
});

test('bulk, pores, competing gaps or axes, invalid units and unreliable boundaries remain unchanged',()=>{
    const f=slab();
    for(const frame of [null,{...f,atoms:[]},{...f,cell:null},{...f,units:'bohr'},{...f,pbc:undefined},
        {...f,pbcKnown:[true,true,false]},{...f,pbc:[false,false,true]},{...f,pbc:[true,false,true]},
        {...f,slab:{axis:0}},{...f,cell:[[4,0,0],[0,4,0],[1,1,0]]},
        {...f,cell:[[4,0,0],[0,4,0],[0,0,10]]},{...f,cell:[[4,0,0],[0,26,0],[0,0,26]]},
        slab([1,3,14,16]),slab([1,3,12,15]),slab([-1,2,5],[true,true,false]),
        slab([1,NaN,3]),slab([1,Infinity]),{...f,atoms:[f.atoms[0]]}]){
        assert.equal(detectSlabVacuum(frame),null);
        assert.equal(vacuumCompression(frame,5),null);
    }
    for(const value of [0,-1,20,21,'5',undefined,null,Infinity,NaN])assert.equal(vacuumCompression(f,value),null);
    assert.equal(vacuumCompression(f,5,detectSlabVacuum(slab())),null,'never reuse another frame’s gap');
});
