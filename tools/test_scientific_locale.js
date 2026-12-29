'use strict';
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const catalog=require('../web/i18n/en.json');
async function lookup() {
    const ctx={window:{addEventListener(){}},localStorage:{getItem(){}},fetch:async()=>({ok:true,json:async()=>catalog})};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/i18n/locale.js'),'utf8'),ctx);
    return ctx.window.rdtLocale.englishLookup();
}
test('translations have unique keys before JSON parsing can shadow a label',()=>{
    const raw=fs.readFileSync(path.join(__dirname,'../web/i18n/en.json'),'utf8');
    const keys=[...raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:/gu)].map(([,s])=>JSON.parse(s));
    for(const list of [keys,catalog.templates.map(([source])=>source)]){
        const seen=new Set();
        for(const key of list){
            assert.ok(!seen.has(key),'Duplicate translation: '+key);
            seen.add(key);
        }
    }
});
test('all UI translations are strings with bound placeholders',()=>{
    for(const value of Object.values(catalog.strings))assert.equal(typeof value,'string');
    for(const [src,target] of catalog.templates){
        assert.equal(typeof target,'string',src);
        const ids=[...src.matchAll(/QZ(\d+)ZQ/g)].map(m=>m[1]);
        for(const [,id] of target.matchAll(/\{(\d+)\}/g))assert.ok(ids.includes(id),src);
    }
});
test('scientific labels distinguish samples, k points, source steps and atom counts',async()=>{
    const tr=await lookup();
    assert.equal(tr('第 12 帧含有重复原子 ID（7）。'),'Frame 12 contains duplicate atom ID 7.');
    assert.equal(tr('第 12 帧含有重复原子 ID。'),'Frame 12 contains a duplicate atom ID.');
    assert.equal(tr('第 17 帧含有无效的原子 ID。请检查空值或非有限数值。'),'Frame 17 contains an invalid atom ID. Check for blank or non-finite values.');
    assert.equal(tr('6 个 k 点'),'6 k-points');
    assert.equal(tr('k17 Γ · 带 2'),'k17 Γ · Band 2');
    assert.equal(tr('3 点'),'Points · 3');
    assert.equal(tr('3 个已确认记录 · 第 1 步为时间零点 · 2.5 fs/step · OUTCAR POTIM'),'3 verified records · Time zero at step 1 · 2.5 fs/step · OUTCAR POTIM');
    assert.equal(tr('1 个原子 · 3 个采样帧 · 逐帧最小镜像'),'1 atom · Sampled frames · 3 · Minimum image between frames');
    assert.equal(tr('中心原子 #2 Ti · 配位数 6'),'Central atom #2 Ti · Coordination number 6');
    assert.equal(tr('收敛'),'Converged');
    assert.equal(tr('删除晶胞'),'Remove cell');
    assert.equal(tr('行列式 2'),'Determinant 2');
    assert.equal(tr('1.25 态 / 原子'),'1.25 states/atom');
    assert.equal(tr('-2.4 至 -1 eV'),'-2.4 to -1 eV');
    assert.equal(tr('已保存「我的试样」。'),'Saved “我的试样”.');
});
test('electronic spectra distinguish integrated DOS, states per eV and the Fermi reference',async()=>{
    const tr=await lookup();
    assert.equal(tr('积分态密度'),'Integrated DOS');
    assert.equal(tr('run-01/DOSCAR · 积分 DOS'),'run-01/DOSCAR · Integrated DOS');
    assert.equal(tr('积分起点 (eV)'),'Integration start (eV)');
    assert.equal(tr('积分终点 (eV)'),'Integration end (eV)');
    assert.equal(tr('态数 / 晶胞'),'States / cell');
    assert.equal(tr('态 / eV / 晶胞'),'States / eV / cell');
    assert.equal(tr('读取费米能'),'Read Fermi energy');
    assert.equal(tr('功函数 (eV)'),'Work function (eV)');
    assert.match(tr('SCF A/DOSCAR 暂未绘制。积分 DOS 和态密度使用不同单位，请分开显示。'),/^SCF A\/DOSCAR .*Integrated DOS.*different units/);
    for(const label of ['采样带隙（直接）','采样带隙（间接）'])assert.match(tr(label),/^Sampled (band )?gap \((in)?direct\)$/);
});
test('MD and force labels distinguish per-atom drift, stress and extended-system energy',async()=>{
    const tr=await lookup();
    assert.equal(tr('CP2K 每原子能量漂移'),'CP2K energy drift per atom');
    assert.equal(tr('MD 能量漂移 · TOTEN 自由能'),'MD energy drift · TOTEN free energy');
    assert.equal(tr('ETOTAL 扩展体系能量'),'ETOTAL extended-system energy');
    assert.equal(tr('每原子斜率 (meV/原子/ps)'),'Slope per atom (meV/atom/ps)');
    assert.equal(tr('区间 A 拟合'),'Interval A fit');
    assert.equal(tr('应力分量'),'Stress components');
    assert.equal(tr('所选原子受力'),'Force on the selected atom');
    assert.equal(tr('拟合扩散系数'),'Fit diffusion coefficient');
    assert.match(tr('自旋多重度等于 2S+1。高于 1 时启用 UKS，比如双重态填 2。'),/2S \+ 1.*UKS.*doublet.*2/);
});
test('hydrogen bond counts, sparse results, run breaks and atom warnings read as complete messages',async()=>{
    const tr=await lookup();
    const stats='2 个采样帧 · 1 组独立三元组。';
    assert.equal(tr(stats),'Sampled frames · 2 · Unique triplets · 1');
    assert.equal(tr(stats+' 占据率和均值合并统计，最长连续占据只按各段内的采样帧计算。'),
        'Sampled frames · 2 · Unique triplets · 1. Occupancy and averages include all samples. Consecutive runs are counted within each segment.');
    assert.equal(tr('帧 3 的原子 ID、元素或原子顺序未确认。'),'Check atom IDs, elements and row order at frame 3.');
    assert.match(tr('1 条几何氢键 · 已考虑周期镜像 · 2 个氢的供体不唯一'),/Geometric hydrogen bonds · 1.*Hydrogens with ambiguous donors · 2/);
    assert.doesNotMatch(tr('0 条几何氢键 · 直接坐标 · 本帧缺少符合条件的氢、供体或受体'),/[\u4e00-\u9fff]/);
});
test('cell preview translates mixed periodic boundaries without changing numeric values',async()=>{
    const tr=await lookup();
    const cell=tr('保持分数坐标：2 / 3 个原子的笛卡尔位置变化。周期边界：a=周期，b=Nonperiodic，c=非周期。 固定轴仍按新晶胞的 a/b/c 定义。');
    assert.match(cell,/fractional coordinates.*2\/3.*a=Periodic, b=Nonperiodic, c=Nonperiodic.*a, b and c/);
    assert.doesNotMatch(cell,/[\u3400-\u9fff]/u);
    const move=tr('原子 #11：笛卡尔坐标 (3, 4, 2) → (4.75, 4, 2) Å。');
    assert.match(move,/Atom #11.*Cartesian \(3, 4, 2\) → \(4.75, 4, 2\) Å/);
});
