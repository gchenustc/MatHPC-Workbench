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
test('cell preview translates mixed periodic boundaries without changing numeric values',async()=>{
    const tr=await lookup();
    const cell=tr('保持分数坐标：2 / 3 个原子的笛卡尔位置变化。周期边界：a=周期，b=Nonperiodic，c=非周期。 固定轴仍按新晶胞的 a/b/c 定义。');
    assert.match(cell,/fractional coordinates.*2\/3.*a=Periodic, b=Nonperiodic, c=Nonperiodic.*a, b and c/);
    assert.doesNotMatch(cell,/[\u3400-\u9fff]/u);
    const move=tr('原子 #11：笛卡尔坐标 (3, 4, 2) → (4.75, 4, 2) Å。');
    assert.match(move,/Atom #11.*Cartesian \(3, 4, 2\) → \(4.75, 4, 2\) Å/);
});
