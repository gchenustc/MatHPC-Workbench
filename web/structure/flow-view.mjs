import {researchUI,setNote,resultLabels,convergenceText} from './research-ui.mjs';
import {vaspDuplicateReview} from './vasp-duplicate-view.mjs';
import {initialFlow,nodeSpec,validRoot,flowStates,flowPath,flowDirectives,loadFlow,flowDirectories,orderedPlan,flowEngines,gates} from './flow-plan.mjs';
import {checkFlow,saveFlow,prepareFlow,submitFlow,reviewFlowReceipt,associateFlow,resetReceipt} from './flow-io.mjs';

export function showFlow(doc,api,scheduler='slurm'){
    const {tr,text,win,el,ref,btn,field,row,select,input,dialog}=researchUI(doc);
    if(api.local)throw Error(tr('请选择远程服务器。','Select a remote server.'));
    const {panel,main,actions,signal}=dialog('sc-flow',tr('计算流程','Calculation workflow'),
        api.title+' · '+tr('检查依赖和计算结果，逐批确认提交。流程记录保存在本机。','Verify results and dependencies, then approve each batch. Workflow records stay on this computer.'));
    const label={
        ready:tr('就绪','Ready'),blocked:tr('等待前置任务','Waiting'),unchecked:tr('待检查','Check status'),
        running:tr('排队或运行中','Queued or active'),passed:tr('已通过','Passed'),unknown:tr('未知','Unknown'),
        failed:tr('调度器报告失败','Job failed'),stopped:tr('异常停止','Unexpected stop'),cancelled:tr('已取消','Cancelled'),
        memory:tr('内存不足','Out of memory'),timeout:tr('超过时限','Time limit reached'),ended:tr('缺少退出状态','Exit status missing'),
        missing:tr('缺少输出文件','Output missing'),product:tr('所需产物缺失或未更新','Expected product missing or unchanged'),
        unavailable:tr('调度记录不可用，未放行','No verified scheduler record'),
        electronic:tr('电子收敛证据不足','SCF convergence unconfirmed'),ionic:tr('结构收敛证据不足','Relaxation unconfirmed'),
        problem:tr('日志含异常记录','Error in output'),stale:tr('旧日志或时间证据不足','Old output or timestamp unavailable'),
        incomplete:tr('输出不完整或程序未正常结束','Incomplete or unfinished output'),
        spliced:tr('检测到多段计算，请分开核对','Multiple runs. Review separately.'),
        marker:tr('末尾未找到指定原文','Required text missing from tail'),changed:tr('文件、依赖结果或流程已变化，请重新核对','Source, dependency result or plan changed. Review again.'),
        uncertain:tr('提交结果未确认。先核对调度队列，禁止直接重试。','Submission unconfirmed. Check the queue before retrying.'),
        root:tr('请输入服务器上的规范绝对目录。','Enter a canonical absolute directory on the server.'),
        folder:tr('每步使用独立的实际目录。避免链接、重复目录和上级路径。','Use a distinct real folder per step. Avoid links, duplicates and parent paths.'),
        count:tr('流程需要 1–24 步。','Use 1–24 steps.'),node:tr('请填写步骤名称。','Name each step.'),
        gate:tr('请核对引擎和通过条件。','Check engine and pass criteria.'),
        names:tr('请输入不重复的文件名，不含目录。','Use distinct filenames without paths.'),
        cycle:tr('依赖成环，请更改前置任务。','Dependency cycle. Revise prerequisites.'),
        dependency:tr('前置任务不存在。','Prerequisite missing.'),record:tr('本机流程记录无效。','Invalid local workflow.'),
        target:tr('请选择有效的远程服务器。','Select a remote server.'),absent:tr('缺少所需文件','Required file missing'),
        regular:tr('需要非空普通文件','A nonempty regular file is required'),
        script:tr('脚本应为 UTF-8、LF 换行，无 BOM，最多 512 KiB。','Use a UTF-8 script with LF lines, no BOM, up to 512 KiB.'),
        digest:tr('无法校验大文件摘要。请确认服务器支持 sha256sum。','Cannot verify a large file. Check sha256sum availability.'),
        selection:tr('勾选至少一个就绪步骤。','Select a ready step.'),receipt:tr('作业号重复或无法核验。','Job ID duplicated or unverified.'),
        identityMissing:tr('无法核实作业归属、目录或提交时间。请检查调度记录。','Cannot verify owner, work directory or submission time. Check scheduler records.'),
        identityFolder:tr('作业目录不匹配，未放行。','Working directory does not match. Blocked.'),
        identityTime:tr('提交时间不匹配，未放行。','Submission time does not match. Blocked.'),
        replaced:tr('其他窗口已修改流程，请重新载入。','Workflow changed in another window. Reload first.'),
        busy:tr('此流程正在提交或更新，未执行本次操作。请稍后重新载入。','This workflow is being submitted or updated. Action not performed. Reload when finished.'),
        downstream:tr('后续步骤已有回执，不能移除这条依赖。','A dependent step already has a receipt.')
    };
    const goals={job:tr('仅调度器成功','Scheduler success only'),end:tr('程序正常结束','Normal program exit'),
        scf:tr('正常结束且 SCF 收敛','Normal exit and SCF'),relax:tr('结构优化收敛','Converged relaxation'),
        marker:tr('输出末尾包含指定原文','Required output text')};
    const names={relax:tr('结构优化','Relaxation'),static:tr('静态自洽','Static SCF'),bands:tr('能带','Bands'),dos:'DOS',phonon:tr('声子','Phonons')};
    const hint=s=>el('p','rs-sub',s);
    const describe=e=>(label[e.flow]||text(e.message))+(e.where?' · '+e.where:'');
    const status=ref(el('p','rs-note'),'flow-status');status.setAttribute('role','status');
    const msg=(s,bad=false)=>setNote(status,s,bad);
    const saved=select('flow-saved',[]),root=input('text','flow-root',{value:api.folder||'',placeholder:'/path/to/project',maxLength:3500});
    const queue=select('flow-scheduler',[['slurm','Slurm'],['pbs','PBS']],scheduler);
    const projects=row(field(tr('远程根目录','Remote root'),root),btn(tr('载入目录','Load root'),'flow-load',()=>openRoot(),'plain'),
        field(tr('已存流程','Saved workflows'),saved),field(tr('调度器','Scheduler'),queue));
    projects.classList.add('fw-projects');
    const list=el('div','fw-list'),edit=el('section','rs-card fw-edit'),left=el('aside','rs-card fw-left');
    const summary=el('span','rs-sub'),banner=el('div','fw-banner');
    const add=btn(tr('添加步骤','Add step'),'flow-add',addStep,'plain');
    const grid=el('div','fw-grid');
    const persist=btn(tr('保存流程','Save plan'),'flow-save',()=>run(async signal=>{
        await save(signal);msg(tr('已保存至本机。脚本和日志仍在服务器。','Saved locally. Scripts and logs remain on the server.'));
    }),'plain');
    const refresh=btn(tr('核对进度','Check progress'),'flow-refresh',()=>run(check),'plain');
    const preview=btn(tr('预览提交','Preview submission'),'flow-preview',()=>run(prepare));
    const abort=btn(tr('停止检查','Stop checking'),'flow-stop',()=>pending?.abort(),'plain');
    abort.hidden=true;
    actions.prepend(persist,refresh,preview,abort);
    if(api.artifactHandoff)actions.prepend(btn(tr('算例产物交接','Calculation file handoff'),'artifact-handoff',api.artifactHandoff,'plain'));
    const guide=el('details','fw-guide');guide.append(el('summary','',tr('如何准备和推进流程','Preparing and advancing a workflow')),
        hint(tr('先把各步的脚本和输入放在对应目录。示例中优化输出 CONTCAR，静态计算输出 CHGCAR。请在脚本中明确复制和读取方式。本工具不会改写输入、自动复制产物或自动提交下一批。',
            'Prepare scripts and inputs in each folder. The example expects CONTCAR after relaxation and CHGCAR after SCF. Your scripts control how outputs are transferred and consumed. Inputs stay untouched. Approve each submission batch yourself.')),
        hint(tr('所有条件都要求调度器报告成功。程序检查只接受一段完整且更新过的输出，指定原文只检查末尾 256 KiB。文件核对采用 SHA-256。提交回执不明时，先检查队列再关联作业号。',
            'Every gate requires scheduler success. Program checks require a single fresh, complete run. Text checks use the last 256 KiB. Files are verified with SHA-256. If a receipt is missing, inspect the queue before linking a job ID.')));
    left.append(row(el('h3','',tr('步骤与依赖','Steps and dependencies')),add),summary,list);
    grid.append(left,edit);banner.append(status);
    main.append(projects,guide,banner,grid);
    let plan,active,evidence={},pending,review,dirty=false,selected=new Set(),submitting=false;
    let receiptChanged=false;
    function observeDependencies(signal){
        const owner=plan;
        return latest=>{
            if(signal.aborted||pending?.signal!==signal||!panel.open||plan!==owner||rootChanged())return;
            // Only the ancestors read by this check have new evidence. Leave
            // other branches alone, and never carry a blocked selection over.
            Object.assign(evidence,latest);
            if(latest[active])receiptChanged=true;
            const states=flowStates(plan,evidence);
            for(const id of selected)if(states.get(id)?.state!=='ready')selected.delete(id);
        };
    }
    function links(){
        saved.replaceChildren(new win.Option(tr('选择目录','Choose a root'),''));
        for(const path of flowDirectories(api.storage,api.server))saved.add(new win.Option(path,path));
        saved.disabled=saved.options.length===1;
    }
    function fresh(path=root.value.trim()){
        const p=initialFlow(path,queue.value);
        for(const n of p.nodes)n.title=names[n.id];return p;
    }
    const rootChanged=()=>root.value.trim()!==plan.root;
    const loadHint=tr('目录已更改，请点载入目录。','Root changed. Select Load root.');
    function openRoot(path=root.value.trim()){
        if(pending)return;
        if(!validRoot(path))return msg(label.root,true);
        if(dirty&&!win.confirm(tr('放弃未保存的流程修改？','Discard unsaved workflow changes?'))){
            // Keep the editor, including any entered job ID, bound to the old graph.
            if(rootChanged()){root.value=plan.root;lock(false);msg('');}
            return;
        }
        try{
            const old=loadFlow(api.storage,api.server,path);
            plan=old||fresh(path);queue.value=plan.scheduler;root.value=path;
            persist.disabled=refresh.disabled=false;
            const defaults={relax:['结构优化','Relaxation'],static:['静态自洽','Static SCF'],bands:['能带','Bands'],dos:['DOS'],phonon:['声子','Phonons']};
            for(const n of plan.nodes)if(defaults[n.id]?.includes(n.title))n.title=names[n.id];
            active=plan.nodes[0].id;dirty=false;evidence={};selected.clear();links();render();
            msg(old?tr('已恢复本机流程。请核对进度以更新作业状态。','Workflow loaded. Check progress to verify jobs.'):
                tr('新建示例。勾选就绪步骤并核对脚本后才能提交。','New example. Select ready steps and review scripts before submitting.'));
        }catch(e){msg(describe(e),true);}
    }
    // Don't advertise the new directory until its graph was actually loaded.
    saved.onchange=()=>{const path=saved.value;saved.value='';if(path)openRoot(path);};
    queue.onchange=()=>{plan.scheduler=queue.value;change();};
    root.oninput=()=>{
        if(pending){root.value=plan.root;return;}
        if(plan.version||Object.keys(plan.receipts).length){
            if(!rootChanged()){lock(false);msg('');return;}
            grid.inert=persist.disabled=preview.disabled=refresh.disabled=queue.disabled=true;
            msg(loadHint);
        }else{plan.root=root.value.trim();change();}
    };
    const lock=b=>{
        for(const n of [grid,projects,guide])n.inert=b;
        for(const n of [persist,refresh,preview])n.disabled=b;
        abort.hidden=!b||submitting;
        if(!b){
            if(receiptChanged)render();
            else renderList();
        }
    };
    async function run(action){
        if(pending)return;
        if(rootChanged())return msg(loadHint,true);
        pending=new AbortController();lock(true);
        try{await action(pending.signal);}
        catch(e){msg(e.name==='AbortError'?tr('已停止检查。','Check stopped.'):describe(e),true);}
        finally{pending=undefined;submitting=false;if(panel.open)lock(false);}
    }
    const verify=()=>{
        if(root.value.trim()!==plan.root)throw Error(label.root);
        return orderedPlan(plan);
    };
    async function save(signal){
        verify();await saveFlow(api,plan,signal);dirty=false;links();
    }
    function change(rebuild=false){
        dirty=true;evidence={};msg('');
        if(rebuild)render();else renderList();
    }
    function addStep(){
        if(plan.nodes.length>=24)return;
        let k=1;
        while(plan.nodes.some(n=>n.id==='step'+k))k++;
        const n=nodeSpec('step'+k,{title:tr('步骤 ','Step ')+k,needs:active?[active]:[]});
        plan.nodes.push(n);active=n.id;change(true);
    }
    function renderList(){
        list.replaceChildren();let states;
        grid.inert=false;
        queue.disabled=Object.keys(plan.receipts).length>0;
        try{states=flowStates(plan,evidence);}
        catch(e){summary.textContent=describe(e);preview.disabled=true;}
        let ready=0,passed=0;
        plan.nodes.forEach((n,i)=>{
            const card=el('div','fw-item'),state=states?.get(n.id)?.state||'invalid';
            const check=input('checkbox','flow-tick-'+n.id,{disabled:state!=='ready',checked:state==='ready'&&selected.has(n.id)});
            check.setAttribute('aria-label',tr('选择 ','Select ')+n.title);check.onchange=()=>{if(check.checked)selected.add(n.id);else selected.delete(n.id);};
            const button=btn('','flow-step-'+n.id,()=>{active=n.id;render();},'plain');
            const details=el('div','fw-info'),receipt=plan.receipts[n.id],deps=n.needs.map(id=>plan.nodes.find(a=>a.id===id)?.title).join(' + ');
            details.append(el('strong','',String(i+1).padStart(2,'0')+'  '+n.title),el('small','',deps?'← '+deps:n.dir));
            if(receipt?.job)details.append(el('small','',receipt.job));
            button.append(details,el('span','fw-badge',label[state]||'—'));
            card.classList.toggle('is-active',n.id===active);card.dataset.state=state;
            if(state==='ready')ready++;else if(state==='passed')passed++;
            card.append(check,button);list.append(card);
        });
        if(states){
            summary.textContent=passed+' / '+plan.nodes.length+tr(' 步通过 · ',' passed · ')+ready+tr(' 步就绪',' ready');
            preview.disabled=ready===0;
        }
        add.disabled=plan.nodes.length>=24;
    }
    function render(){
        receiptChanged=false;
        renderList();edit.replaceChildren();edit.scrollTop=0;
        const n=plan.nodes.find(row=>row.id===active);if(!n)return;
        const record=plan.receipts[n.id],e=evidence[n.id];
        const header=row(el('h3','',tr('步骤设置','Step settings')));
        const remove=btn(tr('移除步骤','Remove step'),'flow-remove',()=>{
            if(plan.nodes.some(a=>a.needs.includes(n.id))&&!win.confirm(tr('同时去掉后续步骤中的这条依赖？','Also remove this dependency from downstream steps?')))return;
            plan.nodes=plan.nodes.filter(a=>a!==n);
            for(const p of plan.nodes)p.needs=p.needs.filter(id=>id!==n.id);
            selected.delete(n.id);active=plan.nodes[0].id;change(true);
        },'plain');
        remove.disabled=!!record||plan.nodes.length<=1||plan.nodes.some(a=>plan.receipts[a.id]&&a.needs.includes(n.id));
        header.append(remove);edit.append(header);
        if(record)showReceipt(n,record,e);
        const form=el('div','fw-fields');
        const textField=(key,label,placeholder='')=>{
            const v=input('text','flow-'+key,{value:n[key],placeholder,disabled:!!record,maxLength:key==='title'?80:2048});
            v.oninput=()=>{n[key]=v.value;change();};
            return field(label,v);
        };
        const engine=select('flow-engine',flowEngines.map(k=>[k,k==='other'?tr('其他','Other'):k]),n.engine);
        const gate=select('flow-gate',gates.filter(k=>n.engine==='other'?['job','marker'].includes(k):!(n.engine==='LAMMPS'&&k==='scf')).map(k=>[k,goals[k]]),n.gate);
        engine.disabled=gate.disabled=!!record;
        engine.onchange=()=>{
            n.engine=engine.value;n.gate=engine.value==='other'?'job':'end';
            n.output=({VASP:'OUTCAR',CP2K:'cp2k.out',LAMMPS:'log.lammps',other:'run.out'})[n.engine];
            if(n.engine!=='VASP'&&n.inputs==='INCAR, POTCAR'){n.inputs='';n.products='';}
            change(true);
        };
        gate.onchange=()=>{n.gate=gate.value;change(true);};
        form.append(textField('title',tr('名称','Name')),field(tr('程序','Engine'),engine),textField('dir',tr('相对目录','Relative directory'),'.'),
            textField('script',tr('提交脚本','Job script')),textField('output',tr('输出文件','Output file')),field(tr('通过条件','Pass criteria'),gate));
        if(n.gate==='marker')form.append(textField('marker',tr('指定原文','Required text')));
        const required=el('div','fw-fields');
        required.append(textField('inputs',tr('核验输入文件','Verify inputs'),'INCAR, POTCAR'),textField('products',tr('必须更新的产物','Required new outputs'),'CONTCAR'));
        const needs=el('div','fw-needs');
        for(const prev of plan.nodes)if(prev!==n){
            const check=input('checkbox','flow-need-'+prev.id,{checked:n.needs.includes(prev.id),disabled:!!record});
            check.onchange=()=>{n.needs=check.checked?[...n.needs,prev.id]:n.needs.filter(v=>v!==prev.id);change();};
            needs.append(field(prev.title,check));
        }
        edit.append(form,required,hint(tr('可选。填写本步骤目录内的文件名，用英文逗号分隔。脚本在运行中会改写的文件不宜作为输入校验。','Optional. Use comma-separated names in this step’s folder. Omit inputs rewritten by the running script.')),
            el('h3','',tr('依赖这些步骤全部通过','Requires all selected steps to pass')),needs);
        if(n.gate==='job')edit.append(hint(tr('仅检查调度器及指定产物，不判断计算是否收敛。','Checks scheduler and named products only. Scientific convergence is unchecked.')));
    }
    function showReceipt(n,r,e){
        const box=ref(el('div','fw-receipt'),'flow-receipt'),state=r.uncertain?'uncertain':e?.state||'unchecked';
        box.append(el('strong','',label[state]||state),hint([r.job,e?.obs?.source,e?.obs?.state,e?.obs?.exit?'exit '+e.obs.exit:'',e?.detail&&text(e.detail)].filter(Boolean).join(' · ')));
        if(e?.run){
            const run=e.run,scf=run.engine==='CP2K' && (run.unreported || run.unpaired) ?
                convergenceText(run,resultLabels(tr)) : run.scf||'—';
            box.append(hint([run.mode,'SCF '+scf,run.optimization,run.failureLine].filter(Boolean).join(' · ')));
        }
        if(e?.excerpt){
            if(e.unverified)box.append(hint(tr('仅供诊断，未核对本次作业的输出归属。','Diagnostic only. This log has not been matched to the job.')));
            box.append(el('pre','',e.excerpt));
        }
        const commands=row();
        if(r.job&&api.job)commands.append(btn(tr('作业详情','Job details'),'flow-job',()=>{panel.close();api.job(plan.scheduler,r.job);},'plain'));
        if(api.timeline)commands.append(btn(tr('算例时间线','Case timeline'),'flow-timeline',()=>api.timeline(flowPath(plan.root,n.dir),{name:n.output,engine:n.engine}), 'plain'));
        if(r.uncertain){
            const id=input('text','flow-jobid',{placeholder:tr('待核对的作业号','Candidate job ID')});
            const details=ref(el('div','rs-sub'),'flow-identity');
            const stamp=v=>Number.isSafeInteger(v)&&v>0?new Date(v).toLocaleString(undefined,{hour12:false}):'—';
            const expected=flowPath(plan.root,n.dir);
            box.append(hint(tr('待关联：','Expected: ')+expected+' · '+stamp(r.at)),
                hint(tr('核对当前账号、工作目录和提交时间（允许相差 2 分钟）。缺少证据时不关联，不会重新提交。',
                    'Check account, work directory and submission time (within 2 minutes). No link without evidence. No jobs will be submitted.')),details);
            let review;
            const link=btn(tr('确认关联','Confirm link'),'flow-associate',()=>run(async signal=>{
                const original=review;clear();
                await associateFlow(api,plan,n,id.value.trim(),signal,original);await check(signal);
            }));
            const clear=()=>{review=undefined;details.replaceChildren();link.disabled=true;};
            id.oninput=clear;clear();
            commands.append(id,btn(tr('核对归属','Check ownership'),'flow-verify',()=>run(async signal=>{
                clear();msg('');
                const candidate=await reviewFlowReceipt(api,plan,n,id.value.trim(),signal);
                details.append(hint('#'+candidate.job+' · '+(candidate.directory||'—')+' · '+stamp(candidate.submittedAt)));
                if(candidate.issue){msg(label[candidate.issue],true);return;}
                review=candidate;link.disabled=false;
                msg(tr('目录和提交时间相符。请确认作业号与提交记录。','Directory and submission time match. Confirm the job ID and submission record.'));
            }),'plain'),link);
        }else if(e&&!['passed','running'].includes(state)){
            const advice={
                product:tr('核对上方产物是否完整且为本次计算新生成。','Check that the named product is complete and was updated by this run.'),
                missing:tr('等待或补齐本次作业的输出，不要使用旧日志。','Wait for or restore this job’s output, not an old log.'),
                marker:tr('核对所需原文是否出现在输出末尾 256 KiB。','Check for the required text in the final 256 KiB.'),
                changed:tr('脚本或输入需与原提交一致，不能用修改后的输入证明原计算。','Use the original script and inputs, not modified files.'),
                stale:tr('请核对输出文件的时间和内容是否属于本次作业。','Check the time and contents against this job.')
            };
            box.append(hint(advice[state]||tr('核对作业、文件及通过条件后再检查。','Review the job, files and pass criteria before rechecking.')),
                hint(tr('只读重查整个流程，不跳过依赖、收敛或产物核验，不提交作业。','Rechecks all steps, dependencies, convergence and products. Read only; no submissions.')));
            commands.append(btn(tr('修复后复核','Recheck after repair'),'flow-recheck',()=>run(check),'plain'));
        }
        if(r.uncertain||['stopped','failed','cancelled','timeout','memory','incomplete','problem','electronic','ionic','stale','spliced','ended'].includes(state)){
            commands.append(btn(tr('重置此步记录','Reset step record'),'flow-reset',()=>run(async signal=>{
                if(!win.confirm(tr('请先确认调度器中没有正在排队或运行的同名任务。仅移除本机回执，不会取消远程作业。再次提交会启动新作业。','Verify no matching job is queued or running. This removes only the local receipt. It cannot cancel a remote job. Another submission starts a new job.')))return;
                await resetReceipt(api,plan,n,signal);render();msg(tr('已重置本机记录。','Local receipt reset.'));
            }),'plain'));
        }
        box.append(commands);edit.append(box);
    }
    async function check(signal){
        verify();
        // Drop previous pass badges and selections, even if the new check is interrupted.
        evidence={};selected.clear();render();grid.inert=true;preview.disabled=true;
        evidence=await checkFlow(api,plan,signal,n=>msg(tr('核对 ','Checking ')+n.title));
        render();msg(tr('已核对现有回执。点击步骤查看原文和通过条件。','Receipts checked. Select a step for evidence and pass criteria.'));
    }
    async function prepare(signal){
        verify();
        const states=flowStates(plan,evidence);
        const ids=plan.nodes.filter(n=>states.get(n.id)?.state==='ready'&&selected.has(n.id)).map(n=>n.id);
        if(!ids.length)return msg(label.selection,true);
        if(!plan.version||dirty)await save(signal);
        const data=await prepareFlow(api,plan,ids,signal,
            n=>msg(tr('核对脚本与依赖 ','Verifying scripts and dependencies · ')+n.title),observeDependencies(signal));
        if(!panel.open||signal.aborted)return;
        msg('');
        review=dialog('sc-flow-review',tr('核对本批提交','Review this batch'),api.title+' · '+plan.scheduler,panel);
        review.main.append(hint(tr('确认后将向远程调度器提交下列脚本，并关注作业。每次提交前再次核对依赖和文件。本批遇到异常立即停止。','Approval submits the listed scripts to the remote scheduler and watches the jobs. Prerequisites and files are checked again before each submission. Any error stops this batch.')));
        for(const t of data.tasks){
            const n=plan.nodes.find(n=>n.id===t.id);
            const block=el('section','rs-card fw-review');
            block.append(el('h3','',n.title+' · '+n.script),el('code','',t.folder),
                hint(goals[n.gate]+' · '+n.output+' · SHA-256 '+t.before.hash));
            if(t.verify.length)block.append(hint(tr('已通过依赖 ','Verified dependencies ')+t.verify.map(([id,q])=>id+' #'+q.job).join(', ')));
            if(t.before.log)block.append(el('p','rs-alert',tr('目标已有输出。请先检查脚本的覆盖或追加方式。多次计算拼接的输出不会自动放行。','An output exists. Check how the script handles existing files. Multiple concatenated runs cannot pass program checks.')));
            for(const [name,v] of t.before.inputs)block.append(hint(name+' · '+v.size+' B · '+v.hash.slice(0,16)+'…'));
            const directives=flowDirectives(t.script,plan.scheduler);
            block.append(el('pre','fw-resources',directives.join('\n')||tr('未见资源指令，请核对集群默认值。','No resource directives. Check scheduler defaults.')),el('pre','',t.script));
            review.main.append(block);
        }
        const confirm=input('checkbox','flow-consent');
        const launch=btn(tr('提交所列作业','Submit listed jobs'),'flow-submit',()=>{
            if(!confirm.checked||confirm.disabled||pending)return;
            review.panel.close();
            void run(async signal=>{
                submitting=true;abort.hidden=true;actions.querySelector('[data-rs=close]').disabled=true;
                const jobs=[];
                try{
                    msg(tr('正在逐项校验并提交…','Rechecking and submitting…'));
                    await submitFlow(api,plan,data,signal,(node,job,ok)=>{
                        selected.delete(node.id);jobs.push(node.title+' #'+job+(ok?'':tr('（未能关注）',' (watch failed)')));
                    },observeDependencies(signal));
                    msg(tr('已提交 ','Submitted ')+jobs.join(' · '));
                }catch(e){msg([...jobs,describe(e)].join(' · '),true);}
                finally{actions.querySelector('[data-rs=close]').disabled=false;render();}
            });
        });
        launch.disabled=true;confirm.onchange=()=>launch.disabled=confirm.disabled||!confirm.checked;
        const duplicates=vaspDuplicateReview(doc,api,data.tasks,review.signal,confirm,launch);
        if(duplicates)review.main.firstElementChild.after(duplicates.panel);
        review.actions.prepend(field(tr('已核对脚本和目录','Scripts and folders checked'),confirm),launch);
        review.panel.showModal();
    }
    panel.addEventListener('cancel',e=>{if(submitting)e.preventDefault();});
    signal.addEventListener('abort',()=>{if(!submitting)pending?.abort();review?.panel.close();});
    panel.showModal();
    plan=fresh();active=plan.nodes[0].id;links();render();
    if(validRoot(root.value.trim()))openRoot();else msg(label.root,true);
    return panel;
}
