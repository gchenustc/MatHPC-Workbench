import {researchUI,prettyNumber,setNote} from './research-ui.mjs';
import {resourceBudget} from './campaign.mjs';

export function campaignUI(doc,cls,title,description){
    const ui=researchUI(doc);
    const {tr,el,btn,ref,row,text,dialog}=ui;
    const d=dialog('rs-campaign '+cls,title,description);
    const {panel,signal,actions}=d;
    const labels={
        name:tr('名称需以字母开头，仅用字母、数字、_ 或 -，最多 20 位。','Start with a letter. Use up to 20 letters, digits, _ or -.'),
        values:tr('输入 1–32 个数值，每个在 1 到 10000 之间，最多 6 位小数。','Enter 1–32 values from 1 to 10000 with up to six decimals.'),
        duplicate:tr('扫描数值有重复，请删除重复项。','Remove duplicate scan values.'),
        axis:tr('请选择当前程序支持的扫描参数。','Choose an axis supported by this engine.'),
        variants:tr('候选序号超出范围或格式有误。示例 1, 3-5。','Variant out of range or malformed. Example 1, 3-5.'),
        count:tr('每批需包含 1–128 个任务。减少候选或扫描点后再试。','Choose 1–128 tasks per batch. Reduce variants or scan points.'),
        resources:tr('请检查节点、进程、线程、时长和分区名称。资源须为正整数。','Check nodes, ranks, threads, duration and queue. Resources must be positive integers.'),
        command:tr('请填写运行命令，不要添加调度器指令或控制字符。','Enter a launch command without scheduler directives or controls.'),
        element:tr('请先在工作台补齐所有元素。','Assign every element in the workbench first.'),
        structure:tr('仅支持有明确长度单位的非空结构，最多 20 万个原子。','Use non-empty structures with known lengths and at most 200,000 atoms.'),
        periodic:tr('POSCAR 需要三维周期和零原点。请确认批次副本转换，或改用 CP2K。','POSCAR needs 3D periodicity and a zero origin. Confirm conversion of batch copies or switch to CP2K.'),
        nocell:tr('POSCAR 需要晶胞。请先设置晶胞，或使用 CP2K 生成器。','Provide a cell for POSCAR or use the CP2K generator.'),
        size:tr('生成的文件过大。请缩小这批任务的结构或数量。','Generated inputs are too large. Reduce the structure or batch size.'),
        constraints:tr('存在无法保留的部分固定约束。请逐一核对结构后再试。','Some constraints would be lost. Review each structure before retrying.'),
        incar:tr('检查 INCAR，最多保留一个明确的 ENCUT 赋值。','Check INCAR. Keep at most one numeric ENCUT assignment.'),
        kpoints:tr('请提供 KPOINTS，或在 INCAR 中设置且仅设置一个正数 KSPACING。','Supply KPOINTS or set one positive KSPACING value in INCAR.'),
        tolerance:tr('容差须为正数。','Use a positive tolerance.'),
        target:tr('目标目录无效、含链接或连接已变。请从文件窗口重新打开。','The directory is invalid, linked or disconnected. Reopen it from Files.'),
        conflict:tr('目标已存在，未覆盖文件。','A destination already exists. No overwrite was attempted.'),
        digest:tr('无法验证输入文件的完整摘要。','Could not verify the full input digest.'),
        manifest:tr('任务清单无效或不匹配。请检查原始 mathpc-batch.json。','Invalid or mismatched manifest. Check the original mathpc-batch.json.'),
        changed:tr('输入缺失或摘要已变','Inputs missing or changed'),
        stale:tr('输出早于输入','Output predates inputs'),
        spliced:tr('含多个计算段','Multiple runs'),
        missing:tr('尚无完整输出文件','No output file yet'),
        empty:tr('没有完整记录','No complete records'),
        failed:tr('输出报告异常','Reported error'),
        open:tr('缺少正常结束标记','No end marker'),
        partial:tr('末步不全','Partial final step'),
        scf:tr('未确认 SCF 收敛','SCF convergence unconfirmed'),
        relax:tr('未确认优化收敛','Relaxation unconfirmed'),
        energy:tr('能量值或单位不符','Missing or incompatible energy'),
        atoms:tr('原子数不符或未报告','Atom count absent or mismatched'),
        composition:tr('元素计数与计划不符','Composition differs from plan'),
        unverifiedInputs:tr('未核对输入摘要或程序','Unverified input digest or engine'),
        version:tr('未报告程序版本','Engine version unreported'),
        settingsMismatch:tr('非扫描参数与参考点不符或记录不全','Other settings differ from reference or are missing'),
        pressureMismatch:tr('压力来源不一致或组内极差超过 0.01 GPa','Pressure sources differ or span exceeds 0.01 GPa'),
        pressureMissing:tr('压力条件未核实','Pressure condition unverified'),
        targetPressure:tr('目标','Target'),measured:tr('末步','Last'),fixedCell:tr('同一固定晶胞，未报压力','Same fixed cell, no reported pressure'),
        rounded:tr('输出精度无法区分相邻扫描点','Printed precision cannot distinguish adjacent points'),
        conflict:tr('同一输出的参数记录冲突','Conflicting parameters in one output'),
        unknownTime:tr('无法确认输入和输出时间','Input or output timestamp unavailable'),
        replaced:tr('读取期间输出发生变化，请刷新','Output changed during the check. Refresh to verify.'),
        relativeCutoff:tr('REL_CUTOFF 不符或未报告','REL_CUTOFF absent or mismatched'),
        project:tr('项目名称不符或未报告','Project name absent or mismatched'),
        mode:tr('运行类型与计划不符','Run type differs from plan'),
        cutoff:tr('截断能不符或未报告','Cutoff absent or mismatched'),
        nonstatic:tr('非静态计算，不判定收敛','No cutoff test for a non-static run'),
        evaluations:tr('包含多次能量计算','Multiple energy evaluations'),
        mismatch:tr('同组输入、软件版本、赝势或能量定义不一致','Inconsistent inputs, software versions, potentials or energy definitions'),
        folder:tr('找不到普通任务目录','Missing task directory'),
        budget:tr('超出自动读取限额，请手动汇总','Automatic read limit reached. Refresh manually.'),
        unreadable:tr('读取失败','Read failed'),
        potential:tr('缺少非空 POTCAR，请按 POSCAR 元素顺序自行提供。','Provide a nonempty POTCAR in POSCAR species order.'),
        existing:tr('已有输出或调度日志，禁止在原目录重复提交。','Output or scheduler logs already exist. This folder cannot be submitted again.'),
        sent:tr('已有提交记录，请先核实调度器。','An attempt is on file. Check the scheduler.'),
        script:tr('没有统一、可核对的 run.sh。请重新生成或手动提交。','No consistent, verifiable run.sh. Regenerate or submit manually.'),
        uncertain:tr('未确认作业号。请先在作业页核实，避免重复提交。','Job ID unconfirmed. Check Jobs before retrying.'),
        reference:tr('最高点参考','Reference'),
        few:tr('仅有 1 个更高点','One higher point'),
        blocked:tr('更高点待核实','Check higher points'),
        outside:tr('超出容差','Outside tolerance'),
        within:tr('满足容差','Within tolerance'),
        single:tr('单点，未比较','Single point'),
        unverified:tr('待核实','Check'),
        disabled:tr('该批次未生成脚本。','No scripts in this batch.')
    };
    const note=ref(el('p','rs-note'),'batch-status');
    note.setAttribute('role','status');
    const progress=ref(el('progress'),'batch-progress'),stop=btn(tr('停止','Stop'),'batch-stop',()=>controller?.abort());
    stop.hidden=progress.hidden=note.hidden=true;
    const feedback=row(progress,note);feedback.classList.add('batch-feedback');
    actions.prepend(stop);
    let controller;
    signal.addEventListener('abort',()=>controller?.abort(),{once:true});
    const update=(n,max)=>{progress.max=max;progress.value=n;progress.setAttribute('aria-label',n+' / '+max);};
    const message=(e)=>labels[e.campaign] || (e.english ? tr(e.message,e.english) : text(e.message));
    async function withBusy(status,action,lock=()=>{}){
        if(controller || signal.aborted)return;
        controller=new AbortController();
        progress.hidden=stop.hidden=false;
        progress.removeAttribute('value');setNote(note,status);lock(true);
        try{await action(controller.signal);}
        catch(e){
            const partial=e.partialDirectory ? tr(' · 已写入的文件保留在 ',' · Partial files remain in ')+e.partialDirectory : '';
            setNote(note,(controller.signal.aborted?tr('操作已停止。','Stopped.'):message(e))+partial,true);
        }finally{
            controller=undefined;stop.hidden=progress.hidden=true;lock(false);
        }
    }
    function costs(resources,n){
        const totals=resourceBudget(resources,n);
        return [n+tr(' 个任务',' tasks'),totals.cores+tr(' 核/任务',' cores/task'),totals.allCores+tr(' 核同时运行',' cores at once'),
            tr('至多 ','Up to ')+prettyNumber(totals.coreHours,6)+tr(' 核时',' core-hours')];
    }
    function table(labels,key){
        const wrap=ref(el('div','rs-table-box'),key),node=el('table','rs-table');
        const header=node.createTHead().insertRow();
        for(const label of labels){
            const cell=el('th');
            cell.scope='col';cell.append(label);header.append(cell);
        }
        const body=node.createTBody();wrap.append(node);
        return {wrap,body,add:(...nodes)=>{
            const row=body.insertRow();
            for(const child of nodes)row.insertCell().append(child??'—');
            return row;
        }};
    }
    return {...ui,...d,labels,update,withBusy,costs,table,message,note,feedback,busy:()=>!!controller};
}
