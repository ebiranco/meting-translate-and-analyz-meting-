# VoxLink one-click launcher for Windows 10.
#
#   powershell -ExecutionPolicy Bypass -File scripts/run-app.ps1
#
# What it does
#   1. Verifies Python 3.11+ and Node.js 20.19+ are installed.
#   2. Creates .venv and installs apps/server/requirements.txt when missing.
#   3. Runs npm install when node_modules is missing.
#   4. Starts the FastAPI backend and the Vite frontend in separate windows.
#   5. Opens http://127.0.0.1:5173 in the default browser after 5 seconds.
#
# Options
#   -NoBrowser    do not open the browser (headless / CI check)
#   -SkipInstall  never install dependencies, only start the two processes
#
# VoiceMeeter and AirPods are GUI / driver installs that a script cannot perform.
# See docs/MANUAL-SETUP.md for those steps.

[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$venv = Join-Path $root ".venv"
$venvPython = Join-Path $venv "Scripts\python.exe"
$requirements = Join-Path $root "apps\server\requirements.txt"
$envFile = Join-Path $root "apps\server\.env"
$envExample = Join-Path $root "apps\server\.env.example"

$apiPort = 8000
$webPort = 5173
$webUrl = "http://127.0.0.1:$webPort"
$apiUrl = "http://127.0.0.1:$apiPort"

$backendPid = $null
$frontendPid = $null

# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host $Message -ForegroundColor Cyan
}

function Write-Ok([string]$Message) {
    Write-Host "  OK    $Message" -ForegroundColor Green
}

function Write-Info([string]$Message) {
    Write-Host "  ...   $Message" -ForegroundColor DarkGray
}

function Write-Warn([string]$Message) {
    Write-Host "  WARN  $Message" -ForegroundColor Yellow
}

function Wait-ForEnter {
    # Never block when output is piped or the shell is not interactive.
    if ([Console]::IsInputRedirected) { return }
    Write-Host ""
    [void](Read-Host "Press Enter to close")
}

function Stop-WithHelp([string]$Message, [string]$DownloadUrl) {
    Write-Host ""
    Write-Host "VoxLink cannot start yet." -ForegroundColor Red
    Write-Host ""
    Write-Host $Message -ForegroundColor Red
    if ($DownloadUrl) {
        Write-Host ""
        Write-Host "Download: $DownloadUrl" -ForegroundColor Yellow
    }
    Write-Host ""
    Write-Host "After installing, close this window and run the script again."
    Wait-ForEnter
    exit 1
}

# Native installers write progress to stderr. With ErrorActionPreference=Stop
# PowerShell 5.1 would treat that as a terminating error, so relax it locally
# and return the real exit code instead.
function Invoke-Installer {
    param(
        [Parameter(Mandatory = $true)][string]$File,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $File @Arguments
        return $LASTEXITCODE
    } catch {
        Write-Warn $_.Exception.Message
        return 1
    } finally {
        $ErrorActionPreference = $previous
    }
}

function Test-Port([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(400)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Test-VenvImports {
    if (-not (Test-Path $venvPython)) { return $false }
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $venvPython -c "import fastapi, uvicorn, pydantic, pydantic_settings, sqlalchemy" 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    } finally {
        $ErrorActionPreference = $previous
    }
}

# -EncodedCommand keeps paths with spaces ("C:\voice transen and clone ...")
# and nested quotes intact; plain -ArgumentList splits on whitespace in 5.1.
function Start-VoxLinkWindow {
    param(
        [Parameter(Mandatory = $true)][string]$Title,
        [Parameter(Mandatory = $true)][string]$Command
    )

    $safeRoot = $root.Replace("'", "''")
    $safeTitle = $Title.Replace("'", "''")
    $inner = "`$Host.UI.RawUI.WindowTitle = '$safeTitle'; Set-Location -LiteralPath '$safeRoot'; $Command"
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner))

    return Start-Process -FilePath "powershell.exe" `
        -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $encoded) `
        -WorkingDirectory $root -PassThru
}

# ---------------------------------------------------------------------------
# 1. Prerequisites
# ---------------------------------------------------------------------------

Write-Host ""
Write-Host "======================================" -ForegroundColor Cyan
Write-Host "  VoxLink - one-click launcher" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan
Write-Info "Repository: $root"

Write-Step "[1/5] Checking Python and Node.js..."

$pythonExe = $null
$pythonArgs = @()
foreach ($candidate in @("python", "py")) {
    $command = Get-Command $candidate -ErrorAction SilentlyContinue
    if ($command) {
        $pythonExe = $command.Source
        if ($candidate -eq "py") { $pythonArgs = @("-3") }
        break
    }
}

if (-not $pythonExe) {
    Stop-WithHelp `
        "Python 3.11 or newer was not found on PATH. VoxLink's backend is written in Python." `
        "https://www.python.org/downloads/windows/"
}

$pythonVersionText = (& $pythonExe @pythonArgs --version 2>&1 | Out-String).Trim()
if ($pythonVersionText -match "(\d+)\.(\d+)\.(\d+)") {
    $pythonMajor = [int]$Matches[1]
    $pythonMinor = [int]$Matches[2]
    if ($pythonMajor -lt 3 -or ($pythonMajor -eq 3 -and $pythonMinor -lt 11)) {
        Write-Warn "$pythonVersionText found, but VoxLink needs Python 3.11+."
        Write-Warn "Voice runtimes may fail to install on older interpreters."
        Write-Warn "Download: https://www.python.org/downloads/windows/"
    } else {
        Write-Ok "$pythonVersionText"
    }
} else {
    Write-Warn "Could not read the Python version; continuing anyway."
}

if (-not (Get-Command "node" -ErrorAction SilentlyContinue)) {
    Stop-WithHelp `
        "Node.js was not found on PATH. The VoxLink UI is built with Vite and React." `
        "https://nodejs.org/en/download"
}

if (-not (Get-Command "npm" -ErrorAction SilentlyContinue)) {
    Stop-WithHelp `
        "npm was not found on PATH. Reinstall Node.js and make sure npm is included." `
        "https://nodejs.org/en/download"
}

$nodeVersionText = (& node --version 2>&1 | Out-String).Trim()
if ($nodeVersionText -match "v(\d+)\.(\d+)") {
    $nodeMajor = [int]$Matches[1]
    $nodeMinor = [int]$Matches[2]
    if ($nodeMajor -lt 20 -or ($nodeMajor -eq 20 -and $nodeMinor -lt 19)) {
        Write-Warn "$nodeVersionText found; VoxLink recommends Node.js 20.19 or newer."
    } else {
        Write-Ok "Node.js $nodeVersionText"
    }
} else {
    Write-Warn "Could not read the Node.js version; continuing anyway."
}

# ---------------------------------------------------------------------------
# 2. Python environment
# ---------------------------------------------------------------------------

Write-Step "[2/5] Checking the Python virtual environment..."

$createdVenv = $false
if (-not (Test-Path $venvPython)) {
    if ($SkipInstall) {
        Stop-WithHelp `
            ".venv is missing and -SkipInstall was passed. Run without -SkipInstall once." `
            "https://www.python.org/downloads/windows/"
    }
    Write-Info "Creating .venv (this can take a minute)..."
    $createCode = Invoke-Installer -File $pythonExe -Arguments ($pythonArgs + @("-m", "venv", $venv))
    if ($createCode -ne 0 -or -not (Test-Path $venvPython)) {
        Stop-WithHelp `
            "Could not create the virtual environment at $venv." `
            "https://www.python.org/downloads/windows/"
    }
    Write-Ok "Created .venv"
    $createdVenv = $true
}

if ($SkipInstall) {
    Write-Info "Skipping dependency installation (-SkipInstall)."
} elseif ($createdVenv -or -not (Test-VenvImports)) {
    Write-Info "Installing backend requirements (first run downloads models' Python deps)..."
    [void](Invoke-Installer -File $venvPython -Arguments @("-m", "pip", "install", "--upgrade", "pip", "--quiet"))

    $installCode = Invoke-Installer -File $venvPython -Arguments @("-m", "pip", "install", "-r", $requirements)
    if ($installCode -ne 0) {
        Write-Warn "Full requirements failed (often a missing wheel for this Python version)."
        Write-Warn "Falling back to the API-only dependency set."
        $fallback = @(
            "-m", "pip", "install",
            "fastapi", "uvicorn[standard]", "pydantic", "pydantic-settings",
            "sqlalchemy", "httpx", "python-dotenv"
        )
        $fallbackCode = Invoke-Installer -File $venvPython -Arguments $fallback
        if ($fallbackCode -ne 0) {
            Stop-WithHelp `
                "Python dependencies could not be installed. Check the network and the pip output above." `
                "https://www.python.org/downloads/windows/"
        }
    }
    Write-Ok "Backend dependencies ready"
} else {
    Write-Ok "Backend dependencies already installed"
}

# ---------------------------------------------------------------------------
# 3. JavaScript environment
# ---------------------------------------------------------------------------

Write-Step "[3/5] Checking JavaScript dependencies..."

if ($SkipInstall) {
    Write-Info "Skipping npm install (-SkipInstall)."
} elseif (-not (Test-Path (Join-Path $root "node_modules"))) {
    Write-Info "Running npm install (first run only)..."
    $npmCode = Invoke-Installer -File "npm" -Arguments @("install")
    if ($npmCode -ne 0) {
        Stop-WithHelp `
            "npm install failed. Check the npm output above, then retry." `
            "https://nodejs.org/en/download"
    }
    Write-Ok "JavaScript dependencies ready"
} else {
    Write-Ok "node_modules present"
}

if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Ok "Created apps/server/.env from the example"
}

# ---------------------------------------------------------------------------
# 4. Start the services
# ---------------------------------------------------------------------------

Write-Step "[4/5] Starting VoxLink..."

if (Test-Port $apiPort) {
    Write-Warn "Port $apiPort is already in use; assuming the API is running."
} else {
    $backend = Start-VoxLinkWindow -Title "VoxLink API (uvicorn)" -Command "npm run server"
    $backendPid = $backend.Id
    Write-Ok "Backend window started (PID $backendPid)"
}

if (Test-Port $webPort) {
    Write-Warn "Port $webPort is already in use; assuming the UI is running."
} else {
    $frontend = Start-VoxLinkWindow -Title "VoxLink UI (Vite)" -Command "npm run dev"
    $frontendPid = $frontend.Id
    Write-Ok "Frontend window started (PID $frontendPid)"
}

# ---------------------------------------------------------------------------
# 5. Open the browser
# ---------------------------------------------------------------------------

Write-Step "[5/5] Waiting for the UI to compile..."

Start-Sleep -Seconds 5

if ($NoBrowser) {
    Write-Info "Skipping browser launch (-NoBrowser)."
} else {
    Start-Process $webUrl
    Write-Ok "Opened $webUrl"
}

if (-not (Test-Port $webPort)) {
    Write-Warn "The UI is not listening on $webPort yet. Give Vite a few more seconds."
}

Write-Host ""
Write-Host "VoxLink is starting." -ForegroundColor Green
Write-Host ""
Write-Host "  UI          $webUrl" -ForegroundColor White
Write-Host "  API health  $apiUrl/api/v1/health" -ForegroundColor White
Write-Host "  API docs    $apiUrl/docs" -ForegroundColor White
Write-Host ""
Write-Host "Two PowerShell windows stay open:" -ForegroundColor DarkGray
Write-Host "  'VoxLink API (uvicorn)'  - backend on port $apiPort" -ForegroundColor DarkGray
Write-Host "  'VoxLink UI (Vite)'      - frontend on port $webPort" -ForegroundColor DarkGray
Write-Host "Close both windows to stop VoxLink." -ForegroundColor DarkGray
Write-Host ""
Write-Host "First transcription downloads the Whisper model and can take a few minutes." -ForegroundColor DarkGray
Write-Host "VoiceMeeter and AirPods setup: docs/MANUAL-SETUP.md" -ForegroundColor Yellow
Write-Host ""
