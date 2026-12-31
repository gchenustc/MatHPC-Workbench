// Shape the small set of controls shared by an external-structure input
// and the full editors. No frame or dummy species is synthesized here.
import {buildVaspControls,buildVaspProject,vaspDefaults} from './vasp-project.mjs';
import {initializesVelocity,velocityOrigin} from './lammps-velocity.mjs';
import {hasFrameVelocities} from './potential-velocity.mjs';
import {buildLammpsControls,buildLammpsProject,lammpsDefaults,lammpsTypeHints} from './lammps-project.mjs';
import {buildCp2kControls,buildCp2kInput,cp2kControlDefaults,cp2kMotionDefaults,defaultCp2kOptions} from './cp2k-builder.mjs';
import {parseStructure,detectStructure} from './index.mjs';
import {requireOrderedOccupancy} from './site-occupancy.mjs';
import {cifOverlapWarning} from './vasp.mjs';

export {lammpsTypeHints};
export const inputEngines=['cp2k','vasp','lammps'];
const message=(zh,en)=>Object.assign(Error(en),{zh,en});

export function startSettings(engine){
    if(engine==='cp2k')return {...cp2kControlDefaults(),...cp2kMotionDefaults()};
    if(engine==='vasp'){
        const {job,encut,ediff,style,sigma,nsw,force,pressure,temperature,dt,nedos}=vaspDefaults();
        return {job,encut,ediff,style,sigma,nsw,force,pressure,temperature,dt,nedos,mesh:[3,3,3]};
    }
    if(engine==='lammps'){
        const {job,units,epsilon,sigma,cutoff,thermo,steps,dt,temperature,pressure,maxiter,maxeval,ftol,etol,minStyle,dump}=lammpsDefaults();
        return {job,units,epsilon,sigma,cutoff,thermo,steps,dt,temperature,pressure,maxiter,maxeval,ftol,etol,minStyle,dump};
    }
    throw Error('Unknown input generator');
}

export function inputFormat(name){
    const format=detectStructure(name);
    if(!['cif','poscar','xdatcar','xyz','pdb'].includes(format))
        throw message('请选择 POSCAR、CIF、XYZ、PDB 或 XDATCAR。需映射类型或单位的文件请用结构工作台打开。',
            'Choose POSCAR, CIF, XYZ, PDB or XDATCAR. For type or unit mapping, use the structure workbench.');
    return format;
}

// Keep low-level parser messages intact for other readers. At the quick entry,
// explain common mistakes in the selected language without echoing raw rows.
export function inputSourceDetail(detail,tr){
    const conflict=detail.match(/^Line (\d+): Conflicting (ExtXYZ Properties|ExtXYZ Title|ExtXYZ step|LAMMPS (?:dump|data) unit) declarations\.$/);
    if(conflict){
        const [,at,kind]=conflict;
        if(kind==='ExtXYZ Properties')return tr('第 '+at+' 行的 Properties 列定义冲突，请核对坐标和速度列的顺序。',
            'Conflicting Properties at line '+at+'. Check the order of position and velocity columns.');
        if(kind==='ExtXYZ Title')return tr('第 '+at+' 行有多个不同的 Title，请只保留一个标题。',
            'Conflicting Title values at line '+at+'. Keep a single title.');
        if(kind==='ExtXYZ step')return tr('第 '+at+' 行的步号冲突，请核对 step 和 timestep。',
            'Conflicting steps at line '+at+'. Check step and timestep.');
        return tr('第 '+at+' 行的 LAMMPS 单位与前文冲突，请核对 units 声明。',
            'Conflicting LAMMPS units at line '+at+'. Check the units declarations.');
    }
    const xyz=detail.match(/^Incomplete trailing XYZ frame at line (\d+): expected (\d+) atom rows$/);
    if(xyz)return tr('第 '+xyz[1]+' 行开始的 XYZ 帧不完整，应有 '+xyz[2]+' 行原子坐标。',
        'The XYZ frame starting at line '+xyz[1]+' is incomplete. Expected '+xyz[2]+' rows of coordinates.');
    const line=detail.match(/^Line (\d+): Invalid (atom count|Cartesian position)(?::|\.)/);
    if(line)return line[2]==='atom count'?
        tr('第 '+line[1]+' 行的原子数无效，请核对文件格式。','Invalid atom count at line '+line[1]+'. Check the file format.'):
        tr('第 '+line[1]+' 行的原子坐标无效，请核对 X、Y、Z 三列。','Invalid coordinates at line '+line[1]+'. Check X, Y and Z.');
    const pos=detail.match(/^Unexpected EOF while reading atom position (\d+) of (\d+)$/);
    if(pos)return tr('共需 '+pos[2]+' 个原子，文件在第 '+pos[1]+' 个原子的坐标前结束。',detail);
    if(detail==='Unexpected EOF while reading VASP scale')return tr('缺少第 2 行的晶胞缩放系数，请检查是否为 VASP 结构文件。',detail);
    if(detail==='CIF must begin with a data_ block')return tr('CIF 文件开头应有 data_ 数据块。',detail);
    if(detail==='PDB 文件中没有 ATOM 或 HETATM 坐标记录。')return tr(detail,'The PDB file has no ATOM or HETATM coordinate records.');
    return /[\u3400-\u9fff]/.test(detail)?tr(detail,'Invalid structure. Check the header, atom count and coordinates.'):detail;
}

export function inputSource(name,content){
    const format=inputFormat(name);
    if(typeof content!=='string'||!content.trim())
        throw message('文件为空，请选择包含原子坐标的结构文件。','The file is empty. Choose a structure containing atomic coordinates.');
    if(content.includes('\0'))
        throw message('检测到二进制内容，请选择纯文本结构文件。','Binary content detected. Choose a plain-text structure file.');
    const source=parseStructure(content,format,{readVelocities:true});
    if(!Number.isSafeInteger(source.count)||source.count<1)
        throw message('没有可用的完整结构帧。','No complete structure frame was found.');
    return {name,count:source.count,basis:['poscar','xdatcar'].includes(format)?'lattice':'cartesian',
        getFrame:index=>source.getFrame(index)};
}

export function inputFrame(source,ordinal){
    if(!Number.isSafeInteger(ordinal)||ordinal<1||ordinal>source.count)
        throw message('请选择有效的轨迹帧。','Choose a valid trajectory frame.');
    const frame=source.getFrame(ordinal-1);
    if(!frame?.atoms?.length)throw message('结构没有原子。','The structure has no atoms.');
    requireOrderedOccupancy(frame,(zh,en)=>{throw message(zh,en);});
    if(frame.lammps||frame.warnings?.includes(cifOverlapWarning))
        throw message('请在结构工作台核对单位、元素映射或重叠位点。','Check units, element mapping or overlapping sites in the structure workbench.');
    return {frame,basis:source.basis,name:source.name,ordinal,count:source.count};
}

// Keep the temperature field and the quick preview on the same policy.
export const quickLammpsDraw=frame=>initializesVelocity('auto',hasFrameVelocities(frame),velocityOrigin(frame));

// Drop inactive numeric fields so an unfinished draft for one task cannot
// invalidate another task or transfer hidden values to the full editor.
export function inputFields(engine,values,selected){
    if(engine==='cp2k'){
        const {run,ensemble}=values;
        return ['run',...(run==='MD'?['ensemble','steps','timestep','temperature']:[]),
            ...(['GEO_OPT','CELL_OPT'].includes(run)?['iterations','maxForce']:[]),
            ...(run==='CELL_OPT'||run==='MD'&&['NPT_I','NPT_F'].includes(ensemble)?['pressure']:[]),
            'cutoff','charge','multiplicity','solver','epsScf','maxScf','relativeCutoff'];
    }
    const {job}=values;
    if(engine==='vasp')return ['job','encut','ediff','sigma','style','mesh',
        ...(['relax','cell'].includes(job)?['nsw','force']:[]),...(job==='cell'?['pressure']:[]),
        ...(['nve','nvt'].includes(job)?['nsw','temperature','dt']:[]),...(job==='dos'?['nedos']:[])];
    if(engine==='lammps')return ['job','units',
        ...(job==='npt'?['pressure']:[]),
        ...(['nve','nvt','npt'].includes(job)?['dt']:[]),
        ...(['nvt','npt'].includes(job)||job==='nve'&&selected&&quickLammpsDraw(selected.frame)?['temperature']:[]),
        ...(['nve','nvt','npt'].includes(job)?['steps','dump']:[]),
        ...(job==='minimize'?['minStyle','ftol','maxiter']:[]),
        'thermo','epsilon','sigma','cutoff'];
    throw Error('Unknown input generator');
}

export function inputParameters(engine,values,selected){
    return Object.fromEntries(inputFields(engine,values,selected).map(key=>[key,values[key]]));
}
export function fullSettings(engine,values,selected){
    const input=inputParameters(engine,values,selected);
    if(engine==='cp2k' && input.run==='ENERGY_FORCE')return {...input,printForce:true};
    if(engine==='vasp')return {...input,meshMode:'manual'};
    if(engine==='lammps')return {...input,...(input.temperature==null?{}:{endTemperature:input.temperature}),
        ...(values.masses?{masses:values.masses}:{})};
    return input;
}

export function inputRequiresStructure(engine,values){
    return engine==='cp2k'&&['GEO_OPT','CELL_OPT','MD'].includes(values.run);
}

export function generateInput(engine,values,selected){
    if(!selected){
        const input=inputParameters(engine,values);
        if(inputRequiresStructure(engine,input))
            throw message('请先选择结构，再预览或导出优化和分子动力学输入。','Select a structure to preview or export optimization and MD inputs.');
        if(engine==='cp2k')return buildCp2kControls(input);
        if(engine==='vasp')return buildVaspControls(input);
        return buildLammpsControls(input);
    }
    const {frame,name,basis}=selected;
    const initial=fullSettings(engine,values,selected);
    if(engine==='vasp')return buildVaspProject(frame,initial,basis);
    if(engine==='lammps'){
        if(frame.pbc?.length!==3||frame.pbcKnown?.some(v=>!v))
            throw message('需确认模拟盒边界。请在完整生成器中逐轴设置。','Confirm each boundary in the full generator.');
        return buildLammpsProject(frame,{...initial,boundary:frame.pbc.map(v=>v?'p':'f').join(' ')});
    }
    const options={...defaultCp2kOptions(frame,name.replace(/\.[^.]+$/,'')),...initial};
    const result=buildCp2kInput(frame,options,{constraintBasis:basis,runFiles:['input.inp']});
    return {files:[{name:'input.inp',text:result.text}],warnings:result.warnings,outputSchedule:result.outputSchedule};
}
