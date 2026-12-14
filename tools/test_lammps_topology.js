const assert = require('node:assert/strict');
const {test} = require('node:test');
const md=import('../web/structure/md.mjs');
const visual=import('../web/structure/visual/bonds.mjs');
const slab=import('../web/structure/surface-builder.mjs');

const fixture=(count,body='')=>['LAMMPS data # units: metal','','3 atoms','1 atom types',count+' bonds','1 bond types','','0 10 xlo xhi','0 10 ylo yhi','0 10 zlo zhi','','Masses','','1 12.011 # element=C','','Atoms # atomic','','1 1 0 0 .5','2 1 0 0 9.5','3 1 0 0 8.4',...(body?['','Bonds','',body]:[]),''].join('\n');
const read=async text=>(await md).parseLammps(text,'lammps-data').getFrame(0);

test('explicit zero topology round-trips without drawing guessed bonds',async()=>{
  const {writeLammps}=await md, {findBonds}=await visual;
  const frame=await read(fixture(0));
  assert.deepEqual(frame.lammpsBonds,[]);
  const copy=await read(writeLammps(frame));
  assert.deepEqual(copy.lammpsBonds,[]);
  assert.equal(findBonds(copy).bonds.length,0);
  assert.ok(findBonds(copy,new Map(),false,2,'distance').bonds.length>0);
});

test('cutting a periodic slab preserves surviving bonds through export',async()=>{
  const {writeLammps}=await md, {buildSlab}=await slab;
  const frame=await read(fixture(2,'1 1 1 2\n2 1 2 3'));
  frame.pbcKnown=[true,true,true];frame.pbc=[true,true,true];
  const output=buildSlab(frame,{indices:[0,0,1],layers:1,termination:0,vacuum:10});
  const copy=await read(writeLammps(output.frame ?? output));
  assert.equal(copy.lammpsBondIssue,undefined);
  assert.equal(copy.lammpsBonds.length,1);
  assert.equal(copy.lammpsBonds[0].id,1);
});

test('invalid file bonds keep geometry and require explicit distance mode',async()=>{
  const {findBonds}=await visual;
  const frame=await read(fixture(1,'1 1 2 4'));
  assert.equal(frame.atoms.length,3);
  assert.equal(findBonds(frame).issue,'topology');
  assert.ok(findBonds(frame,new Map(),false,2,'distance').bonds.length>0);
});

test('malformed optional bond counts disable bonds without dropping geometry',async()=>{
  for(const count of ['-1','bad']){
    const frame=await read(fixture(count));
    assert.equal(frame.atoms.length,3);
    assert.ok(frame.lammpsBondIssue);
  }
});

test('removed endpoint count is independent of renumbering',async()=>{
  const {fileBondPlan}=await import('../web/structure/lammps-topology.mjs');
  const frame=await read(fixture(2,'1 1 1 2\n2 1 2 3'));
  frame.atoms.pop();
  const plan=fileBondPlan(frame,true);
  assert.equal(plan.removed,1);
  assert.equal(plan.renumber,false);
});

test('implicit bond type maximum includes labels and empty typed files use a molecular style',async()=>{
  const {writeLammps}=await md;
  const data=fixture(1,'1 1 1 2').replace('1 bond types\n','')+'\nBond Type Labels\n\n2 B\n';
  const frame=await read(data);
  assert.equal(frame.lammpsBondTypes,2);
  const round=await read(writeLammps(frame));
  assert.equal(round.lammpsBondIssue,undefined);
  assert.equal(round.lammpsBonds.length,1);
  assert.match(writeLammps(await read(fixture(0))),/Atoms # molecular/);
});

test('half-cell topology does not depend on file endpoint direction',async()=>{
  const {buildSlab}=await slab, {buildSupercell}=await import('../web/structure/geometry-edit.mjs');
  const make=async order=>{const f=await read(fixture(1,'1 1 '+order).replace('0 0 .5','0 0 1').replace('0 0 9.5','0 0 6'));f.pbc=f.pbcKnown=[true,true,true];return f;};
  const a=await make('1 2'), b=await make('2 1');
  const frame=x=>x.frame ?? x;
  const keys=x=>frame(x).lammpsBonds.map(({a,b})=>[a,b].sort((u,v)=>u-v).join('-')).sort();
  assert.deepEqual(keys(buildSupercell(a,[1,1,2])),keys(buildSupercell(b,[1,1,2])));
  const opts={indices:[0,0,1],layers:1,termination:0,vacuum:10};
  assert.deepEqual(keys(buildSlab(a,opts)),keys(buildSlab(b,opts)));
});

test('an explicit length override or custom scale round-trips LAMMPS geometry',async()=>{
  const {writeLammps}=await md,{applyLammpsSettings}=await import('../web/structure/lammps-settings.mjs');
  const frame=await read(fixture(0).replace(' # units: metal',''));
  for(const choice of [{lengthUnit:'nano'},{lengthUnit:'custom',angstromPerUnit:2},{lengthUnit:'metal'}]){
    const current=applyLammpsSettings(frame,{...choice,companion:{units:choice.lengthUnit==='metal'?'nano':'metal'}});
    const output=writeLammps(current);
    assert.match(output,new RegExp('# units: '+(choice.lengthUnit==='custom'?'angstrom':choice.lengthUnit)));
    const back=applyLammpsSettings(await read(output));
    assert.deepEqual(back.atoms[1].position,current.atoms[1].position);
    assert.deepEqual(back.cell,current.cell);
  }
});
