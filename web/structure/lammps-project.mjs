// Generate only a fixed command vocabulary. The loaded frame is a snapshot,
// not a source of LAMMPS input text; positions belong in structure.data only.
// See https://docs.lammps.org/Commands_structure.html and read_data.html.
import {lammpsWritePlan, normalizeElementSymbol, writeLammps} from './md.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {atomicWeight} from './atomic-weights.mjs';

export const lammpsJobs=Object.freeze(['minimize','nve','nvt','npt','run0']);
const longRange='lj/cut/coul/long';
const firstLog='log.lammps',continueLog='log.continue.lammps';
export const lammpsPairs=Object.freeze(['lj/cut','lj/cut/coul/cut',longRange,'eam/alloy','tersoff','sw']);
const molecular=['angle','bond','molecular','full'];
const intMax=2147483647;

function fail(code,field,zh,en){
    throw Object.assign(new Error(en),{code,issue:code,field,subject:field,zh,en});
}
function option(field,value,allowed){
    if(!allowed.includes(value))fail('invalidOption',field,'请检查选项：'+field+'。','Check the '+field+' option.');
    return value;
}
function number(field,raw,{min=0,integer=false}={}){
    const text=typeof raw==='string'?raw.trim():typeof raw==='number'?String(raw):'';
    const n=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)?Number(text):NaN;
    if(!Number.isFinite(n) || n<min || Math.abs(n)>1e30 ||
        n===0 && /[1-9]/.test(text.split(/[eE]/)[0]) || integer && (!Number.isSafeInteger(n)||n>intMax))
        fail('number',field,'请检查数值或范围：'+field+'。','Invalid number or range: '+field+'.');
    return n;
}
const positive=(key,v)=>number(key,v,{min:Number.MIN_VALUE});
const count=(key,v,min=1)=>number(key,v,{integer:true,min});
const enabled=(c,key)=>option(key,c[key],[true,false]);
function seed(key,value){
    const n=count(key,value);
    if(n>900000000)fail('seed',key,'随机种子不能超过 900000000。','Seed cannot exceed 900000000.');
    return n;
}
const tokens=value=>String(value??'').trim().split(/[,\s]+/).filter(Boolean);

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
        langevin:false,langevinDamp:100*dt,langevinSeed:71384,langevinContinueSeed:92621,
        pressureMode:'iso',pressureRamp:false,endPressure:1,pressureY:1,pressureZ:1,endPressureY:1,endPressureZ:1,
        rdfEnabled:false,rdfBins:100,rdfEvery:10,rdfRepeat:10,rdfFrequency:100,rdfTypeI:'',rdfTypeJ:'',
        msdEnabled:false,msdEvery:100,msdCom:false,vacfEnabled:false,vacfEvery:5,
        potential:'',elements:'',masses:'',bond:'none',bondK:100,bondR0:1,
        dt,temperature,endTemperature:temperature,tdamp:100*dt,pressure:1,pdamp:1000*dt,
        velocity:'auto',seed:4928459,steps:1000,thermo:100,dump:0,restart:0,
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
function checkBuild(c,plan,data,manyBody,warn){
    const version=releaseDate(c.version),packages=installedPackages(c.packages);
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
    const requiredPackages=[];
    if(molecular.includes(plan.style))requiredPackages.push('MOLECULE');
    if(manyBody)requiredPackages.push('MANYBODY');
    if(c.pair===longRange)requiredPackages.push('KSPACE');
    const missing=requiredPackages.filter(n=>!packages?.has(n)).join(', ');
    if(missing){
        if(packages)fail('missingPackage','packages','所列编译包缺少 '+missing+'。','Missing from the supplied package list: '+missing+'.');
        warn('unknownPackages','packages','请用目标 lmp -help 核验 '+missing+'。','Verify '+missing+' using lmp -help on the target build.');
    }
    return {requiredPackages,minimumVersion:requires};
}

function checkBoundary(c,frame,warn){
    const b=tokens(c.boundary);
    if(b.length!==3||b.some(x=>!/^[pfsm]$/.test(x)))
        fail('boundary','boundary','三个方向应分别指定 p、f、s 或 m。','Set three boundaries using p, f, s or m.');
    if(c.job==='npt'&&b.some(x=>x!=='p'))
        fail('nptBoundary','boundary','本模板的 NPT 控制三个方向，均须周期边界。','All three axes are barostatted in this NPT template and must be periodic.');
    if(c.pair===longRange&&b.some(x=>x!=='p'))
        fail('pppmBoundary','boundary','此 PPPM 模板仅支持三维全周期体系，不包含薄层修正。','This PPPM template requires 3D periodic boundaries; no slab correction is applied.');
    if(frame.pbc?.length!==3 || frame.pbcKnown?.some(v=>!v))
        warn('unknownPbc','boundary','源结构边界不完整，请确认所选边界。','Source periodicity is incomplete. Confirm the selected boundaries.');
    if(b.some((v,i)=>frame.pbcKnown?.[i]!==false && typeof frame.pbc?.[i]==='boolean' && frame.pbc[i] !== (v==='p')))
        warn('changedPbc','boundary','所选边界与源结构不同，请核对。','The selected boundaries differ from the structure.');
    return b;
}

// LAMMPS stable_22Jul2025_update4: src/lmptype.h (IMGMASK/IMGMAX),
// Atom::data_atoms and Domain::remap. read_data packs each signed flag first,
// then adds the box crossings. A later crossing cannot repair an invalid input.
function checkImageRange(frame,boundary,transform,warn){
    const origin=frame.origin??[0,0,0],scale=frame.lammpsExportScale;
    const orthogonal=frame.cell.every((row,i)=>row.every((v,j)=>i===j?v>0:v===0));
    let big=false;
    for(const atom of frame.atoms){
        const fraction=transform.toFractional(atom.position);
        for(let i=0;i<3;i++){
            if(boundary[i]!=='p'){
                if(fraction[i]< -1e-12||fraction[i]>=1)
                    fail('outside','boundary','非周期方向存在盒外或上边界上的原子。','An atom lies outside or on the upper face of a nonperiodic axis.');
                continue;
            }
            const flag=atom.imageFlags?.[i]??0;
            let shift=Math.floor(fraction[i]);
            if(orthogonal){
                // Compare the exported coordinates directly at a half-open face:
                // transforming an exact upper bound can round it down to 0.999… .
                const x=atom.position[i]/scale,lo=origin[i]/scale,hi=lo+frame.cell[i][i]/scale;
                shift=x<lo?Math.min(-1,shift):x>=hi?Math.max(1,shift):0;
            }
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
    if(needsMassOverride(source,c.units)&&['lj/cut/coul/cut',longRange].includes(c.pair)&&frame.atoms.some(a=>a.charge))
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
    if(!create&&hasVelocity&&source&&source!==c.units)
        fail('velocityUnits','units','速度单位与目标不符，请重新赋速或使用原单位。','Velocity units differ. Recreate velocities or use the original unit style.');
    if(!create&&hasVelocity&&!source)
        warn('unknownVelocityUnits','units','原始速度单位未知，请核对。','The source velocity units are unknown. Check the selected units.');
    if(create&&hasVelocity)warn('newVelocity','velocity','已有速度不会导出，将重新赋速。','Existing velocities will be omitted and reinitialized.');
    if(create&&frame.atoms.length<2)
        fail('velocityAtoms','velocity','清除质心速度后至少需要两个原子。','Velocity initialization with zero net momentum requires at least two atoms.');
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
    let data;
    try{
        const transform=coordinateTransform(frame.cell,frame.origin??[0,0,0]);
        checkImageRange(prepared,boundary,transform,warn);
        data=writeLammps(prepared);
    }catch(e){
        if(e.issue)throw e;
        fail('data','structure','请检查坐标、晶胞右手性、占有率和 data 格式。','Check positions, right-handed cell, occupancies and data layout.');
    }
    return {data,create,groups:plan.groups.map((g,i)=>({...g,mass:masses[i]??g.mass}))};
}

function potentialName(value){
    if(typeof value!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/.test(value)||
        /(?:\.|\.(?:gz|xz|bz2|zst|lzma))$/i.test(value)||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)||
        /^(?:in\.workbench|in\.continue|structure\.data|checklist\.txt|log\.lammps|restart\..*|trajectory\..*)$/i.test(value))
        fail('potential','potential','势文件名限同目录普通文件名，不得与输入或输出重名。','Use a plain potential filename in the same directory, distinct from project inputs and outputs.');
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

// Do not silently neutralize the model or add vacuum/slab corrections. This
// generator supports a narrower set of systems than the underlying solver.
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
    const manyBody=!c.pair.startsWith('lj/');
    const bonds=plan.topology?.rows??[];
    if(bonds.length){
        if(manyBody||c.bond!=='harmonic'||plan.topology.types!==1||bonds.some(b=>b.type!==1||b.a===b.b))
            fail('bondModel','bond','当前有键模型仅支持一种简谐键和 LJ 对势。','Bonded models require a single harmonic bond type and an LJ pair style.');
        styles.push('bond_style harmonic');
        coeffs.push('bond_coeff 1 '+positive('bondK',c.bondK)+' '+positive('bondR0',c.bondR0));
    }else if(c.bond!=='none'||plan.topology?.types){
        fail('missingBonds','bond','简谐键要求存在对应的完整键拓扑。','A harmonic bond model requires matching bond topology.');
    }
    if(manyBody){
        if(c.units!=='metal')fail('potentialUnits','units','此生成器的多体势模板使用 metal 单位。','The many-body templates in this editor require metal units.');
        const file=potentialName(c.potential);
        const map=tokens(c.elements);
        if(map.length!==groups.length||map.some((symbol,i)=>{
            const expected=normalizeElementSymbol(groups[i].symbol);
            return normalizeElementSymbol(symbol)!==symbol || expected&&expected!==symbol;
        }))fail('mapping','elements','按类型顺序核对势文件元素符号及数量。','Check the potential species and count in atom type order.');
        external.push(file);
        styles.push('pair_style '+c.pair);
        coeffs.push('pair_coeff * * '+file+' '+map.join(' '));
        // EAM can set masses while reading the potential; the selected data
        // masses must win, including when the potential uses dummy masses.
        if(c.pair==='eam/alloy')for(const g of groups)coeffs.push('mass '+g.id+' '+g.mass);
        warn('externalPotential','potential','不包含势文件。请另备同名文件并核验单位、元素映射和质量。','Potential file not included. Supply it separately and verify units, type mapping and masses.');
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
    if(c.pair===longRange)lines.push(pppm(c,plan,frame,warn));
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
    if(tokens(c.boundary).some(x=>x!=='p'))warn('rdfVolume','rdfEnabled',
        '非周期或不均匀体系的全盒密度归一化可能失真，勿将 g(r) 当作体相结果。',
        'Box-density normalization can bias g(r) for nonperiodic or nonuniform systems; do not interpret it as a bulk RDF.');
    const files=restart?['rdf.dat','rdf.continue.dat']:['rdf.dat'];
    if(!c.pair.startsWith('lj/')&&files.includes(c.potential.toLowerCase()))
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
    if(!c.pair.startsWith('lj/')&&files.includes(c.potential.toLowerCase()))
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
function outputPlan(c,md,plan,warn){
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
    if(scaled){
        output.dumpFrameUnits=c.units;
        warn('scaledDump','dumpCoords',
            'xs/ys/zs 是无量纲分数；盒矢量、速度和力仍采用 '+c.units+' 单位制。重建坐标时应使用每帧原点、晶胞及镜像标记。',
            'xs/ys/zs are dimensionless fractions; box vectors, velocities and forces retain '+c.units+' units. Use each frame’s origin, cell and image flags when reconstructing coordinates.');
    }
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
    if(create&&!continuing){
        const sparse=plan.sparseIds;
        lines.push('velocity all create '+t+' '+seed('seed',c.seed)+' mom yes rot no dist gaussian'+(sparse?' loop geom':''));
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
    if(output.rdf){
        const {bins,every,repeat,frequency,types,files}=output.rdf;
        lines.push(['compute wbRDF all rdf',bins,...types].join(' '),
            ['fix wbAverage all ave/time',every,repeat,frequency,'c_wbRDF[*] file',files[continuing?1:0],'mode vector'].join(' '));
    }
    for(const key of ['msd','vacf'])if(output[key])lines.push(...motionCommands(key,output[key],c,continuing));
    if(dump){
        lines.push(['dump traj all custom',dump,dumpFiles[continuing?1:0],...dumpColumns].join(' '),
            'dump_modify traj sort id'+(output.dumpFrameUnits?' pbc yes units yes format float %.16g':''));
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
        lines.push('minimize '+[etol,ftol,count('maxiter',c.maxiter),count('maxeval',c.maxeval)].join(' '));
    }else if(c.job==='run0')lines.push('run 0');
    else lines.push(...mdBlock(c,plan,create,continuing,output));
    return lines;
}

export function buildLammpsProject(frame,settings={}){
    const c={...lammpsDefaults(settings.job,settings.units),...settings};
    option('pair',c.pair,lammpsPairs);
    option('bond',c.bond,['none','harmonic']);
    option('velocity',c.velocity,['auto','create','keep']);
    const warnings=[];
    const warn=(code,field,zh,en)=>warnings.push({code,field,zh,en});
    const plan=typePlan(frame);
    const boundary=checkBoundary(c,frame,warn);
    const md=['nve','nvt','npt'].includes(c.job);
    const {data,create,groups}=prepareData(frame,c,plan,boundary,md,warn);
    const {styles,coeffs,manyBody,external}=forceField(c,plan,groups,warn);
    if(plan.charge&&c.pair!=='lj/cut/coul/cut'&&c.pair!==longRange&&frame.atoms.some(a=>a.charge!==0))
        warn('unusedCharge','pair','当前对势没有库仑项，电荷不会产生静电作用。','This pair style does not use the supplied charges for electrostatics.');
    const {requiredPackages,minimumVersion}=checkBuild(c,plan,data,manyBody,warn);
    const setup=setupCommands(c,plan,frame,warn);
    const outputSchedule=outputPlan(c,md,plan,warn);
    const logFiles=outputSchedule.restart?[firstLog,continueLog]:[firstLog];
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
    const script=['# MatHPC Workbench | LAMMPS','units '+c.units,'boundary '+boundary.join(' '),
        'atom_style '+plan.style,...styles,'read_data structure.data',...coeffs,...setup,'',
        ...runBlock(c,plan,create,outputSchedule),''].join('\n');
    const files=[{name:'in.workbench',text:script},{name:'structure.data',text:data}];
    if(outputSchedule.restart){
        // read_restart restores LJ and harmonic coefficients, but file-based
        // many-body interactions must be read from the potential again.
        const continuation=['# Continue a completed in.workbench run','read_restart '+outputSchedule.restartFiles[1],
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
            'The restart binary is produced by the first run, not included. Temperature ramps hold their final target.']:[]),
        '',...warnings.map(w=>w.en),'','Type | Element | Mass',...groups.map(g=>[g.id,normalizeElementSymbol(g.symbol)??'?',g.mass].join(' | ')),''];
    files.push({name:'CHECKLIST.txt',text:notes.join('\n')});
    return {files,script,data,groups,style:plan.style,requiredPackages,minimumVersion,external,warnings,outputSchedule,logFiles};
}
