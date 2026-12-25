# Puts a downloaded version of Sidestage in place of this one. Started by the Update button in Settings.
# config.json and the data folder are left alone. If the new version won't start, the old one is put back.
param([Parameter(Mandatory)][string]$From, [Parameter(Mandatory)][string]$To, [int]$WaitFor)
$ErrorActionPreference = "Stop"
$log = Join-Path $To "data\update.log"
$old = Join-Path $To "data\previous"
function Write-Step($text) { "$(Get-Date -Format s) $text" | Out-File $log -Append -Encoding utf8 }
function Copy-Version($source, $target) {
    & "$env:SystemRoot\System32\robocopy.exe" $source $target /E /XD data node_modules .git /XF config.json /R:5 /W:1 /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "copying failed ($LASTEXITCODE)" }
}
# Not Start-Process -Wait: that would also wait for the server it starts, which never ends.
function Wait-Exit($p) { $null = $p.Handle; $p.WaitForExit() }
function Install-Packages {
    $npm = Join-Path (Split-Path -Parent (Get-Command node).Source) "npm.cmd"
    $p = Start-Process $npm -ArgumentList "ci", "--omit=dev", "--ignore-scripts" -WorkingDirectory $To -WindowStyle Hidden -PassThru
    Wait-Exit $p
    if ($p.ExitCode) { throw "npm ci failed ($($p.ExitCode))" }
}
function Start-Sidestage {
    $p = Start-Process powershell.exe -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$To\start.ps1`"", "-ServerOnly" -WindowStyle Hidden -PassThru
    Wait-Exit $p
    if ($p.ExitCode) { throw "Sidestage did not start" }
}

Set-Location $env:TEMP
Write-Step "Starting"
try { Wait-Process -Id $WaitFor -Timeout 20 -ErrorAction Stop } catch [Microsoft.PowerShell.Commands.ProcessCommandException] {} catch { Write-Step "Sidestage did not close, so nothing was changed"; exit 1 }
$packages = (Get-FileHash (Join-Path $To "package-lock.json")).Hash -ne (Get-FileHash (Join-Path $From "package-lock.json")).Hash
try {
    if (Test-Path $old) { Remove-Item $old -Recurse -Force }
    Copy-Version $To $old
    Copy-Version $From $To
    if ($packages) { Install-Packages }
    Start-Sidestage
    Write-Step "Updated"
} catch {
    Write-Step "Failed: $_. Putting the old version back"
    Copy-Version $old $To
    if ($packages) { try { Install-Packages } catch { Write-Step "$_" } }
    Start-Sidestage
}
