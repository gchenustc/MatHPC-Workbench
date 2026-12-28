"""Optional independent readback. Requires NumPy, Node and xTB 6.8 with PTB.

An isolated water molecule follows a short GFN2 velocity-Verlet trajectory.
PTB provides a numerical polarizability at each geometry. This checks the
record formats and spectral arithmetic, not the accuracy of GFN2 or PTB.
No solver, downloaded data or user files are required in the application.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BOHR = 0.529177210903
DT = 0.25
N = 192
ENV = {**os.environ, "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"}


def sample(work):
    exe = shutil.which("xtb")
    if not exe:
        raise RuntimeError("Put xTB with PTB support on PATH.")
    mass = np.array([[15.999], [1.008], [1.008]]) * 1822.888486
    xyz = np.array([[0, 0, 0], [.9572, 0, 0], [-.24, .927, 0.]]) / BOHR
    xyz -= (xyz * mass).sum(0) / mass.sum()
    v = np.random.default_rng(262).normal(size=xyz.shape) / np.sqrt(mass)
    v -= (mass * v).sum(0) / mass.sum()
    inertia = np.eye(3) * (mass * xyz**2).sum() - xyz.T @ (mass * xyz)
    omega = np.linalg.solve(inertia, np.cross(xyz, mass * v).sum(0))
    v -= np.cross(omega, xyz)
    v *= np.sqrt(3 * 3.166811563e-6 * 300 / (mass * v**2).sum())
    dt = DT / .024188843265857
    trajectory, spectra, gaps, conserved = [], [], [], []

    def run(*args):
        out = subprocess.run([exe, "water.xyz", *args, "--norestart"], cwd=work,
                             capture_output=True, text=True, errors="replace", env=ENV,
                             timeout=35, check=True)
        return out.stdout

    for i in range(N):
        (work / "water.xyz").write_text("3\nwater\n" + "".join(
            atom + " " + " ".join(f"{x:.14f}" for x in pos) + "\n"
            for atom, pos in zip("OHH", xyz * BOHR)), encoding="ascii")
        out = run("--gfn", "2", "--grad", "--json", "--etemp", "300")
        # xTB may emit unescaped Windows separators in the invocation string.
        raw = (work / "xtbout.json").read_text(encoding="utf8")
        record = json.loads(re.sub(r'(?m)^\s*"program call":.*,$', '', raw))
        assert record["method"] == "GFN2-xTB"
        grad = (work / "gradient").read_text().strip().splitlines()[-4:-1]
        a = -np.array([line.replace("D", "E").split() for line in grad], dtype=float) / mass
        if i:
            v += .5 * a * dt
        conserved.append(record["total energy"] + .5 * (mass * v**2).sum())
        levels = record["orbital energies / eV"]
        occ = record["fractional occupation"]
        ef = float(re.findall(r"Fermi-level\s+\S+\s+Eh\s+(\S+)\s+eV", out)[-1])
        spectra.append(dict(T=300, Te=300, EF=ef, electrons=record["number of electrons"],
                            states=[[e, 2, o/2] for e, o in zip(levels, occ)]))
        gaps.append(record["HOMO-LUMO gap / eV"])
        tensor = run("--ptb", "--alpha").split("Numerical polarizability tensor:")[-1]
        mat = np.array([row.split()[1:] for row in tensor.splitlines()[2:5]], dtype=float)
        np.testing.assert_allclose(mat, mat.T, atol=1e-3)
        alpha = .5 * (mat + mat.T) * BOHR**3
        trajectory.append([*(np.array(record["dipole / a.u."]) * 2.541746473),
                           *alpha.diagonal(), alpha[0, 1], alpha[0, 2], alpha[1, 2]])
        v += .5 * a * dt
        xyz += dt * v
    assert np.ptp(conserved) < .0005, "Check trajectory stability"
    return np.array(trajectory), spectra, gaps, np.ptp(conserved)


def verify(values, records, gaps, drift):
    def block(label, data):
        return "@ " + label + " 300\n" + "\n".join(
            " ".join(map(str, (i * DT, *row))) for i, row in enumerate(data))

    data = json.dumps([records, block("dipole_D", values[:, :3]), block("alpha_A3", values[:, 3:])])
    code = """
import {electronic,optical} from './web/structure/potential-electronic.mjs';
import fs from 'node:fs';
const [states,dipole,alpha]=JSON.parse(fs.readFileSync(0,'utf8'));
const tables={},api={table(name){return tables[name]=[];}},notes=new Set();
electronic(JSON.stringify(states),{lower:-25,upper:25,intervals:500,sigma:.16,alignment:'fermi',occupationTol:.001},api,notes);
optical(dipole,{response:'dipole',window:'hann'},api,notes);
optical(alpha,{response:'raman',window:'hann'},api,notes);
console.log(JSON.stringify(tables));
"""
    out = subprocess.run(["node", "--input-type=module", "-e", code], cwd=ROOT, input=data,
                         text=True, capture_output=True, check=True, timeout=30)
    tables = json.loads(out.stdout)
    reported = np.array(tables["electronic_snapshots"])[:, -1]
    np.testing.assert_allclose(reported, gaps, atol=2e-8, rtol=0)
    dos = np.array(tables["electronic_dos"])
    assert abs(np.trapezoid(dos[:, 2], x=dos[:, 1]) - 12) < 1e-7
    nfft = 1 << (2*N-2).bit_length()
    window = np.hanning(N)
    freq = np.fft.rfftfreq(nfft, DT/1000)
    def power(x):
        amplitude = np.fft.rfft((x-x.mean()) * window, nfft)
        p = np.abs(amplitude)**2 * DT / (1000 * (window @ window))
        p[1:-1] *= 2
        return p

    mx, my, mz, xx, yy, zz, xy, xz, yz = values.T
    ir = (2*np.pi*freq)**2 * (power(mx) + power(my) + power(mz))
    iso = power((xx+yy+zz)/3)
    aniso = (power(xx-yy) + power(xx-zz) + power(yy-zz))/2 + 3*(power(xy)+power(xz)+power(yz))
    raman = 45*iso + 7*aniso
    for name, ref in [("infrared", ir), ("raman", raman)]:
        spectrum = np.array(tables[name])
        np.testing.assert_allclose(spectrum[:, 2], freq, atol=1e-10)
        np.testing.assert_allclose(spectrum[:, -1], ref, atol=np.max(ref)*1e-10, rtol=1e-8)
        print(name, len(ref), "bins, maximum absolute error", np.max(abs(spectrum[:, -1]-ref)))
    print("snapshots", len(records), "peak-to-peak energy variation / Eh", drift,
          "maximum orbital gap difference / eV", np.max(abs(reported-gaps)))


if __name__ == "__main__":
    with TemporaryDirectory(prefix="wb-electronic-") as tmp:
        verify(*sample(Path(tmp)))
