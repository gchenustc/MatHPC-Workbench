import {researchUI,setNote} from './research-ui.mjs';
import {readCases,reviewCases,arrayPackage,loadArrayMap} from './slurm-array.mjs';

// A read-only history query and a local export. No submit, cancel or file write
// on the selected server. Loading the saved index map is mandatory for retries.
export function showArray(doc,{history,archive,server}){
    const {el,ref,dialog,field,btn,row,input,select,tr,win}=researchUI(doc);
    const {panel,main,actions,signal}=dialog('rd-array','Slurm · '+tr('作业数组','Job arrays'),
        tr('每个子目录运行同名 Bash 脚本。只导出到本机。','One Bash script name across case folders. Local export only.'));
    const init=(key,value,type='text')=>input(type,'array-'+key,{value});
    const mode=select('array-mode',[['new',tr('新建数组','New array')],['retry',tr('只补失败项','Retry failures')]]);
    const list=ref(el('textarea'),'array-cases');
    list.placeholder='0 | run-01 | T=300\n1 | run-02 | T=500';
    list.rows=5;list.spellcheck=false;list.maxLength=3000000;
    const source=field(tr('编号 | 子目录 | 参数备注（可选）','Index | folder | parameter (optional)'),list,
        tr('每行一个，支持粘贴表格。子目录相对于提交位置。参数作为 WB_PARAMETER 环境变量传给脚本。','Paste rows from a table. Folders are relative to the submission directory. The script receives the parameter as WB_PARAMETER.'));
    const script=init('script','run.sh'),parallel=init('parallel',4,'number'),partition=init('partition',''),
        after=init('after',''),hours=init('hours',1,'number'),tasks=init('tasks',1,'number');
    for(const n of [parallel,hours,tasks]){n.min=1;n.step=1;}
    after.placeholder='123:456';
    const resources=el('details','rs-card'),more=el('summary');
    const basic=row(field(tr('脚本名','Bash file'),script),field(tr('最大并发','Parallel limit'),parallel));
    resources.append(more,row(field(tr('分区','Partition'),partition),field(tr('任务数 / 项','Tasks per item'),tasks),
        field(tr('时限 / 小时','Hours per item'),hours),field(tr('成功后启动','After success'),after,
            tr('用冒号分隔前置作业号。留空即无依赖。','Colon-separated job IDs for afterok. Leave empty for no dependency.'))));
    const importMap=input('file','array-import',{accept:'.json'}),job=init('parent','');
    job.inputMode='numeric';job.placeholder='351';
    const load=btn(tr('读取近 7 天记录','Read 7-day history'),'array-read',inspect);
    const retry=el('div','rs-card');
    retry.append(row(field(tr('原 array-map.json','Original array-map.json'),importMap),field(tr('原数组作业号','Array job ID'),job),load),
        el('p','rs-sub',server||tr('选择 Slurm 服务器后可核对历史。','Choose a Slurm server to inspect history.')));
    const status=ref(el('div','rs-note'),'array-status');status.setAttribute('role','status');
    const table=ref(el('div','rd-array-list'),'array-review'),preview=el('details','rs-card');
    const pre=ref(el('pre'),'array-preview');
    preview.append(el('summary','',tr('提交脚本与依赖','Batch script and dependencies')),pre);
    const note=el('details','rs-card');
    note.append(el('summary','',tr('如何使用','How to run')),el('p','',tr(
        '将 array.sbatch 放在各算例的共同父目录。先核对集群数组上限及资源，再从该目录提交。子目录中原脚本的 #SBATCH 不生效，子脚本需自行读取 WB_PARAMETER。保存 array-map.json，补跑时只选择已核实失败、取消或超时的编号。提交前请检查输出是否会被重写。',
        'Place array.sbatch in the parent of the case folders. Check site limits and resources before submitting there. Child #SBATCH directives are ignored. The Bash file must read WB_PARAMETER itself. Keep array-map.json for retries. Only verified failed, cancelled or timed-out items qualify. Check for output overwrites.')));
    const save=btn(tr('导出 ZIP','Export ZIP'),'array-export',write);
    actions.prepend(save);
    main.append(row(field(tr('模式','Mode'),mode)),retry,source,basic,resources,status,table,preview,note);
    const errors={
        duplicate:tr('编号或目录重复','Duplicate index or directory'),case:tr('请核对编号及相对目录','Check the index and relative folder'),
        number:tr('请检查并发、时限和任务数','Check parallel limit, hours and task count'),
        size:tr('请填写 1–4096 项，脚本不超过 512 KiB','Use 1–4096 rows and a script up to 512 KiB'),
        dependency:tr('前置作业号格式无效','Invalid prerequisite IDs'),script:tr('请输入简单脚本文件名','Use a simple script filename'),
        partition:tr('分区名无效','Invalid partition'),job:tr('请填写数字作业号','Enter a numeric job ID'),
        map:tr('请选择原数组的映射文件','Select the original array map')
    };
    let loaded=null,records=null,result=null,version=0,busy=false;
    const isRetry=()=>mode.value==='retry';
    function problem(e){
        setNote(status,(errors[e.array]||e.message)+(e.line?' · '+tr('第 ','row ')+e.line+tr(' 行',''):''),true);
    }
    function render(){
        result=null;save.disabled=true;pre.textContent='';preview.hidden=true;
        table.replaceChildren();table.hidden=true;
        retry.hidden=!isRetry();source.hidden=isRetry();script.readOnly=isRetry();
        more.textContent=tr('资源与依赖','Resources')+' · '+(tasks.value||'—')+' × '+(hours.value||'—')+' h'+(after.value?' · afterok '+after.value:'');
        load.disabled=busy||!loaded||!history||!/^[1-9]\d{0,15}$/.test(job.value);
        try{
            if(!isRetry()&&!list.value.trim()){setNote(status,tr('粘贴算例表后预览','Paste case rows to preview'));return;}
            if(isRetry()&&(!loaded||!records)){
                setNote(status,!loaded?errors.map:tr('核对服务器、作业号和原映射后读取记录。','Verify server, job ID and original mapping before reading history.'));return;
            }
            const cases=isRetry()?loaded.cases:readCases(list.value);
            let chosen;
            if(isRetry()){
                const allowed=new Set(loaded.submittedIndices);
                const reports=reviewCases(cases.filter(c=>allowed.has(c.index)),job.value,records);
                chosen=reports.filter(c=>c.retry);
                table.hidden=false;
                for(const c of reports){
                    const r=el('div');
                    r.append(el('b','',String(c.index)),el('span','',c.folder+' · '+c.parameter),el('span','',c.state),
                        el('b',c.retry?'rd-array-warn':'',c.retry?tr('补跑','Retry'):tr('跳过','Skip')));
                    table.append(r);
                }
                if(!chosen.length){setNote(status,tr('没有可确认的失败项。未识别、冲突和已完成的记录均跳过。','No confirmed failures. Unknown, conflicting or completed items are skipped.'));return;}
            }
            result=arrayPackage({cases,script:script.value.trim(),parallel:parallel.value,partition:partition.value.trim(),
                after:after.value.trim(),tasks:tasks.value,hours:hours.value},chosen);
            if(isRetry())result.map.retryOf=job.value;
            save.disabled=busy;preview.hidden=false;
            pre.textContent=result.script;
            setNote(status,tr('待导出 ','Export ')+result.map.submittedIndices.length+' / '+cases.length+' · --array='+result.spec+
                tr(' · 仅使用这里的资源设置，忽略子脚本的 #SBATCH',' · Only these resources apply. Child #SBATCH is ignored.'));
        }catch(e){problem(e);}
    }
    async function inspect(){
        if(load.disabled)return;
        const ticket=++version;busy=true;records=null;render();
        try{
            const answer=await history();
            if(ticket===version&&!signal.aborted){records=answer;render();}
        }catch(e){if(ticket===version)problem(e);}
        finally{if(ticket===version){busy=false;load.disabled=false;save.disabled=!result;}}
    }
    async function write(){
        if(!result||busy)return;
        const {map,script}=result;
        const label=isRetry()?'retry-'+job.value:'array';
        busy=true;save.disabled=load.disabled=true;
        try{
            const res=await archive('slurm-'+label+'.zip',[{name:'array.sbatch',text:script},
                {name:'array-map.json',text:JSON.stringify(map,null,2)+'\n'}],()=>panel.open);
            if(!res?.cancelled)setNote(status,tr('已导出，未提交到服务器。','Exported. Nothing submitted.'));
        }catch(e){problem(e);}
        finally{busy=false;save.disabled=!result;load.disabled=!history||!loaded||!job.value;}
    }
    mode.onchange=()=>{
        version++;loaded=records=null;busy=false;importMap.value='';job.value='';render();
    };
    importMap.onchange=async()=>{
        const file=importMap.files?.[0],ticket=++version;loaded=records=null;busy=false;render();
        if(!file)return;
        try{
            if(file.size>4000000)throw Object.assign(Error(),{array:'size'});
            const parsed=loadArrayMap(new win.TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
            if(ticket!==version||signal.aborted)return;
            loaded=parsed;script.value=parsed.script;parallel.value=parsed.parallel;
            partition.value=parsed.partition;tasks.value=parsed.tasks;hours.value=parsed.hours;after.value=parsed.after;
            render();
        }catch(e){if(ticket===version)problem(e);}
    };
    job.oninput=()=>{records=null;version++;busy=false;render();};
    for(const f of [list,script,parallel,partition,tasks,hours,after])f.oninput=render;
    render();panel.showModal();
    return panel;
}
