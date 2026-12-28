import test from 'node:test';
import assert from 'node:assert/strict';
import {previewRigid} from '../web/structure/rigid-motion.mjs';
import {inspectContacts} from '../web/structure/structure-preflight-geometry.mjs';

const cell=[[8,0,0],[3,7,0],[1,2,9]], yes=[true,true,true];
const model=(...points)=>({units:'angstrom',atoms:points.map((position,i)=>({position,id:i*9+16,element:'C'}))});
const shift=delta=>({mode:'translate',delta});
const spin=(angle,axis='Z',p=[0,0,0])=>({mode:'rotate',axis,angle,p});
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const near=(a,b)=>assert.ok(dist(a,b)<1e-10,JSON.stringify({a,b}));

test('rigid: translation keeps identities, exact flags, unselected metadata and original frame',()=>{
    const src=model([1,2,3],[4,5,6],[3,1,4]);
    src.atoms[2].movable=[false,true,true];
    src.atoms[0].movable=[false,false,false];
    src.fileBonds=[{i:1,j:2}];
    const snapshot=structuredClone(src);
    const result=previewRigid(src,new Set([2,0]),shift([1,-2,3]));
    assert.deepEqual(src,snapshot);
    assert.notEqual(result.frame,src);
    assert.equal(result.frame.atoms[1],src.atoms[1]);
    assert.deepEqual(result.ids,[16,34]);
    assert.deepEqual(result.fixed,[0,2]);
    assert.ok(result.needsFixed);
    assert.equal(result.needsRisk,false);
    assert.deepEqual(result.frame.atoms.map(a=>a.position),[[2,0,6],[4,5,6],[4,-1,7]]);
    assert.deepEqual(result.frame.atoms.map(a=>a.movable),snapshot.atoms.map(a=>a.movable));
    assert.deepEqual(result.frame.fileBonds,snapshot.fileBonds);
});

test('rigid: non-origin point or atom axis has right-hand sense, immobile anchors never count as moved',()=>{
    const src=model([2,4,1],[2,5,1],[2,4,2],[5,4,1]);
    src.atoms[0].movable=[false,false,false];
    for (const opt of [spin(-90,'Y',[2,4,1]),{...spin(-90,'points',[2,4,1]),q:[2,6,1]},
        {...spin(270,'atoms'),a:1,b:2}]) {
        const r=previewRigid(src,[3,2,1,0,1],opt);
        assert.deepEqual(r.indices,[0,1,2,3]);
        assert.deepEqual(r.moved,[2,3]);
        assert.equal(r.needsFixed,false);
        near(r.frame.atoms[2].position,[1,4,1]);
        near(r.frame.atoms[3].position,[2,4,4]);
    }
});

test('rigid: skew axis preserves all internal distances; opposite signed rotation is the inverse',()=>{
    const src=model(...Array.from({length:18},(_,i)=>[i*1.72,Math.sin(i),Math.cos(2*i)]));
    const opt={...spin(-51.5,'points',[4.2,3.4,2]),q:[6.2,-3.3,9.5]};
    const indices=src.atoms.map((_,i)=>i);
    const turn=previewRigid(src,indices,opt);
    const back=previewRigid(turn.frame,indices,{...opt,angle:51.5});
    const d=(frame,i,j)=>dist(frame.atoms[i].position,frame.atoms[j].position);
    for (const i of indices) {
        near(src.atoms[i].position,back.frame.atoms[i].position);
        for (const j of indices) assert.ok(Math.abs(d(src,i,j)-d(turn.frame,i,j))<1e-10);
    }
});

test('rigid: a split group keeps its stored shape without per-atom unfolding or wrapping',()=>{
    const src={...model([10.1,1,1],[17.9,1,1]),cell,origin:[10,0,0],pbc:[true,false,false]};
    const r=previewRigid(src,[0,1],{...spin(90,'Z',[10,1,1]),cutoff:0.1});
    assert.ok(r.split && r.needsRisk);
    assert.equal(r.contacts.count,0);
    near(r.frame.atoms[0].position,[10,1.1,1]);
    near(r.frame.atoms[1].position,[10,8.9,1]);
    const tr=previewRigid(src,[0,1],shift([8,0,0]));
    // At y=z=1 the tilted a-face is x=18+4/9, so x=18.1 is still inside.
    assert.deepEqual(tr.outside,[1]);
    near(tr.frame.atoms[1].position,[25.9,1,1]);
});

test('rigid: LAMMPS integer images survive displacement, unwrapped coordinates follow, unknown PBC requires review',()=>{
    const src={...model([1,2,3]),cell,coordinateKind:'image',pbc:yes,lammps:{},pbcKnown:[true,false,true]};
    src.atoms[0].imageFlags=[1,-1,0];src.atoms[0].unwrappedPosition=[6,-5,3];
    const r=previewRigid(src,[0],shift([8,1,2]));
    assert.ok(r.uncertain && r.needsRisk);
    assert.deepEqual(r.pbc,[true,false,true]);
    assert.deepEqual(r.frame.atoms[0].imageFlags,[1,-1,0]);
    near(r.frame.atoms[0].unwrappedPosition,[14,-4,5]);
    near(src.atoms[0].unwrappedPosition,[6,-5,3]);
});

test('rigid: unrelated clashes are not presented as moved pairs; ordinary preflight still includes them',()=>{
    const src=model([0,0,0],[3,0,0],[3.01,0,0]);
    const r=previewRigid(src,[0],shift([1,0,0]));
    assert.equal(r.contacts.count,0);
    assert.equal(r.needsRisk,false);
    assert.equal(inspectContacts(r.frame,r.pbc,0.7).count,1);
    const overlap=previewRigid(src,[0],shift([3,0,0]));
    assert.ok(overlap.needsRisk);
    assert.equal(overlap.contacts.count,2);
    assert.equal(overlap.contacts.contacts[0].distance,0);
});

test('rigid: both close self replicas and a bounded partial inspection require review',()=>{
    const src={...model([1,2,3]),cell:[[0.5,0,0],cell[1],cell[2]],pbc:yes};
    const self=previewRigid(src,[0],shift([1,1,1]));
    assert.ok(self.needsRisk);
    assert.equal(self.contacts.self.distance,0.5);
    const many=model(...Array.from({length:340},(_,i)=>[i/1000,0,0]),[5,0,0]);
    const partial=previewRigid(many,[340],shift([2,0,0]));
    assert.equal(partial.contacts.count,0);
    assert.equal(partial.contacts.complete,false);
    assert.equal(partial.needsRisk,true);
});

test('rigid: signed directional motion normalizes Cartesian and skew cell axes and reports the actual shift',()=>{
    const src={...model([0,0,0],[1,2,3]),cell:[[3,0,0],[1,2,0],[0.5,0.25,4]],pbc:[false,false,false]};
    const norm=Math.hypot(3,0,0),a=previewRigid(src,[0,1],{
        mode:'directional',directionKind:'abc',directionAxis:'A',distance:-2
    });
    near(a.unit,[1,0,0]);near(a.delta,[-2,0,0]);
    near(a.frame.atoms[1].position,[-1,2,3]);
    const bvec=[1/Math.sqrt(5),2/Math.sqrt(5),0];
    const b=previewRigid(src,[0],{mode:'directional',directionKind:'abc',directionAxis:'B',distance:5});
    near(b.unit,bvec);near(b.delta,[Math.sqrt(5),2*Math.sqrt(5),0]);
    const custom=previewRigid(src,[0],{mode:'directional',directionKind:'vector',directionVector:[0,3,4],distance:-10});
    near(custom.unit,[0,0.6,0.8]);near(custom.delta,[0,-6,-8]);
    const atom=previewRigid(src,[0],{mode:'directional',directionKind:'atoms',directionA:1,directionB:2,distance:2});
    near(atom.delta,[2/Math.sqrt(14),4/Math.sqrt(14),6/Math.sqrt(14)]);
    assert.deepEqual(src.atoms[0].position,[0,0,0]);
    assert.ok(norm>0);
});

test('rigid: directional motion rejects missing cell, coincident anchors, zero distance and malformed vectors',()=>{
    const src=model([0,0,0],[0,0,0]);
    const base={mode:'directional',directionKind:'abc',directionAxis:'A',distance:1};
    assert.throws(()=>previewRigid(src,[0],base),/cell/);
    assert.throws(()=>previewRigid({...src,cell:[[0,0,0],[1,0,0],[0,1,0]]},[0],base),/axis/);
    assert.throws(()=>previewRigid(src,[0],{...base,directionKind:'atoms',directionA:1,directionB:2}),/axis/);
    assert.throws(()=>previewRigid(src,[0],{mode:'directional',directionKind:'xyz',directionAxis:'X',distance:0}),/unchanged/);
    assert.throws(()=>previewRigid(src,[0],{mode:'directional',directionKind:'xyz',directionAxis:'X',distance:Infinity}),/distance/);
    assert.throws(()=>previewRigid(src,[0],{...base,directionKind:'vector',directionVector:[1,NaN,0]}),/vector/);
});

test('rigid: invalid ordinals, vectors, axis, cutoff and non-finite geometry fail closed',()=>{
    const src=model([0,0,0],[1,0,0],[1,0,0]);
    for (const selection of [[],[0,-1],[1.2],[3],['1']]) assert.throws(()=>previewRigid(src,selection,shift([1,0,0])),/selection/);
    for (const d of [[1,2],[NaN,0,1],[0,Infinity,0],Array(3)]) assert.throws(()=>previewRigid(src,[0],shift(d)),/vector/);
    for (const cutoff of [-1,0,NaN,Infinity]) assert.throws(()=>previewRigid(src,[1],{...spin(90),cutoff}),/cutoff/);
    assert.throws(()=>previewRigid(src,[1],{...spin(45,'atoms'),a:0,b:2}),/ordinal/);
    assert.throws(()=>previewRigid(src,[1],{...spin(45,'atoms'),a:2,b:3}),/axis/);
    assert.throws(()=>previewRigid(src,[1],spin(NaN)),/angle/);
    assert.throws(()=>previewRigid(src,[1],spin(90,'invalid')),/axis/);
    assert.throws(()=>previewRigid(src,[1],{...spin(90,'points'),q:[1e-16,0,0]}),/axis/);
});

test('rigid: no-op rotations, zero translation, on-axis selections and catastrophic precision loss create no edit',()=>{
    const src=model([0,0,0],[1,0,0]);
    for (const op of [shift([0,0,0]),spin(0),spin(360),spin(-720),spin(90,'X')])
        assert.throws(()=>previewRigid(src,[0,1],op),/unchanged/);
    assert.throws(()=>previewRigid(src,[0,1],shift([1e25,0,0])),/precision/);
});
