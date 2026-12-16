import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCharges,handExample,chargeData,headers,CHARGE_LIMIT} from '../web/structure/charge-comparison.mjs';
import {parseXrdExperiment,simulatePowderXrd,xrdData} from '../web/structure/powder-xrd.mjs';
import {compareXrd,measuredSnapshot,calculatedSnapshot,xrdStackData} from '../web/structure/powder-xrd-comparison.mjs';
import {buildNewStructure} from '../web/structure/new-structure.mjs';

test('Synthetic charges: join reordered geometry and two methods by explicit IDs, not row order',()=>{
    const report=compareCharges(handExample);
    assert.deepEqual(report.sites.map(s=>[s.id,s.bader.q,s.mulliken.q]),[['3',.6,.4],['1',-.5,-.3],['2',-.1,-.1]]);
    assert.deepEqual(report.summaries.find(r=>r.group==='surface'),{
        sample:'Demo',count:1,group:'surface',n:2,b:-.6,bMean:-.3,m:-.4,mMean:-.2,h:null,d:2.5});
    assert.deepEqual(report.summaries.map(r=>[r.group,r.n]),[['adsorbate',1],['terminal',1],['surface',2]]);
    const dat=chargeData(report);
    assert.match(dat,/not a transfer count/i);
    assert.match(dat,/^Demo\t1\t1\tO\tterminal\|surface\t\t2\tO\t6\t-0.5\tO\t6\t-0.3\taligned$/m);
    assert.deepEqual(compareCharges(Object.fromEntries(Object.entries(handExample).map(([k,v])=>[k,v.replaceAll(',','\t')]))).summaries,report.summaries);
});

test('Synthetic charges: same case and IDs at two occupancies never share a denominator',()=>{
    const mixed=Object.fromEntries(Object.entries(handExample).map(([key,v])=>[key,v+'\n'+
        v.split('\n').slice(1).join('\n').replaceAll('Demo,1,','Demo,2,')+'\nDemo,2,4,Zn,'+
        (key==='geometry' ? 'adsorbate,1.8,2.1' : '12,0.2')]));
    const report=compareCharges(mixed);
    assert.equal(report.cases.length,2);
    assert.deepEqual(report.summaries.filter(r=>r.group==='adsorbate').map(r=>[r.count,r.n,r.b,r.bMean]),[[1,1,.6,.6],[2,2,.8,.4]]);
    const bad=compareCharges({...mixed,geometry:mixed.geometry.replace('4,Zn,adsorbate','4,Zn,other')});
    assert.equal(bad.summaries.length,3);
    assert.match(chargeData(bad),/excluded Demo occupied=2: occupancy_mismatch/);
});

test('Synthetic charges: mismatched IDs, neutral references, occupancy and elements are flagged and never totaled',()=>{
    for (const [key,pattern,replacement,reason] of [
        ['geometry','1,1,O','1,01,O','missing_geometry'],
        ['bader','1,O,6','1,O,8','neutral_mismatch'],
        ['mulliken','3,Zn','3,Cu','element_mismatch'],
        ['mulliken','Demo,1,3','Demo,8,3','missing_mulliken']
    ]) {
        const report=compareCharges({...handExample,[key]:handExample[key].replace(pattern,replacement)});
        assert.equal(report.summaries.length,0);
        assert.match(chargeData(report),new RegExp(reason));
    }
});

test('Synthetic charges: reject unsigned populations, spin columns, duplicates and malformed inputs',()=>{
    const change=(key,fn)=>compareCharges({...handExample,[key]:fn(handExample[key])});
    for (const [key,wrong] of [['bader','basin_e'],['mulliken','spin'],['mulliken','bader_net_e']])
        assert.throws(()=>change(key,v=>v.replace(key+'_net_e',wrong)),/header/);
    for (const [key,pattern,replacement] of [
        ['geometry','1.6,2','1.6,-1'],['geometry','terminal|surface','terminal|terminal'],
        ['bader','-0.5','NaN'],['bader','-0.5',''],['bader','6,-0.5','9,-0.5'],['bader','3,Zn','3,XX'],
        ['bader','Demo,1,2','Demo,1,1'],['mulliken','Demo','=unsafe']
    ]) assert.throws(()=>change(key,v=>v.replace(pattern,replacement)));
    assert.throws(()=>change('geometry',()=>headers.geometry+'\n'+'x'.repeat(CHARGE_LIMIT)),/2 MiB/);
});

const measurement=(id,text)=>({id,...measuredSnapshot(parseXrdExperiment(text))});
test('Hand traces: original peak difference is independent of shifts, normalization and unequal grids',()=>{
    const first=measurement('A','40 -10\n42 80\n44 20');
    const second={...measurement('B','44 0\n42.25 120\n40 2'),dx:-.25,dy:5};
    const state=structuredClone([first,second]);
    for (const normalize of [true,false]) {
        const model=compareXrd([first,second],{baseline:'A',normalize});
        assert.equal(model.series[0].y[0],normalize ? -12.5 : -10);
        assert.equal(model.series[1].x[1],42);
        assert.equal(model.series[1].y[1],normalize ? 105 : 125);
        assert.equal(model.series[1].peak.delta,.25);
        assert.match(xrdStackData(model),/B\tmeasured\t42\.25\t120\t42\t(105|125)/);
        assert.equal(compareXrd([first,second],{baseline:'B'}).series[0].peak.delta,-.25);
    }
    assert.deepEqual([first,second],state);
});

test('Hand traces: no peak inference at edges, ties, incompatible wavelengths, or invalid ranges',()=>{
    const a=measurement('A','40 1\n41 2\n42 3\n43 1'),b=measurement('B','40 1\n41 2\n42 2\n43 1');
    const pair=(settings={})=>compareXrd([a,b],{baseline:'A',...settings});
    assert.equal(pair().series[1].peak.reason,'tied_maximum');
    assert.equal(pair({max:42}).series[0].peak.reason,'window_edge');
    assert.equal(pair({min:44}).series[0].peak.reason,'no_positive_maximum');
    assert.equal(pair({baseline:'B'}).series[0].peak.reason,'reference_unavailable');
    assert.throws(()=>pair({baseline:'missing'}),/reference/);
    assert.throws(()=>pair({min:40,max:40}),/window/);
    assert.throws(()=>compareXrd([{...a,dx:NaN}],{baseline:'A'}),/offset/);
    assert.throws(()=>compareXrd(Array(7).fill(a),{baseline:'A'}),/traces/);
    assert.throws(()=>compareXrd([{...a,points:Array(100001).fill([0,0])}],{baseline:'A'}),/traces/);
    const extreme=measurement('E','40 -1e30\n41 1e-320\n42 1e-320');
    assert.throws(()=>compareXrd([extreme],{baseline:'E'}),/overflow/);
});

test('NIST 640g calculated Si 111: two independent simulated snapshots, unchanged source profile and legacy TSV',()=>{
    // Public lattice parameter and non-certified calculated line in docs/ui-round6-reference.md.
    // Check Bragg position on each sample grid, not instrument data, intensity or phase.
    const a=5.431109,wavelength=1.5405929;
    const frame=buildNewStructure({group:227,hall:526,lengths:[a,a,a],angles:[90,90,90],
        sites:[{element:'Si',position:['1/8','1/8','1/8']}]}).frame;
    const calculate=wavelength=>simulatePowderXrd(frame,{wavelength,min:25,max:35,step:.002,fwhm:.1});
    const calc=calculate(wavelength),other=calculate(1.5),old=xrdData(calc,'profile');
    const pin=(id,result)=>({id,...calculatedSnapshot(result,{frames:'7',source:'private-model.vasp',draft:true})});
    // Starting at 20° yields 28.439999999999998 and 28.444000000000003
    // for the two neighbors of the sampled peak. Both are inside the window.
    const fine=pin('F',simulatePowderXrd(frame,{wavelength,min:20,max:30,step:.002,fwhm:.1}));
    const peak=(trace,min,max)=>compareXrd([trace],{baseline:trace.id,min,max}).series[0].peak;
    assert.equal(peak(fine,28.44,28.444).raw,28.442);
    assert.equal(peak(fine,28.44,28.444-1e-10).reason,'window_edge');
    assert.equal(peak({...fine,kind:'measured'},28.44,28.444).reason,'window_edge');
    const one=pin('T1',calc),two={...pin('T2',other),dx:.45,dy:10};
    const report=compareXrd([one,two],{baseline:'T1'});
    const angle=wave=>360/Math.PI*Math.asin(wave*Math.sqrt(3)/(2*a));
    assert.ok(Math.abs(angle(wavelength)-28.441)<.0005);
    for (const t of report.series) assert.ok(Math.abs(t.peak.raw-angle(t.wavelength))<=.001);
    assert.equal(report.series[1].peak.reason,'different_wavelength');
    assert.equal(report.series[1].peak.delta,undefined);
    assert.equal(old,xrdData(calc,'profile'));
    assert.notEqual(one.points[10],calc.profile[10]);
    assert.match(xrdStackData(report),/frame=7 draft/);
    assert.doesNotMatch(xrdStackData(report),/private-model/);
});
