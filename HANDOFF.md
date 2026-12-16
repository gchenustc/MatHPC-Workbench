# MatHPC Workbench 开发交接

MatHPC Workbench 是在本机操作结构、轨迹、输入文件与分析结果的 Windows 桌面工作台。文件、终端、作业通过 SSH/SFTP 作用于用户选择的服务器。请在界面和文档中区分本机工作副本、导出、远端写入与作业提交。

<a name="workflow"></a>

## 当前工作约定 · 2026-12-16

本节是交接时使用的流程。[AGENTS.md](AGENTS.md) 保留入口摘要。下方的历史索引只用于查证当时的实现。若用户有新指示，以新指示为准。

### 日常开发、优化与排错

1. 在主工作仓库 `lammps-work` 核对分支、未提交内容、最近发布标签、桌面安装版本与提交标记。保护尚未合并的工作。直接使用该仓库的 `origin`，不要从旧镜像覆盖源码。
2. 复现问题并修改程序和测试。新增、调整、移动或下线入口时，一并核对「概览」「本地」「功能」页、Ctrl+K 搜索、悬浮帮助和实际跳转。保持「传输 → 功能 → 设置」顺序。中英文名称、用途、关键词、前置条件和路径必须与现有能力一致。搜索和展开说明不执行操作。
3. 使用隔离配置和合成数据，覆盖相关单元、真实界面交互、语言切换与窄窗口回归。更新本交接记录并在本机提交。记录变更、测试、尚未解决的问题和可重现条件，合并同一事项的旧说明。
4. **每次验收通过都要覆盖原桌面安装，包括小修和 debug。** 从受控提交构建，沿用现有桌面快捷方式与用户数据。先核对快捷方式目标，确认桌面端和它自己的后端已退出。仍运行时请用户保存编辑、等传输结束并从托盘完全退出。不要强制结束进程。安装后核对程序、页面、Java 后端和版本证据，不要以源码修改或测试包代替桌面更新。
5. 日常沿用当前 `VERSION`，用 Git 提交区分迭代。只改程序、测试与交接记录。**收到明确 push 指令后**才更新公开 README、操作手册、CHANGELOG、发布配图、发行附件、标签和 Release。日常测试截图放在忽略目录。不要提前准备发布包或将本机记录写入公开更新日志。

### 正式发布

1. 明确要求 push 时，默认同步主分支和 GitHub 正式 Release。先核对上次已发布标签和本次提交的累计差异。遵循用户明确指定的版本或增幅。没有指定时，按两次 push 之间的实际功能、兼容性与修复范围自行定一次版本号。修复和小改通常升补丁位，成组的新功能可升次版本，大版本按用户明确指示。不要按对话次数累加。
2. 对齐 `VERSION`、中英文 README、[中文操作手册](docs/使用手册.md)、[英文操作手册](docs/user-guide.en.md)、实际操作路径、公开截图与下载链接。默认英文，保留中文入口。按语言使用合成算例截图，检查对应界面、翻译和隐私，只提交实际引用的图片。
3. [CHANGELOG.md](CHANGELOG.md) 按上次公开发布以来的累计变化写一节，标题为 `X.Y.Z · YYYY-MM-DD`，使用北京时间。先英文再简体中文，新增功能、问题修复各分两类，从 1 编号并逐条对应。避免夹入本地构建标注。README 链接更新日志。Release 正文使用该版本的双语说明，见[更新流程](docs/local-update-notes.md)。
4. 使用同一干净提交生成便携 ZIP、安装 EXE 及各自的 SHA-256 文件。安装包携带私有 Java 运行时时同时提供相应许可、匹配源码及其摘要。核验便携版、安装、升级、卸载和数据保留。发布包中的运行目录必须为空。
5. 从主工作仓库直推 `gchenustc/MatHPC-Workbench`。使用 `vX.Y.Z` 指向发版提交，保持已发布标签不变。核实主分支、标签、源码、桌面运行证据、正式 Release、可下载附件与 SHA-256。若有阻塞，记录实际状态和补齐条件。

### 数据与安装边界

- 服务器地址、账号、凭据、私钥、用户配置、个人日志和实际研究文件留在本机。交接文件本身也随发行包分享，机器路径、私有清单和诊断输出只存于本地忽略目录。
- 保持 Electron 标识 `remotedrive-term` 和历史存储键。现有 Windows 入口为 `MatHPC Workbench.lnk` 指向原安装目录的 `MatHPC-Workbench.exe`。保护安装根目录的 `data` 与 `resources/app/runtime/data`。清理旧构建前检查链接、路径、运行数据和未合并补丁。不要将带有历史用户数据的目录视为可直接清除的构建产物。
- 日常安装用 `LOCAL-SOURCE-COMMIT.txt`，发行安装用 `RELEASE-COMMIT.txt`，二者仅留对应标记。升级以 Git 和正式 Release 留档，不在程序目录或同级堆积回滚副本。更新器按安装类型匹配 ZIP 或 Setup，无法核验附件时仅提供官方发布入口。

**English summary.** For every routine change, update the bilingual interface, entry points, tests and handoff. Commit locally and update the existing Windows installation after a safe exit. Preserve user data and verify the running program. Keep the version and public materials unchanged until an explicit push request. Then use the requested version, or decide once from the cumulative changes since the last public tag. Align both guides, screenshots, release notes, source, desktop, packages and verified public downloads.

## 2.6.2 · 本地入口和交接整理

- 上次公开标签为 `v2.6.0`。本轮汇总其后的本地界面迭代，按用户指定发布 2.6.2。最终提交从 `git rev-parse v2.6.2^{commit}` 和发行包标记核对。
- 首次概览、「本地」和「功能」使用一致的四类入口。「概览」有服务器和无服务器两种状态都能直接新建结构。每张任务卡有两个快捷操作。点标题看完整工具，列表状态保留四个分类。图包与交接 ZIP 分开，选择文件不会把后续选择固定到上一次的模式。
- 重点回归覆盖单选、多选、目录不完整、配套文件、无效表格、取消、键盘焦点、菜单关闭与跨语言搜索。工具菜单和快捷按钮共享动作定义。修改时同时检查 `web/interface/shell.js`、`feature-catalog.mjs`、`quick-access.js`、`web/index.html` 和 `web/structure/local-workspace.mjs`。
- `tools/test_structure_live.js` 使用隔离的本地模拟环境。已验收九种本地布局的中英文空页和列表、全部快捷操作与分类工具、十二种窗口和缩放下的响应式布局、概览与功能页、结构建模、交接核对、反应图、轨迹流程、离线日志和目录恢复。未连接真实超算或向远端提交作业。

## 目录与入口

| 目录 | 内容 |
| --- | --- |
| `electron/` | 桌面进程、窗口、IPC、文件保存、CP2K 本机预检和批量写出 |
| `src/cn/hpc/term/` | Java 服务、SSH/SFTP、运行配置、传输和作业 |
| `web/index.html` | 文件、终端、作业与各科学窗口的入口 |
| `web/structure/` | 结构解析、索引、渲染、导出、VASP、CP2K 与 Multiwfn |
| `tools/` | Windows 构建脚本、无凭据的回环测试和科学计算回归 |
| `docs/` | 图文手册、演示截图和第三方许可 |
| `web/interface/`、`web/i18n/` | 概览、功能目录、快捷搜索、响应式布局和本地化 |

## 结构和分析数据流

- 文件入口按格式打开结构或计算分析。大文本由范围读取器交给 Worker，工作台只取需要的帧。正在写出的数据以完整记录为载入边界。源文件、编辑副本、视图会话和导出文件各自保存。
- CP2K 主日志与配套文件按各自实际步号、时间和能量核对。PDB 用原始注释和 `END`／`ENDMDL` 索引完整帧。普通 XYZ 可读取同一计算的初始晶胞，变胞轨迹的初始线框只用作参考。
- VASP 分析入口读 OUTCAR，并按证据关联 OSZICAR、XDATCAR 和电子结构文件。轨迹分析、周期镜像和原子属性由工作台管理，具有独立导出的数据列和单位。
- LAMMPS 由 `lammps-thermo.mjs` 在 Worker 中解析输出，分析窗口按日志段保留自定义列并导出 DAT。`lammps-timeline.mjs` 保存完整 dump 帧的真实步号、时间和单位，靠用户选择的轨迹段与唯一匹配打开工作台。`data` 以静态参考打开。日志和关联操作均使用文件快照。
- Multiwfn 输入是计算后的 CHG/PQR、拓扑、键级或 CUBE 文件。配对应核对的是文件角色、网格、原子坐标与关联帧。
- 材料分析内置弹性、振动模态、能带和 COHP 数据计算与绘图。保留来源、单位、适用边界和不确定性。独立合成样例见 [docs/examples](docs/examples/README.md)。当前沿用现有 Web、Worker 与 Java 架构。
- 建模、分析与导出应分开处理坐标、显示状态和输入文件。仅显隐不删除原子。结构变动应同步原子表、约束、导出和操作历史。多源比较先确认步号、时间、单位及用户指定的配对。
- 界面可翻译文本与路径、终端输出、输入值和科学数据分开。用 `web/i18n/en.json` 或模块双语表维护翻译，并检查动态窗口、工具提示和键盘焦点。

## 验证与构建

| 核验目标 | 从主仓库运行 |
| --- | --- |
| 入口与本地文件 | `node --test tools/test_feature_intent.mjs tools/test_entry_guidance.mjs tools/test_local_workspace.js tools/test_local_reopen.mjs` |
| 本地卡片 | 设置 `RDT_LOCAL_ONLY=1` 与 `RDT_LOCAL_TASKS_ONLY=1`，运行 `node tools/test_structure_live.js <Edge或Chromium路径>` |
| 功能页及 Ctrl+K | 单独设置 `RDT_PHASE3_ONLY=1` 与 `RDT_FEATURE_INTENT_ONLY=1` 运行同一脚本。响应式回归单独用 `RDT_RESPONSIVE_ONLY=1` |
| 发布文档与包 | `node --test tools/test_release_docs.js` 和 `node tools/test_upgrade_acceptance.js --browser <浏览器> --package <空数据构建目录>` |
| 独立桌面测试 | `tools/test_desktop_native.cjs` 只允许全新临时 QA 副本及独立配置。安装包回归脚本为 `tools/test_installer.ps1`，需无既有安装版登记的环境 |

按 [README](README.zh-CN.md) 构建。可指定现有程序目录为 `ELRUN` 并设 `RDT_ELECTRON_EXE=MatHPC-Workbench.exe`。务必核对运行时来源，使用新的 `RDT_PACKAGE_OUT`，清空 `RDT_DATA` 环境变量，勿把输出指向现有安装。生成包后检查运行目录与内容清单。

## 历史资料索引

- [正式版本变化](CHANGELOG.md)记录各版的公开功能和修复。实现细节按相关源文件使用 `git log -- <路径>` 查询。
- 整理前的完整交接记录已保存在 Git。用 `git show 84e1524:HANDOFF.md` 可查看原文。原第 10–150 行记录本地工作流、布局、来源和验收，第 151–250 行记录建模、材料分析与性能原型，第 251–450 行记录结构、桌面和计算功能，第 451–548 行记录拓扑、建模、更新器与入口迁移。历史版本号、待办、安装位置和发布安排仅对应各自时间点。
