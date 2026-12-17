import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildVaspProject,vaspJobs,vaspVersions} from '../web/structure/vasp-project.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
import {parseXyz} from '../web/structure/md.mjs';
import {vaspGeneratedInventory} from '../web/structure/vasp-project-inventory.mjs';
import {vaspOutputGuide,vaspExtraLessons} from '../web/structure/vasp-lessons.mjs';

const frame={cell:[[4,0,0],[0,5,0],[0,0,6]],pbc:[true,true,true],pbcKnown:[true,true,true],
    units:'angstrom',atoms:[{element:'Mg',position:[0,0,0]},{element:'O',position:[2,2.5,3]}]};
const legacy={
    "static": "403cc33e4ffa481d641f50adc1820ae5852cd223f486cd0959f1ace51112e767",
    "relax": "95d220d24ce2c323b58e9eb9ff424f32362d10913efe984371296532f45d4432",
    "cell": "803e39f17667f1e3b646f30b041698bc33b44e0a59c5c045e02b13430e432713",
    "nvt": "4cffc0d325deab31abc88d66d0dc654066977c5a4a624306f17a5a0b952f4aa0",
    "nve": "51ef782a8d31ab1097e04d4b676c5538e6198e2f06371429011e069ded20a8ca",
    "dos": "9b85c669ed067346772599e0ec71575f8743a461c2ecd0bba261ff008ef7e30c",
    "bands": "5a58190dff0c6b159e09f7affe2bfa44d5b95ee2ed12e515b0efbe9184ce2301",
    "phonon": "a6a9a787fb6f702e72fc86d53899df28cd4bf3b8aaeacfcd43765042945c6341"
};
const build=(opts={},s=frame)=>buildVaspProject(s,opts);
const mp={meshMode:'manual',mesh:[4,4,3],style:'Monkhorst-Pack'};
const shifted={...mp,meshShift:true,shiftA:'.25',shiftB:'-0.125',shiftC:'-0'};
const native={meshMode:'native',nativeBulk:true,nativeSpacing:'.23',nativeGamma:true};
const file=(p,n)=>p.files.find(f=>f.name===n)?.text;
const err=(opts,issue,field,s)=>assert.throws(()=>build(opts,s),e=>e.issue===issue&&e.field===field);

test('WB10 VASP all default files match the pre-change 23057fd source hashes',()=>{
    for(const job of vaspJobs){
        const p=build({job,path:'0 0 0 ! G\n0.5 0 0 ! X'});
        const hash=createHash('sha256').update(JSON.stringify(p.files)).digest('hex');
        assert.equal(hash,legacy[job],job);
        assert.doesNotMatch(p.incar,/^(?:KSPACING|KGAMMA)\s*=/m);
        assert.ok(p.files.some(f=>f.name==='KPOINTS'));
    }
});
test('F14 manual MP shift is an additional exact fifth line; off and restarts do not silently mix',()=>{
    const a=build(shifted), off=build(mp);
    assert.equal(file(a,'KPOINTS'),'Regular mesh\n0\nMonkhorst-Pack\n4 4 3\n0.25 -0.125 0\n');
    assert.equal(file(off,'KPOINTS'),'Regular mesh\n0\nMonkhorst-Pack\n4 4 3\n0 0 0\n');
    assert.equal(a.incar,off.incar);assert.equal(a.poscar,off.poscar);
    assert.deepEqual(a.k.explicitShift,['0.25','-0.125','0']);
    assert.ok(a.warnings.includes('meshShiftSymmetry'));
    assert.ok(a.compatibility.sources.includes('https://vasp.at/wiki/KPOINTS#Regular_k-point_mesh'));
    assert.deepEqual(build({...shifted,meshShift:false,shiftA:'invalid'}).files,off.files);
    for(const shiftA of ['.500000001','Infinity','0,25','1E-3',[],false,'0.0000000000001'])
        err({...shifted,shiftA},'meshShiftValue','shiftA');
    err({...shifted,meshMode:'spacing'},'meshShiftTask','meshMode');
    err({...shifted,job:'bands'},'meshShiftTask','job');
    err({...shifted,job:'phonon'},'meshShiftTask','job');
    err({...shifted,restart:'wave'},'meshShiftConflict','restart');
    err({...shifted,additional:'ISTART=1'},'meshShiftConflict','extra');
    err({...shifted,partialCharge:true},'meshShiftConflict','partialCharge');
    err({...shifted,dfpt:true},'meshShiftConflict','dfpt');
    err({...shifted,smear:-5},'meshShiftTetra','smear');
});
test('F14 slab axes use actual source periodicity, not promoted VASP boundaries',()=>{
    const slab={...frame,cell:[[4,0,0],[0,5,0],[0,0,30]],pbc:[true,true,false]};
    const opts={...shifted,threeD:true,mesh:[4,4,1]};
    assert.match(file(build(opts,slab),'KPOINTS'),/\n4 4 1\n0.25 -0.125 0\n$/);
    err({...opts,mesh:[4,4,3],shiftC:'.25'},'meshShiftAxis','shiftC',slab);
    err({...opts,shiftC:'.25'},'meshShiftAxis','shiftC',frame);
    err({...opts,mesh:[4,4,3],shiftC:'.25'},'meshShiftAxis','shiftC',
        {...frame,pbcKnown:[true,true,false]});
});
test('F16 uses INCAR only across supported profiles; symbolic estimate, external precedence, no fake inputs',()=>{
    for(const version of vaspVersions){
        const p=build({...native,version});
        assert.match(p.incar,/^KSPACING\s+= 0\.23\nKGAMMA\s+= \.TRUE\.\n/m);
        assert.equal(p.k.mode,'native');assert.equal(p.k.text,null);assert.equal(p.k.estimated,true);
        assert.deepEqual(p.k.native,{spacing:'0.23',gamma:true});
        assert.deepEqual(p.k.mesh,[7,6,5]);assert.equal(p.k.points,210);
        assert.deepEqual(p.files.map(f=>f.name),['INCAR','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.match(file(p,'CHECKLIST.txt'),/KPOINTS intentionally omitted.*already in the run directory overrides both/);
        assert.match(file(p,'CHECKLIST.txt'),/estimate only: 7 x 6 x 5.*actual IBZKPT/);
        const summary=vaspOutputGuide(p,(_,en)=>en);
        assert.ok(!summary.exported.includes('KPOINTS'));assert.ok(summary.needs.every(s=>!/^KPOINTS/.test(s)));
        assert.ok(summary.outputs.some(([n])=>n==='IBZKPT / OUTCAR'));
        assert.match(summary.sampling,/intentionally omitted/);
    }
    assert.match(build({...native,nativeGamma:false}).incar,/^KGAMMA\s+= \.FALSE\.$/m);
    assert.equal(file(build({meshMode:'spacing',spacing:.23,nativeBulk:true,nativeGamma:false}),'KPOINTS'),
        file(build({meshMode:'spacing',spacing:.23}),'KPOINTS'));
    const skew={...frame,cell:[[4,0,0],[2,5,0],[0,0,8]]};
    const s=build({...native,nativeSpacing:'.2'},skew);
    assert.deepEqual(s.k.mesh,[Math.ceil(Math.PI*2*Math.hypot(.25,.1)/.2),7,4]);
    assert.ok(['KPOINTS_SHIFT','KSPACING','KGAMMA'].every(id=>vaspExtraLessons.some(l=>l.id===id&&l.sources.every(url=>!url.endsWith('/KPOINTS_SHIFT')))));
});
test('A8 generated-only inventory distinguishes KPOINTS omission, input dependencies and outputs',()=>{
    assert.equal(vaspGeneratedInventory(null),null);
    const generated=vaspGeneratedInventory(build());
    assert.ok(generated.generated.some(f=>f.name==='KPOINTS'));
    assert.ok(generated.generated.some(f=>f.name==='POTCAR.spec'));
    assert.ok(!generated.generated.some(f=>f.name==='POTCAR'));
    assert.ok(generated.required.some(f=>f.name==='POTCAR'));
    assert.ok(generated.expected.some(f=>f.name==='OUTCAR'));
    const report=vaspGeneratedInventory(build(native));
    assert.match(report.note.en,/intentionally omitted/);
    assert.ok(![...report.generated,...report.required,...report.expected].some(f=>f.name==='KPOINTS'));
    const parchg=vaspGeneratedInventory(build({partialCharge:true,parchgBands:'2 3',splitBands:true,waveMatched:true}));
    assert.ok(parchg.required.some(f=>f.name==='WAVECAR'));
    assert.ok(parchg.expected.some(f=>f.name==='PARCHG.<band>.ALLK'));
    assert.ok(!parchg.generated.some(f=>f.name==='WAVECAR'));
});

test('real ExtXYZ parser defaults are not confirmed periodicity for native sampling or nonzero shifts',()=>{
    const xyz='2\nLattice="4 0 0 0 5 0 0 0 6" __PBC__\nMg 0 0 0\nO 2 2.5 3\n';
    const parse=declaration=>parseXyz(xyz.replace('__PBC__',declaration)).getFrame(0);
    const implicit=parse('');
    assert.deepEqual(implicit.pbc,[true,true,true]);
    assert.equal(implicit.pbcKnown,undefined);
    assert.ok(implicit.warnings.some(w=>w.startsWith('ExtXYZ pbc is absent;')));
    assert.ok(file(build({},implicit),'KPOINTS')); // legacy behavior unchanged
    err(native,'nativeBoundary','meshMode',implicit);
    err(shifted,'meshShiftAxis','shiftA',implicit);
    const slab=parse('pbc="T T F"');
    err({...native,threeD:true},'nativeBoundary','meshMode',slab);
    assert.match(file(build({...shifted,threeD:true,mesh:[4,4,1]},slab),'KPOINTS'),/0\.25 -0\.125 0\n$/);
    const poscar=parseVasp('Synthetic bulk\n1\n4 0 0\n0 5 0\n0 0 6\nMg O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n').getFrame(0);
    assert.equal(build(native,poscar).k.mode,'native');
    const explicit=parse('pbc="T T T"');
    assert.equal(build(native,explicit).k.mode,'native');
    assert.equal(build(native,{...implicit,pbcKnown:[true,true,true]}).k.mode,'native');
    err(native,'nativeBoundary','meshMode',{...frame,lammps:true,pbcKnown:undefined});
});
test('F16 rejects false confirmations, incompatible runs, replacement tags and undesired special options',()=>{
    err({...native,nativeBulk:false},'nativeBulk','nativeBulk');
    for(const nativeSpacing of [0,-1,'3D-999','NaN','0.00001','20',[]])
        err({...native,nativeSpacing},'nativeSpacing','nativeSpacing');
    for(const job of ['bands','phonon','nve','nvt','cell'])err({...native,job},'nativeTask','job');
    err({...native,threeD:true},'nativeBoundary','meshMode');
    err(native,'nativeBoundary','meshMode',{...frame,pbcKnown:[true,true,false],pbc:[true,true,true]});
    err({...native,partialCharge:true},'nativeConflict','partialCharge');
    err({...native,dfpt:true},'nativeConflict','dfpt');
    err({...native,dipoleAxis:'3'},'nativeConflict','dipoleAxis');
    err({...native,additional:'LDIPOL=T'},'nativeConflict','extra');
    err({...native,additional:'KSPACING_OPT=0.2'},'nativeConflict','extra');
    err({...native,meshShift:true},'meshShiftTask','meshMode');
    err({...native,nativeGamma:false,smear:-5},'nativeTetra','smear');
    assert.throws(()=>build({...native,additional:'KGAMMA=F'}),{issue:'reserved'});
});
