# One-click per-user Setup upgrade. No extraction into the portable edition.
# The parent invokes -Prepare before quitting and runs the same helper afterwards.
param([Parameter(Mandatory=$true)][string]$PlanPath,[switch]$Prepare)
Set-StrictMode -Version 2.0
$ErrorActionPreference='Stop'
$work=$PSScriptRoot
$inventory='.mathpc-program-v1.json'
$stamp='.mathpc-install.ini'
$launcher='MatHPC-Workbench.exe'
$regName='Software\Microsoft\Windows\CurrentVersion\Uninstall\MatHPCWorkbench'
$owner='c49f8413-8b23-4d79-91c5-d0e0cfc70da9'
$registeredNames=@('DisplayName','DisplayVersion','DisplayIcon','Publisher','URLInfoAbout','InstallLocation','UninstallString','QuietUninstallString','EstimatedSize','NoModify','NoRepair')
$english=$false

function Require([bool]$ok,[string]$reason) { if(!$ok){throw $reason} }
function HashFile([string]$p) {
    $stream=[IO.File]::OpenRead($p)
    $sha=[Security.Cryptography.SHA256]::Create()
    try{return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}
    finally{$sha.Dispose();$stream.Dispose()}
}
function PlainPath([string]$p) {
    Require ($p -match '^[a-z]:\\' -and $p -notmatch '[;"\r\n]' -and [IO.Path]::GetFullPath($p) -eq $p) 'path'
    while($p){
        try{$attr=[IO.File]::GetAttributes($p)}
        catch [IO.FileNotFoundException] {$attr=0}
        catch [IO.DirectoryNotFoundException] {$attr=0}
        Require (($attr -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'linked path'
        $p=[IO.Path]::GetDirectoryName($p)
    }
}
function ReadJson([string]$file,[int]$limit) {
    PlainPath $file
    Require ((Get-Item -LiteralPath $file -Force).Length -le $limit) 'oversize'
    return ([IO.File]::ReadAllText($file) | ConvertFrom-Json)
}
function CheckIdentity([string]$version){
    $key=$hive.OpenSubKey($regName)
    Require ($null -ne $key) 'not registered'
    try{
        Require ($key.GetValue('InstallLocation') -eq $root -and $key.GetValue('DisplayVersion') -eq $version) 'wrong installation'
        Require ($key.GetValue('DisplayName') -eq 'MatHPC Workbench') 'product'
    }finally{$key.Close()}
    foreach($rel in @($stamp,$launcher,'Uninstall.exe','resources\app\runtime\VERSION','resources\app\package.json')){
        $p=Join-Path $root $rel
        PlainPath $p
        Require ([IO.File]::Exists($p)) 'incomplete installation'
    }
    $text=[IO.File]::ReadAllText((Join-Path $root $stamp))
    $setup=[regex]::Match($text,'(?ims)^\[Setup\]\s*$(.*?)(?=^\[|\z)').Groups[1].Value
    foreach($line in @("Owner=$owner",'State=Installed',"Version=$version")){
        Require ([regex]::IsMatch($setup,'(?im)^'+[regex]::Escape($line)+'\r?$')) 'ownership'
    }
    Require ([IO.File]::ReadAllText((Join-Path $root 'resources\app\runtime\VERSION')).Trim() -eq $version) 'runtime'
    $pkg=ReadJson (Join-Path $root 'resources\app\package.json') 65536
    Require ($pkg.name -eq 'remotedrive-term' -and $pkg.version -eq $version) 'application identity'
}
function ValidateItem([string]$rel){
    Require ($rel.Length -gt 0 -and $rel.Length -lt 240 -and $rel -notmatch '[\\:*?"<>|\x00-\x1f]') 'unsafe component'
    foreach($part in $rel.Split('/')){
        Require ($part -ne '' -and $part -notmatch '[ .]$|^(CON|PRN|NUL|AUX|COM[0-9]|LPT[0-9])([.]|$)') 'invalid filename'
    }
    # The immutable release components. Neither profile roots, data directories
    # nor paths chosen for a project are inferred from filesystem contents.
    $allowed='^(?:resources/app/runtime/(?:VERSION|(?:build|lib|web|jre)/.+)|resources/app/(?:package\.json|electron/[^/]+\.(js|ps1))|resources/default_app\.asar|docs/.+|locales/[^/]+\.pak|MatHPC-Workbench\.exe|Launch MatHPC Workbench\.bat|(?:AGENTS|CHANGELOG|HANDOFF|README(?:\.zh-CN)?|THIRD_PARTY_NOTICES|开发交接)\.md|README\.txt|LICENSE|LICENSES\.chromium\.html|RELEASE-COMMIT\.txt|version|(?:chrome_100_percent|chrome_200_percent|resources)\.pak|(?:d3dcompiler_47|ffmpeg|libEGL|libGLESv2|vk_swiftshader|vulkan-1)\.dll|icudtl\.dat|(?:snapshot_blob|v8_context_snapshot)\.bin|vk_swiftshader_icd\.json)$'
    Require ($rel -match $allowed) 'unmanaged file'
}
function Inventory([string]$file,[string]$version){
    $list=ReadJson $file 8388608
    Require ($list.protocol -eq 1 -and $list.product -ceq 'MatHPC-Workbench' -and $list.version -ceq $version) 'unsupported setup'
    $items=@{}
    [long]$total=0
    foreach($item in $list.files){
        $rel=[string]$item.path
        ValidateItem $rel
        Require (!$items.ContainsKey($rel) -and $item.sha256 -cmatch '^[0-9a-f]{64}$' -and $item.size -ge 0) 'duplicate or invalid file'
        $total+=[long]$item.size
        $items[$rel]=$item
    }
    Require ($total -lt 4GB -and $items.Count -lt 50000) 'inventory bounds'
    foreach($name in @($launcher,'resources/app/runtime/VERSION','resources/app/package.json','resources/app/electron/main.js','resources/app/runtime/jre/bin/java.exe')){
        Require ($items.ContainsKey($name)) 'incomplete inventory'
    }
    return $items
}
function Setup([string]$mode,[string]$folder){
    Require ($mode -cin @('MANIFEST','UPDATE')) 'invalid mode'
    Require ((HashFile $asset) -eq $plan.sha256) 'setup digest'
    $info=New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName=$asset
    $info.Arguments="/S /MATHPC-$mode /D=$folder"
    $info.UseShellExecute=$false
    $info.WindowStyle='Hidden'
    $info.CreateNoWindow=$true
    $info.WorkingDirectory=$work
    $proc=[Diagnostics.Process]::Start($info)
    try{$proc.WaitForExit();return $proc.ExitCode}finally{$proc.Dispose()}
}
function WaitForExit([int]$number){
    if($number -eq 0){return}
    Require ($number -gt 0 -and $number -ne $PID) 'invalid pid'
    $proc=Get-Process -Id $number -ErrorAction SilentlyContinue
    if($proc){try{Require ($proc.WaitForExit(75000)) 'still running'}finally{$proc.Dispose()}}
}
function NotifyUser([string]$zh,[string]$en){
    Add-Type -AssemblyName System.Windows.Forms
    $message=if($english){$en}else{$zh}
    [void][Windows.Forms.MessageBox]::Show($message,'MatHPC Workbench')
}
# Both helpers run alone in a fresh staging directory. Keep this gate in
# sync with update-release.js and the installer.
function Test-VersionUpgrade([string]$From,[string]$To) {
    $pattern='^(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\z'
    if ($From -cnotmatch $pattern -or $To -cnotmatch $pattern) {return $false}
    if ($From.StartsWith('0.') -and !$To.StartsWith('0.')) {return $false}
    return [version]$To -gt [version]$From
}

function ValidateWorkspace {
    PlainPath $work
    PlainPath $root
    $temp=[IO.Path]::GetTempPath().TrimEnd('\')
    Require ([IO.Path]::GetDirectoryName($work) -eq $temp -and [IO.Path]::GetFileName($work) -match '^MatHPC-Workbench-[a-zA-Z0-9_-]+$') 'not an update workspace'
    Require (!$work.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase) -and !$root.StartsWith($work+'\',[StringComparison]::OrdinalIgnoreCase) -and $work -ne $root) 'workspace overlaps installation'
    Require ($plan.mode -ceq 'installed' -and $plan.sha256 -cmatch '^[a-f0-9]{64}$') 'plan'
    Require (Test-VersionUpgrade $plan.currentVersion $plan.version) 'not an upgrade'
    Require ($asset -ceq (Join-Path $work ('MatHPC-Workbench-'+$plan.version+'-Windows-x64-Setup.exe'))) 'incorrect setup'
    PlainPath $asset
    Require ([int]$plan.pid -gt 0 -and [int]$plan.backendPid -ge 0) 'pid'
    CheckIdentity $plan.currentVersion
}
# The 2.3.0 portable sources used for the first Setup had no file list.
# Do not overwrite edited example calculations during this one migration.
$legacyExamples=@{
        'docs/examples/README.md'='ae2a1fd40ee4006e75ac0cf896f8080a32062411f1e1d29cfe2a0dbeb35b13b3'
        'docs/examples/cohp/COHPCAR.lobster'='11f554f6645d9d0f1895625273dee199c5101171930425f246282b92b4113163'
        'docs/examples/cohp/ICOHPLIST.lobster'='556174c84193f26baa35b28eae513f4d5e3e7f6a28f2e8b356bd1e4c5746473c'
        'docs/examples/cohp/POSCAR'='41aa42d00cf97392c3c07c3e485e5c46c4896f37fed26f762a734fb1e3594af9'
        'docs/examples/cohp/lobsterout'='ce91e128872504832b98b98b7fe8f067e139d47c5e65848f7e4702de23a7cb2d'
        'docs/examples/elastic/ELASTIC_TENSOR.in'='524c4cad487d34f074f8e458824e3ed050d747b4940f65b4e1685194dddaa747'
        'docs/examples/phonons/band.follow.yaml'='5f1e846958babe42a9455eb78b2b4b4e6264fd333fab275e4a24b40fddcd7c87'
        'docs/examples/phonons/band.yaml'='be1407bbe3345939340b87834ffa1d7132d2dade0650f3fbacb50e37724dec11'
        'docs/examples/phonons/total_dos.dat'='d83f276dcf56b54c791d082caf3da44e45a54ce0c0069cd1136c4f2c8db39801'
}
function CheckTargets($items){
    $oldPath=Join-Path $root $inventory
    PlainPath $oldPath
    $old=$null
    if([IO.File]::Exists($oldPath)){$old=Inventory $oldPath $plan.currentVersion}
    else{Require ($plan.currentVersion -ceq '2.3.0') 'previous inventory missing'}
    foreach($rel in $items.Keys){
        $dest=Join-Path $root $rel
        PlainPath $dest
        Require (![IO.Directory]::Exists($dest)) 'directory collision'
        if([IO.File]::Exists($dest)){
            if($old){
                Require ($old.ContainsKey($rel) -and (HashFile $dest) -eq $old[$rel].sha256) 'unknown or modified file'
            }else{
                # v2.3.0 predates inventories. Accept only known packaged types
                # in managed trees; never assume an arbitrary project is ours.
                if($rel -match '^docs/examples/'){
                    Require ($legacyExamples.ContainsKey($rel) -and (HashFile $dest) -eq $legacyExamples[$rel]) 'modified example'
                }elseif($rel -match '^docs/'){Require ($rel -match '\.(md|png|webp|jpg|svg|txt)$') 'unknown document'}
                if($rel -match '^resources/app/runtime/web/'){Require ($rel -match '\.(m?js|json|css|html|sh|woff2?|png|ico|svg|ttf|txt|map|bcmap|pfb|wasm)$') 'unknown web file'}
                if($rel -match '^resources/app/runtime/build/'){Require ($rel -match '\.class$') 'unknown class'}
                if($rel -match '^resources/app/runtime/lib/'){Require ($rel -match '\.jar$') 'unknown library'}
            }
        }
    }
}
function SaveBaseline($items) {
    $entries=@()
    $basis=Join-Path $work ('rollback-'+[guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($basis)
    foreach($rel in @($items.Keys)+@($inventory,$stamp,'Uninstall.exe')){
        $dest=Join-Path $root $rel
        PlainPath $dest
        $backup=$null
        if([IO.File]::Exists($dest)){
            $meta=Get-Item -LiteralPath $dest -Force
            Require (!$meta.IsReadOnly -and !$meta.LinkType) 'read-only or linked file'
            $backup=Join-Path $basis ($entries.Count.ToString()+'.bak')
            [IO.File]::Copy($dest,$backup,$false)
            Require ((HashFile $dest) -eq (HashFile $backup)) 'backup integrity'
        }
        $entries+=@{path=$rel;backup=$backup}
    }
    $values=@{}
    $key=$hive.OpenSubKey($regName)
    try{
        foreach($name in $registeredNames){
            $value=$key.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            if($null -ne $value){$values[$name]=@{data=$value;kind=[int]$key.GetValueKind($name)}}
        }
    }finally{$key.Close()}
    $baseline=@{directory=$basis;files=$entries;registration=$values}
    [IO.File]::WriteAllText((Join-Path $basis 'baseline.json'),($baseline|ConvertTo-Json -Depth 5 -Compress))
    return $baseline
}
function RestoreBaseline($baseline,$items){
    $errors=0
    foreach($entry in $baseline.files){
        try{
            $dest=Join-Path $root $entry.path
            PlainPath $dest
            if($entry.backup){
                $hash=HashFile $entry.backup
                if(![IO.File]::Exists($dest) -or (HashFile $dest) -ne $hash){
                    [IO.File]::Copy($entry.backup,$dest,$true)
                    Require ((HashFile $dest) -eq $hash) 'rollback integrity'
                }
            }elseif([IO.File]::Exists($dest)){
                $hash=if($entry.path -eq $inventory){$listHash}else{$items[$entry.path].sha256}
                Require ((HashFile $dest) -eq $hash) 'unrecognized new file'
                [IO.File]::Delete($dest)
            }
        }catch{$errors++}
    }
    $key=$hive.OpenSubKey($regName,$true)
    try{
        foreach($name in $registeredNames){
            if($baseline.registration.ContainsKey($name)){
                $old=$baseline.registration[$name]
                $key.SetValue($name,$old.data,[Microsoft.Win32.RegistryValueKind]$old.kind)
            }else{$key.DeleteValue($name,$false)}
        }
    }finally{$key.Close()}
    Require ($errors -eq 0) 'unable to restore baseline'
    CheckIdentity $plan.currentVersion
}
function ClearBaseline($baseline){
    # Remove only the files created above; never recurse into an installation.
    foreach($entry in $baseline.files){if($entry.backup){[IO.File]::Delete($entry.backup)}}
    [IO.File]::Delete((Join-Path $baseline.directory 'baseline.json'))
    [IO.Directory]::Delete($baseline.directory,$false)
}

$attempted=$false
$complete=$false
$phase='validate'
$baseline=$null
$lock=$null
$hive=$null
try{
    Require ($PlanPath -eq (Join-Path $work 'plan.json')) 'unexpected plan'
    $plan=ReadJson $PlanPath 8192
    $english=$plan.language -ceq 'en'
    $root=[string]$plan.root
    $asset=[string]$plan.asset
    $hive=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryView]::Registry64)
    ValidateWorkspace
    $listing=Join-Path $work $inventory
    $receipt=Join-Path $work 'setup-ready.sha256'
    $lock=[IO.File]::Open($asset,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    if($Prepare){
        Require (![IO.File]::Exists($listing) -and ![IO.File]::Exists($receipt)) 'used workspace'
        # An older setup cannot recognize this switch: its /D points to a
        # nonempty, NON-installation workspace, never to the user's tree.
        Require ((Setup 'MANIFEST' $work) -eq 0) 'setup lacks inventory protocol'
        $items=Inventory $listing $plan.version
        CheckTargets $items
        $ready=[IO.File]::Open($receipt,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
        try{$bytes=[Text.Encoding]::ASCII.GetBytes((HashFile $listing));$ready.Write($bytes,0,$bytes.Length)}finally{$ready.Dispose()}
        exit 0
    }
    PlainPath $receipt
    $items=Inventory $listing $plan.version
    $listHash=HashFile $listing
    Require ([IO.File]::ReadAllText($receipt) -ceq $listHash) 'inventory changed'
    $phase='shutdown'
    WaitForExit ([int]$plan.pid)
    WaitForExit ([int]$plan.backendPid)
    $phase='install'
    CheckIdentity $plan.currentVersion
    CheckTargets $items
    $baseline=SaveBaseline $items
    CheckIdentity $plan.currentVersion
    $attempted=$true
    $code=Setup 'UPDATE' $root
    if($code -in @(20,21,22)){$attempted=$false}
    Require ($code -eq 0) 'installation failed'
    CheckIdentity $plan.version
    Require ((HashFile (Join-Path $root $inventory)) -eq $listHash) 'installed inventory differs'
    foreach($rel in $items.Keys){
        $dest=Join-Path $root $rel
        PlainPath $dest
        Require ((HashFile $dest) -eq $items[$rel].sha256) 'installed digest mismatch'
    }
    $complete=$true
    try{ClearBaseline $baseline}catch{}
    NotifyUser '升级完成，点击确定重新启动 MatHPC Workbench。' 'Update complete. Select OK to restart MatHPC Workbench.'
    Start-Process -FilePath (Join-Path $root $launcher) -WorkingDirectory $root
    $lock.Dispose()
    $lock=$null
    try{
        # Remove the verified installer, not the containing temp directory.
        if((HashFile $asset) -eq $plan.sha256){[IO.File]::Delete($asset)}
    }catch{}
    exit 0
}catch{
    if($Prepare){exit 24}
    if($phase -eq 'shutdown'){
        NotifyUser '程序未能及时退出，未替换程序文件。请完全退出后重试。' 'Shutdown timed out. Nothing was installed; fully quit before trying again.'
        exit 27
    }
    if($complete){
        NotifyUser '升级已完成，请从原快捷方式重新启动。' 'The update is installed. Restart using your usual shortcut.'
        exit 26
    }
    if($attempted -and $baseline){
        try{RestoreBaseline $baseline $items}
        catch{
            NotifyUser ("升级未完成，无法完全恢复。请勿启动，新旧程序文件需核对。备份位于："+$baseline.directory) ("Update and rollback incomplete. Do not start the app. Review the backup in "+$baseline.directory)
            exit 25
        }
    }
    if($baseline){try{ClearBaseline $baseline}catch{}}
    NotifyUser '升级未完成，原程序已保留。请确认程序完全退出后重试。' 'Update not completed. The prior program was retained. Fully quit before trying again.'
    exit 23
}finally{
    if($lock){$lock.Dispose()}
    if($hive){$hive.Close()}
}
