'use strict';
// Only metadata from the project's public stable feed is trusted. The renderer
// cannot choose a URL, a file name, a destination, or an executable to launch.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {limitedRelease,isRateLimited,retryDeadline,noHeaderBackoff}=require('./update-release-fallback.js');

const project='gchenustc/MatHPC-Workbench';
const latest='https://api.github.com/repos/'+project+'/releases/latest';
const releases='https://github.com/'+project+'/releases/';
const headers={'User-Agent':'MatHPC-Workbench','Accept-Encoding':'identity'};
const maxInstaller=1024*1024*1024;
const cdnHosts=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
const okDigest=/^sha256:[a-f0-9]{64}$/i;
class UpdateFailure extends Error {
    constructor(stage,reason,retryAt){super(stage);this.stage=stage;this.reason=reason;this.retryAt=retryAt;}
}
const failure=(stage,reason,retryAt)=>new UpdateFailure(stage,reason,retryAt);

function version(tag) {
    if(typeof tag!=='string'||tag.length>80)return null;
    const match=/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(tag);
    if(!match)return null;
    const parts=match.slice(1,4).map(Number);
    return parts.every(n=>Number.isSafeInteger(n)&&n<=999999999)?parts:null;
}
// Automatic updates stay on the current numbering line after the 0.x reset.
// Only a manually launched Setup can move an existing 2.11.0 install to 0.1.0.
function canUpgrade(current,target) {
    const local=version(current),remote=version(target);
    if(!local||!remote||current!==local.join('.'))return false;
    if(local[0]===0&&remote[0]!==0)return false;
    const newer=remote.findIndex((n,i)=>n!==local[i]);
    return newer>=0&&remote[newer]>local[newer];
}
function packageAsset(release,portable=false) {
    const {tag_name:tag,assets}=release;
    if(!Array.isArray(assets))return null;
    const name='MatHPC-Workbench-'+tag.replace(/^v/,'')+'-Windows-x64'+(portable?'.zip':'-Setup.exe');
    const base=releases+'download/'+encodeURIComponent(tag)+'/';
    function asset(filename,limit) {
        const found=assets.filter(a=>a?.name===filename);
        if(found.length!==1)return null;
        const item=found[0],url=base+encodeURIComponent(filename);
        if(item.state!=='uploaded'||!Number.isSafeInteger(item.size)||item.size<1||item.size>limit||
            ![url,releases+'download/'+tag+'/'+filename].includes(item.browser_download_url))return null;
        return {name:filename,size:item.size,url,digest:item.digest};
    }
    const file=asset(name,maxInstaller);
    if(!file||file.size<256)return null;
    if(file.digest!=null)return typeof file.digest==='string'&&okDigest.test(file.digest)?
        {...file,hash:file.digest.slice(7).toLowerCase()}:null;
    const checksum=asset(name+'.sha256',512);
    return checksum?{...file,checksum}:null;
}
// Display only. Keep Markdown and URLs literal; none of this text is used
// to select an asset, form a link or instruct the installer.
function releaseNotes(body) {
    if(typeof body!=='string')return '';
    const text=body.replace(/\r\n?|[\u2028\u2029]/g,'\n')
        .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\p{Bidi_Control}\ufeff]/gu,'')
        .replace(/\p{Cs}/gu,'\ufffd').trim();
    // Bound the IPC payload without splitting a UTF-16 surrogate pair.
    const limit=8192;
    return text.length<=limit?text:text.slice(0,limit-1).replace(/[\ud800-\udbff]$/,'').trimEnd()+'…';
}
function parseRelease(data,current) {
    const local=version(current),remote=version(data?.tag_name);
    if(!local||!remote||data.draft!==false||data.prerelease!==false||
        ![data.tag_name,encodeURIComponent(data.tag_name)].some(tag=>data.html_url===releases+'tag/'+tag))
        return {status:'invalid'};
    if(!canUpgrade(current,data.tag_name))return {status:'current'};
    return {status:'available',tag:data.tag_name,file:packageAsset(data),zip:packageAsset(data,true),notes:releaseNotes(data.body)};
}
async function bounded(response,limit) {
    const chunks=[];
    let size=0;
    for await(const chunk of response.body) {
        size+=chunk.length;
        if(size>limit)throw Error('oversized response');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}
async function check(current,request) {
    const response=await request(latest,{headers:{...headers,Accept:'application/vnd.github+json'},
        credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
    if(response.status!==200){
        await response.body?.cancel();
        if(isRateLimited(response.status,response.headers)){
            return limitedRelease(current,request,response.headers,parseRelease);
        }
        if(response.status===403)return {status:'forbidden',retryAt:Date.now()+noHeaderBackoff};
        return {status:response.status===404?'missing':'offline'};
    }
    const data=JSON.parse((await bounded(response,1024*1024)).toString('utf8'));
    return parseRelease(data,current);
}

async function getAsset(item,request,signal) {
    let url=item.url;
    for(let hops=0;hops<=2;hops++){
        let response;
        try {response=await request(url,{headers,redirect:'manual',credentials:'omit',signal});}
        catch {throw failure('download','offline');}
        if(response.status===429||response.status===403){
            await response.body?.cancel().catch(()=>{});
            const now=Date.now(),limited=isRateLimited(response.status,response.headers);
            throw limited?failure('download','limited',retryDeadline(response.headers,now)):
                failure('download','forbidden',now+noHeaderBackoff);
        }
        if(response.status===200){
            const size=response.headers.get('content-length');
            if(size===null||size===String(item.size))return response;
            await response.body?.cancel().catch(()=>{});
            throw failure('verify','checksum');
        }
        await response.body?.cancel();
        if(![301,302,303,307,308].includes(response.status))break;
        const next=new URL(response.headers.get('location'));
        if(next.protocol!=='https:'||!cdnHosts.has(next.hostname)||next.username||next.password||
            next.port||!next.pathname.startsWith('/github-production-release-asset/'))break;
        url=next.href;
    }
    throw failure('download','invalid-response');
}
function executable(header) {
    if(header.length<64||header.toString('hex',0,2)!=='4d5a')return false;
    const offset=header.readUInt32LE(60);
    // NSIS may use a 32-bit bootstrapper for a Windows x64 package.
    return offset>=64&&offset+6<=header.length&&header.readUInt32LE(offset)===0x4550&&
        [0x14c,0x8664].includes(header.readUInt16LE(offset+4));
}
// The user chooses via a main-process dialog; renderer-supplied paths,
// digests, versions and file types are never update evidence.
async function openSelected(source,file){
    if(typeof source!=='string'||!path.isAbsolute(source)||source.startsWith('\\\\')||source.startsWith('//')||path.basename(source)!==file.name)
        throw failure('verify','wrong-package');
    const before=await fs.lstat(source);
    if(!before.isFile()||before.isSymbolicLink()||before.size!==file.size)
        throw failure('verify','wrong-package');
    const fd=await fs.open(source,'r');
    try {
        const stat=await fd.stat();
        if(stat.dev!==before.dev||stat.ino!==before.ino||stat.size!==before.size||stat.mtimeMs!==before.mtimeMs)
            throw failure('verify','wrong-package');
        return fd;
    }catch(error){await fd.close().catch(()=>{});throw error;}
}
async function savePackage(file,folder,readAsset,controller,progress,localPath) {
    const {signal}=controller;
    let directory,partial,handle,local,idle,received=0;
    const reset=()=>{clearTimeout(idle);idle=setTimeout(()=>controller.abort(),20000);};
    const totalTimer=setTimeout(()=>controller.abort(),15*60*1000);
    reset();
    try{
        let hash=file.hash;
        if(!hash) {
            const checkFile=await bounded(await readAsset(file.checksum,signal),512);
            const match=/^([0-9a-f]{64})[ \t]+\*?([^\r\n]+)\r?\n?$/i.exec(checkFile.toString('utf8'));
            if(checkFile.length!==file.checksum.size||!match||match[2]!==file.name)throw failure('verify','checksum');
            hash=match[1].toLowerCase();
        }
        signal.throwIfAborted();
        directory=await fs.mkdtemp(path.join(folder,'MatHPC-Workbench-'));
        const destination=path.join(directory,file.name);
        handle=await fs.open(destination+'.partial','wx',0o600);
        partial=destination+'.partial';
        if(localPath!==undefined){
            try {local=await openSelected(localPath,file);}
            catch(error){throw error instanceof UpdateFailure?error:failure('verify','wrong-package');}
        }
        const source=local?local.createReadStream({autoClose:false,signal}):(await readAsset(file,signal)).body;
        if(!source)throw failure('download','invalid-response');
        const digest=createHash('sha256'),header=Buffer.alloc(4096);
        let last=0;
        try {
            for await(const bytes of source){
                signal.throwIfAborted();
                reset();
                if(received+bytes.length>file.size)throw failure('verify','checksum');
                if(received<header.length)header.set(bytes.subarray(0,header.length-received),received);
                try{await handle.writeFile(bytes);}catch{throw failure('prepare','write');}
                digest.update(bytes);
                received+=bytes.length;
                if(Date.now()-last>120||received===file.size){
                    progress({status:local?'copying':'downloading',received,total:file.size});
                    last=Date.now();
                }
            }
        }catch(error){
            if(error instanceof UpdateFailure)throw error;
            throw failure(local?'verify':'download',local?'wrong-package':'interrupted');
        }
        progress({status:'verifying',received,total:file.size});
        await handle.sync();
        await handle.close();
        handle=null;
        signal.throwIfAborted();
        const expectedType=file.name.endsWith('.zip')?header.readUInt32LE(0)===0x04034b50:executable(header.subarray(0,received));
        if(received!==file.size||!expectedType||hash!==digest.digest('hex'))
            throw failure('verify','checksum');
        // Publish only the verified bytes. Unlike rename, link refuses collisions.
        await fs.link(partial,destination);
        return {target:destination,hash};
    }finally{
        clearTimeout(totalTimer);clearTimeout(idle);
        if(local)await local.close().catch(()=>{});
        if(handle)await handle.close().catch(()=>{});
        if(partial)await fs.unlink(partial).catch(()=>{});
        if(directory)await fs.rmdir(directory).catch(()=>{}); // Never recurse or remove other files.
    }
}

function registerReleaseUpdates({ipcMain,app,shell,isAppFrame,updater,pickPackage,request=globalThis.fetch}){
    let pending,release,active,saved,cooldown,assetCooldown;
    const assetBackoff=()=>{
        if(assetCooldown&&Date.now()>=assetCooldown.retryAt)assetCooldown=null;
        return assetCooldown;
    };
    async function readAsset(item,signal){
        const blocked=assetBackoff();
        if(blocked)throw blocked;
        try{return await getAsset(item,request,signal);}
        catch(error){
            if(error instanceof UpdateFailure&&error.retryAt)assetCooldown=error;
            throw error;
        }
    }
    const failed=({stage,reason,retryAt})=>({status:'failed',stage,reason,retryAt});
    ipcMain.handle('rdt-release-check',async ev=>{
        if(!isAppFrame(ev)||active)return {status:'busy'};
        if(cooldown&&Date.now()<cooldown.retryAt)return cooldown;
        if(!pending){
            cooldown=null;
            release=null;
            pending=check(app.getVersion(),request).then(async result=>{
                let response=result;
                if(result.status==='available'){
                    release=result;
                    if(updater){
                        const edition=(result.file||result.zip)?await updater.installation():null;
                        const file=!result.tag.includes('+') && (edition?.mode==='portable'?result.zip:edition?.mode==='installed'?result.file:null);
                        response={status:result.status,tag:result.tag,total:file?.size||0,mode:edition?.mode,
                            source:result.source,retryAt:result.retryAt};
                    }else response={status:result.status,tag:result.tag,total:result.file?.size||0,
                        zipTotal:result.zip?.size||0,saved:!!saved&&[result.file?.name,result.zip?.name].includes(saved.file),
                        portable:!!result.zip&&saved?.file===result.zip.name};
                    if(result.source)response.source=result.source;
                    response.notes=result.notes??'';
                    const tagOnly=result.source==='github-latest';
                    response.packageStatus=tagOnly?'unknown':(response.total||response.zipTotal)?'ready':'unavailable';
                    response.notesStatus=tagOnly?'unknown':response.notes?'available':'empty';
                }
                if(result.retryAt){response={...response,retryAt:result.retryAt};cooldown=response;}
                return response;
            }).catch(()=>({status:'offline'})).finally(()=>{pending=null;});
        }
        return pending;
    });
    ipcMain.handle('rdt-release-open',async (ev,tag)=>{
        if(!isAppFrame(ev))return false;
        const url=tag===undefined?releases.slice(0,-1):release&&tag===release.tag?
            releases+'tag/'+encodeURIComponent(tag):null;
        if(!url)return false;
        try{await shell.openExternal(url);return true;}catch{return false;}
    });
    async function applyUpdate(ev,tag,manual){
        if(!isAppFrame(ev)||!updater||active||pending||!release||tag!==release.tag||tag.includes('+'))return {status:'failed'};
        const job={controller:new AbortController(),cancelled:false,applying:false};
        active=job;
        let target,phase='prepare';
        const progress=event=>{
            if(isAppFrame(ev))ev.sender.send('rdt-release-progress',event);
            else job.controller.abort();
        };
        try{
            const edition=await updater.installation();
            const file=edition?.mode==='portable'?release.zip:edition?.mode==='installed'?release.file:null;
            if(!file)return {status:'unavailable'};
            const blocked=assetBackoff();
            // A user-selected package with an already trusted digest needs no
            // request; one needing a checksum still observes the network backoff.
            if(blocked&&(!manual||!file.hash))return failed(blocked);
            if(!await updater.isSafe(false))return {status:'blocked'};
            let selected;
            if(manual){
                if(!pickPackage)return {status:'unavailable'};
                phase='select';
                const answer=await pickPackage(ev,{name:file.name,mode:edition.mode});
                if(!isAppFrame(ev)||!answer||answer.canceled||job.cancelled)return {status:'cancelled'};
                selected=answer.filePaths?.length===1?answer.filePaths[0]:null;
            }
            job.controller.signal.throwIfAborted();
            const folder=await fs.realpath(app.getPath('temp'));
            phase='prepare';
            const payload=await savePackage(file,folder,readAsset,job.controller,progress,selected);
            target=payload.target;
            job.controller.signal.throwIfAborted();
            progress({status:'staging',received:file.size,total:file.size});
            const apply=await updater.prepare({...payload,installation:edition,version:version(tag).join('.'),signal:job.controller.signal});
            job.controller.signal.throwIfAborted();
            if(!isAppFrame(ev))return {status:'cancelled'};
            job.committing=true;
            phase='shutdown';
            progress({status:'shutting-down',received:file.size,total:file.size});
            const accepted=await apply();
            if(!accepted)return {status:'blocked'};
            job.applying=true;
            progress({status:'applying',received:file.size,total:file.size});
            return {status:'applying'};
        }catch(error){
            if(job.cancelled)return {status:'cancelled'};
            if(error instanceof UpdateFailure)return failed(error);
            return {status:'failed',stage:phase};
        }
        finally{
            // The verified helper owns files after handoff. Otherwise leave the private stage for diagnostics.
            if(!job.applying&&target)await fs.unlink(target).catch(()=>{});
            if(!job.applying)active=null;
        }
    }
    ipcMain.handle('rdt-release-apply',(ev,tag)=>applyUpdate(ev,tag,false));
    ipcMain.handle('rdt-release-apply-local',(ev,tag)=>applyUpdate(ev,tag,true));
    ipcMain.handle('rdt-release-download',async (ev,tag,kind='setup')=>{
        const file=kind==='zip'?release?.zip:kind==='setup'?release?.file:null;
        if(!isAppFrame(ev)||updater||active||!file||tag!==release.tag)return {status:'failed'};
        const blocked=assetBackoff();
        if(blocked)return failed(blocked);
        const job={controller:new AbortController(),cancelled:false};
        active=job;
        try{
            const {target}=await savePackage(file,app.getPath('downloads'),readAsset,job.controller,progress=>{
                if(isAppFrame(ev))ev.sender.send('rdt-release-progress',progress);
                else job.controller.abort();
            });
            saved={file:file.name,target};
            return {status:'saved'};
        }catch(error){
            if(job.cancelled)return {status:'cancelled'};
            return error instanceof UpdateFailure?failed(error):{status:'failed'};
        }
        finally{active=null;}
    });
    ipcMain.handle('rdt-release-cancel',ev=>{
        if(!isAppFrame(ev)||!active||active.committing||active.applying)return false;
        active.cancelled=true;
        active.controller.abort();
        return true;
    });
    ipcMain.handle('rdt-release-reveal',async ev=>{
        if(!isAppFrame(ev)||!saved)return false;
        try{await fs.access(saved.target);shell.showItemInFolder(saved.target);return true;}catch{return false;}
    });
}
module.exports={registerReleaseUpdates,parseRelease,canUpgrade};
