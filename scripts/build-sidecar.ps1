# Build the FastAPI backend into a Tauri sidecar binary.
#
#   powershell -ExecutionPolicy Bypass -File scripts/build-sidecar.ps1
#
# Output:
#   apps/desktop/src-tauri/binaries/voxlink-server-<target-triple>.exe
#
# Tauri requires the target triple in the filename because `externalBin` is
# resolved per platform. The frozen server reads the same VOXLINK_* environment
# variables as the dev server; model weights are NOT embedded — point
# VOXLINK_MODELS_DIR at a folder next to the installed app.

param(
    [string]$TargetTriple = ""
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Missing .venv. Run: powershell -ExecutionPolicy Bypass -File scripts/setup.ps1"
}

if (-not $TargetTriple) {
    $rustc = Get-Command rustc -ErrorAction SilentlyContinue
    if ($rustc) {
        $hostLine = & rustc -vV | Select-String -Pattern "^host:\s*(.+)$"
        if ($hostLine) {
            $TargetTriple = $hostLine.Matches[0].Groups[1].Value.Trim()
        }
    }
    if (-not $TargetTriple) {
        $TargetTriple = "x86_64-pc-windows-msvc"
    }
}

Write-Host "== Building VoxLink sidecar ==" -ForegroundColor Cyan
Write-Host "Target triple: $TargetTriple"

& $python -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing PyInstaller..." -ForegroundColor Yellow
    & $python -m pip install --quiet "pyinstaller>=6.10"
}

$serverRoot = Join-Path $root "apps\server"
$binaries = Join-Path $root "apps\desktop\src-tauri\binaries"
$work = Join-Path $root ".build\pyinstaller"
New-Item -ItemType Directory -Force -Path $binaries | Out-Null
New-Item -ItemType Directory -Force -Path $work | Out-Null

& $python -m PyInstaller `
    --noconfirm --clean --onefile `
    --name voxlink-server `
    --distpath $binaries `
    --workpath $work `
    --specpath $work `
    --paths $serverRoot `
    --collect-submodules uvicorn `
    --collect-submodules app `
    --hidden-import uvicorn.logging `
    --hidden-import uvicorn.loops.auto `
    --hidden-import uvicorn.protocols.http.auto `
    --hidden-import uvicorn.protocols.websockets.auto `
    --hidden-import uvicorn.lifespan.on `
    (Join-Path $serverRoot "voxlink_server.py")

if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller failed with exit code $LASTEXITCODE"
}

$built = Join-Path $binaries "voxlink-server.exe"
$target = Join-Path $binaries "voxlink-server-$TargetTriple.exe"
Move-Item -Force $built $target

Write-Host "`nSidecar ready: $target" -ForegroundColor Green
Write-Host "Next: npm run tauri -- build"
