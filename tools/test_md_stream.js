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
    '2', 'Properties=species:S:1:pos:R:3:id:I:1 Lattice="4 0 0 0 5 0 0 0 6" pbc="T F T" step=19',
    'Si 0 0 0 10', 'O 1 2 3 20', ''
  ].join('\n');
  const source = byteReader(fixture);
  const parsed = await openMdStream({...source, format:'extxyz'});
  assert.equal(parsed.count, 1); const frame = await parsed.getFrame(0);
  assert.equal(frame.step, 19); assert.deepEqual(frame.pbc,[true,false,true]);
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
