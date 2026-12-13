import {campaignUI} from './campaign-ui.mjs';
import {buildCampaign,manifestName,needsPoscarConversion} from './campaign.mjs';
import {publishCampaign} from './campaign-io.mjs';
import {setNote} from './research-ui.mjs';
import {recordCase} from './case-ledger.mjs';

export function showCampaign(doc,api,source){
    const ui=campaignUI(doc,'rs-plan',doc.documentElement.lang.startsWith('en')?'Plan a batch':'批量计算计划',api.title+' · '+api.folder);
    const {win,tr,el,btn,ref,row,text,field,select,input,panel,main,actions,feedback,note,busy,update,withBusy,costs,table}=ui;
    const variantLabels={single:tr('当前结构','Current structure'),builder:tr('CP2K 表单','CP2K form'),
        doping:tr('掺杂方案','Doping variants'),slab:tr('终止层','Terminations')};
    const custom=source.kind==='builder';
    const options=source.options;
    const layout=el('div','batch-layout'),form=el('form','rs-card batch-form'),result=el('section','rs-card batch-preview');
    const variants=el('div','rs-count',variantLabels[source.kind]+' × '+source.count);
    const choices=input('text','batch-variants',{maxLength:900,placeholder:tr('全部，例如 1, 3-5','All, e.g. 1, 3-5')});
    const variantChoice=field(tr('候选序号（从 1 开始）','Variant numbers (1-based)'),choices);
    variantChoice.hidden=source.count===1;
    const name=input('text','batch-name',{value:source.kind==='single'?'cutoff':custom?'grid':source.kind,required:true,maxLength:20});
    const engine=select('batch-engine',custom?[['CP2K','CP2K']]:[['VASP','VASP'],['CP2K','CP2K']],custom || source.settings || !source.hasCell && source.kind==='single'?'CP2K':'VASP');
    const axis=select('batch-axis',[['CUTOFF','CUTOFF'],['REL_CUTOFF','REL_CUTOFF']],source.axis || 'CUTOFF');
    const number=(key,value,min,max,step=1)=>input('number','batch-'+key,{value,min,max,step,required:true});
    const opposite=number('other',options?.relativeCutoff??50,1,10000,'any');
    const second=field('REL_CUTOFF (Ry)',opposite);
    const charge=number('charge',0,-99999,99999),mult=number('mult',1,1,99999);
    const spin=row(field(tr('总电荷','Charge'),charge),field(tr('自旋多重度','Multiplicity'),mult));
    spin.hidden=custom;
    const values=input('text','batch-values',{required:true,maxLength:900});
    const valueField=field('ENCUT (eV)',values);
    const convert=input('checkbox','batch-periodic');
    const check=field(tr('仅将导出副本的原点移至零，启用三维周期。已核对真空层。','Shift exported copies to zero origin and enable 3D periodicity. I verified the vacuum.'),convert);
    const conversion=source.kind==='slab' || needsPoscarConversion(source.base);
    check.classList.add('batch-convert');
    const cp2k=el('div','batch-group'),vasp=el('details','batch-group');
    const info=message=>el('p','rs-sub',message);
    const area=(key,value,rows)=>Object.assign(ref(el('textarea'),'batch-'+key),{value,rows,spellcheck:false});
    const incar=area('incar','PREC = Accurate\nEDIFF = 1E-6\nNSW = 0\nIBRION = -1\nISMEAR = 0\nSIGMA = 0.05\n',6);
    const kpoints=area('kpoints','Gamma-only example\n0\nGamma\n1 1 1\n0 0 0\n',5);
    vasp.append(el('summary','',tr('检查 INCAR 与 KPOINTS 模板','Review INCAR and KPOINTS templates')),
        info(tr('默认模板是 Γ 单点示例。请按体系调整 k 点、磁性和展宽。脚本运行前还需自行提供匹配的 POTCAR。',
            'The Γ-only template is an example. Review sampling, spin and smearing. Supply the matching POTCAR before running.')),
        field('INCAR',incar),field('KPOINTS',kpoints));
    cp2k.append(row(field(tr('扫描参数','Scan'),axis),second),spin,info(custom?
        tr('沿用当前表单，项目名改为批次名。仅修改所选参数，其他扫描框及附加文件不随批次导出。',
            'Uses the current form with the batch name as project. Only this scan axis changes. Other scan fields and attachments are excluded.'):
        tr('使用 CP2K 输入生成器的起始设置。自定义泛函、基组或周期性时，请从「生成 CP2K 输入」进入。',
            'Starts from CP2K generator defaults. For custom functional, basis or periodicity, start in Generate CP2K input.')));
    const scanHelp=info(tr('逗号分隔。填一个值只比较结构。示例值仅供起步，应按体系改动。每批最多 128 个任务。',
        'Separate values with commas. Enter one value for structures only. Review these examples for your system. Up to 128 tasks.'));
    const scheduler=select('batch-scheduler',[['slurm','Slurm'],['pbs','PBS']]);
    const queue=input('text','batch-queue',{maxLength:63,placeholder:tr('默认','Default')});
    const nodes=number('nodes',1,1,4096),ranks=number('ranks',1,1,4096),threads=number('threads',1,1,1024),minutes=number('minutes',60,1,527040);
    const script=el('details','batch-group'),command=area('command','',4);command.maxLength=4096;
    script.append(el('summary','',tr('生成作业脚本（可选）','Create a job script (optional)')),
        info(tr('留空仅生成输入。填写实际环境的启动命令，可多行。请勿包含口令、密钥或调度器指令。',
            'Leave blank for inputs only. Enter your own launch command, one or more lines. Omit secrets and scheduler directives.')),
        field('run.sh · Bash',command));
    form.append(row(el('h3','',tr('结构与扫描','Structures and scan')),variants),row(field(tr('目录名','Folder name'),name),
        field(tr('程序','Engine'),engine)),variantChoice,cp2k,valueField,scanHelp,check,vasp,
        el('h3','',tr('每个任务的资源','Resources per task')),
        row(field(tr('调度器','Scheduler'),scheduler),field(tr('分区 / 队列','Partition / queue'),queue)),
        row(field(tr('节点','Nodes'),nodes),field(tr('每节点进程','Ranks / node'),ranks)),
        row(field(tr('每进程线程','Threads / rank'),threads),field(tr('时长上限 (min)','Time limit (min)'),minutes)),script);
    form.onsubmit=e=>{e.preventDefault();preview();};
    const go=btn(tr('预览任务','Preview tasks'),'batch-build',preview,'primary');
    const zip=btn(tr('保存 ZIP','Save ZIP'),'batch-zip',save);
    const publish=btn(tr('写入新目录…','Write new folder…'),'batch-write',write);
    publish.hidden=api.local;
    actions.prepend(go,zip,publish);
    layout.append(form,result);main.append(feedback,layout);
    const defaults={ENCUT:'400, 450, 500',CUTOFF:'350, 400, 450',REL_CUTOFF:'40, 50, 60'};
    const otherValues={CUTOFF:options?.cutoff??350,REL_CUTOFF:options?.relativeCutoff??50};
    if(source.values?.trim())defaults[axis.value]=source.values;
    let plan,lastAxis;
    const selectedAxis=()=>engine.value==='VASP'?'ENCUT':axis.value;
    const other=key=>key==='CUTOFF'?'REL_CUTOFF':'CUTOFF';
    function changeAxis(){
        if(lastAxis){
            defaults[lastAxis]=values.value;
            if(lastAxis!=='ENCUT')otherValues[other(lastAxis)]=opposite.value;
        }
        lastAxis=selectedAxis();
        const isVasp=lastAxis==='ENCUT';
        cp2k.hidden=isVasp;vasp.hidden=!isVasp;check.hidden=!isVasp || !conversion;
        for(const input of cp2k.querySelectorAll('input'))input.disabled=isVasp || custom && spin.contains(input);
        opposite.value=otherValues[other(lastAxis)];
        second.firstChild.textContent=other(lastAxis)+' (Ry)';
        valueField.firstChild.textContent=lastAxis+(isVasp?' (eV)':' (Ry)');
        values.value=defaults[lastAxis];
        command.placeholder=isVasp?'srun vasp_std > vasp.stdout':'srun cp2k.psmp -i calc.inp -o cp2k.out';
    }
    function lock(locked){
        form.inert=go.disabled=locked;
        zip.disabled=publish.disabled=locked || !plan;
    }
    function invalidate(){
        plan=undefined;lock(false);setNote(note,'');
        const ready=el('div','batch-empty');
        ready.append(el('h3','',tr('先预览，再选择保存位置','Preview before saving')),
            info(tr('核对每个候选的位点或切面、截断能和资源上限。预览只在本机完成，不会提交作业。',
                'Inspect each site or cut, cutoff and resource limit. Preview runs locally and submits no jobs.')),
            info(tr('完成计算后，从批次目录打开「批量结果」对比同一结构的静态能量。',
                'After the runs finish, open Batch results in the batch folder to compare static energies for each structure.')));
        result.replaceChildren(ready);
    }
    form.addEventListener('input',invalidate);
    engine.onchange=axis.onchange=changeAxis;
    function settings(){
        const axis=selectedAxis();
        return {axis,engine:engine.value,name:name.value.trim(),values:values.value,variants:choices.value,periodic:convert.checked,
            ...(custom?{}:{charge:charge.valueAsNumber,multiplicity:mult.valueAsNumber}),
            [axis==='CUTOFF'?'relative':'cutoff']:opposite.valueAsNumber,incar:incar.value,kpoints:kpoints.value,
            resources:{nodes:nodes.valueAsNumber,ranks:ranks.valueAsNumber,threads:threads.valueAsNumber,minutes:minutes.valueAsNumber,
                scheduler:scheduler.value,queue:queue.value.trim()},command:command.value.replace(/\r\n?/g,'\n')};
    }
    function preview(){
        if(busy() || !form.reportValidity())return;
        invalidate();
        return withBusy(tr('正在生成输入…','Preparing inputs…'),async signal=>{
            let draft;
            try{draft=await buildCampaign(source,settings(),{signal,progress:update});}
            catch(e){if(e.campaign==='periodic'){check.hidden=false;check.scrollIntoView({block:'nearest'});}throw e;}
            signal.throwIfAborted();draw(draft);plan=draft;
            setNote(note,tr('预览就绪，尚未写入。','Preview ready. No files written.')+' · '+api.formatSize(plan.bytes));
            if(win.matchMedia('(max-width:780px)').matches)result.scrollIntoView({block:'start'});
        },lock);
    }
    function draw({manifest:m,warnings,files}){
        const tasks=table([tr('任务','Task'),m.axis+' / '+m.unit,tr('候选差异','Variant'),tr('组成','Composition'),
            tr('原子','Atoms'),tr('有约束','Constrained')],'batch-tasks');
        const metrics=row(...costs(m.resources,m.tasks.length).map(t=>el('span','rs-count',t)));
        const warn=el('details','batch-group batch-warnings');
        const checks=m.engine==='VASP'?[tr('按每行元素顺序准备 POTCAR。POSCAR 已按元素重排，请同步核对逐原子参数。',
            'Supply POTCAR in each row’s species order. POSCAR groups elements. Check any per-atom settings.')]:
            [tr('核对外部基组和赝势文件。确保命令将主输出写入 cp2k.out。','Check external basis and potential files. Direct the main output to cp2k.out.')];
        if(m.engine==='CP2K' && files.some(f=>f.name.endsWith('/calc.inp') && /PRINT_LEVEL\s+(SILENT|LOW)\b/i.test(f.text)))
            checks.push(tr('当前打印级别可能不报告网格截断能。需要自动判定时，请在生成器中将 PRINT_LEVEL 设为 MEDIUM 或更高。',
                'This print level may omit grid cutoffs. For automatic checks, set PRINT_LEVEL to MEDIUM or higher in the builder.'));
        if(!m.tasks[0].files.some(f=>f.name==='run.sh'))checks.push(tr('未填写启动命令，本批没有 run.sh。','No launch command. This batch has no run.sh.'));
        checks.push(...warnings.map(text));
        warn.append(el('summary','',tr('运行前核对','Checks before running')+' · '+checks.length),...checks.map(info));warn.open=true;
        const file=select('batch-file',[]),source=ref(el('pre','batch-code'),'batch-code');source.tabIndex=0;
        const selected=el('strong');let active;
        const display=()=>{
            const item=files.find(f=>f.name===file.value);
            source.textContent=item.text.slice(0,150000)+(item.text.length>150000?tr('\n仅预览前 15 万字符。','\nPreview limited to 150k characters.'):'');
            source.scrollTop=source.scrollLeft=0;
        };
        file.onchange=display;
        function choose(task,node){
            const last=file.value.split('/').at(-1);
            active?.removeAttribute('aria-selected');active=node;active.setAttribute('aria-selected','true');
            selected.textContent=task.id+' · '+m.axis+' '+task.value+' '+m.unit;
            file.replaceChildren(...task.files.map(f=>new win.Option(f.name,task.id+'/'+f.name)),new win.Option(manifestName,manifestName));
            if(task.files.some(f=>f.name===last))file.value=task.id+'/'+last;
            else if(m.engine==='VASP')file.value=task.id+'/INCAR';
            display();
        }
        for(const task of m.tasks){
            const item=btn(task.id,'batch-pick',()=>choose(task,node),'plain');
            const node=tasks.add(item,task.value,'#'+task.variant+' · '+task.label,task.formula,task.atoms,task.fixed);
            node.onclick=e=>{if(!item.contains(e.target))choose(task,node);};
        }
        choose(m.tasks[0],tasks.body.firstChild);
        result.replaceChildren(metrics,warn,tasks.wrap,row(selected,field(tr('查看文件','Inspect file'),file)),source);
    }
    function save(){
        if(!plan)return;
        return withBusy(tr('正在打包…','Packaging…'),async()=>{
            const m=plan.manifest;
            const reply=await api.archive(m.name+'.zip',plan.files);
            if(reply?.cancelled)return setNote(note,tr('已取消保存。','Save cancelled.'));
            recordCase(api.storage,api.server,api.folder,{type:'batch',artifact:m.name+'.zip',engine:m.engine,count:m.tasks.length});
            setNote(note,tr('已生成 ZIP。解压后保留清单与任务目录的相对位置。','ZIP created. Keep the manifest beside its task folders.'));
        },lock);
    }
    function write(){
        if(!plan || api.local || busy())return;
        const path=api.join(api.folder,plan.manifest.name);
        if(!win.confirm(tr('确认在服务器新建批次目录？不会覆盖已有目录，也不会提交作业。',
            'Create a new batch folder on the server? No existing directory will be overwritten. No jobs will be submitted.')+
            '\n\n'+api.title+' · '+path+'\n'+plan.manifest.tasks.length+tr(' 个任务',' tasks')+' · '+api.formatSize(plan.bytes)))return;
        return withBusy(tr('正在写入远程文件…','Writing files on server…'),async signal=>{
            const folder=await publishCampaign(api,plan,{signal,progress:update});
            setNote(note,tr('已写入 ','Created ')+folder);
            if(!signal.aborted){panel.close();api.campaign(folder);}
        },lock);
    }
    changeAxis();invalidate();panel.showModal();name.focus();
    return panel;
}
