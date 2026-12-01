# One-time / after-pull setup for the VoxLink monorepo.
#
#   powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
#
# Options:
#   -SkipPython   only install JavaScript dependencies
#   -Force        reinstall / recreate the virtual environment

param(
    [switch]$SkipPython,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

Write-Host "== VoxLink setup ==" -ForegroundColor Cyan
Write-Host "Repository: $root"

# --- Node ------------------------------------------------------------------
if ($Force -or -not (Test-Path "node_modules")) {
    Write-Host "`n[1/4] Installing JavaScript workspaces..." -ForegroundColor Yellow
    npm install
} else {
    Write-Host "`n[1/4] node_modules present (use -Force to reinstall)" -ForegroundColor DarkGray
}

# --- Python ----------------------------------------------------------------
if (-not $SkipPython) {
    Write-Host "`n[2/4] Preparing Python environment..." -ForegroundColor Yellow
    $venv = Join-Path $root ".venv"
    if ($Force -and (Test-Path $venv)) {
        Remove-Item -Recurse -Force $venv
    }
    if (-not (Test-Path $venv)) {
        python -m venv $venv
    }

    $python = Join-Path $venv "Scripts\python.exe"
    & $python -m pip install --upgrade pip --quiet

    try {
        & $python -m pip install -r apps/server/requirements.txt
    } catch {
        Write-Warning "Full requirements failed. Installing API-only dependencies."
        Write-Warning "Voice runtimes may need Python 3.11/3.12 on this machine."
        & $python -m pip install fastapi "uvicorn[standard]" pydantic pydantic-settings sqlalchemy httpx
    }

    & $python -m pip install -r apps/server/requirements-dev.txt
} else {
    Write-Host "`n[2/4] Skipping Python (-SkipPython)" -ForegroundColor DarkGray
}

# --- Environment files -----------------------------------------------------
Write-Host "`n[3/4] Environment files..." -ForegroundColor Yellow
if (-not (Test-Path "apps/server/.env")) {
    Copy-Item "apps/server/.env.example" "apps/server/.env"
    Write-Host "created apps/server/.env"
}
if (-not (Test-Path "apps/web/.env")) {
    Copy-Item "apps/web/.env.example" "apps/web/.env"
    Write-Host "created apps/web/.env"
}

# --- Icons -----------------------------------------------------------------
Write-Host "`n[4/4] Desktop icons..." -ForegroundColor Yellow
$icon = "apps/desktop/src-tauri/icons/icon.ico"
if (-not (Test-Path $icon)) {
    powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
} else {
    Write-Host "icons present" -ForegroundColor DarkGray
}

Write-Host "`nDone." -ForegroundColor Green
Write-Host "Start the API:  npm run server"
Write-Host "Start the UI:   npm run dev"
Write-Host "Desktop shell:  npm run tauri:dev  (requires Rust)"
