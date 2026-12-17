// Supply guidance from a successful VASP builder result, never directory contents.
const bi=(zh,en)=>({zh,en});
export function vaspGeneratedInventory(project){
    if(!project||!Array.isArray(project.files))return null;
    const tags=Object.fromEntries(Array.from(project.incar.matchAll(/^(\w+)\s*=\s*(.+)$/gm),m=>[m[1],m[2].trim()]));
    const yes=k=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(tags[k]);
    const generated=project.files.map(({name})=>({name}));
    const required=[{name:'POTCAR',detail:bi('需自备许可势。POTCAR.spec 只是清单。','Supply licensed potentials. POTCAR.spec is only a list.')}];
    const pair=project.workflow?.folders;
    if(Array.isArray(pair))return {mode:'zip',generated,required,
        expected:pair.map(dir=>({name:dir+'/OUTCAR',detail:project.workflow.kind==='berry'?
            bi('运行后查看离子/电子偶极，按极化量子对齐分支。','Inspect ionic/electronic dipoles after each run and align polarization branches.'):
            bi('运行后读取同一应力分量，单位 kbar；非程序拟合结果。','Compare the same stress component in kbar after running. No fit or result is supplied.')})),
        note:bi('每个子目录是独立作业。势、输出及拟合结果都不在 ZIP 里。','Each folder is an independent input set. No potentials, outputs or fitted results are included.')};
    const expected=[{name:'OUTCAR',detail:bi('完成后由 VASP 写出；此处未运行。','Written by VASP after running; no run was verified here.')}];
    if(['1','11'].includes(tags.ICHARG))required.push({name:'CHGCAR',detail:bi('使用与源结构和参数一致的电荷密度。','Use charge density matched to the source structure and settings.')});
    if(project.response?.kind==='parchg'||[1,2,3].includes(Number(tags.ISTART)))
        required.push({name:'WAVECAR',detail:bi('自备匹配的波函数；工作台未读取或打包。','Provide matching wavefunctions. Not read or included by Workbench.')});
    if(yes('LKPOINTS_OPT')&&!tags.KSPACING_OPT)required.push({name:'KPOINTS_OPT',detail:bi('当前选项要求外部网格，未打包。','This optional mesh must be supplied separately.')});
    if(project.response?.kind==='parchg'){
        expected.push(project.response.split?{name:'PARCHG.<band>.ALLK',detail:bi('按所选能带分别写出；不是运行产物的核对。','One file per selected band; not verified run output.')}:{name:'PARCHG'});
    }else{
        // Legacy files are only predicted when the text flags do not leave
        // the output format to an HDF5 or other format override.
        if(!yes('LH5')&&!('LCHARGH5' in tags)&&yes('LCHARG'))expected.push({name:'CHGCAR'});
        if(!yes('LH5')&&!('LWAVEH5' in tags)&&yes('LWAVE'))expected.push({name:'WAVECAR'});
    }
    if(project.workflow?.kind==='npt')expected.push({name:'XDATCAR',
        detail:bi('仅是预期输出。需核对压力、体积与温度的实际演化。','Expected only. Verify pressure, volume and temperature evolution after running.')});
    const native=project.k?.mode==='native'&&project.k.text===null;
    return {mode:'zip',generated,required,expected,...(native?{note:bi(
        'KPOINTS 已故意省略。若运行目录另有 KPOINTS，VASP 会优先使用它。',
        'KPOINTS is intentionally omitted. If present in the run directory, a separate KPOINTS takes precedence.')}:{} )};
}
