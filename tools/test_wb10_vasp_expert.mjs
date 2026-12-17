import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVaspProject,vaspVersions} from '../web/structure/vasp-project.mjs';
import {vaspExtraLessons} from '../web/structure/vasp-lessons.mjs';
const s={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],pbc:[true,true,true],pbcKnown:[true,true,true],
    atoms:[{element:'Fe',position:[0,0,0]},{element:'O',position:[1,1,1]},{element:'Fe',position:[2,2,2]}]};
const p=(c={},frame=s)=>buildVaspProject(frame,c);
const f=(project,name)=>project.files.find(x=>x.name===name)?.text;
const err=(c,issue,field,frame)=>assert.throws(()=>p(c,frame),e=>e.issue===issue&&e.field===field);
const fixed={spin:'2',mag:{Fe:'2 -2',O:'0'},fixedSpin:true,fixedMoment:'0'};
const explicit={meshMode:'weighted',weightedK:'0 0 0 1\n0.25 0 0 3'};
const soc={spinorMode:'soc',spinorBinary:true,spinorPaw:true,spinorAxis:'1 0 1',spinorMoments:'0 0 2\n0 1 0\n0 0 -2'};
test('F15 distinguishes zero from free spin, matches initial charge spin and writes supported fixed target',()=>{
    for(const version of vaspVersions){
        assert.match(p({...fixed,version}).incar,/^ISPIN\s+= 2\nMAGMOM\s+= 2 -2 1\*0\n/m);
        assert.match(p({...fixed,version}).incar,/^ISTART\s+= 0\nICHARG\s+= 2\nNUPDOWN\s+= 0$/m);
        assert.doesNotMatch(p({...fixed,version,fixedSpin:false}).incar,/^NUPDOWN\b/m);
    }
    assert.match(p({...fixed,fixedMoment:'2',mag:{Fe:'2 0',O:'0'},restart:'fresh'}).incar,/^NUPDOWN\s+= 2$/m);
    err({...fixed,spin:1},'fixedSpinMode','spin');
    err({...fixed,fixedMoment:2},'fixedSpinSum','fixedMoment');
    err({...fixed,fixedMoment:-1},'fixedSpinTarget','fixedMoment');
    err({...fixed,restart:'charge'},'expertConflict','restart');
    err({...fixed,additional:'NELECT=10'},'expertConflict','extra');
    err({...fixed,job:'nvt'},'fixedSpinMode','job');
    assert.match(f(p(fixed),'CHECKLIST.txt'),/spin-resolved Fermi levels/);
    assert.match(p({additional:'NUPDOWN=0'}).incar,/NUPDOWN/, 'existing advanced raw input still works when preset off');
});
test('F17 writes positive weighted reciprocal points exactly, with strict format and mode conflicts',()=>{
    const out=p(explicit);
    assert.equal(f(out,'KPOINTS'),'Explicit weighted k points\n2\nReciprocal\n0 0 0 1\n0.25 0 0 3\n');
    assert.equal(out.k.mode,'weighted');assert.equal(out.k.points,2);
    assert.doesNotMatch(out.incar,/^KSPACING|^KGAMMA/m);
    err({...explicit,weightedK:'0 0 0 1\n1 0 0 1'},'weightedDuplicate','weightedK');
    for(const weightedK of ['', '0 0 0 0','0 0 0 -2','0 0 0 1E-9999','0 0 0 1 ! comment','0 0 2 1'])
        err({...explicit,weightedK},'weightedRows','weightedK');
    err({...explicit,smear:-5},'weightedSmear','smear');
    err({...explicit,job:'cell'},'weightedTask','job');
    err({...explicit,meshShift:true},'meshShiftTask','meshMode');
    err({...explicit,partialCharge:true},'expertConflict','partialCharge');
    const slab={...s,pbc:[true,true,false]};assert.equal(p({...explicit,threeD:true},slab).k.mode,'weighted');
    err({...explicit,threeD:true,weightedK:'0 0 0.25 1'},'weightedRows','weightedK',slab);
});
test('F18 reorders real atom triples and exports the axis, SOC and noncollinear flavors without ISPIN',()=>{
    for(const version of vaspVersions){
        const out=p({...soc,version,spin:'2',mag:{Fe:'unused'}});
        assert.match(out.incar,/^LNONCOLLINEAR\s+= \.TRUE\.\nLSORBIT\s+= \.TRUE\.\nSAXIS\s+= 1 0 1\nMAGMOM\s+= 0 0 2 0 0 -2 0 1 0$/m);
        assert.doesNotMatch(out.incar,/^ISPIN\b/m);
        assert.match(out.poscar,/\nFe O\n2 1\nDirect\n/);
        assert.ok(out.warnings.includes('spinorSymmetry'));
    }
    assert.match(p({...soc,spinorMode:'noncollinear'}).incar,/^LSORBIT\s+= \.FALSE\.$/m);
    for(const [key,value,issue] of [['spinorBinary',false,'spinorSupport'],['spinorPaw',false,'spinorSupport'],
        ['spinorAxis','0 0 0','spinorAxis'],['spinorMoments','0 0 0\n1 1 1','spinorMoments']])err({...soc,[key]:value},issue,key);
    err({...soc,job:'dos'},'spinorSupport','job');
    err({...soc,meshMode:'native',nativeBulk:true},'expertConflict','meshMode');
    err({...soc,...explicit},'expertConflict','spinorMode');
    err({...soc,dfpt:true},'expertConflict','dfpt');
    err({...soc,hse06:true},'expertConflict','hse06');
    assert.match(f(p(soc),'CHECKLIST.txt'),/vasp_ncl/);
});
test('F19 gives a complete 5.4.4-safe HSE06 SCF recipe without accidental methods or patched dispersion',()=>{
    for(const version of vaspVersions){
        const out=p({version,hse06:true});
        assert.match(out.incar,/^ALGO\s+= Damped\nLHFCALC\s+= \.TRUE\.\nGGA\s+= PE\nHFSCREEN\s+= 0\.2\nAEXX\s+= 0\.25$/m);
        assert.doesNotMatch(out.incar,/^KPOINTS_OPT|^IVDW|^XC\b/m);
    }
    assert.match(p({hse06:true,algo:'All'}).incar,/^ALGO\s+= All$/m);
    err({hse06:true,job:'bands'},'hybridPreset','job');
    err({hse06:true,algo:'Fast'},'hybridPreset','algo');
    err({hse06:true,ivdw:'12'},'expertConflict','ivdw');
    err({hse06:true,additional:'HFSCREEN=0.3'},'expertConflict','extra');
    err({hse06:true,meshMode:'native',nativeBulk:true},'expertConflict','meshMode');
    assert.match(f(p({hse06:true}),'CHECKLIST.txt'),/not a non-SCF hybrid band path/);
    assert.ok(['NUPDOWN','KPOINTS_WEIGHTED','LNONCOLLINEAR','HFSCREEN'].every(id=>vaspExtraLessons.some(l=>l.id===id&&l.sources.length>0)));
});
