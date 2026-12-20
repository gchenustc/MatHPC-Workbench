// Parse a pasted, local "lmp -help" listing. Discard build paths, compiler
// flags, command lines and banners. Never execute or package the input.
import {fail} from './lammps-values.mjs';

const fields=new Map([
    ['atom_style',['Atom',1]],['pair_style',['Pair',1]],['bond_style',['Bond',1]],['angle_style',['Angle',1]],
    ['kspace_style',['KSpace',1]],['min_style',['Minimize',1]],['fix',['Fix',3]],['compute',['Compute',3]],
    ['dump',['Dump',3]],['write_dump',['Dump',2]],['region',['Region',2]]
]);
const invalid=()=>fail('buildHelp','packages','请粘贴一次完整的 lmp -help 输出，包含日期、编译包和样式清单。',
    'Paste one full lmp -help listing, including the date, installed packages and styles.');

export function parseBuildHelp(raw){
    if(typeof raw!=='string'||raw.length>524288)invalid();
    const lines=raw.replace(/\r\n?/g,'\n').split('\n').map(line=>line.trim());
    const banners=lines.map(line=>/^Large-scale Atomic\/Molecular Massively Parallel Simulator\s*-\s*(\d\d?\s+[a-z]{3}\s+\d{4})(?:\s*-\s*(Update \d+))?(?:\s.*)?$/i.exec(line)).filter(Boolean);
    if(banners.length!==1)invalid();
    const version=banners[0][1].replace(/\s+/g,'')+(banners[0][2]?' '+banners[0][2]:'');
    // The heading changed after the 22 Jul 2025 series. Match both formats
    // without accepting arbitrary text between the package list and the styles.
    const start=lines.indexOf('Installed packages:');
    const end=lines.findIndex(line=>/^(?:List of individual style options|Lists of individual styles) included in this LAMMPS executable$/.test(line));
    if(start===-1||end<=start)invalid();
    const packages=lines.slice(start+1,end).join(' ').split(/\s+/).filter(Boolean);
    if(packages.some(name=>!/^[A-Z0-9][A-Z0-9_+-]{0,63}$/.test(name)&&name!=='none')||packages.join(' ').length>4096)invalid();
    const styles=new Map();
    let group,done=false;
    for(const line of lines.slice(end+1)){
        const header=/^\*\s+(\w+)\s+styles:?$/.exec(line);
        if(header){
            if(header[1]==='Command'){done=true;break;}
            if(styles.has(header[1]))invalid();
            group=new Set();styles.set(header[1],group);continue;
        }
        if(group&&line)for(const word of line.split(/\s+/)){
            const item=word.replace(/\*$/,'');
            if(/^[a-z\d._/+:-]{1,80}$/i.test(item))group.add(item);
        }
    }
    if(!done||['Atom','Pair','Fix','Compute','Dump'].some(k=>!styles.get(k)?.size))invalid();
    const imageBits=lines.some(s=>/^sizeof\(imageint\):\s+32-bit$/.test(s))?32:
        lines.some(s=>/^sizeof\(imageint\):\s+64-bit$/.test(s))?64:null;
    return {version,packages:packages.join(' ')||'none',styles,imageBits};
}

export function verifyBuildStyles(profile,project){
    if(!profile)return;
    if(profile.imageBits===32&&project.warnings.some(w=>w.code==='imageBigBig'))
        fail('buildImages','packages','目标程序使用 32 位 imageint，这组镜像标记会回绕。请改用 BIGBIG 编译并重新核对。',
            'The target uses 32-bit imageint and these image flags would wrap. Check a BIGBIG build.');
    const missing=new Set(),used=new Set();
    for(const file of project.files){
        if(!file.name.startsWith('in.'))continue;
        for(const line of file.text.split('\n')){
            const terms=line.trim().split(/\s+/),spec=fields.get(terms[0]);
            if(!spec)continue;
            const [group,i]=spec,style=terms[i];
            if(!style||style==='none'||group==='Region'&&style==='delete')continue;
            // The interface template emits exactly two sub-styles before
            // the LJ cutoff. Check the dispatcher and both sub-styles.
            const required=terms[0]==='pair_style'&&style==='hybrid'?terms.slice(1,4):[style];
            for(const name of required){
                const item=terms[0]+' '+name;
                used.add(item);
                if(!profile.styles.get(group)?.has(name))missing.add(item);
            }
        }
    }
    if(missing.size){
        const list=[...missing].join(', ');
        fail('missingStyle','packages','目标样式表中缺少 '+list+'。请更换模块，或在目标环境加载插件后重新核对。仅安装 PLUGIN 不代表样式可用。',
            'Missing from the target listing: '+list+'. Change modules or recheck with the plugin loaded. PLUGIN alone cannot establish support.');
    }
    project.checkedStyles=[...used];
}
