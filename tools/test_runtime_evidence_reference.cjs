'use strict';
// Exercise only the packaged evidence reader. All paths, shell responses,
// versions, executable and class bytes belong to a private synthetic tree.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {readRuntimeEvidence}=require('../electron/runtime-evidence.js');
const hash=data=>createHash('sha256').update(data).digest('hex');
const winOnly={skip:process.platform!=='win32'};

function evidenceFixture(t) {
    const temporary=fs.realpathSync(os.tmpdir());
    const sandbox=fs.mkdtempSync(path.join(temporary,'mathpc-evidence-reference-'));
    t.after(()=>{
        assert.equal(path.dirname(fs.realpathSync(sandbox)),temporary);
        assert.match(path.basename(sandbox),/^mathpc-evidence-reference-[\w-]{6}$/);
        fs.rmSync(sandbox,{recursive:true,force:true});
    });
    const bin=path.join(sandbox,'offline fixture'),desktop=path.join(sandbox,'fake desktop');
    const appDir=path.join(bin,'resources','app'),root=path.join(appDir,'runtime');
    const write=(file,body)=>{
        assert.ok(file.startsWith(sandbox+path.sep));
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,body,{flag:'wx'});return file;
    };
    const q={links:new Map(),reads:[],bin,desktop,appDir,root,write};
    fs.mkdirSync(desktop);
    const exe=q.exe=write(path.join(bin,'MatHPC-Workbench.exe'),'placeholder-not-an-executable');
    q.index=write(path.join(root,'web','index.html'),'<p>测试 Ω</p>\r\n');
    q.main=write(path.join(appDir,'electron','main.js'),'// synthetic entry, version A\n');
    q.bridge=write(path.join(root,'build','cn','hpc','term','Bridge.class'),Buffer.from([0,0,128,255,0,1]));
    q.server=write(path.join(root,'build','cn','hpc','term','Server.class'),Buffer.from([0,0,128,255,0,2]));
    write(path.join(appDir,'package.json'),JSON.stringify({name:'remotedrive-term',main:'electron/main.js',version:'7.1.2'}));
    write(path.join(root,'VERSION'),'7.1.3\r\n');
    write(path.join(bin,'LOCAL-SOURCE-COMMIT.txt'),'a'.repeat(40)+'\r\n');
    write(path.join(bin,'RELEASE-COMMIT.txt'),'b'.repeat(40)+'\n');
    const app={isPackaged:true,getVersion:()=>'7.1.1',getPath:key=>{
        assert.equal(key,'desktop');return desktop;
    }};
    const shell={readShortcutLink:file=>{
        q.reads.push(file);assert.equal(path.dirname(file),desktop);
        const link=q.links.get(path.basename(file));
        if (!link)throw Error('unknown shortcut');
        return link;
    }};
    q.link=(installed,record)=>{
        const name='MatHPC Workbench'+(installed?' (Installed)':'')+'.lnk';
        if(!q.links.has(name))write(path.join(desktop,name),'synthetic shortcut marker');
        q.links.set(name,record);
    };
    q.health={app:'remotedrive-term',version:'7.1.4',serverSha256:'c'.repeat(64),bridgeSha256:'d'.repeat(64)};
    const startupMainSha256=hash(fs.readFileSync(q.main));
    q.inspect=()=>readRuntimeEvidence({app,appDir,root,exe,shell,platform:'win32',startupMainSha256,health:async()=>q.health});
    return q;
}

test('version evidence is independent: four versions, binary SHA, template bytes and launch entry',winOnly,async t=>{
    const q=evidenceFixture(t);
    const before=hash(fs.readFileSync(q.main));
    fs.writeFileSync(q.main,'// synthetic entry, version B\n');
    const e=await q.inspect();
    assert.deepEqual([e.nativeVersion,e.packageVersion,e.runtimeVersion,e.backendVersion],['7.1.1','7.1.2','7.1.3','7.1.4']);
    assert.equal(e.startupMainSha256,before);
    for(const k of ['main','index','server','bridge'])assert.equal(e[k+'Sha256'],hash(fs.readFileSync(q[k])));
    assert.notEqual(e.serverSha256,e.backendServerSha256);
    assert.notEqual(e.bridgeSha256,e.backendBridgeSha256);
    assert.equal(e.backendServerSha256,q.health.serverSha256);
    assert.equal(e.backendBridgeSha256,q.health.bridgeSha256);
    assert.equal(e.localCommit,'a'.repeat(40));assert.equal(e.releaseCommit,'b'.repeat(40));
    assert.deepEqual([e.shortcut,e.installedShortcut],['missing','missing']);
    assert.ok(!JSON.stringify(e).includes('offline fixture')&&!JSON.stringify(e).includes('fake desktop'));
});

test('case-insensitive full target path, not basename: two shortcut slots examined independently',winOnly,async t=>{
    const q=evidenceFixture(t);
    const alternate=q.write(path.join(q.desktop,'not the install',path.basename(q.exe)),'different synthetic file');
    q.link(false,{target:q.exe.toUpperCase(),args:''});
    q.link(true,{target:alternate,args:''});
    const a=await q.inspect();
    assert.deepEqual([a.shortcut,a.installedShortcut],['same','different']);
    assert.equal(new Set(q.reads).size,2);
    q.link(false,{target:alternate,args:''});
    q.link(true,{target:q.exe,args:''});
    const b=await q.inspect();
    assert.deepEqual([b.shortcut,b.installedShortcut],['different','same']);
    assert.doesNotMatch(JSON.stringify(b),/not the install|offline fixture|fake desktop/);
});

test('no path inference from relative targets or arguments; malformed commit is not reflected',winOnly,async t=>{
    const q=evidenceFixture(t);
    q.link(false,{target:q.exe,args:'--synthetic'});
    q.link(true,{target:'MatHPC-Workbench.exe',args:''});
    fs.writeFileSync(path.join(q.bin,'LOCAL-SOURCE-COMMIT.txt'),'a'.repeat(40)+'\nprivate-marker');
    const a=await q.inspect();
    assert.deepEqual([a.shortcut,a.installedShortcut],['unknown','unknown']);
    assert.ok(!a.localCommit);
    assert.equal(a.releaseCommit,'b'.repeat(40));
    assert.doesNotMatch(JSON.stringify(a),/private-marker|--synthetic|fake desktop/);
});
