import assert from 'node:assert/strict';
import test from 'node:test';
import {parseStructure} from '../web/structure/index.mjs';
import {captureMeasurement,measurementTable} from '../web/structure/pinned-measurements.mjs';

// Reconstruct ideal Si; no experimental coordinates, user data or network required.
// NIST SRM 640f: a = 0.5431144 nm at 22.5 °C (central value only).
// https://www.nist.gov/publications/certification-srm-640f-line-position-and-line-shape-standard-powder-diffraction
// AFLOW A_cF8_227_a-001 lists Si, fcc vectors and the two diamond sites.
// https://aflow.org/p/A_cF8_227_a-001/
// Translate the origin to one site; add (1,1,1)/4 to each conventional fcc site.
// The geometric answers below are analytical, not certified bond measurements.
const lattice=0.5431144*10;
const silicon=()=>parseStructure(`Ideal Si, conventional diamond cell
${lattice}
1 0 0
0 1 0
0 0 1
Si
8
Direct
0 0 0
0.25 0.25 0.25
0.5 0.5 0
0.25 0.75 0.75
0.75 0.25 0.75
0.5 0 0.5
0 0.5 0.5
0.75 0.75 0.25
`,'poscar').getFrame(0);

// Synthetic skew cell. First displacement (.45,.40,0) in fractional coordinates:
// component rounding keeps it unchanged, but subtracting a gives (-2.3,2.4,0).
// The second step crosses c. The last step is perpendicular to the first two.
const skew=()=>parseStructure(`Skew analytical chain
1
10 0 0
8 6 0
0 0 12
C
4
Cartesian
0 0 11
7.7 2.4 11
7.7 2.4 1
5.3 0.1 1
`,'poscar').getFrame(0);

const zero=[0,0,0];
function close(actual,expected) {
    assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-9,actual+' != '+expected);
}
function check(frame,indices,mic,expected,shifts=[]) {
    const marks=indices.map((index,i)=>({index,shift:[...(shifts[i]??zero)]}));
    const before=structuredClone({frame,marks});
    const pin=captureMeasurement({frame,marks,mic});
    assert.deepEqual({frame,marks},before);
    assert.ok(pin);
    assert.equal(pin.method,mic?'MIC':'direct');
    assert.equal(pin.unit,indices.length===2?'Å':'°');
    close(pin.value,expected);
    assert.deepEqual(pin.sites.map(s=>s.index),indices);
    assert.deepEqual(pin.sites.map(s=>s.shift),marks.map(m=>m.shift));
    return pin;
}

test('ideal Si: nearest-neighbour distance and tetrahedral angle from conventional POSCAR',()=>{
    const frame=silicon();
    const d=lattice*Math.sqrt(3)/4, theta=Math.acos(-1/3)*180/Math.PI;
    assert.equal(frame.atoms.length,8);
    for(const mic of [false,true]){
        check(frame,[0,1],mic,d);
        check(frame,[0,1,2],mic,theta);
    }
    check(frame,[0,3],false,lattice*Math.sqrt(19)/4);
    check(frame,[0,3],true,d);
    check(frame,[1,0,3],true,theta);
});

test('ideal Si: opposite signed torsions by MIC and explicit image agree',()=>{
    // For B->C along (1,1,-1), project B->A onto the normal plane. Its unit ray
    // is (-1,-1,-2)/sqrt(6); the right-handed transverse ray is (-1,1,0)/sqrt(2).
    // The last bond projects onto these as (2/sqrt(6), ±2/sqrt(2)) in units a/4.
    const frame=silicon();
    for(const [last,degrees] of [[3,60],[4,-60]]){
        const chain=[0,1,2,last], images=[zero,zero,zero,[0,0,-1]];
        const nearest=check(frame,chain,true,degrees);
        const explicit=check(frame,chain,false,degrees,images);
        nearest.points.forEach((p,i)=>p.forEach((v,j)=>close(v,explicit.points[i][j])));
    }
});

test('skew cell: non-componentwise MIC and angle anchored at the second atom',()=>{
    const frame=skew();
    check(frame,[0,1],false,Math.sqrt(65.05));
    check(frame,[0,1],true,Math.sqrt(11.05));
    const angle=check(frame,[0,1,2],true,90);
    const expected=[[10,0,11],[7.7,2.4,11],[7.7,2.4,13]];
    angle.points.forEach((p,i)=>p.forEach((v,j)=>close(v,expected[i][j])));
});

test('skew cell: two successive boundary crossings accumulate shifts along a torsion',()=>{
    const frame=skew();
    const chain=[0,1,2,3], images=[zero,[-1,0,0],[-1,0,1],[-1,0,1]];
    const pin=check(frame,chain,true,-90);
    const expected=[[0,0,11],[-2.3,2.4,11],[-2.3,2.4,13],[-4.7,0.1,13]];
    pin.points.forEach((p,i)=>p.forEach((v,j)=>close(v,expected[i][j])));
    pin.sites.forEach((s,i)=>s.effectiveShift.forEach((v,j)=>close(v,images[i][j])));
    check(frame,chain,false,-90,images);
});

test('skew cell: choosing other images changes only the MIC origin, including exported geometry',()=>{
    const frame=skew();
    // Shift the first selected site by a-b = (2,-6,0); the three other selected
    // copies are arbitrary. The unwrapped chain must move rigidly by a-b.
    const picks=[[1,-1,0],[-1,0,1],[0,1,0],[1,1,-1]];
    const effective=[[1,-1,0],[0,-1,0],[0,-1,1],[0,-1,1]];
    const xyz=[[2,-6,11],[-0.3,-3.6,11],[-0.3,-3.6,13],[-2.7,-5.9,13]];
    const pin=check(frame,[0,1,2,3],true,-90,picks);
    const [header,row]=measurementTable([pin]).trimEnd().split('\n').map(s=>s.split('\t'));
    const column=key=>JSON.parse(row[header.indexOf(key)]);
    assert.deepEqual(column('picked_shifts'),picks);
    assert.deepEqual(column('effective_shifts'),effective);
    const exported=column('measured_xyz');
    assert.equal(exported.length,4);
    xyz.forEach((p,i)=>p.forEach((v,j)=>close(exported[i][j],v)));
    close(column('value'),-90);
});
