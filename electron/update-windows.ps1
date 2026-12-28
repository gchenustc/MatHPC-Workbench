# Windows PowerShell 5.1. Runs from a per-update workspace, never the installation
# directory. Only named application files are moved; no mirroring or tree deletion.
[CmdletBinding()]
param([string]$PlanPath,[switch]$Prepare)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$script:Launcher = 'MatHPC-Workbench.exe'
$script:RequiredFiles = @(
    'MatHPC-Workbench.exe','resources.pak','icudtl.dat','ffmpeg.dll','snapshot_blob.bin',
    'v8_context_snapshot.bin','chrome_100_percent.pak','chrome_200_percent.pak',
    'locales/en-US.pak','locales/zh-CN.pak','resources/app/package.json',
    'resources/app/electron/main.js','resources/app/electron/preload.js',
    'resources/app/runtime/VERSION','resources/app/runtime/build/cn/hpc/term/Main.class',
    'resources/app/runtime/lib/jsch.jar','resources/app/runtime/lib/bcprov.jar',
    'resources/app/runtime/web/index.html','resources/app/runtime/web/interface/shell.js',
    'resources/app/runtime/web/structure/workbench.mjs'
)
$script:RootFiles = @(
    'MatHPC-Workbench.exe','Launch MatHPC Workbench.bat','AGENTS.md','HANDOFF.md','开发交接.md',
    'README.md','README.zh-CN.md','README.txt','CHANGELOG.md','THIRD_PARTY_NOTICES.md',
    'RELEASE-COMMIT.txt','LICENSE','LICENSES.chromium.html','version',
    'chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','ffmpeg.dll',
    'icudtl.dat','libEGL.dll','libGLESv2.dll','resources.pak','snapshot_blob.bin',
    'v8_context_snapshot.bin','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll'
)
$script:VersionPattern = '^(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\z'

function Test-ProgramPath([string]$Name) {
    if ($script:RootFiles -ccontains $Name) {return $true}
    return ($Name -cmatch '^locales/[a-z]{2,3}(?:-[A-Za-z0-9]{2,4})?\.pak\z' -or
        $Name -cmatch '^docs/(?:[\w.-]+\.md|images/[\w.-]+\.png|licenses/[\w.-]+\.txt)\z' -or
        $Name -cmatch '^docs/examples/(?:README\.md|cohp/(?:I?COHPCAR\.lobster|ICOHPLIST\.lobster|lobsterout|POSCAR)|elastic/ELASTIC_TENSOR\.in|phonons/(?:band(?:\.follow)?\.yaml|total_dos\.dat))\z' -or
        $Name -ceq 'resources/default_app.asar' -or $Name -ceq 'resources/app/package.json' -or
        $Name -ceq 'resources/app/electron/cod-client.js' -or
        $Name -ceq 'resources/app/electron/generated-archive.js' -or
        $Name -ceq 'resources/app/runtime/web/structure/vendor/spglib/COPYING' -or
        $Name -ceq 'resources/app/runtime/web/structure/vendor/spglib/space-groups.mjs' -or
        $Name -cmatch '^resources/app/electron/(?:(?:main|preload|structure-batch|structure-recovery|cp2k-check|local-workspace|job-notices|runtime-evidence|update-apply|update-release(?:-fallback)?)\.js|update-(?:windows|installed)\.ps1)\z' -or
        $Name -cmatch '^resources/app/runtime/(?:VERSION|lib/(?:jsch|bcprov)\.jar|build/cn/hpc/term/[A-Za-z0-9_$]+\.class)\z' -or
        $Name -cmatch '^resources/app/runtime/web/(?:index\.html|desktop-refresh\.css|i18n/(?:en\.json|locale\.js)|vendor/[\w.-]+\.(?:css|js|mjs)|interface/[\w.-]+\.(?:ico|js|mjs|css|png))\z' -or
        $Name -cmatch '^resources/app/runtime/web/structure/(?:(?:visual/)?[\w.-]+\.(?:mjs|css)|cp2k-91-schema\.json|cp2k-library-probe\.sh|vendor/moyo/(?:moyo_wasm_bg\.wasm|moyo_wasm\.mjs|LICENSE-(?:MIT|APACHE)\.txt))\z')
}

function Get-LocalPath([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\[^\\]' -or $Path.Substring(2) -match '[:/*?"<>|\x00-\x1F]' -or
        $Path -cne [IO.Path]::GetFullPath($Path) -or $Path.Length -ge 250 -or $Path -match '[ .](\\|\z)') {
        throw 'invalid-path'
    }
    return $Path
}

function Assert-PlainPath([string]$Path) {
    # Check every existing component, not just the leaf. Missing components
    # are created only later, one at a time. Any access-denied error is fatal.
    $cursor = $Path
    while ($cursor.Length -gt 3) {
        try {
            $attr = [IO.File]::GetAttributes($cursor)
            if ($attr -band [IO.FileAttributes]::ReparsePoint) {throw 'linked-path'}
        } catch [IO.FileNotFoundException] {} catch [IO.DirectoryNotFoundException] {}
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
}

function Get-ChildPath([string]$Base,[string]$Leaf) {
    $path = Get-LocalPath ([IO.Path]::Combine($Base,$Leaf.Replace('/','\')))
    if (!$path.StartsWith($Base+'\',[StringComparison]::OrdinalIgnoreCase)) {throw 'escaped-path'}
    Assert-PlainPath $path
    return $path
}

function Read-ShortText([string]$Path,[int]$Limit=8192) {
    Assert-PlainPath $Path
    if (([IO.FileInfo]::new($Path)).Length -gt $Limit) {throw 'large-metadata'}
    return [IO.File]::ReadAllText($Path,[Text.UTF8Encoding]::new($false,$true)).Trim()
}

function Assert-Application([string]$Package,[string]$RuntimeVersion,[string]$Exe,[string]$Version) {
    $meta = (Read-ShortText $Package) | ConvertFrom-Json
    if ($meta.name -cne 'remotedrive-term' -or $meta.main -cne 'electron/main.js' -or
        $meta.version -cne $Version -or (Read-ShortText $RuntimeVersion 64) -cne $Version) {throw 'wrong-application'}
    Assert-PlainPath $Exe
    $file = [IO.File]::OpenRead($Exe)
    try {
        $reader = [IO.BinaryReader]::new($file)
        if ($file.Length -lt 256 -or $reader.ReadUInt16() -ne 0x5a4d) {throw 'bad-executable'}
        $file.Position = 60
        $offset = $reader.ReadUInt32()
        if ($offset -lt 64 -or $offset -gt 4090) {throw 'bad-executable'}
        $file.Position = $offset
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {throw 'bad-executable'}
    } finally {$file.Dispose()}
}

# Both helpers run alone in a fresh staging directory. Keep this gate in
# sync with update-release.js and the installer.
function Test-VersionUpgrade([string]$From,[string]$To) {
    if ($From -cnotmatch $script:VersionPattern -or $To -cnotmatch $script:VersionPattern) {return $false}
    if ($From.StartsWith('0.') -and !$To.StartsWith('0.')) {return $false}
    return [version]$To -gt [version]$From
}

function Assert-PortableRoot($Plan) {
    $root = Get-LocalPath $Plan.root
    Assert-PlainPath $root
    if (![IO.Directory]::Exists($root)) {throw 'missing-root'}
    foreach ($marker in @('.mathpc-install.ini','Uninstall.exe','resources/app/runtime/jre')) {
        $path = Get-ChildPath $root $marker
        if ([IO.File]::Exists($path) -or [IO.Directory]::Exists($path)) {throw 'not-portable'}
    }
    $runtime = Get-ChildPath $root 'resources/app/runtime/VERSION'
    $current = Read-ShortText $runtime 64
    if (!(Test-VersionUpgrade $current $Plan.version) -or
        ($Plan.PSObject.Properties['currentVersion'] -and $Plan.currentVersion -cne $current)) {throw 'unexpected-version'}
    Assert-Application (Get-ChildPath $root 'resources/app/package.json') $runtime (Get-ChildPath $root $script:Launcher) $current
}

function Read-PortablePlan([string]$Path) {
    $file = Get-LocalPath $Path
    $workspace = [IO.Path]::GetDirectoryName($file)
    if ([IO.Path]::GetFileName($file) -cne 'plan.json' -or
        [IO.Path]::GetFileName($workspace) -cnotmatch '^MatHPC-Workbench-[A-Za-z0-9_-]{6,64}\z') {throw 'invalid-workspace'}
    $plan = (Read-ShortText $file) | ConvertFrom-Json
    if ($plan.mode -cne 'portable' -or $plan.version -notmatch $script:VersionPattern -or
        $plan.sha256 -notmatch '^[0-9a-f]{64}\z' -or $plan.language -cnotin @('zh-CN','en')) {throw 'invalid-plan'}
    foreach ($processId in @($plan.pid,$plan.backendPid)) {
        if (($processId -isnot [int] -and $processId -isnot [long]) -or $processId -lt 0 -or
            $processId -gt [int]::MaxValue -or $processId -eq $PID) {throw 'invalid-pid'}
    }
    if ($plan.pid -eq 0) {throw 'invalid-pid'}
    $root = Get-LocalPath $plan.root
    $asset = Get-ChildPath $workspace ('MatHPC-Workbench-'+$plan.version+'-Windows-x64.zip')
    if ($asset -cne $plan.asset -or ($workspace+'\').StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase) -or
        ($root+'\').StartsWith($workspace+'\',[StringComparison]::OrdinalIgnoreCase)) {throw 'overlapping-paths'}
    $marker = Get-ChildPath $workspace 'result.json'
    if ([IO.File]::Exists($marker) -or [IO.Directory]::Exists($marker)) {throw 'used-plan'}
    return $plan
}

function Wait-ForWorkbench($Plan) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    foreach ($processId in @($Plan.pid,$Plan.backendPid)) {
        if (!$processId) {continue}
        try {$proc = [Diagnostics.Process]::GetProcessById([int]$processId)}
        catch [ArgumentException] {continue}
        try {
            $left = [Math]::Max(0,90000-[int]$clock.ElapsedMilliseconds)
            if (!$proc.WaitForExit($left)) {throw 'application-busy'}
        } finally {$proc.Dispose()}
    }
}

function Assert-ZipBounds([IO.Stream]$File,[string]$Digest) {
    if ($File.Length -lt 256 -or $File.Length -gt 1GB) {throw 'zip-size'}
    $sha = [Security.Cryptography.SHA256]::Create()
    try {$actual = [BitConverter]::ToString($sha.ComputeHash($File)).Replace('-','')}
    finally {$sha.Dispose()}
    if ($actual -ine $Digest) {throw 'checksum'}
    # Limit central-directory memory before ZipArchive enumerates entries.
    # The desktop package uses a single ordinary ZIP, without ZIP64 or comments.
    $File.Position = $File.Length-22
    $reader = [IO.BinaryReader]::new($File)
    if ($reader.ReadUInt32() -ne 0x06054b50 -or $reader.ReadUInt32() -ne 0) {throw 'bad-zip'}
    $count = $reader.ReadUInt16()
    if ($count -lt $script:RequiredFiles.Count -or $count -gt 4096 -or $reader.ReadUInt16() -ne $count) {throw 'entry-count'}
    $size = $reader.ReadUInt32()
    if ($size -gt 4MB -or ([long]$reader.ReadUInt32()+$size+22) -ne $File.Length -or $reader.ReadUInt16() -ne 0) {throw 'zip-directory'}
    $File.Position = 0
    return $count
}

function Read-ProgramArchive($Plan,[string]$Stage,$Rows) {
    $inputFile = [IO.File]::Open($Plan.asset,'Open','Read','Read')
    try {
        $expected = Assert-ZipBounds $inputFile $Plan.sha256
        $zip = [IO.Compression.ZipArchive]::new($inputFile,'Read',$true,[Text.Encoding]::UTF8)
        try {
            if ($zip.Entries.Count -ne $expected) {throw 'entry-count'}
            $roots = @($zip.Entries | Where-Object {$_.FullName.Replace('\','/') -cmatch '^(?:[^/]+/)?MatHPC-Workbench\.exe\z'})
            if ($roots.Count -ne 1) {throw 'package-root'}
            $prefix = $roots[0].FullName.Replace('\','/')
            $prefix = $prefix.Substring(0,$prefix.Length-$script:Launcher.Length)
            if ($prefix -and $prefix -cnotin @('MatHPC-Workbench/','MatHPC Workbench/',
                ('MatHPC-Workbench-'+$Plan.version+'/'),('MatHPC-Workbench-'+$Plan.version+'-Windows-x64/'))) {throw 'package-root'}
            $files = @{}
            $seen = @{}
            $dirs = [Collections.Generic.List[string]]::new()
            $total = 0L
            foreach ($entry in $zip.Entries) {
                $name = $entry.FullName.Replace('\','/')
                $attrs = $entry.ExternalAttributes
                $type = ($attrs -shr 16) -band 0xf000
                if (($attrs -band 0x400) -or $type -notin @(0,0x4000,0x8000) -or !$name.StartsWith($prefix,[StringComparison]::Ordinal)) {throw 'unsafe-entry'}
                $name = $name.Substring($prefix.Length)
                if (!$name -and $prefix -and !$entry.Length) {continue}
                $isDir = $name.EndsWith('/')
                if ($isDir) {$name=$name.Substring(0,$name.Length-1)}
                if (!$name -or $name.Length -gt 182 -or $seen.ContainsKey($name)) {throw 'duplicate-entry'}
                $seen[$name]=$true
                foreach ($part in $name.Split('/')) {
                    if ($part -notmatch '^[\p{L}0-9_$ ()@+.-]+\z' -or $part -match '^[ .]|[ .]\z|^(?:CON|NUL|PRN|AUX|COM[0-9]|LPT[0-9])(?:\.|\z)') {throw 'unsafe-name'}
                }
                if ($isDir) {
                    if ($entry.Length -or $type -eq 0x8000) {throw 'invalid-directory'}
                    $dirs.Add($name)
                    continue
                }
                if ($type -eq 0x4000 -or ($attrs -band 16) -or !(Test-ProgramPath $name)) {throw 'unknown-program-file'}
                $total += $entry.Length
                if ($entry.Length -gt 512MB -or $total -gt 1GB -or $entry.Length -gt 1MB+200*$entry.CompressedLength) {throw 'archive-size'}
                $dest = Get-ChildPath $Plan.root $name
                if ([IO.Directory]::Exists($dest) -or ([IO.File]::Exists($dest) -and
                    ([IO.File]::GetAttributes($dest) -band [IO.FileAttributes]::ReadOnly))) {throw 'protected-destination'}
                $i = $Rows.Count
                $row = [pscustomobject]@{Name=$name;Entry=$entry;Dest=$dest;New=(Join-Path $Stage "$i.new");
                    Old=(Join-Path $Stage "$i.old");Saved=$false;Installed=$false;Created=$false}
                $Rows.Add($row)
                $files[$name]=$row
            }
            foreach ($dir in $dirs) {
                if ($dir -ceq 'resources/app/runtime/data') {continue} # Ignore only an empty placeholder.
                if (!($Rows.Name.Where({$_.StartsWith($dir+'/',[StringComparison]::Ordinal)},'First'))) {throw 'unknown-directory'}
            }
            foreach ($required in $script:RequiredFiles) {
                if (!$files.ContainsKey($required) -or !$files[$required].Entry.Length) {throw 'missing-payload'}
            }
            $buffer = [byte[]]::new(131072)
            foreach ($row in $Rows) {
                Assert-PlainPath $Stage
                $stream = $row.Entry.Open()
                try {
                    $output = [IO.File]::Open($row.New,'CreateNew','Write','None')
                    $row.Created=$true
                    try {
                        $length = 0L
                        while (($n=$stream.Read($buffer,0,$buffer.Length)) -gt 0) {
                            $length += $n
                            if ($length -gt $row.Entry.Length) {throw 'inflated-length'}
                            $output.Write($buffer,0,$n)
                        }
                        if ($length -ne $row.Entry.Length) {throw 'truncated-entry'}
                    } finally {$output.Dispose()}
                } finally {$stream.Dispose()}
            }
            Assert-Application $files['resources/app/package.json'].New $files['resources/app/runtime/VERSION'].New $files[$script:Launcher].New $Plan.version
        } finally {$zip.Dispose()}
    } finally {$inputFile.Dispose()}
}

function Add-ProgramDirectory([string]$Path,$Created) {
    Assert-PlainPath $Path
    if ([IO.Directory]::Exists($Path)) {return}
    if ([IO.File]::Exists($Path)) {throw 'file-in-place-of-directory'}
    Add-ProgramDirectory ([IO.Path]::GetDirectoryName($Path)) $Created
    $null = [IO.Directory]::CreateDirectory($Path)
    $Created.Add($Path)
    Assert-PlainPath $Path
}

function Install-ProgramFile($Row,[string]$Root,[string]$Stage) {
    if ($Row.Dest -cne (Get-ChildPath $Root $Row.Name)) {throw 'destination-changed'}
    Assert-PlainPath $Row.New
    if ([IO.File]::Exists($Row.Dest)) {
        [IO.File]::Move($Row.Dest,$Row.Old)
        $Row.Saved=$true
    }
    Assert-PlainPath $Stage
    [IO.File]::Move($Row.New,$Row.Dest)
    $Row.Installed=$true
}

function Restore-ProgramFiles($Rows,$Created,[string]$Root,[string]$Stage) {
    $failed=$false
    for ($i=$Rows.Count-1;$i -ge 0;$i--) {
        $row=$Rows[$i]
        if (!$row.Saved -and !$row.Installed) {continue}
        try {
            if ($row.Dest -cne (Get-ChildPath $Root $row.Name)) {throw 'destination-changed'}
            Assert-PlainPath $Stage
            if ($row.Installed) {
                [IO.File]::Move($row.Dest,$row.New)
                $row.Installed=$false
            }
            if ($row.Saved) {
                Assert-PlainPath $row.Old
                [IO.File]::Move($row.Old,$row.Dest)
                $row.Saved=$false
            }
        } catch {$failed=$true}
    }
    for ($i=$Created.Count-1;$i -ge 0;$i--) {
        $dir=$Created[$i]
        try {
            if ($dir.StartsWith($Root+'\',[StringComparison]::OrdinalIgnoreCase)) {
                Assert-PlainPath $dir
                [IO.Directory]::Delete($dir,$false)
            }
        } catch {} # Leave any nonempty directory alone.
    }
    if ($failed) {throw 'rollback-failed'}
}

function Clear-Transaction([string]$Stage,$Rows) {
    # Never recurse, modify a link, or remove a file not created by this transaction.
    foreach ($row in $Rows) {
        foreach ($path in @($row.Old,$row.New)) {
            if (($path -ceq $row.Old -and !$row.Saved) -or ($path -ceq $row.New -and (!$row.Created -or $row.Installed))) {continue}
            if ([IO.Path]::GetDirectoryName($path) -cne $Stage) {throw 'unsafe-cleanup'}
            Assert-PlainPath $path
            [IO.File]::Delete($path)
        }
    }
    Assert-PlainPath $Stage
    [IO.Directory]::Delete($Stage,$false)
}

function Start-Workbench([string]$Root) {
    $exe=Get-ChildPath $Root $script:Launcher
    [Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE',$null,'Process')
    # This is the user's requested, interactive restart, not a helper window.
    Start-Process -FilePath $exe -WorkingDirectory $Root -WindowStyle Normal
}

function Invoke-PortableUpdate($Plan,[string]$Workspace,[switch]$Prepare) {
    Assert-PortableRoot $Plan
    if (!$Prepare) {
        Wait-ForWorkbench $Plan
        Assert-PortableRoot $Plan
    }
    $target = if ($Prepare) {$Workspace} else {$Plan.root}
    # The real stage and backups are on the target volume so even a cross-drive
    # update can use same-volume, no-overwrite file moves.
    $stage = Get-ChildPath $target ('.mathpc-update-'+[Guid]::NewGuid().ToString('N'))
    $rows = [Collections.Generic.List[object]]::new()
    $created = [Collections.Generic.List[string]]::new()
    $keep=$false
    $made=$false
    try {
        $null = New-Item -Path $stage -ItemType Directory
        $made=$true
        Assert-PlainPath $Plan.asset
        Read-ProgramArchive $Plan $stage $rows
        if ($Prepare) {return}
        Assert-PortableRoot $Plan
        foreach ($row in $rows) {
            Add-ProgramDirectory ([IO.Path]::GetDirectoryName($row.Dest)) $created
            Install-ProgramFile $row $Plan.root $stage
        }
        Assert-Application (Get-ChildPath $Plan.root 'resources/app/package.json') (Get-ChildPath $Plan.root 'resources/app/runtime/VERSION') (Get-ChildPath $Plan.root $script:Launcher) $Plan.version
        try {Start-Workbench $Plan.root} catch {throw 'restart-failed'}
    } catch {
        $failure=$_
        if (!$Prepare) {
            try {Restore-ProgramFiles $rows $created $Plan.root $stage}
            catch {$keep=$true;throw 'rollback-failed'}
            try {
                Assert-PortableRoot $Plan
                Start-Workbench $Plan.root
                $script:PreviousRestarted=$true
            } catch {}
        }
        throw $failure
    } finally {
        if ($made -and !$keep) {
            try {Clear-Transaction $stage $rows} catch {} # Never retry by recursively deleting a directory.
        }
    }
}

function Show-UpdateResult([string]$Language,$Result) {
    $english=$Language -eq 'en'
    if ($Result.status -eq 'updated') {
        $message=if ($english) {'Update complete. MatHPC Workbench has restarted.'} else {'升级完成，MatHPC Workbench 已重新启动。'}
    } elseif ($Result.reason -eq 'rollback-failed') {
        $message=if ($english) {'Update interrupted. Backups were retained in the application folder. Restore the program before restarting.'} else {'升级中断，备份已保留在程序目录。请恢复程序文件后再启动。'}
    } elseif ($Result.reason -eq 'application-busy') {
        $message=if ($english) {'Shutdown timed out. No program files were replaced; fully quit before trying again.'} else {'程序未能及时退出，未替换程序文件。请完全退出后重试。'}
    } elseif ($Result.reason -eq 'restart-failed') {
        $message=if ($english) {'Could not restart the updated program. The previous program was restored.'} else {'新版未能重启，已恢复原程序。'}
    } elseif ($Result.restarted) {
        $message=if ($english) {'Update failed. The previous version has restarted.'} else {'升级失败，已重新启动原版本。'}
    } else {
        $message=if ($english) {'Update failed. Close the workbench completely, then try again.'} else {'升级失败，请完全退出工作台后重试。'}
    }
    try {$null=(New-Object -ComObject WScript.Shell).Popup($message,6,'MatHPC Workbench',64)} catch {}
}

function Invoke-UpdatePlan([string]$Path,[switch]$Prepare) {
    $script:PreviousRestarted=$false
    $workspace=[IO.Path]::GetDirectoryName($Path)
    $plan=$null
    $result=[ordered]@{status='failed';reason='validation-failed';restarted=$false}
    try {
        $plan=Read-PortablePlan $Path
        Invoke-PortableUpdate -Plan $plan -Workspace $workspace -Prepare:$Prepare
        $result.reason='ok'
        $result.status=if ($Prepare) {'prepared'} else {'updated'}
        $result.restarted=!$Prepare
    } catch {
        $result.restarted=$script:PreviousRestarted
        if ($_.Exception.Message -cmatch '^[a-z][a-z-]{1,45}\z') {$result.reason=$_.Exception.Message}
    }
    if (!$Prepare -and $plan) {
        try {
            $marker=Get-ChildPath $workspace 'result.json'
            $bytes=[Text.Encoding]::UTF8.GetBytes(($result | ConvertTo-Json -Compress))
            $out=[IO.File]::Open($marker,'CreateNew','Write','None')
            try {$out.Write($bytes,0,$bytes.Length)} finally {$out.Dispose()}
        } catch {}
        Show-UpdateResult $plan.language $result
    }
    return [pscustomobject]$result
}

# Dot-sourcing exposes functions for isolated tests without launching anything.
if ($MyInvocation.InvocationName -ne '.') {
    if (!$PlanPath) {exit 2}
    $outcome=Invoke-UpdatePlan -Path $PlanPath -Prepare:$Prepare
    if ($outcome.status -eq 'failed') {[Console]::Error.WriteLine($outcome.reason);exit 1}
    exit 0
}
