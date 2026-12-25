# Keeps the Xeneon Edge for Sidestage. While the Sidestage window is open, it stays on top and in
# place, and any other window that lands on the Edge is moved to the main screen.
# It stops, and lets go of the screen, when its input closes. Closing Sidestage (Alt+F4) also frees the screen.
param([Parameter(Mandatory)][string]$BrowserData, [switch]$Once)
$ErrorActionPreference = "Stop"

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Guard {
    delegate bool EachWindow(IntPtr h, IntPtr l);
    delegate bool EachScreen(IntPtr m, IntPtr dc, ref Rect r, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct ScreenInfo { public int Size; public Rect All, Work; public uint Flags; }
    [DllImport("shcore.dll")] static extern int SetProcessDpiAwareness(int v);
    [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow f, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EachScreen f, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref ScreenInfo i);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);

    const uint Quiet = 0x4010;                 // don't activate, don't wait for the other program
    static readonly IntPtr OnTop = new IntPtr(-1), NotOnTop = new IntPtr(-2);
    static readonly HashSet<string> Shell = new HashSet<string> { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW" };
    static readonly Dictionary<IntPtr, List<DateTime>> moves = new Dictionary<IntPtr, List<DateTime>>();
    static IntPtr ours;
    static uint oursPid;

    public static void Start() { SetProcessDpiAwareness(2); }
    public static bool Found { get { return ours != IntPtr.Zero && IsWindow(ours); } }

    static string ClassOf(IntPtr h) { var s = new StringBuilder(80); GetClassName(h, s, 80); return s.ToString(); }
    static uint PidOf(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
    static bool Hidden(IntPtr h) { int v; return !IsWindowVisible(h) || (DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0); }

    /// The browser window that belongs to one of these processes.
    public static void Find(int[] pids) {
        ours = IntPtr.Zero;
        var ids = new HashSet<uint>(); foreach (var p in pids) ids.Add((uint)p);
        EnumWindows((h, l) => {
            if (!ids.Contains(PidOf(h)) || !IsWindowVisible(h) || ClassOf(h) != "Chrome_WidgetWin_1") return true;
            ours = h; oursPid = PidOf(h); return false;
        }, IntPtr.Zero);
    }

    /// Lets go: other windows may cover Sidestage again.
    public static void Release() { if (Found) SetWindowPos(ours, NotOnTop, 0, 0, 0, 0, Quiet | 0x0003); }

    /// One look around. Returns what was done, for the log.
    public static string Tick() {
        IntPtr edge = IntPtr.Zero; ScreenInfo e = new ScreenInfo(), main = new ScreenInfo();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref Rect r, IntPtr l) => {
            var i = new ScreenInfo(); i.Size = Marshal.SizeOf(typeof(ScreenInfo));
            if (!GetMonitorInfo(m, ref i)) return true;
            double shape = (double)(i.All.Right - i.All.Left) / (i.All.Bottom - i.All.Top);
            if ((i.Flags & 1) != 0) main = i;
            else if (edge == IntPtr.Zero && (shape > 3.2 || shape < 0.32)) { edge = m; e = i; }
            return true;
        }, IntPtr.Zero);
        // The Edge is unplugged, asleep or the only screen: never cover the main one.
        if (edge == IntPtr.Zero || main.Size == 0) { Release(); return ""; }

        string did = "";
        Rect now; GetWindowRect(ours, out now);
        bool min = IsIconic(ours);
        if (min) { ShowWindowAsync(ours, 4); did += "restored;"; }
        bool placed = now.Left == e.All.Left && now.Top == e.All.Top && now.Right == e.All.Right && now.Bottom == e.All.Bottom;
        bool top = (GetWindowLong(ours, -20) & 8) != 0;
        bool dragging = (GetAsyncKeyState(1) & 0x8000) != 0;

        bool above = true, covered = false;
        var strays = new List<IntPtr>();
        EnumWindows((h, l) => {          // from the top down
            if (h == ours) { above = false; return true; }
            if (PidOf(h) == oursPid || Hidden(h) || IsIconic(h)) return true;
            int ex = GetWindowLong(h, -20);
            if ((ex & 0x20) != 0) return true;                       // clicks go through it: an overlay
            Rect r; GetWindowRect(h, out r);
            int w = Math.Min(r.Right, e.All.Right) - Math.Max(r.Left, e.All.Left), t = Math.Min(r.Bottom, e.All.Bottom) - Math.Max(r.Top, e.All.Top);
            if (w <= 16 || t <= 16) return true;                     // a maximised neighbour overlaps by a few pixels
            if (above) covered = true;
            if ((ex & 0x08000080) != 0 || Shell.Contains(ClassOf(h))) return true; // menus, tool windows and Windows itself
            if (MonitorFromWindow(h, 2) == edge) strays.Add(h);
            return true;
        }, IntPtr.Zero);

        if (min || !placed || !top || covered) {
            SetWindowPos(ours, OnTop, e.All.Left, e.All.Top, e.All.Right - e.All.Left, e.All.Bottom - e.All.Top, Quiet);
            if (!min) did += "raised;";
        }
        if (!dragging) foreach (var h in strays) if (MayMove(h)) { Move(h, e.All, main); did += "moved " + ClassOf(h) + ";"; }
        return did;
    }

    /// A window that keeps coming back is left where it is, underneath, instead of being fought over.
    static bool MayMove(IntPtr h) {
        List<DateTime> past;
        if (!moves.TryGetValue(h, out past)) moves[h] = past = new List<DateTime>();
        past.RemoveAll(t => DateTime.UtcNow - t > TimeSpan.FromMinutes(5));
        if (past.Count >= 3) return false;
        past.Add(DateTime.UtcNow);
        return true;
    }

    static void Move(IntPtr h, Rect edge, ScreenInfo main) {
        Rect r; GetWindowRect(h, out r);
        bool zoomed = IsZoomed(h);
        bool full = !zoomed && r.Left <= edge.Left && r.Top <= edge.Top && r.Right >= edge.Right && r.Bottom >= edge.Bottom;
        Rect to = full ? main.All : main.Work;
        int tw = to.Right - to.Left, th = to.Bottom - to.Top;
        int w = full ? tw : Math.Min(r.Right - r.Left, tw * 9 / 10), t = full ? th : Math.Min(r.Bottom - r.Top, th * 9 / 10);
        if (zoomed) ShowWindowAsync(h, 4);
        SetWindowPos(h, IntPtr.Zero, to.Left + (tw - w) / 2, to.Top + (th - t) / 2, w, t, Quiet | 0x0004);
        if (zoomed) ShowWindowAsync(h, 3);
    }
}
"@

function Find-Sidestage {
    $ids = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($BrowserData, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.CommandLine -notmatch ' --type=' } |
        ForEach-Object { [int]$_.ProcessId })
    if ($ids.Count) { [Guard]::Find($ids) }
}

[Guard]::Start()
if ($Once) { Find-Sidestage; if ([Guard]::Found) { [Guard]::Tick() } else { "not open" }; exit 0 }
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$closed = $stdin.ReadLineAsync()
$look = 0
while (-not $closed.IsCompleted) {
    try {
        if ([Guard]::Found) {
            $did = [Guard]::Tick()
            if ($did) { [Console]::Out.WriteLine($did); [Console]::Out.Flush() }
        } elseif ($look-- -le 0) { Find-Sidestage; $look = 6 }
    } catch { [Console]::Out.WriteLine("error $_") }
    Start-Sleep -Milliseconds 500
}
[Guard]::Release()
