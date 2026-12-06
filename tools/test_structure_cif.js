import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCif, writeCif} from '../web/structure/vasp.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';

function cif({group = "_space_group.name_H-M_alt 'P -1'", beta = 90, operations = [],
    operationTag = '_space_group_symop.operation_xyz', sites = ['Si1 Si 0 0 0', 'O1 O 0.125 0.25 0.375'],
    siteColumns = ['_atom_site_label', '_atom_site_type_symbol'], extraColumns = []} = {}) {
    return ['data_fixture', '_cell_length_a 5', '_cell_length_b 5', '_cell_length_c 5',
        '_cell_angle_alpha 90', `_cell_angle_beta ${beta}`, '_cell_angle_gamma 90',
        ...(group ? [group] : []),
        ...(operations.length ? ['loop_', operationTag, ...operations.map(op => `'${op}'`)] : []),
        'loop_', ...siteColumns, '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z',
        ...extraColumns, ...sites, ''].join('\n');
}

function fractional(frame) {
    const {toFractional} = coordinateTransform(frame.cell, frame.origin);
    return frame.atoms.map(atom => toFractional(atom.position).map(n => Number(n.toFixed(9))));
}

test('inversion expands a general site, deduplicates a special site and round-trips as P1', () => {
    const input = cif({
        operations:['-x,-y,-z', 'x,y,z'],
        sites:['Si1 Si 0 0 0 1 2', 'O1 O 1.125 0.25 -0.625 2 1'],
        extraColumns:['_atom_site.site_symmetry_multiplicity', '_atom_site.site_symmetry_order']
    });
    const parsed = parseCif(input), frame = parsed.getFrame(0);
    assert.deepEqual(fractional(frame), [[0, 0, 0], [.125, .25, .375], [.875, .75, .625]]);
    assert.deepEqual(frame.atoms.map(a => [a.id, a.cifSite, a.cifOperation]), [[1,'Si1','2'], [2,'O1','2'], [3,'O1','1']]);
    assert.match(parsed.warnings[0], /P -1 对称展开.*2 个位点 → 3 个晶胞原子/);
    frame.atoms[2].position[0] = 0;
    assert.equal(parsed.getFrame(0).atoms[2].position[0], 4.375);
    const p1 = writeCif(parsed.getFrame(0));
    assert.match(p1, /_space_group_name_H-M_alt 'P 1'/);
    assert.deepEqual(fractional(parseCif(p1).getFrame(0)), fractional(parsed.getFrame(0)));
});

test('legacy operation syntax, monoclinic screw and glide, and label-based element lookup', () => {
    const input = cif({
        group:"_symmetry_space_group_name_H-M 'P 21/c'", beta:110,
        operationTag:'_symmetry_equiv_pos_as_xyz',
        operations:['x,y,z', '-x,-y,-z', '-x,1/2+y,1/2-z', 'x,1/2-y,1/2+z'],
        siteColumns:['_atom_site_label'],
        sites:['Cl1 0.1 0.2 0.3', 'Na2 0 0 0']
    }).replace("loop_\n_symmetry_equiv_pos_as_xyz", "loop_\n_symmetry_equiv_pos_site_id\n_symmetry_equiv_pos_as_xyz")
        .replace("'x,y,z'", "identity 'x,y,z'").replace("'-x,-y,-z'", "invert '-x,-y,-z'")
        .replace("'-x,1/2+y,1/2-z'", "screw '-x,1/2+y,1/2-z'").replace("'x,1/2-y,1/2+z'", "glide 'x,1/2-y,1/2+z'");
    const frame = parseCif(input + "loop_\n_citation_id\n_citation_title\nref '\u005fquoted_tag'\n").getFrame(0);
    assert.deepEqual(fractional(frame), [[.1,.2,.3],[.9,.8,.7],[.9,.7,.2],[.1,.3,.8],[0,0,0],[0,.5,.5]]);
    assert.deepEqual(frame.atoms.map(a => a.element), ['Cl','Cl','Cl','Cl','Na','Na']);
    assert.equal(frame.atoms[3].cifOperation, 'glide');
});

test('face-centred cubic NaCl expands two sites into eight conventional-cell atoms from 192 operations', () => {
    const permutations = ['xyz', 'xzy', 'yxz', 'yzx', 'zxy', 'zyx'];
    const translations = [['','',''], ['', '+1/2', '+1/2'], ['+1/2', '', '+1/2'], ['+1/2','+1/2','']];
    const operations = [];
    for (const axes of permutations) for (let signs = 0; signs < 8; signs++) for (const shift of translations) {
        operations.push([...axes].map((axis, i) => ((signs & (1 << i)) ? '-' : '') + axis + shift[i]).join(','));
    }
    const input = cif({group:"_space_group_name_H-M_alt 'Fm-3m'\n_space_group_IT_number 225",
        operations, sites:['Na1 Na1+ 0 0 0 4', 'Cl1 Cl- 0.5 0.5 0.5 4'],
        extraColumns:['_atom_site_site_symmetry_multiplicity']});
    const frame = parseCif(input).getFrame(0);
    assert.deepEqual(fractional(frame), [
        [0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0], [.5,.5,.5],[.5,0,0],[0,.5,0],[0,0,.5]
    ]);
    assert.deepEqual(frame.atoms.map(a => a.element), ['Na','Na','Na','Na','Cl','Cl','Cl','Cl']);
});

test('invalid operations fail before any geometry is returned', () => {
    assert.throws(() => parseCif(cif()), /complete symmetry operation list/);
    assert.throws(() => parseCif(cif({operations:['-x,-y,-z']})), /missing the identity/);
    assert.throws(() => parseCif(cif({operations:['x,y,z','x+1,y,z']})), /Duplicate CIF symmetry/);
    assert.throws(() => parseCif(cif({group:'', operations:['x,y,z','globalThis.alert(),y,z']})), /Unsupported CIF symmetry expression/);
    assert.throws(() => parseCif(cif({group:'', operations:['x,y,z','x,x,z']})), /determinant/);
    assert.throws(() => parseCif(cif({group:'', operations:['x,y,z','x+1/0,y,z']})), /denominator/);
    assert.throws(() => parseCif(cif({group:'', operations:['x,y,z','x+1/3,y,z']})), /not closed/);
    assert.throws(() => parseCif(cif({group:'', beta:110, operations:['x,y,z','y,x,z']})), /incompatible.*unit cell/);
    assert.throws(() => parseCif(cif({group:"_space_group_name_H-M_alt 'F m -3 m'",
        operations:['x,y,z','-x,-y,-z']})), /lattice-centring/);
    assert.throws(() => parseCif(cif({group:"_space_group_name_H-M_alt 'P 1'",
        operations:['x,y,z','-x,-y,-z']})), /declared P1/);
    assert.throws(() => parseCif(cif({group:"_space_group_name_H-M_alt 'P 21/c'\n_space_group.multiplicity 4",
        operations:['x,y,z','-x,-y,-z']})), /lists 2 operations but declares 4/);
});

test('coincident independent sites, occupancy, and incorrect multiplicities are rejected', () => {
    const operations = ['x,y,z','-x,-y,-z'];
    assert.throws(() => parseCif(cif({operations, sites:['O1 O .125 .25 .375', 'Na1 Na .875 .75 .625']})), /sites O1 and Na1 overlap/);
    assert.throws(() => parseCif(cif({operations, sites:['Cl1 Cl 0 0 0 2'],
        extraColumns:['_atom_site_site_symmetry_multiplicity']})), /declares multiplicity 2.*1 positions/);
    assert.throws(() => parseCif(cif({operations, sites:['Cl1 Cl 0 0 0 0.5'],
        extraColumns:['_atom_site_occupancy']})), /Partial CIF site occupancy/);
    assert.throws(() => parseCif(cif({operations, sites:['Cl1 Cl 0 0 0 1'],
        extraColumns:['_atom_site_disorder_group']})), /Disordered CIF site/);
    const frame = parseCif(cif({operations, sites:['Cl1 Cl .9999999 0 0 2 .'],
        extraColumns:['_atom_site_symmetry_multiplicity', '_atom_site_disorder_group']})).getFrame(0);
    assert.equal(frame.atoms.length, 1, 'wrapped special-position duplicates and legacy symmetry order');
});
