import test from 'node:test';
import assert from 'node:assert/strict';
import {newStructureTemplate,buildNewStructure} from '../web/structure/new-structure.mjs';
import {parseXrdExperiment as parse,simulatePowderXrd as simulate,xrdOverlay,xrdData,XRD_FILE_LIMIT} from '../web/structure/powder-xrd.mjs';

const crystal=key=>buildNewStructure(newStructureTemplate(key)).frame;
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const find=(peaks,indices)=>peaks.find(p=>p.hkls.some(h=>h.join()===indices.join()));
const bragg=(d,lambda=1.5406)=>360/Math.PI*Math.asin(lambda/(2*d));
const structure=(a,b,c,beta,cu,o)=>buildNewStructure({lengths:[a,b,c],angles:[90,beta,90],group:1,
    sites:[...cu.map(position=>({element:'Cu',position})),...o.map(position=>({element:'O',position}))]}).frame;
// Ideal cuprite conventional basis. AFLOW prototype A2B_cP6_224_b_a-001.
const cuprite=()=>structure(4.2696,4.2696,4.2696,90,
    [[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]],[[.25,.25,.25],[.75,.75,.75]]);
// Tenorite C2/c, unique b: Cu(4c), O(4e), y=0.4184.
// https://xray.physics.ox.ac.uk/Theses/Peter_Babkevich_Thesis_final.pdf#page=160
const tenorite=()=>structure(4.6837,3.4226,5.1288,99.54,
    [[.25,.25,0],[.75,.75,0],[.75,.25,.5],[.25,.75,.5]],
    [[0,.4184,.25],[0,.5816,.75],[.5,.9184,.25],[.5,.0816,.75]]);

test('Cu FCC: exact allowed families, intensity-weighted multiplicities and no 100/110',()=>{
    const f=crystal('fcc'), before=structuredClone(f), {peaks,profile,fallback}=simulate(f);
    assert.deepEqual(f,before);assert.deepEqual(fallback,[]);
    assert.deepEqual(peaks.map(p=>p.hkl),[[1,1,1],[2,0,0],[2,2,0],[3,1,1]]);
    assert.deepEqual(peaks.map(p=>p.multiplicity),[8,6,12,24]);
    assert.equal(find(peaks,[1,0,0]),undefined);assert.equal(find(peaks,[1,1,0]),undefined);
    for (const p of peaks) {
        assert.equal(new Set(p.hkls.map(h=>h.join())).size,p.multiplicity);
        for (const h of p.hkls) assert.ok(h.every(n=>(n-h[0])%2===0));
        near(p.d,3.615/Math.hypot(...p.hkl));
        near(p.twoTheta,bragg(p.d));
    }
    near(peaks[0].twoTheta,43.3169,.001);near(peaks[1].twoTheta,50.4493,.001);
    near(peaks[2].twoTheta,74.1261,.001);
    near(peaks[0].intensity,100);near(peaks[1].intensity,46.8,.05);
    assert.equal(profile.length,4001);near(Math.max(...profile.map(row=>row[1])),100);
});

test('Fe BCC: h+k+l odd is extinct; changing wavelength follows Bragg law',()=>{
    const f=crystal('bcc'), {peaks}=simulate(f), alternate=simulate(f,{wavelength:1.789,min:20,max:120});
    assert.deepEqual(peaks.map(p=>p.hkl),[[1,1,0],[2,0,0],[2,1,1]]);
    for (const p of peaks) for (const [h,k,l] of p.hkls) assert.ok((h+k+l)%2===0);
    near(peaks[0].twoTheta,44.68,.01);
    near(alternate.peaks[0].d,peaks[0].d);near(alternate.peaks[0].twoTheta,bragg(peaks[0].d,1.789));
    const blank=simulate(f,{min:5,max:20});
    assert.equal(blank.peaks.length,0);assert.ok(blank.profile.every(([,y])=>y===0));
});

test('Cu2O cuprite: weak oxygen-only 110, strongest 111, and distinct 200',()=>{
    const frame=cuprite(),{peaks}=simulate(frame);
    near(find(peaks,[1,1,0]).twoTheta,29.564,.002);
    near(find(peaks,[1,1,1]).twoTheta,36.419,.002);
    near(find(peaks,[2,0,0]).twoTheta,42.302,.002);
    near(find(peaks,[1,1,1]).intensity,100);
    const copperOnly=simulate({...frame,atoms:frame.atoms.filter(a=>a.element==='Cu')});
    assert.equal(find(copperOnly.peaks,[1,1,0]),undefined);
    assert.ok(find(peaks,[1,1,0]).intensity<5);
});

test('CuO monoclinic reciprocal metric: 002, -111, 111 and 200 remain separate even under broadening',()=>{
    const frame=tenorite(),{peaks}=simulate(frame,{fwhm:1});
    for (const [indices,angle] of [[[0,0,2],35.468],[[-1,1,1],35.559],[[1,1,1],38.754],[[2,0,0],38.968]])
        near(find(peaks,indices).twoTheta,angle,.002);
    for (const p of peaks) for (const [h,k,l] of p.hkls) {
        const a=4.6837,b=3.4226,c=5.1288,beta=99.54*Math.PI/180;
        const q=((h/a)**2+(l/c)**2-2*h*l*Math.cos(beta)/(a*c))/Math.sin(beta)**2+(k/b)**2;
        near(1/p.d**2,q);
        assert.ok((h+k)%2===0);
    }
    const shifted=structuredClone(frame);
    shifted.origin=[2,-4,7];
    for (const a of shifted.atoms) a.position=a.position.map((n,i)=>n+shifted.origin[i]+.7);
    const other=simulate(shifted).peaks;
    assert.equal(other.length,peaks.length);
    peaks.forEach((p,i)=>near(p.intensity,other[i].intensity));
});

test('Gaussian FWHM and peak normalization; coincident reflections accounted only once',()=>{
    const frame=crystal('fcc');
    const center=bragg(3.615/Math.sqrt(3));
    const result=simulate(frame,{min:center-1,max:center+1,step:.01,fwhm:.2});
    assert.equal(result.peaks.length,1);
    near(result.profile[100][1],100);
    near(result.profile[90][1],50);near(result.profile[110][1],50);
    const data=xrdData(result);
    assert.match(data,/2theta_deg\td_A\th\tk\tl\tmultiplicity\tI_rel/);
    assert.match(data,/\(1 1 1\)/);assert.match(data,/\(-1 -1 -1\)/);
});

test('local experiment: optional headers, descending data, no interpolation or offset, raw TSV preserved',()=>{
    const source='\uFEFF# trace\n2theta,intensity\n50.45,40\n43.32,1.0e2\n42.00,-3\n8,3000\n';
    const points=parse(source);
    assert.deepEqual(points,[[8,3000],[42,-3],[43.32,100],[50.45,40]]);
    const cal=simulate(crystal('fcc'));
    assert.deepEqual(xrdOverlay(points,cal),[[42,-3],[43.32,100],[50.45,40]]);
    assert.throws(()=>xrdOverlay(points,{min:0,max:9}));
    assert.throws(()=>xrdOverlay([[10,-1],[20,1e-308]],cal));
    const output=xrdData(cal,'profile',points);
    assert.match(output,/exp_2theta_deg\texp_I_raw/);assert.match(output,/\t8\t3000\n/);
    assert.deepEqual(parse('2θ\tI\n1\t2\n3\t4\n'),[[1,2],[3,4]]);
    assert.deepEqual(parse('20 1\n 21.5 3 '),[[20,1],[21.5,3]]);
});

test('experimental header: degrees only, never relabel radians or reciprocal lengths in TSV',()=>{
    // Hand fixture: 20 and 40 mrad are about 1.146 and 2.292 degrees, both outside 10–90.
    const rows='\n20,100\n40,50';
    for (const label of ['2theta [mrad],counts','2θ (rad),I','angle [radians];intensity',
        'x [1/Å]\tcounts','2theta [rad] intensity','2theta [deg] [rad],counts']) {
        assert.throws(()=>parse(label+rows,{tr:(_,en)=>en}),/degrees/);
        assert.throws(()=>parse(label+rows),/角度/);
    }
    for (const label of ['2theta [deg],counts','2θ (°),I','angle [degrees];intensity',
        'x [度]\tcounts','2theta [deg] intensity','2-theta (degree),I (counts)','2Theta°,counts']) {
        assert.deepEqual(parse(label+rows),[[20,100],[40,50]]);
    }
    assert.throws(()=>parse('2theta [deg],counts,sigma'+rows));
    for (const heading of ['# 2theta [mrad], counts','! 2θ (rad) intensity','% angle radians\tI'])
        assert.throws(()=>parse(heading+rows),/角度/);
    const comments='# angle calibrated, counts\n# 2theta [deg], counts\n';
    assert.deepEqual(parse(comments+'2theta,intensity'+rows),[[20,100],[40,50]]);
});

test('commented XRD coordinates: do not infer degrees from the signal column or tab spacing',()=>{
    // Synthetic only: 20/40 mrad are approximately 1.15/2.29 degrees, not 20/40 degrees.
    const rows='\n20\t100\n40\t50';
    for (const label of ['# 2theta [mrad], counts/s','! 2θ (rad)\t\tcounts','% 2theta [mrad], I_obs',
        '# 2theta [mrad], signal (a.u.)','# 2theta [mrad]\tI (counts/s)',
        '# 2theta (mrad) I_obs','# theta [deg],intensity','# theta deg,counts','# θ (°) I','# q [1/Å],counts','# d [A],intensity']) {
        assert.throws(()=>parse(label+rows,{tr:(_,en)=>en}),/2θ.*degrees/,label);
        assert.throws(()=>parse(label+rows),/2θ.*度/,label);
    }
    for (const label of ['# 2theta [deg], counts/s','# 2θ (°)\t\tI_obs','# angle calibrated, counts',
        '# 2theta [mrad] converted','# 2theta [mrad] converted to degrees','# q range: 1 to 5','# d spacing from a fit']) {
        assert.deepEqual(parse(label+rows),[[20,100],[40,50]],label);
    }
});

test('angle columns: an omitted unit does not turn an explicit theta, q or d axis into 2theta',()=>{
    // Hand fixture: theta=20/40 degrees means 2theta=40/80, not 20/40.
    const rows='\n20,100\n40,50';
    for (const heading of ['# theta,intensity','! θ;I','% theta\tcounts','# theta I','# q,counts',
        '# d-spacing,counts','# d I','# d_A,I','# q_A^-1,I','# 2theta_rad,intensity',
        '# 2theta (rad), counts per second','# 2theta (rad)\t\tmeasured counts','# 2theta (rad), normalized intensity (a.u.)']) {
        assert.throws(()=>parse(heading+rows,{tr:(_,en)=>en}),/2θ.*degrees/,heading);
        assert.throws(()=>parse(heading+rows),/2θ.*度/,heading);
    }
    for (const heading of ['# 2theta,I','# 2theta_deg,I','# d spacing from a fit','# theta calibrated, counts',
        '# q range: 1 to 5','# 2theta [mrad], converted to degrees','# x_axis,y_axis','# angle_calibrated, counts']) {
        assert.deepEqual(parse(heading+rows),[[20,100],[40,50]],heading);
    }
});

test('commented XRD coordinates: slash units, raw intensity labels and conflicting unit declarations',()=>{
    // Hand fixture: 0.5 rad is ~28.65 degrees, not 0.5 degrees.
    const rows='\n0.5 10\n0.6 30';
    for (const header of ['# 2theta [rad], I / a.u.','! theta / deg, counts','% 2theta/rad, count rate',
        '# 2theta [mrad] I_raw','# 2theta [rad] I/I0','# q / A^-1, intensity / counts',
        '# 2theta [deg] [rad], counts'])
        assert.throws(()=>parse(header+rows,{tr:(_,en)=>en}),/2θ.*degrees/,header);
    for (const header of ['# 2theta / deg, count rate','2theta / deg, intensity / counts',
        '# 2theta [rad], converted to degrees','# theta / deg converted, counts'])
        assert.deepEqual(parse(header+rows),[[.5,10],[.6,30]],header);
});

test('malformed, nonmonotone or oversized experimental traces cannot be silently truncated',()=>{
    for (const input of ['', '1 2','1 2\n1 3','1 2\n2 3\n1 4','-1 2\n2 3','0 1\n182 3',
        '1 2\n2 NaN','1,2,3\n2,3,4','1,2\n2,','1 2\n2 1E400','1 0\n2 -1',
        '1 2\nnot numeric\n3 4','x'.repeat(XRD_FILE_LIMIT+1)])
        assert.throws(()=>parse(input));
    assert.throws(()=>parse(Array.from({length:50001},(_,i)=>i/1000+' 1').join('\n')));
});

test('rejects missing PBC, unknown elements, invalid occupancy, duplicates and excessive work; lists fallback species',()=>{
    const f=crystal('fcc');
    for (const patch of [{pbc:[true,true,false]},{pbcKnown:[true,true]},{units:'bohr'},{atoms:[]},
        {atoms:[{...f.atoms[0],element:'X'}]},{atoms:[{...f.atoms[0],occupancy:-1}]},
        {atoms:[...f.atoms,{...f.atoms[0],position:f.cell[0]}]},
        {cell:[[100,0,0],[0,100,0],[0,0,100]]}])
        assert.throws(()=>simulate({...f,...patch}));
    for (const opts of [{wavelength:0},{wavelength:NaN},{min:91},{max:180},{fwhm:.01},{step:.001},{step:.1}])
        assert.throws(()=>simulate(f,opts));
    const partial=simulate({...f,atoms:[{...f.atoms[0],element:'Mo',occupancy:.5}]});
    assert.equal(partial.partial,true);assert.deepEqual(partial.fallback,['Mo']);
    assert.match(xrdData(partial),/Z fallback: Mo/);
});
