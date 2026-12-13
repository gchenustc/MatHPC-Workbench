'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),files=require('./edge-fixture.cjs');
const electronic=import('../web/structure/vasp-electronic.mjs'),mass=import('../web/structure/band-mass.mjs');
async function read(format,source,config){
    const bytes=Buffer.from(source);
    return (await electronic).parseElectronicSource(format,{size:bytes.length,read:async(o,n)=>bytes.subarray(o,o+n),config});
}
async function fixture(){
    const {bandPath,observedGap}=await electronic;
    const bands=await read('band',files.EIGENVAL),structure=await read('structure',files.POSCAR);
    const path=bandPath(bands,await read('kpoints',files.KPOINTS),structure);
    return {bands,path,structure,incar:await read('incar',files.INCAR),edges:observedGap(bands,path)};
}
const close=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,JSON.stringify([a,b]));
test('Band-edge curvature separates two directions at Γ, retains sign and absolute carrier mass',async()=>{
    const {suggestedWindow,fitBandMass,samePathSites,massDat}=await mass;
    const f=await fixture();close(f.edges.gap,1.6);
    assert.deepEqual(samePathSites(f.bands,f.path,17).map(d=>d.k),[17,18]);
    assert.deepEqual(f.path.directions[0].unit,[-1,0,0]);
    assert.deepEqual(f.path.directions[1].unit,[0,1,0]);
    for(const [center,band,expected] of [[17,3,.34],[18,3,.69],[17,2,-.83],[18,2,-1.42]]){
        const r=fitBandMass({...f,...suggestedWindow(f.path,center),band,center,offset:.9});
        close(r.fit.mass,expected);close(r.fit.vertex,0);close(r.fit.rsq,1);
        assert.equal(r.carrier,expected>0?'electron':'hole');assert.ok(r.warnings.includes('oneSide'));
        const out=massDat(r);assert.match(out,/direction_cartesian=/);assert.match(out,/dk_A\^-1/);
        assert.equal(out.trim().split('\n').filter(v=>!v.startsWith('#')).length,8);
    }
});
test('Mass fits reject grids, MD, disconnected paths, repeated samples and unresolved curvature',async()=>{
    const {fitBandMass,fitParabola}=await mass,f=await fixture();
    const input={...f,center:17,first:13,last:17,band:3};
    for(const [change,reason] of [[{path:{kind:'grid'}},/distance/],[{last:18},/gap/],[{band:0},/band/],
        [{incar:{mode:0}},/md/],[{first:16},/count/],[{last:16},/window/],[{spin:2},/band/]])
        assert.throws(()=>fitBandMass({...input,...change}),reason);
    assert.throws(()=>fitParabola([0,.1,.1],[1,2,3]),/spacing/);
    assert.throws(()=>fitParabola([0,.1,.2],[1,2,3]),/flat/);
    const idx=16*f.bands.nb+2;
    f.bands.occupations[0][idx]=.52;
    f.bands.energies[0][idx+1]=f.bands.energies[0][idx]+.001;
    const r=fitBandMass(input);assert.equal(r.carrier,'curvature');
    assert.ok(r.warnings.includes('partial')&&r.warnings.includes('degenerate'));
    assert.ok(fitBandMass({...input,center:14}).warnings.includes('offCenter'));
});
test('Scaled least squares recovers unequal spacing and residuals without assuming zero slope',async()=>{
    const {fitParabola,kineticCoefficient}=await mass;
    const x=[-.006,-.004,-.001,0,.0007,.003,.0067],a=kineticCoefficient/.77;
    const p=fitParabola(x,x.map(k=>100.3+a*(k+.001)**2));close(p.mass,.77,1e-7);
    close(p.vertex,-.001);close(p.vertexEnergy,100.3);close(p.evaluate(.002),100.3+a*.003*.003);
    const z=fitParabola(x,x.map((k,i)=>100.3+a*k*k+(i===3?.002:0)));assert.ok(z.rms>.0001 && z.rsq<.95);
});
test('Unpaired PROCAR yields independent energies and occupations, rejects malformed records',async()=>{
    const f=await fixture(),raw=await read('procar-band',files.PROCAR);
    assert.deepEqual(raw.energies,f.bands.energies);assert.deepEqual(raw.occupations,f.bands.occupations);
    assert.equal(raw.source,'procar');
    for(const malformed of [files.PROCAR.replace('# occ. 2','# occ. bad'),files.PROCAR.replace(' 2 0 0.05',' 3 0 0.05'),
        files.PROCAR.slice(0,-300),files.PROCAR.replace('k-point 1','k-point 2')])await assert.rejects(read('procar-band',malformed));
    const {bandPath}=await electronic;
    assert.equal(bandPath(f.bands,{kind:'line',count:9e8,ends:[]},f.structure).kind,'unknown');
    assert.equal((await read('incar','LSORBIT=.TRUE.\nLSORBIT = F')).noncollinear,false);
});
test('Two independent orbital selections retain weights, avoid overlaps and color the exported SVG',async()=>{
    const {projectionSites,projectionsOverlap,projectionInk}=await import('../web/structure/orbital-map.mjs');
    const {electronicFigure,electronicDat}=await import('../web/structure/vasp-electronic-figure.mjs');
    const f=await fixture(),sites=f.structure.elements;
    assert.deepEqual(projectionSites('O,1-2',sites,2),[1,2]);
    for(const s of ['3','0-2','2-1','Fe','1.5'])assert.throws(()=>projectionSites(s,sites,2));
    assert.throws(()=>projectionSites('Si',null,2));
    const p=await read('procar',files.PROCAR,{bands:f.bands,ions:[1],orbital:'p'});
    const q=await read('procar',files.PROCAR,{bands:f.bands,ions:[2],orbital:'d'});
    assert.ok(!projectionsOverlap(p,q));assert.ok(projectionsOverlap(p,{ions:[],orbital:'px'}));
    assert.ok(!projectionsOverlap(p,{ions:[2],orbital:'tot'}));
    const style={projectStyle:'compare',projA:'#2965cb',projB:'#d46d19',line:1,spin:'all',title:'Orbital map'};
    const projection={...p,other:q};
    const ink=projectionInk(projection,style);
    assert.equal(ink.shade(1,0),style.projA);assert.equal(ink.shade(0,1),style.projB);
    const model={...f,projection,style,band:f.bands,dos:[],sources:{procar:'PROCAR'},energy:[-5,6],reference:{offset:0}};
    const svg=electronicFigure(model);assert.match(svg,/linearGradient/);assert.match(svg,/stop-color="#d46d19"/);
    const dat=electronicDat('band',model);assert.match(dat,/weight_B\tA_fraction/);
    const row=dat.split('\n').find(s=>s.startsWith('1\t')).split('\t').slice(-3).map(Number);
    close(row[0],.76,1e-6);close(row[1],.04,1e-6);close(row[2],.95,1e-6);
});
test('Energy links interpolate within DOS and do not invent crossings across disconnected bands',async()=>{
    const {bandIntersections,dosAtEnergy}=await import('../web/structure/vasp-electronic-interaction.mjs');
    const model={dos:[{energy:[-1,0,1],values:[1,4,6],sign:-1,divisor:2,reference:{offset:.25}}],
        reference:{offset:1},style:{spin:'all'},band:{spin:1,nk:4,nb:1,energies:[[0,.5,1.5,2]]},
        path:{positions:[0,1,1,2],gaps:[true,false,true,false],kind:'line'}};
    const d=dosAtEnergy(model,.25)[0];assert.ok(d.interpolated);close(d.plotted,-2.5);close(d.value,2.5);
    assert.equal(dosAtEnergy(model,2).length,0);
    assert.equal(bandIntersections(model,0).results.length,0);
    close(bandIntersections(model,-.75).results[0].x,.5);
    assert.equal(bandIntersections({...model,path:{...model.path,kind:'grid'}},-.75).results.length,0);
    assert.equal(bandIntersections(model,.5).results.length,1);
});
