import {researchUI,setNote} from './research-ui.mjs';
import {auditLines,maxOutputBytes,requireAudit} from './output-audit.mjs';
import {auditFrame} from './output-audit-frame.mjs';
import {auditScf} from './output-audit-scf.mjs';
import {auditCharge,auditBsse,chargeOptions} from './output-audit-cp2k.mjs';
import {auditChunk,chunkRuns} from './output-audit-chunk.mjs';
import {auditStress,stressOptions} from './output-audit-stress.mjs';
import {outputResult,metricNames} from './output-audit-results.mjs';

const tasks={
    frame:['同帧力与应力','Same-frame forces and stress'],
    scf:['电子迭代','SCF iterations'],
    charge:['组电荷与自旋','Group charge and spin'],
    bsse:['双片段 BSSE','Two-fragment BSSE'],
    chunk:['分层热图','Layer heatmap'],
    stress:['原子应力与总压','Atomic stress and pressure']
};
const help={
    frame:[
        '选同一构型的两份输出。支持收敛的 CP2K ENERGY_FORCE、静态或弛豫 OUTCAR、ExtXYZ 和 LAMMPS dump。',
        'Choose two outputs for the same structure. Use converged CP2K ENERGY_FORCE, static or relaxation OUTCAR, ExtXYZ or LAMMPS dump.',
        '按文件顺序选帧，从 1 开始。晶胞按 a、b、c 对齐，只允许旋转与周期平移。同元素在 10⁻⁵ Å 内必须唯一对应。ExtXYZ 需 Lattice、pbc、length_units、force_units、stress、stress_units 和 stress_sign。仅在已核实 ASE 张应力和单位时勾选。dump 需 element、x y z、fx fy fz、virial 六列和同次 log。',
        'Count frames from 1 in file order. Align ordered cell vectors by rotation and periodic images. Require unique same-species matches within 10⁻⁵ Å. ExtXYZ needs Lattice, pbc, length_units, force_units, stress, stress_units and stress_sign. Only confirm ASE for verified tensile stress and units. A dump needs element, x y z, fx fy fz, six virial columns and a matching log.'
    ],
    scf:[
        '读 VASP OUTCAR、OSZICAR 或 CP2K 输出，按离子步查看电子迭代。',
        'Inspect electronic iterations by ionic step in VASP OUTCAR, OSZICAR or CP2K output.',
        '仅在文件未写 NELM 或 MAX_SCF 时补充上限。上限、明确失败与疑似振荡分别标记。振荡筛选要求同一残差指标连续 5 个正值交替升降、每次至少 20%、末值不低于首值 80%。',
        'The fallback limit applies only where NELM or MAX_SCF is missing. Limit, explicit failure and possible oscillation are separate. Screening uses five consecutive positive residuals of one kind, alternating swings of ≥20% and a last value ≥80% of the first.'
    ],
    charge:[
        '读 CP2K 输出中的 Mulliken 或 Hirshfeld 表。编号留空选全部原子。',
        'Read Mulliken or Hirshfeld populations from CP2K. Leave IDs blank for all atoms.',
        '同段内固定分区及首份完整表中的元素、种类与编号。仅对齐打印的记录，缺失或不完整时留空。自旋按 Nα − Nβ 求和，无自旋列时未知。',
        'Fix the run, partition, species, kind and IDs from the first complete table. Missing or incomplete records leave gaps. Sum signed Nα − Nβ only where the spin column exists.'
    ],
    bsse:[
        '选择一次 CP2K 双片段 BSSE 输出，保留全部五组构型及收敛记录。',
        'Choose one CP2K two-fragment BSSE output with all five configurations and convergence records.',
        '按 CONF 识别基组，按 SUB_CONF 识别真实片段。分别计算 AB − A − B 和 AB − A* − B*，其中 * 表示保留对方的幽灵基组。',
        'CONF identifies the basis and SUB_CONF the real fragments. Compare AB − A − B with AB − A* − B*. A star means the partner’s ghost basis is present.'
    ],
    chunk:[
        '读 LAMMPS 一维 fix ave/chunk 文件。按输入脚本选择单位与坐标。',
        'Read a 1D LAMMPS fix ave/chunk file. Set units and coordinates from the input script.',
        '需要 Chunk、Coord1、Ncount 和 temp、density/number、density/mass 中的至少一列。空层留空。按本步层中心绘制，不重采样。步号回退或表头重现时另起一段。',
        'Include Chunk, Coord1, Ncount and at least one of temp, density/number or density/mass. Empty layers stay blank. Plot each set of centers without resampling. A repeated header or step reset starts a new run.'
    ],
    stress:[
        '选择同次 LAMMPS 的 dump 和 log。核对全体系原子数、体积和压力来源。',
        'Pair a LAMMPS dump with its log. Check atom count, volume and pressure source.',
        '仅支持三维。dump 需 id 和 c_ID[1] 至 [6]。log 需单位、compute 命令、Step、Atoms 或 Loop time 原子数及压力列。默认 Press 含动能，virial 仅与对应的 compute pressure NULL virial 比较。',
        '3D only. Include id and c_ID[1] to [6] in the dump. The log needs units, compute commands, Step, Atoms or the Loop time atom count, and pressure. Default Press includes kinetic energy. Compare virial with the matching compute pressure NULL virial.'
    ]
};
const logTitle=s=>/^(?:log\.lammps|lammps\.log)(?:\b|$)/i.test(s);
const isLog=(s,name)=>!(/^\s*ITEM: /m.test(s))&&(/^\s*(?:LAMMPS \(|compute\s+\S+\s+\S+\s+stress\/atom\b)/im.test(s)||logTitle(name));
function initialTask(engine,name,text){
    if(/Number-of-chunks|Chunk-averaged data/i.test(text))return 'chunk';
    if(/BSSE\s*\||BSSE CALCULATION/i.test(text))return 'bsse';
    if(isLog(text,name)||/stress\/atom|ITEM: ATOMS\b.*c_\w+\[6\]/i.test(text))return 'stress';
    if(/^\s*(?:Mulliken|Hirshfeld)\s+(?:Population|Charges)/im.test(text)&&!/SCF run NOT converged/i.test(text))return 'charge';
    if(engine==='lammps')return /\.dat$/i.test(name)?'chunk':'stress';
    return engine||text?'scf':'frame';
}
function download(doc,name,dat){
    const url=URL.createObjectURL(new Blob([dat],{type:'text/plain;charset=utf-8'}));
    const a=doc.createElement('a');a.href=url;a.download=name;
    try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
}

export function openOutputAudit(doc,{engine,name='',text='',save,task,readActive}={}){
    const ui=researchUI(doc),{dialog,win,tr,el,row,field,input,select,ref,btn}=ui;
    const {panel,main,signal}=dialog('rs-output-audit','','');
    const state={main:{},other:{},log:{}};
    let key=Object.hasOwn(tasks,task)?task:initialTask(engine,name,text);
    let revision=0,manual=Boolean(task),notes,results,action,run,active,details,mode,parameters,sources,info;
    let params={},slots={},current=null;
    const valid=token=>!signal.aborted&&panel.open&&panel.isConnected&&token===revision;
    const sourceOf=(s,filename)=>isLog(s,filename)&&['frame','stress'].includes(key)?(key==='frame'?'log':'other'):'main';
    // Keep a named log separate from comparison B, even after switching tasks.
    const slotId=id=>key==='stress'&&id==='other'?'log':id;
    const source=id=>state[slotId(id)];
    if(text)state[slotId(sourceOf(text,name))]={text,name};

    function invalidate(){
        revision++;current=null;
        if(active)active.disabled=false;
        action.disabled=true;run.disabled=false;
        results.replaceChildren();setNote(notes,'');
        return revision;
    }
    function sourceLink(line,id='main'){
        if(!line||!source(id)?.text)return '—';
        const jump=btn((id==='log'?'log ':id==='other'?(key==='frame'?'B ':'log '):key==='frame'?'A ':'')+'L'+line,'oa-line',()=>{
            const title=tr('原始记录','Source record')+' · L'+line;
            const inner=dialog('oa-source-dialog',title,source(id).name||slots[id].label,panel);
            const lines=source(id).text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
            const pre=ref(el('pre','oa-raw'),'oa-raw');
            for(let i=Math.max(1,line-3);i<=Math.min(lines.length,line+3);i++){
                const raw=el(i===line?'mark':'span','',i+'  '+lines[i-1]+'\n');
                if(i===line)raw.dataset.line=i;
                pre.append(raw);
            }
            inner.main.append(pre);inner.panel.showModal();
            pre.querySelector('mark')?.scrollIntoView({block:'nearest'});
        },'plain oa-link');
        jump.title=tr('查看原行','View source')+' · '+slots[id].label;
        return jump;
    }
    function problem(error){
        action.disabled=true;current=null;results.replaceChildren();
        const message=ui.english?error.message:error.zh||error.message;
        setNote(notes,message||tr('无法读取输出。','Cannot read output.'),true);
        if(error.line&&slots[error.source])notes.append(' ',sourceLink(error.line,error.source));
    }
    async function load(id,filename,read){
        const token=invalidate();
        // Identify the pending slot before reading. Failed reads must never leave
        // an old result available through Check or Export DAT, including for logs
        // identified by content instead of filename on the preceding read.
        const previous=Object.keys(slots).find(k=>source(k).active);
        const pending=id??previous??sourceOf('',filename);
        if((id||previous||logTitle(filename))&&source(pending).text){
            // An edit, language change or task switch can cancel a pending read
            // before its catch handler. Invalidate the replaced data up front.
            state[slotId(pending)]={};
            updateInputs();
        }
        if(active)active.disabled=true;
        run.disabled=true;
        setNote(notes,tr('正在载入…','Loading…'));
        try{
            requireAudit(!/^POTCAR(?:[_.-]|$)/i.test(filename),'请选择计算输出。','Choose a calculation output.');
            const data=await read();
            if(!valid(token))return;
            auditLines(data);
            if(!id&&!manual)key=initialTask(engine,filename,data);
            const dest=id??sourceOf(data,filename);
            if(!id)for(const slot of Object.values(state))slot.active=false;
            state[slotId(dest)]={text:data,name:filename,active:!id};
            mode.value=key;
            updateInputs();
            setNote(notes,tr('已载入','Loaded')+' · '+slots[dest].label+' · '+filename);
        }catch(e){
            if(!valid(token))return;
            state[slotId(pending)]={};
            updateInputs();
            if(e?.name==='AbortError')setNote(notes,'');else problem(e);
        }finally{
            if(valid(token)){
                run.disabled=false;
                if(active)active.disabled=false;
            }
        }
    }

    function sourceCard(id,label){
        const card=ref(el('section','rs-card oa-file'),'oa-source-'+id),item=source(id);
        const area=ref(el('textarea','oa-text'),'oa-'+id);
        const file=input('file','oa-file-'+id,{hidden:true});
        const summary=el('summary','',tr('粘贴或查看','Paste or inspect'));
        const preview=el('details','oa-paste'),meta=el('span','oa-meta');
        const reset=btn(tr('清空','Clear'),'oa-clear-'+id,()=>{
            area.value='';file.value='';changed();refreshOptions();
        },'plain');
        function describe(){
            meta.textContent=item.name||(item.text?tr('已粘贴','Pasted'):tr('未选择','No selection'));
            meta.title=meta.textContent;reset.hidden=!item.text;
        }
        function changed(){
            invalidate();item.text=area.value;item.name='';item.active=false;describe();
            for(const node of Object.values(params)){
                if(node.type==='checkbox')node.checked=false;
                else if(node.tagName==='SELECT')node.selectedIndex=0;
                else node.value=node.defaultValue;
            }
        }
        area.spellcheck=false;area.wrap='off';area.rows=5;area.setAttribute('aria-label',label);
        area.value=item.text??'';
        preview.open=!!item.open;
        preview.ontoggle=()=>{item.open=preview.open;};
        area.oninput=changed;area.onchange=refreshOptions;
        file.onchange=()=>{
            const picked=file.files[0];file.value='';
            if(picked)load(id,picked.name,async()=>{
                requireAudit(picked.size<=maxOutputBytes,'每份文件限 24 MiB。','Maximum 24 MiB per file.');
                const data=await picked.arrayBuffer();
                try{return new TextDecoder('utf-8',{fatal:true}).decode(data);}
                catch{requireAudit(false,'需要 UTF-8 文本。','UTF-8 text is required.');}
            });
        };
        const choose=btn(tr('选文件','Choose file'),'oa-pick-'+id,()=>file.click(),'secondary');
        choose.setAttribute('aria-label',label+' · '+choose.textContent);
        reset.setAttribute('aria-label',label+' · '+reset.textContent);
        preview.append(summary,area);
        card.append(row(el('strong','',label),choose,reset,file),meta,preview);
        slots[id]={card,area,label};
        describe();
        return card;
    }

    function parametersFor(check){
        const controls={},unset=tr('未知','Unknown');
        const add=(id,label,control,hint)=>{
            controls[id]=control;
            if(control.type==='text')control.defaultValue=control.value;
            parameters.append(field(label,control,hint));
        };
        function value(id,label,props,hint){add(id,label,input('text','oa-'+id,props),hint);}
        const number=(id,label)=>value(id,label,{value:'1',inputMode:'numeric'});
        const choice=(id,label,items)=>add(id,label,select(id==='run'?'oa-run-id':'oa-'+id,items));
        const labels=arr=>arr.map(k=>[k,k]);
        switch(check){
            case 'frame':
                number('index-a',tr('A 帧序号','Frame A'));
                number('index-b',tr('B 帧序号','Frame B'));
                number('segment',tr('log 段号','Log run'));
                add('ase',tr('确认 ExtXYZ 使用 ASE 张应力 (eV/Å³)','Confirm ASE tensile ExtXYZ stress (eV/Å³)'),
                    input('checkbox','oa-ase'),tr('仅用于缺少应力单位或正负约定的已核实 ASE 文件。','Only for verified ASE output missing stress units or sign.'));
                break;
            case 'scf':
                value('limit',tr('缺省上限','Fallback limit'),{placeholder:tr('选填','Optional'),inputMode:'numeric'},
                    tr('只用于原文未打印的上限。','Only used if the limit is absent.'));
                break;
            case 'charge':
                choice('run',tr('运行段','Run'),[]);
                choice('method',tr('分区','Partition'),[]);
                value('group',tr('原子编号','Atom IDs'),{placeholder:tr('全部或 1,3-5','All or 1,3-5')});
                break;
            case 'chunk':
                choice('run',tr('运行段','Run'),[]);
                choice('metric',tr('热图','Heatmap'),[]);
                choice('style',tr('单位制','Unit style'),[['',unset],...labels(['metal','real','lj','si','cgs','electron','nano','micro'])]);
                choice('dimension',tr('维度','Dimension'),[['3','3D'],['2','2D']]);
                choice('axis',tr('分层轴','Layer axis'),[['',unset],...labels(['x','y','z'])]);
                choice('position',tr('位置','Position'),[['',unset],['reduced',tr('约化','Reduced')],['box',tr('盒长单位','Box units')]]);
                break;
            case 'stress':
                choice('run',tr('log 运行段','Log run'),[]);
                choice('atom',tr('原子应力','Atomic stress'),[]);
                choice('pressure',tr('全局压力','Global pressure'),[]);
        }
        for(const [id,control] of Object.entries(controls)){
            control.oninput=invalidate;
            control.onchange=()=>{invalidate();if(id==='run')refreshOptions();};
        }
        return controls;
    }
    function refreshOptions(){
        if(!params.run)return;
        const a=state.main.text,b=source('other').text;
        function set(id,items){
            if(!items.length)items=[['',tr('待识别','Unidentified')]];
            const s=params[id],value=s.value;
            const options=doc.createDocumentFragment();
            for(const [v,label] of items)options.append(new win.Option(label,v));
            s.replaceChildren(options);
            if(items.some(([v])=>v===value))s.value=value;
        }
        let runs=[],choices;
        try{
            if(key==='charge')runs=chargeOptions(a);
            if(key==='chunk')runs=chunkRuns(a);
            if(key==='stress'){
                choices=stressOptions(a,b);
                runs=choices.segments;
            }
        }catch{/* Detailed validation and source lines are shown on Check. */}
        set('run',runs.map((r,i)=>[String(i),(i+1)+' · L'+(r.frames?.[0]?.line??r.line)]));
        const i=+params.run.value;
        if(key==='charge')set('method',(runs[i]?.methods??[]).map(m=>[m,m[0].toUpperCase()+m.slice(1)]));
        if(key==='chunk'){
            set('metric',(runs[i]?.metrics??[]).map(m=>[m,tr(...metricNames[m])]));
            if(runs[i]?.fraction)params.position.value='reduced';
            params.position.disabled=Boolean(runs[i]?.fraction);
        }
        if(key==='stress'){
            if(i)try{choices=stressOptions(a,b,i);}catch{choices=null;}
            set('atom',(choices?.ids??[]).map(id=>[id,'c_'+id]));
            set('pressure',(choices?.pressures??[]).map(id=>[id,id==='thermo'?'Press / Pij':id]));
        }
    }
    function values(){
        return Object.fromEntries(Object.entries(params).map(([k,node])=>[k,node.type==='checkbox'?node.checked:node.value]));
    }
    function updateInputs(prior={}){
        slots={};
        const h=help[key];
        info.textContent=tr(h[0],h[1]);details.textContent=tr(h[2],h[3]);
        const primary={frame:tr('输出 A','Output A'),stress:'LAMMPS dump',charge:'CP2K',bsse:'CP2K BSSE',chunk:'fix ave/chunk',scf:'VASP / CP2K'};
        sources.replaceChildren(sourceCard('main',primary[key]));
        if(key==='frame')sources.append(sourceCard('other',tr('输出 B','Output B')),sourceCard('log',tr('若有 dump，附 log','Log for a dump')));
        if(key==='stress')sources.append(sourceCard('other','LAMMPS log'));
        parameters.replaceChildren();params=parametersFor(key);
        refreshOptions();
        if(prior.run&&params.run) {params.run.value=prior.run;refreshOptions();}
        for(const [id,value] of Object.entries(prior))if(params[id]){
            if(params[id].type==='checkbox')params[id].checked=value;
            else params[id].value=value;
        }
    }
    function check(){
        invalidate();
        try{
            const a=state.main.text,b=source('other').text,p=values(),runIndex=+p.run||0;
            let data;
            switch(key){
                case 'frame':{
                    const index=s=>{
                        requireAudit(/^\d+$/.test(s)&&+s>0&&Number.isSafeInteger(+s),
                            '序号从 1 开始。','Number frames and runs from 1.');
                        return +s-1;
                    };
                    data=auditFrame(a,b,{mainIndex:index(p['index-a']),otherIndex:index(p['index-b']),
                        log:state.log.text,segment:index(p.segment),ase:p.ase});break;
                }
                case 'scf':data=auditScf(a,{limit:p.limit});break;
                case 'charge':data=auditCharge(a,{run:runIndex,group:p.group,method:p.method});break;
                case 'bsse':data=auditBsse(a);break;
                case 'chunk':data=auditChunk(a,{...p,metric:p.metric||undefined,run:runIndex});break;
                case 'stress':data=auditStress(a,b,{segment:runIndex,atomId:p.atom,pressureId:p.pressure});break;
            }
            outputResult(ui,results,key,data,sourceLink);
            current=data;
            action.disabled=false;
        }catch(e){problem(e);}
    }
    async function saveTable(){
        if(!current||action.disabled)return;
        const token=revision;
        action.disabled=true;
        try{
            const filename='output-'+key+'.dat';
            const result=await (save?save(filename,current.dat):download(doc,filename,current.dat));
            if(!valid(token))return;
            if(result?.error)throw Error(result.error);
            setNote(notes,result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已导出 DAT。','DAT exported.'));
        }catch(e){if(valid(token))setNote(notes,e.message,true);}
        finally{if(valid(token))action.disabled=false;}
    }
    function build(){
        const prior=values(),data=current;
        revision++;
        const title=tr('输出核查','Output checks');
        panel.setAttribute('aria-label',title);
        panel.querySelector('h2').textContent=title;
        panel.querySelector('.rs-sub').textContent=tr('只读所选文本 · 每份最多 24 MiB','Read selected text only · 24 MiB per file');
        panel.querySelector('[data-rs=close]').textContent=tr('关闭','Close');
        mode=select('oa-task',Object.entries(tasks).map(([id,label])=>[id,tr(...label)]),key);
        mode.onchange=()=>{
            invalidate();manual=true;
            key=mode.value;updateInputs();
        };
        const toolbar=row(field(tr('核查项','Check'),mode));
        toolbar.classList.add('oa-toolbar');
        if(typeof readActive==='function'){
            active=btn(tr('载入当前输出','Load current output'),'oa-active',()=>load(null,name,readActive),'secondary');
            active.title=name;
            toolbar.append(active);
        }
        const intro=el('section','rs-card oa-intro');
        const more=el('details','oa-help');
        info=el('p');details=el('p','rs-note');
        more.append(el('summary','',tr('格式与判据','Format and criteria')),details);
        intro.append(toolbar,info,more);
        sources=el('div','oa-sources');parameters=el('div','rs-row oa-controls');
        notes=ref(el('p','rs-note'),'oa-note');notes.setAttribute('role','status');
        results=ref(el('div','oa-results'),'oa-results');
        run=btn(tr('核查','Check'),'oa-run',check);
        action=btn(tr('导出 DAT','Export DAT'),'oa-save',saveTable,'secondary');
        action.disabled=!data;
        const buttons=row(run,action,notes);buttons.classList.add('oa-buttons');
        main.replaceChildren(intro,sources,parameters,buttons,results);
        updateInputs(prior);
        if(data)outputResult(ui,results,key,data,sourceLink);
    }
    win.addEventListener('rdt-language-change',build,{signal});
    build();panel.showModal();
    return panel;
}
