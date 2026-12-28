"""Optional cross-reader check. Requires Node, ASE, NumPy and pymatgen.

The ordinary Node suite needs none of the external readers. This script passes
a skew cell with noncontiguous species and nonzero velocities in memory only.
"""
import io
import json
from pathlib import Path
import subprocess

from ase import units
from ase.io import read
import numpy as np
from pymatgen.io.cp2k.inputs import Cp2kInput
from pymatgen.io.vasp.inputs import Poscar


GENERATE = r"""
import {outputStructure} from './web/structure/potential-output.mjs';
const elements=['Si','O','Si'],positions=[[.22,.37,.41],[2.76,1.41,1.85],[4.15,2.67,2.22]],velocities=[[.003,-.002,.001],[0,.002,-.0025],[-.004,.005,0]];
const frame={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell:[[6,0,0],[.5,6.2,0],[.1,-.2,5.8]],
  atoms:elements.map((element,i)=>({element,id:i+1,position:positions[i],velocity:velocities[i]}))};
const row={frame,index:0,modelId:'nep89',energy:-10,step:0,timeFs:0,forces:velocities.map(v=>v.map(x=>x*10))};
const p={rows:[row],models:[{id:'nep89',name:'NEP89'}],tables:{}};
const output={};
for(const type of ['extxyz','poscar','metal','real','cp2k','cif','pdb']){
  const data=['metal','real'].includes(type);
  output[type]=outputStructure(p,0,{level:'custom',format:data?'data':type,units:data?type:'metal',velocity:true,forces:true}).text;
}
console.log(JSON.stringify({output,elements,positions,velocities,cell:frame.cell}));
"""


def main():
    root = Path(__file__).resolve().parents[1]
    case = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-"], cwd=root, input=GENERATE.encode()
    ))
    files = case["output"]
    pos = np.array(case["positions"])
    speed = np.array(case["velocities"])
    cell = np.array(case["cell"])
    order = [0, 2, 1]
    check = np.testing.assert_allclose
    vasp = Poscar.from_str(files["poscar"])
    assert [e.symbol for e in vasp.structure.species] == ["Si", "Si", "O"]
    check(vasp.structure.cart_coords, pos[order], atol=1e-10)
    check(vasp.velocities, speed[order], atol=1e-12)
    print("VASP site order and velocities OK")
    for mode in ["metal", "real"]:
        atoms = read(io.StringIO(files[mode]), format="lammps-data", units=mode, atom_style="atomic")
        assert atoms.get_chemical_symbols() == case["elements"]
        check(atoms.cell, cell, atol=1e-10)
        check(atoms.positions, pos, atol=1e-10)
        check(atoms.get_velocities() * units.fs, speed, atol=1e-10)
        print("LAMMPS", mode, "OK")
    atoms = read(io.StringIO(files["extxyz"]), format="extxyz")
    check(atoms.positions, pos, atol=1e-10)
    check(atoms.arrays["velocity"], speed, atol=1e-12)
    check(atoms.get_forces(), speed * 10, atol=1e-12)
    print("ExtXYZ geometry, named velocity array and forces OK")
    cp2k = Cp2kInput.from_str("&SUBSYS\n" + files["cp2k"] + "\n&END SUBSYS\n")["SUBSYS"]
    check([cp2k["CELL"][k].values for k in "ABC"], cell, atol=1e-10)
    check([cp2k["COORD"]["Si"][0].values, cp2k["COORD"]["O"].values,
           cp2k["COORD"]["Si"][1].values], pos, atol=1e-10)
    values = [[float(key.name), *key.values] for key in cp2k["VELOCITY"].keywords.values()]
    check(np.array(values) * units.Bohr * units.fs / units.AUT, speed, atol=2e-10)
    print("CP2K SUBSYS cell, coordinates and atomic-unit velocities OK")
    for fmt, reader, tol in [("cif", "cif", 1e-8), ("pdb", "proteindatabank", .001)]:
        stream = io.BytesIO(files[fmt].encode("utf-8")) if fmt == "cif" else io.StringIO(files[fmt])
        atoms = read(stream, format=reader)
        assert atoms.get_chemical_symbols() == case["elements"]
        check(atoms.positions, pos, atol=tol)
        print(fmt.upper(), "positions OK")


if __name__ == "__main__":
    main()
