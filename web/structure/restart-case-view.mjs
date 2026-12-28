import {researchUI,setNote} from './research-ui.mjs';
import {restartRecord} from './restart-lineage.mjs';
import {restartCard} from './restart-lineage-view.mjs';
import {restartRequest,previewRestartCase,createRestartCase,submitRestartCase} from './restart-case.mjs';

export function mountRestartCase(doc,api,{main,entries,signal,controls,resetEvidence}){
    const {el,ref,row,btn,field,input,tr}=researchUI(doc);
    const section=el('section','rs-card');
    const tasks=input('number','restart-tasks',{min:1,max:256,step:1,value:'1'});
    const minutes=input('number','restart-minutes',{min:1,max:1440,step:1,value:'60'});
    const review=btn(tr('核对远程文件与脚本','Review remote files and script'),'restart-stage-preview',inspect,'plain');
    const detail=ref(el('div'),'restart-stage-detail');
    const accept=input('checkbox','restart-stage-confirm');
    const create=btn(tr('只创建新目录','Create folder only'),'restart-stage-create',prepare,'primary');
    const approval=input('checkbox','restart-submit-confirm');
    const submit=btn(tr('单独提交新作业','Submit new job separately'),'restart-submit',send,'primary');
    const notice=ref(el('p','rs-note'),'restart-remote-status');notice.setAttribute('role','status');
    const report=(message,bad=false)=>setNote(notice,message,bad);
    const first=row(field(tr('确认清单与新 INCAR，只向上述新目录写入，不提交','Approve the files and new INCAR. Write only to this new directory, without submitting.'),accept),create);
    const second=row(field(tr('我已核对新目录和资源，确认提交一次 Slurm 作业，可能产生计算费用','I checked the new folder and resources. Submit one Slurm job, which may incur compute charges.'),approval),submit);
    const limits=el('details');
    limits.append(el('summary','',tr('复制范围与运行条件','Files and runtime requirements')),
        el('p','rs-sub',tr('读取 INCAR，选定 CONTCAR 并填写目标步号。新目录仅修改副本的 NSW，不复制原脚本。INCAR 限 256 KiB，其他文件各限 16 MiB。节点需能运行 srun 和 vasp_std。创建中断后请先检查新目录。',
            'Read INCAR, select CONTCAR and enter a target step. Only NSW in the copy changes. The original script is not copied. Allow 256 KiB for INCAR and 16 MiB per other file. Nodes need srun and vasp_std. Inspect the new folder if creation is interrupted.')));
    section.append(el('h3','',tr('远程续算 · 先创建，另行提交','Remote restart · create first, submit separately')),
        el('p','rs-sub',tr('原作业 ','Source job ')+api.job+' · '+api.state+' · '+api.folder),
        el('p','rs-sub',tr('仅支持已终止的 Slurm VASP 自洽离子弛豫（IBRION 1、2、3）。','Stopped Slurm VASP self-consistent ionic relaxations only (IBRION 1, 2 or 3).')),limits,
        row(field(tr('单节点任务数','Tasks on one node'),tasks),field(tr('时限（分钟）','Time limit (minutes)'),minutes),review),
        detail,first,second,notice);
    main.append(section);
    let plan,waiting=false,locked=false,finished=false,preview,created;
    const request=()=>restartRequest(api,plan,tasks.valueAsNumber,minutes.valueAsNumber);
    const invalidate=()=>{
        preview=null;accept.checked=false;approval.checked=false;detail.replaceChildren();report('');
    };
    function sync(){
        tasks.disabled=minutes.disabled=waiting||locked;
        review.disabled=waiting||locked||!request();
        if(locked)for(const c of controls)c.disabled=true;
        first.hidden=!preview||locked;
        accept.disabled=waiting||locked||!preview;
        create.disabled=accept.disabled||!accept.checked;
        second.hidden=!created;
        approval.disabled=waiting||finished||!created;
        submit.disabled=approval.disabled||!approval.checked;
    }
    function show(p){
        const digest=el('pre','rs-evidence-line',p.files.map(f=>
            (f.from==='generated'?tr('生成','Generated'):f.from)+' → '+f.to+' · '+f.targetSize+' B\nSHA-256: '+f.targetSha256+
            (f.from==='INCAR'?'\n'+tr('原 INCAR','Original INCAR')+' · '+f.size+' B · SHA-256: '+f.sha256:'')).join('\n\n'));
        digest.style.whiteSpace='pre-wrap';digest.style.overflowWrap='anywhere';
        detail.replaceChildren(el('strong','',tr('新目录：','New folder: ')+p.path),digest,
            el('h4','',tr('新 INCAR（仅新副本）','New INCAR (copy only)')),el('pre','rs-evidence-line',p.incar),
            el('h4','','resume.slurm'),el('pre','rs-evidence-line',p.script));
    }
    async function inspect(){
        if(waiting||locked||!request())return;
        invalidate();waiting=true;sync();report(tr('正在只读核对作业、文件与摘要…','Verifying job, files and digests in read-only mode…'));
        const req=request();
        try{
            const p=await previewRestartCase(api,req,entries,signal);
            if(JSON.stringify(req)!==JSON.stringify(request()))throw Error();
            preview=p;show(p);
            report(tr('核对完成，尚未写入。','Checks complete. Nothing written.'));
        }catch(e){
            if(e.restart==='incar'&&JSON.stringify(req)===JSON.stringify(request())){
                resetEvidence();
                report(tr('INCAR 与已读内容不同。请重新读取输入证据并核对步号。未创建目录。','INCAR changed. Read input evidence again and verify the step. No folder created.'),true);
            }else report(tr('未能核实作业终态、目录或输入，请检查文件、大小限制和连接。未创建目录。','Could not verify job status, folder or inputs. Check sizes and connection. No folder created.'),true);
        }finally{waiting=false;sync();}
    }
    async function prepare(){
        if(!accept.checked||!preview||waiting||locked||!request())return;
        locked=waiting=true;sync();report(tr('正在新建目录并核对副本…','Creating the folder and checking the copies…'));
        try{
            created=await createRestartCase(preview,true,signal);
            report(tr('已创建，未提交：','Created, not submitted: ')+created.path);
        }catch{
            report(tr('未确认创建结果，未提交。请先检查新目录，禁止直接重试：','Creation not confirmed. No submission. Inspect the target before any retry: ')+preview.path,true);
        }finally{waiting=false;sync();}
    }
    async function send(){
        if(waiting||finished||!approval.checked||!created)return;
        finished=waiting=true;sync();
        report(tr('核对目录与摘要后，仅提交一次…','Verifying the folder and digests before one submission…'));
        try{
            const id=await submitRestartCase(created,true,signal);
            report(tr('已提交 Slurm 作业 ','Submitted Slurm job ')+id+' · '+created.path);
        }catch(e){
            report(e.restart==='unknown'?tr('提交结果不确定。请在作业列表核对，勿重复提交。','Submission outcome unknown. Check the queue. Do not submit again.'):
                tr('未发起新提交。请核对连接、已存提交记录和作业列表。','No new submission. Check the connection, submission record and queue.'),true);
        }finally{
            waiting=false;sync();
            try{
                const record=restartRecord(api.storage,api.server,created.path);
                if(record&&!signal.aborted)section.append(restartCard(doc,api,record,signal));
            }catch{} // The pre-submit lock remains authoritative if local storage is unavailable.
        }
    }
    tasks.oninput=minutes.oninput=()=>{if(!locked){invalidate();sync();}};
    accept.onchange=approval.onchange=sync;
    return next=>{plan=next;if(!locked)invalidate();sync();};
}
