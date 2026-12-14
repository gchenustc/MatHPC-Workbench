import {researchUI,setNote} from './research-ui.mjs';
import {restartRecords,reviewRestart,linkRestart,watchRestart} from './restart-lineage.mjs';

const stamp=v=>new Date(v).toLocaleString(undefined,{hour12:false});
export function restartCard(doc,api,record,signal,open){
    const {btn,field,tr,row,el,input,ref}=researchUI(doc);
    const card=ref(el('section','rs-card'),'restart-record');
    card.style.overflowWrap='anywhere';
    const status=ref(el('p','rs-note'),'restart-link-status');status.setAttribute('role','status');
    const errors={
        candidate:tr('请核对作业号，不能重复关联或使用原作业号。','Check the job ID. The parent or an existing link cannot be used.'),
        changed:tr('记录已变化，请重新核对。','Record changed. Review again.'),
        directory:tr('工作目录与续算目录不符，未关联。','Work directory differs from restart folder. Not linked.'),
        time:tr('提交时间与本机记录不符，未关联。','Submission time differs from local attempt. Not linked.'),
        unverified:tr('未能核实账号、目录、提交时间或作业状态。','Could not verify owner, directory, submission time or status.')
    };
    async function run(action){
        if(card.inert||signal.aborted)return;
        card.inert=true;setNote(status,'');
        try{await action();}
        catch(e){if(!signal.aborted)setNote(status,errors[e.restart]||tr('请核对连接和调度记录。','Check the connection and scheduler record.'),true);}
        finally{card.inert=false;}
    }
    function render(r){
        const child=r.status==='submitted'?'#'+r.job:r.status==='created'?tr('已创建，未提交','Created, not submitted'):tr('回执待核对','Receipt pending');
        const title=el('h3','',r.legacy?child:'#'+r.parentJob+' · '+r.state+' → '+r.path.split('/').at(-1)+' → '+child);
        card.replaceChildren(title,el('p','rs-sub',r.path));
        if(r.legacy){
            card.append(el('p','rs-sub',tr('旧记录缺少来源或时间，不能据此关联或重投。','Legacy record lacks origin or time. No linking or resubmission.')));return;
        }
        const summary=el('details');
        summary.append(el('summary','',tr('续算输入与副本摘要','Restart inputs and copy digests')+' · CONTCAR → POSCAR · NSW='+r.remaining));
        summary.append(el('p','rs-sub',tr('原目录：','Source: ')+r.folder+' · '+r.tasks+tr(' 个任务 · ',' tasks · ')+r.minutes+tr(' 分钟',' min')));
        for(const f of r.inputs)summary.append(el('p','rs-sub',(f.from==='generated'?tr('生成','Generated'):f.from)+' → '+f.to+' · SHA-256 '+f.digest));
        const controls=row();
        card.append(el('p','rs-sub',tr('创建：','Created: ')+stamp(r.createdAt)+(r.attemptAt?' · '+tr('提交请求：','Attempt: ')+stamp(r.attemptAt):'')+
            (r.matchedAt?' · '+tr('调度记录：','Submitted: ')+stamp(r.matchedAt):'')),summary);
        if(open)controls.append(btn(tr('原作业详情','Source job'),'restart-parent',()=>open.job(r.parentJob),'plain'),
            btn(tr('打开续算目录','Open restart folder'),'restart-folder',()=>open.folder(r.path),'plain'));
        if(r.status==='submitted'){
            if(open)controls.append(btn(tr('新作业详情','New job'),'restart-child',()=>open.job(r.job),'plain'));
            const watch=btn(tr('关注新作业','Watch new job'),'restart-watch',()=>run(async()=>{
                await watchRestart(api,r,signal);watch.disabled=true;
                setNote(status,tr('已关注作业 ','Watching job ')+r.job);
            }));
            controls.append(watch);
        }else if(r.status==='uncertain'){
            let review;
            const id=input('text','restart-candidate',{maxLength:18,inputMode:'numeric'});
            const link=btn(tr('确认关联','Confirm link'),'restart-link',()=>run(async()=>{
                const checked=review;clear();
                const linked=await linkRestart(api,r,id.value.trim(),checked,signal);
                render(linked);setNote(status,tr('已找回回执，未重新提交。','Receipt recovered. No job submitted.'));
            }));
            function clear(){review=undefined;link.disabled=true;setNote(status,'');}
            id.oninput=clear;clear();
            const verify=btn(tr('核对归属','Check ownership'),'restart-verify',()=>run(async()=>{
                clear();
                const result=await reviewRestart(api,r,id.value.trim(),signal);
                if(result.job!==id.value.trim())return;
                review=result;link.disabled=false;
                setNote(status,tr('当前账号记录相符：','Matching account record: ')+'#'+result.job+' · '+result.path+' · '+stamp(result.submittedAt));
            }),'plain');
            card.append(el('p','rs-sub',tr('只核对当前账号、目录和提交时间（允许相差 2 分钟）。不会重新提交。','Checks account, folder and submission time (within 2 minutes). Never resubmits.')));
            controls.append(field(tr('候选作业号','Candidate job ID'),id),verify,link);
        }
        card.append(controls,status);
    }
    render(record);return card;
}
export function showRestartRecords(doc,api,open){
    const {tr,el,dialog}=researchUI(doc);
    const saved=restartRecords(api.storage,api.server);
    const {panel,main,signal}=dialog('rs-restart-records',tr('续算记录','Restart records'),api.title+' · Slurm');
    main.append(el('p','rs-sub',tr('仅显示本机在这台服务器的安全续算记录，不自动提交。','Safe restarts recorded on this device for this server only. No automatic submissions.')));
    if(!saved.length)main.append(el('p','rs-count',tr('还没有续算记录。','No saved restarts.')));
    const go={job:id=>{panel.close();open.job(id);},folder:path=>{panel.close();open.folder(path);}};
    for(const r of saved)main.append(restartCard(doc,api,r,signal,go));
    panel.showModal();
}
