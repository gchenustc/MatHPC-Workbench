'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {canUpgrade}=require('./update-release.js');

const launcher='MatHPC-Workbench.exe';
const owner='c49f8413-8b23-4d79-91c5-d0e0cfc70da9';
const scripts={portable:'update-windows.ps1',installed:'update-installed.ps1'};
const versionPattern=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

async function optionalInfo(p) {
    try{return await fs.lstat(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function getInstallation(exe,currentVersion) {
    if(path.basename(exe).toLowerCase()!==launcher.toLowerCase()||!versionPattern.test(currentVersion))return null;
    const actual=await fs.realpath(exe);
    const root=path.dirname(actual);
    if(path.basename(actual).toLowerCase()!==launcher.toLowerCase())return null;
    const links=[exe,path.join(root,'resources'),path.join(root,'resources','app'),path.join(root,'resources','app','runtime')];
    for(const p of links)if((await fs.lstat(p)).isSymbolicLink())return null;
    const runtime=path.join(root,'resources','app','runtime');
    const versionFile=path.join(runtime,'VERSION');
    const entry=await fs.lstat(versionFile);
    if(!entry.isFile()||entry.isSymbolicLink()||entry.size>64||(await fs.readFile(versionFile,'utf8')).trim()!==currentVersion)return null;
    const marker=path.join(root,'.mathpc-install.ini');
    const stamp=await optionalInfo(marker);
    const jre=await optionalInfo(path.join(runtime,'jre'));
    if(!stamp&&!jre)return {mode:'portable',root};
    if(!stamp?.isFile()||stamp.isSymbolicLink()||stamp.size>4096||!jre?.isDirectory()||jre.isSymbolicLink())return null;
    const raw=await fs.readFile(marker);
    const text=(raw[0]===0xff&&raw[1]===0xfe?raw.toString('utf16le'):raw.toString('utf8')).replace(/^\uFEFF/,'');
    const setup=/^\[Setup\][ \t]*\r?\n((?:(?!^\[)[\s\S])*)/im.exec(text);
    if(!setup)return null;
    const setting=name=>new RegExp('^'+name+'=([^\\r\\n]+)','im').exec(setup[1])?.[1]?.trim();
    if(setting('Owner')?.toLowerCase()!==owner||setting('State')!=='Installed'||setting('Version')!==currentVersion)return null;
    return {mode:'installed',root};
}
function createWindowsUpdate({app,isSafe,backendPid,language,scriptsDir=__dirname,launch=spawn,platform=process.platform,
    executable=process.execPath,systemRoot=process.env.SystemRoot}) {
    const installation=async()=>platform==='win32'&&app.isPackaged&&systemRoot&&path.isAbsolute(systemRoot)
        ?getInstallation(executable,app.getVersion()).catch(()=>null):null;
    async function prepare({installation:edition,target,hash,version,signal}) {
        const current=await installation();
        if(!current||current.mode!==edition.mode||current.root!==edition.root||!versionPattern.test(version)||
            !canUpgrade(app.getVersion(),version)||
            !/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid update plan');
        const helper=scripts[current.mode],workspace=path.dirname(target);
        const extension=current.mode==='installed'?'-Setup.exe':'.zip';
        if(path.basename(target)!=='MatHPC-Workbench-'+version+'-Windows-x64'+extension||
            path.dirname(workspace)!==await fs.realpath(app.getPath('temp'))||
            !path.basename(workspace).startsWith('MatHPC-Workbench-'))throw Error('Invalid staged package');
        const binary=path.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
        const script=path.join(workspace,helper),plan=path.join(workspace,'plan.json');
        await fs.copyFile(path.join(scriptsDir,helper),script,fs.constants.COPYFILE_EXCL);
        const child=backendPid();
        if(!Number.isInteger(child)||child<0)throw Error('Unexpected backend');
        await fs.writeFile(plan,JSON.stringify({...current,asset:target,sha256:hash,version,currentVersion:app.getVersion(),
            pid:process.pid,backendPid:child,language:language()==='en'?'en':'zh-CN'}),{flag:'wx',mode:0o600});
        const args=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-PlanPath',plan];
        const opts={cwd:workspace,windowsHide:true,stdio:'ignore',shell:false};
        await new Promise((resolve,reject)=>{
            const p=launch(binary,[...args,'-Prepare'],{...opts,signal,timeout:240000});
            p.once('error',reject);
            p.once('close',code=>code===0?resolve():reject(Error('Update preparation failed')));
        });
        return async()=>{
            if(!await isSafe(true))return false;
            try {
                await new Promise((resolve,reject)=>{
                    const p=launch(binary,args,{...opts,detached:true});
                    p.once('error',reject);
                    p.once('spawn',()=>{p.unref();resolve();});
                });
            }catch(error){await isSafe('unlock');throw error;}
            // Let Electron finish replying to the renderer before orderly shutdown.
            setTimeout(()=>app.quit(),150);
            return true;
        };
    }
    return {installation,isSafe,prepare};
}
module.exports={getInstallation,createWindowsUpdate};
