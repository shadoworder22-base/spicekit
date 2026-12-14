# spicekit installer for Windows
#
#   iwr -useb https://raw.githubusercontent.com/shadoworder22-base/spicekit/main/install.ps1 | iex
#
# Downloads spicekit, gets Node.js 18+ if it is missing, applies the patch and
# launches Spotify. Re-run any time to update; it is safe to run again.

[CmdletBinding()]
param(
  [string]$Repo       = 'shadoworder22-base/spicekit',
  [string]$Branch     = 'main',
  [string]$ZipUrl     = '',
  [string]$Theme      = 'default',
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'spicekit'),
  [switch]$SkipApply,
  [switch]$NoLaunch,
  [switch]$NoPath,
  [switch]$Force
)

$ExplicitZip = $ZipUrl

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

function Say($m) { Write-Host "spicekit  $m" -ForegroundColor Cyan }

try {
  # --- Don't install from an elevated window ---------------------------
  # Spotify lives in the normal user's profile. An Administrator window sees
  # the Administrator profile instead, which never has it, so the patch would
  # fail after downloading everything. Stop before touching anything.
  $elevated = $false
  try {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    $elevated = (New-Object Security.Principal.WindowsPrincipal $id).IsInRole(
      [Security.Principal.WindowsBuiltInRole]::Administrator)
  } catch {}
  if ($elevated -and -not (Test-Path (Join-Path $env:APPDATA 'Spotify\Apps'))) {
    # If another Windows user owns the Spotify install, this window is the wrong
    # one. Say which user it is instead of patching a profile the person cannot
    # update later.
    $others = @()
    Get-ChildItem (Join-Path $env:SystemDrive 'Users') -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      if (Test-Path (Join-Path $_.FullName 'AppData\Roaming\Spotify\Apps')) { $others += $_.Name }
    }
    if ($others.Count -gt 0) {
      throw @"
This window is running as Administrator, but Spotify is installed for the
Windows user "$($others[0])". A patch from here would not be seen by that
Spotify, and "spicekit update" would not work for them.

Close this window, open a normal PowerShell (Start menu -> "Windows PowerShell",
do NOT use "Run as administrator"), and run the same command again.
"@
    }
  }

  # --- Node.js ---------------------------------------------------------
  $node = $null
  $onPath = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($onPath) {
    try {
      $major = [int]((& $onPath.Source -v).TrimStart('v').Split('.')[0])
      if ($major -ge 18) { $node = $onPath.Source }
    } catch {}
  }

  $portableRoot = Join-Path $InstallDir '.node'
  if (-not $node -and (Test-Path $portableRoot)) {
    $found = Get-ChildItem $portableRoot -Filter node.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $node = $found.FullName }
  }

  if (-not $node) {
    Say 'Node.js 18+ not found - downloading a portable copy'
    $arch = switch ($env:PROCESSOR_ARCHITECTURE) {
      'ARM64' { 'win-arm64' }
      'x86'   { 'win-x86' }
      default { 'win-x64' }
    }
    $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json' -UseBasicParsing) |
      Where-Object { $_.lts } | Select-Object -First 1
    if (-not $lts) { throw 'Could not find the latest Node.js LTS release.' }
    $ver  = $lts.version
    $name = "node-$ver-$arch"
    $tmpNode = Join-Path $env:TEMP ('spicekit-node-' + [guid]::NewGuid().ToString('n') + '.zip')
    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$ver/$name.zip" -OutFile $tmpNode
    New-Item -ItemType Directory -Force -Path $portableRoot | Out-Null
    Expand-Archive -Path $tmpNode -DestinationPath $portableRoot -Force
    Remove-Item $tmpNode -Force
    $node = Join-Path $portableRoot "$name\node.exe"
  }
  if (-not (Test-Path $node)) { throw 'Node.js could not be installed.' }

  $nodeRoot = Split-Path $node
  $npmCli = Join-Path $nodeRoot 'node_modules\npm\bin\npm-cli.js'
  if (-not (Test-Path $npmCli)) {
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCmd) { throw 'npm was not found next to Node.js.' }
    $npmCli = $npmCmd.Source
  }

  # --- Download spicekit ----------------------------------------------
  if (-not $ZipUrl) {
    if ($Repo -match 'REPLACE_ME') {
      throw 'This installer is not configured. Set $Repo at the top to your GitHub "user/repo".'
    }
    $ZipUrl = "https://codeload.github.com/$Repo/zip/refs/heads/$Branch"
  }

  Say 'downloading spicekit'
  $tmpZip = Join-Path $env:TEMP ('spicekit-' + [guid]::NewGuid().ToString('n') + '.zip')
  $tmpDir = Join-Path $env:TEMP ('spicekit-' + [guid]::NewGuid().ToString('n'))
  if (Test-Path -LiteralPath $ZipUrl) {
    Copy-Item -LiteralPath $ZipUrl $tmpZip -Force
  } else {
    Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $tmpZip
  }
  Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
  Remove-Item $tmpZip -Force

  $root = $null
  if (Test-Path (Join-Path $tmpDir 'bin\spicekit.js')) {
    $root = Get-Item $tmpDir
  } else {
    $root = Get-ChildItem $tmpDir -Directory |
      Where-Object { Test-Path (Join-Path $_.FullName 'bin\spicekit.js') } |
      Select-Object -First 1
  }
  if (-not $root) {
    throw 'The download did not look like spicekit (bin/spicekit.js missing).'
  }

  # --- Install ---------------------------------------------------------
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  foreach ($dir in 'assets', 'src', 'bin') {
    $old = Join-Path $InstallDir $dir
    if (Test-Path $old) { Remove-Item $old -Recurse -Force }
  }
  Copy-Item (Join-Path $root.FullName '*') $InstallDir -Recurse -Force
  Remove-Item $tmpDir -Recurse -Force

  # Remember where updates come from so `spicekit update` works later.
  $config = @{ branch = $Branch }
  if ($Repo -notmatch 'REPLACE_ME') { $config.repo = $Repo }
  if ($ExplicitZip) { $config.zip = $ExplicitZip }
  $config | ConvertTo-Json | Set-Content -Path (Join-Path $InstallDir 'install.json') -Encoding ASCII

  Say 'installing dependencies'
  Push-Location $InstallDir
  try {
    if ($npmCli -like '*.js') {
      & $node $npmCli install --omit=dev --no-audit --no-fund --loglevel=error
    } else {
      & $npmCli install --omit=dev --no-audit --no-fund --loglevel=error
    }
    if ($LASTEXITCODE -ne 0) { throw "npm install failed (exit $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }

  # A shim so `spicekit.cmd restore` works next to the install.
  $shim = Join-Path $InstallDir 'spicekit.cmd'
  @"
@echo off
"$node" "%~dp0bin\spicekit.js" %*
"@ | Set-Content -Path $shim -Encoding ASCII

  # --- Apply -----------------------------------------------------------
  if ($SkipApply) {
    Say 'skipping the Spotify patch (-SkipApply)'
  } else {
    if (Get-Process Spotify -ErrorAction SilentlyContinue) {
      Say 'closing Spotify'
      Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue
      for ($i = 0; $i -lt 20 -and (Get-Process Spotify -ErrorAction SilentlyContinue); $i++) {
        Start-Sleep -Milliseconds 500
      }
    }

    Say 'applying theme and plugins'
    & $node (Join-Path $InstallDir 'bin\spicekit.js') apply --theme $Theme
    if ($LASTEXITCODE -ne 0) { throw "spicekit apply failed (exit $LASTEXITCODE)." }
  }

  if (-not $SkipApply -and -not $NoLaunch) {
    $spotifyExe = Join-Path $env:APPDATA 'Spotify\Spotify.exe'
    if (Test-Path $spotifyExe) { Start-Process $spotifyExe }
  }

  # Put `spicekit` on PATH so updates are one word from any PowerShell.
  if (-not $NoPath) {
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts = @($userPath -split ';' | Where-Object { $_ })
    if ($parts -notcontains $InstallDir) {
      [Environment]::SetEnvironmentVariable('Path', (($parts + $InstallDir) -join ';'), 'User')
      Say 'added the install folder to your user PATH (new terminals pick it up)'
    }
    if (-not (($env:Path -split ';') -contains $InstallDir)) { $env:Path = "$env:Path;$InstallDir" }
  }

  Say "installed to $InstallDir"
  Say 'open the Shop button in Spotify''s top bar, then switch on the plugins you want.'
  Say 'later, run "spicekit update" to pull new releases; "spicekit restore" undoes the patch.'
} catch {
  Write-Host "`nspicekit  install failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'spicekit  your Spotify was not left half-patched; fix the error and run it again.' -ForegroundColor Red
  return
}
