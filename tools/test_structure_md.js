const assert = require('node:assert/strict');
const { test } = require('node:test');
const api = import('../web/structure/md.mjs');

test('workbench export does not turn unknown PBC or cross-basis partial masks into asserted metadata', async () => {
  const { exportStructure } = await import('../web/structure/index.mjs');
  const frame = {units:'angstrom', cell:[[4,0,0],[1,4,0],[0,0,4]], pbc:[true,true,true],
    atoms:[{id:1, element:'Si', position:[1,2,3], movable:[false,true,true]}, {id:2,element:'O',position:[0,0,0]}]};
  const unknown = {...frame,pbcKnown:[true,false,true]};
  assert.throws(() => exportStructure(unknown, 'extxyz'), /未知周期边界/);
  assert.match(exportStructure(unknown, 'xyz').text, /^2\n/);
  assert.throws(() => exportStructure(frame, 'extxyz', {constraintBasis:'lattice'}), /不同的坐标基/);
  assert.throws(() => exportStructure(frame, 'poscar', {constraintBasis:'cartesian'}), /不同的坐标基/);
  const vasp = exportStructure(frame, 'poscar', {constraintBasis:'lattice'});
  assert.match(vasp.text, /F T T/);
  assert.ok(vasp.warnings.some(w => /没有记录约束/.test(w)));
  assert.match(exportStructure({...frame,atoms:[{...frame.atoms[0],movable:[false,false,false]}]}, 'extxyz', {constraintBasis:'lattice'}).text, /F F F/);
});

function dump({ step = 0, box = 'pp ff pp\n-2 8\n0 12\n5 21', columns = 'id type xs ys zs', rows = ['1 2 .5 .25 .75'], n = rows.length } = {}) {
  return ['ITEM: TIMESTEP', step, 'ITEM: NUMBER OF ATOMS', n, `ITEM: BOX BOUNDS ${box}`, `ITEM: ATOMS ${columns}`, ...rows].join('\n') + '\n';
}

test('XYZ indexes complete frames; keeps blank comments and reports truncated tails', async () => {
  const { parseXyz } = await api;
  const parsed = parseXyz('\uFEFF2\r\n\r\nSi 1.2e-2 -2 3\r\nO 4 5 6\r\n\r\n1\r\nsecond\r\nC 7 8 9\r\n2\r\npartial\r\nH 0 0 0');
  assert.equal(parsed.format, 'xyz');
  assert.equal(parsed.units, 'angstrom');
  assert.equal(parsed.count, 2);
  assert.equal(parsed.trajectory, true);
  assert.deepEqual(parsed.getFrame(0).atoms, [
    { id: 1, element: 'Si', position: [0.012, -2, 3] },
    { id: 2, element: 'O', position: [4, 5, 6] },
  ]);
  assert.deepEqual(parsed.getFrame(1).origin, [0, 0, 0]);
  assert.equal(parsed.getFrame(1).cell, null);
  assert.deepEqual(parsed.getFrame(1).pbc, [false, false, false]);
  assert.match(parsed.warnings.join(' '), /incomplete trailing.*XYZ/i);
  assert.match(parsed.warnings.join(' '), /row IDs/i);
  assert.throws(() => parsed.getFrame(2), RangeError);
  assert.throws(() => parseXyz('2\npartial\nH 0 0 0'), /incomplete/i);
  assert.throws(() => parseXyz('1\nmalformed\nH NaN 0 1\n'), /Invalid Cartesian position/i);
  assert.throws(() => parseXyz('100001\nheader\n'), /atom per-frame limit/i);
});

test('ExtXYZ maps reordered Properties and round-trips geometry and per-atom metadata', async () => {
  const { parseXyz, writeXyz } = await api;
  const ext = '2\nLattice="2 0 0 1 3 0 -1 .5 4" Origin="-1 2 3" pbc="T F T" step=23 Units="\u00c5" title="demo title" Properties="id:I:1:force:R:3:pos:R:3:label:S:1:Z:I:1:type:I:1:move_mask:L:3"\n9007199254740993 1 2 3 1 4 6 "left edge" 8 2 T F T\n8 2 3 4 -2 3 4 O-3 14 1 F F T\n';
  const parsed = parseXyz(ext);
  const frame = parsed.getFrame(0);
  assert.equal(parsed.format, 'extxyz');
  assert.equal(parsed.units, 'angstrom');
  assert.equal(parsed.title, 'demo title');
  assert.equal(frame.step, 23);
  assert.deepEqual(frame.cell, [[2, 0, 0], [1, 3, 0], [-1, .5, 4]]);
  assert.deepEqual(frame.origin, [-1, 2, 3]);
  assert.deepEqual(frame.pbc, [true, false, true]);
  assert.deepEqual(frame.atoms[0],{id:'9007199254740993',element:'O',position:[1,4,6],label:'left edge',type:2,
    movable:[true,false,true],force:[1,2,3]});
  const exported = parseXyz(writeXyz(frame, 'extxyz')).getFrame(0);
  for (const field of ['atoms', 'cell', 'origin', 'pbc', 'step', 'title', 'units']) assert.deepEqual(exported[field], frame[field]);
  const plain = parseXyz(writeXyz(frame, 'xyz')).getFrame(0);
  assert.equal(plain.cell, null);
  assert.deepEqual(plain.atoms.map((a) => a.position), frame.atoms.map((a) => a.position));
  frame.atoms[0].position[0] = 99;
  frame.cell[0][0] = 99;
  assert.equal(parsed.getFrame(0).atoms[0].position[0], 1);
  assert.equal(parsed.getFrame(0).cell[0][0], 2);
});

test('LAMMPS dump reads each coordinate variant, retains stable IDs, and handles a tail', async () => {
  const { parseLammps } = await api;
  const common = { columns: 'c_v id type element xs ys zs', rows: ['9 10 2 O .5 .25 .75', '13 3 1 C .25 .5 .25'] };
  const a = dump(common);
  const b = dump({ ...common, step: 20, rows: [...common.rows].reverse() });
  const parsed = parseLammps('ITEM: UNITS\nmetal\nITEM: TIME\n0.1\n' + a + b + 'ITEM: TIMESTEP\n25\nITEM: NUMBER OF ATOMS\n');
  assert.equal(parsed.count, 2);
  assert.equal(parsed.trajectory, true);
  assert.equal(parsed.units, 'angstrom');
  assert.equal(parsed.sourceUnits, 'metal');
  assert.match(parsed.warnings.join(' '), /incomplete trailing.*dump/i);
  const frame = parsed.getFrame(0);
  assert.deepEqual(frame.cell, [[10, 0, 0], [0, 12, 0], [0, 0, 16]]);
  assert.deepEqual(frame.origin, [-2, 0, 5]);
  assert.deepEqual(frame.pbc, [true, false, true]);
  assert.deepEqual(frame.atoms, [
    { id: 3, type: 1, element: 'C', position: [.5, 6, 9] },
    { id: 10, type: 2, element: 'O', position: [3, 3, 17] },
  ]);
  assert.match(frame.losses.join(' '), /c_v/);
  assert.deepEqual(parsed.getFrame(1).atoms, frame.atoms);
  assert.equal(parsed.getFrame(1).step, 20);
  for (const [columns, row, expected] of [
    ['id x y z', '1 -3 4 5', [-3, 4, 5]],
    ['id xu yu zu', '1 -13 14 15', [-13, 14, 15]],
    ['id xsu ysu zsu', '1 -.5 1.25 2', [-7, 15, 37]],
    ['id x y z xu yu zu', '1 1 2 3 11 12 13', [11, 12, 13]],
  ]) assert.deepEqual(parseLammps(dump({ columns, rows: [row] })).getFrame(0).atoms[0].position, expected);
});

test('LAMMPS keeps exact mixed IDs, image coordinates and Fortran numbers through indexing and rereads', async () => {
  const { parseLammps } = await api;
  const columns = 'id element x y z ix iy iz vx vy vz fx fy fz c_value';
  const rows = ['+0009007199254740993', '+00013', '000', '0007', '9007199254740992'].map((id, i) =>
    [id, 'sI', '1.15D1', '-0', '.5d-2', i === 0 ? -2 : 0, 0, 0, '.4D+1', '2', '-2', i ? 'NaN' : '1D-4', 0, 3, '7d-1'].join('\t'));
  const source = parseLammps(('ITEM: UNITS\nmetal\n' + dump({ columns, rows })).replaceAll('\n', '\r\n'));
  const read = () => source.getFrame(0, { dumpFields: ['c_value'] }).atoms;
  const atoms = read();
  assert.deepEqual(atoms.map(a => a.id), [0, 7, 13, '9007199254740992', '9007199254740993']);
  assert.deepEqual(atoms[0].position, [11.5, -0, .005]);
  assert.deepEqual(atoms[0].unwrappedPosition, [11.5, 0, .005]);
  assert.notEqual(atoms[0].position, atoms[0].unwrappedPosition);
  assert.equal(atoms[0].force, undefined);
  const last = atoms.at(-1);
  assert.equal(last.element, 'Si');
  assert.deepEqual(last.imageFlags, [-2, 0, 0]);
  assert.deepEqual(last.unwrappedPosition, [-8.5, 0, .005]);
  assert.deepEqual(last.velocity, [4, 2, -2]);
  assert.deepEqual(last.force, [1e-4, 0, 3]);
  assert.deepEqual(last.dumpValues, [.7]);
  last.velocity[1] = 42;
  assert.deepEqual(read().at(-1).velocity, [4, 2, -2]);
});

test('LAMMPS validates all frames at index time and distinguishes malformed data from an unfinished row', async () => {
  const { parseLammps } = await api;
  const columns = 'id x y z ix iy iz';
  const frame = (row, box) => dump({ columns, rows: [row], box });
  const first = frame('1 1 2 3 0 0 0');
  for (const bad of ['0x1', 'NaN', '1_000', '1d+', '1e309']) {
    assert.throws(() => parseLammps(first + frame('1 ' + bad + ' 2 3 0 0 0')), /Line 20: Invalid position/);
  }
  assert.throws(() => parseLammps(first + frame('1 1 2 3 0 0 .5')), /Line 20: Invalid image flag/);
  assert.throws(() => parseLammps(first + frame('1 1 2 3 3 0 0', 'pp pp pp\n0 1e308\n0 12\n0 16')), /Line 20: Unwrapped position overflows/);
  assert.throws(() => parseLammps(first + frame('   ITEM: TIMESTEP')), /Line 20: Unexpected ITEM/);
  assert.throws(() => parseLammps(first + dump({columns, rows: ['1 0 0 0 0 0 0', '+01 1 1 1 0 0 0']})), /Line 21: Duplicate atom ID 1/);
  const short = first + frame('1 1 2 3 0');
  assert.throws(() => parseLammps(short), /Line 20: LAMMPS atom row has 5 columns/);
  const partial = parseLammps(short.trimEnd());
  assert.equal(partial.count, 1);
  assert.match(partial.warnings.join(' '), /Incomplete trailing LAMMPS dump frame at line 11/);
});

test('LAMMPS reconstructs restricted bounding extents and general triclinic vectors', async () => {
  const { parseLammps } = await api;
  const restricted = parseLammps(dump({ box: 'xy xz yz pp fs pp\n-5 10 2\n0 14 -3\n-1 7 4' })).getFrame(0);
  assert.deepEqual(restricted.origin, [-2, 0, -1]);
  assert.deepEqual(restricted.cell, [[10, 0, 0], [2, 10, 0], [-3, 4, 8]]);
  assert.deepEqual(restricted.atoms[0].position, [1.25, 5.5, 5]);
  const general = parseLammps(dump({ box: 'abc origin\n0 4 0 -1\n-5 2 0 2\n1 1 6 3' })).getFrame(0);
  assert.deepEqual(general.cell, [[0, 4, 0], [-5, 2, 0], [1, 1, 6]]);
  assert.deepEqual(general.origin, [-1, 2, 3]);
  assert.deepEqual(general.atoms[0].position, [-1.5, 5.25, 7.5]);
  assert.match(general.warnings.join(' '), /boundary flags/);
});

test('LAMMPS native/unknown units and LAMMPS-produced XYZ cannot be mislabeled as angstrom', async () => {
  const { parseLammps, parseXyz, writeXyz } = await api;
  for (const input of [dump(), 'ITEM: UNITS\nlj\n' + dump(), 'ITEM: UNITS\nnano\n' + dump()]) {
    const parsed = parseLammps(input, 'lammps-dump');
    assert.equal(parsed.units, 'native');
    assert.match(parsed.warnings.join(' '), /native units/);
    for (const format of ['xyz', 'extxyz']) assert.throws(() => writeXyz(parsed.getFrame(0), format), /angstrom length units/i);
  }
  assert.equal(parseXyz('1\nAtoms. Timestep: 20\n1 0 0 0\n').getFrame(0).units, 'native');
  assert.equal(parseXyz('1\nunits=bohr\nH 0 0 0\n').getFrame(0).units, 'native');
  assert.equal(parseXyz('1\nunits=angstrom\nH 0 0 0\n').getFrame(0).units, 'angstrom');
  const noId = parseLammps(dump({ columns: 'type x y z', rows: ['5 0 1 2'] })).getFrame(0);
  assert.deepEqual(noId.atoms, [{ id: 1, type: 5, element: 'X', position: [0, 1, 2] }]);
  assert.match(noId.warnings.join(' '), /no atom IDs/);
  assert.throws(() => parseLammps(dump({ rows: ['1 2 0 0 0', '+01 2 0 0 0'] })), /duplicate atom ID/i);
  assert.throws(() => parseLammps(dump({ columns: 'id x y zs', rows: ['1 0 0 0'] })), /complete.*triplet/);
});

test('PDB import and export retain crystallographic geometry, atom labels and bonds',async()=>{
  const {exportStructure,detectStructure,parseStructure}=await import('../web/structure/index.mjs');
  const frame={cell:[[9,0,0],[2,8,0],[1,1,7]],pbc:[true,true,true],units:'angstrom',
    atoms:[{id:9,element:'O',label:'O1',position:[1,2,3],temperature:12.5,occupancy:.85,movable:[false,true,true]},
      {id:12,element:'Si',position:[2,3,4]}],pdbBonds:[[9,12]]};
  assert.equal(detectStructure('snapshot.ENT'),'pdb');
  const saved=exportStructure(frame,'pdb',{precision:6});
  assert.equal(saved.extension,'.pdb');
  assert.equal(saved.review.length,3);
  assert.match(saved.text,/^CRYST1.+/m);
  assert.match(saved.text,/^CONECT    9   12/m);
  const restored=parseStructure(saved.text,'pdb').getFrame(0);
  assert.deepEqual(restored.atoms[0].position,[1,2,3]);
  assert.deepEqual([restored.atoms[0].id,restored.atoms[0].occupancy,restored.atoms[0].temperature],[9,.85,12.5]);
  assert.ok(Math.abs(restored.cell[2][2]-7)<.003);
  assert.deepEqual(restored.pdbBonds,[[9,12]]);
  const pdbAtom=saved.text.split('\n').find(line=>line.startsWith('HETATM'));
  const alternate=(serial,alt,occ)=>pdbAtom.slice(0,6)+String(serial).padStart(5)+pdbAtom.slice(11,16)+alt+
    pdbAtom.slice(17,54)+occ.padStart(6)+pdbAtom.slice(60);
  const poses='MODEL        1\n'+alternate(9,'A','.35')+'\n'+alternate(10,'B','.65')+'\nENDMDL\nMODEL        2\n'+pdbAtom+'\nENDMDL\n';
  const multi=parseStructure(poses,'pdb');
  assert.equal(multi.count,2); assert.equal(multi.getFrame(0).atoms[0].id,10);
  const crystal=exportStructure({...frame,atoms:frame.atoms.map(atom=>({...atom,occupancy:undefined}))},'cif',{allowConstraintLoss:true});
  assert.match(crystal.text,/_atom_site_B_iso_or_equiv/);
  assert.match(crystal.text,/^O1\s+/m);
  assert.equal(parseStructure(crystal.text,'cif').getFrame(0).atoms[0].temperature,12.5);
});
test('PDB retains connectivity after choosing the preferred atom conformation',async()=>{
  const {parsePdb,writePdb}=await import('../web/structure/pdb.mjs');
  const atoms=[{id:1,element:'O',position:[0,0,0],occupancy:.5,pdb:{name:' O  ',alt:'B'}},
    {id:2,element:'O',position:[.1,0,0],occupancy:.5,pdb:{name:' O  ',alt:'A'}},
    {id:3,element:'H',position:[1,0,0]}];
  const reread=parsePdb(writePdb({atoms,pdbBonds:[[1,3]]})).getFrame(0);
  assert.deepEqual(reread.atoms.map(atom=>atom.id),[2,3]);
  assert.deepEqual(reread.pdbBonds,[[2,3]]);
});

test('PDB export rejects a cell collapsed by the fixed CRYST1 precision',async()=>{
  const {writePdb}=await import('../web/structure/pdb.mjs');
  const atoms=[{id:1,element:'H',position:[0,0,0]}];
  assert.throws(()=>writePdb({atoms,cell:[[5,0,0],[5,.0001,0],[0,0,5]]}),/固定精度/);
});

test('LAMMPS data never outputs short type sections for sparse or partially documented types',async()=>{
  const {parseLammps,writeLammps,lammpsWritePlan}=await import('../web/structure/md.mjs');
  const base={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],lammps:true};
  const atom={id:1,type:4,element:'H',position:[1,1,1],mass:1,label:'hydrogen'};
  const sparse={...base,atoms:[atom]};
  assert.equal(lammpsWritePlan(sparse).masses,false);
  assert.equal(lammpsWritePlan(sparse).labels,false);
  const output=writeLammps(sparse);
  assert.doesNotMatch(output,/Masses|Atom Type Labels/);
  assert.equal(parseLammps(output,'lammps-data').getFrame(0).atoms[0].type,4);
  const partial={...base,atoms:[{...atom,type:1},{id:2,type:2,element:'He',position:[2,1,1]}]};
  assert.doesNotMatch(writeLammps(partial),/Masses/);
});

test('LAMMPS export checks printed box bounds when a nonzero origin is rounded',async()=>{
  const {parseLammps,writeLammps}=await api;
  const box={cell:[[.00051,0,0],[0,1,0],[0,0,1]],origin:[.00051,0,0],
    units:'angstrom',atoms:[{id:1,element:'H',position:[.0007,.5,.5],mass:1}]};
  assert.throws(()=>writeLammps(box,{precision:3}),/晶胞|精度/);
  const parsed=parseLammps(writeLammps(box,{precision:5}),'lammps-data').getFrame(0);
  assert.ok(Math.abs(parsed.cell[0][0]-.00051)<1e-10);
});

test('force and magnetic color values use source components and preserve the sign',async()=>{
  const {parseXyz,writeXyz}=await api;
  const {measuredAtomProperty}=await import('../web/structure/particle-analysis.mjs');
  const frame=parseXyz('2\nProperties=species:S:1:pos:R:3:forces:R:3:magmom:R:1 force_units="eV/Å" moment_units="μB"\nFe 0 0 0 3 4 0 -2\nO 1 0 0 0 0 0 .5\n').getFrame(0);
  assert.deepEqual([...measuredAtomProperty(frame,'force','norm').values],[5,0]);
  assert.equal(measuredAtomProperty(frame,'force').units,'eV/Å');
  assert.deepEqual([...measuredAtomProperty(frame,'moment','x').values],[-2,.5]);
  assert.deepEqual(parseXyz(writeXyz(frame,'extxyz')).getFrame(0).atoms,frame.atoms);
});
test('LAMMPS data handles explicit atom styles, bounds, labels and unsupported sections honestly', async () => {
  const {parseLammps,writeXyz,writeLammps}=await api;
  const body = `2 atoms\n2 atom types\n-2 8 xlo xhi\n0 10 ylo yhi\n-1 7 zlo zhi\n2 -3 4 xy xz yz\n\nAtom Type Labels\n\n1 Owet\n2 SiSurf\n\nMasses\n\n1 15.999 # O\n2 28.085\n\nAtoms # full\n\n19 1 Owet -0.2 1 2 3 0 0 1\n4 1 2 0.2 -1 2 3 0 0 0\n\nBonds\n\n1 1 19 4\n`;
  const parsed = parseLammps('Test data\n' + body, 'lammps-data');
  const frame = parsed.getFrame(0);
  assert.equal(parsed.count, 1);
  assert.equal(parsed.units, 'native');
  assert.equal(parsed.trajectory, false);
  assert.deepEqual(frame.origin, [-2, 0, -1]);
  assert.deepEqual(frame.cell, [[10, 0, 0], [2, 10, 0], [-3, 4, 8]]);
  assert.deepEqual(frame.pbc, [false, false, false]);
  assert.deepEqual(frame.atoms, [
    {id:19,element:'O',type:1,label:'Owet',position:[1,2,3],mass:15.999,charge:-.2,moleculeId:1,imageFlags:[0,0,1],
      unwrappedPosition:[-2,6,11]},
    {id:4,element:'X',type:2,label:'SiSurf',position:[-1,2,3],mass:28.085,charge:.2,moleculeId:1,imageFlags:[0,0,0],
      unwrappedPosition:[-1,2,3]},
  ]);
  assert.match(frame.losses.join(' '),/Bonds/);
  const full=parseLammps(writeLammps(frame),'lammps-data').getFrame(0);
  assert.deepEqual(full.atoms,frame.atoms);
  assert.equal(full.atomStyle,'full');
  assert.deepEqual(full.cell,frame.cell);
  assert.throws(() => writeXyz(frame, 'extxyz'), /not established/);
  assert.match(writeXyz(parseLammps('Test data\n# units: real\n' + body).getFrame(0), 'xyz'), /O 1 2 3/);
  assert.throws(() => parseLammps('test\n2 atoms\nAtoms # atomic\n\n1 1 0 0 0\n'), /contains 1 rows/);
  assert.throws(() => parseLammps('test\n1 atoms\nAtoms\n\n1 1 1 0 0 0\n'), /ambiguous/);
});

test('conflicting LAMMPS units are rejected within a frame and within a data header',async()=>{
  const {parseLammps}=await api;
  const units=x=>'ITEM: UNITS\n'+x+'\n';
  const time='ITEM: TIME\n0\n';
  const base='1 atoms\n1 atom types\n0 6 xlo xhi\n0 6 ylo yhi\n0 6 zlo zhi\n\nAtoms # atomic\n\n1 1 1 1 1\n';
  for(const [a,b] of [['real','metal'],['metal','real']]){
    for(const prefix of [units(a)+time+units(b),time+units(a)+units(b),units(a)+units(b)+time])
      assert.throws(()=>parseLammps(prefix+dump()),/conflicting.*unit/i);
    for(const header of ['# units '+a+' # units '+b,'units: '+a+' units='+b,
        'units: '+a+', units: '+b,'test\n# units '+a+';units='+b,'test\n# units '+a+' # units '+b])
      assert.throws(()=>parseLammps(header+'\n'+base,'lammps-data'),/conflicting.*unit/i);
    const parsed=parseLammps(units(a)+dump()+dump({step:1})+units(b)+dump({step:2})+dump({step:3}));
    assert.deepEqual([3,0,2,1].map(i=>parsed.getFrame(i).sourceUnits),[b,a,b,a]);
    assert.equal(parseLammps(units(a)+time+units(a.toUpperCase())+dump()).sourceUnits,a);
    assert.equal(parseLammps('# units '+a+' # units '+a+'\n'+base,'lammps-data').sourceUnits,a);
    for(const header of ['units '+a+'\n# units in '+a+'\n# units are '+a,
        '# units in '+a+'\n# units: '+a,'units = '+a+' # units are '+a,
        'data of 5 units from source\n# units '+a])
      assert.equal(parseLammps(header+'\n'+base,'lammps-data').sourceUnits,a);
    assert.throws(()=>parseLammps('data units '+a+' at t=1\n# units '+b+'\n'+base,'lammps-data'),/conflicting.*unit/i);
  }
});

test('ExtXYZ column and step declarations cannot disagree silently',async()=>{
  const {parseXyz}=await api;
  const a='Properties=species:S:1:pos:R:3:velocity:R:3';
  const b='PROPERTIES=species:S:1:velocity:R:3:pos:R:3';
  const xyz=h=>'1\n'+h+' velocity_units=Angstrom/ps\nSi 3 1 1 .003 0 0\n';
  for(const h of [a+' '+b,b+' '+a,a+' step=7 step=5',a+' step=5 timestep=7'])
    assert.throws(()=>parseXyz(xyz(h)),/conflict|duplicate/i);
  const frame=parseXyz(xyz(a+' step=5 timestep=005 Note="'+b+'"')).getFrame(0);
  assert.deepEqual([frame.step,frame.atoms[0].position,frame.atoms[0].velocity],[5,[3,1,1],[.003,0,0]]);
});
