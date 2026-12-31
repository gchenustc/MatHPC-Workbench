// Streaming XYZ/LAMMPS smoke: node --test tools/test_md_stream.js.
import test from 'node:test';
import assert from 'node:assert/strict';
const {openMdStream} = await import('../web/structure/md-stream.mjs');

function byteReader(text, {cap = 1024 * 1024, onRead = () => {}} = {}) {
  const bytes = Buffer.from(text);
  return {size:bytes.length, read:async (offset, length) => {
    assert.ok(length > 0 && length <= cap, `read length ${length} exceeds ${cap}`);
    assert.ok(offset + length <= bytes.length);
    onRead(offset, length);
    return bytes.subarray(offset, offset + length);
  }};
}

test('XYZ streaming random access, complete-tail policy and warnings', async () => {
  const fixture = '2\nfirst\nC 0 0 0\nO 1 2 3\n1\nsecond\nH 2 3 4';
  const source = byteReader(fixture);
  const trajectory = await openMdStream({...source, format:'xyz'});
  assert.equal(trajectory.count, 2); assert.equal(trajectory.trajectory, true);
  assert.equal(trajectory.findStep('4'), -1);
  assert.equal((await trajectory.getFrame(1)).atoms[0].element, 'H');
  assert.ok(trajectory.warnings.some(w => /no explicit atom IDs/i.test(w)));
});

test('ExtXYZ streaming frame reads preserve PBC, cell and IDs', async () => {
  const fixture = [
    '2', 'Properties=species:S:1:pos:R:3:id:I:1 Lattice="4 0 0 0 5 0 0 0 6" pbc="T F T" step=19 time_fs=2.5',
    'Si 0 0 0 10', 'O 1 2 3 20', ''
  ].join('\n');
  const source = byteReader(fixture);
  const parsed = await openMdStream({...source, format:'extxyz'});
  assert.equal(parsed.count, 1); const frame = await parsed.getFrame(0);
  assert.equal(frame.step, 19); assert.deepEqual(frame.pbc,[true,false,true]);
  assert.equal(frame.timeFs,2.5);assert.equal(frame.velocityUnit,undefined);
  assert.deepEqual(frame.cell,[[4,0,0],[0,5,0],[0,0,6]]);
  assert.deepEqual(frame.atoms.map(a=>a.id),[10,20]);
});

test('LAMMPS stream retains inherited UNITS and exact configuration IDs', async () => {
  const fixture = [
    'ITEM: UNITS','metal','ITEM: TIMESTEP','10','ITEM: NUMBER OF ATOMS','1',
    'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8','ITEM: ATOMS id type x y z','3 1 1 2 3',
    'ITEM: TIMESTEP','20','ITEM: NUMBER OF ATOMS','1','ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8',
    'ITEM: ATOMS id type x y z','3 1 4 5 6',''
  ].join('\n');
  const source=byteReader(fixture); const parsed=await openMdStream({...source,format:'lammps-dump'});
  assert.equal(parsed.count,2); assert.equal(parsed.lammps,true); assert.equal(parsed.findStep('20'),1);
  assert.equal((await parsed.getFrame(0)).units,'angstrom');
  assert.deepEqual((await parsed.getFrame(1)).atoms[0].position,[4,5,6]);
});

test('early and complete stream views never share mutable geometry or atom metadata', async () => {
  const dump = [
    'ITEM: UNITS', 'metal', 'ITEM: TIMESTEP', '20', 'ITEM: NUMBER OF ATOMS', '1',
    'ITEM: BOX BOUNDS pp pp pp', '0 5', '0 6', '0 7',
    'ITEM: ATOMS id element x y z ix iy iz vx vy vz fx fy fz c_extra',
    '1 C 1 2 3 1 0 0 4 5 6 7 8 9 .12', ''
  ].join('\n');
  const xyz = [
    '1', 'Properties=species:S:1:pos:R:3:id:I:1:move_mask:L:3 Lattice="5 0 0 0 6 0 0 0 7" pbc="T F T" step=20',
    'C 1 2 3 1 T T F', ''
  ].join('\n');
  for (const [format, text] of [['lammps-dump', dump], ['extxyz', xyz]]) {
    const views = [];
    let reads = 0;
    const bytes = byteReader(text.repeat(2), {onRead:() => reads++});
    const final = await openMdStream({...bytes,format,indexed:view => views.push(view)});
    const before = reads, early = views[0];
    assert.equal(early.count, 1);
    assert.equal(final.count, 2);
    const frame = await early.getFrame(0);
    const expected = structuredClone(frame);
    const atom = frame.atoms[0];
    atom.position[0] = 99;
    atom.element = 'Xe';
    for (const field of ['velocity','force','unwrappedPosition','imageFlags','movable']) {
      if (atom[field]) atom[field][0] = 99;
    }
    frame.pbc[0] = false;
    frame.cell[0][0] = 99;
    frame.origin[0] = 99;
    frame.warnings.push('test');
    if (frame.lammpsProperties) frame.lammpsProperties[0] = 'changed';
    if (early.dumpColumns) early.dumpColumns[0] = 'changed';
    assert.deepEqual(await final.getFrame(0), expected);
    assert.deepEqual(await early.getFrame(0), expected);
    assert.equal(reads, before, 'the first frame stays available without a second byte read');
    if (format === 'lammps-dump') {
      assert.equal(final.dumpColumns[0], 'id');
      assert.deepEqual((await final.getFrame(0, {dumpFields:['c_extra']})).atoms[0].dumpValues, [.12]);
    }
  }
});

test('step lookup respects a partial index and invalid frame numbers do not throw', async () => {
  const xyz = '1\nstep=10\nC 0 0 0\n1\nstep=20\nC 1 0 0\n';
  let first;
  const source = await openMdStream({...byteReader(xyz),format:'xyz',indexed:view => first ??= view});
  assert.equal(first.stepAt(0), 10);
  assert.equal(first.stepAt(1), undefined);
  assert.equal(source.stepAt(1), 20);
  for (const index of [-1, .5, 2, Infinity, NaN]) {
    assert.equal(source.stepAt(index), undefined);
    await assert.rejects(source.getFrame(index), RangeError);
  }
});

test('a stream reread validates changed rows at their original lines even with inherited units', async () => {
  const block = [
    'ITEM: TIMESTEP', '10', 'ITEM: NUMBER OF ATOMS', '2',
    'ITEM: BOX BOUNDS pp pp pp', '0 4', '0 4', '0 4',
    'ITEM: ATOMS id type xs ys zs ix iy iz vx vy vz c_val',
    '2 1 .5 .25 .0 1 0 0 1D-2 0 0 3.5',
    '1 1 .2 .25 .5 0 0 0 2D-2 0 0 8.0', ''
  ].join('\r\n');
  const text = 'ITEM: UNITS\r\nmetal\r\n' + block + block;
  let bytes = Buffer.from(text);
  const src = await openMdStream({size:bytes.length,format:'lammps-dump',read:async (offset,n) => bytes.subarray(offset,offset+n)});
  const options = {dumpFields:['c_val','vx','unknown']};
  const frame = await src.getFrame(1, options);
  assert.equal(frame.sourceUnits, 'metal');
  assert.deepEqual(frame.atoms.map(a => a.id), [1,2]);
  assert.deepEqual(frame.atoms[0].dumpValues, [8,.02,NaN]);
  assert.deepEqual(frame.atoms[1].unwrappedPosition, [6,1,0]);
  frame.atoms[1].velocity[0] = 100;
  assert.deepEqual((await src.getFrame(1)).atoms[1].velocity, [.01,0,0]);
  for (const [from, to, error] of [
    ['1 1 .2', '2 1 .2', /Line 24: Duplicate atom ID 2/],
    ['1 1 .2', '1 1 -x', /Line 24: Invalid position/],
    ['1D-2', '1D--', /Line 23: Invalid velocity/]
  ]) {
    bytes = Buffer.from(text.slice(0, -block.length) + block.replace(from, to));
    await assert.rejects(src.getFrame(1, options), error);
  }
  bytes = Buffer.from(text);
  assert.deepEqual((await src.getFrame(1)).atoms[1].position, [2,1,0]);
});

test('a replaced XYZ range cannot masquerade as a single frame by appending a partial or second frame', async () => {
  const first = '1\nstart\nH 0 0 0\n';
  const row = '1\nstep=5\nHe 1 2 3\n';
  const stored = row.replace('step=5', 'step=5'.padEnd(60, ' '));
  let bytes = Buffer.from(first + stored);
  const src = await openMdStream({size:bytes.length,format:'xyz',read:async (offset,n) => bytes.subarray(offset,offset+n)});
  assert.equal((await src.getFrame(1)).step, 5);
  for (const extra of [row, '3\nmissing atoms\n']) {
    bytes = Buffer.from(first + (row + extra).padEnd(stored.length, ' '));
    await assert.rejects(src.getFrame(1), /Line 4: Expected exactly one complete XYZ frame/);
  }
});

test('MD stream indexes over 24 MiB without retaining text and rereads only requested frame', async () => {
  const count=60, atoms=26000;
  const row=Buffer.from('C 0.125 0.25 0.375\n');
  const title=Buffer.from(`${atoms}\nframe\n`);
  const frameBytes=Buffer.concat([title,Buffer.from('C 0.125 0.25 0.375\n'.repeat(atoms))]);
  const size=count*frameBytes.length;
  assert.ok(size>24*1024*1024);
  const calls=[];
  const read=async (offset,length)=>{
    assert.ok(length<=1024*1024); calls.push([offset,length]);
    const buf=Buffer.alloc(length); let written=0;
    while(written<length){
      const p=offset+written, within=p%frameBytes.length;
      const n=Math.min(length-written,frameBytes.length-within);
      frameBytes.copy(buf,written,within,within+n); written+=n;
    }
    return buf;
  };
  const parsed=await openMdStream({size,read,format:'xyz'});
  assert.equal(parsed.count,count); assert.equal(calls.length,Math.ceil(size/(1024*1024)));
  const start=calls.length, frame=await parsed.getFrame(43);
  assert.equal(frame.atoms.length,atoms); assert.deepEqual(frame.atoms[0].position,[.125,.25,.375]);
  assert.ok(calls.length>start && calls.length-start < 4, 'one frame only is reread');
});

test('streaming MD stops before contradictory unit or column declarations, preserving only a verified prefix',async()=>{
  const frame=(units,i)=>units+'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n1\nITEM: BOX BOUNDS pp pp pp\n0 8\n0 8\n0 8\nITEM: ATOMS id element x y z vx vy vz\n1 Si 3 2 1 1 0 0\n';
  const a='ITEM: UNITS\nreal\n',b='ITEM: UNITS\nmetal\n';
  const valid=frame(a,0)+frame('',1);
  const source=text=>({...byteReader(text.replaceAll('\n','\r\n')),format:'lammps-dump'});
  const text=valid+frame(a+'ITEM: TIME\n1\n'+b,2);
  await assert.rejects(openMdStream(source(text)),/conflicting.*unit/i);
  const prefix=await openMdStream({...source(text),recoverDumpPrefix:true});
  assert.equal(prefix.count,2);assert.match(prefix.indexError,/conflicting.*unit/i);
  assert.equal((await prefix.getFrame(1)).sourceUnits,'real');
  const ok=await openMdStream(source(valid+frame(b,2)+frame('',3)));
  for(const i of [3,1,2,0])assert.equal((await ok.getFrame(i)).sourceUnits,i<2?'real':'metal');
  const props='species:S:1:pos:R:3:velocity:R:3';
  const xyz='1\nProperties='+props+' Properties=species:S:1:velocity:R:3:pos:R:3 velocity_units=Angstrom/ps\nSi 3 2 1 .003 0 0\n';
  await assert.rejects(openMdStream({...byteReader(xyz),format:'extxyz'}),/conflict|duplicate/i);
});

test('custom LAMMPS column roles take precedence over automatic vector, scalar and image fields',async()=>{
  const {parseStructure}=await import('../web/structure/index.mjs');
  const {dumpColumnKey}=await import('../web/structure/lammps-columns.mjs');
  for(const [keys,role,skip] of [
    ['vx vy vz',{position:['vx','vy','vz']},'velocity'],
    ['vx y z vy vz',{position:['vx','y','z']},'velocity'],
    ['vx x y z vy vz',{id:'vx'},'velocity'],
    ['x y z vx vy vz',{images:['vx','vy','vz']},'velocity'],
    ['fx y z fy fz',{position:['fx','y','z']},'force'],
    ['mass y z',{position:['mass','y','z']},'mass'],
    ['ix y z iy iz',{position:['ix','y','z']},'imageFlags'],
    ['x y z vx vy vz',{id:'tag'},null]
  ]){
    const columns='tag element '+keys;
    const text='ITEM: UNITS\nmetal\nITEM: TIMESTEP\n0\nITEM: NUMBER OF ATOMS\n1\nITEM: BOX BOUNDS pp pp pp\n0 12\n0 12\n0 12\nITEM: ATOMS '+columns+'\n1 Si '+keys.split(' ').map(()=>1).join(' ')+'\n';
    const dumpMappings=[{header:dumpColumnKey(columns.split(' ')),mode:'wrapped',position:['x','y','z'],id:'tag',...role}];
    for(const src of [parseStructure(text,'lammps-dump',{dumpMappings}),await openMdStream({...byteReader(text),format:'lammps-dump',dumpMappings})]){
      const [atom]=(await src.getFrame(0)).atoms;
      assert.deepEqual(atom.position,[1,1,1]);
      if(skip)assert.equal(atom[skip],undefined,keys+' must not be read as '+skip);
      else assert.deepEqual(atom.velocity,[1,1,1]);
    }
  }
});
