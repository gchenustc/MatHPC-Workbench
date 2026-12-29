'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const fx=require('./native-fixtures.cjs'),f=require('./electronic_fixture.js');
const {gzipSync}=require('node:zlib');
const m={};
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,a+' ≠ '+b);
const io=(files={})=>({text:n=>files[n]??fx.electrons[n],progress:()=>{}});
const args={task:'bands',eigenval:'EIGENVAL',poscar:'POSCAR.elec',kpoints:'KPOINTS',incar:'INCAR',procar:'PROCAR',
    detail:'component',reference:'dos',doscar:'DOSCAR',linkDos:true};
const grid={...args,task:'gaussian',procar:'',eigenval:'EIGENVAL.grid',kpoints:'KPOINTS.grid',incar:'INCAR.grid',
    reference:'manual',fermi:0,delta:.02,sigma:.08};
const run=(params,files)=>m.nativeElectronic(params,io(files));
before(async()=>{
    for(const n of ['native-electronic','vasp-electronic','vaspkit-data','native-phonon','kpath-calculate','material-kpath','lattice-geometry','spectra-geometry'])
        Object.assign(m,await import('../web/structure/'+n+'.mjs'));
});
test('Matched EIGENVAL, PROCAR + DOSCAR retain two spins and site projections on either side of a jump',async()=>{
    const out=await run({...args,ionSites:'1-2',elements:'O'});
    assert.deepEqual(out.ions,[2]);near(out.fermi,.8);near(out.gap.gap,2.7);
    assert.equal(out.data.bands.length,4);
    assert.deepEqual(out.data.orbitalNames,['s','p','d','tot']);
    near(out.data.bands[0].weights[0][1],.05);
    near(out.data.bands[1].weights[2][1],.11);
    near(out.data.bands[1].x.at(-1),Math.PI/4);
    assert.equal(out.data.ticks[1].label,'X|Y');
    assert.equal(out.linked.channels.length,2);
    assert.equal(out.linked.dosUnit,'states/eV');
    assert.match(m.gapDat(out.gap,out.points,out.fermi,out.provenance),/direct_C/);
    const fromPro=await run({...args,eigenval:'',orbital:'d'});
    near(fromPro.data.bands[0].weights[0][0],.41,1e-6);
    assert.ok(fromPro.gap.gap>2.69);
    await assert.rejects(run({...args,elements:'C'}),/elementFilter/);
    await assert.rejects(run({...args,elements:'O',ionSites:'1'}),/noRows/);
    await assert.rejects(run({...args,ionSites:'3'}),/sites/);
});
test('Refuse mismatched, truncated, appended, MD and inconsistent-spin electronic inputs',async()=>{
    for(const [file,value] of [['EIGENVAL',f.eigenval+f.eigenval],['EIGENVAL',f.eigenval.slice(0,-30)],
        ['PROCAR',f.procar.replace('occ. 1','occ. 0.25')],['PROCAR',f.procar.replace('energy -2','energy -3')],
        ['PROCAR',f.procar.replace('0 0 0 weight','0.1 0 0 weight')],['DOSCAR',f.dos+f.dos],
        ['KPOINTS',f.kpoints.replace('0.5 0 0','0.6 0 0')],['INCAR','IBRION=0'],['INCAR','ISPIN=1'],
        ['POSCAR.elec',fx.mono]])
        await assert.rejects(run(args,{[file]:value}),undefined,file);
    await assert.rejects(run({...args,reference:'outcar',refOutcar:'OUTCAR'},{OUTCAR:'vasp.5.4.4\n IBRION = 0\n E-fermi : 0.8'}),/mdElectronic/);
    await assert.rejects(run({...args,spinType:'spinor'}),/spin/);
    await assert.rejects(run({...args,reference:'manual',fermi:''}),/numeric/);
});
test('DOSCAR charge projections, total integrals, gzip and the spin sign convention',async()=>{
    const p={...args,task:'doscar',procar:'',siteDos:true,elements:'O',detail:'shell'};
    const projected=await run(p);
    assert.equal(projected.data.integrated,null);
    assert.equal(projected.data.dosUnit,'states/eV');
    const channels=m.dosSelection(projected.data,{indices:[2,3],style:'mirror'});
    assert.deepEqual(Array.from(channels[0].y),[2,3,4,5,6]);
    assert.deepEqual(Array.from(channels[1].y),[-3,-4,-5,-6,-7]);
    const {data}=await m.nativeElectronic({...p,siteDos:false},{
        text:io().text,bytes:n=>n==='DOSCAR'?gzipSync(f.dos):Buffer.from(io().text(n)),progress:()=>{}
    });
    near(data.integrated[0].at(-1),2);near(data.integrated[1].at(-1),2);
    assert.match(m.integralDat(data,.8,[]),/I_DOS-down/);
    await assert.rejects(run(p,{DOSCAR:f.dos.split('\n').slice(0,11).join('\n')}),/missingProjection/);
});
test('Analytic Gaussian DOS preserves four states and the occupied electron count, including outside the plot',async()=>{
    const {data,gap}=await run(grid);
    assert.equal(data.dosUnit,'states/eV');
    const c=data.integrated[0];
    near(c.at(-1),4);near(c[data.zero],2);near(gap.gap,2);
    const cropped=await run({...grid,emin:-.25,emax:.25});
    near(cropped.data.integrated[0][cropped.data.zero],2);
    const spinor=await run({...grid,incar:'',spinType:'spinor'});
    near(spinor.data.integrated[0].at(-1),2);
    await assert.rejects(run({...grid,incar:''}),/confirmSpin/);
    await assert.rejects(run({...grid,kpoints:'KPOINTS'}),/kWeights/);
    await assert.rejects(run(grid,{'EIGENVAL.grid':fx.eigMesh.replace('0.5 0 0 0.5','0 0 0 0.5')}),/kWeights/);
    await assert.rejects(run(grid,{'EIGENVAL.grid':fx.eigMesh.replace('0.5 0 0 0.5','0.3 0 0 0.5')}),/kWeights/);
    await assert.rejects(run(grid,{'EIGENVAL.grid':fx.eigMesh.replaceAll('0 0 0.5','0 0 -0.5')}),/kWeights/);
});
test('One-per-spin EIGENVAL convention requires a consistent electron count and retains true partial occupation',async()=>{
    const normalized=fx.eigMesh.replaceAll('-1 2','-1 1');
    const r=await run(grid,{'EIGENVAL.grid':normalized});
    near(r.gap.gap,2);assert.ok(r.warnings.includes('occupation1'));
    near(r.data.integrated[0].at(-1),4);
    const ambiguous=await run(grid,{'EIGENVAL.grid':normalized.replace('2 2 2','1 2 2')});
    assert.equal(ambiguous.gap.gap,undefined);
    assert.equal(ambiguous.gap.partialCount,2);
    const partial=await run(grid,{'EIGENVAL.grid':normalized.replace('-1 1','-1 .5')});
    assert.equal(partial.gap.gap,undefined);
});
test('Mesh validation handles shifted and unshifted Monkhorst–Pack, explicit zero weights and normalized multiplicities',()=>{
    const grid={kind:'grid',mesh:[4,1,1],shift:[0,0,0],center:'Monkhorst-Pack'};
    const a={points:[[.125,0,0,2],[.375,0,0,2],[.1111,0,0,0]]};
    assert.deepEqual(m.meshWeights(a,grid),[.5,.5,0]);
    assert.deepEqual(m.meshWeights({points:[[0,0,0,.25],[.25,0,0,.5],[.5,0,0,.25]]},{...grid,shift:[.5,0,0]}),[.25,.5,.25]);
    assert.throws(()=>m.meshWeights({points:[[.125,0,0,.24],[.375,0,0,.76]]},grid),/kWeights/);
    assert.throws(()=>m.meshWeights({points:[[.125,0,0,0]]},grid),/kWeights/);
});
test('Exact Brillouin zone volumes and shapes for cubic, FCC, BCC, hexagonal and elongated cells',()=>{
    const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
    const volume=faces=>faces.reduce((s,face)=>s+face.slice(2).reduce((s,v,i)=>
        s+Math.abs(m.det3([face[0],face[i+1],v]))/6,0),0);
    for(const [cell,kind,count] of [[[[4,0,0],[0,4,0],[0,0,4]],'cP',6],
        [[[2,2,0],[2,0,2],[0,2,2]],'cF',14],[[[1,1,-1],[1,-1,1],[-1,1,1]],'cI',12],
        [[[1,0,0],[-.5,Math.sqrt(.75),0],[0,0,2]],'hP',8],[[[2,0,0],[0,3,0],[0,0,65]],'orthogonal',6]]){
        const faces=m.zoneFaces(cell);assert.equal(faces.length,count);
        const basis=m.reciprocal(cell);
        near(volume(faces),Math.abs(m.det3(basis)),1e-7);
        for(let i=0;i<3;i++)for(let j=0;j<3;j++)near(dot(cell[i],basis[j]),i===j?2*Math.PI:0);
        assert.equal(m.examplePath(cell,13).kind,kind);
    }
    assert.throws(()=>m.examplePath([[2,0,0],[.21,.42,0],[1,2,3]],5),/pathBasis/);
});
test('KPATH endpoints, breaks, distances and static/band input templates round trip without commands',async()=>{
    const original=fx.electrons['POSCAR.elec'];
    const plan=await run({...args,task:'kpath',pathFile:'KPATH.in',prepare:true,encut:480,nedos:2001,scfMesh:'7 7 7',samples:11});
    near(plan.stat.total,Math.PI/4);
    const files=Object.fromEntries(plan.archive.map(f=>[f.name,f.text]));
    assert.equal(files.KPOINTS,files['bands/KPOINTS']);assert.equal(files['scf/POSCAR'],files['bands/POSCAR']);
    assert.match(files['bands/INCAR'],/ICHARG = 11/);
    assert.match(files['scf/INCAR'],/ENCUT = 480/);assert.match(files['path.conf'],/BAND_POINTS = 11/);
    assert.ok(!Object.keys(files).some(k=>/POTCAR|\.(sh|cmd|bat|exe|py)$/.test(k)));
    const path=m.readPath(files.KPOINTS);assert.equal(path.segments.length,2);assert.equal(path.samples,11);
    assert.deepEqual(path.segments[1].a.k,[0,.5,0]);assert.equal(path.segments[1].b.label,'Γ');
    assert.ok(m.sameGeometry(plan.frame,m.readResultGeometry(files['scf/POSCAR'],'POSCAR')));
    assert.equal(fx.electrons['POSCAR.elec'],original);
    const numbered=m.readPath(f.kpoints.replace('! X','1').replace('! Y','1 ! Y'));
    assert.equal(numbered.segments[0].b.label,'');assert.equal(numbered.segments[1].a.label,'Y');
    assert.throws(()=>m.readPath('bad file'),/kpath/);
});
test('Hybrid zero-weight path cannot turn a gapped grid metallic or change its occupation convention',async()=>{
    const eig=fx.eigMesh.replace('2 2 2\n','2 3 2\n').replaceAll('-1 2','-1 1');
    const extra='\n0.25 0 0 0\n1 -.01 1.5\n2 .01 .5\n';
    const out=await run(grid,{'EIGENVAL.grid':eig+extra});
    assert.equal(out.data.skipped,1);
    assert.ok(out.warnings.includes('occupation1'));
    near(out.gap.gap,2);
    near(out.data.integrated[0].at(-1),4);
});
