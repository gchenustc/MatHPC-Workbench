import {chainDat,restartChain,chainLimit} from './restart-chain.mjs';
import {researchUI,setNote,resultLabels,resultStatus} from './research-ui.mjs';

export function chainHelp(tr){
    return tr('请选择 2–'+chainLimit.segments+' 个运行段（合计不超过 20 万条记录），需要时启用「所有运行段」。',
        'Choose 2–'+chainLimit.segments+' runs with up to 200,000 records. Enable All runs if needed.');
}

export function showRestartChain(doc,rows,key,save){
    const {el,tr,btn,dialog,row,input,field,ref}=researchUI(doc);
    const labels=resultLabels(tr);
    const {panel,main,signal}=dialog('rs-restart-chain',tr('日志重启链','Log restart chain'),
        labels[key]+' · '+tr('只读预览，不提交作业，也不修改源文件','Read only. No job submission or source edits.'));
    const messages={
        basis:tr('程序、物理量、单位、归一或已知设置不一致或缺失','Incompatible engine, quantity, units, basis or known settings'),
        atoms:tr('段内原子数变化或所报计数无效','Atom count changed within the run or reported counts are invalid'),
        missing:tr('缺少明确步号或数值','Missing explicit step or value'),
        reset:tr('步号重置、倒退或超出范围','Step reset, reversal or unsafe span'),
        replay:tr('回退或整段重复，不再累计','Reversal or repeated run; not counted'),
        conflict:tr('步号重置或重叠数据冲突','Step reset or conflicting overlap'),
        time:tr('时间缺失、重置或重叠时刻不一致','Missing, reset or conflicting reported time'),
        record:tr('异常、不完整或未配对记录','Failed, incomplete or unpaired record')
    };
    const files=[...rows];
    const box=el('div','rs-table-box'),table=ref(el('table','rs-table'),'chain-runs');
    const head=table.createTHead().insertRow(),body=table.createTBody();
    for(const title of [tr('顺序','Order'),tr('来源与段号','Source and run'),tr('步号范围','Steps'),
        tr('段状态','Run status'),tr('衔接检查','Boundary checks'),tr('调整顺序','Reorder')])head.append(el('th','',title));
    box.append(table);
    const summary=ref(el('p','rs-note'),'chain-summary'),note=el('p','rs-note');
    summary.setAttribute('role','status');note.setAttribute('role','status');
    const confirm=input('checkbox','chain-confirm'),download=btn(tr('拼接并另存 DAT','Stitch and save DAT'),'chain-save',write,'primary');
    const controls=row(field(tr('已核实续算来源、顺序、重叠及间隔，仅拼接所选物理量。','I verified lineage, order, overlaps and spacing. Join only this quantity.'),confirm),download);
    const help=el('p','rs-sub',tr('按列表顺序，仅去除步号及所选数值完全相同的连续尾部重叠。段内推断间隔；异常处标记断点，不补帧、不平移。缺口也可能是采样变化。段末标记不证明收敛或整个作业完成。',
        'List order. Skip only contiguous suffix overlaps with identical steps and selected values. Stride inferred within runs; breaks may reflect sampling changes. No interpolation or offsets. End markers prove neither convergence nor job completion.'));
    let plan,saving=false;
    function enable(){
        download.disabled=!!(saving || plan.blocked || !confirm.checked);
        confirm.disabled=!!(plan.blocked || saving);box.inert=saving;
    }
    function draw(){
        body.replaceChildren();setNote(note,'');confirm.checked=false;
        plan=restartChain(files,key);
        for(const s of plan.segments){
            const r=s.source,line=body.insertRow();
            const cell=value=>{const td=line.insertCell();td.className='rs-state';td.textContent=value;return td;};
            cell(s.index+1);cell([r.label,r.name].filter(Boolean).join('/')+' #'+r.segment);
            cell((r.firstStep??'—')+' → '+(r.step??'—'));
            cell([labels[resultStatus(r)],r.scf&&'SCF: '+labels[r.scf],r.optimization&&labels[r.optimization]].filter(Boolean).join(' · '));
            const desc=s.issues.length?s.issues.map(k=>messages[k]).join(' · ')+(s.at!=null?' @ '+s.at:''):
                [s.overlap?tr('重叠 ','Overlap ')+s.overlap:'',tr('保留 ','Keep ')+s.kept,
                    s.gaps.length?tr('缺口或间隔变化 ','Gap or changed spacing ')+s.gaps.length+' · '+
                        s.gaps.slice(0,3).map(([a,b])=>a+' → '+b).join(', ')+(s.gaps.length>3?'…':''):''].filter(Boolean).join(' · ');
            const check=cell(desc);
            if(s.issues.length || s.gaps.length)check.dataset.state='limit';
            const swap=n=>{const i=s.index;[files[i],files[i+n]]=[files[i+n],files[i]];draw();};
            const up=btn(tr('上移','Up'),'chain-up',()=>swap(-1),'plain'),down=btn(tr('下移','Down'),'chain-down',()=>swap(1),'plain');
            up.disabled=!s.index;down.disabled=s.index===files.length-1;
            line.insertCell().append(row(up,down));
        }
        setNote(summary,plan.limit?chainHelp(tr):plan.blocked?
            tr('存在未解决冲突。请核实顺序或返回重新选择运行段。','Unresolved conflicts. Check order or go back and reselect runs.'):
            plan.metric.quantity+' ['+plan.metric.unit+'] · '+tr('预览记录数 ','Preview records ')+plan.points.length+' · '+
            tr('步间隔 ','Stride ')+(plan.stride??tr('未知','unknown')),plan.blocked);
        enable();
    }
    async function write(){
        if(saving || plan.blocked || !confirm.checked || signal.aborted)return;
        saving=true;enable();
        try{
            const result=await save('restart-chain.dat',chainDat(plan,confirm.checked));
            setNote(note,result?.cancelled?tr('已取消。','Canceled.'):tr('已导出所选量。','Selected channel exported.'));
        }catch(e){setNote(note,e.message,true);}
        finally{saving=false;enable();}
    }
    confirm.onchange=enable;
    main.append(help,box,summary,controls,note);
    draw();panel.showModal();return panel;
}
