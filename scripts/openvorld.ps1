# Launch the OpenVorld development dashboard (development-only).
#
# OpenVorld lives in tools/OpenVorld, which is gitignored and never bundled into the app.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/openvorld.ps1
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$ov = Join-Path $root "tools\OpenVorld"

if (-not (Test-Path $ov)) {
    Write-Error "OpenVorld is not installed. Clone it first:`n  git clone --depth 1 https://github.com/DigitalDreams-Lab/OpenVorld.git tools/OpenVorld"
}

if (-not (Test-Path (Join-Path $ov "node_modules"))) {
    Write-Host "Installing OpenVorld dependencies (first run)..."
    Push-Location $ov
    try {
        $env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"
        npm install --no-audit --no-fund
    } finally {
        Pop-Location
    }
}

Write-Host "Starting OpenVorld from $ov"
Write-Host "Dashboard: http://localhost:5185  (engine: 127.0.0.1:4329)"
Push-Location $ov
try {
    npm run dev
} finally {
    Pop-Location
}
