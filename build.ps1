<#
.SYNOPSIS
  Builds Notter into a standalone Windows executable.

.DESCRIPTION
  Produces dist\Notter.exe (frontend embedded; only needs the WebView2 runtime shipped with Windows 11).

.PARAMETER Installer
  Also build the NSIS setup and copy it to dist\.
.PARAMETER Clean
  Remove dist\, dist-web\ and the release build output first.
.PARAMETER DebugBuild
  Build the (larger, unoptimized) debug profile instead of release.

.EXAMPLE
  .\build.ps1
  .\build.ps1 -Installer
#>
[CmdletBinding()]
param(
  [switch]$Installer,
  [switch]$Clean,
  [switch]$DebugBuild
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "'$cmd' was not found. $hint" }
}
function Run($exe, [string[]]$arguments) {
  # Native tools write progress to stderr; Windows PowerShell 5.1 would treat that as a failure under 'Stop'.
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $exe @arguments } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { throw "'$exe $($arguments -join ' ')' failed with exit code $LASTEXITCODE" }
}

try {
  Step 'Checking prerequisites'
  Need node  'Install Node.js 20+ from https://nodejs.org'
  Need npm   'Install Node.js 20+ from https://nodejs.org'
  Need cargo 'Install Rust from https://rustup.rs (stable, msvc toolchain)'
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  $hasMsvc = (Test-Path $vswhere) -and (& $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)
  if (-not $hasMsvc -and -not (Get-Command link.exe -ErrorAction SilentlyContinue)) {
    throw 'MSVC C++ build tools not found. Install "Visual Studio Build Tools" with the "Desktop development with C++" workload.'
  }

  $profileDir = if ($DebugBuild) { 'debug' } else { 'release' }
  $target = Join-Path $PSScriptRoot "src-tauri\target\$profileDir"

  if ($Clean) {
    Step 'Cleaning'
    foreach ($p in 'dist', 'dist-web', $target) { if (Test-Path $p) { Remove-Item $p -Recurse -Force } }
  }

  Step 'Installing npm dependencies'
  $stale = -not (Test-Path node_modules) -or
           ((Test-Path package-lock.json) -and ((Get-Item package-lock.json).LastWriteTime -gt (Get-Item node_modules).LastWriteTime))
  if ($stale) {
    if (Test-Path package-lock.json) { Run npm @('ci') } else { Run npm @('install') }
  } else {
    Write-Host 'node_modules is up to date'
  }

  Step "Building Notter ($profileDir)"
  $tauriArgs = @('run', 'tauri', '--', 'build')
  if ($DebugBuild) { $tauriArgs += '--debug' }
  if (-not $Installer) { $tauriArgs += '--no-bundle' }
  Run npm $tauriArgs

  Step 'Collecting output'
  New-Item -ItemType Directory -Force dist | Out-Null
  $exe = Join-Path $target 'notter.exe'
  if (-not (Test-Path $exe)) { throw "Expected build output not found: $exe" }
  Copy-Item $exe (Join-Path dist 'Notter.exe') -Force

  if ($Installer) {
    $setup = Get-ChildItem (Join-Path $target 'bundle\nsis') -Filter '*-setup.exe' -ErrorAction SilentlyContinue |
             Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($setup) { Copy-Item $setup.FullName dist -Force }
    else { Write-Warning 'Installer was requested but no NSIS setup was produced.' }
  }

  Write-Host ''
  Get-ChildItem dist -File | ForEach-Object {
    Write-Host ('  {0}  ({1:N1} MB)' -f $_.FullName, ($_.Length / 1MB)) -ForegroundColor Green
  }
  Write-Host "`nDone." -ForegroundColor Green
  exit 0
}
catch {
  Write-Host "`nBuild failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
