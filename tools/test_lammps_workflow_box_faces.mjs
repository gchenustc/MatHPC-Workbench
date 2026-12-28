import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';
import {workflowFromSingle} from '../web/structure/lammps-workflow-import.mjs';
import {newWorkflow,makeStage} from '../web/structure/lammps-workflow.mjs';

const single={version:'30Sep2026',units:'metal',job:'nve',steps:10,thermo:1,dump:0};
const layer={target:'layer',layerAxis:'z',lower:0,upper:.2,freeze:true};
function frame(z=15){
    return {units:'angstrom',sourceUnits:'metal',pbc:[true,true,true],cell:[[24,0,0],[0,5,0],[0,0,15]],
        atoms:[0,z,6,7.5].map((v,i)=>({id:i+1,mass:12,element:'C',position:[3+3*i,2,v]}))};
}
function group(f,options={},config=single){
    const {workflow}=workflowFromSingle(config,f);
    return build(f,{...config,workflow:{...workflow,...layer,...options}});
}
const outside=e=>e.code==='outside'&&e.field==='boundary';

test('Single to workflow wraps the exact upper face into the first layer only',()=>{
    const f=frame();
    const p=group(f);
    assert.match(p.script,/^group wbTarget id 1:2$/m);
    assert.equal(p.data,build(f,single).data);
    assert.throws(()=>group(f,{lower:.8,upper:1}),e=>e.code==='emptyGroup');
});

test('Fixed nonperiodic faces include the lower face and exclude the upper face',()=>{
    const f=frame(),fixed={...single,boundary:'p p f'};
    f.pbc[2]=false;
    assert.throws(()=>build(f,fixed),outside);
    assert.throws(()=>build(f,{...fixed,workflow:{...newWorkflow(),stages:[makeStage('nve')]}}),outside);
    f.atoms[1].position[2]=15-2**-49;
    assert.ok(build(f,fixed));
    f.atoms[0].position[2]=-1e-14;
    assert.throws(()=>build(f,fixed),outside);
});

test('One representable step inside a translated box stays in the last layer',()=>{
    const f=frame();
    f.origin=[0,0,-14];
    for(const atom of f.atoms)atom.position[2]-=14;
    f.atoms[1].position[2]=1-2**-53; // subtracting the origin rounds the distance to 15
    assert.match(group(f,{lower:.8,upper:1}).script,/^group wbTarget id 2$/m);
    assert.match(group(f).script,/^group wbTarget id 1$/m);
    f.pbc[2]=false;
    assert.ok(build(f,{...single,boundary:'p p f'}));
});

test('Reduced coordinates use the scaled origin and length as written by writeLammps',()=>{
    const f=frame(17),lj={...single,units:'lj'};
    f.sourceUnits='lj';f.lammpsLengthScale=5;f.origin=[0,0,1];f.cell[2][2]=16;
    f.atoms[0].position[2]=1;
    // 17 / 5 is strictly below 1 / 5 + 16 / 5 in the exported data.
    const p=group(f,{lower:.8,upper:1},lj);
    assert.match(p.data,/^0\.2 3\.4000000000000004 zlo zhi$/m);
    assert.match(p.data,/^2 1 1\.2 0\.4 3\.4 /m);
    assert.match(p.script,/^group wbTarget id 2$/m);
    f.pbc[2]=false;
    assert.ok(build(f,{...lj,boundary:'p p f'}));
});

test('Tilted boxes use lattice planes, not the axis-aligned bounds',()=>{
    const f=frame(4);
    f.cell=[[16,0,0],[4,8,0],[0,0,16]];
    f.atoms[0].position=[17,4,1]; // fractional x = 15/16
    f.atoms[1].position=[18,4,4]; // fractional x = 1
    assert.match(group(f,{layerAxis:'x'}).script,/^group wbTarget id 2$/m);
    f.pbc[0]=false;
    assert.throws(()=>build(f,{...single,boundary:'f p p'}),outside);
    f.atoms[1].position[0]=17.9;
    assert.ok(build(f,{...single,boundary:'f p p'}));
});

test('An xy tilt leaves the z faces independent',()=>{
    const f=frame();
    f.cell[1][0]=1;
    assert.match(group(f).script,/^group wbTarget id 1:2$/m);
    f.pbc[2]=false;
    assert.throws(()=>build(f,{...single,boundary:'p p f'}),outside);
});

test('Reverse transport starts with the same first layer as the clamp selector',()=>{
    const workflow={...newWorkflow(),stages:[makeStage('thermal')]};
    for(const [z,empty] of [[15,false],[15-2**-49,true]]){
        const f=frame(z);
        f.atoms[0].position[2]=4;
        const p=build(f,{...single,workflow});
        assert.equal(p.warnings.some(w=>w.code==='exchangeOccupancy'),empty);
    }
});

test('Momentum removal warns only if no absolute multiple occurs after the start through the last step',()=>{
    const stage=steps=>({...makeStage('nve'),steps,dump:0,thermo:1});
    for(const [start,length,miss] of [[3,5,true],[95,5,false],[100,5,true],[95,10,false],[0,100,false]]){
        const stages=[...(start?[stage(start)]:[]),{...stage(length),momentum:true,momentumEvery:100}];
        const p=build(frame(),{...single,workflow:{...newWorkflow(),stages}});
        const warnings=p.warnings.filter(w=>w.code==='momentumIdle');
        assert.equal(warnings.length,Number(miss),start+' + '+length);
        assert.match(p.script,/ momentum 100 linear 1 1 1/);
        if(miss){
            const [w]=warnings;
            assert.equal(w.stage,stages.length-1);
            assert.equal(w.key,'momentumEvery');
            assert.match(w.zh,/缩短/);
            assert.match(w.en,/shorten/i);
        }
    }
});
