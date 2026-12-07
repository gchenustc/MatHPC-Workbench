# 第三方组件

本页记录本源码包中的第三方组件。组件的原始声明和许可随各自文件分发。本项目自身的授权条款由项目维护者另行决定。

| 组件 | 位置与许可 |
| --- | --- |
| mwiede JSch 0.2.24 | `lib/jsch.jar`。修订版 BSD，JAR 内含原始许可及随附组件声明。[项目与许可](https://github.com/mwiede/jsch) |
| Bouncy Castle 1.78.1 | `lib/bcprov.jar`。来自该 JAR 的许可文本随包提供。[官方网站](https://www.bouncycastle.org/) · [许可文本](docs/licenses/bouncycastle.txt) |
| xterm.js 及 Fit 扩展 | `web/vendor/xterm.js`、`xterm.css` 和 `addon-fit.js`。MIT。[官方网站](https://xtermjs.org/) · [许可文本](docs/licenses/xterm.txt) |
| PDF.js | `web/vendor/pdf*.mjs` 和相关 CSS。Apache 2.0。[官方网站](https://mozilla.github.io/pdf.js/) · [许可文本](docs/licenses/pdfjs.txt) |
| Moyo | `web/structure/vendor/moyo/`。MIT 或 Apache 2.0，原始许可与 WASM 同目录分发。[官方网站](https://spglib.github.io/moyo/) |
| CP2K 9.1 输入目录 | `web/structure/cp2k-91-schema.json` 从 CP2K 9.1 XML 输入参考生成，用于输入导航和辅助校验。[官方网站](https://www.cp2k.org/) · [CP2K 9.1 输入参考](https://manual.cp2k.org/cp2k-9_1-branch/) |

桌面构建时由使用者提供 Electron Windows 运行时。Electron 许可和 Chromium 组件声明随原始发行包提供。VASP、CP2K、Multiwfn 和 LAMMPS 的可执行文件和用户计算数据均独立安装或取得。 [Electron 官方网站](https://www.electronjs.org/) · [Multiwfn 官方网站](https://www.umsyar.com/multiwfn/) · [LAMMPS 官方网站](https://www.lammps.org/) · [README 引用与致谢](README.zh-CN.md#引用与致谢)
