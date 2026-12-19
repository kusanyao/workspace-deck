# 测试辅助：自动点击 workspace-deck 进程弹出的原生确认对话框
# 用法: powershell -NoProfile -ExecutionPolicy Bypass -File tools/click-native-dialog.ps1 -Choice yes|no
param(
  [string]$ProcName = "workspace-deck",
  [ValidateSet("yes", "no")]
  [string]$Choice = "yes",
  [int]$TimeoutSec = 15
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Dlg32 {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWnd, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
}
"@

$pids = @(Get-Process -Name $ProcName -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$deadline = (Get-Date).AddSeconds($TimeoutSec)
$done = $false

function Test-CancelText([string]$t) {
  if ([string]::IsNullOrWhiteSpace($t)) { return $false }
  foreach ($w in @("取消", "否", "关闭", "Cancel", "&No", "No", "Close")) {
    if ($t -eq $w -or $t -eq ($w + "(&C)") -or $t -like "$w*") { return $true }
  }
  return $false
}

while ((Get-Date) -lt $deadline -and -not $done) {
  $script:dlg = [IntPtr]::Zero
  $topCb = [Dlg32+EnumProc] {
    param($h, $l)
    if (-not [Dlg32]::IsWindowVisible($h)) { return $true }
    $p = 0
    [Dlg32]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null
    if ($pids -contains [int]$p) {
      $sb = New-Object System.Text.StringBuilder 64
      [Dlg32]::GetClassName($h, $sb, 64) | Out-Null
      if ($sb.ToString() -eq "#32770") { $script:dlg = $h; return $false }
    }
    return $true
  }
  [Dlg32]::EnumWindows($topCb, [IntPtr]::Zero) | Out-Null
  if ($script:dlg -ne [IntPtr]::Zero) {
    $script:buttons = New-Object System.Collections.ArrayList
    $childCb = [Dlg32+EnumProc] {
      param($ch, $l)
      $cls = New-Object System.Text.StringBuilder 64
      [Dlg32]::GetClassName($ch, $cls, 64) | Out-Null
      if ($cls.ToString() -eq "Button" -and [Dlg32]::IsWindowVisible($ch)) {
        $txt = New-Object System.Text.StringBuilder 128
        [Dlg32]::GetWindowText($ch, $txt, 128) | Out-Null
        [void]$script:buttons.Add(@{ h = $ch; text = $txt.ToString() })
      }
      return $true
    }
    [Dlg32]::EnumChildWindows($script:dlg, $childCb, [IntPtr]::Zero) | Out-Null
    $target = $null
    if ($Choice -eq "yes") {
      foreach ($b in $script:buttons) {
        if (-not (Test-CancelText $b.text)) { $target = $b; break }
      }
    } else {
      foreach ($b in $script:buttons) {
        if (Test-CancelText $b.text) { $target = $b; break }
      }
    }
    if ($null -eq $target -and $script:buttons.Count -gt 0) {
      $target = if ($Choice -eq "yes") { $script:buttons[0] } else { $script:buttons[$script:buttons.Count - 1] }
    }
    if ($null -ne $target) {
      [Dlg32]::PostMessage($target.h, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
      Write-Output ("clicked:" + $Choice + ":" + $target.text)
      $done = $true
    }
  } else {
    Start-Sleep -Milliseconds 150
  }
}

if ($done) { exit 0 }
Write-Output "dialog-not-found"
exit 1
