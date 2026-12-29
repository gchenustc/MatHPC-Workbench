'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const {hr,wannier,periodic,dimer}=require('./native-fixtures.cjs');
const {atoms}=require('./spectra-fixtures.cjs');
const m={},near=(x,y,t=1e-10)=>assert.ok(Math.abs(x-y)<t,x+' ≠ '+y);
const p={spin:'paired',mapping:'1 2',mesh:'8 1 1',fermi:'0',delta:.02,sigma:.08,maxLength:2};
const io=files=>({names:Object.keys(files),text:n=>files[n]});
let frame;
before(async()=>{
    for(const name of ['wannier-hamiltonian','wannier-centers','lattice-spectrum','native-cohp','spectral-window',
        'cohp-data','spectra-geometry','spectra-core'])
        Object.assign(m,await import('../web/structure/'+name+'.mjs'));
    frame=m.readResultGeometry(atoms,'POSCAR');
});
test('integration resets to EF only when the shared grid covers an occupied interval',()=>{
    for(const [min,max,state,end] of [
        [-2,1,'fermi',0],[-2,0,'fermi',0],[-2,-1e-20,'below',-1e-20],
        [0,2,'above',2],[1,2,'above',2],[0,0,'point',null],[-2,-2,'point',null],
        [3,2,'empty',null],[NaN,3,'empty',null],[-3,Infinity,'empty',null]
    ])assert.deepEqual(m.integrationDomain(min,max),{state,end});
    assert.equal(m.energyInterval(-35.0000001,-35),'[-35.0000001, -35] eV');
});
test('COHP and DOS resets explain the actual interval after changing energy references',()=>{
    const btn={},en=(_,english)=>english;
    assert.equal(m.setupEnergyReset(btn,-2,1,en).end,0);
    assert.deepEqual(btn,{textContent:'Up to EF',disabled:false,title:'Reset integration limits  [-2, 0] eV'});
    assert.match(m.setupEnergyReset(btn,0,1,en).hint,/below EF/);
    assert.deepEqual(btn,{textContent:'Full range',disabled:false,title:'Reset integration limits  [0, 1] eV'});
    assert.equal(m.setupEnergyReset(btn,1,-1,en).end,null);
    assert.equal(btn.disabled,true);
    assert.match(btn.title,/No common/);
    assert.equal(m.setupEnergyReset(btn,-2,-1,en).end,-1);
    assert.equal(btn.disabled,false);
});
test('Gaussian integral counts the tail below the plot, includes zero and is independent of plot limits',()=>{
    const grid=m.spectralGrid({emin:-1.02,emax:1.28,delta:.03,sigma:.1});
    near(grid.x[grid.zero],0);
    const c=grid.channel();
    for(const e of [-200,-1,0,1,300]){grid.line(e);grid.add(c,1);}
    grid.finish(c);near(c.integral[grid.zero],2.5);near(c.integral[0],1.4207402906,5e-8);
    assert.throws(()=>m.spectralGrid({delta:.05,sigma:.01}),/broadening/);
    const r=m.spectrumMoments([-1,1],[1,1],-1,1);
    near(r.center,0);near(r.width,Math.sqrt(1/3));
    assert.equal(m.spectrumMoments([-1,1],[-1,1],-.5,1).center,null);
});
test('changing the energy origin or density scale cannot change a uniform spectrum width',()=>{
    for(const [left,right] of [[0,1],[1e9,1e9+1],[35,35.0000001],[-30000,-29999.9999]]){
        const w=right-left;
        for(const density of [1e-210,1e-17,1,1e100,1e308]){
            const x=[left,left+w/4,right],r=m.spectrumMoments(x,x.map(()=>density),left,right);
            near(r.area/(w*density),1,1e-14);
            near(r.width/w,1/Math.sqrt(12),1e-14);
            near(r.center,left+w/2,Math.max(1,Math.abs(left))*Number.EPSILON*2);
        }
    }
});
test('linear triangles, clipped subintervals and gaps preserve the central moments',()=>{
    for(const base of [-1e9,0,1e9]){
        const x=[base,base+2,base+4,base+8];
        for(const scale of [1e-190,1,1e180]){
            const y=[0,scale,0,0];
            const rising=m.spectrumMoments(x,y,base,base+1);
            near(rising.center,base+2/3,1e-7);near(rising.width,1/Math.sqrt(18));
            const falling=m.spectrumMoments(x,y,base+3,base+4);
            near(falling.center,base+3+1/3,2e-7);near(falling.width,1/Math.sqrt(18));
            const full=m.spectrumMoments(x,y,base,base+8);
            near(full.center,base+2);near(full.width,Math.sqrt(2/3));
            const two=m.spectrumMoments([base,base+2,base+4,base+6,base+8],[scale,0,0,0,scale],base,base+8);
            near(two.center,base+4);near(two.width,Math.sqrt(34/3));
        }
    }
});
test('empty and appreciably signed spectra have no distribution center or width',()=>{
    for(const values of [[0,0],[-1,-2],[-1e-210,1e-210],[1e-17,-1e-18]]){
        const r=m.spectrumMoments([0,2],values,0,2);
        assert.equal(r.center,null);assert.equal(r.width,null);
    }
});
test('Dimer integrates to −2t with two spin-degenerate electrons, one bond and one orbital pair',()=>{
    const h=m.readHamiltonian(dimer);
    const {list,data}=m.computeCohp(frame,[h],{...p,orbitalResolved:true});
    const row=list.items[0];
    near(row.ico,-2);near(row.length,1.5);assert.equal(list.items.length,1);
    assert.equal(row.orbitals.length,1);
    const [raw]=m.cohpSeries(data,row.index,{quantity:'raw'});
    const [minus]=m.cohpSeries(data,row.orbitals[0].index);
    near(raw.y[450]+minus.y[450],0);assert.ok(raw.y[450]<0&&raw.y[550]>0);
    near(data.arrays[0].channels[0].integral.at(-1),0);
    assert.match(m.curveDat(data,[{index:0,label:'total'}]),/total_s1_COHP/);
    const narrow=m.computeCohp(frame,[h],{...p,emin:-.23,emax:.24});
    near(narrow.list.items[0].ico,-2);
    const single=m.computeCohp(frame,[h],{...p,spin:'single'});
    near(single.list.items[0].ico,-1);
    const split=m.computeCohp(frame,[h,h],{...p,spin:'split'});
    near(split.list.items[0].ico,-2);near(split.list.items[0].values[1],-1);
});
test('Complex hopping phases preserve gauge-invariant COHP and real eigenvalues',()=>{
    const a=hr([{r:[0,0,0],values:[0,[0,-1],[0,1],0]}]),h=m.readHamiltonian(a);
    const {list}=m.computeCohp(frame,[h],p);near(list.items[0].ico,-2);
    const broken=hr([{r:[0,0,0],values:[0,[0,-1],[0,-1],0]}]);
    assert.throws(()=>m.readHamiltonian(broken),/hrAdjoint/);
    assert.throws(()=>m.readHamiltonian(a+a),/trailing/);
    assert.throws(()=>m.readHamiltonian(a.replace('2 1 0 1','1 1 0 1')),/hrRow/);
    assert.throws(()=>m.readHamiltonian(a.split('\n').slice(0,-2).join('\n')),/truncated/);
});
test('Distinct intracell and cross-cell contacts partition occupied band energy without double counting',()=>{
    const h=m.readHamiltonian(periodic);
    const {list}=m.computeCohp(frame,[h],p);
    assert.equal(list.items.length,2);
    assert.deepEqual(list.items.map(r=>r.shift[0]),[0,-1]);
    let ref=0;
    for(let i=0;i<8;i++){
        const energy=Math.sqrt(1.25+Math.cos(i*Math.PI/4));
        const {values}=m.eigenHamiltonian(h,[i/8,0,0]);
        near(values[0],-energy);near(values[1],energy);ref-=energy/4;
    }
    near(list.items[0].ico+list.items[1].ico,ref,1e-8);
    const summaries=m.bondSummary(list.items).split('\n').filter(s=>s.startsWith('site')).map(r=>r.split('\t'));
    near(Number(summaries[0][5])+Number(summaries[1][5]),ref,1e-8);
    assert.equal(m.checkBondGeometry(frame,list.items).size,2);
    assert.throws(()=>m.computeCohp(frame,[h],{...p,fermi:''}),/fermi/);
    assert.throws(()=>m.computeCohp(frame,[h],{...p,mapping:'2'}),/wfSites/);
    assert.throws(()=>m.computeCohp(frame,[h],{...p,maxLength:1}),/noHopping/);
});
test('A periodic self-bond is retained for only one sign and degeneracies are divided once',()=>{
    const h=m.readHamiltonian(hr([{r:[-1,0,0],values:[-2],d:2},{r:[0,0,0],values:[0]},{r:[1,0,0],values:[-2],d:2}]));
    const {list}=m.computeCohp(frame,[h],{...p,maxLength:3,mapping:'1',mesh:'4 1 1'});
    assert.equal(list.items.length,1);assert.deepEqual(list.items[0].shift,[1,0,0]);near(list.items[0].ico,-1);
    assert.match(m.bondSummary(list.items),/site\tN1\t1\t/);
    assert.throws(()=>m.computeCohp(frame,[h,h],{...p,mapping:'1',maxLength:3}),/wfSpin/);
});
test('Center-specific lattice shifts are applied once, including pre-weighted Hamiltonians',()=>{
    const table=['## use_ws_distance=.true.','0 0 0 1 1','1','0 0 0','0 0 0 1 2','1','-1 0 0',
        '0 0 0 2 1','1','1 0 0','0 0 0 2 2','1','0 0 0'].join('\n');
    const h=m.readHamiltonian(dimer,table);
    const a=m.computeCohp(frame,[h],p);
    near(a.list.items[0].ico,-2);assert.equal(a.list.items[0].shift[0],-1);
    const b=m.readHamiltonian(dimer,table.replace('##','## write_ndegen_applied=.true.'));
    assert.equal(b.status,'applied');assert.equal(m.computeCohp(frame,[b],p).list.items[0].shift[0],0);
    const c=m.computeCohp(frame,[h],{...p,mapping:'1 2@1:0:0'});
    assert.equal(c.list.items[0].shift[0],0);near(c.list.items[0].ico,-2);
    assert.throws(()=>m.readHamiltonian(dimer,table.replace('0 0 0 1 2','0 0 0 1 1')),/wsPair/);
    assert.throws(()=>m.readHamiltonian(dimer.replace('Two-site','use_ws_distance=.true.')),/wsMissing/);
});
test('Center proposals require a manual choice for shared centers and use fractional image labels',async()=>{
    const xyz=wannier['sample_centres.xyz'];
    const check=m.centerAssignments(xyz,frame,2);
    assert.equal(check.mapping,'1 2');
    assert.equal(m.centerAssignments(xyz.replace('X 0 0 0','X 0.75 0 0'),frame,2).mapping,'? 2');
    assert.equal(m.centerAssignments(xyz.replace('X 0 0 0','X -3 0 0'),frame,2).mapping,'1@-1:0:0 2');
    assert.throws(()=>m.centerAssignments(xyz.replace('N 1.50','O 1.50'),frame,2),/siteOrder/);
    const f={...p,hr:'sample_hr.dat',centres:'sample_centres.xyz',poscar:'POSCAR'};
    const files=io({...wannier,POSCAR:atoms});
    const r=await m.nativeCohp({...f,mapping:'2 1'},files);
    assert.equal(r.meta.assignment.disagreements,2);
    await assert.rejects(()=>m.nativeCohp({...f,spin:'split',down:f.hr},files),/wfSpin/);
    assert.match(m.assignmentTable(check),/alternative/);
});
