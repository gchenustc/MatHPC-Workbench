const statusText={reference:'基准',within:'阈值内',outside:'超过阈值',unknown:'未核实',
    unconverged:'未收敛',conflict:'冲突',missing:'缺算'};
const why={
    not_static:'需要单步静态计算',
    version_missing:'未核实 VASP 版本',
    version_mismatch:'VASP 版本不同',
    unsupported_model:'此判定不适用于 SOC、DFT+U、非共线、HF、杂化泛函或 meta-GGA 计算',
    header_conflict:'OUTCAR 文件头冲突',
    run_failed:'计算报错',
    incomplete:'输出未完整结束',
    nelm_reached:'达到 NELM，未见 SCF 收敛',
    scf_unverified:'缺少 SCF 收敛标记',
    cutoff_missing:'未核实 ENCUT',
    grid_missing:'缺少完整的 KPOINTS 网格',
    not_grid:'不是规则网格',
    mesh_mismatch:'OUTCAR 与 KPOINTS 网格不符',
    energy_missing:'缺少所选能量',
    count_missing:'缺少原子总数',
    settings_missing:'电子计算参数不全',
    potential_missing:'缺少势标签或泛函',
    structure_missing:'结构信息不全',
    need_poscar:'仅有 CONTCAR，需核对初始 POSCAR',
    count_mismatch:'原子总数不符',
    species_mismatch:'元素顺序或数量不符',
    lattice_mismatch:'OUTCAR 与结构晶胞不符',
    position_mismatch:'OUTCAR 坐标与 POSCAR 不符',
    positions_missing:'缺少可核实的 OUTCAR 坐标',
    volume_mismatch:'晶胞体积不符',
    potential_mismatch:'势标签或泛函不同',
    grid_origin:'网格中心或偏移不同',
    structure_mismatch:'晶胞、元素、坐标或自旋不符',
    duplicate:'同一格有多个算例，请只勾选一个',
    no_reference:'基准不可用',
    invalid_threshold:'阈值无效',
    metric_missing:'缺少已设阈值的指标',
};
const number=n=>Number.isFinite(n) ? String(+n.toPrecision(6)) : '—';
const reasonText=code=>why[code] || code;

export function renderConvergenceMap(el,model,info,summary,loading) {
    const note=text=>el('span','',text);
    info.replaceChildren();
    if (loading) info.append(note('正在核对 KPOINTS 和结构…'));
    else if (!model.reference) info.append(note('未选到可比的基准。请勾选并指定一个已核实的静态算例。'));
    else if (!model.thresholdsValid) info.append(note('阈值须为非负数。能量阈值必填。'));
    else if (!model.candidates.length) info.append(note('当前范围内没有可推荐的组合。请核对缺格、参数、基准和阈值。'));
    else {
        info.append(note('候选'),note(' · '+model.candidates.map(r=>r.encut+' eV / '+r.mesh.join('×')).join(' · ')));
    }
    const table=el('table','vout-convergence-map');
    const head=el('thead'),titles=el('tr'),body=el('tbody');
    titles.append(el('th','','ENCUT (eV) ↓ / k →'));
    for (const mesh of model.meshes) titles.append(el('th','',mesh.join('×')));
    head.append(titles);
    for (const cutoff of model.encuts) {
        const tr=el('tr'),label=el('th','',String(cutoff));label.scope='row';
        tr.append(label);
        for (const cell of model.cells.filter(c=>c.encut===cutoff)) {
            const td=el('td'),row=cell.rows[0],candidate=model.candidates.includes(row);
            td.dataset.jointRow=String(cutoff);td.dataset.jointColumn=cell.mesh.join('x');
            td.dataset.status=cell.status;
            if (candidate) td.dataset.candidate='true';
            td.append(el('strong','',statusText[cell.status]));
            if (candidate) td.append(el('strong','','候选'));
            for (const item of cell.rows) {
                const name=el('small','',item.path.split('/').slice(-2).join('/'));
                name.title=item.path;name.dataset.rdtVerbatim='';
                td.append(name);
            }
            if (cell.rows.length===1 && Object.keys(row.delta).length) {
                for (const [key,symbol] of [['energy','ΔE'],['forceMax','ΔFmax'],['pressure','Δp']])
                    td.append(el('span','',symbol+' '+number(row.delta[key])));
            }
            if (row?.reasons.length) td.append(el('small','',reasonText(row.reasons[0])));
            tr.append(td);
        }
        body.append(tr);
    }
    table.append(head,body);
    const checks=el('details','vout-joint-checks');
    checks.open=!loading && (!model.reference || model.rows.some(row=>!row.mesh || !(row.encut>0)));
    checks.append(el('summary','','逐算例核对'),
        el('p','vout-caption','比较同目录 POSCAR、已报告的势与泛函、电子参数和网格中心及偏移。未核实势文件内容和全部输入设置。'));
    for (const row of model.rows) {
        const p=el('p'),name=el('b','',row.path+' · #'+row.run.id+' · VASP '+(row.run.version || '—'));
        name.dataset.rdtVerbatim='';
        p.append(name,' · ',note(statusText[row.status]));
        if (row.positions==='matched') p.append(' · ',note('OUTCAR 与 POSCAR 坐标一致（周期等价，容差 0.002 Å）'));
        if (Number.isFinite(row.raw.energy) && !Number.isFinite(row.delta.energy))
            p.append(' · '+(model.metric==='sigma0'?'E(σ→0)':'TOTEN')+' = '+row.raw.energy+' eV');
        for (const code of row.reasons) p.append(' · ',note(reasonText(code)));
        checks.append(p);
    }
    summary.replaceChildren(el('p','vout-caption','本格减基准。ΔE：meV/原子；ΔFmax：最大力模长之差 (eV/Å)；Δp：原文压力差 (kbar)。— 表示无可比值。'),
        table,checks,el('p','vout-caption','仅对勾选的完整可比矩阵判定。候选须在两个方向都有更高档，且从本格到最高基准的所有格均在所设阈值内。仅标出其中没有更低合格组合的点。'));
}
