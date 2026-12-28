# All generated files live under one random directory. No installed paths,
# real applications, external network services or production credentials.
$ErrorActionPreference='Stop'
$helper=Join-Path $PSScriptRoot '../electron/update-windows.ps1'
. $helper
$script:Launches=0
$script:Promotions=0
$script:BreakAfter=0
$script:PopupCount=0
$script:FailLaunch=$false
$script:OriginalPromotion=(Get-Command Install-ProgramFile).ScriptBlock

function Check([bool]$Ok,[string]$Label) {
    if (!$Ok) {throw "Failed: $Label"}
}
function Show-UpdateResult([string]$Language,$Result) {$script:PopupCount++}
function Start-Workbench([string]$Root) {
    Check ($Root -ceq $script:FixtureRoot) 'restart must target the test application only'
    $script:Launches++
    if ($script:FailLaunch) {$script:FailLaunch=$false;throw 'restart-test-failed'}
}
function Install-ProgramFile($Row,[string]$Root,[string]$Stage) {
    & $script:OriginalPromotion $Row $Root $Stage
    $script:Promotions++
    if ($script:BreakAfter -and $script:Promotions -eq $script:BreakAfter) {throw 'test-interruption'}
}
function Test-Bytes([string]$Name,[string]$Version) {
    if ($Name -ceq $script:Launcher) {
        $mock=[byte[]]::new(512)
        $mock[0]=77;$mock[1]=90;$mock[60]=64;$mock[64]=80;$mock[65]=69;$mock[68]=100;$mock[69]=134
        $mock[70]=[int]$Version.Split('.')[2]
        return ,$mock
    }
    $text=switch ($Name) {
        'resources/app/package.json' {'{"name":"remotedrive-term","main":"electron/main.js","version":"'+$Version+'"}'}
        'resources/app/runtime/VERSION' {$Version}
        default {"synthetic $Name $Version"}
    }
    return ,([Text.Encoding]::UTF8.GetBytes($text))
}
function Put-File([string]$Root,[string]$Name,[byte[]]$Content) {
    $path=Get-ChildPath $Root $Name
    $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    [IO.File]::WriteAllBytes($path,$Content)
}
function Add-FixtureEntry($Archive,[string]$Name,[byte[]]$Content,[int]$Attrs=0) {
    $entry=$Archive.CreateEntry($Name)
    $entry.ExternalAttributes=$Attrs
    $stream=$entry.Open()
    try {if ($Content) {$stream.Write($Content,0,$Content.Length)}} finally {$stream.Dispose()}
}
function Create-Package([string]$Problem='', [string]$Prefix='') {
    $dest=$script:Plan.asset
    $stream=[IO.File]::Open($dest,'Create','Write','None')
    try {
        $zip=[IO.Compression.ZipArchive]::new($stream,'Create')
        try {
            if ($Prefix) {Add-FixtureEntry $zip $Prefix @() 16}
            foreach ($d in @('resources/','resources/app/','resources/app/runtime/','resources/app/runtime/data/')) {
                Add-FixtureEntry $zip ($Prefix+$d) @() 16
            }
            foreach ($p in $script:ProgramNames) {
                if ($Problem -eq 'missing' -and $p -eq 'resources/app/electron/preload.js') {continue}
                $v=if ($Problem -eq 'wrong-version' -and $p -eq 'resources/app/package.json') {'1.0.0'} else {$script:Plan.version}
                $bytes=Test-Bytes $p $v
                if ($Problem -eq 'bad-exe' -and $p -eq $script:Launcher) {$bytes[69]=0}
                Add-FixtureEntry $zip ($Prefix+$p) $bytes
            }
            switch ($Problem) {
                'link' {Add-FixtureEntry $zip 'README.md' @(65) -1577058304}
                'reparse' {Add-FixtureEntry $zip 'README.md' @(65) 1024}
                'bomb' {Add-FixtureEntry $zip 'README.md' ([byte[]]::new(2MB))}
                'duplicate' {Add-FixtureEntry $zip 'RESOURCES/APP/ELECTRON/main.JS' @(65)}
                default {if ($Problem -notin @('','missing','wrong-version','bad-exe')) {Add-FixtureEntry $zip $Problem @(65)}}
            }
        } finally {$zip.Dispose()}
    } finally {$stream.Dispose()}
    $sha=[Security.Cryptography.SHA256]::Create()
    try {$script:Plan.sha256=[BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($dest))).Replace('-','').ToLowerInvariant()}
    finally {$sha.Dispose()}
    Save-Plan
}
function Save-Plan {
    [IO.File]::WriteAllText($script:PlanPath,($script:Plan | ConvertTo-Json -Compress))
}
function Check-Protected {
    foreach ($file in $script:PrivateNames) {
        $p=Get-ChildPath $script:FixtureRoot $file
        Check ([IO.File]::ReadAllText($p) -ceq ('fixture '+$file)) $file
    }
}
function Check-Version([string]$Version) {
    foreach ($p in $script:RequiredFiles) {
        $bytes=[IO.File]::ReadAllBytes((Get-ChildPath $script:FixtureRoot $p))
        Check ([Convert]::ToBase64String($bytes) -ceq [Convert]::ToBase64String((Test-Bytes $p $Version))) "$p $Version"
    }
    Check-Protected
    Check (!(Get-ChildItem -LiteralPath $script:FixtureRoot -Force -Filter '.mathpc-update-*')) 'transaction cleanup'
}
function Check-Failure([string]$Problem) {
    $r=Invoke-UpdatePlan $script:PlanPath -Prepare
    Check ($r.status -eq 'failed') "should block: $Problem"
    Check (!(Get-ChildItem -LiteralPath $script:Workspace -Force -Filter '.mathpc-update-*')) 'prepare cleanup'
}
function Clear-Fixtures([string]$Folder,[string]$Anchor) {
    $absolute=[IO.Path]::GetFullPath($Folder)
    if ($absolute -cne $Folder -or !($absolute+'\').StartsWith($Anchor+'\',[StringComparison]::OrdinalIgnoreCase)) {throw 'test-scope'}
    Assert-PlainPath $absolute
    foreach ($item in @(Get-ChildItem -LiteralPath $absolute -Force)) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'unexpected test link'}
        if ($item.PSIsContainer) {Clear-Fixtures $item.FullName $Anchor} else {[IO.File]::Delete($item.FullName)}
    }
    [IO.Directory]::Delete($absolute,$false)
}

$parent=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$id='MatHPC-PortableTest-'+[Guid]::NewGuid().ToString('N')
$base=Get-ChildPath $parent $id
if ([IO.Path]::GetDirectoryName($base) -cne $parent) {throw 'test-path'}
$null=New-Item -ItemType Directory -Path $base
try {
    $script:FixtureRoot=Get-ChildPath $base '绿色版 with space'
    $script:Workspace=Get-ChildPath $base 'MatHPC-Workbench-Xy1213'
    $null=New-Item -ItemType Directory -Path $script:FixtureRoot
    $null=New-Item -ItemType Directory -Path $script:Workspace
    $script:PlanPath=Get-ChildPath $script:Workspace 'plan.json'
    $script:Plan=[pscustomobject]@{
        root=$script:FixtureRoot;version='2.3.1';currentVersion='2.3.0';mode='portable'
        asset=(Get-ChildPath $script:Workspace 'MatHPC-Workbench-2.3.1-Windows-x64.zip')
        sha256='';pid=2147483647;backendPid=0;language='zh-CN'
    }
    $generatedArchive='resources/app/electron/generated-archive.js'
    $script:ProgramNames=$script:RequiredFiles+@($generatedArchive,'locales/es-419.pak','resources/app/electron/update-apply.js','resources/app/electron/structure-recovery.js','resources/app/electron/runtime-evidence.js',
        'resources/app/electron/cod-client.js','resources/app/runtime/web/structure/vendor/spglib/COPYING',
        'resources/app/runtime/web/structure/vendor/spglib/space-groups.mjs',
        'resources/app/runtime/web/structure/visual/new-renderer.mjs','docs/使用手册.md','开发交接.md')
    $script:PrivateNames=@('resources/app/runtime/data/saved.json','resources/app/runtime/settings.ini',
        'resources/app/runtime/web/structure/user-note.txt','resources/app/runtime/data/profiles/demo.key',
        'resources/app/electron/custom.js','docs/my-note.md','notes.txt','my shortcut.lnk')
    foreach ($p in $script:RequiredFiles) {Put-File $script:FixtureRoot $p (Test-Bytes $p '2.3.0')}
    foreach ($p in $script:PrivateNames) {Put-File $script:FixtureRoot $p ([Text.Encoding]::UTF8.GetBytes('fixture '+$p))}
    Create-Package
    $result=Invoke-UpdatePlan $script:PlanPath -Prepare
    Check ($result.status -eq 'prepared') ('prepare: '+$result.reason)
    & $helper -PlanPath $script:PlanPath -Prepare
    Check ($LASTEXITCODE -eq 0) 'CLI prepare'
    Check-Version '2.3.0'
    Check (!$script:Launches -and !$script:PopupCount) 'no side effects during preparation'
    Check (Test-ProgramPath $generatedArchive) 'exact generated archive helper path'
    'PASS: production -Prepare entry and synthetic native package'
    foreach ($bad in @('missing','wrong-version','bad-exe','link','reparse','bomb','duplicate','../outside.txt',
        'resources\app\..\..\outside.txt','/absolute','C:/absolute','README.md:stream','README.md.','CON.txt',
        'resources/app/runtime/data/saved.json','resources/app/runtime/settings.ini','my shortcut.lnk','unknown.txt',
        'resources/app/runtime/web/structure/user-note.txt','resources/app/electron/custom.js','resources/app/runtime/jre/bin/java.exe')) {
        Create-Package $bad
        Check-Failure $bad
    }
    $unlisted='resources/app/electron/generated-archive-extra.js'
    Check (!(Test-ProgramPath $unlisted)) 'do not allow adjacent unlisted helpers'
    Check (!(Test-ProgramPath 'resources/app/electron/Generated-archive.js')) 'keep the exact helper spelling'
    Create-Package $unlisted
    $r=Invoke-UpdatePlan $script:PlanPath -Prepare
    Check ($r.status -eq 'failed' -and $r.reason -eq 'unknown-program-file') 'reject adjacent archive entry'
    Check (!(Get-ChildItem -LiteralPath $script:Workspace -Force -Filter '.mathpc-update-*')) 'adjacent file prepare cleanup'
    Create-Package
    $script:Plan.sha256='0'*64;Save-Plan;Check-Failure 'digest'
    Create-Package
    $script:Plan.mode='installed';Save-Plan;Check-Failure 'not portable'
    $script:Plan.mode='portable';Save-Plan
    $stamp=Get-ChildPath $script:FixtureRoot '.mathpc-install.ini'
    [IO.File]::WriteAllText($stamp,'owner')
    Check-Failure 'installed copy marker'
    [IO.File]::Delete($stamp)
    $other=Get-ChildPath $base 'inside-reparse-target'
    $junction=Get-ChildPath $script:FixtureRoot 'docs\manual-link'
    $null=[IO.Directory]::CreateDirectory($other)
    try {
        $null=New-Item -ItemType Junction -Path $junction -Target $other
        $blocked=$false
        try {$null=Get-ChildPath $script:FixtureRoot 'docs\manual-link\example.txt'} catch {$blocked=$true}
        Check $blocked 'junction parent'
    } finally {if ([IO.Directory]::Exists($junction)) {[IO.Directory]::Delete($junction,$false)}}
    Check-Version '2.3.0'
    'PASS: prohibited payloads, private data, links, traversal, digest, architecture, bomb and wrong target'
    $marker=Get-ChildPath $script:Workspace 'result.json'
    $script:Promotions=0;$script:BreakAfter=8
    $r=Invoke-UpdatePlan $script:PlanPath
    Check ($r.status -eq 'failed' -and $r.restarted -and $r.reason -eq 'test-interruption') ('simulated interruption: '+$r.reason)
    Check-Version '2.3.0'
    [IO.File]::Delete($marker)
    $script:BreakAfter=0;$script:FailLaunch=$true
    $r=Invoke-UpdatePlan $script:PlanPath
    Check ($r.status -eq 'failed' -and $r.restarted -and $r.reason -eq 'restart-failed') ('restart rollback: '+$r.reason)
    Check-Version '2.3.0'
    Check (![IO.File]::Exists((Get-ChildPath $script:FixtureRoot 'resources/app/electron/update-apply.js'))) 'undo added file'
    Check (![IO.File]::Exists((Get-ChildPath $script:FixtureRoot $generatedArchive))) 'roll back the added archive helper'
    [IO.File]::Delete($marker)
    'PASS: interrupted replacement and failed relaunch restore all prior files'
    Create-Package '' 'MatHPC-Workbench-2.3.1-Windows-x64/'
    $r=Invoke-UpdatePlan $script:PlanPath
    Check ($r.status -eq 'updated' -and $r.restarted) ('in-place apply: '+$r.reason)
    Check-Version '2.3.1'
    Check ([IO.File]::Exists((Get-ChildPath $script:FixtureRoot 'resources/app/electron/update-apply.js'))) 'new file'
    Check ([IO.File]::Exists((Get-ChildPath $script:FixtureRoot 'resources/app/electron/structure-recovery.js'))) 'managed recovery helper'
    Check ([IO.File]::Exists((Get-ChildPath $script:FixtureRoot 'resources/app/electron/runtime-evidence.js'))) 'managed version evidence helper'
    foreach ($name in @($generatedArchive,'resources/app/electron/cod-client.js','resources/app/runtime/web/structure/vendor/spglib/COPYING',
        'resources/app/runtime/web/structure/vendor/spglib/space-groups.mjs')) {
        Check ((Read-ShortText (Get-ChildPath $script:FixtureRoot $name)) -ceq "synthetic $name 2.3.1") "managed package asset: $name"
    }
    Check (!(Test-ProgramPath 'resources/app/electron/runtime-evidence-extra.js')) 'runtime evidence does not admit arbitrary helper names'
    Check (((Read-ShortText $marker | ConvertFrom-Json).status) -eq 'updated') 'result record'
    Check-Failure 'replay'
    'PASS: versioned wrapper, original application path, restart, completion record and replay protection'
    [IO.File]::Delete($marker)
    # Follow the real plan and ZIP code. The launch hook never starts an EXE.
    $now='2.3.1'
    foreach ($route in @(
        @{to='2.11.0';ok=$true},@{to='0.1.0';ok=$false},
        @{to='0.1.1';ok=$false},@{reset='0.1.0'},@{to='2.11.0';ok=$false},@{to='0.1.0';ok=$false},
        @{to='0.1.1';ok=$true},@{to='0.1.0';ok=$false},@{to='2.11.0';ok=$false}
    )) {
        if ($route.ContainsKey('reset')) {
            # Simulate opening a fresh 0.x directory, outside the automatic updater.
            $now=$route.reset
            foreach ($p in $script:ProgramNames) {Put-File $script:FixtureRoot $p (Test-Bytes $p $now)}
            Check-Version $now
            continue
        }
        $next=$route.to
        $script:Plan.currentVersion=$now
        $script:Plan.version=$next
        $script:Plan.asset=Get-ChildPath $script:Workspace ('MatHPC-Workbench-'+$next+'-Windows-x64.zip')
        Create-Package '' ('MatHPC-Workbench-'+$next+'/')
        $promoted=$script:Promotions
        $r=Invoke-UpdatePlan $script:PlanPath -Prepare
        Check-Version $now
        if (!$route.ok) {
            Check ($r.status -eq 'failed' -and $r.reason -eq 'unexpected-version') "forbid $now to $next"
            Check ($script:Promotions -eq $promoted) 'rejected transition wrote program files'
            continue
        }
        Check ($r.status -eq 'prepared') "prepare $now to $next $($r.reason)"
        $r=Invoke-UpdatePlan $script:PlanPath
        Check ($r.status -eq 'updated' -and $r.restarted) "apply $now to $next $($r.reason)"
        Check-Version $next
        [IO.File]::Delete($marker)
        $now=$next
    }
    Check ($now -ceq '0.1.1') 'patch on the 0.x line'
    'PASS: automatic numbering reset blocked, legacy package rejected and 0.x patch applied'
} finally {
    if ([IO.Path]::GetFileName($base) -cne $id -or [IO.Path]::GetDirectoryName($base) -cne $parent) {throw 'test-scope'}
    Clear-Fixtures $base $base
}
