// Supply guidance from a successful VASP builder result, never directory contents.
import {versionNumber} from './vasp-versions.mjs';
const bi=(zh,en)=>({zh,en});
export const waveRestartFile=(version,mapped)=>mapped&&versionNumber(version)>=versionNumber('6.5.0')?'vaspwave.h5':'WAVECAR';
// Predict file names from the generated INCAR alone. HDF5 output does not
// substitute for required legacy inputs in the fixed-density path template.
// https://vasp.at/wiki/Restart_and_output_files_cheat_sheet (6.5 and later)
export function vaspDensityPlan(tags,compatibility){
    const yes=k=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(tags[k]);
    const version=versionNumber(compatibility?.version??'0');
    const modern=version>=versionNumber('6.5.0');
    const waveRedirect=version>=versionNumber('6.4.3'); // LWAVEH5 is ignored from 6.4.3.
    const hasTau=version>=versionNumber('6.6.0');
    const mapped=yes('LH5'),charge=yes('LCHARG');
    const legacy=charge&&!mapped&&(modern||tags.LCHARGH5==null);
    const kinetic=hasTau&&(tags.LTAU!=null?yes('LTAU'):!!compatibility?.tauDependent);
    const h5Charge=modern&&(tags.LCHARGH5!=null?yes('LCHARGH5'):mapped&&charge);
    return {
        modern,legacy,h5Charge,waveRedirect,
        waveSeed:waveRestartFile(compatibility?.version??'0',mapped&&!yes('LPARD')),
        waveFile:!mapped&&yes('LWAVE')&&(waveRedirect||tags.LWAVEH5==null),
        tauInput:tags.ICHARG==='11'&&!!compatibility?.tauDependent,
        tauSeed:hasTau&&tags.ICHARG==='1'&&!!compatibility?.tauDependent,
        tauFile:kinetic&&legacy,h5Tau:kinetic&&h5Charge,
        tauOutput:hasTau&&(!!compatibility?.tauDependent||yes('LTAU')),
        h5Wave:waveRedirect&&mapped&&yes('LWAVE')
    };
}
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
    const density=vaspDensityPlan(tags,project.compatibility);
    if(density.tauInput)required.push({name:'TAUCAR',detail:bi('与 CHGCAR 来自同一次收敛的规则网格自洽。','Use the same converged regular-mesh SCF run as CHGCAR.')});
    if(project.manualPartial||project.response?.kind==='parchg'||[1,2,3].includes(Number(tags.ISTART)))
        required.push({name:density.waveSeed,
            detail:density.waveSeed==='vaspwave.h5'?
                bi('提供匹配的 /wave 波函数。请核对启动输出，/charge 不能替代 CHGCAR。','Supply matching /wave data. Verify the startup log. /charge cannot replace CHGCAR.'):
                bi('自备匹配的波函数。工作台未读取或打包。','Provide matching wavefunctions. Not read or included by Workbench.')});
    if(Number(tags.ISTART)===3)required.push({name:'TMPCAR',detail:bi(
        'ISTART = 3 还需上一次计算的轨道预测数据。文件缺失或不匹配会中止计算。',
        'ISTART = 3 also needs orbital prediction data from the same previous run. Missing or inconsistent files stop the run.')});
    if(yes('LKPOINTS_OPT')&&!tags.KSPACING_OPT)required.push({name:'KPOINTS_OPT',detail:bi('当前选项要求外部网格，未打包。','This optional mesh must be supplied separately.')});
    if(project.manualPartial){
        expected.push({name:project.manualPartial,detail:bi('LPARD 分波电荷后处理。','LPARD charge-density postprocessing.')});
    }else if(project.response?.kind==='parchg'){
        expected.push(project.response.split?{name:'PARCHG.<band>.ALLK',detail:bi('按所选能带分别写出；不是运行产物的核对。','One file per selected band; not verified run output.')}:{name:'PARCHG'});
    }else{
        if(density.legacy)expected.push({name:'CHGCAR'});
        if(density.tauFile)expected.push({name:'TAUCAR'});
        if(density.h5Charge||density.h5Wave)expected.push({name:'vaspwave.h5',detail:bi(
            [density.h5Charge&&'电荷密度',density.h5Tau&&'动能密度',density.h5Wave&&'波函数'].filter(Boolean).join('、'),
            [density.h5Charge&&'Charge density',density.h5Tau&&'kinetic-energy density',density.h5Wave&&'wavefunctions'].filter(Boolean).join(', '))});
        if(density.waveFile)expected.push({name:'WAVECAR'});
    }
    if(project.workflow?.kind==='npt')expected.push({name:'XDATCAR',
        detail:bi('仅是预期输出。需核对压力、体积与温度的实际演化。','Expected only. Verify pressure, volume and temperature evolution after running.')});
    else if(project.md)expected.push({name:'XDATCAR',detail:bi('轨迹帧间隔受 NBLOCK 影响。','NBLOCK affects the trajectory interval.')});
    if(project.md)expected.push({name:'CONTCAR',detail:bi('核对末帧结构及离子速度。','Check the final structure and ion velocities.')});
    if(project.md?.stages)required.push({name:'POSCAR · 02 / 03',detail:bi('在独立目录中从各自上段的 CONTCAR 手工准备。','Prepare each from the preceding CONTCAR in a separate directory.')});
    const native=project.k?.mode==='native'&&project.k.text===null;
    return {mode:'zip',generated,required,expected,...(native?{note:bi(
        'KPOINTS 已故意省略。若运行目录另有 KPOINTS，VASP 会优先使用它。',
        'KPOINTS is intentionally omitted. If present in the run directory, a separate KPOINTS takes precedence.')}:{} )};
}
