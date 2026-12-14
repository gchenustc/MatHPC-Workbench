'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {script,manifest}=require('./build_installer.js');
function temporary(t) {
    const d=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-manifest-'));
    t.after(()=>{if(path.dirname(d)===path.resolve(os.tmpdir())&&!fs.lstatSync(d).isSymbolicLink())fs.rmSync(d,{recursive:true,force:true});});
    return d;
}
test('installer rejects user settings, connection material and local build markers',t=>{
    const dir=temporary(t),data='resources/app/runtime/data';
    fs.mkdirSync(path.join(dir,data),{recursive:true});
    assert.deepEqual(manifest(dir),[]);
    for(const key of [data+'/prefs.json','.env.local','id_rsa.pub','known_hosts','secrets.p12','LOCAL-SOURCE-COMMIT.txt','trace.log','hpc-db.json']){
        const file=path.join(dir,key);
        fs.writeFileSync(file,'test');
        assert.throws(()=>manifest(dir),/Private|empty/);
        fs.unlinkSync(file);
    }
});
test('installer preserves Java inner-class names, checks parents first and removes children first',t=>{
    const dir=temporary(t),base=path.join(dir,'tree'),leaf=path.join(base,'resources','app','runtime','build','cn','term');
    fs.mkdirSync(leaf,{recursive:true});
    fs.writeFileSync(path.join(leaf,'Bridge$1.class'),'bytes');
    fs.writeFileSync(path.join(base,'使用手册.md'),'test');
    script(manifest(base),dir);
    const text=fs.readFileSync(path.join(dir,'payload.nsh'),'utf8');
    assert.ok(text.includes('Bridge$$1.class"'));
    assert.ok(text.includes('Bridge$1.class"'));
    const parent='\\runtime\\build',child=parent+'\\cn\\term';
    for(const op of ['CheckLink','RMDir']){
        const a=text.indexOf(op+' "$INSTDIR\\resources\\app'+parent+'"');
        const b=text.indexOf(op+' "$INSTDIR\\resources\\app'+child+'"');
        assert.ok(a>0&&b>0);
        assert.equal(a<b,op==='CheckLink');
    }
    assert.doesNotMatch(text,/RMDir\s+\/r|Delete.*(?:\\data\\|\*)/i);
});
test('installer refuses empty, ambiguous or escaping manifest paths',t=>{
    const dir=temporary(t);
    const emit=names=>script(names.map(key=>({key,size:1,src:path.basename(key)})),dir);
    for(const names of [[],['a','A'],['x/../file'],['/abs'],['c:\\abs'],['bad.'],['x\ncommand'],['x*'],['\u0024{macro}']]){
        assert.throws(()=>emit(names));
    }
});
test('installer keeps per-user registration and separate portable data',()=>{
    const nsis=fs.readFileSync(path.join(__dirname,'windows-installer.nsi'),'utf8');
    assert.match(nsis,/RequestExecutionLevel user/);
    assert.match(nsis,/SetShellVarContext current/);
    assert.match(nsis,/MatHPC Workbench \(Installed\)\.lnk/);
    assert.match(nsis,/CheckIdle.*jvm\.dll/);
    assert.doesNotMatch(nsis,/\bHKLM\b|RMDir\s+\/r\b|Delete\s+.*\\data\\|taskkill/i);
});

test('release overlay owns only program files: data, profiles and selected projects survive',t=>{
    const temp=temporary(t),root=path.join(temp,'payload');
    const programs=['resources/app/runtime/web/index.html','resources/app/runtime/lib/demo.jar',
        'resources/app/runtime/build/App.class','resources/app/runtime/VERSION','resources/app/electron/update-release.js'];
    const user=['resources/app/runtime/data/hpc-db.json','resources/app/runtime/data/artifacts/session',
        'resources/app/runtime/data/keys/demo','profiles/default/prefs','projects/simulation/POSCAR'];
    const installed=new Map(user.map(key=>[key,'untouched']));
    for(const key of programs){
        const dest=path.join(root,key);
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.writeFileSync(dest,'new build');
        installed.set(key,'old build');
    }
    script(manifest(root),temp);
    const payload=fs.readFileSync(path.join(temp,'payload.nsh'),'utf8');
    let dir='';
    for(const line of payload.split(/\r?\n/)){
        const out=/^  SetOutPath "\$INSTDIR\\([^"]+)"$/.exec(line);
        if(out)dir=out[1].replaceAll('\\','/');
        const source=/^  File "([^"]+)"$/.exec(line);
        if(source)installed.set(dir+'/'+path.basename(source[1]),fs.readFileSync(source[1],'utf8'));
    }
    for(const key of programs)assert.equal(installed.get(key),'new build');
    for(const key of user)assert.equal(installed.get(key),'untouched');
    for(const [,file] of payload.matchAll(/  Delete "\$INSTDIR\\([^"]+)"/g))installed.delete(file.replaceAll('\\','/'));
    assert.deepEqual([...installed],user.map(key=>[key,'untouched']));
    for(const key of [...user,'RESOURCES/APP/RUNTIME/DaTA/example','resources/app/userData/cache','resources/app/runtime/projects/test']){
        assert.throws(()=>script([{key,src:path.basename(key),size:1}],temp),/User data|Unmanaged runtime/);
    }
});
test('restart wording appears only on completion and launch is opt-in',()=>{
    const nsis=fs.readFileSync(path.join(__dirname,'windows-installer.nsi'),'utf8');
    assert.match(nsis,/MUI_FINISHPAGE_TEXT "\$FinishText"/);
    assert.match(nsis,/MUI_FINISHPAGE_RUN_NOTCHECKED/);
    assert.match(nsis,/LangString UpgradeFinished.*Please restart/);
    assert.match(nsis,/LangString UpgradeFinished.*重新启动/);
    assert.match(nsis,/\$0 == "Installed"\s+StrCpy \$FinishText "\$\(UpgradeFinished\)"/);
    const desktop=fs.readFileSync(path.join(__dirname,'build_desktop.js'),'utf8');
    assert.match(desktop,/name: 'remotedrive-term'/);
    assert.match(desktop,/fs\.readdirSync\(priorData\)\.length[\s\S]*throw new Error[\s\S]*rm\(OUT\)/);
});
