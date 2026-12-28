'use strict';
// Test-only: never a release entry point. Does not launch Electron or signal a process.
// Only a second, non-linked disposable copy under the OS temp directory can be instrumented.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const assert=require('node:assert/strict');

function cleanNode(file,directory){
    const stat=fs.lstatSync(file);
    assert.ok(!stat.isSymbolicLink()&&(directory?stat.isDirectory():stat.isFile()&&stat.nlink===1),'Link or unexpected file type in disposable copy');
    assert.equal(path.relative(path.resolve(file),fs.realpathSync.native(file)),'','Unexpected redirection in disposable copy');
}
// All three QA stages must agree with the source, not a version supplied by the package.
function sourceVersion(){
    const file=path.join(__dirname,'../VERSION');
    cleanNode(file,false);
    const version=fs.readFileSync(file,'utf8').trim();
    assert.match(version,/^\d+\.\d+\.\d+$/,'Invalid source VERSION');
    return version;
}
function verifyTree(folder){
    cleanNode(folder,true);
    for(const item of fs.readdirSync(folder,{withFileTypes:true})){
        const child=path.join(folder,item.name);
        if(item.isDirectory())verifyTree(child);else cleanNode(child,false);
    }
}
function checkPaths(scratchDir,packageDir,temp=os.tmpdir()){
    assert.ok(path.isAbsolute(scratchDir)&&path.isAbsolute(packageDir),'Absolute paths required');
    assert.equal(path.relative(temp,path.dirname(scratchDir)),'','Not an immediate child of temp');
    assert.match(path.basename(scratchDir),/^mathpc-qa-[A-Za-z0-9_-]{6,64}$/);
    assert.equal(path.relative(scratchDir,packageDir),'package','Only an isolated package copy may be used');
}
function allocate(){
    return new Promise((resolve,reject)=>{
        const server=net.createServer();
        server.on('error',reject);
        server.listen({host:'127.0.0.1',port:0,exclusive:true},()=>{
            const port=server.address().port;
            server.close(error=>error?reject(error):resolve(port));
        });
    });
}
function validPort(port){return Number.isInteger(port)&&port>1024&&port<65536&&port!==18763&&port!==18764;}
function owns(health,child,stamp){
    return !!child&&Number.isSafeInteger(child.pid)&&child.pid>0&&child.exitCode==null&&child.signalCode==null&&!child.killed&&
        health?.app==='remotedrive-term'&&health.pid===child.pid&&health.build===stamp;
}
function allowed(details,origin){
    try{
        const url=new URL(details.url);
        if(details.method==='GET'&&(url.protocol==='data:'||url.protocol==='blob:'&&url.origin===origin))return true;
        if(url.protocol!=='http:'||url.origin!==origin||url.username||url.password)return false;
        if(details.method==='GET')return !/^\/(?:rpc|media|native-drag)/.test(url.pathname);
        if(details.method!=='POST'||url.pathname!=='/rpc'||url.search||details.uploadData?.length!==1)return false;
        const bytes=details.uploadData[0].bytes;
        if(!Buffer.isBuffer(bytes)||bytes.length>1024)return false;
        const request=JSON.parse(bytes.toString('utf8'));
        return ['state','transferSnapshot'].includes(request.action)&&request.json==='{}';
    }catch{return false;}
}
// Inlined only in the disposable QA entry. Chromium paths are set before app readiness.
function isolate(qa){
    if(!validPort(qa.port)||process.env.MATHPC_QA_RUN!==qa.run||
        path.relative(qa.packageDir,path.dirname(process.execPath))!==''||
        path.relative(app.commandLine.getSwitchValue('user-data-dir')||'.',qa.paths.userData)!=='')throw Error('Refusing a non-isolated launch');
    for(const dir of [qa.packageDir,qa.scratchDir,qa.state,...Object.values(qa.paths),path.join(qa.packageDir,'resources','app','runtime','data')]){
        if(fs.lstatSync(dir).isSymbolicLink()||path.relative(dir,fs.realpathSync.native(dir))!=='')throw Error('QA directory redirection');
    }
    for(const [key,value] of Object.entries(qa.paths)){
        app.setPath(key,value);
        if(path.relative(app.getPath(key),value)!=='')throw Error('Path isolation failed: '+key);
    }
    // Refuse unplanned new top-level origins even on an HTTP redirect.
    const origin='http://127.0.0.1:'+qa.port;
    app.on('web-contents-created',(_event,contents)=>{
        contents.setWindowOpenHandler(()=>({action:'deny'}));
        for(const event of ['will-navigate','will-redirect'])contents.on(event,(e,url)=>{
            if(!allowed({method:'GET',url},origin))e.preventDefault();
        });
    });
    return app.whenReady().then(()=>{
        const session=require('electron').session.defaultSession;
        session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
        session.webRequest.onBeforeRequest((details,done)=>done({cancel:!allowed(details,origin)}));
    });
}
async function qaBackend(){
    // No existing-service probe. If the reservation was lost, Java cannot bind and we exit.
    // Main prints its URL only after Server.start() has bound the loopback listener.
    const args=['-Drdt.home='+ROOT,'-Duser.home='+qa.paths.home,'-Djava.io.tmpdir='+qa.paths.temp,
        '-cp',classpath(),'cn.hpc.term.Main','--port',String(PORT),'--no-browser'];
    const child=serverProc=spawn(qa.java,args,{cwd:ROOT,windowsHide:true,env:qa.javaEnv});
    ownedServer=true;
    const origin='http://127.0.0.1:'+PORT+'/';
    const bound=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('QA backend did not bind')),30000);
        const fail=()=>{clearTimeout(timer);reject(Error('QA backend failed before readiness'));};
        let text='';
        child.once('error',fail);
        child.once('exit',()=>{
            ownedServer=false;
            fail();
            if(!appExiting)app.exit(1);
        });
        child.stderr.resume();
        child.stdout.on('data',data=>{
            text=(text+data.toString()).slice(-8192);
            if(text.includes(origin)){clearTimeout(timer);resolve();}
        });
    });
    await bound;
    if(!ownedServer||child.exitCode!=null||child.signalCode!=null)throw Error('QA backend stopped');
    const health=await backendHealth();
    if(!ownedServer||child!==serverProc||!owns(health,child,diskBuildStamp()))throw Error('QA backend identity mismatch');
    fs.writeFileSync(path.join(qa.state,'owned-'+process.pid+'.json'),
        JSON.stringify({app:health.app,javaPid:child.pid,build:health.build,port:PORT}),{flag:'wx'});
}

// Source transformation is guarded by exact markers and never overwrites the actual main.js.
function instrument(original,qa){
    assert.ok(validPort(qa.port));
    let text=original.replace(/\r\n/g,'\n');
    function replace(from,to,body){
        const a=text.indexOf(from),b=to?text.indexOf(to,a+from.length):a+from.length;
        assert.ok(a>=0&&b>a&&a===text.lastIndexOf(from),'Unexpected desktop source: '+from);
        text=text.slice(0,a)+body+text.slice(b);
    }
    // Drop paths which could touch a foreign service, shell, real dialog, update, COD or WSL.
    replace('const PORT = 18763;',null,'const PORT = '+qa.port+';');
    replace('const DIALOG_PORT = 18764;',null,'');
    replace('function startDialogService()', '/** Ask the running backend', '');
    replace('async function replaceStaleBackend()', 'function classpath()', '');
    replace('function startBackend()', 'let tray = null;', '');
    replace("const jobNotices=require('./job-notices.js')", 'let quitting = false;',
        'const jobNotices={configure(){},announce(){return false;}};\n');
    // The synthetic desktop has no terminal sessions. Keep isolate()'s default
    // deny handler instead of allowing a detached terminal outside this run.
    replace('function bindTerminalWindows(mainWindow,shell) {','function createWindow() {','');
    replace('    bindTerminalWindows(mainWindow,shell);',null,'');
    replace('function queueUpload(', 'function isAppFrame(', '');
    replace('async function saveStructureBatch(', 'async function saveGeneratedFile(', '');
    const lock='if (!app.requestSingleInstanceLock()) {';
    replace('function trayIcon()', lock,'function updateTrayMenu(){}\nfunction showWindow(){}\n');
    replace("    ipcMain.handle('rdt-queue-upload',queueUpload);",null,'');
    replace("    const updater=require('./update-apply')","    require('./runtime-evidence').registerRuntimeEvidence",'');
    replace("    require('./update-release').registerReleaseUpdates","    ipcMain.handle('rdt-save-cp2k-archive'",
        "    ipcMain.handle('rdt-release-check',()=>({status:'current'}));\n");
    replace("    ipcMain.handle('rdt-save-as'","    createWindow();\n    app.on('second-instance'",
        "    try {await qaReady;await qaBackend();}catch(e){console.error('QA startup failed:',e.message);stopBackend();app.exit(1);return;}\n");
    replace('    startDialogService();','});\n\nfunction stopBackend()', '');
    replace('mainWindow = new BrowserWindow({',null,'mainWindow = new BrowserWindow({show:false,');
    text=text.replace(/^.*shell\.openExternal.*$/gm,'')
        .replace(/^.*(?:context\.win\.restore\(|context\.win\.show\(|win\.show\().*$/gm,'')
        .replace(/webPreferences:\s*\{/g,'webPreferences:{backgroundThrottling:false,');
    // Exercise the same disk stamp as production; never correct it in the fixture.
    replace("            let body = '';",null,"            if(res.statusCode!==200){res.resume();resolve(null);return;}\n            let body = '';");
    replace('    if (ownedServer && serverProc && !serverProc.killed) {',null,
        '    if (ownedServer && serverProc && serverProc.exitCode==null && serverProc.signalCode==null && !serverProc.killed) {');
    assert.doesNotMatch(text,/\b1876[34]\b|replaceStaleBackend|process\.kill|portAlive\(|startDialogService\(|\bshell\.\w|\.(?:show|focus|restore)\(|update-release|createTray\(|registerCodIpc|await checkCp2kInWsl/);
    assert.doesNotMatch(text,/bindTerminalWindows|overrideBrowserWindowOptions|action:\s*['"]allow['"]/);
    assert.equal((text.match(/registerRuntimeEvidence\(/g)||[]).length,1);
    assert.ok(text.includes('appDir:APP_DIR,root:ROOT,health:()=>backendHealth(true)'));
    // The driver limits dialogs to synthetic paths; the manual ZIP suite guards the OS Save result.
    const boot=[
        'const qa='+JSON.stringify(qa)+';',
        validPort.toString(),owns.toString(),allowed.toString(),isolate.toString(),qaBackend.toString(),
        'const qaReady=isolate(qa);',
        'const qaOpen=dialog.showOpenDialog,qaSave=dialog.showSaveDialog;',
        "require('./desktop-qa-hook.cjs')({app,BrowserWindow,dialog,scratchDir:qa.scratchDir,outputDir:qa.paths.downloads,port:qa.port,version:qa.version,expected:qa.expected});",
        "if(qaOpen===dialog.showOpenDialog||qaSave===dialog.showSaveDialog)throw Error('Synthetic file dialogs missing');"
    ].join('\n');
    // The real lock must use only this test's disposable userData path.
    replace(lock,null,boot+'\n'+lock);
    new (require('node:vm').Script)(text,{filename:'desktop-qa-main.cjs'});
    return text;
}
function environment(paths,java){
    const root=process.env.SystemRoot;
    assert.ok(root&&path.isAbsolute(root),'SystemRoot missing');
    return {SystemRoot:root,WINDIR:root,PATH:[path.dirname(java),path.join(root,'System32'),root].join(path.delimiter),
        TEMP:paths.temp,TMP:paths.temp,USERPROFILE:paths.home,HOME:paths.home,APPDATA:paths.appData,
        LOCALAPPDATA:paths.localAppData,HOMEDRIVE:path.parse(paths.home).root.slice(0,2),HOMEPATH:paths.home.slice(2)};
}
async function prepareQa({packageDir,scratchDir,expected,suite='desktop'}){
    assert.ok(['desktop','input-zip'].includes(suite));
    assert.equal(process.platform,'win32');
    checkPaths(scratchDir,packageDir);
    cleanNode(scratchDir,true);
    verifyTree(packageDir);
    const appDir=path.join(packageDir,'resources','app'),main=path.join(appDir,'electron','main.js');
    const manifest=path.join(appDir,'package.json'),metadata=JSON.parse(fs.readFileSync(manifest,'utf8'));
    const data=path.join(appDir,'runtime','data');
    assert.equal(metadata.name,'remotedrive-term');assert.equal(metadata.main,'electron/main.js');
    const version=sourceVersion();
    assert.equal(metadata.version,version);
    assert.equal(fs.readFileSync(path.join(appDir,'runtime','VERSION'),'utf8').trim(),version);
    assert.deepEqual(fs.readdirSync(data),[],'QA requires an empty runtime/data');
    const original=fs.readFileSync(main,'utf8');
    assert.ok(original.replace(/\r\n/g,'\n')===fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8').replace(/\r\n/g,'\n'),
        'Packaged main.js does not match the audited checkout');
    const hook=path.join(__dirname,suite==='input-zip'?'desktop-input-zip-hook.cjs':'desktop-native-hook.cjs');
    cleanNode(hook,false);
    const executable=path.join(packageDir,'MatHPC-Workbench.exe');
    cleanNode(executable,false);
    assert.ok(process.env.JAVA_HOME&&path.isAbsolute(process.env.JAVA_HOME),'Set JAVA_HOME to an installed JDK 11+');
    const java=path.join(process.env.JAVA_HOME,'bin','java.exe');
    assert.ok(fs.statSync(java).isFile());
    const state=path.join(scratchDir,'qa-state'),outputDir=path.join(scratchDir,suite==='input-zip'?'output-中文':'output');
    for(const fresh of [state,outputDir]){fs.mkdirSync(fresh);cleanNode(fresh,true);}
    const paths={};
    for(const k of ['home','appData','userData','sessionData','desktop','temp','logs','crashDumps']){
        paths[k]=path.join(state,k);fs.mkdirSync(paths[k]);cleanNode(paths[k],true);
    }
    paths.downloads=outputDir;
    const localAppData=path.join(state,'localAppData');fs.mkdirSync(localAppData);
    const javaEnv=environment({...paths,localAppData},java);
    const port=await allocate(),run=require('node:crypto').randomUUID();
    const qa={java,javaEnv,port,paths,state,scratchDir,packageDir,run,version,expected};
    const code=instrument(original,qa);
    fs.copyFileSync(hook,path.join(appDir,'electron','desktop-qa-hook.cjs'),fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(path.join(appDir,'electron','desktop-qa-main.cjs'),code,{flag:'wx'});
    fs.writeFileSync(manifest,JSON.stringify({...metadata,main:'electron/desktop-qa-main.cjs'},null,2));
    const args=['--user-data-dir='+paths.userData,'--disable-background-networking','--disable-component-update',
        '--disable-breakpad','--disable-crash-reporter','--disable-sync','--no-first-run','--no-default-browser-check',
        '--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'];
    return {port,args,env:{...javaEnv,MATHPC_QA_RUN:run},executable,profileDir:paths.userData,outputDir};
}
module.exports={prepareQa,sourceVersion};

// No real ports, processes, browser, installation or user configuration accessed in this self-test.
if(require.main===module){
    assert.equal(process.argv[2],'--self-test');
    const temp=os.tmpdir(),scratch=path.join(temp,'mathpc-qa-abc123');
    checkPaths(scratch,path.join(scratch,'package'),temp);
    assert.throws(()=>checkPaths(scratch,path.join(scratch,'other'),temp));
    assert.throws(()=>checkPaths(temp,path.join(temp,'package'),temp));
    for(const port of [18763,18764,0,-1,65536,'57777'])assert.equal(validPort(port),false);
    const child={pid:123},health={app:'remotedrive-term',build:'7-9',pid:123};
    assert.ok(owns(health,child,'7-9'));
    for(const patch of [{pid:124},{app:'foreign'},{build:'old'}])assert.ok(!owns({...health,...patch},child,'7-9'));
    assert.ok(!owns(health,{...child,exitCode:0},'7-9'));
    const origin='http://127.0.0.1:57777',get=url=>allowed({method:'GET',url},origin);
    assert.ok(get(origin+'/')&&get(origin+'/web.js')&&get('blob:'+origin+'/id'));
    for(const url of ['http://127.0.0.1:18763/','http://127.0.0.1:18764/pick-key','https://example.invalid','file:///tmp/x',
        origin+'/rpc',origin+'/media',origin+'/native-drag-content','blob:http://foreign.invalid/123','http://a:b@127.0.0.1:57777/'])assert.ok(!get(url));
    const rpc=action=>allowed({url:origin+'/rpc',method:'POST',uploadData:[{bytes:Buffer.from(JSON.stringify({action,json:'{}'}))}]},origin);
    assert.ok(rpc('state')&&rpc('transferSnapshot'));
    for(const action of ['prewarm','connect','pickPath','submitJob','pollWatches','list'])assert.ok(!rpc(action));
    const original=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
    const copy=instrument(original,{port:57777,version:sourceVersion()});
    assert.ok(copy.includes('version:qa.version'));
    assert.throws(()=>instrument(original.replace('const PORT = 18763;','const PORT = 5;'),{port:57777}));
    assert.ok(copy.indexOf('const qaReady=isolate(qa);')<copy.indexOf('if (!app.requestSingleInstanceLock())'));
    assert.ok(copy.includes("app.on('second-instance'")&&copy.includes('if (!quitting && !appExiting) showWindow();'));
    assert.ok(copy.indexOf('await qaBackend();')<copy.indexOf('    createWindow();'));
    assert.ok(copy.includes("ipcMain.handle('rdt-open-structure-window'")&&copy.includes("ipcMain.handle('rdt-save-cp2k-archive'"));
    assert.ok(copy.includes('await bound;')&&copy.includes('!owns(health,child,diskBuildStamp())'));
    assert.ok(!copy.includes('process.kill(')&&!copy.includes('startDialogService('));
    assert.ok(copy.includes("contents.setWindowOpenHandler(()=>({action:'deny'}))"));
    assert.throws(()=>instrument(original.replace('    bindTerminalWindows(mainWindow,shell);','    bindTerminalWindows(mainWindow,shell); overrideBrowserWindowOptions();'),{port:57777}));
    assert.equal(copy.match(/show:false/g)?.length,2);
    assert.equal(copy.match(/backgroundThrottling:false/g)?.length,2);
    console.log('PASS isolated disposable desktop: paths, reserved ports, strict child health, origin/RPC restrictions, entry syntax');
}
