# Full-package regression for Windows PowerShell 5.1. Use a known-good, local
# MatHPC-Workbench-X.Y.Z-Windows-x64.zip and its independently checked SHA-256:
# .\tools\test_portable_payload.ps1 -Archive <zip> -Sha256 <digest> -ExpectedFiles <count>
# Never starts an updater or application. Uses the production archive parser
# with an empty synthetic target; only its numbered temporary files are written.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$Archive,
    [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-fA-F]{64}\z')][string]$Sha256,
    [Parameter(Mandatory=$true)][ValidateRange(1,4096)][int]$ExpectedFiles
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../electron/update-windows.ps1')
$asset=Get-LocalPath ([IO.Path]::GetFullPath($Archive))
Assert-PlainPath $asset
if ([IO.Path]::GetFileName($asset) -cnotmatch '^MatHPC-Workbench-([0-9]+\.[0-9]+\.[0-9]+)-Windows-x64\.zip\z') {throw 'package-name'}
$version=$Matches[1]
if ($version -notmatch $script:VersionPattern) {throw 'package-version'}
$temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$base=Get-ChildPath $temp ('MatHPC-ArchiveCheck-'+[Guid]::NewGuid().ToString('N'))
if ([IO.Path]::GetDirectoryName($base) -cne $temp) {throw 'test-path'}
$null=New-Item -ItemType Directory -Path $base
try {
    $root=Get-ChildPath $base 'empty'
    $stage=Get-ChildPath $base 'stage'
    $plan=[pscustomobject]@{asset=$asset;sha256=$Sha256;root=$root;version=$version}
    $rows=[Collections.Generic.List[object]]::new()
    $null=New-Item -ItemType Directory -Path $stage
    try {
        Read-ProgramArchive $plan $stage $rows
        if ($rows.Count -ne $ExpectedFiles) {throw 'incomplete-program'}
        foreach ($row in $rows) {
            if (!$row.Created -or $row.Installed -or ![IO.File]::Exists($row.New)) {throw 'incomplete-staging'}
        }
        if (Test-Path -LiteralPath $root) {throw 'unexpected-target-write'}
        "PASS: portable $version, $($rows.Count)/$ExpectedFiles program files staged, no installation"
    } finally {
        Clear-Transaction $stage $rows
    }
} finally {
    Assert-PlainPath $base
    [IO.Directory]::Delete($base,$false)
}
