import {researchUI} from './research-ui.mjs';
import {readEvidence,engineFor,logAge} from './case-evidence.mjs';
import {jobPhase} from './job-diagnostics.mjs';
import {calculationSource} from './calculation-source.mjs';
import {canRestartCase} from './restart-case.mjs';
import {mountRestartCase} from './restart-case-view.mjs';
import {restartDestination,restartFiles,restartPlan,restartDraft,restartInputEvidence,cp2kRestartStep} from './restart-preview.mjs';

// General previews remain read-only. Only the explicit stopped Slurm job
// entry can expose separate, reviewed directory creation and submission.
export function showRestartPreview(doc,api) {
    const {tr,el,dialog,ref,row,input,field,select,btn}=researchUI(doc);
    const {folder,name}=api;
    const allowed=canRestartCase(api);
    const {panel,main,signal}=dialog('rs-restart-preview',allowed?tr('安全续算','Safe restart'):tr('续算预演','Restart preview'),[folder,name].join(' · '));
    const reader=calculationSource(api);
    const notice=ref(el('p','rs-note'),'restart-status');
    notice.setAttribute('role','status');
    const full=btn(tr('读取完整日志','Read full log'),'restart-read',()=>load(true),'primary');
    full.hidden=true;
    main.append(el('p','rs-count',allowed?tr('核对和预览均为只读；创建远程新目录和提交作业各需单独确认。','Review is read-only. Creating a remote folder and submitting a job require separate confirmation.'):
        tr('只读预演，不建目录、不改文件、不提交作业。','Preview only. No directories created, files changed or jobs submitted.')),row(notice,full));
    const problem={
        log:tr('没有可核对的日志末步，请检查运行段。','No usable last step. Check the run.'),
        file:tr('请选择非空检查点。轨迹、波函数或空文件不能替代它。','Choose a nonempty checkpoint. Trajectories, wavefunctions and empty files do not qualify.'),
        step:tr('请填写已核实的非负整数步号。','Enter a verified, nonnegative integer step.'),
        disagree:tr('输入步号与检查点内的 STEP_START_VAL 不符。','The entered step conflicts with STEP_START_VAL.'),
        confirm:tr('需人工核实检查点和运行段。','Verify the checkpoint and run before comparing.'),
        ahead:tr('检查点晚于日志，不能推算重算区间。','Checkpoint ahead of the log; no interval inferred.'),
        segment:tr('检查点在本段开始之前，请核对步号重置或换段。','Checkpoint predates this segment. Check for resets or a different run.'),
        input:tr('缺少输入或需核对','Missing input or check required'),
        incar:tr('无法确认 INCAR 的续算设置。请核对重复项、变量和取值后重新读取。','Cannot verify INCAR. Check repeated tags, variables and values, then read it again.'),
        target:tr('目标须为不小于日志末步且大于检查点的整数。','Target must be an integer at least as large as the last log step and above the checkpoint.'),
        name:tr('限新子目录名：字母或数字开头，可含 - 和 _，最多 64 位。','Use a new child name: 1–64 letters, digits, - or _, starting with a letter or digit.'),
        exists:tr('已有同名文件或目录。请换名，禁止覆盖。','Name already taken. Choose another; never overwrite.'),
        truncated:tr('目录列表不完整，不能排除重名。','Incomplete listing. A name collision cannot be ruled out.')
    };
    const guidance={
        unread:tr('先读取输入证据，核对 INCAR 的续算设置。','Read input evidence to check the restart settings in INCAR.'),
        hdf5:tr('请手动确认 VASP 6.5 及以上版本的 HDF5 支持，并检查 vaspwave.h5 的 /wave 数据。','Manually verify HDF5 support in VASP 6.5 or later and check /wave in vaspwave.h5.'),
        prediction:tr('ISTART=3 需核对 TMPCAR、波函数和检查点是否同一步。','For ISTART=3, verify that TMPCAR, wavefunctions and checkpoint refer to the same step.'),
        fixed:tr('固定电荷计算需单独准备输入。','Prepare fixed-charge inputs separately.'),
        potential:tr('MBJ 相关势需单独核对任务和输入。','Check the task and inputs for MBJ potentials.'),
        spinor:tr('自旋轨道或非共线计算需核对 vasp_ncl。','Check vasp_ncl for spin–orbit or noncollinear calculations.'),
        partial:tr('分波电荷后处理需单独核对波函数。','Check wavefunctions for partial charge postprocessing.'),
        grid:tr('附加 k 点网格和相关文件需单独核对。','Review the additional k-point mesh and companion files.'),
        literal:tr('自动建目录只支持简单 INCAR，每行一个明确赋值，使用 LF 换行。','Automatic setup requires a simple INCAR with one literal assignment per line and LF line endings.'),
        relax:tr('自动弛豫要求 IBRION 为 1、2 或 3，且 NSW 为正整数。','Automatic relaxation requires IBRION 1, 2 or 3 and a positive integer NSW.'),
        size:tr('超出复制上限（INCAR 256 KiB，其他文件各 16 MiB）','Exceeds the copy limit (256 KiB for INCAR, 16 MiB per other file)'),
        implicitWave:tr('未指定 ISTART。新目录不会复制已有 WAVECAR。如需沿用波函数，请先明确设置 ISTART。','ISTART is unset. This new folder will omit WAVECAR. Specify ISTART explicitly to reuse wavefunctions.'),
        tauFixed:tr('固定电荷时请核对 TAUCAR 与 CHGCAR 来源一致。','Check that TAUCAR and CHGCAR come from the same fixed-charge reference.'),
        tauSeed:tr('自洽启动可从 CHGCAR 读取初值，无需将 TAUCAR 作为必备文件。','A self-consistent run can start from CHGCAR without requiring TAUCAR.')
    };
    signal.addEventListener('abort',()=>reader.stop(),{once:true});
    panel.showModal();
    void load(false);
    return panel;

    async function load(large) {
        notice.textContent=tr('正在读取目录与日志…','Reading directory and log…');
        full.hidden=true;
        try {
            if(api.active && !api.active())throw Error(tr('目录已切换，请重新打开。','Folder changed. Reopen the preview.'));
            const phase=jobPhase(api.state);
            if(phase==='waiting')throw Error(tr('作业仍在排队，不将已有日志视作本次作业。','Job is queued. Existing logs cannot establish its progress.'));
            const listing=Array.isArray(api.entries)?api:await reader.list(folder,signal);
            signal.throwIfAborted();
            const entries=listing.entries || [];
            const info=entries.find(e=>e.name===name);
            if(info?.link || info?.dir)throw Error(tr('请选择普通日志文件。','Select a regular log file.'));
            const stale=tr('日志早于作业启动，无法据此预演续算。','Log predates the job start. Cannot use it to preview this job.');
            if(logAge(api,info)==='older')throw Error(stale);
            let run=api.run;
            if(!run && api.structureWorker && api.rpc) {
                const rows=await reader.read({folder,name,engine:api.engine},signal,{autoLimit:large?0:32*1024*1024});
                signal.throwIfAborted();
                run=rows.at(-1);
            }
            const age=logAge(api,{modified:run?.mtime*(api.local?1:1000)});
            if(age==='older')throw Error(stale);
            const engine=api.engine || run?.engine || engineFor(name,'');
            notice.textContent=[engine,api.state,
                phase==='running' && tr('作业仍在运行，检查点可能还在写入','Job is running; checkpoint may still be changing'),
                api.job && age==='unknown' && tr('未核实日志与作业的时间关系','Log timing not verified against job start'),run?.segment && tr('运行段 ','Run ')+run.segment,run?.mode,
                run?.pending && tr('未完成迭代不计入末步','Pending iteration excluded'),
                run?.partial && tr('有不完整记录','Partial records'),
                tr('快照仅用于预演，实际续算前需复查文件与作业状态。','Snapshot only. Recheck files and job status before restarting.')].filter(Boolean).join(' · ');
            render(engine,run || {},entries,listing.truncated || !Array.isArray(listing.entries));
        } catch(e) {
            if(signal.aborted)return;
            notice.textContent=e.large ? tr('日志超过 32 MiB，读取完整文件后才能确认末步。','Log exceeds 32 MiB. Read the full file to confirm the last step.') : e.message;
            full.hidden=!e.large;
        } finally {reader.stop();}
    }

    function render(engine,run,entries,truncated) {
        const {checkpoints,inputs}=restartFiles(engine,entries,name);
        const label=e=>e.name+' · '+(api.formatSize?.(e.size) || e.size+' B');
        const options=(key,files)=>select(key,[['',files.length?tr('请选择','Select a file'):tr('未找到','Not found')],
            ...files.map(e=>[e.name,label(e)])],files.length===1?files[0].name:'');
        const checkpoint=options('restart-checkpoint',checkpoints);
        const source=options('restart-input',inputs);
        const step=input('text','restart-step',{inputMode:'numeric',maxLength:16,placeholder:tr('不要按文件名推断','Not from filename')});
        const confirm=input('checkbox','restart-confirm');
        const target=input('text','restart-target',{inputMode:'numeric',maxLength:16,placeholder:tr('可选，绝对步号','Optional, absolute')});
        const destination=input('text','restart-destination',{maxLength:64,value:restartDestination(entries)});
        const read=btn(tr('读取输入证据','Read input evidence'),'restart-evidence',inspect,'plain');
        const evidence=ref(el('p','rs-sub'),'restart-evidence-note');
        const problems=ref(el('p','rs-alert'),'restart-problems');
        const vaspNotes=ref(el('p','rs-sub'),'restart-vasp-notes');
        vaspNotes.setAttribute('aria-live','polite');
        const path=ref(el('p','rs-sub'),'restart-path');
        const diff=ref(el('pre','rs-evidence-line'),'restart-diff');
        const script=ref(el('pre','rs-evidence-line'),'restart-script');
        const summary=el('div','rs-job-numbers');
        summary.setAttribute('aria-live','polite');
        const metric=(key,title)=>{
            const box=el('div'),value=ref(el('strong','','—'),'restart-'+key);
            box.append(el('span','',title),value);
            summary.append(box);
            return value;
        };
        const observed=metric('observed',tr('日志末步','Last recorded step'));
        const verified=metric('verified',tr('人工核实的检查点','User-verified checkpoint'));
        const interval=metric('interval',tr('需重算的区间（含两端）','Replay interval (inclusive)'));
        const remaining=metric('remaining',tr('从检查点到目标的步数','Steps from checkpoint to target'));
        const cards=el('div','rs-job');
        cards.append(summary);
        const note=engine==='LAMMPS' ? tr('核对二进制 restart 的实际步号、版本、单位、势函数、fix 和 reset_timestep。dump 不能恢复完整状态。','Verify the binary restart counter, version, units, potential, fixes and reset_timestep. A dump is not complete restart state.') :
            engine==='CP2K' ? tr('可读取重启文件中的 MD 步号。核对时间、晶胞、粒子数和外部依赖；单个计数器不能证明文件完整。','Read the MD counter if present. Check time, cell, atom count and external dependencies. A counter alone does not prove integrity.') :
            tr('用 CONTCAR 恢复几何。需另查步号、元素顺序、赝势、速度和 ISTART / ICHARG；仅凭结构不能恢复全部状态。','CONTCAR restores geometry. Verify step, species order, potentials, velocities and ISTART / ICHARG. Geometry alone cannot restore all state.');
        const files=el('section','rs-card');
        files.append(row(field(tr('检查点候选','Candidate checkpoint'),checkpoint),field(tr('原始输入','Original input'),source),read),
            el('p','rs-sub',note),evidence,vaspNotes);
        const check=field(tr('已核实此文件完整可读，且步号与所选运行段使用同一计数基准','I verified a complete, readable checkpoint using this run’s step numbering.'),confirm);
        const fields=el('section','rs-card');
        fields.append(row(field(tr('检查点步号','Checkpoint step'),step),field(tr('预计最终步号','Target step'),target),
            field(tr('新子目录','New subfolder'),destination)),check,path,problems);
        const draft=el('section','rs-card');
        const scriptTitle=el('h3','',tr('脚本预览（仅注释）','Script preview (comments only)'));
        const hold=el('p','rs-sub',tr('核实输入、检查点、目标及目录后显示脚本草案。','Check inputs, checkpoint, target and directory to preview script notes.'));
        draft.append(el('h3','',tr('新目录的拟议输入差异','Proposed input changes in new folder')),diff,scriptTitle,script,hold);
        main.append(cards,files,fields,draft);
        const remote=allowed?mountRestartCase(doc,api,{main,signal,entries,resetEvidence,controls:[checkpoint,source,step,confirm,target,destination,read]}):null;
        let params={},declared,stale=false,reading=false,vaspState='unread',incarSha256;
        function update() {
            const plan=restartPlan({folder,name,engine,run,entries,truncated,remote:allowed,checkpoint:checkpoint.value,source:source.value,
                destination:destination.value,confirmed:confirm.checked && !stale && !reading,step:step.value,target:target.value,declared,params,vaspState});
            if(incarSha256)plan.incarSha256=incarSha256;
            const changes=restartDraft(plan,tr);
            const range=plan.interval;
            observed.textContent=plan.observed ?? '—';
            verified.textContent=plan.verified ?? '—';
            interval.textContent=!range?'—':range.count===0 ? tr('无需重算','No replay') :
                range.from+'–'+range.to+' · '+range.count+tr(' 步',' steps');
            remaining.textContent=plan.remaining ?? '—';
            vaspNotes.textContent=[
                plan.manual.some(k=>k!=='unread')&&tr('仅供手动核对。','Manual review only.'),
                ...[...plan.manual,...plan.notes].map(k=>k==='size'?guidance[k]+' · '+plan.oversized.join(', '):guidance[k])
            ].filter(Boolean).join(' ');
            vaspNotes.hidden=!vaspNotes.textContent||reading||stale;
            problems.textContent=plan.problems.map(code=>problem[code]+(code==='input'?'：'+plan.missing.join(', '):'')).join(' ');
            path.textContent=plan.path?tr('拟用路径：','Proposed path: ')+plan.path:'';
            diff.textContent=changes.changes.join('\n') || tr('选择检查点后显示。','Choose a checkpoint first.');
            script.textContent=changes.script.join('\n');
            scriptTitle.hidden=script.hidden=!changes.script.length;
            hold.hidden=!script.hidden||plan.manual.some(k=>k!=='unread')||plan.problems.includes('incar');
            step.disabled=confirm.disabled=!checkpoint.value || reading || stale;
            read.disabled=reading || !api.rpc || plan.oversized.includes('INCAR') || (!source.value && !(engine==='CP2K' && checkpoint.value));
            checkpoint.disabled=source.disabled=reading;
            remote?.(plan);
        }
        function reset() {
            step.value='';
            resetEvidence();
        }
        function resetEvidence() {
            params={};declared=undefined;stale=false;confirm.checked=false;vaspState='unread';incarSha256=undefined;
            evidence.textContent=tr('未读取输入。文件名、大小和修改时间只用于筛选候选。','Inputs not read. Filename, size and date only identify candidates.');
            update();
        }
        async function inspect() {
            reset();reading=true;update();
            evidence.textContent=tr('读取中…','Reading…');
            const readFile=async (filename,max)=>{
                if(api.active && !api.active())throw Error();
                const fingerprint=allowed&&filename==='INCAR';
                const result=await readEvidence(api,filename,signal,{max,full:true,fingerprint});
                signal.throwIfAborted();
                const listed=entries.find(e=>e.name===filename);
                if(result.size!==listed.size || (listed.modified && result.mtime &&
                    Math.floor(listed.modified/1000)!==Math.floor(api.local ? result.mtime/1000 : result.mtime))) {
                    stale=true;throw Error();
                }
                if(fingerprint)incarSha256=result.sha256;
                return result.text;
            };
            try {
                if(engine==='CP2K' && checkpoint.value && /^md$/i.test(run.mode)) {
                    const text=await readFile(checkpoint.value,2097152);
                    declared=cp2kRestartStep(text);
                    if(declared!=null)step.value=String(declared);
                }
                if(source.value){
                    const text=await readFile(source.value,262144);
                    ({params,vaspState}=restartInputEvidence(text,engine));
                }
                const fields=Object.entries(params).map(([k,v])=>k+'='+(v.length>80?v.slice(0,79)+'…':v)).join(' · ');
                evidence.textContent=[declared!=null?'MOTION/MD · STEP_START_VAL='+declared:
                    tr('未取得可靠计数器，请人工核实步号。','No reliable counter. Verify the step manually.'),
                    fields || tr('未识别到唯一的输入参数。','No unambiguous parameters found.')].join(' · ');
            } catch {
                if(signal.aborted)return;
                evidence.textContent=(declared!=null?'MOTION/MD · STEP_START_VAL='+declared+' · ':'')+(stale?tr('文件已变化，请刷新目录并重新预演。','File changed. Refresh the folder and reopen.'):
                    tr('未能完整读取，需人工核对。输入限 256 KiB，CP2K 重启文件限 2 MiB。','Verify manually. A complete read failed (256 KiB input / 2 MiB CP2K checkpoint limit).'));
            } finally {
                reading=false;
                if(!signal.aborted)update();
            }
        }
        checkpoint.onchange=source.onchange=reset;
        step.oninput=()=>{confirm.checked=false;update();};
        confirm.onchange=destination.oninput=target.oninput=update;
        reset();
    }
}
