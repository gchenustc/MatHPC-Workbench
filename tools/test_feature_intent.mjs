import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures,calculationInputFeatures,featureEntryId,featureAccess} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';
import {revealWorkbenchPanel} from '../web/structure/workbench-guide.mjs';

test('event, shell and displacement queries select their own analysis panels in both languages',()=>{
    for(const [id,panel,queries] of [
        ['atom-coordination','selection',['逐原子配位数','局部配位数','配位数直方图','配位着色','coordination histogram']],
        ['displacement','selection',['相对参考帧位移','逐原子位移','位移加速','位移直方图','atomic displacements','accelerated displacement']],
        ['paths','paths',['原子迁移轨迹线','原子轨迹','迁移路径','原子追踪','跨周期追踪','路径加速','atomic migration paths','migration paths','atom tracking','accelerated paths']],
        ['msd','msd',['斜晶胞位移','MSD 加速','triclinic MSD','accelerated MSD','多起点 MSD','多时间起点平均','multi-origin MSD','multi-origin averaging','multi origin MSD','multi‑origin MSD','multiorigin MSD']],
        ['events','events',['接触事件','距离突变','contact events','minimum dwell','配位加速','accelerated coordination','斜晶胞配位','triclinic coordination events','tilted cell coordination events']],
        ['solvent-shell','shell',['驻留时间','水合壳','residence time','solvent shell','accelerated shell','批量判定','斜晶胞壳层','triclinic shell','tilted cell shell']]
    ]) for(const term of queries){
        const hits=searchFeatures(term).flatMap(group=>group.items);
        assert.deepEqual(hits.map(r=>r.id),[id],term);
        assert.equal(catalogPanel(featureEntryId(hits[0])),panel);
    }
});

test('a whole displacement phrase leads without dropping other matches or changing browse order',()=>{
    const ids=q=>searchFeatures(q).flatMap(group=>group.items.map(row=>row.id));
    const before=ids('');
    assert.deepEqual(ids('per-atom displacement'),['displacement','atoms','lammps-input']);
    assert.deepEqual(ids('displacement coloring'),['displacement','atoms']);
    assert.deepEqual(ids('Displacement from reference frame'),['displacement','lammps-input']);
    assert.deepEqual(ids(''),before);
});

test('tilted coordination searches keep the events and radial coordination entries',()=>{
    for(const term of ['triclinic coordination','tilted cell coordination']){
        const hits=searchFeatures(term).flatMap(group=>group.items);
        assert.deepEqual(hits.map(hit=>[hit.id,catalogPanel(featureEntryId(hit))]),
            [['events','events'],['rdf','rdf']],term);
    }
});

test('all trajectory acceleration entries open their own panels',()=>{
    for(const term of ['Rust/Wasm','Wasm']){
        const hits=searchFeatures(term).flatMap(group=>group.items);
        assert.deepEqual(hits.map(hit=>[hit.id,catalogPanel(featureEntryId(hit))]).sort(),[
            ['atom-coordination','selection'],['displacement','selection'],['events','events'],['msd','msd'],['paths','paths'],['rdf','rdf'],['solvent-shell','shell']
        ]);
    }
    for(const term of ['分箱加速','RDF 加速','batch binning','RDF acceleration','斜晶胞分箱','倾斜晶胞 RDF','triclinic RDF','skew cell RDF','tilted cell RDF']){
        assert.equal(searchFeatures(term).flatMap(group=>group.items)[0]?.id,'rdf');
    }
});

test('local order and strain acceleration searches open local environment analysis',()=>{
    for(const query of ['晶型加速','CNA acceleration','局部应变加速','local strain acceleration','晶型分段','segmented local order']){
        const found=searchFeatures(query).flatMap(group=>group.items);
        assert.deepEqual(found.map(row=>row.id),['strain'],query);
        assert.equal(found[0].target,'trajectory');
        assert.equal(catalogPanel(featureEntryId(found[0])),'environment');
    }
});
test('bond lifetime searches reach network analysis in both languages',()=>{
    for(const query of ['键寿命','bond lifetime','成键筛选','bond prefilter','斜晶胞成键','skew cell bonds','结构网络与演化','Structure networks and evolution']){
        const found=searchFeatures(query).flatMap(group=>group.items);
        assert.deepEqual(found.map(row=>row.id),['network'],query);
        assert.equal(found[0].target,'trajectory');
        assert.equal(catalogPanel(featureEntryId(found[0])),'network');
    }
});

test('hydrogen-bond searches open the dedicated trajectory tool without changing RDF bookmarks',()=>{
    for(const query of ['氢键','氢键占据率','hydrogen bond','hbond','H-bond','H‑bonds','H-bond occupancy']){
        const found=searchFeatures(query).flatMap(group=>group.items);
        assert.deepEqual(found.map(row=>row.id),['hbond'],query);
        assert.equal(found[0].target,'trajectory');
        assert.equal(catalogPanel(featureEntryId(found[0])),'hydrogen');
    }
    const rdf=searchFeatures('RDF').flatMap(group=>group.items).filter(row=>row.target==='trajectory');
    assert.deepEqual(rdf.map(featureEntryId),['rdf']);
    assert.equal(catalogPanel('rdf'),'rdf');
});

test('2.4.2 search terms in both languages reveal the existing structure tools',()=>{
    for(const [id,target,zh,en] of [
        ['recipes','recipes','核对源结构','source mismatch'],
        ['water','waterLayer','目标名义密度','target density'],
        ['appearance','appearance','元素内序号','atom numbering']
    ]){
        for(const query of [zh,en]){
            const row=searchFeatures(query).flatMap(group=>group.items).find(item=>item.id===id);
            assert.equal(row?.target,'structure',query);
            assert.equal(catalogPanel(row.id),target,query);
            assert.ok([...row.title,row.aliases].join(' ').toLowerCase().includes(query),query);
        }
    }
});

test('every structural catalog row has a fixed panel; unknown and nonstructural commands never dispatch',()=>{
    for (const row of featureGroups.flatMap(g=>g.items)) {
        const panel=catalogPanel(featureEntryId(row));
        if (row.potentialPage==='home') assert.equal(panel,'energy',row.id+' keeps the legacy structure panel route');
        else if ((row.target==='structure'||row.target==='trajectory') && !row.potentialPage) assert.ok(panel,row.id);
        else if (row.potentialPage==='results'||row.potentialPage==='jobs') assert.equal(panel,null,row.id+' opens its own workbench page');
        else assert.equal(panel,null,row.id);
    }
    assert.equal(catalogPanel('powder-xrd'),'powderXrd');
    assert.equal(catalogPanel('surface'),'modeling');
    for (const fake of ['__proto__','constructor','submit','openSessions','exportFrame',{},null]) assert.equal(catalogPanel(fake),null);
});

test('navigation opens containing panels without clicking controls or running actions',()=>{
    const outer={tagName:'DETAILS',open:false},events=[];
    const target={tagName:'BUTTON',parentElement:outer,isConnected:true,
        click(){assert.fail('unexpected activation');},focus(){events.push('focus');},scrollIntoView(){events.push('scroll');}};
    const reveal=node=>{assert.equal(node,target);events.push('reveal');};
    assert.equal(revealWorkbenchPanel(target,reveal),true);
    assert.equal(outer.open,true);
    assert.deepEqual(events,['reveal','focus','scroll']);
    target.hidden=true;
    assert.equal(revealWorkbenchPanel(target,reveal),false);
    assert.equal(revealWorkbenchPanel(null,reveal),false);
    assert.equal(events.length,3);
});

test('three direct generators retain the alternative structure workbench route',()=>{
    const indexed=featureGroups.find(g=>g.id==='runs').items;
    assert.deepEqual(calculationInputFeatures.map(({id})=>id),['cp2k-input','vasp-input','lammps-input']);
    for(const [id,control,zh,en] of [
        ['cp2k-input','cp2kBuilderButton','生成 CP2K 输入','INP cutoff'],
        ['vasp-input','vaspButton','生成 VASP 输入','5.4.4 POTCAR.spec'],
        ['lammps-input','lammpsButton','生成 LAMMPS 输入','LAMMPS read_data']
    ]){
        const row=calculationInputFeatures.find(item=>item.id===id);
        assert.equal(row.target,'structure');assert.equal(catalogPanel(id),control);
        assert.ok(indexed.includes(row));
        for(const q of [zh,en])assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        assert.equal(row.inputEngine,id.split('-')[0]);
        if(id==='vasp-input')for(const q of ['VASP 非自洽能带','VASP variable cell','VASP 分段续算','CONTCAR 交接','VASP stage handoff','XDATCAR KBLOCK','MD-PLAN.txt',
            'VASP NpT','VASP 目标压力','VASP PSTRESS','VASP TMPCAR','VASP TAUCAR','VASP 6.6.1','VASP 续算文件','VASP 动能密度','VASP fixed-density bands','VASP MBJ','VASP LPARD','VASP partial charge','VASP NBMOD','VASP 分波电荷'])
            assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        if(id==='cp2k-input')for(const q of ['CP2K 外部坐标','CP2K COORD_FILE','CP2K PRINT_ATOM_KIND','CP2K WFN_RESTART_FILE_NAME','CP2K 恒温器','CP2K NVT NOSE','CP2K 切换系综','CP2K switch ensembles','CP2K PDOS 输出语法','CP2K PDOS syntax','CP2K 2026.2','CP2K COLVAR','CP2K 能带路径','CP2K PSOLVER','CP2K 默认输出名','CP2K FILENAME','CP2K output names','CP2K 计算原子受力','CP2K print atomic forces','CP2K 分段预览','局部步号','stages.json','CP2K reorder stages','STEP_START_VAL'])
            assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        if(id==='lammps-input')for(const q of ['LAMMPS 积分方式','LAMMPS integrator','LAMMPS 单位制','metal real pressure','GPa atm bar','约化单位',
            'LAMMPS 续算检查','LAMMPS 阶段草稿','LAMMPS 完整采样窗口','LAMMPS correlation blocks','LAMMPS Ncount','LAMMPS switch modules','LAMMPS resume checks','in.continue','LAMMPS 用时与采样','轨迹末帧','补写末帧','LAMMPS include final frame','LAMMPS resume script','LAMMPS timing sampling','in.after',
            'LAMMPS 类型列表','LAMMPS 原子分组','LAMMPS atom type list','LAMMPS 温压衔接','LAMMPS 压浴参考温度','LAMMPS NPH ptemp','LAMMPS 用本项创建组合',
            'LAMMPS 单项计算','LAMMPS 多段计算','LAMMPS 组合计算','LAMMPS 阶段','LAMMPS multi-stage calculation','LAMMPS workflow'])
            assert.ok(searchFeatures(q,'runs').flatMap(g=>g.items).includes(row),q);
        assert.match(row.steps[0],/计算输入与算例.*导出控制文件.*导出 → 计算输入/);
        assert.match(row.steps[1],/Export → Calculation input/);
        assert.match(row.steps[0],/选任务卡.*添加结构.*完整生成器/);
        assert.match(row.steps[1],/task card.*add a structure.*full generator/);
    }
});

test('both languages find LAMMPS switch checks from the time and velocity search terms',()=>{
    const stage=featureGroups.flatMap(group=>group.items).find(item=>item.id==='lammps-stage-audit');
    assert.equal(stage.target,'file');
    for(const term of ['时间不一致','速度帧','time mismatch','velocity frames']){
        assert.ok(searchFeatures(term).flatMap(group=>group.items).includes(stage),term);
        assert.ok(stage.aliases.includes(term));
    }
});

test('result-analysis terms select the existing folder entries in either language',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    for(const [id,zh,en] of [
        ['lammps-output','主压力 极差','principal pressure'],
        ['bands','DOS 实点 积分核对','DOS samples integration'],
        ['cp2k-output','波函数回退','wavefunction restart'],
        ['cp2k-output','速度采样间隔','velocity sampling cadence'],
        ['cp2k-output','HILLS 自由能','MetaD bias'],
        ['cp2k-output','良温元动力学 偏置','CP2K WTGAMMA']
    ]){
        const originals=catalog.filter(row=>row.id===id);
        assert.equal(originals.length,1,id+' must not have duplicate entries');
        const [row]=originals;
        assert.equal(row.target,'folder');
        assert.equal(catalogPanel(id),null,'result shortcut must not dispatch a structure action');
        for(const query of [zh,en]){
            assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(row),query+' → '+id);
            const palette=[...row.title,row.aliases,row.id].join(' ').normalize('NFKC').toLowerCase();
            assert.ok(query.toLowerCase().split(' ').every(word=>palette.includes(word)),
                query+' requires real Ctrl+K index aliases, not just catalog narration');
        }
    }
});

test('WB24 UX additions stay on existing feature entries and are searchable in both languages',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    const requirements=[
        ['remote','路径复制','copy path'],
        ['terminal','多会话 标签','multiple sessions'],
        ['terminal','独立窗口 平铺','pop out tile'],
        ['compare','CP2K include restart','CP2K include restart'],
        ['energy-calculator','固定晶胞 优化 NVE','fixed cell optimization'],
        ['appearance','晶胞矢量 法向 笛卡尔','cell vectors reciprocal normals'],
        ['atoms','指定方向 距离','specified direction distance'],
        ['slice','多剖切面 保留原子','multiple clipping planes keep atoms'],
        ['export','当前帧 同名 覆盖','current frame same name overwrite']
    ];
    for(const [id,zh,en] of requirements){
        const matches=catalog.filter(row=>row.id===id);
        assert.equal(matches.length,1,id+' must keep one existing entry');
        const [row]=matches;
        for(const query of [zh,en])
            assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(row),query+' → '+id);
    }
    const exportRow=catalog.find(row=>row.id==='export');
    assert.match(exportRow.steps[0],/批量导出沿用原有策略/);
    assert.match(exportRow.steps[1],/Batch export keeps its existing policy/);
});

test('ML potential workbench, queue and results are page routes, searchable in both languages',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    const expected=[
        ['energy-calculator','home','通用势计算工作台','ML potential workbench','多势对比 同一初态 模型版本','multi-potential same initial state model version'],
        ['potential-jobs','jobs','通用势任务队列','ML potential queue','通用势 本机任务 重跑','potential job history restart'],
        ['potential-results','results','通用势结果 .mhresult','ML potential results .mhresult','通用势结果 .mhresult 不需要下载模型','ML potential results .mhresult does not require downloading a model']
    ];
    for(const [id,page,zh,en,zhQuery,enQuery] of expected){
        const rows=catalog.filter(row=>row.id===id);
        assert.equal(rows.length,1,id+' has one stable catalog ID');
        const [row]=rows;
        assert.equal(row.potentialPage,page);
        if(page==='home'){
            assert.match(row.steps[0],/2–16 个模型/);
            assert.match(row.steps[0],/自定义势/);
            assert.match(row.steps[1],/2–16 models/);
            assert.match(row.guide[0],/相对能量.*同一对结构.*叠图/);
            assert.match(row.guide[1],/relative energies.*Overlay curves/);
        }
        const aliases=page==='home'?['约束附加能','restraint energy','多势对比 相对能量','多势叠图','overlay curves','查看计划','barostat interval']:page==='jobs'?['通用势 已中断','local jobs retry']:['NVE 最大偏移','NVE excursion','含约束能','重开对比','comparison ZIP','调压试探','barostat_trials','volume trials','阶段统计','common time window','volume fluctuations','温压差分','thermal_slopes','卸压曲线','force_errors','各阶段末帧','velocity units','frames.dat'];
        for(const alias of aliases)assert.ok(searchFeatures(alias).flatMap(group=>group.items).includes(row));
        assert.equal(featureEntryId(row),id);
        const access=featureAccess(row,{},false);
        assert.equal(access.route,'page');
        assert.equal(access.picker,false,'opening the workbench does not require selecting a file first');
        assert.equal(access.ready,true);
        for(const query of [zhQuery,enQuery])
            assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(row),query+' → '+id);
        assert.match(row.steps[0],page==='jobs'?/通用势计算工作台 → 任务队列/:page==='results'?/本地 → 计算结果 → 通用势结果/:/本地 → 结构与轨迹 → 通用势计算工作台/);
        assert.match(row.steps[1],page==='jobs'?/ML potential workbench → Queue/:page==='results'?/Local → Calculation results → ML potential results/:/Local → Structures and trajectories → ML potential workbench/);
    }
});

test('saved remote workflow plans are not advertised in the catalog or search',()=>{
    assert.ok(featureGroups.flatMap(g=>g.items).every(item=>item.id!=='workflow'));
    for(const query of ['计算流程与依赖作业','Calculation workflows']){
        assert.ok(searchFeatures(query).flatMap(g=>g.items).every(item=>item.id!=='workflow'));
    }
});

test('VASP output search finds temperature rescaling and frame sampling without adding another entry',()=>{
    for(const query of ['VASP 温度缩放','缩放与轨迹','VASP rescale targets','trajectory sampling','NBLOCK KBLOCK SMASS']){
        const rows=searchFeatures(query).flatMap(g=>g.items).filter(row=>row.id==='vasp-output');
        assert.equal(rows.length,1,query);
        assert.equal(rows[0].target,'folder');
    }
});

test('restart preview evidence terms are searchable while safe restart keeps its guarded job route',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    const timeline=catalog.filter(row=>row.id==='restart');
    const safe=catalog.filter(row=>row.id==='safe-restart');
    assert.equal(timeline.length,1);
    assert.equal(safe.length,1);
    assert.equal(timeline[0].target,'folder');
    assert.equal(safe[0].target,'job');
    assert.match(timeline[0].steps[0],/算例时间线 → 续算预演.*读取输入证据.*INCAR.*ISTART.*ICHARG.*TMPCAR.*TAUCAR.*vaspwave\.h5.*不会提交作业/);
    assert.match(timeline[0].steps[1],/Case timeline → Restart preview.*read input evidence.*INCAR ISTART and ICHARG.*TMPCAR, TAUCAR and vaspwave\.h5.*does not submit a job/);
    for(const query of ['读取输入证据','input evidence','TMPCAR','TAUCAR','vaspwave.h5','ISTART','ICHARG'])
        assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(timeline[0]),query+' → restart preview');

    assert.match(safe[0].steps[0],/作业 → Slurm 已结束的 VASP 作业 → 详情 → 安全续算.*读取输入证据.*仅普通自洽离子弛豫.*创建与提交分开.*单独确认/);
    assert.match(safe[0].steps[1],/Jobs → ended VASP job in Slurm → Details → Safe restart.*Read input evidence.*ordinary self-consistent ionic relaxations.*Directory creation and submission are separate.*separate confirmation/);
    for(const query of ['读取输入证据','read input evidence','ordinary self-consistent ionic relaxation'])
        assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(safe[0]),query+' → safe restart');

    // Existing VASP generator shortcuts stay ahead of the timeline preview
    // when a shared restart-file term is searched from the feature catalog.
    for(const query of ['TAUCAR','TMPCAR','ICHARG'])
        assert.equal(searchFeatures(query).flatMap(group=>group.items)[0]?.id,'vasp-input',query+' keeps the generator shortcut first');
});
