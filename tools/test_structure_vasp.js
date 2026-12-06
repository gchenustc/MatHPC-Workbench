// Node-only parser checks: node tools/test_structure_vasp.js (Node 18+).
// Fixtures are synthetic; this tests current parser modules without browser/deploy steps.
const assert = require('node:assert/strict');

(async () => {
    const vasp = await import('../web/structure/vasp.mjs');
    assert.equal(typeof vasp.parseVasp, 'function', 'parseVasp should be exported');

    const poscar = [
        'Synthetic SiO2 POSCAR', '2.0',
        '1 0 0', '0 1 0', '0 0 1',
        'Si O', '1 1', 'Selective dynamics', 'Direct',
        '0.25 0.5 0.75 T F T', '0.5 0.5 0.5 F F F', ''
    ].join('\n');
    const parsedPoscar = vasp.parseVasp(poscar, 'poscar');
    assert.equal(parsedPoscar.count, 1);
    assert.equal(parsedPoscar.trajectory, false);
    const poscarFrame = parsedPoscar.getFrame(0);
    assert.deepEqual(poscarFrame.cell, [[2, 0, 0], [0, 2, 0], [0, 0, 2]]);
    assert.deepEqual(poscarFrame.atoms.map(a => a.element), ['Si', 'O']);
    assert.deepEqual(poscarFrame.atoms[0].position, [0.5, 1, 1.5]);
    assert.deepEqual(poscarFrame.atoms[0].movable, [true, false, true]);
    assert.deepEqual(poscarFrame.atoms[1].movable, [false, false, false]);

    // Three complete configurations; nonconsecutive VASP step identifiers are preserved.
    const xdatcar = [
        'Synthetic three-frame XDATCAR', '1.0', '8 0 0', '0 8 0', '0 0 8', 'Si O', '1 1',
        'Direct configuration= 4', '0.125 0.25 0.375', '0.625 0.5 0.375',
        'Direct configuration= 17', '0.375 0.5 0.25', '0.625 0.5 0.375',
        'Direct configuration= 29', '0.75 0.375 0.125', '0.625 0.5 0.375', ''
    ].join('\n');
    const trajectory = vasp.parseVasp(xdatcar, 'xdatcar');
    assert.equal(trajectory.count, 3);
    assert.equal(trajectory.trajectory, true);
    assert.deepEqual([0, 1, 2].map(i => trajectory.getFrame(i).step), [4, 17, 29]);
    assert.equal(trajectory.findStep('0017'), 1);
    assert.equal(trajectory.findStep('18'), -1);
    assert.equal(trajectory.findStep('1e1'), -1);
    assert.deepEqual(trajectory.getFrame(0).atoms[0].position, [1, 2, 3]);
    assert.deepEqual(trajectory.getFrame(1).atoms[0].position, [3, 4, 2]);
    assert.deepEqual(trajectory.getFrame(2).atoms[0].position, [6, 3, 1]);
    assert.throws(() => trajectory.getFrame(-1), RangeError);
    assert.throws(() => trajectory.getFrame(3), RangeError);

    // A truncated final configuration is ignored only if a complete frame precedes it.
    const truncatedText = xdatcar.replace('Direct configuration= 29\n0.75 0.375 0.125\n0.625 0.5 0.375', 'Direct configuration= 29\n0.75 0.375').replace(/\n$/, '');
    const truncated = vasp.parseVasp(truncatedText, 'xdatcar');
    assert.equal(truncated.count, 2);
    assert.ok(truncated.warnings.some(w => /incomplete final XDATCAR frame/i.test(w)));
    const repeatedTitle = 'Synthetic three-frame XDATCAR';
    const variable = vasp.parseVasp(xdatcar + [repeatedTitle, '2 3 4', '2 0 0', '1 2 0', '0 0 3', 'Si O', '1 1',
        'Cartesian configuration= 82', '1 1 1', '2 2 2'].join('\n'), 'xdatcar');
    assert.equal(variable.count, 4, 'a full last row need not have a newline');
    assert.deepEqual(variable.warnings, []);
    assert.equal(variable.getFrame(3).step, 82);
    assert.deepEqual(variable.getFrame(3).cell, [[4, 0, 0], [2, 6, 0], [0, 0, 12]]);
    assert.deepEqual(variable.getFrame(3).atoms[1].position, [4, 6, 8]);
    assert.deepEqual(variable.getFrame(0).cell, [[8, 0, 0], [0, 8, 0], [0, 0, 8]]);
    variable.getFrame(3).atoms[1].position[0] = -99;
    assert.equal(variable.getFrame(3).atoms[1].position[0], 4, 'materialization is independent');
    for (const [tail, context] of [
        [repeatedTitle + '\n2 3', /VASP scale at EOF/],
        [repeatedTitle + '\n2.0e-', /VASP scale at EOF/],
        ['Different title\n2 3 4\n2 0 0\n1 2', /lattice vector at EOF/],
        ['Different title\n2\n2 0 0\n0 2e+', /lattice vector at EOF/],
        ['Direct configuration= 29\n0 0 0\n1 2 3e+', /atom position at EOF/]
    ]) {
        const candidate = vasp.parseVasp(xdatcar + tail, 'xdatcar');
        assert.equal(candidate.count, 3);
        assert.equal(candidate.warnings.length, 1);
        assert.match(candidate.warnings[0], context);
    }
    for (const malformed of [
        'unknown title without scale', repeatedTitle + '\n2 3\n', repeatedTitle + '\n2 3 garbage',
        'Different title\n2 3 4\n2 0 0\n1 2\n', 'Different title\n2\n2 0 0\nnope',
        'Direct configuration= 4\n0 0 0\n1e999 1', 'Direct configuration= 4\n0 0 0\n1 2 nope'
    ]) assert.throws(() => vasp.parseVasp(xdatcar + malformed, 'xdatcar'));
    assert.throws(() => vasp.parseVasp(xdatcar.replace('Direct configuration= 4', 'Direct configuration= nope'), 'xdatcar'), /Invalid XDATCAR configuration marker/);
    assert.throws(() => vasp.parseVasp('bad', 'xdatcar'));
    assert.throws(() => vasp.parseVasp(poscar, 'unknown'), /Unsupported VASP format/);

    assert.equal(poscarFrame.units, 'angstrom');
    const cif = [
        'data_simple', '_cell_length_a 5', '_cell_length_b 5', '_cell_length_c 5',
        '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90',
        "_space_group_name_H-M_alt 'P 1'", 'loop_', '_atom_site_label', '_atom_site_type_symbol',
        '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', 'Si1 Si 0 0 0', 'O1 O 0.5 0.5 0.5', ''
    ].join('\n');
    const parsedCif = vasp.parseCif(cif);
    assert.equal(vasp.parseCif(cif.replace("_space_group_name_H-M_alt 'P 1'", '_space_group_IT_number 1')).count, 1);
    assert.throws(() => vasp.parseCif(cif.replace('loop_', '_space_group_IT_number 2\nloop_')), /conflicting CIF symmetry/i);
    assert.equal(parsedCif.count, 1);
    const cifFrame = parsedCif.getFrame(0);
    assert.deepEqual(cifFrame.atoms.map(a => a.element), ['Si', 'O']);
    assert.deepEqual(cifFrame.atoms[1].position, [2.5, 2.5, 2.5]);
    assert.ok(vasp.writeCif(cifFrame).includes('_space_group_name_H-M_alt'));
    assert.throws(() => vasp.parseCif(cif.replace("'P 1'", "'P 21/c'")), /P1|identity/i);
    assert.throws(() => vasp.parseCif(cif.replace("'P 1'", "'?'")), /symmetry|P1/i);
    assert.throws(() => vasp.parseCif(cif.replace('loop_', '_space_group_symop_operation_xyz'), /symmetry|operation/i));
    assert.throws(() => vasp.parseCif(cif.replace("_space_group_name_H-M_alt 'P 1'", '')), /explicitly declared/i);
    const partialCif = cif.replace('_atom_site_fract_z', '_atom_site_fract_z\n_atom_site_occupancy').replace('Si1 Si 0 0 0', 'Si1 Si 0 0 0 0.5').replace('O1 O 0.5 0.5 0.5', 'O1 O 0.5 0.5 0.5 1');
    assert.throws(() => vasp.parseCif(partialCif), /occupancy/i);
    assert.throws(() => vasp.writePoscar({...poscarFrame, origin:[1,0,0]}), /origin/i);
    assert.throws(() => vasp.writePoscar({...poscarFrame, pbc:[true,true,false]}), /periodicity/i);
    assert.throws(() => vasp.writeCif({...cifFrame, pbc:[true,true,false]}), /periodic/i);
    assert.throws(() => vasp.writeCif({...cifFrame, atoms:cifFrame.atoms.map(a=>({...a,movable:[true,false,true]}))}), /constraints/i);
    assert.throws(() => vasp.writeCif({...cifFrame, atoms:[...cifFrame.atoms,{id:3,element:'C',position:[1,1,1],occupancy:0.5}]}), /occupancy|disorder/i);
    const written = vasp.writePoscar(poscarFrame);
    const reparsed = vasp.parseVasp(written, 'poscar').getFrame(0);
    assert.deepEqual(reparsed.atoms.map(a => a.element), ['Si', 'O']);
    assert.deepEqual(reparsed.atoms.map(a => a.position), poscarFrame.atoms.map(a => a.position));
    const legacy = vasp.parseVasp(['VASP4', '1', '3 0 0', '0 3 0', '0 0 3', '1', 'Direct', '0 0 0'].join('\n'), 'poscar').getFrame(0);
    assert.equal(legacy.atoms[0].element, null);
    assert.throws(() => vasp.writePoscar(legacy), /unknown|unresolved/i);
})().catch(error => { console.error(error); process.exitCode = 1; });
