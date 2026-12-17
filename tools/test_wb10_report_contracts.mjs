import assert from 'node:assert/strict';
import {test} from 'node:test';
import {classifyInputTaskSystem,isInputTaskAxisKnown,previewInputTaskRecommendation} from '../web/structure/input-task-wizard.mjs';

import {parseXyz} from '../web/structure/md.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';

const cell=[[3,0,0],[0,3,0],[0,0,30]];
const item=(id,systems,patch)=>({id,systems,label:{zh:'推荐 '+id,en:'Recommended '+id},patch:patch||[{key:'task',value:id}]});
const base={
    system:'3d',fields:{task:'energy',solver:'ot',steps:50},tasks:[
        item('energy',['0d','3d','slab','unknown']),item('opt',['3d','slab']),
        item('unsafe',['3d'],[{key:'task',value:'unsafe'},{key:'solver',value:'diagonalization'}]),
        item('missing',['3d'],[{key:'steps',value:'100'}])
    ]
};

test('wizard only trusts explicit periodicity, never names, geometry, vacuum magnitude or unknown axes',()=>{
    for(const [frame,classification] of [
        [null,'unknown'],
        [{cell:[[3,0,0],[0,3,0],[0,0,50]]},'unknown'],
        [{pbc:[false,false,false],pbcKnown:[true,true,true]},'0d'],
        [{cell,pbc:[true,false,true],pbcKnown:[true,true,true]},'slab'],
        [{cell,pbc:[true,true,true],pbcKnown:[true,true,true]},'3d'],
        [{cell,pbc:[true,true,true],pbcKnown:[true,false,true]},'unknown'],
        [{pbc:[true,false,false]},'unknown'],
        [{pbc:[1,true,true]},'unknown'],
        [{pbc:Array(3)},'unknown'],
        [{pbc:[true,true,true],pbcKnown:Array(3)},'unknown']
    ])assert.equal(classifyInputTaskSystem(frame),classification);
});

test('wizard distinguishes actual imported flags from XYZ parser defaults and explicit user confirmation',()=>{
    const bare=parseXyz('1\nA synthetic sample\nH 0 0 0\n').getFrame(0);
    const coord='\nH 0 0 0\n';
    const lattice='1\nLattice="8 0 0 0 8 0 0 0 16"';
    const defaultCrystal=parseXyz(lattice+coord).getFrame(0);
    const explicitSlab=parseXyz(lattice+' pbc="T T F"'+coord).getFrame(0);
    const poscar=parseVasp('A synthetic crystal\n1\n8 0 0\n0 8 0\n0 0 16\nH\n1\nDirect\n0 0 0\n').getFrame(0);
    assert.equal(classifyInputTaskSystem(bare),'unknown','bare XYZ default is not a declaration of all three boundaries');
    assert.equal(classifyInputTaskSystem(defaultCrystal),'unknown','ExtXYZ lattice with missing pbc flag must not masquerade as verified 3D');
    assert.equal(classifyInputTaskSystem(explicitSlab),'slab','the actual XYZ parser supplied explicit two-axis flags');
    assert.equal(classifyInputTaskSystem(poscar),'3d','POSCAR has an inherently periodically repeated cell');
    assert.equal(classifyInputTaskSystem({...defaultCrystal,pbcKnown:[true,true,true]}),'3d','actual user confirmation overrides the stale parser warning');
    assert.equal(classifyInputTaskSystem({...poscar,lammps:true}),'unknown','unconfirmed LAMMPS must not use non-LAMMPS default');
});

test('axis provenance distinguishes known false, unknown and real periodic axes independently',()=>{
    const part={cell,pbc:[true,false,true],pbcKnown:[true,true,false]};
    assert.deepEqual([0,1,2,-1,3,'0',.5].map(i=>isInputTaskAxisKnown(part,i)),[true,true,false,false,false,false,false]);
    assert.equal(classifyInputTaskSystem(part),'unknown');
    assert.equal(isInputTaskAxisKnown({pbc:[false,false,false],pbcKnown:[true,true,true]},2),true);
    assert.equal(isInputTaskAxisKnown({pbc:[true,true,true],pbcKnown:[true,true,true]},2),false,'periodic axis also needs a real cell');
});

test('wizard never offers changes to solver, axes or automatic numerical settings',()=>{
    const source=structuredClone(base),before=structuredClone(source);
    const empty=previewInputTaskRecommendation(base,{selection:''});
    assert.deepEqual(empty.changes,[]);
    assert.deepEqual(empty.options.map(x=>x.id),['energy','opt']);
    assert.deepEqual(previewInputTaskRecommendation(source,{selection:'opt'}).changes.map(({key,previous,value})=>({key,previous,value})),
        [{key:'task',previous:'energy',value:'opt'}]);
    assert.deepEqual(previewInputTaskRecommendation(source,{selection:'energy'}).changes,[]);
    assert.deepEqual(previewInputTaskRecommendation(source,{selection:'unsafe'}).changes,[]);
    assert.deepEqual(previewInputTaskRecommendation({...source,fields:{}},{selection:'opt'}).changes,[]);
    assert.deepEqual(source,before,'read and preview cannot mutate caller values');
});

test('manual type only filters recommendations for unknown structures',()=>{
    const unknown={...base,system:'unknown'};
    assert.deepEqual(previewInputTaskRecommendation(unknown,{selection:'opt'}).changes,[]);
    assert.equal(previewInputTaskRecommendation(unknown,{assumedSystem:'slab',selection:'opt'}).changes.length,1);
    assert.equal(unknown.system,'unknown');
    assert.equal(previewInputTaskRecommendation(base,{assumedSystem:'0d',selection:'opt'}).changes.length,1);
});
