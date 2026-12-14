import {bare,forceFileType} from './spectra-core.mjs';

export function nativeControls({ui,kind,initial,names,host,fields,dataList,help,modified,inspectCenters}){
    const {tr,field,input,select,el}=ui;
    const first=(...patterns)=>patterns.map(pattern=>names.find(n=>pattern.test(bare(n)))).find(Boolean)||'';
    const name=bare(initial);
    const controls={},state={};
    const box=el('div','sp-parameters'),top=el('div','sp-entry'),parameters=el('div','sp-fields');
    const caution=el('p','rs-sub sp-task-tip');
    fields.append(box);box.append(top,parameters);
    const keyFor=id=>id==='symmetry'&&controls.task?.value==='displace'?'reduceDisplacements':id;
    const store=(key,n)=>state[keyFor(key)]=n.type==='checkbox'?n.checked:n.value.trim();
    function add(key,label,n,{tip='',refresh=false,parent=parameters,wide=false}={}){
        controls[key]=n;
        n.oninput=()=>{store(key,n);modified();};
        n.onchange=()=>{store(key,n);modified();if(refresh)refreshForm();};
        const control=field(label,n,tip);
        if(wide)control.classList.add('sp-wide');
        parent.append(control);return n;
    }
    const menu=(key,label,items,value=items[0][0],options={})=>add(key,label,select('calc-'+key,items,state[key]??value),options);
    const flag=(key,label,value,tip,refresh=false)=>add(key,label,input('checkbox','calc-'+key,{checked:state[keyFor(key)]??value}),{tip,refresh});
    const num=(key,label,value,props={},tip)=>add(key,label,input('number','calc-'+key,{value:state[key]??value,step:'any',...props}),{tip});
    const text=(key,label,value,placeholder='',tip='',file=false)=>{
        const n=input('text','calc-'+key,{value:state[key]??value,placeholder,spellcheck:false,maxLength:file?255:500});
        if(file)n.setAttribute('list',dataList.id);
        return add(key,label,n,{tip});
    };
    const file=(key,label,value,placeholder)=>text(key,label,value,placeholder,'',true);
    const multi=(key,label,value,tip,rows=2)=>{
        const n=ui.ref(el('textarea'),'calc-'+key);
        Object.assign(n,{value:state[key]??value,rows,spellcheck:false,maxLength:32000});
        return add(key,label,n,{wide:true,tip});
    };
    const poscar=()=>{
        if(host&&flag('useFrame',tr('用当前工作副本','Use working copy'),true,
            tr('只读取当前原子与晶胞。生成的新文件不改动原结构。','Use current sites and cell. New files leave the source unchanged.'),true).checked)return;
        file('poscar',tr('结构文件','Structure'),first(/^POSCAR$/i,/^CONTCAR$/i),'POSCAR');
    };
    const grid=()=>text('mesh',tr('Γ 中心网格','Γ-centered mesh'),'6 6 6','6 6 6',
        tr('三个数对应倒易晶格方向。应按目标量测试网格收敛。','Three reciprocal directions. Check mesh convergence for your observable.'));
    const yaml=()=>file('yaml',tr('位移与晶胞','Displacements and cell'),/^phonopy_disp\.ya?ml$/i.test(name)?initial:first(/^phonopy_disp\.ya?ml$/i,/^phonopy\.ya?ml$/i),'phonopy_disp.yaml');
    const thermalRange=()=>{
        num('low',tr('起始温度 (K)','Start (K)'),0,{min:0});
        num('high',tr('终止温度 (K)','End (K)'),1000,{min:0});
        num('step',tr('温度间隔 (K)','Interval (K)'),10,{min:.0001});
        num('cutoff',tr('频率截断 (THz)','Cutoff (THz)'),.01,{min:0},tr('不计入热力学的频率上限。负频不会被取绝对值。','Modes at or below this value are excluded from thermodynamics. Negative values are never sign-flipped.'));
        num('width',tr('DOS 展宽 σ (THz)','DOS width σ (THz)'),.15,{min:.00001});
        flag('projected',tr('分原子振动态密度','Site-resolved DOS'),false,tr('需本征向量和完整网格或仅按时间反演约化的内部网格。','Requires eigenvectors and a full mesh or internally paired q and −q.'));
    };
    const pathInput=(phonon=true)=>{
        const pathSource=menu('pathSource',tr('路径来源','Path source'),[['manual',tr('输入分数坐标','Enter fractional points')],['file',tr('读路径文件','Read path file')],...(!phonon?[['example',tr('按晶格度量示例','Example for lattice metric')]]:[])],!phonon&&first(/^KPATH\.in$/i)?'file':'manual',{refresh:true});
        if(pathSource.value==='file')file('pathFile',tr('原胞对应的倒易路径','Reciprocal path for this primitive cell'),/^KPATH\.in$/i.test(name)?initial:first(/^KPATH\.in$/i,/^KPOINTS$/i),'KPATH.in');
        num('samples',tr('每段采样点','Points per segment'),41,{min:2,max:1001,step:1});
        if(phonon)file('born',tr('极性晶体 · Γ 方向修正','Polar · Γ directional limit'),'',tr('可选，完整 BORN','Optional full BORN'));
        if(pathSource.value==='manual')multi('path',tr('路径 · 标签和 q 分量，用分号连接，竖线断开','Path · label and q components. Semicolon connects, | separates'),
            'Γ 0 0 0; A 1/2 0 0; B 1/2 1/2 0; Γ 0 0 0',
            tr('示例 A、B 只是路径点名。请核对是否适合你的原胞。','A and B are example names. Verify the path for this primitive cell.'));
    };
    const choose={
        vaspkit:[
            ['bands',tr('能带、带边与轨道投影','Bands, band edges and projections')],
            ['doscar',tr('态密度、轨道中心与积分','DOS, orbital centers and integrals')],
            ['gaussian',tr('从带权网格计算态密度','Calculate DOS from a weighted mesh')],
            ['elastic',tr('弹性张量与方向模量','Elastic tensor and directional moduli')],
            ['kpath',tr('布里渊区、路径与输入','Brillouin zone, paths and inputs')]
        ],
        cohp:[['bonding',tr('局域轨道 COHP 与积分','Localized COHP and integrals')]],
        thermal:[
            ['path',tr('声子谱与振动模态','Dispersion and vibrations')],
            ['mesh',tr('振动态密度与热力学','Vibrational DOS and thermodynamics')],
            ['mesh-file',tr('从已有网格积分','Integrate an existing mesh')],
            ['qha',tr('准谐体积与自由能','Quasiharmonic volume and free energy')],
            ['displace',tr('生成有限位移结构','Generate displaced supercells')],
            ['collect',tr('从静态力回收并计算','Collect static forces and calculate')]
        ]
    };
    const defaultKey=kind==='thermal'?(/^e-v\.dat$/i.test(name)?'qha':/^mesh\.ya?ml$/i.test(name)?'mesh-file':
        first(/^FORCE_(?:SETS|CONSTANTS)$/i)?'path':first(/^mesh\.ya?ml$/i)?'mesh-file':first(/^e-v\.dat$/i)?'qha':
        first(/^phonopy_disp\.ya?ml$/i)?'collect':'displace'):
        kind==='vaspkit'?(/^(?:ELASTIC_TENSOR(?:\.in)?|OUTCAR(?:[._-].+)?)$/i.test(name)?'elastic':/^KPATH\.in$/i.test(name)?'kpath':/^DOSCAR/i.test(name)?'doscar':/^(?:PROCAR|EIGENVAL)/i.test(name)?'bands':first(/^EIGENVAL$/i,/^PROCAR$/i)?'bands':
            first(/^DOSCAR$/i)?'doscar':first(/^ELASTIC_TENSOR(?:\.in)?$/i)?'elastic':first(/^KPATH\.in$/i)||host?'kpath':'bands'):undefined;
    const task=menu('task',tr('计算内容','Calculation'),choose[kind],defaultKey,{parent:top,refresh:true});
    top.append(caution);
    function elasticity(){
        const formatted=/^ELASTIC_TENSOR(?:\.in)?$/i;
        const outcar=/^OUTCAR(?:[._-].+)?$/i;
        const matrix=formatted.test(name)?initial:first(formatted);
        const source=menu('elasticSource',tr('刚度矩阵来源','Stiffness source'),[
            ['outcar','VASP OUTCAR'],['matrix',tr('矩阵文件','Matrix file')],['paste',tr('粘贴 6 × 6 矩阵','Paste a 6 × 6 matrix')]
        ],matrix&&!outcar.test(name)?'matrix':'outcar',{refresh:true}).value;
        if(source==='outcar'){
            file('elasticOutcar',tr('弹性计算输出','Elastic output'),outcar.test(name)?initial:first(/^OUTCAR$/i,outcar),'OUTCAR');
            help.textContent=tr('读取标有单位和方向的弹性表。常见设置为 IBRION = 6、ISIF ≥ 3。请核对结构弛豫、截断能及应力收敛。','Reads labeled elastic blocks with units. Typical settings include IBRION = 6 and ISIF ≥ 3. Check relaxation, cutoff and stress convergence.');
        }else{
            if(source==='matrix')file('elasticMatrix',tr('矩阵文件','Matrix file'),matrix,'ELASTIC_TENSOR.in');
            menu('elasticUnit',tr('输入单位','Input units'),[['GPa','GPa'],['kbar','kbar']]);
            menu('elasticOrder',tr('无标签时的行列顺序','Order without labels'),[
                ['voigt','XX YY ZZ YZ XZ XY'],['vasp','XX YY ZZ XY YZ ZX']
            ]);
            if(source==='paste')multi('stiffness',tr('每行六个数值，换行分隔','Six numbers per row, one row per line'),'',tr('粘贴应力与工程应变之间的刚度矩阵，使用空格或制表符分列。','Paste the stiffness matrix for engineering strains. Separate entries with spaces or tabs.'),6);
            help.textContent=tr('支持三维工程应变刚度矩阵。行列标签优先。请核对单位与剪切顺序，二维 N/m 数据不适用。','Use 3D stiffness for engineering strains. Explicit labels take priority. Check units and shear order. 2D data in N/m are unsupported.');
        }
        file('elasticCell',tr('晶向参照晶胞（可选）','Direction cell (optional)'),'','POSCAR / CONTCAR');
        caution.textContent=tr('晶向 [uvw] 使用指定晶胞，留空时仅采用同一计算段唯一的直接晶格。请核对晶胞与刚度矩阵的坐标轴。','[uvw] uses the selected cell, or the unique direct lattice of this run if left blank. Check the cell and stiffness axes.');
    }
    function electronic(k){
        if(k==='elastic')return elasticity();
        poscar();
        if(k==='kpath'){
            pathInput(false);
            if(flag('prepare',tr('附上静态和能带输入模板','Include SCF and band templates'),false,
                tr('生成 POSCAR、INCAR 和 KPOINTS，另需自行检查赝势和收敛。','Generate POSCAR, INCAR and KPOINTS. Verify pseudopotentials and convergence separately.'),true).checked){
                text('scfMesh',tr('静态 Γ 中心网格','SCF Γ-centered mesh'),'6 6 6');
                num('encut','ENCUT (eV)',520,{min:1});
                num('nedos','NEDOS',2001,{min:2,step:1,max:300000});
                menu('lmax','LMAXMIX',[['2','2 · s, p'],['4','4 · d'],['6','6 · f']],'4');
            }
            caution.textContent=tr('按实际晶胞构建第一布里渊区并预览折线路径。可输出电子或声子计算用的路径。','Preview the first Brillouin zone and path for this cell. Export paths for electronic or phonon calculations.');
            help.textContent=tr('路径坐标相对倒易基矢。请使用与 KPATH.in 对应的原胞，输入例子不是自动识别的高对称点。','Use the same primitive basis as KPATH.in. Example fractional coordinates are not automatically assigned symmetry labels.');
            return;
        }
        const dosOnly=k==='doscar',bands=k==='bands';
        const match=(pattern,fallback)=>pattern.test(name)?initial:first(fallback);
        let projected=dosOnly;
        if(!dosOnly){
            file('eigenval',tr('本征值','Eigenvalues'),match(/^EIGENVAL/i,/^EIGENVAL$/i),'EIGENVAL');
            file('kpoints',bands?tr('线模式路径','Line-mode path'):tr('自动网格','Automatic mesh'),first(/^KPOINTS$/i),'KPOINTS');
            projected=flag('bandProjection',tr('读取轨道投影','Read orbital projections'),/^PROCAR/i.test(name)||!first(/^EIGENVAL$/i)&&!!first(/^PROCAR$/i),
                tr('有完整的 PROCAR 时可以将 EIGENVAL 留空。','With a complete PROCAR, EIGENVAL may be left blank.'),true).checked;
            if(projected)file('procar',tr('原子轨道权重','Orbital weights'),match(/^PROCAR/i,/^PROCAR$/i),'PROCAR');
        }
        file('incar',tr('输入参数 · 可选','Settings · optional'),first(/^INCAR$/i),'INCAR');
        menu('spinType',tr('自旋方式','Spin treatment'),[['auto',tr('由 INCAR 确定','From INCAR')],['normal',tr('普通或共线','Scalar or collinear')],['spinor',tr('非共线或 SOC','Noncollinear or SOC')]]);
        const reference=dosOnly?'dos':menu('reference',tr('费米能来源','Fermi reference'),[['dos','DOSCAR'],['outcar','OUTCAR'],['manual',tr('手动填写','Manual')]],
            first(/^DOSCAR$/i)?'dos':'manual',{refresh:true}).value;
        if(reference==='dos'){
            file('doscar',tr('态密度文件','DOS file'),match(/^DOSCAR/i,/^DOSCAR$/i),'DOSCAR');
            if(bands)flag('linkDos',tr('联动显示 DOS','Link DOS'),true);
        }else if(reference==='outcar')file('refOutcar',tr('静态自洽结果','SCF output'),first(/^OUTCAR$/i),'OUTCAR');
        else num('fermi',tr('费米能 (eV)','Fermi level (eV)'),'');
        if(dosOnly)projected=flag('siteDos',tr('读取分波态密度','Site-projected DOS'),false,
            tr('需要逐原子的投影块。关闭时显示文件中的总态密度。','Requires per-site projection blocks. Disable for total DOS.'),true).checked;
        if(projected){
            text('ionSites',tr('原子编号','Site indices'),host?.site>=0?String(host.site+1):'',tr('全部或 1,3-5','All or 1,3-5'));
            text('elements',tr('元素筛选','Elements'),'',tr('可选，如 Si O','Optional, e.g. Si O'),
                tr('同时指定元素和编号时取交集。','When both filters are set, use the intersection.'));
            menu('detail',tr('轨道分组','Orbitals'),[['shell',tr('按壳层合计','By shell')],['component',tr('每个分量','Resolved')]]);
            if(!dosOnly)menu('orbital',tr('读取范围','Projection range'),[['all',tr('全部可用列','All available')],['tot',tr('合计','Total')],...['s','p','d','f'].map(s=>[s,s])]);
        }
        if(k==='gaussian')energySettings();
        caution.textContent=dosOnly?tr('按选定原子和轨道合计，计算能量区间内的态数、能量中心和宽度。','Sum sites and orbitals and calculate the state count, energy center and width over an interval.'):
            bands?tr('核对每个 k 点的坐标、能量和带号后绘制能带，用占据数判断采样带隙。','Check k positions, energies and indices before plotting. Estimate the sampled gap from occupations.'):
            tr('按 k 点权重求和并以高斯核展宽。需要静态均匀网格，不能使用线模式路径。','Sum weighted k points and apply Gaussian broadening. Use a uniform static mesh, not a line path.');
        help.textContent=dosOnly?tr('结构必须保持计算时的原子顺序。非共线或 SOC 只提取电荷部分。','Preserve the original site order. Noncollinear and SOC projections use charge only.'):
            tr('请使用同一结构的静态自洽费米能。核对文件是否来自对应计算，特别是自旋和原子顺序。','Use the static SCF reference for this structure. Check that all files match, especially spin and site order.');
    }
    function bonding(){
        const hr=/^.+_hr\.dat$/i.test(name)?initial:first(/_hr\.dat$/i);
        const main=file('hr',tr('哈密顿量 · 单文件或 ↑','Hamiltonian · single or ↑'),hr,'seed_hr.dat');
        const findXYZ=h=>names.find(s=>bare(s)===bare(h).replace(/_hr\.dat$/i,'_centres.xyz')&&/_centres\.xyz$/i.test(bare(s)))||'';
        const centers=file('centres',tr('轨道中心 · 可选','Centers · optional'),findXYZ(main.value),'seed_centres.xyz');
        main.addEventListener('change',()=>{state.centres=centers.value=findXYZ(main.value);});
        const inspect=ui.btn(tr('检查轨道归属','Inspect centers'),'calc-centers',inspectCenters,'plain');
        parameters.append(inspect);
        const spin=menu('spin',tr('自旋计数','Spin counting'),[
            ['paired',tr('简并 · 每态计两次','Degenerate · ×2')],
            ['single',tr('单通道 · 每态计一次','One channel · ×1')],
            ['split',tr('↑ 和 ↓ 两份文件','Separate ↑ and ↓ files')]],'paired',{refresh:true});
        if(spin.value==='split')file('down',tr('哈密顿量 · ↓','Hamiltonian · ↓'),first(/(?:dn|down)_hr\.dat$/i),'seed_down_hr.dat');
        poscar();
        num('fermi',tr('费米能 (eV，必填)','Fermi level (eV, required)'),'',
            {required:true,placeholder:tr('与矩阵能量同基准','Same reference as H')});
        grid();
        num('maxLength',tr('键长上限 (Å)','Distance cutoff (Å)'),3.2,{min:.0001});
        text('bondSites',tr('涉及原子','Sites'),host?.site>=0?String(host.site+1):'',tr('留空为全部，例 1,3-5','Blank for all, e.g. 1,3-5'));
        energySettings();
        flag('orbitalResolved',tr('分解到轨道对','Resolve orbital pairs'),false);
        multi('mapping',tr('轨道对应的原子编号 · 每个轨道填一个，按矩阵顺序','Site for each orbital · one index per orbital in matrix order'),'',
            tr('原子从 1 起。1*3 表示前三个轨道属于原子 1。1@-1:0:0 表示轨道在原子 1 的左侧周期像上。两自旋的轨道顺序须相同。',
                'One-based sites. 1*3 assigns three orbitals to site 1. 1@-1:0:0 places an orbital on image (-1,0,0). Use identical ordering for both spins.'));
        caution.textContent=tr('适用正交局域轨道。按原子和晶格平移分解哈密顿量。需要知道各轨道中心归属，单凭能带或 DOS 无法恢复。','For orthogonal localized orbitals. Decompose the Hamiltonian by sites and lattice translations. Requires center assignments beyond bands or DOS.');
        help.textContent=tr('例如 1 1 2 2 或 1*2 2*2。原子序号从 1 开始。自动配对同名前缀的 _wsvec.dat。务必核对原子顺序、自旋和晶胞原点。','Example 1 1 2 2 or 1*2 2*2. Sites start at 1. Matching _wsvec.dat is used automatically. Check site order, spin and cell origin.');
    }
    function energySettings(){
        num('emin',tr('下限 · E − EF (eV)','Minimum E − EF (eV)'),-10,{max:-1e-7});
        num('emax',tr('上限 · E − EF (eV)','Maximum E − EF (eV)'),10,{min:1e-7});
        num('delta',tr('能量间隔 (eV)','Spacing (eV)'),.02,{min:1e-7},
            tr('从费米能向两侧取整，实际范围会覆盖输入区间。','The grid extends out from EF to cover both limits.'));
        num('sigma',tr('高斯展宽 σ (eV)','Gaussian width σ (eV)'),.1,{min:1e-7},
            tr('建议能量间隔不超过 σ 的一半，并检查网格和展宽收敛。','Use spacing ≤ σ/2 and test convergence with mesh and width.'));
    }
    function phonons(k){
        if(k==='qha'){
            num('pressure',tr('外压 (GPa)','Pressure (GPa)'),0);
            menu('eos',tr('状态方程','Equation of state'),[['vinet','Vinet'],['bm3','Birch–Murnaghan III']]);
            caution.textContent=tr('用每个 POSCAR 的体积配对 E、F 振动和 pV，求平衡体积、G、体模量、热膨胀与 Cp。','Match static and vibrational energies by volume. Minimize E + Fᵥᵢᵦ + pV for V, G, bulk modulus, expansion and Cp.');
            help.textContent=tr('同目录需要 e-v.dat 及至少五组 POSCAR-编号 和 thermal_properties.yaml-编号。必须使用同一计算胞口径。','Use e-v.dat and ≥5 matching POSCAR-index and thermal_properties.yaml-index pairs with the same cell normalization.');
            return;
        }
        if(k==='displace'){
            poscar();
            text('dim',tr('超胞倍数','Supercell repeats'),'2 2 2');
            num('amplitude',tr('位移幅度 (Å)','Displacement (Å)'),.01,{min:.00001,max:.5});
            flag('paired',tr('正负成对位移','Paired ± displacements'),true,tr('正负位移可抵消与位移无关的残余力。','Opposite displacements cancel a constant residual force.'));
            flag('symmetry',tr('用晶体对称性约化','Reduce by crystal symmetry'),false);
            if(flag('includeStatic',tr('附上静态力输入模板','Include static force templates'),true,'',true).checked){
                num('encut','ENCUT (eV)',520,{min:1});text('kmesh',tr('超胞 k 网格','Supercell k mesh'),'2 2 2');
            }
            caution.textContent=tr('把当前结构当作参考胞。预览每个位移，再保存独立输入。未执行电子结构求解。','Use the supplied cell as the reference. Preview displacements before saving. Electronic forces are not evaluated here.');
            help.textContent=tr('磁性、有序缺陷或等位点不等价时请关闭约化。模板不含赝势，请核对势的顺序和收敛性。','Disable symmetry reduction for inequivalent magnetic sites or ordered defects. Verify convergence and potential order. Potentials are excluded.');
            return;
        }
        if(k==='mesh-file'){
            file('meshFile',tr('带权网格','Weighted mesh'),/^mesh\.ya?ml$/i.test(name)?initial:first(/^mesh\.ya?ml$/i),'mesh.yaml');
            thermalRange();
            caution.textContent=tr('按 q 点权重对整个布里渊区求和，检查总权重和模式数。','Sum the Brillouin zone with q weights. Verify total weights and mode counts.');
            help.textContent=tr('输入频率单位为 THz。不能用一条路径代替网格。','Use THz frequencies. A path cannot replace a mesh.');
            return;
        }
        yaml();
        const collect=k==='collect';
        let force,inputType;
        if(!collect){
            const defaultForce=/^FORCE_(SETS|CONSTANTS)$/i.test(name)?initial:first(/^FORCE_CONSTANTS$/i,/^FORCE_SETS$/i);
            force=file('force',tr('受力或力常数文件','Forces or force constants'),defaultForce,'FORCE_SETS / FORCE_CONSTANTS');
            inputType=menu('input',tr('数据内容','Input type'),[['sets',tr('位移与受力','Displacements and forces')],['constants',tr('力常数矩阵','Force constants')]],
                forceFileType(defaultForce)||'sets',{tip:tr('标准文件名自动匹配。自定义文件名请按实际内容选择。','Standard filenames choose the format. For a custom filename, select the actual contents.')});
        }
        const symmetry=flag('symmetry',tr('按晶体对称性拟合','Fit using lattice symmetry'),true);
        const drift=flag('drift',tr('扣除每组平均力','Remove mean force per set'),true);
        if(!collect){
            const syncType=()=>{
                const fixed=forceFileType(force.value.trim());
                if(fixed)state.input=inputType.value=fixed;
                for(const option of inputType.options)option.disabled=!!fixed&&option.value!==fixed;
                symmetry.parentElement.hidden=drift.parentElement.hidden=inputType.value!=='sets';
            };
            for(const element of [force,inputType])for(const event of ['input','change'])element.addEventListener(event,syncType);
            syncType();
        }
        flag('asr',tr('对称化与声学求和规则','Symmetrize and enforce acoustic sum rule'),false,
            tr('投影掉刚性平移。请先核对残差，再决定是否修正。','Project out rigid translations. Inspect residuals before applying.'));
        const product=collect?menu('product',tr('输出','Output'),[['path',tr('声子谱','Dispersion')],['mesh',tr('热力学','Thermodynamics')]],'path',{refresh:true}).value:k;
        if(product==='path')pathInput();
        else{grid();thermalRange();}
        caution.textContent=collect?tr('逐个核验 disp-001/vasprun.xml 等静态计算的位移、原子、参数和收敛，再拟合力常数。','Check displacement order, atoms, settings and convergence in disp-001/vasprun.xml and subsequent files before fitting.'):
            tr('用质量加权的动力学矩阵求本征频率。支持第一类 FORCE_SETS 和文本 FORCE_CONSTANTS。','Solve the mass-weighted dynamical matrix. Type-1 FORCE_SETS and text FORCE_CONSTANTS are supported.');
        help.textContent=product==='path'?tr('路径必须对应文件中的原胞。默认示例不代表标准高对称路径。可选 BORN 只在 Γ 处作方向极限修正。','Use the primitive basis in the input. The example is not a standard symmetry path. Optional BORN adds the directional limit at Γ only.'):
            tr('使用简谐近似，负频不计入热力学。请测试网格和超胞收敛。','Harmonic approximation. Negative modes are omitted from thermodynamics. Check mesh and supercell convergence.');
    }
    function refreshForm(){
        parameters.replaceChildren();
        for(const k in controls)if(k!=='task')delete controls[k];
        help.textContent='';caution.textContent='';
        if(kind==='thermal')phonons(task.value);
        if(kind==='cohp')bonding();
        if(kind==='vaspkit')electronic(task.value);
    }
    refreshForm();
    return {controls,values(preview){
        const p={family:kind};
        for(const [key,n] of Object.entries(controls)){
            if(n.parentElement.hidden)continue;
            const v=store(key,n);p[key]=v;
            if(!preview&&n.type==='number'&&(!n.checkValidity()||!Number.isFinite(n.valueAsNumber))){
                n.focus();throw Object.assign(Error('limits'),{problem:key==='fermi'?'fermi':'limits',detail:n.parentElement.textContent});
            }
        }
        if(p.bandProjection&&!p.procar)throw Object.assign(Error('selectFile'),{problem:'selectFile',detail:'PROCAR'});
        if(preview)p.task='centers';
        return p;
    },title:()=>task.selectedOptions[0]?.textContent};
}
