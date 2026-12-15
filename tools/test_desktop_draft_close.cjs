'use strict';
// Native event wiring, with an isolated JS context for the real renderer
// predicate. No user data, OS dialogs, server, filesystem writes or Electron.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=k=>fs.readFileSync(path.join(__dirname,'..',k),'utf8').replace(/\r\n/g,'\n');
function block(s,start,end){
    const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a,start);
    return s.slice(a,b);
}
const main=read('electron/main.js'),html=read('web/index.html');
const wiring=block(main,'let checkingDraft = null;', 'function createWindow()')+
    block(main,"mainWindow.on('close',", "mainWindow.on('closed',")+
    block(main,"app.on('before-quit',", "process.on('exit',");
const frameCheck=block(html,'function hasUnsavedGeneratedStructure()', 'function leaveStructure(');
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
    const win=new EventEmitter(),app=new EventEmitter(),events=[],dialogs=[];
    const state={transient:true,unmount:{currentFrame:()=>data.frame}};
    const data={frame:{id:1},choice:0,session:state};
    const renderer=vm.createContext({get structureSession(){return data.session;}});
    vm.runInContext(frameCheck,renderer);
    function send(target,event){
        let cancelled=false;
        target.emit(event,{preventDefault(){cancelled=true;}});
        if(!cancelled)events.push(event);
    }
    const context={mainWindow:win,app,PORT:56789,appExiting:false,quitting:false,
        closeToTray:false,tray:{destroy(){events.push('tray-destroy');}},
        saveText:(_,en)=>en,dialog:{showMessageBoxSync(owner,options){
            assert.equal(owner,win);
            dialogs.push(options);
            return data.choice;
        }},stopBackend(){events.push('stop');},
        showWindow(){events.push('raise');},setTimeout,clearTimeout};
    win.isDestroyed=()=>false;
    win.isVisible=()=>false;
    win.hide=()=>events.push('hide');
    win.close=()=>send(win,'close');
    win.webContents={isCrashed:()=>false,getURL:()=>'http://127.0.0.1:56789/',
        executeJavaScript:async expr=>vm.runInContext(expr,renderer)};
    app.quit=()=>send(app,'before-quit');
    vm.runInNewContext(wiring,context);
    return {context,app,win,data,dialogs,events};
}
test('hide-to-tray does not ask; repeated close collapses to one cancel, then one discard',async()=>{
    const {context,win,data,dialogs,events}=fixture();
    context.closeToTray=true;
    win.close();await tick();
    assert.deepEqual(events,['hide']);assert.equal(dialogs.length,0);
    context.closeToTray=false;
    win.close();win.close();await tick();
    assert.deepEqual(events,['hide','raise']);
    assert.equal(dialogs.length,1);
    assert.equal(dialogs[0].cancelId,0);assert.equal(dialogs[0].defaultId,0);
    assert.deepEqual([...dialogs[0].buttons],['Cancel','Discard and close']);
    data.choice=1;win.close();await tick();
    assert.equal(dialogs.length,2);
    assert.deepEqual(events,['hide','raise','raise','close']);
});
test('quit cancellation precedes shutting down the tray, child windows and owned backend',async()=>{
    const {app,data,dialogs,events,context}=fixture();
    app.quit();app.quit();await tick();
    assert.equal(dialogs.length,1);
    assert.equal(dialogs[0].buttons[1],'Discard and quit');
    assert.deepEqual(events,['raise']);assert.equal(context.quitting,false);
    data.choice=1;app.quit();await tick();
    assert.equal(dialogs.length,2);
    assert.deepEqual(events,['raise','raise','tray-destroy','stop','before-quit']);
    assert.equal(context.quitting,true);
});
test('ordinary pages and the exported frame pass; new edits and incomplete frames do not',async()=>{
    for(const kind of ['no-session','not-transient','saved','edited','incomplete']){
        const {win,data,events,dialogs}=fixture();
        data.session.savedFrame=data.frame;
        if(kind==='no-session')data.session=null;
        if(kind==='not-transient'){data.session.transient=false;data.frame={id:2};}
        if(kind==='edited')data.frame={id:2};
        if(kind==='incomplete')data.frame=null;
        win.close();await tick();
        const ask=kind==='edited'||kind==='incomplete';
        assert.equal(dialogs.length,Number(ask),kind);
        assert.deepEqual(events,ask?['raise']:['close'],kind);
    }
});
test('failure to check does not silently exit; late results cannot close a replacement',async()=>{
    const {win,app,dialogs,events,context}=fixture();
    win.webContents.executeJavaScript=async()=>{throw Error('Not ready');};
    app.quit();await tick();
    assert.equal(dialogs.length,1);assert.match(dialogs[0].message,/Unable to verify/);
    win.webContents.executeJavaScript=async()=>false;
    app.quit();context.mainWindow=new EventEmitter();await tick();
    assert.deepEqual(events,['raise']);
});
