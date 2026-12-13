'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const core=import('../web/structure/vasp-project.mjs');
const f={units:'angstrom',cell:[[4,0,0],[0,5,0],[0,0,6]],origin:[1,-2,0],pbc:[true,true,true],
    atoms:[{element:'Fe',position:[1,-2,0],movable:[false,true,false]},
        {element:'O',position:[3,.5,3]},{element:'Fe',position:[3,1,0]}]};
const pseudo=(name,symbol,encut)=>['placeholder potential','TITEL = PAW_PBE '+name+' demo','VRHFIN ='+symbol+': fake','ENMAX = '+encut+'; ENMIN=20','NO_SHARING_TEST_PAYLOAD','End of Dataset',''].join('\n');
test('POTCAR metadata are validated in element order, ENMAX guides cell changes, no dataset is emitted',async()=>{
    const {buildVaspProject,potcarInfo}=await core;
    const a=pseudo('Fe_pv','Fe',380),b=pseudo('O','O',400);
    const pot=potcarInfo(a+b);
    const result=buildVaspProject(f,{job:'cell',encut:480,pressure:52.5},'cartesian',pot);
    assert.equal(result.pot.suggested,520);assert.ok(result.warnings.includes('cellCutoff'));
    assert.match(result.incar,/PSTRESS\s*=\s*525\b/);
    assert.equal(result.files.find(i=>i.name==='POTCAR.spec').text,'Fe_pv\nO\n');
    assert.ok(!JSON.stringify(result.files).includes('NO_SHARING_TEST_PAYLOAD'));
    assert.ok(!result.files.some(i=>i.name==='POTCAR'));
    assert.throws(()=>buildVaspProject(f,{},'lattice',pot.reverse()),/order/);
    assert.throws(()=>potcarInfo(a+b.slice(0,-8)),/potcar/);
    assert.throws(()=>potcarInfo(a.replace('Fe:', 'Mn:')),/potcar/);
    assert.throws(()=>buildVaspProject(f,{},'lattice',potcarInfo(a+b.replace('PAW_PBE','PAW_LDA'))),/family/);
});
test('POSCAR atom order, per-site or group MAGMOM, flags, nonzero origin and source immutability',async()=>{
    const {buildVaspProject}=await core;
    const {parseVasp}=await import('../web/structure/vasp.mjs');
    const before=JSON.stringify(f);
    const r=buildVaspProject(f,{spin:2,mag:{Fe:'2 -2',O:0}});
    assert.match(r.incar,/MAGMOM\s*=\s*2 -2 1\*0\b/);
    const copy=parseVasp(r.poscar).getFrame(0);
    assert.deepEqual(copy.atoms.map(a=>a.element),['Fe','Fe','O']);
    assert.deepEqual(copy.atoms[0].movable,[false,true,false]);assert.deepEqual(copy.atoms[2].position,[2,2.5,3]);
    assert.equal(JSON.stringify(f),before);
    assert.throws(()=>buildVaspProject(f,{spin:2,mag:{Fe:'2 -2 2',O:0}}),/mag/);
    assert.throws(()=>buildVaspProject({...f,cell:[[4,0,0],[1,5,0],[0,0,6]]},{},'cartesian'),/basis/);
    const swap=buildVaspProject({...f,cell:[[0,4,0],[5,0,0],[0,0,-6]]},{},'cartesian');
    assert.match(swap.poscar,/T F F/);
});
test('KPOINTS uses the reciprocal cell and pairs line path endpoints without assuming a cubic path',async()=>{
    const {buildVaspProject,meshBySpacing}=await core;
    assert.deepEqual(meshBySpacing(f.cell,Math.PI/10),[5,4,4]);
    assert.deepEqual(meshBySpacing([[4,0,0],[3,4,0],[0,0,12]],.35),[6,5,2]);
    const path='0 0 0 ! G\n.5 0 0 ! X\n.5 0 0 ! X\n.5 .5 0 ! M';
    const r=buildVaspProject(f,{job:'bands',path});
    assert.match(r.k.text,/Line-mode\nReciprocal\n0 0 0 ! G/);assert.match(r.incar,/ICHARG\s*=\s*11/);
    assert.throws(()=>buildVaspProject(f,{job:'bands',path:path+'\n0 0 0'}),/linePairs/);
    assert.throws(()=>buildVaspProject(f,{job:'bands',path:'0 0 0\n0 0 0'}),/line/);
    assert.throws(()=>buildVaspProject(f,{job:'bands',path,additional:'LHFCALC = .TRUE.'}),/hybrid/);
});
test('all eight modes are isolated, extra tags and cell boundaries fail explicitly',async()=>{
    const {buildVaspProject,vaspJobs}=await core;
    for(const job of vaspJobs){
        const free={...f,atoms:f.atoms.map(({movable,...a})=>a)};
        const p=buildVaspProject(free,{job,path:'0 0 0\n0 .5 0'});
        const tags=Object.fromEntries(p.incar.trim().split('\n').map(l=>l.split(/\s*=\s*/)));
        assert.equal(tags.IBRION,({nvt:'0',nve:'0',relax:'2',cell:'2',phonon:'6'})[job]||'-1');
        if(job==='phonon')assert.equal(tags.NWRITE,'3');
        assert.equal(tags.SMASS,({nvt:'0',nve:'-3'})[job]);
        assert.equal(tags.ICHARG,job==='bands'?'11':undefined);
    }
    for(const additional of ['ENCUT=300','KSPACING=0.2','A=1;ENCUT=2','LDAU=.TRUE.','LDAUU=2','LSORBIT=T'])
        assert.throws(()=>buildVaspProject(f,{additional}));
    assert.throws(()=>buildVaspProject(f,{job:'phonon'}),/phononFixed/);
    assert.throws(()=>buildVaspProject(f,{job:'nve',smear:-5}),/tetra/);
    assert.throws(()=>buildVaspProject({...f,pbc:[true,true,false]}),/periodic/);
    assert.throws(()=>buildVaspProject({...f,units:'native'}),/units/);
    assert.throws(()=>buildVaspProject(f,{system:'test\nNBANDS=5'}),/system/);
});
