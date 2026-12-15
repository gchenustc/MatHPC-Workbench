import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCif, writeCif} from '../web/structure/vasp.mjs';
import {parseStructure, exportWorkbenchStructure} from '../web/structure/index.mjs';
import {writePdb} from '../web/structure/pdb.mjs';
import {structurePreflight} from '../web/structure/structure-preflight.mjs';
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

// Synthetic, hand-checkable 5 Å cells. These are parser/geometry tests, not experimental structures.
const p1 = "_space_group_name_H-M_alt 'P 1'";
test('P1: periodic coincidences are disclosed without folding or dropping source coordinates', () => {
    const cases = [
        ['Si1 Si 0 0 0','O1 O 1 0 0'],
        ['Si1 Si .5 .5 .5','O1 O -.5 1.5 .5'],
        ['Si1 Si .9999995 0 0','O1 O .0000005 0 0']
    ];
    for (const sites of cases) for (const operations of [[],['x,y,z']]) {
        const source = parseStructure(cif({group:p1,operations,sites}), 'cif');
        const frame = source.getFrame(0);
        assert.deepEqual(fractional(frame),sites.map(row => row.split(' ').slice(2).map(Number)));
        assert.ok(source.warnings.some(w => /周期.*重合/.test(w)));
        assert.deepEqual(frame.warnings, source.warnings);
        for (const format of ['poscar','cp2k','xyz','extxyz']) {
            const out = exportWorkbenchStructure(frame,format,{precision:10});
            assert.equal(out.warnings.filter(w => /周期.*重合/.test(w)).length,1);
        }
    }
    const frame = parseCif(cif({group:p1,sites:['Si1 Si .5 .5 .5','O1 O 1.500003 .5 .5']})).getFrame(0);
    assert.ok(!frame.warnings.some(w => /重合/.test(w)));
    assert.deepEqual(fractional(frame),[[.5,.5,.5],[1.500003,.5,.5]]);
});

test('explicit missing CIF occupancies stay unresolved; only warned coordinate exports are allowed', () => {
    for (const marker of ['?','.']) {
        const input = cif({group:p1,extraColumns:['_atom_site_occupancy'],sites:['Si1 Si 0 0 0 1','O1 O .5 .5 .5 '+marker]});
        const source = parseStructure(input,'cif');
        assert.ok(source.warnings.some(w => /占有率.*未知/.test(w)));
        // IndexedDB session drafts use structured cloning, not a derived structure export.
        const frame = structuredClone(source.getFrame(0));
        assert.deepEqual(frame.atoms.map(atom=>atom.occupancy),[undefined,null]);
        for (const format of ['poscar','cif','pdb','cp2k','lammps-data']) {
            assert.throws(() => exportWorkbenchStructure(frame,format,{precision:10}),/占有率|占位|occupancy/i);
            assert.deepEqual(structurePreflight(frame,{format}).errors.find(x=>x.code==='occupancy')?.indices,[1]);
        }
        assert.throws(() => writePdb(frame),/占有率|occupancy/i);
        for (const format of ['xyz','extxyz']) {
            const out = exportWorkbenchStructure(frame,format);
            assert.ok(out.warnings.some(w=>w.includes('丢失占有率')));
            assert.equal(parseStructure(out.text,format).getFrame(0).atoms.length,2);
            assert.deepEqual(structurePreflight(frame,{format}).warnings.find(x=>x.code==='occupancy-loss')?.indices,[1]);
        }
        assert.equal(frame.atoms[1].occupancy,null);
    }
    const expanded = parseCif(cif({operations:['x,y,z','-x,-y,-z'],extraColumns:['_atom_site.occupancy'],
        sites:['Si1 Si 0 0 0 1','O1 O .25 .25 .25 ?']})).getFrame(0);
    assert.deepEqual(expanded.atoms.map(a=>a.occupancy),[undefined,null,null]);
    for (const raw of [cif({group:p1}),cif({group:p1,extraColumns:['_atom_site_occupancy'],sites:['Si1 Si 0 0 0 1.0']})]) {
        const frame=parseCif(raw).getFrame(0);
        assert.ok(!frame.warnings.some(w=>w.includes('占有率')));
        assert.ok(exportWorkbenchStructure(frame,'poscar').text);
        assert.ok(!exportWorkbenchStructure(frame,'xyz').warnings.some(w=>w.includes('占有率')));
    }
    assert.throws(()=>parseCif(cif({group:p1,extraColumns:['_atom_site_occupancy'],sites:['Si1 Si 0 0 0 .5']})),/Partial CIF site occupancy/);
});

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
