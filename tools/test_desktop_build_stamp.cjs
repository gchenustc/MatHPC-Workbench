'use strict';
// Exercise real Server.buildStamp and the desktop's production comparison.
// No Electron, service, user profile or production process is started.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const classes=path.join(root,'src','cn','hpc','term');
function jdk(program,args,cwd){
    const suffix=process.platform==='win32'?'.exe':'';
    const bundled=process.env.JAVA_HOME&&path.join(process.env.JAVA_HOME,'bin',program+suffix);
    const command=bundled&&fs.existsSync(bundled)?bundled:program+suffix;
    const r=spawnSync(command,args,{cwd,encoding:'utf8',windowsHide:true,timeout:90000});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stderr);return r.stdout.trim();
}
const probe=[
    'import cn.hpc.term.Server;',
    'import java.nio.file.*;',
    'import java.nio.file.attribute.FileTime;',
    'import java.time.Instant;',
    'public class StampProbe {',
    '  public static void main(String[] args) throws Exception {',
    '    Path page=Paths.get("web","index.html"), leaf=Paths.get("build","cn","hpc","term","Server.class");',
    '    Path latest=args[0].equals("page") ? page : leaf;',
    '    Instant t=Instant.ofEpochMilli(4070908800000L);',
    '    Files.setLastModifiedTime(page, FileTime.from(t.minusSeconds(1)));',
    '    Files.setLastModifiedTime(leaf, FileTime.from(t.minusSeconds(1)));',
    '    Files.setLastModifiedTime(latest, FileTime.from(t.plusNanos(Long.parseLong(args[1]))));',
    '    System.out.println(Server.buildStamp(page.getParent()));',
    '  }',
    '}'
].join('\n');

test('desktop: same-build fast path matches Java for fractional milliseconds on HTML and compiled classes',async t=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-stamp-'));
    t.after(()=>{
        assert.equal(path.dirname(fs.realpathSync(temp)),fs.realpathSync(os.tmpdir()));
        assert.match(path.basename(temp),/^mathpc-stamp-[\w-]{6}$/);
        fs.rmSync(temp,{recursive:true});
    });
    fs.mkdirSync(path.join(temp,'web'));
    fs.writeFileSync(path.join(temp,'web','index.html'),'<title>Fixture</title>');
    fs.writeFileSync(path.join(temp,'StampProbe.java'),probe);
    const lib=path.join(root,'lib','*');
    const sources=fs.readdirSync(classes).filter(s=>s.endsWith('.java')).map(s=>path.join(classes,s));
    jdk('javac',['-encoding','UTF-8','--release','11','-cp',lib,'-d','build',...sources,'StampProbe.java'],temp);

    const main=fs.readFileSync(path.join(root,'electron','main.js'),'utf8');
    const head=main.indexOf('function diskBuildStamp()'),end=main.indexOf('function javaExecutable()',head);
    assert.ok(head>0&&end>head);
    let health;
    // No process or network APIs are supplied. Reaching the replacement branch is a failure.
    const api=vm.runInNewContext(main.slice(head,end)+'\n({diskBuildStamp,replaceStaleBackend})',{
        ROOT:temp,fs,path,backendHealth:async()=>health,
        console:{log:()=>assert.fail('identical application was classified as stale')}
    });
    let fractional=false;
    const cases=[['page',0],['page',500000],['class',857700],['class',999900]];
    for (const [item,ns] of cases) {
        const stamp=jdk('java',['-Duser.home='+temp,'-Djava.io.tmpdir='+temp,'-cp','build'+path.delimiter+lib,
            'StampProbe',item,String(ns)],temp);
        const current=item==='page'?'web/index.html':'build/cn/hpc/term/Server.class';
        const actual=fs.statSync(path.join(temp,current),{bigint:true}).mtimeNs;
        if(actual%1000000n>=500000n)fractional=true;
        assert.ok(stamp.endsWith('-'+String(actual/1000000n)),stamp);
        assert.equal(api.diskBuildStamp(),stamp,item+' · '+ns+' ns');
        health={app:'remotedrive-term',build:stamp};
        assert.equal(await api.replaceStaleBackend(),false);
    }
    if(!fractional)t.diagnostic('Temporary filesystem truncated submillisecond timestamps.');
});
