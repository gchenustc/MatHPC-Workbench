import test from 'node:test';
import assert from 'node:assert/strict';
import {matrixSupercell,buildSlab} from '../web/structure/surface-builder.mjs';

// After deleting #2 and #5, a single 1 Å C–N bond remains in a 10 Å cube.
const source={
    units:'angstrom',cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],
    atoms:[{element:'C',id:1,position:[1,2,1]},{element:'N',id:3,position:[2,2,1]}],
    pdbBonds:[[1,3]],lammpsBonds:[{id:1,type:3,a:1,b:3}]
};
const reservedIds=Object.freeze(['2',5,3]);

test('matrix replicas skip deleted numeric and text IDs, keeping live IDs and bonds in either handedness',()=>{
    const before=structuredClone(source);
    for (const sign of [1,-1]) {
        const matrix=[[2,sign===1?0:1,0],[0,sign,0],[0,0,1]];
        const {frame,determinant}=matrixSupercell(source,matrix,{reservedIds});
        assert.equal(determinant,sign*2);
        assert.deepEqual(frame.atoms.map(a=>a.id),[1,3,4,6]);
        assert.deepEqual(frame.pdbBonds,[[1,3],[4,6]]);
        assert.deepEqual(frame.lammpsBonds,[{id:1,type:3,a:1,b:3},{id:2,type:3,a:4,b:6}]);
        assert.deepEqual(frame.atoms.map(a=>a.position),[[1,sign===1?2:-8,1],[2,sign===1?2:-8,1],[11,2,1],[12,2,1]]);
    }
    assert.deepEqual(source,before);
    assert.deepEqual(matrixSupercell(source,[[2,0,0],[0,1,0],[0,0,1]]).frame.atoms.map(a=>a.id),[1,3,2,4]);
});

test('slab terminations allocate final reserved IDs before replicating connectivity',()=>{
    for (const termination of [0,0.35,0.85]) {
        const {frame}=buildSlab(source,{indices:[0,0,1],layers:2,vacuum:8,termination,reservedIds});
        assert.deepEqual(frame.atoms.map(a=>a.id),[1,3,4,6]);
        assert.deepEqual(frame.pdbBonds,[[1,3],[4,6]]);
        assert.deepEqual(frame.lammpsBonds,[{id:1,type:3,a:1,b:3},{id:2,type:3,a:4,b:6}]);
        assert.deepEqual(frame.pbc,[true,true,false]);
        assert.ok(Math.abs(Math.abs(frame.atoms[2].position[2]-frame.atoms[0].position[2])-10)<1e-9);
        assert.ok(Math.abs(frame.cell[2][2]-18)<1e-9);
    }
});
