# Run in 64-bit PowerShell on a Windows test account without an installed copy.
# The portable edition may coexist. This test never touches its data or shortcut.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Setup,
    [Parameter(Mandatory)][string]$Portable,
    [string]$ReferenceJre,
    [scriptblock]$CheckInstalled
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (![Environment]::Is64BitProcess -or $env:OS -ne 'Windows_NT') { throw 'Use 64-bit PowerShell on Windows' }
$Setup = (Resolve-Path -LiteralPath $Setup).Path
$Portable = (Resolve-Path -LiteralPath $Portable).Path
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '../VERSION') -Raw).Trim()
if ((Get-Item -LiteralPath $Setup).VersionInfo.ProductVersion -ne $version) { throw 'Wrong setup version' }
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MatHPCWorkbench'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'MatHPC Workbench\MatHPC Workbench.lnk'
if ((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $link)) {
    throw 'Run on a test account with no existing MatHPC installer registration or Start menu entry'
}
$parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$id = 'MatHPC-test-' + [guid]::NewGuid().ToString('N')
$root = Join-Path $parent $id
if (Test-Path -LiteralPath $root) { throw 'Refusing to reuse an existing test folder' }
$dest = Join-Path $root ('Test ' + [char]0x6750 + [char]0x6599)
$rt = Join-Path $dest 'resources\app\runtime'
$jre = Join-Path $rt 'jre'
$data = Join-Path $rt 'data'
$sentinel = Join-Path $data 'fixture.txt'
$exe = Join-Path $dest 'MatHPC-Workbench.exe'
$uninstaller = Join-Path $dest 'Uninstall.exe'
$stamp = Join-Path $dest '.mathpc-install.ini'
$rejected = Join-Path $root 'Keep portable'
$marker = Join-Path $rejected 'MatHPC-Workbench.exe'
function Invoke-TestProgram([string]$Path, [string]$Options, [int]$Expected) {
    $proc = Start-Process -FilePath $Path -ArgumentList $Options -WindowStyle Hidden -PassThru
    if (!$proc.WaitForExit(240000)) { throw 'Installer timed out' }
    if ($proc.ExitCode -ne $Expected) { throw "Expected exit $Expected, got $($proc.ExitCode) for $Options" }
}
function Test-InstalledTree([string]$Source, [string]$Target) {
    $files = @(Get-ChildItem -LiteralPath $Source -Force -File -Recurse)
    foreach ($item in $files) {
        $rel = $item.FullName.Substring($Source.Length + 1)
        $out = Join-Path $Target $rel
        if ((Get-FileHash -LiteralPath $item.FullName).Hash -ne (Get-FileHash -LiteralPath $out).Hash) {
            throw "File mismatch for $rel"
        }
    }
    Write-Host "Verified $($files.Count) files by SHA-256"
}
function Test-Registration {
    $reg = Get-ItemProperty -LiteralPath $key
    if ($reg.InstallLocation -ne $dest -or $reg.DisplayVersion -ne $version -or
        $reg.UninstallString -ne ('"' + $uninstaller + '"') -or
        $reg.QuietUninstallString -ne ('"' + $uninstaller + '" /S')) { throw 'Invalid registration' }
    if (!(Test-Path -LiteralPath $link) -or (New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath -ne $exe) { throw 'Invalid Start menu shortcut' }
    if (!(Select-String -LiteralPath $stamp -SimpleMatch 'State=Installed')) { throw 'Invalid install state' }
}
function Test-Preserved {
    if ([IO.File]::ReadAllText($sentinel) -cne $id) { throw 'Runtime data changed' }
}
function Uninstall-TestCopy {
    if ((Get-ItemProperty -LiteralPath $key).InstallLocation -ne $dest) { throw 'Unexpected uninstall path' }
    Invoke-TestProgram $uninstaller '/S' 0
    $until = [DateTime]::UtcNow.AddMinutes(2)
    do {
        Start-Sleep -Milliseconds 250
        if ([DateTime]::UtcNow -gt $until) { throw 'Uninstaller did not finish' }
    } while ((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $uninstaller))
    if ((Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $jre) -or (Test-Path -LiteralPath $link)) { throw 'Program, runtime or shortcut was left behind' }
}
[void][IO.Directory]::CreateDirectory($rejected)
[IO.File]::WriteAllText($marker,$id)
Write-Host "Testing $version in $root"
try {
    Invoke-TestProgram $Setup "/S /D=$rejected" 20
    if ([IO.File]::ReadAllText($marker) -cne $id -or (Test-Path -LiteralPath $key) -or
        @(Get-ChildItem -LiteralPath $rejected -Force).Count -ne 1) { throw 'Non-empty folder was changed' }
    Invoke-TestProgram $Setup "/S /D=$root\invalid;path" 20
    Write-Host 'PASS protected portable folder and invalid path'
    Invoke-TestProgram $Setup "/S /D=$dest" 0
    Test-Registration
    Test-InstalledTree $Portable $dest
    if ($ReferenceJre) { Test-InstalledTree (Resolve-Path -LiteralPath $ReferenceJre).Path $jre }
    if (@(Get-ChildItem -LiteralPath $data -Force).Count) { throw 'Fresh runtime data must be empty' }
    if (!(Test-Path -LiteralPath (Join-Path $jre 'NOTICE')) -or !(Test-Path -LiteralPath (Join-Path $jre 'legal\java.base\LICENSE'))) { throw 'Java notices missing' }
    $java = Join-Path $jre 'bin\java.exe'
    $info = & $java --version
    if ($LASTEXITCODE -or $info[0] -notmatch '^openjdk 21\.') { throw 'Incorrect Java runtime' }
    if ($CheckInstalled) { & $CheckInstalled $dest }
    Write-Host "PASS Windows registration, launcher and $($info[0])"
    [IO.File]::WriteAllText($sentinel,$id)
    $extra = Join-Path $dest 'unowned.txt'
    [IO.File]::WriteAllText($extra,$id)
    $lock = [IO.File]::Open($exe,'Open','Read','Read')
    try { Invoke-TestProgram $Setup "/S /D=$dest" 21 } finally { $lock.Dispose() }
    Invoke-TestProgram $Setup "/S /D=$root\Other location" 20
    Test-Preserved
    Invoke-TestProgram $Setup "/S /D=$dest" 0
    Test-Registration
    Test-Preserved
    Write-Host 'PASS locked file, wrong upgrade directory, in-place upgrade'
    Uninstall-TestCopy
    Test-Preserved
    if ([IO.File]::ReadAllText($extra) -cne $id -or !(Select-String -LiteralPath $stamp -SimpleMatch 'State=DataOnly')) { throw 'Unowned file or reinstall marker missing' }
    Invoke-TestProgram $Setup "/S /D=$dest" 0
    Test-Registration
    Test-Preserved
    Write-Host 'PASS uninstall preserves user data and reinstall reuses it'
    Remove-Item -LiteralPath $sentinel, $extra
    Uninstall-TestCopy
    if (Test-Path -LiteralPath $dest) { throw 'Unused installation folder was not removed' }
    Remove-Item -LiteralPath $marker
    [IO.Directory]::Delete($rejected)
    [IO.Directory]::Delete($root)
    Write-Host 'PASS clean uninstall'
} finally {
    if ((Test-Path -LiteralPath $key) -and (Test-Path -LiteralPath $uninstaller) -and
        (Get-ItemProperty -LiteralPath $key).InstallLocation -eq $dest) { Uninstall-TestCopy }
    if (Test-Path -LiteralPath $root) { Write-Warning "Review remaining test files in $root" }
}
