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
    const emit=names=>script(names.map(key=>({key,size:1,src:'sample'})),dir);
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
