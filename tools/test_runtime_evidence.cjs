'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const {readRuntimeEvidence,registerRuntimeEvidence}=require('../electron/runtime-evidence.js');

function fixture(t) {
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-runtime-evidence-'));
    const appDir=path.join(base,'resources','app'),root=path.join(appDir,'runtime');
    t.after(()=>{
        assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync(os.tmpdir()));
        assert.match(path.basename(base),/^mathpc-runtime-evidence-[\w-]+$/);
        fs.rmSync(base,{recursive:true});
    });
    const put=(name,data)=>{
        const file=path.join(base,name);
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,data);
        return file;
    };
    const main=put('resources/app/electron/main.js','first main');
    const pkg=put('resources/app/package.json',JSON.stringify({version:'1.2.3',extra:'private-account'}));
    const version=put('resources/app/runtime/VERSION','1.2.3\r\n');
    const page=put('resources/app/runtime/web/index.html','<title>应用</title>\r\n');
    const server=put('resources/app/runtime/build/cn/hpc/term/Server.class','server');
    const bridge=put('resources/app/runtime/build/cn/hpc/term/Bridge.class','bridge');
    const local=put('LOCAL-SOURCE-COMMIT.txt','b'.repeat(40)+'\n');
    const release=put('RELEASE-COMMIT.txt','A'.repeat(40)+'\r\n');
    const reply={app:'remotedrive-term',version:'1.2.3',serverSha256:hash('server'),
        bridgeSha256:hash('bridge'),pid:222,password:'private-account',extra:base};
    const env={appDir,root,platform:'win32',exe:path.join(base,'MatHPC-Workbench.exe'),
        app:{getVersion:()=>'1.2.3',isPackaged:true,getPath:key=>{
            assert.equal(key,'desktop');return path.join(base,'synthetic-desktop');
        }},shell:{readShortcutLink:()=>{throw Error('no shortcut expected');}},health:async()=>reply};
    return {base,main,pkg,version,page,server,bridge,local,release,reply,env};
}
function bind(env) {
    let read;
    registerRuntimeEvidence({...env,ipcMain:{handle:(name,fn)=>{
        assert.equal(name,'rdt-runtime-evidence');read=fn;
    }},isAppFrame:e=>e.owner});
    return read;
}
test('runtime: exact bytes, release marker separate from local, no extra metadata or paths',async t=>{
    const f=fixture(t),read=bind(f.env),receipt=await read({owner:true});
    assert.equal(receipt.nativeVersion,'1.2.3');
    assert.equal(receipt.backendVersion,'1.2.3');
    assert.equal(receipt.runtimeVersion,'1.2.3');
    assert.equal(receipt.packageVersion,'1.2.3');
    assert.equal(receipt.localCommit,'b'.repeat(40));
    assert.equal(receipt.releaseCommit,'a'.repeat(40));
    assert.equal(receipt.startupMainSha256,hash('first main'));
    assert.equal(receipt.mainSha256,receipt.startupMainSha256);
    assert.equal(receipt.indexSha256,hash(fs.readFileSync(f.page)));
    assert.equal(receipt.serverSha256,receipt.backendServerSha256);
    assert.equal(receipt.bridgeSha256,receipt.backendBridgeSha256);
    assert.doesNotMatch(JSON.stringify(receipt),/private-account|mathpc-runtime-evidence|pid|password/);
});
test('runtime: in-place same-version replacements are distinguishable from startup',async t=>{
    const f=fixture(t),read=bind(f.env);
    const before=await read({owner:true});
    for (const file of [f.main,f.server,f.bridge,f.page]) fs.writeFileSync(file,'other');
    const after=await read({owner:true});
    assert.equal(after.nativeVersion,before.nativeVersion);
    assert.equal(after.startupMainSha256,before.startupMainSha256);
    assert.notEqual(after.mainSha256,after.startupMainSha256);
    assert.notEqual(after.indexSha256,before.indexSha256);
    assert.notEqual(after.serverSha256,after.backendServerSha256);
    assert.notEqual(after.bridgeSha256,after.backendBridgeSha256);
});
test('runtime: invalid stamps, malformed health, wrong service, missing and oversized files become unknown',async t=>{
    const f=fixture(t);
    fs.writeFileSync(f.local,'../private-account');
    fs.writeFileSync(f.release,'0'.repeat(39));
    fs.writeFileSync(f.pkg,'{not JSON');
    fs.writeFileSync(f.version,'1.2.3\n'+' '.repeat(80));
    fs.unlinkSync(f.bridge);
    f.reply.app='other';
    const item=await readRuntimeEvidence(f.env);
    for (const k of ['localCommit','releaseCommit','packageVersion','runtimeVersion','bridgeSha256',
        'backendVersion','backendServerSha256','backendBridgeSha256']) assert.equal(item[k],'',k);
    f.reply.app='remotedrive-term';
    f.reply.version='private-account';
    f.reply.serverSha256='z'.repeat(64);
    const malformed=await readRuntimeEvidence(f.env);
    assert.equal(malformed.backendVersion,'');
    assert.equal(malformed.backendServerSha256,'');
    const offline=await readRuntimeEvidence({...f.env,health:async()=>{throw Error(f.base);}});
    assert.equal(offline.backendVersion,'');
    assert.equal(offline.mainSha256,hash('first main'));
    assert.doesNotMatch(JSON.stringify(offline),/private-account|mathpc-runtime-evidence/);
});
test('runtime: never accept renderer paths, stale windows or extra IPC arguments; coalesce checks',async t=>{
    const f=fixture(t);
    let calls=0,resolve;
    f.env.health=()=>new Promise(r=>{calls++;resolve=r;});
    const read=bind(f.env);
    assert.equal(await read({owner:false}),null);
    assert.equal(await read({owner:true},f.main),null);
    assert.equal(calls,0);
    const left={owner:true},first=read(left),second=read({owner:true});
    assert.equal(calls,1);
    left.owner=false;resolve(f.reply);
    assert.equal(await first,null);
    assert.equal((await second).backendVersion,'1.2.3');
});
test('runtime: unbundled builds do not inspect release roots or desktop links',async t=>{
    const f=fixture(t);
    let desktop=false;
    f.env.app.isPackaged=false;
    f.env.app.getPath=()=>{desktop=true;throw Error('unexpected desktop read');};
    const receipt=await readRuntimeEvidence(f.env);
    assert.equal(desktop,false);
    assert.equal(receipt.localCommit,'');
    assert.equal(receipt.releaseCommit,'');
    assert.equal(receipt.shortcut,'unknown');
});
