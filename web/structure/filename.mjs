// Default exports keep the source stem (e.g. XDATCAR-1.vasp). A recognized
// structural suffix identifies the output; otherwise preserve VASP and LAMMPS
// conventions such as XDATCAR.large, POSCAR.optimized and dump.production.
const formats=new Map([
    ['xdatcar','xdatcar'],['vasp','poscar'],['poscar','poscar'],['contcar','poscar'],
    ['cif','cif'],['pdb','pdb'],['ent','pdb'],['xyz','xyz'],['extxyz','xyz'],
    ['lammpstrj','lammps-dump'],['dump','lammps-dump'],
    ['data','lammps-data'],['lmp','lammps-data'],['lammps','lammps-data']
]);
export function detectStructure(path) {
    const name=String(path).split(/[\\/]/).pop().toLowerCase();
    if (/\.(?:gz|bz2|xz|zip|zst|7z)$/.test(name)) return '';
    const suffix=/\.([^.]+)$/.exec(name)?.[1];
    if (formats.has(suffix)) return formats.get(suffix);
    if (/^xdatcar(?:[._-].*)?$/.test(name)) return 'xdatcar';
    if (/^(?:poscar|contcar)(?:[._-].*)?$/.test(name)) return 'poscar';
    if (/^dump(?:[._-].*)?$/.test(name)) return 'lammps-dump';
    if (/^data\./.test(name)) return 'lammps-data';
    return '';
}
