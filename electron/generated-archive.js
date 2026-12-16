'use strict';
// Local ZIP save only. Read capabilities, source paths, server destinations
// and overwrite authority are deliberately not part of this bridge.
const kinds=new Map([
    ['cp2k',['保存 CP2K 项目 ZIP','Save CP2K project ZIP','cp2k-project.zip']],
    ['lammps',['保存 LAMMPS 输入 ZIP','Save LAMMPS input ZIP','lammps-input.zip']],
    ['vasp',['保存 VASP 输入 ZIP','Save VASP input ZIP','vasp-input.zip']],
    ['recipe',['保存建模方案 ZIP','Save modeling recipe ZIP']],
    ['defect',['保存缺陷构型 ZIP','Save defect structures ZIP']],
    ['neb',['保存初始 NEB 路径 ZIP','Save initial NEB path ZIP']],
    ['adsorption',['保存吸附构型 ZIP','Save adsorption structures ZIP']],
    ['handoff',['保存科研交接包 ZIP','Save research handoff ZIP']],
    ['doping',['保存掺杂方案 ZIP','Save doping variants ZIP']],
    ['materials',['保存材料分析 ZIP','Save materials analysis ZIP']],
    ['campaign',['保存批量任务 ZIP','Save batch ZIP']],
    ['figure',['保存可复现图包 ZIP','Save plot package ZIP']]
]);
const maxBytes=64*1024*1024;

function saveGeneratedArchive({owner,payload,validExportName,saveGeneratedFile,text}) {
    if (!owner) return {cancelled:true};
    const {name,bytes,kind}=payload ?? {};
    // Callers normally provide a descriptive project name. Preserve it;
    // use an engine fallback only when the name is omitted.
    const [zh,en,fallback]=kinds.get(kind ?? 'cp2k') ?? ['保存 ZIP','Save ZIP'];
    const filename=name===undefined ? fallback : name;
    if (!validExportName(filename) || !filename.endsWith('.zip') || !(bytes instanceof ArrayBuffer) ||
        bytes.byteLength<22 || bytes.byteLength>maxBytes)
        return {error:kind==='doping' ?
            text('掺杂 ZIP 超过 64 MiB 或名称无效。','Doping ZIP exceeds 64 MiB or has an invalid name.') :
            text('ZIP 超过 64 MiB 或名称无效。','ZIP exceeds 64 MiB or has an invalid name.')};
    // Use the same chooser-backed single-file writer as other exports.
    // In particular, do not pass the optional allowReplace flag.
    return saveGeneratedFile(owner,filename,Buffer.from(bytes),text(zh,en),[{name:'ZIP',extensions:['zip']}]);
}
module.exports={saveGeneratedArchive};
