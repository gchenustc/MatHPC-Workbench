# 表面构建：Cu 三个晶向与真空位置 / Cu cuts and vacuum placement

在源码根目录离线运行 / Run offline from the checkout root:

```sh
node --test tools/test_ui_round3_surface_reference.mjs
```

## 公开数据与独立复算 / Published reference and independent calculation

[NBS Circular 539, vol. I, §2.4 and Table 5, Swanson & Tatge (1953)](https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular539v1.pdf#page=20)。
采用 25 °C 的面心立方 Cu 常规晶胞参数 a = 3.6150 Å，与 26 °C 粉末表的 (111)、(200)、(220) 实测间距作数量级核对。(002) 与 (200) 由立方对称性等价。未作温度修正，0.001 Å 的验收阈值按表格末位单位设定，**不是**实验不确定度或舍入误差上限。

The built-in Cu cell matches the 25 °C lattice parameter. Table 5 gives bulk powder spacings at 26 °C, not relaxed surface spacings. We compare without a thermal correction; 0.001 Å is one unit in the last printed place, not an uncertainty or rounding bound.

将常规晶胞的四个位点 (0,0,0)、(0,½,½)、(½,0,½)、(½,½,0) 分别沿晶面法向投影。令 n = √(h²+k²+l²)，则一个晶面周期 R = a/n。四个位点的 hx+ky+lz 对 1 取余，(111) 只有相位 0；(001) 和 (110) 都有 0、½ 两种相位。故每周期的原子面数 p 分别为 1、2、2，原子面间距 d = R/p，不能一律把周期数当作原子层数。以下都取 4 个原子面，输入 4/p 个周期，切面偏移为 0.5/p。

Project the four conventional FCC sites above onto the unit normal (h,k,l)/n. Distinct phases modulo one determine p occupied planes per repeat. The thickness is 3d, not 4d. With 12 Å total vacuum, the cell height is H = 3d + 12. For the conventional-cell cut the in-plane area is A = a³/R = na² and the cell volume is AH. The test calculates these expectations without calling the workbench geometry helpers.

| 切面 Cut | 周期 R (Å) | 每面原子 × 面数 Sites × planes | 面内边长 Edges (Å) | 表值 NBS (Å) | 投影间距 d (Å) | H (Å) | AH (Å³) |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| (111) | 2.087121 | 4 × 4 | 5.112382 × 5.112382 | 2.088 | 2.087121 | 18.261364 | 413.342856 |
| (001) | 3.615000 | 2 × 4 | 3.615000 × 3.615000 | 1.808 | 1.807500 | 17.422500 | 227.681150 |
| (110) | 2.556191 | 2 × 4 | 3.615000 × 5.112382 | 1.278 | 1.278096 | 15.834287 | 292.637582 |

- 三个晶向各核对两侧平分、仅上方、仅下方。按（下，上）顺序，边距应为 (6,6)、(0,12)、(12,0) Å。所有位置的候选预览、实际切出晶胞和相对晶胞原点的坐标投影一致。ExtXYZ 以 10 位小数写出再读回，周期边界保持 T/T/F。
- 9 组中，投影间距与 NBS 表值最大相差 0.000878777 Å；相对独立理想位置，内存与 ExtXYZ 的最大投影偏差分别小于 3.56 × 10⁻¹⁵ 与 6.54 × 10⁻¹¹ Å。内存长度、面积和体积容差分别为 10⁻¹² Å、10⁻¹² Å²、10⁻¹⁰ Å³，回读长度容差为 10⁻⁹ Å。

Each orientation uses split, upper-only and lower-only vacuum. Check both the preview and the built coordinates relative to the cell origin, then re-read a 10-decimal ExtXYZ and verify T/T/F periodicity. Across nine cuts, the maximum spacing difference from the NBS table was 0.000878777 Å. The in-memory and round-trip height errors stayed below 3.56 × 10⁻¹⁵ and 6.54 × 10⁻¹¹ Å, respectively.

## 手算边界夹具 / Hand-checkable fixture only

**不是实测 Cu 结构。** 取边长 2 Å、仅原点有一个位点的立方盒，(001) 沿法向重复 3 次，偏移 0.5，原子面间距 2 Å，本体厚 4 Å。

- 输入 0 Å 时保留 3 × 2 = 6 Å 的晶胞高度，三种位置均为 1、3、5 Å；上下各余 1 Å。0 不是把首末原子面压到晶胞边界。
- 输入 10 Å 时晶胞高 14 Å；平分、仅上方、仅下方分别得到 (5,7,9)、(0,2,4)、(10,12,14) Å。

This one-site cube is artificial. Zero added vacuum preserves the bulk repeat height and the two 1 Å margins. At 10 Å, all three placements retain the 4 Å slab thickness.

仅检验理想未弛豫几何、指定切面与 ExtXYZ 坐标回读；不判断表面重构、能量或真空收敛，也不替代双语界面与打包回归。

Scope: ideal unrelaxed geometry, the specified cuts and ExtXYZ coordinates only. These checks do not establish surface reconstruction, energetics or vacuum convergence, and do not replace bilingual UI or package tests.
