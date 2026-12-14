'use strict';

// Independent offline geometry references. No product vector/transform helpers,
// simulation results, measured lattice constants or external requests.
const test = require('node:test');
const assert = require('node:assert/strict');
const plane = () => import('../web/structure/local-plane.mjs');
const zero = [0,0,0];

function frame(cell,positions,pbc=[true,true,true]) {
    return {units:'angstrom',cell,pbc,pbcKnown:[true,true,true],
        atoms:positions.map((position,i)=>({position,element:'C',id:101+7*i}))};
}
function pick(index,shift=zero) { return {index,shift:[...shift]}; }
function near(a,b) {
    assert.ok(Number.isFinite(a) && Math.abs(a-b)<2e-10, a+' != '+b);
}
function vector(a,b) {
    assert.equal(a.length,b.length);
    b.forEach((n,i)=>near(a[i],n));
}
function image(point,cell,shift) {
    return point.map((v,i)=>v+cell.reduce((sum,axis,j)=>sum+axis[i]*shift[j],0));
}
function separation(a,b) {return Math.hypot(...a.map((x,i)=>x-b[i]));}

test('AFLOW A4 primitive diamond: signed (111) neighbour-plane height, vertex order and explicit copies',async()=>{
    const {measureLocalPlane}=await plane();
    // AFLOW A_cF8_227_a-001: https://aflow.org/p/X5M8/ ; FCC primitives
    // and basis (1/8)^3, (7/8)^3. Choose a=4 solely for an exact test.
    const f=frame([[0,2,2],[2,0,2],[2,2,0]],[[.5,.5,.5],[3.5,3.5,3.5]]);
    const marks=[pick(1,[0,-1,-1]),pick(1,[-1,0,-1]),pick(1,[-1,-1,0]),pick(0)];
    const before=structuredClone({f,marks});
    const three=measureLocalPlane(f,marks.slice(0,3),false);
    const n=[1,1,1].map(x=>x/Math.sqrt(3));
    assert.ok(!three.error,three.error);
    vector(three.normal,n);
    assert.ok(three.distance==null && three.foot==null);
    // Plane equation x+y+z=5/2, D=(1/2,1/2,1/2): h=-a/(4 sqrt(3)).
    for(const [order,sign] of [[[0,1,2],1],[[1,2,0],1],[[0,2,1],-1],[[2,1,0],-1]]) {
        const list=[...order,3].map(i=>marks[i]), result=measureLocalPlane(f,list,false);
        assert.ok(!result.error,result.error);
        vector(result.normal,n.map(x=>sign*x));
        near(result.distance,-sign/Math.sqrt(3));
        vector(result.foot,[5/6,5/6,5/6]);
        for(const [i,m] of list.entries()) {
            vector(result.shifts[i],m.shift);
            vector(result.points[i],image(f.atoms[m.index].position,f.cell,m.shift));
            if(i<3)near(separation(result.points[i],result.points[3]),Math.sqrt(3));
        }
    }
    assert.deepEqual({f,marks},before);
});

test('skew slab: brute-force MIC about an explicitly shifted A, no wrapping across vacuum',async()=>{
    const {measureLocalPlane}=await plane();
    const f=frame([[10,0,0],[8,3,0],[1,1,8]],[[1,.5,1],[8.72,1.97,1],[1,.5,3],[1.3,.4,8.75]],[true,true,false]);
    const marks=[pick(0,[1,-1,0]),pick(1,[-2,1,0]),pick(2),pick(3)];
    // B-A=0.38*a+0.49*b; component-wise rounding would choose the wrong image.
    const a=image(f.atoms[0].position,f.cell,marks[0].shift);
    const result=measureLocalPlane(f,marks,true);
    assert.ok(!result.error,result.error);
    for(const [i,atom] of f.atoms.entries()) {
        const candidates=[];
        for(let x=-6;x<=6;x++) for(let y=-6;y<=6;y++) {
            const shift=[x,y,0], p=image(atom.position,f.cell,shift);
            candidates.push({p,shift,d:separation(p,a)});
        }
        candidates.sort((l,r)=>l.d-r.d);
        assert.ok(candidates[1].d-candidates[0].d>1e-4);
        vector(result.shifts[i],candidates[0].shift);
        vector(result.points[i],candidates[0].p);
    }
    vector(result.shifts[1],[1,-2,0]);
    // AB=(-.28,-1.53,0), AC=(0,0,2), AD=(.3,-.1,7.75).
    const n=[-153,28,0].map(x=>x/Math.hypot(153,28));
    const h=.3*n[0]-.1*n[1];
    vector(result.normal,n); near(result.distance,h);
    vector(result.foot,[a[0]+.3-h*n[0],a[1]-.1-h*n[1],8.75]);
});

test('no invented normal or height for collinearity or a tied nearest image',async()=>{
    const {measureLocalPlane}=await plane();
    const f=frame([[10,0,0],[0,8,0],[0,0,12]],[[0,0,0],[1,0,0],[3,0,0],[0,1,0],[0,0,6]]);
    for(const [indices,mic,why] of [[[0,1,2,4],false,'collinear'],[[0,1,3,4],true,'ambiguous'],[[0,1,4],true,'ambiguous']]) {
        const result=measureLocalPlane(f,indices.map(i=>pick(i)),mic);
        assert.equal(result.error,why);
        assert.ok(result.distance==null && result.foot==null);
    }
    for(const z of [0,-1]) {
        const direct=measureLocalPlane(f,[pick(0),pick(1),pick(3),pick(4,[0,0,z])],false);
        near(direct.distance,z===0 ? 6 : -6);
        vector(direct.foot,zero);
    }
});

// The browser fixture checks the exported POSCAR against this same geometry.
function group() {
    const f=frame([[8,0,0],[3,7,0],[1,2,9]],
        [[3,2,1],[1,3,1],[2,2,1],[3,3,2],[3,3.1,1],[2,2,3]]);
    f.atoms[1].movable=[false,false,false];
    f.atoms[0].movable=[true,false,true];
    return f;
}
const selected=[0,1,5];
function checkGeometry(before,result,expected) {
    const positions=before.atoms.map(a=>a.position);
    selected.forEach((index,i)=>{ positions[index]=expected[i]; });
    for(const [i,atom] of result.frame.atoms.entries())vector(atom.position,positions[i]);
    const metadata=f=>({...f,atoms:f.atoms.map(({position,...rest})=>rest)});
    assert.deepEqual(metadata(result.frame),metadata(before));
    for(const i of selected)for(const j of selected)
        near(separation(before.atoms[i].position,before.atoms[j].position),
            separation(result.frame.atoms[i].position,result.frame.atoms[j].position));
    assert.equal(result.needsFixed,true);
    assert.deepEqual([...result.fixed].sort(),[0,1]);
}

test('rigid preview: +120 degrees about [111] cycles XYZ, reversing the axis inverts the rotation',async()=>{
    const {previewRigid}=await import('../web/structure/rigid-motion.mjs');
    const f=group(),before=structuredClone(f);
    const rotate=axis=>previewRigid(f,selected,{mode:'rotate',angle:120,cutoff:.7,...axis});
    const byAtoms=rotate({axis:'atoms',a:3,b:4});
    const byPoints=rotate({axis:'points',p:[2,2,1],q:[4,4,3]});
    for(const result of [byAtoms,byPoints]) {
        checkGeometry(before,result,[[2,3,1],[2,1,2],[4,2,1]]);
        assert.equal(result.needsRisk,false);
    }
    checkGeometry(before,rotate({axis:'atoms',a:4,b:3}),[[2,2,2],[3,2,0],[2,4,1]]);
    checkGeometry(before,rotate({axis:'Z',p:[2,2,1],angle:90}),[[2,3,1],[1,1,1],[2,2,3]]);
    assert.throws(()=>rotate({axis:'points',p:[1,1,1],q:[1,1,1]}));
    assert.throws(()=>rotate({axis:'atoms',a:3,b:3}));
    assert.deepEqual(f,before);
});

test('rigid translation stays unwrapped; the oblique b-image alone causes a 0.1 Å close contact',async()=>{
    const {previewRigid}=await import('../web/structure/rigid-motion.mjs');
    for(const periodic of [true,false]) {
        const f=group();
        f.pbc[1]=periodic;
        const before=structuredClone(f);
        const result=previewRigid(f,selected,{mode:'translate',delta:[3,8,0],cutoff:.7});
        checkGeometry(before,result,[[6,10,1],[4,11,1],[5,10,3]]);
        const r=result.frame.atoms.map(a=>a.position);
        assert.ok(separation(r[0],r[4])>7);
        near(separation(r[0],image(r[4],f.cell,[0,1,0])),.1);
        assert.equal(result.needsRisk,periodic);
        assert.equal(result.contacts.count,periodic ? 1 : 0);
        if(periodic) {
            const [contact]=result.contacts.contacts;
            near(contact.distance,.1);
            assert.deepEqual([...contact.indices].sort(),[0,4]);
            assert.ok(result.outside.includes(0));
        }
        assert.deepEqual(f,before);
    }
});

test('opposite faces stay 9 Å apart in stored coordinates; ambiguous boundaries are flagged, not inferred',async()=>{
    const {previewRigid}=await import('../web/structure/rigid-motion.mjs');
    const f=frame([[10,0,0],[0,10,0],[0,0,10]],[[.5,2,2],[9.5,2,2]]);
    f.lammps=true;f.coordinateKind='image';
    f.atoms[1].imageFlags=[-1,0,0];
    f.atoms[1].unwrappedPosition=[-.5,2,2];
    const options={mode:'rotate',axis:'Z',p:[.5,2,2],angle:90,cutoff:.7};
    const before=structuredClone(f);
    const preview=previewRigid(f,[0,1],options);
    assert.equal(preview.split,true);assert.equal(preview.needsRisk,true);
    vector(preview.frame.atoms[1].position,[.5,11,2]);
    vector(preview.frame.atoms[1].imageFlags,[-1,0,0]);
    vector(preview.frame.atoms[1].unwrappedPosition,[-9.5,11,2]);
    assert.deepEqual(f,before);
    const uncertain=previewRigid({...f,pbcKnown:[false,true,true]},[0,1],options);
    assert.deepEqual(uncertain.pbc,[false,true,true]);
    assert.equal(uncertain.uncertain,true);assert.equal(uncertain.needsRisk,true);
    assert.throws(()=>previewRigid(f,[0,1],{mode:'translate',delta:[1e20,0,0]}));
});
