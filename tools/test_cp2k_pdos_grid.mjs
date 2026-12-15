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
