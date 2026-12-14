import test from 'node:test';
import assert from 'node:assert/strict';
import {makeVaspNebPath,vaspNebFiles} from '../web/structure/vasp-neb-builder.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
function frame(rows) {
    return {units:'angstrom',pbc:[true,true,true],origin:[0,0,0],cell:[[10,0,0],[0,10,0],[0,0,10]],
        atoms:rows.map(([element,x,y,z,movable],i)=>({id:i+1,element,position:[x,y,z],...(movable&&{movable})}))};
}
test('periodic linear initial path preserves order, continuous coordinates and endpoints',()=>{
    const a=frame([['C',9,0,0],['O',2,5,0]]),b=frame([['O',2,5,0],['C',1,0,0]]);
    const plan=makeVaspNebPath(a,b,{images:1,pairing:[1,0]});
    assert.deepEqual(plan.frames.map(f=>f.atoms[0].position[0]),[9,10,11]);
    assert.deepEqual(plan.atoms[0].shift,[1,0,0]);
    assert.equal(a.atoms[0].position[0],9);
    assert.deepEqual(vaspNebFiles(plan).slice(0,3).map(f=>f.name),['00/POSCAR','01/POSCAR','02/POSCAR']);
    for(const f of vaspNebFiles(plan).slice(0,3))assert.deepEqual(parseVasp(f.text,'poscar').getFrame(0).atoms.map(a=>a.element),['C','O']);
});
test('tied periodic displacement is not selected silently; direct is explicit',()=>{
    const a=frame([['C',0,0,0]]),b=frame([['C',5,0,0]]);
    assert.throws(()=>makeVaspNebPath(a,b),{code:'tie'});
    assert.equal(makeVaspNebPath(a,b,{images:1,periodic:[false,false,false]}).frames[1].atoms[0].position[0],2.5);
});
test('reject mixed cells, unmatched species, changing masks and movement along a frozen axis',()=>{
    const a=frame([['C',1,0,0,[false,true,true]]]), b=frame([['C',2,0,0,[false,true,true]]]);
    assert.throws(()=>makeVaspNebPath(a,b),{code:'fixed-move'});
    assert.throws(()=>makeVaspNebPath(a,{...b,atoms:[{...b.atoms[0],movable:[true,true,true]}]}),{code:'constraints'});
    assert.throws(()=>makeVaspNebPath(a,{...b,cell:[[11,0,0],[0,10,0],[0,0,10]]}),{code:'cell'});
    assert.throws(()=>makeVaspNebPath(a,frame([['O',2,0,0]])),{code:'pairs'});
});
test('intermediate overlaps block archive creation',()=>{
    const a=frame([['C',1,0,0],['O',3,0,0]]),b=frame([['C',3,0,0],['O',1,0,0]]);
    const plan=makeVaspNebPath(a,b,{images:1});
    assert.equal(plan.conflictCount,1);
    assert.equal(plan.conflicts[0].image,1);
    assert.throws(()=>vaspNebFiles(plan),{code:'clash'});
});
