# 2.5.8 validation references / 2.5.8 验证参考

## Public reference: silicon powder / 公开参考：硅粉末

[NIST SRM 640g, 27 February 2024](https://tsapps.nist.gov/srmext/certificates/640g.pdf) certifies the lattice parameter (Table 1, a = 0.5431109 nm) and gives non-certified computed peak positions (Table A1, λ = 0.15405929 nm). Independently compute d = a/√(h² + k² + l²) and 2θ = 2 asin(λ/(2d)); multiply by 180/π for degrees. The largest difference from the printed table is 0.000436° (422). The Workbench returned all 11 lines; its maximum difference from the independent angles in this check was below 10⁻⁸ degrees.

NIST 认证的是晶格常数，附表 A1 的线位置是非认证计算参考。下表按布拉格公式独立计算 11 条线，只对照峰位；不是实测谱线、强度、峰宽或物相鉴定结果。

| hkl | NIST printed 2θ (°) | Independent 2θ (°) |
| --- | ---: | ---: |
| 111 | 28.441 | 28.441385 |
| 220 | 47.301 | 47.301056 |
| 311 | 56.120 | 56.120305 |
| 400 | 69.127 | 69.127335 |
| 331 | 76.373 | 76.373180 |
| 422 | 88.026 | 88.026436 |
| 511 | 94.948 | 94.948301 |
| 440 | 106.703 | 106.703288 |
| 531 | 114.086 | 114.086206 |
| 620 | 127.537 | 127.536691 |
| 533 | 136.883 | 136.883423 |

## Ideal silicon coordination derived from a public lattice parameter

A separate check uses the [NIST SRM 640f lattice parameter](https://www.nist.gov/publications/certification-srm-640f-line-position-and-line-shape-standard-powder-diffraction), a = 5.431144 Å. In ideal diamond Si, the first two shell distances are √3a/4 and a/√2, with cumulative coordination 4 and 16. In the 7×7×7 conventional-cell repeat, all 2,744 sites meet these counts at the respective cutoffs. A cutoff 10⁻⁹ Å below each shell produces 0 and 4 neighbors, respectively. This independently checks geometric counts, not a measured RDF.

硅配位的参考来自公开晶格常数与理想金刚石结构的解析几何；所用超胞与阈值检查不是实测 RDF。

## Hand-computable and simulated fixtures / 可手算及模拟夹具

- XRD: θ = 20°, 40° becomes 2θ = 40°, 80° before import. Coordinates explicitly labeled θ, q or d cannot be read as unlabeled degrees. These are arithmetic checks, not experimental data.
- Periodic neighbors: along a 34 Å cell vector, x = 0.2 Å and x = 32.8 Å have a minimum-image distance of 1.4 Å. Exactly that cutoff includes the pair; genuinely longer separations remain excluded. This is not a measured RDF or diffusion validation.
- Occupancy: two sites in a P1 test cell, with one occupancy explicitly unknown, check that modeling does not silently produce an ordered calculation file. The fixture does not model a disordered material.
- Job and desktop states: LAMMPS and scheduler text, browser state and clipboard timing are synthetic. No live cluster submission, production filesystem transfer or clipboard content is used.

中文边界：周期盒配位、占位、作业和版本回执均用合成夹具。只核对读数和界面行为，不据此判断材料稳定性，也不能替代真实超算互操作验收。
