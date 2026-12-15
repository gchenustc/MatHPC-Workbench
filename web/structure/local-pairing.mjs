// Local pairing narrows the *candidate files* for existing readers. It is not
// a parser, a frame alignment or a claim that two files describe the same run.
const labels={skip:'不配对',model:'结构模型',trajectory:'轨迹文件',input:'CP2K 输入结构',
    lammps:'LAMMPS 日志',vasp:'VASP 日志',cp2k:'CP2K 日志',support:'配套文件'};
export const pairMode=role=>role==='model'||role==='trajectory' ? 'structure' : role==='support' ? null : role;
export function fileRoles({name,kind},format) {
    // log.lammps also matches the generic *.lammps data suffix.
    if (/\.(?:gz|bz2|zip|xz|zst|7z)$/i.test(name)) return ['skip'];
    if (kind==='lammps'||kind==='vasp') return [kind];
    if (kind==='input') return [/\.inc$/i.test(name)?'skip':'input'];
    if (['xyz','pdb'].includes(format)) return ['skip','model','trajectory'];
    if (['xdatcar','lammps-dump'].includes(format)) return ['trajectory'];
    // "data.out" is neither guaranteed to contain LAMMPS data nor a log.
    if (format==='lammps-data' && /\.(?:out|txt|log|csv|dat|lammps|lmp)$/i.test(name))
        return ['skip','model','cp2k','lammps','vasp'];
    if (['poscar','cif','lammps-data'].includes(format)) return ['model'];
    if (kind==='detect') return ['skip','cp2k','lammps','vasp'];
    return ['skip'];
}
export function pairingIssue(roles) {
    const primary=roles.filter(role=>role!=='support').map(role=>
        ['vasp','lammps','cp2k'].includes(role)?'log':role==='input'?'model':role);
    if(new Set(primary).size!==primary.length)return '同一角色有多个文件，请只保留一个。';
    if(roles.length<2||!primary.length)return '至少选两个文件，含一个结构、轨迹或日志。';
    return '';
}

export function pairingReview({files,unavailable,paired,format,change,node,button,raw}) {
    const panel=node('section',null,'local-pair');
    const bar=node('div',null,'row between');
    const action=button(paired?'恢复全部所选文件':'确认配对',()=>change(paired?null:selected()),'small');
    action.dataset.pair=paired?'restore':'confirm';
    bar.append(node('strong',paired?'当前配对':'核对文件角色'),action);
    const records=node('div',null,'local-pair-records');
    const status=node('span','','muted');status.setAttribute('role','status');
    const note=node('p',paired?'仅在本组内查找配套文件。配对不代表帧或原子顺序一致。':
        '按文件名建议角色。确认后仅在本组内查找配套文件，不自动打开或对齐。也可在下方单独打开。','muted');
    panel.append(bar,note,records,status);
    const row=(name,value)=>{
        const line=node('label');line.append(raw('span',name),value);records.append(line);
    };
    for(const name of unavailable)row(name,node('span','缺失或无法读取','issue'));
    if(files.length+unavailable.length>100){
        action.hidden=true;
        note.textContent='配对最多支持一次选择 100 个文件，仍可在下方单独打开。';
        return panel;
    }
    const inputs=new Map();
    function selected(){
        return [...inputs].filter(([,input])=>input.value!=='skip').map(([name,input])=>[name,input.value]);
    }
    function update(){
        const issue=pairingIssue(selected().map(([,role])=>role));
        action.disabled=!!issue; status.textContent=issue;
    }
    for(const file of files){
        const {name}=file;
        if(paired){
            row(name,node('span',labels[paired.get(name)]));
            continue;
        }
        const input=node('select');
        for(const role of new Set([...fileRoles(file,format(name)),'skip','support']))
            input.append(new Option(labels[role],role));
        inputs.set(name,input);input.onchange=update;
        row(name,input);
    }
    if(!paired)update();
    return panel;
}
