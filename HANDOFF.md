# MatHPC Workbench 开发交接

## 日常开发与正式发布 / Local development and public releases（2026-12-15）

- **日常功能与修复。** 在唯一主工作仓库 `lammps-work` 中完成复现、修复、回归及本地 Git 提交，然后更新 Windows 桌面端。更新前确认应用及其后端已退出；不强关旧实例，保留用户设置与数据，并核对安装后实际运行的桌面、页面和后端。日常只构建和验证桌面更新所需的程序，不预备正式 Release、安装发行附件或公开标签；不自动推送。
- **明确要求 push 才正式发布。** 此处 push 到云端意味着发布 GitHub 新版本的 Release，不只是更新 `main`。从 `lammps-work` 直推 GitHub，不走旧镜像。版本号以用户明确指定的为准；未指定时，对照上一次已发布标签与本次候选提交，按两次 push 之间累计的功能升级、修复与兼容性变化选择版本号。
- **发布前后。** 明确 push 后才准备正式版本号、双语 CHANGELOG、必要的中英文手册/README、发布标签及发行包；清理或排除不应推送的文件。从同一提交构建、回归并核对本机和云端。发布后核实远端分支、标签、提交号、关键文件以及实际可下载附件与校验值。已发布标签不重写，除非用户明确要求。
- **In English.** Routine work ends with a verified local commit and a safe Windows desktop update, not a public release. When the owner explicitly asks to push, release the accumulated changes since the last public tag from `lammps-work` directly to GitHub. Use the requested version or choose one based on the accumulated scope, update the bilingual release metadata, and verify the remote refs, key files and downloadable assets.

## 2.6.1 本地工作区界面 / Local workspace layout · 2026-12-16

- 基于 GitHub `v2.6.0`（`359fe6f`），界面提交为 `aede0b6`。用户明确指定这次桌面版为 **2.6.1**，从 `2.5.8`（`1826856`）更新并保留原快捷方式和运行数据。尚未要求公开发布，下载链接与更新日志仍指向 2.6.0。安装提交以程序目录的 `LOCAL-SOURCE-COMMIT.txt` 和「设置 → 当前运行版本」为准。收到发布指令时沿用已指定的 2.6.1，除非用户另有说明。
- 「本地」首页按结构与轨迹、计算结果、输入与配套文件、科研绘图组织。卡片上半部是主任务，六个相关工具放在下方。打开目录或文件后复用同一组按钮和 ID，保留结构入口与快捷搜索。关闭工作区恢复卡片。窄屏导航适配八项，修正英文切换时的本地说明和续算记录。
- 用 `RDT_LOCAL_ONLY=1` 和 `RDT_LOCAL_TASKS_ONLY=1` 运行 `tools/test_structure_live.js`。合成样本覆盖中英文、九种窗口、七个工具、键盘返回、取消选文件、目录筛选与同一 TXT 的绘图／日志打开方式。另测目录恢复、快捷搜索、离线分析与十二种视窗和缩放。无需登录真实服务器。
- Local desktop revision over `359fe6f`. The four task cards and the compact file-list toolbar share the same controls. Use the installed source marker and the runtime check to identify the build. The guides use synthetic data. This change does not publish a new release.

## 2.6.0 release / 2.6.0 发行

- Requested publication includes the cumulative local rounds 7 and 8 above public `v2.5.8`; the release also incorporates the verified round-nine regression fixes listed in the bilingual changelog. The analysis safeguards are not independent scientific or live-cluster validation.
- 本次发布包含 2.5.8 之后累计的第七、八轮改动，并纳入第九轮已验证的回归修复，详见双语手册及更新日志；夹具不代表独立科学验证或真实集群验收。

## Local workflow round 8 / 第八轮本地扩展

- Base: `d6e3b36` from the prior local workflow round. Approved: proposal 3 and 5–17; proposal 4 is not included. Formal VERSION, CHANGELOG and GitHub remain unchanged.
- This round extends surface/material comparison, trajectory events and time alignment, RDF and MSD comparison, generic charge tables and multi-trace XRD, case and restart evidence, bounded log review and failed-only retry, and the existing figure board.
- Testing distinguishes public-lattice/geometry checks and hand-checkable or simulated inputs from real cluster or experimental fitting. Display/analysis helpers do not establish chemical bonding, structure stability, phase identity or remote job completion.

## Local workflow round 7 / 第七轮本地工作流

- Base: `f4d61aa` (local publication policy) above public `v2.5.8`. This is a local desktop build, not a release. The formal version and changelog are unchanged. Identify the desktop revision by the local source marker.
- Approved scope: (1) analysis source and staleness; (2) scheduler/log/estimate separation; (3) classified preflight warnings and blockers; (4) cancellation and retry; (5) consistent figure/data receipts; (6) explicit multi-file roles; (7) descriptive edit history; (8) narrow analysis actions; (9) bounded indexing progress; (10) portable analysis parameter recipes.
- No analysis solver or storage migration is intended. Ready-to-view files are not necessarily ready for a scientific calculation. See the bilingual guide under local desktop improvements. Do not stage a Release or push without a separate explicit instruction.

## 2.5.8 source handoff / 2.5.8 源码交接（2026-12-15）

- Base: public `v2.5.7` at `e6cd8b1`. The canonical active checkout pushes directly to GitHub; the old local mirror is not in the publishing path.
- Six parallel reviews isolated reproducible XRD axis detection, periodic coordination roundoff, ordered modeling occupancy checks, structure tool search, LAMMPS segment progress, and asynchronous local runtime receipt issues. See the bilingual change log and [validation references](docs/ui-round6-reference.md).
- These fixes do not change the user's storage schema or remote calculation inputs. The modeling guards can require resolving an explicit unknown/partial occupation before writing an ordered structure. No live-cluster operation is covered by these fixture results.
- The installed portable copy uses the existing Desktop shortcut. Close all app and backend processes without force before replacing program files, preserve user data, rehearse rollback on an isolated fixture, and compare the running About receipt, served page, backend, and packaged commit separately.

## Local round-five preview / 第五轮本地预览 (2026-12-15)

- Base: `8661eeb`, version 2.5.7. Initially verified as a local preview without changing storage formats or the installed build. The public 2.5.7 release is tracked separately in CHANGELOG.md. 本轮预览未改数据格式或已安装版，正式发布以变更日志为准。
- Quick access: switching language with Ctrl+K open keeps the query and intentional result selection while refreshing labels. 搜索词与已选命令不会随界面语言丢失。
- Local multiselect: when a file disappears between selection and listing, retain the surviving rows and the missing-file notice without automatically opening a survivor.
- Powder XRD: a recognized axis declaration should not be overridden by an unfamiliar intensity label. Convert explicit radians, θ, q or d input to 2θ degrees outside the application. Headerless/unlabeled legacy input still assumes degrees; comparison is not refinement or identification.
- RDF and local coordination: compensate coordinate-rounding error at a numerical boundary, not a change in the physical cutoff. Hand fixture: the same 2.8 Å pair at (0, 2.8) and (130, 132.8) Å; a deliberately longer pair must still be excluded. This checks numerical translation invariance, not a measured radial distribution.
- CIF: keep source readability, surface coincident P1 sites and explicit unknown occupancies before writing an ordered computational structure. Synthetic crystal inputs test conversion safeguards, not chemical stability or refinement.
- Public reference scope remains geometry and line positions in [Cu / CuO](docs/ui-science-reference.md), [NIST Si](docs/ui-round2-si-reference.md) and [ideal Cu surfaces](docs/ui-round3-surface-reference.md). Performance, remote cluster sessions and actual experimental intensities are not inferred from synthetic tests.

## 本地第四轮预览 / Local round-four preview (2026-12-15)

- 基线 / Base: `1af133e` (2.5.6 source). The 2.5.7 desktop candidate preserves data formats and is not a GitHub release. Desktop replacement requires an idle installation and independent version checks. 原工作区和原有桌面实例不动。
- 本轮 / This round: keep Features category, query and relevant expanded details across an in-place language switch; refresh and retry the visible Local folder after a failed read; preserve the natural name order while caching its comparison rules. 保留原功能入口与现有数据格式。
- 粉末 XRD / Powder XRD: measured angle headers use degrees, omitted units still mean degrees, and explicitly non-degree units must be converted outside the tool. Hand fixture: 20 and 40 mrad are about 1.146° and 2.292°, not 20° and 40°. The overlay is not a refinement or phase identification. 这是手算输入夹具，不是实测谱。
- 手动 MSD 拟合 / Manual MSD fitting: include endpoint samples within floating-point roundoff, without changing the time axis. Four synthetic positions x = 0, 1, 2, 3 Å at 0.1 fs intervals yield MSD 0, 1, 4, 9 Å²; [0, 0.3] fs includes four points with slope 30 Å²/fs. The ballistic fixture does not represent diffusion. 只验证选点和线性拟合，不是扩散系数验证。
- 公开复算 / Public reference: [NIST SRM 640f certificate](https://tsapps.nist.gov/srmext/certificates/archives/640f.pdf), p. 1 cell 5.431144 Å, p. 3 Table 1 wavelength 1.5405929 Å. Independently computed all 11 informational positions with `d = a / sqrt(h²+k²+l²)` and `2θ = 2 asin(λ/(2d))`; maximum absolute deviation from the printed table is 0.000496°. 不复现实测强度、仪器峰形或材料精修。
- Undo and desktop QA: retain the existing `1af133e` test distinction between the restored selected bond (gold) and the same bond after deselection (green). When Undo or Redo disables its own focused button, focus stays inside the workbench so the next keyboard shortcut works. Native package verification checks an explicitly expected embedded commit; this does not affect the application. All native or browser test profiles, ports and data are isolated from the installed application.

## 2.5.6 源码与本地桌面版 · 2026-12-15（北京时间）

- 版本范围：以公开版 `v2.5.5`（`ffa2568`）为起点，合并三轮界面整理（`34e0cee`、`d2bd6c8`、`0ef203a`）。下方三轮预览记录描述当时的状态；第二轮记录的窄屏 RDF 初始焦点已在第三轮修正。当前操作以[中文手册](docs/使用手册.md#offline)和[英文手册](docs/user-guide.en.md#offline)为准。
- 撤销高亮对照：`d2bd6c8` 和 `0ef203a` 使用同一三原子合成夹具。隐藏选中的 Si–Si 键后按 `Ctrl+Z`，两版均恢复同一条键及金色选中高亮；重做后键再次隐藏，再撤销并取消选择才显示绿色。旧断言在选中时检查了未选中的颜色，非第三轮回归。只修正界面测试，不改渲染或撤销逻辑。此处的 6 Å 间距和 6.1 Å 截断仅用于构造拾取场景，不代表实际成键。
- 桌面升级目标：桌面快捷方式指向的原便携目录（核对时为 2.5.4，`f32606c`），使用外部 Java 11 或更高版本。替换前须确认旧实例已退出，保留 `runtime/data` 和 `remotedrive-term` 用户配置。升级后核对版本号、构建提交与启动结果。
- 云端目标：只更新 GitHub 的 `main` 分支。须直接从 GitHub 复核分支、提交和关键文件，不能以本地镜像替代。本次不创建标签或 Release；[正式更新日志](CHANGELOG.md#255--2026-12-15)、公开安装包、便携包及校验文件仍对应 2.5.5。
- 复算与适用范围：[铜、CuO 和声子](docs/ui-science-reference.md)、[硅粉末衍射](docs/ui-round2-si-reference.md)、[Cu(111) 层距](docs/ui-round3-surface-reference.md)。公开数据的几何与峰位复算、可手算的合成夹具、离线界面和打包检查分别记录，不作为实测谱拟合、真实表面性质或远程作业验证。

## 表面构建与分析导航 · 第三轮本地预览 · 2026-12-15

- 基线：`d2bd6c8`。此前未定的「真空层位置切英文」超时，已用同一合成 SrTiO₃ 夹具、Node/Edge 和独立配置在 `34e0cee`、`d2bd6c8` 复现。两版原始全量流程都在前 22 组通过后卡在同一断言；专项打开同一晶面面板得到同样结论，不是第二轮回归。
- 两版都实际显示选中项 `upper` / `Above only (+c)` 和剖面 `Upper vacuum 10 Å`。还是用通用类名查找整个面板，会命中隐藏的刚体选择区。回归改为在实际表面构建中检查选中项的值、文本和剖面；英文下方真空规范为 `Lower vacuum`。真空分配、建模与导出算法未改。
- 从 Ctrl+K 等入口打开分析时，先让窄窗口的工具抽屉可交互，再把焦点交给「返回分析目录」。恢复使用共用面板的分析入口时保留已保存的目录分组；旧记录不带分组或分组无效时，回到面板默认归属。相互作用目录按就近统计与电子／谱学任务分组，保留原分析入口、任务 ID 与会话字段。
- [Cu(111) 表面复算](docs/ui-round3-surface-reference.md) 以公开晶格参数和独立几何计算核对层距；真空分配和零真空规则分别用带答案的合成夹具量化。此验证不测表面能、重构或真实样品。浏览器和包验收使用独立配置与合成文件，不使用安装版用户数据，也未连接真实计算服务器。
- 两个额外窄屏问题按实拍改正：520 px 的真空位置选框留足显示方向符号的宽度，390 px 的功能目录搜索图标与文字保持间距。两处均为局部样式。
- A/B 对照在仅修正真空测试定位后，还复现了相同的 LOCPOT 等待：主算例保留 5.25 eV 及原文件来源，文件读取次数维持 1；另一个算例缺 k 点网格参考。测试须同时验明“部分就绪、部分缺失”和缓存命中，不能要求汇总显示全部就绪。LOCPOT 生产代码未改。

## 界面与数据来源修正 · 第二轮本地预览 · 2026-12-15

- 基线为上一轮本地提交 `34e0cee`，不重放 Wave 6 存档。发布版本号、正式变更日志、应用标识、安装和配置目录保持原状。未访问 GitHub；所有修改和测试使用独立副本。
- `功能 → 结构与轨迹` 先打开工具入口，使用者再选新建或打开已有文件。`Ctrl+K` 搜索的候选异步到齐时保留已经选中的命令，不替用户执行任何功能。
- 本地子目录读取失败时保留路径和上级导航，不显示过期文件行。所在目录的筛选／计数与目录分析操作分开，已有动作和访问边界不变。建模配方切换界面语言时只刷新界面文案，不重新生成配方、重置英文/中文任一表单的值或转写用户数据。
- 声子面板不让迟到目录列表改写已选择或已载入的数据；进入热力学时携带最近成功载入的声子来源，不读取未提交的文本。粉末 XRD 接受真实跨度为 1° 的区间，仍拒绝不足 1° 的区间，不改变物理模型。
- [第二轮硅粉末衍射验证](docs/ui-round2-si-reference.md) 以 NIST SRM 640f 晶格参数和证书的信息性峰位为公开依据，同时独立计算理想峰位与消光。此验证不涵盖实测峰强、峰宽、鉴相、定量或精修。界面回归使用明确标记的合成目录、声子数据和离线回环。
- 行为边界：390×640 @2×、520×720 @1.25× 下，从结构工作台搜索打开 RDF 后焦点仍可能落到页面根节点，而不是分析返回按钮；Tab 可进入表单，Esc 可返回。保留为后续键盘体验项，本轮没有修改抽屉焦点机制。

## 界面整理 · 本地未发布预览 · 2026-12-15（北京时间）

- 起点：本地 2.5.5 源码 `ffa2568`。`tools/quality-wave6` 和 `tools/next-modeling` 中的旧实现是存档；已合入的功能以正式源码为准，没有覆盖旧稿。没有更改 `VERSION`、正式 CHANGELOG、GitHub、原工作目录或已安装的 2.5.0。
- 「本地」把文件操作留在第一行，把工具分为模型与轨迹、计算分析、文件交接。旧按钮 ID 保持不变，快捷命令使用同一个按钮；隐藏或失效的入口不能从旧搜索结果误开。
- 结构工作台保留显示、原子、编辑、分析、导出五个任务页；为显示、编辑与导出工具分组，保留原面板及会话任务 ID。搜索优先匹配工具名，中文输入法选词的回车不执行工具。轨迹从一帧索引到多帧时更新可用入口，过期来源不再开放跨帧操作。
- 声子将来源、视图与独立热力学操作分开，重按当前视图不重置；粉末 XRD 将模拟设置、可选实测与结果分开，刷新叠图和导出时保留当前峰表页。计算公式、文件格式和存储键不变。
- [科学验证](docs/ui-science-reference.md) 分开记录 NBS 铜实测对照、公开 CuO 的理想峰复算及带手算答案的合成声子夹具。峰位/消光验证不是实测强度、鉴相或精修验证；手算声子不是实际谱，也不是外部声子程序复算。浏览器和桌面包验收使用隔离配置、合成文件与回环模拟，不连接真实服务器。双语手册 §1.11、§2.1、§13.1、§15.5 对这轮入口单独标记为未发布预览。

## 2.5.5 交接记录 · 2026-12-15（北京时间）

- 剖切参考面支持实线、虚线、点线、线宽、自定义颜色与填充不透明度；0% 只保留轮廓。样式随工作台会话保存，对三种剖切方式通用，并与结构坐标、截断范围和晶胞线框独立。
- 本地预览提交 `f32606c`；画布与 SVG 确认点线/实线、3 px、#a030b0、0%/35% 填充；剖切样式切换前后 POSCAR 逐字相同。14 项源码回归、478 项静态打包检查和隔离原生重启通过。双语操作见手册 §10.5，正式说明统一见 [CHANGELOG](CHANGELOG.md#255--2026-12-15)。

## 2.5.4 交接记录 · 2026-12-15（北京时间）

- CP2K restart 解析先合并合法续行再读取 `FIXED_ATOMS LIST`。原附件核对了 200 个原子与 40 个固定原子（含最后一行 181–184）；仓库仅保存合成测试。
- 「显示 → 剖切与局部观察 → 坐标区间」可按绝对 X/Y/Z 坐标保留含边界的区间。区间外的原子隐藏，晶胞线框截断；已有键要求两端都在区间内。只影响画布和出图，结构与结构导出保持完整。
- 隔离 Edge 用 Z=1–5 Å 验证原子显示、SVG 线框长度、无效区间保持上次有效值及原 POSCAR 全文不变。综合 Node 回归 70/70。正式版本说明见 [CHANGELOG](CHANGELOG.md#254--2026-12-15)。

## 发布文档约定 · 2026-12-15（北京时间）

- 双语 README 保留当前正式版本、下载、校验、操作手册及更新日志入口，不重复列「新增功能」「问题修复」的细项。具体改动统一写入对应版本的 CHANGELOG。软件「关于」的更新预览仍取自正式 Release 正文。

## 2.5.3 交接记录（基线 3666f3b）

- 2.5.3 的正式说明见 [CHANGELOG](CHANGELOG.md#253--2026-12-15)。双语 README 仅保留版本、下载与日志入口。源码、Release 资产和覆盖安装须以同一提交核对；安装时备份旧程序文件，不覆盖用户配置、项目数据或桌面快捷方式。
- 原子表、画布与按条件选择共用当前选择。条件入口在原子表顶部；直方图和应用条件替换选择，零命中清空。手动调整不覆盖已保存的固定成员或随帧规则。手动颜色从「显示 → 手动着色」应用；清空选择和清除颜色分开。操作见双语手册 §2.3、§2.6、§3.3。
- 「显示 → 真空压缩」仅用于示意图，见双语手册 §2.2。目标值为任意正数且小于识别的实际厚度，5/10 Å 仅为快捷值。手算回归：25 Å 高、材料 5 Å、实际真空 20 Å，填 7.5 Å 后只把图示总高变为 12.5 Å。不要把该视图变换写回结构、测量或分析数据。

## 2.5.2 交接记录 · 2026-12-15（北京时间）

### 各轮改动与本地 Git

| 基线或提交 | 范围 |
| --- | --- |
| `39319fe` | 2.5.0 十项功能及双语手册基线。功能包括固定测量组、批量导出验收、版本比较另存、三点定面、选区刚体变换、VASP 联合收敛、溶剂壳层、项目与结果冻结、VASP 重复预警、离线交接验收和版本卡。 |
| `1d38964`（41 文件） | 修正导出验收与续跑记录、固定测量和视图、轨迹时间与壳层、VASP 收敛、Windows 更新与版本核验。 |
| `9bce0e2`（43 文件） | 修正 PDB 与长轨迹分析、VASP 电子结果显示、工作流状态、结构草稿恢复和桌面生命周期。 |
| `7b8a6e4`（29 文件） | 修正结构编辑与拓扑、周期距离和 RDF、分析结果和工作流状态，补桌面生命周期回归。 |
| `0de9b76`（30 文件） | 修正 PDB 明示键及删原子编号的保护、RDF 边界、轨迹间断和取消后重跑、CP2K 能带和 PDOS 读数、会话恢复时弃用未确认导出、工作流复核及桌面关闭。 |
| `1cd9042`（18 文件） | 补交接 ZIP 关闭及恢复校验；修轨迹分段和氢键、草稿与窗口竞态。原生旧测试等待的是 DOM 销毁，可能在对话框已不可见且不拦截操作时误报；改验实际关闭和下一步可操作，并独立复验正常重启恢复自由能草稿。未把正常重启结果泛化为崩溃恢复。 |
| `c59cb46`（35 文件） | 六路修复：轨迹原子 ID 与行号、第二工作流窗口回执、取消新远程批次时的旧续跑进度、CP2K 振动页旧读数和来源错误、PDB 占有率导出、独立窗口打开失败后重试。 |

### 最新一轮 26 文件（已装入本机 2.5.1）

1. CP2K 坐标导出：同一 KIND 标签对应不同元素时拒绝导出并提示冲突行。对照 RCSB 1CLL 中同为 `CA` 的碳、钙记录；合成夹具用于触发错误，未执行 CP2K。
2. LAMMPS 轨迹固定选择集：行号生成的 ID 不能和显式 ID 混用；旧选择不能悄悄指向别的原子。手算夹具核对原子 3 应为 +9 eV/Å，错配原子为 −9 eV/Å。
3. VASP 功函数：手选真空窗口不能取到法向另一侧或跨分界。合成夹具两侧为 4.30 / 3.90 eV；仍依赖既有真空间隔识别方法，不保证所有薄膜几何适用。
4. 本地草稿恢复：窗口关闭重开、切换恢复点或跳帧后，旧异步结果不得覆盖新操作。
5. 项目冻结重读：沿用快照记录的解析器；长 VASP 日志头及同大小、同时间戳但能量变化的文件仍能区分。远程 RPC 模拟测试，无真实集群操作。
6. 独立配方窗口：本地结构读取失败后可只读预览源文件，修改后在原窗口重试；异步旧预览不会覆盖新会话。

经 963 项 Node 检查通过（18 个可选样例跳过）、六组隔离 Edge 测试、两套双启动原生测试、1,044 个文件的打包核对。合成夹具与公开参考分别记录，不把合成算例当成真实软件输出。源快照 SHA-256：`30525f872e51a0ab23fbeae8b83bda89c955b2c5054eb9c5ba766b7da1f90147`。

### 版本与发布

- 先前 GitHub `main` 从 `e9bd7de` 正常快进到 `c59cb46`，当时未创建新 Release。已核验的 26 个改动先随本机 2.5.1 覆盖安装，应用「关于」、Java 与包版本一致；2.5.0 文件已备份，用户配置、数据及桌面快捷方式不变。该包复验通过 476 项静态检查及两次隔离原生启动。
- 2.5.2 发布时的「新增功能」「问题修复」现统一见 CHANGELOG；README 仅保留导航。「设置 → 关于 → 检查更新」从已验证的稳定版发布元数据读取该版说明，仅展示文字，并由用户明确点击「下载并安装」。无说明时提示并提供发布页入口；查看说明不下载、不特权执行。原有发行源、包类型、SHA-256 和安全退出核验继续适用。
- 公开发版不再并列标注开发版和下载版。正式发行时核对同一提交的版本号、README、发布说明、Release 标签、安装包/便携包及校验文件；这些要一起更新。只 push 源码不等于发布可下载版本。
### 2.5.2 验收与交付边界

- 更新接口、发行源限流回退、下载取消和 PowerShell 便携回退共 21 项通过；此前已验证的结构、轨迹、项目与科学读数抽测 57 项通过。隔离 Edge 用合成发布元数据验证中英文、窄屏、取消、迟到响应、说明缺失和明确确认前不下载；没有发起真实安装或远程计算。
- `CHANGELOG.md` 为版本变更唯一归档，包括迁回的 2.4.1、2.4.2、2.4.3、2.4.4、2.5.0 双语记录。README 展示同一正式版本及安装入口，旧的独立说明页不再保留。
- GitHub Release 的发布说明取自对应 CHANGELOG 版本小节；Windows Setup、便携 ZIP 和随 Setup 分发的 OpenJDK 对应源代码各配 SHA-256。交付时分别核对公开标签、main 提交、资产摘要和本机「关于」版本，不凭这份清单推定已发布。

## 2.5.0 本地源码 · 2026-12-14（北京时间）

- `VERSION` 由 2.4.4 更新为 2.5.0。见[双语源码变更](CHANGELOG.md#source-250-zh)及[中文手册](docs/使用手册.md) / [English guide](docs/user-guide.en.md)。本节为源码交接，不作为桌面安装或 GitHub Release 的证据。已发布下载、校验值与正式更新日志保持不变。
- `49c7a08`：固定多条测量、本机批次逐件验收与只补缺失、上一版比较和另存。恢复记录仍依赖原配置与系统密钥，保留应用配置和数据目录。批次补齐只允许核实过的首次写入，不替换同名文件。
- `2c19539`、`9b6fa98`：局部平面有向高度、选区刚体变换、VASP 联合收敛及完整逻辑值读取、溶剂壳层交换和驻留。解析几何参考见 `tools/test_plane_rigid_reference.cjs`，不能替代实际算例验证。
- `e59f6c4`：项目算例库和冻结证据、VASP 提交前查重、两类交接 ZIP 离线核验与运行版本核对。打包须包含 `electron/runtime-evidence.js`。退出主窗口、独立窗口、托盘和后台后才可整批更新程序资源；保持用户配置、数据和回滚副本独立。重启后在「关于」核对各项证据，缺证据不可当成一致。
- 文档回归：`node --test tools/test_release_docs.js tools/test_scientific_locale.js`。专项入口用隔离配置运行 `tools/test_structure_live.js`，分别设置 `RDT_BATCH_AUDIT_ONLY=1`、`RDT_RIGID_SELECTION_ONLY=1`、`RDT_HANDOFF_AUDIT_ONLY=1` 等。真实集群提交、真实用户文件或在线发布不属于这些测试。

## 2.4.4 本地版本 · 2026-12-14（北京时间）

- 从 2.4.3（`40dd41c`）到 `3c6e7e1` 的功能变更见[双语源码说明](CHANGELOG.md#source-244-zh)。`VERSION` 更新为 2.4.4。本节记录本地版本，不代表已发布 GitHub Release，公开下载和正式更新日志保持不变。
- 手册 §2.14：本机单帧覆盖先加密保存上一版，失败则不覆盖；恢复时只选同一路径未另行修改的目标文件。每个路径只保留上一版，恢复后两版交换。打包须包含 `electron/structure-recovery.js`，升级保留现有应用配置。原生对话框和系统密钥的模拟测试见 `tools/test_structure_overwrite.cjs`。
- 手册 §2.7、§2.2、§2.3：检查隐藏原子、镜像和键后撤销能否找回选区；六面观察能否按晶胞矢量、晶面法向或笛卡尔轴切换；基础样式只在长度单位相同时应用统一和元素对截断，旧预设不改当前截断。

## 2.4.3 源码 · 2026-12-14（北京时间）

- 从 2.4.2 的 `0679e03` 继续，`VERSION` 更新为 2.4.3。桌面构建脚本从该文件生成包版本与运行时版本。本节记录源码变更，不代表已更新安装、创建标签或发布。已发布的下载链接与更新日志保持不变。
- [双语源码变更](CHANGELOG.md#source-243-zh) 对应手册 §2.2、§2.4、§2.6 和 §2.14：同源副本提示不扩选；离开测量后普通点选不加点；单帧覆盖须核对路径并确认；结构轴、晶胞轴与屏幕轴旋转；从正负两侧定向观察并区分晶面法向。
- 远程单文件导出依赖 SFTP 扩展：新建用 `hardlink@openssh.com`，替换用 `posix-rename@openssh.com`；不支持时改存本机。后续获准更新桌面端时，先确认主窗口、托盘和后端均已退出，再从同一提交构建、核对并一起更新 Electron 主进程和 preload、网页资源与完整重编的 Java 后端。不要在运行中替换文件。
- 复核时可运行 `node --test tools/test_release_docs.js tools/test_scientific_locale.js tools/test_structure_overwrite.cjs`。本机覆盖测试模拟原生对话框并只写临时合成文件，不能代替真实集群或安装验收。

## 2.4.2 本地源码 · 2026-12-14（北京时间）

- 从 `main@bf58baa` 的 2.4.1 源码继续，`VERSION` 为 2.4.2。见 [双语源码变更](CHANGELOG.md#source-242-zh) 及 [中文手册 §15.12](docs/使用手册.md#modeling-242) / [English §15.12](docs/user-guide.en.md#modeling-242)。版本号、测试包和验收记录不等于安装升级或正式发布；此前版本记录与公开下载链接保留。
- 「显示 → 原子 → 显示原子序号」默认关闭。总序号或元素内序号按当前结构从 1 起算，后者可仅标指定元素。隐藏不重排，镜像沿用原号，换帧或编辑后重算。每幅最多 300 个，过密或遮挡会省略。检查时点选 O2 确认当前行，核对隐藏、周期镜像、SVG 标签与原始数据不变。
- 晶胞线框与原子按前后关系遮挡。普通画面逐像素比较深度；SVG/PDF 和高负载回退按线段与投影球面的交点分段。Edge 斜晶胞实测正交、透视及绕 Y 轴 180° 后前后关系互换。「适应窗口」按可见几何、球半径和线框居中，限制方向目标约 90%，手动调整后不随窗口改动重置相机。`node --test tools/test_structure_fit.js tools/test_structure_visual.js tools/test_atom_numbers.js` 覆盖窄屏、镜像、长编号与手动相机等场景。
- 配方 v1 的可选 `sourceProof` 只用于解释来源差异，不能代替总指纹；确认改用当前结构后仍须重放。水盐反算按有效层体积和新增总质量展示整数方案及偏差，采用后再手动预览、检查接触；应用限工作副本，ZIP 和 JSON 均由用户另存本机。
- 离线入口复核：用临时 Edge 配置和合成数据运行 `tools/test_structure_live.js`。单独设 `RDT_ATOM_NUMBERS_ONLY=1`；另设 `RDT_PHASE3_ONLY=1`，分别配合 `RDT_RECIPE_REGIONS_ONLY=1` 和 `RDT_NEXT_MODELING_ONLY=1`。三组通过。文档双语锚点、图片、本地链接及公开下载版本校验用 `node --test tools/test_release_docs.js`，4 项通过。
- 原生隔离边界：先以 `node tools/desktop-qa-isolation.cjs --self-test` 核对隔离约束。只可用独立临时包、空数据和全新配置，禁用默认端口及既有服务复用。预检不等同于真实启动；合成路径或取消回调不代表人工操作系统文件对话框。不可据此宣称已验证真实集群、默认桌面启动、安装或卸载。

## 2.4.1 源码 · 2026-12-14（北京时间）

- `VERSION` 为 2.4.1，构建脚本据此生成桌面包元数据。范围含 2.4.0 开发提交及两轮功能补全；详见 [双语源码变更](CHANGELOG.md#source-241-zh) 和手册 §15.10–15.11。这里记录的是源码验收，不代表已生成 GitHub Release、安装包或完成桌面升级。公开下载仍指向 2.3.0。
- 第二轮：远程文件目录常驻部分加载提示，按需重扫当前目录名称（100,000 项 / 200 个匹配上限，结果不加入批量勾选）；本地日志按段读，远程新增内容检测截断、替换和读取缺口；仅凭同账号唯一终态记录展示 Slurm 历史，续算回执核验后由用户确认关联。
- 当前 CO/CHO 吸附候选可带入配方并核对支撑位点；拼接冲突可定位原始段和帧。COHP 支持逐键追溯，部分占据态有分页和定位，弹性晶向换算要求核对参考晶胞及张量坐标系。
- 集成验收：51 个 Node 测试文件共 362 项，360 通过、0 失败，仅可选外部 EIGENVAL 和 PROCAR 样例跳过。20 个 Java 源与 JobEvidenceTest、DirectorySearchTest、SlurmHistoryTest、RestartCaseTest、TextPreviewTest 以 JDK 21.0.1 的 `--release 11` 编译，5 组离线测试通过。检查了内联脚本、90 个新增或修改的 JS 文件和本地引用。
- 12 组隔离 Edge 测试串行通过：下文第一轮 7 组及 `RDT_DIRECTORY_SEARCH_ONLY=1`，另在 `RDT_PHASE3_ONLY=1` 下分别运行 `RDT_UPGRADES_ONLY=1`、`RDT_FLOWS_ONLY=logs`、`RDT_FLOWS_ONLY=materials` 配合 `RDT_ANALYSIS_DETAILS_ONLY=1`、`RDT_RESEARCH_EXTENSION_ONLY=1` 配合 `RDT_EXTENSION_CASE=restart`。使用临时浏览器配置、回环服务及合成样例，未测试原生 Electron 弹窗、真实 HPC 或桌面安装流程。

## 第一轮功能补全 · 2026-12-14（北京时间）

- 基线 `main@153c01e`（2.4.0）。这一轮和下一轮均纳入 2.4.1 源码，原桌面安装不变。旧章节的「已安装」只指各自当时的版本。
- 主窗口 Ctrl+K 与「功能」共用 53 个本地文件或目录入口。单个结构在首帧就绪后按固定映射定位工具，多选仅随首次目标打开，取消、关闭提示、刷新或另开文件即失效。目录显示所需输入和下一步，未自动运行任何分析、导出或作业。Electron 只接受主窗口给当前本地工作区的结构定位；不从搜索字符串分派操作。
- 配方新增构型对比、失败组单独重试、目标格式体检和部分导出确认。自由能本机草稿与 JSON 恢复后重新核对；VASP 逐算例参考失败可单独重试，旧值明确确认后再用，共享自洽参考失败时不出图。轨迹按重启段与原始帧定位，MSD 逐曲线检查拟合区间，声子次选预览保留主分支。
- 作业列表和详情区分旧值与核实时间，流程补核提交归属和修复后复核；远程目录会话内恢复位置和未变勾选，传输与同步按本机清单复核未完成项。没有自动重投、放行下游、自动重试或自动覆盖。具体操作、输入条件和保存位置见中英文手册 §15.10。
- 验收：31 个相关 Node 测试文件共 219 项，217 通过，0 失败，2 个外部公开样例 EIGENVAL/PROCAR 缺失跳过。全部 18 个 Java 源与 `tools/JobEvidenceTest.java` 用 JDK 21.0.1 的 `--release 11` 编译并离线验证。检查了 `web/index.html` 内联脚本、Electron 主进程、变更模块与本地引用。
- `tools/test_structure_live.js` 使用临时 Edge 配置和回环合成数据。7 组入口串行通过：`RDT_PHASE3_ONLY=1` 下分别选 `RDT_FEATURE_INTENT_ONLY=1`、`RDT_REACTION_FREE_ENERGY_ONLY=1`、`RDT_RECIPE_REGIONS_ONLY=1`、`RDT_FLOWS_ONLY=chain|sync|ph`（逐一单独运行），以及单独的 `RDT_DYNAMICS_ONLY=1`。导航夹具核对新窗参数后回退页内渲染，不等同真实 Electron 弹窗、真实 HPC 或安装升级验收。
- 桌面端固定使用本机端口并可能复用现有后端；测试独立预览时先退出旧实例，勿共用用户数据。

## 2.4.0：自定义反应路径

- 本地与多算例汇总默认打开自定义自由能图；支持 2–24 个反应态、按各态 G 或逐步 ΔG、可选带符号 CHE 电位修正、DAT/SVG。CO₂RR 及其绑定校验保留在可选模板。功能目录、快速搜索和双语手册同步；不提交作业、不自动配平或推断势垒。

## 2.4.0：切面偏移补充

- 「建模配方 → 切面与真空」与「批量参数」均支持切面偏移 `[0,1)`，采用和晶面建模相同的周期与切割算法。配方 v1 的可选 `termination` 写入 JSON，缺省按 0；批量每组的实际偏移与表面组成写入导出清单。同步维护「功能」页和双语手册。

## 2.4.0 源码与使用手册 · 2026-12-14（北京时间）

- 汇总 2.3.0 后的本地开发：结构入口和建模、轨迹与声子、算例与作业、结果工具及原位更新。操作方法与注意事项见中英文手册。新功能、改名或迁移入口须同步维护「功能」目录和手册。
- 本轮提交源码与文档；不创建 GitHub Release，不改动现有 v2.3.0 下载资产。已安装版使用「设置 → 关于 → 检查更新」时，只识别带已验证安装资产的稳定版，不从源码主分支升级。
- 本地更新仅替换必要程序资源和文档，保留数据和原有桌面入口。远程作业测试使用合成夹具；未在真实超算提交。

## 2.3.0 · 2026-12-14

- 对照 [v2.3.0 发布记录](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v2.3.0) 与 [更新日志](CHANGELOG.md#230--2026-12-14)。本版本汇总 v2.2.0 以来的改动。对应的源码用 `git rev-parse v2.3.0^{}` 及发行目录的 `RELEASE-COMMIT.txt` 复核。桌面快捷方式沿用 `RemoteDrive/RemoteDrive-Term-App/MatHPC-Workbench.exe`。同级 GitHub 副本供核对和发布。保留已有 Git 历史，不将连接配置、密钥、用户算例或个人日志加入源码和发行包。
- [英文手册](docs/user-guide.en.md)与[中文手册](docs/使用手册.md)已恢复同步更新。第 9–14 章覆盖算例、结构分析与出图、VASP、弹性、声子、COHP。[练习数据](docs/examples/README.md)由 `tools/native-fixtures.cjs`、`tools/phonon-fixtures.cjs` 和 `tools/spectra-fixtures.cjs` 合成。中英文配图使用隔离演示环境，英文弹窗需在切换到英语后打开。`RDT_DOC_SCREENSHOTS` 指向本机忽略目录，`RDT_DOC_AUDIT=1` 可记录可见译文中的剩余汉字供复核，禁止提交临时审计数据。
- 从同一干净提交构建两个 Windows x64 包。便携版保留本机 Java 11+ 要求。`tools/build_installer.js` 使用 NSIS 3.13 与固定 SHA-256 的 Temurin 21 JRE，保留原始许可并附对应源码。`tools/test_installer.ps1` 在无安装登记的测试账户中核对逐文件内容、占用保护、升级、保留数据、重装与卸载。安装版只在当前用户下登记，默认位于 `%LOCALAPPDATA%\Programs\MatHPC Workbench`。升级便携版时保留 `resources/app/runtime/data`。安装版与便携版各自维护数据，不自动迁移凭据。
- 本轮继续使用 Electron、Web、Java 和现有 Worker。下列记录按开发时点保留。发布号、手册状态和发布要求以上述说明及 [AGENTS.md](AGENTS.md) 为准。后续本机迭代沿用最近发版版本号，收到新发布要求后再统一升版。

## 2.3.0 发布前的开发与验收记录 · 2026-12-13

### 材料分析 · 三维弹性方向图、振动分支追踪和 COHP 双组比较

- 在 `458237b` 基础上继续本地迭代。版本保持 2.2.0，GitHub 主分支与 Release 未变。桌面路径为 `RemoteDrive/RemoteDrive-Term-App/MatHPC-Workbench.exe`，以同目录 `LOCAL-SOURCE-COMMIT.txt` 核对安装提交。更新中英文界面和 README，手册、配图和 CHANGELOG 等下次指令。现有 Electron、Web 与 Worker 架构不变，不动 Java 和 RPC，不调用外部科学程序。结构联动与输入只读，另存输出写入用户选择的本机路径。
- 弹性性质 → 三维方向图。`elastic-space / elastic-space-worker / elastic-map-view / elastic-globe` 仅对通过原校验且可求柔度的三维正定刚度启用。投影立方体网格取 866、3458、9602 个方向。每个笛卡尔加载方向 n 在横向正交平面分别对 1/G 和 ν 求二次型主值，给出独立 m。支持前表面点选、指定方向、带符号着色、PNG 及 4 类 DAT。粗细嵌套网格比较的是采样极值变化，无法据此保证全局极值或给出误差界。沿用零初应力、无真空的体相范围。
- 声子与动力学稳定性 → 分支追踪。`phonon-branch / phonon-branch-view` 从所选模态沿当前连续段双向搜索，以归一化复内积模平方选最佳候选。遇分段或重复距离停止。仅支持有本征矢的路径。默认近简并 ≤ 0.0001 THz、重叠度 < 0.7、领先差 ≤ 0.1，另查反向匹配和重叠度总和。疑点会影响同方向后续点。可查看最佳和次选曲线、跳转复核、联动动画、按全胞权重比较选组 XYZ，导出 33 列分支 DAT。阈值只影响复核提示，不保证简并向量的唯一性。
- 化学键与 COHP → A/B 比较。`cohp-compare / cohp-group / cohp-compare-view / cohp-bins-view` 用同一份总键曲线、同一能窗和自旋，独立按元素对、端点、编号、半开长度区间筛选。示例分组可改，关联结构可连续点选两组。先处理反向平移等价，再保留或同时排除交集。只按记录时不展开旧版重数。共享读取和核验，保留组内总和、每键均值和 A − B，反键占比差用百分点。分段按逐键正负积分汇总，同时支持单组。缺失组不作差，单键不算样本标准差。分段图仅当前页，DAT 导出全部非空段。
- 新增 `tools/test_elastic_space.js`、`tools/test_phonon_branch.js`、`tools/test_cohp_compare.js` 共 21 项。Node 共 535 项，525 项通过，10 项依赖额外 CP2K、Multiwfn 或拼接 VASP 样本而跳过。Edge 专项 `materials / ph / spectra / em / plot`、12 种窗口与缩放、全量 40 组通过。原能带框选在一次全量测试超时，测试改为每次手势前等待绘制并取当前图框，能量容差未变，后续两轮全量通过。压缩合成用例含 500 根键、6000 个能量点。用隔离演示配置验收桌面包，保留用户运行数据。
- 本机使用 NumPy 单独复算公开文件。pymatgen 的 Li₂O OUTCAR 三张刚度表各 3458 个方向，E 和 G 最大绝对误差分别低于 7 × 10⁻¹³ 和 2 × 10⁻¹³ GPa。Phonopy 硅 36 个起点、720 次相邻匹配，复核正反候选、简并、继承提示、PR 和组分方向，最佳重叠度与 PR 最大绝对误差低于 1.4 × 10⁻¹⁵。LobsterPy 的 NaCl、NaCl_spin、AlN_v51、C、NaCl_comp_range 共 11 组自旋设置与 124 个非空分段，独立插入过零点复算，积分误差低于 10⁻¹² eV。公开文件和本地验收截图不入库。

### 材料分析 · 弹性、模态参与率与键组统计

- 继续使用现有 Electron、Web、Worker 和 Java 接口。用户已决定停止 Rust 迁移，保留历史测量记录。上一桌面源码为 `0e5bcba`。桌面版本仍为 2.2.0，安装目标为 `RemoteDrive/RemoteDrive-Term-App/MatHPC-Workbench.exe`，实际源码以同目录 `LOCAL-SOURCE-COMMIT.txt` 为准。未发布、不改 `CHANGELOG.md`，继续暂停中英文操作手册与截图。中英文 README、界面和合成测试随本次提交更新。
- 电子结构与弹性 → 内置计算，或 VASP 计算分析 → 弹性性质。`elastic-input` 在 Worker 中区分 OUTCAR 计算段、离子修正与总刚度，末段不完整时保留诊断。矩阵支持输入文件、粘贴、方向标签和单位核验。`elastic-tensor / elastic-view` 以 XX YY ZZ YZ XZ XY 和工程剪切应变为约定，用 Kelvin 特征值筛查零初应力下体相刚度。负值、临界或非对称偏差超过最大分量 1% 时停算模量。支持多晶平均、笛卡尔方向曲线、正交向量和 DAT。
- 声子与动力学稳定性 → 模态参与率。`phonon-participation / phonon-participation-view` 处理复本征矢及 VASP 已做质量修正的表，区分位移和本征矢权重。按输入晶胞统计 PR、IPR、有效原子数，支持按原子、元素和分量查看。近简并模态在同一个 q 点按组内最大频差划分，并基于正交投影汇总。动画与整谱 DAT 仍逐模态。结构标记要求晶胞及原子顺序匹配，不写回源文件。
- 化学键与 COHP → 批量比较。`cohp-group / cohp-group-view` 处理筛选后所有分页的总键，排除平均及轨道拆分。反向周期键可去重，逐自旋核对谱线和累计积分。没有平移向量时仅按记录统计。区分先合并再积分与逐键积分后汇总，DAT 带原记录编号与合并关系。超大文件在 Worker 内按原快照二次扫描，首遍也会保留精确 EF 采样点的各键 ICOHP。
- 单元测试入口为 `tools/test_elastic.js`、`tools/test_phonon_participation.js`、`tools/test_cohp_groups.js`，23 项通过。Node 共 514 项，504 项通过，10 项依赖另外的外部样本或环境，涉及 CP2K、Multiwfn 与 VASP 拼接。Edge 全量 40 组，12 种窗口和显示缩放，另测 `materials / spectra / ph / em / plot`。能量框选一次超时，后续两次全量通过，保留原始断言。返回本地文件夹的测试等待文件列表就绪再打开结构。包验收使用隔离配置，合成算例和截图仅留在本机忽略目录。
- 公开数据单独用 NumPy 复算，无生产依赖。Li₂O 的三张刚度表各取 543 个方向，E 最大绝对误差约 4.83 × 10⁻¹³ GPa。Phonopy 硅 252 个模态，含 98 个近简并组成员，PR 最大绝对误差约 6.66 × 10⁻¹⁶。LobsterPy 的 NaCl、NaCl_spin、AlN_v51、C、NaCl_comp_range 共 620 条总键记录，去重得 436 根周期键，分批与整表统计一致，独立复算能窗积分最大绝对误差约 8.88 × 10⁻¹⁵ eV。实测数据不进仓库。

### 内置材料分析与局部迁移验收

- 沿用 2.2.0，上一桌面源码为 `adef96e`。当前安装以 `RemoteDrive/RemoteDrive-Term-App/LOCAL-SOURCE-COMMIT.txt` 为准，GitHub 发布记录未改。中英文 README、界面及测试随源码更新。用户暂停的手册与配图继续保留，等明确发布指令再合并发布说明和改版本。
- 本地或文件 → 材料分析，结构工作台 → 分析 → 相互作用 → 成键、能带与热力学。`spectra-view / spectra-io / spectra-worker` 负责结果导入和图表，`native-controls / native-compute-io / native-compute-worker / native-results` 负责本地计算。通过既有目录、文件范围读取和另存接口传送用户选择的数据，计算 Worker 不接触账户和 RPC。取消任务终止对应线程。结构标记在 `spectra-link`，不改结构、历史与导出。DAT、图包及输入模板只写本机，不上传或提交作业。没有新增 Java、RPC、IPC 通道或外部科学程序调用。
- 电子结构。可打开 VASPKIT 能带、投影、态密度表或直接处理 EIGENVAL、PROCAR、DOSCAR。支持采样带隙、轨道筛选、积分、带权高斯 DOS、第一布里渊区和路径模板。注意费米能、电子数与自旋占据口径，网格积分及其带隙排除零权重路径。轨道来源、原子顺序和 k 点须可配对。示例路径需用户核对，模板不含赝势。
- COHP。支持 COHPCAR、ICOHPLIST 和 lobsterout、跨胞键和轨道对。内置计算用正交局域 `*_hr.dat`、可选同名 `*_wsvec.dat`、结构、能量基准和轨道归属。中心只给归属建议。自旋分开需核对两份输入顺序。这不包含从 WAVECAR 重建 PAW 投影。请勿把局域模型的结果当成 LOBSTER 的逐项等价输出。
- 声子。生成位移结构与静态力模板，读取位移 YAML 与配对的 vasprun.xml、第一类 FORCE_SETS 或文本 FORCE_CONSTANTS。求简谐色散、振动、投影 DOS 和热力学。完整原胞 BORN 张量仅适用于 Γ 点方向修正。外部 mesh.yaml 检查平移等价重复点、统一偏移和总权重。QHA 需至少五组匹配的体积、结构和热力学数据，支持 Vinet 和三阶 Birch–Murnaghan，不在失去有效极小值时外推。
- 回归。Node 共 491 项，481 通过，10 项外部样本或环境检查跳过。另测隔离 SFTP 回环。Edge 完整 40 组、12 种尺寸及缩放、7 个桌面页面及独立分析视图。使用 `RDT_PHASE3_ONLY=1` 与 `RDT_FLOWS_ONLY=materials`、`spectra`、`ph`、`em`、`plot` 分别验收。公开算例的独立参考包括硅 252 个频率最大误差 2.902e-7 THz、11 体积在 0 和 5 GPa 的 Gibbs 能最大误差 2.424e-6 eV/胞以内，硅局域模型四条 ICOHP 与独立 LAPACK 结果相差不超过 4.928e-10 eV。公开样本与生成结果不进 Git。
- Rust → WebAssembly 首轮和复测均停止在开发原型。参见 [实验和验收规则](tools/wasm-matrix/README.md)。11 组公开输入，每轮 6897 个复厄米矩阵、110979 个频率，数值通过。两组重色散只节省约 8% 至 14%，网格耗时增加约 22% 至 24%。没有一项重任务达到耗时或峰值内存减少 25% 的门槛。保留正式 JS Worker，产品无 Rust/Wasm 求解模块和相关运行依赖。用户要求收益不明显时停止。没有新证据与明确指令勿扩展迁移。
- 体积另行评估。独立 Windows x64 Tauri 2.13.1 最小壳及加载器约 3.50 MiB，依赖系统 WebView2。仅验证本机加载及销毁宿主窗口。生产仍是 Electron。维持 Java 与 91 个 RPC 兼容面，未进行整套改写。本机工程根目录的《MatHPC-Rust原型实测.html》与《MatHPC-Rust实测数据.json》包含两次实测和独立体积估算。

### 上一阶段的界面与算例工作

- 材料分析第三、四阶段，延续 2.2.0。安装前的桌面提交为 `ae38c3d`。新安装以 `RemoteDrive/RemoteDrive-Term-App/LOCAL-SOURCE-COMMIT.txt` 为准，桌面入口仍为 MatHPC Workbench。源代码和中英文 README 在 `lammps-work`。不要推送、改版本、写 CHANGELOG 或更新手册和截图，等用户明确要求。

- 结构工作台 → 显示。剖切与局部观察用 `visual/section` 的倒易法向或实空间法向，逐镜像判断原子中心，保留完整可见键。科研图片标注用 `visual/illustration`，六种标注支持画面定位或可追踪的原子锚点，纳入历史、会话和图片。正交比例尺用于定量，透视比例尺是参考值。导出 → 动画在独立场景渲染，见 `movie-view / visual/movie-*`。仅在点击保存时写入本机 WebM 或 APNG，最多 3600 帧、128 MiB。大文件优先降低帧数和尺寸。

- `figure-board / board-view` 从科研绘图和结构图片进入，最多六个子图。插图按曲线、误差棒、图例等选取初始位置，支持拖动与手调坐标。Edge 验证了跨窗口保存图表、添加结构及导出 SVG、PDF、PNG。打包程序的 WebM 和带透明度 APNG 另存、同名拒绝覆盖及真实文件夹选择接口在隔离配置中通过，原生对话框采用测试目录。每次安装前还要重新验收最终构建。本机 IndexedDB 保存单份可跨窗口复用的草稿，检查并发版本，不持久化文件读取器。结构为 PNG，图表曲线支持矢量输出。VASP 需真实位置表，CP2K 需完整匹配坐标，LAMMPS 需选定轨迹段及唯一匹配，实际读取接口为 `trajectory.frame(index)`。相变交点取相邻实际算例并标来源，禁止外推坐标。

- 文件 → 双栏同步。原生选取本机目录，另一侧可以是当前服务器或另一个远程目录。Java `DirectorySync` 隔离根目录和 SFTP 通道，30 分钟闲置失效。每侧最多 20000 项，单批 2000 项，预览十分钟内限用一次。禁止路径越界、链接和 Windows 名称冲突，按文件暂存并校验 SHA-256，确认后覆盖，停止保留已完成项。JSch 的 mkdir 用原始路径，get、put、lstat 等使用转义后的路径。远程编辑 `web/interface/editor.js / text-edits.js` 支持高亮、查找、参数跳转、外部改动检测、三方合并，写回前再次核对服务端版本。

- `JobObservation` 只对已关注的作业从活动态到结束态的变化发提醒。Windows 托盘通知默认关闭，隐藏时还需启用后台检查。作业 → 计算流程使用 `flow-plan / flow-io / flow-view`，按依赖核对调度状态、新日志和产物。失去提交回执时暂停等待核实，不自动重试。每批就绪节点均需预览并明确提交，输入准备和跨目录复制由用户脚本负责。仅在隔离的 SSH 测试服务验证调度与传输，未接触真实集群。

- 验收入口。Node 448 项中 438 通过，10 项外部样本及环境检查跳过。Edge 完整 40 组、12 种窗口及比例、CP2K 和 LAMMPS 含匹配与缺帧检查。用 `RDT_PHASE3_ONLY` 加 `RDT_FLOWS_ONLY` 分别检查 movie、phase、inset、editor、chain、sync。动画用 ffprobe 和逐帧解码复核。运行 `tools/test_sftp_writes.js` 时可将 `RDT_TEST_SYNC` 指向单独编译的 `tools/DirectorySyncTest.java` 类目录，增加本机与隔离 SFTP 的双向验证。测试数据和截图只保存在本机忽略目录。

- 材料分析第二阶段，延续桌面版 2.2.0。第一阶段已安装的开发提交为 `9a9838c`。独立源码在 `lammps-work`，桌面安装仍用 `RemoteDrive/RemoteDrive-Term-App` 的原快捷方式。构建和安装以 `LOCAL-SOURCE-COMMIT.txt` 为准。GitHub、标签、版本号、CHANGELOG 均等明确发布指令，用户暂停双语操作手册与配套截图更新。

- 多算例汇总 → 高压相稳定性。`phase-data` 从末步证据区分原始能量、目标压力和输出压力。`equation-state` 在共同压力范围内求分段直线或三阶 Birch–Murnaghan 交点，用等体积驻点区分同一绘图区间内的两次变号。`phase-view / phase-detail` 保留手填压力、标出更低焓的竞争相，仅关联最近实际算例。电子表格保留空列。压力可留空，缺体积、能量或整胞原子数时选中错误行。已用 ASE 生成 72 组数据并用 SciPy 独立求焓。只比较静态量，不能代替声子和有限温度自由能。

- 结构工作台 → 导出 → 生成 VASP 输入。`vasp-project / vasp-project-view` 以 5.4.4 为目标整理八类计算，按导出 POSCAR 次序核对约束、磁矩和势文件元数据。仅在本机保存五文件 ZIP。不要将 POTCAR 正文、CHGCAR、WAVECAR 或登录信息放入示例和包。未运行授权版 VASP，运行前仍需用户复核参数与势。

- `phonon-data / phonon-view / science-worker` 读取 Phonopy 文本 YAML、DOS 数据和 VASP 动力学矩阵，区分质量修正表。复本相位用分数原子位置和晶胞平移。无本征矢时仅分析频率。真实 Phonopy 4.14.0 生成的合成双原子数据验证了 75 个路径点、64 个网格点和 2 个独立 q 点。图形与 DAT 测试通过。虚频仅展示位移方向。

- VASP 电子结构。`vasp-electronic* / orbital-map` 支持独立 PROCAR、双组权重、能带与 DOS 联动。`band-mass / band-mass-view` 要求线模式路径与晶胞匹配，按不同方向拟合，不跨段。核对过公开 VASP 5.4.4 PROCAR 和自旋 EIGENVAL 样本。新增数值测试见 `test_phase_analysis / test_vasp_project / test_phonon / test_band_mass`。界面专项在 `tools/test_structure_live.js` 设置 `RDT_PHASE3_ONLY=1`，分别运行 `RDT_FLOWS_ONLY=phase`、`vg`、`ph`、`em`、`evolution`，可用 `RDT_PHONOPY_REFERENCE` 指定 Phonopy 验收目录。单元测试 408 项通过，需外部算例的 10 项跳过。全量界面、12 组窗口尺寸和缩放、CP2K、LAMMPS、科研绘图专项通过。

- 结构演化第一阶段。`network-graph / network-rings / network-series` 枚举周期连接，按整数平移的秩、最短路径环及稳定 ID 统计分子、网络、成断键和删失寿命。`evolution-worker` 逐帧执行并复核帧摘要。`network-panel` 复用成键阈值，侧栏联动图、临时着色、成键事件和 DAT。`evolution-thermo` 只按确认段的精确步号关联，支持用首个采样步及原始帧步距手动校准。`md-study / log-study` 提供扫描或独立日志的分块、自相关和漂移筛查，禁止缺失、非均匀或无效数据产生区间建议。测试 `tools/test_structure_evolution.js` 和 `RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=evolution`，合成 150 帧、跨胞四元环、事件回跳、日志匹配及中英布局通过。全量单元 384 通过、10 个需额外样本的用例跳过。安装沿用原桌面快捷方式及运行目录。2.2.0 版本号保持不变，本轮未发布。

- `structure-notices.mjs` 在显示层翻译结构读取告警，保留解析器原文供元数据过滤与导出核对。连续帧若告警未变，保持展开状态。`tools/environment-live.cjs` 验证 XYZ 行号提示与截断末帧原始原因在切换语言后保留。最新常规检查使用 Git sh、VASP 公开电子结构样本和 WSL CP2K 2026.2，375 项中 365 项通过，10 项需要其他外部样本。全流程、独立窗口尺寸、语言和结构侧栏验收运行于独立演示配置。

- 科研绘图通过会话内标识跟踪误差列和目标曲线，重开图包或删除来源后保留原值，同名列不会自动替换。支持含逗号、双引号、空格和制表符的带引号表头。图包在 SHA-256 之外校验各项实际 CRC32。验收见 `tools/test_plot_archive.js`、`tools/plot-package-live.cjs`。

- 算例时间线读完后优先展示曲线，来源及末条记录可展开，悬浮读数，VASP 与 CP2K 的 MD 及有显式时间和单位的 LAMMPS 可按时间绘制。通过文件级或分块 SHA-256 摘要核对新书签，`range-index-cache.mjs`、三个解析器、Electron 与 `case-ledger.mjs` 同步。旧书签继续核对已有定位字段。`tools/workflows-live.cjs` 覆盖 2 MiB 以上、保留修改时间和大小但替换其余内容的文件，恢复原文件、切换物理量与三种分析器的记录跳转。

- CP2K 兼容 9.1 的 `[a.u.]:` 和实测 2026.2 的 `[hartree]`、`OPT|`、`FORCES|`、bar 张量。`cp2k-series.mjs` 分开 FORCE_EVAL 与 MOTION 的应力，优化文件时间 0 不作 MD 时间，须核对晶胞与张量。`reported-cutoff.mjs` 用打印精度比对实际参数，批量推荐要求同组版本一致，CP2K 同时检查项目、运行类型、原子数和两个截断能。`cp2k-scan-view.mjs` 按非扫描轴参数分组连线。`node tools/check_cp2k_native.mjs` 需手动指定 RDT_CP2K_BINARY 与 RDT_CP2K_DATA_DIR 的 Linux 路径，在本机或 WSL 运行 6 个合成 H₂ 算例，2026.2 已通过，未在本机运行 9.1 二进制。另有 `test_campaign.js` 与 `test_cp2k_output.js` 等解析器回归。

- 桌面界面由 `web/interface/refinement.css`、`quick-access.js`、`crystal.js` 控制。`Ctrl+K` 保留编辑框、终端和工作台各自的按键。`scheduler.js` 区分 Slurm/PBS 队列和历史，显示未解析行及截断提示，按 100 条渲染。`Ssh.java` 优先使用 OSC 7 目录，手动断开不再随页面切换自动重连。`TransferChecks` 在 Windows 父目录无列举权、`toRealPath()` 抛出 AccessDeniedException 时，以已规范化的绝对路径参与身份校验，保留标记、文件属性与内容校验。受限和普通用户环境本地 SSH/SFTP 测试通过。界面验收见 `RDT_DESIGN_PAGE=interaction`、`quality`（搭配 `RDT_DESIGN_ONLY=1`）、`RDT_DEBUG_ONLY=1`。VASP 公开电子结构样本支持 `RDT_ELECTRONIC_SAMPLES`。

- 科研绘图的 `plot-uncertainty.mjs`、`plot-error-controls.mjs` 支持横纵误差棒和重复样本统计。`plot-package.mjs` 按勾选曲线生成和校验 `.mathpc.zip`，仅识别本工具的未压缩 ZIP 结构，从数值表重绘，不执行包内代码或解析 SVG。`node --test tools/test_plot_archive.js` 和 `RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=plot` 测了上下界、缺失值、SD/SEM、双语布局、SHA-256 异常、SVG 字节一致和 PNG。

- `local-order.mjs` 用实际周期近邻、常规 CNA 和全邻居等权 Q₄/Q₆。`local-strain.mjs` 以参考近邻拟合形变梯度，输出 Green–Lagrange 分量、剪切、体积变化率和残差平方和。`local-environment*.mjs` 在独立线程逐帧统计，候选按相邻采样间标签的变化比例，逐原子对比固定参考帧。无效值为 NaN，须按元素、边界、ID 或确认行序核对。`node --test tools/test_local_environment.js` 与 `RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=environment` 覆盖原胞、变胞、解缠、已知仿射变化、跳帧、着色与中英文。

- 在 `density-field.mjs`、`density-worker.mjs` 与 `cube-view.mjs` 实现首组 CHGCAR/CHG 与 CUBE 的密度差分和积分，输入密度按显式单位转为 Å⁻³，三轴网格要求相符，输出 CUBE 使用原子单位。仅处理标量总密度，不含 PAW 增广占据矩阵。`node --test tools/test_density_fields.js` 和 `RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=density` 验收斜晶胞、混合单位、分量拒绝、工作台联动和导出。

- 大文件续传由 `Bridge.RegularTransfer` 和 `TransferJournal`、`TransferChecks`、`TransferParts` 处理。桌面上传走 Electron 文件句柄与原生流。至少 8 MiB 的普通文件在读写前后校验，恢复以实际长度和 SHA-256 为准，保留原文件，重名自动编号。断点保存在运行目录 `data/transfer-checkpoints`，不随配置导出。Windows 临时文件用专属标记，无法确认文件身份时退回一次性校验下载。`tools/test_sftp_writes.js` 在隔离的模拟服务器验证暂停、真实 SFTP 字节偏移、重启、断线、内容变更、替换临时文件、取消与清理，`RDT_RELIABILITY_ONLY=1` 验证控件。不要在实际账户上运行这些夹具。

- 批量计算与收敛判定由 `web/structure/campaign*.mjs` 提供。当前结构、CP2K 表单、掺杂候选和切面终止层可按序号组批，单批至多 128 个目录。VASP 的非周期结构须主动确认仅对导出副本做周期与原点转换。ZIP 不含 POTCAR 等外部依赖。远程写入仅新建，清单最后落盘，脚本与资源需再次核对才调用原有的提交接口。提交结果未知时用本机标记防止重发。按结构单独比较静态能量，需所有更高点可信且至少两个，汇总核对输入摘要、截断能及取值外的模板一致性。仍须由使用者核对外部依赖及执行环境。`node --test tools/test_campaign.js` 和 `RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=campaign` 覆盖两种引擎、预览、解包、汇总、窄窗中英文、丢失调度器回执和变更输入。未使用真实服务器提交。

- 算例时间线入口与日志回查使用 `case-timeline.mjs`、`case-ledger.mjs` 和 `case-links.mjs`。按文件版本、运行段、段内序号、原文位置及对应数值核对，禁止单独以步号认领重复记录。目录历史每个算例最多 100 条，全局上限 1200 条。作业详情按服务器解释的时间排除明显旧输出。合成浏览器验收使用 `RDT_PHASE3_ONLY=1` 与 `RDT_FLOWS_ONLY=timeline`，覆盖三种程序的曲线定位、双语、小窗和作业防误读。

- 此阶段验收时中英文手册曾暂缓更新，2.3.0 发布时已统一恢复。
- 结构工作台在 `web/structure/analysis-index.mjs` 按任务组织分析入口，`inspector.css` 区分说明、数值、来源与操作。入口键盘、触控、双语与配色回归使用 `RDT_STUDIO_ONLY=1` 和 `RDT_INSPECTOR_ONLY=1` 运行浏览器测试。
- 已清理旧的本地打包目录及重复发行压缩包。今后可直接用当前安装目录作为 ELRUN，并指定 RDT_ELECTRON_EXE 为 `MatHPC-Workbench.exe`，构建输出使用单独空目录。切勿将运行数据、诊断明细、个人算例或未合并补丁作为历史构建清理。

## 目录与入口

| 目录 | 内容 |
| --- | --- |
| `electron/` | 桌面进程、窗口、IPC、文件保存、CP2K 本机预检和批量写出 |
| `src/cn/hpc/term/` | Java 服务、SSH/SFTP、运行配置、传输和作业 |
| `web/index.html` | 文件、终端、作业与各科学窗口的入口 |
| `web/structure/` | 结构解析、索引、渲染、导出、VASP、CP2K 与 Multiwfn |
| `tools/` | Windows 构建脚本、无凭据的回环测试和科学计算回归 |
| `docs/` | 图文手册、演示截图和第三方许可 |

## 结构和分析数据流

- 文件入口按格式打开结构或计算分析。大文本由范围读取器交给 Worker，工作台只取需要的帧。正在写出的数据以完整记录为载入边界。源文件、编辑副本、视图会话和导出文件各自保存。
- CP2K 主日志与配套文件按各自实际步号、时间和能量核对。PDB 用原始注释和 `END`／`ENDMDL` 索引完整帧。普通 XYZ 可读取同一计算的初始晶胞，变胞轨迹的初始线框只用作参考。
- VASP 分析入口读 OUTCAR，并按证据关联 OSZICAR、XDATCAR 和电子结构文件。轨迹分析、周期镜像和原子属性由工作台管理，具有独立导出的数据列和单位。
- LAMMPS 1.1.7 由 `lammps-thermo.mjs` 在 Worker 中解析输出，分析窗口按日志段保留自定义列并导出 DAT。`lammps-timeline.mjs` 保存完整 dump 帧的真实步号、时间和单位，靠用户选择的轨迹段与唯一匹配打开工作台。`data` 以静态参考打开。日志和关联操作均使用文件快照。
- Multiwfn 输入是计算后的 CHG/PQR、拓扑、键级或 CUBE 文件。配对应核对的是文件角色、网格、原子坐标与关联帧。

## 验证与构建

运行 [README](README.zh-CN.md) 中的桌面构建脚本。默认创建空的运行数据目录。发布包应保持该状态，科研数据在沙箱或本机演示目录独立准备。

核心回归可使用 `node --test tools/test_cp2k_output.js tools/test_structure_workbench.js tools/test_multiwfn_results.js`。完整浏览器回归运行 `tools/test_structure_live.js`，需要可执行的 Edge 或 Chromium。设置 `RDT_DOC_SCREENSHOTS` 可重捕手册中的演示图。真实 CP2K 9.1 或 Multiwfn 样本可通过测试所声明的环境变量传入，源码仓库不附带个人算例。

手册入口为 [中文图文操作手册](docs/使用手册.md) 和 [English illustrated guide](docs/user-guide.en.md)。新增或修改功能时，记录入口、可复现样例、验收结果及相关文件。运行时账号、路径、连接参数和调试日志留在使用者本地。

## 双语界面与同步发布

- `web/i18n/en.json` 保存英文词条。界面显示文字与源文件、终端输出、输入值及计算数据分开。新增界面词条应维护英语翻译，并验证在编辑或分析打开时切换语言、重新启动、单独窗口和托盘的表现。
- 交互逻辑使用原值和内部状态判断，用户指定的连接名称用 `data-rdt-verbatim` 保护。图表回归核对拖选取消、缺步断点和降采样尖峰。
- 文件读取回归通过回环测试延迟目录和日志响应，验证切页、停止跟随与手动翻页。上传测试用内存文件验证弹窗关闭和目标目录固定。关闭工作台时，任务记录区分主动取消与解析故障。
- 版本 1.1.3 的日志分页使用 `TextPreview` 对齐 UTF-8 字符，前端存逻辑页起始字节，展示区间使用实际读出的字节范围。将 `TextPreview.java` 和 `tools/TextPreviewTest.java` 一起用 `javac --release 11 -encoding UTF-8 -d <测试目录>` 编译，再运行 `java -cp <测试目录> cn.hpc.term.TextPreviewTest` 验证跨页和未写完字符。浏览器回归会延迟对比 B 的步号匹配请求，验证索引完成时仍能载入最后一帧。
- 版本 1.1.4 的 CP2K 分析刷新会丢弃初始晶胞的缓存，当前帧重新读取同路径输入及其包含文件。结构工作台打开未索引的联动步时先读取首帧，手动定位或播放会放弃尚未完成的自动跳转。浏览器回归使用同路径输入的晶胞修改和延迟索引覆盖这两条路径。
- [格式兼容性与防呆报告](docs/format-compatibility.md) 记录 36 个拼接、合规手工编辑、续跑与异常文件案例。`node --test tools/test_format_compatibility.js` 复测。2.0.0 验收将六项历史问题纳入常规断言。
- 版本 1.1.5 的文件写入通过 SFTP 临时目录暂存。创建新文件使用 OpenSSH 硬链接或遵循 SFTP v3 的不覆盖重命名，覆盖已有普通文件则由服务端完成替换。浏览器的传输取消不受普通任务的 busy 状态阻塞。`tools/test_sftp_writes.js` 用隔离的 ssh2 1.17 回环服务器测试取消、失败、竞争重名和编辑冲突，设置 `RDT_TEST_SSH2` 为模块目录、`RDT_TEST_RUNTIME` 为包含 `build/` 和 `lib/` 的 Java 运行目录即可执行。
- 版本 1.1.6 的本机 CP2K 预检使用固定 WSL 启动命令。工作目录、程序、依赖和输入正文通过 UTF-8 标准输入传入，仅在 WSL 内写临时 INP。结果继续使用 `RDT_DEP_*` 和 `RDT_CP2K_EXIT`。启动阶段失败通过 `RDT_WSL_STAGE` 转成对应说明。设置 `RDT_CP2K_BINARY`、`RDT_CP2K_DIRECTORY`、`RDT_CP2K_DATA_DIR` 可运行新增的原生 WSL 测试。
- 版本 1.1.7 的 LAMMPS 解析、导出及轨迹匹配可用 `node --test tools/test_lammps_thermo.js` 验收。设置 `RDT_LAMMPS_ONLY=1` 后运行 `tools/test_structure_live.js`，覆盖右键入口、导出、跨重启匹配、缺帧、记录截断及中英文。手册演示截图来自该合成算例。Windows 安装目录的 `RELEASE-COMMIT.txt` 记录构建提交。
- 版本 1.1.8 将 LAMMPS 日志读取接入 `lammps-source.mjs` 的范围快照。追加时复用已结束的行，重读未完成的末行。段关联、原子列映射及视图数据都在本机保存。`msd.mjs` 使用 dump 时间或经 `lammps-session.mjs` 核对的日志时间。原生轨迹分析从完整且单一的运行段取帧。浏览器 LAMMPS 测试另覆盖刷新、取消、双向打开、映射和从两种来源读取 MSD 时间。
- 版本 1.1.9 的原子属性历史由 `lammps-properties.mjs` 在 Worker 中分段计算。`md.mjs` 和 `md-stream.mjs` 只在分析请求时读所选原子属性列。ID 曲线核对显式 ID 及已知类型和元素，类型或分子曲线按每帧归属统计。DAT 保留缺值与成员计数。`node --test tools/test_lammps_properties.js` 验证流式取列、跨段输入、缺失值、类型配位与 MSD。Workbench 的双语全流程用 `RDT_LAMMPS_ONLY=1` 复测。Windows 安装位置为 `<installation directory>`，发布提交由 `v1.1.9` 标签和 `RELEASE-COMMIT.txt` 记录。拓扑往返和独立的 `fix ave/*` 数据分析是后续迭代。
- 版本 2.0.0 在 `doping-panel.mjs` 和 `doping.mjs` 中实现基于维护者 `dope` 脚本流程的替位掺杂。Worker 在当前模板上有限枚举或按种子采样。Moyo 操作须能映射为一一对应的位点排列，同时核对类型和约束。对照只核对同一输入晶胞和未弛豫位点。ZIP 带原位点 ID 清单，应用走现有工作副本和撤销栈。`node --test tools/test_structure_doping.js` 和 `RDT_DOPING_ONLY=1` 的浏览器专项覆盖等价性、约束、取消、批量 ZIP、双语与已有结构排除。正式安装路径沿用 `<installation directory>`，对应 `v2.0.0` 与 `RELEASE-COMMIT.txt`。
- 版本 2.0.1 将 ZIP 结构序列化与打包移入现有结构 Worker。只在当前工作副本和结果仍有效且打包完成后调用保存桥。绑定选区的生成任务跟踪待替换元素的位点集合，选区变化时取消并丢弃迟到结果。PDB 替换同时清理独立电荷字段。掺杂专项覆盖延迟计算、延迟打包取消、关窗与后续重试。
- 版本 2.0.2 将工作台的原子与键外观合并。`opacity-controls.mjs` 把匹配对象的不透明度覆盖写入当前工作台会话，`viewport.mjs` 在实时画布和图片导出中解析覆盖，并对原子按投影深度柔化。原子和键的默认总体不透明度均为 100%，首次加载旧全局设置时采用该默认值。有显式外观的会话保留原设置。共用表面材质由 `surface-depth.mjs` 定义，键样式只控制圆柱、实线或虚线。`doping-panel.mjs` 在同一批预览与应用之间保存母结构，浏览器专项覆盖连续应用、绝对位点数和滑条。双语新增截图来自合成结构。
- 版本 2.0.3 通过 `element-color.mjs` 在同一个颜色面板同步 RGB、HSL 和色板，底层依旧保存 sRGB 十六进制色。侧栏与画布等宽并独立滚动。掺杂结果根据 Worker 的 `exhausted` 和 `symmetry` 明示候选不足原因。`surface-builder.mjs` 基于最简米勒指数的周期相位列出层间中点及距离，UI 可选最大间距或手动候选。原晶胞切面是临时画布叠层，薄片预览才进入编辑确认。单侧真空通过移动生成晶胞原点保持晶胞厚度和薄片构型。回归检查偏移变化、两侧与单侧预览、ExtXYZ 导出和双语界面。
- 版本 2.0.4 按用户更正恢复窄侧栏，双列布局由结构区决定共同高度，工具内容独立滚动。`viewport.mjs` 按相机深度分层并对远层做图像模糊，作用于原子、键和图片导出，旧淡化强度不迁移到新景深设置。撤销、重做入口移到画布上方，工作副本的历史按操作顺序覆盖结构和可见性，原始帧可撤销画面操作。`RDT_DEPTH_ONLY=1` 在 Edge 对照前后像素并检查透明 PNG，掺杂专项检查侧栏下边缘。
- 版本 2.0.5 把 `web/index.html` 中远程列表的重命名入口改为应用内输入表单。表单固定右键时的服务器与源路径，失败保留输入，成功且仍在相关页面时跳过缓存刷新。`Bridge.java` 按同目录操作校验目标、检查已有同名项并转义 SFTP 通配符。使用 `RDT_RENAME_ONLY=1` 复测菜单到提交的完整交互，回环 SFTP 测试覆盖目标冲突与带通配符字符的字面文件名。
- 版本 2.0.6 用正交方向矩阵累积屏幕轴和晶轴旋转，仍可恢复旧 Euler 角会话。手势结束时记录相机快照，滚轮合并入同一步。视图与结构编辑共用撤销栈。`style-presets.mjs` 保存本机预设，体系样式按元素集合、周期和单位匹配，个体覆盖额外核对编号与顺序。`RDT_STYLE_ONLY=1` 验证样式、角度和历史，浏览器全流程验证保留多个晶胞外对象。发布提交由 v2.0.6 标签与安装目录的 `RELEASE-COMMIT.txt` 记录。
- 版本 2.0.7 支持三根晶轴上的自定义实数角度。体系样式增加相对相机快照，使用目标显示范围与画布尺寸还原旋转、缩放及平移。旧预设缺少视角字段时继续只应用已有样式。`RDT_STYLE_ONLY=1` 覆盖自定义角度、大小不同结构的视角、晶胞外原子样式、旧预设和撤销重做。
- 同版 `viewport.mjs` 将黄色固定标记收集到 3D 几何之后绘制。专项用完全被前景球遮住的固定原子验证常规、Canvas 回退及透明 PNG 像素。
- 版本 2.0.8 应用户更正，将固定标记作为原子深度处的圆环交给表面合成器。Canvas 回退按原子顺序同时绘制圆环，导出沿用绘制路径。`RDT_STYLE_ONLY=1` 核对无遮挡、部分遮挡、完全遮挡、半透明前景及透明 PNG。
- 版本 2.0.9 新开工作台从默认外观和视角初始化，快速保存和命名会话仍可在会话管理中恢复。显式链接仍打开指定帧。定角旋转在相机坐标中作用，支持无晶胞结构和 ±5°、±10°。样式同名替换使用面板内确认。`RDT_STYLE_ONLY=1` 覆盖实际点击和键入、同名保存、重开默认、手动恢复与定角旋转。桌面安装在 `<installation directory>`，版本提交见 `v2.0.9` 和 `RELEASE-COMMIT.txt`。
- 版本 2.0.10 在翻译前登记面板名，兼容以前以英文面板名保存的会话，并在会话中保存定角旋转的选项。快速保存按需从本机读取。样式预设监听同源窗口的存储事件，并在可见性相同的情况下保留选择。`RDT_STYLE_ONLY=1` 覆盖语言切换、旧英文会话、同源窗口同步与重复应用。发布提交见 `v2.0.10` 和安装目录的 `RELEASE-COMMIT.txt`。
- 版本 2.0.11 将元素图例移到结构工具栏。沿用会话中的元素图例折叠项，`RDT_STYLE_ONLY=1` 核对默认展开、收起侧栏、图例折叠和会话恢复。发布提交见 `v2.0.11` 和安装目录的 `RELEASE-COMMIT.txt`。
- 版本 2.0.12 在 `loadFrame` 中识别同帧定位，保留当前显示和撤销历史。跨帧时，只作废从上一帧开始的点选。计算分析联动通过核对且成功打开目标后才离开编辑副本。`RDT_STYLE_ONLY=1` 核对同帧定位、前后两次 PNG 和失效联动，`test_structure_visual.js` 覆盖跨帧点选。发布提交见 `v2.0.12` 和安装目录的 `RELEASE-COMMIT.txt`。
- 版本 2.0.13 维护文件直达与文本回退、传输取消与历史、作业查询与详情及核时、工作台帧导航与会话、预览图例、图片导出状态和 LAMMPS 列映射。`RDT_RELIABILITY_ONLY=1` 跑 `tools/test_structure_live.js` 可复现慢响应、损坏会话和延迟首帧。LAMMPS 单位回归在 `tools/test_lammps_thermo.js`。发布提交见 `v2.0.13` 和 `RELEASE-COMMIT.txt`。
- 版本 2.0.14 的跨模块排查由 `RDT_DEBUG_ONLY=1` 浏览器路径、`test_sftp_writes.js` 的回环 SSH/SFTP 与 PTY、结构格式和分析单测组成。回环测试在 Windows 上从实际 JDK 的 `bin` 目录启动 Java。`RDT_TEST_RUNTIME` 指向已编译的 `build` 和 `lib` 的共同父目录。`RDT_TEST_SSH2` 指向 `ssh2` 1.17 模块。桌面发布提交见 `v2.0.14` 和安装目录的 `RELEASE-COMMIT.txt`。
- 版本 2.0.15 在 `workbench.mjs` 中将原子表升为独立页签，保留共同的选区、筛选和删除状态。原子约束放在编辑页。会话用稳定的页签标识保存，读取旧数值时按原四个页签映射。`RDT_ATOM_TABLE_ONLY=1` 验证快捷入口、批量作用范围、旧会话恢复和双语截图。桌面发布提交见 `v2.0.15` 与安装目录的 `RELEASE-COMMIT.txt`。
- 2.1.0 的工作台使用半开范围 `[start,end)` 直接更新扩胞工作副本。原子表、分析与结构导出读取该副本。周围镜像与按阈值补全的边缘对象是显示辅助。旧会话和体系样式的 `imageA/B/C` 每侧数值 `n` 恢复为 `[-n,n+1)` 的显示辅助范围。原子表删除保留可恢复记录，画布 Delete 只隐藏。操作历史保留最近 40 步和独立的初始状态。晶胞修改和回卷使用画布实时预览。`RDT_PERIODIC_ONLY=1` 用合成结构核对原子数、导出、线框、删除恢复、历史和源结构保护。
- 本地验收包位于 `build-desktop-workbench-preview/`，以空配置构建。预览与正式桌面程序共用回环端口，启动预览前从托盘完全退出正在运行的桌面程序。
- 2.1.0 的工作台交互优化包括原子表按状态与子胞筛选、批量操作、保留取景、侧栏历史、导出数值摘要和分析来源提示。会话中的可选工作副本通过 `recovery.mjs` 保存到 IndexedDB 的独立键，视图会话只保留引用，自动恢复点轮换独立进行。删除或替换会话时释放对应快照。
- 2.1.0 同时包含胞外设置继承、历史跳转提速、原始结构对照、自定义像素取景、切面侧视和景深斜率。安装保留现有运行数据和个人配置，本地验收安装的提交见安装目录内的构建记录。
- 2.1.0 的变更和回归边界见[发布核对记录](docs/release-audit-2.1.0.md)。CP2K 片段入口在 `structure/cp2k-input.mjs`，输入生成器与参数树共用 `structure/cp2k-parameter-guide.mjs` 的试算说明。目录、桌面快捷方式和运行数据沿用上一版。
- 2.1.5 的固定层浸没用 `structure/visual/fixed-layer.mjs` 定义液面，视口和图片导出按每个表面点判断浸没。默认着色三个方向全固定的原子，参考面在可移动原子的投影内被遮掉。分析按问题分组，并提示原结构、原始轨迹和工作副本。用 `RDT_FIXED_LAYER_ONLY=1` 验证画布、图片、双语导航和导出。英文界面缺陷单列于[排错记录](docs/analysis-english-audit.md)。
- 2.1.5 的约束外观入口与原子、键外观同级。液体几何在 `structure/visual/fixed-layer.mjs` 计算，视口用实际显示半径定自动液面，部分固定默认不参与，可通过独立复选框启用。`workbench.mjs` 提供当前可见的同源项给原子表及 `selection-panel.mjs`，包括隐式的跨周期键端点。`RDT_FIXED_LAYER_ONLY=1` 测浸没、实际点击镜像、分析与导出，`RDT_PERIODIC_ONLY=1` 测实体扩胞。桌面位于 `<installation directory>`，源码版本以安装目录的 `LOCAL-SOURCE-COMMIT.txt` 为准。
- 2.1.5 在 `workbench.mjs`、`visual/viewport.mjs` 和 `periodic-visibility.mjs` 同步边缘阈值、跨周期键端点与手动保留，按可见出现位置选择等价原子。回卷仍只处理源坐标。用 `RDT_BOUNDARY_REPAIR_ONLY=1` 验收，`RDT_LOCAL_PERIODIC_FILE` 可指向本机 POSCAR 算例复测。文档截图来自合成结构。
- 2.1.5 用 `appearance.fixedLayer.includeBonds` 持久化「键同步浸没」。按键的两端分别检查约束和所在晶胞的液面。深度缓冲与 Canvas 回退使用相同颜色。测量点由原子索引和晶格平移组成，并与当前可见位置同步。`RDT_FIXED_LAYER_ONLY=1` 核对两种渲染器、撤销和 PNG，`RDT_BOUNDARY_REPAIR_ONLY=1` 继续验收胞外镜像、成键和测量。
- 2.1.5 起产品名称为 MatHPC Workbench，发布包入口为 `MatHPC-Workbench.exe`。保留 Electron 包名 `remotedrive-term`、原位安装目录及后端应用标识，以延续配置和数据。GitHub 仓库为 `gchenustc/MatHPC-Workbench`，发布提交用 `v2.1.5` 和安装目录的 `RELEASE-COMMIT.txt` 核对。
- 2.1.5 在 `web/index.html` 用 `rdt.overview.hidden.v1:` 保存仅用于概览的移除状态。算例和访问条目按服务器与路径区分，下载按传输 ID 区分并兼容旧记录。用 `RDT_OVERVIEW_REMOVE_ONLY=1` 验证刷新、传输记录、再次访问和双语按钮。CHANGELOG 以北京时间记录发布日期，在每个版本内按语言和模块编号。
- 2.1.10 压缩概览卡片高度。折叠列表最多两条，长路径和作业名使用单行省略与悬浮全文，收藏附加信息在展开时显示。`RDT_OVERVIEW_REMOVE_ONLY=1` 验证紧凑行高、对齐、展开滚动和原有移除操作。
- 2.1.10 修复 CP2K 良调 HILLS 缩放、LAMMPS 日志步号唯一性与 data 边界舍入、概览传输 ID 冲突、作业跨窗口关注冲突。使用 `test_cp2k_science.js`、`test_lammps_thermo.js`、`test_structure_md.js`、`RDT_OVERVIEW_REMOVE_ONLY=1`、`RDT_RELIABILITY_ONLY=1` 和回环后端核对。旧版概览只记录下载 ID，相同 ID 对应多条历史时迁移到最新一条。曾用旧版生成的良调自由能 DAT 或使用含重复步号的日志时间绘图时，可在此版本重新分析。
- 2.1.10 修复三个分析器的边界情况。VASP 的 `parseOszicar` 遇到迭代回退或无效步摘要会清除未完成电子曲线，`matchOszicar` 保留非共线 `mag` 三分量。CP2K `.bs` 使用同一 k 路径组内的双自旋证据识别缺失通道，COLVAR 文件与解析设置变化会作废旧结果和进行中的读取。LAMMPS 手动映射时间列保留能缩小核时容差的原文精度。分别用 `test_vasp_output.js`、`test_cp2k_science.js`、`test_lammps_thermo.js` 和 `RDT_CP2K_ONLY=1` 复现与验收。
- 2.1.10 修复原先在 960 × 700 复现的画布位置过低。工作台根据正常文档流中的实际可用高度分配画布空间，短窄窗口默认收起画布工具。主窗口、独立科学窗口和 PDF 对话框初始尺寸受显示器工作区约束。界面缩放保存在本机网页存储 `rdt.uiScale`，原生 IPC 同步当前打开的主窗口和科学窗口。`RDT_RESPONSIVE_ONLY=1` 用 12 组窗口和缩放组合检查六个主页面、结构工作台、VASP、CP2K、LAMMPS 与电子结构，以及从同一内容窗口模拟的独立布局。高 DPI 重绘由 `canvas-resize.mjs` 处理。
- v2.1.10 发布版让结构画布和右侧工具在 960 × 700 同时可见。工作台内容宽度达到 640 CSS px 时并排，小于 640 CSS px 时通过「查看结构工具」「返回结构视图」切换查看位置。`RDT_RESPONSIVE_ONLY=1` 验证首屏画布与五个工具标签同显、单列跳转、键盘焦点和当前工具标签保留。发布提交用 `v2.1.10` 标签、ZIP 内的 `RELEASE-COMMIT.txt` 及本机安装目录的同名文件核对。ZIP 自带空运行目录。
- [维护约定](AGENTS.md) 记录桌面与 GitHub 同步发布流程。本地开发和桌面验收沿用最近正式发布的版本号，用 Git 提交核对安装来源。用户明确要求发布后，对照上一个正式标签汇总期间改动，默认只将版本号末位递增一次。主版本号或中间位按用户另行指定调整。发版时核对双语 README、手册、[更新日志](CHANGELOG.md)、Release 标签、附件与桌面安装版本。

## 2.1.11

- CP2K 输入生成器的 `cp2k-builder.mjs` 按实际任务写 `EACH`，位置、晶胞、力、应力、热力学和重启分别设置间隔。变胞预设核对帧间隔。生成器提供能带路径、布居和 CUBE 选项，以及 Poisson 边界、晶胞约束和 `NPT_F`。用 `test_cp2k_workflows.js` 核对展开输入、边界、独立间隔、相容性和重启元数据。
- `cp2k-delivery.mjs` 生成带依赖清单的模块化项目 ZIP。默认从目标 CP2K 数据目录查找的文件、已附加文件和待补齐路径分别显示。用户选定的配套文件按字节保存。整套项目模板在 `rdt.cp2k.templates.v1` 保存到本机网页存储，由项目编辑器按原文行暂存修改，工作台打开副本。原子编号变化时核对引用和固定轴。模板数据和用户附加文件只留在本机。
- CUTOFF 和 REL_CUTOFF 的经验初值按元素、MOLOPT 基组和 GTH 赝势给出。以本机 Multiwfn 3.8(dev) 样例的 350／50 Ry 为常规参考。两档更保守的建议是本项目的经验起点，由用户点击后写入表单。自定义组合需自行选择，当前值和原有扫描设定独立。
- 远程文件工具栏下的容量通过 `fileSystemCapacity` 查询当前目录所在文件系统。后台命令为 `df -Pk`，路径按字面传入，列表先渲染，查询结果短期缓存。回环 SSH 用含空格和引号的路径核对实际参数、容量字节及短输出读取。
- CP2K 预检的 `cp2k-library.mjs` 按展开输入中的 FORCE_EVAL 与 KIND 建立库查找。SSH 与 WSL 共用 `cp2k-library-probe.sh`。从工作目录与 CP2K 数据目录检查文件、元素、别名及行号，从 GTH 配置读取价电子数。未定位文件、缺失条目、重复条目和无法核对的配置单独报告。取值建议复用已有 KIND 网格初值。
- PBE0、HSE06 和闭壳层 ADMM 的预设使用 CP2K 9.1 Γ 点单点方案。三维周期 PBE0 的截断长程修正需要 `t_c_g.dat`，它进入项目依赖表。辅助基组与轨道基组分别检查，常见元素的 AUX_FIT 候选按 9.1 库名称显示。语法、库条目与计算收敛是三项独立验证。
- 发布来源由 `v2.1.11` 标签和 ZIP 内的 `RELEASE-COMMIT.txt` 核对。桌面安装目录为 `<installation directory>`。PBE0、HSE06 和 ADMM 输入生成、界面与回环 SSH 预检已验收，实际求解仍需在目标 CP2K 9.1 环境试算。

## 2.2.0 · 2026-12-12

- [GitHub Release](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v2.2.0) 的版本标签为 `v2.2.0`。后续发布从此标签开始汇总新改动。发布时同步 `VERSION`、中英文 README、图文手册、分模块编号的双语更新日志及发行说明。
- 桌面安装目录为 `<installation directory>`。桌面端与 Windows x64 ZIP 的 `RELEASE-COMMIT.txt` 和标签指向同一提交。更新现有桌面版时保留运行数据，发行 ZIP 不包含运行数据。程序包根目录同时保留 `HANDOFF.md` 和 `开发交接.md`，便于从 README 打开。
- 本次覆盖本地工作区、多算例汇总、绘图、作业进度、结构工作台、桌面重构和计算分析修复。下列记录按开发阶段列出。验收使用隔离桌面环境、合成数据和本机 SSH/SFTP 回环。真实调度器、求解器和外部样本仍需在相应环境下验证。
- 发布附件为 `MatHPC-Workbench-2.2.0-Windows-x64.zip` 及同名 `.sha256`。版本、安装包来源和下载校验分别核对 `VERSION`、`RELEASE-COMMIT.txt` 与 GitHub Release 附件摘要。下次未收到发布指令时继续使用 2.2.0，只更新本机并记录本地提交。

- CP2K 预检和结构导入共用 KIND 的元素、基组和赝势解释。识别别名、三参数基组、每个 KIND 的赝势文件，以及输入内定义的基组与赝势。CP2K 9.1 先读外部基组再合并内联基组，打开前置基组文件失败时也不会跳过它。用 `test_cp2k_workflows.js` 的组合输入及目标机 POSIX 模拟核对。
- CP2K 生成器和项目草稿编辑后清除上一份语法和库报告，目标切换也清除关联诊断链接。进行中的结果按完整输入和目标字段核对，避免用过期结果覆盖界面。
- 断开连接或保存、删除连接后清空远程容量缓存。侧栏版本号从后端返回的运行包 `VERSION` 获取，与桌面包版本一致。完整浏览器回归覆盖以上入口，打包测试核对两个版本来源。

### 2026-12-12 第一阶段排错

- 第 1–4 项覆盖 CP2K 输入重新生成。核对 CELL_OPT 外压、约束、夹角及力和位移阈值，MD 各 PRINT 开关、间隔和主日志设置，以及常用单位与 KIND 专属赝势库。非标量压力和不支持的单位会提示核对。用 `test_cp2k_workflows.js` 和 `RDT_CP2K_ONLY=1` 验证。当前环境没有实际求解器，专属库的文件名在预览、ZIP 依赖表和预检中核对。
- 第 5–7 项修复 VASP 同步号重新起算时混用上一段离子数据、LAMMPS 首行缺值或并行警告导致漏读、手动映射步号或时间后未按续跑分段。用 `test_vasp_output.js`、`test_lammps_thermo.js` 及 `RDT_LAMMPS_ONLY=1` 核对日志、轨迹关联和时间轴。
- 第 8 项用 `range-index-cache.mjs` 核对整个旧文件前缀，覆盖 LAMMPS、CP2K、OUTCAR 和 XDATCAR。超过 1 MiB 时优先让目标机计算限长 SHA-256，无法使用时分块读取。旧版抽样索引首次打开时可能重建。参见 `test_snapshot_verification.js`。跟随模式仍按大小和修改时间触发检查，等长且时间戳未变的手改内容请主动刷新。
- 第 9–11 项用 `test_structure_coordination.js`、`test_structure_msd.js` 验证精确半径累计配位、半胞上限钳制和 MSD 元素交叉筛选。累计配位的横坐标为 `coordinationRadii`，直方图使用 `radii`。DAT 包含截断与最大半径的采样点。
- 第 12 项默认下载、重新下载及批量下载均在提交临时文件时分配不重名路径，只有明确的另存为操作允许覆盖。用 `test_sftp_writes.js` 回环测试并发下载、取消和实际保存路径。
- 第 13–15 项区分 Slurm 排队申请与占用，解析含竖线的作业名，按 `sacct -T` 限定的服务器时间区间计算每日核时。跨日分摊按时长估计，总和保留 CPUTime，真实集群调度器仍需现场核对。使用 `RDT_RELIABILITY_ONLY=1` 验证。
- 本次单元及格式回归 266 项通过，15 项依赖外部样本或程序而跳过。完整 Edge 回归和三个专项通过。手册图 186–189 均为模拟数据。

### 2026-12-12 第二阶段

16. 本地工作区在 `electron/local-workspace.js` 限定原生选择的文件或目录，以虚拟路径复用科学读取接口。父窗口更换选择后，旧独立窗口保留原范围，最后一个窗口关闭后释放。本地读取不加入远程最近访问。批量导出由用户选择本机位置。用 `test_local_workspace.js` 和 `RDT_LOCAL_ONLY=1` 验证。
17. CP2K 生成器用 `cp2k-diff.mjs` 和 9.1 参数表比较原输入与生成值，自动保留的输入只随当前 settings 对象存活。用 `test_result_review.js` 核对单位等价、恢复默认、重复坐标和 KIND 顺序。
18. `result-review.mjs` 供三个输出窗口共用。按段区分显式失败、未报告、结束标记、步号重置、结构帧覆盖和共同参数变化。结果只代表当前快照，不能据此认定模型有效或计算已收敛。
19. LAMMPS 日志分块读取、分页面存储数值，检查旧前缀后从完整行边界追加。支持完整重读、按页核对原文和曲线峰谷缓存。单行上限 4 MiB。DAT 导出仍在内存中构建。用 65 MiB、266240 条已完成记录和半条续写数据验证，另测 CRLF、YAML 和多行输出。

第二阶段补充验收

- OUTCAR 索引版本设为 2，旧索引会重新扫描。FEXCF、EDDDAV 等异常保留首次出现的行号。CP2K 分开统计 SCF 消息和完整力评估，分开展示轨迹帧匹配率与主序列坐标覆盖率。拼接文件里启动后未打印版本号就中止的段独立保留。LAMMPS 热力学表外的错误单列。用 `test_result_review.js` 核对三类结果、跨段归属和英文科学单位。
- LAMMPS 选点、列映射、轨迹关联和工作台日志时间依据都需要核对原有内容。旧偏好没有校验摘要时需重新确认映射及关联。用 `test_local_workspace.js` 和 `RDT_LOCAL_ONLY=1` 检查首行相同的同名替换。用 `RDT_LAMMPS_ONLY=1` 验证中途改写时间后 MSD 拒绝旧关联，恢复原文后可继续计算。
- 先后做了 2,181 次和 2,144 次逐字节追加对照，增量解析与从头解析结果一致。第二组已纳入 `test_local_workspace.js`。独立 Electron 演示副本使用空配置和合成数据，同时打开日志与结构窗口，关闭父工作区后继续读取 65 MiB 日志，补完第 266,241 条记录，核对原文再完整重读。没有连接真实服务器。

单元回归 287 项通过，15 项缺少外部样本或工具跳过。完整 Edge、离线流程、CP2K、LAMMPS 专项及 12 组尺寸与缩放测试通过。手册图 190–199 只使用合成数据。

### 2026-12-12 第三阶段

1. 多算例汇总。`calculation-source.mjs`、`calculation-worker.mjs` 和 `calculation-summary.mjs` 复用三类输出解析器，按文件、运行段、物理量和单位记录数据。`case-summary-view.mjs` 接入本地、文件页和算例主页。默认最多勾选 20 个目录，可手动展开子目录。筛选后按勾选行导出 DAT。叠图最多 24 条，同一文件的多个运行段合并为一次读取，并重新核对分块摘要。只在有可靠依据时比较，不换算不同物理量或缺失单位。
2. 科研绘图。`figure-studio.mjs`、`publication-plot.mjs` 和 `plot-data.mjs` 负责曲线编辑、数值表、绘图样式和 SVG 共用预览。入口覆盖三类主曲线、MSD、RDF、LAMMPS 原子属性和多算例。独立数值表用「本地 → 打开方式 → 科研绘图」，上限 12 MiB。`rdt.research.plotStyles.v1` 只存样式，曲线数据、路径和标题不入库。电子结构专用导出保持独立。
3. 作业计算进度。`job-progress.mjs` 从 Slurm 或 PBS 详情获取候选输出。排队时跳过，多候选手选，超过 32 MiB 手动读取。每 30 秒刷新可选。计时使用明确的运行终点和最近至多八个计时样本的中位数，LAMMPS 优先使用 CPULeft。续算绝对结束步号可手填，优化上限和冲突参数不用于自动估时。批量目录及结构统计传 `noRecent`，旧配置补齐缺少的列表和映射。
4. 结构差异报告。`structure-changes.mjs` 和 `structure-changes-view.mjs` 通过 `compareWorkingCopy` 复用按稳定 ID 的配对。编辑和导出面板对照原始帧，显示净变化、原点、晶胞、PBC、约束及位移。直接位移和最小镜像位移可切换，后者要求相同晶胞和明确的周期边界。完整和筛选 DAT 均写到本机，显示隐藏不计为删除。

验收使用合成数据和本机 SSH 回环，未连接实际集群。`tools/test_research.js` 覆盖 18 个专项，全套 Node 测试 305 项通过，15 项因外部样本或工具未配置而跳过。`RDT_PHASE3_ONLY=1` 运行 `tools/test_structure_live.js`，专项脚本为 `tools/research-live.cjs`。复验了两种语言、四种弹窗尺寸、同大小日志改写、混合单位、取消、多段日志、导出及 Slurm/PBS 模拟作业。完整 Edge、离线、可靠性、12 组尺寸及缩放、CP2K、LAMMPS、周期边界和原子表回归通过。手册图 200–209 使用独立的演示配置。`tools/test_sftp_writes.js` 另验批量只读不覆盖最近访问及普通打开记录。


### 结构工作台布局与出图

1. `web/structure/workbench-shell.mjs` 管理画布常用工具、搜索、弹出菜单及底部轨迹条。`task-deck.mjs` 管理显示、原子表、编辑、分析、导出任务和旧会话映射。窄窗口的工具抽屉、焦点与内滚动样式在 `workspace.css`。子任务按钮保持挂载，切换语言时不遗漏隐藏任务。
2. `surface-editor.mjs` 管理十种材质、五种风格、光照与景深设置。旧会话缺少渲染风格字段时读取经典光照与显示半径。新比例只影响显示，成键和结构数据沿用原始值。约束和浸没沿用现有编辑模型。
3. `visual/materials.mjs` 为原子、键与样片提供相同的光照。`soft-shadows.mjs` 和 `surface-depth.mjs` 绘制软阴影及可见表面。`lens.mjs` 逐像素控制弥散半径，预乘颜色并校正实心区域的不透明度。`surface-renderer.mjs` 对高分辨率图片重叠分块。非常大的场景和受限设备有简化绘制。
4. `visual/vector-context.mjs` 输出可编辑 SVG，桌面 PDF 复用原生矢量打印通道。矢量图采用渐变及近似遮挡，省略接触阴影与景深。保留所有渲染细节时用 PNG 或 TIFF。SVG 支持透明背景，PDF 使用当前背景。
5. `tools/test_material_studio.js` 覆盖显示半径、旧会话、光照、弥散、接缝与 SVG。设置 `RDT_STUDIO_ONLY=1` 运行 `tools/test_structure_live.js` 验证实际点按、七组窗口和语言切换。双语操作手册的 210 至 229 号图片由合成数据生成。隔离桌面窗口测试写出 2400 × 1600 的四种文件，普通结构 PDF 内有渐变对象且未嵌入位图。

### 桌面导航、阅读器、任务与分析界面

1. `web/interface/shell.js` 与 `desk.css` 管理主导航、概览与文件。新用户从交互晶体旁的按钮进入本机或添加服务器。已有记录时显示常用入口和紧凑卡片。侧栏宽度偏好只写本机。模型由 `crystal.js` 绘制，支持拖动、方向键及复位。系统首选减少动态时跳过装饰动画。
2. `symbols.js` 提供本地图标与标志。运行 `RDT_RENDER_BRAND=1`、`RDT_DESIGN_ONLY=1`、`RDT_DESIGN_PAGE=welcome` 对应的隔离界面流程可生成 PNG、ICO 和托盘图标。窗口、托盘和桌面快捷方式使用对应文件，保留上游 Electron 运行文件。设置与凭据表单在 `preferences.js`。用户输入、路径及终端输出保持原样。
3. `activity.css` 管理作业、终端、传输、阅读、编辑与本地任务。注意保留一个远程 PTY，变更布局只重新适配大小。远程文件页 Ctrl+F 筛选目录，预览和编辑窗口 Ctrl+F 查找文本。`reader.js` 管理带双行号的差异段跳转和当前片段异常定位。`reader-charts.mjs` 画两张共用横坐标的曲线，支持点选、键盘、PNG 与科研绘图。超过 6000 个数据点先均匀抽样。
4. `science.css`、`web/structure/analysis-ui.mjs` 管理算例及 VASP、电子结构、CP2K、LAMMPS 图表侧栏。加宽图表保留当前分析实例，Esc 恢复。CP2K 生成器提供三个快捷入口，项目编辑器区分原文件、未暂存文字和已暂存副本。检查中英文界面时同步验证模态窗口、长关键词和深色模式。
5. `tools/test_structure_live.js` 配合 `RDT_DESIGN_ONLY=1` 验证主要界面和弹窗，另设 `RDT_DESIGN_PAGE=interaction` 测试键鼠、图表、单终端会话以及两种语言、五种视口和八个界面组合。`RDT_LANGUAGE_AUDIT=1` 检查显示文字。新手册图 230 至 293 使用合成数据。12 组响应式回归、完整 Edge 回归、掺杂与工作台专项均通过。Node 测试通过 320 项，16 项因平台、专用程序或外部样本条件跳过，无失败。
6. 结构工作台与其余界面改动一同纳入 2.2.0。桌面快捷方式指向 `MatHPC-Workbench.exe`，图标位于 `resources/app/runtime/web/interface/mathpc.ico`。发布版本的实际构建提交见安装目录的 `RELEASE-COMMIT.txt`。

## 2026-12-14 local preview: LAMMPS bond topology

- v2.3.0 remains unchanged; this is a local, unpublished working-tree preview from the v2.3.0 base.
- File Bonds are read and written with atom-ID and type validation. An explicit zero-bond topology is preserved. Distance mode is opt-in when a corrupt file topology is present.
- LAMMPS labels default to on, while explicit per-file settings follow the selected frame and are reloaded only for the same source and dump column mapping. Same-directory metadata fills gaps only for literal, unambiguous evidence; masses are suggestions.
- Local validation uses synthetic LAMMPS fixtures and a loopback renderer test. The existing desktop installation and real remote servers were not touched.

## 2026-12-14 local preview: research workflow upgrades

- Upgrade items 2–6 share one unpublished working-tree preview at VERSION 2.3.0. The earlier LAMMPS work is retained. SSH import/connection diagnostics are intentionally out of scope.
- Jobs > Job details separates scheduler status from observed log evidence. Restart preview is available from the same-folder job output and from the case timeline; it never writes or submits.
- Case summary and batch results gate comparisons using available identity, normalization and physical/calculation settings. Unknown evidence stays visible. Local provides read-only LAMMPS dump seam preview and a separate export.
- Case timeline exports a reviewed, sanitized research handoff ZIP locally. Raw structures, credentials and connection details are not automatically included.
- Acceptance entry: node tools/test_upgrade_acceptance.js. Use --browser with the installed local Edge executable and --package with the independent preview directory for renderer and package checks.

## 2026-12-14 local build: structure tools and VASP workflows

- This local working-tree build retains the installed research workflow features 2–6. It uses the ordinary desktop shortcut, not a separately delivered preview, and does not change the public release tag.
- Structure tools: geometric adsorption candidates; two-slab in-plane interface matching; independent atomic matching with explicit unmatched and ambiguous rows.
- VASP tools: geometry-only initial NEB image export, model-explicit gas/adsorbate thermal corrections, and neutral, symmetry-inequivalent vacancy/substitution geometry candidates. These tools do not launch a calculation or submit a job.
- Update controls live under Settings > About. Only the official project's stable GitHub releases are eligible. Explicit downloads show real progress and require SHA-256 verification; installation is started by the user and Setup prompts on completion. User data and project files are outside the replacement manifest.
- Local installation stages and verifies program assets, preserves runtime/data and Windows app profiles, and keeps rollback copies of replaced program files.

## 2026-12-14 本窗口交接记录

### 已安装到现有桌面版（2.3.0，本地构建，未发布）

- MatHPC Workbench 原桌面入口不变。第 2–6 项已安装：作业诊断、续算预览、算例可比性、轨迹拼接、研究交接 ZIP。续算预览不会写入输入或提交作业；轨迹拼接需显式导出。
- 随后安装三项结构工具（几何吸附候选、双材料薄膜/界面匹配、周期距离原子配对及歧义复核）和三项 VASP 工具（NEB 初始图像、气相/吸附态热修正、对称不等价空位或替位的几何候选）。
- 「设置 → 关于」含主作者 Guo Chen、官方仓库、赞助支持文案和问题反馈。稳定版通过官方 GitHub 仓库检查；显式下载显示进度并校验 SHA-256，用户自行安装，安装完成提示重启。未发布 GitHub Release，也未对现有用户数据运行安装程序。
- 验证：结构工具相关测试 64 项；更新、安装器和界面测试 21 项；内部包校验 391 项；六个结构工具和「关于」通过隔离 Edge 界面验收。未连接真实超算；未实跑新版 Setup。
- 已安装版本：`MatHPC-Workbench.exe`。本次最后一轮只替换 `resources/app/electron` 和 `resources/app/runtime/web`，核对了 355 个程序文件、8 个必需模块，两个数据目录未动。
- 回滚：先保存并完全退出 MatHPC Workbench，再从同一安装目录的 `program rollback directory` 恢复上述两个程序目录（不要覆盖任何 `data` 目录或用户配置）。若要退回研究工作流部署之前，保留更早的 `program rollback directory`。

### 已安装到桌面版：三项结构工具与「功能」页（13:27，本地时间）

- 建模配方可将切面、扩胞、固定底层和放置 CO/CHO 等步骤重放到工作副本，支持单参数批量变体；可导入配方 JSON，按组审阅，另存配方/构型 ZIP。
- 显式水层与电解质在确认的薄膜工作副本上生成未平衡 H₂O 与可选的等量 Na⁺/Cl⁻ 几何；报告可单独保存。不生成力场、电荷或已平衡的界面。
- 导出前体检在「结构工作台 → 导出」单独成卡；检查当前帧、晶胞/周期边界、短接触和格式限制，支持定位原子或晶胞及另存 DAT，不改变原文件，也不替代计算输入复核。
- 功能目录为顶层「传输 → 功能 → 设置」。8 类共 70 个条目，可搜索，点击条目查看简明用法，再点入口跳转；上下文依赖项标出前置条件。
- 正式源码合成测试 29 项，功能目录单独测试 7 项；独立科学验算 173 组断言；Edge 验收验证三项新工具、侧栏顺序、目录搜索、中英文和显式入口，并核对原文件未被更改。内部安装包校验 407 项。均未连接实际超算。
- 可从原桌面图标启动，版本号仍为 2.3.0，未发布 GitHub Release。只替换了程序资源：校验 363 个文件与 18 个必需模块，保留原 EXE、快捷方式、两处数据目录和用户配置。
- 本轮回滚位于 `program rollback directory`：完全退出后，用其 `web.before` 与 `electron.before` 恢复 `resources/app/runtime/web` 与 `resources/app/electron`。另保留更早两轮备份；任何回滚均不得覆盖数据目录。

## 2026-12-14 软件一键原位更新与 GitHub 限流回退

- 入口仍在「设置 → 关于」。只显示适配当前安装的「立即更新」和进度：绿色版选官方 ZIP，安装版选官方 Setup；先以官方资产元数据核对大小与 SHA-256，再由独立助手等待本程序和自己的 Java 进程退出，覆盖同一安装位置的程序文件。移除界面旧版手动下载、解压、重新安装的说明。
- 发现未结束的传输、打开的独立窗口或终端会阻止自动退出。不向更新包交付任何凭据，也不覆盖用户数据目录、用户配置或项目文件。更新成功才显示完成并提供重启。开发运行、来源不明的安装目录以及不支持安全更新契约的旧 Setup 不会被当作已安装版本覆盖。
- 稳定发布仍仅从官方仓库获取。REST 返回 403/429 时按服务端时间退避，并只检查官方网页的稳定标签；如找到新版但拿不到可核验的资产，显示版本与官方发布页，不启动更新。
- 公开发布基线仍为 2.3.0（GitHub 官方标签 v2.3.0）。本轮未推送、未打新标签、未发布，因此现有本机和公开渠道同为 2.3.0 时不会触发原位覆盖。

本轮更新修复已在北京时间 13:40 安装至原桌面入口，仍为 2.3.0。只更新程序资源，校验 367 个文件、14 个必需模块，两处数据目录未改。回滚备份为 `program rollback directory`；退出软件后仅恢复其中的 `web.before` 和 `electron.before`。冻结更新源码的本地包校验 411 项；专项目标测试 22 项通过（NSIS 编译集成在主测试因工具路径跳过，由独立代理在隔离环境运行），About 的隔离 Edge 流程通过。未用真实新版覆盖用户的安装版，也没有发布新版。

## 后续开发的交接要求：同步更新「功能」页

- 每个新增、改名、移动或下线的面向用户功能，必须和实际入口一起更新顶层「功能」页（`web/interface/feature-catalog.mjs`）。保留侧栏顺序「传输 → 功能 → 设置」。
- 每个条目同时维护中英文名称、简明用途、搜索关键词、实际入口和必要的前置条件。直接跳转只在确实存在可用入口时提供，不能把规划项写成已上线。
- 本地部署前验证中英文搜索、展开说明及跳转，与包校验一起记录在交接文档。

## 2026-12-14 五项新增功能：已装到原桌面入口（13:44 CST）

- 新建结构：本地和「功能」页直达。从空白或 Cu FCC、Fe BCC、NaCl 模板创建；支持 P1、P−1、Pm−3m、Fm−3m、Im−3m。支持三维预览、CIF/POSCAR；部分或混合占位只写 CIF。
- 声子振型：从带本征矢的 q 点和模态导出 GIF/WebM，确认相位、扩胞和箭头后本机保存；虚频仅作位移示意。
- 吸附能：从多算例汇总选择裸表面、孤立气相 CO/CHO 和吸附体系；按覆盖量分组，以一致能量口径和收敛要求比较。位点名称为人工备注；DAT 可另存。
- 作业时限：在详情的计算进度中对比剩余时限与独立日志 ETA，证据不足不误报。检查点文件只作为候选，不自动决定续算、取消或提交。
- 算例产物：本地及计算流程可打开交接面板，支持 CONTCAR → 静态 POSCAR 和 CHGCAR → DOS；另存 ZIP 前核对元素顺序、源文件大小和 SHA-256，不写回原件或远端，不自动提交。
- 五项均已同步「功能」页中英文简介、搜索项和入口（现有 8 类、75 项）。后续新增仍按上方交接要求同步更新。
- 验收：60 项联合离线测试、419 项包校验通过。隔离 Edge 覆盖五项入口、CIF/POSCAR 回读、GIF/WebM 解码、吸附能 DAT、产物 ZIP 和作业超时边界；未连接真实超算。
- 部署：现有桌面图标、原 EXE、2.3.0 版本号不变；校验 375 个程序文件、26 个关键模块，两个数据目录未改。回滚备份 `program rollback directory`；退出后仅恢复其中的 `web.before` 和 `electron.before`，不要覆盖用户数据。未发布 GitHub 新版本。

## 2026-12-14 科研工具与结构入口：已安装（北京 13:56）

- 「本地 → 结构与轨迹」合并新建结构与打开文件；满占位新建结构以内存编辑副本直接进入结构工作台，无需先写文件。未保存的新建副本离开前会提示。
- 结构创建覆盖 230 个空间群、530 种 Hall 设定、7,388 个操作。设置不同唯一轴或原点时使用对应的真实操作，晶胞度量不符会提示。不会不经用户同意就改变输入晶胞。数据来自 spglib 2.8.0，见第三方许可及可复现生成器。
- 新建结构的「从数据库导入」支持按组成或编号查询 COD，检视晶胞和文献。可解析的满占位结构保留来源并以展开后的 P1 编辑副本导入；未知/部分占位及超限时不静默删减，支持另存原 CIF。未经显式搜索不发网络请求。
- 粉末 XRD 可叠加本地实验谱，查看 hkl 并导出峰表/曲线；模拟谱用于对照，不代替定相或精修。CO₂RR 自由能图按显式 CHE 参考处理 CO 或 CHO 路径，可核对算例来源并导出 SVG、DAT；不自动推断缺失能量、溶剂修正、动力学。
- 安全续算仅支持经核验已停止的 Slurm VASP 离子弛豫（IBRION 1/2/3）。从 CONTCAR、INCAR 等核验文件生成不重名的新目录，预览 NSW 和固定 Slurm 脚本。创建目录和提交分别确认；不复制任意旧脚本，不覆盖原目录，不自动重试不明提交。其他引擎、PBS、MD 和无法核验/超限文件继续只预演。
- 验收：联合 Node 50 项，全部 530 种 Hall 可展开并回读；Java 合成后端 57 个拒绝场景；Edge 五项流程、合并入口和未保存副本保护通过；安装包校验 430 项。COD 官方匿名数据测试只用公开样例，未连接真实超算、未提交作业。
- 部署：版本仍为 2.3.0，未发布 GitHub Release。共核验 425 个程序文件、27 个必需模块，两处用户数据目录保持不变。本轮更换了 `resources/app/runtime/build`（Java 后端）、`resources/app/runtime/web`、`resources/app/electron`；回滚 `program rollback directory` 的 `build.before`、`web.before`、`electron.before`，不覆盖数据目录和个人配置。

## 现有入口优化：已与配方、标题提示一同安装

1. 功能目录：保留 8 类、79 个入口；26 个条目展开后显示简短的「准备」或「下一步」，提示也可用于搜索，打开动作仍需明确点击。
2. 结构与轨迹 / 新建 / COD：首次选择前说明两条路径；遇到单结构解析失败保留文件列表并可重试，明确提示空结果、无效 Hall、坐标转换失败原值保留，以及部分占位只存 CIF。打开工作台不隐式保存。
3. 结构工作台：按结构、轨迹、编辑副本及边界情况呈现可用的下一步；XRD、原子约束和导出前体检都有实际面板入口。
4. 多算例和能量：补筛选后可用 VASP 算例线索和清筛；吸附能区分排除/缺项；CO₂RR 可定位首个缺项、核对参考和回到原算例。
5. XRD / 声子：说明实验谱列顺序与相对强度、Γ-only OUTCAR 与本征矢/晶胞缺口；旧叠谱不在输入失效后继续使用。
6. 作业与传输：区分队列状态与本次计算日志，不把完成等同于收敛；说明输出路径不可用和按阶段显示校验、暂停、保存、已完成但仅清理等状态。不增加远端操作、自动提交或自动取消。

六路都请求 GPT‑6.3 Astra / Ultra，没有替换配置；不宣称存在独立运行时回执。隔离界面与安装包校验通过（431 项包校验）；已确认软件和本地后端退出后再替换，数据不动。未连接真实超算或发布新版。

## 2026-12-14 配方与工作台标题提示：已安装（北京 14:14）

- 内容与六路现有入口优化一次安装，不用另行退出。保留 2.3.0 版本号、桌面快捷方式和两处用户数据目录。
- 「结构工作台 → 编辑 → 建模配方」沿用晶面建模和约束的叫法。切面居中（默认）或置于底部、真空在上。固定区域选底层/中间，方式选层数/原子比例/原子个数；比例向上取整，中间按薄层本体中心计算，不因真空位置变化。原固定约束不会被解除，旧 v1 配方默认和重放仍兼容。
- 扩胞与固定标题在窄窗口保持可读。显示、编辑、结构/轨迹分析、导出和相关工具的介绍性文字移到对应标题的提示；鼠标移出、失焦、按 Esc 或切换工具可收起，键盘也能查看。即时错误、运行/文件状态、会影响结果的警告、输入和输出均保留在面板。
- 隔离 Edge 检查了 960×700 的标题排版、键盘/鼠标提示、两种真实真空间隙、六种固定组合、ExtXYZ/POSCAR 约束与旧配方重放；另验显示、导出、分析索引和各工具面板的悬停与移出，在合成数据上比对。安装包校验 431 项。
- 仅替换 `resources/app/runtime/web` 与 `resources/app/electron`，实际验收 387 个程序文件、24 项必需模块，两处数据目录不动；Java 后端未更换。回滚备份 `program rollback directory`，完全退出后仅还原 `web.before` 与 `electron.before`。未发布 GitHub 版本。
