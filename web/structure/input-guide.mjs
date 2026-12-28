// Shared, local-only teaching UI. No writer or network dependencies; compatibility
// here explains a feature. Each engine's generator remains the export authority.
const words=(zh,en)=>({zh,en});
const engineKey=value=>String(value||'').trim().toLowerCase();
const normalized=value=>String(value??'').normalize('NFKC').trim().toLowerCase();
const versions=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];

function releaseParts(engine,value) {
    const text=normalized(value);
    if(engine==='lammps'){
        const match=/^(\d{1,2})\s*([a-z]{3})\s*(\d{4})(?:\s*update\s*(\d+))?$/.exec(text);
        const iso=/^(\d{4})-(\d{2})-(\d{2})(?:\s*update\s*(\d+))?$/.exec(text);
        if(!match&&!iso)return null;
        const [year,month,day,update]=match?[+match[3],versions.indexOf(match[2])+1,+match[1],+(match[4]||0)]
            :[+iso[1],+iso[2],+iso[3],+(iso[4]||0)];
        const date=new Date(Date.UTC(year,month-1,day));
        if(date.getUTCFullYear()!==year||date.getUTCMonth()+1!==month||date.getUTCDate()!==day||!Number.isSafeInteger(update))return null;
        return [year,month,day,update];
    }
    // A VASP binary build date is not another semantic version component.
    const match=/^v?(\d+)\.(\d+)(?:\.(\d+))?(?:[. ]\d{1,2}[a-z]{3}\d{2,4})?$/.exec(text);
    if(!match)return null;
    const result=[+match[1],+match[2],+(match[3]||0)];
    return result.every(Number.isSafeInteger)?result:null;
}

// Only a complete list establishes absence. An empty, unverified list does not.
// Profiles and rules use {engine, version|minVersion, packages, styles, plugins,
// libraries, patches, variant}. Each inventory is an array; completeness is
// declared via profile.complete.{packages|styles|plugins|libraries|patches}.
export function checkCompatibility(profile={},rule={}) {
    const missing=[],unknown=[],engine=engineKey(rule.engine||profile.engine);
    if(rule.engine&&profile.engine&&engine!==engineKey(profile.engine))missing.push('engine');
    if(rule.minVersion){
        const have=releaseParts(engine,profile.version||profile.release);
        const need=releaseParts(engine,rule.minVersion);
        if(!have||!need)unknown.push('version');
        else{
            const i=need.findIndex((n,i)=>n!==have[i]);
            if(i>=0&&have[i]<need[i])missing.push('version');
        }
    }
    if(rule.variant){
        if(!profile.variant)unknown.push('variant');
        else if(normalized(profile.variant)!==normalized(rule.variant))missing.push('variant');
    }
    for(const key of ['packages','styles','plugins','libraries','patches']){
        if(!rule[key])continue;
        const list=profile[key];
        const known=new Set(Array.isArray(list)?list.map(normalized):[]);
        for(const item of [].concat(rule[key])){
            if(known.has(normalized(item)))continue;
            const confirmed=Array.isArray(list)&&profile.complete?.[key]===true;
            (confirmed?missing:unknown).push(key+':'+item);
        }
    }
    return {status:missing.length?'unsupported':unknown.length?'unknown':'supported',reasons:[...missing,...unknown]};
}

let nextTip=0;
const bindings=new WeakMap(),visibleTips=new WeakMap();
// Mount in the closest dialog: tips attached to body would sit beneath modal dialogs.
export function bindCompatibilityTip(node,textOrCallback,{signal}={}) {
    bindings.get(node)?.();
    if(signal?.aborted)return ()=>{};
    const doc=node.ownerDocument,win=doc.defaultView;
    const id='ig-tip-'+(++nextTip);
    const tip=doc.createElement('div');
    tip.id=id;tip.className='ig-tooltip';tip.setAttribute('role','tooltip');
    tip.dataset.rdtVerbatim='';tip.hidden=true;
    const addedTab=!node.hasAttribute('tabindex')&&node.tabIndex<0;
    if(addedTab)node.tabIndex=0;
    node.classList.add('ig-has-tip');
    const text=()=>String((typeof textOrCallback==='function'?textOrCallback():textOrCallback)??'');
    function escape(event){
        if(event.key!=='Escape'||event.isComposing)return;
        event.preventDefault();event.stopPropagation();hide();
    }
    // Focusing an off-screen control can scroll its parent synchronously.
    // The queued scroll event then arrives after the tip was positioned.
    // Dismiss on actual movement, not on that delayed notification.
    let anchor;
    function onScroll(){
        if(node.isConnected&&doc.activeElement===node&&anchor){
            const rect=node.getBoundingClientRect();
            if(rect.top===anchor.top&&rect.left===anchor.left&&rect.bottom===anchor.bottom)return;
        }
        hide();
    }
    function hide(){
        if(tip.hidden)return;
        if(visibleTips.get(doc)===hide)visibleTips.delete(doc);
        tip.hidden=true;tip.remove();
        const rest=(node.getAttribute('aria-describedby')||'').split(/\s+/).filter(key=>key&&key!==id);
        if(rest.length)node.setAttribute('aria-describedby',rest.join(' '));
        else node.removeAttribute('aria-describedby');
        win.removeEventListener('keydown',escape,true);
        win.removeEventListener('resize',hide);
        win.removeEventListener('scroll',onScroll,true);
        win.removeEventListener('rdt-language-change',hide);
    }
    function show(){
        const message=text().trim();
        if(!message||!node.isConnected)return hide();
        if(tip.hidden){
            visibleTips.get(doc)?.();
            visibleTips.set(doc,hide);
            (node.closest('dialog')||doc.body).append(tip);
            tip.hidden=false;
            node.setAttribute('aria-describedby',((node.getAttribute('aria-describedby')||'')+' '+id).trim());
            win.addEventListener('keydown',escape,true);
            win.addEventListener('resize',hide);
            win.addEventListener('scroll',onScroll,true);
            win.addEventListener('rdt-language-change',hide);
        }
        tip.textContent=message;
        const target=node.getBoundingClientRect();
        anchor=target;
        const gutter=8,w=doc.documentElement.clientWidth,h=doc.documentElement.clientHeight;
        const {width,height}=tip.getBoundingClientRect();
        const below=target.bottom+gutter,above=target.top-height-gutter;
        const y=below+height<=h-gutter?below:above;
        tip.style.left=Math.max(gutter,Math.min(target.left,w-width-gutter))+'px';
        tip.style.top=Math.max(gutter,Math.min(y,h-height-gutter))+'px';
    }
    function dispose(){
        if(bindings.get(node)!==dispose)return;
        hide();
        node.removeEventListener('pointerenter',show);
        node.removeEventListener('pointerleave',hide);
        node.removeEventListener('focus',show);
        node.removeEventListener('blur',hide);
        node.classList.remove('ig-has-tip');
        if(addedTab)node.removeAttribute('tabindex');
        signal?.removeEventListener('abort',dispose);
        bindings.delete(node);
    }
    node.addEventListener('pointerenter',show);
    node.addEventListener('pointerleave',hide);
    node.addEventListener('focus',show);
    node.addEventListener('blur',hide);
    signal?.addEventListener('abort',dispose,{once:true});
    bindings.set(node,dispose);
    return dispose;
}

function lessonText(value,tr) {
    if(value==null)return '';
    if(typeof value==='object')return tr(value.zh??value.en??'',value.en??value.zh??'');
    return String(value);
}
export function findInputLessons(lessons,query) {
    const term=normalized(query);
    if(!term)return [...lessons];
    const tokens=term.split(/\s+/);
    const search=lesson=>[lesson.id,...(lesson.aliases||[]),lesson.title,lesson.meaning,lesson.system,
        lesson.unit,lesson.defaults,lesson.example,lesson.check,lesson.version].flatMap(value=>
            value&&typeof value==='object'?[value.zh,value.en]:[value]).map(normalized);
    const ranked=[];
    for(const lesson of lessons){
        const words=search(lesson);
        const text=words.join(' ');
        if(!tokens.every(token=>text.includes(token)))continue;
        const rank=words[0]===term?0:words[0].startsWith(term)?1:words.includes(term)?2:3;
        ranked.push({lesson,rank});
    }
    return ranked.sort((a,b)=>a.rank-b.rank).map(row=>row.lesson);
}

export function mountInputGuide({doc,root,engine,lessons=inputLessons(engine),signal,tr,onLocate,profile}){
    const win=doc.defaultView;
    tr??=((zh,en)=>String(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en')?en:zh);
    const t=value=>lessonText(value,tr);
    function make(tag,cls,text){
        const e=doc.createElement(tag);
        if(cls)e.className=cls;
        if(text!=null)e.textContent=text;
        return e;
    }
    const panel=make('section','ig-guide');
    panel.dataset.rdtVerbatim='';panel.dataset.rs='ig-guide';panel.dataset.engine=engineKey(engine);
    const tools=make('div','ig-tools'),search=make('input'),picker=make('select'),notice=make('div','ig-notice');
    const article=make('article','ig-lesson'),title=make('h3','ig-title'),unit=make('span','ig-unit');
    const meaning=make('p','ig-meaning'),rows=make('dl','ig-rows'),sources=make('details','ig-sources');
    const summary=make('summary'),urls=make('div','ig-urls'),locate=make('button','plain');
    const version=make('p','ig-version'),top=make('div','ig-heading');
    search.type='search';search.dataset.rs='ig-search';search.autocomplete='off';
    picker.dataset.rs='ig-select';notice.setAttribute('role','status');
    locate.type='button';locate.dataset.rs='ig-locate';locate.hidden=!onLocate;
    tools.append(search,picker);top.append(title,unit,locate);
    sources.append(summary,urls);article.append(top,meaning,rows,version,sources);
    panel.append(tools,notice,article);
    if(!signal?.aborted)root.append(panel);
    let active,disposeTip;
    function render(){
        active=lessons.find(item=>item.id===picker.value);
        article.hidden=!active;
        article.dataset.lesson=active?.id||'';
        disposeTip?.();disposeTip=null;
        if(!active)return;
        title.textContent=t(active.title)||active.id;
        unit.textContent=t(active.unit);unit.hidden=!unit.textContent;
        meaning.textContent=t(active.meaning);
        rows.replaceChildren();
        const add=(label,content,cls)=>{
            if(!content)return;
            const group=make('div',cls);
            group.append(make('dt','',label),make('dd','',content));
            rows.append(group);
        };
        add(tr('适用体系','Example system'),t(active.system));
        add(tr('引擎默认值','Engine default'),t(active.defaults));
        add(tr('试算起点','Starting point'),t(active.example),'ig-example');
        add(tr('如何验证','How to verify'),t(active.check));
        let info=t(active.version);
        if(active.rule&&profile){
            const result=checkCompatibility(profile,active.rule);
            const state=({supported:tr('满足已列条件','Listed requirements met'),
                unsupported:tr('不兼容','Not supported'),unknown:tr('未核实','Not verified')})[result.status];
            info=[info,state].filter(Boolean).join(' · ');
        }
        version.textContent=info;version.hidden=!info;
        if(info)disposeTip=bindCompatibilityTip(title,info);
        // Reference text, not a navigation action: structure windows block most URLs.
        urls.replaceChildren();
        for(const url of active.sources||[]){
            if(typeof url==='string'&&url.startsWith('https://'))urls.append(make('code','',url));
        }
        sources.hidden=!urls.childElementCount;
    }
    function filter(keep=false){
        const matches=findInputLessons(lessons,search.value);
        picker.replaceChildren(...matches.map(item=>{
            const opt=make('option','',t(item.title)||item.id);opt.value=item.id;return opt;
        }));
        if(keep&&matches.includes(active))picker.value=active.id;
        picker.disabled=!matches.length;
        notice.textContent=matches.length?tr(matches.length+' 条参数教学',matches.length+' '+(matches.length===1?'lesson':'lessons'))
            :tr('没有匹配项。可搜索参数名、中文或英文。','No match. Try a tag, Chinese or English.');
        render();
    }
    function translate(){
        panel.setAttribute('aria-label',tr('参数与案例','Parameters and examples'));
        search.placeholder=tr('搜索参数或体系','Search parameters or systems');
        search.setAttribute('aria-label',search.placeholder);
        picker.setAttribute('aria-label',tr('选择参数教学','Choose a lesson'));
        locate.textContent=tr('定位参数','Find field');
        summary.textContent=tr('手册与教程地址','Manual and tutorial URLs');
        filter(true);
    }
    function select(id){
        if(!lessons.some(item=>item.id===id))return false;
        search.value='';filter();picker.value=id;render();return true;
    }
    // Browsing lessons must not trigger surrounding editors' delegated listeners.
    panel.addEventListener('input',event=>event.stopPropagation());
    panel.addEventListener('change',event=>event.stopPropagation());
    search.addEventListener('input',()=>filter());
    search.addEventListener('keydown',event=>{
        if(event.isComposing||event.keyCode===229)return;
        if(event.key==='Enter'){
            event.preventDefault();event.stopPropagation();
            if(!picker.disabled)picker.focus();
        }else if(event.key==='Escape'&&search.value){
            event.preventDefault();event.stopPropagation();search.value='';filter(true);
        }
    });
    picker.addEventListener('change',render);
    locate.addEventListener('click',()=>{if(active)onLocate?.(active.id,active);});
    function close(){
        disposeTip?.();
        win.removeEventListener('rdt-language-change',translate);
        signal?.removeEventListener('abort',close);
        panel.remove();
    }
    if(!signal?.aborted){
        win.addEventListener('rdt-language-change',translate);
        signal?.addEventListener('abort',close,{once:true});
        translate();
    }
    return {panel,close,select,refresh:render};
}

const lammps='https://docs.lammps.org/',vasp='https://vasp.at/wiki/';
// Entries are independent translations, not snippets from the manuals. Never
// import a reference value into a calculation merely because a lesson opened.
export function inputLessons(engine) {
    if(engineKey(engine)==='lammps')return [
        {id:'units',title:words('units · 单位体系','units · Unit system'),
            meaning:words('单位体系同时决定长度、能量、时间和压力。只改名称不会换算已有数值。','The unit system sets length, energy, time and pressure together. Renaming it does not convert your data.'),
            system:words('采用 EAM 势的晶体金属','Crystalline metal with an EAM potential'),
            defaults:'lj',
            example:words('确认势文件采用 metal 后，使用 Å、eV、ps、bar。1 fs 写作 0.001 ps。','For a verified metal potential, use Å, eV, ps and bar. Express 1 fs as 0.001 ps.'),
            check:words('同时检查势文件、data 坐标和时间步长；lj 约化量不可直接套用。','Cross-check the potential, data coordinates and time step. Do not substitute reduced LJ values.'),
            version:words('LAMMPS 基本命令，读入模拟盒前设置。','Core LAMMPS command. Set before defining the box.'),
            sources:[lammps+'units.html']},
        {id:'atom_style',title:words('atom_style · 原子数据列','atom_style · Atom records'),
            meaning:words('决定 Atoms 段需要哪些列，也决定是否允许电荷和成键信息。','Selects the columns of the Atoms section and whether charges and bonded topology can be stored.'),
            system:words('单原子金属或带电分子','Monatomic metal or charged molecules'),
            defaults:'atomic',
            example:words('无键金属可用 atomic。含电荷和分子拓扑时先核对 full 的列序。','For an unbonded metal try atomic. For charged molecular topologies check the full column order.'),
            check:words('对照 Atoms 段、质量、类型编号和键数，不能只看文件扩展名。','Compare the Atoms section, masses, type IDs and bond counts, not just the file extension.'),
            version:words('atomic 属于核心；full 需 MOLECULE 包。','atomic is built in; full requires MOLECULE.'),
            sources:[lammps+'atom_style.html',lammps+'read_data.html']},
        {id:'read_data',title:words('read_data · 读取结构','read_data · Load a structure'),
            meaning:words('从单独的 data 文件载入模拟盒、原子及可选拓扑。脚本只引用文件名。','Load the box, atoms and optional topology from a separate data file. The script references its filename.'),
            system:words('新建单组分液体模型','Fresh single-component liquid'),
            example:words('先设 units、边界和 atom_style，再写 read_data data.lj。文件若带相互作用系数，先声明对应样式。','Set units, boundary and atom_style before read_data data.lj. Declare matching interaction styles first if the data file contains coefficients.'),
            check:words('检查各类型的质量、速度来源与系数是否齐全。不要无意覆盖 data 中的速度。','Check masses for all types, velocity source and coefficients. Avoid overwriting stored velocities.'),
            version:words('基本命令；具体样式的编译包依赖另查。','Core command; verify the packages for each style separately.'),
            sources:[lammps+'Commands_structure.html',lammps+'read_data.html']},
        {id:'pair_style',title:words('pair_style · 势函数与元素映射','pair_style · Potentials and mapping'),
            meaning:words('指定相互作用模型。数据类型编号不等于元素名称，映射会影响每个原子的受力。','Select the interaction model. Type IDs are not element names; their mapping changes the forces.'),
            system:words('二元金属合金，类型 1 为 Ni、类型 2 为 Al','Binary alloy with type 1 Ni and type 2 Al'),
            example:words('若有经验证的 Ni–Al 合金势文件，可用 eam/alloy，pair_coeff 映射末尾依序填 Ni Al。','With an appropriate Ni–Al alloy potential, try eam/alloy and end the pair_coeff mapping with Ni Al in that order.'),
            check:words('核对势文件支持的元素、适用相态和单位。截断半径来自 EAM 文件；比较晶格常数或结合能。','Check elements, phase and units. The EAM file sets its own cutoff. Compare lattice constants or cohesive energies.'),
            version:words('eam/alloy 需 MANYBODY 包和相应势文件；以目标程序的 -help 为准。','eam/alloy needs MANYBODY and a potential file. Check the target executable’s -help output.'),
            rule:{packages:['MANYBODY'],styles:['eam/alloy']},sources:[lammps+'pair_eam.html',lammps+'Packages.html']},
        {id:'timestep',title:words('timestep · 积分步长','timestep · Integration step'),unit:'τ (lj)',
            meaning:words('每个积分步推进的模拟时间。过大会带来积分误差，过小则增加计算量。','Time advanced per integration step. Large values can introduce integration error; smaller ones cost more.'),
            system:words('约化单位下的周期性 Lennard-Jones 液体','Periodic Lennard-Jones liquid in reduced units'),
            defaults:words('lj：0.005 τ；metal：0.001 ps。','lj: 0.005 τ; metal: 0.001 ps.'),
            example:words('从同一初态各跑一组 NVE：0.005 τ × 2 000 步和 0.0025 τ × 4 000 步。','From the same initial state, compare NVE runs of 0.005 τ × 2,000 steps and 0.0025 τ × 4,000 steps.'),
            check:words('固定总时长，对比总能量漂移。检查初始重叠和邻居表，不能仅靠减小步长。','Compare total-energy drift over equal durations. Check initial overlaps and the neighbor list as well.'),
            version:words('LAMMPS 基本命令；请以单位体系对应的时间单位输入。','Core LAMMPS command. Use the time unit of the selected system.'),
            sources:[lammps+'timestep.html',lammps+'units.html',lammps+'fix_nve.html']},
        {id:'fix nvt',aliases:['tdamp'],title:words('fix nvt · 温度阻尼','fix nvt · Temperature damping'),unit:'Tdamp',
            meaning:words('Tdamp 是温度向目标值靠近的时间尺度，不是步数。','Tdamp sets a thermostat time scale, not a step count.'),
            system:words('定容、约化单位的周期性 LJ 液体','Constant-volume periodic LJ liquid in reduced units'),
            example:words('若 dt = 0.005 τ，约 100 个时间步对应 Tdamp = 0.5 τ，不是 100 τ。','For dt = 0.005 τ, about 100 steps gives Tdamp = 0.5 τ, not 100 τ.'),
            check:words('看平衡后的温度均值和波动，不要求总能恒定。同一组不要再叠加 fix nve 积分。','Check the equilibrated mean temperature and fluctuations, not conservation of total energy. Do not add a second fix nve on the same group.'),
            version:words('标准 nvt 不需要额外加速包；加速后缀另行核对。','Standard nvt needs no accelerator package. Check accelerated variants separately.'),
            sources:[lammps+'fix_nh.html']},
        {id:'fix npt',aliases:['pdamp'],title:words('fix npt · 压力阻尼','fix npt · Pressure damping'),unit:'Pdamp',
            meaning:words('压力阻尼控制模拟盒响应压力变化的时间尺度。只能对相应周期方向进行法向控压。','The damping time sets how rapidly the box responds to pressure. Normal pressure control requires a periodic axis.'),
            system:words('三维周期金属体相，等向控压','Three-dimensional periodic bulk metal with isotropic pressure control'),
            example:words('在 metal 中，若 dt = 0.001 ps，约 1 000 个时间步对应 Pdamp = 1 ps。压力单位为 bar。','In metal units, dt = 0.001 ps gives Pdamp = 1 ps for about 1,000 steps. Pressure is in bar.'),
            check:words('检查体积与压力的平衡均值和波动。含真空层的表面不可直接照搬体相等向控压。','Review equilibrated pressure and volume statistics. Do not copy bulk isotropic coupling to a slab with vacuum.'),
            version:words('标准 npt 为基本样式；需核对边界条件和模拟盒形状。','Standard npt is a core style. Check boundaries and box geometry.'),
            sources:[lammps+'fix_nh.html',lammps+'units.html']},
        {id:'read_restart',title:words('read_restart · 继续计算','read_restart · Resume a run'),
            meaning:words('从二进制快照恢复模拟。不是所有设置都会保存，不能把它当作普通 data 文件。','Resume from a binary snapshot. Some settings are not stored. A restart is not a text data file.'),
            system:words('同一环境中断后续算','Resume in the original execution environment'),
            example:words('用 read_restart restart.10000 代替 read_data。不要重新随机赋速；恢复输出和所需的 fix。','Use read_restart restart.10000 instead of read_data. Keep stored velocities and re-establish output and needed fixes.'),
            check:words('核对恢复步号、能量连续性和 fix ID，按具体势函数补齐未存储的系数。','Check step number, energy continuity and fix IDs. Reissue missing coefficients according to the potential.'),
            version:words('建议使用相同构建、平台和版本；二进制文件不保证跨版本兼容。','Prefer the same build, platform and version. Binary compatibility across versions is not guaranteed.'),
            sources:[lammps+'read_restart.html']}
    ];
    if(engineKey(engine)==='vasp')return [
        {id:'ENCUT',title:words('ENCUT · 平面波截断能','ENCUT · Plane-wave cutoff'),unit:'eV',
            meaning:words('限制平面波基组的动能。截断能改变基组大小，也会影响压力。','Limits kinetic energy in the plane-wave basis. The cutoff affects basis size and can change stress.'),
            system:words('晶硅体积扫描或变胞优化','Bulk silicon volume scan or cell relaxation'),
            defaults:words('所选势中最大的 ENMAX','Highest ENMAX among the selected potentials'),
            example:words('变胞试算可从 1.3 × 最大 ENMAX 开始。若已核实最大值为 400 eV，试算值为 520 eV。','For cell changes try 1.3 × the highest ENMAX. A verified maximum of 400 eV would give 520 eV.'),
            check:words('固定 k 网格与势文件，提高截断能后比较相对能量和应力。同组体积使用相同截断能。','Hold the k mesh and potentials fixed. Raise the cutoff and compare relative energies and stresses. Use the same cutoff for all volumes.'),
            version:words('VASP 5.4.4 · 从本地授权 POTCAR 核对 ENMAX。','VASP 5.4.4 · Check ENMAX in your licensed local POTCAR.'),
            sources:[vasp+'ENCUT',vasp+'ISIF']},
        {id:'EDIFF',title:words('EDIFF · 电子收敛','EDIFF · Electronic convergence'),unit:'eV',
            meaning:words('电子迭代的能量收敛阈值，不是离子弛豫的受力阈值。','Energy tolerance for electronic iterations, not the force threshold for ionic relaxation.'),
            system:words('静态晶体与有限差分声子','Static crystal and finite-difference phonons'),
            defaults:'1E-4 eV',
            example:words('静态计算可试 1E-6 eV；高精度有限差分可对比 1E-7 eV。','Start at 1E-6 eV for static runs. Compare against 1E-7 eV for sensitive finite differences.'),
            check:words('检查是否提前达到电子迭代上限，再比较受力或频率，不能只看总能是否停止变化。','Check that SCF did not hit its iteration cap. Compare forces or frequencies, not just the final energy.'),
            version:'VASP 5.4.4 · INCAR',sources:[vasp+'EDIFF']},
        {id:'ISMEAR',aliases:['SIGMA'],title:words('ISMEAR / SIGMA · 展宽方法','ISMEAR / SIGMA · Smearing'),unit:'SIGMA (eV)',
            meaning:words('ISMEAR 选择占据数处理方法，SIGMA 为展宽能量。网格与展宽必须一起核对。','ISMEAR selects the occupation method; SIGMA gives the energy width. Check it alongside the k mesh.'),
            system:words('带隙未知的晶体或半导体','Unknown electronic character or semiconductor'),
            example:words('可试高斯 ISMEAR = 0、SIGMA = 0.05 eV。有带隙时避免 ISMEAR > 0。','Try Gaussian ISMEAR = 0 with SIGMA = 0.05 eV. Avoid ISMEAR > 0 for gapped systems.'),
            check:words('加密 k 网格并有序减小 SIGMA，比较目标能量差和力。金属弛豫应另测展宽。','Refine the mesh and reduce SIGMA systematically. Compare energy differences and forces; test metals separately.'),
            version:'VASP 5.4.4 · INCAR',sources:[vasp+'Smearing_technique',vasp+'ISMEAR']},
        {id:'KPOINTS',title:words('KPOINTS · 布里渊区采样','KPOINTS · Brillouin zone sampling'),
            meaning:words('规则网格用于自洽积分；高对称路径用于观察色散，不能代替全区采样。','Regular meshes integrate over the zone. High-symmetry paths visualize dispersion but cannot replace a full mesh.'),
            system:words('小晶胞体相半导体','Small-cell bulk semiconductor'),
            example:words('可先对比 Γ 中心 5 × 5 × 5 与 7 × 7 × 7。晶格对称性与倒格矢长度决定合理的网格。','Try Γ-centered 5 × 5 × 5 and 7 × 7 × 7 meshes. Respect lattice symmetry and reciprocal lengths.'),
            check:words('固定 ENCUT 和展宽方法，加密网格后比较每原子能量或目标能量差。','Keep ENCUT and smearing fixed. Refine the mesh and compare energies per atom or the relevant energy difference.'),
            version:words('5.4.4 用独立 KPOINTS。KPOINTS_OPT 需要 VASP 6.3 或更高版本。','Use a separate KPOINTS file on 5.4.4. KPOINTS_OPT requires VASP 6.3 or later.'),
            sources:[vasp+'KPOINTS',vasp+'Number_of_k_points_and_method_for_smearing']},
        {id:'POTCAR',title:words('POTCAR · 元素顺序','POTCAR · Species order'),
            meaning:words('POTCAR 提供各类原子的势信息。目录清单 POTCAR.spec 不能替代真正的势文件。','POTCAR supplies potentials by species. A POTCAR.spec manifest is not a potential file.'),
            system:words('含铁和氧的结构','An iron oxide structure'),
            example:words('若 POSCAR 元素行为 Fe O，就按 Fe、O 顺序在本地准备势文件。','If the POSCAR species line is Fe O, prepare the local datasets in Fe, O order.'),
            check:words('核对 TITEL、元素顺序、势族和 ENMAX。即使程序可以继续运行，错序也必须修正。','Verify TITEL, species order, potential family and ENMAX. Correct any mismatch even if the job could start.'),
            version:words('VASP 5.4.4 · 使用本地授权势库。导出不含 POTCAR 正文。','VASP 5.4.4 · Use licensed local potentials. POTCAR contents are not distributed.'),
            sources:[vasp+'Preparing_a_POTCAR']},
        {id:'MAGMOM',title:words('MAGMOM · 初始磁矩','MAGMOM · Initial moments'),unit:'μB',
            meaning:words('初始自旋排列会影响对称性和可能收敛到的磁态。它不是最终磁矩。','The initial spin pattern can change symmetry and the magnetic state reached. It does not fix the final moments.'),
            system:words('两个等价磁性原子的共线反铁磁试算','Collinear antiferromagnetic trial on two equivalent magnetic sites'),
            example:words('从头计算可试 ISPIN = 2、MAGMOM = 2 -2，并与平行初态对比。','For a fresh run try ISPIN = 2 and MAGMOM = 2 -2. Compare with a parallel initialization.'),
            check:words('逐项对照导出 POSCAR 的原子顺序，在相同精度下比较收敛后局域磁矩与能量。','Follow the exported POSCAR site order. Compare final local moments and energies at the same accuracy.'),
            version:words('5.4.4 共线模式每个原子一个值；非共线需三分量。','5.4.4: one value per site for collinear runs, three for noncollinear runs.'),
            sources:[vasp+'MAGMOM']},
        {id:'ISIF',title:words('ISIF · 弛豫自由度','ISIF · Relaxation degrees of freedom'),
            meaning:words('控制应力计算以及离子位置、晶胞形状与体积是否可变。','Controls stress evaluation and changes to ionic positions, cell shape and volume.'),
            system:words('固定晶胞弛豫与体相全弛豫','Fixed-cell and full bulk relaxations'),
            example:words('固定晶胞弛豫试 ISIF = 2；需要同时放松位置、形状和体积时试 3。另设离子优化算法和步数。','Try ISIF = 2 at fixed cell or 3 to relax positions, shape and volume. Also set the ionic optimizer and step count.'),
            check:words('核对最大力与残余应力，变胞还需评估 Pulay 应力。','Check maximum force and residual stress. Assess Pulay stress for variable cells.'),
            version:words('5.4.4 不支持 ISIF = 8。该选项要求 VASP ≥ 6.4.1。','ISIF = 8 is not available on 5.4.4. It requires VASP ≥ 6.4.1.'),
            sources:[vasp+'ISIF']},
        {id:'ICHARG',title:words('ICHARG · 固定电荷密度','ICHARG · Fixed charge density'),
            meaning:words('决定初始电荷密度的来源，以及能带计算过程中是否保持密度不变。','Selects the charge-density source and whether it remains fixed during a band calculation.'),
            system:words('半局域泛函的常规能带计算','Conventional semilocal band structure'),
            example:words('先在规则网格上自洽并保存 CHGCAR，再用相同结构、ICHARG = 11 和线模式 KPOINTS。','Save CHGCAR from an SCF mesh first. Then use the same structure, ICHARG = 11 and line-mode KPOINTS.'),
            check:words('检查 CHGCAR、势和结构匹配。d、f 元素还要在自洽阶段核对 LMAXMIX。','Match CHGCAR, potentials and structure. For d or f elements check LMAXMIX in the SCF stage.'),
            version:words('VASP 5.4.4 · 该两步模板不直接用于杂化泛函。','VASP 5.4.4 · Do not reuse this two-step template for hybrids.'),
            sources:[vasp+'ICHARG',vasp+'KPOINTS']},
        {id:'LSORBIT',title:words('LSORBIT · 自旋轨道耦合','LSORBIT · Spin–orbit coupling'),
            meaning:words('引入自旋和晶格的耦合，同时启用非共线处理。','Couples spin and lattice, activating noncollinear treatment.'),
            system:words('含重元素的晶体，自旋轨道效应对照','A heavy-element crystal with and without spin–orbit coupling'),
            example:words('先建立不含 SOC 的收敛参考解，再核对可执行程序后试 LSORBIT = .TRUE.。','Converge a no-SOC reference first. Verify the executable before testing LSORBIT = .TRUE.'),
            check:words('核对量子化轴、磁矩分量、对称性与 k 点收敛。该示例不说明当前模板已支持 SOC。','Check spin axis, moment components, symmetry and k convergence. This example does not enable SOC in a preset.'),
            version:words('5.4.4 需非共线可执行程序 vasp_ncl。','5.4.4 requires the noncollinear executable vasp_ncl.'),
            rule:{variant:'vasp_ncl'},sources:[vasp+'LSORBIT',vasp+'Known_issues']}
    ];
    // The CP2K editor supplies its own path-sensitive set, including two CUTOFFs.
    return [];
}

// A preview snapshot belongs to one open editor. No source-file lookup, cache,
// storage or export callbacks. Keep only generated name/text pairs, never a
// project object, input File or POTCAR body.
const snapshotFileLimit=16,snapshotCharLimit=2_000_000;
export function captureInputSnapshot(files,engine){
    if(!Array.isArray(files)||!files.length)return {error:'invalid'};
    if(files.length>snapshotFileLimit)return {error:'over-limit'};
    const copy=new Map();
    let size=0;
    for(const file of files){
        const name=file?.name;
        if(typeof name!=='string'||!/^[\w.-]{1,255}$/.test(name)||name==='.'||name==='..'||copy.has(name)
            ||(engineKey(engine)==='vasp'&&/^POTCAR/i.test(name)&&name!=='POTCAR.spec'))return {error:'invalid'};
        const text=file.text;
        if(typeof text!=='string')return {error:'invalid'};
        size+=text.length;
        if(size>snapshotCharLimit)return {error:'over-limit'};
        if(text.includes('\0'))return {error:'invalid'};
        copy.set(name,text);
    }
    return {files:copy};
}

export function inputSnapshotFiles(baseline,current){
    return Array.from(new Set([...baseline.keys(),...current.keys()]),name=>{
        const kind=!baseline.has(name)?'added':!current.has(name)?'removed':
            baseline.get(name)===current.get(name)?'same':'changed';
        return {name,kind};
    });
}

function snapshotLines(text){
    if(text.length>snapshotCharLimit)return null;
    // Retain the exact line terminator and distinguish an empty file from a
    // blank line. Bound both row count and the length of any single DOM row.
    const lines=[];
    let start=0;
    for(const match of text.matchAll(/\r\n?|\n|$/g)){
        const end=match.index+match[0].length;
        if(end===start)break;
        if(lines.length>=40000||end-start>65536)return null;
        lines.push(text.slice(start,end));
        start=end;
    }
    return lines;
}

export function inputSnapshotDiff(before,after,{withContext=false}={}){
    const left=snapshotLines(before);
    if(!left)return null;
    const right=snapshotLines(after);
    if(!right)return null;
    let first=0,a=left.length,b=right.length;
    while(first<a&&first<b&&left[first]===right[first])first++;
    while(first<a&&first<b&&left[a-1]===right[b-1]){a--;b--;}
    const rows=[],gaps=withContext?[]:null;
    let removed=0;
    const minus=(i,j)=>{rows.push({change:'remove',line:i+1,text:left[i]});gaps?.push(j);removed++;};
    const plus=(j,i)=>{rows.push({change:'add',line:j+1,text:right[j]});gaps?.push(i);};
    const m=a-first,n=b-first;
    // Match by longest common subsequence. Intern strings so matching 1M
    // candidate pairs never repeatedly compares long coordinate records.
    const coarse=m*n>1_000_000;
    let i=first,j=first;
    if(!coarse&&m&&n){
        const ids=new Map();
        const key=line=>{
            if(!ids.has(line))ids.set(line,ids.size);
            return ids.get(line);
        };
        const x=left.slice(first,a).map(key),y=right.slice(first,b).map(key);
        const width=n+1,table=new Uint16Array((m+1)*width);
        for(let u=m-1;u>=0;u--)for(let v=n-1;v>=0;v--){
            const k=u*width+v;
            table[k]=x[u]===y[v]?table[k+width+1]+1:Math.max(table[k+1],table[k+width]);
        }
        while(i<a&&j<b){
            const k=(i-first)*width+(j-first);
            if(x[i-first]===y[j-first]){i++;j++;}
            else if(table[k+width]>=table[k+1])minus(i++,j);
            else plus(j++,i);
        }
    }else if(coarse){
        // Large changes: align by position between the common ends. This is
        // linear and lossless, but an insertion can inflate the change count.
        while(i<a&&j<b){
            if(left[i]!==right[j]){minus(i,j);plus(j,i);}
            i++;j++;
        }
    }
    while(i<a)minus(i++,j);
    while(j<b)plus(j++,i);
    const result={rows,removed,added:rows.length-removed,coarse};
    if(withContext)result.context={left,right,gaps};
    return result;
}

export function inputSnapshotContext(result,index){
    const row=result?.rows?.[index],source=result?.context;
    if(!Number.isInteger(index)||!row||!source)return null;
    const build=(lines,selected,gap)=>{
        // The missing side has a boundary, not a fabricated matching row.
        const at=selected===null?gap:selected-1;
        const start=Math.max(0,at-2),end=Math.min(lines.length,at+(selected===null?2:3));
        return {gap,total:lines.length,rows:lines.slice(start,end).map((text,i)=>{
            const line=start+i+1;
            return {line,text,selected:line===selected};
        })};
    };
    const gap=source.gaps[index],removed=row.change==='remove';
    return {
        left:build(source.left,removed?row.line:null,removed?null:gap),
        right:build(source.right,removed?null:row.line,removed?gap:null)
    };
}

const snapshotKinds=['all','changed','added','removed','same'];
const snapshotQueryLimit=128;
let snapshotPanelSerial=0;
export function inputSnapshotFilter(report,kind){
    return snapshotKinds.includes(kind)&&kind!=='all'?report.filter(entry=>entry.kind===kind):report;
}
export function inputSnapshotMatchRows(result,query){
    if(typeof query!=='string'||!query.length||query.length>snapshotQueryLimit||!result?.rows)return [];
    const matches=[];
    for(let i=0;i<result.rows.length;i++)if(result.rows[i].text.includes(query))matches.push(i);
    return matches;
}

export function mountInputSnapshot({parent,engine,signal,english}){
    const doc=parent.ownerDocument,win=doc.defaultView;
    english??=()=>String(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en');
    const tr=(zh,en)=>english()?en:zh;
    const make=(tag,key,cls)=>{
        const node=doc.createElement(tag);
        if(key)node.dataset.rs='ig-'+key;
        if(cls)node.className=cls;
        if(tag==='button')node.type='button';
        return node;
    };
    const panels=['A','B'];
    const panel=make('section','snapshot','ig-snapshot'),bar=make('div','','ig-snapshot-bar');
    const bases=make('div','','ig-snapshot-bar'),slots=panels.map(name=>make('button','slot-'+name.toLowerCase(),'plain'));
    panel.dataset.rdtVerbatim='';panel.dataset.engine=engineKey(engine);
    bases.setAttribute('role','group');bases.append(...slots);
    const pin=make('button','pin','plain'),compare=make('button','compare','plain'),clear=make('button','clear','plain');
    const compareAB=make('button','compare-ab','plain'),direction=make('p','diff-direction','ig-snapshot-note ig-diff-direction');
    const status=make('div','snapshot-status','ig-snapshot-note'),files=make('select','diff-file');
    const filter=make('select','diff-filter'),selectors=make('div','','ig-snapshot-pickers');
    const summary=make('div','diff-summary','ig-snapshot-note'),diff=make('div','diff','ig-diff');
    const pages=make('div','','ig-snapshot-bar'),prev=make('button','diff-prev','plain');
    const pageInfo=make('span','diff-page'),next=make('button','diff-next','plain');
    const search=make('div','','ig-snapshot-search'),find=make('input','diff-query');
    const backMatch=make('button','diff-match-prev','plain'),nextMatch=make('button','diff-match-next','plain');
    const resetMatch=make('button','diff-match-clear','plain'),findInfo=make('div','diff-match-status','ig-snapshot-note');
    const finderBar=make('div','','ig-snapshot-bar');
    const context=make('section','diff-context','ig-context'),contextBar=make('div','','ig-snapshot-bar');
    const closeContext=make('button','diff-context-close','plain'),contextTitle=make('h4'),columns=make('div','','ig-context-columns');
    context.id='ig-diff-context-'+(++snapshotPanelSerial);
    contextTitle.id=context.id+'-title';contextTitle.tabIndex=-1;
    context.setAttribute('aria-labelledby',contextTitle.id);context.setAttribute('role','region');
    contextBar.append(contextTitle,closeContext);context.append(contextBar,columns);
    find.type='search';find.maxLength=snapshotQueryLimit;find.autocomplete='off';find.spellcheck=false;
    for(const n of [status,summary,findInfo])n.setAttribute('role','status');
    diff.tabIndex=0;diff.setAttribute('role','region');
    finderBar.append(backMatch,nextMatch,resetMatch);search.append(find,finderBar,findInfo);
    selectors.append(filter,files);bar.append(pin,compare,compareAB,clear);pages.append(prev,pageInfo,next);
    const strip=make('div','','ig-snapshot-strip');
    strip.append(bases,bar);
    panel.append(strip,direction,status,selectors,summary,search,diff,context,pages);
    win.rdtReading?.bind(pin,()=>tr('在当前窗口保留一份输入文件。修改参数后可比较文件与行差异。',
        'Keep this input in the current window. After editing, compare files and changed lines.'));
    const pageSize=60;
    // At rest: at most two complete baselines and one current generated preview
    // (3 × 16 files / 2 million UTF-16 units). Only one file has derived rows.
    const baselines=[null,null],preferred=['','',''];
    let slot=0,current,error='invalid',report,entry,active,page=0,closed=false,kind='all',pair=false;
    let contextRow=-1,contextTab=-1;
    let matches=[],match=-1,localeCheck,localeTimer;
    const slotName=()=>panels[slot];
    const baseline=()=>baselines[slot];
    const label=(zh,en)=>tr(zh,en)+' '+slotName();
    const preference=()=>pair?2:slot;
    const sides=()=>pair?[baselines[0],baselines[1]]:[baseline(),current];
    const sideLabels=()=>pair?[tr('快照 A','Snapshot A'),tr('快照 B','Snapshot B')]:
        [label('基准','Baseline'),tr('当前预览','Current preview')];
    const pieces=text=>{
        const eol=/\r\n?$|\n$/.exec(text)?.[0]||'';
        return [text.slice(0,text.length-eol.length),
            eol==='\r\n'?'CRLF':eol==='\n'?'LF':eol==='\r'?'CR':tr('无换行','No newline')];
    };
    const contextButton=i=>diff.querySelector('[data-context-index="'+i+'"]');
    function renderContext(){
        const result=inputSnapshotContext(active,contextRow);
        columns.replaceChildren();context.hidden=!result;
        if(!result)return;
        contextTitle.textContent=tr('差异行上下文','Changed-line context');
        closeContext.textContent=tr('关闭上下文','Close context');
        const names=sideLabels();
        for(const [i,side] of [result.left,result.right].entries()){
            const group=make('div','','ig-context-side'),title=make('h5');
            group.dataset.side=i?'right':'left';title.textContent=names[i];group.append(title);
            if(side.gap!==null){
                const note=make('p','','ig-context-gap');
                note.textContent=side.total===0?tr('此侧没有文本行。','No lines on this side.'):
                    side.gap<side.total?tr('第 '+(side.gap+1)+' 行之前的间隙；此侧没有对应变更行。',
                        'Gap before line '+(side.gap+1)+'; no changed line on this side.'):
                        tr('第 '+side.total+' 行之后的间隙；此侧没有对应变更行。',
                            'Gap after line '+side.total+'; no changed line on this side.');
                group.append(note);
            }
            for(const {line,text,selected} of side.rows){
                const item=make('div','','ig-context-line'),num=make('span'),body=make('code'),mark=make('span');
                item.dataset.line=String(line);
                if(selected){item.dataset.selected='true';num.setAttribute('aria-label',tr('变更行 ','Changed line ')+line);}
                const [bodyText,eol]=pieces(text);
                num.textContent=line;
                const cut=bodyText.length>768;
                // These are only contextual excerpts; keep the original diff,
                // line endings and line numbers exact, and label any clipping.
                const end=cut&&/[\uD800-\uDBFF]/.test(bodyText[767])?767:768;
                body.textContent=cut?bodyText.slice(0,end)+tr(' …（截断）',' … (truncated)'):bodyText;
                mark.textContent=eol;item.append(num,body,mark);group.append(item);
            }
            columns.append(group);
        }
    }
    function chooseContext(index){
        if(contextRow===index){hideContext();return;}
        const prevButton=contextButton(contextRow);
        prevButton?.setAttribute('aria-expanded','false');
        if(prevButton)prevButton.textContent=tr('查看上下文','View context');
        contextRow=contextTab=index;
        const button=contextButton(index);
        button?.setAttribute('aria-expanded','true');
        if(button)button.textContent=tr('隐藏上下文','Hide context');
        renderContext();contextTitle.focus();
    }
    function hideContext(){
        const button=contextButton(contextRow);
        button?.setAttribute('aria-expanded','false');
        if(button)button.textContent=tr('查看上下文','View context');
        contextRow=-1;renderContext();(button??diff).focus();
    }
    function moveContextTab(index){
        const old=contextButton(contextTab);
        if(old)old.tabIndex=-1;
        contextTab=index;
        const button=contextButton(index);
        if(button)button.tabIndex=0;
        return button;
    }

    function setPageFocus(previous){
        // Chromium blurs a button when it becomes disabled. Transfer focus
        // explicitly so a keyboard user can reverse direction at either edge.
        if(previous===prev&&prev.disabled&&!next.disabled)next.focus({preventScroll:true});
        if(previous===next&&next.disabled&&!prev.disabled)prev.focus({preventScroll:true});
    }
    function showRows({keepScroll=false,reveal=false}={}){
        const x=diff.scrollLeft,y=diff.scrollTop,focus=doc.activeElement;
        const focusedIndex=focus?.dataset.contextIndex===undefined?-1:Number(focus.dataset.contextIndex);
        diff.replaceChildren();
        const rows=active?.rows||[],start=page*pageSize,end=Math.min(start+pageSize,rows.length);
        if(contextRow<start||contextRow>=end)contextRow=-1;
        if(contextTab<start||contextTab>=end)contextTab=start;
        diff.hidden=!rows.length;pages.hidden=rows.length<=pageSize;
        prev.disabled=page===0;next.disabled=end>=rows.length;
        pageInfo.textContent=pages.hidden?'':(start+1)+'–'+end+' / '+rows.length;
        setPageFocus(focus);
        let target;
        for(let i=start;i<end;i++){
            const {change,line,text}=rows[i];
            const row=make('div','','ig-diff-row'),num=make('span'),body=make('code'),mark=make('span');
            row.dataset.change=change;
            num.textContent=(change==='remove'?'− ':'+ ')+line;
            const [content,eol]=pieces(text);
            const hit=i===matches[match]?content.indexOf(find.value):-1;
            if(hit>=0){
                const highlight=make('mark');
                highlight.textContent=content.slice(hit,hit+find.value.length);
                body.append(doc.createTextNode(content.slice(0,hit)),highlight,doc.createTextNode(content.slice(hit+find.value.length)));
                row.dataset.match='true';target=row;
            }else body.textContent=content;
            mark.textContent=eol;
            const button=make('button','diff-context-toggle','ig-context-toggle');
            button.dataset.contextIndex=String(i);button.tabIndex=i===contextTab?0:-1;
            button.textContent=i===contextRow?tr('隐藏上下文','Hide context'):tr('查看上下文','View context');
            button.setAttribute('aria-controls',context.id);
            button.setAttribute('aria-expanded',String(i===contextRow));
            button.setAttribute('aria-label',tr('查看上下文：','Context for ')+
                sideLabels()[change==='remove'?0:1]+tr('，第 '+line+' 行',', line '+line));
            button.onfocus=()=>moveContextTab(i);
            button.onclick=()=>chooseContext(i);
            row.append(num,body,mark,button);diff.append(row);
        }
        renderContext();
        if(focusedIndex!==-1&&!diff.hidden)(contextButton(focusedIndex)??contextButton(contextTab))?.focus({preventScroll:true});
        if(context.hidden&&context.contains(focus)&&!diff.hidden)diff.focus({preventScroll:true});
        diff.scrollTop=keepScroll?y:0;diff.scrollLeft=keepScroll?x:0;
        if(reveal&&target){
            const offset=target.getBoundingClientRect().top-diff.getBoundingClientRect().top;
            if(offset<0||offset+target.offsetHeight>diff.clientHeight)diff.scrollTop+=offset-4;
        }
    }
    function showMatchStatus(){
        backMatch.disabled=nextMatch.disabled=!matches.length;
        resetMatch.disabled=!find.value;
        findInfo.textContent=!find.value?'':!matches.length?tr('未找到匹配的差异行。','No matching changed lines.'):
            tr('匹配行 ','Matching line ')+(match+1)+' / '+matches.length;
    }
    function updateMatches(move=true){
        matches=inputSnapshotMatchRows(active,find.value);match=matches.length?0:-1;
        if(move&&match>=0)page=Math.floor(matches[match]/pageSize);
        showMatchStatus();
        if(move)showRows({reveal:match>=0});
    }
    function advanceMatch(step){
        if(!matches.length)return;
        match=(match+step+matches.length)%matches.length;
        page=Math.floor(matches[match]/pageSize);showMatchStatus();showRows({reveal:true});
    }
    function clearQuery(){
        find.value='';matches=[];match=-1;
    }
    function listFiles(preserve=''){
        const entries=inputSnapshotFilter(report||[],kind),display=panel.dataset.state==='changed';
        selectors.hidden=!display;files.replaceChildren();
        for(const {name,kind:key} of display?entries:[]){
            const option=make('option');
            option.value=name;option.textContent=name+' · '+kindLabel(key);files.append(option);
        }
        files.hidden=!entries.length;
        if(!display||!entries.length)return '';
        const accepts=name=>entries.some(item=>item.name===name);
        return files.value=accepts(preserve)?preserve:accepts(preferred[preference()])?preferred[preference()]:
            (entries.find(item=>item.kind!=='same')||entries[0]).name;
    }
    function kindLabel(key){
        return {all:tr('所有文件','All files'),added:tr('新增','Added'),removed:tr('移除','Removed'),
            changed:tr('已修改','Modified'),same:tr('相同','Unchanged')}[key];
    }
    function describeFile(){
        const none=!entry&&panel.dataset.state==='changed';
        summary.hidden=!entry&&!none;
        if(none)summary.textContent=tr('没有符合此筛选的文件。','No files match this filter.');
        else if(!entry)summary.textContent='';
        else if(entry.kind==='same')summary.textContent=tr('内容一致。','Identical text.');
        else{
            const limit=tr('文件超过 40,000 行或单行超过 65,536 字符，未展开或搜索行差异。',
                'Line details and search unavailable: more than 40,000 lines or 65,536 characters on one line.');
            summary.textContent=!active?limit:!active.rows.length?tr('空文件。','Empty file.'):
                (pair?tr('− 快照 A：','− Snapshot A: ')+active.removed+tr('　+ 快照 B：','　+ Snapshot B: ')+active.added:
                    tr('− 基准行：'+active.removed+'　+ 当前行：'+active.added,
                       '− Baseline: '+active.removed+'　+ Current: '+active.added))+
                (active.coarse?tr(' · 大段变动按位置对齐，插入或删除可能使更多行显示为变动。',
                    ' · Large edit: positional alignment may count shifted lines as changes.'):'');
        }
        search.hidden=!active?.rows.length;find.disabled=search.hidden;
    }
    function loadFile(name,keepQuery=false){
        entry=name?report?.find(item=>item.name===name):undefined;
        const [left,right]=sides();
        active=entry&&entry.kind!=='same'?inputSnapshotDiff(left.get(name)??'',right.get(name)??'',{withContext:true}):null;
        page=0;contextRow=contextTab=-1;
        if(!keepQuery)clearQuery();
        describeFile();
        if(keepQuery)updateMatches();else{updateMatches(false);showRows();}
    }
    function syncButtons(){
        pin.disabled=!!baseline()||!current;
        compare.disabled=!baseline()||!current;
        compareAB.disabled=!baselines.every(Boolean);
        clear.disabled=!baseline();
    }
    function render({translation=false,restoreFile=''}={}){
        const last=entry?.name,changed=report?.filter(item=>item.kind!=='same')??[];
        const state=pair?(changed.length?'changed':'same'):error==='over-limit'?error:
            !current?(baselines.some(Boolean)?'stale':'invalid'):!baseline()?'ready':!report?'pinned':changed.length?'changed':'same';
        panel.dataset.state=state;panel.dataset.slot=slotName();panel.dataset.comparison=pair?'a-b':'current';
        panel.setAttribute('aria-label',tr('生成预览快照','Generated preview snapshot'));
        bases.setAttribute('aria-label',tr('选择对比基准','Choose a baseline'));
        slots.forEach((button,i)=>{
            button.setAttribute('aria-pressed',String(slot===i));
            button.dataset.pinned=String(Boolean(baselines[i]));
            button.textContent=panels[i]+(baselines[i]?tr(' · 已固定',' · Pinned'):tr(' · 空',' · Empty'));
        });
        pin.textContent=tr('固定快照','Pin snapshot');
        pin.setAttribute('aria-label',label('固定快照','Pin snapshot'));
        compare.textContent=tr('比较差异','Compare');
        compare.setAttribute('aria-label',label('与基准比较','Compare with baseline'));
        compareAB.textContent=tr('比较 A → B','Compare A → B');
        compareAB.setAttribute('aria-pressed',String(pair));
        direction.hidden=!pair;
        direction.textContent=tr('快照 A（旧）→ 快照 B（新）；不含当前预览。','Snapshot A (old) → Snapshot B (new); excludes the current preview.');
        clear.textContent=tr('清除快照','Clear snapshot');
        clear.setAttribute('aria-label',label('清除快照','Clear snapshot'));
        syncButtons();
        filter.setAttribute('aria-label',tr('按文件变化类型筛选','Filter files by change type'));
        for(const [i,key] of snapshotKinds.entries()){
            const option=filter.options[i]??make('option');
            option.value=key;option.textContent=kindLabel(key);
            if(!option.parentNode)filter.append(option);
        }
        filter.value=kind;
        files.setAttribute('aria-label',tr('选择对比文件','Choose a file to compare'));
        diff.setAttribute('aria-label',pair?tr('快照 A 到快照 B 的行差异','Line changes from snapshot A to B'):
            tr('基准和当前文件的行差异','Line changes from baseline to current'));
        prev.textContent=tr('上一页','Previous');next.textContent=tr('下一页','Next');
        find.placeholder=tr('查找差异行（区分大小写）','Find changed lines (case-sensitive)');
        find.setAttribute('aria-label',find.placeholder);
        backMatch.textContent=tr('上一个匹配','Previous match');
        nextMatch.textContent=tr('下一个匹配','Next match');
        resetMatch.textContent=tr('清除查找','Clear search');
        const notices={
            invalid:tr('预览有效后可固定快照。','Pin a snapshot once the preview is valid.'),
            ready:tr('修改参数前可固定此基准，只在此窗口保留。','Pin this baseline before editing. Kept only in this window.'),
            pinned:label('已固定基准','Pinned baseline')+tr('。修改参数后比较。','. Edit parameters, then compare.'),
            stale:tr('已保留快照，请等预览有效后再比较。','Snapshots retained. Wait for a valid preview to compare.'),
            'over-limit':tr('仅快照超限：每套最多 16 个文件，共 200 万字符。','Snapshot limit: 16 files and 2 million characters per set.')+
                (baselines.some(Boolean)?tr(' 已保留已固定的快照。',' Pinned snapshots retained.'):''),
            same:tr('文件名和内容均一致。','All file names and contents match.'),
            changed:tr('有差异的文件：','Files with differences: ')+changed.length+' / '+(report?.length??0)
        };
        status.textContent=notices[state];
        status.hidden=Boolean(win.rdtReading)&&state==='ready';
        const name=listFiles(translation?last:restoreFile);
        if(translation&&name===(last??'')){describeFile();showMatchStatus();showRows({keepScroll:true});}
        else loadFile(name);
    }
    function discardLocale(){
        win.clearTimeout(localeTimer);localeCheck=null;
    }
    function changeLanguage(){
        discardLocale();
        // Some hosts regenerate even though only label language was changed.
        // Hide rows during validation; restore only after exact file equality.
        if(!pair&&report&&current){
            localeCheck={current,file:entry?.name,page,query:find.value,match,contextRow,contextTab,top:diff.scrollTop,left:diff.scrollLeft};
            localeTimer=win.setTimeout(discardLocale,400);
        }
        render({translation:true});
    }
    function update(list){
        if(closed)return;
        ({files:current,error}=captureInputSnapshot(list,engine));
        // The two frozen operands are unaffected by host edits, invalid
        // previews and language-driven transient regeneration.
        if(pair){syncButtons();return;}
        const replay=localeCheck;
        if(current||error==='over-limit')discardLocale();
        const same=replay&&current&&baseline()&&current.size===replay.current.size&&
            [...current].every(([name,text])=>replay.current.get(name)===text);
        report=same?inputSnapshotFiles(baseline(),current):null;
        render({restoreFile:same?replay.file:''});
        if(same&&files.value===replay.file&&active){
            find.value=replay.query;updateMatches(false);
            match=replay.match<matches.length?replay.match:match;
            page=Math.min(replay.page,Math.max(0,Math.ceil(active.rows.length/pageSize)-1));
            ({contextRow,contextTab}=replay);
            showMatchStatus();showRows();diff.scrollTop=replay.top;diff.scrollLeft=replay.left;
        }
    }
    slots.forEach((button,i)=>{button.onclick=()=>{
        if(closed||(slot===i&&!pair))return;
        discardLocale();slot=i;pair=false;kind='all';report=null;render();
    };});
    pin.onclick=()=>{
        if(closed||!current||baseline())return;
        discardLocale();baselines[slot]=current;render();compare.focus();
    };
    compare.onclick=()=>{
        if(closed||!current||!baseline())return;
        discardLocale();if(pair)kind='all';
        pair=false;report=inputSnapshotFiles(baseline(),current);render();
    };
    compareAB.onclick=()=>{
        if(closed||!baselines.every(Boolean)||pair)return;
        discardLocale();pair=true;kind='all';report=inputSnapshotFiles(...baselines);render();
    };
    clear.onclick=()=>{
        discardLocale();baselines[slot]=null;preferred[slot]=preferred[2]='';pair=false;kind='all';report=null;render();
        if(current)pin.focus();else slots[slot].focus();
    };
    closeContext.onclick=hideContext;
    context.onkeydown=event=>{
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();hideContext();}
    };
    diff.onkeydown=event=>{
        const index=Number(event.target?.dataset.contextIndex);
        if(!Number.isInteger(index))return;
        const start=page*pageSize,end=Math.min(start+pageSize,active.rows.length);
        const dest={ArrowDown:index+1,ArrowUp:index-1,Home:start,End:end-1}[event.key];
        if(dest===undefined)return;
        event.preventDefault();event.stopPropagation();
        moveContextTab(Math.max(start,Math.min(end-1,dest)))?.focus();
    };
    files.onchange=()=>{discardLocale();preferred[preference()]=files.value;loadFile(files.value,true);};
    filter.onchange=()=>{discardLocale();kind=filter.value;loadFile(listFiles(entry?.name),true);};
    find.oninput=()=>{discardLocale();updateMatches();};
    find.onkeydown=event=>{
        if(event.isComposing||(event.key==='Escape'&&!find.value))return;
        if(event.key==='Enter'||event.key==='Escape'){
            event.preventDefault();event.stopPropagation();
            if(event.key==='Escape'){clearQuery();updateMatches();return;}
            advanceMatch(event.shiftKey?-1:1);
        }
    };
    backMatch.onclick=()=>advanceMatch(-1);nextMatch.onclick=()=>advanceMatch(1);
    resetMatch.onclick=()=>{clearQuery();updateMatches();find.focus();};
    prev.onclick=()=>{if(page>0){discardLocale();page--;showRows();}};
    next.onclick=()=>{if((page+1)*pageSize<active?.rows.length){discardLocale();page++;showRows();}};
    for(const type of ['input','change','click'])panel.addEventListener(type,event=>event.stopPropagation());
    function dispose(){
        if(closed)return;
        closed=true;discardLocale();
        baselines.fill(null);current=report=entry=active=null;clearQuery();
        files.replaceChildren();diff.replaceChildren();columns.replaceChildren();panel.remove();
        win.removeEventListener('rdt-language-change',changeLanguage,true);
        signal?.removeEventListener('abort',dispose);
    }
    if(signal?.aborted)dispose();
    else{
        parent.append(panel);
        win.addEventListener('rdt-language-change',changeLanguage,true);
        signal?.addEventListener('abort',dispose,{once:true});
        render();
    }
    return {update,dispose};
}
