'use strict';
// Exercise the production launch gate and window routing without a real
// profile, GUI, service or process API. No IPC handlers are installed here.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8').replace(/\r\n/g,'\n');
function block(start,end){
    const i=source.indexOf(start),j=source.indexOf(end,i+start.length);
    assert.ok(i>=0&&j>i,'desktop marker: '+start);
    return source.slice(i,j);
}
const launch=block('function showWindow()', 'function createTray()')+
    block('if (!app.requestSingleInstanceLock()) {','    Menu.setApplicationMenu(null);')+
    block('    await replaceStaleBackend();','function stopBackend()');

function desktop(owner){
    const calls=[],app=new EventEmitter();
    let ready,bound;
    const started=new Promise(resolve=>ready=resolve);
    const listening=new Promise(resolve=>bound=resolve);
    app.requestSingleInstanceLock=()=>{calls.push('lock');return owner;};
    app.quit=()=>calls.push('quit');
    app.whenReady=()=>{calls.push('wait');return started;};
    const ctx={app,quitting:false,appExiting:false,mainWindow:null,
        replaceStaleBackend:async()=>calls.push('check'),
        portAlive:async()=>false,
        startBackend:()=>calls.push('start'),
        waitForServer:()=>listening,
        createWindow:()=>{
            calls.push('create');
            ctx.mainWindow={minimized:false,
                isMinimized(){return this.minimized;},
                restore(){this.minimized=false;calls.push('restore');},
                show(){calls.push('show');},focus(){calls.push('focus');}};
        },
        startDialogService:()=>calls.push('dialogs'),createTray:()=>calls.push('tray')};
    const done=vm.runInNewContext(launch,ctx);
    return {calls,ready,bound,done,ctx,again:()=>app.emit('second-instance')};
}
test('a second process exits before ready, Java, tray, or a new window',()=>{
    const d=desktop(false);
    d.again();
    assert.deepEqual(d.calls,['lock','quit']);
});
test('a duplicate during startup does not open a premature window or a second server',async()=>{
    const d=desktop(true);
    d.again();d.ready();
    await new Promise(resolve=>setImmediate(resolve));
    d.again();
    assert.deepEqual(d.calls,['lock','wait','check','start']);
    d.bound();await d.done;
    assert.deepEqual(d.calls.slice(4),['create','dialogs','tray']);
});
test('a relaunch raises the original main window, but never during shutdown',async()=>{
    const d=desktop(true);
    d.ready();d.bound();await d.done;
    const first=d.ctx.mainWindow;
    d.calls.length=0;
    d.again();
    first.minimized=true;d.again();
    assert.equal(d.ctx.mainWindow,first);
    assert.deepEqual(d.calls,['show','focus','restore','show','focus']);
    d.calls.length=0;
    d.ctx.quitting=true;d.again();
    d.ctx.quitting=false;d.ctx.appExiting=true;d.again();
    assert.deepEqual(d.calls,[]);
});
