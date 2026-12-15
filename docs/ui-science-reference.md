# UI round: offline science checks · 界面整理：离线算例复算

Run from the checkout root · 在源码根目录运行：

```sh
node --test tools/test_ui_round_science_reference.cjs
```

No network, jobs, external packages or user data are required. The tests use the structure, powder XRD, text export and phonon modules behind the interface; these are not browser or installer tests.

无需联网、提交任务、外部依赖或用户数据。复核建模、粉末衍射、文本导出及声子模块，不代替界面或打包回归。

## Published references · 公开算例

1. **Cu, FCC.** [NBS Circular 539, vol. I, pp. 15–16, Table 5](https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular539v1.pdf#page=20), Swanson and Tatge (1953) column. With the built-in Cu cell (a = 3.6150 Å), the table wavelength (1.5405 Å) and 10–150° in 2θ, compare eight exported spacings to the published measurements. Separately check ideal d = a/√(h²+k²+l²) and 2θ = 2 asin(λ/2d). The measured-spacing tolerance is 0.001 Å (comparison at the scale of the coarsest reported spacing, not an instrument uncertainty). The observed maximum was 0.00087878 Å.
2. **CuO, tenorite.** Use the [Handbook of Mineralogy cell](https://rruff.geo.arizona.edu/doclib/hom/tenorite.pdf) and [Babkevich, Oxford DPhil, §6.5, Cu/O sites](https://xray.physics.ox.ac.uk/Theses/Peter_Babkevich_Thesis_final.pdf#page=160). Expand C2/c (unique b) from two independent sites to 4 Cu and 4 O. Independently enumerate both signs of hkl, applying the centering and glide conditions. At λ = 1.5406 Å and 10–90° in 2θ the monoclinic metric predicts 35 lines and 122 signed reflections. The observed maximum angular discrepancy was 2.85 × 10⁻¹⁴° or less. This checks the specified cell and angle range only, not a general extinction rule for all bases.

Cu 使用 NBS 表 5 的 8 条实测晶面间距，与导出峰表比较，最大偏差 0.00087878 Å（验收阈值 0.001 Å，不代表仪器精度）。CuO 使用公开晶胞与位点，按单斜晶系公式及消光条件独立枚举 35 条峰、122 个含正负号的反射，未直接拟合实验谱。两组理想几何的数值容差分别为 10⁻¹² Å 和 10⁻¹⁰°；不据此验证相对强度、相鉴定或精修结果。

For both ideal-geometry checks the numerical tolerances are 10⁻¹² Å and 10⁻¹⁰°. Neither validates experimental intensities, phase identification or refinement.

## Hand-computable fixture only · 仅为可手算夹具

The [synthetic phonon example](examples/README.md) has equal x components in its first mode and masses of 1 and 4. Squared displacement shares of 4/5 and 1/5 give PR = 25/34; unscaled eigenvectors give PR = 1. Tolerance: 10⁻¹². The missing-eigenvector case must reject a participation calculation. This is not an experimental spectrum or an independent phonon calculation.

示例第一模的两个 x 分量相等，质量分别为 1 和 4。按位移平方归一化，权重为 4/5 和 1/5，参与率为 25/34；按本征向量计算则为 1。容差 10⁻¹²，缺少本征向量时不得计算参与率。此项为合成夹具，不是实验谱或外部声子求解。
