import {fmt,infoFold,valuesTable} from './spectra-ui.mjs';
import {gapDat,integralDat} from './native-electronic.mjs';
import {partialStateList} from './partial-states.mjs';

export function electronicChecks(ctx,out,locate){
    const {ui,side,note}=ctx,{tr,el,ref}=ui;
    const {gap,points,fermi,refName,spin,data,warnings}=out;
    const card=ref(el('section','rs-card sp-inspect'),'calc-electron-info');
    const rows=[['EF',fmt(fermi)+' eV'],[tr('能量基准','Reference'),refName],
        [tr('自旋通道','Spin channels'),spin]];
    if(data.mesh){
        rows.push([tr('网格','Mesh'),data.mesh.join(' × ')],[tr('每态计数','State factor'),data.spinWeight],
            ['σ / ΔE',data.sigma+' / '+data.delta+' eV']);
        if(data.skipped)rows.push([tr('已跳过零权重点','Zero-weight points skipped'),data.skipped]);
        if(!data.projected)rows.push([tr('积分至 EF','States up to EF'),fmt(data.integrated.reduce((v,c)=>v+c[data.zero],0))]);
    }
    let summary=tr('电子结构核对','Electronic checks');
    if(warnings.includes('occupation1'))rows.push([tr('满占据口径','Full occupation'),tr('每自旋 1 · 已核对电子数','1 per spin · electron count checked')]);
    if(gap?.gap){
        const edge=d=>'#'+d.band+(spin>1?(d.spin===0?' ↑':' ↓'):'')+' · '+fmt(d.energy-fermi)+' eV · ['+
            points[d.k-1].slice(0,3).map(fmt).join(', ')+']';
        summary=(gap.kind==='direct'?tr('采样直接带隙','Sampled direct gap'):tr('采样间接带隙','Sampled indirect gap'))+' · '+fmt(gap.gap)+' eV';
        rows.unshift(['VBM',edge(gap.vIndex)],['CBM',edge(gap.cIndex)]);
        if(gap.direct)rows.splice(2,0,[tr('同一 k 最小带隙','Smallest vertical gap'),fmt(gap.direct.gap)+' eV']);
    }else if(gap?.partialCount){
        summary=tr('部分占据，未判定带隙','Partial occupations · gap undetermined');
        rows.unshift([tr('部分占据态','Partial states'),gap.partialCount]);
    }else if(gap)summary=tr('采样未得到明确正带隙','No definite positive gap in the sample');
    card.append(el('h3','',summary),valuesTable(ui,rows,'calc-electron-values'));
    if(gap?.partialCount&&out.partialBands&&locate){
        const button=(label,action)=>ui.btn(label,'',action,'plain');
        card.append(partialStateList({el,button,tr,locate})(gap,out.partialBands,fermi));
    }
    if(gap)card.append(el('p','rs-sub',tr('仅考虑当前 k 点的占据数，跨自旋比较。带边相对 EF，不能据此证明全布里渊区带隙或允许跃迁。','Occupations on sampled k points, across spins. Edges are relative to EF. A full-zone gap or allowed transition cannot be established from these data alone.')));
    const messages={
        projection:tr('轨道投影依赖投影基组与半径，合计不一定等于总 DOS。VASP 5.4.4 使用 LORBIT ≥ 11 与 ISYM = 2 时，请复核分原子投影。','Site projections depend on basis and radius and need not sum to total DOS. Recheck site projections for VASP 5.4.4 with LORBIT ≥ 11 and ISYM = 2.'),
        spinor:tr('非共线或 SOC 仅采用电荷通道，不把磁化分量当作 DOS。','Using the charge part only for SOC and noncollinear data.'),
        scfReference:tr('应使用同一结构的静态自洽费米能。线模式计算的费米能可能不可靠。','Use the static SCF Fermi level from the same structure. A line-mode run may give an unreliable EF.')
    };
    if(warnings.includes('unknownSpin'))note(tr('缺少 INCAR，未核对分子动力学和非共线设置。请确认原始计算条件。','No INCAR. Verify that this is a static run and check the spin treatment.'));
    const details=warnings.map(w=>messages[w]).filter(Boolean);
    if(details.length)card.append(infoFold(ui,tr('计算口径与限制','Conventions and limitations'),...details));
    side.append(card);
    const exports=[];
    if(gap?.gap)exports.push({label:tr('带隙和带边','Band gap and edges'),filename:'band-edges',make:()=>gapDat(gap,points,fermi,out.provenance)});
    if(data.integrated)exports.push({label:tr('累计态数 · 全部列','Integrated DOS · all columns'),filename:'integrated-dos',make:()=>integralDat(data,fermi,out.provenance)});
    return exports;
}
