import {researchUI,setNote} from './research-ui.mjs';
import {STITCH_LIMITS,stitchReady} from './trajectory-stitch.mjs';

function describe(tr,{code,detail,segment,step}){
    const errors={
        files:tr('请选择 2–16 个文件。','Choose 2–16 files.'),
        size:tr('文件总大小不能超过 16 MiB。','Select at most 16 MiB in total.'),
        text:tr('请选择本地 UTF-8 纯文本 dump。','Select local UTF-8 plain text dumps.'),
        limits:tr('超出预览上限，请分批处理。','Preview limit exceeded. Use smaller batches.'),
        tolerance:tr('容差须为非负有限数。','Enter a finite nonnegative tolerance.'),
        stride:tr('预期步间隔须为正整数。','Enter a positive integer stride.'),
        count:tr('原子数无效或发生变化。','Invalid or changing atom count.'),
        ids:tr('需显式、唯一的正整数 id。','Explicit, unique positive atom IDs are required.'),
        identity:tr('原子 ID、类型、元素、质量或分子归属不同。','Atom ID, type, element, mass or molecule changed.'),
        columns:tr('原子列名称或顺序不同。','Atom column names or order changed.'),
        boundary:tr('盒类型或边界标志缺失或不同。','Box type or boundary flags missing or changed.'),
        box:tr('重叠步的晶胞或原点不同。','Cell or origin differs at the shared step.'),
        position:tr('重叠步的原子坐标差超出容差。','Overlapping positions differ beyond tolerance.'),
        properties:tr('重叠步的非坐标字段不完全一致。','Non-coordinate fields differ at the shared step.'),
        units:tr('单位不一致、重复或仅部分文件声明了单位。','Unit styles conflict, repeat or are only partially declared.'),
        time:tr('TIME 缺失、不一致或发生重置。','TIME is inconsistent, partially missing or reset.'),
        step:tr('段内步号未严格递增，或跨度超出安全范围。','Non-increasing segment steps or unsafe step span.'),
        order:tr('步号倒退或重叠不连续。请调整文件顺序或核实续算步号。','Reversed or discontinuous overlap. Check file order and restart steps.'),
        incomplete:tr('尾帧不完整，请等文件写完。','Incomplete final frame. Wait for writing to finish.'),
        worker:tr('无法启动本地预览，请重新打开窗口。','Local preview failed. Reopen the dialog.')
    };
    return [segment&&tr('第 '+segment+' 段','Segment '+segment),step!=null&&tr('步 '+step,'Step '+step),
        errors[code]||tr('无法解析 LAMMPS 文本 dump。','Invalid LAMMPS text dump.'),detail].filter(Boolean).join(' · ');
}

export function showTrajectoryStitch(doc,{save}={}){
    const {win,el,tr,row,btn,input,field,dialog,ref}=researchUI(doc);
    const {panel,main,signal}=dialog('rs-stitch',tr('多段轨迹拼接预览','Trajectory stitching preview'),
        tr('LAMMPS 文本 dump · 只在本机处理，原文件不变','LAMMPS text dumps · Processed locally, originals unchanged'));
    panel.style.width='min(1060px,96vw)';
    const files=[],limit=STITCH_LIMITS;
    let worker,preview,saving=false;
    const pick=input('file','stitch-files',{multiple:true,hidden:true});
    const add=btn(tr('添加轨迹段','Add segments'),'stitch-add',()=>pick.click());
    const clear=btn(tr('清空列表','Clear list'),'stitch-clear',()=>{files.length=0;reset();},'plain');
    const tally=el('span','rs-count');
    const tolerance=input('number','stitch-tolerance',{value:'0.000001',min:0,step:'any',required:true});
    const stride=input('number','stitch-stride',{min:1,step:1,placeholder:tr('段内推断','Infer')});
    const run=btn(tr('检查并预览','Check & preview'),'stitch-preview',begin,'primary');
    const tableBox=el('div','rs-table-box'),table=el('table','rs-table'),head=el('thead'),headers=el('tr'),body=el('tbody');
    for(const s of ['#',tr('来源文件','Source'),tr('步号范围','Steps'),tr('总帧数','Input'),tr('保留','Kept'),tr('去重','Skipped'),tr('调整顺序','Order')])
        headers.append(el('th','',s));
    head.append(headers);table.append(head,body);tableBox.append(table);
    const result=ref(el('div','rs-note'),'stitch-result');
    result.setAttribute('role','status');
    const details=el('div','rs-note'),checks=el('div'),feedback=el('div','rs-note');
    feedback.setAttribute('role','status');
    const units=input('checkbox','stitch-units'),gaps=input('checkbox','stitch-gaps');
    const exportDump=btn(tr('另存拼接轨迹','Save new trajectory'),'stitch-export',()=>download(false),'primary');
    const exportReport=btn(tr('导出检查报告','Save JSON report'),'stitch-report',()=>download(true));
    const note=el('div','rd-reading-line');
    note.append(el('span','',tr('按列表顺序去重，保留原步号，不插帧。','Deduplicate in list order. Keep step numbers and skip interpolation.')),
        win.rdtReading.details(tr('重叠判定与限制','Overlap rules and limits'),tr('轨迹拼接','Trajectory stitching'),[
            {label:tr('重叠帧','Overlapping frames'),text:tr(
        '按列表顺序拼接，不平移步号、不插帧。仅去除与前段末尾连续重叠、ID 一致且笛卡尔距离和盒参数差不超过容差的帧；其他字段逐项核对。不同步的盒尺寸可以变化。',
        'List order only. No step offsets or interpolation. A continuous suffix overlap requires matching IDs, Cartesian distances and box differences within tolerance, and matching other fields. Box dimensions may vary across distinct steps.')},
            {label:tr('文件限制','File limits'),text:tr('2–16 段，共 ≤16 MiB、6,000 帧、25 万行原子记录，每帧 ≤10 万原子。需 id 和边界标志。只保存到本机。','2–16 files, ≤16 MiB, 6,000 frames and 250,000 atom rows total, ≤100,000 atoms/frame. Requires IDs and boundary flags. Local saves only.')}
        ]));
    const limits=el('p','rs-note',tr('2–16 段 · 合计 ≤16 MiB · 需 ID 和边界标志','2–16 files · ≤16 MiB total · IDs and boundary flags required'));
    main.append(row(pick,add,clear,tally),limits,tableBox,row(field(tr('绝对容差（原生长度单位）','Abs. tolerance (native length)'),tolerance),
        field(tr('预期步间隔','Expected stride'),stride),run),note,result,details,checks,row(exportDump,exportReport),feedback);

    const confirmations=()=>({units:units.checked,gaps:gaps.checked});
    function buttons(){
        exportReport.disabled=saving||!preview;
        exportDump.disabled=saving||!stitchReady(preview?.report,confirmations());
        run.disabled=!!worker||files.length<2;
        clear.disabled=!files.length;
    }
    function rows(){
        tally.textContent=files.length+' / '+limit.files+' · '+(files.reduce((sum,f)=>sum+f.size,0)/1048576).toFixed(2)+' MiB';
        body.replaceChildren();
        if(!files.length){
            const instruction=el('td','rs-note',tr('添加原始轨迹和续算轨迹，再按时间先后排列。','Add the original and restart dumps, then put them in chronological order.'));
            instruction.colSpan=7;const line=el('tr');line.append(instruction);body.append(line);
        }
        files.forEach((file,i)=>{
            const s=preview?.report.segments[i],line=el('tr');
            line.tabIndex=-1;
            for(const value of [i+1,file.name,s?.frames?s.first+' → '+s.last:'—',s?.frames,s?.kept,s?.duplicates]){
                const td=el('td','',value??'—');td.title=td.textContent;line.append(td);
            }
            const move=delta=>{[files[i],files[i+delta]]=[files[i+delta],files[i]];reset();};
            const up=btn(tr('上移','Up'),'stitch-up',()=>move(-1),'plain');
            const down=btn(tr('下移','Down'),'stitch-down',()=>move(1),'plain');
            const remove=btn(tr('移除','Remove'),'stitch-remove',()=>{files.splice(i,1);reset();},'plain');
            up.disabled=i===0;down.disabled=i===files.length-1;
            const actions=el('td');actions.append(row(up,down,remove));line.append(actions);body.append(line);
        });
    }
    function stop(){worker?.terminate();worker=null;}
    function reset(){
        stop();preview=null;units.checked=gaps.checked=false;
        details.replaceChildren();checks.replaceChildren();setNote(feedback,'');
        setNote(result,files.length?tr('待检查。请确认顺序后预览。','Review the order, then check the files.'):'');
        rows();buttons();
    }
    pick.onchange=()=>{
        const chosen=Array.from(pick.files);pick.value='';
        if(!chosen.length)return;
        if(chosen.length+files.length>limit.files)return setNote(feedback,describe(tr,{code:'files'}),true);
        if([...files,...chosen].reduce((n,f)=>n+f.size,0)>limit.bytes)return setNote(feedback,describe(tr,{code:'size'}),true);
        files.push(...chosen);reset();
    };
    tolerance.oninput=stride.oninput=reset;
    units.onchange=gaps.onchange=buttons;
    signal.addEventListener('abort',stop,{once:true});

    function begin(){
        reset();
        for(const [control,code] of [[tolerance,'tolerance'],[stride,'stride']]){
            if(!control.checkValidity())return setNote(result,describe(tr,{code}),true);
        }
        setNote(result,tr('正在本机核对各帧…','Checking frames locally…'));
        const options={tolerance:tolerance.valueAsNumber,stride:stride.value?stride.valueAsNumber:null};
        function failed(code='worker',segment){
            stop();setNote(result,describe(tr,{code,segment}),true);buttons();
        }
        try{
            const active=new win.Worker(new URL('./trajectory-stitch-worker.mjs',import.meta.url),{type:'module'});
            worker=active;buttons();
            active.onerror=active.onmessageerror=()=>{if(active===worker)failed();};
            active.onmessage=({data})=>{
                if(active!==worker)return;
                if(data.error)return failed(data.error,data.segment);
                stop();preview=data;rows();show(data.report);buttons();
            };
            active.postMessage({files,options});
        }catch{failed();}
    }

    function locate(segment){
        const target=body.rows[segment-1];
        if(!target)return;
        for(const line of body.rows){
            line.removeAttribute('aria-current');
            line.style.outline='';
        }
        target.setAttribute('aria-current','true');
        target.style.outline='2px solid var(--rdt-primary)';
        target.style.outlineOffset='-2px';
        target.focus({preventScroll:true});
        target.cells[1].scrollIntoView({block:'center',inline:'nearest'});
    }
    function showConflict(conflict){
        const {segment,comparison}=conflict;
        setNote(result,describe(tr,conflict),true);
        const jump=(n,key)=>btn(tr('定位第 '+n+' 段','Locate segment '+n),'stitch-locate-'+key,()=>locate(n),'plain');
        if(!comparison){
            if(segment&&body.rows[segment-1])details.append(jump(segment,'right'));
            return;
        }
        const {column,rule,difference,tolerance:limit}=comparison;
        const criteria={
            'cartesian-distance':tr('笛卡尔距离','Cartesian distance'),
            'unwrapped-distance':tr('解缠后笛卡尔距离','Unwrapped Cartesian distance'),
            component:tr('盒参数绝对差','Absolute box component difference'),
            exact:tr('该字段须完全一致','Exact match required'),
            'exact-token':tr('原始字段须逐字一致','Tokens must match verbatim')
        };
        const box=ref(el('section','rs-note'),'stitch-conflict');
        const measure=limit!==undefined ? criteria[rule]+' '+difference+' > '+tr('容差 ','tolerance ')+limit+
            tr('（原生长度单位）',' (native length units)') :
            (difference===undefined?'':tr('数值绝对差 ','Absolute numeric difference ')+difference+' · ')+criteria[rule];
        box.append(el('strong','',tr('首处冲突 · 列 ','First conflict · Column ')+column),
            ref(el('div','',measure),'stitch-rule'));
        for(const side of ['left','right']){
            const {name,segment,frame,step,atomId,line,value,tokens}=comparison[side];
            const meta=[name,tr('第 '+frame+' 帧','Frame '+frame),tr('步 ','Step ')+step,
                atomId&&tr('原子 ID ','Atom ID ')+atomId,line&&tr('第 '+line+' 行','Line '+line)].filter(Boolean);
            const display=value==null ? tr('缺失','Missing') : tokens ?
                tokens.map(t=>t.name+'='+t.value).join(' · ')+' · '+
                (rule==='unwrapped-distance' ? tr('解缠坐标','Unwrapped Cartesian') : tr('笛卡尔坐标','Cartesian'))+
                ' ('+value.join(', ')+')' : String(value);
            const entry=ref(el('div'),'stitch-source-'+side);
            entry.append(row(jump(segment,side),el('span','',meta.join(' · ')),el('strong','',display)));
            const excerpt=preview.excerpts?.[side];
            if(excerpt){
                const fold=el('details'),source=el('pre','',excerpt.join('\n'));
                source.style.whiteSpace='pre-wrap';
                fold.append(el('summary','',tr('只读查看原始列名与该原子行','Read-only column header and source row')),source);
                entry.append(fold);
            }
            box.append(entry);
        }
        box.append(el('div','',tr('核对续算来源与重叠帧。必要时在上表调整顺序或移除并重选文件，再检查。定位不更改文件和容差。',
            'Verify the restart and shared frames. If needed, reorder or replace files in the table and check again. Locating a segment changes neither files nor tolerance.')));
        details.append(box);
    }
    function show(r){
        if(r.conflict)return showConflict(r.conflict);
        const output=r.output,style=r.units??tr('未声明单位','undeclared units');
        const step=r.strideSource==='inferred'?tr('段内推断','inferred'):r.strideSource==='explicit'?tr('指定','specified'):tr('未知','unknown');
        setNote(result,[output.first+' → '+output.last,tr('保留 '+output.frames+' 帧','Kept '+output.frames+' frames'),
            tr('去重 '+r.duplicates.length,'Skipped '+r.duplicates.length),tr(r.atoms+' 个原子',r.atoms+' atoms'),style,
            tr('步间隔 ','Stride ')+(r.stride??'—')+' ('+step+')',tr('异常间隔 ','Irregular intervals ')+r.gaps.length].join(' · '));
        for(const gap of r.gaps.slice(0,6)){
            const info=gap.missing==null?tr('间隔变化','changed stride'):tr('疑似缺 '+gap.missing+' 帧',gap.missing+' possibly missing');
            details.append(el('div','rs-problem',gap.from+' → '+gap.to+' · Δ '+gap.delta+' · '+info));
        }
        if(r.gaps.length>6)details.append(el('div','',tr('完整列表请查看 JSON 报告。','See the JSON report for all intervals.')));
        if(r.requires.includes('units'))checks.append(field(tr('所有文件均未声明单位。我已核实使用相同单位制。','No units declared. I verified all files use the same unit style.'),units));
        if(r.requires.includes('gaps'))checks.append(field(tr('步间隔异常或未知。我接受原有间隔，不补帧。','Stride irregular or unknown. Keep original intervals without filling.'),gaps));
    }
    async function download(reportOnly){
        if(!preview||saving||(!reportOnly&&!stitchReady(preview.report,confirmations())))return;
        const chosen=preview;
        saving=true;buttons();setNote(feedback,'');
        try{
            // Never propose a source basename, even when stitching a previous export.
            const stem=reportOnly?'trajectory-stitch-report':'trajectory-stitched';
            const ext=reportOnly?'.json':'.lammpstrj';
            const inputs=new Set(files.map(f=>f.name.toLowerCase()));
            let name=stem+ext;
            for(let i=2;inputs.has(name);i++)name=stem+'-'+i+ext;
            const blob=reportOnly?new win.Blob([JSON.stringify({...chosen.report,confirmations:confirmations()},null,2)+'\n'],{type:'application/json'}):chosen.blob;
            let outcome;
            if(save)outcome=await save(name,blob);
            else{
                const link=el('a'),url=win.URL.createObjectURL(blob);
                link.href=url;link.download=name;
                try{doc.body.append(link);link.click();}
                finally{link.remove();win.setTimeout(()=>win.URL.revokeObjectURL(url),30000);}
            }
            if(preview===chosen)setNote(feedback,outcome?.cancelled?tr('已取消。','Cancelled.'):outcome?.path||tr('已请求本机下载：','Local download requested: ')+name);
        }catch(e){if(preview===chosen)setNote(feedback,e.message,true);}
        finally{saving=false;buttons();}
    }
    reset();panel.showModal();return panel;
}
