# RemoteDrive-Term 1.1.4 格式兼容性与防呆测试

测试基线为桌面版 1.1.4 和对应源码提交 `90fb5af47f24ed28d73c36aa0646fb14011d4a0a`。36 个定向案例覆盖合规编辑、文件拼接、断点续跑、打印频率变化、局部损坏、读写回环和轨迹分析防呆。30 项达到预期，6 项复现了当前版本的问题。判定依据包括实际字节读取、物理坐标、晶胞向量、原子顺序、约束标志、输出步号和匹配来源。

## 案例结果

| 测试区域 | 已通过的案例 | 实测结果 |
| --- | --- | --- |
| VASP POSCAR / XDATCAR | C01–C08、C35 | 保留选择性动力学标志。三轴缩放、负体积缩放及坐标手改保留正确几何。两个 POSCAR 直接拼接时拒绝并定位到多余数据行。XDATCAR 拼接支持后段晶胞和元素数目变化，流式读取与完整文本读取一致。未写完的尾帧被排除，非法中间坐标触发报错。两个真实 OUTCAR 合并后分段保留原有记录。 |
| XYZ / ExtXYZ | C09–C11 | 帧原子数、属性列顺序、晶胞、周期边界和约束可按帧读取。重复 ID、无效属性定义及奇异晶胞被拒绝。未建模的自定义列有提示。 |
| LAMMPS dump / data | C12–C15、C34 | 不同列顺序、重置步号、逐段单位、斜盒及镜像标志按对应帧读取。data 往返保留已验证的 ID、分子 ID、电荷、质量、坐标、速度和模拟盒。拓扑损失与未知周期边界有提示。重复 ID、缺坐标列、把两个 data 直接拼接，以及对未知边界直接做最小镜像 MSD，均被阻止。 |
| CIF 1.1 | C16–C17 | 大小写不同的标签、带不确定度的数值、跨行文本、引号和重排列可读回。多 data block、部分占有率和相互冲突的空间群声明均有明确拒绝。多 data block 与部分占有率属于 CIF 的合法写法，涉及当前单一有序结构导入边界。 |
| PDB | C18、C31 | 有闭合标记的多模型读回坐标和 CRYST1，替代构象按占有率选择。带 CP2K 步号注释的 PDB 轨迹在分析和工作台均排除了测试中的未写完末帧，重置的 MD 步号分段保留。普通 PDB 的两处边界问题见下表。 |
| CP2K 9.1 | C21–C22、C24–C27、C32、C36 | 保留含文件、变量、大小写、分数坐标及重叠固定轴。无坐标输入、多个 SUBSYS、未解析变量或条件预处理会给出拒绝或引导。日志、轨迹和能量表各用其实际步号与时间。一项测试中同一步号的轨迹能量冲突，因此该帧保持独立。真实 NVT/NPT 日志拼接后保留各自的时间、温度、能量和体积记录。 |
| 跨格式分析 | C30、C34 | 测试中的元素变化、最小镜像算法遇到变胞以及时间轴步号回退均触发 MSD 防呆。显式允许按行对应后，未知周期边界仍触发检查。 |

## 复现的问题

| 优先级 | 案例 | 1.1.4 实际表现 | 验收条件 |
| --- | --- | --- | --- |
| 高 | C23，CP2K `SCALED .FALSE.` | 合法笛卡尔选项被当成分数坐标。8 Å 晶轴上输入 `2 bohr`，工作台得到 `16 Å`；原生 CP2K 9.1 实际打印 `1.058354 Å`。 | 正确解析带点的布尔值，按声明的坐标类型和长度单位计算。 |
| 高 | C29，CP2K `ANGLES 80 90 90` | 读取时忽略晶胞角别名，第三晶轴的 Y 分量变成 `0 Å`。原生 CP2K 9.1 打印 `2.084 Å`。 | `ANGLES` 和 `ALPHA_BETA_GAMMA` 生成同一晶胞。 |
| 高 | C20，拼接两个有 `END` 的普通 PDB | 两个独立条目的原子被合进同一模型。 | 识别条目边界。可以明确要求分开导入，或按条目分别读取。 |
| 高 | C19，普通 PDB 第二个 `MODEL` 缺少 `ENDMDL` | 半帧被计为第二个完整模型。 | 只保留已闭合的模型并报告尾帧不完整，或明确拒绝。 |
| 中 | C28，CP2K `CELL_FILE_NAME` 指向外部 CIF | 坐标可读，但外部晶胞被静默省略，结果看起来像无晶胞结构。 | 读取声明的外部晶胞，或指出未读取的文件，让用户补齐后再使用周期分析。 |
| 中 | C33，CP2K `.ener` 中间一行的温度为 `****` | 步号 1 整行消失，只留下相邻步号，缺少诊断。 | 保留已知步号和有效列，将溢出字段留空；若跳过整行，应报告行号或步号。 |

普通 PDB 与 CP2K 特有的 PDB 轨迹走不同入口。C19 和 C20 来自普通 PDB，C31 单独验证 CP2K 轨迹。PDB 3.3 明确要求 `MODEL` 和 `ENDMDL` 配对，并以 `END` 结束坐标条目。两个独立条目原样连起来时，应把它当作文件边界测试。 [wwPDB 坐标记录](https://www.wwpdb.org/documentation/file-format-content/format33/sect9.html) · [wwPDB 条目结束记录](https://www.wwpdb.org/documentation/file-format-content/format33/sect11.html)

CP2K 原生交叉验证使用 9.1 的单点合成算例。将两个氢的坐标改为 bohr，显式写入 `SCALED .FALSE.`，并将晶胞参数改为 `ABC 8 10 12`、`ANGLES 80 90 90`。程序完成计算，日志打印了上表所示的物理坐标和晶轴。本轮的 VASP 原生数据来自 dpdata 和 pymatgen 的公开测试样本。 [CP2K 9.1 坐标](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/FORCE_EVAL/SUBSYS/COORD.html) · [CP2K 9.1 晶胞](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/FORCE_EVAL/SUBSYS/CELL.html) · [dpdata](https://github.com/deepmodeling/dpdata) · [pymatgen](https://github.com/materialsproject/pymatgen)

CP2K 的轨迹、能量表和日志可能按不同频率写出。验收按每个来源独立检查完整步号和时间，再判断可否联动。合并时需要显式区分续跑重叠和不同算例。 [CP2K 9.1 轨迹输出](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/PRINT/TRAJECTORY.html) · [CP2K 9.1 固定轴](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/CONSTRAINT/FIXED_ATOMS.html)

结构格式的变体依据各格式的参考资料。对 CIF 有效语法与工作台支持范围分别核对，对 LAMMPS 区分 dump 包围盒和 data 模拟盒。 [VASP POSCAR](https://vasp.at/wiki/index.php/POSCAR) · [ExtXYZ](https://github.com/libAtoms/extxyz) · [LAMMPS dump](https://docs.lammps.org/dump.html) · [LAMMPS read_data](https://docs.lammps.org/read_data.html) · [IUCr CIF 1.1](https://www.iucr.org/what-we-do/digital-standards/cif/cif1/file-syntax)

## 本地复测

启用现有的公开 VASP 样本、原生 CP2K 9.1 样本和 Multiwfn 样本后，Node 测试共 200 项，其中 194 项通过，6 项为上述已复现问题。Edge 完整回环工作流通过。原生 CP2K 还运行了从波函数和重启文件接续的短 NVT 算例，并核对继续计步。

```powershell
node --test tools/test_format_compatibility.js
$env:RDT_STRICT_FORMAT_AUDIT = '1'
node --test tools/test_format_compatibility.js
Remove-Item Env:RDT_STRICT_FORMAT_AUDIT
```

默认把六个已知问题保留为 TODO 断言。严格模式将它们计为失败，可用于验证后续修复。设置 `RDT_VASP_PUBLIC_FIXTURES` 后运行 C35，设置 `RDT_CP2K_SAMPLES` 后运行 C36。外部样本保存在本机测试目录。案例使用与工作台相同的结构解析和计算模块，另通过 Edge 回环流程核对工作台、分析面板、导出和异常入口。

兼容性问题定位入口为 `web/structure/pdb.mjs`、`web/structure/cp2k-input.mjs` 与 `web/structure/cp2k-output.mjs`。日志与轨迹的交叉比较覆盖 CP2K 9.1 和公开 VASP 样本。LAMMPS、CIF、普通 PDB 及 ExtXYZ 的新增边界案例使用合成输入。

## 2.0.0 复测

- C19 保留已闭合的 PDB 模型，并提示缺少 `ENDMDL` 的末帧。C20 遇到 `END` 后的第二个结构时提示拆分条目。
- C23 验证 `.FALSE.` 时仍按 Cartesian 单位读取坐标。C29 验证 `ANGLES` 与 `ALPHA_BETA_GAMMA` 的晶胞一致。C28 会指出尚未读取的外部晶胞文件。
- C33 保留 `.ener` 记录中的步号、时间及可用数值。溢出的列留空。六项都纳入常规回归，运行 `node --test tools/test_format_compatibility.js` 即可复测。
