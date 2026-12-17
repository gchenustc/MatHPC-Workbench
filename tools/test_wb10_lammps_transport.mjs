import {test} from 'node:test';
import assert from 'node:assert/strict';
import {run,skip,thermoRows} from './wb10-lammps-native.mjs';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';

const frame=(charged=false)=>({
    sourceUnits:'metal',units:'angstrom',pbc:[true,true,!charged],pbcKnown:[true,true,true],
    cell:[[12,0,0],[0,12,0],[0,0,charged?24:12]],atoms:[
        {id:1,type:1,element:'Ar',mass:39.948,position:[5,6,charged?11:6],velocity:[.2,.1,.1],...(charged?{charge:1}:{})},
        {id:2,type:1,element:'Ar',mass:39.948,position:[6.10,6,charged?12:6],velocity:[-.2,-.1,-.1],...(charged?{charge:-1}:{})}
    ]
});
const base={job:'nve',units:'metal',velocity:'keep',version:'22Jul2025 Update 4',packages:'none',thermo:1,steps:8,
    dt:.0001,epsilon:.01,sigma:1};
const slab={...base,job:'run0',pair:'lj/cut/coul/long',boundary:'p p f',slabEnabled:true,packages:'KSPACE'};
const heat={...base,heatEnabled:true,heatEvery:1,heatLagCount:3,heatFrequency:4};
const rejects=(f,s,code)=>assert.throws(()=>build(f,s),e=>e.code===code);
// Break inversion symmetry without adding center-of-mass velocity. The
// deliberately nonzero current makes the correlation test discriminating.
function heatFixture(){
    const f=frame();
    f.atoms[1].velocity=[-.15,-.06,-.08];
    f.atoms.push({id:3,type:1,element:'Ar',mass:39.948,position:[7.2,6.5,6.3],velocity:[-.05,-.04,-.02]});
    return f;
}
export function wb10TransportDecks(){
    return [['26-slab-static',build(frame(true),slab)],
        ['26-slab-dynamics',build(frame(true),{...slab,job:'nve',slabReflect:true})],
        ['29-heat',build(heatFixture(),heat)]];
}
test('#26 slab preserves inputs, validates neutrality, vacuum, boundaries and explicit confinement',()=>{
    const f=frame(true),frozen=structuredClone(f),p=build(f,slab);
    assert.deepEqual(f,frozen);
    assert.deepEqual(p.requiredPackages,['KSPACE']);
    assert.deepEqual(p.outputSchedule.slab,{margins:[11,12],factor:3,cutoff:2.5,reflect:false,lengthUnit:'Å'});
    assert.match(p.script,/^boundary p p f$/m);assert.match(p.script,/^kspace_style pppm 0.0001\nkspace_modify slab 3$/m);
    assert.doesNotMatch(p.script,/wall\/reflect/);
    const motion=build(f,{...slab,job:'nve',slabReflect:true});
    assert.match(motion.script,/^fix wbSlabWall all wall\/reflect zlo EDGE zhi EDGE units box$/m);
    rejects(f,{...slab,job:'nve'},'slabReflect');
    rejects(f,{...slab,boundary:'p p p'},'slabBoundary');
    rejects(f,{...slab,slabEnabled:false},'pppmBoundary');
    rejects(f,{...slab,slabFactor:2.9},'slabFactor');
    rejects(f,{...slab,packages:'none'},'missingPackage');
    const noVacuum=structuredClone(f);noVacuum.atoms[0].position[2]=2;
    rejects(noVacuum,slab,'slabVacuum');
    const unbalanced=structuredClone(f);unbalanced.atoms[1].charge=-.8;
    rejects(unbalanced,slab,'netCharge');
    const old=build(f,{...slab,slabEnabled:false,boundary:'p p p'});
    assert.doesNotMatch(old.script,/kspace_modify slab|wall\/reflect/);
});
test('#29 writes independent raw flux and correlation files, without any conductivity or hidden defaults',()=>{
    const f=frame(),p=build(f,heat),off=build(f,base);
    assert.equal(p.data,off.data);
    assert.deepEqual(p.outputSchedule.thermoColumns,off.outputSchedule.thermoColumns);
    assert.deepEqual(p.files.map(f=>f.name),off.files.map(f=>f.name));
    assert.match(p.script,/^compute wbHeatCurrent all heat\/flux wbHeatKe wbHeatPe wbHeatVirial$/m);
    assert.match(p.script,/^variable wbHeatX equal c_wbHeatCurrent\[1\]\/vol$/m);
    assert.match(p.script,/^fix wbHeatSamples all ave\/time 1 1 1 v_wbHeatX v_wbHeatY v_wbHeatZ file heat-flux.dat/m);
    assert.match(p.script,/^fix wbHeatCorrelation all ave\/correlate 1 3 4 .* type auto ave one file heat-correlation.dat/m);
    assert.doesNotMatch(p.script,/thermal\/conductivity|trap\(|variable \w*kappa/i);
    assert.equal(p.outputSchedule.heat.fluxUnit,'eV/(ps·Å²)');
    assert.equal(p.outputSchedule.heat.lagMax,.0002);
    rejects(f,{...heat,job:'nvt'},'heatSystem');
    rejects(f,{...heat,langevin:true},'heatSystem');
    rejects(f,{...heat,heatLagCount:1},'heatLagCount');
    rejects(f,{...heat,heatFrequency:2},'heatCadence');
    rejects(f,{...heat,steps:3},'heatCadence');
    rejects(f,{...heat,restart:2},'heatSystem');
    rejects(f,{...heat,boundary:'p p f'},'heatSystem');
    rejects(f,{...heat,adaptiveEnabled:true},'adaptiveCombination');
    assert.deepEqual(build(f,{...heat,heatEnabled:false,heatEvery:0}).files,off.files);
});

test('#26 the slab correction gives the same initial energy for static and confined dynamics', {skip},()=>{
    const [a,b]=wb10TransportDecks().slice(0,2).map(([id,project])=>{
        const {log}=run(project,id);
        assert.match(log,/PPPM initialization/);
        return thermoRows(log);
    });
    assert.deepEqual(a.map(r=>r[0]),[0]);
    assert.deepEqual(b.map(r=>r[0]),[0,1,2,3,4,5,6,7,8]);
    assert.ok(a[0][2]<0&&Math.abs(a[0][2]-b[0][2])<1e-6);
    assert.ok(b.every(r=>r[6]===12*12*24));
});

test('#29 actual LAMMPS raw heat flux reproduces zero and positive lags in each block', {skip},()=>{
    const [,project]=wb10TransportDecks().at(-1);
    const {read,evidence:root}=run(project,'29-asymmetric');
    const rows=name=>read(name).trim().split(/\r?\n/).filter(l=>!l.startsWith('#'))
        .map(l=>l.trim().split(/\s+/).map(Number));
    const flux=new Map(rows('heat-flux.dat').map(([step,...xyz])=>[step,xyz]));
    assert.equal(flux.size,9);assert.ok([...flux.values()].some(xyz=>xyz.some(x=>Math.abs(x)>1e-10)));
    const corr=rows('heat-correlation.dat');
    assert.deepEqual([corr[0],corr[4],corr[8]],[[0,3],[4,3],[8,3]]);
    let compared=0;
    for(let i=4;i<corr.length;i+=4){
        const t=corr[i][0];
        for(const [,lag,count,...reported] of corr.slice(i+1,i+4)){
            assert.equal(count,5-lag);
            for(let axis=0;axis<3;axis++){
                const samples=Array.from({length:count},(_,k)=>flux.get(t-4+k)[axis]*flux.get(t-4+k+lag)[axis]);
                const independent=samples.reduce((sum,x)=>sum+x,0)/count;
                assert.ok(Math.abs(independent-reported[axis])<=Math.max(1e-20,Math.abs(independent)*1e-5),
                    'axis '+axis+' lag '+lag+': '+independent+' != '+reported[axis]);
                compared++;
            }
        }
    }
    assert.equal(compared,18);
    console.log('LAMMPS #29 compared zero, 1- and 2-step lags at two windows; '+root);
});
