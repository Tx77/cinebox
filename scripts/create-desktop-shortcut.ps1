param(
  [string]$IconPath = ''
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$applyScript = Join-Path $PSScriptRoot 'apply-icon.mjs'
$launchVbs = Join-Path $PSScriptRoot 'cinebox-launch.vbs'
$fallbackIcoPath = Join-Path $repoRoot 'apps\web\public\icons\cinebox.ico'
$desktopIcoPointer = Join-Path $repoRoot 'data\.desktop-icon-path'

if (-not [string]::IsNullOrWhiteSpace($IconPath)) {
  & node $applyScript $IconPath
} else {
  & node $applyScript
}
if ($LASTEXITCODE -ne 0) {
  throw "apply-icon.mjs failed with exit code $LASTEXITCODE"
}

$desktopIcoPath = $fallbackIcoPath
if (Test-Path $desktopIcoPointer) {
  $candidate = (Get-Content -Path $desktopIcoPointer -Raw -Encoding UTF8).Trim()
  if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path $candidate)) {
    $desktopIcoPath = $candidate
  }
}

$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'Cinebox.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$shortcut.Arguments = "`"$launchVbs`""
$shortcut.WorkingDirectory = $repoRoot
$shortcut.IconLocation = "$desktopIcoPath,0"
$shortcut.Description = 'Cinebox Private Cinema Library'
$shortcut.Save()

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ShellIconRefresh {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, string dwItem1, IntPtr dwItem2);
}
'@ -ErrorAction Stop
  # SHCNE_UPDATEITEM | SHCNF_PATHW
  [ShellIconRefresh]::SHChangeNotify(0x00002000, 0x0005, $shortcutPath, [IntPtr]::Zero)
  # SHCNE_ASSOCCHANGED | SHCNF_IDLIST
  [ShellIconRefresh]::SHChangeNotify(0x08000000, 0x0000, $null, [IntPtr]::Zero)
} catch {
  # Non-fatal fallback
}

try {
  $ie4u = Join-Path $env:SystemRoot 'System32\ie4uinit.exe'
  if (Test-Path $ie4u) {
    Start-Process -FilePath $ie4u -ArgumentList '-show' -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue
  }
} catch {
  # Non-fatal if icon cache refresh tool is unavailable
}

Write-Host "[Cinebox] Desktop shortcut updated: $shortcutPath"
Write-Host "[Cinebox] Desktop icon: $desktopIcoPath"
