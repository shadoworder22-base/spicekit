# spicekit installer for Windows
#
#   iwr -useb https://raw.githubusercontent.com/shadoworder22-base/spicekit/main/install.ps1 | iex
#
# Downloads spicekit, gets Node.js 18+ if it is missing, verifies Discord
# server membership with a browser sign-in, applies the patch and launches
# Spotify. Re-run any time to update; it is safe to run again.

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
$DiscordInvite = 'https://discord.gg/u6jFsJWPB8'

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
      if (Test-Path -LiteralPath (Join-Path $appsDir $rel)) { return $true }
    }
    return $false
  }

  # Every folder that can hold Spotify's UI files for one Windows profile:
  # classic desktop install, per-user LocalAppData, and the Microsoft Store
  # package layouts.
  function Get-SpotifyAppsDirs($homeDir) {
    if (-not $homeDir) { return @() }
    $dirs = @()
    foreach ($rel in 'AppData\Roaming\Spotify\Apps', 'AppData\Local\Spotify\Apps',
                       'AppData\Roaming\Spotify', 'AppData\Local\Spotify') {
      $p = Join-Path $homeDir $rel
      if (Test-Path -LiteralPath $p) { $dirs += $p }
    }
    $pkgRoot = Join-Path $homeDir 'AppData\Local\Packages'
    if (Test-Path -LiteralPath $pkgRoot) {
      Get-ChildItem -LiteralPath $pkgRoot -Directory -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like 'SpotifyAB.SpotifyMusic_*' } | ForEach-Object {
          foreach ($rel in 'LocalState\Spotify\Apps', 'LocalState\Spotify',
                             'LocalCache\Roaming\Spotify\Apps', 'LocalCache\Roaming\Spotify') {
            $p = Join-Path $_.FullName $rel
            if (Test-Path -LiteralPath $p) { $dirs += $p }
          }
        }
    }
    return @($dirs | Select-Object -Unique)
  }

  # All Windows profile folders on this PC (registry first, so profiles on
  # another drive are covered; C:\Users and running Spotify.exe as fallbacks).
  function Get-ProfileHomes {
    $candidates = @($env:USERPROFILE)
    try {
      Get-ChildItem 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList' -ErrorAction Stop |
        ForEach-Object {
          $v = (Get-ItemProperty -LiteralPath $_.PSPath -Name ProfileImagePath -ErrorAction SilentlyContinue).ProfileImagePath
          if ($v) { $candidates += $v }
        }
    } catch {}
    try {
      Get-ChildItem -LiteralPath (Join-Path $env:SystemDrive 'Users') -Directory -Force -ErrorAction SilentlyContinue |
        ForEach-Object { $candidates += $_.FullName }
    } catch {}
    try {
      Get-Process Spotify -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Path -and $_.Path -match '^([A-Za-z]:\\Users\\[^\\]+)') { $candidates += $Matches[1] }
      }
    } catch {}

    $homes = @()
    foreach ($c in $candidates) {
      if (-not $c) { continue }
      $leaf = Split-Path $c -Leaf
      if ($c -match '\\(System32|ServiceProfiles)(\\|$)' -or $leaf -match '^(Public|Default|Default User|All Users)$') { continue }
      if (-not (Test-Path -LiteralPath $c)) { continue }
      try { $full = (Get-Item -LiteralPath $c -Force).FullName } catch { continue }
      if ($homes -notcontains $full) { $homes += $full }
    }
    return $homes
  }

  # Returns the Apps folder holding the bundle for a profile, or $null.
  function Find-SpotifyApps($homeDir) {
    $dirs = @(Get-SpotifyAppsDirs $homeDir)
    foreach ($d in $dirs) {
      if (Test-SpotifyApps $d) { return $d }
    }
    # Unknown layout: look a few levels down inside the Spotify folders.
    foreach ($d in $dirs) {
      try {
        $hit = Get-ChildItem -LiteralPath $d -Recurse -Depth 4 -Force -ErrorAction SilentlyContinue |
          Where-Object { $_.Name -eq 'xpui.spa' -or ($_.Name -eq 'index.html' -and $_.Directory.Name -eq 'xpui') } |
          Select-Object -First 1
        if ($hit) {
          if ($hit.Name -eq 'index.html') { return $hit.Directory.Parent.FullName }
          return $hit.Directory.FullName
        }
      } catch {}
    }
    return $null
  }

  $profiles = @(Get-ProfileHomes)

  # Microsoft Store Spotify keeps its UI bundle inside the app package
  # (Program Files\WindowsApps\SpotifyAB.SpotifyMusic_...\Apps), not in the
  # user's AppData. Get-AppxPackage gives the exact folder; the owning profile
  # is the one with the package's data folder (AppData\Local\Packages\...).
  $storePkgs = @()
  try { $storePkgs += Get-AppxPackage -Name 'SpotifyAB.SpotifyMusic' -ErrorAction SilentlyContinue } catch {}
  if ($elevated) {
    try { $storePkgs += Get-AppxPackage -AllUsers -Name 'SpotifyAB.SpotifyMusic' -ErrorAction SilentlyContinue } catch {}
  }
  $storeHits = @()
  foreach ($pkg in $storePkgs) {
    if (-not $pkg.InstallLocation) { continue }
    $storeApps = Join-Path $pkg.InstallLocation 'Apps'
    if (-not (Test-SpotifyApps $storeApps)) { continue }
    $pkgHomes = @()
    foreach ($h in $profiles) {
      if ($pkg.PackageFamilyName -and (Test-Path -LiteralPath (Join-Path $h ('AppData\Local\Packages\' + $pkg.PackageFamilyName)))) {
        $pkgHomes += $h
      }
    }
    if ($pkgHomes.Count -eq 0) { $pkgHomes = @(($env:USERPROFILE).TrimEnd('\')) }
    foreach ($h in $pkgHomes) {
      $storeHits += [pscustomobject]@{ Home = $h; Name = (Split-Path $h -Leaf); Apps = $storeApps }
    }
  }

  $scan = @()
  foreach ($h in $profiles) {
    $apps = Find-SpotifyApps $h
    if ($apps) {
      $scan += [pscustomobject]@{ Home = $h; Name = (Split-Path $h -Leaf); Apps = $apps }
    }
  }
  foreach ($s in $storeHits) {
    $dup = @($scan | Where-Object { $_.Home -ieq $s.Home -and $_.Apps -ieq $s.Apps })
    if ($dup.Count -eq 0) { $scan += $s }
  }

  $found = @()
  foreach ($item in $scan) {
    $stamp = 0
    $apps = $item.Apps
    foreach ($probe in (Join-Path $apps 'xpui.spa'), (Join-Path $apps 'xpui\xpui.spa'), (Join-Path $apps 'xpui\index.html')) {
      try {
        if (Test-Path -LiteralPath $probe) {
          $t = (Get-Item -LiteralPath $probe).LastWriteTimeUtc.Ticks
          if ($t -gt $stamp) { $stamp = $t }
        }
      } catch {}
    }
    $found += [pscustomobject]@{
      Home = $item.Home
      Name = $item.Name
      Apps = $apps
      Stamp = $stamp
    }
  }

  $targetHome = ($env:USERPROFILE).TrimEnd('\')
  $targetApps = $null
  $redirected = $false
  $targetUser = Split-Path $targetHome -Leaf

  $mine = @($found | Where-Object { $_.Home -ieq $targetHome }) | Select-Object -First 1
  if ($mine) {
    $targetApps = $mine.Apps
  } elseif ($elevated -and $found.Count -gt 0) {
    $best = $found | Sort-Object Stamp -Descending | Select-Object -First 1
    $targetHome = $best.Home
    $targetApps = $best.Apps
    $targetUser = $best.Name
    $redirected = ($targetHome -ine ($env:USERPROFILE).TrimEnd('\'))
  }

  if (-not $targetApps) {
    if ($found.Count -gt 0) {
      $owner = $found[0].Name
      throw @"
Spotify is installed for the Windows user "$owner", not for this window's user.

Log in as "$owner", open a normal PowerShell (not "Run as administrator") and
run the same command again - or open this PowerShell as Administrator so it can
reach that profile.
"@
    }
    # Say exactly what was looked at so the next message can be specific.
    $diag = @()
    foreach ($h in $profiles) {
      $name = Split-Path $h -Leaf
      $dirs = @(Get-SpotifyAppsDirs $h)
      if ($dirs.Count -gt 0) { $diag += "$name (Spotify folder found, UI files missing)" }
      else { $diag += "$name (no Spotify folder)" }
    }
    $diagText = if ($diag.Count -gt 0) { $diag -join '; ' } else { 'no user profiles readable' }
    throw @"
Spotify was not found on this PC. Checked: $diagText.

Install the Spotify desktop app for your normal Windows user (spotify.com/download
- the Microsoft Store version works too), open it once and log in, fully quit it
from the tray, then run the same command again.
"@
  }

  if ($targetHome -ine $env:USERPROFILE) {
    if ($redirected) {
      Say "this window is elevated - patching the Spotify in $targetUser's profile"
      $env:USERPROFILE  = $targetHome
      $env:APPDATA      = Join-Path $targetHome 'AppData\Roaming'
      $env:LOCALAPPDATA = Join-Path $targetHome 'AppData\Local'
      if (-not $PSBoundParameters.ContainsKey('InstallDir')) {
        $InstallDir = Join-Path $env:LOCALAPPDATA 'spicekit'
      }
    }
  }
  $env:SPICEKIT_HOME = $targetHome
  $env:SPICEKIT_APPS_DIR = $targetApps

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
    Say 'verifying Discord server membership'
    Write-Host '  a browser window will open so you can approve the Discord check.' -ForegroundColor DarkGray
    & $node (Join-Path $InstallDir 'bin\spicekit.js') login
    if ($LASTEXITCODE -ne 0) {
      throw "Discord membership check failed. Join $($DiscordInvite) and run the installer again (or run 'spicekit login' then 'spicekit apply')."
    }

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
    if (Test-Path -LiteralPath $spotifyExe) {
      if ($elevated) {
        # explorer.exe runs as the signed-in user, so Spotify starts unelevated
        # with the right profile instead of as Administrator.
        Start-Process explorer.exe -ArgumentList ('"' + $spotifyExe + '"')
      } else {
        Start-Process $spotifyExe
      }
    } else {
      # Microsoft Store Spotify: open its app entry through Explorer.
      $appId = $null
      try {
        $pkg = @(Get-AppxPackage -Name 'SpotifyAB.SpotifyMusic' -ErrorAction SilentlyContinue) | Select-Object -First 1
        if (-not $pkg -and $elevated) {
          $pkg = @(Get-AppxPackage -AllUsers -Name 'SpotifyAB.SpotifyMusic' -ErrorAction SilentlyContinue) | Select-Object -First 1
        }
        if ($pkg -and $pkg.PackageFamilyName) {
          $appName = 'Spotify'
          $manifest = Join-Path $pkg.InstallLocation 'AppxManifest.xml'
          if (Test-Path -LiteralPath $manifest) {
            $xml = Get-Content -LiteralPath $manifest -Raw -ErrorAction SilentlyContinue
            if ($xml -and $xml -match '<Application[^>]*\bId="([^"]+)"') { $appName = $Matches[1] }
          }
          $appId = $pkg.PackageFamilyName + '!' + $appName
        }
      } catch {}
      if ($appId) {
        Start-Process explorer.exe -ArgumentList ('shell:AppsFolder\' + $appId)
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
