import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSupercell, coordinateTransform, crystalLayer, mirrorAtomSample, moveAtom, periodicBoundaryImages, periodicDisplayRegion, resizeSupercell, transformCell, wrapPeriodic} from '../web/structure/geometry-edit.mjs';
import {parseLammps,writeLammps} from '../web/structure/md.mjs';

const cell = [[4, 0, 0], [2, 6, 0], [-1, 3, 8]];
const origin = [5, -7, 11];
const box = [[2, 0, 0], [0, 2, 0], [0, 0, 2]];

test('asymmetric supercell shifts its origin, repeats PDB connectivity, and keeps overlapping edits',()=>{
  const base={cell:box,origin,pbc:[true,false,false],atoms:[
    {id:1,element:'Si',position:[5.4,-7,11],movable:[false,false,false]},
    {id:2,element:'O',position:[6,-7,11]}],pdbBonds:[[1,2]]};
  const first=resizeSupercell(base,[[-1,3],[0,1],[0,1]],null,base);
  assert.equal(first.frame.atoms.length,8);
  assert.equal(first.frame.cell[0][0],8);
  assert.deepEqual(first.frame.origin,[3,-7,11]);
  assert.equal(first.frame.pdbBonds.length,4);
  assert.deepEqual(first.frame.atoms.slice(2,4).map(atom=>atom.id),[1,2]);
  const current={...first.frame,atoms:first.frame.atoms.filter(atom=>atom.id!==2).map(atom=>
    atom.id===1 ? {...atom,position:[5.7,-7,11]} : atom)};
  const resized=resizeSupercell(base,[[0,2],[0,1],[0,1]],first.expansion,current);
  assert.equal(resized.frame.atoms.length,3);
  assert.equal(resized.frame.atoms[0].id,1);
  approx(resized.frame.atoms[0].position,[5.7,-7,11]);
  assert.deepEqual(resized.frame.atoms[0].movable,[false,false,false]);
  assert.equal(base.atoms.length,2);
});

test('negative start keeps flagged LAMMPS coordinates equivalent for retained atomic IDs',()=>{
  const base={cell:box,origin:[0,0,0],pbc:[true,false,false],pbcKnown:[true,true,true],coordinateKind:'image',
    atoms:[{id:1,element:'Si',position:[0.5,0,0],imageFlags:[4,0,0],unwrappedPosition:[8.5,0,0]}]};
  const first=resizeSupercell(base,[[-1,3],[0,1],[0,1]],null,base);
  assert.deepEqual(first.frame.origin,[-2,0,0]);
  const atom=first.frame.atoms.find(atom=>atom.id===1);
  assert.deepEqual(atom.unwrappedPosition,[8.5,0,0]);
  const current={...first.frame,atoms:first.frame.atoms.map(item=>item.id===1 ? {...item,charge:.2} : item)};
  const resized=resizeSupercell(base,[[-1,1],[0,1],[0,1]],first.expansion,current);
  const retained=resized.frame.atoms.find(item=>item.id===1);
  assert.deepEqual(retained.unwrappedPosition,[8.5,0,0]);
  assert.equal(retained.charge,.2);
  assert.equal(retained.position[0]+retained.imageFlags[0]*resized.frame.cell[0][0],8.5);
});
function approx(actual, expected, tolerance = 2e-12) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= tolerance * Math.max(1, Math.abs(expected[i])),
    `component ${i}: ${value} differs from ${expected[i]}`));
}
function freeze(o) {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    Object.values(o).forEach(freeze);
  }
  return o;
}
function fixture(positions, extra = {}) {
  return freeze({cell, origin, pbc:[true, false, true], pbcKnown:[true, true, true], units:'native',
    step:5, lammps:true, warnings:['keep this'], atoms:positions.map((position, i) => ({
      id:i+1, element:'C', label:`atom ${i+1}`, type:'1', position, ...(i === 0 && {movable:[true, false, false]}),
    })), ...extra});
}

test('a skew-cell Miller plane uses the reciprocal normal, nonzero origin and inclusive signed bounds', () => {
  const lattice = [[4,0,0], [1,5,0], [0,0,20]], transform = coordinateTransform(lattice, origin);
  const frame = fixture([[0,0,0], [.5,.5,.5], [.6,.6,1.5], [.4,.6,-2]].map(transform.toCartesian), {cell:lattice});
  const indices = [1,-1,0];
  const layer = crystalLayer(frame, {indices, level:0, lower:0, upper:0});
  const diagonal = Math.SQRT1_2;
  approx(layer.normal, [diagonal,-diagonal,0]);
  approx([layer.spacing], [Math.sqrt(8)]);
  assert.deepEqual([...layer.matching], [0,1,2]);
  assert.equal(layer.polygon.length, 4);
  for (const point of layer.polygon) {
    const [u,v,w] = transform.toFractional(point);
    approx([u-v], [0]);
    assert.ok([u,v,w].every(n => n === 0 || n === 1));
  }
  assert.equal(layer.contains(transform.toCartesian([1.5,1.5,-.5])), true);
  assert.equal(layer.contains(transform.toCartesian([1.5,.5,-.5])), false);
  const signed = crystalLayer(frame, {indices, level:0, lower:-.2 * layer.spacing, upper:-.05});
  assert.deepEqual([...signed.matching], [3]);
});

test('Miller plane clipping handles six vertices, negative indices, boundary intersections and off-cell layers', () => {
  const frame = fixture([[5,0,0]], {cell:box, origin:[0,0,0]});
  const cut = (indices, level) => crystalLayer(frame, {indices, level, lower:0, upper:0});
  const central = cut([1,1,1], 1.5);
  assert.equal(central.polygon.length, 6);
  for (const [i, point] of central.polygon.entries()) {
    approx([point.reduce((sum,n) => sum+n, 0)], [3]);
    approx([Math.hypot(...point.map((n, j) => n - central.polygon[(i+1)%6][j]))], [Math.SQRT2]);
  }
  assert.equal(cut([1,1,1], 0).polygon.length, 1);
  assert.equal(cut([1,1,0], 0).polygon.length, 2);
  assert.equal(cut([-1,0,0], -1).polygon.length, 4);
  assert.equal(cut([1,0,0], 2.5).polygon.length, 0);
  assert.deepEqual([...cut([1,0,0], 2.5).matching], [0]);
  assert.equal(cut([2,0,0], 1).spacing, 1);
  assert.throws(() => cut([0,0,0], 1), /至少一个非零/);
  assert.throws(() => cut([2,.5,0], 1), /须为整数/);
  assert.throws(() => crystalLayer({...frame, cell:null}, {indices:[1,0,0], level:1, lower:0, upper:0}), /无法用于计算晶面/);
  assert.throws(() => crystalLayer(frame, {indices:[1,0,0], level:1, lower:1, upper:0}), /下限不能大于上限/);
});

test('diagonal supercell preserves a skew slab, origin and constraints while assigning distinct IDs', () => {
  const transform = coordinateTransform(cell, origin);
  const source = fixture([transform.toCartesian([1.25, .5, -0.25]), transform.toCartesian([.4, .6, 1.7])],
    {pbc:[true,true,false], units:'angstrom'});
  const {frame, wrapped} = buildSupercell(source, [2,2,1]);
  assert.equal(wrapped, 1);
  assert.deepEqual(frame.origin, origin);
  assert.deepEqual(frame.pbc, [true,true,false]);
  assert.deepEqual(frame.cell, [[8,0,0], [4,12,0], [-1,3,8]]);
  assert.equal(frame.atoms.length, 8);
  assert.equal(new Set(frame.atoms.map(atom => atom.id)).size, 8);
  const expanded = coordinateTransform(frame.cell, frame.origin);
  approx(expanded.toFractional(frame.atoms[0].position), [.125,.25,-.25]);
  approx(expanded.toFractional(frame.atoms[6].position), [.625,.75,-.25]);
  approx(expanded.toFractional(frame.atoms[7].position), [.7,.8,1.7]);
  assert.equal(frame.atoms.filter(atom => atom.movable).length, 4);
  assert.deepEqual(frame.atoms[6].movable, [true,false,false]);
  assert.notEqual(frame.atoms[6].movable, source.atoms[0].movable);
  assert.equal(frame.atoms[7].movable, undefined);
  assert.deepEqual(source.cell, cell);
  assert.equal(source.atoms.length, 2);
  assert.throws(() => buildSupercell(source, [1,1,2]), /已确认的周期轴/);
  assert.throws(() => buildSupercell({...source, pbcKnown:[true,false,true]}, [1,2,1]), /已确认的周期轴/);
  assert.throws(() => buildSupercell(source, [1.5,1,1]), /正整数/);
  assert.throws(() => buildSupercell(source, [50001,1,1]), /100,000/);
});

test('periodic wrapping changes LAMMPS image flags by the inverse lattice translation', () => {
  const source=freeze({cell:box,origin:[0,0,0],pbc:[true,false,true],pbcKnown:[true,true,true],lammps:true,
    atoms:[{id:1,element:'Si',position:[4.5,-1.25,-1.75],imageFlags:[2,-1,3],unwrappedPosition:[8.5,-3.25,4.25]}]});
  const {frame,moved}=wrapPeriodic(source);
  assert.equal(moved,1);
  assert.deepEqual(frame.atoms[0].position,[.5,-1.25,.25]);
  assert.deepEqual(frame.atoms[0].imageFlags,[4,-1,2]);
  assert.deepEqual(frame.atoms[0].unwrappedPosition,source.atoms[0].unwrappedPosition);
  assert.deepEqual(source.atoms[0].imageFlags,[2,-1,3]);
});

const flaggedBox=[[10,0,0],[0,10,0],[0,0,10]];
const flaggedFrame=freeze({cell:flaggedBox,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],
  units:'angstrom',lammps:true,coordinateKind:'image',
  atoms:[{id:1,element:'Si',type:1,position:[.5,2.5,3.5],imageFlags:[3,-1,0],unwrappedPosition:[30.5,-7.5,3.5]},
    {id:2,element:'O',type:2,position:[4,5,6],imageFlags:[-3,0,0],unwrappedPosition:[-26,5,6]}]});

test('LAMMPS cell edits keep the selected coordinate basis and update unwrapped coordinates', () => {
  const next=[[20,0,0],[0,8,0],[0,0,10]];
  const cartesian=transformCell(flaggedFrame,{cell:next,preserve:'cartesian'}).frame;
  assert.deepEqual(cartesian.atoms[0].position,[.5,2.5,3.5]);
  assert.deepEqual(cartesian.atoms[0].unwrappedPosition,[60.5,-5.5,3.5]);
  const fractional=transformCell(flaggedFrame,{cell:next,preserve:'fractional'}).frame;
  approx(fractional.atoms[0].position,[1,2,3.5]);
  approx(fractional.atoms[0].unwrappedPosition,[61,-6,3.5]);
  assert.deepEqual(fractional.atoms[0].imageFlags,[3,-1,0]);
  const moved=moveAtom(flaggedFrame,flaggedFrame.atoms[0],[1.5,2.5,3.5]);
  assert.deepEqual(moved.unwrappedPosition,[31.5,-7.5,3.5]);
  const {imageFlags,...legacy}=flaggedFrame.atoms[0];
  assert.deepEqual(moveAtom(flaggedFrame,legacy,[1.5,2.5,3.5]).imageFlags,[3,-1,0]);
  assert.deepEqual(flaggedFrame.atoms[0].unwrappedPosition,[30.5,-7.5,3.5]);
});

test('LAMMPS supercell keeps original IDs with their unwrapped coordinates and exports physical replicas', () => {
  const {frame}=buildSupercell(flaggedFrame,[2,1,1]);
  assert.deepEqual(frame.cell,[[20,0,0],[0,10,0],[0,0,10]]);
  assert.deepEqual(frame.atoms.map(a=>a.id),[1,2,3,4]);
  assert.deepEqual(frame.atoms.map(a=>a.position[0]),[10.5,14,.5,4]);
  assert.deepEqual(frame.atoms.map(a=>a.imageFlags),[[1,-1,0],[-2,0,0],[2,-1,0],[-1,0,0]]);
  assert.deepEqual(frame.atoms.map(a=>a.unwrappedPosition[0]),[30.5,-26,40.5,-16]);
  const reread=parseLammps(writeLammps(frame),'lammps-data').getFrame(0);
  assert.deepEqual(reread.atoms.map(a=>a.unwrappedPosition),frame.atoms.map(a=>a.unwrappedPosition));
  assert.deepEqual(flaggedFrame.atoms.map(a=>a.position[0]),[.5,4]);
});

test('a non-diagonal cell rebuild drops image flags tied to the previous lattice', async () => {
  const {matrixSupercell}=await import('../web/structure/surface-builder.mjs');
  const result=matrixSupercell(flaggedFrame,[[1,1,0],[0,1,0],[0,0,1]]).frame;
  assert.ok(result.atoms.every(atom=>!atom.imageFlags && !atom.unwrappedPosition));
  assert.deepEqual(flaggedFrame.atoms[0].imageFlags,[3,-1,0]);
});

test('LAMMPS dump flags survive conversion to data, and explicit unwrapped positions survive wrapping', () => {
  const dump=['ITEM: UNITS','metal','ITEM: TIMESTEP','0','ITEM: NUMBER OF ATOMS','1','ITEM: BOX BOUNDS pp pp pp',
    '0 10','0 10','0 10','ITEM: ATOMS id type element x y z ix iy iz','1 1 Si 0.5 2.5 3.5 3 -1 0',''].join('\n');
  const frame=parseLammps(dump,'lammps-dump').getFrame(0);
  assert.deepEqual(frame.atoms[0].imageFlags,[3,-1,0]);
  const reread=parseLammps(writeLammps(frame),'lammps-data').getFrame(0);
  assert.deepEqual(reread.atoms[0].unwrappedPosition,[30.5,-7.5,3.5]);
  const source={...frame,coordinateKind:'unwrapped',atoms:[{id:1,element:'Si',type:1,position:[30.5,-7.5,3.5]}]};
  const wrapped=wrapPeriodic(source).frame;
  assert.equal(wrapped.coordinateKind,'image');
  assert.deepEqual(wrapped.atoms[0].position,[.5,2.5,3.5]);
  assert.deepEqual(wrapped.atoms[0].imageFlags,[3,-1,0]);
  assert.deepEqual(wrapped.atoms[0].unwrappedPosition,source.atoms[0].position);
});

test('display periodic images are bounded translations and exclude the unknown and vacuum axes', () => {
  const source = fixture([origin], {pbc:[true,true,false], pbcKnown:[true,false,true]});
  const region=periodicDisplayRegion(source,[[-1,3],[-2,3],[-1,2]]);
  assert.deepEqual(region.counts,[4,1,1]);
  assert.equal(region.includePrimary,true);
  assert.deepEqual(region.images, [
    {shift:[-1,0,0], delta:[-4,0,0]}, {shift:[1,0,0], delta:[4,0,0]}, {shift:[2,0,0], delta:[8,0,0]}
  ]);
  assert.equal(periodicDisplayRegion(source,[[1,3],[0,1],[0,1]]).includePrimary,false);
  assert.throws(() => periodicDisplayRegion(source,[[2,1],[0,1],[0,1]]), /终点须大于起点/);
  assert.throws(() => periodicDisplayRegion(source,[[0,6],[0,6],[0,6]]), /125 个晶胞/);
  const dense = {...source, atoms:Array(6500), pbcKnown:[true,true,true]};
  const {images}=periodicDisplayRegion(dense,[[-1,2],[-1,2],[0,1]]);
  assert.equal(images.length,8);
  assert.ok(images.some(image => image.shift.join(',') === '1,1,0'));
  const sample = mirrorAtomSample(6500,images.length,null,0);
  assert.equal(sample.size,3000);
  assert.ok(sample.has(0));
  assert.ok([...sample].every(index => index >= 0 && index < 6500));
  const visible = new Set([21,45]);
  assert.equal(mirrorAtomSample(6500,images.length,visible,21),null);
  assert.equal(source.atoms.length, 1);
});

test('edge completion includes corners and threshold equality only at the outside of the displayed region',()=>{
  const box=[[10,0,0],[0,10,0],[0,0,10]];
  const frame={cell:box,origin:[0,0,0],pbc:[true,true,true],atoms:[{position:[0,0,0]},{position:[1,0,0]},{position:[1.01,5,5]}]};
  const region=periodicDisplayRegion(frame);
  const exact=periodicBoundaryImages(frame,region,'fractional',[null,null,null]);
  assert.equal(exact.count,10,'the corner has seven copies and the edge has three');
  assert.ok(exact.images.find(image=>String(image.shift)==='1,1,1').boundaryAtoms.has(0));
  const fractional=periodicBoundaryImages(frame,region,'fractional',[.1,0,0]);
  assert.deepEqual([...fractional.images.find(image=>String(image.shift)==='1,0,0').boundaryAtoms],[0,1]);
  const expanded=periodicDisplayRegion(frame,[[-1,3],[0,1],[0,1]]);
  const additions=periodicBoundaryImages(frame,expanded,'fractional',[.1,0,0]);
  assert.ok(additions.images.find(image=>String(image.shift)==='3,0,0').boundaryAtoms.has(1));
  assert.equal(additions.images.some(image=>String(image.shift)==='1,0,0'),false);
  const limited=periodicBoundaryImages(frame,region,'fractional',[.1,0,0],2);
  assert.equal(limited.count,2);
  assert.equal(limited.limited,true);
});

test('Cartesian thresholds use perpendicular face distance in tilted cells and ignore unconfirmed axes',()=>{
  const cell=[[4,0,0],[2,5,0],[0,0,7]],origin=[6,1,-3];
  const {toCartesian}=coordinateTransform(cell,origin);
  const frame={cell,origin,pbc:[true,true,true],pbcKnown:[true,false,true],atoms:[{position:toCartesian([.1,0,.5])}]};
  const region=periodicDisplayRegion(frame);
  assert.equal(periodicBoundaryImages(frame,region,'cartesian',[.37,10,0]).count,0);
  const result=periodicBoundaryImages(frame,region,'cartesian',[.38,10,0]);
  assert.deepEqual(result.images.map(({shift,delta})=>({shift,delta})),[{shift:[1,0,0],delta:[4,0,0]}]);
});

test('coordinateTransform uses row vectors and a copied nonzero origin for tilted cells', () => {
  const source = cell.map(row => [...row]);
  const offset = [...origin];
  const {toCartesian, toFractional} = coordinateTransform(source, offset);
  source[0][0] = 40;
  offset[0] = 0;
  const fractional = [-0.25, 0.5, 1.25], point = [3.75, -0.25, 21];
  approx(toCartesian(fractional), point);
  approx(toFractional(point), fractional);
  approx(toCartesian([0, 0, 0]), origin);
  approx(toFractional(origin), [0, 0, 0]);
  const rotated = coordinateTransform([[0, -3, 0], [0, 0, 4], [2, 0, 0]]);
  approx(rotated.toCartesian([0.5, -1, 0.25]), [0.5, -1.5, -4]);
  approx(rotated.toFractional([0.5, -1.5, -4]), [0.5, -1, 0.25]);
});

test('conversion rejects invalid vectors, singular/ill-conditioned cells, and nonfinite results', () => {
  for (const invalid of [null, [], [[4, 0, 0], [2, 6, 0], ['1', 3, 8]], [[1, 0, 0], , [0, 0, 1]]]) {
    assert.throws(() => coordinateTransform(invalid), /Invalid cell/);
  }
  assert.throws(() => coordinateTransform(cell, [1, 2, NaN]), /Origin.*finite/);
  assert.throws(() => coordinateTransform([[0, 0, 0], [0, 0, 0], [0, 0, 0]]), /Singular/);
  assert.throws(() => coordinateTransform([[1, 2, 3], [2, 4, 6], [0, 0, 1]]), /Singular/);
  assert.throws(() => coordinateTransform([[1, 0, 0], [1, 1e-12, 0], [0, 0, 1]]), /Ill-conditioned/);
  assert.throws(() => coordinateTransform([[1, 0, 0], [0, 1e-12, 0], [0, 0, 1]]), /Ill-conditioned/);
  const tx = coordinateTransform(box);
  assert.throws(() => tx.toCartesian([Infinity, 1, 0]), /Fractional position.*finite/);
  assert.throws(() => tx.toFractional([1, , 0]), /Cartesian position.*finite/);
  assert.throws(() => tx.toCartesian([Number.MAX_VALUE, 1, 0]), /Calculated Cartesian position.*finite/);
  assert.throws(() => coordinateTransform(cell.map(row => row.map(x => x * 1e-200))).toFractional([1e200, 0, 0]), /Calculated fractional position.*finite/);
});

test('coordinate conditioning is independent of uniform scale, and origin subtraction has an overflow fallback', () => {
  for (const scale of [1e-160, 1e160]) {
    const transform = coordinateTransform(cell.map(row => row.map(x => x * scale)));
    approx(transform.toFractional(transform.toCartesian([0.2, 0.5, 0.25])), [0.2, 0.5, 0.25]);
  }
  const extreme = coordinateTransform([[1e308, 0, 0], [0, 1e308, 0], [0, 0, 1e308]], [-1e308, 0, 0]);
  approx(extreme.toFractional([1e308, 0, 0]), [2, 0, 0]);
  approx(extreme.toCartesian([2, 0, 0]), [1e308, 0, 0]);
});

test('Cartesian cell edit supports adding a cell without moving atoms or touching PBC', () => {
  const old = fixture([[3, 4, 5]], {cell:null});
  const requestedCell = box.map(row => [...row]), requestedOrigin = [9, 8, 7];
  const {frame, moved} = transformCell(old, {cell:requestedCell, origin:requestedOrigin, preserve:'cartesian', pbc:[false, false, false]});
  assert.equal(moved, 0);
  assert.deepEqual(frame, {...old, cell:box, origin:[9, 8, 7]});
  assert.equal(frame.atoms, old.atoms);
  requestedCell[0][0] = 55;
  requestedOrigin[0] = 55;
  assert.deepEqual(frame.cell, box);
  assert.deepEqual(frame.origin, [9, 8, 7]);
});

test('fractional edit retains old fractional coordinates, metadata, masks, and unmoved atoms', () => {
  const original = coordinateTransform(cell, origin);
  const coords = [[1.25, -0.5, 0.75], [0, 0, 0]];
  const old = fixture(coords.map(original.toCartesian));
  const {frame, moved} = transformCell(old, {cell:box, preserve:'fractional'});
  assert.equal(moved, 1);
  assert.deepEqual(frame.origin, origin);
  assert.equal(frame.atoms[1], old.atoms[1]);
  approx(frame.atoms[0].position, [7.5, -8, 12.5]);
  assert.deepEqual(frame.atoms[0], {...old.atoms[0], position:frame.atoms[0].position});
  for (const key of ['pbc', 'pbcKnown', 'warnings', 'step', 'lammps', 'units']) assert.equal(frame[key], old[key]);
  assert.deepEqual(old.atoms.map(atom => atom.position), coords.map(original.toCartesian));
  assert.equal(transformCell(old, {cell, origin, preserve:'fractional'}).moved, 0);
  assert.equal(transformCell(old, {cell, origin:[6, -7, 11], preserve:'fractional'}).moved, 2);
});

test('cell edits require an explicit mode, a valid new cell, and a valid old cell for fractional preservation', () => {
  const old = fixture([[1, 2, 3]], {cell:null});
  assert.throws(() => transformCell(old, {cell:box}), /Preserve/);
  assert.throws(() => transformCell(old, {cell:box, preserve:'fractional'}), /Invalid cell/);
  assert.throws(() => transformCell(old, {cell:[], preserve:'cartesian'}), /Invalid cell/);
  assert.throws(() => transformCell(old, {cell:box, origin:null, preserve:'cartesian'}), /Origin/);
  assert.throws(() => transformCell({...old, cell:[[1, 0, 0], [1, 1e-15, 0], [0, 0, 1]]}, {cell:box, preserve:'fractional'}), /Ill-conditioned/);
  const valid = fixture([[Number.MAX_VALUE, 0, 0]], {cell:box, origin:[0, 0, 0]});
  assert.throws(() => transformCell(valid, {cell:[[4, 0, 0], [0, 4, 0], [0, 0, 4]], preserve:'fractional'}), /Calculated Cartesian position.*finite/);
  assert.equal(valid.atoms[0].position[0], Number.MAX_VALUE);
});

test('periodic wrap uses lattice translations only on known axes, with tilt and nonzero origin', () => {
  const tx = coordinateTransform(cell, origin);
  const old = fixture([[2.25, -1.75, -0.375], [0.25, 4, 2], [1, 1.5, -2.5], [0, 0, 0]].map(tx.toCartesian),
    {pbc:[true, false, true], pbcKnown:[true, true, false]});
  const {frame, moved} = wrapPeriodic(old);
  assert.equal(moved, 2);
  [[0.25, -1.75, -0.375], [0.25, 4, 2], [0, 1.5, -2.5], [0, 0, 0]].forEach((fractional, i) => {
    approx(tx.toFractional(frame.atoms[i].position), fractional);
  });
  approx(frame.atoms[0].position, old.atoms[0].position.map((x, i) => x - 2 * cell[0][i]));
  assert.equal(frame.atoms[0].movable, old.atoms[0].movable);
  assert.equal(frame.atoms[1], old.atoms[1]);
  assert.equal(frame.atoms[3], old.atoms[3]);
  assert.equal(frame.pbc, old.pbc);
  assert.equal(frame.pbcKnown, old.pbcKnown);
  assert.equal(wrapPeriodic(frame).frame, frame);
});

test('wrap maps exact integer faces to zero and does not churn already wrapped atoms', () => {
  const tilted = [[0.3, 0.1, 0.2], [0.1, 0.3, 0.1], [-0.1, 0.2, 0.4]];
  const offset = [0.8, -0.33, 0.25];
  const tx = coordinateTransform(tilted, offset);
  const before = [[1, 1, 1], [-1, -3, 2], [0, 0, 0], [1 - 1e-10, 1e-10, 0.5], [-0.125, 0.5, 1.25]];
  const old = fixture(before.map(tx.toCartesian), {cell:tilted, origin:offset, pbc:[true, true, true]});
  const {frame, moved} = wrapPeriodic(old);
  assert.equal(moved, 3);
  [[0, 0, 0], [0, 0, 0], before[2], before[3], [0.875, 0.5, 0.25]].forEach((fractional, i) => {
    approx(tx.toFractional(frame.atoms[i].position), fractional);
  });
  assert.equal(frame.atoms[3], old.atoms[3]);
  assert.deepEqual(wrapPeriodic(frame), {frame, moved:0});
});

test('skewed faces wrap in one pass without rounding away resolvable distant offsets', () => {
  const skewed = [[1, 0.9, 0.3], [1.001, 0.9, 0.3], [-0.1, 0.2, 0.8]];
  const offset = [0.19, -0.79, 1.11];
  const tx = coordinateTransform(skewed, offset);
  const old = fixture([tx.toCartesian([1, 1, 0.211])], {cell:skewed, origin:offset, pbc:[true, true, false]});
  const result = wrapPeriodic(old);
  approx(tx.toFractional(result.frame.atoms[0].position), [0, 0, 0.211]);
  assert.equal(result.moved, 1);
  assert.equal(wrapPeriodic(result.frame).moved, 0);

  const far = fixture([[2 * (1e9 - 2 ** -22), 0, 0]], {cell:box, origin:[0, 0, 0]});
  const wrapped = wrapPeriodic(far);
  approx(wrapped.frame.atoms[0].position, [2 * (1 - 2 ** -22), 0, 0]);
  assert.equal(wrapPeriodic(wrapped.frame).moved, 0);
});

test('unknown LAMMPS PBC is not inferred; wrapping only validates a needed cell', () => {
  const old = fixture([[4.5, 0, 0]], {pbcKnown:undefined, cell:null});
  assert.deepEqual(wrapPeriodic(old), {frame:old, moved:0});
  const explicit = {...old, pbcKnown:[true, false, false]};
  const noPeriod = {...explicit, pbc:['true', 1, false]};
  assert.deepEqual(wrapPeriodic(noPeriod), {frame:noPeriod, moved:0});
  assert.throws(() => wrapPeriodic(explicit), /Invalid cell/);
  assert.throws(() => wrapPeriodic({...explicit, cell:[[1, 0, 0], [1, 0, 0], [0, 0, 1]]}), /Singular/);
  const conventional = {...old, lammps:false, cell:box, origin:undefined};
  approx(wrapPeriodic(conventional).frame.atoms[0].position, [0.5, 0, 0]);
});

test('bulk commands reject nonfinite/sparse positions and enforce the inclusive 100000 atom cap', () => {
  const edit = frame => transformCell(frame, {cell:box, preserve:'cartesian'});
  const malformed = {...fixture([]), atoms:[{position:[0, NaN, 0]}]};
  assert.throws(() => edit(malformed), /Atom 1 position.*finite/);
  assert.throws(() => wrapPeriodic(malformed), /Atom 1 position.*finite/);
  assert.throws(() => wrapPeriodic({...malformed, atoms:new Array(1)}), /Atom 1 position.*finite/);
  const atom = freeze({position:[0, 0, 0]});
  const frame = {atoms:Array(100_000).fill(atom), cell:box, pbc:[true, true, true]};
  assert.equal(edit(frame).moved, 0);
  assert.equal(wrapPeriodic(frame).moved, 0);
  frame.atoms.push(atom);
  assert.throws(() => edit(frame), /100000 atoms/);
  assert.throws(() => wrapPeriodic(frame), /100000 atoms/);
});
