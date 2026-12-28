import {spawnSync} from 'node:child_process';

export function hasLammpsRunner(env=process.env,platform=process.platform){
    return Boolean(env.RDT_LMP_EXE||(platform==='win32'&&env.RDT_LMP_WSL==='1'));
}

export function runLammps(args,options={}){
    const {cwd}=options;
    const executable=process.env.RDT_LMP_EXE;
    if(executable)return spawnSync(executable,args,options);
    if(process.platform==='win32'&&process.env.RDT_LMP_WSL==='1'){
        return spawnSync('wsl.exe',['--cd',cwd,'-e','env','OMP_NUM_THREADS=1',
            '/usr/local/bin/lmp-latest',...args],{...options,windowsHide:true});
    }
    throw new Error('LAMMPS runner is not enabled');
}
