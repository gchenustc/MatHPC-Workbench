import {mountOperationPreflight} from './operation-preflight.mjs';
import {vaspDefaults,vaspJobs,speciesPlan,potcarInfo,buildVaspProject,reviewPotentials} from './vasp-project.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {readScienceFile} from './science-file.mjs';

export function showVaspProject({doc,api,frame,basis,source,precision}){
    const ui=researchUI(doc),{dialog,el,btn,row,tr,ref,field,input,select,text}=ui;
    const {panel,main,actions,signal}=dialog('sc-vasp',tr('生成 VASP 输入','VASP input generator'),
        'VASP 5.4.4 · '+source+' · '+frame.atoms.length+tr(' 个原子',' atoms'));
    const jobs=[tr('静态自洽','Static SCF'),tr('原子位置优化','Relax positions'),tr('变胞与外压优化','Relax cell at pressure'),
        tr('分子动力学 · NVT','Molecular dynamics · NVT'),tr('分子动力学 · NVE','Molecular dynamics · NVE'),
        tr('态密度 · DOS','Density of states'),tr('非自洽能带','Non-SCF bands'),tr('有限差分 · Γ 点声子','Finite differences · Γ phonons')];
    const msg={
        integer:tr('请输入范围内的整数','Enter an integer in range'),number:tr('请输入有效数值并核对范围','Check the value and range'),
        invalidOption:tr('选项不适用于此任务','Unsupported setting for this task'),system:tr('标题限 80 字符，不可含注释符、分号或换行。','Use up to 80 characters without comment delimiters, semicolons or line breaks.'),
        cell:tr('请先为当前结构设置晶胞。','Set a cell for this structure first.'),units:tr('请先确认长度单位为 Å。','Verify the length unit is Å.'),
        periodic:tr('请先核对三维周期设置与真空层。','Check 3D periodicity and vacuum spacing.'),
        basis:tr('此原子的笛卡尔约束不能准确转换为晶格约束。请在原子表中核实。原子','Cartesian constraints cannot be expressed in direct coordinates for atom'),
        flags:tr('约束不完整，原子','Incomplete constraint at atom'),unknown:tr('请映射元素，原子','Map the element at atom'),
        mesh:tr('填写三个方向的网格。','Enter all three mesh dimensions.'),
        linePairs:tr('请为每段路径输入两个端点，每个端点一行。','Provide two lines per path segment, one per endpoint.'),
        line:tr('路径坐标或重复端点有误，行','Invalid path or repeated endpoint on line'),
        potcar:tr('POTCAR 数据段不完整，或 TITEL、VRHFIN 与 ENMAX 不匹配。','Incomplete POTCAR or inconsistent TITEL, VRHFIN and ENMAX.'),
        family:tr('检测到不同的势库，请核实 POTCAR。','Potential families differ. Verify POTCAR.'),
        order:tr('POTCAR 元素序列与 POSCAR 不符。','POTCAR and POSCAR element sequences differ.'),
        extra:tr('附加参数应每行一个 TAG = VALUE。','Use one TAG = VALUE per line.'),
        duplicate:tr('附加参数重复定义','Duplicate INCAR tag'),reserved:tr('此参数由模板控制或需要专用设置','Tag managed by a preset or requiring a dedicated setup'),
        plusU:tr('请按元素顺序完整填写 LDAUL、LDAUU 和 LDAUJ。','Set LDAUL, LDAUU and LDAUJ in species order.'),
        hybrid:tr('当前固定电荷路径模板不支持杂化泛函。','This fixed-density path does not support hybrids.'),
        tetra:tr('四面体法需要合适的网格。当前任务或点数不适用。','Tetrahedron integration needs a suitable mesh. Check task and k-point count.'),
        mag:tr('请输入初始磁矩','Enter initial moment'),phononFixed:tr('此 Γ 点模板要求无固定原子。','This Γ-point preset requires free atoms.'),
        newBoundary:tr('生成文件使用三维周期，核对隔离方向的真空厚度。','3D periodicity enabled for export. Verify vacuum thickness.'),
        origin:tr('已平移到零原点。','Positions shifted to zero origin.'),handedness:tr('已反转第三个晶格矢量以保持右手系。','Reversed the third vector for a right-handed cell.'),
        grouped:tr('已按首现顺序合并元素，原子行号对照见 CHECKLIST。','Grouped by first element occurrence. See CHECKLIST for row mapping.'),
        mapped:tr('部分固定方向已换算到晶格基底。','Partial constraints mapped to lattice directions.'),
        velocity:tr('未写入速度，本项目不用于精确续算。','Velocities omitted. This is a fresh setup.'),
        attributes:tr('结构上的电荷和磁矩不会自动写入 INCAR。','Site charges and measured moments are not initial INCAR settings.'),
        unverified:tr('未核对 POTCAR，运行前请按清单补齐并验证。','POTCAR not checked. Supply and verify it before running.'),
        lowCutoff:tr('ENCUT 小于最大 ENMAX，建议提高并测试收敛。','ENCUT is below the highest ENMAX. Increase and test convergence.'),
        cellCutoff:tr('请考虑用 1.3 × 最大 ENMAX 起步，复核 Pulay 应力。','Consider 1.3 × maximum ENMAX initially. Check Pulay stress.'),
        shift:tr('偶数 Monkhorst–Pack 网格有偏移。核对晶格对称性。','Even Monkhorst–Pack meshes are shifted. Check lattice symmetry.'),
        dense:tr('k 点总数较大，请复核资源需求。','Large k mesh. Check resource requirements.'),
        charge:tr('需提供相同结构及参数的自洽 CHGCAR，核对 LMAXMIX 和倒易基底。','Supply a matching SCF CHGCAR. Check LMAXMIX and the reciprocal basis.'),
        md:tr('新起算。请核对系综、初速度、时间步长与温度。','Fresh start. Check ensemble, initial velocities, time step and temperature.'),
        phonon:tr('只计算当前晶胞的 Γ 点。请检查结构弛豫与位移收敛。','Γ of this cell only. Check relaxation and displacement convergence.'),
        cellMove:tr('固定分数方向仍随晶胞变化。','Fixed fractional axes move with the cell.'),
        tetraForce:tr('四面体法的力可能不适合金属弛豫。','Tetrahedron forces can be unsuitable for metal relaxation.'),
        extras:tr('仅检查附加标签的格式、冲突及部分依赖。请按版本核对物理含义。','Only syntax, conflicts and selected dependencies were checked. Review added tags for your version.')
    };
    const tip=s=>el('p','rs-sub',s);
    const block=(...items)=>{const card=el('div','sc-box');card.append(...items);return card;};
    const initial=vaspDefaults(),groups=speciesPlan(frame);
    if(precision>=6 && precision<=14)initial.precision=precision;
    const baseName=source.replace(/\.[^.]+$/,'').replace(/[^\w.-]/g,'_').slice(0,52);
    initial.system=baseName||'Structure';
    const job=select('vg-job',vaspJobs.map((v,k)=>[v,jobs[k]]));
    const nav=el('nav','sc-tabs'),form=el('section','rs-card sc-box sc-form'),preview=el('section','rs-card sc-box sc-code');
    const parts=[],nodes={},labels={};
    const tab=(key,label,...children)=>{
        const c=btn(label,'vg-'+key,()=>switchTab(key),'plain');
        const section=block(...children);
        nav.append(c);form.append(section);parts.push({key,c,section});
        return section;
    };
    function switchTab(key){
        for(const r of parts){r.section.hidden=r.key!==key;r.c.setAttribute('aria-pressed',String(r.key===key));}
        form.scrollTop=0;
    }
    const ctrl=(key,label,node,help)=>{
        const f=field(label,node,help);
        nodes[key]=node;labels[key]=f;
        return f;
    };
    const num=(key,label,attrs={},help)=>ctrl(key,label,input('number','vg-'+key,{step:'any',value:initial[key],...attrs}),help);
    const check=(key,label)=>ctrl(key,label,input('checkbox','vg-'+key,{checked:!!initial[key]}));
    const list=(key,label,items)=>ctrl(key,label,select('vg-'+key,items.map(v=>Array.isArray(v)?v:[v,String(v)]),initial[key]));
    const mesh=[0,1,2].map(i=>input('number','vg-k'+i,{step:1,min:1,max:999,value:1}));
    const mag=groups.map(g=>input('text','vg-mag',{placeholder:g.count>1?'μB  /  +1 -1 …':'μB'}));
    const meshRow=row(...mesh.map((m,i)=>field('k'+(i+1),m)));
    const magRows=block(...groups.map((g,i)=>field(g.element+' × '+g.count+' (μB)',mag[i])));
    const path=ref(el('textarea','sc-paste'),'vg-path');
    const add=ref(el('textarea','sc-paste'),'vg-extra');
    path.placeholder='0 0 0 ! G\n0.5 0 0 ! X\n\n0.5 0 0 ! X\n0.5 0.5 0 ! M';
    add.placeholder='ALGO = Normal\nLASPH = .TRUE.';
    const needsPbc=frame.pbc?.length!==3 || !frame.pbc.every(Boolean) || frame.pbcKnown?.some(v=>!v);
    const system=ctrl('system','SYSTEM',input('text','vg-system',{value:initial.system,maxLength:80}));
    const species=el('div','sc-species');
    for(const g of groups)species.append(el('span','',g.element+' × '+g.count));
    const note=ref(tip(''),'vg-guide');
    const preset=row(field(tr('计算任务','Calculation'),job),btn(tr('重置参数','Reset settings'),'vg-reset',()=>presetFor(job.value,true),'plain'));
    const checksBefore=mountOperationPreflight({doc,frame:()=>frame,options:()=>({target:'vasp-input',threeD:nodes.threeD.checked})});
    signal.addEventListener('abort',checksBefore.dispose,{once:true});
    form.append(checksBefore.panel,preset,tip(tr('切换任务时保留该任务的网格与收敛设置。ENCUT、自旋和附加项共用。','Each task remembers its mesh and electronic tolerance. ENCUT, spin and extra tags are shared.')),nav);
    tab('calculation',tr('任务','Task'),note,system,species,
        check('threeD',tr('已核对真空，按三维周期生成','Vacuum checked. Use 3D periodicity.')),
        row(num('encut','ENCUT (eV)'),list('prec','PREC',['Accurate','Normal','High'])),
        row(num('ediff','EDIFF (eV)'),num('nelm','NELM',{min:1,step:1})),
        row(list('smear','ISMEAR',[[0,'0 · Gaussian'],[-1,'−1 · Fermi'],[1,'1 · MP'],[2,'2 · MP'],[-5,'−5 · Tetra.']]),num('sigma','SIGMA (eV)')),
        row(num('nsw','NSW',{step:1,min:1}),num('force','|EDIFFG| (eV/Å)'),num('pressure',tr('外压 (GPa)','Pressure (GPa)'))),
        row(num('temperature','T (K)'),num('dt','POTIM (fs)'),num('displacement','POTIM (Å)'),
            num('nedos','NEDOS',{step:1}),list('lmax','LMAXMIX',[2,4,6])),
        tip(tr('ENCUT 与 k 网格需要分别测试收敛。EDIFF 为电子收敛阈值，|EDIFFG| 按力判据写为负数。','Converge ENCUT and the k mesh independently. EDIFF sets electronic tolerance. |EDIFFG| is written negative for a force criterion.')));
    const meshOptions=block(row(list('style',tr('网格类型','Grid'),['Gamma','Monkhorst-Pack']),
        list('meshMode',tr('生成方式','Sampling'),[['spacing',tr('按间距','Spacing')],['manual',tr('手动网格','Manual')]])),
        num('spacing','Δk (Å⁻¹)'),meshRow,
        tip(tr('对包含 2π 的倒易矢量使用 ceil(|bᵢ| / Δk)。大真空层可手动设对应方向为 1，需按体系核对。','Uses ceil(|bᵢ| / Δk), including 2π. Consider a manual 1 along a vacuum axis after checking the system.')));
    const pathOptions=block(num('perLine',tr('每段点数','Points per segment'),{step:1,min:2}),path,
        tip(tr('相对当前 POSCAR 的倒易基矢。每段独立输入起点和终点，坐标后可用 ! 标注。示例仅说明格式，需自行核实高对称点。','Use the reciprocal basis of this POSCAR. Enter two endpoints per segment and optional labels after !. The placeholder illustrates syntax only. Verify symmetry points.')));
    tab('mesh',tr('k 点','k points'),meshOptions,pathOptions);
    tab('magnetic',tr('自旋与输出','Spin and output'),list('spin','ISPIN',[[1,tr('1 · 非自旋极化','1 · Unpolarized')],[2,tr('2 · 共线自旋','2 · Collinear')]]),
        magRows,tip(tr('每个元素填一个共用初值，或按该元素在原结构中的出现顺序逐个输入，例如 2 -2。导出时自动对齐 POSCAR 行。','Enter one moment per species or one per site in that species’ original order, e.g. 2 -2. Values follow the exported POSCAR rows.')),
        check('projection',tr('轨道投影 · LORBIT = 11','Orbital projections · LORBIT = 11')),
        row(check('writeCharge','LCHARG'),check('writeWave','LWAVE')),num('precision',tr('POSCAR 小数位','POSCAR decimals'),{min:6,max:14,step:1}));
    const potStatus=ref(tip(''),'vg-pot-status'),potList=el('div','sc-list');
    const choose=input('file','vg-local');choose.hidden=true;
    const potName=input('text','vg-pot-name',{value:'POTCAR',maxLength:220});
    const fetch=btn(tr('核对同目录文件','Read in folder'),'vg-read',()=>checkFile(),'plain');
    const pick=btn(tr('选择本机文件','Choose local file'),'vg-pick',()=>choose.click());
    const checkedFrom=ref(tip(''),'vg-checked-source');
    const recommend=btn(tr('采用起始 ENCUT','Use initial ENCUT'),'vg-suggest',()=>{
        if(suggestion){nodes.encut.value=suggestion;render();}
    });
    const forget=btn(tr('移除核对结果','Clear check'),'vg-drop',()=>{potentials=undefined;potError='';choose.value='';render();},'plain');
    tab('potential','POTCAR',tip(tr('仅核对自己持有的 POTCAR。文件内容不进入项目。未核对时仅按元素顺序给出占位清单。','Check your own POTCAR. Its content stays out of the project. Without a check, the list gives element order only.')),
        row(potName,fetch),row(choose,pick),checkedFrom,potStatus,potList,row(recommend,forget));
    tab('advanced',tr('附加项','Extra tags'),tip(tr('每行一个 INCAR 标签。已有项目请在对应页修改，避免二次覆盖。','One INCAR tag per line. Change existing tags in their own controls to avoid overrides.')),add);
    const file=select('vg-file',['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt'].map(k=>[k,k]));
    const output=ref(el('textarea','sc-preview'),'vg-preview');output.readOnly=true;output.spellcheck=false;
    output.setAttribute('aria-label',tr('输入文件预览','Input file preview'));
    const status=ref(el('p','rs-note'),'vg-notice'),meta=ref(el('span','rs-sub'),'vg-meta');
    status.setAttribute('role','status');
    const warning=ref(el('ul','sc-tips'),'vg-warnings');
    const save=btn(tr('保存项目 ZIP','Save project ZIP'),'vg-save',send,'primary');
    actions.prepend(save);
    preview.append(row(file,meta),status,output,warning,tip(tr('只保存到本机，含 INCAR、KPOINTS、POSCAR、POTCAR.spec 和检查清单。不会修改当前结构或提交计算。','Local ZIP with INCAR, KPOINTS, POSCAR, POTCAR.spec and a checklist. Leaves the structure unchanged and submits no job.')));
    main.append(form,preview);
    let project,suggestion,potentials,potError='',busy=false,scheduled=0,saving=false;
    let potSource='',previous=job.value;
    const profiles=new Map(),specific=['nsw','projection','writeCharge','ediff','smear','meshMode','spacing','sigma','style'];
    const label=e=>e.issue?(msg[e.issue]||e.issue)+(e.subject?' · '+e.subject:''):text(e.message);
    function values(){
        const v=Object.fromEntries(Object.entries(nodes).map(([key,n])=>[key,n.type==='checkbox'?n.checked:n.value]));
        return {...v,job:job.value,mesh:mesh.map(n=>n.value),path:path.value,additional:add.value,
            mag:Object.fromEntries(groups.map((g,i)=>[g.element,mag[i].value]))};
    }
    function presetFor(name,reset){
        if(!reset)profiles.set(previous,{...values()});
        const saved=reset?null:profiles.get(name),defaults=saved||vaspDefaults(name);
        previous=name;
        for(const [k,n] of Object.entries(nodes)){
            if(!reset && !specific.includes(k))continue;
            const value=reset && (k==='system'||k==='precision')?initial[k]:defaults[k];
            if(n.type==='checkbox')n.checked=value;
            else n.value=value;
        }
        if(reset){
            for(const n of mag)n.value='';
            for(const n of mesh)n.value=1;
            profiles.delete(name);
            path.value=add.value='';
        }else{
            mesh.forEach((n,i)=>n.value=defaults.mesh[i]);
        }
        switchTab('calculation');render();
    }
    function layout(){
        const name=job.value,md=['nve','nvt'].includes(name),relax=['cell','relax'].includes(name);
        for(const [key,show] of Object.entries({threeD:needsPbc,nsw:relax||md,force:relax,temperature:md,dt:md,
            displacement:name==='phonon',pressure:name==='cell',nedos:name==='dos',lmax:name==='bands',sigma:nodes.smear.value!=='-5',
            spacing:nodes.meshMode.value==='spacing'}))labels[key].hidden=!show;
        magRows.hidden=nodes.spin.value!=='2';
        meshRow.hidden=!labels.spacing.hidden;
        pathOptions.hidden=name!=='bands';meshOptions.hidden=!pathOptions.hidden;
        note.textContent=({
            static:tr('固定几何做自洽计算。可保留 CHGCAR 供后续能带使用。','Compute a self-consistent energy at fixed geometry. Keep CHGCAR for a later band path.'),
            relax:tr('固定晶胞，只优化可移动原子。','Keep the cell fixed and relax mobile atoms.'),
            cell:tr('允许晶胞形状、体积与原子同时弛豫。外压自动从 GPa 转成 kbar。','Relax volume, shape and positions. Pressure is converted from GPa to kbar.'),
            nvt:tr('固定晶胞，Nosé 控温。SMASS = 0 为起点，按体系复核。','Fixed cell with Nosé thermostat. Review the initial SMASS = 0 choice.'),
            nve:tr('固定晶胞与总能量，SMASS = -3。温度用于初始化。','Microcanonical dynamics with SMASS = -3. Temperature initializes velocities.'),
            dos:tr('静态致密网格计算并输出投影。请检查展宽方法和能量采样。','Dense static grid and projections. Check the smearing method and energy resolution.'),
            bands:tr('请在 k 点页输入路径。使用已有电荷密度，适用常规半局域计算。','Enter a path on k points. Requires an existing density for a conventional semilocal calculation.'),
            phonon:tr('IBRION = 6，中心差分。NWRITE = 3 输出质量修正位移。当前晶胞 Γ 点振动。','IBRION = 6, central differences at Γ of the present cell.')
        })[name];
    }
    function showFile(){
        output.value=project?.files.find(f=>f.name===file.value)?.text||'';
        output.scrollTop=0;
        output.scrollLeft=0;
    }
    function render(){
        clearTimeout(scheduled);scheduled=0;
        if(signal.aborted)return;
        checksBefore.update();
        layout();project=undefined;suggestion=undefined;meta.textContent='';warning.replaceChildren();
        potList.replaceChildren(...(potentials||[]).map((p,i)=>tip((i+1)+'   '+p.family+'  '+p.potential+' · ENMAX '+p.enmax+' eV')));
        checkedFrom.hidden=!potentials;
        checkedFrom.textContent=potentials?tr('已核对文件 ','Checked file ')+potSource:'';
        potName.disabled=pick.disabled=busy;
        forget.disabled=busy||!potentials&&!potError;
        try{
            if(potError)throw Error(potError);
            if(busy)throw Error(tr('正在核对 POTCAR…','Checking POTCAR…'));
            const info=reviewPotentials(groups,potentials,job.value==='cell');
            suggestion=info.suggested;
            setNote(potStatus,info.checked?tr('元素与顺序匹配。建议起始值 ','Order verified. Initial suggestion ')+suggestion+' eV'+
                (job.value==='cell'?' (1.3 × ENMAX)':' (max ENMAX)'):msg.unverified);
            project=buildVaspProject(frame,values(),basis,potentials);
            meta.textContent=(project.k.mesh?project.k.mesh.join(' × '):project.k.points+' k')+'   ·   '+
                tr('有约束 ','Constrained ')+project.fixed+' / '+frame.atoms.length;
            for(const value of project.warnings)warning.append(el('li','',msg[value]));
            setNote(status,'');
        }catch(e){
            if(!suggestion && (potentials || potError || busy))setNote(potStatus,label(e),!busy);
            setNote(status,label(e),!busy);
        }
        recommend.disabled=!suggestion;save.disabled=!project || busy || saving;warning.hidden=!warning.childElementCount;
        showFile();
    }
    function edit(){
        save.disabled=true;
        if(frame.atoms.length<2500){render();return;}
        project=null;showFile();clearTimeout(scheduled);scheduled=setTimeout(render,220);
    }
    async function checkFile(local){
        if(busy)return;
        busy=fetch.disabled=true;potError='';potentials=undefined;render();
        try{
            if(local && local.size>32*1024*1024)throw Error(tr('POTCAR 超过 32 MiB。','POTCAR exceeds 32 MiB.'));
            const raw=local?await local.text():await readScienceFile(api,api.folder,potName.value,signal,{limit:32*1024*1024});
            signal.throwIfAborted();potentials=potcarInfo(raw);
            potSource=local?tr('本机 · ','Local · ')+local.name:potName.value;
        }catch(e){potError=label(e);}
        finally{busy=fetch.disabled=false;render();choose.value='';}
    }
    async function send(){
        if(!project || busy || saving)return;
        const current=project;
        saving=save.disabled=form.inert=true;
        try{
            const reply=await api.archive((baseName||'structure')+'-vasp-'+job.value+'.zip',current.files,'vasp');
            if(!signal.aborted)setNote(status,reply?.cancelled?tr('已取消。','Cancelled.'):tr('已保存本机 ZIP。运行前请补齐所需文件。','Local ZIP saved. Supply the required files before running.'));
        }catch(e){if(!signal.aborted)setNote(status,text(e.message),true);}
        finally{saving=save.disabled=form.inert=false;}
    }
    for(const node of [...Object.values(nodes),...mesh,...mag,path,add])
        node.addEventListener(node.tagName==='SELECT'||node.type==='checkbox'?'change':'input',edit);
    job.onchange=()=>presetFor(job.value,false);
    file.onchange=showFile;
    choose.onchange=()=>{if(choose.files[0])void checkFile(choose.files[0]);};
    potName.oninput=()=>{
        if(busy || !potentials && !potError)return;
        potentials=undefined;potError='';potSource='';render();
    };
    signal.addEventListener('abort',()=>clearTimeout(scheduled),{once:true});
    switchTab('calculation');render();panel.showModal();
    return panel;
}
