'use strict';
// A main-window-only, fixed-target check. No version lookup, arbitrary paths,
// profile reads, process control, or shortcut resolution by launching a target.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');

const version=v=>typeof v==='string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(v)?v:'';
const digest=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)?v:'';
const sha=bytes=>bytes?.length?createHash('sha256').update(bytes).digest('hex'):'';
const MAX=4*1024*1024;
function ordinaryDirectory(dir) {
    if (!path.isAbsolute(dir) || /^[/\\]{2}/.test(dir)) return false;
    const base=path.parse(dir).root;
    let current=base;
    for (const name of path.relative(base,dir).split(path.sep)) {
        current=path.join(current,name);
        const info=fs.lstatSync(current);
        if (info.isSymbolicLink() || !info.isDirectory()) return false;
    }
    return true;
}
function checkedFile(file,limit) {
    if (!ordinaryDirectory(path.dirname(file))) return null;
    const stat=fs.lstatSync(file);
    return stat.isFile() && stat.nlink===1 && stat.size>0 && stat.size<=limit ? stat : null;
}
// The only inputs here are fixed, small program assets and two optional stamps.
function read(file,limit=MAX) {
    let fd;
    try {
        const before=checkedFile(file,limit);
        if (!before) return null;
        fd=fs.openSync(file,'r');
        const unchanged=()=>{
            const now=fs.fstatSync(fd);
            return now.dev===before.dev && now.ino===before.ino && now.size===before.size &&
                now.mtimeMs===before.mtimeMs && now.ctimeMs===before.ctimeMs;
        };
        if (!unchanged()) return null;
        const result=Buffer.alloc(before.size);
        if (fs.readSync(fd,result,0,result.length,0)!==result.length || !unchanged()) return null;
        return result;
    } catch {return null;}
    finally {if (fd!==undefined) fs.closeSync(fd);}
}
function commit(dir,name) {
    const text=read(path.join(dir,name),128)?.toString('utf8').trim();
    return text && /^[0-9a-f]{40}$/i.test(text) ? text.toLowerCase() : '';
}
function shortcut(app,shell,exe,name,platform) {
    if (!app.isPackaged || platform!=='win32') return 'unknown';
    try {
        const desktop=app.getPath('desktop');
        if (!ordinaryDirectory(desktop)) return 'unknown';
        const file=path.join(desktop,name);
        try {if (!checkedFile(file,64*1024)) return 'unknown';}
        catch (e) {return e.code==='ENOENT'?'missing':'unknown';}
        // Compare local path strings only. Never follow a link to a network drive
        // or open any of its arguments, working directory, icon, or target.
        const link=shell.readShortcutLink(file);
        const local=value=>typeof value==='string' && /^[a-z]:[\\/]/i.test(value) && !/[\x00-\x1f]/.test(value);
        if (!local(link?.target) || !local(exe) || (link.args!==undefined && link.args!=='')) return 'unknown';
        const key=value=>path.win32.normalize(value).toLowerCase();
        return key(link.target)===key(exe)?'same':'different';
    } catch {return 'unknown';}
}

async function readRuntimeEvidence({app,shell,appDir,root,exe=process.execPath,platform=process.platform,health,startupMainSha256}) {
    const appFile=name=>path.join(appDir,name), runtime=name=>path.join(root,name);
    let pkg={},backend={};
    try {pkg=JSON.parse(read(appFile('package.json'),32*1024)?.toString('utf8')||'{}');} catch {}
    try {
        const body=await health();
        if (body?.app==='remotedrive-term') backend=body;
    } catch {}
    const parent=path.dirname(exe);
    const packaged=app.isPackaged && path.resolve(appDir)===path.join(parent,'resources','app') &&
        path.resolve(root)===path.join(appDir,'runtime');
    return {
        nativeVersion:version(app.getVersion()),packageVersion:version(pkg?.version),
        runtimeVersion:version(read(runtime('VERSION'),64)?.toString('utf8').trim()),
        backendVersion:version(backend.version),
        startupMainSha256:digest(startupMainSha256),
        mainSha256:sha(read(appFile('electron/main.js'))),
        indexSha256:sha(read(runtime('web/index.html'))),
        serverSha256:sha(read(runtime('build/cn/hpc/term/Server.class'))),
        bridgeSha256:sha(read(runtime('build/cn/hpc/term/Bridge.class'))),
        backendServerSha256:digest(backend.serverSha256),
        backendBridgeSha256:digest(backend.bridgeSha256),
        localCommit:packaged?commit(parent,'LOCAL-SOURCE-COMMIT.txt'):'',
        releaseCommit:packaged?commit(parent,'RELEASE-COMMIT.txt'):'',
        shortcut:shortcut(app,shell,exe,'MatHPC Workbench.lnk',platform),
        installedShortcut:shortcut(app,shell,exe,'MatHPC Workbench (Installed).lnk',platform)
    };
}

async function readProgramIdentity({app,appDir,root,installation,exe=process.execPath}) {
    const parent=path.dirname(exe);
    if(!app.isPackaged||path.resolve(appDir)!==path.join(parent,'resources','app')||
        path.resolve(root)!==path.join(appDir,'runtime'))return {mode:'unknown',marker:'unknown'};
    const executable=typeof exe==='string'&&exe.length<2048&&/^[a-z]:[\\/]/i.test(exe)&&
        !/[\x00-\x1f\x7f\p{Bidi_Control}]/u.test(exe)?exe:'';
    const receipt={version:version(app.getVersion()),mode:'unknown',executable,marker:'unknown'};
    const edition=installation?await installation().catch(()=>null):null;
    if(!['portable','installed'].includes(edition?.mode)||typeof edition.root!=='string'||path.relative(edition.root,parent)!=='')return receipt;
    receipt.mode=edition.mode;
    const markers=[['local','LOCAL-SOURCE-COMMIT.txt'],['release','RELEASE-COMMIT.txt']].filter(([,name])=>{
        try{fs.lstatSync(path.join(parent,name));return true;}
        catch(error){return error.code!=='ENOENT';}
    });
    if(markers.length>1)return {...receipt,marker:'ambiguous'};
    if(markers.length===0)return {...receipt,marker:'missing'};
    const [kind,name]=markers[0],id=commit(parent,name);
    return id?{...receipt,marker:kind,commit:id}:{...receipt,marker:'invalid'};
}

function registerProgramIdentity({ipcMain,isAppFrame,...deps}) {
    // Pin program identity at startup. Local stamps are not signatures.
    const startupIdentity=readProgramIdentity(deps).catch(()=>null);
    ipcMain.handle('rdt-program-identity',async(event,...args)=>{
        if(args.length||!isAppFrame(event))return null;
        const result=await startupIdentity;
        return isAppFrame(event)?result:null;
    });
}

function registerRuntimeEvidence({ipcMain,isAppFrame,...deps}) {
    // Snapshot only the main-process code at startup. User-triggered checks
    // compare this immutable digest with current files, even for same-version edits.
    const startupMainSha256=sha(read(path.join(deps.appDir,'electron','main.js')));
    let pending;
    ipcMain.handle('rdt-runtime-evidence',async (event,...args)=>{
        if (args.length || !isAppFrame(event)) return null;
        pending??=readRuntimeEvidence({...deps,startupMainSha256}).catch(()=>null).finally(()=>{pending=null;});
        const result=await pending;
        return isAppFrame(event)?result:null;
    });
}

module.exports={readRuntimeEvidence,readProgramIdentity,registerRuntimeEvidence,registerProgramIdentity};
