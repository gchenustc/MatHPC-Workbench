import {researchUI} from './research-ui.mjs';
import {inputEngines,startSettings,inputFields,inputSource,inputFrame,generateInput,fullSettings,lammpsTypeHints} from './input-start.mjs';
import {lammpsDefaults} from './lammps-project.mjs';
import {lammpsInputUnits,unitSummary,unitGuide,withUnitEquivalent} from './lammps-input-units.mjs';
import {inputEnergy} from './input-energy.mjs';
import {cp2kLabNumber} from '../interface/cp2k-lab-tools.mjs';

const engines={cp2k:'CP2K',vasp:'VASP',lammps:'LAMMPS'};
const meshKeys=['k1','k2','k3'];
const maxBytes=32*1024*1024;
const maxAtoms=50000;

function fieldSpec(engine,v,tr){
    const calc=tr('计算任务','Calculation');
    if(engine==='cp2k')return {
        run:[calc,[['ENERGY',tr('单点能','Energy')],['ENERGY_FORCE',tr('能量与力','Energy and forces')]]],
        solver:[tr('SCF 求解器','SCF solver'),[['diagonalization',tr('对角化','Diagonalization')],['ot','OT']]],
        cutoff:['CUTOFF · Ry'],relativeCutoff:['REL_CUTOFF · Ry'],epsScf:['EPS_SCF'],maxScf:['MAX_SCF'],
        charge:[tr('总电荷','Charge')],multiplicity:[tr('自旋多重度','Multiplicity')]
    };
    if(engine==='vasp')return {
        job:[calc,[['static',tr('静态自洽','Static SCF')],['relax',tr('离子弛豫','Ion relaxation')],['cell',tr('晶胞弛豫','Cell relaxation')],
            ['nve','NVE'],['nvt','NVT'],['dos',tr('态密度','DOS')]]],
        encut:['ENCUT · eV'],ediff:['EDIFF · eV'],sigma:['SIGMA · eV'],nsw:['NSW'],force:['|EDIFFG| · eV/Å'],
        pressure:[tr('外压 · GPa','Pressure · GPa')],temperature:[tr('温度 · K','Temperature · K')],dt:['POTIM · fs'],nedos:['NEDOS'],
        style:[tr('网格类型','Grid type'),[['Gamma','Gamma'],['Monkhorst-Pack','Monkhorst-Pack']]]
    };
    const {energy,length,time,temp:T,pressure:P,force}=lammpsInputUnits[v.units];
    return {
        job:[calc,[['minimize',tr('能量最小化','Minimization')],['run0',tr('单点检查','Run 0')],['nve','NVE'],['nvt','NVT'],['npt','NPT']]],
        units:[tr('单位制','Units'),[['metal','metal · ps, bar'],['real','real · fs, atm']]],
        epsilon:['ε · '+energy],sigma:['σ · '+length],cutoff:[tr('截断半径','Cutoff')+' · '+length],
        thermo:[tr('热力学输出间隔','Thermo interval')],steps:[tr('步数','Steps')],dt:[tr('时间步长','Time step')+' · '+time],
        temperature:[(v.job==='nve'?tr('初始温度','Initial T'):tr('目标温度','Target T'))+' · '+T],pressure:[tr('目标压力','Target P')+' · '+P],
        dump:[tr('轨迹间隔 · 0 关闭','Dump interval · 0 off')],minStyle:[tr('最小化方法','Minimizer'),[['cg','CG'],['sd','SD']]],
        maxiter:[tr('最大迭代数','Max iterations')],ftol:[tr('力容差','Force tolerance')+' · '+force]
    };
}

function guidance(engine,job,selected,tr){
    if(engine==='cp2k')return selected?
        tr('输入含所选结构。运行前核对晶胞、电子数、基组和赝势文件。','The input includes your structure. Check the cell, electron count, basis sets and potentials.') :
        tr('运行前在同目录提供 subsystem.inc，内含完整的 &SUBSYS（&CELL、&COORD 和 &KIND）。核对周期边界、BASIS_MOLOPT 和 GTH_POTENTIALS。',
            'Supply subsystem.inc in the run directory with a complete &SUBSYS (&CELL, &COORD and &KIND). Check periodicity, BASIS_MOLOPT and GTH_POTENTIALS.');
    if(engine==='vasp')return (selected?
        tr('已生成 POSCAR 和 POTCAR.spec。按物种顺序补齐授权 POTCAR。','POSCAR and POTCAR.spec are included. Supply a licensed POTCAR in species order.') :
        tr('运行前补齐 POSCAR 和与元素顺序一致的授权 POTCAR。','Supply POSCAR and a licensed POTCAR in matching species order.'))+
        tr(' 手动 k 网格和截断能需做收敛测试。',' Test convergence of the manual k mesh and cutoff.');
    const md=['nve','nvt','npt'].includes(job);
    return (selected?
        tr('按当前帧写出 structure.data。','Exports structure.data from this frame.') :
        tr('请自备三维周期 structure.data，使用 atomic 格式，含 Masses，不含键和力场系数。','Supply a periodic atomic structure.data with Masses, no bonds and no force-field coefficients.'))+
        (md?(selected?
            tr(' 沿用完整速度，没有速度时由脚本初始化。',' Existing velocities are used if present, otherwise initialized.') :
            tr(' data 还需包含初速度。',' Include initial Velocities in the data file.')):'')+
        tr(' LJ 参数仅供演示。',' LJ values are examples only.');
}

const vaspMessages={
    cell:['需要有效晶胞，请更换结构或新建晶胞。','A cell is required. Choose a different structure or create a cell.'],
    units:['请在结构工作台确认长度单位。','Confirm length units in the structure workbench.'],
    periodic:['请在完整生成器确认三维周期方向。','Confirm 3D periodicity in the full generator.'],
    unknown:['请在结构工作台补齐元素。','Resolve missing elements in the structure workbench.'],
    mapped:['约束已转为晶格方向。','Constraints converted to lattice axes.'],
    grouped:['POSCAR 已按元素重排，详见 CHECKLIST.txt。','POSCAR is grouped by element. See CHECKLIST.txt.'],
    velocity:['未导出输入速度。','Source velocities are omitted.'],
    attributes:['单原子电荷和磁矩未写入。','Per-atom charges and moments are omitted.'],
    origin:['已平移晶胞原点。','Cell origin translated.'],
    handedness:['已转换为右手晶胞。','Cell converted to right-handed form.'],
    shift:['偶数 MP 网格可能偏离 Γ 点。','An even MP grid can be shifted off Gamma.'],
    md:['请核对初速度、系综和时间步长。','Check initial velocities, ensemble and time step.'],
    cellMove:['变胞时固定原子可能随晶胞移动。','Fixed sites may move with the cell.']
};

export function openInputStart({doc=document,engine='cp2k',save,archive,workbench,feature,active=()=>true}={}){
    if(!inputEngines.includes(engine))throw Error('Unknown input generator');
    const {el,tr,field,select,input,text,win}=researchUI(doc);
    const life=new AbortController(),signal=life.signal;
    const panel=el('dialog','input-start');
    panel.dataset.rdtVerbatim='';
    panel.setAttribute('aria-labelledby','input-start-title');
    const drafts=new Map(inputEngines.map(key=>[key,startSettings(key)]));
    const unitProfiles=new Map(),draft=()=>drafts.get(engine);
    let unitNotice='';
    const stillOpen=()=>!signal.aborted&&panel.open&&active();
    let source=null,selected=null,busy=false,reading=false,version=0,pending=null,files=[],filename='';
    const button=(key,label,run,cls='')=>{
        const b=el('button',cls,label);b.type='button';b.dataset.startInput=key;b.onclick=run;return b;
    };
    const line=(cls,...items)=>{const node=el('div',cls);node.append(...items);return node;};
    const header=el('header'),nav=el('div','is-engines');
    nav.setAttribute('role','group');nav.setAttribute('aria-label',tr('计算程序','Engine'));
    const title=el('h2','',tr('计算输入','Calculation input'));title.id='input-start-title';
    const close=button('close',tr('关闭','Close'),()=>panel.close(),'plain small');
    header.append(line('is-heading',title,el('span','',tr('本地','Local'))),close);
    const engineButtons=inputEngines.map(key=>{
        const b=button(key,engines[key],()=>{
            if(engine===key||busy)return;
            engine=key;filename='';paint();
        });
        b.append(el('small','',{cp2k:'input.inp',vasp:'INCAR · KPOINTS',lammps:'in.workbench'}[key]));
        b.setAttribute('aria-pressed',String(engine===key));nav.append(b);return b;
    });
    const filePicker=input('file','input-structure');filePicker.hidden=true;
    const sourceName=el('strong'),sourceInfo=el('p'),sourceError=el('p','is-error');
    sourceError.setAttribute('role','alert');
    const ordinal=input('number','frame',{min:1,step:1,value:1});
    const frameField=field(tr('帧','Frame'),ordinal);
    frameField.classList.add('is-frame');
    const count=el('small');frameField.append(count);
    const choose=button('choose','',()=>filePicker.click(),'small');
    const create=button('create',tr('新建结构','Create structure'),newStructure,'small');
    const clear=button('clear',tr('移除','Remove'),()=>setSource(null),'plain small');
    const legacy=button('workbench',tr('用结构工作台打开','Open via workbench'),()=>{
        if(!busy&&workbench){panel.close();workbench(engine);}
    },'plain small');
    legacy.hidden=!workbench;
    legacy.title=tr('关闭本窗口并另选文件，处理大轨迹、LAMMPS 类型映射或单位。当前参数不会转到工作台。',
        'Close this window and choose a file for large trajectories, LAMMPS type mapping or units. Current settings will be discarded.');
    const analysisSave=save && ((kind,text)=>save(engine+'-'+kind+(kind==='energy-forces-xyz'?'.extxyz':kind==='energy-settings'?'.json':'.dat'),text));
    const estimates=line('is-estimates');estimates.hidden=true;
    const energy=inputEnergy({doc,owner:panel,getFrame:()=>selected?.frame,save:analysisSave,
        getUnitStyle:()=>engine==='lammps'?draft().units:undefined,
        sourceLabel:()=>selected.name+' · '+tr('帧 ','Frame ')+selected.ordinal,report:lines=>{
            estimates.hidden=false;
            estimates.replaceChildren(el('strong','',tr('源结构单点估算 · 原始编号','Source single point · original order')),
                ...lines.map(s=>el('p','',s)),el('small','',tr('独立试算，仅取几何和所选周期边界。未采用生成器参数，数值不写入输入文件。',
                    'Only geometry and selected periodicity are used. Generator settings and exported files stay unchanged.')));
        }});
    const sourceBar=line('is-source',line('is-info',sourceName,sourceInfo),frameField,
        line('is-pick',choose,create,energy,clear),filePicker);
    const sourceSection=line('is-source-box',sourceBar,sourceError,estimates);
    const reset=button('reset',tr('重置参数','Reset'),()=>{
        drafts.set(engine,startSettings(engine));if(engine==='lammps'){unitProfiles.clear();unitNotice='';}paint();
    },'plain small');
    const settings=el('div','is-settings'),settingsTitle=el('h3'),subtitle=el('p','is-sub');
    const grid=el('div','is-fields'),mass=el('div','is-mass');
    const unitBox=line('lammps-unit-note');
    unitBox.setAttribute('role','status');
    settings.append(line('is-label',settingsTitle,reset),subtitle,unitBox,grid,mass);
    const preview=el('section','is-preview'),filesMenu=el('select');
    filesMenu.setAttribute('aria-label',tr('预览文件','Preview file'));
    const content=el('textarea','is-text');content.readOnly=true;content.spellcheck=false;content.wrap='off';
    content.setAttribute('aria-label',tr('文件内容','File contents'));
    const copy=button('copy',tr('复制','Copy'),copyFile,'plain small');
    const saveOne=button('save','',()=>deliver(false));
    const saveAll=button('zip','',()=>deliver(true));
    const guide=el('p','is-guide'),warnings=el('div','is-warnings');
    const error=el('p','is-error');error.setAttribute('role','alert');
    const status=el('p','is-status');status.setAttribute('role','status');
    const badge=el('span','is-badge');
    preview.append(line('is-label',el('h3','',tr('文件预览','File preview')),badge),
        line('is-files',filesMenu,copy),content,error,line('is-export',saveOne,saveAll),status,guide,warnings);
    const advanced=button('advanced','',openFull,'primary');
    const foot=el('footer'),tip=el('span');foot.append(legacy,tip,advanced);
    const main=line('is-main',settings,preview);
    const destination=el('p','is-guide');
    const body=line('is-body',nav,destination,sourceSection,main);
    panel.append(header,body,foot);
    doc.body.append(panel);
    function describe(e){
        if(e?.zh&&e?.en)return tr(e.zh,e.en);
        if(e?.issue&&Object.hasOwn(vaspMessages,e.issue))return tr(...vaspMessages[e.issue]);
        if(e?.issue&&['integer','number','mesh'].includes(e.issue))
            return (e.subject||'KPOINTS')+tr(' 数值或范围无效。',' is invalid or out of range.');
        const s=String(e?.message??e);
        const numeric=s.match(/^([A-Za-z_0-9]+)必须是 (.*?) 至 (.*?) 之间的(整数|数值)。$/);
        if(numeric)return tr(s,numeric[1]+' must be '+(numeric[4]==='整数'?'an integer ':'')+'between '+numeric[2]+' and '+numeric[3]+'.');
        return text(s);
    }
    function syncSource(){
        const multiple=source?.count>1;
        sourceName.textContent=source?.name||tr('结构可稍后添加','Add a structure when ready');
        sourceName.title=sourceName.textContent;
        sourceInfo.textContent=selected?[selected.frame.atoms.length+tr(' 个原子',' atoms'),
            selected.frame.cell?tr('含晶胞','Cell present'):tr('无晶胞','No cell'),
            ...(multiple?[tr('第 ','Frame ')+selected.ordinal+' / '+selected.count]:[])].join(' · '):
            source?tr('请核对所选帧','Check the selected frame'):
            tr('先导出控制文件，或选择结构生成配套输入。','Export controls now or add a structure for the full input.');
        frameField.hidden=!multiple;
        ordinal.max=source?.count??1;count.textContent='/ '+(source?.count??1);
        clear.hidden=!source;
        energy.disabled=!selected;
        choose.textContent=reading?tr('读取中…','Reading…'):source?tr('更换结构','Change structure'):tr('选择结构或轨迹','Choose structure or trajectory');
        choose.title=tr('在本机读入 POSCAR、CIF、XYZ、PDB 或 XDATCAR，最大 32 MiB。','Read a local POSCAR, CIF, XYZ, PDB or XDATCAR up to 32 MiB.');
        advanced.textContent=selected?tr('打开完整生成器','Open full generator'):tr('选择结构并进入完整生成器','Choose structure for full generator');
        tip.textContent=selected?tr('沿用当前参数和所选帧','Uses these settings and this frame'):
            tr('高级参数、教学与快照对比','Advanced settings, guides and snapshots');
        destination.hidden=!feature?.capability||feature.inputEngine!==engine;
        destination.textContent=destination.hidden?'':tr(...feature.title)+' · '+tr(...feature.steps);
        const kind=source&&!selected?tr('待核对','Check structure'):selected?tr('含结构','With structure'):tr('控制文件','Controls only');
        badge.textContent=kind;
    }
    function selectFrame(){
        selected=null;
        estimates.replaceChildren();estimates.hidden=true;
        sourceError.textContent='';
        delete drafts.get('lammps').masses;
        unitNotice='';
        if(source?.count)try{
            const next=inputFrame(source,ordinal.valueAsNumber);
            if(next.frame.atoms.length>maxAtoms)throw Error(tr('超过 50,000 个原子，请在结构工作台打开。','Over 50,000 atoms. Open the file in the structure workbench.'));
            selected=next;
        }catch(e){sourceError.textContent=describe(e);}
        paint();
    }
    function setSource(next){
        source=next;ordinal.value=1;filename='';selectFrame();
    }
    ordinal.oninput=selectFrame;
    let continueAfterPick=false;
    filePicker.oncancel=()=>{continueAfterPick=false;};
    choose.onclick=()=>{continueAfterPick=false;filePicker.click();};
    filePicker.onchange=async()=>{
        const f=filePicker.files[0],advance=continueAfterPick;
        continueAfterPick=false;
        filePicker.value='';
        if(!f||busy)return;
        reading=true;lock(true);
        // Invalidate the previous selection as soon as a replacement is chosen.
        // A parse error must never export the old geometry or fall back silently.
        setSource({name:f.name,count:0});
        try{
            if(f.size>maxBytes)throw Error(tr('文件超过 32 MiB，请用结构工作台打开。','Over 32 MiB. Use the structure workbench.'));
            const raw=await f.text();
            if(!stillOpen())return;
            setSource(inputSource(f.name,raw));
        }catch(e){
            if(stillOpen()){
                sourceError.textContent=tr('无法载入，请更换或移除结构。','Choose another structure or remove this one. ')+describe(e);
            }
        }finally{reading=false;if(stillOpen()){lock(false);syncSource();}}
        if(!stillOpen())return;
        if(source?.count>1)ordinal.focus();
        else if(advance&&selected)void openFull();
    };
    async function newStructure(){
        await guarded(async()=>{
            const {openNewStructure}=await import('./new-structure-dialog.mjs');
            if(stillOpen())openNewStructure({doc,useForInput:true,
                save:(name,bytes)=>save(name,new TextDecoder().decode(bytes)),
                open:({name,frame})=>{
                    if(!stillOpen())return false;
                    setSource({name,count:1,basis:'lattice',getFrame:()=>frame});
                    return !!selected;
                }});
        });
    }
    function paintMass(){
        mass.replaceChildren();mass.hidden=true;
        if(engine!=='lammps'||!selected)return;
        const v=draft(),node=input('text','masses',{value:v.masses||'',maxLength:4096});
        mass.hidden=false;
        const row=line('is-mass-line');
        let hints;
        try{hints=lammpsTypeHints(selected.frame,v.units);}catch{/* Writer reports individual failures. */}
        const apply=button('masses',tr('采用建议','Use suggestions'),()=>{
            node.value=v.masses=hints.masses;node.focus();refresh();
        },'small');
        apply.disabled=!hints?.masses;node.placeholder=hints?.masses||'';
        node.oninput=()=>{v.masses=node.value;refresh();};
        row.append(field(tr('按类型填写质量 · g/mol','Mass by type · g/mol'),node),apply);
        mass.append(row,el('p','is-sub',hints?.elements?tr('类型顺序 · ','Type order · ')+hints.elements:
            tr('请核对原子类型与质量。','Check atom types and masses.')));
    }
    function paint(){
        const v=draft(),specs=fieldSpec(engine,v,tr);
        settingsTitle.textContent=engines[engine]+tr(' 参数',' settings');
        subtitle.textContent={cp2k:'9.1 · Quickstep / GPW · PBE',vasp:'5.4.4 · ISPIN 1 · ISMEAR 0',
            lammps:tr('LJ 演示 · 所有类型对共用参数','LJ example · Shared pair parameters')}[engine];
        unitBox.hidden=engine!=='lammps';
        if(!unitBox.hidden){
            unitBox.replaceChildren(el('strong','',unitSummary(v.units,tr)),el('p','',unitGuide(v.units,tr)));
            const note=unitNotice||tr('各单位制分别记住参数，不自动换算。','Settings are separate for each style. No automatic conversion.');
            unitBox.append(el('p','',note));
            if(selected?.frame.atoms.some(a=>a.velocity!=null))unitBox.append(el('p','is-error',
                tr('请确认源速度单位为 ','Verify source velocities in ')+lammpsInputUnits[v.units].velocity+tr('，未做自动换算。','. Values are not rescaled.')));
        }
        engineButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(inputEngines[i]===engine)));
        grid.replaceChildren();
        for(const key of inputFields(engine,v,selected)){
            if(key==='mesh'){
                const mesh=line('is-mesh');
                meshKeys.forEach((axis,i)=>{
                    const node=input('number',axis,{min:1,max:999,step:1,value:v.mesh[i]});
                    node.oninput=()=>{v.mesh[i]=node.value;refresh();};
                    mesh.append(field(axis,node));
                });
                grid.append(line('is-grid',el('span','',tr('手动 k 网格','Manual k mesh')),mesh));continue;
            }
            const [label,options]=specs[key];
            const node=options?select(key,options,v[key]):input('number',key,{step:'any',value:v[key]});
            if(options)node.onchange=()=>{
                if(key==='units'){
                    // Never reinterpret numbers when switching units.
                    const next=node.value,keys=['epsilon','sigma','cutoff','dt','temperature','pressure','ftol'];
                    unitProfiles.set(v.units,Object.fromEntries(keys.map(k=>[k,v[k]])));
                    unitNotice=(unitProfiles.has(next)?tr('已恢复该单位制的参数。','Restored settings for this style. '):
                        tr('已载入该单位制的起始参数。','Loaded defaults for this style. '))+
                        tr('未自动换算，请核对势参数。','No automatic conversion. Check pair parameters.')+
                        (v.masses?tr('请重新确认质量。',' Confirm masses again.'):'');
                    const profile=unitProfiles.get(next)||lammpsDefaults(v.job,next);
                    for(const k of keys)v[k]=profile[k];
                    delete v.masses;
                }
                if(key==='job'&&engine==='vasp'){
                    const from=['nvt','nve'].includes(v.job),to=['nvt','nve'].includes(node.value);
                    if(from!==to)v.nsw=to?1000:100;
                }
                v[key]=node.value;
                if(key==='units'||key==='job'){
                    paint();grid.querySelector('[data-rs="'+key+'"]').focus({preventScroll:true});
                }else refresh();
            };
            else node.oninput=()=>{v[key]=node.value;refresh();};
            const wrap=field(label,node);
            if(engine==='lammps'&&['pressure','dt'].includes(key))
                withUnitEquivalent(wrap,node,()=>v.units,key==='dt'?'time':'pressure');
            grid.append(wrap);
        }
        syncSource();paintMass();refresh();
    }
    function lock(flag){
        busy=flag;
        nav.inert=settings.inert=sourceSection.inert=flag;
        close.disabled=flag&&!reading;
        enables();
    }
    function enables(){
        copy.disabled=filesMenu.disabled=saveOne.disabled=saveAll.disabled=busy||!files.length;
        saveOne.disabled||=!save;saveAll.disabled||=!archive;
        advanced.disabled=busy||Boolean(source&&!selected);
    }
    function previewFile(){
        const file=files.find(f=>f.name===filename)||files[0];
        filename=filesMenu.value=file?.name||'';
        content.value=file?.text||'';content.scrollTop=content.scrollLeft=0;
        saveOne.textContent=tr('保存 ','Save ')+(filename||tr('当前文件','file'));
        saveAll.textContent=tr('导出 ZIP','Export ZIP')+(files.length?' ('+files.length+')':'');
        saveOne.className=files.length>1?'':'primary';
        saveAll.className=files.length>1?'primary':'';
        status.textContent='';enables();
    }
    function refresh(){
        ++version;win.clearTimeout(pending);pending=null;
        files=[];filesMenu.replaceChildren();content.value=error.textContent=status.textContent='';
        warnings.replaceChildren();
        guide.textContent=source&&!selected?'':guidance(engine,draft().job,selected,tr);
        enables();
        if(source&&!selected){previewFile();return;}
        if(selected?.frame.atoms.length>2500){
            pending=win.setTimeout(render,180);status.textContent=tr('正在准备预览…','Preparing preview…');
        }else render();
    }
    function render(){
        pending=null;
        try{
            const result=generateInput(engine,draft(),selected);
            files=result.files;
            for(const f of files)filesMenu.append(new win.Option(f.name,f.name));
            const extra=[];
            if(selected?.frame.warnings)extra.push(...selected.frame.warnings.map(w=>text(String(w))));
            for(const w of result.warnings||[]){
                if(w==='unverified'||w.code==='ljModel')continue;
                extra.push(typeof w==='string'?(Object.hasOwn(vaspMessages,w)?tr(...vaspMessages[w]):text(w)):describe(w));
            }
            if(extra.length){
                const details=el('details');
                details.append(el('summary','',tr('运行前核对','Review before running')+' ('+extra.length+')'));
                for(const w of new Set(extra))details.append(el('p','',w));
                warnings.append(details);
            }
        }catch(e){files=[];filesMenu.replaceChildren();error.textContent=describe(e);}
        previewFile();
    }
    filesMenu.onchange=()=>{filename=filesMenu.value;previewFile();};
    async function guarded(callback){
        if(!stillOpen()||busy)return;
        lock(true);status.textContent='';
        try{await callback();}catch(e){if(stillOpen())status.textContent=describe(e);}
        finally{if(stillOpen())lock(false);}
    }
    function copyFile(){
        if(!files.length)return;
        const id=version;
        return guarded(async()=>{
            try{
                await win.navigator.clipboard.writeText(content.value);
                if(stillOpen()&&id===version)status.textContent=tr('已复制 ','Copied ')+filename;
            }catch{content.focus();content.select();status.textContent=tr('已选中预览，按 Ctrl+C 复制。','Preview selected. Press Ctrl+C to copy.');}
        });
    }
    function deliver(all){
        const file=files.find(f=>f.name===filename);
        if(!file||source&&!selected||pending)return;
        return guarded(async()=>{
            const result=all?await archive(engine+(selected?'-input':'-controls')+'.zip',files,engine):
                await save(file.name,file.text);
            if(stillOpen())status.textContent=result?.cancelled?tr('已取消保存。','Save cancelled.'):
                tr('已保存到本机。','Saved locally.');
        });
    }
    function openFull(){
        if(!selected){
            if(!source){continueAfterPick=true;filePicker.click();}
            return;
        }
        try{generateInput(engine,draft(),null);}catch(e){error.textContent=describe(e);return;}
        return guarded(async()=>{
            const {frame,name,basis}=selected;
            const initialInput=fullSettings(engine,draft(),selected);
            const sourceName=name.replace(/\.[^.]+$/,'');
            if(engine==='cp2k'){
                const {openCp2kBuilder}=await import('./cp2k-builder-view.mjs');
                if(stillOpen())openCp2kBuilder({parent:doc.body,frame,sourceName,constraintBasis:basis,initialInput,
                    localOnly:true,labTool:cp2kLabNumber(feature?.id),analysisSave,save:({name,text})=>save(name,text),saveArchive:(name,files)=>archive(name,files,'cp2k')});
            }else{
                const show=engine==='vasp'?(await import('./vasp-project-view.mjs')).showVaspProject:
                    (await import('./lammps-project-view.mjs')).showLammpsProject;
                if(stillOpen())show({doc,frame,basis,source:name,initialInput,api:{archive},analysisSave,allowPotentialRead:false});
            }
        });
    }
    panel.addEventListener('cancel',e=>{if(busy&&!reading)e.preventDefault();});
    panel.addEventListener('close',()=>{
        life.abort();win.clearTimeout(pending);panel.remove();source=selected=null;files=[];
    },{once:true});
    paint();panel.showModal();engineButtons[inputEngines.indexOf(engine)].focus({preventScroll:true});
    return panel;
}
