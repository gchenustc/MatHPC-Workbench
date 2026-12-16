import {researchUI,setNote} from './research-ui.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {bindCompatibilityTip,inputLessons,mountInputGuide} from './input-guide.mjs';
import * as lammps from './lammps-project.mjs';

// LAMMPS units and fix n(h): damping times are times, not step counts.
// https://docs.lammps.org/units.html · https://docs.lammps.org/fix_nh.html
const scales={
    metal:{length:'Å',mass:'g/mol',time:'ps',energy:'eV',temp:'K',pressure:'bar'},
    real:{length:'Å',mass:'g/mol',time:'fs',energy:'kcal/mol',temp:'K',pressure:'atm'},
    lj:{length:'σ',mass:'m',time:'τ',energy:'ε',temp:'ε/kB',pressure:'ε/σ³'}
};
const perUnit=['pair','epsilon','sigma','cutoff','potential','elements','masses','bond','bondK','bondR0',
    'temperature','endTemperature','pressure','dt','tdamp','pdamp','ftol'];

// Examples are teaching material, not presets. The editor only changes values
// when a parameter is edited or an explicit fill/reset button is pressed.
function editorLessons(){
    const t=(zh,en)=>({zh,en});
    const docs=(...pages)=>pages.map(page=>'https://docs.lammps.org/'+page+'.html');
    const core=t('标准命令，无需额外编译包。','Standard command; no extra package required.');
    return [...inputLessons('lammps'),
        {id:'boundary',title:t('boundary · 周期与非周期边界','boundary · Periodicity'),
            meaning:t('p 使粒子跨面相互作用；f 固定盒面，s 随粒子伸缩，m 限制向内收缩。','p connects opposite faces. f fixes a face, s follows the atoms, and m limits inward shrinkage.'),
            system:t('面内周期、法向有真空的薄膜','Slab with in-plane periodicity and vacuum along Z'),
            example:t('法向不重复时，可从 p p f 和足够大的真空区开始，先用 run 0 检查。','For a non-repeating Z direction, try p p f with ample vacuum and inspect a run 0 first.'),
            check:t('f 不是反射墙；越界可能丢原子。不要对这一方向控压。','f is not a reflecting wall. Atoms can be lost outside the box. Avoid barostating this axis.'),
            version:core,sources:docs('boundary','fix_nh')},
        {id:'mass',title:t('mass · 类型质量','mass · Type masses'),
            meaning:t('本模板将每个类型的质量写入结构文件的 Masses 段，顺序是类型编号，不是原子行号。','The data file lists a mass per type under Masses, in type ID order rather than atom row order.'),
            system:t('两个类型的约化 Lennard-Jones 流体','Two-type reduced Lennard-Jones fluid'),
            example:t('若类型 2 的粒子质量是类型 1 的两倍，选 lj，按编号填 1 2。','For type 2 particles twice as heavy as type 1, choose lj and enter 1 2 in type order.'),
            check:t('核对势文件、同位素与约化基准；不要把 g/mol 数值直接当作约化质量。','Verify the potential, isotopes and reference mass. Do not transfer g/mol directly to reduced units.'),
            version:core,sources:docs('mass','units')},
        {id:'lj/cut',aliases:['epsilon','sigma','cutoff','ε','σ'],title:t('lj/cut · 势阱与截断','lj/cut · Well depth and cutoff'),
            meaning:t('ε 是势阱深度，σ 是势能过零距离，不是最低点距离；截断半径按长度输入。','ε is the well depth. σ is the zero crossing, not the distance at minimum energy. Enter the cutoff as a length.'),
            system:t('单组分约化 LJ 液体','Single-component reduced LJ liquid'),
            example:t('可从 lj 下 ε = 1、σ = 1、截断 2.5 起步。最低点在约 1.122 σ。','In lj units, try ε = 1, σ = 1 and cutoff = 2.5. The minimum is near 1.122 σ.'),
            check:t('再以截断 3 复查压力与能量。本模板所有类型共用一组参数，不适用于需分类型拟合的混合物。','Recheck pressure and energy at cutoff 3. This shared set of coefficients cannot represent a mixture requiring type-specific fits.'),
            version:t('基础样式。lj/cut/coul/cut 另需电荷列，单个截断值同时用于两项。','Core style. lj/cut/coul/cut additionally requires charges and uses the single cutoff for both terms.'),
            sources:docs('pair_lj','pair_lj_cut_coul')},
        {id:'bond_style harmonic',aliases:['bond_coeff','bondK','bondR0'],title:t('harmonic · 简谐键','harmonic · Bond stiffness'),
            meaning:t('势能为 K(r − r₀)²；K 已含常见的 1/2 因子。r₀ 是平衡键长。','The bond energy is K(r − r₀)². K absorbs the usual factor 1/2. r₀ is the equilibrium length.'),
            system:t('只有一种键类型的双原子模型','Diatomic model with a single bond type'),
            example:t('若参考式为 ½k(r − 1 Å)²，k = 200 kcal/(mol·Å²)，使用 real，填 K = 100、r₀ = 1。','Given ½k(r − 1 Å)² with k = 200 kcal/(mol·Å²), use real with K = 100 and r₀ = 1.'),
            check:t('伸长 0.01 Å 应使该键能增加 0.01 kcal/mol。核对键表与时间步长。','A 0.01 Å stretch should raise this bond energy by 0.01 kcal/mol. Verify connectivity and step size.'),
            version:t('需要 MOLECULE。本模板不自动猜键。','Requires MOLECULE. This template never infers bonds.'),
            rule:{packages:['MOLECULE']},sources:docs('bond_harmonic','bond_coeff')},
        {id:'minimize',aliases:['etol','ftol','maxiter','maxeval'],title:t('minimize · 收敛与停止','minimize · Convergence and stopping'),
            meaning:t('当前 CG 模板中，etol 检查相对能量变化，ftol 检查全体系力向量的二范数。达到任一停止条件即退出。','In the CG template, etol checks relative energy change; ftol checks the global force 2-norm. Any stopping condition ends the run.'),
            system:t('采用 metal 单位的定胞晶体预弛豫','Fixed-cell crystal pre-relaxation in metal units'),
            example:t('只按力判断时，可试 etol = 0、ftol = 1e-4 eV/Å，迭代上限 1000，力计算上限 10000。','For a force-only target try etol = 0 and ftol = 1e-4 eV/Å, limiting iterations to 1,000 and evaluations to 10,000.'),
            check:t('达到迭代或力计算上限不等于收敛。核对终止原因与最终力范数，再收紧阈值复算。','Hitting an iteration or evaluation limit is not convergence. Check the stopping reason and force norm, then repeat with tighter tolerances.'),
            version:core,sources:docs('minimize','min_style')},
        {id:'velocity',aliases:['seed','create'],title:t('velocity · 初始速度与种子','velocity · Initialization and seed'),
            meaning:t('新起算可按设定温度生成速度。保留已有速度时，热浴起点不等于重设瞬时动能。','A fresh run can generate velocities at a chosen temperature. With existing velocities a thermostat setpoint does not reset kinetic energy.'),
            system:t('从无速度的周期金属晶体开始 NVT','Starting NVT from a periodic metal crystal without velocities'),
            example:t('例如以 300 K 起步，种子取 4928459。此模板采用高斯分布并移除总线动量。','For example, start at 300 K with seed 4928459. This template uses Gaussian draws and removes total linear momentum.'),
            check:t('检查初温与质心漂移，用多个种子重复抽样。续算不要覆盖保存的速度。','Check the initial temperature and center-of-mass drift. Repeat with different seeds; do not overwrite velocities on restart.'),
            version:core,sources:docs('velocity','read_restart')},
        {id:'thermo',title:t('thermo · 热力学输出频率','thermo · Thermodynamic sampling'),
            meaning:t('指定常规热力学信息的输出间隔，不改变积分步长或温控强度。','Sets the thermodynamic reporting interval, not the integration step or thermostat strength.'),
            system:t('步长 0.001 ps 的金属 NVE 试算','Metal NVE trial with a 0.001 ps step'),
            example:t('间隔 100 对应每 0.1 ps 一次输出；排查起步异常可先缩短为 10。','An interval of 100 samples every 0.1 ps. Try 10 when investigating startup transients.'),
            check:t('观察总能随时间的漂移，而非只比较首尾两点；确认归一化方式。','Inspect total energy drift over time rather than just the endpoints. Check normalization.'),
            version:core,sources:docs('thermo','thermo_style')},
        {id:'dump',title:t('dump · 轨迹与存储量','dump · Trajectory size'),
            meaning:t('按步数间隔写出每个原子的数据。这里的 0 表示不生成 dump 命令。','Writes per-atom data at a step interval. In this editor 0 omits the dump command.'),
            system:t('步长 1 fs 的液体短时扩散试算','Short liquid diffusion trial at 1 fs per step'),
            example:t('每 100 步保存一帧，对应 0.1 ps。10 万步大约产生 1000 个采样间隔。','Saving every 100 steps gives 0.1 ps spacing, or about 1,000 sampling intervals over 100,000 steps.'),
            check:t('核对原子 ID 和镜像标记，估算磁盘占用；若快速运动采样不足，再缩短间隔。','Verify IDs and image flags. Estimate disk use and reduce the interval if fast motion is undersampled.'),
            version:t('使用基础 custom 文本格式，不依赖压缩插件。','Uses the built-in custom text format without compression plugins.'),
            sources:docs('dump','dump_modify')}
    ];
}

// Respond to language and tab changes in place. No writer ever receives DOM nodes,
// translated labels, paths from the source, or the contents of potential files.
export function showLammpsProject({doc,frame,api,source='',writer=lammps}){
    const ui=researchUI(doc),{win,tr,dialog,el,btn,ref,row,input,select,field}=ui;
    const name=String(source).split(/[\\/]/).pop();
    const initialUnits=Object.hasOwn(scales,frame.sourceUnits)?frame.sourceUnits:'metal';
    const anyVelocities=frame.atoms.some(atom=>atom.velocity!=null);
    const defaults=writer.lammpsDefaults('minimize',initialUnits);
    const {panel,main,actions,signal}=dialog('sc-lammps','','');
    const form=el('section','rs-card sc-box sc-form'),preview=el('section','rs-card sc-box sc-code');
    const labels=[],controls={},fields={},unitProfiles=new Map();
    let hints,project,invalid,saving=false,timer,selectedFile='',units=initialUnits;
    const copy=(zh,en)=>()=>tr(zh,en);
    function label(node,value){
        const refresh=()=>{node.textContent=typeof value==='function'?value():value;};
        labels.push(refresh);refresh();return node;
    }
    const marked=(node,key)=>ref(node,'lg-'+key);
    const button=(key,title,action,cls='plain')=>label(btn('','lg-'+key,action,cls),title);
    const note=title=>label(el('p','rs-sub'),title);
    const section=(...items)=>{const root=el('div','sc-box');root.append(...items);return root;};
    const val=k=>controls[k].value;
    const measure=(title,unit)=>()=>title()+' ('+unit(scales[units])+')';
    function version(){
        const target=tr('目标版本：','Target release: ')+(val('version').trim()||tr('未指定','unspecified'));
        return project?.minimumVersion?target+tr(' · 数据格式要求 ≥ ',' · Data layout ≥ ')+project.minimumVersion:target;
    }
    const withTip=(node,details)=>{
        bindCompatibilityTip(node,()=>version()+' · '+details(),{signal});return node;
    };
    const heading=(title,details)=>withTip(label(el('h3'),title),details);
    function entry(key,title,node){
        const f=field('',node);
        label(f.querySelector('span'),title);
        controls[key]=node;fields[key]=f;
        return f;
    }
    function menu(key,title,items,value=defaults[key]){
        const node=select('lg-'+key,items.map(i=>[i[0],i[0]]),value);
        items.forEach(([,title],i)=>label(node.options[i],title));
        return entry(key,title,node);
    }
    function literal(key,title,placeholder='',limit=120){
        const node=input('text','lg-'+key,{value:defaults[key]??'',maxLength:limit,spellcheck:false});
        if(placeholder)labels.push(()=>{node.placeholder=tr('例：','e.g. ')+placeholder;});
        return entry(key,title,node);
    }
    function number(key,title,whole=false){
        return entry(key,title,input('number','lg-'+key,{value:defaults[key],step:whole?1:'any'}));
    }
    function toggle(key,title){
        return entry(key,title,input('checkbox','lg-'+key,{checked:defaults[key]}));
    }
    const jobNames={
        minimize:copy('能量最小化','Minimization'),nve:copy('分子动力学 · NVE','Dynamics · NVE'),
        nvt:copy('恒温 · NVT','Thermostat · NVT'),npt:copy('等温等压 · NPT','Isothermal–isobaric · NPT'),
        run0:copy('单点检查 · run 0','Single point · run 0')
    };
    const job=menu('job',copy('计算任务','Calculation'),writer.lammpsJobs.map(k=>[k,jobNames[k]||k]));
    controls.job.autofocus=true;
    const unitField=menu('units',copy('单位制','Units'),[
        ['metal','metal · eV, ps'],['real','real · kcal/mol, fs'],['lj',copy('lj · 约化','lj · reduced')]
    ],initialUnits);
    const axes=['x','y','z'];
    const boundaries=axes.map((axis,i)=>menu(axis,axis.toUpperCase(),[
        ['p',copy('p · 周期','p · Periodic')],['f',copy('f · 固定','f · Fixed')],
        ['s',copy('s · 收缩','s · Shrink-wrap')],['m',copy('m · 限制收缩','m · Shrink-wrap, min')]
    ],frame.pbc?.[i]===false?'f':'p'));
    const typeList=marked(el('p','rs-sub'),'types');
    const massHint=button('use-masses',copy('填入参考质量','Use mass hints'),()=>useHint('masses'));
    const elementHint=button('use-elements',copy('按类型填元素','Use type order'),()=>useHint('elements'));
    const structure=section(
        heading(copy('结构与边界','Structure & boundaries'),copy('atom_style 与结构文件一致；分子拓扑需要 MOLECULE。','atom_style follows the data file. Molecular topology requires MOLECULE.')),
        note(copy('控制脚本通过 read_data 读取独立结构。切换单位制会恢复该单位下的参数，不换算原始坐标。','The script reads a separate structure with read_data. Switching units restores a separate set of values, without rescaling coordinates.')),
        row(...boundaries),typeList,
        literal('masses',measure(copy('按类型填质量','Masses by type'),u=>u.mass),'',100000),row(massHint),
        note(copy('留空时使用结构已有的质量。若缺少质量，请按类型编号顺序空格分隔填写；采用参考值前须核对同位素和力场。','Leave blank to use existing masses. Supply missing values in type order, separated by spaces. Check isotopes and force-field masses before using hints.')),
        heading(copy('目标程序','Target executable'),copy('编译包不代表已加载外部插件。','A compiled package does not prove an external plugin has loaded.')),
        row(literal('version',copy('发行日期','Release date'),'22Jul2025',32),literal('packages',copy('可用编译包','Installed packages'),'MANYBODY MOLECULE',4096)),
        note(copy('参照目标程序 lmp -help，填写日期和包名列表。留空代表未核实；明确没有编译包请填 none。','Use the target lmp -help release date and package list. Blank means unverified; type none only for a known empty list.')));
    const pairs=['lj/cut','lj/cut/coul/cut','eam/alloy','tersoff','sw'];
    const pairTip=()=>val('pair')+' · '+(val('pair').startsWith('lj/')?
        tr('基础样式。截断库仑项需要含电荷的原子样式。','Core style. Truncated Coulomb needs an atom style with charge.'):
        tr('需要 MANYBODY 和匹配的外部势文件；此模板限定 metal。','Requires MANYBODY and a matching external potential. This preset uses metal only.'));
    const pair=menu('pair',copy('相互作用','Interaction'),pairs.map(v=>[v,v]));
    const lj=section(
        row(number('epsilon',measure(()=> 'ε',u=>u.energy)),number('sigma',measure(()=> 'σ',u=>u.length)),
            number('cutoff',measure(copy('截断半径','Cutoff'),u=>u.length))),
        note(copy('所有类型共用同一组 LJ 系数。示例值仅供试算，不代表真实材料的参数。','One LJ parameter set is shared across types. Example values are not a material model.')));
    const coul=note(copy('库仑项与 LJ 项使用相同截断半径，不含长程求和，不能代替长程静电模型。','Both terms use the same cutoff. This truncated model does not include long-range electrostatics.'));
    const many=section(
        literal('potential',copy('外部势文件名（不含路径）','External potential filename (no path)')),
        literal('elements',copy('按类型编号填写元素','Elements by type ID'),'',100000),row(elementHint),
        note(copy('按类型顺序填写，以空格分隔。ZIP 不含势文件，请自行将单位匹配的势文件放在运行目录。','Separate symbols with spaces in type order. Supply the potential in the run directory with matching units. It is not in the ZIP.')));
    const pairTitle=heading(()=> 'pair_style · '+val('pair'),pairTip);
    const force=section(pairTitle,pair,lj,coul,many,
        heading(()=> 'bond_style',copy('harmonic 需要 MOLECULE 和一种键类型。','harmonic requires MOLECULE and one bond type.')),
        menu('bond',copy('键相互作用','Bond model'),[['none',copy('无','None')],['harmonic','harmonic']]),
        row(number('bondK',measure(()=> 'K',u=>u.energy+'/'+u.length+'²')),number('bondR0',measure(()=> 'r₀',u=>u.length))));
    const minimize=section(
        heading(copy('最小化停止条件','Minimization criteria'),copy('使用内置 minimize 命令。','Uses the built-in minimize command.')),
        row(number('etol',copy('相对能量容差','Relative energy tolerance')),number('ftol',measure(copy('力容差','Force tolerance'),u=>u.energy+'/'+u.length))),
        row(number('maxiter',copy('最大迭代数','Iteration limit'),true),number('maxeval',copy('最大力计算次数','Force evaluation limit'),true)));
    const dynamics=section(
        heading(copy('积分与系综','Integration & ensemble'),copy('基础积分样式。等压模板要求三个控压方向均为周期边界。','Core integration styles. Isotropic NPT requires all three axes to be periodic.')),
        row(number('dt',measure(copy('时间步长','Time step'),u=>u.time)),number('steps',copy('积分步数','Steps'),true)),
        menu('velocity',copy('初始速度','Initial velocities'),[['auto',copy('自动：无速度时生成，已有时保留','Auto: create if absent, otherwise keep')],['keep',copy('保留已有速度','Keep existing')],['create',copy('重新生成速度','Create new')]]),
        row(number('temperature',measure(copy('初始温度','Initial temperature'),u=>u.temp)),number('endTemperature',measure(copy('目标温度','Target temperature'),u=>u.temp))),
        row(number('seed',copy('随机种子','Random seed'),true),number('tdamp',measure(()=> 'Tdamp',u=>u.time))),
        row(number('pressure',measure(copy('目标压强','Target pressure'),u=>u.pressure)),number('pdamp',measure(()=> 'Pdamp',u=>u.time))));
    const damping=marked(el('p','rs-sub'),'damping');
    const retime=button('retime',copy('应用阻尼起点','Use damping estimates'),()=>{
        const dt=controls.dt.valueAsNumber;
        if(!(dt>0&&Number.isFinite(dt*1000)))return;
        controls.tdamp.value=nice(100*dt);
        if(val('job')==='npt')controls.pdamp.value=nice(1000*dt);
        edit();
    });
    dynamics.append(damping,row(retime));
    const single=note(copy('run 0 计算当前构型的能量与力，不推进时间。','run 0 evaluates the current configuration without advancing time.'));
    const checkpoints=note(copy('轨迹间隔设为正整数后可选坐标、速度和力。轨迹或重启间隔为 0 时关闭对应输出。启用重启后，ZIP 另含续算脚本。','Set a positive trajectory interval to choose coordinates, velocities and forces. Set trajectory or restart to 0 to disable it. Enabling restart adds a continuation script to the ZIP.'));
    const thermoOptions=el('div','ig-output-group');
    thermoOptions.append(label(el('strong','ig-output-title'),copy('热力学附加列','Additional thermo columns')),
        row(toggle('thermoCell',copy('盒长与倾斜量','Box lengths and tilts')),
            toggle('thermoPressureTensor',copy('压力张量','Pressure tensor'))));
    const dumpOptions=marked(el('div','ig-output-group'),'dump-options');
    dumpOptions.append(menu('dumpCoords',copy('轨迹坐标','Trajectory coordinates'),[
        ['wrapped',copy('折回坐标与镜像标记 (x y z + ix iy iz)','Wrapped + images (x y z + ix iy iz)')],
        ['unwrapped',copy('展开坐标 (xu yu zu)','Unwrapped (xu yu zu)')]]),
        row(toggle('dumpVelocity',copy('速度 (vx vy vz)','Velocity (vx vy vz)')),
            toggle('dumpForce',copy('力 (fx fy fz)','Force (fx fy fz)'))));
    const run=section(single,minimize,dynamics,
        heading(copy('输出间隔（步）','Output intervals (steps)'),copy('使用基础 thermo、dump 与 restart 命令。','Uses built-in thermo, dump and restart commands.')),
        row(number('thermo',copy('热力学','Thermo'),true),number('dump',copy('轨迹','Trajectory'),true),number('restart',copy('重启','Restart'),true)),checkpoints,
        thermoOptions,dumpOptions);
    const learn=section();
    const pages=[
        ['structure',copy('结构与版本','Structure & version'),structure],
        ['force',copy('力场','Force field'),force],
        ['run',copy('计算与输出','Run & output'),run],
        ['learn',copy('参数教学','Parameter guide'),learn]
    ];
    const profile={
        engine:'lammps',
        get version(){return val('version');},
        get packages(){return val('packages').split(/[,\s]+/).filter(Boolean);},
        get complete(){return {packages:!!val('packages').trim()};}
    };
    const learnPanel=mountInputGuide({doc,root:learn,engine:'lammps',lessons:editorLessons(),tr,signal,profile,onLocate:id=>{
        const k=({atom_style:'masses',read_data:'masses',pair_style:'pair',timestep:'dt',
            'fix nvt':'tdamp','fix npt':'pdamp',read_restart:'restart',boundary:'x',mass:'masses',
            'lj/cut':lj.hidden?'pair':'epsilon','bond_style harmonic':val('bond')==='harmonic'?'bondK':'bond',minimize:'etol'})[id]||id;
        if(controls[k])locate(k);
    }});
    const tabs=mountPaneTabs(form,'',pages.map(([,title,pane])=>({name:title(),pane})),{
        onSelect:index=>{
            pages.forEach(([,,pane],i)=>pane.hidden=i!==index);
            form.scrollTop=0;
            if(!learn.hidden)learnPanel.refresh();
        }
    });
    pages.forEach(([id,title],i)=>label(marked(tabs.tablist.children[i],'tab-'+id),title));
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    const status=marked(el('p','rs-note'),'notice'),goto=button('locate',copy('定位问题','Locate issue'),()=>locate(invalid));
    status.id=tabs.tablist.firstElementChild.id+'-notice';status.setAttribute('role','status');
    const diagnostic=row(status,goto);
    const file=select('lg-file',[]),output=marked(el('textarea','sc-preview'),'preview');
    output.readOnly=true;output.spellcheck=false;output.wrap='off';
    const fileField=field('',file);label(fileField.firstElementChild,copy('预览文件','Preview file'));
    const meta=marked(el('span','rs-sub'),'meta'),warnings=marked(el('ul','sc-tips'),'warnings');
    const plan=marked(el('section','ig-output-summary'),'output-plan');
    const delivery=marked(el('p','rs-note'),'delivery');delivery.setAttribute('role','status');
    const save=button('save',copy('保存项目 ZIP','Save project ZIP'),send,'primary');
    actions.prepend(save);
    const reset=button('reset',copy('重置参数','Reset settings'),()=>{
        const start=writer.lammpsDefaults(val('job'),units);
        for(const [key,value] of Object.entries(start)){
            const node=controls[key];
            if(node&&!['units','job','version','packages'].includes(key)){
                if(node.type==='checkbox')node.checked=value;
                else node.value=value;
            }
        }
        axes.forEach((a,i)=>controls[a].value=frame.pbc?.[i]===false?'f':'p');
        edit();
    });
    const jump=button('show',copy('查看预览','Go to preview'),()=>file.focus());
    form.prepend(row(job,unitField));
    form.append(...pages.map(p=>p[2]),row(reset,jump));
    preview.append(row(fileField,meta),output,plan,warnings,delivery,
        note(copy('仅保存到本机。ZIP 包含分开的控制脚本与结构数据，不会修改原结构或提交作业。','Local ZIP only. Control scripts and structure data stay separate. No structure edits or job submission.')));
    main.append(form,preview);
    const title=panel.querySelector('h2');
    title.parentElement.append(diagnostic);
    withTip(title,()=>pairTip()+((val('bond')==='harmonic'||project?.requiredPackages?.includes('MOLECULE'))?' · MOLECULE':''));
    function refreshLabels(){
        labels.forEach(refresh=>refresh());
        title.textContent=tr('生成 LAMMPS 输入','LAMMPS input generator');
        title.nextElementSibling.textContent=(name?name+' · ':'')+frame.atoms.length+tr(' 个原子',' atoms');
        panel.setAttribute('aria-label',title.textContent);
        actions.querySelector('[data-rs=close]').textContent=tr('关闭','Close');
        tabs.tablist.setAttribute('aria-label',tr('输入参数','Input settings'));
        output.setAttribute('aria-label',tr('文件内容预览','File preview'));
    }
    function locate(key){
        const target=fields[key]?.hidden?controls.job:controls[key];
        if(!target)return;
        tabs.reveal(target);
        const visible=target.closest('[hidden]')?controls.job:target;
        visible.focus();visible.scrollIntoView({block:'nearest'});
    }
    function refreshTypes(){
        hints=null;
        try{hints=writer.lammpsTypeHints(frame,units);}catch{/* The writer reports validation failures. */}
        const groups=hints?.groups||[];
        const summary=groups.slice(0,12).map(g=>g.id+': '+(g.symbol||'?')).join(' · ');
        typeList.textContent=hints?'atom_style '+hints.style+' · '+summary+(groups.length>12?' …':''):'';
        massHint.disabled=!hints?.masses;elementHint.disabled=!hints?.elements;
        controls.masses.placeholder=hints?.masses?.slice(0,128)||'';
        controls.elements.placeholder=hints?.elements?.slice(0,128)||'';
    }
    function useHint(key){
        if(!hints?.[key])return;
        controls[key].value=hints[key];edit();controls[key].focus();
    }
    function changeUnits(){
        if(val('units')===units)return;
        unitProfiles.set(units,Object.fromEntries(perUnit.map(key=>[key,val(key)])));
        units=val('units');
        const settings=unitProfiles.get(units)||writer.lammpsDefaults(val('job'),units);
        for(const key of perUnit)controls[key].value=settings[key];
        refreshTypes();
    }
    function nice(x){return String(Number(x.toPrecision(8)));}
    function layout(){
        const job=val('job'),pair=val('pair'),isLJ=pair.startsWith('lj/'),md=['nve','nvt','npt'].includes(job);
        const npt=job==='npt',thermostat=npt||job==='nvt',harmonic=val('bond')==='harmonic';
        const create=val('velocity')==='create'||val('velocity')==='auto'&&!anyVelocities;
        for(const [key,visible] of Object.entries({
            bondK:harmonic,bondR0:harmonic,pressure:npt,pdamp:npt,endTemperature:thermostat,tdamp:thermostat,
            dump:md,restart:md,seed:create,temperature:thermostat||create
        }))fields[key].hidden=!visible;
        lj.hidden=!isLJ;coul.hidden=pair!=='lj/cut/coul/cut';many.hidden=isLJ;
        single.hidden=job!=='run0';minimize.hidden=job!=='minimize';dynamics.hidden=checkpoints.hidden=!md;
        dumpOptions.hidden=!md||!(controls.dump.valueAsNumber>0);
        damping.hidden=retime.hidden=!thermostat;
        const dt=controls.dt.valueAsNumber;
        retime.disabled=!(dt>0&&Number.isFinite(dt*1000));
        damping.textContent=retime.disabled?'':tr('试算起点（时间，不是步数）：','Trial damping times, not step counts: ')+
            'Tdamp ≈ 100 Δt = '+nice(dt*100)+' '+scales[units].time+(npt?' · Pdamp ≈ 1000 Δt = '+nice(dt*1000)+' '+scales[units].time:'');
        pairTitle.textContent='pair_style · '+pair;
    }
    function settings(){
        const v=Object.fromEntries(Object.entries(controls).filter(([k])=>!axes.includes(k))
            .map(([k,node])=>[k,node.type==='checkbox'?node.checked:node.value]));
        v.boundary=axes.map(val).join(' ');
        if(dynamics.hidden)v.dump=v.restart=0;
        return v;
    }
    function showFile(){
        const value=project?.files.find(f=>f.name===file.value);
        if(value)selectedFile=value.name;
        output.value=value?.text||'';
        output.scrollTop=output.scrollLeft=0;
        meta.textContent=value?project.style+' · '+project.files.length+tr(' 个文件',' files'):'';
    }
    // Use the validated plan, not the controls: inactive settings are retained
    // for editing but must not promise files or fields that won't be written.
    function showPlan({files,external,outputSchedule:s}){
        const code=t=>el('code','ig-output-code',t);
        const hint=(zh,en)=>el('p','ig-output-note',tr(zh,en));
        function group(id,zh,en,...items){
            const block=marked(el('section','ig-output-group'),'output-'+id);
            block.append(el('h3','ig-output-title',tr(zh,en)),...items);
            return block;
        }
        const inputs=el('div','ig-output-grid');
        inputs.append(group('zip','将导出到 ZIP','Included in ZIP',code(files.map(f=>f.name).join(' · '))),
            group('external','需自备 · 不打包','Supply separately',external.length?
                code(external.join(' · ')):hint('无需外部势文件','No external potential file needed.')));
        const interval=n=>tr('每 '+n+' 步',n===1?'every step':'every '+n+' steps');
        const sampling=val('job')==='run0'?tr('单点，不推进时间','single point, no time evolution'):
            val('job')==='minimize'?tr('每 '+s.thermo+' 次迭代',s.thermo===1?'every iteration':'every '+s.thermo+' iterations'):interval(s.thermo);
        const aliases={pe:'PotEng',ke:'KinEng',etotal:'TotEng',vol:'Volume'};
        const header=s.thermoColumns.map(k=>aliases[k]||k[0].toUpperCase()+k.slice(1)).join(' ');
        const runtime=group('runtime','预计运行输出 · 不打包','Expected after running · not bundled',
            hint('按默认日志名列示，未实际运行。','Default log name shown. No simulation was run.'),
            code('log.lammps · '+sampling),code('thermo_style custom '+s.thermoColumns.join(' ')),
            hint('日志表头示例，实际列名可能不同。可用多步日志绘制热力学曲线。',
                'Sample log header below; labels may vary. Use multi-step logs for thermo curves.'),code(header));
        if(s.thermoColumns.includes('xy'))runtime.append(
            hint('斜盒的 lx、ly、lz 不一定等于晶格矢量的模长，需结合倾斜量。','For tilted boxes, use tilt factors with lx, ly and lz to determine lattice lengths.'));
        if(s.dump){
            runtime.append(code(s.dumpFiles.join(' · ')+' · '+interval(s.dump)),
                code('ITEM: ATOMS '+s.dumpColumns.join(' ')),
                hint('轨迹可用于 RDF、MSD。核对类型映射、原子 ID、单位、帧间隔和周期边界；最后一帧不一定是末步。',
                    'For RDF and MSD, check type mapping, IDs, units, frame spacing and periodicity. The last frame may precede the final step.'),
                s.dumpColumns.includes('xu')?
                    hint('坐标已展开，勿再次展开。变胞时检查晶胞形变对位移的影响。',
                        'Coordinates are already unwrapped. With changing cells, check deformation effects on displacements.'):
                    hint('位移分析需核对镜像标记和逐帧晶胞；斜盒不可按正交盒展开。',
                        'Check image flags and per-frame cells for displacement analysis. Do not unwrap a tilted box as orthogonal.'));
        }else if(!dynamics.hidden)runtime.append(hint('轨迹已关闭，不生成 dump。','Trajectory disabled. No dump will be written.'));
        if(s.restart)runtime.append(code(s.restartFiles[0]+' · '+interval(s.restart)),
            code(s.restartFiles.slice(1).join(' · ')),
            hint('达到间隔才写周期重启文件。完成后用 restart.final 和 in.continue 续算，才会有续算输出。重启文件不是轨迹。',
                'Periodic restarts require reaching a scheduled step. Continuation outputs require running in.continue with restart.final. Restarts are not trajectories.'));
        plan.append(inputs,runtime);plan.hidden=false;
    }
    function display(error){
        return (ui.english?error?.en:error?.zh)||ui.text(error?.message||error?.code||String(error));
    }
    function invalidate(){
        project=undefined;save.disabled=file.disabled=jump.disabled=true;
        if(invalid){
            controls[invalid].removeAttribute('aria-invalid');
            controls[invalid].removeAttribute('aria-describedby');
        }
        invalid=undefined;goto.hidden=true;
        plan.replaceChildren();plan.hidden=true;
        file.replaceChildren();warnings.replaceChildren();warnings.hidden=true;showFile();
        setNote(status,'');setNote(delivery,'');diagnostic.hidden=true;
    }
    function render(){
        if(signal.aborted)return;
        try{
            const result=writer.buildLammpsProject(frame,settings());
            for(const f of result.files)file.append(new win.Option(f.name,f.name));
            if(result.files.some(f=>f.name===selectedFile))file.value=selectedFile;
            const entries=[...(result.warnings||[]).map(display)];
            if(result.requiredPackages?.length)entries.push(tr('所需编译包：','Required packages: ')+result.requiredPackages.join(', '));
            showPlan(result);
            for(const line of entries)warnings.append(el('li','',line));
            warnings.hidden=!entries.length;
            project=result;file.disabled=jump.disabled=false;
            showFile();
            if(typeof api?.archive!=='function'){
                setNote(status,tr('当前入口只能预览，未启用本机 ZIP 保存。','Preview only. Local ZIP saving is unavailable here.'),true);
                diagnostic.hidden=false;
            }else save.disabled=saving;
        }catch(error){
            invalidate();
            const key=error.field||error.subject||error.issue;
            invalid=key==='boundary'?axes.find(axis=>val(axis)!=='p')||'x':Object.hasOwn(controls,key)?key:undefined;
            if(invalid){
                controls[invalid].setAttribute('aria-invalid','true');
                controls[invalid].setAttribute('aria-describedby',status.id);
                goto.hidden=false;
            }
            diagnostic.hidden=false;setNote(status,display(error),true);
        }
    }
    function edit(){
        clearTimeout(timer);invalidate();layout();
        if(frame.atoms.length<2500)return render();
        setNote(status,tr('正在更新预览…','Updating preview…'));diagnostic.hidden=false;
        timer=setTimeout(()=>{setNote(status,'');diagnostic.hidden=true;render();},200);
    }
    async function send(){
        if(!project||save.disabled||saving)return;
        const current=project,base=name.replace(/\.[^.]*$/,'').replace(/[^\w.-]/g,'_').slice(0,52);
        saving=save.disabled=form.inert=true;
        try{
            const reply=await api.archive((base||'structure')+'-lammps-'+val('job')+'.zip',current.files,'lammps');
            if(!signal.aborted)setNote(delivery,reply?.cancelled?tr('已取消。','Cancelled.'):tr('已保存本机 ZIP。','Local ZIP saved.'));
        }catch(e){if(!signal.aborted)setNote(delivery,display(e),true);}
        finally{saving=form.inert=false;save.disabled=!project||!api?.archive;}
    }
    for(const [key,node] of Object.entries(controls)){
        node.addEventListener(node.tagName==='SELECT'?'change':'input',()=>{
            if(key==='units'){changeUnits();refreshLabels();}
            edit();
        });
    }
    file.onchange=showFile;
    win.addEventListener('rdt-language-change',()=>{refreshLabels();edit();},{signal});
    refreshLabels();refreshTypes();edit();panel.showModal();
    return panel;
}
