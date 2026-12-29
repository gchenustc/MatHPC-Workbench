import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kPdosCurves,parseCp2kPdos} from '../web/structure/cp2k-pdos.mjs';

// Hand-constructed PDOS. Its only eigenstate lies almost exactly between two
// old 25 meV grid points. Check against the normalized Gaussian, not the SVG.
const sample=['# Projected DOS for atomic kind Si at iteration step i = 0, E(Fermi) = -0.20 a.u.',
    '# MO Eigenvalue [a.u.] Occupation s p','1 -0.19954 0.0 1.0 0.0',''].join('\n');
const [block]=parseCp2kPdos(sample,'Si-1.pdos');
const traces=[{block,indices:[0]}];
const center=.00046*27.211386245988,ef=-.20*27.211386245988;

test('the spin label comes from the PDOS basename, not an ancestor folder',()=>{
    assert.equal(parseCp2kPdos(sample,'/private/run-ALPHA-dir/Si-BETA-1.pdos')[0].spin,'BETA');
    assert.equal(parseCp2kPdos(sample,'D:\\run-BETA-dir\\Si.pdos')[0].spin,undefined);
    assert.equal(parseCp2kPdos(sample,'ALPHA-k1.pdos')[0].spin,'ALPHA');
    assert.throws(()=>parseCp2kPdos(sample.replace('i = 0','i = 9007199254740992')));
    assert.throws(()=>parseCp2kPdos(sample.replace('-0.20','1e308')));
});

test('PDOS figures use the plotted grid, individual EF values and file-only projection evidence',async()=>{
    const {cp2kPdosFigure}=await import('../web/structure/cp2k-pdos.mjs');
    const {plotArchive,readPlotArchive}=await import('../web/structure/plot-package.mjs');
    const {exportProvenanceJSON}=await import('../web/structure/wb11-export-provenance.mjs');
    const names=['D:\\private\\a-ALPHA-1.pdos','/private/b-BETA-2.pdos'];
    const traces=names.map((source,i)=>{
        const raw=i?sample.replace('-0.20','0.10').replace('-0.19954','0.10046'):sample;
        const [block]=parseCp2kPdos(raw,source);
        return {source,block,spin:block.spin,key:i?'0':'all',indices:i?[0]:[0,1],label:source};
    });
    for(const reference of ['fermi','absolute']){
        const settings={sigma:.025,min:-6,max:4,reference};
        const rows=cp2kPdosCurves(traces,settings);
        const model=cp2kPdosFigure(traces,rows,settings);
        assert.equal(model.curves.length,2);
        const blob=await plotArchive(model,{});
        const bytes=new Uint8Array(await blob.arrayBuffer());
        assert.doesNotMatch(Buffer.from(bytes).toString('utf8'),/private/);
        const {model:copy}=await readPlotArchive(bytes);
        for(const [i,c] of copy.curves.entries()){
            const shifted=reference==='fermi',fermi=i?-.5*ef:ef;
            assert.deepEqual([c.xUnit,c.unit],['eV','states/eV']);
            assert.deepEqual(Array.from(c.x),rows.map(r=>r.ev));
            assert.deepEqual(Array.from(c.y),rows.map(r=>r['dos'+i]));
            const r=c.energyReference;
            assert.equal(r.file,i?'b-BETA-2.pdos':'a-ALPHA-1.pdos');
            assert.equal(r.mode,shifted?'absolute':'unshifted');
            assert.equal(r.shift,shifted?fermi:0);
            assert.equal(r.headerEF,shifted?undefined:fermi);
            assert.deepEqual(r.pdos,{sigma:.025,iteration:0,headerLine:1,spin:i?'BETA':'ALPHA',
                fileSpin:i?'BETA':'ALPHA',projection:i?'column:1':'all'});
            const peak=c.x[c.y.indexOf(Math.max(...c.y))];
            assert.ok(Math.abs(peak-center-(shifted?0:fermi))<.004);
        }
        const references=copy.curves.map(c=>c.energyReference);
        const record=exportProvenanceJSON({filters:{visibleSeries:2,energyReferences:references}});
        assert.doesNotMatch(record,/private|\.pdos|ALPHA-1|BETA-2/);
        assert.deepEqual(JSON.parse(record).filters.energyReferences,references.map(({file,...rest})=>rest));
    }
});

test('projection metadata rejects impossible flags and never copies unknown paths into a figure archive',async()=>{
    const {plotArchive}=await import('../web/structure/plot-package.mjs');
    const pdos={iteration:1,headerLine:2,sigma:.1,projection:'shell:p',spin:'NONE',fileSpin:'ALPHA'};
    const ref={axis:'x',file:'A.pdos',mode:'unshifted',shift:0,headerEF:-2,pdos};
    const save=energyReference=>plotArchive({curves:[{x:[-1,1],y:[1,2],xUnit:'eV',unit:'states/eV',energyReference}]},{});
    const blob=await save({...ref,pdos:{...pdos,unknown:'private/directory'}});
    assert.doesNotMatch(Buffer.from(await blob.arrayBuffer()).toString('utf8'),/private/);
    for(const bad of [{axis:'y'},{mode:'relative'},{headerEF:undefined},{shift:1},{pdos:null},
        ...[{sigma:0},{sigma:Infinity},{spin:'bad'},{fileSpin:'NONE'},{iteration:-1},{headerLine:1.5},
            {projection:'column:0'},{projection:'shell:private'}].map(patch=>({pdos:{...pdos,...patch}}))])
        await assert.rejects(save({...ref,...bad}),/packageInvalid/);
});

test('CP2K automatic grids resolve a narrow off-grid state in standalone and aligned PDOS',()=>{
    const sigma=.001,peak=1/(sigma*Math.sqrt(2*Math.PI));
    for(const shift of [0,ef]){
        const rows=cp2kPdosCurves(traces,{sigma,min:shift-.25,max:shift+.25,reference:shift?'absolute':'fermi'});
        assert.ok(rows.length<=4001);
        const height=Math.max(...rows.map(row=>row.dos0));
        assert.ok(height/peak>.992 && height<=peak,'unresolved peak: '+height);
        let area=0;
        for(let i=1;i<rows.length;i++){
            const step=rows[i].ev-rows[i-1].ev;
            assert.ok(step>0 && step<=sigma/4+1e-12);
            area+=step*(rows[i].dos0+rows[i-1].dos0)/2;
        }
        assert.ok(Math.abs(area-1)<1e-7,'weight: '+area);
        const best=rows.find(row=>row.dos0===height);
        assert.ok(Math.abs(best.ev-shift-center)<=sigma/8+1e-12);
    }
});

test('CP2K automatic grid covers both ends, respects the point cap and fails visibly if unresolved',()=>{
    const narrow=cp2kPdosCurves(traces,{min:.0124,max:.01261,sigma:.001});
    assert.equal(narrow[0].ev,.0124);
    assert.equal(narrow.at(-1).ev,.01261);
    assert.equal(cp2kPdosCurves(traces,{min:-.5,max:.5,sigma:.001}).length,4001);
    assert.throws(()=>cp2kPdosCurves(traces,{min:-10,max:10,sigma:.001}),/4001.*σ/);
    assert.throws(()=>cp2kPdosCurves(traces,{min:-.25,max:.25,sigma:.001,step:.025}),/步长/);
});

test('CP2K ordinary settings retain the previous grid and pointwise Gaussian values',()=>{
    const rows=cp2kPdosCurves(traces,{min:-10,max:10});
    assert.equal(rows.length,801);
    assert.equal(rows[400].ev,0);
    const value=Math.exp(-.5*(center/.15)**2)/(.15*Math.sqrt(2*Math.PI));
    assert.ok(Math.abs(rows[400].dos0-value)<1e-12);
    assert.ok(cp2kPdosCurves(traces,{min:7,max:8,sigma:.001}).every(p=>p.dos0===0));
});
