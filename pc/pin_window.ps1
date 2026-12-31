# AI비서 컨트롤러: 업무비서를 작은 창(?pin=1)으로 열고, 창의 핀 선택대로 맨 앞/뒤에 둔다.
# 설치: powershell -ExecutionPolicy Bypass -File pin_window.ps1 -Install   지우기: -Uninstall
param([switch]$Install, [switch]$Uninstall, [string]$Url = 'https://caterjuni9048-cell.github.io/ai-biseo-release/?pin=1')
$ErrorActionPreference = 'Stop'
$name = 'AI비서 컨트롤러'
$backName = $name + [char]0x200B   # 핀을 끄면 화면이 제목 끝에 안 보이는 글자를 붙임
$desk = [Environment]::GetFolderPath('Desktop')
$dir = Join-Path $desk 'AI비서클로드용\업무비서_일정창'
$startup = [Environment]::GetFolderPath('Startup')
$links = @((Join-Path $desk "$name.lnk"), (Join-Path $startup "$name.lnk"))
$oldLinks = @((Join-Path $desk '업무비서 일정·메모.lnk'), (Join-Path $startup '업무비서 일정·메모.lnk'))   # 옛 이름 바로가기
$me = Join-Path $dir 'pin_window.ps1'
$run = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$me`""

if ($Uninstall) {
  ($links + $oldLinks) | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { Remove-Item -LiteralPath $_ }
  Write-Host "바로가기를 지웠습니다. 떠 있는 창은 X로 닫으세요. 폴더: $dir"
  return
}
if ($Install) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  if ($PSCommandPath -ne $me) { Copy-Item -LiteralPath $PSCommandPath -Destination $me -Force }
  $oldLinks | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { Remove-Item -LiteralPath $_ }
  $sh = New-Object -ComObject WScript.Shell
  foreach ($l in $links) {
    $s = $sh.CreateShortcut($l)
    $s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $s.Arguments = $run; $s.WindowStyle = 7; $s.WorkingDirectory = $dir
    $s.Save()
  }
  # 떠 있던 옛 지킴이는 끄고 새 것으로
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*-File*pin_window.ps1*' -and $_.CommandLine -notlike '*-Install*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  Start-Process powershell.exe -ArgumentList $run -WindowStyle Hidden
  Write-Host "설치했습니다. 바탕화면 [$name] 아이콘으로 열고, 컴퓨터를 켜면 저절로 뜹니다."
  return
}

Add-Type -TypeDefinition @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class PinWin {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static string Title(IntPtr h) { var t = new StringBuilder(256); GetWindowText(h, t, 256); return t.ToString(); }
  public static IntPtr Find(string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "Chrome_WidgetWin_1") return true;
      var s = Title(h);
      if (s != title && s != title + "\u200B") return true;
      found = h; return false;
    }, IntPtr.Zero);
    return found;
  }
}
"@
[PinWin]::SetProcessDPIAware() | Out-Null
$topmost = [IntPtr](-1)

# 이미 지키는 중이면 창만 앞으로 꺼내고 끝
$first = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\biseo-pin-window', [ref]$first)
$h = [PinWin]::Find($name)
if (-not $first) {
  if ($h -ne [IntPtr]::Zero) {
    [PinWin]::ShowWindow($h, 9) | Out-Null
    # 잠깐 맨 앞에 고정해야 뒤에 있던 창이 나옴. [뒤로] 상태면 바로 고정만 풂
    [PinWin]::SetWindowPos($h, $topmost, 0, 0, 0, 0, 0x13) | Out-Null
    if ([PinWin]::Title($h) -ceq $backName) { [PinWin]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13) | Out-Null }
    [PinWin]::SetForegroundWindow($h) | Out-Null
  }
  return
}

Add-Type -AssemblyName System.Windows.Forms
$posFile = Join-Path $PSScriptRoot 'pos.txt'
if ($h -eq [IntPtr]::Zero) {
  # 평소 쓰는 브라우저(로그인이 남아 있는 곳). 크롬이 아니면 엣지
  $progId = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice' -ErrorAction SilentlyContinue).ProgId
  $order = if ($progId -like 'Chrome*') { 'chrome.exe', 'msedge.exe' } else { 'msedge.exe', 'chrome.exe' }
  $exe = $null
  foreach ($n in $order) {
    foreach ($root in 'HKCU:', 'HKLM:') {
      $p = (Get-ItemProperty "$root\Software\Microsoft\Windows\CurrentVersion\App Paths\$n" -ErrorAction SilentlyContinue).'(default)'
      if ($p -and (Test-Path -LiteralPath $p)) { $exe = $p; break }
    }
    if ($exe) { break }
  }
  if (-not $exe) { [System.Windows.Forms.MessageBox]::Show('크롬이나 엣지를 찾지 못했습니다.', $name) | Out-Null; return }
  Start-Process -FilePath $exe -ArgumentList "--app=$Url"
  for ($i = 0; $i -lt 120 -and $h -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 500; $h = [PinWin]::Find($name) }
  if ($h -eq [IntPtr]::Zero) { [System.Windows.Forms.MessageBox]::Show('창을 열지 못했습니다. 인터넷을 확인하고 아이콘을 다시 눌러 주세요.', $name) | Out-Null; return }
}

# 처음 자리: 지난번 자리, 없거나 화면 밖이면 오른쪽 끝
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$g = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero); $scale = $g.DpiX / 96; $g.Dispose()
$w = [int](340 * $scale); $ht = [int]($area.Height * 0.8); $x = $area.Right - $w; $y = $area.Top
if (Test-Path -LiteralPath $posFile) {
  $v = @((Get-Content -LiteralPath $posFile -Raw).Trim() -split ',' | ForEach-Object { [int]$_ })
  if ($v.Count -eq 4) {
    $rect = New-Object System.Drawing.Rectangle($v[0], $v[1], $v[2], $v[3])
    if ([System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.WorkingArea.IntersectsWith($rect) }) { $x, $y, $w, $ht = $v }
  }
}
[PinWin]::ShowWindow($h, 9) | Out-Null
[PinWin]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, $w, $ht, 0x40) | Out-Null

# 창이 닫힐 때까지: 핀이 켜지면 1초마다 다시 고정, [뒤로]면 고정을 풀고 누른 때 한 번 뒤로. 자리도 기억
$gone = 0; $last = ''; $sent = ''
while ($gone -lt 10) {
  Start-Sleep -Milliseconds 500
  $h = [PinWin]::Find($name)
  if ($h -eq [IntPtr]::Zero) { $gone++; continue }
  $gone = 0
  if ([PinWin]::IsIconic($h)) { continue }
  # 0x13 = 크기·자리 그대로, 초점 안 뺏음
  $title = [PinWin]::Title($h)
  if ($title -cne $backName) {
    [PinWin]::SetWindowPos($h, $topmost, 0, 0, 0, 0, 0x13) | Out-Null
    $sent = ''
  } elseif ($sent -ne 'back') {
    [PinWin]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13) | Out-Null   # 맨 앞 고정 풀기
    [PinWin]::SetWindowPos($h, [IntPtr]1, 0, 0, 0, 0, 0x13) | Out-Null      # 다른 창 뒤로
    $sent = 'back'
  }
  $r = New-Object PinWin+RECT
  if (-not [PinWin]::IsZoomed($h) -and [PinWin]::GetWindowRect($h, [ref]$r)) {
    $now = "$($r.L),$($r.T),$($r.R - $r.L),$($r.B - $r.T)"
    if ($now -ne $last) { Set-Content -LiteralPath $posFile -Value $now; $last = $now }
  }
}
