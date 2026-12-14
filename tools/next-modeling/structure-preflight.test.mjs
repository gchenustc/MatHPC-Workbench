// Synthetic fixtures only. node --test tools/next-modeling/structure-preflight.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {structurePreflight,preflightDat} from '../../web/structure/structure-preflight.mjs';
import {parseStructure,exportStructure} from '../../web/structure/index.mjs';

const crystal=(positions=[[0,0,0],[2,2,2]])=>({
    origin:[0,0,0],units:'angstrom',cell:[[8,0,0],[3,8,0],[12,0,8]],pbc:[true,true,true],
    atoms:positions.map((position,i)=>({id:i+1,element:i%2?'O':'Cu',position}))
});
const check=(f,options={})=>structurePreflight(f,{format:'poscar',basis:'lattice',spec:'Cu_pv O',...options});
const codes=(r,level)=>r[level].map(x=>x.code);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);
const has=(r,level,code)=>assert.ok(codes(r,level).includes(code),JSON.stringify(r.issues));

test('slanted cell: shortest image, shifted origin, projected circular gap and immutable input',()=>{
    const f=crystal([[0,0,1],[7.84,0,1],[0,0,1.8]]);
    f.origin=[0,0,1.4];
    const before=structuredClone(f);
    const r=check(f,{axis:2});
    assert.equal(r.contacts.length,1);
    near(r.contacts[0].distance,.16);
    assert.deepEqual(r.contacts[0].shift,[-1,0,0]);
    near(r.vacuum.height,8);
    near(r.vacuum.gap,7.2);
    has(r,'warnings','vacuum-small');
    assert.deepEqual(f,before);
});

test('unknown axis does not guess a slab; recorded slab uses c normal and nonperiodic margins',()=>{
    const f=crystal([[0,0,1],[0,0,6]]);
    f.pbc[2]=false;
    const noAxis=check(f,{format:'extxyz'});
    assert.equal(noAxis.vacuum,undefined);
    f.slab={vacuum:123,indices:[1,1,1]};
    const r=check(f,{format:'extxyz'});
    near(r.vacuum.lower,1);near(r.vacuum.upper,2);near(r.vacuum.gap,3);
    f.atoms[0].position[2]=-1;
    has(check(f,{format:'extxyz'}),'warnings','outside');
});

test('source slab and hypothetical POSCAR target distinguish through-vacuum image contacts',()=>{
    const f=crystal([[0,0,.08],[12,0,7.92]]);
    f.pbc[2]=false;
    const r=check(f);
    has(r,'errors','periodicity');
    has(r,'info','target-pbc');
    near(r.contacts[0].distance,.16);
    assert.equal(check(f,{format:'extxyz'}).count,0);
    f.pbcKnown=[true,true,false];
    const unknown=check(f);
    has(unknown,'errors','pbc-unknown');
    assert.equal(unknown.complete,false);
    assert.deepEqual(unknown.contacts,[]);
    has(check(f,{format:'xyz'}),'warnings','pbc-unknown');
});

test('short self image in a single-atom cell; no pair duplicates for a small grid',()=>{
    const f=crystal([[1,2,3]]);
    f.cell[2]=[8,0,.32];
    const report=check(f,{spec:'Cu'});
    has(report,'warnings','self-image');
    near(report.self.distance,.32);
    assert.deepEqual(report.contacts,[]);
    f.atoms.push({id:2,element:'O',position:[1,2,3.1]});
    assert.equal(check(f).count,1);
});

test('source row links and malformed metadata never imply successful distance scan',()=>{
    const f=crystal();
    f.atoms[0].id='2';
    f.atoms[1].position[2]=NaN;
    f.atoms[0].movable=[true,false];
    const r=check(f);
    assert.deepEqual(r.errors.find(x=>x.code==='duplicate-id').indices,[0,1]);
    assert.deepEqual(r.errors.find(x=>x.code==='coordinates').indices,[1]);
    has(r,'errors','flags');assert.equal(r.complete,false);
    for(const invalid of [null,[[1,0,0],[2,0,0],[0,1,0]],[[1,0,0],[2,Infinity,0],[0,1,0]]])
        has(check({...crystal(),cell:invalid}),'errors','cell');
    has(check({...crystal(),units:'native'}),'errors','units');
});

test('selective masks follow the source basis, not coordinate mode',()=>{
    const f=parseStructure('sample\n1\n8 0 0\n3 8 0\n0 0 8\nCu O\n1 1\nSelective dynamics\nCartesian\n0 0 1 T F F\n2 3 0 F F F\n','poscar').getFrame(0);
    assert.deepEqual(check(f).errors,[]);
    has(check(f,{basis:'cartesian'}),'errors','constraint-basis');
    has(check(f,{format:'extxyz'}),'errors','constraint-basis');
    has(check(f,{format:'cp2k',basis:'cartesian'}),'errors','constraint-basis');
    has(check(f,{format:'cp2k',basis:'cartesian',includeFixed:false}),'warnings','constraint-loss');
    has(check(f,{format:'xyz'}),'warnings','constraint-loss');
    f.atoms[0].movable=[false,false,false];
    assert.deepEqual(check(f,{basis:'cartesian'}).errors,[]);
});

test('first-seen POSCAR order and whitespace/suffix manifest; invalid or missing evidence stays unverified',()=>{
    const f=crystal([[0,0,0],[1,1,1],[2,2,2]]);
    const r=check(f,{spec:'Cu_pv_GW\nO_s\n'});
    assert.equal(r.manifest,'match');has(r,'warnings','regroup');
    assert.deepEqual(r.order,exportStructure(f,'poscar').text.split('\n')[5].split(' '));
    for(const spec of ['O Cu','Cu','Cu O Cu'])has(check(f,{spec}),'errors','spec-order');
    assert.equal(check(f,{spec:''}).manifest,'missing');
    const unknown=check(f,{spec:'Cu /private/home/data'});
    assert.equal(unknown.manifest,'unverified');
    assert.doesNotMatch(preflightDat(unknown),/private|home\/data/);
});

test('coarse output precision can introduce an overlap not present in the source',()=>{
    const f=crystal([[.62,0,5.2],[1.43,0,5.2]]);
    f.cell=[[10,0,0],[0,10,0],[0,0,26]];
    const r=check(f,{precision:1});
    assert.deepEqual(r.contacts,[]);
    has(r,'warnings','rounded-overlap');
    const roundtrip=parseStructure(exportStructure(f,'poscar',{precision:1}).text,'poscar').getFrame(0);
    assert.deepEqual(roundtrip.atoms[0].position,roundtrip.atoms[1].position);
    assert.ok(!codes(check(f),'warnings').includes('rounded-overlap'));
    f.cell[2][2]=.001;
    has(check(f,{precision:1}),'errors','rounded-cell');
});

test('seed zero and DAT source rows survive without copying private paths into reports',()=>{
    const f=crystal([[0,0,0],[.1,0,0]]);
    f.waterLayer={seed:0};f.path='C:/private/example';f.title='never print me';
    const dat=preflightDat(check(f));
    assert.match(dat,/seed=0/);assert.match(dat,/pair\t1\t2\t0.1/);
    assert.doesNotMatch(dat,/private|never print/);
    f.waterLayer={};
    has(check(f),'warnings','seed-missing');
});

test('dense and ill-conditioned searches fail visibly, with bounded examples',()=>{
    const f=crystal(Array.from({length:400},()=>[0,0,0]));
    const r=check(f);
    assert.equal(r.complete,false);assert.ok(r.checked<=50000);assert.ok(r.contacts.length<=10);
    has(r,'warnings','incomplete');assert.ok(!codes(r,'info').includes('contact-clear'));
    f.cell[2]=[0,0,1e-11];
    const unstable=check(f);
    assert.equal(unstable.complete,false);
    has(unstable,'warnings','incomplete');
});
