"""Write the fixed, weight-free MatterSim 5M tensor index.

The pinned checkpoint is digest-checked before FakeTensorMode reads metadata.
The 76 fixed basis coefficients are extracted from the pinned 1M fixture as
base64 text, without importing or executing that JavaScript module. Validation
uses weights_only=True and compares every indexed source span to its tensor.
"""
import argparse
import base64
import hashlib
import json
import re
import struct
from pathlib import Path

import torch
from torch._subclasses.fake_tensor import FakeTensorMode

ROOT = Path(__file__).resolve().parents[1]
CHECKPOINT_SHA256 = "e3df9fa708725e3d453140646c7d1838324b347a3d1214cf1440522146f872b5"
FIXTURE_FILE_SHA256 = "a9e197468c2244feb576d5bbe25cb31ae43f0755b615f1ffbda7185fefc7ab82"
FIXTURE_DATA_SHA256 = "d065566cebd4df89c333d8b0f8cc9c06378d9aa39644f8e2d4f0ff285427cb2c"
COEFFICIENT_SHA256 = "fc7fa2a17d9d7be0722a8cea8dd19a722b0286c56b39f5ac253da97a250754ff"
OUTPUT = ROOT / "web/structure/mattersim5-index.mjs"
FIXTURE = ROOT / "tools/fixtures/potentials/mattersim-weights.mjs"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fixture_coefficients():
    raw = FIXTURE.read_bytes()
    if hashlib.sha256(raw).hexdigest() != FIXTURE_FILE_SHA256:
        raise ValueError("Unexpected MatterSim fixture")
    text = raw.decode("ascii")
    pieces = re.findall(r"'([A-Za-z0-9+/=]+)'", text)
    if not pieces:
        raise ValueError("Fixture packed text missing")
    packed = base64.b64decode("".join(pieces), validate=True)
    if hashlib.sha256(packed).hexdigest() != FIXTURE_DATA_SHA256:
        raise ValueError("Unexpected decoded MatterSim fixture")
    # pack_mattersim emits 4+4+4+4+4+1+1 floats before coefficients.
    start = 22 * 4
    coefficients = packed[start:start + 76 * 4]
    if len(coefficients) != 76 * 4 or hashlib.sha256(coefficients).hexdigest() != COEFFICIENT_SHA256:
        raise ValueError("Unexpected fixed basis coefficients")
    return list(struct.unpack("<76f", coefficients)), coefficients


def ordered_names(model):
    names = ["rbf.dn", "rbf.en", "rbf.fnr_weights", "rbf.n_1_pi_cutoff", "rbf.n_2_pi_cutoff",
             "rbf.r_max", "sbf.factor", "normalizer.scale", "normalizer.shift"]

    def layer(name):
        names.append(name + ".linear.weight")
        if name + ".linear.bias" in model:
            names.append(name + ".linear.bias")

    def gate(name, depth):
        for branch in ("g", "sigma"):
            for i in range(depth):
                layer(f"{name}.{branch}.{i}")

    layer("atom_embedding.mlp.0")
    layer("edge_encoder.mlp.0")
    for i in range(4):
        prefix = f"graph_conv.{i}."
        layer(prefix + "three_body.atom_mlp")
        gate(prefix + "three_body.edge_gate_mlp", 1)
        for target in ("edge", "atom"):
            layer(prefix + "edge_layer_" + target)
            gate(prefix + "gated_mlp_" + target, 2)
    gate("final", 3)
    if set(names) != set(model) or len(names) != len(model):
        missing, extra = sorted(set(model) - set(names)), sorted(set(names) - set(model))
        raise ValueError(f"Unexpected tensor layout: missing={missing}, extra={extra}")
    return names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if digest(args.checkpoint) != CHECKPOINT_SHA256:
        parser.error("Unexpected MatterSim 5M checkpoint digest")

    with FakeTensorMode():
        checkpoint = torch.load(args.checkpoint, map_location="cpu", weights_only=True, mmap=True)
        spec = checkpoint["model_args"]
        if (spec.get("units") != 256 or spec.get("num_blocks") != 4 or spec.get("max_l") != 4 or
                spec.get("max_n") != 4 or spec.get("max_z") != 94 or spec.get("cutoff") != 5.0 or
                spec.get("threebody_cutoff") != 4.0):
            raise ValueError("Unexpected MatterSim 5M model configuration")
        model = checkpoint["model"]
        names = ordered_names(model)
        spans = []
        for name in names:
            tensor = model[name]
            if tensor.dtype != torch.float32 or tensor.storage_offset() or not tensor.is_contiguous():
                raise ValueError(f"Unexpected tensor layout for {name}")
            offset = tensor.untyped_storage()._checkpoint_offset
            count = tensor.numel()
            if offset % 4:
                raise ValueError(f"Unaligned tensor storage for {name}")
            spans.append([offset, count])

    coeff_values, coeff_raw = fixture_coefficients()
    source = args.checkpoint.read_bytes()
    out = bytearray()
    part_iter = iter(spans)
    float_count = 0
    indexed_parts = []
    with torch.serialization.safe_globals([]):
        checkpoint = torch.load(args.checkpoint, map_location="cpu", weights_only=True, mmap=True)
    model = checkpoint["model"]
    for name in names:
        offset, count = next(part_iter)
        span = source[offset:offset + count * 4]
        tensor = model[name]
        actual = tensor.contiguous().numpy().astype("<f4", copy=False).tobytes()
        if len(span) != count * 4 or span != actual:
            raise ValueError(f"Checkpoint span differs from tensor {name}")
        indexed_parts.append([offset, count])
        out.extend(span)
        float_count += count
        if name == "sbf.factor":
            # The fixture pack order places coefficients immediately after sbf.factor.
            indexed_parts.append(coeff_values)
            out.extend(coeff_raw)
            float_count += 76
    if not out or float_count != len(out) // 4:
        raise ValueError("Invalid packed length")
    packed_sha = hashlib.sha256(out).hexdigest()
    index = {"bytes": len(source), "sha256": CHECKPOINT_SHA256, "blockCount": 4, "units": 256,
             "parts": indexed_parts, "floats": float_count,
             "packedSha256": packed_sha}
    lines = ["// Generated by tools/index_mattersim5.py. Fixed checkpoint offsets, no weights.",
             "// parts entries are [byteOffset,count] or the inline 76-value coefficient table.",
             "// MatterSim 5M. Microsoft MIT license. See THIRD_PARTY_NOTICES.md.",
             "export const matter5Index=" + json.dumps(index, separators=(",", ":")) + ";", ""]
    args.output.write_text("\n".join(lines), encoding="ascii", newline="\n")
    print(f"{len(spans)} tensor spans, {float_count} float32 values, packed SHA-256 {packed_sha}")


if __name__ == "__main__":
    main()
