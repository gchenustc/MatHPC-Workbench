// Shape the small set of controls shared by an external-structure input
// and the full editors. No frame or dummy species is synthesized here.
import {buildVaspControls,buildVaspProject,vaspDefaults} from './vasp-project.mjs';
import {buildLammpsControls,buildLammpsProject,lammpsDefaults,lammpsTypeHints} from './lammps-project.mjs';
import {buildCp2kControls,buildCp2kInput,cp2kControlDefaults,defaultCp2kOptions} from './cp2k-builder.mjs';
import {parseStructure,detectStructure} from './index.mjs';
import {requireOrderedOccupancy} from './site-occupancy.mjs';
import {cifOverlapWarning} from './vasp.mjs';

export {lammpsTypeHints};
export const inputEngines=['cp2k','vasp','lammps'];
const message=(zh,en)=>Object.assign(Error(en),{zh,en});

export function startSettings(engine){
    if(engine==='cp2k')return cp2kControlDefaults();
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

export function inputSource(name,content){
    const format=detectStructure(name);
    if(!['cif','poscar','xdatcar','xyz','pdb'].includes(format))
        throw message('请选择 POSCAR、CIF、XYZ、PDB 或 XDATCAR。需映射类型或单位的文件请用结构工作台打开。',
            'Choose POSCAR, CIF, XYZ, PDB or XDATCAR. For type or unit mapping, use the structure workbench.');
    const source=parseStructure(content,format);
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

// Drop inactive numeric fields so an unfinished draft for one task cannot
// invalidate another task or transfer hidden values to the full editor.
export function inputFields(engine,values,selected){
    if(engine==='cp2k')return ['run','solver','cutoff','relativeCutoff','epsScf','maxScf','charge','multiplicity'];
    const {job}=values;
    if(engine==='vasp')return ['job','encut','ediff','sigma','style','mesh',
        ...(['relax','cell'].includes(job)?['nsw','force']:[]),...(job==='cell'?['pressure']:[]),
        ...(['nve','nvt'].includes(job)?['nsw','temperature','dt']:[]),...(job==='dos'?['nedos']:[])];
    if(engine==='lammps')return ['job','units',
        ...(job==='npt'?['pressure']:[]),
        ...(['nve','nvt','npt'].includes(job)?['dt']:[]),
        ...(['nvt','npt'].includes(job)||job==='nve'&&selected&&!selected.frame.atoms.some(a=>a.velocity!=null)?['temperature']:[]),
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
    if(engine==='vasp')return {...input,meshMode:'manual'};
    if(engine==='lammps')return {...input,...(input.temperature==null?{}:{endTemperature:input.temperature}),
        ...(values.masses?{masses:values.masses}:{})};
    return input;
}

export function generateInput(engine,values,selected){
    if(!selected){
        const input=inputParameters(engine,values);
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
    const result=buildCp2kInput(frame,options,{constraintBasis:basis});
    return {files:[{name:'input.inp',text:result.text}],warnings:result.warnings};
}
