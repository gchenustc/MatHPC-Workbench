// Electron main process for MatHPC Workbench.
// It boots the existing Java backend (cn.hpc.term.Main) as a child process, waits for
// the HTTP port to answer, then loads the UI served by the same Java backend.
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, clipboard, nativeImage, Tray, screen, safeStorage, net } = require('electron');
const {replaceStructure,inspectStructure,sameStructureFormat} = require('./structure-recovery.js');
const os = require('os');
const { spawn } = require('child_process');
const path = require('path');
const {pathToFileURL}=require('node:url');
const http = require('http');
const fs = require('fs');
const {validBatchName,validateStructureBatch,writeStructureBatch,batchDirectoryIdentity,auditStructureBatchFile} = require('./structure-batch.js');
const {checkCp2kInWsl,enginePreflightInWsl} = require('./cp2k-check.js');
const {saveGeneratedArchive} = require('./generated-archive.js');
const PORT = 18763;
// Packaged layout: <exe dir>/resources/app/{electron,package.json,runtime}
// Dev layout:      <repo>/{electron,build,lib,web}
const APP_DIR = path.join(__dirname, '..');
const ROOT = fs.existsSync(path.join(APP_DIR, 'runtime'))
    ? path.join(APP_DIR, 'runtime')
    : APP_DIR;

// Some shells export this, which would force Electron into headless Node mode.
delete process.env.ELECTRON_RUN_AS_NODE;
let serverProc = null;
let mainWindow = null;
let ownedServer = false;     // true only when THIS app started the java process
let appExiting = false;      // suppress error popups during a normal shutdown
let dialogSvc = null;        // tiny http server exposing native dialogs to the page

const DIALOG_PORT = 18764;
let uiLanguage = 'zh-CN';
let uiScale = 100;
let english;
function label(chinese) {
    if (uiLanguage !== 'en') return chinese;
    english ??= JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'i18n', 'en.json'), 'utf8')).strings;
    return Object.hasOwn(english, chinese) ? english[chinese] : chinese;
}

/**
 * Native file dialogs live in the Electron main process, not in the page. This small
 * service lets the UI ask for one over loopback HTTP:
 *   /pick-key   -> choose a private-key file
 *   /pick-dir   -> choose a download folder
 *   /pick-save  -> choose where to save one file (name given as ?name=)
 * Each replies {path} or {cancelled:true}. Only the desktop app runs it.
 */
function startDialogService() {
    if (dialogSvc) return;
    const { dialog } = require('electron');
    const http2 = require('http');
    const reply = (res, obj) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
    };
    dialogSvc = http2.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        const u = new URL(req.url, 'http://127.0.0.1');
        let job;
        if (u.pathname === '/pick-key') {
            job = dialog.showOpenDialog(mainWindow, {
                title: label('选择私钥文件'), properties: ['openFile'],
                filters: [{ name: label('全部文件'), extensions: ['*'] }]
            }).then(r => (r.canceled || !r.filePaths[0]) ? { cancelled: true } : { path: r.filePaths[0] });
        } else if (u.pathname === '/pick-dir' || u.pathname === '/pick-sync') {
            job = dialog.showOpenDialog(mainWindow, {
                title: label(u.pathname==='/pick-sync'?'选择双栏同步的本机目录':'选择下载保存位置'), properties: ['openDirectory', 'createDirectory']
            }).then(r => (r.canceled || !r.filePaths[0]) ? { cancelled: true } : { path: r.filePaths[0] });
        } else if (u.pathname === '/pick-save') {
            const name = u.searchParams.get('name') || 'download';
            job = dialog.showSaveDialog(mainWindow, {
                title: label('保存到本机'), defaultPath: name
            }).then(r => (r.canceled || !r.filePath) ? { cancelled: true } : { path: r.filePath });
        } else {
            res.writeHead(404); res.end('{}'); return;
        }
        job.then(o => reply(res, o)).catch(() => reply(res, { cancelled: true }));
    });
    dialogSvc.on('error', () => {});   // a second instance must not crash the first
    dialogSvc.listen(DIALOG_PORT, '127.0.0.1');
}

/** Probe whether something is already serving our port. */
function portAlive() {
    return new Promise(resolve => {
        const req = http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 1200 }, res => {
            res.resume();
            resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
    });
}

/** Ask the running backend what build it is and which process serves it. */
function backendHealth(diagnostic=false) {
    return new Promise(resolve => {
        const req = http.get({ host: '127.0.0.1', port: PORT, path: '/health', timeout: 1500 }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', c => {
                if (diagnostic && body.length+c.length>4096) { req.destroy(); resolve(null); return; }
                body+=c;
            });
            res.on('end', () => {
                try { resolve(JSON.parse(body)); } catch (e) { resolve(null); }
            });
        });
        if (diagnostic) {
            const deadline=setTimeout(()=>{req.destroy();resolve(null);},2500);
            req.once('close',()=>{clearTimeout(deadline);resolve(null);});
        }
        req.on('error', () => resolve(null));
        req.on('timeout', () => { req.destroy(); resolve(null); });
    });
}

/** Fingerprint of the files on disk, computed the same way the backend does. */
function diskBuildStamp() {
    let newest = 0n, files = 0;
    const count = file => {
        // Server.buildStamp uses FileTime.toMillis(). Keep nanoseconds as
        // integers until truncation: even a floating mtimeMs can round up.
        const modified = fs.statSync(file, {bigint:true}).mtimeNs;
        if (modified > newest) newest = modified;
        files++;
    };
    const walk = (dir, depth) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const e of entries) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { if (depth > 0) walk(p, depth - 1); }
            else if (e.isFile()) {
                try { count(p); } catch (err) {}
            }
        }
    };
    const html = path.join(ROOT, 'web', 'index.html');
    try { count(html); } catch (e) {}
    // Classes live in build/cn/hpc/term/, four levels below build. Walk the whole tree:
    // a depth limit silently dropped every .class and made stale backends look current.
    walk(path.join(ROOT, 'build'), 16);
    return files + '-' + (newest / 1000000n).toString();
}

/**
 * A backend left over from an earlier launch keeps the port and keeps serving the code it
 * started with, so newly deployed files would never take effect. Compare its build with
 * what is on disk and stop it when they differ.
 */
async function replaceStaleBackend() {
    const health = await backendHealth();
    if (!health || health.app !== 'remotedrive-term') return false;
    const disk = diskBuildStamp();
    if (health.build === disk) return false;
    console.log('[rdt] backend build ' + health.build + ' != disk ' + disk + ', restarting it');
    try { process.kill(health.pid); } catch (e) {
        console.log('[rdt] could not stop old backend: ' + e.message);
        return false;
    }
    for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        if (!(await portAlive())) return true;
    }
    return false;
}

function javaExecutable() {
    // Prefer a bundled JRE, then fall back to JAVA_HOME, then PATH.
    const bundled = path.join(ROOT, 'jre', 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (fs.existsSync(bundled)) return bundled;
    if (process.env.JAVA_HOME) {
        const p = path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        if (fs.existsSync(p)) return p;
    }
    return 'java';
}

function classpath() {
    const sep = process.platform === 'win32' ? ';' : ':';
    return [
        path.join(ROOT, 'lib', 'jsch.jar'),
        path.join(ROOT, 'lib', 'bcprov.jar'),
        path.join(ROOT, 'build')
    ].join(sep);
}

function startBackend() {
    const args = [
        '-Drdt.home=' + ROOT,
        '-cp', classpath(),
        'cn.hpc.term.Main',
        '--port', String(PORT),
        '--no-browser'
    ];
    const env = {...process.env};
    delete env.RDT_NATIVE_DRAG_KEY;
    serverProc = spawn(javaExecutable(), args, { cwd: ROOT, windowsHide: true, env });
    ownedServer = true;
    serverProc.stdout.on('data', d => process.stdout.write('[java] ' + d));
    serverProc.stderr.on('data', d => process.stderr.write('[java!] ' + d));
    serverProc.on('exit', code => {
        ownedServer = false;
        // A non-zero exit is usually a port conflict: another backend is already
        // serving us and the window works fine. Only complain when nothing answers.
        if (code === 0 || appExiting || !mainWindow) return;
        portAlive().then(alive => {
            if (!alive) {
                dialog.showErrorBox('后端已退出',
                    'Java 服务退出（代码 ' + code + '），且本机服务不可用。请确认已安装 Java 11+。');
            }
        });
    });
}

function waitForServer(timeoutMs = 40000) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
        const tick = () => {
            const req = http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 1500 }, res => {
                res.resume();
                if (res.statusCode === 200) resolve();
                else retry();
            });
            req.on('error', retry);
            req.on('timeout', () => { req.destroy(); retry(); });
        };
        const retry = () => {
            if (Date.now() - started > timeoutMs) return reject(new Error('后端启动超时'));
            setTimeout(tick, 350);
        };
        tick();
    });
}

// ---- tray: keep running in the notification area -------------------------
// Declared near the top: createWindow()'s close handler and window-all-closed both read
// these, and a `let` further down would leave them in the temporal dead zone.
let tray = null;
const jobNotices=require('./job-notices.js').jobNotices({
    port:PORT,language:()=>uiLanguage,hidden:()=>!appExiting && !!mainWindow && !mainWindow.isDestroyed() &&
        (mainWindow.isMinimized()||!mainWindow.isVisible()),
    display:options=>{
        if(!tray||tray.isDestroyed()||process.platform!=='win32')return false;
        tray.displayBalloon(options);
        return true;
    }
});
let quitting = false;
// Close button hides to the tray instead of ending the session; the tray menu can turn
// this off, and "完全退出" always quits for real.
let closeToTray = true;

function fitWindowToDisplay(display, preferredWidth, preferredHeight, minimumWidth, minimumHeight) {
    const area = display.workArea;
    const width = Math.min(preferredWidth, area.width);
    const height = Math.min(preferredHeight, area.height);
    return {
        width, height,
        minWidth: Math.min(minimumWidth, width),
        minHeight: Math.min(minimumHeight, height),
        x: area.x + Math.floor((area.width - width) / 2),
        y: area.y + Math.floor((area.height - height) / 2)
    };
}

function displayForContents(contents) {
    const window = BrowserWindow.fromWebContents(contents);
    return window ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay();
}

// The tray hides a live editor. A real close or quit must instead check the
// same generated frame as the workbench, before closing any child or Java.
let checkingDraft = null;
let approvedExit = null;
function deferDraftExit(event, quitApp) {
    const win = mainWindow;
    if (!win || win.isDestroyed() || appExiting) return false;
    if (approvedExit?.win === win && approvedExit.quitApp === quitApp) {
        approvedExit = null;
        return false;
    }
    const page = win.webContents;
    if (page.isCrashed() || page.getURL() !== 'http://127.0.0.1:' + PORT + '/') return false;
    event.preventDefault();
    if (checkingDraft === win) return true;
    checkingDraft = win;
    void (async () => {
        let timer, unsaved;
        try {
            unsaved = await Promise.race([
                page.executeJavaScript('typeof hasUnsavedGeneratedStructure === "function" && hasUnsavedGeneratedStructure()'),
                new Promise(resolve => { timer = setTimeout(resolve, 4000); })
            ]);
        } catch { /* An unknown response must not silently discard work. */ }
        finally { clearTimeout(timer); }
        if (win !== mainWindow || win.isDestroyed() || appExiting) return;
        if (unsaved !== false) {
            if (!win.isVisible() || win.isMinimized()) showWindow();
            const choice = dialog.showMessageBoxSync(win, {
                type: 'warning', title: 'MatHPC Workbench',
                message: unsaved === true
                    ? saveText('这个新建结构尚未保存。', 'This new structure has unsaved changes.')
                    : saveText('无法核实新建结构是否已经保存。', 'Unable to verify whether the new structure was saved.'),
                detail: quitApp
                    ? saveText('完全退出将关闭所有窗口并放弃未保存的更改。', 'Quitting closes all windows and discards unsaved changes.')
                    : saveText('关闭主窗口将放弃未保存的更改。', 'Closing the main window discards unsaved changes.'),
                buttons: [saveText('取消', 'Cancel'), quitApp
                    ? saveText('放弃并完全退出', 'Discard and quit') : saveText('放弃并关闭', 'Discard and close')],
                cancelId: 0, defaultId: 0, noLink: true
            });
            if (choice !== 1 || win !== mainWindow || win.isDestroyed()) return;
        }
        approvedExit = {win, quitApp};
        if (quitApp) app.quit();
        else win.close();
    })().catch(() => { approvedExit = null; }).finally(() => {
        if (checkingDraft === win) checkingDraft = null;
    });
    return true;
}

function bindTerminalWindows(mainWindow,shell) {
    // Only an empty same-origin view created for a terminal may stay inside the app.
    // The owner keeps the existing PTY. The pop-out needs neither Node nor the app bridge.
    mainWindow.webContents.on('did-create-window',child=>{
        child.setMenu(null);
        child.webContents.setWindowOpenHandler(()=>({action:'deny'}));
        child.webContents.on('will-navigate',event=>event.preventDefault());
        child.webContents.on('will-attach-webview',event=>event.preventDefault());
    });
    mainWindow.webContents.setWindowOpenHandler(({ url,frameName }) => {
        if (url==='about:blank' && /^rdt-terminal-[0-9a-f-]{36}$/.test(frameName)) {
            return {action:'allow',overrideBrowserWindowOptions:{
                width:920,height:630,minWidth:340,minHeight:240,autoHideMenuBar:true,
                webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,plugins:false,webviewTag:false}
            }};
        }
        if (/^https?:/i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
}

function createWindow() {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    mainWindow = new BrowserWindow({
        ...fitWindowToDisplay(display, 1440, 900, 640, 480),
        backgroundColor: '#101a2c', icon:applicationIcon(),
        title: 'MatHPC Workbench',
        autoHideMenuBar: true,
        webPreferences: {
            // The page talks to the local Java server over HTTP only; no Node integration.
            // preload.js exposes just the two native gestures a page cannot do itself.
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js'),
            spellcheck: false,
            // Chromium's PDF viewer is a plugin-backed component. Without this the preview
            // frame stays blank instead of rendering the document.
            plugins: true
        }
    });
    mainWindow.setMenu(null);
    mainWindow.loadURL('http://127.0.0.1:' + PORT + '/');

    bindTerminalWindows(mainWindow,shell);

    // Closing the window keeps the app in the notification area so a running session is
    // not torn down by accident. "完全退出" in the tray menu really quits.
    mainWindow.on('close', ev => {
        if (quitting) return;
        if (closeToTray && tray) {
            ev.preventDefault();
            mainWindow.hide();
            return;
        }
        deferDraftExit(ev, false);
    });
    mainWindow.on('closed', () => { mainWindow = null; });
}

function queueUpload(ev,payload) {
    const {local,server,folder,policy,name,size}=payload || {};
    if (!isAppFrame(ev) || typeof server!=='string' || !server || server.startsWith('local:') ||
        typeof local!=='string' || !path.isAbsolute(local) || path.basename(local)!==name ||
        !Number.isSafeInteger(size) || size<0 || !['skip','rename','overwrite'].includes(policy) ||
        typeof folder!=='string' || !folder.startsWith('/') || /[\0]/.test(folder)) return {error:'请选择本机普通文件',rejected:true};
    const json=JSON.stringify({server,path:folder,policy,files:[local],expectedSize:size,background:true});
    const body=Buffer.from(JSON.stringify({id:'native-upload',action:'upload',json}));
    return new Promise(resolve=>{
        const fail=()=>resolve({error:'未收到本机传输回执，请先核对传输列表。'});
        const req=http.request({host:'127.0.0.1',port:PORT,path:'/rpc',method:'POST',timeout:120000,
            headers:{'Content-Type':'application/json','Content-Length':body.byteLength}},response=>{
            let result='';
            response.setEncoding('utf8');
            response.on('data',s=>{result+=s;if(result.length>32768)req.destroy();});
            response.on('error',fail);
            response.on('aborted',fail);
            response.on('end',()=>{
                try {
                    const parsed=JSON.parse(result);
                    if(parsed.error)resolve({error:parsed.error,rejected:true});
                    else if(parsed.value?.queued===1)resolve({queued:1,ids:parsed.value.ids});
                    else fail();
                } catch {fail();}
            });
        });
        req.on('error',fail);req.on('timeout',()=>req.destroy(Error('Timeout')));
        req.end(body);
    });
}
function isAppFrame(ev) {
    const frame = ev.senderFrame;
    return !!(mainWindow && frame && ev.sender === mainWindow.webContents &&
        frame === ev.sender.mainFrame && frame.url === 'http://127.0.0.1:' + PORT + '/');
}

const structureWindows = new Map();
const offline=require('./local-workspace.js').createLocalWorkspace();
let selectedLocal,originalSelection;
function clearOriginalSelection() {
    const previous=originalSelection;
    originalSelection=undefined;
    forgetUnusedSelection(previous?.server);
}
function forgetUnusedSelection(id) {
    if (id?.startsWith('local:') && id!==selectedLocal && id!==originalSelection?.server && ![...structureWindows.values()].some(w=>w.server===id))
        offline.discard(id);
}
const structureBatches = new Map();
const structureUrl = 'http://127.0.0.1:' + PORT + '/?structureWindow=1';
function structureContext(ev) {
    const context = structureWindows.get(ev.sender.id);
    if (!context || !ev.senderFrame || ev.senderFrame !== ev.sender.mainFrame || ev.senderFrame.url !== structureUrl) return null;
    return context;
}
function readScientificFocus(value) {
    if (!value) return null;
    const {kind,path:related,ordinal,step,ionic,atom,format,task,coordinateUnit,initialCell,matchedCell}=value;
    const optionalPath=name=>typeof name==='string' && name.length<=4096 && !/[\x00-\x1f]/.test(name) ? name : undefined;
    // A catalog focus can only identify a renderer-owned inspector entry.
    if (kind==='catalog' && typeof value.featureId==='string' && /^[a-z][a-z0-9-]{0,39}$/.test(value.featureId))
        return {kind,featureId:value.featureId};
    if (kind==='cp2k' && typeof related==='string' && related.startsWith('/') && optionalPath(related)) {
        return {kind,path:related,coordinates:optionalPath(value.coordinates),cell:optionalPath(value.cell),
            trajectory:optionalPath(value.trajectory),focus:value.focus?.kind==='frame' ? readScientificFocus(value.focus) : undefined};
    }
    const bounded=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
    if(kind==='case-record'){
        if(!['VASP','CP2K','LAMMPS'].includes(value.engine) || !bounded(value.run,1000000) || !value.run || !bounded(value.index,100000000))return null;
        const target={kind,engine:value.engine,run:value.run,index:value.index};
        for(const key of ['size','mtime','offset','line']){
            if(value[key]!=null && !bounded(value[key],Number.MAX_SAFE_INTEGER))return null;
            if(value[key]!=null)target[key]=value[key];
        }
        for(const key of ['time','step','value'])if(Number.isFinite(value[key]))target[key]=value[key];
        if(target.line==null && target.offset==null && target.step==null && target.value==null)return null;
        if(typeof value.metric==='string' && /^[a-zA-Z][\w.-]{0,40}$/.test(value.metric))target.metric=value.metric;
        if(value.signature!=null){
            if(typeof value.signature!=='string' || !/^[0-9a-f]{64}$/.test(value.signature))return null;
            target.signature=value.signature;
        }
        if(value.evaluations===true && value.engine==='CP2K')target.evaluations=true;
        if(['frame','raw'].includes(value.action))target.action=value.action;
        return target;
    }
    if (kind==='lammps-log' || kind==='frame' && ['lammps-data','lammps-dump'].includes(format)) {
        if (!optionalPath(related)?.startsWith('/') || !bounded(ordinal,100000) ||
            typeof value.fingerprint!=='string' || !/^\d+:\d+$/.test(value.fingerprint) ||
            (format==='lammps-data' ? ordinal!==0 || step!=null : !Number.isSafeInteger(step))) return null;
        const runKey=typeof value.runKey==='string' && value.runKey.length<=8192 ? value.runKey : undefined;
        const dumpRun=typeof value.dumpRun==='string' && value.dumpRun.length<=256 ? value.dumpRun : undefined;
        if (kind==='lammps-log' && (!runKey || !dumpRun)) return null;
        return {kind,path:related,ordinal,step,format,fingerprint:value.fingerprint,
            runKey,dumpRun,mappingKey:typeof value.mappingKey==='string' && value.mappingKey.length<=32768 ? value.mappingKey : undefined,
            time:Number.isFinite(value.time) ? value.time : undefined,
            sourceUnits:typeof value.sourceUnits==='string' && /^[a-z][\w-]{0,24}$/i.test(value.sourceUnits) ? value.sourceUnits : undefined};
    }
    const cp2kFormat=kind==='frame' && ['xyz','cp2k-pdb'].includes(format);
    const hasStep=bounded(step,Number.MAX_SAFE_INTEGER);
    const vectors=cell=>Array.isArray(cell) && cell.length===3 && cell.every(row=>
        Array.isArray(row) && row.length===3 && row.every(n=>Number.isFinite(n) && Math.abs(n)<=1e9)) ? cell : undefined;
    if (!['outcar','frame'].includes(kind) || typeof related!=='string' || !related.startsWith('/') ||
        related.length>4096 || related.includes('\0') || !bounded(ordinal,300000) ||
        (!hasStep && !(cp2kFormat && format==='cp2k-pdb' && step==null))) return null;
    return {kind,path:related,ordinal,step:hasStep ? step : undefined,...(cp2kFormat && {format,...(task==='vibration' && {task})}),
        ...(format==='cp2k-pdb' && ['angstrom','bohr'].includes(coordinateUnit) && {coordinateUnit}),
        ...(cp2kFormat && format==='xyz' && {matchedCell:vectors(matchedCell),
            ...(vectors(initialCell?.vectors) && {initialCell:{vectors:initialCell.vectors,referenceOnly:initialCell.referenceOnly!==false}})}),
        ionic:bounded(ionic,Number.MAX_SAFE_INTEGER) ? ionic : undefined,
        atom:bounded(atom,100000) ? atom : undefined};
}
async function openStructureWindow(ev,payload) {
    if (!payload) return false;
    const {server,path:remotePath,mode='structure'}=payload;
    const focus=readScientificFocus(payload.focus),caller=structureContext(ev);
    if (mode==='cp2k-structure' && (focus?.kind!=='cp2k' || focus.path!==remotePath)) return false;
    if (!isAppFrame(ev) && (!caller || caller.server!==server || (!focus && mode!=='electronic'))) return false;
    if (!['structure','vasp-output','electronic','volume','cp2k-output','cp2k-structure','lammps-output'].includes(mode)) return false;
    if (focus?.kind==='lammps-log' && mode!=='lammps-output') return false;
    if(payload.focus?.kind==='catalog' && (!focus || mode!=='structure' || !isAppFrame(ev) ||
            typeof server!=='string' || !server.startsWith('local:')))return false;
    if(payload.focus?.kind==='case-record' && (!focus || mode!==focus.engine.toLowerCase()+'-output'))return false;
    if (typeof server !== 'string' || !server || server.length > 180 || server.includes('\0') ||
        typeof remotePath !== 'string' || !remotePath.startsWith('/') || remotePath.length > 4096 || remotePath.includes('\0')) return false;
    if (server.startsWith('local:') && server!==(caller?.server ?? selectedLocal)) return false;
    for (const context of structureWindows.values()) {
        if (context.server !== server || context.path !== remotePath || context.mode !== mode || context.win.isDestroyed()) continue;
        if (mode==='cp2k-structure' && JSON.stringify(context.focus)!==JSON.stringify(focus)) continue;
        if (mode==='structure' && focus?.format==='lammps-dump' &&
            (context.focus?.fingerprint!==focus.fingerprint || context.focus?.mappingKey!==focus.mappingKey)) continue;
        if (context.win.isMinimized()) context.win.restore();
        context.win.show(); context.win.focus();
        if (mode==='structure' && server.startsWith('local:') && isAppFrame(ev) &&
            (!context.focus || context.focus.kind==='catalog') && (!focus || focus.kind==='catalog')) {
            // Before the first context handshake there is no listener yet.
            if (!context.received) context.focus=focus;
            else context.win.webContents.send('rdt-scientific-focus',{kind:'local-reopen',focus});
        } else if (focus) context.win.webContents.send('rdt-scientific-focus',focus);
        return true;
    }
    const display = displayForContents(ev.sender);
    const win = new BrowserWindow({...fitWindowToDisplay(display, 1200, 870, 520, 420),
        icon:applicationIcon(),
        show:false,title:mode==='volume' ? '电子密度与三维场' : mode==='vasp-output' ? 'VASP 计算分析' : mode==='electronic' ? 'VASP 电子结构' : mode==='cp2k-output' ? 'CP2K 计算分析' : mode==='lammps-output' ? 'LAMMPS 计算分析' : '结构工作台',autoHideMenuBar:true,
        webPreferences:{nodeIntegration:false,contextIsolation:true,preload:path.join(__dirname,'preload.js')}});
    const id = win.webContents.id;
    structureWindows.set(id,{win,server,path:remotePath,mode,focus});
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(({url}) => {
        if (/^https:\/\/manual\.cp2k\.org\/cp2k-9_1-branch\//.test(url)) shell.openExternal(url).catch(()=>{});
        return {action:'deny'};
    });
    win.webContents.on('will-navigate',event => event.preventDefault());
    win.on('closed',() => {
        structureWindows.delete(id);
        offline.release(id);
        forgetUnusedSelection(server);
    });
    try {
        await win.loadURL(structureUrl);
        if (!win.isDestroyed()) {
            win.webContents.setZoomFactor(uiScale / 100);
            win.show();
        }
        return !win.isDestroyed();
    } catch {
        if (!win.isDestroyed()) win.close();
        return false;
    }
}

const validExportName = name => typeof name === 'string' && name.length > 0 && name.length <= 180 &&
    !/[\\/<>:"|?*\x00-\x1f]/.test(name) && name !== '.' && name !== '..';

async function saveStructureBatch(owner, files) {
    const invalid = validateStructureBatch(files);
    if (invalid) return {error:invalid};
    const {canceled,filePaths} = await dialog.showOpenDialog(owner,{title:'选择批量导出目录',
        defaultPath:app.getPath('downloads'),properties:['openDirectory','createDirectory']});
    if (canceled || !filePaths[0] || owner.isDestroyed()) return {cancelled:true};
    return writeStructureBatch(filePaths[0],files);
}

let printingAnalysis=false;
async function printAnalysisSvg(svg,width,height) {
    const win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,
        partition:'rdt-print-figure'}});
    try {
        win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
        win.webContents.on('will-navigate',event=>event.preventDefault());
        const page='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" '+
            'content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">'+
            '<style>@page{size:'+width+'px '+height+'px;margin:0}html,body{margin:0}img{display:block;width:'+width+'px;height:'+height+
            'px}</style><img alt="">';
        await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(page));
        const data='data:image/svg+xml;base64,'+Buffer.from(svg,'utf8').toString('base64');
        await win.webContents.executeJavaScript('document.images[0].src='+JSON.stringify(data)+'; document.images[0].decode()');
        return await win.webContents.printToPDF({preferCSSPageSize:true,printBackground:true,
            margins:{top:0,right:0,bottom:0,left:0}});
    } finally { if (!win.isDestroyed()) win.destroy(); }
}

async function saveGeneratedFile(owner, name, content, title, filters, allowReplace=false) {
    const result = await dialog.showSaveDialog(owner, {title, filters,
        defaultPath: path.join(app.getPath('downloads'), name)});
    const target = result.filePath;
    if (result.canceled || !target || owner.isDestroyed()) return {cancelled:true};
    let tmp, staged;
    try {
        // Only a single-frame structure export can request replacement. The path always comes from the OS.
        if (allowReplace) {
            const stat = await fs.promises.lstat(target,{bigint:true}).catch(error => {
                if (error.code !== 'ENOENT') throw error;
            });
            if (stat) {
                if (!validBatchName(path.basename(target)) || !sameStructureFormat(name,target))
                    return {error:saveText('只能覆盖相同格式的结构文件。请另存为新文件。','Only a structure of the same format can be replaced. Choose a new filename.')};
                return await replaceLocalStructure(owner,target,content,stat);
            }
        }
        tmp = await fs.promises.mkdtemp(path.join(path.dirname(target), '.rdt-structure-'));
        staged = path.join(tmp, 'content');
        await fs.promises.writeFile(staged, content, {flag:'wx'});
        // A late collision must fail rather than replace a file that was not confirmed.
        await fs.promises.link(staged,target);
        return {path:target};
    } catch (e) {
        return {error:e.code==='EEXIST' ? label('目标已存在，不会覆盖。请使用新文件名。') :
            label('无法安全保存：')+(e.code || e.message)};
    } finally {
        if (staged) await fs.promises.unlink(staged).catch(() => {});
        if (tmp) await fs.promises.rmdir(tmp).catch(() => {});
    }
}

const saveText = (zh,en) => uiLanguage==='en' ? en : zh;
function replaceLocalStructure(owner,target,content,expected) {
    return replaceStructure({fs:fs.promises,profile:app.getPath('userData'),storage:safeStorage,
        owner,dialog,text:saveText,target,content,expected});
}
// ---- tray: keep running in the notification area -------------------------
// The state itself is declared near the top, before createWindow() uses it.

// Share the vector-derived desktop mark with the navigation and shortcut.
function applicationIcon() {
    return nativeImage.createFromPath(path.join(ROOT,'web','interface','mathpc.png'));
}
function trayIcon() {
    const icon=nativeImage.createFromPath(path.join(ROOT,'web','interface','tray.png'));
    return icon.isEmpty() ? applicationIcon().resize({width:16,height:16,quality:'best'}) : icon;
}

function showWindow() {
    if (!mainWindow) { createWindow(); return; }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
}

function createTray() {
    if (tray) return;
    try {
        tray = new Tray(trayIcon());
    } catch (e) {
        console.error('[rdt] tray unavailable: ' + e.message);
        return;
    }
    updateTrayMenu();
    tray.setToolTip('MatHPC Workbench');
    // Left click restores the window. Windows opens the menu on right click.
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
    tray.on('balloon-click', showWindow);
}

function updateTrayMenu() {
    if (!tray) return;
    const menu = Menu.buildFromTemplate([
        { label: label('打开 MatHPC Workbench'), click: showWindow },
        { type: 'separator' },
        {
            label: label('关闭窗口时最小化到托盘'),
            type: 'checkbox',
            checked: closeToTray,
            click: item => { closeToTray = item.checked; }
        },
        { type: 'separator' },
        { label: label('完全退出'), click: () => app.quit() }
    ]);
    tray.setContextMenu(menu);
}

// A second launch of this profile must not share a Java child that will
// disappear when the first desktop exits. Claim the profile before startup.
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    ipcMain.handle('rdt-watch-options',(ev,settings)=>{
        if(!isAppFrame(ev))return false;
        jobNotices.configure(settings);return true;
    });
    ipcMain.handle('rdt-job-notices',(ev,alerts)=>isAppFrame(ev)&&jobNotices.announce(alerts));
    ipcMain.handle('rdt-job-test',ev=>isAppFrame(ev)&&jobNotices.announce([],true));
    ipcMain.handle('rdt-set-language', (ev, locale) => {
        if (!isAppFrame(ev) && !structureContext(ev)) return false;
        if (locale !== 'en' && locale !== 'zh-CN') return false;
        if (locale !== uiLanguage) {
            uiLanguage = locale;
            updateTrayMenu();
        }
        return true;
    });
    ipcMain.handle('rdt-set-ui-scale', (ev, percent) => {
        if ((!isAppFrame(ev) && !structureContext(ev)) || ![75, 85, 100, 110, 125, 150].includes(percent)) return false;
        uiScale = percent;
        const windows = [mainWindow, ...Array.from(structureWindows.values(), context => context.win)];
        for (const win of windows) if (win && !win.isDestroyed()) win.webContents.setZoomFactor(uiScale / 100);
        return true;
    });
    ipcMain.handle('rdt-queue-upload',queueUpload);
    ipcMain.handle('rdt-local-pick',async (ev,kind)=>{
        if (!isAppFrame(ev)) return {cancelled:true};
        const old=selectedLocal;
        if (kind && typeof kind==='object' && old && kind.server===old) {
            try {
                let choice;
                if (kind.pair===null && originalSelection) {
                    choice=originalSelection;
                    originalSelection=undefined;
                } else if (!originalSelection) {
                    choice=offline.group(old,kind.pair);
                    originalSelection={...choice,server:old};
                } else return {cancelled:true};
                selectedLocal=choice.server;
                if (old!==selectedLocal) offline.release(ev.sender.id);
                forgetUnusedSelection(old);
                return choice;
            } catch {return {cancelled:true};}
        }
        if (!['files','folder','close'].includes(kind)) return {cancelled:true};
        if (kind==='close') {
            selectedLocal=undefined;
            clearOriginalSelection();
            offline.release(ev.sender.id);
            forgetUnusedSelection(old);
            return {closed:true};
        }
        const {canceled,filePaths}=await dialog.showOpenDialog(mainWindow,{
            title:label(kind==='files' ? '选择本地文件' : '选择算例目录'),
            properties:kind==='files' ? ['openFile','multiSelections'] : ['openDirectory']
        });
        if (canceled || !filePaths.length || !isAppFrame(ev)) return {cancelled:true};
        try {
            const choice=await offline.select(filePaths,kind);
            selectedLocal=choice.server;
            clearOriginalSelection();
            if (old!==selectedLocal) offline.release(ev.sender.id);
            forgetUnusedSelection(old);
            return choice;
        } catch {return {error:'无法打开所选内容，请检查文件和目录权限。'};}
    });
    ipcMain.handle('rdt-local-read',async (ev,action,args)=>{
        const allowed=isAppFrame(ev) ? selectedLocal : structureContext(ev)?.server;
        if (!allowed?.startsWith('local:') || !args || (action!=='structureClose' && args.server!==allowed))
            return {error:'本地工作区已关闭，请重新选择文件。'};
        try {return await offline.read(action,args,ev.sender.id);}
        catch (err) {return {error:err.code ? '本地文件不可用，请检查所选文件或重新选择目录。' : err.message};}
    });
    ipcMain.handle('rdt-open-structure-window',openStructureWindow);
    ipcMain.handle('rdt-structure-window-context',ev => {
        const context = structureContext(ev);
        if (context) context.received=true;
        return context ? {server:context.server,path:context.path,...(context.mode!=='structure' ? {mode:context.mode} : {}),
            ...(context.focus ? {focus:context.focus} : {})} : null;
    });
    ipcMain.handle('rdt-desktop-directory', ev => isAppFrame(ev) ? app.getPath('desktop') : null);
    const updater=require('./update-apply').createWindowsUpdate({app,
        language:()=>uiLanguage,backendPid:()=>ownedServer&&serverProc?.pid||0,
        isSafe:async freeze=>{
            if(!mainWindow||mainWindow.isDestroyed())return false;
            const contents=mainWindow.webContents;
            if(contents.getURL()!=='http://127.0.0.1:'+PORT+'/')return false;
            if(freeze==='unlock')return contents.executeJavaScript("window.rdtUpdateReady?.('unlock')").catch(()=>false);
            if(structureWindows.size||structureBatches.size||!ownedServer)return false;
            const ready=!!await contents.executeJavaScript(freeze?'window.rdtUpdateReady?.(true)':'window.rdtUpdateReady?.(false)').catch(()=>false);
            const unchanged=mainWindow?.webContents===contents&&!contents.isDestroyed()&&
                contents.getURL()==='http://127.0.0.1:'+PORT+'/'&&!structureWindows.size&&!structureBatches.size&&ownedServer;
            if(ready&&freeze&&!unchanged&&!contents.isDestroyed())await contents.executeJavaScript("window.rdtUpdateReady?.('unlock')").catch(()=>{});
            return ready&&unchanged;
        }});
    require('./runtime-evidence').registerRuntimeEvidence({ipcMain,isAppFrame,app,shell,
        appDir:APP_DIR,root:ROOT,health:()=>backendHealth(true)});
    require('./update-release').registerReleaseUpdates({ipcMain,app,shell,isAppFrame,updater,
        pickPackage:(ev,{name,mode})=>{
            if(!isAppFrame(ev)||!mainWindow||mainWindow.isDestroyed())return null;
            return dialog.showOpenDialog(mainWindow,{title:uiLanguage==='en'?'Select official package: '+name:'选择官方更新包：'+name,
                properties:['openFile'],filters:[mode==='installed'?{name:'Setup',extensions:['exe']}:{name:'ZIP',extensions:['zip']}]});
        }});
    require('./runtime-evidence').registerProgramIdentity({ipcMain,isAppFrame,app,appDir:APP_DIR,root:ROOT,installation:updater.installation});
    const trusted=ev=>isAppFrame(ev)||!!structureContext(ev);
    const cod=require('./cod-client.js');
    cod.registerCodIpc(ipcMain,trusted);
    cod.registerPotentialIpc({ipcMain,trusted,fetchFile:(url,options,digest)=>cod.fetchPotentialFile(net,url,options,digest),
        checkPublications:async(id,signal)=>{
            const {queryReleases}=await import(pathToFileURL(path.join(ROOT,'web','structure','potential-upstream.mjs')).href);
            return queryReleases(id,(url,options)=>net.fetch(url,options),signal);
        },
        loadSources:async()=> (await import(pathToFileURL(path.join(ROOT,'web','structure','potential-sources.mjs')).href)).sources});
    ipcMain.handle('rdt-input-check-wsl',async (ev,payload)=>{
        const owner=isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || !['lammps','vasp'].includes(payload?.engine)) return {cancelled:true};
        const name=payload.executable,vasp=payload.engine==='vasp',pot=vasp ? payload.potcar||'' : '';
        if ([name,pot].some(x=>typeof x!=='string' || x.length>1024 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x)))
            return {state:'name'};
        const english=uiLanguage==='en';
        const ask=await dialog.showMessageBox(owner,{type:'question',defaultId:0,cancelId:0,
            buttons:english?['Cancel','Check']:['取消','预检'],
            message:english?'Check trusted generated inputs in local WSL?':'在本机 WSL 预检可信的生成文件？',
            detail:[vasp?'VASP --dry-run':'LAMMPS -skiprun',name,pot].filter(Boolean).join('\n')});
        if (!ask.response || owner.isDestroyed() || !trusted(ev)) return {cancelled:true};
        try {return await enginePreflightInWsl(payload);}
        catch {return {state:'unavailable'};}
    });
    ipcMain.handle('rdt-cp2k-check-wsl',async (ev,payload)=>{
        if (!isAppFrame(ev) && !structureContext(ev)) return {cancelled:true};
        try {return await checkCp2kInWsl(payload);}
        catch(error) {return {error:error.message};}
    });
    ipcMain.handle('rdt-save-cp2k-archive',async (ev,payload)=>{
        const owner=isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        return saveGeneratedArchive({owner,payload,validExportName,saveGeneratedFile,text:saveText});
    });
    ipcMain.handle('rdt-save-as', async (ev, name) => {
        if (!isAppFrame(ev) || typeof name !== 'string' || !mainWindow) return {cancelled: true};
        const safeName = name.split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g, '_');
        const result = await dialog.showSaveDialog(mainWindow, {
            title: label('另存为'), defaultPath: path.join(app.getPath('downloads'), safeName || 'download')
        });
        return result.canceled || !result.filePath ? {cancelled: true} : {path: result.filePath};
    });
    ipcMain.handle('rdt-save-structure', async (ev, payload) => {
        const owner = isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || !payload) return {cancelled: true};
        const {name, text} = payload;
        if (!validExportName(name) ||
            typeof text !== 'string' || !text || text.includes('\0') || Buffer.byteLength(text) > 64 * 1024 * 1024)
            return {error: label('导出名称或内容无效')};
        const extension=path.extname(name).toLowerCase(), analysis=extension==='.dat' || extension==='.svg' || extension==='.cube';
        const settingsFile = name.endsWith('-energy-settings.json');
        const allowReplace = !settingsFile && payload.allowReplace===true && sameStructureFormat(name,name);
        const calculationInput=/^(?:INCAR|KPOINTS|POTCAR\.spec|CHECKLIST\.txt|in\.workbench|structure\.data|.+\.inp)$/i.test(name);
        const title = settingsFile ? saveText('保存计算器参数','Save calculator settings') :
            calculationInput && !allowReplace ? saveText('保存计算输入（不覆盖已有文件）','Save calculation input (no overwrite)') :
            analysis ? label('保存分析结果') : allowReplace ? saveText('保存当前帧','Save current frame') : label('另存结构（不覆盖已有文件）');
        return saveGeneratedFile(owner,name,text,title,
            analysis || settingsFile ? [{name:extension.slice(1).toUpperCase(),extensions:[extension.slice(1)]}] : [],allowReplace);
    });
    ipcMain.handle('rdt-restore-structure-previous', async (ev,...args) => {
        const owner = isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || owner.isDestroyed() || args.length) return {cancelled:true};
        try {
            const pick=await dialog.showOpenDialog(owner,{
                title:saveText('选择已覆盖的结构文件','Select the replaced structure file'),
                properties:['openFile','dontAddToRecent']
            });
            if (pick.canceled || pick.filePaths?.length!==1 || owner.isDestroyed()) return {cancelled:true};
            return await replaceLocalStructure(owner,pick.filePaths[0]);
        } catch {
            return {error:saveText('无法恢复上一版，文件未替换。','Could not restore the previous version. Nothing was replaced.')};
        }
    });
    ipcMain.handle('rdt-inspect-structure-previous',async (ev,...args)=>{
        const owner=isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || owner.isDestroyed() || args.length) return {cancelled:true};
        try {
            const pick=await dialog.showOpenDialog(owner,{
                title:saveText('选择要比较的本机结构文件','Select the local structure file to compare'),
                properties:['openFile','dontAddToRecent']
            });
            if (pick.canceled || pick.filePaths?.length!==1 || owner.isDestroyed()) return {cancelled:true};
            return await inspectStructure({fs:fs.promises,profile:app.getPath('userData'),storage:safeStorage,
                owner,dialog,text:saveText,target:pick.filePaths[0]});
        } catch {
            return {error:saveText('未能核实上一版的处理结果，请检查目标文件。','Could not verify the result. Check the destination file.')};
        }
    });
    ipcMain.handle('rdt-save-analysis-pdf',async (ev,payload)=>{
        const owner=isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || !payload) return {cancelled:true};
        const {name,svg,width,height}=payload;
        if (!validExportName(name) || !/\.pdf$/i.test(name) || typeof svg!=='string' || !svg.startsWith('<svg ') ||
            Buffer.byteLength(svg)>16*1024*1024 || ![width,height].every(n=>Number.isSafeInteger(n)&&n>=400&&n<=5000) ||
            width*height>16000000) return {error:'PDF 图表的内容或尺寸无效。'};
        if (printingAnalysis) return {error:'另一张图表正在导出。'};
        printingAnalysis=true;
        try {
            const pdf=await printAnalysisSvg(svg,width,height);
            if (owner.isDestroyed()) return {cancelled:true};
            return await saveGeneratedFile(owner,name,pdf,label('保存矢量图表'),[{name:'PDF',extensions:['pdf']}]);
        } catch (error) {return {error:'无法生成 PDF：'+error.message};}
        finally {printingAnalysis=false;}
    });
    ipcMain.handle('rdt-save-structure-batch', (ev, files) => {
        const owner = isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        return owner ? saveStructureBatch(owner,files) : {cancelled:true};
    });
    ipcMain.handle('rdt-structure-batch-begin', async (ev, names, audit=false) => {
        const owner = isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner) return {cancelled:true};
        const id = ev.sender.id;
        if (structureBatches.has(id)) return {error:'已有批量导出在运行。'};
        if (!Array.isArray(names) || !names.length || !names.every(validBatchName)) return {error:'批量导出文件名无效。'};
        const normalized = new Set(names.map(name => name.toLowerCase()));
        if (normalized.size !== names.length) return {error:'批次内存在重复文件名。'};
        const batch = {names:new Set(names),audit:audit===true};
        structureBatches.set(id,batch);
        const cleanup = () => structureBatches.delete(id);
        batch.release = () => { ev.sender.removeListener('destroyed',cleanup); cleanup(); };
        ev.sender.once('destroyed',cleanup);
        try {
            const {canceled,filePaths} = await dialog.showOpenDialog(owner,{
                title:label(batch.audit ? '选择上次批量导出的原目录进行验收' : '选择批量导出目录'),
                defaultPath:app.getPath('downloads'),properties:batch.audit ? ['openDirectory'] : ['openDirectory','createDirectory']});
            if (canceled || !filePaths[0] || owner.isDestroyed()) { batch.release(); return {cancelled:true}; }
            batch.directoryId = await batchDirectoryIdentity(filePaths[0]);
            batch.directory = filePaths[0];
            if (batch.audit) return {directory:batch.directory,directoryId:batch.directoryId};
            const present = new Set((await fs.promises.readdir(batch.directory)).map(name => name.toLowerCase()));
            return {directory:batch.directory,directoryId:batch.directoryId,conflicts:names.filter(name => present.has(name.toLowerCase()))};
        } catch (error) { batch.release(); return {error:error.message}; }
    });
    ipcMain.handle('rdt-structure-batch-audit', async (ev, record) => {
        if (!isAppFrame(ev) && !structureContext(ev)) return {status:'unverified'};
        const batch=structureBatches.get(ev.sender.id);
        if (!batch?.audit || !batch.directory || batch.reading || !batch.names.delete(record?.name))
            return {status:'unverified'};
        batch.reading=true;
        try {return await auditStructureBatchFile(batch.directory,batch.directoryId,record);}
        finally {batch.reading=false;}
    });
    ipcMain.handle('rdt-structure-batch-write', async (ev, file) => {
        if (!isAppFrame(ev) && !structureContext(ev)) return {error:'批量导出窗口已关闭。'};
        const batch = structureBatches.get(ev.sender.id);
        if (!batch?.directory || batch.audit || batch.writing || !batch.names.has(file?.name)) return {error:'该文件不在当前批次中。'};
        batch.writing = true;
        try {
            const result = await writeStructureBatch(batch.directory,[file],batch.directoryId);
            if (!result.error) batch.names.delete(file.name);
            return result;
        } finally { batch.writing = false; }
    });
    ipcMain.handle('rdt-structure-batch-end', ev => {
        if (!isAppFrame(ev) && !structureContext(ev)) return;
        structureBatches.get(ev.sender.id)?.release();
    });
    ipcMain.handle('rdt-save-structure-movie',async (ev,payload)=>{
        const owner=isAppFrame(ev)?mainWindow:structureContext(ev)?.win;
        if (!owner || !payload) return {cancelled:true};
        const {name,format,bytes}=payload;
        const invalid={error:label('动画名称、格式或大小无效。')};
        if (!validExportName(name) || !['webm','apng','gif'].includes(format) || !name.endsWith('.'+format) ||
            !(bytes instanceof ArrayBuffer) || bytes.byteLength<64 || bytes.byteLength>128*1024*1024) return invalid;
        const data=Buffer.from(bytes);
        if (format==='gif') {
            const w=data.readUInt16LE(6),h=data.readUInt16LE(8);
            if(data.toString('ascii',0,6)!=='GIF89a'||!w||!h||w>1920||h>1920||w*h>2073600||data.at(-1)!==0x3b)return invalid;
        } else if (format==='webm' ? data.readUInt32BE(0)!==0x1a45dfa3 || !data.subarray(0,64).includes('webm') :
            data.toString('hex',0,8)!=='89504e470d0a1a0a' || data.toString('ascii',37,41)!=='acTL') return invalid;
        return saveGeneratedFile(owner,name,data,label('保存结构动画'),[{name:format.toUpperCase(),extensions:[format]}]);
    });
    ipcMain.handle('rdt-save-structure-image', async (ev, payload) => {
        const owner = isAppFrame(ev) ? mainWindow : structureContext(ev)?.win;
        if (!owner || !payload) return {cancelled:true};
        const {name, format, bytes} = payload;
        if (!validExportName(name) || !['png','tiff'].includes(format) || !name.endsWith('.' + format) ||
            !(bytes instanceof ArrayBuffer) || bytes.byteLength < 12 || bytes.byteLength > 64 * 1024 * 1024) {
            return {error:'图片名称、格式或大小无效。'};
        }
        const content = Buffer.from(bytes);
        const signature = format === 'png' ? '89504e470d0a1a0a' : '49492a00';
        if (!content.toString('hex',0,signature.length/2).startsWith(signature)) return {error:'图片内容与格式不符。'};
        const extensions = format === 'png' ? ['png'] : ['tiff','tif'];
        return saveGeneratedFile(owner,name,content,label('保存结构图片'),[{name:format.toUpperCase(),extensions}]);
    });
    ipcMain.handle('rdt-terminal-copy', (ev, text) => {
        if (!isAppFrame(ev) || typeof text !== 'string' || !text || text.length > 8000000) return false;
        clipboard.writeText(text);
        return true;
    });
    ipcMain.on('rdt-reveal', (ev, target) => {
        try {
            const p = String(target || '');
            if (fs.existsSync(p)) shell.showItemInFolder(p);
            else if (fs.existsSync(path.dirname(p))) shell.openPath(path.dirname(p));
        } catch (e) {}
    });
    // PDFs must be their own top-level window: Chromium's viewer stays blank inside a frame.
    ipcMain.on('rdt-open-window', (ev, payload) => {
        if (!isAppFrame(ev)) return;
        const url = String((payload && payload.url) || '');
        if (!/^\/media\?|^http:\/\/127\.0\.0\.1:\d+\/media\?/.test(url)) return;
        const target = url.startsWith('/') ? 'http://127.0.0.1:' + PORT + url : url;
        const title = String((payload && payload.title) || 'PDF');
        const win = new BrowserWindow({
            ...fitWindowToDisplay(displayForContents(ev.sender), 1100, 900, 520, 420), title: title,
            icon:applicationIcon(),
            autoHideMenuBar: true,
            webPreferences: { plugins: true, nodeIntegration: false, contextIsolation: true }
        });
        win.setMenu(null);
        win.loadURL(target);
    });
    // Reuse a backend that is already running, but only when it is the same build.
    await replaceStaleBackend();
    if (await portAlive()) {
        console.log('[rdt] reusing existing backend on port ' + PORT);
    } else {
        startBackend();
    }
    try {
        await waitForServer();
    } catch (e) {
        dialog.showErrorBox('无法启动', '本地服务未能就绪：' + e.message + '\n请确认已安装 Java 11 或更高版本。');
        app.quit();
        return;
    }
    // During startup the main window will open normally once Java is ready.
    // Only subsequent launches need to raise it, including from the tray.
    createWindow();
    app.on('second-instance', () => {
        if (!quitting && !appExiting) showWindow();
    });
    startDialogService();
    createTray();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

function stopBackend() {
    jobNotices.configure({});
    appExiting = true;
    if (dialogSvc) { try { dialogSvc.close(); } catch (e) {} dialogSvc = null; }
    // Never kill a backend we did not start (it may belong to another instance).
    if (ownedServer && serverProc && !serverProc.killed) {
        try { serverProc.kill(); } catch (e) {}
    }
    serverProc = null;
    ownedServer = false;
}
// Hiding to the tray must not tear down the backend: window-all-closed only fires when
// the window is really destroyed, which now happens only on a genuine quit.
app.on('window-all-closed', () => {
    if (closeToTray && tray && !quitting) return;
    stopBackend();
    app.quit();
});
app.on('before-quit', event => {
    if (!quitting && deferDraftExit(event, true)) return;
    quitting = true;
    if (tray) { try { tray.destroy(); } catch (e) {} tray = null; }
    stopBackend();
});
process.on('exit', stopBackend);
