import {outputBudget} from './input-output-budget.mjs';
import {inputSaveError,inputSaveMessage} from './save-receipt.mjs';
import {estimateInputOutput} from './input-output-estimate.mjs';
import {createPreflight} from './engine-preflight-view.mjs';
import {researchUI} from './research-ui.mjs';
import {bindTaskPicker} from './calculation-task-picker.mjs';
import {cp2kTaskSections,cp2kTaskVariants} from './cp2k-input-picker.mjs';
import {lammpsTaskSections,lammpsTaskVariants} from './lammps-input-picker.mjs';
import {vaspTaskSections,vaspTaskVariants} from './vasp-input-picker.mjs';
import {inputEngines,startSettings,inputFields,inputFormat,inputSource,inputSourceDetail,inputFrame,inputRequiresStructure,
    generateInput,fullSettings,lammpsTypeHints,quickLammpsDraw} from './input-start.mjs';
import {hasFrameVelocities} from './potential-velocity.mjs';
import {structureNotice} from './structure-notices.mjs';
import {lammpsDefaults} from './lammps-project.mjs';
import {lammpsInputUnits,unitSummary,unitGuide,withUnitEquivalent} from './lammps-input-units.mjs';
import {inputSections,revealSetting} from './input-settings.mjs';
import {inputEnergy} from './input-energy.mjs';
import {cp2kLabNumber} from '../interface/cp2k-lab-tools.mjs';

const engines={cp2k:'CP2K',vasp:'VASP',lammps:'LAMMPS'};
// Reuse the full editors' choices, but describe only the controls in this
// compact form. The binding filters out tasks absent from the original menu.
function starterTasks(sections,hints){
    return sections.map(([title,cards])=>[title,cards.map(card=>{
        const [id,zh,en,,,icon]=card;
        return hints[id]?[id,zh,en,...hints[id],icon]:card;
    })]);
}
const quickTasks={
    cp2k:cp2kTaskSections,
    vasp:starterTasks(vaspTaskSections,{
        static:['静态自洽或态密度','Static SCF or density of states'],
        nvt:['固定晶胞，选择 NVE 或 NVT','Fixed cell, NVE or NVT']
    }),
    lammps:starterTasks(lammpsTaskSections,{
        minimize:['固定晶胞，优化原子位置','Relax atoms at fixed volume']
    })
};
const quickVariants={cp2k:cp2kTaskVariants,vasp:{...vaspTaskVariants,
    nvt:{label:['系综','Ensemble'],choices:[['nvt','NVT','NVT'],['nve','NVE','NVE']]}},lammps:lammpsTaskVariants};
const meshKeys=['k1','k2','k3'];
const maxBytes=32*1024*1024;

// An explicit, standalone example. Never replace the generator's source or draft.
function siliconDemo(){
    return inputFrame(inputSource('Si-example.vasp',`Si diamond · example
1
5.43 0 0
0 5.43 0
0 0 5.43
Si
8
Direct
0 0 0
0 .5 .5
.5 0 .5
.5 .5 0
.25 .25 .25
.25 .75 .75
.75 .25 .75
.75 .75 .25
`),1).frame;
}

function quickSections(engine,v,tr){
    if(engine==='cp2k')return [
        ['scf',['电子收敛 · SCF','SCF convergence'],['solver','epsScf','maxScf'],
            ()=>[v.solver==='ot'?'OT':tr('对角化','Diagonalization'),v.epsScf,v.maxScf+tr(' 步',' steps')].join(' · ')],
        ['grid',['精细网格','Grid refinement'],['relativeCutoff'],()=> 'REL_CUTOFF '+v.relativeCutoff+' Ry']
    ];
    if(engine==='vasp')return [
        ['convergence',['电子收敛与展宽','Convergence & smearing'],['ediff','sigma'],()=>v.ediff+' eV · σ '+v.sigma+' eV'],
        ['sampling',['k 点采样方式','k-point sampling'],['style'],()=>v.style]
    ];
    const units=lammpsInputUnits[v.units];
    return [
        ['minimize',['最小化参数','Minimizer settings'],['minStyle','maxiter','ftol'],()=>v.minStyle.toUpperCase()+' · '+v.maxiter+tr(' 步',' steps')],
        ['lj',['LJ 势参数 · 演示','LJ parameters · example'],['epsilon','sigma','cutoff'],
            ()=>'ε '+v.epsilon+' '+units.energy+' · σ '+v.sigma+' '+units.length]
    ];
}

function fieldSpec(engine,v,tr){
    const calc=tr('计算任务','Calculation');
    if(engine==='cp2k')return {
        run:[calc,[['ENERGY',tr('单点能','Energy')],['ENERGY_FORCE',tr('能量与力','Energy and forces')],
            ['GEO_OPT',tr('几何优化','Geometry optimization')],['CELL_OPT',tr('晶胞优化','Cell optimization')],['MD',tr('分子动力学 · MD','Molecular dynamics · MD')]]],
        ensemble:[tr('系综','Ensemble'),['NVE','NVT','NPT_I','NPT_F'].map(value=>[value,value])],
        steps:[tr('模拟步数','MD steps')],timestep:[tr('时间步长','Time step')+' · fs'],
        temperature:[tr('温度','Temperature')+' · K'],pressure:[tr('外压','Pressure')+' · bar'],
        iterations:[tr('最大优化步数','Optimization steps')],maxForce:[tr('最大梯度阈值','Max. gradient')+' · Ha/bohr'],
        solver:[tr('SCF 求解器','SCF solver'),[['diagonalization',tr('对角化','Diagonalization')],['ot','OT']]],
        cutoff:[tr('截断能 CUTOFF','Cutoff')+' · Ry'],relativeCutoff:['REL_CUTOFF · Ry'],
        epsScf:[tr('收敛阈值 EPS_SCF','Tolerance EPS_SCF')],maxScf:[tr('最大步数 MAX_SCF','Step limit MAX_SCF')],
        charge:[tr('总电荷','Charge')],multiplicity:[tr('自旋多重度','Multiplicity')]
    };
    if(engine==='vasp')return {
        job:[calc,[['static',tr('静态自洽','Static SCF')],['relax',tr('离子弛豫','Ion relaxation')],['cell',tr('晶胞弛豫','Cell relaxation')],
            ['nve','NVE'],['nvt','NVT'],['dos',tr('态密度','DOS')]]],
        encut:[tr('截断能 ENCUT','Cutoff ENCUT')+' · eV'],ediff:[tr('收敛阈值 EDIFF','Tolerance EDIFF')+' · eV'],
        sigma:[tr('展宽 SIGMA','Smearing SIGMA')+' · eV'],nsw:[tr('离子步数 NSW','Ionic steps NSW')],
        force:[tr('力阈值','Force tolerance')+' |EDIFFG| · eV/Å'],
        pressure:[tr('外压 · GPa','Pressure · GPa')],temperature:[tr('温度 · K','Temperature · K')],dt:[tr('时间步长','Time step')+' POTIM · fs'],nedos:[tr('采样点数 NEDOS','DOS points NEDOS')],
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

export function inputGuidance(engine,values,selected,tr){
    const job=values.job;
    if(engine==='cp2k')return selected?
        tr('输入含所选结构。运行前核对晶胞、电子数、基组和赝势文件。','The input includes your structure. Check the cell, electron count, basis sets and potentials.')+
        (values.run!=='MD'?'':selected.frame.unreadVelocity||selected.frame.velocityUnitSource==='conflict'?
            tr(' 快速生成不写入帧速度，由 CP2K 初始化。请先修正源文件的速度列或单位，再重新载入。',
               ' Frame velocities are omitted. CP2K initializes the run. Correct the source velocity columns or units and reload the file.') :
            hasFrameVelocities(selected.frame)?
            tr(' 快速生成不写入帧速度，由 CP2K 初始化。如需沿用，请在详细设置中选择「初速度 → 当前帧」。',
               ' Frame velocities are omitted. CP2K initializes the run. To reuse them, choose Initial velocities → Current frame in the full editor.'):'') :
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
            quickLammpsDraw(selected.frame)?
                tr(' 由脚本初始化速度。',' The script initializes velocities.') :
                tr(' 沿用当前帧的速度。',' The script uses the current frame velocities.') :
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

export function openInputStart({doc=document,engine='cp2k',potentialOnly=false,save,archive,workbench,feature,active=()=>true}={}){
    if(!inputEngines.includes(engine))throw Error('Unknown input generator');
    const ui=researchUI(doc),{el,tr,field,select,input,text,win}=ui;
    const life=new AbortController(),signal=life.signal;
    const panel=el('dialog','input-start');
    panel.dataset.rdtVerbatim='';
    panel.setAttribute('aria-labelledby','input-start-title');
    const drafts=new Map(inputEngines.map(key=>[key,startSettings(key)]));
    const taskMemory=new Map(inputEngines.map(key=>[key,new Map()]));
    const unitProfiles=new Map(),draft=()=>drafts.get(engine);
    let unitNotice=null;
    const stillOpen=()=>!signal.aborted&&panel.open&&active();
    let source=null,selected=null,busy=false,reading=false,version=0,pending=null,files=[],filename='';
    let reader=null,readTimer=null,requestId=0;
    const button=(key,label,run,cls='')=>{
        const b=el('button',cls,label);b.type='button';b.dataset.startInput=key;b.onclick=run;return b;
    };
    const line=(cls,...items)=>{const node=el('div',cls);node.append(...items);return node;};
    const header=el('header'),nav=el('div','is-engines');
    nav.setAttribute('role','group');
    const title=el('h2'),local=el('span');title.id='input-start-title';
    if(potentialOnly)panel.classList.add('is-potential-only');
    const close=button('close','',()=>panel.close(),'plain small');
    header.append(line('is-heading',title,local),close);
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
    sourceError.id='input-source-error';
    const ordinal=input('number','frame',{min:1,step:1,value:1});
    ordinal.setAttribute('aria-describedby',sourceError.id);
    const frameField=field('',ordinal);
    frameField.classList.add('is-frame');
    const count=el('small');frameField.append(count);
    const choose=button('choose','',()=>filePicker.click(),'small');
    choose.setAttribute('aria-describedby',sourceError.id);
    const create=button('create','',newStructure,'small');
    const clear=button('clear','',()=>setSource(null),'plain small');
    const legacy=button('workbench','',()=>{
        if(!busy&&workbench){panel.close();workbench(engine);}
    },'plain small');
    legacy.hidden=!workbench;
    const analysisSave=save && ((kind,text)=>save((potentialOnly?'potential':engine)+'-'+kind+(['energy-forces-xyz','energy-trajectory-xyz'].includes(kind)?'.extxyz':kind==='energy-settings'?'.json':'.dat'),text));
    const estimates=line('is-estimates');estimates.hidden=true;
    const relaxedHistory=[];
    const undoRelax=button('undoRelax','',()=>{
        if(!relaxedHistory.length)return;
        checks.changedFrame();selected=relaxedHistory.pop();undoRelax.hidden=!relaxedHistory.length;
        estimates.replaceChildren();estimates.hidden=true;paint();
    },'plain small');
    undoRelax.hidden=true;
    const energy=inputEnergy({doc,owner:panel,getFrame:()=>selected?.frame,getBasis:()=>selected?.basis,save:analysisSave,
        applyFrame:frame=>{
            relaxedHistory.push(selected);
            if(relaxedHistory.length>20)relaxedHistory.shift();
            checks.changedFrame();selected={...selected,frame,name:tr('预优化 · ','Relaxed · ')+source.name};
            estimates.replaceChildren();estimates.hidden=true;undoRelax.hidden=false;paint();
        },
        getUnitStyle:()=>engine==='lammps'?draft().units:undefined,
        sourceLabel:()=>selected.name+' · '+tr('帧 ','Frame ')+selected.ordinal,report:lines=>{
            estimates.hidden=false;
            estimates.replaceChildren(el('strong','',tr('源结构单点估算 · 原始编号','Source single point · original order')),
                ...lines.map(s=>el('p','',s)),el('small','',tr('独立试算，仅取几何和所选周期边界。未采用生成器参数，数值不写入输入文件。',
                    'Only geometry and selected periodicity are used. Generator settings and exported files stay unchanged.')));
        }});
    let demoFrame;
    const demo=inputEnergy({doc,owner:panel,getFrame:()=>demoFrame??=siliconDemo(),save:analysisSave,
        sourceLabel:()=>tr('晶硅示例 · 8 个原子','Silicon example · 8 atoms'),
        actionLabel:()=>tr('通用势 · 晶硅示例','ML potentials · Try silicon')});
    demo.dataset.rs='potential-example';
    const sourceBar=line('is-source',line('is-info',sourceName,sourceInfo),frameField,
        line('is-pick',choose,create,clear,undoRelax),filePicker);
    const potentialInfo=el('span','is-potential-copy');
    const potentialBar=line('is-potential',energy,demo,potentialInfo);
    const sourceSection=line('is-source-box',sourceBar,sourceError,potentialBar,estimates);
    const reset=button('reset','',()=>{
        drafts.set(engine,startSettings(engine));if(engine==='lammps'){unitProfiles.clear();unitNotice=null;}paint();
    },'plain small');
    const settings=el('div','is-settings'),settingsTitle=el('h3'),subtitle=el('p','is-sub');
    const grid=el('div','is-fields'),mass=el('div','is-mass');
    const unitBox=line('lammps-unit-note');
    unitBox.setAttribute('role','status');
    settings.append(line('is-label',settingsTitle,reset),subtitle,unitBox,grid,mass);
    const preview=el('section','is-preview'),filesMenu=el('select');
    const content=el('textarea','is-text');content.readOnly=true;content.spellcheck=false;content.wrap='off';
    const copy=button('copy','',copyFile,'plain small');
    const saveOne=button('save','',()=>deliver(false));
    const saveAll=button('zip','',()=>deliver(true));
    const guide=el('p','is-guide'),warnings=el('div','is-warnings');
    const error=el('p','is-error');error.setAttribute('role','alert');
    const status=el('p','is-status');status.setAttribute('role','status');
    let actionStatus;
    function showAction(message){
        status.textContent=message?.()??'';
        actionStatus=message;
    }
    const budget=outputBudget(doc,tr,true);
    const badge=el('span','is-badge');
    const checks=createPreflight(doc,signal);
    const preflight=button('check','',()=>checks.show(engine,files),'plain small');
    const retry=button('retry','',()=>choose.click(),'small');
    const editFrame=button('edit-frame','',()=>{ordinal.focus();ordinal.select();},'small');
    const recover=button('recover','',()=>source?clear.click():create.click(),'plain small');
    const recovery=line('is-recover',editFrame,retry,recover);
    recovery.hidden=true;
    const fileActions=line('is-files',filesMenu,copy,preflight);
    const previewTitle=el('h3');
    preview.append(line('is-label',previewTitle,badge),
        fileActions,content,error,recovery,line('is-export',saveOne,saveAll),status,budget.breakdown,guide,warnings);
    const advanced=button('advanced','',openFull,'primary');
    const foot=el('footer'),tip=el('span');foot.append(legacy,tip,advanced);
    const main=line('is-main',settings,preview);
    const destination=el('p','is-guide');
    const body=line('is-body',nav,destination,sourceSection,main);
    if(potentialOnly){
        nav.hidden=main.hidden=foot.hidden=true;
        body.prepend(potentialBar);
    }
    panel.append(header,body,foot);
    doc.body.append(panel);
    function labelPanel(){
        nav.setAttribute('aria-label',tr('计算程序','Engine'));
        title.textContent=potentialOnly?tr('通用势试算','ML potentials'):tr('计算输入','Calculation input');
        local.textContent=tr('本地','Local');
        close.textContent=tr('关闭','Close');
        frameField.firstElementChild.textContent=tr('帧','Frame');
        create.textContent=tr('新建结构','Create structure');
        clear.textContent=tr('移除','Remove');
        legacy.textContent=tr('用结构工作台打开','Open via workbench');
        legacy.title=tr('关闭本窗口并另选文件，处理大轨迹、LAMMPS 类型映射或单位。当前参数不会转到工作台。',
            'Close this window and choose a file for large trajectories, LAMMPS type mapping or units. Current settings will be discarded.');
        undoRelax.textContent=tr('撤销预优化','Undo pre-relaxation');
        demo.title=tr('独立试算 8 原子晶硅示例，保留当前输入。','Try an 8-atom example without changing the input.');
        potentialInfo.textContent=tr('能量与力 · 指定外压预优化','Energy and forces · relaxation at a target pressure');
        reset.textContent=tr('重置参数','Reset');
        filesMenu.setAttribute('aria-label',tr('预览文件','Preview file'));
        content.setAttribute('aria-label',tr('文件内容','File contents'));
        copy.textContent=tr('复制','Copy');
        preflight.textContent=tr('程序预检','Preflight');
        editFrame.textContent=tr('修改帧号','Edit frame');
        previewTitle.textContent=tr('文件预览','File preview');
    }
    function describe(e){
        if(e?.zh&&e?.en)return tr(e.zh,e.en);
        if(e?.english)return tr(e.message,e.english);
        if(e?.issue&&Object.hasOwn(vaspMessages,e.issue))return tr(...vaspMessages[e.issue]);
        if(e?.issue&&['integer','number','mesh'].includes(e.issue))
            return (e.subject||'KPOINTS')+tr(' 数值或范围无效。',' is invalid or out of range.');
        const s=String(e?.message??e);
        const numeric=s.match(/^(.+?)必须是 (.*?) 至 (.*?) 之间的(整数|数值)。$/);
        if(numeric){
            const label=cp2kFieldLabel(numeric[1])||numeric[1];
            return tr(s,label+' must be '+(numeric[4]==='整数'?'an integer ':'')+'between '+numeric[2]+' and '+numeric[3]+'.');
        }
        return text(s);
    }
    let sourceIssue=null;
    function syncSource(){
        sourceError.textContent=sourceIssue?.()??'';
        const multiple=source?.count>1;
        const required=inputRequiresStructure(engine,draft());
        sourceName.textContent=source?.name||(potentialOnly?tr('试算自己的结构','Use your own structure'):
            required?tr('此任务需要结构','Structure required'):tr('结构可稍后添加','Add a structure when ready'));
        sourceName.title=sourceName.textContent;
        sourceInfo.textContent=selected?[selected.frame.atoms.length+tr(' 个原子',' atoms'),
            selected.frame.cell?tr('含晶胞','Cell present'):tr('无晶胞','No cell'),
            ...(multiple?[tr('第 ','Frame ')+selected.ordinal+' / '+selected.count]:[])].join(' · '):
            reading?tr('正在读取结构，可随时更换或移除。','Reading the structure. You can change or remove it at any time.'):
            source?(multiple?tr('请核对所选帧','Check the selected frame'):tr('结构未载入','Structure not loaded')):
            potentialOnly?tr('选择文件、新建晶胞或从轨迹中指定一帧。','Choose a file, create a cell or select a trajectory frame.'):
            required?tr('可以先设置参数，添加结构后再导出。','Set parameters now and add a structure before exporting.'):
            tr('先导出控制文件，或选择结构生成配套输入。','Export controls now or add a structure for the full input.');
        frameField.hidden=!multiple;
        ordinal.max=source?.count??1;count.textContent='/ '+(source?.count??1);
        clear.hidden=!source;
        demo.hidden=Boolean(source);
        energy.hidden=!source;
        energy.disabled=!selected;
        choose.textContent=source?tr('更换结构','Change structure'):tr('选择结构或轨迹','Choose structure or trajectory');
        sourceSection.setAttribute('aria-busy',String(reading));
        choose.setAttribute('aria-invalid',String(!!sourceError.textContent));
        ordinal.setAttribute('aria-invalid',String(multiple&&!!sourceError.textContent));
        create.disabled=reading;
        choose.title=tr('在本机读入 POSCAR、CIF、XYZ、PDB 或 XDATCAR，最大 32 MiB。','Read a local POSCAR, CIF, XYZ, PDB or XDATCAR up to 32 MiB.');
        advanced.textContent=selected?tr('打开完整生成器','Open full generator'):tr('选择结构并进入完整生成器','Choose structure for full generator');
        tip.textContent=selected?tr('沿用当前参数和所选帧','Uses these settings and this frame'):
            tr('高级参数、教学与快照对比','Advanced settings, guides and snapshots');
        destination.hidden=!feature?.capability||feature.inputEngine!==engine;
        destination.textContent=destination.hidden?'':tr(...feature.title)+' · '+tr(...feature.steps);
        const kind=reading?tr('读取中…','Reading…'):source&&!selected?tr('未载入','Not loaded'):
            selected?tr('含结构','With structure'):required?tr('待选结构','Structure required'):tr('控制文件','Controls only');
        badge.textContent=kind;
    }
    function stopReader(){
        ++requestId;
        win.clearTimeout(readTimer);reading=false;
        reader?.terminate();reader=null;
    }
    function invalidateFrame(){
        checks.changedFrame();
        relaxedHistory.length=0;undoRelax.hidden=true;
        selected=null;
        estimates.replaceChildren();estimates.hidden=true;
        sourceIssue=null;
        delete drafts.get('lammps').masses;
        unitNotice=null;
    }
    function setSource(next){
        stopReader();invalidateFrame();
        source=next;ordinal.value=1;filename='';
        if(next)try{selected=inputFrame(next,1);}catch(e){sourceIssue=()=>describe(e);}
        paint();
    }
    function requestFrame(file,advance=false){
        if(file){
            stopReader();
            source={name:file.name,count:0};ordinal.value=1;filename='';
        }
        invalidateFrame();
        const id=++requestId,index=ordinal.valueAsNumber;
        const current=()=>id===requestId&&stillOpen();
        const fail=(e,keepIndex=false)=>{
            if(!current())return;
            if(!keepIndex){stopReader();source.count=0;}
            win.clearTimeout(readTimer);reading=false;
            sourceIssue=()=>tr('无法载入“','Could not load “')+source.name+tr('”。','”. ')+inputSourceDetail(describe(e),tr).slice(0,360);
            paint();
            if(file)sourceError.scrollIntoView({block:'nearest'});
        };
        win.clearTimeout(readTimer);
        try{
            if(file){
                inputFormat(file.name);
                if(!file.size)return fail({zh:'文件为空，请选择包含原子坐标的文件。',en:'The file is empty. Choose a file with atomic coordinates.'});
                if(file.size>maxBytes)return fail({zh:'文件超过 32 MiB，请用结构工作台打开。',en:'Over 32 MiB. Use the structure workbench.'});
                reader=new win.Worker(new URL('./input-source-worker.mjs',import.meta.url),{type:'module'});
            }else if(!Number.isSafeInteger(index)||index<1||index>source.count){
                fail({zh:'请选择有效的轨迹帧。',en:'Choose a valid trajectory frame.'},true);return;
            }
            reading=true;paint();
            reader.onmessage=({data})=>{
                if(!current()||data.id!==id)return;
                if(data.error){
                    source.count=data.count||0;
                    fail(data.error,source.count>1);return;
                }
                win.clearTimeout(readTimer);reading=false;
                selected=data.selected;source.count=selected.count;
                if(source.count===1)stopReader();
                paint();
                if(!file)return;
                if(source.count>1)ordinal.focus();
                else if(potentialOnly){energy.focus();energy.click();}
                else if(advance)void openFull();
            };
            reader.onerror=reader.onmessageerror=e=>{
                e.preventDefault();
                fail({zh:'结构解析中断，请重选文件或用结构工作台打开。',en:'Parsing stopped. Try again or use the structure workbench.'});
            };
            readTimer=win.setTimeout(()=>fail({zh:'读取超时，请检查文件或用结构工作台打开。',
                en:'Reading timed out. Check the file or use the structure workbench.'}),30000);
            reader.postMessage({id,file,ordinal:index});
        }catch(e){fail(e);}
    }
    ordinal.oninput=()=>requestFrame();
    let continueAfterPick=false;
    filePicker.oncancel=()=>{continueAfterPick=false;};
    choose.onclick=()=>{continueAfterPick=false;filePicker.click();};
    filePicker.onchange=()=>{
        const f=filePicker.files[0],advance=continueAfterPick;
        continueAfterPick=false;
        filePicker.value='';
        if(!f||busy)return;
        requestFrame(f,advance);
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
            node.value=hints.masses;node.focus();node.oninput();
        },'small');
        apply.disabled=!hints?.masses;node.placeholder=hints?.masses||'';
        node.oninput=()=>{v.masses=node.value;updateUnitNotice();refresh();};
        row.append(field(tr('按类型填写质量 · g/mol','Mass by type · g/mol'),node),apply);
        mass.append(row,el('p','is-sub',hints?.elements?tr('类型顺序 · ','Type order · ')+hints.elements:
            tr('请核对原子类型与质量。','Check atom types and masses.')));
    }
    const unitNote=el('p');
    function updateUnitNotice(){
        unitNote.textContent=!unitNotice?tr('各单位制分别记住参数，不自动换算。','Settings are separate for each style. No automatic conversion.'):
            (unitNotice.restored?tr('已恢复该单位制的参数。','Restored settings for this style. '):
                tr('已载入该单位制的起始参数。','Loaded defaults for this style. '))+
            tr('未自动换算，请核对势参数。','No automatic conversion. Check pair parameters.')+
            (unitNotice.checkMass&&!draft().masses?.trim()?tr('请重新确认质量。',' Confirm masses again.'):'');
    }
    let sections;
    const expanded=new Map();
    function paint(languageChange=false){
        if(potentialOnly){syncSource();return;}
        const v=draft(),specs=fieldSpec(engine,v,tr);
        settingsTitle.textContent=engines[engine]+tr(' · 常用设置',' · Common settings');
        subtitle.textContent={cp2k:'9.1 · Quickstep / GPW · PBE',vasp:'5.4.4 · ISPIN 1 · ISMEAR 0',
            lammps:tr('LJ 演示 · 所有类型对共用参数','LJ example · Shared pair parameters')}[engine];
        unitBox.hidden=engine!=='lammps';
        if(!unitBox.hidden){
            unitBox.replaceChildren(el('strong','',unitSummary(v.units,tr)),el('p','',unitGuide(v.units,tr)));
            updateUnitNotice();
            unitBox.append(unitNote);
            const md=['nve','nvt','npt'].includes(v.job);
            if(selected?.frame.velocitySource==='vasp')unitBox.append(el('p','',md?
                tr('快速生成不沿用 VASP 速度。需要沿用时，请在详细设置选择「换算并沿用」。','Quick generation omits VASP velocities. Select Convert and use in the full editor to reuse them.'):
                tr('快速生成不沿用 VASP 速度。','Quick generation omits VASP velocities.')));
            else if(selected?.frame.cp2kVelocityUnit||selected?.frame.velocitySource==='cp2k')unitBox.append(el('p','',md?
                tr('默认不沿用 CP2K 初速度。如需使用，请在详细设置选择「换算并沿用」。','CP2K velocities are omitted by default. Choose Convert and use in the full editor to reuse them.'):
                tr('默认不沿用 CP2K 初速度。','CP2K velocities are omitted by default.')));
            else if(selected?.frame.atoms.some(a=>a.velocity!=null))unitBox.append(el('p','is-error',
                tr('请确认源速度单位为 ','Verify source velocities in ')+lammpsInputUnits[v.units].velocity+tr('，未做自动换算。','. Values are not rescaled.')));
        }
        engineButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(inputEngines[i]===engine)));
        for(const group of grid.querySelectorAll('[data-input-group]'))expanded.set(group.dataset.inputGroup,group.open);
        grid.replaceChildren();
        sections=inputSections(doc,tr);
        const layout=quickSections(engine,v,tr),advancedFields=new Map();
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
                    unitNotice={restored:unitProfiles.has(next),checkMass:!!v.masses?.trim()||!!unitNotice?.checkMass};
                    const profile=unitProfiles.get(next)||lammpsDefaults(v.job,next);
                    for(const k of keys)v[k]=profile[k];
                    delete v.masses;
                }
                if(key==='job'&&engine==='vasp'){
                    const from=['nvt','nve'].includes(v.job),to=['nvt','nve'].includes(node.value);
                    if(from!==to)v.nsw=to?1000:100;
                }
                v[key]=node.value;
                if(['units','job','run','ensemble'].includes(key)){
                    const variant=doc.activeElement?.closest('.calc-task-detail');
                    paint();
                    const focus=variant?'.calc-task-detail:not([hidden]) [data-rs]':
                        key==='job'||key==='run'?'.calc-task-trigger':'[data-rs="'+key+'"]';
                    grid.querySelector(focus)?.focus({preventScroll:true});
                }else refresh();
            };
            else node.oninput=()=>{v[key]=node.value;refresh();};
            const wrap=field(label,node);
            if(key==='job'||key==='run'){
                const picker=bindTaskPicker(ui,node,{prefix:'start-'+engine,sections:quickTasks[engine],
                    variants:quickVariants[engine],memory:taskMemory.get(engine),
                    title:[engines[engine]+' 计算任务',engines[engine]+' calculations']});
                grid.append(wrap,picker.detail);
                continue;
            }
            if(engine==='lammps'&&['pressure','dt'].includes(key))
                withUnitEquivalent(wrap,node,()=>v.units,key==='dt'?'time':'pressure');
            if(layout.some(([, ,keys])=>keys.includes(key)))advancedFields.set(key,wrap);
            else grid.append(wrap);
        }
        for(const [id,name,keys,summary] of layout){
            const controls=keys.map(k=>advancedFields.get(k)).filter(Boolean);
            if(!controls.length)continue;
            const group=sections.group(engine+'-'+id,name,summary,line('is-fields',...controls));
            group.open=expanded.get(group.dataset.inputGroup)??false;
            grid.append(group);
        }
        syncSource();paintMass();refresh(languageChange);
    }
    function lock(flag){
        busy=flag;
        nav.inert=settings.inert=sourceSection.inert=potentialBar.inert=recovery.inert=flag;
        close.disabled=flag&&!reading;
        enables();
    }
    function enables(){
        copy.disabled=filesMenu.disabled=saveOne.disabled=saveAll.disabled=busy||!files.length;
        preflight.disabled=busy||!files.length||!selected;
        saveOne.disabled||=!save;saveAll.disabled||=!archive;
        advanced.disabled=busy||Boolean(source&&!selected);
    }
    function labelExport(){
        saveOne.textContent=tr('保存 ','Save ')+(filename||tr('当前文件','file'));
        saveAll.textContent=tr('导出 ZIP','Export ZIP')+(files.length?' ('+files.length+')':'');
    }
    function previewFile(){
        const file=files.find(f=>f.name===filename)||files[0];
        filename=filesMenu.value=file?.name||'';
        content.value=file?.text||'';content.scrollTop=content.scrollLeft=0;
        labelExport();
        saveOne.className=files.length>1?'':'primary';
        saveAll.className=files.length>1?'primary':'';
        showAction();status.classList.remove('is-error');enables();
    }
    function cp2kFieldLabel(label){
        return ({'MD 步数':'steps','时间步长':'timestep','温度':'temperature','外压':'pressure','优化步数':'iterations','最大梯度阈值':'maxForce'})[label];
    }
    function explainError(e){
        error.textContent=describe(e);
        const normalize=s=>String(s||'').toLowerCase().replaceAll('_','');
        const label=e.message?.match(/^(.+?)必须/)?.[1];
        const key=normalize(e.field||e.cp2kField||e.subject||cp2kFieldLabel(label)||label);
        const node=[...grid.querySelectorAll('[data-rs]')].find(n=>normalize(n.dataset.rs)===key);
        if(node){
            node.setAttribute('aria-invalid','true');
            revealSetting(node);
            sections.refresh();
        }
    }
    let previewNotes;
    function refresh(languageChange=false){
        for(const node of grid.querySelectorAll('[aria-invalid]'))node.removeAttribute('aria-invalid');
        sections.refresh();
        // Keep the selected file, preview scroll position and any pending save.
        if(languageChange&&files.length){
            labelExport();
            showNotes(previewNotes);
            showAction(actionStatus);
            return;
        }
        if(!languageChange)checks.invalidate(engine);
        previewNotes=null;
        budget.show(null,engine);
        ++version;win.clearTimeout(pending);pending=null;
        files=[];filesMenu.replaceChildren();content.value=error.textContent=status.textContent='';
        labelExport();
        warnings.replaceChildren();
        const required=inputRequiresStructure(engine,draft());
        const needsSource=!selected&&(!!source||required);
        fileActions.hidden=needsSource;
        guide.textContent='';
        enables();
        recovery.hidden=true;content.hidden=false;
        if(needsSource){
            previewFile();content.hidden=true;
            if(reading)status.textContent=tr('正在读取结构…','Reading structure…');
            else{
                editFrame.hidden=!(source?.count>1);
                retry.textContent=source?tr('重新选择','Choose again'):tr('选择结构','Choose structure');
                recover.textContent=!source?create.textContent:required?tr('移除文件','Remove file'):
                    tr('移除并恢复控制文件','Remove and restore controls');
                if(!source)status.textContent=tr('添加结构后会自动预览。','The preview will appear after you add a structure.');
                else error.textContent=!editFrame.hidden?
                    tr('预览已暂停。请修改帧号或更换结构。','Preview paused. Edit the frame number or change the structure.'):
                    required?tr('预览已暂停。请更换结构，当前参数会保留。','Preview paused. Choose another structure. Your settings will be kept.'):
                    tr('预览已暂停。请更换结构，或移除文件后导出控制文件。','Preview paused. Change the structure or remove the file to export controls.');
                recovery.hidden=false;
            }
            return;
        }
        if(selected?.frame.atoms.length>2500){
            pending=win.setTimeout(render,180);status.textContent=tr('正在准备预览…','Preparing preview…');
        }else render();
    }
    function render(){
        pending=null;
        try{
            const result=generateInput(engine,draft(),selected);
            files=result.files;
            previewNotes={warnings:result.warnings,estimate:selected&&estimateInputOutput(engine,result,selected.frame.atoms.length,draft())};
            for(const f of files)filesMenu.append(new win.Option(f.name,f.name));
            showNotes(previewNotes);
        }catch(e){files=[];filesMenu.replaceChildren();explainError(e);}
        previewFile();
    }
    function showNotes({warnings:issues,estimate}){
        budget.show(estimate,engine);
        const expanded=warnings.firstElementChild?.open;
        warnings.replaceChildren();
        const extra=[];
        for(const warning of selected?.frame.warnings||[]){
            const raw=String(warning),{title,detail}=structureNotice(raw);
            extra.push(tr(detail?title+' '+detail:title,text(raw)));
        }
        for(const w of issues||[]){
            if(w==='unverified'||w.code==='ljModel')continue;
            extra.push(typeof w==='string'?(Object.hasOwn(vaspMessages,w)?tr(...vaspMessages[w]):text(w)):describe(w));
        }
        if(extra.length){
            const details=el('details');
            details.open=!!expanded;
            details.append(el('summary','',tr('运行前核对','Review before running')+' ('+extra.length+')'));
            for(const w of new Set(extra))details.append(el('p','',w));
            warnings.append(details);
        }
        guide.textContent=inputGuidance(engine,draft(),selected,tr);
    }
    filesMenu.onchange=()=>{filename=filesMenu.value;previewFile();};
    async function guarded(callback){
        if(!stillOpen()||busy)return;
        lock(true);showAction();status.classList.remove('is-error');
        try{await callback();}catch(e){if(stillOpen())showAction(()=>describe(e));}
        finally{if(stillOpen())lock(false);}
    }
    function copyFile(){
        if(!files.length)return;
        const id=version;
        return guarded(async()=>{
            try{
                await win.navigator.clipboard.writeText(content.value);
                if(stillOpen()&&id===version)showAction(()=>tr('已复制 ','Copied ')+filename);
            }catch{content.focus();content.select();showAction(()=>tr('已选中预览，按 Ctrl+C 复制。','Preview selected. Press Ctrl+C to copy.'));}
        });
    }
    function deliver(all){
        const file=files.find(f=>f.name===filename);
        if(!file||source&&!selected||pending)return;
        return guarded(async()=>{
            showAction(()=>tr('正在保存…','Saving…'));
            try{
                const result=all?await archive(engine+(selected?'-input':'-controls')+'.zip',files,engine):
                    await save(file.name,file.text);
                if(stillOpen())showAction(()=>inputSaveMessage(result,tr,{zip:all}));
            }catch(e){
                if(!stillOpen())return;
                status.classList.add('is-error');
                showAction(()=>inputSaveError(e,tr));
            }
        });
    }
    function openFull(){
        if(!selected){
            if(!source){continueAfterPick=true;filePicker.click();}
            return;
        }
        try{generateInput(engine,engine==='cp2k'?{...draft(),run:'ENERGY_FORCE'}:draft(),null);}
        catch(e){explainError(e);return;}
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
    win.addEventListener('rdt-language-change',()=>{
        if(!stillOpen())return;
        const focused=doc.activeElement;
        const fieldKey=settings.contains(focused)&&focused.dataset.rs;
        labelPanel();
        paint(true);
        if(fieldKey)settings.querySelector('[data-rs="'+fieldKey+'"]')?.focus({preventScroll:true});
    },{signal});
    panel.addEventListener('cancel',e=>{if(busy&&!reading)e.preventDefault();});
    panel.addEventListener('close',()=>{
        life.abort();stopReader();win.clearTimeout(pending);panel.remove();source=selected=null;files=[];
    },{once:true});
    labelPanel();paint();panel.showModal();(potentialOnly?choose:engineButtons[inputEngines.indexOf(engine)]).focus({preventScroll:true});
    return panel;
}
