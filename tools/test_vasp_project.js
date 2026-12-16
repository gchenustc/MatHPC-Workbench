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

test('DOS hand fixture: absolute -2 to 0 eV, five samples; synthetic DOSCAR Fermi energy is separate',async()=>{
    const {buildVaspProject,potcarInfo}=await core;
    const {parseElectronicSource}=await import('../web/structure/vasp-electronic.mjs');
    const fake=potcarInfo(pseudo('Fe_pv','Fe',380)+pseudo('O','O',400));
    const p=buildVaspProject(f,{job:'dos',dosWindow:'manual',emin:'-2D0',emax:0,nedos:5},'lattice',fake);
    assert.deepEqual(p.dosGrid,{source:'manual',nedos:5,emin:-2,emax:0,step:.5,reversed:false});
    assert.match(p.incar,/^NEDOS\s*= 5\nEMIN\s*= -2\nEMAX\s*= 0$/m);
    assert.deepEqual(p.files.map(row=>row.name),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    assert.doesNotMatch(JSON.stringify(p.files),/NO_SHARING_TEST_PAYLOAD/);
    assert.match(p.files.at(-1).text,/1\t1\tFe\n2\t3\tFe\n3\t2\tO/);
    // Illustrative, hand-written rows, not a licensed VASP run. Read actual
    // energies and EF instead of guessing EF from the requested window.
    const data=Buffer.from('3 3 0 0\n1 1 1 1\n1\nCAR\nsynthetic\n0 -2 5 -0.25 1\n'+
        '-2 1 0\n-1.5 1 0.5\n-1 1 1\n-0.5 1 1.5\n0 1 2\n');
    const dos=await parseElectronicSource('dos',{size:data.length,read:async(i,n)=>data.subarray(i,i+n)});
    assert.deepEqual([...dos.energy],[-2,-1.5,-1,-.5,0]);
    assert.equal(dos.energy.length,p.dosGrid.nedos);
    assert.equal(dos.fermi,-.25);
    assert.equal(dos.energy[0]-dos.fermi,-1.75);
});

test('DOS step versus SIGMA is advisory for broadened grids, never inferred for tetrahedra or unknown range',async()=>{
    const {buildVaspProject}=await core;
    const dos=opts=>buildVaspProject(f,{job:'dos',dosWindow:'manual',emin:-1,emax:1,nedos:21,sigma:.1,...opts});
    for(const smear of [0,-1,1,2]){
        assert.ok(!dos({smear}).warnings.includes('dosCoarse')); // 2/(21-1) = 0.1
        assert.ok(dos({smear,nedos:11}).warnings.includes('dosCoarse'));
        assert.ok(!dos({smear,nedos:100000}).warnings.includes('dosCoarse'));
    }
    assert.ok(dos({dosWindow:'auto',additional:'EMIN=-2\nEMAX=2'}).warnings.includes('dosCoarse'));
    assert.ok(!dos({dosWindow:'auto',nedos:2}).warnings.includes('dosCoarse'));
    assert.throws(()=>dos({sigma:0}),/number/);
    const tetra=dos({smear:-5,nedos:2,sigma:''});
    assert.doesNotMatch(tetra.incar,/^SIGMA/m);
    assert.ok(!tetra.warnings.includes('dosCoarse'));
});

test('zero-offset Monkhorst-Pack: all odd is Gamma-equivalent; warn only on actually shifted tetrahedron grids',async()=>{
    const {buildVaspProject}=await core;
    const project=opts=>buildVaspProject(f,{job:'dos',style:'Monkhorst-Pack',smear:-5,meshMode:'manual',...opts});
    // Independently enumerate the public 4x4x4 Gamma example and the MP
    // coordinates in https://vasp.at/wiki/KPOINTS (regular meshes, zero shift).
    const gamma=project({mesh:[4,4,4],style:'Gamma'});
    assert.equal(gamma.k.text,'Regular mesh\n0\nGamma\n4 4 4\n0 0 0\n');
    const axes=Array.from({length:4},(_,i)=>i/4);
    assert.equal(gamma.k.points,axes.flatMap(i=>axes.flatMap(j=>axes.map(k=>[i,j,k]))).length);
    const mpHasOrigin=n=>Array.from({length:n},(_,i)=>(i+(1-n)/2)/n).some(Number.isInteger);
    for(const mesh of [[3,3,3],[1,3,5],[3,2,3],[4,3,3],[3,3,6],[4,4,4]]){
        const shifted=!mesh.every(mpHasOrigin);
        const p=project({mesh});
        assert.ok(p.k.text.endsWith(mesh.join(' ')+'\n0 0 0\n'));
        assert.equal(p.warnings.includes('tetraShift'),shifted);
        assert.ok(!p.warnings.includes('shift'));
        assert.ok(!project({mesh,style:'Gamma'}).warnings.includes('tetraShift'));
        assert.equal(project({mesh,smear:0}).warnings.includes('shift'),shifted);
    }
    const mixed=project({meshMode:'spacing',spacing:.55}); // ceil((2*pi/a)/.55), a = 4,5,6
    assert.deepEqual(mixed.k.mesh,[3,3,2]);
    assert.ok(mixed.warnings.includes('tetraShift'));
    assert.throws(()=>project({mesh:[1,1,1]}),/tetra/);
});
