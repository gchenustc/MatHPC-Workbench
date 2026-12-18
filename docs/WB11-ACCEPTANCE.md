# WB-11 开发验收指南

从 [开发交接](../HANDOFF.md) 进入本页。开发脚本只在源仓中运行，不随安装包分发。测试使用独立配置、合成小结构或明示来源的随包样例；不要连接真实服务器，也不要读入自己的计算目录。抽样读数、手算、求解器运行、界面测试和系统对话框测试必须分开记录。

| 项 | 入口 | 核对要求与边界 |
| --- | --- | --- |
| 1 | 设置 → 关于 → 软件更新 | 区分限流、断网、校验失败和更新移交。若只取得标签而没有可信的附件信息，不应显示可安装。选择本机的官方包不绕过包名、类型、大小和摘要检查。 |
| 2 | 结构工作台 → 导出 → 计算输入 → 保存 ZIP | 三引擎各核对取消、中文目录、同名取消和同名确认。计算输入 ZIP 不覆盖既有 ZIP。无人值守模式只代答系统窗口，不能算真实 Windows 对话框验证。 |
| 3 | 设置 → 关于 → 本机运行身份与诊断摘要 | 区分安装类型、程序标记和实际运行身份。复制的诊断摘要不应包含本机路径；可见路径与复制内容不是同一件事。 |
| 4 | 开发交接 → 本指南 | 打包后相对链接可用；包内不含开发测试脚本。 |
| 5 | 本地 → 计算结果 → 从输入核对结果 | 使用另存的运行清单对照手动选择的输出。覆盖同名异内容、缺文件与截断。清单不证明同源，缺结束标记不证明计算中断。 |
| 6 | 计算输入 → 参数配方 → 迁移预览 | 查看旧配方、未知字段、目标版本冲突和保护字段。只预览明确可知的变化，不改变原配方。 |
| 7 | 本地 → 计算结果 → 跨目录批量对照结果 | 按设置、单位和来源对结果分组；缺失值不补零。不要对不相容量做排名。 |
| 8 | 概览、本地、功能、Ctrl+K → 输入生成进阶功能 | 30 项输入速查保留。使用中英文、窄窗口与键盘验证真实跳转，不以目录高亮代替打开实际入口。 |
| 9 | CP2K 输出 → 速度轨迹／时间轴 → 配对依据 | 测试同一逻辑段、时间精度、单位及缺帧。不得将动能或守恒量代作势能。合成例不能证明任意轨迹都能配对。 |
| 10 | CP2K 输入 → LDOS → 结构选区投影；CP2K 输出 → LDOS | 核对 COORD 行号、实际原子 ID、目标语法和打印的分组。切帧、空选、无效行和能量参考分别检查。默认界面测试不运行求解器。 |
| 11 | VASP 电子结构 → 非共线与自旋证据 | 区分输入标签与完整输出；不得将矢量投影按普通自旋上、下显示。测试公开格式或合成数据不等于运行持证 VASP。 |
| 12 | VASP OUTCAR → 应变系列应力回读 | 核对零、负、正应变、应力分量顺序、原文行、斜率和残差。缺支或不相容不拟合；不从单一工况推出完整弹性张量。 |
| 13 | LAMMPS 分析 → NVT → NVE 核对 | 从明确日志回显分段。速度对比须有匹配步号、单位、原子 ID 和兼容帧；若双侧时间相冲突则不对比。能量漂移只来自 NVE 生产段。 |
| 14 | LAMMPS 分析 → 热流采样诊断 | 检查滞后计数及有效窗口、分块与积分窗。计数不是独立样本数；缺少归一化、体积、单位或物理条件证据时不报告确定热导率。 |
| 15 | 本地 → 计算结果 → Multiwfn 示例 | 核对五个离线示例的预期读数，保留其来源、原始数据和 ZIP 内容。示例读数不是新的科学结论。 |
| 16 | 绘图工作室或 LAMMPS 分析主 DAT → 导出来源记录 | JSON 独立、默认关闭。普通导出不改字节，未知字段保持未知，取消不写文件。此项不覆盖其他 DAT 入口。 |

## 复跑命令

- 桌面更新：`node --test tools/test_wb11_desktop_updates.cjs tools/test_release_updates.js tools/test_update_release_fallback.js tools/test_update_apply.js tools/test_update_portable.js tools/test_runtime_evidence.cjs tools/test_runtime_evidence_reference.cjs tools/test_installer.js`。
- 本地流程：`node --test tools/test_wb11_flow_contracts.mjs`。分别设置 `RDT_WB11_FLOW_ONLY=1`、`RDT_WB10_RECIPE_ONLY=1` 或 `RDT_WB10_CATALOG_ONLY=1` 后运行 `node tools/test_structure_live.js <Edge>`，不要同时开启多个专项标志。
- CP2K：`node --test tools/test_wb11_cp2k_velocity.mjs tools/test_wb11_cp2k_ldos.mjs`；配置独立 Edge 和配置目录后可运行 `node --test tools/test_wb11_cp2k_live.mjs`。
- VASP：`node --test tools/test_wb11_vasp_audits.mjs`，界面用 `node tools/test_wb11_vasp_browser.mjs <Edge>`。
- LAMMPS、离线示例、来源记录：`node --test tools/test_wb11_lammps_diagnostics.mjs tools/test_wb11_examples_practice.mjs tools/test_wb11_export_provenance.mjs`；分别运行 `node tools/test_wb11_lammps_live.cjs <Edge>` 和 `node tools/test_wb11_examples_live.cjs <Edge>`。使用 `RDT_WB11_E5_NATIVE_FIGURE=1` 只切换桥接测试，系统返回仍由夹具模拟。
- Windows 输入 ZIP：参见源仓的 `tools/WINDOWS-INPUT-ZIP-QA.md`。独立包运行 `node tools/test_desktop_input_zip.cjs --package <独立包> --unattended-extended` 时，真实 IPC 不等于真实系统对话框。
- Windows 更新的隔离演练与正式在线安装是不同项目。记录基线和候选的实际差异、实验条件、失败和跳过项，不用一个通过结果代填其他项目。
