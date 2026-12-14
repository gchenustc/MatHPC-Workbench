'use strict';
// Package the verified, configuration-free Windows desktop plus an app-local JRE.
// Only release inputs enter the manifest. Compiler, source archive and secrets stay outside.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'..');
const version=fs.readFileSync(path.join(ROOT,'VERSION'),'utf8').trim();
const jre={
    version:'21.0.13.1+2',
    file:'OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip',
    sha:'e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1',
    source:'OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz',
    sourceSha:'427e3eaec042f61c93258b5a42c86f3ddbad45a2ba95132dd4a3e3c07414bc8c'
};
const runtime='resources/app/runtime';
const digest=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const relative=f=>path.relative(ROOT,f).split(path.sep).join('/');
const text=f=>fs.readFileSync(f,'utf8').trim();
const safe=s=>{
    if(!s||/[\x00-\x1f"]|\$\{|\$\(/.test(s))throw Error('Unsupported path in NSIS input');
    return s;
};
function manifest(root,prefix=''){
    const files=[];
    const visit=(src,key)=>{
        const stat=fs.lstatSync(src);
        if(stat.isSymbolicLink()||!stat.isFile()&&!stat.isDirectory())throw Error('Refusing linked input '+key);
        if(key&&/(^|\/)(\.git|\.ssh|id_(rsa|ecdsa|ed25519|dsa)(\.pub)?|known_hosts(\.old)?|private-keys?|hpc-db\.json|\.env(\.[^/]+)?|LOCAL-(BUILD|SOURCE-COMMIT)\.txt|credentials?)(\/|$)|\.(pem|key|ppk|pfx|p12|dmp|log)$/i.test(key))
            throw Error('Private or unexpected file '+key);
        if(key.toLowerCase()===runtime+'/data'){
            assert(stat.isDirectory()&&fs.readdirSync(src).length===0,'Desktop data must be empty');
            return;
        }
        if(stat.isDirectory()){
            for(const name of fs.readdirSync(src).sort())visit(path.join(src,name),key?key+'/'+name:name);
        }else{
            safe(key);
            assert(!key.includes('\\')&&!key.split('/').includes('..')&&!key.includes(':')&&!path.isAbsolute(key),'Invalid relative name');
            files.push({src,key,size:stat.size});
        }
    };
    visit(root,prefix);
    return files;
}
function script(files,folder){
    assert(files.length,'Empty package');
    const dirs=new Set(),names=new Set();
    for(const {key,src} of files){
        // The generated install AND uninstall macros must never own mutable
        // folders, even if a future builder passes files without manifest().
        const name=key.toLowerCase();
        assert(!/^(?:resources\/app\/)?(?:user[ -]?data|data|profiles?|projects?)(?:\/|$)/.test(name),
            'User data in installer payload: '+key);
        if(name.startsWith(runtime+'/')){
            const part=name.slice(runtime.length+1);
            assert(part==='version'||/^(?:build|lib|web|jre)\//.test(part),'Unmanaged runtime file: '+key);
        }
        assert.equal(path.basename(src),path.posix.basename(key),'NSIS source name does not match destination');
        assert(key.split('/').every(k=>k&&k!=='.'&&k!=='..'&&!/[\\:*?"<>|]|[ .]$/.test(k)),'Invalid component in '+key);
        assert(!names.has(key.toLowerCase()),'Duplicate file '+key);
        names.add(key.toLowerCase());
        let dir=path.posix.dirname(key);
        while(dir!=='.'){dirs.add(dir);dir=path.posix.dirname(dir);}
    }
    // File reads a compile-time path. Runtime strings must escape '$' in Java inner classes.
    const dest=n=>n==='.'?'$INSTDIR':'$INSTDIR\\'+safe(n).replaceAll('/','\\').replaceAll('$',()=>'$$');
    const orderedDirs=[...dirs].sort((a,b)=>a.split('/').length-b.split('/').length);
    const longest=Math.max(...files.map(f=>f.key.length));
    assert(longest<240,'Package path too long');
    // Directly generated from the exact NSIS payload, not from a mutable
    // directory scan on the client. Metadata files are handled separately.
    const inventory='.mathpc-program-v1.json';
    for(const reserved of [inventory,'.mathpc-install.ini','uninstall.exe'])
        assert(!names.has(reserved),'Reserved setup path: '+reserved);
    fs.writeFileSync(path.join(folder,inventory),JSON.stringify({
        protocol:1,product:'MatHPC-Workbench',version,
        files:files.map(({key,src,size})=>({path:key,size,sha256:digest(src)}))
    }));
    const lines=[
        '!define PROGRAM_LIST "'+inventory+'"',
        '!define APP_VERSION "'+version+'"',
        '!define APP_ICON "'+safe(path.join(ROOT,'web','interface','mathpc.ico'))+'"',
        '!define SIZE_KIB '+Math.ceil(files.reduce((n,f)=>n+f.size,0)/1024),
        '!define MAX_FOLDER '+(245-longest),
        '!macro CheckDestinations'
    ];
    // Check parents first, including the data directory that setup never populates.
    for(const key of [...orderedDirs,runtime+'/data',...files.map(f=>f.key),'Uninstall.exe','.mathpc-install.ini',inventory])
        lines.push('  !insertmacro CheckLink "'+dest(key)+'"');
    lines.push('!macroend','!macro InstallFiles');
    let prev;
    for(const {src,key} of files){
        const dir=path.posix.dirname(key);
        if(prev!==dir){lines.push('  SetOutPath "'+dest(dir)+'"');prev=dir;}
        lines.push('  File "'+safe(src)+'"');
    }
    lines.push('!macroend','!macro RemoveFiles');
    for(const {key} of files)lines.push('  Delete "'+dest(key)+'"');
    for(const d of [runtime+'/data',...orderedDirs.reverse()])lines.push('  RMDir "'+dest(d)+'"');
    lines.push('!macroend','');
    fs.writeFileSync(path.join(folder,'payload.nsh'),'\ufeff'+lines.join('\r\n'));
}
function build(){
    assert.equal(process.platform,'win32','Build the Windows installer on Windows');
    assert(/^\d+\.\d+\.\d+$/.test(version));
    assert(!process.env.RDT_DATA,'Unset RDT_DATA for releases');
    const desktop=path.resolve(process.env.RDT_PACKAGE_OUT||path.join(ROOT,'build-desktop'));
    const output=path.resolve(process.env.RDT_INSTALLER_OUT||path.join(ROOT,'dist'));
    const tool=process.env.RDT_MAKENSIS||'makensis.exe';
    const archive=path.resolve(process.env.RDT_JRE_ARCHIVE||path.join(output,jre.file));
    const source=path.join(path.dirname(archive),jre.source);
    const git=args=>execFileSync('git',args,{cwd:ROOT,encoding:'utf8',windowsHide:true}).trim();
    const revision=git(['rev-parse','HEAD']);
    assert(!git(['status','--porcelain']),'Commit source changes before packaging');
    assert(/^build-desktop(?:-[\w-]+)?$/.test(relative(desktop)),'Unexpected package directory');
    assert.equal(text(path.join(desktop,'RELEASE-COMMIT.txt')),revision,'Wrong source revision');
    assert.equal(text(path.join(desktop,runtime,'VERSION')),version,'Wrong release version');
    assert.equal(JSON.parse(text(path.join(desktop,'resources/app/package.json'))).version,version);
    assert(fs.statSync(path.join(desktop,'MatHPC-Workbench.exe')).isFile(),'Missing launcher');
    assert(fs.statSync(path.join(desktop,runtime,'data')).isDirectory());
    assert(!fs.existsSync(path.join(desktop,runtime,'jre')),'Portable package must use the external Java runtime');
    assert(!output.toLowerCase().startsWith(desktop.toLowerCase()+path.sep)&&output.toLowerCase()!==desktop.toLowerCase());
    const name='MatHPC-Workbench-'+version+'-Windows-x64-Setup.exe';
    const artifact=path.join(output,name);
    if(fs.existsSync(artifact))throw Error('Use a clean output folder. The installer already exists.');
    assert.equal(digest(archive),jre.sha,'Unexpected Temurin archive');
    assert.equal(digest(source),jre.sourceSha,'The matching Temurin source archive is required for the release');
    const base=manifest(desktop);
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-setup-'));
    try{
        const run=(exe,args)=>execFileSync(exe,args,{cwd:temp,windowsHide:true,stdio:'inherit'});
        // Use fixed code with path values in the child environment, independent of execution policy.
        execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
            "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:RDT_SETUP_ARCHIVE, $env:RDT_SETUP_TEMP)"],
            {cwd:temp,windowsHide:true,stdio:'inherit',env:{...process.env,RDT_SETUP_ARCHIVE:archive,RDT_SETUP_TEMP:temp}});
        const jreRoot=path.join(temp,'jdk-'+jre.version+'-jre');
        const meta=text(path.join(jreRoot,'release'));
        assert(meta.includes('IMPLEMENTOR_VERSION="Temurin-'+jre.version+'"')&&meta.includes('OS_ARCH="x86_64"'));
        const files=[...base,...manifest(jreRoot,runtime+'/jre')];
        for(const name of ['bin/java.exe','NOTICE','legal/java.base/LICENSE'])
            assert(files.some(f=>f.key===runtime+'/jre/'+name),'Missing Java component '+name);
        fs.copyFileSync(path.join(ROOT,'tools','windows-installer.nsi'),path.join(temp,'windows-installer.nsi'));
        script(files,temp);
        run(tool,['/V2','/WX','/INPUTCHARSET','UTF8','windows-installer.nsi']);
        fs.mkdirSync(output,{recursive:true});
        fs.copyFileSync(path.join(temp,'MatHPC-x64.exe'),artifact,fs.constants.COPYFILE_EXCL);
        fs.writeFileSync(artifact+'.sha256',digest(artifact)+'  '+name+'\n',{flag:'wx'});
        const sourceCopy=path.join(output,jre.source);
        if(path.resolve(source)!==path.resolve(sourceCopy)&&!fs.existsSync(sourceCopy))
            fs.copyFileSync(source,sourceCopy,fs.constants.COPYFILE_EXCL);
        assert.equal(digest(sourceCopy),jre.sourceSha);
        const check=jre.sourceSha+'  '+jre.source+'\n';
        if(!fs.existsSync(sourceCopy+'.sha256'))fs.writeFileSync(sourceCopy+'.sha256',check,{flag:'wx'});
        assert.equal(text(sourceCopy+'.sha256'),check.trim());
        console.log('Setup',name,'from',revision,'including',files.length,'files. SHA-256',digest(artifact));
    }finally{
        if(path.dirname(temp)===path.resolve(os.tmpdir())&&path.basename(temp).startsWith('mathpc-setup-')&&!fs.lstatSync(temp).isSymbolicLink())
            fs.rmSync(temp,{force:true,recursive:true,maxRetries:5});
    }
}
if(require.main===module)build();
module.exports={jre,manifest,script};
