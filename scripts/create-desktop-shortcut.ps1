param(
  [string]$IconPath = ''
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$applyScript = Join-Path $PSScriptRoot 'apply-icon.mjs'
$launchVbs = Join-Path $PSScriptRoot 'cinebox-launch.vbs'
$icoPath = Join-Path $repoRoot 'apps\web\public\icons\cinebox.ico'

if (-not [string]::IsNullOrWhiteSpace($IconPath)) {
  & node $applyScript $IconPath
} else {
  & node $applyScript
}
if ($LASTEXITCODE -ne 0) {
  throw "apply-icon.mjs failed with exit code $LASTEXITCODE"
}

$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'Cinebox.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$shortcut.Arguments = "`"$launchVbs`""
$shortcut.WorkingDirectory = $repoRoot
$shortcut.IconLocation = "$icoPath,0"
$shortcut.Description = 'Cinebox Private Cinema Library'
$shortcut.Save()

try {
  $ie4u = Join-Path $env:SystemRoot 'System32\ie4uinit.exe'
  if (Test-Path $ie4u) {
    Start-Process -FilePath $ie4u -ArgumentList '-show' -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue
  }
} catch {
  # Non-fatal if icon cache refresh tool is unavailable
}

Write-Host "[Cinebox] Desktop shortcut created: $shortcutPath"
Write-Host "[Cinebox] Icon: $icoPath"
