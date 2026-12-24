# Adds Sidestage, with its icon, to the Start menu. From there it can be pinned to the taskbar.
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Add-Type -Path (Join-Path $here "taskbar.cs")
$file = Join-Path ([Environment]::GetFolderPath("Programs")) "Sidestage.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
$link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$here\start.ps1`""
$link.WorkingDirectory = $here
$link.IconLocation = "$here\public\icon.ico,0"
$link.Description = "Touch apps for the Xeneon Edge"
$link.WindowStyle = 7
$link.Save()
[Sidestage.Taskbar]::NameShortcut($file, "Sidestage.XeneonEdge")
Write-Host "Sidestage is in the Start menu. To pin it, find it there, right-click it and choose Pin to taskbar."
