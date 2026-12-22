# Long-running helper for Sidestage. Prints one JSON line about twice a second with what
# Windows' media controls report and which game is running. Reads commands on stdin:
# toggle, next, prev, seek <seconds>.
param([string]$GameList = "")
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]

function Wait-Result($op, [type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(3000)) { throw "timed out" }
    $task.Result
}

$sessionType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$manager = Wait-Result ($sessionType::RequestAsync()) $sessionType

function Get-CurrentSession {
    $all = @($manager.GetSessions())
    $playing = $all | Where-Object { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq "Playing" } | Select-Object -First 1
    if ($playing) { return $playing }
    return $manager.GetCurrentSession()
}

function Read-Art($thumb) {
    $stream = Wait-Result ($thumb.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if ($stream.Size -eq 0 -or $stream.Size -gt 4MB) { return $null }
    $reader = New-Object Windows.Storage.Streams.DataReader $stream
    $null = $reader.LoadAsync([uint32]$stream.Size)
    for ($i = 0; $i -lt 40 -and $reader.UnconsumedBufferLength -lt $stream.Size; $i++) { Start-Sleep -Milliseconds 25 }
    $bytes = New-Object byte[] $stream.Size
    $reader.ReadBytes($bytes)
    [Convert]::ToBase64String($bytes)
}

$games = @{}
if ($GameList -and (Test-Path $GameList)) {
    (Get-Content $GameList -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object {
        $games[($_.Name -replace '\.exe$', '').ToLower()] = $_.Value
    }
}

$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$artKey = ""
$tick = 0
$game = $null
$steamId = 0

while ($true) {
    if ($pending.IsCompleted) {
        if ($null -eq $pending.Result) { exit 0 }   # Sidestage has closed
        $words = $pending.Result.Trim().Split(" ")
        $pending = $stdin.ReadLineAsync()
        try {
            $s = Get-CurrentSession
            if ($s) {
                switch ($words[0]) {
                    "toggle" { $null = $s.TryTogglePlayPauseAsync() }
                    "next" { $null = $s.TrySkipNextAsync() }
                    "prev" { $null = $s.TrySkipPreviousAsync() }
                    "seek" { $null = $s.TryChangePlaybackPositionAsync([long]([double]$words[1] * 1e7)) }
                }
            }
        } catch {}
    }

    $out = @{ media = $null }
    try {
        $s = Get-CurrentSession
        if ($s) {
            $p = Wait-Result ($s.TryGetMediaPropertiesAsync()) $propsType
            if ($p.Title) {
                $t = $s.GetTimelineProperties()
                $info = $s.GetPlaybackInfo()
                $playing = "$($info.PlaybackStatus)" -eq "Playing"
                $pos = $t.Position.TotalSeconds
                # Apps report a position only now and then, so add the time since the last report
                if ($playing -and $t.LastUpdatedTime.Year -gt 2000) {
                    $pos += ([DateTimeOffset]::UtcNow - $t.LastUpdatedTime).TotalSeconds
                }
                $artist = if ($p.Artist) { $p.Artist } else { $p.AlbumArtist }
                $out.media = @{
                    title = $p.Title; artist = $artist; album = $p.AlbumTitle; playing = $playing
                    position = [math]::Round($pos, 3)
                    duration = [math]::Round(($t.EndTime - $t.StartTime).TotalSeconds, 1)
                    canSeek = [bool]$info.Controls.IsPlaybackPositionEnabled
                    app = $s.SourceAppUserModelId
                }
                $key = "$($p.Title)|$($p.Artist)|$($p.AlbumTitle)"
                if ($key -ne $artKey -and $p.Thumbnail) {
                    $out.art = Read-Art $p.Thumbnail
                    $artKey = $key
                }
            }
        }
    } catch {}

    if ($tick % 6 -eq 0) {
        $game = $null
        try { $steamId = [int](Get-ItemProperty "HKCU:\Software\Valve\Steam" -ErrorAction Stop).RunningAppID } catch { $steamId = 0 }
        foreach ($proc in [System.Diagnostics.Process]::GetProcesses()) {
            $name = $games[$proc.ProcessName.ToLower()]
            if ($name) {
                $started = $null
                try { $started = ([DateTimeOffset]$proc.StartTime).ToUnixTimeMilliseconds() } catch {}
                $game = @{ name = $name; startedAt = $started }
                break
            }
        }
    }
    $tick++
    $out.game = $game
    $out.steamId = $steamId
    [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 500
}
