'use strict';
// Run with an unmodified development electron executable. No real SSH, user
// profiles, desktop packages or Java backends. Both windows stay hidden.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const http=require('node:http');
if(!process.versions.electron){
    require('node:test').test('native terminal windows',{skip:'Run this file with a development Electron executable'},()=>{});
    return;
}
const {app,BrowserWindow}=require('electron');
const root=path.resolve(__dirname,'..');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-popup-'));
app.setPath('userData',profile);
app.disableHardwareAcceleration();
const fixture=String.raw`
<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/vendor/xterm.css">
<script src="/vendor/xterm.js"></script><script src="/vendor/addon-fit.js"></script>
<script src="/interface/terminal.js"></script>
<body><div id="termTabs"></div><div id="termHolder" style="height:300px"></div>
<script>
const $=s=>document.querySelector(s),rdtLocale={text:s=>s},termTheme=()=>({background:'#fff',foreground:'#111'}),
      page='terminal',db={servers:[]},ops=[],toast=m=>ops.push(m);
for(const id of ['termState','termNew','termTile','termSplit','termPop','termContext','termZoomReset','termServer','termConnect',
    'termClose','termReconnect','termToFiles','termPasteBtn','termCopyCwd','termCwd','termCwdKind']){
    const n=document.createElement('div'); n.id=id; document.body.append(n);
}
async function rpc(action,arg){
    if(action==='ptyInput')ops.push([arg.server,arg.data]);
    if(action==='ptyClose')ops.push('closed');
    if(action==='ptyOpen')return {data:arg.server+' online\r\n'};
    return {alive:true,cwd:'/synthetic',server:arg.server};
}
newTerminal('first');newTerminal('second');
</script>`;
const server=http.createServer((req,res)=>{
    if(req.url==='/')return res.end(fixture);
    if(!['/vendor/xterm.css','/vendor/xterm.js','/vendor/addon-fit.js','/interface/terminal.js'].includes(req.url)){
        res.statusCode=404;return res.end();
    }
    res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');
    res.end(fs.readFileSync(path.join(root,'web',req.url)));
});
async function run(){
    const source=fs.readFileSync(path.join(root,'electron/main.js'),'utf8');
    const code=source.match(/^function bindTerminalWindows\([\s\S]+?^\}/m)?.[0];
    assert.ok(code);
    const bind=Function('return ('+code+')')();
    const owner=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,
        nodeIntegration:false,backgroundThrottling:false,preload:path.join(root,'electron/preload.js')}});
    const wc=owner.webContents,exec=s=>wc.executeJavaScript(s,true);
    // Reuse the production policy. The only test override is child visibility.
    const handler=wc.setWindowOpenHandler.bind(wc);
    wc.setWindowOpenHandler=fn=>handler(args=>{
        const answer=fn(args);
        if(answer.action==='allow')answer.overrideBrowserWindowOptions.show=false;
        return answer;
    });
    bind(owner,{openExternal:()=>assert.fail('unexpected browser request')});
    const wait=async condition=>{
        for(let i=0;i<120;i++){
            if(await exec(condition))return;
            await new Promise(r=>setTimeout(r,50));
        }
        throw Error(condition);
    };
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    await owner.loadURL('http://127.0.0.1:'+server.address().port+'/');
    await wait('terminalTabs.length===2&&terminalTabs.every(t=>t.ready)');
    assert.equal(await exec('window.open("about:blank","untrusted")===null'),true);
    const token=await exec('activeTerminal.session.terminalId');
    await exec('floatTerminal(activeTerminal);true');
    await wait('!!terminalTabs[1].floating?.win.document.querySelector(".xterm")');
    const child=BrowserWindow.getAllWindows().find(w=>w!==owner);
    assert.ok(child);
    const runChild=s=>child.webContents.executeJavaScript(s,true);
    assert.deepEqual(await runChild('[typeof require,typeof process,typeof window.rdtNative,!!document.querySelector("textarea")]'),['undefined','undefined','undefined',true]);
    assert.equal(await runChild('window.open("about:blank","another")===null'),true);
    await runChild('document.querySelector("textarea").focus();true');
    child.webContents.sendInputEvent({type:'char',keyCode:'z'});
    await exec('activeTerminal.screen.input("main",true);true');
    await wait('ops.length>=2');
    assert.deepEqual(await exec('ops.slice().sort()'),[['first','main'],['second','z']]);
    await runChild('document.querySelector("[data-term-dock]").click();true').catch(()=>{});
    await wait('!terminalTabs[1].floating&&activeTerminal.number===2');
    assert.equal(await exec('activeTerminal.session.terminalId'),token);
    assert.equal(await exec('activeTerminal.screen.buffer.active.getLine(0).translateToString(true)'),'second online');
    assert.equal(await exec('ops.includes("closed")'),false);
    await exec('floatTerminal(activeTerminal);true');
    await wait('!!terminalTabs[1].floating?.win.document.querySelector(".xterm")');
    const detached=BrowserWindow.getAllWindows().find(w=>w!==owner&&w!==child);
    assert.ok(detached);
    const closed=new Promise((resolve,reject)=>{
        const limit=setTimeout(()=>reject(Error('pop-out survived owner destruction')),3000);
        detached.once('closed',()=>{clearTimeout(limit);resolve();});
    });
    owner.destroy();
    await closed;
    console.log('PASS isolated Electron · two hidden windows / sandbox / real key / dock / PTY and buffer retained');
}
const done=code=>{server.close();app.exit(code);};
app.whenReady().then(run).then(()=>done(0),err=>{console.error(err);done(1);});
