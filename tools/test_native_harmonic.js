'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const fx=require('./native-fixtures.cjs');
const m={};
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,a+' ≠ '+b+' ± '+e);
const throws=(fn,code)=>assert.throws(fn,e=>e.problem===code);
const io=files=>({names:Object.keys(files),text:n=>{assert.ok(Object.hasOwn(files,n),n);return files[n];},forceNames:()=>Object.keys(files),progress:()=>{}});
let spring;
before(async()=>{
    for(const name of ['lattice-math','lattice-geometry','harmonic-displacements','harmonic-forces','harmonic-native',
        'harmonic-thermal','thermal-results','phonon-data','native-phonon','qha-native','spectra-geometry','spectra-core'])
        Object.assign(m,await import('../web/structure/'+name+'.mjs'));
    spring=await fx.springs();
});
test('Complex Hermitian eigenpairs are normalized and solve the original matrix',()=>{
    for(const n of [1,2,11,36]){
        const a=m.square(n);
        for(let i=0;i<n*n;i++){a.re[i]=Math.cos(i*i+.2);a.im[i]=Math.sin(i%53);}
        m.makeHermitian(a);
        const {values,eigen}=m.diagonalize(structuredClone(a));
        assert.deepEqual(values,m.diagonalize(structuredClone(a),false).values);
        near(values.reduce((s,v)=>s+v,0),Array.from(values,(_,i)=>a.re[(n+1)*i]).reduce((s,x)=>s+x,0));
        for(const [k,c] of eigen.entries()){
            near(Math.hypot(...c),1);
            for(let i=0;i<n;i++){
                let re=0,im=0;
                for(let j=0;j<n;j++){
                    const r=a.re[i*n+j],s=a.im[i*n+j];
                    re+=r*c[2*j]-s*c[2*j+1];im+=r*c[2*j+1]+s*c[2*j];
                }
                near(re,values[k]*c[2*i],2e-10);near(im,values[k]*c[2*i+1],2e-10);
            }
        }
    }
    throws(()=>m.diagonalize(m.square(385)),'matrixSize');
});
test('Even and odd meshes preserve weights and window integrals split at zero crossings',()=>{
    for(const dim of [[1,1,1],[2,3,4],[7,5,5]])near([...m.meshPoints(dim,true)].reduce((s,p)=>s+p.weight,0),m.product(dim));
    const r=m.windowIntegral([-1,2],[-1,2],-.5,1);
    near(r.positive,.5);near(r.negative,-.125);near(r.m1,.375);near(r.m2,.9375/4);
    throws(()=>m.windowIntegral([1,2],[1,2],0,1),'limits');
});
test('Chain: finite displacements reproduce analytic dispersions, including tied boundary vectors',()=>{
    const {geom,files}=spring,model=m.harmonicModel(geom,files.FORCE_SETS,{input:'sets',drift:true,symmetry:false});
    near(model.diagnostics.peakResidual,0);
    const mass=geom.primitive.points[0].mass;
    for(let k=-10;k<=10;k++){
        const {modes}=m.phononAt(model,[k/20,.25,.5]);
        modes.forEach((mode,j)=>near(mode.frequency,2*geom.factor*Math.sqrt((j+1)/mass)*Math.abs(Math.sin(Math.PI*k/20)),1e-7));
    }
    const path=m.customPath('Γ 0 0 0; X 1/2 0 0 | K 1/2 1/2 0; Γ 0 0 0',5);
    const data=m.harmonicPath(model,path);
    assert.deepEqual(data.gaps,[5]);assert.equal(data.ticks[1].label,'X|K');
    near(data.qs[4].distance,1/6);
    assert.equal(data.qs.length,10);
    throws(()=>m.customPath('A 0 0 0; B 1/0 0 0'),'kpath');
    throws(()=>m.customPath('X 1 1 1; X 1 1 1'),'kpath');
    throws(()=>m.fitForces(geom,spring.records.slice(0,2),{symmetry:false}),'forceRank');
});
test('Force constants round trip for compact & square layouts and reject reordered rows',()=>{
    const {geom,records}=spring,{fc}=m.fitForces(geom,records);
    const text=m.writeForceConstants(geom,fc);
    const model=m.harmonicModel(geom,text);
    assert.equal(model.fc.length,1);
    model.fc[0].forEach((v,i)=>near(v,fc[0][i]));
    const full=text.replace('1 2\n','2\n')+'2 1\n-2 0 0\n0 -4 0\n0 0 -6\n2 2\n2 0 0\n0 4 0\n0 0 6\n';
    assert.deepEqual(m.readForceConstants(full,geom),model.fc);
    throws(()=>m.readForceConstants(text.replace('1 1\n','1 2\n'),geom),'forceCount');
    throws(()=>m.readForceConstants(text+'x\n',geom),'trailing');
    throws(()=>m.readForceConstants(text.split('\n').slice(0,-2).join('\n'),geom),'truncated');
    fc[0][0]+=.02;
    const corrected=m.forceSymmetry(geom,fc,true);
    near(corrected.diagnostics.after,0);near(corrected.diagnostics.before,.02);
});
test('Without symmetry reduction distinct source atoms cannot exchange fits',()=>{
    const frame=m.readResultGeometry(require('./spectra-fixtures.cjs').atoms,'POSCAR');
    const {geom}=m.planDisplacements(frame,{dim:[1,1,1],symmetry:false});
    const rows=geom.disp.map(d=>({...d,forces:frame.atoms.map((_,i)=>d.v.map(x=>i===d.atom?-(1+i)*x:0))}));
    const {fc}=m.fitForces(geom,rows,{symmetry:false});
    near(fc[0][0],1);near(fc[1][9],2);
    assert.equal(m.planDisplacements(frame,{dim:[1,1,1],symmetry:true}).geom.disp.length,6);
    const inv={...geom,supercell:{...geom.supercell,points:geom.supercell.points.slice().reverse()}};
    assert.deepEqual(m.readForceConstants(m.writeForceConstants(inv,fc),inv),fc);
});
test('Displacement plan keeps a reversible site map, original geometry and valid YAML units',()=>{
    const frame=structuredClone(spring.frame);
    frame.atoms[0].movable=[false,true,true];
    frame.atoms.push({id:2,element:'H',position:[1,1,1]},{id:3,element:'N',position:[0,2,2]});
    const copy=structuredClone(frame);
    const plan=m.planDisplacements(frame,{dim:'2 × 1 × 1'});
    assert.deepEqual(plan.order,[0,2,1]);assert.equal(plan.flags,true);
    const files=Object.fromEntries(m.displacementArchive(plan,{includeStatic:true}).map(f=>[f.name,f.text]));
    const yaml=files['phonopy_disp.yaml'],ref=m.parseDisplacementYaml(yaml);
    assert.equal(ref.disp.length,18);assert.equal(ref.supercell.points.length,6);
    assert.deepEqual(frame,copy);assert.match(files['disp-001/INCAR'],/NSW\s*=\s*0/);
    assert.ok(!Object.keys(files).some(n=>/\.(?:py|sh|bat|cmd|exe)$|POTCAR/.test(n)));
    for(const [key,bad] of [['length: angstrom','length: bohr'],['AMU','kg'],['eV/angstrom^2','Ry/bohr^2']])
        throws(()=>m.parseDisplacementYaml(yaml.replace(key,bad)),'unit');
    throws(()=>m.parseDisplacementYaml(yaml+'\nunit_cell:\n'),'duplicate');
    throws(()=>m.planDisplacements(frame,{dim:[30,30,30]}),'matrixSize');
});
test('Static XML collection checks force provenance, displaced coordinates, SCF and complete files',async()=>{
    const {geom,xml,files}=spring;
    const s=xml['vasprun-001.xml'];
    const r=m.staticForces(s,geom,0);near(r.forces[0][0],-.02);
    throws(()=>m.staticForces(s,geom,1),'forcePosition');
    for(const [bad,key] of [[s+s,'forceStatic'],[s.slice(0,-15),'forceStatic'],[s.replace('>60<','>3<'),'forceScf'],
        [s.replace('>N<','>He<'),'siteOrder'],[s.replace('>0<','>12<'),'forceStatic'],['<!DOCTYPE x>'+s,'forceXml']])
        throws(()=>m.staticForces(bad,geom,0),key);
    throws(()=>m.forceSources([...Object.keys(xml),'disp-001/vasprun.xml'],6),'forceFile');
    throws(()=>m.forceSources(Object.keys(xml).slice(1),6),'forceFile');
    const args={task:'collect',product:'path',path:'G 0 0 0; X 0.5 0 0',samples:3,yaml:'phonopy_disp.yaml'};
    const out=await m.nativePhonon(args,io({...files,...xml}));
    assert.equal(out.diagnostics.maxScf,3);assert.equal(out.data.qs.length,3);
    assert.equal(out.archive.find(f=>f.name==='FORCE_SETS').text,files.FORCE_SETS);
    await assert.rejects(()=>m.nativePhonon(args,io({...files,...xml,'vasprun-001.xml':s.replace('>520<','>660<')})),/forceSignature/);
});
test('Full phonon mesh has three modes per cell and thermodynamic identities hold at all temperatures',()=>{
    const {geom,files}=spring,model=m.harmonicModel(geom,files.FORCE_SETS,{input:'sets'});
    const mesh=m.harmonicMesh(model,{mesh:[11,3,4],projected:true});
    const data=m.harmonicThermal(mesh,{step:20,high:1000});
    const [f,s,cv,u]=data.channels.map(row=>row.values);
    near(f[0],u[0]);near(cv[0],0);near(s[0],0);
    for(const [i,t] of data.T.entries())near(u[i]-s[i]*t/1000,f[i]);
    near(data.meta.num_integrated_modes,3*10*3*4);
    const exportData=m.parseThermal(m.thermalYaml(data));near(exportData.channels[0].values[3],f[3],1e-7);
    const dos=m.vibrationalDos(mesh,{projected:true});
    near(m.windowIntegral(dos.x,dos.curves[0],dos.x[0],dos.x.at(-1)).area,3,1e-5);
    dos.curves[1].forEach((v,i)=>near(v,dos.curves[0][i]));
    throws(()=>m.vibrationalDos({...mesh,source:'yaml'},{projected:true}),'projectedMesh');
    throws(()=>m.meshStats({...mesh,qs:mesh.qs.slice(1)}),'fullMesh');
    throws(()=>m.harmonicThermal({...mesh,kind:'band'},{}),'fullMesh');
    const inverted=structuredClone(mesh);
    inverted.qs[1].modes[0].frequency=-1;
    assert.ok(m.harmonicThermal(inverted).warnings.includes('unstable'));
});
test('Directional Γ limit accepts all site tensors only, separates longitudinal and transverse frequencies',()=>{
    const {geom,files}=spring,model=m.harmonicModel(geom,files.FORCE_SETS,{input:'sets'});
    const diel='2 0 0 0 2 0 0 0 2',charge='1 0 0 0 1 0 0 0 1';
    const born=m.readBorn('default\n'+diel+'\n'+charge,1);
    const {modes}=m.phononAt(model,[0,0,0],{born,direction:[1,0,0]});
    near(modes[1].frequency,0);assert.ok(modes[2].frequency>1);
    throws(()=>m.readBorn(diel+'\n'+charge,2),'bornCount');
    throws(()=>m.readBorn('-1 0 0 0 2 0 0 0 2\n'+charge,1),'bornEps');
});
test('QHA uses physical volumes, pressure and two-sided derivatives, rejects unsupported minima',()=>{
    const files=fx.volumes(),set=m.readVolumeSet(files),a=m.solveQha(set,0,'bm3');
    near(a.channels[0].values[12],60,1e-7);near(a.channels[2].values[4],.6*160.2176634,1e-5);
    assert.ok(a.channels[3].values[0]!==a.channels[3].values[0]);
    near(a.channels[3].values[1],0);
    const b=m.solveQha(set,2,'vinet');
    assert.ok(b.channels[0].values[0]<60);assert.ok(b.channels[1].values[1]>a.channels[1].values[1]);
    assert.throws(()=>m.solveQha(set,100,'bm3'));
    assert.throws(()=>m.readVolumeSet({...files,'POSCAR-3':files['POSCAR-6']}));
    assert.throws(()=>m.readVolumeSet({...files,'POSCAR-3':files['POSCAR-3'].replace('\nN\n','\nO\n')}));
    delete files['POSCAR-2'];throws(()=>m.readVolumeSet(files),'volumePair');
});
test('Shifted harmonic grids accept periodic wrapping and reject repeated, off-grid and imbalanced samples',()=>{
    const site=(x,weight=1)=>({q:[x,0,0],weight,modes:[1,2,3].map(frequency=>({frequency}))});
    const spec=(...qs)=>({kind:'mesh',mesh:[4,1,1],complete:true,natom:1,qs});
    assert.equal(m.meshStats(spec(site(.125),site(.375),site(-.375),site(-.125))).total,4);
    assert.equal(m.meshStats(spec(site(.125,2),site(.375,2))).total,4);
    throws(()=>m.harmonicThermal(spec(site(0,2),site(1,2))),'meshSites');
    throws(()=>m.vibrationalDos(spec(site(.125,2),site(.5,2))),'meshSites');
    throws(()=>m.meshStats(spec(site(.125,2),site(.375,1))),'fullMesh');
});
test('Renamed force files require an explicit valid format, while compressed standard names are unambiguous',async()=>{
    const p={task:'path',yaml:'phonopy_disp.yaml',force:'a.dat',path:'G 0 0 0; X 1/2 0 0',samples:3};
    const files={...spring.files,'a.dat':spring.files.FORCE_SETS,'FORCE_SETS.gz':spring.files.FORCE_SETS};
    await assert.rejects(m.nativePhonon(p,io(files)),/selectFile/);
    const a=await m.nativePhonon({...p,input:'sets'},io(files));
    const b=await m.nativePhonon({...p,input:'constants',force:'FORCE_SETS.gz'},io(files));
    assert.equal(m.forceFileType('FORCE_CONSTANTS.gz'),'constants');
    assert.deepEqual(a.data.qs,b.data.qs);
});
