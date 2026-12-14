'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const atom = (element,x,y=0,z=0) => ({element,position:[x,y,z]});
const frame = (atoms,overrides={}) => ({
    atoms:atoms.map((a,i)=>({id:i+1,...a})),units:'angstrom',explicitIds:true,
    cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],...overrides
});
const approx = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-10,actual+' vs '+expected);
let compareStructures,compareWorkingCopy,correspondenceRows;
test.before(async()=>{
    ({compareStructures,compareWorkingCopy}=await import('../web/structure/comparison.mjs'));
    ({correspondenceRows}=await import('../web/structure/atom-correspondence.mjs'));
});
const compare = (a,b,options={}) => compareStructures(a,b,{correspondence:true,...options});

test('independent saves: reordered rows, regenerated IDs, crossing a periodic boundary, DAT and no source edits',()=>{
    const a=frame([atom('Si',9.9),atom('Si',4),atom('O',4.05)]);
    const b=frame([atom('O',4),atom('Si',4.2),atom('Si',.1)]);
    const snapshot=structuredClone([a,b]);
    const result=compare(a,b);
    const rows=result.vectors.slice().sort((u,v)=>u.i-v.i);
    assert.deepEqual(rows.map(v=>v.j),[2,1,0]);
    assert.deepEqual(rows[0].shift,[1,0,0]);
    approx(rows[0].delta[0],.2);
    approx(result.right.atoms[2].position[0],10.1);
    approx(result.rms,Math.sqrt((.2**2+.2**2+.05**2)/3));
    const dat=correspondenceRows(result,rows);
    assert.ok(dat.includes('A_ordinal\tA_id\tB_ordinal\tB_id\telement\tdx\tdy\tdz\tdistance\tshift_a\tshift_b\tshift_c'));
    assert.ok(dat.some(line=>line.startsWith('1\t1\t3\t3\tSi\t') && line.endsWith('\t1\t0\t0')));
    assert.deepEqual([a,b],snapshot);
});

test('partial periodicity, skew lattice and direct XYZ displacements are distinct',()=>{
    const surface={pbc:[true,true,false],cell:[[4,0,0],[3.6,1,0],[0,0,20]]};
    const a=frame([atom('C',0),atom('N',0,0,19.9)],surface);
    const b=frame([atom('C',3.724,.49),atom('N',0,0,.1)],surface);
    const result=compare(a,b,{ambiguity:.01});
    assert.equal(result.vectors.length,1);
    assert.deepEqual(result.vectors[0].shift,[0,-1,0]);
    approx(result.vectors[0].distance,Math.hypot(.124,.51));
    assert.equal(result.correspondence.unmatchedA[0].reason,'outside');
    const xyz={pbc:undefined,cell:undefined};
    const direct=compare(frame([atom('Li',0)],xyz),frame([atom('Li',.25)],xyz));
    assert.equal(direct.periodic,false);
    approx(direct.rms,.25);
});

test('reject symmetric sites, tied periodic images, and near ties across the cutoff; no RMS of an empty set',()=>{
    const a=frame([atom('Si',0),atom('Si',5)]);
    const b=frame([atom('Si',2.5),atom('Si',7.5)]);
    const result=compare(a,b,{cutoff:3,ambiguity:0});
    assert.equal(result.rms,null);
    assert.equal(result.vectors.length,0);
    assert.equal(result.correspondence.ambiguousA.length,2);
    assert.equal(result.correspondence.ambiguousB.length,2);
    assert.match(correspondenceRows(result).join('\n'),/ambiguous\ttie/);
    const image=compare(frame([atom('He',0)]),frame([atom('He',5)]),{cutoff:5,ambiguity:0});
    assert.equal(image.correspondence.ambiguousA[0].reason,'image');
    const nearA=frame([atom('He',0)]), nearB=frame([atom('He',.99),atom('He',1.01)]);
    assert.equal(compare(nearA,nearB).vectors.length,0);
    assert.equal(compare(nearA,nearB,{ambiguity:.001}).vectors.length,1);
});

test('a vacancy never forces promotion to a second choice; absent species and unmapped types stay unmatched',()=>{
    const a=frame([atom('C',0),atom('C',.4),atom('N',.3),atom('X',3)]);
    const b=frame([atom('C',.1),atom('O',.3),atom('X',3)]);
    const {correspondence:c}=compare(a,b);
    assert.deepEqual(c.matches.map(v=>[v.i,v.j]),[[0,0]]);
    assert.equal(c.ambiguousA[0].reason,'contested');
    assert.deepEqual(c.unmatchedA.map(v=>v.reason),['missing','unknown']);
    assert.deepEqual(c.unmatchedB.map(v=>v.reason),['missing','unknown']);
    assert.equal(c.matches.length+c.unmatchedA.length+c.ambiguousA.length,a.atoms.length);
    assert.equal(c.matches.length+c.unmatchedB.length+c.ambiguousB.length,b.atoms.length);
});

test('alignment is explicit and supports a different same-element reference index in each structure',()=>{
    const a=frame([atom('Si',0),atom('O',2)]);
    const b=frame([atom('O',5.2),atom('Si',3)],{origin:[3,0,0]});
    assert.equal(compare(a,b).vectors.length,0);
    const aligned=compare(a,b,{alignment:'origin'});
    assert.deepEqual(aligned.translation,[-3,0,0]);
    approx(aligned.rms,.2/Math.sqrt(2));
    const anchored=compare(a,b,{alignment:'anchor',anchor:0,targetAnchor:1});
    assert.deepEqual(anchored.reference,{index:1,targetIndex:2,id:1});
    assert.deepEqual(anchored.vectors,aligned.vectors);
    assert.throws(()=>compare(a,b,{alignment:'anchor',anchor:0,targetAnchor:0}));
    assert.throws(()=>compare(a,b,{alignment:'anchor',anchor:0}));
    assert.deepEqual(b.origin,[3,0,0]);
});

test('refuse unit, boundary, lattice, coordinate, range and computational budget errors',()=>{
    const a=frame([atom('C',0)]);
    for (const bad of [{units:'bohr'},{pbc:[true,false,true]},{pbcKnown:[true,false,true]},
        {cell:[[10,0,0],[0,11,0],[0,0,10]]},{cell:[[10,0,0],[0,0,0],[0,0,10]]},
        {origin:[0,NaN,0]},{atoms:[atom('C',Infinity)]},{atoms:[]}])
        assert.throws(()=>compare(a,{...a,...bad}));
    for (const bad of [{cutoff:NaN},{cutoff:0},{cutoff:101},{ambiguity:-1},{ambiguity:Infinity}])
        assert.throws(()=>compare(a,a,bad));
    const large=frame(Array(501).fill(atom('C',0)));
    assert.throws(()=>compare(large,large),/25/);
});

test('matching is opt-in; default ID, explicit order and edited-copy comparisons still use their own semantics',()=>{
    const a=frame([atom('H',0),atom('H',4)]), b=frame([atom('H',4),atom('H',0)]);
    assert.equal(compareStructures(a,b).rms,4);
    assert.equal(compare(a,b).rms,0);
    const ordered={...a,explicitIds:false};
    assert.equal(compareStructures(ordered,b).rms,null);
    assert.equal(compareStructures(ordered,b,{order:true}).rms,4);
    assert.equal(compareWorkingCopy({original:a,frame:b}).rms,4);
    const duplicate={...b,atoms:b.atoms.map(atom=>({...atom,id:1}))};
    assert.throws(()=>compareStructures(a,duplicate),/ID/);
    assert.equal(compare(a,duplicate).rms,0);
});
