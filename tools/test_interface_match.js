import test from 'node:test';
import assert from 'node:assert/strict';
import {searchInterfaceMatches as search,buildInterface as build} from '../web/structure/interface-match.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';
import {parseVasp,writePoscar} from '../web/structure/vasp.mjs';
import {cross,dot,norm,sub,nearestImageSolver} from '../web/structure/periodic-distance.mjs';

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+' != '+expected);
const same=(v,w)=>v.forEach((n,i)=>close(n,w[i]));
const det=([a,b])=>a[0]*b[1]-a[1]*b[0];
const one={maxIndex:1};
function slab(size,points=[[0,0,.4]],symbol='Cu',origin=[0,0,0]) {
    const cell=typeof size==='number' ? [[size,0,0],[0,size,0],[0,0,12]] : size;
    const {toCartesian}=coordinateTransform(cell,origin);
    return {units:'angstrom',pbc:[true,true,false],cell,origin,
        atoms:points.map((p,i)=>({id:i+1,position:toCartesian(p),element:symbol}))};
}

test('2% square mismatch: principal strains use the moving lattice, not the reference',()=>{
    const a=slab(2),b=slab(2.04);
    const [m]=search(a,b,one);
    close(m.mismatch,.02);close(m.strain,1-2/2.04);close(m.angle,0);
    same(m.principal,[2/2.04-1,2/2.04-1]);
    assert.equal(search(a,b,{...one,maxStrain:.019}).length,0);
    const [reverse]=search(a,b,{...one,fixed:'B'});
    close(reverse.strain,.02);close(reverse.mismatch,1-2/2.04);
    const first=build(a,b,m),second=build(a,b,reverse);
    same(first.frame.cell[0],[2,0,0]);same(second.frame.cell[0],[2.04,0,0]);
    close(first.minimumDistance,2.5);
});

test('bounded HNF search handles commensurate 3×3 vs 2×2 and reserved IDs',()=>{
    const a=slab(2),b=slab(3,undefined,'Ni');
    const options={maxStrain:0,maxIndex:9};
    assert.equal(search(a,b,{...options,maxIndex:8}).length,0);
    assert.equal(search(a,b,{...options,maxAtoms:12}).length,0);
    const [m]=search(a,b,options);
    assert.equal(det(m.matrixA),9);assert.equal(det(m.matrixB),4);
    const {frame,countA,countB}=build(a,b,m,{reservedIds:[2,3,4,'5']});
    assert.equal(countA,9);assert.equal(countB,4);assert.equal(frame.atoms.length,m.count);
    assert.equal(frame.atoms[0].id,1);
    assert.equal(new Set(frame.atoms.map(a=>a.id)).size,13);
    assert.ok(frame.atoms.slice(1).every(a=>a.id>5));
    assert.equal(frame.atoms.filter(a=>a.interfaceSource.side==='B').length,4);
    assert.equal(new Set(frame.atoms.slice(0,9).map(a=>a.interfaceSource.image)).size,9);
    assert.equal(new Set(frame.atoms.map(a=>a.position.map(n=>n.toFixed(6)).join())).size,13);
});

test('proper rotated coincidence cells, no reflected matrix and no artificial rotation strain',()=>{
    const a=slab(2),b=slab(Math.sqrt(8));
    const all=search(a,b,{maxIndex:2,maxStrain:0}),m=all[0];
    assert.ok(all.every(item=>det(item.matrixA)>0 && det(item.matrixB)>0));
    close(Math.abs(m.angle),45);close(m.strain,0);
    assert.equal(m.count,3);assert.equal(det(m.matrixA),2);
    const {frame}=build(a,b,m);
    const [x,y,z]=frame.cell;
    assert.ok(dot(cross(x,y),z)>0);close(norm(x),Math.sqrt(8));close(norm(y),Math.sqrt(8));
    // With one crystal-axis direction fixed, no diagonal reduced basis is representable.
    a.atoms[0].movable=[true,false,false];
    assert.equal(search(a,b,{maxIndex:2,maxStrain:0}).length,0);
});

test('shear costs strain despite equal areas and near-equal vector lengths',()=>{
    const a=slab(3),b=slab([[3,0,0],[.3,3,0],[0,0,12]]);
    assert.equal(search(a,b,{...one,maxStrain:.04}).length,0);
    const [m]=search(a,b,{...one,maxStrain:.06});
    close(m.strain,Math.hypot(1,.05)+.05-1);
    close(Math.abs(m.angle),Math.atan(.05)*180/Math.PI);
});

test('different origins and opposing normals: heights, lateral shifts, vacuum and handedness',()=>{
    const points=[[.2,.3,.3],[.7,.8,.5]];
    const a=slab(3,points,'Cu',[2,-3,11]);
    const b=slab([[0,3,0],[3,0,0],[0,0,-12]],points,'Ni',[0,0,6]);
    a.atoms[0].movable=[false,false,false];b.atoms[1].movable=[true,true,false];
    a.atoms[0].force=[1,0,0];
    const before=structuredClone([a,b]);
    const {frame,height}=build(a,b,search(a,b,one)[0],{shift:[.4,-.5],gap:2,vacuum:14});
    assert.deepEqual([a,b],before);
    close(height,20.8);same(frame.cell[2],[0,0,height]);
    const {toFractional}=coordinateTransform(frame.cell,frame.origin);
    const frac=frame.atoms.map(a=>toFractional(a.position));
    same(frac[0],[.2,.3,7/height]);same(frac[2],[.6,.8,11.4/height]);
    same(frac[3],[.1,.3,13.8/height]);
    assert.deepEqual(frame.pbc,[true,true,false]);
    assert.deepEqual(frame.atoms[0].movable,[false,false,false]);
    assert.deepEqual(frame.atoms[3].movable,[true,true,false]);
    assert.equal(frame.atoms[0].force,undefined);assert.ok(frame.losses.length);
    assert.equal(frame.speciesChanged,true);
    assert.throws(()=>writePoscar(frame),/periodic/);
    const periodic=build(a,b,search(a,b,one)[0],{shift:[.4,-.5],gap:2,vacuum:14,periodicC:true}).frame;
    assert.deepEqual(periodic.pbc,[true,true,true]);
    assert.deepEqual(periodic.origin,[0,0,0]);
    same(periodic.atoms[0].position,sub(frame.atoms[0].position,frame.origin));
    const exported=parseVasp(writePoscar(periodic)).getFrame(0);
    assert.deepEqual(exported.atoms[0].movable,[false,false,false]);
    assert.deepEqual(exported.atoms[3].movable,[true,true,false]);
    const reverse=build(a,b,search(a,b,{...one,fixed:'B'})[0]);
    assert.ok(reverse.frame.cell[2][2]<0);
    assert.ok(dot(cross(...reverse.frame.cell),reverse.frame.cell[2])>0);
});

test('skew-cell pair distance agrees with periodic closest-image solver; reject coincident atoms',()=>{
    const cell=[[3,0,0],[1.4,3,0],[0,0,12]];
    const a=slab(cell,[[.01,.03,.4]]),b=slab(cell,[[.99,.97,.4]]);
    const [m]=search(a,b,one);
    assert.throws(()=>build(a,b,m,{gap:0}),/0.5/);
    const {frame,minimumDistance}=build(a,b,m,{gap:.8,shift:[.49,.49]});
    const solve=nearestImageSolver(frame.cell,frame.pbc);
    close(minimumDistance,solve(sub(frame.atoms[0].position,frame.atoms[1].position)).length);
    b.atoms.push({...b.atoms[0],id:2});
    assert.throws(()=>build(a,b,search(a,b,one)[0]),/0.5/);
});

test('require explicit slab confirmation and unbroken outer vacuum for 3D POSCARs',()=>{
    const a=slab(3),b=slab(3,[[0,0,.2],[.5,.5,.4]]);
    b.pbc[2]=true;
    assert.throws(()=>search(a,b,one),/薄层/);
    const options={...one,confirmSlabs:true};
    const [m]=search(a,b,options);
    assert.equal(build(a,b,m,options).frame.atoms.length,3);
    b.atoms[1].position[2]=11.5;
    assert.throws(()=>search(a,b,options),/真空/);
});

test('reject incompatible metadata, constraints, boundaries and forged or stale candidates',()=>{
    const a=slab(3),b=slab(3);
    const [m]=search(a,b,one);
    for (const patch of [{units:'bohr'},{pbcKnown:[true,false,true]},{lammpsBonds:[]},
        {cell:[[3,0,0],[0,3,0],[1,0,12]]},{cell:[[3,0,0],[0,3,0],[0,0,-12]]}])
        assert.throws(()=>search({...a,...patch},b,one));
    for (const patch of [{element:'X'},{charge:1},{movable:[true]},{velocity:[0,0,0]},{cp2kVelocity:[0,0,0]},{position:[0,NaN,0]}])
        assert.throws(()=>search(a,{...b,atoms:[{...b.atoms[0],...patch}]},one));
    for (const patch of [{maxAtoms:2001},{maxIndex:17},{maxIndex:1.5},{maxStrain:Infinity},{fixed:'both'}])
        assert.throws(()=>search(a,b,patch));
    for (const patch of [{gap:-1},{vacuum:1},{shift:[0,NaN]},{shift:[2,0]}])
        assert.throws(()=>build(a,b,m,patch));
    assert.throws(()=>build(a,b,{...m,matrixB:[[1,0],[0,-1]]}));
    assert.throws(()=>build(a,slab(4),m));
    a.atoms[0].movable=[true,false,false];
    assert.throws(()=>search(a,b,{basis:'cartesian'}));
});
