# Run the FastAPI backend and the web UI together.
#
#   powershell -ExecutionPolicy Bypass -File scripts/dev.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/dev.ps1 -Desktop
#
# The backend runs in a child process and is stopped when the UI exits.

param(
    [switch]$Desktop,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Missing .venv. Run: powershell -ExecutionPolicy Bypass -File scripts/setup.ps1"
}

$arguments = @(
    "-m", "uvicorn", "app.main:app",
    "--app-dir", "apps/server",
    "--reload",
    "--host", "127.0.0.1",
    "--port", "$Port"
)

Write-Host "Starting API on http://127.0.0.1:$Port ..." -ForegroundColor Yellow
$backend = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $root -PassThru -NoNewWindow

try {
    Start-Sleep -Milliseconds 1500
    if ($Desktop) {
        Write-Host "Starting Tauri dev shell..." -ForegroundColor Yellow
        npm run tauri:dev
    } else {
        Write-Host "Starting Vite..." -ForegroundColor Yellow
        npm run dev
    }
} finally {
    if (-not $backend.HasExited) {
        Write-Host "Stopping API (pid $($backend.Id))..." -ForegroundColor DarkGray
        Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue
    }
}
