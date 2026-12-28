// Literal INCAR evidence only. No files are opened here. Restart files are
// candidates until a user checks the producing run, version and contents.
// https://vasp.at/wiki/METAGGA distinguishes kinetic density from Laplacian.
const tauFunctionals=new Set([
    ...['TPSS','RTPSS','M06L','MS0','MS1','MS2','SCAN','RSCAN','R2SCAN','LAK'].flatMap(f=>[f,f+'_X',f+'_C']),
    'SREGTM1','SREGTM2','SREGTM3','TASK_X','MSPBEL','MSRPBEL','MSB86BL','RMSPBEL','RMSRPBEL','RMSB86BL','MBJ','LMBJ'
]);
export const requiresTau=name=>tauFunctionals.has(name);
const switches=['LH5','LPARD','LSORBIT','LNONCOLLINEAR','LKPOINTS_OPT'];
const relevant=new Set([...switches,'ISTART','ICHARG','KPOINTS_OPT_MODE','IMAGES','KSPACING','IBRION','NSW','METAGGA','XC']);
const yes=v=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(v);
const no=v=>/^(?:F|FALSE|\.F(?:ALSE)?\.)$/i.test(v);
export function validKspacing(value){
    return typeof value==='string' && value.length<=64 &&
        /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(value) &&
        Number.isFinite(Number(value.replace(/[dD]/,'E'))) && Number(value.replace(/[dD]/,'E'))>0;
}

// Semicolon lists can be inspected for a read-only comparison. Automatic
// restart uses the stricter one-assignment-per-line shape of RestartCase.java.
export function readVaspRestart(text){
    if(typeof text!=='string'||!text.trim()||text.includes('\0'))return;
    const tags={},seen=new Set();
    let simple=!/[\r\ufeff]/.test(text);
    for(const raw of text.split(/\r\n?|\n/)){
        const line=raw.replace(/[!#].*$/,'').trim();
        if(!line)continue;
        if(line.includes(';'))simple=false;
        for(const entry of line.split(';')){
            if(!entry.trim())continue;
            const match=/^([a-z]\w*)\s*=(.*)$/i.exec(entry.trim());
            const value=match?.[2].trim();
            if(!value||value.includes('\\'))return;
            const name=match[1].toUpperCase();
            if(seen.has(name))return;
            seen.add(name);
            if(!/^[a-z0-9_+.*:(), \t-]{1,4096}$/i.test(value)||value.includes('..')||
                ['IMAGES','LCLIMB','ML_LMLFF','WANNIER90_WIN'].includes(name))simple=false;
            if(!relevant.has(name))continue;
            if(!/^[a-z0-9_+.*:(), \t-]{1,4096}$/i.test(value))return;
            tags[name]=value;
        }
    }
    if(!seen.size)return;
    return {tags,simple};
}

// https://vasp.at/wiki/Restart_and_output_files_cheat_sheet (VASP 6.5+)
// https://vasp.at/wiki/ISTART and https://vasp.at/wiki/ICHARG
// A directory alone supplies no executable version or HDF5 dataset proof.
export function restartDependencies(tags,exists){
    const required=[],notes=[],manual=[];
    const start=tags.ISTART??'0',charge=tags.ICHARG??'2';
    if(!/^\+?0*[0-3]$/.test(start)||!/^\+?0*(?:[012]|1[012])$/.test(charge)||
        switches.some(key=>tags[key]!=null&&!yes(tags[key])&&!no(tags[key]))||
        tags.IMAGES!=null&&!/^\+?0+$/.test(tags.IMAGES)||
        tags.KPOINTS_OPT_MODE!=null&&!/^\+?0*[012]$/.test(tags.KPOINTS_OPT_MODE))return;
    const restart=Number(start),density=Number(charge);
    if(restart>0){
        if(yes(tags.LH5)){
            required.push('vaspwave.h5');
            manual.push('hdf5');
        }else required.push('WAVECAR');
    }
    if(restart===3){
        required.push('TMPCAR');
        manual.push('prediction');
    }
    if(density===1||density===11)required.push('CHGCAR');
    const meta=[tags.METAGGA,tags.XC].filter(Boolean).join(' ').toUpperCase().split(/\s+/);
    if(meta.some(requiresTau)){
        if(density===11){
            required.push('TAUCAR');
            notes.push('tauFixed');
        }else if(density===1)notes.push('tauSeed');
    }
    if(density>=10)manual.push('fixed');
    if(meta.some(v=>/\bL?MBJ\b/.test(v)))manual.push('potential');
    if(yes(tags.LSORBIT)||yes(tags.LNONCOLLINEAR))manual.push('spinor');
    if(yes(tags.LPARD))manual.push('partial');
    const elph=exists('KPOINTS_ELPH'),opt=exists('KPOINTS_OPT');
    if(yes(tags.LKPOINTS_OPT)||tags.KPOINTS_OPT_MODE!=null&&!elph&&!no(tags.LKPOINTS_OPT))required.push('KPOINTS_OPT');
    if(elph||tags.KPOINTS_OPT_MODE!=null||yes(tags.LKPOINTS_OPT)||opt&&!no(tags.LKPOINTS_OPT))manual.push('grid');
    if(!/^[0123]$/.test(start)||!/^(?:[012]|1[012])$/.test(charge))manual.push('literal');
    return {required,manual,notes};
}
