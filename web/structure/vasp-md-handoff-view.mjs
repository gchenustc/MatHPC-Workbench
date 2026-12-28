import {setNote,prettyNumber} from './research-ui.mjs';
import {buildVaspMdHandoff} from './vasp-md-handoff.mjs';

function problem(tr,{issue,subject}){
    const messages={
        format:tr('无法读完整的 CONTCAR，请检查结构、速度及文件末尾。','Could not read CONTCAR. Check the structure, velocities and end of file.'),
        count:tr('原子数与计划不符。读到','Atom count differs from the plan. Found'),
        cell:tr('固定晶胞矢量已改变','Fixed cell vector changed'),
        species:tr('请核对元素、分组及顺序','Check elements, groups and order'),
        flags:tr('可动方向已改变，检查原子','Selective flags changed at site'),
        fixed:tr('固定方向发生了位移','Displacement along a fixed direction'),
        lattice:tr('含晶格速度，不能衔接固定晶胞计划。','Lattice velocities do not fit this fixed-cell plan.'),
        step:tr('文件步长与计划不符。读到的步长 (fs)','Time step differs from the plan. File step (fs)'),
        mdVelocityMissing:tr('缺少离子速度，请选择上段 MD 的最终 CONTCAR。','Missing ion velocities. Choose the final CONTCAR of the previous MD run.'),
        mdVelocityFixed:tr('固定方向存在速度','Velocity along a fixed direction'),
        zero:tr('离子速度全为零，请检查上段是否正常结束。','All velocities are zero. Check the previous run.'),
        plan:tr('计划已变更，请重新打开。','Plan changed. Reopen this window.')
    };
    return (messages[issue]||messages.format)+(subject!=null?' · '+subject:'');
}

export function showVaspMdHandoff({ui,owner,parentSignal,project,isCurrent,active,baseName,api}){
    const {tr,el,btn,ref,field,select,input,dialog,win}=ui;
    const {main,panel,actions,signal}=dialog('vg-md-handoff',tr('分段续算','Stage handoff'),'VASP · '+tr('固定晶胞','Fixed cell'));
    const {stages,dt}=project.md;
    const target=select('vg-next-stage',[
        ['2',tr('01 升降温 → 02 平衡','01 Ramp → 02 Equilibrate')],
        ['3',tr('02 平衡 → 03 采样','02 Equilibrate → 03 Sample')]
    ],active===stages[2].name?'3':'2');
    const heading=el('div','vg-next-heading'),details=el('strong');
    heading.append(field(tr('衔接阶段','Stage transition'),target),details);
    const source=input('file','vg-next-input',{hidden:true});
    const pick=btn(tr('选择上段 CONTCAR','Select prior CONTCAR'),'vg-next-pick',()=>source.click());
    const name=ref(el('span','rs-sub'),'vg-next-name');
    const readout=ref(el('p','rs-note'),'vg-next-status');
    readout.setAttribute('role','status');
    const result=ref(el('section','vg-next-result'),'vg-next-result');
    const metrics=el('div','vg-next-metrics'),note=el('p','rs-sub');
    const approve=input('checkbox','vg-next-confirm');
    const confirmed=field(tr('已核对上段正常结束、步长、同元素位点顺序与 POTCAR 一致。',
        'I verified normal completion, the time step, same-species site order and matching POTCAR.'),approve);
    const preview=el('details','vg-next-preview');
    const files=ref(el('select'),'vg-next-file'),content=ref(el('textarea','sc-preview'),'vg-next-text');
    files.setAttribute('aria-label',tr('预览下一段输入文件','Next stage file'));
    content.setAttribute('aria-label',tr('文件内容','File content'));
    content.readOnly=true;content.spellcheck=false;
    preview.append(el('summary','',tr('查看下一段输入文件','Inspect next stage inputs')),files,content);
    const save=btn(tr('另存下一段 ZIP','Save next ZIP'),'vg-next-save',send,'primary');
    const receipt=el('p','rs-note');
    receipt.setAttribute('role','status');ref(receipt,'vg-next-saved');
    const available=typeof api?.archive==='function';
    const tip=tr('仅本机读取选中的文件，最多 16 MiB。原项目保持不变。','Only the selected local file is read (up to 16 MiB). The project stays unchanged.');
    const choose=el('div','vg-next-source');choose.append(pick,source,name);
    result.append(metrics,note,preview,confirmed);
    main.append(heading,choose,readout,result,receipt);
    actions.prepend(save);
    let epoch=0,checked=null,saving=false;
    function eligible(){save.disabled=saving||!available||!checked||!approve.checked||!isCurrent();}
    function reset(){
        epoch++;checked=null;approve.checked=false;source.value='';name.textContent='';
        result.hidden=true;preview.open=false;content.value='';files.replaceChildren();
        metrics.replaceChildren();note.textContent='';setNote(receipt,'');setNote(readout,tip);
        const stage=stages[Number(target.value)-1];
        details.textContent=stage.mode.toUpperCase()+' · '+stage.steps+' × '+dt+' fs';
        eligible();
    }
    function renderFile(){content.value=checked?.files.find(f=>f.name===files.value)?.text??'';}
    function metric(label,value){
        const card=el('div');card.append(el('span','rs-sub',label),el('strong','',value));metrics.append(card);
    }
    function display(data){
        checked=data;
        metric(tr('原子','Atoms'),String(data.count));
        metric(tr('固定分量','Fixed components'),String(data.fixed));
        metric(tr('最大速率','Max speed'),prettyNumber(data.maxSpeed,5)+' Å/fs');
        const notes=[data.predictorDt==null?tr('请核对源步长为 ','Verify the source step is ')+dt+' fs.':
            tr('源步长已核对。','Source time step matches.')];
        if(data.source.startsWith('Direct'))notes.push(data.source+' → Å/fs.');
        if(data.rounded)notes.push(tr('固定轴有舍入残差，请复核。','Check rounding residuals along fixed axes.'));
        notes.push(tr('只传递结构、约束和速度。电子重新起算，控温器与预测校正状态重置。',
            'Only geometry, constraints and velocities carry over. Electronic, thermostat and predictor states reset.'));
        note.textContent=notes.join(' ');
        files.replaceChildren(...data.files.map(f=>new win.Option(f.name,f.name)));
        files.value='POSCAR';renderFile();
        setNote(readout,tr('晶胞、元素分组、约束和速度通过核对','Cell, species groups, constraints and velocities checked'));
        if(!available)setNote(receipt,tr('此入口无法保存 ZIP。','ZIP export unavailable here.'),true);
        result.hidden=false;eligible();
    }

    async function read(file){
        if(saving)return;
        reset();
        if(!file)return;
        const ticket=epoch,n=Number(target.value);
        name.textContent=file.name;
        if(/POTCAR/i.test(file.name)||!file.size||file.size>16*1024*1024){
            setNote(readout,tr('请选择非空的 CONTCAR，最多 16 MiB。','Select a nonempty CONTCAR up to 16 MiB.'),true);return;
        }
        setNote(readout,tr('正在核对…','Checking…'));
        try{
            const raw=await file.text();
            if(ticket!==epoch||!panel.open)return;
            if(!isCurrent())throw Object.assign(Error(),{issue:'plan'});
            display(buildVaspMdHandoff(project,raw,n));
        }catch(e){
            if(ticket===epoch&&panel.open)setNote(readout,problem(tr,e),true);
        }
    }
    async function send(){
        if(save.disabled||!checked||!approve.checked||saving)return;
        if(!isCurrent()){reset();setNote(readout,problem(tr,{issue:'plan'}),true);return;}
        const data=checked;
        saving=save.disabled=main.inert=true;
        try{
            const reply=await api.archive((baseName||'structure')+'-vasp-md-0'+data.target+'.zip',data.files,'vasp');
            if(!signal.aborted)setNote(receipt,reply?.cancelled?tr('已取消保存。','Save cancelled.'):
                tr('已保存。请在新的空目录补入原 POTCAR。','Saved. Supply the original POTCAR in a new empty directory.'));
        }catch{
            if(!signal.aborted)setNote(receipt,tr('保存失败，请检查目标位置后重试。','Save failed. Check the destination and retry.'),true);
        }finally{saving=main.inert=false;eligible();}
    }
    target.onchange=reset;
    source.onchange=()=>read(source.files[0]);
    files.onchange=renderFile;
    approve.onchange=eligible;
    const close=()=>{if(panel.open)panel.close();};
    parentSignal.addEventListener('abort',close,{once:true,signal});
    win.addEventListener('rdt-language-change',close,{signal});
    signal.addEventListener('abort',()=>{epoch++;checked=null;content.value='';},{once:true});
    // One Escape dismisses only the child, including on asynchronously opened generators.
    panel.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!e.isComposing&&!e.defaultPrevented){
            e.preventDefault();e.stopPropagation();if(!e.repeat)close();
        }
    },{signal});
    if(!owner.open||parentSignal.aborted){panel.remove();return;}
    reset();panel.showModal();target.focus();
}
