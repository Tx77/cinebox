param(
  [ValidateSet('start', 'stop')]
  [string]$Action = 'start',
  [switch]$AppWindow,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dataDir = Join-Path $repoRoot 'data'
$pidFile = Join-Path $dataDir '.cinebox.pid'
$configFile = Join-Path $dataDir 'config.json'
$serverEntry = Join-Path $repoRoot 'apps\server\dist\index.js'
$webIndex = Join-Path $repoRoot 'apps\web\dist\index.html'
$logOut = Join-Path $dataDir 'server.log'
$logErr = Join-Path $dataDir 'server.err.log'

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$port = 3456
if (Test-Path $configFile) {
  try {
    $cfg = Get-Content -Path $configFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.port -and [int]$cfg.port -gt 0) {
      $port = [int]$cfg.port
    }
  } catch {
    # Fallback to default port 3456
  }
}

$healthUrl = "http://127.0.0.1:$port/api/health"
$appUrl = "http://localhost:$port"

function Test-CineboxHealth {
  try {
    $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 -ErrorAction Stop
    return [bool]$res.ok
  } catch {
    return $false
  }
}

function Find-DesktopBrowser {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
  )
  foreach ($exe in $candidates) {
    if ($exe -and (Test-Path $exe)) {
      return $exe
    }
  }
  return $null
}

if ($Action -eq 'stop') {
  $stopped = $false

  if (Test-Path $pidFile) {
    $pidText = (Get-Content -Path $pidFile -Raw).Trim()
    if ($pidText -match '^\d+$') {
      $targetPid = [int]$pidText
      $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
      if ($proc) {
        Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
        Write-Host "[Cinebox] Stopped server PID $targetPid"
        $stopped = $true
      }
    }
    Remove-Item -Path $pidFile -Force -ErrorAction SilentlyContinue
  }

  if (-not $stopped) {
    try {
      $listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
      foreach ($conn in $listeners) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -eq 'node') {
          Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
          Write-Host "[Cinebox] Stopped node listener PID $($proc.Id) on port $port"
          $stopped = $true
        }
      }
    } catch {
      # Ignore if Get-NetTCPConnection is unavailable
    }
  }

  if (-not $stopped) {
    Write-Host "[Cinebox] No running Cinebox server found on port $port."
  }
  exit 0
}

# Action: start
if (-not (Test-Path $serverEntry) -or -not (Test-Path $webIndex)) {
  Write-Host '[Cinebox] Production build missing. Running pnpm build...'
  Push-Location $repoRoot
  try {
    & pnpm build
    if ($LASTEXITCODE -ne 0) {
      throw "pnpm build failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

if (-not (Test-CineboxHealth)) {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) {
    throw 'node.exe not found in PATH.'
  }

  if ([string]::IsNullOrWhiteSpace($env:AUTO_CLOUD_SYNC)) {
    $env:AUTO_CLOUD_SYNC = 'true'
  }

  Write-Host "[Cinebox] Starting local server on port $port (AUTO_CLOUD_SYNC=$($env:AUTO_CLOUD_SYNC))..."
  $proc = Start-Process -FilePath $nodeCmd.Source `
    -ArgumentList "`"$serverEntry`"" `
    -WorkingDirectory $repoRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $logOut `
    -RedirectStandardError $logErr `
    -PassThru

  Set-Content -Path $pidFile -Value $proc.Id -Encoding ASCII

  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-CineboxHealth) {
      $ready = $true
      break
    }
    if ($proc.HasExited) {
      throw "Cinebox server exited unexpectedly (code $($proc.ExitCode)). Check $logErr"
    }
  }

  if (-not $ready) {
    throw "Timed out waiting for Cinebox health check at $healthUrl"
  }
  Write-Host "[Cinebox] Server ready at $appUrl (PID $($proc.Id))"
} else {
  Write-Host "[Cinebox] Server already running at $appUrl"
}

if (-not $NoBrowser) {
  if ($AppWindow) {
    $browser = Find-DesktopBrowser
    if ($browser) {
      Start-Process -FilePath $browser -ArgumentList "--app=$appUrl"
      Write-Host "[Cinebox] Opened desktop app window via $browser"
      exit 0
    }
  }
  Start-Process $appUrl
  Write-Host "[Cinebox] Opened $appUrl in default browser"
}
