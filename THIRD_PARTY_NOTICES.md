# 第三方组件

<a name="example-data"></a>

## 电子结构示例数据 / Electronic structure example data

「Multiwfn 示例」的水分子和苯酚二聚体结果来自 Multiwfn 3.8 开发版（2024 年 11 月 13 日）对随附示例的计算。三氟化氯 CHG 和聚炔 PQR 取自该版示例。示例为离线演示保留了所需表格、日志片段和小网格。工作台自行实现读取、匹配和显示，未包含 Multiwfn 可执行程序、源代码或原始波函数。

The water and phenol dimer examples contain selected results generated from example inputs with the 13 November 2024 development build of Multiwfn 3.8. The chlorine trifluoride CHG and polyyne PQR examples come from the accompanying examples. The offline data include selected tables, excerpts and small grids. Workbench implements the reader, atom matching and visualization independently. The distribution excludes the Multiwfn program, its source code and the original wavefunctions.

[示例来源与引用要求 / Source and citation instructions](https://www.umsyar.com/multiwfn/download.html)

1. Tian Lu and Feiwu Chen. “Multiwfn: A multifunctional wavefunction analyzer.” *Journal of Computational Chemistry* **33**, 580–592 (2012). [DOI 10.1002/jcc.22885](https://doi.org/10.1002/jcc.22885)
2. Tian Lu. “A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn.” *The Journal of Chemical Physics* **161**, 082503 (2024). [DOI 10.1063/5.0216272](https://doi.org/10.1063/5.0216272)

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

Setup includes the unmodified **Eclipse Temurin OpenJDK 21.0.13.1+2 Windows x64 HotSpot JRE** from [Eclipse Adoptium](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2). Its `NOTICE`, `release` and module notices are installed under `resources/app/runtime/jre`. See `legal/java.base/LICENSE` for GPL version 2 and the Classpath Exception, where applicable. [Corresponding OpenJDK source archive](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256) · [Temurin license bundle](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/Temurin-21.0.13.1_2-Windows-x64-licenses.zip) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/Temurin-21.0.13.1_2-Windows-x64-licenses.zip.sha256). Other components retain their own license terms.

Windows x64 安装包使用 [NSIS](https://nsis.sourceforge.io/) 和 Modern UI 2 向导。[NSIS 许可与组件说明](https://nsis.sourceforge.io/License)适用于安装器相关组件。便携 ZIP 使用本机 Java。

安装版附带 [Eclipse Adoptium 发布的 Temurin 21.0.13.1+2](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2) Windows x64 HotSpot JRE，保留未修改的运行时文件。安装目录的 `resources/app/runtime/jre` 下包含 `NOTICE`、`release` 和各模块许可。GPL 第 2 版及适用的 Classpath 例外见 `legal/java.base/LICENSE`。同一发行页提供[对应的 OpenJDK 源代码](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz)及[校验文件](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256)。另附 [Temurin 许可包](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/Temurin-21.0.13.1_2-Windows-x64-licenses.zip)及其 [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.8.1/Temurin-21.0.13.1_2-Windows-x64-licenses.zip.sha256)。其他组件沿用各自的许可。
