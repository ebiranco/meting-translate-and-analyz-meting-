# Sample the VoxLink CPU/RAM footprint and fail above the documented budget.
#
#   powershell -ExecutionPolicy Bypass -File scripts/measure-memory.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/measure-memory.ps1 -MaxMb 3072 -Seconds 30
#
# The default 3 GB ceiling is the Phase 4 target from docs/HARDWARE.md. The
# script watches the packaged sidecar (voxlink-server.exe) and any Python
# process running the FastAPI app. Use -IncludeDesktop to also count VoxLink.exe.
# Nothing is uploaded or written outside the console.

param(
    [int]$MaxMb = 3072,
    [int]$Seconds = 15,
    [int]$IntervalMs = 1000,
    [switch]$IncludeDesktop
)

$ErrorActionPreference = "Stop"

function Get-VoxlinkProcesses {
    $matches = Get-CimInstance Win32_Process | Where-Object {
        $_.Name -eq "voxlink-server.exe" -or
        ($_.Name -match "^python" -and $_.CommandLine -match "uvicorn|app\.main:app|voxlink_server") -or
        ($IncludeDesktop -and $_.Name -eq "VoxLink.exe")
    }

    foreach ($match in $matches) {
        $process = Get-Process -Id $match.ProcessId -ErrorAction SilentlyContinue
        if ($process) {
            [pscustomobject]@{
                Id   = $process.Id
                Name = $process.ProcessName
                Mb   = [math]::Round($process.WorkingSet64 / 1MB, 1)
            }
        }
    }
}

Write-Host "== VoxLink memory budget check ==" -ForegroundColor Cyan
Write-Host "Ceiling: $MaxMb MB · duration: $Seconds s · sample: $IntervalMs ms"

$peakMb = 0
$peakAt = $null
$samples = 0
$deadline = (Get-Date).AddSeconds($Seconds)

while ((Get-Date) -lt $deadline) {
    $processes = @(Get-VoxlinkProcesses)
    $total = ($processes | Measure-Object -Property Mb -Sum).Sum
    if ($null -eq $total) { $total = 0 }

    if ($total -gt $peakMb) {
        $peakMb = $total
        $peakAt = $processes
    }
    $samples++

    if ($samples -eq 1 -or $samples % 5 -eq 0) {
        $detail = ($processes | ForEach-Object { "$($_.Name)#$($_.Id)=$($_.Mb)MB" }) -join ", "
        Write-Host ("  t+{0,2}s  total {1,7:N1} MB  [{2}]" -f ($samples * $IntervalMs / 1000), $total, $detail)
    }

    Start-Sleep -Milliseconds $IntervalMs
}

Write-Host "`nPeak resident set: $([math]::Round($peakMb, 1)) MB"
if ($peakAt) {
    $peakAt | Format-Table -AutoSize | Out-String | Write-Host
}

if ($peakMb -gt $MaxMb) {
    Write-Host "FAIL: peak exceeds the $MaxMb MB budget. Use the tiny STT profile or close other apps." -ForegroundColor Red
    exit 1
}

Write-Host "PASS: peak stays under the $MaxMb MB budget." -ForegroundColor Green
exit 0
