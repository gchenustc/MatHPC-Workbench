import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditFrame} from '../web/structure/output-audit-frame.mjs';

const fixture=id=>readFileSync(new URL('./fixtures/wb30-'+id,import.meta.url),'utf8').replaceAll('\r\n','\n');
const cp=fixture('h2-force.txt'),vasp=fixture('h2-outcar.txt');
const dump=fixture('prism.dump.txt'),log=fixture('prism.thermo.txt');
const header='Properties=species:S:1:pos:R:3:forces:R:3 pbc="T T T" length_units=angstrom force_units=eV/Angstrom';
const a=['2',header+' Lattice="5 0 0 0 5 0 0 0 5" stress="1 4 5 4 2 6 5 6 3" stress_units=GPa stress_sign=compression',
    'H 2.1 2.5 2.5 1 2 3','H 2.9 2.5 2.5 4 5 6',''].join('\n');
// 90 degrees CCW around z, tensile stress, swapped order, second point is
// shifted by a lattice vector. The two force differences become (0,0,0), (0,0,1).
const b=['2',header+' Lattice="0 5 0 -5 0 0 0 0 5" stress="-2 4 6 4 -1 -5 6 -5 -3" stress_units=GPa stress_sign=tension',
    'H -2.5 2.9 2.5 -5 4 7','H -2.5 7.1 2.5 -2 1 3',''].join('\n');

test('T21 native CP2K H2 forces vs permuted synthetic OUTCAR, full precision DAT sources',()=>{
    const r=auditFrame(cp,vasp);
    assert.ok(r.peak<1e-13);
    assert.ok(r.difference.every(v=>Math.abs(v)<1e-14));
    assert.deepEqual(r.rows.map(x=>x.otherId),[2,1]);
    assert.deepEqual(r.rows.map(x=>[x.line,x.positionLine,x.otherLine]),[[31,10,18],[32,11,17]]);
    assert.match(r.dat,/B-A/);
    assert.match(r.dat,/pressure|compression positive/);
    assert.ok(r.dat.endsWith('32\t17\t11\t17\n'));
    assert.ok(!r.dat.includes('VRHFIN'));
});
test('T21 proper rotation, tensor shear, image and permutation, without strain fitting',()=>{
    const r=auditFrame(a,b);
    assert.deepEqual(r.difference.map(Math.abs),[0,0,0,0,0,0]);
    assert.equal(r.peak,1);
    assert.ok(Math.abs(r.rms-Math.sqrt(.5))<1e-14);
    assert.deepEqual(r.rows.map(x=>x.otherId),[2,1]);
    assert.deepEqual(r.rows[1].delta,[0,0,1]);
    assert.equal(auditFrame(a,a+'\n'+b,{otherIndex:1}).rows[0].otherLine,9);
    assert.throws(()=>auditFrame(a,b.replace('0 5 0 -5','0 5 0 -6')),/cell vectors/);
    assert.throws(()=>auditFrame(a,b.replace('0 0 5"','0 0 -5"')),/right-handed/);
    assert.throws(()=>auditFrame(a,b.replace('T T T','T F T')),/periodic/);
    assert.throws(()=>auditFrame(a,b.replace('7.1','7.1001')),/No same-species/);
});
test('T21 refuse ambiguous sites, unknown units, sign ambiguity or invalid matrices',()=>{
    const identical=a.replace('H 2.9','H 2.1');
    assert.throws(()=>auditFrame(identical,identical),/Ambiguous/);
    assert.throws(()=>auditFrame(a,b.replace('H -2.5','O -2.5')),/same-species/);
    assert.throws(()=>auditFrame(a,a.replace(' stress_sign=compression','')),/stress_sign/);
    assert.throws(()=>auditFrame(a,a.replace('1 4 5','1 0 5')),/asymmetric/);
    assert.throws(()=>auditFrame(a,b.replace('force_units=eV','force_units=x')),e=>e.line===2&&e.source==='other');
    assert.throws(()=>auditFrame(a,b.replace('Properties','Origin="1e300 0 0" Properties')),/origin out/);
    const ase=a.replace(' stress_units=GPa stress_sign=compression','');
    assert.throws(()=>auditFrame(ase,ase),/stress_sign/);
    assert.equal(auditFrame(ase,ase,{ase:true}).left[0],-160.2176634);
    assert.throws(()=>auditFrame(ase,b,{ase:true}),/stress_sign/);
});
test('T21 static and relaxation evidence, matching frame, no stale OUTCAR table',()=>{
    const extra=vasp.slice(vasp.indexOf(' aborting')).replace('3.82579226087630','4.82579226087630');
    assert.ok(Math.abs(auditFrame(cp,vasp+extra,{otherIndex:1}).peak-1)<1e-12);
    assert.throws(()=>auditFrame(cp,vasp+extra.replace('in kB','unknown'),{otherIndex:1}),/EDIFF/);
    assert.throws(()=>auditFrame(cp,vasp.replace('ISIF = 2','ISIF = 1')),/ISIF/);
    assert.throws(()=>auditFrame(cp,vasp.replace('PSTRESS = 0','PSTRESS = 1')),/PSTRESS/);
    assert.throws(()=>auditFrame(cp,vasp.replace('XY YZ ZX','XY XZ YZ')),/order/);
    assert.throws(()=>auditFrame(cp,vasp.replace('NIONS = 2','NIONS = 1')),/species/);
    assert.throws(()=>auditFrame(cp.replace('run converged','run NOT converged'),vasp),/converged/);
    assert.throws(()=>auditFrame(cp.replace('hartree/bohr','eV/Angst'),vasp),/CP2K/);
    assert.throws(()=>auditFrame(cp+cp,vasp),/single/);
});
test('T21 actual LAMMPS prism virial, not total, from same step via explicit third log',()=>{
    const xyz=['2',header+' Lattice="10 0 0 2 10 0 -1 -1.5 10" stress="'+Array(9).fill(.00844897763672).join(' ')+'" stress_sign=tension stress_units=GPa',
        'Si 4 4 4 -0.052734375 -0.052734375 -0.052734375','Si 3 3 3 0.052734375 0.052734375 0.052734375',''].join('\n');
    const r=auditFrame(xyz,dump,{log});
    assert.equal(r.peak,0);
    assert.ok(r.difference.every(v=>Math.abs(v)<1e-13));
    assert.throws(()=>auditFrame(xyz,dump),e=>e.source==='log');
    assert.throws(()=>auditFrame(xyz,dump,{log:log.replace('c all stress/atom NULL virial','c all stress/atom NULL')}),/virial/);
    assert.throws(()=>auditFrame(xyz,dump,{log,otherIndex:1}),/same-species/);
    assert.throws(()=>auditFrame(dump,dump,{log}),/Two dumps/);
});

test('T21 reject conflicting metadata and invalid LAMMPS components before unit conversion',()=>{
    for(const bad of [cp.replace('XYZ','XYZ\n CELL| Periodicity NONE'),cp.replace('- Atoms:','- Atoms: 99\n - Atoms:')])
        assert.throws(()=>auditFrame(bad,vasp),/CP2K/);
    assert.throws(()=>auditFrame(cp,vasp.replace(' NSW',' ISIF = 1\n NSW')),/Conflicting ISIF/);
    assert.throws(()=>auditFrame(cp,vasp.replace('Direction','unlabeled')),/order/);
    assert.throws(()=>auditFrame(cp,vasp.replace(' Direction',' --- Iteration 1 ( 9 ) ---\n Direction')),/EDIFF/);
    assert.throws(()=>auditFrame(cp,vasp+cp),/mix/);
    assert.throws(()=>auditFrame(a,b.replace('pbc=', 'Step=1 Timestep=2 pbc=')),/conflicting steps/);
    const ambiguous=a.replace('forces:R:3','forces:R:3:force:R:3').replace(/^(H .*)$/gm,'$1 0 0 0');
    assert.throws(()=>auditFrame(a,ambiguous),/aliases/);
    for(const value of ['***','NaN','1D+999']){
        const bad=dump.replace('1 Si 3 3 3 0.052734375','1 Si 3 3 3 '+value);
        assert.throws(()=>auditFrame(a,bad,{log}),e=>e.source==='other'&&e.line===12&&/force component/.test(e.message));
    }
});

test('T21 independent 3D rotations of a tilted cell and a rank-one tensor on periodic images',()=>{
    const lattice=[[4.9,0,0],[1.3,5.1,0],[-.1,.8,5.6]];
    const image=(p,k)=>p.map((v,i)=>v+lattice[k][i]);
    const points=[[1.25,3.5,1.75],[.02,1,2.1]],forces=[[.1,.2,.3],[-3,2,1]];
    const make=(rotate,swapped)=>{
        const u=rotate([1,2,-3]),tensor=u.flatMap(x=>u.map(y=>x*y));
        return ['2',header+' Lattice="'+lattice.flatMap(rotate).join(' ')+'" stress="'+tensor.join(' ')+'" stress_units=GPa stress_sign=compression',
            ...(swapped?[1,0]:[0,1]).map(i=>['H',...rotate(swapped?image(points[i],i+1):points[i]),...rotate(forces[i])].join(' '))].join('\n');
    };
    for(let i=1;i<=36;i++){
        const c=Math.cos(i*.23),s=Math.sin(i*.23),k=Math.cos(i*.57),t=Math.sin(i*.57);
        const rotate=([x,y,z])=>[c*x-s*y,k*(s*x+c*y)-t*z,t*(s*x+c*y)+k*z];
        const q=auditFrame(make(v=>v,false),make(rotate,true));
        assert.ok(q.difference.every(v=>Math.abs(v)<1e-12));
        assert.ok(q.peak<1e-12&&q.error<1e-12&&q.rows[0].otherId===2);
    }
});
