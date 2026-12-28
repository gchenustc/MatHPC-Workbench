"""Build the fixed DPA tensor index or calculate independent CPU reference data.

Use Python 3.12, CPU torch 2.8 and deepmd-kit 3.2.0b0. The latter is needed
only for --reference. Supply the unmodified CC BY 4.0 model files from
https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M and
https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M in that order.
Only the verified, pinned archives reach the restricted weights-only loader.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path

for name in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[name] = "1"

import torch
from torch._subclasses.fake_tensor import FakeTensorMode

SPECS = {
    "dpa33": (41612295, "36fe440c111108d60cda54aa7d3fccac743794de25abef4d49564b9fb896a55b", "Omat24", 6),
    "dpa32": (64800782, "876354744aeaae17b2639a6a690514470273784f2b4836280850f50cbb799165", "OMat24", 24),
}


def load(path, name, index):
    size, sha, _, _ = SPECS[name]
    if path.stat().st_size != size or hashlib.sha256(raw := path.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Expected original {name} file")
    state = torch.load(io.BytesIO(raw), map_location="cpu", weights_only=True)["model"]
    meta = None
    if index:
        with FakeTensorMode():
            meta = torch.load(io.BytesIO(raw), map_location="cpu", weights_only=True)["model"]
    return raw, state, meta


def layout(raw, state, meta, branch, dtype=torch.float32):
    prefix = f"model.{branch}.atomic_model."
    fields = {}
    for key, value in state.items():
        if not key.startswith(prefix):
            continue
        field = key[len(prefix):]
        if field.startswith("fitting_net.filter_layers._networks."):
            assert torch.equal(state[key.replace("._networks.", ".networks.")], value)
            continue
        # Constant statistics are represented by their scalar in the kernel.
        constant = {"out_std": 1., "fitting_net.bias_atom_e": 0.,
                    "descriptor.repflows.mean": 0., "descriptor.repflows.stddev": 0.3}
        if field in constant:
            assert (value == constant[field]).all()
            continue
        field = (field.removeprefix("descriptor.").removeprefix("repflows.")
                 .removeprefix("fitting_net.").replace("filter_layers.networks.0.layers.", "fit.")
                 .replace("_embedding.embedding.embedding_net.layers.0.matrix", "_embedding"))
        stride = value.element_size()
        pos = meta[key].untyped_storage()._checkpoint_offset + stride * value.storage_offset()
        assert value.dtype == dtype and value.is_contiguous(), field
        assert field not in fields and pos % stride == 0
        assert raw[pos:pos + stride * value.numel()] == value.numpy().tobytes()
        fields[field] = [pos, list(value.shape)]
    return fields


def compact(value):
    return json.dumps(value, separators=(",", ":"))


def write_index(path, data):
    lines = [
        "// Generated with tools/check_potential_dpa.py. Float32 offsets only, no weights.",
        "// DeepModeling Community, DPA-3.3-1M and DPA-3.2-5M (CC BY 4.0).",
        "// https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M",
        "// https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M",
        "const layouts={},indices={},elements={};",
        "function add(id,bytes,sha256,branch,symbols,shared,head){",
        "  indices[id]=Object.freeze({table:id,bytes,sha256,branch});",
        "  elements[id]=Object.freeze(symbols.split(' '));",
        "  layouts[id]=[...shared,...head];",
        "}",
    ]
    columns = None
    for name, (size, digest, omat, count) in SPECS.items():
        heads = data[name]
        shared = {key: value for key, value in heads[omat][0].items() if value == heads["MPGen_OpenCSP"][0][key]}
        layer_keys = [(key[9:], shape) for key, (_, shape) in shared.items() if key.startswith("layers.0.")]
        assert len(layer_keys) == 20
        if columns is None:
            columns = layer_keys
            lines += ["const columns=[", *[f"  {compact(item)}," for item in columns], "];",
                      "function layers(rows){",
                      "  return rows.flatMap((row,i)=>columns.map(([key,shape],j)=>['layers.'+i+'.'+key,row[j],shape]));",
                      "}"]
        assert columns == layer_keys
        lines.append(f"const {name}=[")
        for key, item in shared.items():
            if not key.startswith("layers."):
                lines.append(f"  {compact([key, *item])},")
        lines.append("  ...layers([")
        for layer in range(count):
            offsets = []
            for suffix, shape in columns:
                offset, actual = shared[f"layers.{layer}.{suffix}"]
                assert shape == actual
                offsets.append(offset)
            lines.append(f"    {compact(offsets)},")
        lines += ["  ])", "];"]
        for head, suffix in [(omat, "omat"), ("MPGen_OpenCSP", "csp")]:
            entries, symbols = heads[head]
            unique = [[key, *value] for key, value in entries.items() if key not in shared]
            lines += [f"add('{name}{suffix}',{size},'{digest}','{head}',",
                      f"  '{' '.join(symbols)}',{name},{compact(unique)});"]
    lines += ["export const dpaLayouts=Object.freeze(layouts);",
              "export const dpaIndices=Object.freeze(indices);",
              "export const dpaElements=id=>elements[id];"]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def reference(state, config, branch):
    from deepmd.pt.model.model import get_model

    symbols = config["type_map"]
    model = get_model(config)
    prefix = f"model.{branch}."
    model.load_state_dict({k[len(prefix):]: v for k, v in state.items() if k.startswith(prefix)}, strict=True)
    model.eval()
    # Cartesian Å. Nonorthogonal cells, repeated periodic images, separate
    # radial and angular switching regions, and nonperiodic interactions.
    cases = [
        ("sic", ["Si", "C"], [[0, 0, 0], [1.1, 1.19, 1.09]], [[0, 2.2, 2.2], [2.2, 0, 2.2], [2.2, 2.2, 0]]),
        ("fe", ["Fe"], [[0, 0, 0]], [[2.81, .06, 0], [0, 2.89, 0], [0, .03, 2.91]]),
        ("feo", ["Fe", "O", "Fe"], [[0, 0, 0], [1.9, .3, .2], [1.85, 2.18, .3]], [[4.9, .1, 0], [0, 5, .22], [0, .04, 5.1]]),
        ("open", ["Al", "O", "Si"], [[0, 0, 0], [2.04, -.1, .2], [5.31, .6, .5]], None),
        ("noangles", ["Si", "Si"], [[0, 0, 0], [5.2, .45, .3]], None),
    ]
    results = {}
    for key, elements, positions, cell in cases:
        box = torch.tensor(cell, dtype=torch.float64) if cell else None
        out = model(torch.tensor([positions], dtype=torch.float64),
                    torch.tensor([[symbols.index(e) for e in elements]], dtype=torch.long),
                    box=box.reshape(1, 9) if cell else None)
        stress = None
        if cell:
            stress = (-out["virial"].reshape(3, 3) / torch.linalg.det(box).abs()).tolist()
        results[key] = dict(elements=elements, positions=positions, cell=cell, energy=out["energy"].item(),
                            energies=out["atom_energy"].flatten().tolist(), forces=out["force"][0].tolist(),
                            stress=stress)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dpa33", type=Path)
    parser.add_argument("dpa32", type=Path)
    parser.add_argument("--index", type=Path)
    parser.add_argument("--reference", type=Path)
    args = parser.parse_args()
    if not (args.index or args.reference):
        parser.error("Specify --index and/or --reference")
    if args.reference:
        # The CPU tensor operations in the reference models need no compiled
        # DeePMD extensions. Suppress probing binaries built for other ABIs.
        import deepmd.env
        deepmd.env.SHARED_LIB_DIR = Path(__file__) / "no-native-ops"
    data, refs = {}, {}
    for name, (_, _, omat, _) in SPECS.items():
        raw, state, meta = load(getattr(args, name), name, args.index)
        models = state["_extra_state"]["model_params"]["model_dict"]
        data[name] = {}
        for head, suffix in [(omat, "omat"), ("MPGen_OpenCSP", "csp")]:
            config = models[head]
            if args.index:
                data[name][head] = (layout(raw, state, meta, head), config["info"]["observed_type"])
            if args.reference:
                refs[name + suffix] = reference(state, config, head)
    if args.index:
        write_index(args.index, data)
    if args.reference:
        args.reference.write_text(compact(refs) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
