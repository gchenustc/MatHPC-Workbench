# Offline materials examples · 离线材料分析示例

**English** · [Full guide](https://gchenustc.github.io/MatHPC-Workbench/#en/elastic)

Open one folder at a time in **Local → Choose case folder**. The tables are synthetic fixtures created to demonstrate the interface. Values, species, projection quality and convergence indicators are illustrative. These examples contain no account details, executable jobs or licensed potentials.

| Folder | Open first | What you can verify |
| --- | --- | --- |
| [elastic](elastic/ELASTIC_TENSOR.in) | `ELASTIC_TENSOR.in` | [3D response](https://gchenustc.github.io/MatHPC-Workbench/#en/elastic-space). In GPa and XX YY ZZ YZ XZ XY order, load along X to get E ≈ 147.9661 GPa and a transverse shear range of 50–65 GPa. |
| [phonons](phonons/band.yaml) | `band.yaml`, then `band.follow.yaml` | [Trace branch](https://gchenustc.github.io/MatHPC-Workbench/#en/phonon-trace). Pick q point 25, track within points 18–34 and inspect the He contribution. |
| [cohp](cohp/COHPCAR.lobster) | `COHPCAR.lobster` with the other three files alongside it | [A/B comparison](https://gchenustc.github.io/MatHPC-Workbench/#en/cohp-ab). Bonds 11 and 17 are 1.5 Å long but have different translations. Compare A = 11,20 with B = 17,20 and change how the shared contact is treated. |

**简体中文** · [完整手册](https://gchenustc.github.io/MatHPC-Workbench/#zh/elastic)

在「本地 → 选择算例目录」中每次打开一个子目录。三个例子由合成测试数据生成，只供熟悉操作，数值、元素、投影质量及收敛标志均为示意。示例中没有账号信息、可执行作业或授权势文件。

| 子目录 | 先打开 | 可复核的结果 |
| --- | --- | --- |
| [elastic](elastic/ELASTIC_TENSOR.in) | `ELASTIC_TENSOR.in` | [三维方向图](https://gchenustc.github.io/MatHPC-Workbench/#zh/elastic-space)。选 GPa 和 XX YY ZZ YZ XZ XY 顺序，沿 X 加载，E 约为 147.9661 GPa，横向剪切模量范围为 50–65 GPa。 |
| [phonons](phonons/band.yaml) | 先看 `band.yaml`，再打开 `band.follow.yaml` | [分支追踪](https://gchenustc.github.io/MatHPC-Workbench/#zh/phonon-trace)。从第 25 个 q 点沿第 18–34 点追踪，查看 He 的贡献。 |
| [cohp](cohp/COHPCAR.lobster) | 保持四个文件同目录，打开 `COHPCAR.lobster` | [A/B 比较](https://gchenustc.github.io/MatHPC-Workbench/#zh/cohp-ab)。键 11 和 17 都长 1.5 Å，平移向量不同。比较 A = 11,20 与 B = 17,20，再切换共有键处理方式。 |
