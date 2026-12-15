# Si 粉末衍射：公开参考与窗口边界 / Si powder XRD: reference and window limits

## 来源与边界 / Source and scope

[NIST SRM 640f, 2019-02-26, pp. 1, 3](https://tsapps.nist.gov/srmext/certificates/archives/640f.pdf#page=3)。
22.5 °C 下的认证晶格常数为 0.5431144 nm（扩展不确定度 0.000008 nm，k = 2）。表 1 使用 λ = 0.15405929 nm，列出的是**计算峰位**，不是原始实测谱，也不是获认证的峰位。
本例仅检验理想金刚石型 Si 的峰位、晶面间距、消光、并峰及导出；不验证实测强度、峰宽、仪器精度、精修或定量物相分析。

NIST certifies the lattice parameter at 22.5 °C. Table 1 gives **computed, informational** peak positions, not a measured pattern or certified angles. This regression tests ideal diamond-cubic Si positions, spacings, extinction, coincident reflections and export. It does not validate measured intensities, line shapes, instrument accuracy, refinement or quantitative phase analysis.

## 复算 / Independent calculation

- 新建 Fd-3m (#227) 常规晶胞，a = b = c = 5.431144 Å。Hall 525 使用 (0,0,0)，Hall 526 使用 (⅛,⅛,⅛)，各展开为 8 个 Si。按 λ = 1.5405929 Å、2θ = 25°–140° 计算。
- 从有符号整数 h,k,l 独立枚举非零反射：全奇，或全偶且 h+k+l 为 4 的倍数。令 n = h²+k²+l²，按 n 分组；用 d = a/√n、cos(2θ) = 1 − nλ²/(2a²) 复算，不调用生产代码的晶格变换或结构因子。
- 两种原点各得到 11 组、238 条含正负号的反射。峰表与 TSV 逐组匹配；(511) 和 (333) 合并为 32 条。相对表 1 的最大偏差为 0.000495432°，不超过末位舍入容限 0.0005°。对独立计算的最大偏差为 2.85 × 10⁻¹⁴° 以内和 4.45 × 10⁻¹⁶ Å 以内，测试容限为 10⁻¹⁰°、10⁻¹² Å。这些阈值不是实验不确定度。

For each origin setting of #227 (Hall 525 at 0, Hall 526 at ⅛ along all axes), the conventional cell expands to eight atoms. Enumerate signed nonzero triples independently: all odd, or all even with their sum divisible by four. Group by n and use the cubic expressions above. All 11 lines and 238 signed indices matched, including 32 contributions to the combined (511)/(333) line. The limits above reflect printed rounding and arithmetic only.

## 界面与手算边界 / UI and hand-constructed limits

隔离 Edge，临时浏览器配置和本地模拟服务。走「本地 → 新建结构 → Hall 526 → 打开 → 分析 → 结构 → 粉末 XRD」，检查 11 个峰及内存中的 TSV。再围绕 (620) 峰输入**人为设定的边界**，不是 NIST 测量窗口：

- 127.2°–128.2° 数学上宽 1°，二进制相减为 0.9999999999999858°。修复前错误拒绝；修复后仅补偿端点尺度的浮点舍入，得到 (620) 127.535°，多重性 24。按默认步长 0.02° 计 51 点。
- 127.2°–128.199999° 仍拒绝；界面不保留上次模拟的峰表。

An isolated Edge session opens a new Hall 526 cell through Local, runs Powder XRD in Analysis and checks the in-memory TSV. The two decimal windows above are hand-constructed boundary tests, not experimental settings: exactly 1° now passes, while 0.999999° still fails and clears the previous peaks.

## 复现 / Reproduce (PowerShell, Node 22+)

```powershell
node --test tools/test_ui_round2_si_reference.cjs
$env:RDT_ROUND2_SI_ONLY='1'
try { node tools/test_structure_live.js 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' }
finally { Remove-Item Env:RDT_ROUND2_SI_ONLY }
```
