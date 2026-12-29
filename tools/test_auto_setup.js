'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const os=require('node:os');
const {execFileSync,spawnSync}=require('node:child_process');
const {script}=require('./build_installer');
const source=fs.readFileSync(path.join(__dirname,'windows-installer.nsi'),'utf8');
const inventory='.mathpc-program-v1.json';

function workspace(t){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'MatHPC-Workbench-'));
    t.after(()=>{
        if(path.dirname(root)!==path.resolve(os.tmpdir())||!path.basename(root).startsWith('MatHPC-Workbench-')||
           fs.lstatSync(root).isSymbolicLink())throw Error('not a fixture');
        fs.rmSync(root,{recursive:true,force:true});
    });
    return root;
}
function payload(temp) {
    const data=Buffer.from('isolated test'),src=path.join(temp,'index.html');
    fs.writeFileSync(src,data);
    const item={src,key:'resources/app/runtime/web/index.html',size:data.length};
    script([item],temp);
    return item;
}
test('verified payload inventory excludes mutable state and reserved metadata',t=>{
    const folder=workspace(t),item=payload(folder);
    const list=JSON.parse(fs.readFileSync(path.join(folder,inventory),'utf8'));
    assert.equal(list.protocol,1);
    assert.equal(list.product,'MatHPC-Workbench');
    assert.deepEqual(list.files,[{path:item.key,size:item.size,
        sha256:crypto.createHash('sha256').update(fs.readFileSync(item.src)).digest('hex')}]);
    for(const key of [inventory,'.mathpc-install.ini','Uninstall.exe','resources/app/runtime/data/test','resources/app/runtime/projects/POSCAR'])
        assert.throws(()=>script([{key,src:path.basename(key),size:0}],folder),/Reserved|Unmanaged/);
});
test('one-click setup is separate from interactive setup and requires installed ownership',()=>{
    const init=source.slice(source.indexOf('Function .onInit'),source.indexOf('Function CheckFolder'));
    assert.match(init,/IfSilent[\s\S]*\/S \/MATHPC-MANIFEST[\s\S]*\/S \/MATHPC-UPDATE/);
    assert.match(init,/upgrade:\s+StrCmp "\$0" "" invalid\s+StrCmp "\$0" "\$INSTDIR"/);
    assert.match(source,/\$\{VersionCompare\} "\$\{APP_VERSION\}" "\$1" \$3/);
    assert.match(source,/ReadINIStr.*"Owner"\s+StrCmp.*\$\{SID\}/);
    assert.match(source,/StrCmp "\$UpdateMode" "upgrade" done\s+CreateDirectory "\$\{MENU\}"/);
    for(const exit of [20,21,22,23])assert.ok(source.includes('SetErrorLevel '+exit));
    assert.doesNotMatch(source,/RMDir\s+\/r|taskkill|ExecWait|Delete\s+.*\\data\\/i);
});
const compiler=process.env.RDT_TEST_MAKENSIS;
test('compile production installer with a synthetic file and exercise only a read-only NSIS guard harness',{
    skip:!compiler||process.platform!=='win32'
},t=>{
    const folder=workspace(t);
    payload(folder);
    function compile(code){
        fs.writeFileSync(path.join(folder,'windows-installer.nsi'),code);
        execFileSync(compiler,['/V2','/WX','/INPUTCHARSET','UTF8','windows-installer.nsi'],{
            cwd:folder,windowsHide:true,stdio:'inherit'
        });
    }
    compile(source); // Build check only. Never run the production installer.
    const target=path.join(folder,'mock installation');
    fs.mkdirSync(target);
    const stamp=path.join(target,'.mathpc-install.ini');
    const previousVersion='0.1.0';
    fs.writeFileSync(stamp,'[Setup]\r\nState=Installed\r\nOwner=c49f8413-8b23-4d79-91c5-d0e0cfc70da9\r\nVersion='+previousVersion+'\r\n');
    fs.writeFileSync(path.join(target,'MatHPC-Workbench.exe'),'synthetic');
    fs.writeFileSync(path.join(target,'Uninstall.exe'),'synthetic');
    fs.writeFileSync(path.join(folder,'plan.json'),'{}');
    fs.renameSync(path.join(folder,inventory),path.join(folder,'expected.json'));
    // Remove all install/uninstall actions and registry reads before running.
    const harness=source.slice(0,source.indexOf('    ; Only the successful finish page'))
        .replace('OutFile "MatHPC-x64.exe"','OutFile "read-only-test.exe"')
        .replaceAll('ReadRegStr $0 HKCU "${KEY}" "InstallLocation"','ReadEnvStr $0 "MATHPC_FIXTURE"')
        .replaceAll('ReadRegStr $2 HKCU "${KEY}" "DisplayVersion"','ReadEnvStr $2 "MATHPC_REGISTERED"')
        .replace(/Function MakeDesktopLink[\s\S]+?FunctionEnd/,'Function MakeDesktopLink\nFunctionEnd')
        .replace('!insertmacro MUI_UNPAGE_CONFIRM','').replace('!insertmacro MUI_UNPAGE_INSTFILES','')
        .replace('!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(KeepData)"','')
        .replace('File "${PROGRAM_LIST}"','File /oname=.mathpc-program-v1.json "expected.json"')
        +'\n    StrCpy $FinishText "mock"\n    ReadEnvStr $3 "MATHPC_EXPECT_MODE"\n    StrCmpS "$UpdateMode" "$3" done badPath\n    badPath:\n    SetErrorLevel 20\n    Abort\n    failed:\n    SetErrorLevel 23\n    Abort\n    done:\n    SetErrorLevel 0\nSectionEnd\n';
    assert.doesNotMatch(harness,/WriteReg|WriteUninstaller|!insertmacro InstallFiles|CreateShortCut|ReadRegStr/);
    compile(harness);
    const run=(mode,dir,registered=target,version=previousVersion)=>{
        const result=spawnSync(path.join(folder,'read-only-test.exe'),['/S',...(mode==='REPAIR'?[]:['/MATHPC-'+mode]),'/D='+dir],{
            cwd:folder,windowsHide:true,windowsVerbatimArguments:true,timeout:20000,env:{...process.env,MATHPC_FIXTURE:registered,MATHPC_REGISTERED:version,
                MATHPC_EXPECT_MODE:mode==='REPAIR'?'':'upgrade'}
        });
        assert.ifError(result.error);
        return result.status;
    };
    assert.equal(run('MANIFEST',folder),0);
    assert.deepEqual(fs.readFileSync(path.join(folder,inventory)),fs.readFileSync(path.join(folder,'expected.json')));
    assert.equal(run('MANIFEST',folder),20);
    assert.equal(run('MANIFEST',target),20);
    assert.equal(run('UPDATE',target),0);
    assert.equal(run('UPDATE',target,''),20);
    assert.equal(run('UPDATE',folder),20);
    assert.equal(run('INVALID',target),20);
    fs.writeFileSync(stamp,'[Setup]\r\nState=DataOnly\r\n');
    assert.equal(run('UPDATE',target),20);
    // Change only the test inputs to the production CheckFolder routine.
    // Every executable run is still the read-only harness above.
    const include=path.join(folder,'payload.nsh'),original=fs.readFileSync(include,'utf8');
    for(const [next,cases] of [
        ['2.11.0',[['2.10.0',0],['0.1.0',20],['2.11.0',20]]],
        ['0.1.0',[['2.11.0',20,0],['2.10.0',20],['0.1.1',20],['0.1.0',20]]],
        ['0.1.1',[['2.11.0',20],['1.0.0',20],['0.1.0',0],['0.1.1',20],['0.1.2',20]]],
        ['0.1.2',[['0.1.1',0],['0.1.2',20],['0.1.3',20]]]
    ]){
        const spec=original.replace(/!define APP_VERSION "[^"]+"/,'!define APP_VERSION "' + next + '"');
        assert.ok(spec.includes('!define APP_VERSION "' + next + '"'));
        fs.writeFileSync(include,spec);
        compile(harness);
        for(const [prev,status,manual=prev===next?0:status] of cases) {
            fs.writeFileSync(stamp,'[Setup]\r\nState=Installed\r\nOwner=c49f8413-8b23-4d79-91c5-d0e0cfc70da9\r\nVersion='+prev+'\r\n');
            assert.equal(run('UPDATE',target,target,prev),status,prev+' to '+next);
            assert.equal(run('UPDATE',target,target,'9.9.9'),20,'registry mismatch');
            assert.equal(run('REPAIR',target,target,prev),manual,'interactive '+prev+' to '+next);
        }
    }
});

test('PowerShell parser plus isolated profile/data rollback with an in-memory registry', {skip:process.platform!=='win32'},t=>{
    const folder=workspace(t),fixture=path.join(folder,'test installation');
    const sourcePath=path.join(__dirname,'../electron/update-installed.ps1');
    const body=fs.readFileSync(sourcePath,'utf8');
    assert.doesNotMatch(body,/Remove-Item|Stop-Process|taskkill|Invoke-Expression/i);
    assert.match(body,/WaitForExit \(\[int\]\$plan.pid\)[\s\S]*SaveBaseline \$items[\s\S]*Setup 'UPDATE' \$root[\s\S]*CheckIdentity \$plan.version[\s\S]*Start-Process/);
    const files=['MatHPC-Workbench.exe','Uninstall.exe','resources/app/runtime/VERSION','resources/app/runtime/jre/bin/java.exe',
        'resources/app/package.json','resources/app/electron/main.js','.mathpc-install.ini','resources/app/runtime/data/owned.json','projects/POSCAR'];
    for(const file of files){
        fs.mkdirSync(path.dirname(path.join(fixture,file)),{recursive:true});
        const value=file.endsWith('/VERSION')?'2.3.0\r\n':file.endsWith('package.json')?'{"name":"remotedrive-term","version":"2.3.0"}':
            file.endsWith('.ini')?'[Setup]\r\nOwner=c49f8413-8b23-4d79-91c5-d0e0cfc70da9\r\nState=Installed\r\nVersion=2.3.0\r\n[Links]\r\nDesktop=1\r\n':'unchanged';
        fs.writeFileSync(path.join(fixture,file),value);
    }
    const rows=files.filter(f=>!['Uninstall.exe','.mathpc-install.ini','resources/app/runtime/data/owned.json','projects/POSCAR'].includes(f))
        .map(file=>({path:file,size:1,sha256:'a'.repeat(64)}));
    rows.push({path:'resources/app/electron/new.js',size:3,sha256:crypto.createHash('sha256').update('new').digest('hex')});
    fs.writeFileSync(path.join(folder,inventory),JSON.stringify({protocol:1,product:'MatHPC-Workbench',version:'2.3.1',files:rows}));
    const testScript=[
        "$ErrorActionPreference='Stop'",
        "$src=$env:MATHPC_SOURCE",
        "$tokens=$null;$issues=$null",
        "[void][Management.Automation.Language.Parser]::ParseFile($src,[ref]$tokens,[ref]$issues)",
        "if($issues.Count){throw ($issues|Out-String)}",
        "$text=[IO.File]::ReadAllText($src)",
        "$prefix=$text.Substring(0,$text.IndexOf('$attempted=$false'))",
        "if($prefix.Contains('Start-Process') -or $prefix.Contains('OpenBaseKey')){throw 'main entrypoint not isolated'}",
        ". ([scriptblock]::Create($prefix)) -PlanPath 'fixture'",
        "$work=$env:MATHPC_FIXTURE",
        "$root=Join-Path $work 'test installation'",
        "$plan=@{currentVersion='2.3.0'}",
        "$hive=[pscustomobject]@{values=@{InstallLocation=$root;DisplayName='MatHPC Workbench';DisplayVersion='2.3.0'}}",
        "$hive|Add-Member ScriptMethod OpenSubKey {return $this}",
        "$hive|Add-Member ScriptMethod GetValue {return $this.values[$args[0]]}",
        "$hive|Add-Member ScriptMethod GetValueKind {return 1}",
        "$hive|Add-Member ScriptMethod Close {}",
        "$hive|Add-Member ScriptMethod SetValue {$this.values[$args[0]]=$args[1]}",
        "$hive|Add-Member ScriptMethod DeleteValue {$this.values.Remove($args[0])}",
        "CheckIdentity '2.3.0'",
        "foreach($bad in @('projects/POSCAR','resources/app/runtime/data/owned.json','..\\data','C:\\app','docs/../.ssh','resources/app/electron/evil.cmd')){$rejected=$false;try{ValidateItem $bad}catch{$rejected=$true};Require $rejected 'unmanaged path permitted'}",
        "$items=Inventory (Join-Path $work $inventory) '2.3.1'",
        "CheckTargets $items",
        "$old=SaveBaseline $items",
        "$hive.values['DisplayVersion']='2.3.1'",
        "[IO.File]::WriteAllText((Join-Path $root $launcher),'modified')",
        "[IO.File]::WriteAllText((Join-Path $root 'resources/app/electron/new.js'),'new')",
        "RestoreBaseline $old $items",
        "ClearBaseline $old",
        "Require (![IO.File]::Exists((Join-Path $root 'resources/app/electron/new.js'))) 'new file left behind'",
        "Require ($hive.values.DisplayVersion -eq '2.3.0') 'wrong registry version'",
        // A second sibling directory is necessary: the installation and the
        // helper's workspace must never contain one another. No executable
        // or registry changes are made by the extracted functions.
        "$work=$env:MATHPC_STAGING",
        "function Test-Route([string]$from,[string]$to,[bool]$expected){",
        "    $hive.values['DisplayVersion']=$from",
        "    $setup=@('[Setup]',('Owner='+$owner),'State=Installed',('Version='+$from))",
        "    [IO.File]::WriteAllLines((Join-Path $root $stamp),[string[]]$setup)",
        "    [IO.File]::WriteAllText((Join-Path $root 'resources/app/runtime/VERSION'),$from)",
        "    $app=@{name='remotedrive-term';version=$from}|ConvertTo-Json",
        "    [IO.File]::WriteAllText((Join-Path $root 'resources/app/package.json'),$app)",
        "    $plan=@{version=$to;currentVersion=$from;mode='installed';sha256=('a'*64);pid=1;backendPid=0}",
        "    $asset=Join-Path $work ('MatHPC-Workbench-'+$to+'-Windows-x64-Setup.exe')",
        "    $allowed=$true",
        "    try{ValidateWorkspace}catch{if($_.Exception.Message -cne 'not an upgrade'){throw};$allowed=$false}",
        "    Require ($allowed -eq $expected) ('unexpected route '+$from+' to '+$to)",
        "}",
        "Test-Route '2.11.0' '0.1.0' $false",
        "Test-Route '2.11.0' '0.1.1' $false",
        "Test-Route '0.1.0' '0.1.1' $true",
        "Test-Route '0.1.1' '0.1.2' $true",
        "Test-Route '0.1.1' '0.1.0' $false",
        "Test-Route '0.1.0' '2.11.0' $false",
        "Test-Route '0.1.0' '0.1.0' $false",
        "Test-Route '2.11.0' '0.01.0' $false"
    ].join('\n');
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',testScript],{
        cwd:folder,windowsHide:true,stdio:'inherit',env:{...process.env,MATHPC_FIXTURE:folder,MATHPC_STAGING:workspace(t),MATHPC_SOURCE:sourcePath}
    });
    for(const file of ['MatHPC-Workbench.exe','resources/app/runtime/data/owned.json','projects/POSCAR'])
        assert.equal(fs.readFileSync(path.join(fixture,file),'utf8'),'unchanged');
});
