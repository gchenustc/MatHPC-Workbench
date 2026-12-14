import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure,exportWorkbenchStructure} from '../web/structure/index.mjs';
import {buildSupercell} from '../web/structure/geometry-edit.mjs';
import {matrixSupercell,buildSlab} from '../web/structure/surface-builder.mjs';

const cell='CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1';
const c='HETATM    1  C   MOL     1       9.400   4.000   4.000  1.00  0.00           C  ';
const o='HETATM    2  O   MOL     1      10.600   4.000   4.000  1.00  0.00           O  ';
const link='CONECT    1    2';
const read=rows=>parseStructure([...rows,'END',''].join('\n'),'pdb').getFrame(0);
const roundtrip=frame=>parseStructure(exportWorkbenchStructure(frame,'pdb',{precision:8}).text,'pdb').getFrame(0);
const pair=()=>read([cell,c,o,link]);
const slab=(frame,indices,layers=2,termination=0)=>buildSlab(frame,{indices,layers,termination,vacuum:8}).frame;

// Independent enumeration for these small cells, not the production MIC solver.
function lengths(frame) {
    const byId=new Map(frame.atoms.map(a=>[a.id,a.position]));
    return frame.pdbBonds.map(([a,b])=>{
        const delta=byId.get(b).map((x,k)=>x-byId.get(a)[k]);
        const [u,v,w]=frame.cell;
        let best=Infinity;
        for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let l=-2;l<=2;l++)
            best=Math.min(best,Math.hypot(...delta.map((x,k)=>x+i*u[k]+j*v[k]+l*w[k])));
        return best;
    });
}
function verify(frame,count,expected=1.2,tolerance=1e-6) {
    const back=roundtrip(frame);
    assert.equal(back.atoms.length,frame.atoms.length);
    assert.equal(back.pdbBonds.length,count);
    for(const d of lengths(back))assert.ok(Math.abs(d-expected)<tolerance,d+' vs '+expected);
    return back;
}

test('PDB crossing bond maps to the correct physical copy after wrapping, shifting or changing basis',()=>{
    const source=pair(),original=structuredClone(source);
    const a=verify(buildSupercell(source,[2,1,1]).frame,2);
    assert.deepEqual(a.pdbBonds,[[1,4],[2,3]]);
    verify(buildSupercell(source,[3,1,1],{start:[-1,0,0]}).frame,3);
    for(const matrix of [[[2,0,0],[0,1,0],[0,0,1]],[[1,1,0],[-1,1,0],[0,0,1]],[[1,1,0],[1,-1,0],[0,0,1]]]){
        const supercell=matrixSupercell(source,matrix).frame;
        for(const d of lengths(supercell))assert.ok(Math.abs(d-1.2)<1e-12);
        // PDB rotates to standard axes, then rounds coordinates to 0.001 Å.
        const back=verify(supercell,2,1.2,0.002);
        assert.equal(new Set(back.pdbBonds.flat()).size,4);
    }
    assert.deepEqual(source,original);
});

test('only links crossing the actual cut are removed; short contacts without CONECT remain unlinked',()=>{
    const x=[1,0,0],z=[0,0,1],source=pair();
    verify(slab(source,z),2);
    verify(slab(source,x,1),0);
    verify(slab(source,x),1);
    verify(slab(source,x,2,.5),2);
    const noLinks=read([cell,c,o]);
    verify(buildSupercell(noLinks,[2,1,1]).frame,0);
    verify(slab(noLinks,z),0);
    const unlinked=read([cell,c,o,o.replace('    2  O','   13  O').replace('10.600',' 9.900'),link]);
    assert.equal(verify(slab(unlinked,z),2).atoms.length,6);
    verify(buildSupercell({...source,atoms:source.atoms.slice(0,1)},[2,1,1]).frame,0);
});

test('a selected altLoc survives export of physical replicas; competing A/B still resolve by occupancy and rank',()=>{
    const a=o.replace(' O   MOL',' O  AMOL').replace('1.00  0.00','0.70  0.00');
    const b=a.replace('    2  O  A','    3  O  B').replace('0.70','0.30').replace('10.600','10.700');
    for (const rows of [[a,b],[b,a],[b.replace('0.30','0.70'),a]]) {
        const selected=read([cell,c,...rows,'CONECT    1    3']);
        assert.deepEqual(selected.atoms.map(atom=>atom.id),[1,2]);
        assert.deepEqual(selected.pdbBonds,[[1,2]]);
        for (const f of [buildSupercell(selected,[2,1,1]).frame,slab(selected,[0,0,1])]){
            const back=verify(f,2);
            assert.equal(new Set(back.pdbBonds.flat()).size,4);
            assert.deepEqual(back.atoms.filter(atom=>atom.element==='O').map(a=>[a.pdb.alt,a.occupancy]),[['A',.7],['A',.7]]);
        }
    }
});

test('diamond Si nearest-neighbor motif retains only the supplied four links per copy',()=>{
    // Synthetic links, AFLOW A4 directions, NIST SRM 640f cell length.
    // https://www.aflow.org/prototype-encyclopedia/X5M8/
    // https://www.nist.gov/publications/certification-srm-640f-line-position-and-line-shape-standard-powder-diffraction
    const a=5.431144;
    const atoms=[[0,0,0],[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]].map((v,i)=>({
        element:'Si',id:i+1,position:v.map(x=>(x+4)%4*a/4)
    }));
    const f=roundtrip({atoms,cell:[[a,0,0],[0,a,0],[0,0,a]],pbc:[true,true,true],units:'angstrom',
        pdbBonds:[[1,2],[1,3],[1,4],[1,5]]});
    verify(matrixSupercell(f,[[1,1,0],[-1,1,0],[0,0,1]]).frame,8,a*Math.sqrt(3)/4,0.003);
});
