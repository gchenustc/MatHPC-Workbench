import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure,exportWorkbenchStructure} from '../web/structure/index.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';

const delta=(p,q)=>p.map((x,i)=>x-q[i]);
function signed([o,a,b,c]) {
    const [x,y,z]=delta(a,o), [u,v,w]=delta(b,o), [s,t,r]=delta(c,o);
    return x*(v*r-w*t)-y*(u*r-w*s)+z*(u*t-v*s);
}
const xyz=frame=>frame.atoms.map(atom=>atom.position);
const read=(text,format)=>parseStructure(text,format).getFrame(0);
const write=(frame,format)=>exportWorkbenchStructure(frame,format,{precision:8}).text;
const close=(a,b,tolerance)=>assert.ok(Math.abs(a-b)<=tolerance,a+' vs '+b);

test('PDB preserves signed tetrahedral volume, cell metrics and distances for both basis orientations',()=>{
    for (const hand of [1,-1]) for (const tilt of [0,1]) for (const side of [1,-1]) {
        const cell=[[10,0,0],[2*tilt,9,0],[-tilt,3*tilt,8*hand]];
        const text=['4','Lattice="'+cell.flat().join(' ')+'" Origin="3 2 1" Properties=species:S:1:pos:R:3',
            'C 5 5 1','H 6 5 1','F 5 6 1','Cl 5 5 '+(1+side),''].join('\n');
        const frame=read(text,'extxyz'), before=structuredClone(frame);
        const result=read(write(frame,'pdb'),'pdb');
        assert.equal(signed(xyz(frame)),side);
        assert.equal(signed(xyz(result)),side);
        assert.ok(signed([[0,0,0],...result.cell])>0);
        for (let i=0;i<4;i++) for (let j=0;j<i;j++) {
            close(Math.hypot(...delta(xyz(frame)[i],xyz(frame)[j])),Math.hypot(...delta(xyz(result)[i],xyz(result)[j])),1e-12);
        }
        const gram=(a,b)=>a.reduce((sum,x,k)=>sum+x*b[k],0);
        for(let i=0;i<3;i++)for(let j=0;j<=i;j++) {
            close(gram(cell[i],cell[j]),gram(result.cell[i],result.cell[j]),0.02);
        }
        assert.deepEqual(frame,before);
    }
});

test('Si diamond PDB round trip preserves the four ordered nearest neighbors including handedness',()=>{
    // Constructed reference, not a measured structure: AFLOW A4 (two shifted
    // FCC sublattices), using the certified NIST SRM 640f lattice parameter.
    // https://www.aflow.org/prototype-encyclopedia/X5M8/
    // https://www.nist.gov/publications/certification-srm-640f-line-position-and-line-shape-standard-powder-diffraction
    const a=5.431144, q=a/4;
    const signs=[[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]];
    const atoms=[[0,0,0],...signs].map(v=>'Si '+v.map(x=>a/2+x*q).join(' '));
    for (const hand of [1,-1]) {
        const frame=read(['5','Lattice="'+[a,0,0,0,a,0,0,0,hand*a].join(' ')+'" Properties=species:S:1:pos:R:3',...atoms,''].join('\n'),'extxyz');
        const points=xyz(read(write(frame,'pdb'),'pdb'));
        for(const neighbor of points.slice(1)) close(Math.hypot(...delta(neighbor,points[0])),q*Math.sqrt(3),0.002);
        close(signed(points.slice(1)),-16*q**3,0.05);
    }
});

test('plain XYZ drops active source metadata, including untitled ExtXYZ; extended and human titles remain valid',async()=>{
    for (const id of [true,false]) {
        const source=['2','Lattice="10 0 0 0 9 0 0 0 8" Origin="1 2 3" pbc="T F T" Step=32 Properties=species:S:1:pos:R:3'+
            (id ? ':id:I:1:forces:R:3':''),
            'H 1 2 3'+(id ? ' 12 1 2 3':''),'F 1 2 4'+(id ? ' 14 -1 2 3':''),''].join('\n');
        const frame=read(source,'extxyz');
        const extended=read(write(frame,'extxyz'),'extxyz');
        for (const field of ['cell','origin','pbc','step','title','atoms']) assert.deepEqual(extended[field],frame[field]);
        const text=write(frame,'xyz'), bytes=new TextEncoder().encode(text);
        const stream=await openMdStream({size:bytes.length,read:async(start,length)=>bytes.slice(start,start+length),format:'xyz'});
        for(const parsed of [parseStructure(text,'xyz'),stream]){
            assert.equal(parsed.format,'xyz');
            const back=await parsed.getFrame(0);
            assert.equal(back.cell,null);
            assert.deepEqual(back.pbc,[false,false,false]);
            assert.deepEqual(back.origin,[0,0,0]);
            assert.equal(back.step,undefined);
            assert.deepEqual(xyz(back),xyz(frame));
        }
        for(const title of ['A plain description','Step=42','Atoms. Timestep: 25','prefix\nunits=nm','PBC="T T T"']){
            const back=read(write({...frame,title},'xyz'),'xyz');
            if(title==='A plain description')assert.equal(back.title,title);
            assert.equal(back.step,undefined);
            assert.equal(back.units,'angstrom');
            assert.equal(back.lammps,undefined);
        }
    }
});
