// node --test tools/test_ui_round3_surface_reference.mjs
// Source, geometry and scope: docs/ui-round3-surface-reference.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStructureTemplate,buildNewStructure} from '../web/structure/new-structure.mjs';
import {buildSlab,slabCandidateProfile,slabPlaneFamily} from '../web/structure/surface-builder.mjs';
import {exportWorkbenchStructure,parseStructure} from '../web/structure/index.mjs';

function near(actual,expected,limit=1e-12) {
    const error=Math.abs(actual-expected);
    assert.ok(error<=limit,actual+' vs '+expected+' (limit '+limit+')');
    return error;
}
const length=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const order=(a,b)=>a-b;

// NBS Circular 539 v1, section 2.4 (25 C) and table 5, Swanson & Tatge (26 C).
// https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular539v1.pdf#page=20
// Projecting the conventional FCC basis gives one occupied plane per repeat
// along [111], but two along [001] or [110]. d002 = d200 by cubic symmetry.
const a=3.6150, diagonal=a*Math.SQRT2;
const copper=[
    {indices:[1,1,1],perRepeat:1,edges:[diagonal,diagonal],observed:2.088},
    {indices:[0,0,1],perRepeat:2,edges:[a,a],observed:1.808},
    {indices:[1,1,0],perRepeat:2,edges:[a,diagonal],observed:1.278}
];

for (const {indices,perRepeat,edges,observed} of copper) {
    test('NBS Cu ('+indices.join('')+'): plane spacing, cut, three vacuum positions and ExtXYZ',t=>{
        const source=buildNewStructure(newStructureTemplate('fcc')).frame;
        const before=structuredClone(source);
        const family=slabPlaneFamily(source,indices);
        const n=length(indices), normal=indices.map(x=>x/n);
        const repeat=a/n, d=repeat/perRepeat, occupancy=4/perRepeat;
        const area=n*a*a, height=3*d+12;
        near(family.spacing,repeat);
        assert.equal(family.options.length,perRepeat);
        near(family.options[0].offset,.5/perRepeat);
        near(family.options[0].gap,d);

        let maxMeasured=0,maxProjection=0,maxSaved=0;
        for (const [vacuumSide,lower,upper] of [['split',6,6],['upper',0,12],['lower',12,0]]) {
            const config={indices,layers:4/perRepeat,vacuum:12,vacuumSide,termination:.5/perRepeat};
            const preview=slabCandidateProfile(family,config);
            const result=buildSlab(source,config);
            for (const r of [preview,result]) {
                near(r.spacing,repeat);
                near(r.thickness,3*d);
                near(r.height,height);
                near(r.lowerGap,lower);
                near(r.upperGap,upper);
                assert.equal(r.planes,4);
                assert.equal(r.layerHeights.length,4);
                r.layerHeights.forEach((z,i)=>near(z,lower+i*d));
                assert.deepEqual(r.bottom,[['Cu',occupancy]]);
                assert.deepEqual(r.top,r.bottom);
            }

            // Check the actual cell and positions, not just the builder's report.
            const {frame}=result, [u,v,w]=frame.cell;
            [length(u),length(v)].sort(order).forEach((x,i)=>near(x,edges[i]));
            near(dot(u,normal),0);
            near(dot(v,normal),0);
            near(dot(w,normal),height);
            near(length(w),height);
            const actualArea=Math.sqrt(dot(u,u)*dot(v,v)-dot(u,v)**2);
            near(actualArea,area);
            near(actualArea*dot(w,normal),area*height,1e-10);
            const project=({atoms,origin,pbc})=>{
                assert.deepEqual(pbc,[true,true,false]);
                assert.equal(atoms.length,4*occupancy);
                assert.ok(atoms.every(atom=>atom.element==='Cu'));
                assert.equal(new Set(atoms.map(atom=>String(atom.id))).size,atoms.length);
                return atoms.map(atom=>dot(atom.position,normal)-dot(origin,normal)).sort(order);
            };
            const z=project(frame);
            const text=exportWorkbenchStructure(frame,'extxyz',{precision:10}).text;
            const saved=parseStructure(text,'extxyz').getFrame(0);
            const savedZ=project(saved);
            near(dot(saved.cell[2],normal),height,1e-9);
            for (const [i,x] of z.entries()) {
                const expected=lower+Math.floor(i/occupancy)*d;
                maxProjection=Math.max(maxProjection,near(x,expected));
                maxSaved=Math.max(maxSaved,near(savedZ[i],expected,1e-9));
                if (i>=occupancy) maxMeasured=Math.max(maxMeasured,near(x-z[i-occupancy],observed,.001));
            }
        }
        assert.deepEqual(source,before);
        t.diagnostic('Angstrom: max spacing vs NBS = '+maxMeasured+
            '; max height vs ideal (memory, ExtXYZ) = '+maxProjection+', '+maxSaved);
    });
}

test('Hand fixture only: 2 A cube, three (001) repeats, zero vs 10 A vacuum',()=>{
    const source={units:'angstrom',cell:[[2,0,0],[0,2,0],[0,0,2]],pbc:[true,true,true],
        atoms:[{id:1,element:'Cu',position:[0,0,0]}]};
    const indices=[0,0,1],family=slabPlaneFamily(source,indices);
    for (const [vacuumSide,start] of [['split',5],['lower',10],['upper',0]]) {
        // Zero keeps the full repeat length; it does not collapse onto the outer sites.
        for (const [vacuum,height,first] of [[0,6,1],[10,14,start]]) {
            const config={indices,layers:3,termination:.5,vacuumSide,vacuum};
            const result=buildSlab(source,config);
            for (const r of [slabCandidateProfile(family,config),result]) {
                near(r.height,height);
                near(r.thickness,4);
                near(r.lowerGap,first);
                near(r.upperGap,height-first-4);
                assert.deepEqual(r.layerHeights,[first,first+2,first+4]);
            }
            const {atoms,origin,cell}=result.frame;
            near(cell[2][2],height);
            assert.deepEqual(atoms.map(atom=>atom.position[2]-origin[2]).sort(order),[first,first+2,first+4]);
        }
    }
});
