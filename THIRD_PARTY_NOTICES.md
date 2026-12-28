# 第三方组件

<a name="example-data"></a>

## 电子结构示例数据 / Electronic structure example data

「Multiwfn 示例」的水分子和苯酚二聚体结果来自 Multiwfn 3.8 开发版（2024 年 11 月 13 日）对随附示例的计算。三氟化氯 CHG 和聚炔 PQR 取自该版示例。示例为离线演示保留了所需表格、日志片段和小网格。工作台自行实现读取、匹配和显示，未包含 Multiwfn 可执行程序、源代码或原始波函数。

The water and phenol dimer examples contain selected results generated from example inputs with the 13 November 2024 development build of Multiwfn 3.8. The chlorine trifluoride CHG and polyyne PQR examples come from the accompanying examples. The offline data include selected tables, excerpts and small grids. Workbench implements the reader, atom matching and visualization independently. The distribution excludes the Multiwfn program, its source code and the original wavefunctions.

[示例来源与引用要求 / Source and citation instructions](https://www.umsyar.com/multiwfn/download.html)

1. Tian Lu and Feiwu Chen. “Multiwfn: A multifunctional wavefunction analyzer.” *Journal of Computational Chemistry* **33**, 580–592 (2012). [DOI 10.1002/jcc.22885](https://doi.org/10.1002/jcc.22885)
2. Tian Lu. “A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn.” *The Journal of Chemical Physics* **161**, 082503 (2024). [DOI 10.1063/5.0216272](https://doi.org/10.1063/5.0216272)

## 通用原子间势 / Interatomic potential

[NEP89 模型与数据 / Model and data](https://doi.org/10.5281/zenodo.19536370) · Ting Liang et al., [*Nature Computational Science* **6**, 789–801 (2026)](https://doi.org/10.1038/s43588-026-01009-6) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

NEP89 权重可按需下载，或从本地导入。下载源是本项目 v2.11.0 发布的固定转换文件 [`nep89-weights.mjs`](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.11.0/web/structure/nep89-weights.mjs)，同一文件也作为工具测试夹具保留。该文件含作者模型参数，不是合成权重。模型对应的作者 Zenodo 记录采用 CC BY 4.0。此许可不延伸到工作台源码。

NEP89 weights can be downloaded on demand or imported from a local file. The download source is the fixed converted file [`nep89-weights.mjs`](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.11.0/web/structure/nep89-weights.mjs) published with this project’s v2.11.0 release and retained as a tool test fixture. It contains the authors’ model parameters, not synthetic weights. The authors’ corresponding Zenodo record is licensed CC BY 4.0. That license does not extend to Workbench source code.

### MatterSim v1.0.0 1M

[Microsoft MatterSim](https://github.com/microsoft/mattersim/tree/65aab86a76f60bce5802f749ca99d5b0dab81a0c) · [Model card](https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/MODEL_CARD.md) · [Yang et al. (2024)](https://arxiv.org/abs/2405.04967)

MatterSim v1.0.0 1M 权重可按需下载，或从本地导入。下载源是本项目 v2.11.0 发布的固定转换文件 [`mattersim-weights.mjs`](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.11.0/web/structure/mattersim-weights.mjs)，也保留作工具测试夹具。它含上游检查点参数，不是合成权重。Microsoft MatterSim 仓库声明 MIT 许可。

MatterSim v1.0.0 1M weights can be downloaded on demand or imported locally. The download source is the fixed converted file [`mattersim-weights.mjs`](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.11.0/web/structure/mattersim-weights.mjs) published with this project’s v2.11.0 release and retained as a tool test fixture. It contains upstream checkpoint parameters, not synthetic weights. The Microsoft MatterSim repository states an MIT license.

Copyright (c) Microsoft Corporation.

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED *AS IS*, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

MatterSim 1M/5M 模型归属 Microsoft Research AI for Science 和 MatterSim 作者：Han Yang、Chenxi Hu、Yichi Zhou、Xixian Liu、Yu Shi、Jielan Li、Guanzhi Li、Zekun Chen、Shuizhou Chen、Claudio Zeni、Matthew Horton、Robert Pinsler、Andrew Fowler、Daniel Zügner、Tian Xie、Jake Smith、Lixin Sun、Qian Wang、Lingyu Kong、Chang Liu、Hongxia Hao、Ziheng Lu。引用 Yang 等，“MatterSim: A Deep Learning Atomistic Model Across Elements, Temperatures and Pressures,” *arXiv:2405.04967* (2024)。[固定版本模型卡](https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/MODEL_CARD.md) · [论文](https://arxiv.org/abs/2405.04967)

### MatterSim v1.0.0 5M

5M 检查点来自 Microsoft MatterSim 仓库固定版本的原始 [`mattersim-v1.0.0-5M.pth`](https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/pretrained_models/mattersim-v1.0.0-5M.pth)。工作台按需下载该 PTH，并使用固定索引重建模型参数；索引内含 76 个基函数系数，不包含权重。模型卡声明 MIT 许可。

The 5M checkpoint is Microsoft MatterSim’s original [`mattersim-v1.0.0-5M.pth`](https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/pretrained_models/mattersim-v1.0.0-5M.pth) at the pinned repository revision. Workbench downloads the PTH on demand and uses a fixed index to reconstruct model parameters. The index contains 76 basis coefficients and no weights. The model card states the MIT license.

### Tuga-FF v1

[Paper and model description](https://hub.valency.io/works/W_x3n3zjgb_v1) · [Upstream source](https://github.com/ppdebreuck/tuga-ff) · [MIT license for accompanying source](https://github.com/ppdebreuck/tuga-ff/blob/main/LICENSE)

The independent inference work targets the upstream Tuga-FF v1 pre-trained checkpoint and its `matpes-3d`, `matpes-all`, and `mp` fine-tuned variants. Obtain official weights on demand or import a local copy. The application ships without the checkpoint files. The accompanying MIT file applies to source code and is not by itself a license statement for model weights. Follow upstream terms for each checkpoint. The variants use OMat24 pre-training and fine-tuning on Materials Project/Alexandria data (`mp`), three-dimensional Alexandria-MatPES (`matpes-3d`), or the full Alexandria-MatPES set (`matpes-all`). Cite Pierre-Paul De Breuck, Thalis H. B. da Silva, Antoine Loew, Silvana Botti, and Miguel A. L. Marques, “Pressure-transferable universal machine-learning potentials: the WBM-MatPES benchmark and Tuga-FF,” [arXiv:2610.14891](https://arxiv.org/abs/2610.14891) (2026).

本机独立推理目标为上游 Tuga-FF v1 预训练权重，以及 `matpes-3d`、`matpes-all`、`mp` 微调模型。用户可按需获取官方权重或导入本地副本。应用包不含模型权重。随附 MIT 文件许可配套源码，不能单独作为模型权重许可声明；各检查点按上游条款使用。模型基于 OMat24 预训练，分别使用 Materials Project/Alexandria 数据（`mp`）、三维 Alexandria-MatPES（`matpes-3d`）或完整 Alexandria-MatPES（`matpes-all`）微调。引用 Pierre-Paul De Breuck、Thalis H. B. da Silva、Antoine Loew、Silvana Botti 和 Miguel A. L. Marques，“Pressure-transferable universal machine-learning potentials: the WBM-MatPES benchmark and Tuga-FF”，[arXiv:2610.14891](https://arxiv.org/abs/2610.14891) (2026)。

```text
MIT License

Copyright (c) 2026 Pierre-Paul De Breuck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Orb-v3 and OrbMol

[Orbital Materials `orb-models` source and Apache 2.0 license](https://github.com/orbital-materials/orb-models) · [Orb-v3 paper](https://arxiv.org/abs/2504.06231) · [OrbMol announcement and attribution](https://www.orbitalindustries.com/news/announcements/orbmol-extending-orb-to-molecular-systems)

The upstream models are Orb-v3 **Conservative Inf. MPA**, Orb-v3 **Conservative Inf. OMat**, and **OrbMol** (Orb-v3 Conservative OMol). Weights can be downloaded on demand or imported locally. `inf` is the upstream checkpoint name. The `orb-models` 0.5.5 configuration sets `max_num_neighbors=120`; Workbench uses the nearest 120 atoms within 6 Å. The Orb project states Apache License 2.0 for its models, code, and weights. Orb-v3 is attributed to Benjamin Rhodes, Sander Vandenhaute, Vaidotas Šimkus, James Gin, Jonathan Godwin, Tim Duignan, and Mark Neumann. OrbMol was primarily authored by Kareem Abdelmaqsoud during an internship at Orbital Materials and builds on Orb-v3 and OMol25.

上游模型为 Orb-v3 **Conservative Inf. MPA**、Orb-v3 **Conservative Inf. OMat** 和 **OrbMol**（Orb-v3 Conservative OMol）。权重可按需下载或从本地导入。`inf` 是上游检查点名称。`orb-models` 0.5.5 配置的 `max_num_neighbors=120`；工作台在 6 Å 内取最近 120 个原子。Orb 项目说明其模型、代码和权重采用 Apache License 2.0。Orb-v3 作者为 Benjamin Rhodes、Sander Vandenhaute、Vaidotas Šimkus、James Gin、Jonathan Godwin、Tim Duignan 和 Mark Neumann。OrbMol 主要作者为 Kareem Abdelmaqsoud，模型基于 Orb-v3 和 OMol25。

### MACE-MP-0 small

MACE-MP-0 small 是 ACEsuit 与 Materials Project 发布的 89 元素预训练模型，使用 MPTrj 数据和 PBE+U 参考计算。官方表列 small、medium、large 三种尺寸，模型许可为 MIT；small 检查点自 MACE >=0.3.6 起可用，属于上游发行且不随本源码包内置。参见 [MACE foundation-model 文档](https://mace-docs.readthedocs.io/en/latest/guide/foundation_models.html) 与 [模型仓库发行](https://github.com/ACEsuit/mace-mp/releases)。

MACE-MP-0 small is an 89-element pretrained model released by ACEsuit with the Materials Project. It uses MPTrj data and PBE+U reference calculations. The official table lists small, medium, and large sizes under the MIT license; the small checkpoint is available with MACE >=0.3.6 and is not bundled with this source package. See the [MACE foundation-model documentation](https://mace-docs.readthedocs.io/en/latest/guide/foundation_models.html) and [model releases](https://github.com/ACEsuit/mace-mp/releases).

### Other chooser-listed model releases / 其他选择器模型发行

The chooser also describes upstream models whose weights are not bundled in this source distribution:

- **MACE-MPA-0**: 89 elements, MPTrj+sAlex, PBE+U; the official table lists `medium-mpa-0` and MIT (MACE >=0.3.10). **MACE-OMAT-0 small**: OMAT, PBE+U/VASP 54; ASL. The upstream OMAT release includes a small checkpoint. **MACE-MATPES-PBE**: MatPES PBE checkpoint; ASL. The official table also lists an R2SCAN counterpart. Consult the [MACE foundation-model table](https://mace-docs.readthedocs.io/en/latest/guide/foundation_models.html), [MACE-MP releases](https://github.com/ACEsuit/mace-mp/releases), and [MACE foundations releases](https://github.com/ACEsuit/mace-foundations/releases).
- **CHGNet 0.3.0**: MPtrj-pretrained default checkpoint. The repository source is BSD-3-Clause; the cited upstream page does not state separate terms for pretrained weights. See the [0.3.0 source tag](https://github.com/CederGroupHub/chgnet/tree/V0.3.0), [project documentation](https://chgnet.lbl.gov/), and [model release record](https://zenodo.org/records/10032305).
- **OpenCSP-L6/L12/L24**: the paper describes about 1.5 million DFT configurations sampled over 0–100 GPa and models predicting energy, force, and virial; the suffixes denote 6, 12, and 24 interaction layers. The paper describes public availability but does not establish a specific weight license on its own. Verify the author repository terms before use or redistribution. See the [paper](https://doi.org/10.1038/s41524-026-02180-0) and its [AIS Square model catalog](https://www.aissquare.com/models?page=1&type=models).
- **DPA-3.3-1M and DPA-3.2-5M**: the model cards state CC BY 4.0 and multi-task OpenLAM V2 training. `OMat24` and `MPGen_OpenCSP` are branches of a shared model, not standalone OpenCSP-L checkpoints. DPA-3.2-5M has 24 layers and adds OpenCSP data; DPA-3.3-1M has 6 layers and adds CLAM and OC20mAds data. Check the selected branch and its observed element coverage. See the [DPA-3.3-1M card](https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M) and [DPA-3.2-5M card](https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M).

选择器还介绍以下上游模型；本源码发行包不包含其权重：

- **MACE-MPA-0**：89 元素、MPTrj+sAlex、PBE+U；官方表列 `medium-mpa-0`，许可为 MIT（MACE >=0.3.10）。**MACE-OMAT-0 small**：OMAT、PBE+U/VASP 54，许可为 ASL；上游 OMAT 发行包含 small 检查点。**MACE-MATPES-PBE**：MatPES PBE 检查点，许可为 ASL；官方表也列出 R2SCAN 对应模型。参见 [MACE 基础模型表](https://mace-docs.readthedocs.io/en/latest/guide/foundation_models.html)、[MACE-MP 发行](https://github.com/ACEsuit/mace-mp/releases)和 [MACE foundations 发行](https://github.com/ACEsuit/mace-foundations/releases)。
- **CHGNet 0.3.0**：默认的 MPtrj 预训练检查点。仓库源码采用 BSD-3-Clause；引用的上游页面未说明预训练权重的单独条款。参见 [0.3.0 源码标签](https://github.com/CederGroupHub/chgnet/tree/V0.3.0)、[项目说明](https://chgnet.lbl.gov/)和[模型发行记录](https://zenodo.org/records/10032305)。
- **OpenCSP-L6/L12/L24**：论文介绍约 150 万个 DFT 构型，采样范围为 0–100 GPa，并给出预测能量、力和 virial 的模型；后缀分别表示 6、12、24 个交互层。论文说明模型公开可用，但单靠论文无法确认权重的具体许可。使用或再分发前请核对作者仓库条款。参见[论文](https://doi.org/10.1038/s41524-026-02180-0)和其 [AIS Square 模型目录](https://www.aissquare.com/models?page=1&type=models)。
- **DPA-3.3-1M 和 DPA-3.2-5M**：模型卡标明 CC BY 4.0 和 OpenLAM V2 多任务训练。`OMat24`、`MPGen_OpenCSP` 是共享模型的任务分支，不是独立 OpenCSP-L 检查点。DPA-3.2-5M 为 24 层并加入 OpenCSP 数据；DPA-3.3-1M 为 6 层并加入 CLAM 和 OC20mAds 数据。请核对所选分支及其观测元素范围。参见 [DPA-3.3-1M 模型卡](https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M)和 [DPA-3.2-5M 模型卡](https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M)。

### Covalent radii / 共价半径

The application uses numeric covalent-radius values associated with ASE’s table. This cites the underlying data and does not copy ASE source code: Beatriz Cordero, Verónica Gómez, Ana E. Platero-Prats, Marc Revés, Jorge Echeverría, Eduard Cremades, Flavia Barragán, and Santiago Alvarez, “Covalent radii revisited,” *Dalton Transactions* **21**, 2832–2838 (2008), [DOI 10.1039/B801115J](https://doi.org/10.1039/B801115J).

程序使用 ASE 共价半径表对应的数值。此处引用数据来源，不复制 ASE 源码：Beatriz Cordero、Verónica Gómez、Ana E. Platero-Prats、Marc Revés、Jorge Echeverría、Eduard Cremades、Flavia Barragán 和 Santiago Alvarez，“Covalent radii revisited,” *Dalton Transactions* **21**, 2832–2838 (2008)，[DOI 10.1039/B801115J](https://doi.org/10.1039/B801115J)。

## 随附组件

本页记录本源码包中的第三方组件。组件的原始声明和许可随各自文件分发。本项目自身的授权条款由项目维护者另行决定。

| 组件 | 位置与许可 |
| --- | --- |
| mwiede JSch 0.2.24 | `lib/jsch.jar`。修订版 BSD，JAR 内含原始许可及随附组件声明。[项目与许可](https://github.com/mwiede/jsch) |
| Bouncy Castle 1.78.1 | `lib/bcprov.jar`。来自该 JAR 的许可文本随包提供。[官方网站](https://www.bouncycastle.org/) · [许可文本](docs/licenses/bouncycastle.txt) |
| xterm.js 及 Fit 扩展 | `web/vendor/xterm.js`、`xterm.css` 和 `addon-fit.js`。MIT。[官方网站](https://xtermjs.org/) · [许可文本](docs/licenses/xterm.txt) |
| PDF.js | `web/vendor/pdf*.mjs` 和相关 CSS。Apache 2.0。[官方网站](https://mozilla.github.io/pdf.js/) · [许可文本](docs/licenses/pdfjs.txt) |
| Spglib 2.8.0 空间群数据 | `web/structure/vendor/spglib/space-groups.mjs`，附 `COPYING`（BSD-3-Clause）。从官方 Hall 数据库生成 230 个空间群的 530 种设定；运行程序不需要安装 Python。 [官方源代码](https://github.com/spglib/spglib/tree/v2.8.0) · [数据库 API](https://spglib.readthedocs.io/en/v2.8.0/api/autodoc/spglib.spg.html) |
| Moyo | `web/structure/vendor/moyo/`。MIT 或 Apache 2.0，原始许可与 WASM 同目录分发。[官方网站](https://spglib.github.io/moyo/) |
| CP2K 9.1 输入目录 | `web/structure/cp2k-91-schema.json` 从 CP2K 9.1 XML 输入参考生成，用于输入导航和辅助校验。[官方网站](https://www.cp2k.org/) · [CP2K 9.1 输入参考](https://manual.cp2k.org/cp2k-9_1-branch/) |

桌面构建时由使用者提供 Electron Windows 运行时。Electron 许可和 Chromium 组件声明随原始发行包提供。VASP、CP2K、Multiwfn 和 LAMMPS 的可执行文件和用户计算数据均独立安装或取得。 [Electron 官方网站](https://www.electronjs.org/) · [Multiwfn 官方网站](https://www.umsyar.com/multiwfn/) · [LAMMPS 官方网站](https://www.lammps.org/) · [README 引用与致谢](README.zh-CN.md#引用与致谢)

## Windows installer · Windows 安装版

The Windows x64 installer uses [NSIS](https://nsis.sourceforge.io/) and the Modern UI 2 wizard. See the [NSIS license and component notices](https://nsis.sourceforge.io/License). The compiler is a build tool. The portable ZIP uses the Java runtime available on the host.

Setup includes the unmodified **Eclipse Temurin OpenJDK 21.0.13.1+2 Windows x64 HotSpot JRE** from [Eclipse Adoptium](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2). Its `NOTICE`, `release` and module notices are installed under `resources/app/runtime/jre`. See `legal/java.base/LICENSE` for GPL version 2 and the Classpath Exception, where applicable. [Corresponding OpenJDK source archive](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256) · [Temurin license bundle](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/Temurin-21.0.13.1_2-Windows-x64-licenses.zip) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/Temurin-21.0.13.1_2-Windows-x64-licenses.zip.sha256). Other components retain their own license terms.

Windows x64 安装包使用 [NSIS](https://nsis.sourceforge.io/) 和 Modern UI 2 向导。[NSIS 许可与组件说明](https://nsis.sourceforge.io/License)适用于安装器相关组件。便携 ZIP 使用本机 Java。

安装版附带 [Eclipse Adoptium 发布的 Temurin 21.0.13.1+2](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2) Windows x64 HotSpot JRE，保留未修改的运行时文件。安装目录的 `resources/app/runtime/jre` 下包含 `NOTICE`、`release` 和各模块许可。GPL 第 2 版及适用的 Classpath 例外见 `legal/java.base/LICENSE`。同一发行页提供[对应的 OpenJDK 源代码](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz)及[校验文件](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256)。另附 [Temurin 许可包](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/Temurin-21.0.13.1_2-Windows-x64-licenses.zip)及其 [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.11.0/Temurin-21.0.13.1_2-Windows-x64-licenses.zip.sha256)。其他组件沿用各自的许可。
