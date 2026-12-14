import {calculationSource,outputCandidates,validBasename} from './calculation-source.mjs';
import {matchThermo} from './evolution-thermo.mjs';

export function logControls(kit,api,onLink){
    const {el,help,act,tag,tr,box,row,tip,num,form,choice,input,options,ui}=kit;
    const group=el('details','ne-fold');
    group.append(el('summary','','关联温度、压力与能量'));
    if(!api){group.hidden=true;return {group,reset(){},dispose(){},set(){}};}
    help.add(group.firstElementChild,'支持本地和远程同目录日志。文件名不固定时可直接填写。');
    const reader=calculationSource(api);
    const name=tag('log-file',input('text',{placeholder:'OUTCAR / md.ener / log.lammps',maxLength:256}));
    name.setAttribute('translate','no');
    const candidates=choice('log-files',[]);
    candidates.setAttribute('translate','no');candidates.hidden=true;
    const engine=choice('log-engine',[['','自动识别'],['VASP','VASP · OUTCAR'],['CP2K','CP2K'],['ener','CP2K · .ener'],['LAMMPS','LAMMPS']]);
    const detect=act('log-list','列出同目录日志',()=>run(list));
    const load=act('log-load','读取日志',()=>run(read));
    const cancel=act('log-stop','取消读取',()=>request?.abort());
    const progress=tag('log-progress',el('progress'));progress.max=1;
    const record=choice('log-run',[]);
    const align=choice('log-align',[['step','相同步号'],['manual','手动校准步号']]);
    const first=num('log-first',0,{min:-Number.MAX_SAFE_INTEGER});
    const stride=num('log-stride',1);
    const calibration=row(form('首个采样帧的步号',first),form('每帧模拟步数',stride));
    const apply=act('log-apply','核对并关联',attach,'swb-primary');
    const release=act('log-clear','取消关联',reset);
    const check=tag('log-confirm',input('checkbox'));
    const table=box('ne-section',form('选择运行段',record),
        form('步号匹配方式',align,'校准时按原始帧数计算间隔。仅关联确切步号，缺失处留空。XDATCAR 的序号、PDB 的 MODEL 编号不一定是模拟步。'),calibration,
        form('已核对算例、运行段和输出步频',check),row(apply,release));
    const info=tag('log-info',tip(''));
    info.setAttribute('role','status');
    const mini=tag('log-summary',tip(''));
    mini.dataset.rdtVerbatim='';
    function language(){
        if(candidates.options[0])candidates.options[0].text=tr('选择日志…','Choose a log…');
        if(record.options[0])record.options[0].text=tr('选择运行段…','Select a run…');
        if(linked)mini.textContent=tr('已匹配 ','Matched ')+linked.matches+' / '+scan.rows.length+' · '+linked.name+' · '+tr('段 ','run ')+linked.segment;
    }
    const editor=box('ne-section',row(detect,load),candidates,form('同目录文件名',name),form('输出类型',engine));
    group.append(editor,row(progress,cancel),info,table);
    let request,scan,runs,linked;
    const note=(s='',err=false)=>{info.textContent=s;info.hidden=!s;info.classList.toggle('ne-error',err);};
    function detach(){
        if(linked){linked=undefined;onLink(null);}
        mini.textContent='';mini.hidden=release.hidden=true;
    }
    function changed(){
        detach();runs=null;check.checked=false;table.hidden=true;note();
    }
    function reset(){
        request?.abort();reader.stop();request=null;changed();busy(false);
    }
    function busy(value){
        editor.inert=table.inert=value;
        progress.hidden=cancel.hidden=!value;
    }
    async function run(fn){
        if(request)return;
        const job=request=new AbortController();
        busy(true);progress.removeAttribute('value');note();
        try{await fn(job.signal);}
        catch(e){
            if(request===job)note(job.signal.aborted?tr('读取已取消。','Read cancelled.'):ui.text(e.message),!job.signal.aborted);
        }finally{
            if(request===job){request=null;busy(false);}
        }
    }
    async function list(signal){
        const {entries=[],truncated}=await reader.list(api.folder,signal);
        signal.throwIfAborted();
        const names=[...new Set([...outputCandidates(entries).map(e=>e.name),
            ...entries.filter(e=>!e.dir && !e.link && /\.ener$/i.test(e.name)).map(e=>e.name)])].filter(validBasename);
        options(candidates,[['',tr('选择日志…','Choose a log…')],...names.slice(0,500).map(n=>[n,n])],'');
        candidates.hidden=!names.length;
        note(!names.length?tr('未识别常见文件名，可手动填写。','No common log names found. Enter one manually.'):
            (truncated || names.length>500)?tr('列表不完整，可直接输入文件名。','List truncated. Enter any file name directly.'):'');
    }
    async function read(signal){
        changed();
        const file=name.value;
        if(!validBasename(file))throw Error(tr('请填写同目录下的文件名。','Enter a file name in this folder.'));
        const ener=engine.value==='ener'||!engine.value && /\.ener$/i.test(file);
        const data=await reader.read({folder:api.folder,name:file,engine:ener?'CP2K':engine.value},signal,{
            trace:{network:true,format:ener?'ener':undefined},
            progress:({loaded,total})=>{if(!signal.aborted && total>0)progress.value=loaded/total;}
        });
        signal.throwIfAborted();
        runs=data.filter(r=>r.columns?.length && r.steps?.some(Number.isSafeInteger));
        if(!runs.length)throw Error(tr('未找到有步号的热力学记录，请核对输出类型和文件内容。','No numbered thermodynamic records. Check the file and output type.'));
        options(record,[['',tr('选择运行段…','Select a run…')],...runs.map((r,k)=>[k,r.engine+' · '+r.segment+
            ' · '+(r.mode||'')+' · '+r.steps[0]+' → '+r.steps.at(-1)+' ('+r.count+')'])],runs.length===1?'0':'');
        table.hidden=false;switchRun();
    }
    function switchRun(){
        detach();check.checked=false;
        calibration.hidden=align.value!=='manual';
        const r=record.value===''?null:runs?.[+record.value];
        note(r?r.columns.map(c=>c.label+' ('+c.unit+')').join(' · '):'');
    }
    function attach(){
        try{
            if(record.value==='' || !check.checked)throw Error(tr('请选择并确认运行段。','Choose and confirm the run first.'));
            const manual=align.value==='manual'?{first:first.valueAsNumber,stride:stride.valueAsNumber}:undefined;
            const next=matchThermo(scan.rows,runs[+record.value],manual);
            onLink(next);linked=next;
            language();
            mini.hidden=release.hidden=false;
            note(next.matches<scan.rows.length?tr('部分步号没有对应记录，图中保留空缺。','Missing steps remain blank.'):'');
            group.open=false;
        }catch(e){note(ui.text(e.message),true);}
    }
    candidates.onchange=()=>{if(candidates.value){name.value=candidates.value;changed();}};
    engine.onchange=name.oninput=changed;
    record.onchange=align.onchange=first.oninput=stride.oninput=switchRun;
    check.onchange=()=>{if(!check.checked)detach();};
    calibration.hidden=true;
    reset();
    return {group,mini,reset,language,dispose:reset,set(value){reset();scan=value;align.value='step';group.open=false;}};
}
