import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures,calculationInputFeatures,featureEntryId,featureAccess} from '../web/interface/feature-catalog.mjs';
import {catalogPanel} from '../web/structure/workbench-entry-guidance.mjs';
import {revealWorkbenchPanel} from '../web/structure/workbench-guide.mjs';

test('copied scientific names keep their feature matches across punctuation variants',()=>{
    const ids=query=>searchFeatures(query).flatMap(group=>group.items.map(item=>item.id));
    for(const [a,b,id] of [['HOMO','LUMO','cp2k-input'],['DOS','PDOS','bands'],['multi','origin MSD','msd'],['H','bond','hbond']]){
        const matches=ids(a+'-'+b);
        assert.ok(matches.includes(id),matches.join(','));
        for(const sep of ['‑','‒','–','—','−','－',...(['multi','H'].includes(a)?[]:['/','.','／'])])
            assert.deepEqual(ids(a+sep+b),matches,a+sep+b);
    }
    assert.deepEqual(ids('  …/— '),[]);
    assert.deepEqual(ids('  '),ids(''));
});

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
        ['cp2k-output','速度版本冲突','velocity version conflict'],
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
        const aliases=page==='home'?['终点扩胞','速度配对','速度步号','velocity timestamps','endpoint repeats','attach velocities','约束附加能','restraint energy','多势对比 相对能量','多势叠图','overlay curves','查看计划','barostat interval']:page==='jobs'?['通用势 已中断','local jobs retry']:['NVE 最大偏移','NVE excursion','含约束能','重开对比','comparison ZIP','调压试探','barostat_trials','volume trials','阶段统计','common time window','volume fluctuations','温压差分','thermal_slopes','卸压曲线','force_errors','各阶段末帧','velocity units','frames.dat'];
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

test('plot styling guidance stays on existing entries and is searchable in Chinese and English',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    const plots=catalog.filter(row=>row.id==='plots');
    const hub=catalog.filter(row=>row.id==='plots-tools');
    const reaction=catalog.filter(row=>row.id==='reaction-free-energy');
    assert.equal(plots.length,1);
    assert.equal(hub.length,1);
    assert.equal(reaction.length,1,'existing reaction free-energy entry remains available');
    assert.equal(plots[0].target,'file');
    assert.match(plots[0].steps[0],/点预览中的画框、曲线或图例.*绘图样式和图包/);
    assert.match(plots[0].steps[1],/Click the frame, a curve or the legend.*plot style or package/);
    assert.match(plots[0].guide[0],/四边.*主次刻度与网格.*图例排序.*分栏/);
    assert.match(plots[0].guide[0],/参考线与区间.*原坐标值/);
    assert.match(plots[0].guide[1],/Reference lines and bands.*axis units/);
    assert.match(plots[0].guide[0],/曲线与叠加.*左或右 Y 轴.*恰有两种明确单位.*不换算.*范围与刻度独立/);
    assert.match(plots[0].guide[1],/Curves and overlays.*left or right Y axis.*exactly two explicit units.*without conversion.*independent ranges and ticks/);
    assert.match(plots[0].guide[1],/four-sided frames.*major and minor ticks.*legend order.*columns/);
    for(const query of ['图例排序','画框线型','点大小','legend order','frame line','marker size','横坐标列','按行连接','X column','row order','break_before','分块中心','单位检查','block center','replicates','unit check','对数轴','坐标轴反向','科学计数','log scale','reverse axis','scientific notation','分析表回读','CP2K DAT','VASP DAT','宽表','选择曲线','wide table','choose series','ionic step','SCF iteration','参考线','区间底色','区间阴影','reference line','shaded band','双Y轴','双 Y 轴','双纵轴','右轴','dual y','dual y-axis','dual y axis','secondary axis','secondary y axis','right axis'])
        assert.ok(searchFeatures(query).flatMap(group=>group.items).includes(plots[0]),query+' → plots');
    assert.match(hub[0].steps[0],/本地 → 科研绘图/);
    assert.match(hub[0].steps[1],/Local → Plot studio/);
});

test('interval statistics discovery points to the existing plot controls',()=>{
    const catalog=featureGroups.flatMap(group=>group.items);
    const plots=catalog.find(row=>row.id==='plots');
    const hub=catalog.find(row=>row.id==='plots-tools');
    assert.ok(plots);
    assert.ok(hub);
    assert.match(plots.steps[0],/参考线与区间 → ＋ 区间底色.*X 轴.*区间统计/);
    assert.match(plots.steps[0],/可见曲线.*原始点统计.*分段线性趋势.*导出 DAT/);
    assert.match(plots.steps[1],/Reference lines and bands → ＋ Band.*Choose X.*Interval stats/);
    assert.match(plots.steps[1],/raw-point statistics for visible curves.*linear trends by segment.*export DAT/);
    assert.match(hub.steps[0],/左、右 Y 轴.*参考线与区间.*X 区间/);
    assert.match(hub.steps[1],/left or right Y axis.*X band.*Reference lines and bands.*Interval stats/);
    for(const card of [plots,hub]){
        assert.match(card.steps[0],/峰位与半高宽/);
        assert.match(card.steps[1],/Peak position & FWHM/);
    }
    for(const query of ['区间统计','线性趋势','区间拟合','interval stats','linear trend','interval fit']){
        const ids=searchFeatures(query).flatMap(group=>group.items.map(row=>row.id));
        assert.ok(ids.includes('plots'),query+' → plot entry');
        assert.ok(ids.includes('plots-tools'),query+' → plot tools');
    }
});

test('peak width searches reach plot interval stats without confusing XRD broadening',()=>{
    const ids=query=>searchFeatures(query).flatMap(group=>group.items.map(row=>row.id));
    for(const query of ['峰位','峰宽','半高宽','谷宽','峰谷','peak position','peak width','FWHM','full width at half maximum','valley width']){
        assert.ok(ids(query).includes('plots'),query+' → plot interval stats');
        assert.ok(ids(query).includes('plots-tools'),query+' → plot tools');
    }
    assert.doesNotMatch(
        featureGroups.flatMap(group=>group.items).find(row=>row.id==='plots').steps[0],
        /XRD|展宽|broaden/i
    );
    assert.match(featureGroups.flatMap(group=>group.items).find(row=>row.id==='plots').steps[0],
        /区间统计.*峰位与半高宽/);
});

test('integration searches reach both interval measurement entry points',()=>{
    for(const query of ['区间积分','净面积','累计积分','正负面积','Integrate','interval integration','net area','signed area','cumulative integral']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/区间统计.*区间积分/);
            assert.match(card.steps[1],/Interval stats.*Integrate/);
        }
    }
});

test('axis tick repairs are searchable in both plot entries',()=>{
    for(const query of ['数字刻度','原标签','路径标签','路径刻度','numeric ticks','source labels','path labels','use numbers','自动间隔','自动格式','刻度重叠','刻度间隔','tick spacing','tick overlap','auto interval','auto format']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/自动间隔.*自动格式.*手动调整/);
            assert.match(card.steps[1],/tick interval or format.*Adjust manually/);
        }
    }
});

test('horizontal zoom and fit reach plotting with the other axes unchanged',()=>{
    for(const query of ['放大 X','放大区间','横轴放大','恢复 X','zoom X','fit X','zoom interval']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/放大 X.*恢复 X/);
            assert.match(card.steps[1],/Zoom X.*Fit X/);
        }
    }
});

test('panel clipping searches link the affected series and shared axis scope to Figure layout',()=>{
    for(const query of ['组图裁切','检查范围','共用轴','撤销范围调整','panel clipping','review limits','shared axes','undo fit']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        const panel=cards.find(item=>item.id==='panels');
        assert.ok(panel,query);
        assert.ok(cards.find(item=>item.id==='plots-tools'),query+' opens Plot studio tools');
        assert.match(panel.steps[0],/科研组图.*检查范围.*共用轴.*撤销范围调整/);
        assert.match(panel.steps[1],/Figure layout.*Review limits.*Shared axes.*Undo fit/);
    }
});

test('axis clipping and fit searches point to the plotting review',()=>{
    for(const query of ['图外点','坐标裁切','恢复范围','误差棒截断','clipped data','clipped errors','fit axes','axis range']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/图外点.*按轴恢复范围/);
            assert.match(card.steps[1],/clipping count to fit individual axes/);
        }
    }
});

test('legend labels lead to advanced legend controls in the plot editor and its entry points',()=>{
    for(const query of ['图例标题','图例短名','图例别名','legend title','legend label','short label','legend alias']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/图例 → 展开更多.*短名/);
            assert.match(card.steps[1],/legend title and short labels in Legend → More options/);
        }
    }
});

test('plot history searches find the editor and plotting tools in both languages',()=>{
    for(const query of ['绘图撤销','撤销重置','重做','undo plot','redo plot','undo reset']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/撤销.*重做/);
            assert.match(card.steps[1],/Undo.*Redo/);
        }
    }
});

test('table paste and paste overlay explain their separate entry points',()=>{
    for(const query of ['粘贴数据表','粘贴叠加','paste data table','paste overlay','spreadsheet']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/粘贴数据表.*单位.*粘贴叠加/);
            assert.match(card.steps[1],/Paste data table.*units.*Paste overlay/);
        }
    }
});

test('two-point measurements lead to the curve lock and slope controls',()=>{
    for(const query of ['两点测量','割线斜率','复制差值','secant slope','copy deltas','pin A']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/固定 A.*同一曲线.*割线斜率/);
            assert.match(card.steps[1],/Pin A.*same series.*secant slope/);
        }
    }
});

test('sample readout and coordinate copying are searchable from both plotting entries',()=>{
    for(const query of ['读点','复制坐标','read point','data cursor','copy coordinates']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/读点.*复制坐标/);
            assert.match(card.steps[1],/Read point.*copy coordinates/);
        }
    }
});

test('numeric headings and marker stride can be found under both plotting entries',()=>{
    const hub=featureGroups.flatMap(g=>g.items).find(item=>item.id==='plots-tools');
    const chart=featureGroups.flatMap(g=>g.items).find(item=>item.id==='plots');
    assert.match(hub.steps[0],/标记过多.*定位曲线/);
    assert.match(hub.steps[1],/dense plots.*busiest series/);
    assert.match(chart.steps[0],/仅散点.*恢复原设置/);
    assert.match(chart.steps[1],/Points only.*restores/);
    for(const query of ['数字列名','数值表头','取点间隔','逐行取点','漏取散点','numeric headers','marker interval','marker stride','mark every row']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/数字列名.*取点间隔/);
            assert.match(card.steps[1],/numeric headers.*marker interval/);
            assert.match(card.steps[0],/散点.*逐行取点/);
            assert.match(card.steps[1],/scatter.*Mark every row/);
        }
    }
});

test('drag selection searches include manual bounds and interval measurements in both languages',()=>{
    for(const query of ['拖选区间','区间重选','框选范围','select X range','drag X range','reselect band']){
        const cards=searchFeatures(query).flatMap(group=>group.items);
        for(const id of ['plots','plots-tools']){
            const card=cards.find(item=>item.id===id);
            assert.ok(card,query+' → '+id);
            assert.match(card.steps[0],/拖选区间.*参考线与区间.*区间统计/);
            assert.match(card.steps[1],/Select X range.*Reference lines and bands.*Interval stats/);
        }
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

test('remote path action is discoverable by its palette name and absolute path in either language',()=>{
    for(const query of ['路径直达','绝对路径','Open remote path','absolute path']){
        const matches=searchFeatures(query).flatMap(group=>group.items);
        assert.ok(matches.some(item=>item.id==='remote'),query);
    }
});
