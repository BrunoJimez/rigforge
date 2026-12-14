param(
  [Parameter(Mandatory = $true)][string]$ExePath,
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [Parameter(Mandatory = $true)][int]$Width,
  [Parameter(Mandatory = $true)][int]$Height
)

$ErrorActionPreference = 'SilentlyContinue'

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RigForgeStage {
  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsZoomed(IntPtr hWnd);
}
"@

$SW_RESTORE = 9
$SWP_NOZORDER = 0x0004
$SWP_SHOWWINDOW = 0x0040
$SWP_FRAMECHANGED = 0x0020

function Get-LoopForgeWindow {
  Get-Process -Name 'LoopForge' |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
    Select-Object -First 1
}

$process = Get-LoopForgeWindow
if (-not $process -and (Test-Path $ExePath)) {
  Start-Process -FilePath $ExePath
}

$deadline = (Get-Date).AddSeconds(25)
while (-not $process -and (Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 350
  $process = Get-LoopForgeWindow
}

if ($process) {
  $handle = $process.MainWindowHandle
  if ([RigForgeStage]::IsZoomed($handle)) {
    [void][RigForgeStage]::ShowWindow($handle, $SW_RESTORE)
    Start-Sleep -Milliseconds 180
  }
  [void][RigForgeStage]::ShowWindow($handle, $SW_RESTORE)
  [void][RigForgeStage]::SetWindowPos($handle, [IntPtr]::Zero, $X, $Y, $Width, $Height, ($SWP_NOZORDER -bor $SWP_SHOWWINDOW -bor $SWP_FRAMECHANGED))
  [void][RigForgeStage]::SetForegroundWindow($handle)
}
