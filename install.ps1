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

# Add a folder to another Windows user's PATH. Used when this window is
# elevated and Spotify belongs to a different profile: the normal per-user
# registry write would land on the Administrator instead. Returns $true when
# the folder is on that user's PATH afterwards.
function Add-UserPath($homeDir, $dir) {
  try {
    $sid = $null
    try {
      $sid = (Get-CimInstance Win32_UserProfile -ErrorAction Stop |
        Where-Object { $_.LocalPath -eq $homeDir } |
        Select-Object -First 1).SID
    } catch {}
    if (-not $sid) {
      try {
        $sid = (New-Object System.Security.Principal.NTAccount((Split-Path $homeDir -Leaf))).Translate(
          [System.Security.Principal.SecurityIdentifier]).Value
      } catch {}
    }
    if (-not $sid) { return $false }

    $key = "Registry::HKEY_USERS\$sid\Environment"
    if (-not (Test-Path $key)) { return $false }

    $current = (Get-ItemProperty -Path $key -Name Path -ErrorAction SilentlyContinue).Path
    $parts = @($current -split ';' | Where-Object { $_ })
    if ($parts -contains $dir) { return $true }
    $parts += $dir
    New-ItemProperty -Path $key -Name Path -Value ($parts -join ';') -PropertyType ExpandString -Force | Out-Null
    return $true
  } catch {
    return $false
  }
}

try {
  # --- Which Windows user owns Spotify? --------------------------------
  # Spotify is installed per user, inside that user's %APPDATA%\Spotify. A
  # window started with "Run as administrator" can belong to a different
  # account, so the real profile is resolved first and everything after this
  # (install folder, patch, state, launch) is pointed at it. This is what makes
  # the same one-liner work from an elevated PowerShell.
  $elevated = $false
  try {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    $elevated = (New-Object Security.Principal.WindowsPrincipal $id).IsInRole(
      [Security.Principal.WindowsBuiltInRole]::Administrator)
  } catch {}

  function Test-SpotifyApps($appsDir) {
    if (-not $appsDir) { return $false }
    foreach ($rel in 'xpui.spa', 'xpui\index.html', 'xpui\xpui.spa') {
      if (Test-Path (Join-Path $appsDir $rel)) { return $true }
    }
    return $false
  }

  function Test-SpotifyProfile($homeDir) {
    if (-not $homeDir) { return $false }
    if (Test-SpotifyApps (Join-Path $homeDir 'AppData\Roaming\Spotify\Apps')) { return $true }
    $pkgRoot = Join-Path $homeDir 'AppData\Local\Packages'
    if (Test-Path $pkgRoot) {
      $hit = Get-ChildItem $pkgRoot -Directory -Filter 'SpotifyAB.SpotifyMusic_*' -ErrorAction SilentlyContinue |
        Where-Object { Test-SpotifyApps (Join-Path $_.FullName 'LocalState\Spotify\Apps') } |
        Select-Object -First 1
      if ($hit) { return $true }
    }
    return $false
  }

  $targetHome = $env:USERPROFILE
  $redirected = $false
  $targetUser = Split-Path $targetHome -Leaf

  if ($elevated -and -not (Test-SpotifyProfile $targetHome)) {
    $candidates = @()
    Get-ChildItem (Join-Path $env:SystemDrive 'Users') -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      if ($_.Name -notmatch '^(Public|Default|Default User|All Users)$' -and (Test-SpotifyProfile $_.FullName)) {
        $stamp = 0
        foreach ($probe in 'AppData\Roaming\Spotify\Spotify.exe', 'AppData\Roaming\Spotify\Apps\xpui.spa') {
          $p = Join-Path $_.FullName $probe
          if (Test-Path $p) {
            $t = (Get-Item $p).LastWriteTimeUtc.Ticks
            if ($t -gt $stamp) { $stamp = $t }
          }
        }
        $candidates += [pscustomobject]@{ Home = $_.FullName; Name = $_.Name; Stamp = $stamp }
      }
    }
    $best = $candidates | Sort-Object Stamp -Descending | Select-Object -First 1
    if ($best) {
      $targetHome = $best.Home
      $targetUser = $best.Name
      $redirected = $true
    }
  }

  if (-not (Test-SpotifyProfile $targetHome)) {
    throw @"
Spotify was not found in any Windows profile on this PC.

Open Spotify once (so it finishes installing itself), fully quit it from the
tray, then run the same command again.
"@
  }

  if ($redirected) {
    Say "this window is elevated - patching the Spotify in $targetUser's profile"
    $env:SPICEKIT_HOME = $targetHome
    $env:USERPROFILE  = $targetHome
    $env:APPDATA      = Join-Path $targetHome 'AppData\Roaming'
    $env:LOCALAPPDATA = Join-Path $targetHome 'AppData\Local'
    if (-not $PSBoundParameters.ContainsKey('InstallDir')) {
      $InstallDir = Join-Path $env:LOCALAPPDATA 'spicekit'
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
    $spotifyExe = Join-Path $targetHome 'AppData\Roaming\Spotify\Spotify.exe'
    if (Test-Path $spotifyExe) {
      if ($elevated) {
        # explorer.exe runs as the signed-in user, so Spotify starts unelevated
        # with the right profile instead of as Administrator.
        Start-Process explorer.exe -ArgumentList ('"' + $spotifyExe + '"')
      } else {
        Start-Process $spotifyExe
      }
    }
  }

  # Put `spicekit` on PATH so updates are one word from any PowerShell.
  if (-not $NoPath) {
    if ($redirected) {
      if (Add-UserPath $targetHome $InstallDir) {
        Say "added the install folder to $targetUser's PATH (available after signing out and back in)"
      } else {
        Say "spicekit is installed - re-run this one-liner to update it later"
      }
    } else {
      $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
      $parts = @($userPath -split ';' | Where-Object { $_ })
      if ($parts -notcontains $InstallDir) {
        [Environment]::SetEnvironmentVariable('Path', (($parts + $InstallDir) -join ';'), 'User')
        Say 'added the install folder to your user PATH (new terminals pick it up)'
      }
      if (-not (($env:Path -split ';') -contains $InstallDir)) { $env:Path = "$env:Path;$InstallDir" }
    }
  }

  Say "installed to $InstallDir"
  Say 'open the Shop button in Spotify''s top bar, then switch on the plugins you want.'
  Say 'later, run "spicekit update" to pull new releases; "spicekit restore" undoes the patch.'
} catch {
  Write-Host "`nspicekit  install failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'spicekit  your Spotify was not left half-patched; fix the error and run it again.' -ForegroundColor Red
  return
}
