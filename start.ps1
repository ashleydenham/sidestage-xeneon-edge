# Starts Sidestage and opens it full screen on the Xeneon Edge.
#   start.ps1              server and full-screen window
#   start.ps1 -ServerOnly  server only, for use with the iFrame widget in iCUE
param([switch]$ServerOnly)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "Sidestage needs Node.js 20 or newer. Install it from https://nodejs.org, then run this again."
    exit 1
}
$port = 4747
$configFile = Join-Path $here "config.json"
if (Test-Path $configFile) {
    $saved = (Get-Content $configFile -Raw -Encoding UTF8 | ConvertFrom-Json).port
    if ($saved) { $port = [int]$saved }
}

# First run only: the song dictionaries and the album picture converter
if (-not (Test-Path (Join-Path $here "node_modules\heic-convert"))) {
    $npm = Join-Path (Split-Path -Parent $node.Source) "npm.cmd"
    if (Test-Path $npm) { Start-Process -FilePath $npm -ArgumentList "ci", "--omit=dev", "--ignore-scripts" -WorkingDirectory $here -WindowStyle Hidden -Wait }
}
if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $node.Source -ArgumentList "server/index.mjs" -WorkingDirectory $here -WindowStyle Hidden
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { break }
    }
}
if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
    Write-Host "Sidestage did not start. Run 'npm start' in this folder to see why."
    exit 1
}
if ($ServerOnly) { Write-Host "Sidestage is running at http://127.0.0.1:$port"; exit 0 }

# Real pixels, so a scaled main screen does not shift the position
Add-Type -Name Dpi -Namespace Sidestage -MemberDefinition '[DllImport("shcore.dll")] public static extern int SetProcessDpiAwareness(int v);'
$null = [Sidestage.Dpi]::SetProcessDpiAwareness(2)
Add-Type -AssemblyName System.Windows.Forms
# The Edge is the screen about 3.5 times as wide as it is tall (or as tall as wide, if turned)
$edge = [System.Windows.Forms.Screen]::AllScreens | Where-Object {
    $r = [double]$_.Bounds.Width / $_.Bounds.Height
    $r -gt 3.2 -or $r -lt 0.32
} | Select-Object -First 1
if (-not $edge) { Write-Host "No Xeneon Edge found, so Sidestage will open on the main screen." }

$browser = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Host "Open http://127.0.0.1:$port in a browser on the Edge."; exit 0 }
$browserArgs = @("--user-data-dir=`"$here\data\browser`"", "--no-first-run", "--disable-features=Translate",
    "--kiosk", "http://127.0.0.1:$port/", "--edge-kiosk-type=fullscreen")
if ($edge) { $browserArgs += "--window-position=$($edge.Bounds.X),$($edge.Bounds.Y)" }

Add-Type -Namespace Sidestage -Name Window -MemberDefinition @"
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
"@
$name = [IO.Path]::GetFileNameWithoutExtension($browser)
function Find-Window {
    $ours = Get-CimInstance Win32_Process -Filter "Name='$name.exe'" |
        Where-Object { $_.CommandLine -like "*$here\data\browser*" } | ForEach-Object { $_.ProcessId }
    Get-Process $name -ErrorAction SilentlyContinue |
        Where-Object { $ours -contains $_.Id -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}
# Already open: bring that window back instead of opening a second one
$window = Find-Window
if ($window) {
    if ([Sidestage.Window]::IsIconic($window.MainWindowHandle)) { $null = [Sidestage.Window]::ShowWindow($window.MainWindowHandle, 9) }
    $null = [Sidestage.Window]::SetForegroundWindow($window.MainWindowHandle)
} else {
    Start-Process -FilePath $browser -ArgumentList $browserArgs
}
if (-not $edge) { exit 0 }

# Browsers often open on the main screen whatever they are told, so move the window and check it
$b = $edge.Bounds
$named = $false
$placed = 0
for ($i = 0; $i -lt 40 -and $placed -lt 3; $i++) {
    Start-Sleep -Milliseconds 300
    $window = Find-Window
    if (-not $window) { continue }
    if (-not $named) {
        # Its own taskbar button and icon, rather than the browser's
        $named = $true
        try {
            Add-Type -Path (Join-Path $here "taskbar.cs")
            [Sidestage.Taskbar]::NameWindow($window.MainWindowHandle, "Sidestage.XeneonEdge", "Sidestage",
                "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$here\start.ps1`"", "$here\public\icon.ico,0")
        } catch { Write-Host "Sidestage could not set its taskbar icon: $_" }
    }
    $r = New-Object Sidestage.Window+Rect
    $null = [Sidestage.Window]::GetWindowRect($window.MainWindowHandle, [ref]$r)
    if ($r.Left -eq $b.X -and $r.Top -eq $b.Y -and ($r.Right - $r.Left) -eq $b.Width -and ($r.Bottom - $r.Top) -eq $b.Height) {
        $placed++   # still in place on three checks in a row: it has settled
    } else {
        $placed = 0
        $null = [Sidestage.Window]::SetWindowPos($window.MainWindowHandle, [IntPtr]::Zero, $b.X, $b.Y, $b.Width, $b.Height, 0x0060)
    }
}
if ($placed -ge 3) {
    Write-Host "Sidestage is on the Xeneon Edge. To close it, tap it and press Alt+F4."
} else {
    Write-Host "Sidestage is open, but it would not move to the Xeneon Edge. Tap it, then press Win+Shift+Left or Right to move it."
    exit 1
}
