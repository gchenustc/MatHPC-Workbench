# Hermitian matrix experiment

**Decision on 2026-12-13 — stop at the prototype.** Keep the JavaScript solver in the desktop worker. This directory is a developer experiment. Neither Rust, the compiled module, the input files, nor this test runner are packaged. No additional Java service, RPC action, IPC channel, system compiler or browser plug-in is required by the product.

## Reproduce on Windows x64

Use Node.js, [Rust 1.92.0](https://forge.rust-lang.org/infra/other-installation-methods.html) with [wasm32-unknown-unknown](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html), and a clean Electron desktop build. The recorded runtime used Electron 33.2.0. Run the following in the repository root. The compiler is configurable through the PowerShell variable. The only network step is the first retrieval of the [public Phonopy examples](https://github.com/phonopy/phonopy/tree/6e54f0e6be4cd5430fb356c1e3095642c2c0fc17/example). The fixture preparer pins the upstream revision, converts text to Windows CRLF for reproducible bytes, verifies all 22 SHA-256 values and refuses to overwrite a modified input. Omit `--fetch` when inputs are already present.

```powershell
$compiler = "rustc"
node tools/wasm-matrix/prepare.mjs --fetch
& $compiler --edition 2021 --target wasm32-unknown-unknown --crate-type cdylib -C opt-level=3 -C lto=fat -C codegen-units=1 -C panic=abort -C strip=symbols tools/wasm-matrix/solver.rs -o build-install-local/wasm-matrix/solver.wasm
node --test tools/wasm-matrix/check.mjs
node tools/wasm-matrix/run.cjs build-desktop full
```

The last argument can be `smoke`, `verify` or `full`. A run writes a mode-specific JSON record and log under `build-install-local/wasm-matrix`. Preserve a copy before repeating a mode. The launcher copies the Electron runtime only, opens an isolated hidden window, serves allowlisted files on loopback, then removes its disposable profile. It never launches the production application, Java, SSH or a scientific solver. No site credentials or private calculation folders are needed.

## What is timed

- For each calculation, the renderer has the same input bytes in memory. The measured interval starts immediately before creating a dedicated module worker. It includes module loading, input requests and transfers, decoding, force collection or fitting, matrix assembly and solution, postprocessing, text exports, and transfer of the completed result. It excludes disk, network, plot rendering and saving files. Cache state is warmed. It does not measure a cold application launch.
- Three excluded warm-up pairs precede twelve measured pairs in alternating JS/Wasm then Wasm/JS order per case. P95 uses the nearest rank, hence the slowest of twelve. The separate ten-pair warm-worker pass and solver-only times are diagnostics. The Wasm timer includes copies to and from linear memory. Both engines use double precision, the same cyclic complex Jacobi scheme, relative stopping rule and iteration limit. Input matrices are row-major. Output modes are sorted by eigenvalue.
- The path has three 41-point segments with eigenvectors. The Γ-centered 10 × 10 × 10 mesh has 504 time-reversal representatives without eigenvectors. It produces Gaussian DOS and 101 temperature samples from 0 to 1000 K. These paths and meshes are test workloads, not convergence recommendations.
- Private memory is sampled separately in three pairs of fresh Windows renderers per case. The sampler targets 2 ms using [Electron process metrics](https://www.electronjs.org/docs/latest/api/structures/memory-info). The result includes the dedicated worker and renderer. Compare median sampled peak private KiB, not the allocation in linear memory alone. Idle, incremental peak, working set, sample count and maximum gaps are recorded. Brief peaks between samples may be missed. No forced garbage collection.
- Cancellation measures how soon the renderer releases the job by calling terminate during a mesh calculation. It also requires a successful new worker calculation. This is separate from OS memory reclamation. The heartbeat measures event-loop gaps in the hidden test renderer, not the frame rate of an interactive structure.

## Predefined acceptance criteria

The executable rules in [design.mjs](design.mjs) apply to every case. Every numerical, responsiveness and performance gate must pass. A JavaScript exception, missing case or incomplete result invalidates a run.

1. Across all eleven examples, sorted eigenvalue error divided by max(1, largest absolute reference eigenvalue), normalized eigenpair residual and orthogonality error must each be ≤ 1e-10. For eigenvalues clustered within 1e-8 of the same scale, the largest absolute entry of the projector difference must be ≤ 1e-6. This is invariant under phase and rotations within a degenerate eigenspace.
2. Frequencies outside ±1e-4 THz must agree to 1e-7 THz with the same sign. Near zero the tolerance is 1e-5 THz. Normalized thermal errors are limited to 1e-8 and absolute DOS ordinate and grid errors to 1e-5. The q coordinates, weights, included mode counts, negative-mode counts and export names must agree. Cancellation must return within 100 ms and the next job must finish.
3. Both the path and mesh for **each** heavy example (Al₂O₃ and anatase TiO₂) require at least 25% lower median end-to-end time or 25% lower median sampled peak private memory. All eight workloads, including Si and CaTiO₃, must keep median time within +10% or +2 ms, whichever is larger. P95 may grow by at most 20% or 8 ms, whichever is larger. Peak memory may grow by at most 10%.

## Initial result

On an AMD Ryzen 5 5600X with Windows x64 the 6,897 matrices covered 110,979 frequencies. There were no frequency or sign mismatches beyond tolerance. The largest normalized residual was 1.10 × 10⁻¹⁴. The four heavy cases below failed the performance gate. A faster eigenvector path alone is insufficient evidence for a production migration.

| Workload | JS median (ms) | Wasm median (ms) | JS peak (KiB) | Wasm peak (KiB) |
| --- | ---: | ---: | ---: | ---: |
| Al₂O₃ path | 244.68 | 211.37 | 54,788 | 52,788 |
| Al₂O₃ mesh | 502.34 | 612.49 | 50,568 | 54,540 |
| TiO₂ path | 281.63 | 250.54 | 59,548 | 60,544 |
| TiO₂ mesh | 683.29 | 843.67 | 54,072 | 54,400 |

Scope is limited to this solver, device, engine and workload. Desktop shell size is a separate question. No decision about porting the Java service follows from these numbers.
