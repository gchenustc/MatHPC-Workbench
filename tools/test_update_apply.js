'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {createHash}=require('node:crypto');
const {getInstallation,createWindowsUpdate}=require('../electron/update-apply');
const {registerReleaseUpdates}=require('../electron/update-release');

const owner='c49f8413-8b23-4d79-91c5-d0e0cfc70da9',current='2.3.0',version='2.4.0';
const latest='https://api.github.com/repos/gchenustc/MatHPC-Workbench/releases/latest';
const base='https://github.com/gchenustc/MatHPC-Workbench/releases/';
const hash=b=>createHash('sha256').update(b).digest('hex');
async function sandbox(t) {
    const folder=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'mathpc-update-test-')));
    t.after(()=>fs.rm(folder,{recursive:true,force:true}));
    return folder;
}
async function makeLayout(folder) {
    const root=path.join(folder,'MatHPC local');
    const runtime=path.join(root,'resources','app','runtime');
    const executable=path.join(root,'MatHPC-Workbench.exe');
    await fs.mkdir(runtime,{recursive:true});
    await fs.writeFile(path.join(runtime,'VERSION'),current);
    await fs.writeFile(executable,'synthetic-only');
    return {root,runtime,executable};
}
test('detect only the matching immutable program layout, never assume ambiguous installation is portable',async t=>{
    const folder=await sandbox(t),{root,runtime,executable}=await makeLayout(folder);
    assert.deepEqual(await getInstallation(executable,current),{mode:'portable',root});
    const marker=path.join(root,'.mathpc-install.ini');
    const text='[Setup]\r\nOwner='+owner+'\r\nState=Installed\r\nVersion='+current+'\r\n[Links]\r\nDesktop=1\r\n';
    await fs.writeFile(marker,text);
    assert.equal(await getInstallation(executable,current),null);
    await fs.mkdir(path.join(runtime,'jre'));
    assert.deepEqual(await getInstallation(executable,current),{mode:'installed',root});
    assert.equal(await getInstallation(executable,version),null);
    await fs.writeFile(marker,Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]));
    assert.equal((await getInstallation(executable,current)).mode,'installed');
    await fs.writeFile(marker,text.replace('Installed','DataOnly'));
    assert.equal(await getInstallation(executable,current),null);
});
test('the orchestrator stages only the native helper and does not quit unless gates and spawn succeed',async t=>{
    const temp=await sandbox(t),{root,executable}=await makeLayout(temp),scriptsDir=path.join(temp,'fixtures');
    await fs.mkdir(scriptsDir);await fs.writeFile(path.join(scriptsDir,'update-windows.ps1'),'# synthetic');
    const stage=await fs.mkdtemp(path.join(temp,'MatHPC-Workbench-'));
    const target=path.join(stage,'MatHPC-Workbench-'+version+'-Windows-x64.zip');
    await fs.writeFile(target,'synthetic');
    const phases=[], calls=[];let allow=false, quit=0;
    const windows=createWindowsUpdate({app:{isPackaged:true,getVersion:()=>current,getPath:key=>{assert.equal(key,'temp');return temp;},quit(){quit++;}},
        isSafe:async value=>{phases.push(value);return allow;},backendPid:()=>501,language:()=>'en',platform:'win32',executable,systemRoot:path.join(temp,'Windows'),scriptsDir,
        launch:(exe,args,opts)=>{
            calls.push({exe,args,opts});
            const cp=new EventEmitter();cp.unref=()=>{};
            queueMicrotask(()=>{cp.emit('spawn');cp.emit('close',0);});
            return cp;
        }});
    const edition=await windows.installation();
    assert.deepEqual(edition,{mode:'portable',root});
    for(const rejected of ['2.3.0','2.2.9','0.1.0','2.11.0+build','v2.11.0','2.011.1']){
        const fake=path.join(stage,'MatHPC-Workbench-'+rejected+'-Windows-x64.zip');
        await assert.rejects(windows.prepare({installation:edition,target:fake,hash:hash('synthetic'),version:rejected}),/Invalid update plan/);
        assert.deepEqual(await fs.readdir(stage),[path.basename(target)]);
        assert.equal(calls.length,0);
        assert.equal(quit,0);
    }
    const commit=await windows.prepare({installation:edition,target,hash:hash('synthetic'),version});
    assert.equal(calls.length,1);assert.equal(calls[0].args.at(-1),'-Prepare');
    assert.equal(calls[0].opts.shell,false);assert.ok(calls[0].opts.windowsHide);
    const plan=JSON.parse(await fs.readFile(path.join(stage,'plan.json'),'utf8'));
    assert.deepEqual(plan,{...edition,asset:target,sha256:hash('synthetic'),version,currentVersion:current,pid:process.pid,backendPid:501,language:'en'});
    assert.equal(await commit(),false);
    assert.equal(quit,0);assert.equal(calls.length,1);
    allow=true;assert.equal(await commit(),true);
    assert.equal(calls.length,2);assert.ok(calls[1].opts.detached);assert.equal(calls[1].args.includes('-Prepare'),false);
    await new Promise(resolve=>setTimeout(resolve,180));
    assert.equal(quit,1);
    assert.deepEqual(phases,[true,true]);
});
for(const [current,version] of [['2.3.0','2.4.0'],['0.1.9','0.1.10'],['0.1.0','0.2.0'],['0.1.0','0.1.1']])
for(const mode of ['portable','installed'])test('verified '+current+' to '+version+' selects '+mode+' asset once and blocks busy or untrusted requests',async t=>{
    const tag='v'+version;
    const temp=await sandbox(t),calls=[],progress=[],handlers={};
    const manifest={tag_name:tag,html_url:base+'tag/'+tag,prerelease:false,draft:false,assets:[]};
    const bytes=[Buffer.alloc(512),Buffer.alloc(513)];
    bytes[0].writeUInt32LE(0x04034b50);bytes[1].write('MZ');bytes[1].writeUInt32LE(64,60);bytes[1].write('PE',64);bytes[1].writeUInt16LE(0x8664,68);
    const stem='MatHPC-Workbench-'+version+'-Windows-x64';
    const urls=[stem+'.zip',stem+'-Setup.exe'].map((name,i)=>{
        const browser_download_url=base+'download/'+tag+'/'+name;
        manifest.assets.push({name,state:'uploaded',size:bytes[i].length,digest:'sha256:'+hash(bytes[i]),browser_download_url});
        return browser_download_url;
    });
    const index=mode==='portable'?0:1,event={sender:{send:(name,value)=>progress.push(value.status)}};
    let busy=true,commitCount=0;
    registerReleaseUpdates({ipcMain:{handle:(key,fn)=>handlers[key]=fn},app:{getVersion:()=>current,getPath:k=>temp},
        shell:{},isAppFrame:ev=>ev===event,
        request:async req=>{calls.push(req);return req===latest?Response.json(manifest):new Response(bytes[urls.indexOf(req)]);},
        updater:{installation:async()=>({mode,root:'synthetic'}),isSafe:async()=>!busy,
            prepare:async plan=>{
                assert.equal(plan.version,version);assert.equal(plan.hash,hash(bytes[index]));
                assert.deepEqual(await fs.readFile(plan.target),bytes[index]);
                return async()=>{commitCount++;return true;};
            }}});
    const invoke=(s,...args)=>handlers['rdt-release-'+s](event,...args);
    assert.equal((await handlers['rdt-release-apply']({},tag)).status,'failed');
    assert.equal((await invoke('check')).total,bytes[index].length);
    assert.equal((await invoke('apply','v9.0.0')).status,'failed');
    assert.equal((await invoke('apply',tag)).status,'blocked');assert.deepEqual(calls,[latest]);
    busy=false;
    assert.equal((await invoke('apply',tag)).status,'applying');
    assert.equal(await invoke('cancel'),false);
    assert.equal((await invoke('apply',tag)).status,'failed');
    assert.deepEqual(calls,[latest,urls[index]]);
    assert.deepEqual(progress,['downloading','verifying','staging','shutting-down','applying']);
    assert.equal(commitCount,1);
});