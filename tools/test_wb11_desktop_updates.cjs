'use strict';
// Synthetic headers and mocked Electron/GitHub, no executable runs and no network.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const {registerReleaseUpdates}=require('../electron/update-release.js');
const {readProgramIdentity}=require('../electron/runtime-evidence.js');
const project='https://github.com/gchenustc/MatHPC-Workbench/releases/',tag='v2.8.0';
const api='https://api.github.com/repos/gchenustc/MatHPC-Workbench/releases/latest';
const name='MatHPC-Workbench-2.8.0-Windows-x64-Setup.exe',url=project+'download/'+tag+'/'+name;
const bytes=Buffer.alloc(512);bytes.write('MZ');bytes.writeUInt32LE(64,60);bytes.write('PE',64);bytes.writeUInt16LE(0x14c,68);
const digest=createHash('sha256').update(bytes).digest('hex');
const metadata={tag_name:tag,draft:false,prerelease:false,html_url:project+'tag/'+tag,assets:[{
    name,state:'uploaded',size:bytes.length,browser_download_url:url,digest:'sha256:'+digest
}]};
async function fixture(t,{current='2.7.0',discovery,download,source='good',safe=true,mode='installed'}={}){
    const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'mathpc-wb11-updater-'));
    const sourceDir=path.join(scratch,'中文');await fs.mkdir(sourceDir);
    const stage=path.join(scratch,'stages');await fs.mkdir(stage);
    const selected=path.join(sourceDir,source==='name'?'Other.exe':name);
    const supplied=Buffer.from(bytes);if(source==='hash')supplied[100]=1;
    await fs.writeFile(selected,source==='size'?supplied.subarray(0,99):supplied);
    const handlers={},calls=[],progress=[],picks=[],prepared=[],applied=[];
    const sender={send:(event,data)=>{assert.equal(event,'rdt-release-progress');progress.push(data.status);}},event={sender};
    t.after(async()=>{
        assert.deepEqual(await fs.readFile(selected),source==='size'?supplied.subarray(0,99):supplied);
        for(const folder of await fs.readdir(stage)){
            assert.match(folder,/^MatHPC-Workbench-/);const p=path.join(stage,folder);
            for(const file of await fs.readdir(p)){assert.equal(file,name);await fs.unlink(path.join(p,file));}
            await fs.rmdir(p);
        }
        await fs.unlink(selected);await fs.rmdir(sourceDir);await fs.rmdir(stage);await fs.rmdir(scratch);
    });
    registerReleaseUpdates({ipcMain:{handle:(k,v)=>{handlers[k]=v;}},app:{getVersion:()=>current,getPath:k=>{assert.equal(k,'temp');return stage;}},
        shell:{},isAppFrame:e=>e===event,updater:{installation:async()=>({mode}),isSafe:async()=>safe,
            prepare:async plan=>{prepared.push(plan);assert.equal(plan.hash,digest);assert.notEqual(plan.target,selected);
                assert.deepEqual(await fs.readFile(plan.target),bytes);return async()=>{applied.push(plan);return true;};}},
        pickPackage:async(e,pick)=>{assert.equal(e,event);picks.push(pick);return source==='cancel'?{canceled:true}:{filePaths:[selected]};},
        request:async(target,options)=>{
            calls.push(target);assert.equal(options.credentials,'omit');
            if(target===api)return discovery?discovery():Response.json(metadata);
            if(target===project+'latest')return Response.redirect(project+'tag/'+tag);
            assert.equal(target,url);return download?download():new Response(bytes);
        }});
    return {handlers,calls,progress,picks,prepared,applied,stage,run:(kind,...args)=>handlers['rdt-release-'+kind](event,...args)};
}
test('manually selected matching official bytes use a separate verified staging file',async t=>{
    const f=await fixture(t);assert.equal((await f.run('check')).status,'available');
    assert.deepEqual(await f.run('apply-local',tag),{status:'applying'});
    assert.deepEqual(f.calls,[api]);assert.deepEqual(f.picks,[{name,mode:'installed'}]);
    assert.equal(f.prepared.length,1);assert.equal(f.applied.length,1);
    assert.deepEqual(f.progress,['copying','verifying','staging','shutting-down','applying']);
});
test('wrong name, version, platform, size, digest, or unavailable trusted metadata cannot stage local bytes for installation',async t=>{
    for(const source of ['name','size','hash','cancel']){
        const f=await fixture(t,{source});await f.run('check');const result=await f.run('apply-local',tag);
        assert.equal(result.status,source==='cancel'?'cancelled':'failed');
        if(source!=='cancel')assert.equal(result.stage,'verify');assert.deepEqual(await fs.readdir(f.stage),[]);
        assert.equal(f.prepared.length,0);assert.deepEqual(f.calls,[api]);
    }
    for(const options of [{discovery:()=>new Response(null,{status:429})},{current:'2.8.0'},{mode:'portable'},{safe:false}]){
        const f=await fixture(t,options);await f.run('check');assert.notEqual((await f.run('apply-local',tag)).status,'applying');
        assert.equal(f.picks.length,0);assert.equal(f.prepared.length,0);
    }
    const f=await fixture(t);await f.run('check');assert.deepEqual(await f.run('apply-local','v9.0.0'),{status:'failed'});
    await f.handlers['rdt-release-apply-local']({},tag);assert.equal(f.picks.length,0);
});
test('download limit, offline and digest failure are distinct and leak no raw details',async t=>{
    for(const [download,stage,reason] of [
        [()=>new Response(null,{status:429,headers:{'Retry-After':'45'}}),'download','limited'],
        [()=>{throw Error('Private path must never reach UI');},'download','offline'],
        [()=>new Response(Buffer.alloc(bytes.length)),'verify','checksum']]){
        const f=await fixture(t,{download});await f.run('check');const result=await f.run('apply',tag);
        assert.equal(result.status,'failed');assert.equal(result.stage,stage);assert.equal(result.reason,reason);
        assert.doesNotMatch(JSON.stringify(result),/Private path/);
        if(reason==='limited')assert.ok(result.retryAt>Date.now());
        assert.equal(f.prepared.length,0);assert.deepEqual(await fs.readdir(f.stage),[]);
    }
});
test('runtime identity accepts exactly one real marker; ambiguity is not resolved even when hashes are equal',async t=>{
    const p=await fs.mkdtemp(path.join(os.tmpdir(),'mathpc-wb11-identity-'));
    const appDir=path.join(p,'resources','app'),runtime=path.join(appDir,'runtime'),local=path.join(p,'LOCAL-SOURCE-COMMIT.txt');
    const release=path.join(p,'RELEASE-COMMIT.txt');await fs.mkdir(runtime,{recursive:true});
    t.after(async()=>{for(const file of [local,release])await fs.unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
        for(const dir of [runtime,appDir,path.dirname(appDir),p])await fs.rmdir(dir);});
    const args={app:{isPackaged:true,getVersion:()=> '2.8.0'},appDir,root:runtime,exe:path.join(p,'MatHPC-Workbench.exe'),
        installation:async()=>({mode:'portable',root:p})};
    assert.equal((await readProgramIdentity(args)).marker,'missing');
    await fs.writeFile(local,'a'.repeat(40));const id=await readProgramIdentity(args);
    assert.equal(id.mode,'portable');assert.equal(id.marker,'local');assert.equal(id.commit,'a'.repeat(40));
    await fs.writeFile(release,'a'.repeat(40));const ambiguous=await readProgramIdentity(args);
    assert.equal(ambiguous.marker,'ambiguous');assert.equal(ambiguous.commit,undefined);
    await fs.unlink(local);await fs.writeFile(release,'not a digest');assert.equal((await readProgramIdentity(args)).marker,'invalid');
});

test('in both locales identity display and clipboard are isolated; fallback also excludes private strings',async()=>{
    const js=await fs.readFile(path.join(__dirname,'../web/interface/runtime-evidence.js'),'utf8');
    for(const [language,clipboard] of [['en',true],['zh-CN',false]]){
        const values=Object.fromEntries(['Rows','Copy','Text','Status'].map(key=>[key,{
            replaceChildren(...lines){this.lines=lines;},select(){this.selected=true;}
        }]));
        const panel={isConnected:true,querySelector:id=>values[id.replace('#programIdentity','')]};
        const privatePath=path.win32.join('C:'+String.fromCharCode(92),'Users','private-account','MatHPC-Workbench.exe');
        let copied,reads=0;
        const document={getElementById:id=>id==='programIdentity'?panel:null,createElement:()=>({})};
        const window={rdtLocale:{language},rdtNative:{programIdentity:async()=>{reads++;return {
            executable:privatePath,mode:'installed',version:'2.8.0',marker:'release',commit:'b'.repeat(40),
            user:'private-account',project:'private-project',password:'private-password'
        };}}};
        require('node:vm').runInNewContext(js,{document,window,navigator:{clipboard:{writeText:async text=>{
            if(clipboard)copied=text;else throw Error('unavailable');
        }}}});
        assert.match(window.rdtRuntimeEvidence.identityMarkup(),language==='en'?/Program identity/:/程序身份/);
        await window.rdtRuntimeEvidence.bindIdentity();await window.rdtRuntimeEvidence.bindIdentity();
        assert.equal(reads,1);assert.ok(values.Rows.lines.some(line=>line.textContent.includes(privatePath)));
        await values.Copy.onclick({isTrusted:false});assert.equal(copied,undefined);
        await values.Copy.onclick({isTrusted:true});
        const summary=clipboard?copied:values.Text.value;
        assert.match(summary,/2[.]8[.]0/);assert.match(summary,/b{40}/);
        assert.doesNotMatch(summary,/Users|private-|MatHPC-Workbench[.]exe/);
        if(!clipboard)assert.equal(values.Text.selected,true);
    }
});
