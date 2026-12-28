// Generate only a fixed command vocabulary. The loaded frame is a snapshot,
// not a source of LAMMPS input text; positions belong in structure.data only.
// See https://docs.lammps.org/Commands_structure.html and read_data.html.
import {lammpsWritePlan, normalizeElementSymbol, writeLammps} from './md.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {intMax,fail,option,number,positive,count,enabled,seed,tokens} from './lammps-values.mjs';
import {drawDefaults,drawWarnings,sparseLoopIssue,velocityCommand,lammpsVelocityFrame} from './lammps-velocity.mjs';
import {isDynamics,normalizeWorkflow} from './lammps-workflow.mjs';
import {compileWorkflow,resumeChecks,resumeClockRelease} from './lammps-workflow-commands.mjs';
import {analyticPairs,filePotential,analyticCoefficients,usesPPPM,pairPackage,qeq} from './lammps-potentials.mjs';
import {verifyBuildStyles} from './lammps-build-profile.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {isInputTaskAxisKnown} from './input-task-wizard.mjs';

export const lammpsJobs=Object.freeze(['minimize','nve','nvt','npt','run0']);
export const singleJobModules=Object.freeze(['slabEnabled','equilibrateEnabled','shakeEnabled','adaptiveEnabled','heatEnabled','boxRelax','densityEnabled','langevin','msdEnabled','vacfEnabled','rdfEnabled','dumpStress']);
const longRange='lj/cut/coul/long';
const firstLog='log.lammps',continueLog='log.continue.lammps';
const relaxedData='relaxed-cell.data',densityFile='density-profile.dat';
const heatFiles=['heat-flux.dat','heat-correlation.dat'],adaptiveFile='adaptive-time.dat';
export const lammpsDensityBins=Object.freeze([2,4,8,16,32,64,128,256]);
export const lammpsPairs=Object.freeze(['lj/cut','lj/cut/coul/cut',longRange,'eam/alloy','tersoff','sw',...analyticPairs,'eam/fs','airebo','meam','reaxff','deepmd','hybrid']);
const molecular=['angle','bond','molecular','full'];

// https://docs.lammps.org/units.html and fix_nh.html. These are example
// starting points, not fitted potentials or general convergence guarantees.
export function lammpsDefaults(job='minimize',units='metal'){
    option('job',job,lammpsJobs);
    option('units',units,['metal','real','lj']);
    const dt={metal:.001,real:1,lj:.005}[units], temperature=units==='lj'?1:300;
    return {job,units,boundary:'p p p',pair:'lj/cut',epsilon:1,sigma:1,cutoff:2.5,
        ljMode:'shared',epsilonByType:'',sigmaByType:'',mix:'geometric',ljCross:'',pppmAccuracy:1e-4,
        neighborEnabled:false,neighborSkin:units==='lj' ? .3 : 2,neighborStyle:'bin',
        neighborEvery:1,neighborDelay:0,neighborCheck:true,
        minStyle:'cg',limitMove:false,minDmax:.1,minDt:dt,
        boxRelax:false,boxMode:'iso',boxTarget:0,boxTargetY:0,boxTargetZ:0,boxVmax:0.0001,boxWriteData:false,
        densityEnabled:false,densityAxis:'z',densityKind:'number',densityBins:16,
        densityEvery:10,densityRepeat:10,densityFrequency:100,
        shakeEnabled:false,shakeTolerance:0.0001,shakeIterations:20,shakeStats:0,
        slabEnabled:false,slabFactor:3,slabReflect:false,
        equilibrateEnabled:false,equilSteps:100,equilTemp:temperature,equilDamp:100*dt,
        dumpStress:false,
        heatEnabled:false,heatEvery:5,heatLagCount:20,heatFrequency:100,
        adaptiveEnabled:false,adaptSteps:100,adaptEvery:1,adaptMaxDt:dt,adaptDisplacement:0.01,
        langevin:false,langevinDamp:100*dt,langevinSeed:71384,langevinContinueSeed:92621,
        pressureMode:'iso',pressureRamp:false,endPressure:1,pressureY:1,pressureZ:1,endPressureY:1,endPressureZ:1,
        rdfEnabled:false,rdfBins:100,rdfEvery:10,rdfRepeat:10,rdfFrequency:100,rdfTypeI:'',rdfTypeJ:'',
        msdEnabled:false,msdEvery:100,msdCom:false,vacfEnabled:false,vacfEvery:5,
        pairTable:'',library:'library.meam',libraryOrder:'',aireboCut:3,aireboLJ:true,aireboTorsion:true,
        zeroCharge:false,qeqTolerance:1e-6,qeqCutoff:10,modelReady:false,
        solidStyle:'eam/alloy',hybridTypes:'',hybridPairs:'',hybridReady:false,
        potential:'',elements:'',masses:'',bond:'none',bondK:100,bondR0:1,
        dt,temperature,endTemperature:temperature,tdamp:100*dt,pressure:1,pdamp:1000*dt,
        velocity:'auto',seed:4928459,...drawDefaults,steps:1000,thermo:100,dump:0,restart:0,
        dumpCoords:'wrapped',dumpVelocity:true,dumpForce:false,thermoCell:false,thermoPressureTensor:false,
        etol:1e-6,ftol:1e-8,maxiter:1000,maxeval:10000,version:'',packages:''};
}

function typePlan(frame){
    if(!Array.isArray(frame?.atoms)||!frame.atoms.length)fail('atoms','structure','请先加载原子。','Load a structure with atoms.');
    let plan;
    try{plan=lammpsWritePlan(frame);}
    catch{fail('atomData','structure','检查原子类型、质量、电荷、分子编号和键。','Check atom types, masses, charges, molecule IDs and bonds.');}
    if(plan.groups.some(({id},i)=>id!==i+1))
        fail('typeGap','structure','请将原子类型重排为从 1 开始的连续编号。','Renumber atom types consecutively from 1.');
    plan.sparseIds=plan.idsOk&&frame.atoms.some(a=>Number(a.id)>frame.atoms.length);
    return plan;
}

// The workbench's length conversion does not convert masses or charges.
function needsMassOverride(source,units){
    return units==='lj'?source!=='lj':['lj','si','cgs','micro','nano'].includes(source);
}

// Suggestions require deliberate acceptance. Never infer an element from a mass.
export function lammpsTypeHints(frame,units='metal'){
    option('units',units,['metal','real','lj']);
    const {groups,style}=typePlan(frame);
    const preserve=!needsMassOverride(frame.sourceUnits,units);
    const masses=groups.map(({mass,symbol})=>(preserve?mass:undefined)??(units==='lj'?1:atomicWeight.get(symbol)));
    const elements=groups.map(g=>normalizeElementSymbol(g.symbol));
    return {groups,style,masses:masses.every(m=>Number.isFinite(m)&&m>0)?masses.join(' '):'',
        elements:elements.every(Boolean)?elements.join(' '):''};
}

function releaseDate(input){
    const raw=String(input??'').trim();
    if(!raw)return null;
    const date=raw.replace(/\s*(?:-\s*)?update\s*\d+$/i,'');
    const iso=/^(\d{4})-(\d\d)-(\d\d)$/.exec(date);
    const lmp=/^(\d\d?)\s*([a-z]{3})\s*(\d{4})$/i.exec(date);
    const year=Number(iso?.[1]??lmp?.[3]),day=Number(iso?.[3]??lmp?.[1]);
    const month=iso?Number(iso[2]):'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(lmp?.[2].toLowerCase())+1;
    if(!Number.isInteger(year)||year<1990||!month||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())
        fail('version','version','使用发布日期，如 22Jul2025 或 2025-07-22。','Use a release date such as 22Jul2025 or 2025-07-22.');
    return year*10000+month*100+day;
}

function installedPackages(value){
    const raw=Array.isArray(value)?value.join(' '):String(value??'').trim();
    if(!raw.trim())return null;
    // If a help listing is used, ignore all text outside the package block:
    // style names and unrelated compiler flags are not a package inventory.
    const list=raw.match(/^Installed packages:[ \t]*\r?\n(?:[ \t]*\r?\n)*([^\r\n]+(?:\r?\n[^\r\n]+)*)/im)?.[1]??raw;
    const names=tokens(list.toUpperCase());
    if(names.length===1&&names[0]==='NONE')return new Set();
    if(!names.length||names.some(n=>n==='NONE'||!/^[A-Z0-9][A-Z0-9_+-]*$/.test(n)))
        fail('packages','packages','填写已编译包列表，留空表示未知，用 none 表示无包。','Enter installed package names; leave blank if unknown, or use none for no packages.');
    return new Set(names);
}
function checkBuild(c,plan,data,manyBody,warn,version=releaseDate(c.version)){
    const packages=installedPackages(c.packages);
    // https://docs.lammps.org/Howto_type_labels.html
    // https://github.com/lammps/lammps/releases/tag/patch_17Apr2024
    const general=/ abc origin$/m.test(data), labels=/^(Atom|Bond) Type Labels$/m.test(data);
    const requires=general?'17Apr2024':labels?'15Sep2022':'';
    if(requires&&version&&version<releaseDate(requires))
        fail('versionGate','version','此 data 格式要求 LAMMPS '+requires+' 或更新版本。','This data layout requires LAMMPS '+requires+' or newer.');
    if(!version)warn('unknownVersion','version',
        '目标版本未核验。'+(requires?'此格式要求 '+requires+' 或更新版本。':'请核对 lmp -help。'),
        'Target release unverified. '+(requires?'This layout requires '+requires+' or newer.':'Check lmp -help.'));
    // https://docs.lammps.org/atom_style.html and Packages_details.html
    // 11Feb2026 added deform 0 for integration with SLLOD. Older
    // builds reject zero. Keep the compatible form until a date is given.
    const synchronousFlow=version>=20260211;
    if(!synchronousFlow&&c.workflow?.stages.some(s=>s.kind==='flow'))
        warn('legacyFlow','version','当前使用兼容旧版的 deform 1。目标为 11Feb2026 或更新版本时，请填发布日期以启用同步的 deform 0，改善流动积分精度。',
            'Using legacy deform 1. For 11Feb2026 or later set the release date to synchronize deformation with position updates via deform 0.');
    const requiredPackages=[];
    if(c.workflow?.stages.some(s=>s.swap))requiredPackages.push('MC');
    if(c.workflow?.stages.some(s=>s.kind==='viscosity'))requiredPackages.push('EXTRA-FIX');
    if(molecular.includes(plan.style))requiredPackages.push('MOLECULE');
    if(enabled(c,'shakeEnabled')&&['nve','nvt'].includes(c.job)||c.workflow?.stages.some(s=>s.shake))requiredPackages.push('RIGID');
    if(manyBody&&pairPackage(c.pair))requiredPackages.push(pairPackage(c.pair));
    if(usesPPPM(c.pair))requiredPackages.push('KSPACE');
    const missing=requiredPackages.filter(n=>!packages?.has(n)).join(', ');
    if(missing){
        if(packages)fail('missingPackage','packages','所列编译包缺少 '+missing+'。','Missing from the supplied package list: '+missing+'.');
        warn('unknownPackages','packages','请用目标 lmp -help 核验 '+missing+'。','Verify '+missing+' using lmp -help on the target build.');
    }
    // Keep the byte-for-byte legacy templates for unspecified and earlier
    // targets. This is the tested output profile, not a command introduction date.
    return {requiredPackages,minimumVersion:requires,synchronousFlow,writeContext:version>=20260930,
        fileProbe:version>=20210408};
}

function checkBoundary(c,frame,warn){
    const b=tokens(c.boundary);
    if(b.length!==3||b.some(x=>!/^[pfsm]$/.test(x)))
        fail('boundary','boundary','三个方向应分别指定 p、f、s 或 m。','Set three boundaries using p, f, s or m.');
    if(c.job==='npt'&&b.some(x=>x!=='p'))
        fail('nptBoundary','boundary','本模板的 NPT 控制三个方向，均须周期边界。','All three axes are barostatted in this NPT template and must be periodic.');
    if(usesPPPM(c.pair)&&!c.slabEnabled&&b.some(x=>x!=='p'))
        fail('pppmBoundary','boundary','此 PPPM 模板仅支持三维全周期体系，不包含薄层修正。','This PPPM template requires 3D periodic boundaries; no slab correction is applied.');
    if(frame.pbc?.length!==3 || frame.pbcKnown?.some(v=>!v))
        warn('unknownPbc','boundary','源结构边界不完整，请确认所选边界。','Source periodicity is incomplete. Confirm the selected boundaries.');
    if(b.some((v,i)=>frame.pbcKnown?.[i]!==false && typeof frame.pbc?.[i]==='boolean' && frame.pbc[i] !== (v==='p')))
        warn('changedPbc','boundary','所选边界与源结构不同，请核对。','The selected boundaries differ from the structure.');
    return b;
}

// Match writeLammps: scale the origin and cell separately before adding.
// A fractional transform alone can put an exact face on the wrong side.
function axisAlignedBounds({cell,origin},scale){
    // General triclinic data uses rotated vectors. In a restricted box a
    // face normal is axial only when no other lattice vector tilts into it.
    if(cell.some((row,i)=>row[i]<=0||row.some((v,j)=>j>i&&v!==0)))return null;
    return cell.map((row,i)=>{
        if(cell.some((other,j)=>j!==i&&other[i]!==0))return null;
        const lo=(origin?.[i]??0)/scale;
        return {lo,hi:lo+row[i]/scale};
    });
}

// LAMMPS stable_22Jul2025_update4: src/lmptype.h (IMGMASK/IMGMAX),
// Atom::data_atoms and Domain::remap. read_data packs each signed flag first,
// then adds the box crossings. A later crossing cannot repair an invalid input.
function checkImageRange(frame,boundary,transform,bounds,warn){
    let big=false;
    for(const atom of frame.atoms){
        const fraction=transform.toFractional(atom.position);
        for(let i=0;i<3;i++){
            const face=bounds?.[i],x=atom.position[i]/frame.lammpsExportScale;
            if(boundary[i]!=='p'){
                if(face ? x<face.lo||x>=face.hi : fraction[i]< -1e-12||fraction[i]>=1)
                    fail('outside','boundary','非周期方向存在盒外或上边界上的原子。','An atom lies outside or on the upper face of a nonperiodic axis.');
                continue;
            }
            const flag=atom.imageFlags?.[i]??0;
            let shift=Math.floor(fraction[i]);
            if(face)shift=x<face.lo?Math.min(-1,shift):x>=face.hi?Math.max(1,shift):0;
            const effective=flag+shift;
            if(flag< -1048576||flag>1048575||effective< -1048576||effective>1048575)
                fail('imageRange','structure',
                    '镜像标记在读入前或周期映射后超出 BIGBIG 范围 [-1048576, 1048575]。请检查坐标和镜像标记。',
                    'Image flags before or after periodic remapping exceed the BIGBIG range [-1048576, 1048575]. Check coordinates and image flags.');
            if(flag< -512||flag>511||effective< -512||effective>511)big=true;
        }
    }
    if(big)warn('imageBigBig','structure',
        '镜像标记在读入前或周期映射后超出默认 SMALLBIG 范围 [-512, 511]。请确认目标 LAMMPS 采用 BIGBIG 编译，否则标记会回绕，展开坐标将出错。',
        'Image flags before or after periodic remapping exceed the default SMALLBIG range [-512, 511]. Use a BIGBIG build of LAMMPS to avoid wraparound and incorrect unwrapped coordinates.');
}

function prepareData(frame,c,plan,boundary,md,warn){
    const source=frame.sourceUnits;
    const reduced=c.units==='lj';
    if(!frame.cell)fail('cell','structure','导出 data 需要三维模拟盒。','The data file requires a 3D simulation box.');
    if(!reduced&&frame.units==='native'&&!['real','metal','angstrom'].includes(source))
        fail('units','units','请先确认或换算为 Å，不能将原始坐标直接标为物理长度。','Confirm or convert native coordinates to angstrom before using physical units.');
    if(reduced&&source!=='lj')
        warn('reduced','units','将坐标数值直接用作约化长度，不做物理换算；请核对 σ 和质量。','Coordinates are interpreted as reduced lengths, not converted. Check sigma and masses.');
    if(needsMassOverride(source,c.units)&&['lj/cut/coul/cut',longRange,'buck/coul/long','reaxff'].includes(c.pair)&&frame.atoms.some(a=>a.charge))
        fail('chargeUnits','units','电荷没有换算，请先在源结构中换算电荷或使用原单位。','Charges have not been converted. Convert the source charges first or retain the original unit style.');
    if(frame.pdbBonds?.length)
        warn('pdbBonds','structure','PDB 连接关系不是力场拓扑，不会转换为 LAMMPS 键。','PDB connectivity is not a force field and is not converted to LAMMPS bonds.');
    if(frame.atoms.some(a=>a.movable?.some(v=>!v)))
        warn('constraints','structure','data 不携带源文件的运动约束。','Source motion constraints are not included in the data file.');
    if(frame.lammpsBondIssue || frame.lammpsBondTypes>0&&!plan.topology || plan.topology?.removed || frame.losses?.some(x=>/\b(?:Angles|Dihedrals|Impropers|Ellipsoids|Triangles|Bodies|Lines)\b/.test(x)))
        fail('topology','structure','含损坏或不支持的拓扑，请先检查原始 data。','The topology is incomplete or unsupported. Check the input data.');
    if(frame.losses?.some(x=>/Coeffs/.test(x)))
        warn('coefficients','pair','原始力场系数未保留；将使用此处的设置。','Source force-field coefficients were not retained. These settings replace them.');
    if(plan.topology?.rows.length&&frame.atoms.every(a=>a.moleculeId==null))
        warn('molecules','bond','未指定分子编号，导出为 0。','Molecule IDs were absent and will be written as 0.');
    if(!plan.idsOk)warn('renumber','structure','导出将从 1 开始重排原子 ID。','Atom IDs will be renumbered from 1.');
    if(plan.idsOk&&frame.atoms.some(a=>Number(a.id)>intMax)||frame.atoms.some(a=>Number(a.moleculeId)>intMax))
        fail('id','structure','原子或分子编号超出常见 32 位构建范围。','Atom or molecule IDs exceed the standard 32-bit tag range.');
    if(frame.atoms.some(a=>a.imageFlags)&&!plan.images)
        fail('images','structure','请补齐镜像标记，或全部清除。','Complete or remove the image flags.');
    if(plan.images&&frame.atoms.some(a=>a.imageFlags.some((v,i)=>boundary[i]!=='p'&&v)))
        fail('imageBoundary','boundary','非周期方向的镜像标记必须为 0。','Image flags must be zero on nonperiodic axes.');
    if(plan.topology?.labels?.some(([k,v])=>k!==1||typeof v!=='string'||!/^[A-Za-z_][\w.+-]*$/.test(v)))
        fail('bondLabel','structure','键类型标签无效。','Invalid bond type label.');

    const hasVelocity=frame.atoms.some(a=>a.velocity!=null);
    const create=md && (c.velocity==='create'||c.velocity==='auto'&&!hasVelocity);
    if(!create&&(hasVelocity||md)&&!plan.velocities)
        fail('velocity','velocity','需要完整速度，或显式选择重新赋速。','Supply complete velocities or explicitly choose to create new ones.');
    const velocityStyle=frame.velocityUnit==='angstrom/fs'?'real':frame.velocityUnit==='angstrom/ps'?'metal':source;
    if(!create&&hasVelocity&&frame.velocityUnit==='direct/step')
        fail('velocityUnits','velocity','Direct 速度缺少原时间步，不能直接写成笛卡尔速度。请先换算或重新赋速。',
            'Direct velocities need the original time step. Convert first or create new velocities.');
    if(!create&&hasVelocity&&velocityStyle&&velocityStyle!==c.units)
        fail('velocityUnits','units','速度单位与目标不符。物理单位明确时可选「换算并沿用」，也可重新赋速。','Unit mismatch. With known physical units choose Convert and use, or reinitialize.');
    if(!create&&hasVelocity&&!velocityStyle&&md&&c.velocity==='keep')
        fail('velocityUnits','velocity','请确认源速度单位后再保留，或重新赋速。','Confirm the velocity units before keeping them, or reinitialize.');
    if(!create&&hasVelocity&&!velocityStyle)
        warn('unknownVelocityUnits','units','原始速度单位未知，请核对。','The source velocity units are unknown. Check the selected units.');
    if(create&&hasVelocity)warn('newVelocity','velocity','已有速度不会导出，将重新赋速。','Existing velocities will be omitted and reinitialized.');
    if(create&&frame.atoms.length<2)
        fail('velocityAtoms','velocity','初始化速度至少需要两个原子。','Velocity initialization requires at least two atoms.');
    const explicit=tokens(c.masses);
    if(explicit.length&&explicit.length!==plan.groups.length)
        fail('massCount','masses','按类型顺序，每个类型提供一个质量。','Supply one mass per atom type in type order.');
    if(!explicit.length&&(!plan.masses || needsMassOverride(source,c.units)))
        fail('masses','masses','请按原子类型指定正质量，或确认质量建议。','Specify positive masses by type or confirm the mass suggestions.');
    const masses=explicit.map(m=>positive('masses',m));
    if(masses.length&&plan.groups.some((g,i)=>g.mass!=null&&g.mass!==masses[i]))
        warn('massOverride','masses','输入质量将替代源质量。','The entered masses replace the source masses.');
    const atoms=frame.atoms.map((a,i)=>({...a,mass:masses[plan.rows[i].id-1]??plan.rows[i].mass,
        ...(create?{velocity:undefined}:{})}));
    // applyLammpsSettings puts physical positions in angstroms in the workbench.
    // Do not undo that scale for metal/real. An LJ source uses its native length.
    const scale=reduced&&source==='lj'?frame.lammpsLengthScale??1:1;
    if(!(Number.isFinite(scale)&&scale>0))fail('units','units','长度换算比例无效。','Invalid length conversion scale.');
    const prepared={...frame,atoms,lammpsExportScale:scale,lammpsExportUnits:c.units};
    if(plan.topology&&!plan.topology.rows.length&&!plan.topology.types)delete prepared.lammpsBonds;
    let data,bounds;
    try{
        const transform=coordinateTransform(frame.cell,frame.origin??[0,0,0]);
        bounds=axisAlignedBounds(frame,scale);
        checkImageRange(prepared,boundary,transform,bounds,warn);
        data=writeLammps(prepared);
    }catch(e){
        if(e.issue)throw e;
        fail('data','structure','请检查坐标、晶胞右手性、占有率和 data 格式。','Check positions, right-handed cell, occupancies and data layout.');
    }
    return {data,create,scale,bounds,groups:plan.groups.map((g,i)=>({...g,mass:masses[i]??g.mass}))};
}

function potentialName(value,field='potential'){
    if(typeof value!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/.test(value)||
        /(?:\.|\.(?:gz|xz|bz2|zst|lzma))$/i.test(value)||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)||
        /^(?:in\.workbench|in\.continue|structure\.data|checklist\.txt|log\.lammps|restart\..*|trajectory\..*)$/i.test(value))
        fail('potential',field,'势文件名限同目录普通文件名，不得与输入或输出重名。','Use a plain potential filename in the same directory, distinct from project inputs and outputs.');
    return value;
}
// Resolve exact declared type labels locally; only numeric IDs and validated
// coefficients are emitted. Element symbols are not inferred to be labels.
function ljCrossTerms(text,groups){
    if(typeof text!=='string'||text.length>16384)
        fail('ljCrossSize','ljCross','交叉参数文本上限为 16384 字符。','Unlike-pair text is limited to 16,384 characters.');
    const terms=[],seen=new Set(),labels=new Map();
    for(const {id,label} of groups){
        if(typeof label==='string'&&/^[A-Za-z_][\w.+-]{0,127}$/.test(label))
            labels.set(label,labels.has(label)?null:id);
    }
    for(const [line,row] of text.split(/\r\n|\n|\r/).entries()){
        if(!row.trim())continue;
        const f=row.trim().split(/[ \t]+/);
        const bad=(code,zh,en)=>fail(code,'ljCross','第 '+(line+1)+' 行：'+zh,'Line '+(line+1)+': '+en);
        if(f.length!==4)
            bad('ljCrossShape','每行填写 I J ε σ 四列。','Enter four columns: I J ε σ.');
        if(terms.length>=256)
            bad('ljCrossSize','最多指定 256 个异类对。','At most 256 unlike pairs are allowed.');
        function type(key){
            if(labels.get(key)===null)
                bad('ljCrossAlias','类型标签不唯一，请使用数字编号。','The type label is ambiguous. Use a numeric ID.');
            const value=/^[1-9]\d{0,5}$/.test(key)?Number(key):labels.get(key);
            if(!value||value>groups.length)
                bad('ljCrossType','请使用现有类型编号或区分大小写的唯一类型标签。','Use an existing type ID or a unique case-sensitive type label.');
            return value;
        }
        const pair=[type(f[0]),type(f[1])].sort((a,b)=>a-b),key=pair.join(':');
        if(pair[0]===pair[1])
            bad('ljCrossSelf','同类对请填在各类型参数栏。','Enter self pairs in the per-type fields.');
        if(seen.has(key))
            bad('ljCrossDuplicate','异类对重复；颠倒顺序或换用标签仍是同一对。','Duplicate pair; reversing the order or using a label does not create a different pair.');
        let epsilon,sigma;
        try{
            epsilon=number('ljCross',f[2]);
            sigma=positive('ljCross',f[3]);
            // Keep εσ^12 below double overflow from input coefficients alone.
            if(sigma>1e20)throw Error('sigma range');
        }catch{
            bad('ljCrossNumber','ε 必须在 [0, 10³⁰]，σ 必须大于 0 且不超过 10²⁰。','Use 0 ≤ ε ≤ 10³⁰ and 0 < σ ≤ 10²⁰.');
        }
        seen.add(key);terms.push([...pair,epsilon,sigma]);
    }
    return terms.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
}

// Order by exported numeric type, never by the first appearance of an atom.
// Never emit * * in this mode: unspecified unlike terms must still mix.
// https://docs.lammps.org/pair_modify.html
function ljCoefficients(c,groups,warn){
    if(option('ljMode',c.ljMode,['shared','byType'])==='shared'){
        const coeff='pair_coeff * * '+positive('epsilon',c.epsilon)+' '+positive('sigma',c.sigma);
        warn('ljModel','pair','所有类型对共用同一组 LJ 参数，仅用于模型试算，请核对单位和力场。','All type pairs use a single LJ parameter set. Check units and force field before using this model.');
        return [coeff];
    }
    const byType=key=>{
        const data=tokens(c[key]);
        if(data.length!==groups.length)fail('ljTypeCount',key,
            '请按类型编号顺序填入 '+groups.length+' 个正数，用空格分隔。',
            'Enter '+groups.length+' positive values in type ID order, separated by spaces.');
        return data.map(v=>positive(key,v));
    };
    const mix=option('mix',c.mix,['geometric','arithmetic','sixthpower']);
    const epsilon=byType('epsilonByType'),sigma=byType('sigmaByType');
    const cross=ljCrossTerms(c.ljCross??'',groups);
    warn('ljMix','mix','未单独指定的异类对由 '+mix+' 混合规则产生。请核对交叉相互作用和截断距离。',
        (cross.length?'Unspecified unlike pairs use the ':'Unlike pairs use the ')+mix+' mixing rule. Verify cross-interactions and the cutoff.');
    if(cross.length)warn('ljCross','ljCross',
        '按类型编号写出 '+cross.length+' 个显式异类对，沿用全局截断。LJ 交叉系数由主段的重启文件保存，不在续算脚本重新指定。',
        'Writing '+cross.length+' explicit unlike pairs with the global cutoff. The first segment’s binary restart stores LJ cross coefficients; the continuation does not redefine them.');
    return ['pair_modify mix '+mix,...groups.map(({id},i)=>['pair_coeff',id,id,epsilon[i],sigma[i]].join(' ')),
        ...cross.map(tuple=>['pair_coeff',...tuple].join(' '))];
}

// This generator never changes charge, boundaries or vacuum automatically.
// The slab correction is separate, opt-in and validated before export.
function pppm(c,plan,frame,warn){
    if(!plan.charge)fail('charge','pair','PPPM 要求完整的原子电荷列。','PPPM requires a charge on every atom.');
    let total=0,correction=0,absolute=0;
    for(const {charge} of frame.atoms){
        const y=charge-correction,next=total+y;
        correction=(next-total)-y;total=next;absolute+=Math.abs(charge);
    }
    if(!absolute)fail('noCharges','pair','所有电荷均为零，请改用短程势或核对电荷。','All charges are zero. Use a short-range model or check your charges.');
    if(!Number.isFinite(absolute)||Math.abs(total)>Math.min(1e-6,1e-8*absolute))
        fail('netCharge','pair','此 PPPM 模板仅接受电中性体系。电荷总和：'+total+'。','This PPPM template requires a neutral system. Net charge: '+total+'.');
    const accuracy=positive('pppmAccuracy',c.pppmAccuracy);
    if(accuracy>=1)fail('pppmAccuracy','pppmAccuracy','PPPM 相对力误差需大于 0 且小于 1。','The relative PPPM force error must be between 0 and 1, exclusive.');
    warn('pppm','pppmAccuracy','PPPM 的精度是相对力误差目标，请另行验证实空间截断和网格收敛。',
        'PPPM accuracy targets a relative force error. Check real-space cutoff and mesh convergence separately.');
    return 'kspace_style pppm '+accuracy;
}

function forceField(c,plan,groups,warn){
    const styles=[],coeffs=[],external=[];
    const manyBody=!c.pair.startsWith('lj/')&&!analyticPairs.includes(c.pair);
    const bonds=plan.topology?.rows??[];
    if(bonds.length){
        if(!c.pair.startsWith('lj/')||c.bond!=='harmonic'||plan.topology.types!==1||bonds.some(b=>b.type!==1||b.a===b.b))
            fail('bondModel','bond','当前有键模型仅支持一种简谐键和 LJ 对势。','Bonded models require a single harmonic bond type and an LJ pair style.');
        styles.push('bond_style harmonic');
        coeffs.push('bond_coeff 1 '+positive('bondK',c.bondK)+' '+positive('bondR0',c.bondR0));
    }else if(c.bond!=='none'||plan.topology?.types){
        fail('missingBonds','bond','简谐键要求存在对应的完整键拓扑。','A harmonic bond model requires matching bond topology.');
    }
    if(manyBody)return filePotential(c,plan,groups,warn,potentialName);
    if(analyticPairs.includes(c.pair)){
        styles.push('pair_style '+c.pair+' '+positive('cutoff',c.cutoff));
        coeffs.push(...analyticCoefficients(c,groups));
    }else{
        if(c.pair==='lj/cut/coul/cut'){
            if(!plan.charge)fail('charge','pair','截断库仑势要求每个原子带有电荷字段。','Truncated Coulomb requires a charge field for each atom.');
            warn('truncatedCoulomb','pair','静电项在截断半径外为零，未求解长程静电。','Coulomb interactions are truncated; no long-range solver is used.');
        }
        styles.push('pair_style '+c.pair+' '+positive('cutoff',c.cutoff));
        coeffs.push(...ljCoefficients(c,groups,warn));
    }
    return {manyBody,styles,coeffs,external};
}

// These settings are not carried by read_restart. Never weaken the required
// rebuild schedule for minimization (minimize.html, neigh_modify.html).
function setupCommands(c,plan,frame,warn){
    const lines=[];
    if(c.pair==='reaxff')lines.push(qeq(c,frame));
    if(usesPPPM(c.pair))lines.push(pppm(c,plan,frame,warn));
    if(enabled(c,'neighborEnabled')){
        const style=option('neighborStyle',c.neighborStyle,['bin','nsq']);
        const skin=positive('neighborSkin',c.neighborSkin);
        const every=count('neighborEvery',c.neighborEvery),delay=count('neighborDelay',c.neighborDelay,0);
        if(delay%every)fail('neighborDelay','neighborDelay','delay 必须为 0 或 every 的整数倍。','Delay must be zero or a multiple of every.');
        if(c.job==='minimize'&&(every!==1||delay))
            fail('minNeighbors',every!==1?'neighborEvery':'neighborDelay','最小化要求 every 1 和 delay 0。','Minimization requires every 1 and delay 0.');
        if(every!==1||delay)warn('neighborRisk','neighborEvery',
            '检查间隔过长可能漏掉相互作用，请与 every 1 delay 0 比较能量和邻居表重建统计。',
            'Infrequent checks can miss interactions. Compare energy and neighbor builds with every 1 delay 0.');
        lines.push('neighbor '+skin+' '+style,
            'neigh_modify every '+every+' delay '+delay+' check '+(enabled(c,'neighborCheck')?'yes':'no'));
    }
    return lines;
}

// https://docs.lammps.org/dump.html, thermo_style.html, read_restart.html.
// Both editors generate the same quantities under different stage-specific names.
const rdfVolumeAdvice=[
    '非周期或不均匀体系的全盒密度归一化可能失真，勿将 g(r) 当作体相结果。',
    'Box-density normalization can bias g(r) for nonperiodic or nonuniform systems; do not interpret it as a bulk RDF.'];
const boxDataAdvice=file=>[
    file+' 仅在求解后写出末态结构，不含力场系数，不是可续算的重启文件。',
    file+' is the final state written at runtime, without force-field coefficients. It is not a restart.'];
const scaledDumpAdvice=units=>[
    'xs/ys/zs 是无量纲分数；盒矢量、速度和力仍采用 '+units+' 单位制。重建坐标时应使用每帧原点、晶胞及镜像标记。',
    'xs/ys/zs are dimensionless fractions; box vectors, velocities and forces retain '+units+' units. Use each frame’s origin, cell and image flags when reconstructing coordinates.'];

// A restart does not restore output commands. Derive both scripts and the UI
// preview from one allow-listed plan. Files below are run-time outputs, not ZIP
// entries or a guarantee that a particular timestep will be sampled.
// The default fix ave/time cadence uses absolute timestep multiples. With
// one sample it can write at the start; otherwise earlier samples must all
// fit within this segment. See FixAveTime::nextvalid in 22Jul2025 Update 4.
function firstAverageStep(start,every,repeat,frequency){
    if(repeat===1&&start%frequency===0)return start;
    const next=(Math.floor(start/frequency)+1)*frequency;
    return next-(repeat-1)*every<start?next+frequency:next;
}
function rdfPlan(c,plan,restart,warn){
    const bins=count('rdfBins',c.rdfBins),every=count('rdfEvery',c.rdfEvery);
    const repeat=count('rdfRepeat',c.rdfRepeat),frequency=count('rdfFrequency',c.rdfFrequency);
    if(bins>100000)fail('rdfBins','rdfBins','本模板限制为 100000 个径向分箱。','This template limits RDF histograms to 100,000 bins.');
    if(frequency%every||repeat>Math.floor(frequency/every))
        fail('rdfSchedule','rdfFrequency','Nfreq 必须是 Nevery 的整数倍，且不小于 Nevery × Nrepeat。','Nfreq must be a multiple of Nevery and at least Nevery × Nrepeat.');
    const types=[];
    if(String(c.rdfTypeI).trim()||String(c.rdfTypeJ).trim()){
        for(const key of ['rdfTypeI','rdfTypeJ']){
            const id=count(key,c[key]);
            if(id>plan.groups.length)fail('rdfType',key,'RDF 类型编号超出当前结构的范围。','RDF type ID is outside the current structure.');
            types.push(id);
        }
    }
    if(plan.rows.length<2 || types.length&&types[0]===types[1]&&plan.rows.filter(row=>row.id===types[0]).length<2)
        fail('rdfPairs','rdfTypeI','同类 RDF 至少需要两个匹配的原子。','A same-type RDF needs at least two matching atoms.');
    const steps=count('steps',c.steps);
    const firstCompleteSteps=[firstAverageStep(0,every,repeat,frequency)];
    if(firstCompleteSteps[0]>steps)warn('rdfShort','rdfFrequency',
        '步数不足一个平均周期，主段可能只有 RDF 文件头，没有完整数据块。',
        'The run is shorter than an averaging interval. The first RDF file may contain only a header.');
    if(restart){
        const first=firstAverageStep(steps,every,repeat,frequency);
        firstCompleteSteps.push(first);
        if(first>2*steps)warn('rdfContinueShort','rdfFrequency',
            '续算直到第 '+(2*steps)+' 步；按当前采样设置，首个完整 RDF 块需要到第 '+first+' 步。续算文件可能只有表头。',
            'Continuation ends at step '+(2*steps)+', before the first complete RDF block at step '+first+'. Its RDF file may contain only a header.');
    }
    if(plan.topology?.rows.length)warn('rdfBonds','rdfEnabled',
        'RDF 使用邻居表，special_bonds 可能排除部分成键近邻；长程静电下排除行为不同。',
        'RDF uses neighbor lists: special_bonds may omit bonded neighbors. Long-range electrostatics can change this behavior.');
    if(tokens(c.boundary).some(x=>x!=='p'))warn('rdfVolume','rdfEnabled',...rdfVolumeAdvice);
    const files=restart?['rdf.dat','rdf.continue.dat']:['rdf.dat'];
    if(!c.pair.startsWith('lj/')&&!analyticPairs.includes(c.pair)&&files.includes(c.potential.toLowerCase()))
        fail('rdfConflict','potential','外部势文件名与 RDF 输出冲突。','The external potential name conflicts with RDF output.');
    return {bins,every,repeat,frequency,types,files,firstCompleteSteps};
}

const motionUnits={
    metal:{length:'Å',lengthAscii:'A',time:'ps'},
    real:{length:'Å',lengthAscii:'A',time:'fs'},
    lj:{length:'σ',lengthAscii:'sigma',time:'tau'}
};

// Built-in scalar output preserves each sample; Nrepeat=1 does not average
// across time origins. These are predictions for a fully completed main run
// and its own restart.final. Runtime derives the actual origin from step.
// https://docs.lammps.org/{compute_msd,compute_vacf,fix_ave_time,units}.html
function motionPlan(key,c,restart,warn){
    const field=key+'Every',every=count(field,c[field]),steps=count('steps',c.steps);
    const dt=positive('dt',c.dt),{length,lengthAscii,time}=motionUnits[c.units];
    const msd=key==='msd',com=msd&&enabled(c,'msdCom');
    const files=restart?[key+'.dat',key+'.continue.dat']:[key+'.dat'];
    if(!c.pair.startsWith('lj/')&&!analyticPairs.includes(c.pair)&&files.includes(c.potential.toLowerCase()))
        fail(key+'Conflict','potential','外部势文件名与 '+key.toUpperCase()+' 输出冲突。','The external potential name conflicts with '+key.toUpperCase()+' output.');
    const segments=(restart?[0,steps]:[0]).map(referenceStep=>{
        const firstSampleStep=firstAverageStep(referenceStep,every,1,every);
        const sampleCount=Math.max(0,1+Math.floor((referenceStep+steps-firstSampleStep)/every));
        return {referenceStep,firstSampleStep,sampleCount,hasOrigin:firstSampleStep===referenceStep};
    });
    for(const [i,{sampleCount,hasOrigin}] of segments.entries()){
        if(sampleCount<2)warn(key+(i?'Continue':'Main')+'Short',field,
            files[i]+' 预计仅有 '+sampleCount+' 个数据点。请缩短采样间隔或增加步数。',
            files[i]+' is expected to have only '+sampleCount+' data points. Reduce the sample interval or increase the run length.');
        if(!hasOrigin)warn(key+'NoOriginSample',field,
            files[i]+' 的参考步不是采样间隔的整数倍，文件缺少零滞后行；首行不是参考时刻。',
            files[i]+' has no zero-lag row because the reference step is not a multiple of the interval. Its first row is not the time origin.');
    }
    if(msd&&c.job==='npt')warn('msdChangingCell','msdEnabled',
        'NPT 位移含晶胞变形的贡献；勿直接当作定胞扩散结果。','Under NPT, MSD includes cell deformation. Do not treat it as fixed-cell diffusion.');
    if(msd&&com&&tokens(c.boundary).includes('p'))warn('msdComImages','msdCom',
        '去除整个原子组的质心漂移不等于去除剪切流；请核对周期镜像，防止长程穿越使镜像标记回绕。',
        'Subtracting the full group COM drift does not remove shear flow. Check periodic images and watch for image overflow on long runs.');
    if(!msd&&(c.job!=='nve'||c.langevin))warn('vacfEnsemble','vacfEnabled',
        '温控或压控会影响速度相关；请与平衡后定胞 NVE 对照，不把单起点曲线当作输运收敛。',
        'Thermostats or barostats can affect velocity correlations. Compare with equilibrated fixed-cell NVE; one origin is not transport convergence.');
    const valueUnit=msd?length+'²':'('+length+'/'+(time==='tau'?'τ':time)+')²';
    const integralUnit=msd?null:length+'²/'+(time==='tau'?'τ':time);
    const valueUnitAscii=msd?lengthAscii+'^2':'('+lengthAscii+'/'+time+')^2';
    const upper=key.toUpperCase();
    const columnNames=['Step','ReferenceStep','Lag_'+time,...['x','y','z','total'].map(axis=>upper+'_'+axis+'_'+valueUnitAscii)];
    warn(key+'Files',key+'Enabled',
        upper+' 是运行时输出，不打包。记录所有原子、每段单独以初态为参考；不会拼接参考量或计算扩散系数。文件：'+files.join(', '),
        upper+' is a runtime output, not bundled. All atoms are sampled against each segment’s own initial state; references are not joined and no diffusion coefficient is computed. Files: '+files.join(', '));
    return {every,dt,files,com,segments,timeUnit:time==='tau'?'τ':time,valueUnit,integralUnit,columnNames};
}

function motionCommands(key,s,c,continuing){
    // MSD and VACF create hidden stores that LAMMPS restores when compute IDs
    // match. New IDs deliberately restart the reference, not the timestep.
    const id='wb'+key.toUpperCase()+(continuing?'Next':''),lag=id+'Lag',ref=id+'Origin';
    const file=s.files[continuing?1:0],msd=key==='msd',com=s.com?'yes':'no';
    return [
        'compute '+id+' all '+key+(msd?' com '+com+' average no':''),
        'variable '+ref+' equal $(step:%.0f)',
        'variable '+lag+' equal (step-v_'+ref+')*dt',
        'fix '+id+'Report all ave/time '+s.every+' 1 '+s.every+' v_'+ref+' v_'+lag+' '+
            [1,2,3,4].map(i=>'c_'+id+'['+i+']').join(' ')+' file '+file+' mode scalar format " %.16g"'+
            ' title1 "# MatHPC Workbench '+key.toUpperCase()+' | all atoms | units '+c.units+
            (msd?' | COM removal '+com:' | raw, unnormalized; no integral')+'"'+
            ' title2 "# '+s.columnNames.join(' ')+'"'
    ];
}
// https://docs.lammps.org/{fix_box_relax,fix_ave_chunk,compute_chunk_atom,units}.html
// Inspect the exported geometry and the source orientation. Do not silently
// turn a rotated/tilted frame into a Cartesian axes template.
function axisAlignedBox(frame,data){
    return frame.cell?.length===3 && frame.cell.every((row,i)=>row.length===3&&
        row.every((v,j)=>i===j?Number.isFinite(v)&&v>0:v===0)) &&
        !/ (?:xy xz yz|abc origin)$/m.test(data);
}
function boxRelaxPlan(c,frame,boundary,data,external,warn){
    if(c.job!=='minimize')fail('boxJob','job','晶胞松弛仅用于能量最小化。','Cell relaxation requires energy minimization.');
    if(!['cg','sd'].includes(c.minStyle))
        fail('boxMinStyle','minStyle','晶胞松弛须使用 cg 或 sd；本模板不自动更换算法。','Use cg or sd for cell relaxation; the template will not change the minimizer.');
    if(boundary.some(v=>v!=='p'))
        fail('boxBoundary','boundary','晶胞松弛需要三个周期边界（p p p）。','Cell relaxation requires three periodic boundaries (p p p).');
    if([0,1,2].some(i=>!isInputTaskAxisKnown(frame,i)||frame.pbc[i]!==true))
        fail('boxSourcePbc','boxRelax','源结构必须明确为三维周期；仅改边界选择不会改变源结构的周期性。','The source structure must explicitly be three-dimensionally periodic. Changing the boundary selector does not change the source.');
    if(!axisAlignedBox(frame,data))
        fail('boxGeometry','boxRelax','此模板只支持与坐标轴对齐的三维正交盒，不会旋转或转换晶胞。','This template requires a three-dimensional, axis-aligned orthogonal box. The cell will not be rotated or converted.');
    const mode=option('boxMode',c.boxMode,['iso','axes']);
    const vmax=positive('boxVmax',c.boxVmax);
    if(vmax<1e-8||vmax>0.01)
        fail('boxVmax','boxVmax','此模板将 vmax 限于 10⁻⁸ 至 0.01。','This template limits vmax to 1e-8 through 0.01.');
    const targets=(mode==='iso'?['boxTarget']:['boxTarget','boxTargetY','boxTargetZ'])
        .map(key=>number(key,c[key],{min:-1e30}));
    const pressureUnit={lj:'ε/σ³',metal:'bar',real:'atm'}[c.units];
    const file=enabled(c,'boxWriteData')?relaxedData:null;
    if(file&&external.some(name=>name.toLowerCase()===file))
        fail('boxFileConflict','potential','外部势名与晶胞松弛输出重名。','The external potential name conflicts with cell relaxation output.');
    warn('boxConvergence','boxRelax',
        '正目标压力通常压缩晶胞。压力日志用维里项、不含热运动；核对迭代停止原因、盒长与残余应力。变胞不保证收敛，也不是 NPT。',
        'A positive target typically compresses the cell. Pressure output uses the virial without thermal motion. Inspect the exit criterion, box lengths and residual stress. This is not NPT and does not guarantee convergence.');
    if(file)warn('boxRuntimeData','boxWriteData',...boxDataAdvice(file));
    return {mode,vmax,targets,pressureUnit,file,coordinates:'orthogonal',pressure:'virial'};
}
function densityPlan(c,frame,boundary,data,external,restart,warn){
    if(!['nve','nvt'].includes(c.job))
        fail('densityJob','job','沿轴密度仅适用于定胞 NVE/NVT。','The axial density profile requires fixed-cell NVE/NVT.');
    if(restart)fail('densityRestart','restart','沿轴密度仅统计主段，不支持此模板的续算；请将重启间隔设为 0。','Axial density is main-segment only. Set the restart interval to 0.');
    if(boundary.some(v=>!['p','f'].includes(v)))
        fail('densityBoundary','boundary','密度分箱要求固定盒面，只接受 p 或 f，而非收缩边界。','Spatial density bins require fixed box faces (p or f), not shrink-wrap boundaries.');
    if(!axisAlignedBox(frame,data))
        fail('densityGeometry','densityEnabled','沿轴密度要求与坐标轴对齐的三维正交盒。','The axial profile requires a three-dimensional, axis-aligned orthogonal box.');
    const axis=option('densityAxis',c.densityAxis,['x','y','z']);
    const kind=option('densityKind',c.densityKind,['number','mass']);
    const bins=count('densityBins',c.densityBins),every=count('densityEvery',c.densityEvery);
    // Use dyadic fractional widths: their reciprocals and bin locations are
    // exact in binary. compute chunk/atom's limit keyword does not cap bins.
    if(!lammpsDensityBins.includes(bins))
        fail('densityBins','densityBins','请选择 2 至 256 之间的二次幂等分数。','Choose a power-of-two bin count from 2 to 256.');
    const repeat=count('densityRepeat',c.densityRepeat),frequency=count('densityFrequency',c.densityFrequency);
    if(frequency%every||repeat>Math.floor(frequency/every))
        fail('densitySchedule','densityFrequency','Nfreq 须为 Nevery 的整数倍，且不小于 Nevery × Nrepeat。','Nfreq must be a multiple of Nevery and at least Nevery × Nrepeat.');
    const steps=count('steps',c.steps);
    if(steps<frequency)
        fail('densityShort','densityFrequency','运行至少须到首个正步完整块（Nfreq），不能只采初态。','Run through at least the first positive-step block (Nfreq), not just the initial state.');
    if(external.some(name=>name.toLowerCase()===densityFile))
        fail('densityFileConflict','potential','外部势名与沿轴密度输出重名。','The external potential name conflicts with axial density output.');
    const delta=1/bins;
    const densityUnit=kind==='number'?(c.units==='lj'?'σ⁻³':'Å⁻³'):(c.units==='lj'?'m/σ³':'g/cm³');
    const unitAscii=kind==='number'?(c.units==='lj'?'1/sigma^3':'1/A^3'):(c.units==='lj'?'m/sigma^3':'g/cm^3');
    const firstCompleteStep=firstAverageStep(0,every,repeat,frequency);
    const blockCount=1+Math.floor((steps-firstCompleteStep)/frequency);
    warn('densityRuntime','densityEnabled',
        densityFile+' 是运行时文件，不打包。按分箱体积归一化，真空区包含在统计内；请从多个独立块判断噪声，不把剖面当作整体密度。',
        densityFile+' is written at runtime, not bundled. It includes vacuum and normalizes by each bin volume. Compare independent blocks for noise; a profile is not bulk density.');
    return {axis,kind,bins,delta,every,repeat,frequency,firstCompleteStep,blockCount,
        densityUnit,unitAscii,file:densityFile,coordinateUnit:'fractional',
        columns:['Chunk','Center_'+axis+'_fraction','Ncount','density_'+kind+'_'+unitAscii]};
}
function densityCommands(d){
    return [
        'compute wbDensityBins all chunk/atom bin/1d '+d.axis+' lower '+d.delta+
            ' units reduced nchunk once ids every compress no discard yes',
        'fix wbDensity all ave/chunk '+d.every+' '+d.repeat+' '+d.frequency+
            ' wbDensityBins density/'+d.kind+' norm sample ave one file '+d.file+' format " %.16g"'+
            ' title1 "# MatHPC Workbench axial density | all atoms | axis '+d.axis+'"'+
            ' title3 "# '+d.columns.join(' ')+'"'
    ];
}
const fixedFaces=boundary=>boundary.every(v=>v==='p'||v==='f');
const fixedMD=c=>['nve','nvt'].includes(c.job);
const scheduleConflict=c=>['rdfEnabled','msdEnabled','vacfEnabled','densityEnabled','heatEnabled'].some(k=>c[k]);
// Map actual exported bond endpoints. PDB links, source mobility flags, angles
// and generic connected polymers are not inferred or silently constrained.
function shakePlan(c,plan,restart,warn){
    if(!fixedMD(c))fail('shakeJob','job','SHAKE 键约束仅支持定胞 NVE/NVT。','SHAKE bond constraints require fixed-cell NVE/NVT.');
    if(restart||c.equilibrateEnabled||c.adaptiveEnabled||c.slabEnabled||c.job==='nve'&&c.langevin)
        fail('shakeCombination','shakeEnabled','本模板不把 SHAKE 与续算、预处理、Langevin 或薄膜壁混用。',
            'This template does not combine SHAKE with continuation, a preparatory stage, Langevin, or slab walls.');
    const rows=plan.topology?.rows;
    if(c.bond!=='harmonic'||!rows?.length||plan.topology.types!==1)
        fail('shakeTopology','shakeEnabled','需要导出的真实简谐键 1；不会从元素、距离或活动标记猜测键。',
            'Exported harmonic bonds of type 1 are required. Bonds are not guessed from chemistry, distances or mobility flags.');
    const graph=new Map();
    for(const {a,b} of rows){
        if(!graph.has(a))graph.set(a,new Set());
        if(!graph.has(b))graph.set(b,new Set());
        if(graph.get(a).has(b))fail('shakeCluster','shakeEnabled','重复的键不适用 SHAKE。','Duplicate bonds are not valid SHAKE clusters.');
        graph.get(a).add(b);graph.get(b).add(a);
    }
    const seen=new Set();let clusters=0;
    for(const atom of graph.keys()){
        if(seen.has(atom))continue;
        const stack=[atom],degrees=[];seen.add(atom);
        while(stack.length){
            const links=graph.get(stack.pop());degrees.push(links.size);
            if(degrees.length>4)break;
            for(const id of links)if(!seen.has(id)){seen.add(id);stack.push(id);}
        }
        const n=degrees.length;
        if(n<2||n>4||degrees.filter(d=>d===1).length!==n-1&&
            !(n===2&&degrees.every(d=>d===1))||!degrees.includes(n-1))
            fail('shakeCluster','shakeEnabled','每组须为二原子键或一个中心连接两个/三个末端；不支持链、环或大簇。',
                'Clusters must be dimers or one center with two or three terminal atoms. Chains, rings and larger clusters are not supported.');
        clusters++;
    }
    const tolerance=positive('shakeTolerance',c.shakeTolerance),iterations=count('shakeIterations',c.shakeIterations);
    const stats=count('shakeStats',c.shakeStats,0),length=positive('bondR0',c.bondR0);
    if(tolerance<1e-12||tolerance>0.01)
        fail('shakeTolerance','shakeTolerance','本模板容差范围为 10⁻¹² 至 0.01。','This template allows tolerance from 1e-12 through 0.01.');
    if(iterations>10000)fail('shakeIterations','shakeIterations','本模板最多允许 10000 次约束迭代。','This template limits each constraint solve to 10,000 iterations.');
    warn('shakeRuntime','shakeEnabled','SHAKE 约束类型 1 的键长，不固定原子、不约束角或保证速度沿键为零；核对键长漂移与收敛。',
        'SHAKE constrains type-1 bond lengths. It does not freeze atoms, constrain angles, or enforce zero bond-parallel velocity. Check bond length and convergence.');
    return {tolerance,iterations,stats,clusters,length,lengthUnit:motionUnits[c.units].length};
}
// A conservative measured margin, not a claim of electrostatic convergence.
// z extent is unchanged by the exported axis-aligned representation.
function slabPlan(c,frame,boundary,data,restart,warn){
    if(c.pair!==longRange)fail('slabPair','pair','薄膜修正需要 PPPM 长程库仑势。','Slab correction requires the long-range Coulomb pair with PPPM.');
    if(c.job!=='run0'&&!fixedMD(c))fail('slabJob','job','薄膜仅支持单点检查或定胞 NVE/NVT。','Slab mode supports run 0 or fixed-cell NVE/NVT only.');
    if(boundary.join(' ')!=='p p f')
        fail('slabBoundary','slabEnabled','薄膜修正要求 X/Y 周期、Z 固定（p p f），不改变边界。','Set X/Y periodic and Z fixed (p p f); this option will not change boundaries.');
    if(!axisAlignedBox(frame,data))
        fail('slabGeometry','slabEnabled','本模板只支持与坐标轴对齐的正交薄膜盒。','This template requires an axis-aligned orthogonal slab box.');
    if(restart||c.equilibrateEnabled||c.adaptiveEnabled||c.shakeEnabled)
        fail('slabCombination','slabEnabled','当前薄膜模板不支持续算、预段或 SHAKE。','This slab template does not support continuation, a preparatory stage or SHAKE.');
    const scale=c.units==='lj'&&frame.sourceUnits==='lj'?frame.lammpsLengthScale??1:1;
    const lo=frame.origin?.[2]??0,hi=lo+frame.cell[2][2];
    let min=Infinity,max=-Infinity;
    for(const atom of frame.atoms){const z=atom.position[2];min=Math.min(min,z);max=Math.max(max,z);}
    const margins=[(min-lo)/scale,(hi-max)/scale];
    const cutoff=positive('cutoff',c.cutoff),factor=positive('slabFactor',c.slabFactor);
    if(margins.some(v=>!Number.isFinite(v)||v<cutoff))
        fail('slabVacuum','slabEnabled','两侧初始真空间隔必须各至少一个实空间截断距离；软件不会扩大晶胞。',
            'The initial gap at each Z face must be at least one real-space cutoff. The cell is not enlarged by the editor.');
    if(factor<3||factor>10)fail('slabFactor','slabFactor','此模板的扩展体积倍率为 3 至 10。','This template accepts an extended volume factor from 3 through 10.');
    const reflect=fixedMD(c)&&enabled(c,'slabReflect');
    if(fixedMD(c)&&!reflect)fail('slabReflect','slabReflect','动力学需显式同意 Z 面反射墙以限制粒子；否则仅用 run 0。','Dynamics requires explicit consent to reflective Z walls to confine particles; otherwise use run 0.');
    warn('slabLimit','slabEnabled','PPPM 薄膜修正仍用扩展三维网格；请核对电中性、真空与倍率收敛，不把反射墙当作真实表面。',
        'PPPM slab correction still uses an extended 3D grid. Check neutrality and convergence with vacuum and factor. A reflecting wall is not a physical surface.');
    return {margins,factor,cutoff,reflect,lengthUnit:motionUnits[c.units].length};
}
function stagePlan(kind,c,boundary,restart,external,warn){
    const adapt=kind==='adaptive',field=adapt?'adaptiveEnabled':'equilibrateEnabled';
    if(c.job!=='nve'||enabled(c,'langevin')||!fixedFaces(boundary))
        fail(kind+'Job',field,'预段后需要定胞、无 Langevin 的 NVE 生产段。','A fixed-cell NVE production leg without Langevin is required after this stage.');
    if(restart||scheduleConflict(c)||c.equilibrateEnabled&&c.adaptiveEnabled||c.shakeEnabled||c.slabEnabled)
        fail(kind+'Combination',field,'预段不与续算、相关统计、SHAKE、薄膜或另一预段混用。',
            'This stage does not combine with continuation, correlation/statistics, SHAKE, slab, or another preparatory stage.');
    if(adapt){
        const steps=count('adaptSteps',c.adaptSteps),every=count('adaptEvery',c.adaptEvery);
        if(steps>100000||every>steps)fail('adaptiveCadence','adaptEvery','预处理最多 100000 步，重估间隔不得超过其长度。',
            'Preprocessing is limited to 100,000 steps; the recalculation interval cannot exceed this span.');
        if(steps+count('steps',c.steps)>intMax)
            fail('adaptiveTotal','adaptSteps','预处理与生产总步数不得超过 2147483647。','The combined preprocessing and production length cannot exceed 2,147,483,647 steps.');
        const maxDt=positive('adaptMaxDt',c.adaptMaxDt),distance=positive('adaptDisplacement',c.adaptDisplacement);
        const productionDt=positive('dt',c.dt),{length,time}=motionUnits[c.units];
        if(external.some(name=>name.toLowerCase()===adaptiveFile))
            fail('adaptiveFileConflict','potential','外部势名与自适应时步输出重名。','The external potential name conflicts with adaptive timestep output.');
        warn('adaptiveLimits',field,'按受力和速度估计预处理步长，不设置最小时步；多个步后才重估时，应检查实际位移与累计时间。随后恢复固定步，不能从短预段推断输运收敛。',
            'The preprocessing step is estimated from force and speed without a lower bound. Check displacements and elapsed time, particularly if recalculation is not every step. Production restores a fixed step; no transport convergence is implied.');
        return {steps,every,maxDt,distance,productionDt,lengthUnit:length,timeUnit:time==='tau'?'τ':time,file:adaptiveFile};
    }
    const steps=count('equilSteps',c.equilSteps),temperature=positive('equilTemp',c.equilTemp),damp=positive('equilDamp',c.equilDamp);
    if(steps+count('steps',c.steps)>intMax)fail('equilTotal','equilSteps','两段总步数不得超过 2147483647。','The combined stage length cannot exceed 2,147,483,647 steps.');
    warn('equilLimits',field,'恒温预段结束后保留坐标、速度与绝对步；只解除恒温积分器，不重新赋速。短预段不证明已平衡。',
        'Coordinates, velocities and absolute steps carry into production. The thermostatted integrator is removed without reseeding. A short equilibration does not establish equilibrium.');
    return {steps,temperature,damp};
}
const atomicLJ=(c,plan)=>c.pair==='lj/cut'&&plan.style==='atomic'&&!plan.topology?.rows.length;
function stressPlan(c,plan,frame,boundary,data,dumpFiles,warn){
    if(!dumpFiles.length)fail('stressDump','dump','逐原子维里应力需要正的轨迹输出间隔。','Per-atom virial stress requires a positive trajectory interval.');
    if(!fixedMD(c)||!fixedFaces(boundary)||!axisAlignedBox(frame,data)||!atomicLJ(c,plan))
        fail('stressSystem','dumpStress','本模板只支持定胞、正交、无键的原子 lj/cut NVE/NVT。',
            'This template supports fixed-cell orthogonal atomic lj/cut NVE/NVT without bonds.');
    const columns=[1,2,3,4,5,6].map(i=>'c_wbVirial['+i+']');
    const valueUnit={metal:'bar·Å³',real:'atm·Å³',lj:'ε'}[c.units];
    warn('stressVolume','dumpStress','列依次是 xx、yy、zz、xy、xz、yz，仅维里项，单位为压力×体积。总和为 −V×维里压力张量，未除以局部体积。',
        'The xx, yy, zz, xy, xz, yz columns are virial only, in pressure × volume units. Their sum is −V times the virial pressure tensor, not volume-normalized local pressure.');
    return {columns,valueUnit,files:dumpFiles};
}
function heatPlan(c,plan,frame,boundary,data,restart,external,warn){
    if(c.job!=='nve'||enabled(c,'langevin')||restart||c.equilibrateEnabled||c.adaptiveEnabled||boundary.join(' ')!=='p p p'||
        !axisAlignedBox(frame,data)||!atomicLJ(c,plan))
    {
        if(c.workflow)fail('heatSystem','heatEnabled','热流自相关要求本段为无键原子 lj/cut NVE，使用全周期正交盒。','Use unbonded atomic lj/cut NVE with a periodic orthogonal box for this sampling stage.');
        fail('heatSystem','heatEnabled','仅全周期定胞正交、无键原子 lj/cut NVE；不与热浴、预段或续算并用。',
            'Heat correlations require periodic fixed-cell orthogonal atomic lj/cut NVE, with no bonds, bath, preparatory stage or continuation.');
    }
    const every=count('heatEvery',c.heatEvery),lags=count('heatLagCount',c.heatLagCount);
    const frequency=count('heatFrequency',c.heatFrequency);
    if(lags<2||lags>4096)fail('heatLagCount','heatLagCount','请选择 2 至 4096 个滞后（包含 0）。','Choose 2 to 4096 lag points, including zero.');
    // The workflow checks the first complete window at the actual start step.
    if(frequency%every||lags>Math.floor(frequency/every)||(!c.workflow&&count('steps',c.steps)<frequency))
        fail('heatCadence','heatFrequency','Nfreq 必须是 Nevery 的整数倍且至少覆盖全部滞后点；运行至少到 Nfreq。',
            'Nfreq must be a multiple of Nevery covering the requested lag points; run through Nfreq.');
    if(external.some(name=>heatFiles.includes(name.toLowerCase())))
        fail('heatFileConflict','potential','外部势名与热流输出重名。','The external potential name conflicts with a heat-flux output.');
    const fluxUnit={metal:'eV/(ps·Å²)',real:'(kcal/mol)/(fs·Å²)',lj:'ε/(τ·σ²)'}[c.units];
    const time=motionUnits[c.units].time,dt=positive('dt',c.dt);
    warn('heatConvergence','heatEnabled','热流为全盒量除以一次盒体积，单项自相关为其平方单位。滞后步乘固定 dt 可换算时间；不积分、不输出热导率。',
        'Heat flux is the extensive result divided by box volume exactly once; the autocorrelations have squared flux units. Multiply lag steps by fixed dt. No integration or thermal conductivity is produced.');
    return {every,lags,frequency,fluxUnit,lagUnit:time==='tau'?'τ':time,lagMax:(lags-1)*every*dt,files:heatFiles};
}
function heatCommands(h){
    const refs=['x','y','z'].map(axis=>'v_wbHeat'+axis.toUpperCase());
    return ['compute wbHeatKe all ke/atom','compute wbHeatPe all pe/atom',
        'compute wbHeatVirial all stress/atom NULL virial','compute wbHeatCurrent all heat/flux wbHeatKe wbHeatPe wbHeatVirial',
        ...refs.map((v,i)=>'variable '+v.slice(2)+' equal c_wbHeatCurrent['+(i+1)+']/vol'),
        ['fix wbHeatSamples all ave/time',h.every,1,h.every,...refs,'file',h.files[0]].join(' ')+
            ' title2 "# Step Jx Jy Jz"',
        ['fix wbHeatCorrelation all ave/correlate',h.every,h.lags,h.frequency,...refs,
            'type auto ave one file',h.files[1]].join(' ')+' title3 "# Index LagSteps Ncount JxJx JyJy JzJz"'];
}
function outputPlan(c,md,plan,frame,boundary,data,external,warn,writeContext){
    const thermo=count('thermo',c.thermo);
    const dump=md?count('dump',c.dump,0):0,restart=md?count('restart',c.restart,0):0;

    const thermoColumns=['step','temp','pe','ke','etotal','press','vol'];
    // Restricted triclinic lengths and tilts describe the box, not |a|,|b|,|c|.
    if(enabled(c,'thermoCell'))thermoColumns.push('lx','ly','lz','xy','xz','yz');
    if(enabled(c,'thermoPressureTensor'))thermoColumns.push('pxx','pyy','pzz','pxy','pxz','pyz');
    const dumpColumns=[],dumpFiles=[];
    let scaled=false;
    if(dump){
        dumpColumns.push('id','type');
        const mode=option('dumpCoords',c.dumpCoords,['wrapped','unwrapped','scaled']);
        scaled=mode==='scaled';
        if(mode==='unwrapped')
            dumpColumns.push('xu','yu','zu');
        else if(scaled)dumpColumns.push('xs','ys','zs','ix','iy','iz');
        else dumpColumns.push('x','y','z','ix','iy','iz');
        if(enabled(c,'dumpVelocity'))dumpColumns.push('vx','vy','vz');
        if(enabled(c,'dumpForce'))dumpColumns.push('fx','fy','fz');
        dumpFiles.push('trajectory.lammpstrj');
        if(restart)dumpFiles.push('trajectory.continue.lammpstrj');
    }
    const restartFiles=restart?['restart.step.*','restart.final','restart.continued']:[];
    const output={thermo,dump,restart,thermoColumns,dumpColumns,dumpFiles,restartFiles};
    if(enabled(c,'boxRelax')){
        output.boxRelax=boxRelaxPlan(c,frame,boundary,data,external,warn);
        for(const key of ['lx','ly','lz','pxx','pyy','pzz'])if(!thermoColumns.includes(key))thermoColumns.push(key);
    }
    if(enabled(c,'densityEnabled'))output.density=densityPlan(c,frame,boundary,data,external,restart,warn);
    if(enabled(c,'shakeEnabled'))output.shake=shakePlan(c,plan,restart,warn);
    if(enabled(c,'slabEnabled'))output.slab=slabPlan(c,frame,boundary,data,restart,warn);
    if(enabled(c,'equilibrateEnabled'))output.equilibrate=stagePlan('equilibrate',c,boundary,restart,external,warn);
    if(enabled(c,'adaptiveEnabled'))output.adaptive=stagePlan('adaptive',c,boundary,restart,external,warn);
    if(enabled(c,'dumpStress')){
        output.atomStress=stressPlan(c,plan,frame,boundary,data,dumpFiles,warn);
        dumpColumns.push(...output.atomStress.columns);
    }
    if(enabled(c,'heatEnabled'))output.heat=heatPlan(c,plan,frame,boundary,data,restart,external,warn);
    if(dump&&(scaled||writeContext))output.dumpFrameUnits=c.units;
    if(scaled)warn('scaledDump','dumpCoords',...scaledDumpAdvice(c.units));
    if(md&&enabled(c,'rdfEnabled'))output.rdf=rdfPlan(c,plan,restart,warn);
    if(md&&enabled(c,'msdEnabled'))output.msd=motionPlan('msd',c,restart,warn);
    if(md&&enabled(c,'vacfEnabled'))output.vacf=motionPlan('vacf',c,restart,warn);
    return output;
}

function pressureControl(c,continuing){
    const mode=option('pressureMode',c.pressureMode,['iso','aniso','xyz']);
    const ramp=enabled(c,'pressureRamp'),pdamp=positive('pdamp',c.pdamp);
    const pressure=key=>number(key,c[key],{min:-1e30});
    return (mode==='xyz'?['x','y','z']:[mode]).flatMap(axis=>{
        const suffix=axis==='y'||axis==='z'?axis.toUpperCase():'';
        const from=pressure('pressure'+suffix),to=ramp?pressure('endPressure'+suffix):from;
        return [axis,continuing?to:from,to,pdamp];
    });
}

function mdBlock(c,plan,create,continuing,output){
    const lines=[],npt=c.job==='npt',bath=npt||c.job==='nvt';
    const langevin=c.job==='nve'&&enabled(c,'langevin');
    const t=bath||langevin||create?positive('temperature',c.temperature):null;
    const end=bath||langevin?positive('endTemperature',c.endTemperature):null;
    const {dump,restart,dumpFiles,dumpColumns,restartFiles}=output;
    lines.push('timestep '+positive('dt',c.dt));
    if(create&&!continuing)lines.push(velocityCommand(c,'all',t,plan.sparseIds));
    if(output.equilibrate){
        const e=output.equilibrate;
        lines.push(['fix wbEquil all nvt temp',e.temperature,e.temperature,e.damp].join(' '),
            'run '+e.steps,'unfix wbEquil');
    }
    if(output.adaptive){
        const a=output.adaptive;
        lines.push('fix wbAdaptIntegrate all nve',
            ['fix wbAdaptStep all dt/reset',a.every,'NULL',a.maxDt,a.distance,'units box'].join(' '),
            'variable wbAdaptTime equal time','variable wbAdaptDt equal dt',
            'fix wbAdaptRecord all ave/time 1 1 1 v_wbAdaptTime v_wbAdaptDt file '+a.file+
                ' format " %.16g" title2 "# Step ElapsedTime CurrentDt"',
            'run '+a.steps,'unfix wbAdaptRecord','unfix wbAdaptStep','unfix wbAdaptIntegrate','timestep '+a.productionDt);
    }
    // Recreate the integration fix with the same ID after read_restart.
    // A completed temperature ramp continues at the final setpoint.
    const fix=['fix integrate all',c.job];
    if(bath)fix.push('temp',continuing?end:t,end,positive('tdamp',c.tdamp));
    if(npt)fix.push(...pressureControl(c,continuing));
    lines.push(fix.join(' '));
    // The bath modifies the forces only. Its RNG is not saved in a restart.
    if(langevin){
        const primary=seed('langevinSeed',c.langevinSeed);
        const next=continuing?seed('langevinContinueSeed',c.langevinContinueSeed):primary;
        if(continuing&&primary===next)
            fail('langevinSeed','langevinContinueSeed','请为续算指定不同的热浴种子。','Use a distinct bath seed for continuation.');
        lines.push(['fix wbBath all langevin',continuing?end:t,end,positive('langevinDamp',c.langevinDamp),next].join(' '));
    }
    if(output.shake){
        const s=output.shake;
        lines.push(['fix wbShake all shake',s.tolerance,s.iterations,s.stats,'b 1'].join(' '));
    }
    if(output.rdf){
        const {bins,every,repeat,frequency,types,files}=output.rdf;
        lines.push(['compute wbRDF all rdf',bins,...types].join(' '),
            ['fix wbAverage all ave/time',every,repeat,frequency,'c_wbRDF[*] file',files[continuing?1:0],'mode vector'].join(' '));
    }
    for(const key of ['msd','vacf'])if(output[key])lines.push(...motionCommands(key,output[key],c,continuing));
    if(output.density)lines.push(...densityCommands(output.density));
    if(output.heat)lines.push(...heatCommands(output.heat));
    if(output.atomStress)lines.push('compute wbVirial all stress/atom NULL virial');
    if(dump){
        lines.push(['dump traj all custom',dump,dumpFiles[continuing?1:0],...dumpColumns].join(' '),
            'dump_modify traj sort id'+(output.dumpFrameUnits?
                (dumpColumns.includes('xu')?'':' pbc yes')+' units yes format float %.16g':''));
    }
    if(restart)lines.push('restart '+restart+' '+restartFiles[0]);
    lines.push('run '+count('steps',c.steps));
    if(restart)lines.push('write_restart '+restartFiles[continuing?2:1]);
    return lines;
}

function runBlock(c,plan,create,output,continuing=false){
    const lines=['thermo '+output.thermo,'thermo_style custom '+output.thermoColumns.join(' ')];
    if(c.job==='minimize'){
        const etol=number('etol',c.etol),ftol=number('ftol',c.ftol);
        if(!etol&&!ftol)fail('minTolerance','ftol','至少设置一个正的收敛阈值。','Set at least one positive stopping tolerance.');
        const style=option('minStyle',c.minStyle,['cg','sd','fire','quickmin']);
        if(style==='fire'||style==='quickmin')lines.push('timestep '+positive('minDt',c.minDt));
        lines.push('min_style '+style);
        if(enabled(c,'limitMove'))lines.push('min_modify dmax '+positive('minDmax',c.minDmax));
        const cell=output.boxRelax;
        if(cell){
            const [x,y,z]=cell.targets;
            const target=cell.mode==='iso'?'iso '+x:'x '+x+' y '+y+' z '+z+' couple none';
            lines.push('fix wbCellRelax all box/relax '+target+' vmax '+cell.vmax,
                'thermo_modify press wbCellRelax_press');
        }
        lines.push('minimize '+[etol,ftol,count('maxiter',c.maxiter),count('maxeval',c.maxeval)].join(' '));
        if(cell){
            lines.push('thermo_modify press thermo_press','unfix wbCellRelax');
            if(cell.file)lines.push('write_data '+cell.file+' nocoeff');
        }
    }else if(c.job==='run0')lines.push('run 0');
    else lines.push(...mdBlock(c,plan,create,continuing,output));
    return lines;
}

function mainScript(c,style,boundary,styles,coeffs,setup,plan,create,outputSchedule){
    return ['# MatHPC Workbench | LAMMPS','units '+c.units,'boundary '+boundary.join(' '),
        'atom_style '+style,...styles,'read_data structure.data',...coeffs,...setup,'',
        ...runBlock(c,plan,create,outputSchedule),''].join('\n');
}

// A standalone script declares a contract for external data. No inferred
// types, masses, positions or velocities are written on the user's behalf.
export function buildLammpsControls(settings={}){
    const allowed=['job','units','epsilon','sigma','cutoff','thermo','steps','dt','temperature',
        'pressure','maxiter','maxeval','ftol','etol','minStyle','dump'];
    for(const key of Object.keys(settings))if(!allowed.includes(key))
        fail('unsupported',key,'请在完整生成器配置该选项。','Configure this option in the full generator.');
    const c={...lammpsDefaults(settings.job,settings.units),...settings};
    const md=['nve','nvt','npt'].includes(c.job);
    c.endTemperature=c.temperature;
    const warnings=[],warn=(code,field,zh,en)=>warnings.push({code,field,zh,en});
    const contract={style:'atomic'};
    const {styles,coeffs}=forceField(c,contract,undefined,warn);
    const output=outputPlan(c,md,contract,null,['p','p','p'],null,[],warn,false);
    const script=mainScript(c,contract.style,['p','p','p'],styles,coeffs,[],contract,false,output);
    const note='# Supply periodic structure.data (atomic).\n# Include Masses. Omit Coeffs and bonds.\n'+
        (md?'# Supply initial Velocities in structure.data.\n':'');
    return {files:[{name:'in.workbench',text:note+script}],warnings};
}

export function buildLammpsProject(frame,settings={}){
    const profile=settings.buildProfile;
    const result=writeProject(frame,profile?{...settings,version:profile.version,packages:profile.packages}:settings);
    verifyBuildStyles(profile,result);
    return result;
}

function writeProject(frame,settings){
    const c={...lammpsDefaults(settings.job,settings.units),...settings};
    const workflow=c.workflow==null?null:normalizeWorkflow(c.workflow,c.units);
    if(workflow){
        c.job=workflow.stages.some(s=>s.kind==='minimize')?'minimize':'run0';
        c.velocity=workflow.velocity;
        for(const name of singleJobModules)
            if(c[name])fail('legacyModule',name,'单项模式选项不能暗中套用到组合模拟。请在相应阶段启用模块。',
                'Single-job options cannot carry into a workflow. Configure modules inside the appropriate stage.');
    }
    option('pair',c.pair,lammpsPairs);
    option('bond',c.bond,['none','harmonic']);
    option('velocity',c.velocity,['auto','create','keep','convert']);
    const warnings=[];
    const warn=(code,field,zh,en)=>warnings.push({code,field,zh,en});
    if(c.pair==='reaxff'&&enabled(c,'zeroCharge')){
        if(frame?.atoms?.some(a=>a.charge!==undefined))
            fail('existingCharge','zeroCharge','当前帧已有电荷字段，请关闭零初值并核对电荷。','Charge fields already exist. Disable zero initialization and check the charges.');
        if(frame?.atoms)frame={...frame,atoms:frame.atoms.map(a=>({...a,charge:0}))};
    }
    const md=workflow?workflow.stages.some(s=>isDynamics(s.kind)):['nve','nvt','npt'].includes(c.job);
    let prepared,plan,boundary;
    try{
        frame=lammpsVelocityFrame(frame,c,md,warn);
        plan=typePlan(frame);
        boundary=checkBoundary(c,frame,warn);
        prepared=prepareData(frame,c,plan,boundary,md,warn);
    }
    catch(error){
        if(workflow&&md&&error.field!=='velocityPotim'&&['velocity','velocityUnits'].includes(error.code)){
            error.issues=[{stage:null,key:'velocity',code:error.code,zh:error.zh,en:error.en,
                repair:{values:{velocity:'create'},zh:'舍弃源速度并重新赋速',en:'Discard input velocities and reinitialize'}}];
        }
        throw error;
    }
    const {data,create,groups}=prepared;
    if(!workflow&&create){
        if(plan.sparseIds&&c.velocityLoop==='all')fail('velocitySparse','velocityLoop',...sparseLoopIssue);
        drawWarnings(c,warn);
    }
    const {styles,coeffs,manyBody,external}=forceField(c,plan,groups,warn);
    if(plan.charge&&c.pair!=='lj/cut/coul/cut'&&!usesPPPM(c.pair)&&c.pair!=='reaxff'&&frame.atoms.some(a=>a.charge!==0))
        warn('unusedCharge','pair','当前对势没有库仑项，电荷不会产生静电作用。','This pair style does not use the supplied charges for electrostatics.');
    const setup=setupCommands(c,plan,frame,warn);
    if(workflow)return compileWorkflow({workflow,frame,plan,c,lengthScale:prepared.scale,bounds:prepared.bounds,selectedIndices:c.selectedIndices,create,
        release:releaseDate(c.version),
        // Share the single-job geometry and topology checks. Supply only values
        // from this stage. A workflow restart happens between completed runs.
        modules:{
            box:(s,note)=>boxRelaxPlan({...c,...s,job:s.kind,boxWriteData:false},frame,boundary,data,[],note),
            shake:(s,note)=>shakePlan({...c,...s,job:s.kind},plan,false,note),
            heat:(s,note)=>heatPlan({...c,...s,job:s.kind},plan,frame,boundary,data,false,[],note),
            firstAverageStep,rdfVolumeAdvice,boxDataAdvice,scaledDumpAdvice
        },
        boundary,styles,coeffs,manyBody,external,groups,setup,data,warnings,
        checkBuild:release=>checkBuild(c,plan,data,manyBody,warn,release)});
    const release=releaseDate(c.version);
    const {requiredPackages,minimumVersion,writeContext,fileProbe}=checkBuild(c,plan,data,manyBody,warn,release);
    const outputSchedule=outputPlan(c,md,plan,frame,boundary,data,external,warn,writeContext);
    const logFiles=outputSchedule.restart?[firstLog,continueLog]:[firstLog];
    if(c.pair==='meam'&&external.some(name=>['rdf','msd','vacf'].some(k=>outputSchedule[k]?.files.includes(name.toLowerCase()))))
        fail('potentialConflict','library','MEAM 文件与统计输出重名。','MEAM filename conflicts with a sampling output.');
    if(outputSchedule.restart&&external.some(name=>name.toLowerCase()===continueLog))
        fail('logConflict','potential','势文件名与续算日志重名。','The potential filename conflicts with the continuation log.');
    if(c.job==='nve'&&c.langevin)warn('langevin','langevin',
        'NVE 只负责积分，叠加 Langevin 后不再是微正则系综。随机状态无法精确续接，续算只具统计意义。',
        'NVE is the integrator only: Langevin changes the ensemble. The RNG state is not restored; continuation is statistical, not exact.');
    if(c.job==='npt'&&c.pressureRamp&&outputSchedule.restart)warn('pressureHold','pressureRamp',
        '续算根据完成主段后的目标压力恒压，不延续压力坡道。',
        'Continuation holds the final pressure targets of the completed first segment.');
    if(outputSchedule.rdf)warn('rdfFiles','rdfEnabled',
        'RDF 为运行时输出，不打包；按各段独立平均，径向范围取最大力截断。文件：'+outputSchedule.rdf.files.join(', '),
        'RDF is a runtime output, not bundled. Each segment averages separately up to the maximum force cutoff. Files: '+outputSchedule.rdf.files.join(', '));
    if(outputSchedule.slab){
        setup.push('kspace_modify slab '+outputSchedule.slab.factor);
        if(outputSchedule.slab.reflect)setup.push('fix wbSlabWall all wall/reflect zlo EDGE zhi EDGE units box');
    }
    // read_restart restores the system. Query its actual units and dimensionality
    // instead of trying to infer them from an earlier run or a restart name.
    if(writeContext)setup.push('info system out log');
    const script=mainScript(c,plan.style,boundary,styles,coeffs,setup,plan,create,outputSchedule);
    const files=[{name:'in.workbench',text:script},{name:'structure.data',text:data}];
    if(outputSchedule.restart){
        // A single MD job reads data at step zero. Equilibration and adaptive
        // timesteps are mutually exclusive with restart in stagePlan().
        const end=count('steps',c.steps),dt=positive('dt',c.dt),endTime=end*dt;
        const resumeClock=release>=resumeClockRelease;
        const resumeFiles=[outputSchedule.restartFiles[2],...outputSchedule.dumpFiles.slice(1),
            ...['rdf','msd','vacf'].flatMap(key=>outputSchedule[key]?.files.slice(1)??[])];
        Object.assign(outputSchedule,{resumeStep:end,resumeDt:dt,resumeTime:endTime,
            resumeClock,resumeFileProbe:fileProbe,resumeFiles});
        const stage=resumeClock?{end,dt,timing:{endTime}}:{end};
        // read_restart restores LJ and harmonic coefficients, but file-based
        // many-body interactions must be read from the potential again.
        const continuation=['# Continue a completed in.workbench run','read_restart '+outputSchedule.restartFiles[1],
            ...resumeChecks(stage,plan.rows.length,resumeFiles,fileProbe),
            ...(manyBody?[...styles,...coeffs]:[]),...setup,'',...runBlock(c,plan,false,outputSchedule,true),''].join('\n');
        files.push({name:'in.continue',text:continuation});
    }
    const notes=['MatHPC Workbench | LAMMPS',
        'Run in a clean working directory: lmp -in in.workbench',
        'Units: '+c.units+' | atom_style: '+plan.style+' | pair_style: '+c.pair,
        'Release (user input): '+(String(c.version).trim()||'unverified'),
        ...(minimumVersion?['Minimum release for this data layout: '+minimumVersion]:[]),
        'Required optional packages: '+(requiredPackages.join(', ')||'none'),
        'External files (not bundled): '+(external.join(', ')||'none'),
        'Check lmp -help on the target. No run, plugin loading or potential verification was performed.',
        ...(files.length===3?['Optional next segment: use the same LAMMPS build, restart.final and lmp -log '+continueLog+' -in in.continue.',
            'The restart binary is produced by the first run, not included. Temperature ramps hold their final target.',
            outputSchedule.resumeClock?'Continuation checks step, atom count, elapsed time and dt in native units.':
                'Continuation checks step and atom count only. Verify elapsed time and dt manually.',
            fileProbe?'Continuation stops on readable files: '+outputSchedule.resumeFiles.join(', ')+'.':
                'This target has no output file checks. Use a fresh directory.',
            'Verify unit style and run identity separately. Back up restart.step.* and use a new log name for every attempt. Neither is protected.']:[]),
        '',...warnings.map(w=>w.en),'','Type | Element | Mass',...groups.map(g=>[g.id,normalizeElementSymbol(g.symbol)??'?',g.mass].join(' | ')),''];
    files.push({name:'CHECKLIST.txt',text:notes.join('\n')});
    return {files,script,data,groups,style:plan.style,requiredPackages,minimumVersion,external,warnings,outputSchedule,logFiles};
}
